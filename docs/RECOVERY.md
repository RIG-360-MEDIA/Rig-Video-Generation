# News Srshti — Disaster Recovery Runbook

> Created 2026-05-29 after the TRIJYA-7 conference-room server was wiped
> (scheduled downtime) and the networking moved from **Tailscale → NetBird**.
> This document is the single, ordered checklist to bring News Srshti back to
> exactly where it was before the wipe. Pair it with `docs/CLAUDE.md` (the full
> project brain) and the backup folder described below.

---

## 0. What survived vs. what was lost

### ✅ Safe (on the laptop — nothing to recover)
- **All source code** — `C:\NewsSrshti` git repo (clean, 194 tracked files).
- **Full git history** — bundle at
  `…\OneDrive\Desktop\NewsSrshti_RECOVERY_20260529\newsrshti_full_history_20260529.bundle`
  (verified "complete history", includes tags `srshti-v1.0.0`, `srshti-phase-5`).
  Older bundle also at `…\OneDrive\Desktop\_rebrand_backup_20260525\`.
- **Server config** — `…\NewsSrshti_RECOVERY_20260529\server.env.RECOVERED`
  (reconstructed + corrected; deploy to `C:\NewsSrshti\server\.env` on TRIJYA-7).
- **All backend `.py` snapshots** — `_rebrand_backup_20260525\phase6_remote_snapshot\`.
- **The entire NewsForge / script-generation layer** — runs only on the laptop
  (Gemini/Groq/OpenRouter/Cerebras keys in the gitignored `frontend/.env.local`).
  Untouched by the wipe.
- **`anchor_male_en` reference voice** — `backend/reference_audio/` + backup folder.

### ❌ Lost from TRIJYA-7 (rebuildable — see steps below)
| Item | How to restore | Cost |
|---|---|---|
| Fish S2 Pro V2 weights (~9 GB), Voxtral model, XTTS cache | Re-download (HuggingFace) | Free, time |
| WSL2 venvs (`voiceforge_env`, `s2pro_env`) + fish-speech source | `scripts/setup_*_wsl2.sh` | Time |
| 6 `NewsSrshti*` scheduled tasks + `.bat` files | `setup_trijya7.ps1` | Minutes |
| `server/.env` | Copy `server.env.RECOVERED` | Instant |
| Tailscale identity / IP `100.92.126.27` / SSH key trust | NetBird re-setup (§1) | Depends on admin |
| **3 female reference voices** (`female_en`, `female_hi`, `female_hinglish`) | Re-record via Voices page, OR restore from OneDrive Recycle Bin first | Manual |

> `anchor_male_hi` and `anchor_male_hinglish` were **never recorded** — still
> pending as before the wipe, so they are not a new loss.

---

## 1. Networking — Tailscale ➜ NetBird (do this FIRST; blocks everything server-side)

The admin (Rohan) is moving the infra off Tailscale onto **NetBird** and will brief
the team on a call. Until then the server is unreachable. When it returns:

1. Install the **NetBird client** on the dev laptop; join the same NetBird network.
2. Get TRIJYA-7's **new NetBird IP** (replaces `100.92.126.27`).
3. Re-establish **SSH** to the (fresh) Windows user on TRIJYA-7: redeploy
   `C:\Users\ASUS\.ssh\voiceforge_key.pub` to the server's `authorized_keys`
   (the old trust was wiped). Confirm: `ssh -i voiceforge_key <user>@<netbird-ip>`.
4. Re-expose backend ports over NetBird + Windows Firewall: **8000** (FastAPI),
   **8091** (Voxtral), **8093** (Fish S2 Pro V2).
5. Point the frontend at the new IP — set in `frontend/.env.local`:
   `NEXT_PUBLIC_NEWSRSHTI_URL=http://<netbird-ip>:8000`
   (NOTE: the client reads `NEXT_PUBLIC_NEWSRSHTI_URL`, **not** the old
   `NEXT_PUBLIC_VOICEFORGE_URL` — this was already fixed on 2026-05-29.)

> The **backend code needs no IP edits** — it uses `localhost` + env vars only.
> The IP lives solely in `frontend/.env.local`. One line to switch.

---

## 2. Server base reinstall (on the wiped / new TRIJYA-7)

1. Install: Python 3.10+, Node 18+, **WSL2 + Ubuntu**, NVIDIA driver + CUDA 12.1,
   NetBird, OpenSSH server.
