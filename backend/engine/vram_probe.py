"""
vram_probe.py — VRAM pre-flight check helper.

Standalone, dependency-free Python module. Wraps ``nvidia-smi`` so the
engine factory and the future on-demand lifecycle manager can ask:

    "How much VRAM is free RIGHT NOW, and which processes are holding it?"

The answer drives three policy decisions on TRIJYA-7 (a shared GPU):

  1. Pre-flight gate before loading a heavy engine
       Fish ~14 GB peak, Voxtral ~12 GB floor — refuse to start the load
       if the card cannot fit, so we never OOM ourselves or another
       tenant's running workload.

  2. Smart engine selection
       When < 14 GB is free but ≥ 5 GB is free, prefer XTTS v2 (4 GB)
       over Fish — degraded broadcast quality is still better than 503.

  3. Honest UI messaging
       Surface "TRIJYA-7 GPU busy — 6.2 GB free, another tenant has
       17 GB" to the user instead of a generic error.

Design rules:
  - NEVER raise. Every public function returns a typed result with an
    explicit ``ok`` field. Probing the GPU must not be a new failure
    path that crashes the API.
  - NEVER block longer than ``timeout_s`` (default 3 s). The probe is
    on the hot path of every /generate request.
  - Pure stdlib. No torch, no pynvml — those import slowly and pull in
    CUDA bindings the API process doesn't otherwise need.

Output: a minimal :class:`VramSnapshot` with the four fields the factory
actually uses. Callers can extend later without touching the call sites.
"""

from __future__ import annotations

import logging
import re
import shutil
import subprocess
from dataclasses import dataclass, field
from typing import List, Optional

logger = logging.getLogger(__name__)

# ── Public dataclasses ─────────────────────────────────────────────────────


@dataclass(frozen=True)
class VramProcess:
    """One GPU process row from ``nvidia-smi --query-compute-apps``."""

    pid: int
    name: str
    used_mb: int


@dataclass(frozen=True)
class VramSnapshot:
    """The probe's output. Always returned — never raises.

    Fields:
        ok: True when the probe ran end-to-end. False when nvidia-smi is
            missing, timed out, or returned unparseable output. When False,
            ``used_mb`` and ``free_mb`` are 0 and callers should treat the
            GPU as "unknown" — typically by *allowing* the load attempt
            (we'd rather try and fail than refuse on a probe error).
        total_mb: Total VRAM on the GPU (24576 on an RTX 4090).
        used_mb: VRAM currently allocated.
        free_mb: total_mb - used_mb. Authoritative — use this for gating.
        processes: One row per GPU process. Empty list when ok=False or
            when no process is holding VRAM (driver baseline only).
        reason: Human-readable note when ok=False; empty otherwise. Safe
            to surface in logs but not designed for end users.
    """

    ok: bool
    total_mb: int = 0
    used_mb: int = 0
    free_mb: int = 0
    processes: List[VramProcess] = field(default_factory=list)
    reason: str = ""


# ── Public API ─────────────────────────────────────────────────────────────


