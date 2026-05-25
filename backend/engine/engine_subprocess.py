"""
engine_subprocess.py — Concrete start/stop/health shim for the lifecycle manager.

This is the "real" controller that fulfils :class:`engine_lifecycle.SubprocessController`
on TRIJYA-7. It only ever acts on processes News Srshti itself owns:

  • Voxtral TTS — Windows Scheduled Task ``NewsSrshtiVoxtral``,
                  WSL2 process matching ``voxtral_server`` or ``vllm.*Voxtral``
                  on localhost:8091.

  • Fish S2 Pro V2 — WSL2 process started by ``bash ~/start_s2pro_bg.sh``
                  inside Ubuntu, listening on localhost:8093.

  • (XTTS v2 and Edge TTS are NOT subprocess-managed — XTTS lazy-loads
    in the Python process, Edge is cloud-only. They are silently
    allowed by this controller — start/stop/health all return True so
    callers can treat them uniformly.)

Shared-tenant safety contract (mirrors CLAUDE.md section 12):

  • This module NEVER calls ``pkill`` without a specific, narrow pattern
    that matches only the engine binary we started. It NEVER force-kills
    a PID it didn't first verify belongs to our engine.

  • This module NEVER touches scheduled tasks except by exact name from
    the OUR_SCHEDULED_TASKS set below.

  • This module NEVER runs ``wsl --shutdown``, never restarts WSL,
    never touches another tenant's WSL distro.

  • Probes are read-only by construction (TCP socket connect, ``ps`` /
    ``pgrep``). Writes are limited to ``schtasks /run|/end`` on tasks
    we own and ``pkill`` with whitelisted patterns.
"""

from __future__ import annotations

import asyncio
import logging
import shutil
import socket
import subprocess
from dataclasses import dataclass
from typing import Dict, Optional

from config import get_settings
from engine.base_engine import EngineType
from engine.engine_lifecycle import SubprocessController

logger = logging.getLogger(__name__)


# ── Engine descriptors ────────────────────────────────────────────────────


@dataclass(frozen=True)
class _EngineSpec:
    """How to start, stop, and health-check one engine.

    Either ``scheduled_task`` OR ``start_command`` must be set, never both.

    Attributes:
        host: TCP host to probe for /health (typically 'localhost' since
            WSL2 ports are forwarded to Windows).
        port: TCP port the engine listens on.
        scheduled_task: Exact name of a Windows Scheduled Task that
            starts the engine. Must be in OUR_SCHEDULED_TASKS — we
            refuse to act on anything else.
        start_command: WSL bash command line that starts the engine
            in the background. Used when there's no scheduled task.
        pkill_pattern: Regex passed to ``pkill -f`` inside WSL to stop
            the engine. Must be specific enough to ONLY match our
            engine's process — never a generic word like 'python'.
    """

    host: str
    port: int
    scheduled_task: Optional[str] = None
    start_command: Optional[str] = None
    pkill_pattern: Optional[str] = None


def _wsl_prefix() -> str:
    """``wsl -d <distro> -u <user> --`` prefix built from current config.

    Computed per call so a settings cache clear (e.g. in tests) is reflected
    immediately. Always returns a string ready to concatenate with a bash
    command and (optionally) ``bash -c|-lc 'payload'``.
    """
    s = get_settings()
    return f"wsl -d {s.WSL_DISTRO} -u {s.WSL_USER} --"


def _our_scheduled_tasks() -> frozenset:
    """Current whitelist of scheduled tasks we are permitted to drive.

    Built from config so renames in env (TASK_NAME_VOXTRAL=foo) are
    reflected without code changes. Any attempt to act on a task NOT in
    this set is refused as a programming bug — the shared-tenant rule
    (CLAUDE.md section 12) forbids touching tasks we did not create.

    Empty strings are excluded so a deployment can disable a specific
    task by setting its env var to an empty value.
    """
    s = get_settings()
    return frozenset(
        name for name in (
            s.TASK_NAME_BACKEND,    # listed for clarity — never start/
                                    # stopped by lifecycle (IS the host)
            s.TASK_NAME_VOXTRAL,
            s.TASK_NAME_FISH_V1,    # retired but stop-able if still alive
            s.TASK_NAME_FISH_V2,    # optional for Fish v2 deployments
        ) if name
    )