2. Create the project root `C:\NewsSrshti\` and deploy the repo there
   (clone from the laptop, or `git clone` once a remote exists — see §6).
   On TRIJYA-7 the backend folder is named `server\` (the laptop repo calls it
   `backend\`); mirror the deployed layout the engines expect.
3. Drop in `server\.env` from `server.env.RECOVERED`.

---

## 3. Engines (Phase 2 — GPU, in WSL2)

1. Create venvs + install deps:
   - `bash /mnt/c/NewsSrshti/scripts/setup_voxtral_wsl2.sh`
   - `bash /mnt/c/NewsSrshti/scripts/setup_fish_wsl2.sh`
   - In the backend venv: `pip install -r server/requirements.txt`
     and `pip install "scipy>=1.12.0"` (needed for the polyphase resampler).
2. Re-download models (free):
   - Fish S2 Pro V2 → `~/fish-speech-s2pro/checkpoints/s2-pro/` (~9 GB)
   - Voxtral `mistralai/Voxtral-4B-TTS-2603` (pulled by vLLM-Omni on first run)
   - XTTS v2 auto-downloads on first use (~4 GB)
3. VRAM budget (RTX 4090, 24 GB): Voxtral ~12 GB + Fish S2 Pro V2 ~6–8 GB.
   **Start Voxtral first, then Fish S2 Pro V2.** Do NOT start Fish 1.5 (8092).
   Respect the shared-tenant rule — if VRAM is occupied by others, **wait**.

---

## 4. Scheduled tasks + startup

1. Re-register the 6 `NewsSrshti*` tasks: run `setup_trijya7.ps1`
   (creates `NewsSrshtiBackend` + `launch_backend.bat`). Confirm with
   `schtasks /Query /TN NewsSrshtiBackend`.
2. Backend entry point (`launch_backend.bat`):
   ```
   @echo off
   wsl -d Ubuntu -- bash -c "source /home/admi/voiceforge_env/bin/activate && cd /mnt/c/NewsSrshti/server && python3 -m uvicorn main:app --host 0.0.0.0 --port 8000 >> /home/admi/voiceforge.log 2>&1"
   ```
3. Start GPU engines (2 WSL2 terminals): `start_voxtral.sh`, then `~/start_s2pro_bg.sh`.

---

## 5. Voices + verification

1. Restore reference audio into `server/reference_audio/`:
   - `anchor_male_en_reference.wav` — already have it (copy from backup).
   - `anchor_female_en`, `anchor_female_hi`, `anchor_female_hinglish` — re-record
     via the **Voices page** (15–30 s clean speech), or restore from OneDrive first.
2. Smoke test:
   - `GET /health` → `{"status":"ok","phase":2}`
   - `GET /engines` → 4 engines (edge_tts, xtts_v2, voxtral_tts, fish_s2_pro_v2)
   - `POST /generate` (anchor_male_en) → 200, `audio/wav`, `X-Engine-Used: fish_s2_pro_v2`
3. Run the suites: `python scripts/test_phase1_backend.py` (72 tests) + preflight.

---

## 6. Hardening (do regardless of the wipe — removes the single-point-of-failure)

- **Add a git remote** (private GitHub) and push. The project currently lives only
  on this laptop + local bundles. `.env*` and `reference_audio/*.wav` are gitignored,
  so no secrets leave. This is the most important durability fix.
- Keep the dated recovery bundle in OneDrive refreshed after major work
  (`git bundle create <path> --all`).
- The recorded reference voices are **not** in git (gitignored, binary). Keep an
  explicit backup copy of `backend/reference_audio/*.wav` whenever new ones are added.

---

## Quick reference — known-good values

| Thing | Value |
|---|---|
| Project root (laptop & server) | `C:\NewsSrshti\` |
| Backend port | 8000 |
| Voxtral / Fish S2 Pro V2 ports | 8091 / **8093** (NOT 8092 — that's retired Fish 1.5) |
| Frontend backend-URL var | `NEXT_PUBLIC_NEWSRSHTI_URL` |
| Old (dead) Tailscale IP | `100.92.126.27` → replaced by NetBird IP (TBD) |
| WSL2 venv (do not rename) | `/home/admi/voiceforge_env` |
| Backup folder | `…\OneDrive\Desktop\NewsSrshti_RECOVERY_20260529\` |
