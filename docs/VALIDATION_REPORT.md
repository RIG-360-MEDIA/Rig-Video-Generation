# VoiceForge Validation Report

**Generated:** 2026-05-23 15:00:09
**Phase detected:** 1
**Repo root:** `C:\Users\ASUS\OneDrive\Desktop\VoiceForge\.claude\worktrees\elegant-stonebraker-a7f434`

## Summary

| # | Layer | Result | Pass | Fail | Total | Duration |
|---|-------|--------|------|------|-------|----------|
| 1 | Structure | ✅ PASS | 77 | 0 | 77 | 0.05s |
| 2 | Backend Static (py_compile + imports) | ✅ PASS | 21 | 0 | 21 | 0.67s |
| 3 | Frontend Static (type-check + lint + build) | ✅ PASS | 3 | 0 | 3 | 20.7s |
| 4 | Backend Live (72-test suite) | ❌ FAIL | 0 | 0 | 0 | 0.0s |
| 5 | Engine Routing | ❌ FAIL | 0 | 0 | 0 | 0.0s |
| 6 | Frontend E2E (Playwright) | ⊘ SKIP | 0 | 0 | 0 | 0.0s |

❌ **Overall: FAIL** — see failures below.

## Detailed Results

### Layer 1: Structure — ✅ PASS

- **Pass/Fail:** 77/77 (0 failed)
- **Duration:** 0.05s
- **Log:** `validation_logs\layer1_structure.log`
- **Details:**
  - verify_structure.py exit code = 0
  - 77/77 checks passed

### Layer 2: Backend Static (py_compile + imports) — ✅ PASS

- **Pass/Fail:** 21/21 (0 failed)
- **Duration:** 0.67s
- **Log:** `validation_logs\layer2_backend_static.log`
- **Details:**
  - py_compile: 11/11
  - imports:    10/10

### Layer 3: Frontend Static (type-check + lint + build) — ✅ PASS

- **Pass/Fail:** 3/3 (0 failed)
- **Duration:** 20.7s
- **Log:** `validation_logs\layer3_frontend_static.log`
- **Details:**
  - type-check: PASS (exit 0)
  - lint: PASS (exit 0)
  - build: PASS (exit 0)

### Layer 4: Backend Live (72-test suite) — ❌ FAIL

_Note: Could not start/reach backend on :8000_

- **Pass/Fail:** 0/0 (0 failed)
- **Duration:** 0.0s

### Layer 5: Engine Routing — ❌ FAIL

_Note: Could not start/reach backend on :8000_

- **Pass/Fail:** 0/0 (0 failed)
- **Duration:** 0.0s

### Layer 6: Frontend E2E (Playwright) — ⊘ SKIP

_Note: --skip-e2e or --skip-frontend_

- **Pass/Fail:** 0/0 (0 failed)
- **Duration:** 0.0s

## Recommendations
- **Layer 4 (Backend Live (72-test suite))** — inspect `None`; first failing detail: `see log`
- **Layer 5 (Engine Routing)** — inspect `None`; first failing detail: `see log`

## Environment Fingerprint

- **python:** `Python 3.14.3`
- **node:** `v24.14.0`
- **npm:** `11.9.0`
- **os:** `Windows 11`
- **platform:** `Windows-11-10.0.26200-SP0`
- **repo_root:** `C:\Users\ASUS\OneDrive\Desktop\VoiceForge\.claude\worktrees\elegant-stonebraker-a7f434`
- **phase_detected:** `1`
- **env_file_exists:** `False`