def _build_specs() -> Dict[EngineType, _EngineSpec]:
    """Build the per-engine descriptor table from current settings.

    Recomputed every call so configuration changes apply without a
    process restart. NO engine identity, task name, WSL distro, WSL user,
    or start-script path is hardcoded — every value flows from
    ``get_settings()`` so the controller is completely modular.
    """
    s = get_settings()
    return {
        EngineType.VOXTRAL_TTS: _EngineSpec(
            host=s.VOXTRAL_HOST,
            port=s.VOXTRAL_PORT,
            scheduled_task=s.TASK_NAME_VOXTRAL or None,
            # Narrow pattern: matches the exact script we launch and the
            # specific vllm-omni serving the Voxtral-4B model. Avoids
            # collateral kills of unrelated python/vllm jobs other
            # tenants might be running.
            pkill_pattern=r"(voxtral_server\.py|vllm.*Voxtral-4B-TTS)",
        ),
        EngineType.FISH_S2_PRO_V2: _EngineSpec(
            host=s.FISH_S2PRO_HOST,
            port=s.FISH_S2PRO_PORT,
            # Prefer a scheduled task if one is configured for Fish v2;
            # otherwise fall back to the start script. Both paths are
            # config-driven (TASK_NAME_FISH_V2, FISH_S2PRO_START_SCRIPT,
            # WSL_DISTRO, WSL_USER) — nothing hardcoded here.
            scheduled_task=s.TASK_NAME_FISH_V2 or None,
            start_command=(
                f"{_wsl_prefix()} bash -lc "
                # mkdir -p ensures the cache dir exists before redirect;
                # robust to fresh deployments where the dir wasn't yet created.
                "'mkdir -p ~/.cache/news-srshti && "
                f"nohup {s.FISH_S2PRO_START_SCRIPT} "
                ">~/.cache/news-srshti/fish_v2.out "
                "2>~/.cache/news-srshti/fish_v2.err &'"
            ),
            # Specific to the fish-speech S2-Pro API server; doesn't
            # match Fish 1.5 (port 8092) which uses a different binary.
            pkill_pattern=r"(fish[_-]speech.*api_server|fish_speech.*serve)",
        ),
        # Fish 1.5 (retired). Kept in the descriptor map so a defensive
        # stop() call works if the task is still running on a stale
        # deployment. The lifecycle manager never asks to START Fish
        # 1.5 — only the routing chain might ever route to it, and
        # ENGINE_FALLBACK no longer points here.
        EngineType.FISH_S2_PRO: _EngineSpec(
            host=s.FISH_S2PRO_HOST,  # same host as v2 — same WSL forward
            port=8092,
            scheduled_task=s.TASK_NAME_FISH_V1 or None,
            pkill_pattern=r"(fish-speech.*--port[= ]*8092|fish_speech.*--port[= ]*8092)",
        ),
    }


# ── Helpers ──────────────────────────────────────────────────────────────


def _tcp_open(host: str, port: int, timeout_s: float = 1.5) -> bool:
    """True if a TCP connection succeeds within timeout. Read-only probe."""
    try:
        with socket.create_connection((host, port), timeout=timeout_s):
            return True
    except (OSError, socket.timeout):
        return False