def probe(timeout_s: float = 3.0) -> VramSnapshot:
    """Probe the GPU and return a :class:`VramSnapshot`.

    NEVER raises. On any failure the returned snapshot has ``ok=False``
    and ``reason`` describing what went wrong.

    Args:
        timeout_s: Hard cap on the subprocess wait. Defaults to 3 s — the
            probe is called on the hot path of /generate so it cannot
            block the request loop.

    Returns:
        VramSnapshot with the four numeric fields and the process list.
    """
    if shutil.which("nvidia-smi") is None:
        return VramSnapshot(
            ok=False,
            reason="nvidia-smi not on PATH — running outside a CUDA host?",
        )

    # First call: total + used + free in one shot.
    mem_query = [
        "nvidia-smi",
        "--query-gpu=memory.total,memory.used,memory.free",
        "--format=csv,noheader,nounits",
    ]
    try:
        mem_result = subprocess.run(
            mem_query,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return VramSnapshot(ok=False, reason=f"nvidia-smi memory query timed out after {timeout_s}s")
    except OSError as exc:
        return VramSnapshot(ok=False, reason=f"nvidia-smi failed to launch: {exc}")

    if mem_result.returncode != 0:
        return VramSnapshot(
            ok=False,
            reason=f"nvidia-smi memory exited {mem_result.returncode}: "
                   f"{mem_result.stderr.strip()[:160]}",
        )

    total_mb, used_mb, free_mb = _parse_memory_csv(mem_result.stdout)
    if total_mb == 0:
        return VramSnapshot(
            ok=False,
            reason=f"nvidia-smi memory unparseable: {mem_result.stdout.strip()[:160]!r}",
        )

    # Second call: process list. Best-effort — if it fails the snapshot
    # is still useful (free/used numbers are the most important field).
    procs: List[VramProcess] = []
    proc_query = [
        "nvidia-smi",
        "--query-compute-apps=pid,process_name,used_memory",
        "--format=csv,noheader,nounits",
    ]
    try:
        proc_result = subprocess.run(
            proc_query,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
        if proc_result.returncode == 0:
            procs = _parse_procs_csv(proc_result.stdout)
    except (subprocess.TimeoutExpired, OSError) as exc:
        logger.debug("VRAM proc query failed (non-fatal): %s", exc)

    return VramSnapshot(
        ok=True,
        total_mb=total_mb,
        used_mb=used_mb,
        free_mb=free_mb,
        processes=procs,
    )


def has_enough_free(required_mb: int, snap: Optional[VramSnapshot] = None) -> bool:
    """Quick policy helper: do we have ``required_mb`` of free VRAM?

    Pass an explicit snapshot when you already probed (avoids a second
    nvidia-smi call). Pass None to probe inline.

    Probe failure (``snap.ok=False``) is treated as ENOUGH — we'd rather
    attempt the load and let the engine itself report OOM than refuse
    pre-emptively on a flaky probe. This matters most for environments
    where nvidia-smi is missing (dev laptops, CI).
    """
    if snap is None:
        snap = probe()
    if not snap.ok:
        return True  # graceful default — see docstring
    return snap.free_mb >= required_mb


# ── Internal parsers ──────────────────────────────────────────────────────


def _parse_memory_csv(stdout: str) -> tuple[int, int, int]:
    """Parse the first non-empty CSV row from ``--query-gpu=memory.*``.

    Format with --format=csv,noheader,nounits:
        ``"24576, 12345, 12231"``

    Returns (total, used, free) in MB. Returns (0, 0, 0) on any failure.
    """
    for line in stdout.splitlines():
        line = line.strip()
        if not line:
            continue
        parts = [p.strip() for p in line.split(",")]
        if len(parts) != 3:
            return 0, 0, 0
        try:
            return int(parts[0]), int(parts[1]), int(parts[2])
        except ValueError:
            return 0, 0, 0
    return 0, 0, 0


# Process names from nvidia-smi may include commas (rare) — strip aggressively.
_PROC_NAME_TRIM_RE = re.compile(r"\s+")


def _parse_procs_csv(stdout: str) -> List[VramProcess]:
    """Parse ``--query-compute-apps=pid,process_name,used_memory`` output.

    Robust to: empty output (no processes), trailing whitespace, missing
    used_memory (replaced with 0).
    """
    out: List[VramProcess] = []
    for line in stdout.splitlines():
        line = line.strip()
        if not line:
            continue
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 2:
            continue
        try:
            pid = int(parts[0])
        except ValueError:
            continue
        name = _PROC_NAME_TRIM_RE.sub(" ", parts[1])
        used_mb = 0
        if len(parts) >= 3:
            try:
                used_mb = int(parts[2])
            except ValueError:
                used_mb = 0
        out.append(VramProcess(pid=pid, name=name, used_mb=used_mb))
    return out


__all__ = [
    "VramProcess",
    "VramSnapshot",
    "probe",
    "has_enough_free",
]
