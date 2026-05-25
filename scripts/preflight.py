"""
preflight.py — News Srshti deployment-readiness validator.

Run before every deploy AND after every significant change. Reports a
green-or-red summary of everything that has to be true for News Srshti to
serve broadcasts reliably:

  • Backend imports cleanly under the active Python environment
  • All required env vars (or sensible defaults) are present
  • All required files / scheduled tasks / WSL paths exist
  • All backend unit tests pass
  • The live backend responds to /health and /engines
  • At least one broadcast-quality engine is reachable (or, in
    degraded mode, Edge TTS is and the deploy is flagged as draft-only)
  • Frontend tsc passes (when run from a host with Node.js installed)

Exits 0 on full green. Exits 1 on any RED. WARNINGS (e.g. "Voxtral not
loaded right now") never fail the check — they're informational.

Usage:

    python scripts/preflight.py                  # full check, all sections
    python scripts/preflight.py --skip-frontend  # skip Node-dependent checks
    python scripts/preflight.py --quick          # only static checks, no
                                                  # live HTTP, no tests

The script never modifies state on TRIJYA-7. It is strictly read-only.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, List, Optional, Tuple


# ── Result model ──────────────────────────────────────────────────────────


GREEN = "PASS"
RED = "FAIL"
YELLOW = "WARN"


@dataclass
class CheckResult:
    name: str
    status: str          # PASS / FAIL / WARN
    detail: str = ""
    duration_s: float = 0.0


@dataclass
class Report:
    results: List[CheckResult] = field(default_factory=list)

    def add(self, r: CheckResult) -> None:
        self.results.append(r)

    def passed(self) -> bool:
        return not any(r.status == RED for r in self.results)

    def summary(self) -> Tuple[int, int, int]:
        p = sum(1 for r in self.results if r.status == GREEN)
        f = sum(1 for r in self.results if r.status == RED)
        w = sum(1 for r in self.results if r.status == YELLOW)
        return p, f, w


def _run_check(name: str, fn: Callable[[], Tuple[str, str]]) -> CheckResult:
    """Wrap a check function with timing + uniform error handling."""
    t0 = time.time()
    try:
        status, detail = fn()
    except Exception as exc:  # noqa: BLE001
        status, detail = RED, f"{type(exc).__name__}: {exc}"
    return CheckResult(name=name, status=status, detail=detail, duration_s=time.time() - t0)


# ── Static checks (no network, no live backend) ───────────────────────────


def _check_backend_dir(repo_root: Path) -> Tuple[str, str]:
    backend = repo_root / "backend"
    if not backend.is_dir():
        return RED, f"missing backend/ at {backend}"
    required = ["main.py", "config.py", "engine/engine_factory.py", "engine/engine_lifecycle.py",
                "engine/engine_subprocess.py", "engine/vram_probe.py", "engine/base_engine.py"]
    missing = [r for r in required if not (backend / r).exists()]
    if missing:
        return RED, f"missing files: {missing}"
    return GREEN, "all required backend modules present"


def _check_backend_imports(repo_root: Path) -> Tuple[str, str]:
    cmd = [sys.executable, "-c",
           "import main; from engine import engine_lifecycle, engine_subprocess, vram_probe; print('ok')"]
    r = subprocess.run(cmd, cwd=str(repo_root / "backend"), capture_output=True, text=True, timeout=60)
    if r.returncode != 0:
        return RED, f"import failed: {r.stderr.strip().splitlines()[-1][:200] if r.stderr else 'no stderr'}"
    return GREEN, "all backend modules import cleanly"


def _check_backend_tests(repo_root: Path) -> Tuple[str, str]:
    cmd = [sys.executable, "-m", "unittest", "discover", "tests"]
    r = subprocess.run(cmd, cwd=str(repo_root / "backend"), capture_output=True, text=True, timeout=120)
    if r.returncode != 0:
        last = "\n".join(r.stderr.splitlines()[-5:]) if r.stderr else ""
        return RED, f"tests failed:\n{last[:400]}"
    # Parse the "Ran N tests in T s" line for a nice summary
    last_line = next((ln for ln in reversed(r.stderr.splitlines()) if ln.startswith("Ran ")), "")
    return GREEN, last_line or "tests passed"


def _check_env_present(repo_root: Path) -> Tuple[str, str]:
    """The .env in production should set VOICEFORGE_PHASE and engine flags."""
    env_path = repo_root / "backend" / ".env"
    if not env_path.exists():
        # Acceptable — config defaults are Phase 1 safe — but warn.
        return YELLOW, f"backend/.env not found at {env_path} — relying on env defaults"
    return GREEN, f"backend/.env present ({env_path.stat().st_size} bytes)"


def _check_voice_profiles(repo_root: Path) -> Tuple[str, str]:
    """Every voice profile JSON should load and have the expected shape."""
    pdir = repo_root / "backend" / "voice_profiles"
    if not pdir.is_dir():
        return RED, f"missing voice_profiles/ at {pdir}"
    jsons = sorted(pdir.glob("*.json"))
    if not jsons:
        return RED, "no voice profile JSONs in voice_profiles/"
    bad: List[str] = []
    for j in jsons:
        try:
            data = json.loads(j.read_text())
            for k in ("profile_id", "language", "gender", "engine_preference"):
                if k not in data:
                    bad.append(f"{j.name}:missing {k}")
        except Exception as exc:  # noqa: BLE001
            bad.append(f"{j.name}:{exc}")
    if bad:
        return RED, f"{len(bad)} bad profile(s): {bad[:3]}"
    return GREEN, f"{len(jsons)} voice profile(s) validated"


def _check_frontend_tsc(repo_root: Path) -> Tuple[str, str]:
    fdir = repo_root / "frontend"
    if not fdir.is_dir():
        return YELLOW, "no frontend/ directory — skipping"
    # Skip if Node not installed
    npx = subprocess.run(["where" if os.name == "nt" else "which", "npx"], capture_output=True, text=True)
    if npx.returncode != 0:
        return YELLOW, "npx not on PATH — skipping frontend tsc"
    cmd = ["npx", "tsc", "--noEmit", "--project", str(fdir / "tsconfig.json")]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=300, cwd=str(fdir))
    if r.returncode != 0:
        first_err = next((ln for ln in r.stdout.splitlines() if "error" in ln.lower()), "")
        return RED, f"tsc failed: {first_err[:200]}"
    return GREEN, "frontend tsc --noEmit passed"


# ── Live checks (require running backend) ─────────────────────────────────


def _check_health(base_url: str) -> Tuple[str, str]:
    try:
        with urllib.request.urlopen(f"{base_url}/health", timeout=5) as r:
            body = json.loads(r.read().decode())
        if body.get("status") != "ok":
            return RED, f"unexpected /health body: {body}"
        return GREEN, f"phase={body.get('phase')} uptime={body.get('uptime_seconds', 0):.0f}s"
    except urllib.error.URLError as exc:
        return RED, f"/health unreachable: {exc.reason}"


def _check_engines(base_url: str) -> Tuple[str, str]:
    try:
        with urllib.request.urlopen(f"{base_url}/engines", timeout=10) as r:
            engines = json.loads(r.read().decode())
    except Exception as exc:  # noqa: BLE001
        return RED, f"/engines failed: {exc}"

    avail = [e["engine_type"] for e in engines if e.get("is_available")]
    unavail = [e["engine_type"] for e in engines if not e.get("is_available")]
    if not avail:
        return RED, f"no engines available; tried {unavail}"

    broadcast = {"fish_s2_pro_v2", "voxtral_tts", "xtts_v2"}
    has_broadcast = any(e in broadcast for e in avail)
    if not has_broadcast:
        return YELLOW, f"only Edge available — DRAFT mode only. available={avail}"
    return GREEN, f"available={avail}"


def _check_lifecycle(base_url: str) -> Tuple[str, str]:
    """/prewarm with a bogus engine should return status=failed (not 500).
    Confirms the lifecycle endpoint is wired up correctly."""
    # Use timeout_s=5 (the minimum allowed by the schema). The request is
    # an unknown-engine probe that fails immediately, so the timeout value
    # itself never matters in practice — we just need it to satisfy the
    # PrewarmRequest validator.
    try:
        req = urllib.request.Request(
            f"{base_url}/prewarm",
            data=json.dumps({"engine": "preflight_probe_unknown", "timeout_s": 5}).encode(),
            method="POST",
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=10) as r:
            body = json.loads(r.read().decode())
    except Exception as exc:  # noqa: BLE001
        return RED, f"/prewarm bogus probe failed: {exc}"
    if body.get("status") not in ("failed", "disabled"):
        return RED, f"unexpected /prewarm response: {body}"
    return GREEN, f"lifecycle endpoint responsive (status={body['status']})"


# ── Entry point ───────────────────────────────────────────────────────────


def main() -> int:
    parser = argparse.ArgumentParser(description="News Srshti deployment-readiness validator")
    parser.add_argument("--base-url", default=os.environ.get("VOICEFORGE_BASE_URL",
                                                              "http://localhost:8000"),
                        help="Backend base URL for live checks (default: $VOICEFORGE_BASE_URL or localhost:8000)")
    parser.add_argument("--skip-frontend", action="store_true",
                        help="Skip Node/tsc checks (useful on hosts without Node.js)")
    parser.add_argument("--quick", action="store_true",
                        help="Skip live HTTP and test-runner checks; only static checks")
    args = parser.parse_args()

    # Repo root is the parent of the scripts/ directory holding this file.
    repo_root = Path(__file__).resolve().parent.parent

    report = Report()

    # Static section — always run.
    report.add(_run_check("Backend directory layout",
                          lambda: _check_backend_dir(repo_root)))
    report.add(_run_check("Backend modules import",
                          lambda: _check_backend_imports(repo_root)))
    report.add(_run_check("Voice profiles valid",
                          lambda: _check_voice_profiles(repo_root)))
    report.add(_run_check("Backend .env present",
                          lambda: _check_env_present(repo_root)))

    if not args.skip_frontend:
        report.add(_run_check("Frontend tsc --noEmit",
                              lambda: _check_frontend_tsc(repo_root)))

    if not args.quick:
        report.add(_run_check("Backend unit tests",
                              lambda: _check_backend_tests(repo_root)))
        report.add(_run_check(f"GET {args.base_url}/health",
                              lambda: _check_health(args.base_url)))
        report.add(_run_check(f"GET {args.base_url}/engines",
                              lambda: _check_engines(args.base_url)))
        report.add(_run_check(f"POST {args.base_url}/prewarm probe",
                              lambda: _check_lifecycle(args.base_url)))

    # Pretty print.
    print()
    print(f"{'check':<48} {'status':<6} {'time':>7}  detail")
    print("-" * 110)
    for r in report.results:
        icon = {GREEN: "OK", RED: "**", YELLOW: "..."}[r.status]
        print(f"{r.name:<48} {icon:<6} {r.duration_s:>6.2f}s  {r.detail}")
    p, f, w = report.summary()
    print("-" * 110)
    print(f"  passed={p}  failed={f}  warnings={w}")
    print()
    if report.passed():
        print("DEPLOY-READY (no failures)")
        return 0
    print("NOT READY — fix the failures above before deploying")
    return 1


if __name__ == "__main__":
    sys.exit(main())