async def _run(cmd: list[str] | str, *, timeout_s: float = 15.0) -> tuple[int, str, str]:
    """Run a subprocess asynchronously. Returns (returncode, stdout, stderr).

    On timeout, the subprocess is terminated and (124, '', 'timeout')
    is returned. Never raises — failure modes are surfaced via the
    returncode so the caller can decide.
    """
    is_shell = isinstance(cmd, str)
    try:
        proc = await asyncio.wait_for(
            asyncio.create_subprocess_shell(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            if is_shell
            else asyncio.create_subprocess_exec(*cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE),
            timeout=timeout_s,
        )
        stdout_b, stderr_b = await asyncio.wait_for(proc.communicate(), timeout=timeout_s)
        return (
            proc.returncode if proc.returncode is not None else -1,
            stdout_b.decode(errors="replace"),
            stderr_b.decode(errors="replace"),
        )
    except asyncio.TimeoutError:
        return 124, "", "timeout"
    except FileNotFoundError as exc:
        return 127, "", f"command not found: {exc}"
    except Exception as exc:  # noqa: BLE001
        logger.debug("_run unexpected error: %s", exc)
        return -1, "", str(exc)


def _have(cmd: str) -> bool:
    """True if ``cmd`` is on PATH. Used to skip ops on hosts where the
    tooling isn't installed (dev laptops without WSL or schtasks)."""
    return shutil.which(cmd) is not None


async def _scheduled_task_exists(task_name: str) -> bool:
    """Check whether a scheduled task is defined (regardless of state)."""
    if not _have("schtasks"):
        return False
    rc, _, _ = await _run(["schtasks", "/query", "/tn", task_name], timeout_s=10)
    return rc == 0


# ── The controller ────────────────────────────────────────────────────────


async def _start(engine: EngineType) -> bool:
    """Bring ``engine`` up. Idempotent — returns True quickly if it's
    already healthy (TCP open on its port). Returns False on every
    failure path. Never raises."""
    specs = _build_specs()
    spec = specs.get(engine)
    if spec is None:
        # XTTS / Edge / unknown engines: nothing to start at the process
        # level. Report success so the lifecycle code treats them
        # uniformly.
        logger.debug("_start: engine %s has no subprocess spec — no-op", engine.value)
        return True

    # Already healthy? Short-circuit.
    if _tcp_open(spec.host, spec.port, timeout_s=1.0):
        logger.info("_start: %s already listening on %s:%d", engine.value, spec.host, spec.port)
        return True

    # Prefer the scheduled task if one is defined and present on the box.
    if spec.scheduled_task:
        whitelist = _our_scheduled_tasks()
        if spec.scheduled_task not in whitelist:
            logger.error(
                "_start: refusing to act on scheduled task '%s' — not in OUR whitelist %s",
                spec.scheduled_task, sorted(whitelist),
            )
            return False
        if await _scheduled_task_exists(spec.scheduled_task):
            rc, _, err = await _run(
                ["schtasks", "/run", "/tn", spec.scheduled_task], timeout_s=15
            )
            if rc != 0:
                logger.warning(
                    "_start: schtasks /run %s exited %d: %s",
                    spec.scheduled_task, rc, err.strip()[:200],
                )
                return False
            logger.info("_start: triggered scheduled task %s", spec.scheduled_task)
            return True
        logger.info(
            "_start: scheduled task %s not present on this host — falling back to start_command",
            spec.scheduled_task,
        )

    # Fall back to the raw start command.
    if spec.start_command and _have("wsl"):
        rc, _, err = await _run(spec.start_command, timeout_s=30)
        if rc != 0:
            logger.warning(
                "_start: start_command for %s exited %d: %s",
                engine.value, rc, err.strip()[:200],
            )
            return False
        logger.info("_start: spawned %s via start_command", engine.value)
        return True

    logger.warning(
        "_start: no usable start path for %s (no task, no wsl available)",
        engine.value,
    )
    return False


async def _stop(engine: EngineType) -> bool:
    """Gracefully stop ``engine``. Returns True if the process is gone
    OR was never running. Returns False if it remains alive after
    every cleanup path was tried. Never raises."""
    specs = _build_specs()
    spec = specs.get(engine)
    if spec is None:
        return True  # No-op for in-process or cloud engines.

    # Already gone? Nothing to do.
    if not _tcp_open(spec.host, spec.port, timeout_s=0.5):
        logger.info("_stop: %s not listening — already stopped", engine.value)
        return True

    # Strategy 1: ask the scheduled task to end. This sends a polite
    # termination signal first and only then the kill. Only valid for
    # tasks WE OWN (per the config-driven whitelist).
    stopped_via_task = False
    if spec.scheduled_task and spec.scheduled_task in _our_scheduled_tasks():
        if await _scheduled_task_exists(spec.scheduled_task):
            rc, _, _ = await _run(
                ["schtasks", "/end", "/tn", spec.scheduled_task], timeout_s=10
            )
            stopped_via_task = rc == 0
            logger.info(
                "_stop: schtasks /end %s -> rc=%d", spec.scheduled_task, rc,
            )

    # Strategy 2: pkill the engine's process inside WSL. Pattern is
    # narrow by construction (see _build_specs); we additionally use
    # SIGTERM first, then SIGKILL after a short grace period.
    # WSL invocation (distro / user) flows from config, not hardcoded.
    if spec.pkill_pattern and _have("wsl"):
        prefix = _wsl_prefix()
        # SIGTERM
        await _run(
            f'{prefix} bash -c "pkill -TERM -f \'{spec.pkill_pattern}\' || true"',
            timeout_s=10,
        )
        # Grace period
        await asyncio.sleep(2.0)
        # SIGKILL (only fires if still alive — pkill exit code is ignored)
        await _run(
            f'{prefix} bash -c "pkill -KILL -f \'{spec.pkill_pattern}\' || true"',
            timeout_s=10,
        )

    # Verify: port should be closed within a few seconds.
    for _ in range(10):
        if not _tcp_open(spec.host, spec.port, timeout_s=0.5):
            logger.info("_stop: %s confirmed down", engine.value)
            return True
        await asyncio.sleep(0.5)

    logger.warning(
        "_stop: %s STILL listening after stop attempts (task=%s)",
        engine.value, stopped_via_task,
    )
    return False


async def _is_healthy(engine: EngineType) -> bool:
    """Cheap TCP health probe. True when the engine's port is accepting
    connections. Does NOT verify the engine has finished loading its
    model — for that, the engine_factory's is_available() (which does a
    proper HTTP /health check) is invoked separately by callers that
    care."""
    specs = _build_specs()
    spec = specs.get(engine)
    if spec is None:
        return True
    return _tcp_open(spec.host, spec.port, timeout_s=1.5)


def make_controller() -> SubprocessController:
    """Build a fresh SubprocessController bound to the helpers above.

    Call this once from ``main.py``'s startup handler and inject into
    the lifecycle manager via :func:`engine_lifecycle.set_subprocess_controller`.
    """
    return SubprocessController(
        start=_start,
        stop=_stop,
        is_healthy=_is_healthy,
    )


__all__ = [
    "make_controller",
]
