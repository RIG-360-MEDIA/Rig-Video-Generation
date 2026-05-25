"""
static_check_backend.py
News Srshti — Backend Static Validation (Layer 2)

Walks server/**/*.py and:
  1. py_compile every file (catches SyntaxError)
  2. Import-smoke-tests each top-level module (catches ImportError,
     ModuleNotFoundError, side-effect errors at import time)

Prints PASS/FAIL per module. Exits 0 on full pass, 1 on any failure.

Usage:
  python scripts/static_check_backend.py
  python scripts/static_check_backend.py --json     # machine-readable output
"""

from __future__ import annotations

import sys as _sys
try:
    _sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    _sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

import importlib
import json
import os
import py_compile
import sys
import traceback
from pathlib import Path
from typing import List, Tuple

# Resolve repo root: parent of this script's folder
REPO_ROOT = Path(__file__).resolve().parent.parent
SERVER_DIR = REPO_ROOT / "server"

# Modules to import-smoke-test (top-level files in server/ + engine/*)
TOP_LEVEL_MODULES = [
    "main",
    "config",
    "profile_manager",
    "audio_validator",
]

ENGINE_MODULES = [
    "engine.base_engine",
    "engine.engine_factory",
    "engine.edge_engine",
    "engine.xtts_engine",
    "engine.voxtral_engine",
    "engine.fish_engine",
]


def _ok(label: str) -> None:
    print(f"  [OK]   [PASS] {label}")


def _bad(label: str, detail: str = "") -> None:
    suffix = f"  ({detail})" if detail else ""
    print(f"  [!!]   [FAIL] {label}{suffix}")


def compile_all_py_files() -> Tuple[int, int, List[Tuple[str, str]]]:
    """Run py_compile on every .py file under server/. Returns (passed, failed, errors)."""
    print("\n" + "=" * 60)
    print("  LAYER 2A — py_compile on server/**/*.py")
    print("=" * 60)
    passed = 0
    failed = 0
    errors: List[Tuple[str, str]] = []

    if not SERVER_DIR.exists():
        _bad(f"server/ directory exists at {SERVER_DIR}")
        return 0, 1, [("server/", "directory not found")]

    py_files = sorted(SERVER_DIR.rglob("*.py"))
    # Exclude virtualenv / cache directories defensively
    py_files = [
        p for p in py_files
        if not any(part in {"__pycache__", ".venv", "venv", "env"} for part in p.parts)
    ]

    for path in py_files:
        rel = path.relative_to(REPO_ROOT)
        try:
            py_compile.compile(str(path), doraise=True)
            _ok(str(rel))
            passed += 1
        except py_compile.PyCompileError as e:
            _bad(str(rel), str(e).split("\n")[0])
            errors.append((str(rel), str(e)))
            failed += 1
        except Exception as e:  # pragma: no cover  defensive
            _bad(str(rel), f"{type(e).__name__}: {e}")
            errors.append((str(rel), f"{type(e).__name__}: {e}"))
            failed += 1

    print(f"\n  Compiled {passed}/{passed + failed} files clean.")
    return passed, failed, errors


def import_smoke_test() -> Tuple[int, int, List[Tuple[str, str]]]:
    """Import each declared module. Returns (passed, failed, errors)."""
    print("\n" + "=" * 60)
    print("  LAYER 2B — Import smoke test")
    print("=" * 60)

    # Make `server/` the import root so `import main`, `import engine.xxx` work
    sys.path.insert(0, str(SERVER_DIR))

    passed = 0
    failed = 0
    errors: List[Tuple[str, str]] = []

    all_modules = TOP_LEVEL_MODULES + ENGINE_MODULES
    for mod in all_modules:
        try:
            # Force fresh import (in case a previous run left state)
            if mod in sys.modules:
                del sys.modules[mod]
            importlib.import_module(mod)
            _ok(f"import {mod}")
            passed += 1
        except Exception as e:
            tb_last = traceback.format_exception_only(type(e), e)[-1].strip()
            _bad(f"import {mod}", tb_last)
            errors.append((mod, tb_last))
            failed += 1

    print(f"\n  Imported {passed}/{passed + failed} modules clean.")
    return passed, failed, errors


def main() -> int:
    as_json = "--json" in sys.argv

    print("\n" + "=" * 60)
    print("  News Srshti — Backend Static Check (Layer 2)")
    print(f"  Repo root: {REPO_ROOT}")
    print("=" * 60)

    cp, cf, c_errs = compile_all_py_files()
    ip, if_, i_errs = import_smoke_test()

    total_pass = cp + ip
    total_fail = cf + if_

    print("\n" + "=" * 60)
    print("  LAYER 2 SUMMARY")
    print("=" * 60)
    print(f"  py_compile : {cp}/{cp + cf} files clean")
    print(f"  imports    : {ip}/{ip + if_} modules clean")
    print(f"  TOTAL      : {total_pass}/{total_pass + total_fail}")
    if total_fail == 0:
        print("  ✅ Layer 2 PASS")
    else:
        print(f"  ❌ Layer 2 FAIL — {total_fail} issue(s)")

    if as_json:
        # Emit a final JSON line for the orchestrator to parse
        payload = {
            "layer": 2,
            "compile_passed": cp,
            "compile_failed": cf,
            "compile_errors": c_errs,
            "import_passed": ip,
            "import_failed": if_,
            "import_errors": i_errs,
            "total_pass": total_pass,
            "total_fail": total_fail,
            "ok": total_fail == 0,
        }
        print("---JSON-RESULT-BEGIN---")
        print(json.dumps(payload, indent=2))
        print("---JSON-RESULT-END---")

    return 0 if total_fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
