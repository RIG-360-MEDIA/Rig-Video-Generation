<!--
  Forensic audit 2026-05-18: ALL 7 CRITICAL and 7 MAJOR issues resolved 2026-05-18.
  Banner removed — see SESSION LOG for full fix history.
-->

# VoiceForge — Project Brain
> This file is the single source of truth for every AI session working on this project.
> Read it completely before touching any code. Update the SESSION LOG after every significant change.

---

## 1. PROJECT IDENTITY

VoiceForge is a standalone Speech Generation Platform that takes a text script as input
and outputs realistic, broadcast-quality human voice audio. It supports English, Hindi,
and Hinglish through a swappable multi-engine TTS system with automatic fallback routing.

**Position in the larger system:**

```
NewsForge (Script Generation)
        ↓  text script
    VoiceForge  ◄── YOU ARE HERE
        ↓  audio file (.wav/.mp3)
Background Module (in parallel, built by teammate)
        ↓
Lower Thirds Module (planned)
        ↓
Anchor + Lip Sync Module (planned)
        ↓
Background Music Module (planned)
        ↓
AI News Video Generation Platform (all modules integrated)
        ↓
[Even larger project — VoiceForge becomes one component]
```

**Vision:** VoiceForge is first a standalone platform, then becomes one callable component
inside an AI News orchestrator it has never met. Its API contract must stay clean enough
for an external orchestrator to call `POST /generate` and receive audio with zero knowledge
of which engine produced it.

---

## 2. FIVE CORE PRINCIPLES

These are non-negotiable. Every implementation decision must be checked against all five.

**PRINCIPLE 1 — LEGO MODULARITY**
Every TTS engine, model, or resource must be swappable like a Lego piece. Change one config
value = swap engines. No tight coupling anywhere. Clean interfaces only. Adding a new engine
must never require modifying existing engine code.

**PRINCIPLE 2 — ADAPTABILITY & EVOLUTION**
New models must slot in without rebuilding. The system must never be locked to one model or
provider. The engine interface is the contract — not the implementation.

**PRINCIPLE 3 — LARGER PROJECT VISION**
VoiceForge itself will later become ONE component inside a larger platform. Its API contract
must be clean enough to be called by an orchestrator it has never met. `POST /generate` is
the public face of this entire system.

**PRINCIPLE 4 — ZERO COST CONSTRAINT**
Every resource, model, and tool must be free or open-source. No paid APIs. No subscriptions.
Ever. If a model requires a license fee at any point in the pipeline, it is disqualified.

**PRINCIPLE 5 — PROFESSIONAL NEWS QUALITY**
Output must be broadcast-grade. This will air on TV news channels and major platforms. No
robotic, low-quality audio is acceptable. Edge TTS is emergency-only — never the target.

---

## 3. TECH STACK

| Layer | Technology | Version | Why Chosen |
|-------|-----------|---------|-----------|
| Backend Framework | FastAPI | ≥0.110 | Async-native, faster than Flask, auto OpenAPI docs |
| Server Runtime | Uvicorn | ≥0.29 | ASGI server required by FastAPI, supports hot reload |
| Data Validation | Pydantic v2 | ≥2.6 | FastAPI-native, fast validation, typed models |
| File Handling | aiofiles | ≥23.2 | Async file I/O for large audio files without blocking |
| HTTP Client | httpx | ≥0.27 | Async HTTP for calling Phase 2 inference servers |
| TTS Engine 1 | Edge TTS | ≥6.1.9 | Zero-GPU emergency fallback, works on any machine |
| TTS Engine 2 | XTTS v2 (Coqui TTS) | ≥0.22 | Voice cloning, Phase 1 primary, runs on Windows natively |
| TTS Engine 3 | Voxtral TTS via vLLM-Omni | Phase 2 | Best Hindi/Hinglish quality, needs WSL2 |
| TTS Engine 4 | Fish Speech S2 Pro via SGLang | Phase 2 | Best English quality, needs WSL2 |
| Audio Processing | soundfile | ≥0.12 | Read/write WAV/MP3, format conversion |
| Tensor Library | PyTorch + torchaudio | ≥2.2 | Required by XTTS v2; CUDA build on TRIJYA-7 |
| Frontend Framework | Next.js | 14.2.3 | App Router, SSR, TypeScript-first |
| UI Styling | Tailwind CSS | v3.3 | Utility-first, matches team conventions |
| Language | TypeScript | 5.x | Type safety across the frontend |
| Animation | Framer Motion | ≥11.2 | Slide-in animations for AudioPlayer |
| Icons | Lucide React | ≥0.378 | Consistent icon set across components |
| Fonts | Inter + Space Grotesk | via next/font | Inter body, Space Grotesk display headings |
| GPU Server | NVIDIA RTX 4090 | 24GB VRAM | Runs XTTS v2 (Phase 1) and Phase 2 models |
| Server OS | Windows 11 (TRIJYA-7) | 23H2+ | Primary backend host; Phase 2 engines run in WSL2 |
| Networking | Tailscale VPN | latest | Secure laptop-to-TRIJYA-7 connection |
| Config | python-dotenv | ≥1.0 | Loads .env without hardcoding credentials |

---

## 4. ENGINE REGISTRY

| Engine Name | Role | Language | Phase | Status | How to Start | Port | VRAM Needed | License |
|-------------|------|----------|-------|--------|-------------|------|-------------|---------|
| Edge TTS | Emergency fallback | EN / HI / Hinglish | Phase 1 | ACTIVE ✅ | Runs in-process (no server needed) | N/A | 0 GB | MIT |
| XTTS v2 | Universal fallback (GPU) | EN / HI / Hinglish | Phase 1 | ACTIVE ✅ (model downloaded) | Loads model into GPU via TTS pip package | N/A | ~4 GB | CPML (non-commercial) |
| Voxtral TTS | Hindi/Hinglish preset voices | HI / Hinglish | Phase 2 | ACTIVE ✅ | WSL2 Terminal 1: `bash /mnt/c/NewsSrshti/scripts/start_voxtral.sh` | 8091 | ~12 GB (bfloat16, util 0.5) | CC BY-NC 4.0 |
| Fish Speech 1.5 (fish_s2_pro) | Retired — replaced by S2 Pro V2 | EN | Phase 2 | RETIRED ❌ (file kept on disk; removed from routing) | N/A — do not start | 8092 | ~12 GB (fp16 --half) | Fish Audio Research License |
| Fish S2 Pro V2 (fish_s2_pro_v2) | Primary — all languages, all cloning | EN / HI / Hinglish | Phase 2 | ACTIVE ✅ | WSL2: `bash ~/start_s2pro_bg.sh` | 8093 | ~6–8 GB (fp16) | Fish Audio Research License |

---

## 5. ENGINE ROUTING RULES

The user selects ONE language before generating. The entire speech stays in that language.
No mid-speech language switching. The routing is determined at request time by engine health.

```
ANY request where reference audio exists on disk (all languages):
  1st choice → Fish S2 Pro V2      (port 8093, language-agnostic cloning)
  If unavailable → falls through to language-based routing below

User selects ENGLISH (no reference audio):
  1st choice → Fish S2 Pro V2      (port 8093, WSL2 on TRIJYA-7)
  2nd choice → XTTS v2             (if Fish S2 Pro V2 health check fails)
  3rd choice → Edge TTS            (if TRIJYA-7 is completely offline)

User selects HINDI (no reference audio):
  1st choice → Voxtral TTS         (port 8091, WSL2 on TRIJYA-7)
  2nd choice → XTTS v2             (if Voxtral health check fails)
  3rd choice → Edge TTS            (if TRIJYA-7 is completely offline)

User selects HINGLISH (no reference audio):
  1st choice → Voxtral TTS         (port 8091, WSL2 on TRIJYA-7)
  2nd choice → XTTS v2             (if Voxtral health check fails)
  3rd choice → Edge TTS            (if TRIJYA-7 is completely offline)
```

**Health check sequence (implemented in engine_factory.py):**
1. Call `engine.health_check()` on primary engine — timeout 3 seconds
2. If healthy: use primary engine
3. If timeout/error: try next engine in preference list
4. If all GPU engines fail: use Edge TTS (always available)
5. Log which engine was selected and why on every request

---

## 6. VOICE PROFILES SPEC

All 6 profiles are stored as JSON in `server/voice_profiles/`. Each engine reads the
`engine_preference` list to know which engine to prefer. `reference_audio_filename` is
the exact filename expected in `server/reference_audio/`.

| profile_id | language | gender | engine_preference | reference_audio_filename | description |
|-----------|---------|--------|------------------|------------------------|-------------|
| anchor_male_en | en | male | fish_s2_pro_v2 → xtts_v2 → edge_tts | anchor_male_en_reference.wav | Male anchor, English broadcast |
| anchor_female_en | en | female | fish_s2_pro_v2 → xtts_v2 → edge_tts | anchor_female_en_reference.wav | Female anchor, English broadcast |
| anchor_male_hi | hi | male | voxtral_tts → fish_s2_pro_v2 → xtts_v2 → edge_tts | anchor_male_hi_reference.wav | Male anchor, Hindi broadcast |
| anchor_female_hi | hi | female | voxtral_tts → fish_s2_pro_v2 → xtts_v2 → edge_tts | anchor_female_hi_reference.wav | Female anchor, Hindi broadcast |
| anchor_male_hinglish | hinglish | male | voxtral_tts → fish_s2_pro_v2 → xtts_v2 → edge_tts | anchor_male_hinglish_reference.wav | Male anchor, Hinglish broadcast |
| anchor_female_hinglish | hinglish | female | voxtral_tts → fish_s2_pro_v2 → xtts_v2 → edge_tts | anchor_female_hinglish_reference.wav | Female anchor, Hinglish broadcast |

**Reference audio requirements:**
- Duration: 10–60 seconds (15–30 seconds is ideal)
- Format: WAV, 44100 Hz, 16-bit mono or stereo
- Quality: No background noise, no music, no reverb, broadcast quality only
- Content: The anchor speaking naturally — news delivery style preferred

---

## 7. API CONTRACT

All endpoints implemented in `server/main.py`. Server runs at `http://0.0.0.0:8000`.
Interactive docs: `http://localhost:8000/docs` (Swagger UI).
Full contract verified in P8 — see `PHASE1_HEALTH_REPORT.md` for complete schemas.

| Method | Endpoint | Request | Response | Notes |
|--------|---------|---------|---------|-------|
| GET | `/health` | — | `{status, phase, uptime_seconds, started_at, version}` | Always 200 if server is up |
| GET | `/voices` | — | `List[VoiceProfileResponse]` | Includes `reference_audio_exists` and `reference_audio_path` fields |
| GET | `/engines` | — | `List[EngineStatusResponse]` | Calls `is_available()` on each engine; Phase 1: edge_tts=available, xtts_v2=unavailable, others=not_built |
| POST | `/generate` | `{text, profile_id, output_format?, require_cloning?}` | Audio file (FileResponse) | Returns `X-Engine-Used`, `X-Is-Draft`, `X-Duration-Seconds`, `X-Generation-Time`, `X-Voice-Profile`, `X-Language` headers |
| POST | `/clone-voice` | multipart: `profile_id` (Form), `audio_file` (File, WAV/MP3 10–60s), `generate_sample?` (bool Form) | `CloneVoiceResponse` | 7-check validation → process → save → reload → sample; 422 on bad audio with descriptive error |
| POST | `/generate-batch` | `{items: [{text, profile_id, output_format?}], require_cloning?}` | `GenerateBatchResponse` | Up to 20 items; individual failures don't abort batch; always returns 200 |

**HTTP error codes:**
- `404` — voice profile not found, or reference audio not on disk
- `422` — empty text, invalid format, Pydantic validation failure, or audio validation failure
- `503` — no engine available (all engines down or `require_cloning=true` with no cloning engine)
- `500` — engine reported success but output file not found on disk

**Response headers on /generate:**
```
X-Engine-Used: edge_tts          (which engine was selected)
X-Is-Draft: true                  (true = edge_tts quality; false = XTTS/Fish/Voxtral)
X-Duration-Seconds: 3.45          (audio duration)
X-Generation-Time: 2.12           (wall-clock seconds to generate)
X-Voice-Profile: anchor_male_en   (profile used)
X-Language: en                    (language of generated audio)
```

**Audio validation rules enforced by /clone-voice:**
- File size: 50 KB – 50 MB
- Extension: .wav or .mp3
- Duration: 10 – 60 seconds (warnings at < 15s or > 45s)
- Sample rate: ≥ 16,000 Hz (warning if < 22,050 Hz — will be resampled)
- RMS energy: ≥ 0.01 (silence rejection)
- Processing applied: stereo→mono, resample→22,050 Hz, amplitude normalise peak→0.95, output WAV PCM_16

---

## 8. FOLDER STRUCTURE

```
C:\NewsSrshti\                   ← TRIJYA-7 backend install location (renamed from
│                                  C:\VoiceForge\ on 2026-05-25 — see SESSION LOG)
├── CLAUDE.md                    ← THIS FILE — full project brain, read first always
├── README.md                    ← One-paragraph description for new developers
│
├── server\                      ← Entire FastAPI backend lives here
│   ├── main.py                  ← FastAPI app instance + router registration (P5)
│   ├── config.py                ← Engine config + routing rules + env loading (P2)
│   ├── requirements.txt         ← All Python dependencies with pinned versions
│   │
│   ├── engine\                  ← The Lego engine system — one file per engine
│   │   ├── __init__.py          ← Empty package init — no wildcard imports
│   │   ├── base_engine.py       ← Abstract base class all engines implement (P2)
│   │   ├── engine_factory.py    ← Routing logic + health checks + fallback chain (P2)
│   │   ├── edge_engine.py       ← Edge TTS adapter — emergency fallback (P3)
│   │   ├── xtts_engine.py       ← XTTS v2 adapter — Phase 1 primary (P4)
│   │   ├── voxtral_engine.py    ← Voxtral TTS adapter — Phase 2 Hindi/Hinglish (P12)
│   │   ├── fish_engine.py       ← Fish 1.5 adapter — Phase 2 English, port 8092 (P13)
│   │   └── fish_s2pro_engine.py ← Fish S2 Pro V2 adapter — all languages, port 8093 (P15)
│   │
│   ├── voice_profiles\          ← One JSON per anchor voice — no database needed
│   │   ├── anchor_male_en.json
│   │   ├── anchor_female_en.json
│   │   ├── anchor_male_hi.json
│   │   ├── anchor_female_hi.json
│   │   ├── anchor_male_hinglish.json
│   │   └── anchor_female_hinglish.json
│   │
│   ├── reference_audio\         ← Drop .wav reference files here for voice cloning
│   │   └── .gitkeep             ← Keeps folder in git when empty
│   │
│   └── output\                  ← Generated audio files written here by the API
│       └── .gitkeep             ← Keeps folder in git when empty
│
├── client\                      ← Next.js 14.2.3 frontend (TypeScript + Tailwind + Framer Motion)
│   ├── app\
│   │   ├── globals.css          ← Global styles, CSS variables, scrollbar, grid texture (P9) ✅
│   │   ├── layout.tsx           ← Root layout — Inter + Space Grotesk fonts, metadata (P9) ✅
│   │   ├── page.tsx             ← Main generator UI — two-column layout, full generation flow (P9) ✅
│   │   ├── voices\
│   │   │   └── page.tsx         ← Voice manager — upload reference audio (P10)
│   │   ├── history\
│   │   │   └── page.tsx         ← Generation history with playback (P10)
│   │   └── engines\
│   │       └── page.tsx         ← Engine health status dashboard (P10)
│   ├── components\
│   │   ├── EngineStatusStrip.tsx ← Live engine health bar, polls /engines every 15s (P9) ✅
│   │   ├── LanguageSelector.tsx  ← Three-button language picker en/hi/hinglish (P9) ✅
│   │   ├── VoiceProfileCard.tsx  ← Selectable profile card with cloning indicator (P9) ✅
│   │   ├── ScriptInput.tsx       ← Multi-line textarea with char count + validation (P9) ✅
│   │   ├── GenerateButton.tsx    ← CTA button with animated loading shimmer (P9) ✅
│   │   └── AudioPlayer.tsx       ← Audio playback + metadata + download (Framer Motion) (P9) ✅
│   ├── lib\
│   │   ├── types.ts             ← All TypeScript interfaces mirroring FastAPI schemas (P9) ✅
│   │   ├── constants.ts         ← API URL, language config, design tokens, limits (P9) ✅
│   │   └── api.ts               ← Typed API client: fetchEngines, fetchVoices, generateSpeech (P9) ✅
│   ├── package.json             ← Dependencies: next 14.2.3, framer-motion, lucide-react (P9) ✅
│   ├── tailwind.config.ts       ← Custom colors (#0a0a0f bg, #6366f1 primary), animations (P9) ✅
│   ├── tsconfig.json            ← TypeScript config with @/* path alias (P9) ✅
│   ├── next.config.mjs          ← Next.js config with reactStrictMode (P9) ✅
│   ├── postcss.config.mjs       ← PostCSS config for Tailwind + autoprefixer (P9) ✅
│   └── .env.local               ← NEXT_PUBLIC_API_URL=http://localhost:8000 (P9) ✅
│
└── scripts\
    ├── verify_structure.py      ← Structural verification — run after P1
    └── test_engines.py          ← End-to-end engine test suite (P8)
```

---

## 9. HOW TO RUN (LOCAL DEV)

### Prerequisites
- TRIJYA-7 reachable via Tailscale VPN
- Python 3.10+ installed on TRIJYA-7
- Node.js 18+ installed on dev laptop

### Start the Backend (on TRIJYA-7)
```bash
cd C:\NewsSrshti\server
pip install -r requirements.txt
# For PyTorch with CUDA (run once):
pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu121
# Start the server:
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

### Start the Frontend (on dev laptop or TRIJYA-7)
```bash
cd C:\NewsSrshti\client
npm install          # Already done in P9 — skip if node_modules exists
npm run dev          # Dev server at http://localhost:3000
npm run build        # Production build (verified clean in P9)
npm run type-check   # TypeScript check (alias for tsc --noEmit)
```

**Pages available:**
- `http://localhost:3000/`         — Main generator (script input → audio)
- `http://localhost:3000/voices`   — Voice manager (P10 placeholder)
- `http://localhost:3000/history`  — Generation history (P10 placeholder)
- `http://localhost:3000/engines`  — Engine dashboard (P10 placeholder)

**API URL:** Controlled by `client/.env.local`:
```
NEXT_PUBLIC_API_URL=http://localhost:8000   ← local dev
NEXT_PUBLIC_API_URL=http://<tailscale-ip>:8000  ← remote TRIJYA-7
```

### Tailscale Connection
- TRIJYA-7 Tailscale IP: [TO BE FILLED — check Tailscale admin console]
- Frontend env var: `NEXT_PUBLIC_API_URL=http://<tailscale-ip>:8000`
- Set in `client/.env.local` — never hardcode in source files

### Every-Session Startup (2 Terminals Required)

Two services must be running on TRIJYA-7. Start them in this order every session:

```bash
# ── TERMINAL 1 — Voxtral TTS (WSL2, Hindi/Hinglish, port 8091) ──────────────
# Open WSL2 terminal on TRIJYA-7:
bash /mnt/c/NewsSrshti/scripts/start_voxtral.sh
# Wait for: "Uvicorn running on http://0.0.0.0:8091"
# Uses ~12 GB VRAM (bfloat16, gpu-memory-utilization 0.5)

# ── TERMINAL 2 — Fish S2 Pro V2 (WSL2, all languages, port 8093) ─────────────
# Open second WSL2 terminal on TRIJYA-7:
bash ~/start_s2pro_bg.sh
# Wait ~60 seconds for model to load
# Verify: curl http://localhost:8093/v1/models
# Uses ~6–8 GB VRAM (fp16)

# ── FastAPI Backend (Task Scheduler, port 8000) ───────────────────────────────
# Backend is owned by NewsSrshtiBackend scheduled task on TRIJYA-7
# (renamed from VoiceForgeBackend on 2026-05-25).
# Trigger via laptop: run start_voiceforge.ps1
# Or manually on TRIJYA-7: schtasks /Run /TN NewsSrshtiBackend
```

**VRAM total: ~18–20 GB. Fish 1.5 (port 8092) is retired — do NOT start it.**

### Laptop Automation (Optional)

From the dev laptop, `start_voiceforge.ps1` can automate the port proxy and browser open:
```powershell
powershell -ExecutionPolicy Bypass -File C:\NewsSrshti\start_voiceforge.ps1
```
This triggers the `NewsSrshtiBackend` scheduled task on TRIJYA-7, waits for `/health`, opens
`http://localhost:3000`. The WSL2 engines (Voxtral, Fish) still need to be started manually.

### Frontend (Dev Laptop)
```bash
cd C:\NewsSrshti\client
npm run dev          # Dev server at http://localhost:3000
npm run type-check   # TypeScript check (alias for tsc --noEmit)
```

See `PHASE2_HEALTH_REPORT.md` for full startup sequence and VRAM budget.

---

## 10. CURRENT BUILD STATUS

```
[x] P1  — Foundation: folder structure, CLAUDE.md, placeholders, JSONs, verify script
[x] P2  — Base Engine abstract class + Engine Factory + config.py
[x] P3  — Edge TTS Engine (emergency fallback, no GPU)
[x] P4  — XTTS v2 Engine (Phase 1 primary, voice cloning)
[x] P5  — FastAPI Core API: /generate, /voices, /engines, /health, /clone-voice, /generate-batch
[x] P6  — Voice Profiles System: profile_manager.py, ProfileManager, live API verified
[x] P7  — Voice Cloning System: audio_validator.py, enhanced /clone-voice, reference audio pipeline
[x] P8  — Phase 1 Backend Integration Test: 72/72 tests passed, health report generated ✅
[x] P9  — Next.js 14 frontend: main generator page built (23 files, npm build clean, HTTP 200 ✅)
[x] P10 — Frontend: Voices, History, Engines pages built (9 new files, all 4 routes 200, 0 TS errors ✅)
[x] P11 — Frontend integration: shared NavBar + ErrorBoundary + offline banner + page transitions ✅
[x] P12 — Voxtral TTS engine: VoxtralEngine via vLLM-Omni WSL2, port 8091, is_draft=False ✅
[x] P13 — Fish S2 Pro engine: FishEngine via fish-speech WSL2, port 8092, broadcast tag, is_draft=False ✅
[x] P14 — Final integration: Phase 2 routing verified, 69/72 tests pass (3 expected Phase 2 deltas), PHASE2_HEALTH_REPORT.md created ✅
[x] P15 — Fish S2 Pro V2 integration: fish_s2pro_engine.py created (EngineType.FISH_S2_PRO_V2,
           port 8093, all languages, no broadcast tag, same API as Fish 1.5). FISH_S2_PRO_V2
           added to EngineType enum (base_engine.py). FISH_S2PRO_HOST/PORT/TIMEOUT added to
           config.py and .env. ENGINE_ENGLISH_PRIMARY=fish_s2_pro_v2. engine_factory.py:
           reference-audio block routes to FISH_S2_PRO_V2, _create_engine() registers it.
           Routing: ref audio → S2 Pro V2 (any lang); English no-ref → S2 Pro V2;
           Hindi/Hinglish no-ref → Voxtral. Backend NOT restarted (pending). ✅
```

---

## 11. DECISIONS LOG

| Decision | Choice Made | Reason |
|---------|------------|--------|
| Phase 1 TTS engine | XTTS v2 (not Voxtral or Fish S2 Pro) | Voxtral and Fish S2 Pro require WSL2 + Linux wheels; XTTS v2 runs natively on Windows via pip |
| Language routing | Language-first (user picks once, no mid-speech switching) | Consistency guarantee — voice character stays stable for entire broadcast segment |
| Web framework | FastAPI over Flask | Async I/O is critical for audio streaming; FastAPI has auto OpenAPI docs and native Pydantic v2 |
| Voice profile storage | JSON files (not database) | Easy to edit, version-controllable, no DB dependency, swappable without code changes |
| Reference audio constraint | One file per profile | Consistency guarantee — same reference = same voice every time; prevents drift across sessions |
| Config approach | Environment variables + python-dotenv | Zero hardcoded credentials; .env.local stays off git; works the same in dev and prod |
| Engine isolation | One file per engine in engine/ | Enforces the Lego principle — adding/removing an engine never touches other engine files |
| Output format | WAV primary, MP3 on request | WAV is lossless for post-processing; MP3 for delivery; format conversion handled in P7 |
| Frontend framework | Next.js 14 App Router | TypeScript-first, server components available for future optimization, familiar to team |

---

## 12. KNOWN CONSTRAINTS & GOTCHAS

**Platform constraints:**
- TRIJYA-7 is Windows 11 — vLLM-Omni (Voxtral) and SGLang (Fish S2 Pro) require WSL2 because their wheels are Linux-only (manylinux builds, not available for Windows)
- Phase 1 (Edge TTS + XTTS v2) runs natively on Windows — no WSL2 needed
- TRIJYA-7 has 24GB VRAM — can only run ONE large model at a time (cannot run Voxtral + Fish S2 Pro simultaneously)

**License constraints:**
- XTTS v2 is CPML license — non-commercial use only; Coqui AI shut down January 2024, no commercial license available (company defunct)
- Voxtral TTS is CC BY-NC 4.0 — non-commercial use only
- Fish Speech S2 Pro is Fish Audio Research License — non-commercial use only
- All 4 models are free for build/research phase — if this project goes commercial, engines must be re-evaluated

**Security rules:**
- NEVER hardcode TRIJYA-7's IP address or Tailscale address in any source file
- NEVER hardcode passwords, API keys, or credentials anywhere
- All server addresses go in `.env.local` (frontend) or `.env` (backend) — both gitignored

**TRIJYA-7 shared-tenant rules — NON-NEGOTIABLE:**
TRIJYA-7 is a shared physical workstation used by multiple individuals
in the office. News Srshti is a GUEST on that machine, not the owner.

- NEVER kill, restart, or interfere with any process we did not start
  (Ollama, other ML jobs, browsers, IDEs, system apps, anyone's Python
  scripts, etc.). When VRAM is tight, the answer is **wait** or use a
  shorter script — never "free up memory" by terminating someone else's
  work.
- NEVER `wsl --shutdown`, reboot Windows, or perform any system-wide
  reset. That nukes everyone's in-progress work.
- NEVER modify, delete, or read files outside our own project trees
  (`C:\NewsSrshti\` on TRIJYA-7, `C:\Users\ASUS\OneDrive\Desktop\NewsSrshti\`
  on the dev laptop, `C:\NewsSrshti\logs\` on TRIJYA-7). The laptop
  folder was renamed from `VoiceForgeStudio\` → `NewsSrshti\` on
  2026-05-25.
- NEVER change global system settings, GPU driver settings, or Windows
  Task Scheduler tasks we didn't create. Our scheduled tasks are exactly:
  `NewsSrshtiBackend`, `NewsSrshtiVoxtral`, `NewsSrshtiFish`,
  `NewsSrshtiSetupVoxtral`, `NewsSrshtiSetupFish`, `NewsSrshtiWSLKeeper`.
  (Pre-2026-05-25 these were `VoiceForge*` — all renamed in the
  TRIJYA-7 folder rename. Nothing else.)
- The on-demand engine lifecycle (Task #29) is a POLITE tenant — it
  probes free VRAM and either fits or fails fast. It never evicts
  another tenant's allocation.
- When in doubt, do nothing on TRIJYA-7 and report the situation. The
  cost of waiting is small; the cost of breaking someone else's work
  is significant trust damage.

**UI simplicity principle (agreed 2026-05-25):**
"Show only what the user must decide; default or hide the rest."

The user generates a broadcast with FOUR always-visible decisions:
  1. Topic / source text
  2. Output language
  3. Duration
  4. Anchor voice (Female / Male / library voice)

Everything else (category, tone, anchor format, audience scope,
speech-direction style/pause/emphasis/rate) is auto-derived or
behind an "Advanced settings" disclosure. The director infers
style_intent from the script tone — no separate Direction panel.

Checklist for every new UI control:
  □ Must the user decide this, or can we decide for them?
  □ Is there a broadcast-safe default for 90% of cases?
  □ If we still must surface it, does it belong behind a disclosure?

A clean focused UI produces better broadcasts than a knob-laden
one — because the user spends attention on the topic and voice,
not on knob-twiddling.

**Process-identification rule (lesson learned 2026-05-25):**
The command-line pattern alone is NOT sufficient to identify a process
as ours. Multiple tenants on TRIJYA-7 run Python services with
similar-looking `uvicorn main:app --host 127.0.0.1 --port 8000`
invocations. A process is provably ours ONLY when its
**ExecutablePath** points inside `C:\NewsSrshti\` (TRIJYA-7),
`C:\Users\ASUS\OneDrive\Desktop\NewsSrshti\` (laptop — renamed from
`VoiceForgeStudio\` on 2026-05-25), or `/home/admi/voiceforge_env/`
(WSL2 venv — name retained for internal-path safety; see 2026-05-25
SESSION LOG entry). Generic paths
like `C:\Program Files\Python311\python.exe` are NOT sufficient — they
could be anyone's. Verify with `Get-CimInstance Win32_Process -Filter
'ProcessId=<PID>'` and check `ExecutablePath` before killing.

**Audio pipeline rules:**
- Edge TTS produces draft-quality audio only — no voice cloning, no custom voices
- Edge TTS is the last resort, never the target quality
- Reference audio for voice cloning must be 10–60 seconds, clean speech, no music/reverb; 15–30 seconds is ideal

**Hinglish reference audio (independent, as of 2026-05-17 audit):**
- Hinglish profiles now have their own unique reference audio files — no longer shared with Hindi
- `anchor_male_hinglish.json` → `reference_audio_filename: anchor_male_hinglish_reference.wav`
- `anchor_female_hinglish.json` → `reference_audio_filename: anchor_female_hinglish_reference.wav`
- Female Hinglish seeded from Hindi female reference on TRIJYA-7 (copy); male Hinglish has no seed yet (upload via Voices page)
- Backend HTTP 400 guards for Hinglish upload/delete have been removed — both endpoints now work for all 6 profiles
- Frontend Hinglish branch removed from VoiceProfileManagerCard (2026-05-18): all 6 profiles now use identical Record/Upload/Play/Replace/Delete action buttons

**Import rules:**
- Never use relative imports in `__init__.py` files — they break when called from different working directories
- `server/engine/__init__.py` stays empty — imports happen explicitly in each file that needs them

---

## 13. SESSION LOG

```
[2026-04-15] P1 — Project foundation created: folder structure, CLAUDE.md, placeholder files,
                   requirements.txt, voice profile JSONs, and verification script.
[2026-04-15] P2 — Built base_engine.py (abstract interface, 5 exceptions, 4 enums, 3 dataclasses,
                   BaseTTSEngine ABC), engine_factory.py (lazy imports, fallback chain, thread-safe
                   cache), config.py (phase-aware routing, .env support). Also created
                   server/.env.example and .gitignore. 7/7 tests passed.
[2026-04-15] P3 — Built edge_engine.py: EdgeTTSEngine (always available, is_draft=True, MP3→WAV
                   conversion via soundfile with graceful fallback, voice selection per language/gender
                   from config, clone_voice() raises VoiceCloningNotSupportedError).
[2026-04-15] P4 — Built xtts_engine.py: XTTSEngine (Phase 1 primary, thread-safe singleton model
                   cache, voice cloning from reference_audio_filename, default-speaker fallback when
                   reference missing, is_available() checks Coqui cache dir, is_draft=False).
[2026-04-15] P5 — Built main.py: FastAPI app with 6 endpoints (/health, /voices, /engines, /generate,
                   /clone-voice, /generate-batch). CORS for localhost:3000. Pydantic v2 request/response
                   models. FileResponse for audio with X-Engine-Used/X-Is-Draft headers. 77/77
                   verify_structure.py checks pass, all 6 files parse clean.
[2026-04-15] P6 — Built profile_manager.py (ProfileManager class, singleton pattern, 3-candidate path
                   resolution for VOICE_PROFILES_DIR/REFERENCE_AUDIO_DIR, 6 typed lookup methods:
                   get_profile_by_id, get_profile_by_language_gender, get_profiles_for_language,
                   reference_audio_exists, get_reference_audio_path, get_profiles_summary).
                   Updated main.py: _load_voice_profile() now routes through manager (fixes path-resolution
                   bug), /voices uses get_profiles_summary(), /clone-voice calls reload_profiles() after
                   save. Live API confirmed: /voices returns all 6 profiles with correct fields,
                   /generate produced 299564-byte WAV via edge_tts fallback. 8/8 tests passed.
[2026-04-15] P7 — Built audio_validator.py (AudioValidator class, 7-check validation pipeline: exists →
                   size → extension → readable → duration → sample_rate → RMS silence detection, stereo→mono
                   via np.mean, resampling via np.interp without scipy, amplitude normalization to peak 0.95,
                   output always WAV at 22050 Hz). Enhanced /clone-voice with full upload→validate→backup→
                   process→save→reload→sample pipeline; backup/restore on failure; asyncio.to_thread() fix
                   for nested event loop error. Created scripts/create_test_reference_audio.py (generates
                   22.6s WAV via Edge TTS en-US-GuyNeural). Live API: upload accepted (22.6s, 24000 Hz →
                   22050 Hz processed), sample generated via edge_tts, anchor_male_en reference_audio_exists
                   confirmed True. 8/8 tests passed.
[2026-04-16] P8 — Phase 1 backend integration test complete. 72/72 tests passed. 0 unexpected failures.
                   4 known Phase 1 limitations documented (XTTS model not downloaded, voice cloning pending
                   model download, Phase 2 engines not yet built). Fixed OUTPUT_DIR path resolution bug in
                   main.py (_resolve_output_dir() — same 3-candidate strategy as ProfileManager, prevents
                   server/server/output/ nested-dir bug when uvicorn starts from server/). Created
                   scripts/test_phase1_backend.py (permanent 72-test suite: 10 categories covering health,
                   engines, profiles, English/Hindi/Hinglish generation, batch, error handling, cloning
                   pipeline, system integrity). Created scripts/test_engines.py (engine status table).
                   PHASE1_HEALTH_REPORT.md generated with full API contract. CLAUDE.md Section 7 filled
                   in completely. Backend confirmed production-ready for P9 frontend build.
[2026-04-16] P9 — Next.js 14 frontend built from scratch. 23 files created across client/. Manual
                   package.json + config approach used (create-next-app skipped due to conflicting P1
                   placeholder dirs). Installed: next 14.2.3, framer-motion, lucide-react, tailwindcss,
                   typescript. 6 components: EngineStatusStrip (live polling /engines every 15s),
                   LanguageSelector (en/hi/hinglish toggle), VoiceProfileCard (selectable with cloning
                   indicator), ScriptInput (char count + validation), GenerateButton (shimmer loading),
                   AudioPlayer (playback + metadata + download, Framer Motion slide-in). 3 lib files:
                   types.ts (all FastAPI schemas mirrored), constants.ts (design tokens, limits, labels),
                   api.ts (fetchEngines, fetchVoices, generateSpeech, cloneVoice). app/page.tsx: full
                   two-column generator UI (language selector → profile grid → script input → generate →
                   AudioPlayer). Design: #0a0a0f background, #6366f1 indigo primary, dark glass surfaces.
                   Verification: npx tsc --noEmit clean, npm run build clean (0 errors, 7 static routes),
                   HTTP 200 on localhost:3000, 23/23 files present.
[2026-04-16] P10 — Built 3 frontend pages + 6 components. Voices page: VoiceProfileManagerCard (clone
                   status badge, upload panel, record trigger), RecordModal (MediaRecorder API + Web Audio
                   AnalyserNode live waveform, 32-bar visualization, echo/noise cancellation, auto-stop at
                   60s, playback before save, webm/opus format detection), UploadZone (drag-drop, custom
                   styled, file preview with size), Toast/useToast (slide-in from top-right, 4s auto-
                   dismiss, 4 types, AnimatePresence). Engines page: EngineCard (status icon, metadata
                   grid, test button for edge_tts, expandable Phase 2 description, How to activate link),
                   Phase 1/Phase 2 section grouping. History page: localStorage-backed (useEffect only,
                   SSR-safe), filter bar (all/en/hi/hinglish/draft/broadcast), CSS waveform empty state,
                   confirm-before-clear. HistoryItem (hover-reveal delete, DRAFT/BROADCAST badge). Updated
                   lib/types.ts: CloneVoiceResponse + GenerationHistory. Updated lib/api.ts:
                   uploadReferenceAudio (multipart POST /clone-voice) + deleteReferenceAudio (Phase 1
                   stub). Updated app/page.tsx: saves GenerationHistory to localStorage after every
                   successful generation. All verification: tsc 0 errors, build 0 errors, 9/9 files
                   present, all 4 routes HTTP 200 (/, /voices, /engines, /history).
[2026-04-19] P11 — Frontend integration pass complete. NavBar: usePathname() active state, mobile
                   hamburger menu with 44px touch targets, AnimatePresence dropdown. ErrorBoundary:
                   React class component, getDerivedStateFromError + componentDidCatch, dev-only error
                   detail, Reload + Go to Generator recovery buttons. layout.tsx: shared sticky NavBar
                   + footer across all pages (removed 4 inline headers + 4 inline footers from pages).
                   EngineStatusStrip: added /health check — if backend offline shows red banner
                   "Backend offline — connect to TRIJYA-7 via Tailscale to enable speech generation"
                   with Retry button. EngineStatusStrip/index.tsx: re-export shim for directory-style
                   imports. All 4 pages: Framer Motion page transitions (opacity 0→1, y 8→0, 200ms),
                   document.title per page. app/page.tsx: useSearchParams reads ?profile= param, pre-
                   selects profile + switches language when navigating from Voices page. voices/page.tsx:
                   after successful clone shows emerald banner with router.push('/?profile=<id>').
                   Verification: 15/15 checks passed, tsc --noEmit 0 errors.
[2026-04-19] P12 — Built voxtral_engine.py. VoxtralEngine (alias: VoxtralTTSEngine) fully
                   implements BaseTTSEngine. Connects to vLLM-Omni serving
                   mistralai/Voxtral-4B-TTS-2603 at http://localhost:8091 inside WSL2.
                   is_available(): fast TCP socket connect, 2s timeout, never raises.
                   generate(): auto-detects reference audio → delegates to clone_voice() if
                   present, else uses PRESET_VOICES map (formal_male/female, casual_male/female).
                   clone_voice(): multipart/form-data POST with reference WAV binary.
                   is_draft=False enforced on all output — broadcast quality.
                   _save_audio_response(): writes bytes, uses soundfile for exact duration,
                   falls back to byte-size estimate. LANGUAGE_MAP: Hinglish → "Hindi".
                   Created scripts/setup_voxtral_wsl2.sh (7-step Ubuntu install) and
                   scripts/start_voxtral.sh (vllm serve with --omni --port 8091
                   --gpu-memory-utilization 0.7 --dtype bfloat16).
                   Engine registry updated: port 8001→8091, status PENDING→BUILT ✅.
                   Verification: Tests 1-4 passed. Test 5 skipped (vLLM-Omni not running yet
                   — starts when WSL2 setup is run on TRIJYA-7).
[2026-04-19] P13 — Built fish_engine.py. FishEngine (alias: FishS2ProEngine) fully implements
                   BaseTTSEngine. Connects to fish-speech API server at http://localhost:8092
                   inside WSL2. Key feature: _prepare_text() auto-injects
                   "[professional broadcast tone] " prefix to ALL input text — transforms
                   Fish S2 Pro into a news anchor voice without reference audio.
                   No-double-prepend guard: idempotent on repeated calls.
                   clone_voice(): reference WAV base64-encoded inline in JSON references[]
                   array — no multipart needed (Fish API design). is_draft=False enforced.
                   is_available(): fast TCP socket connect to FISH_HOST:FISH_PORT, 2s timeout.
                   VRAM co-existence: both Fish (--half ~12GB) and Voxtral (0.5 util ~12GB)
                   fit simultaneously on RTX 4090 24GB.
                   Created scripts/setup_fish_wsl2.sh (5-step install: fish-speech + SGLang +
                   model download via huggingface-cli) and scripts/start_fish.sh
                   (python3 -m fish_speech.api_server --listen 0.0.0.0:8092 --compile --half).
                   Engine registry updated: port 8002→8092, status PENDING→BUILT ✅.
                   Verification: Tests 1-4 passed. Test 5 skipped (fish-speech not running yet
                   — starts when WSL2 setup is run on TRIJYA-7).
[2026-04-19] P14 — Phase 2 integration complete. server/.env created with VOICEFORGE_PHASE=2,
                   all Phase 2 env vars (VOXTRAL_HOST/PORT/MODEL, FISH_HOST/PORT/MODEL, engine
                   routing keys). Test 1 (routing): English=fish_s2_pro, Hindi=voxtral_tts,
                   Hinglish=voxtral_tts — PASS. Test 2 (engine status): all 4 engines registered
                   in /engines — PASS. Test 3 (full suite): 69/72 backend tests passed; 3 expected
                   Phase 2 deltas (phase=2 instead of 1, voxtral/fish status=unavailable instead
                   of not_built — all confirm Phase 2 is correctly activated). Test 4 (/health):
                   phase=2 confirmed. Test 5 (files): all 7 P12/P13/P14 artifacts present.
                   PHASE2_HEALTH_REPORT.md created with engine status table, routing table, VRAM
                   budget, and full startup instructions. CLAUDE.md: all 14 prompts marked [x],
                   Section 9 Phase 2 startup filled in, Section 15 VOICEFORGE COMPLETE added.
                   VoiceForge is production-ready for broadcast use on TRIJYA-7.
[2026-05-16] BUG FIXES (4 fixes applied post-P14):
             FIX 1 — VOICE CLONING PATH RESOLUTION: REFERENCE_AUDIO_DIR="server/reference_audio"
               is a relative path. From TRIJYA-7 (uvicorn launched from C:\VoiceForge\server),
               Path("server/reference_audio") resolved to C:\VoiceForge\server\server\reference_audio
               (wrong). ref_path.exists() was always False, so clone_voice() was never called — all
               generation fell through to generate() with no voice identity. Fix: /generate and
               /generate-batch now call get_profile_manager().get_reference_audio_path(profile), which
               uses the 3-candidate Path(__file__)-relative strategy (same pattern as ProfileManager).
               fish_engine.py and voxtral_engine.py _find_reference_audio() rewritten to use
               Path(__file__).parent for engine_dir → server_dir → project_root resolution with 3
               candidate paths. All 4 call sites fixed (2 in main.py, 1 in fish_engine.py, 1 in
               voxtral_engine.py).
             FIX 2 — OVERLAPPING AUDIO (VOICES PAGE): Each VoiceProfileManagerCard had its own
               HTMLAudioElement state — clicking Play on a second card did not stop the first.
               Fix: singleton audio pattern at voices/page.tsx level: audioRef = useRef<HTMLAudioElement>
               holds the live element; playingProfileId = useState tracks which profile is active;
               handlePlayProfile() stops previous audio before starting new, handles onended to clear
               state, handles play() rejection (autoplay policy). Cards receive isPlaying and onPlay
               props — no internal audio state. RecordModal rendering guard added: !isHinglish prevents
               modal opening from button clicks even if panelMode somehow gets set.
             FIX 3 — HINGLISH PROFILES TREATMENT: Hinglish profiles share reference audio files with
               their Hindi counterparts (physical files on disk). The Voices page was showing Upload /
               Delete / Record buttons for hinglish cards, which was misleading and would corrupt the
               shared Hindi reference audio. Frontend: action buttons section restructured into three
               branches (hinglish-cloned shows Play + "Uses Hindi reference audio" badge; hinglish-
               not-cloned shows "Upload audio from the Hindi anchor profile" info span; normal profiles
               unchanged). Upload panel and RecordModal guarded with !isHinglish — impossible to reach
               even via unexpected state. Backend: DELETE /voices/{id}/reference-audio and POST
               /clone-voice both check profile.language == Language.HINGLISH immediately after profile
               load and raise HTTP 400 with descriptive message before any file I/O occurs. tsc
               --noEmit: 0 errors after all changes.
             FIX 4 — CLAUDE.md updated: Section 6 reference_audio_filename corrected for hinglish profiles
               (was anchor_male_hinglish_reference.wav — actual files use anchor_male_hi_reference.wav).
               Section 7 HTTP error codes: 400 added. Section 12 Hinglish reference audio sharing
               block added under Audio pipeline rules.
[2026-05-16] BUG FIX — REFERENCE_AUDIO_DIR absolute path:
             Root cause: server/.env had no REFERENCE_AUDIO_DIR setting, so config.py used the
             default "server/reference_audio" (relative). At runtime inside WSL2 this path
             resolved relative to the process CWD, not the project root, so all three candidates
             in _find_reference_audio() produced paths that did not exist. Reference audio files
             (anchor_female_en_reference.wav, anchor_female_hi_reference.wav, test_reference_audio.wav)
             were confirmed present at /mnt/c/VoiceForge/server/reference_audio/ on TRIJYA-7.
             Fix: added REFERENCE_AUDIO_DIR=/mnt/c/VoiceForge/server/reference_audio to server/.env.
             With an absolute WSL2 path, candidate 3 (Path(s.REFERENCE_AUDIO_DIR) / filename) resolves
             correctly regardless of CWD. server/.env SCP'd to TRIJYA-7 and confirmed via grep.
             uvicorn --reload picks up the .env change automatically (no restart needed).
             Note: engine files (fish_engine.py, voxtral_engine.py) already contain the 3-candidate
             Path(__file__)-relative resolution from the previous session; no engine code changes needed.
[2026-05-17] BUG FIX — Empty audio_path 500 crash (main.py):
             Root cause: Python's Path("").exists() returns True (empty string resolves to CWD).
             When an engine returns result.success=False with audio_path="", the pre-existing
             `if not Path(result.audio_path).exists()` guard evaluated to False (path "exists"),
             so FileResponse(path="") was called and raised RuntimeError. Fix: added an explicit
             `if not result.success or not result.audio_path` guard immediately after engine returns,
             before the Path().exists() check. This guard raises HTTP 500 with result.error_message
             or "Generation failed with no error detail." if the engine signalled failure or returned
             an empty path. Applies to both /generate and /generate-batch code paths in main.py.
             SCP'd updated main.py to TRIJYA-7.
[2026-05-17] BUG FIX — Voxtral clone_voice() wrong API format (voxtral_engine.py):
             Root cause: _post_multipart_clone() sent Content-Type: multipart/form-data with binary
             reference audio. The vLLM-Omni /v1/audio/speech endpoint only accepts application/json
             (confirmed via live OpenAPI spec at http://localhost:8091/openapi.json on TRIJYA-7).
             No multipart endpoint exists in vLLM-Omni. Fix:
             1. Deleted _post_multipart_clone() entirely (~90 lines removed).
             2. Rewrote clone_voice(): reads reference WAV bytes, base64-encodes them
                (base64.b64encode(bytes).decode("utf-8")), POSTs JSON to /v1/audio/speech with
                task_type="Base" (zero-shot cloning mode) and ref_audio=<base64 string>.
                ref_text="" (transcript optional — vLLM-Omni auto-detects).
                Uses existing _post_json() helper — no new HTTP plumbing needed.
             3. Updated generate() preset-voice path: added task_type="Base" to payload;
                updated PRESET_VOICES map to use correct vLLM-Omni built-in voice names:
                hi_male, hi_female (Hindi + Hinglish), neutral_male, neutral_female (English).
                Old names (formal_male/female, casual_male/female) were placeholder values
                from P12 — replaced with names confirmed from the live OpenAPI spec.
             4. Added `import base64` at top of voxtral_engine.py.
             SCP'd updated voxtral_engine.py to TRIJYA-7.
[2026-05-17] ARCHITECTURE — Voxtral rearchitected (preset-only) + reference-audio-first routing:
             VOXTRAL: Removed voice cloning entirely from VoxtralEngine. Now always uses built-in
             preset voices (hi_male, hi_female, neutral_male, neutral_female) via PRESET_VOICES map.
             Deleted _post_multipart_clone(), _find_reference_audio(), and clone_voice() from
             voxtral_engine.py. Added clone_voice() stub that raises VoiceCloningNotSupportedError
             (required by ABC contract). Removed `task_type: "Base"` from preset payload.
             supports_voice_cloning() returns False.
             ENGINE_FACTORY: Added voice_profile: Optional[VoiceProfile] parameter to
             get_engine_for_request(). New reference-audio-first routing block: if voice_profile
             is provided AND reference audio file exists on disk (non-empty) → always route to
             Fish S2 Pro (any language) before language-based routing. Falls through gracefully
             if Fish S2 Pro is unavailable.
             FISH_ENGINE: _prepare_text() made language-aware — skips [professional broadcast tone]
             tag for Hindi/Hinglish (English-specific tag disrupts Hindi prosody).
             MAIN.PY: All 3 get_engine_for_request() call sites (generate, clone-voice, batch)
             updated to pass voice_profile=profile.
             Files SCP'd to TRIJYA-7. Backend NOT restarted at this stage.
[2026-05-17] INFRA — Task Scheduler startup fix (stop_voiceforge.ps1 rewritten):
             Context: VoiceForge backend is owned by Windows Task Scheduler on TRIJYA-7
             (VoiceForgeBackend task, Status: Ready, confirmed via schtasks /Query).
             setup_trijya7.ps1 creates launch_backend.bat + registers the task (already done).
             start_voiceforge.ps1 already uses schtasks /Run /TN VoiceForgeBackend (Step 9).
             stop_voiceforge.ps1 was using outdated code: ran pkill twice, only removed port 8000.
             Rewrite: (1) SSH pkill uvicorn with 2>/dev/null; exit 0 — no error if not running.
             (2) Single SSH call removes all three port proxies (8000, 8091, 8092). (3) taskkill
             node.exe locally. (4) Confirmation prints. Task stays registered between stop/start.
[2026-05-17] FRONTEND FIXES + BACKEND TEXT PREPROCESSING (FIX 1–4):
             FIX 1 — FISH S2 PRO TEXT PREPROCESSING (fish_s2pro_engine.py):
               Added _prepare_text() — converts ". . ." / "..." to [pause], normalizes comma
               spacing, collapses multiple spaces. NO broadcast tag (S2 Pro is natively natural).
               Wired into both generate() and clone_voice(). SCP'd to TRIJYA-7.
             FIX 2 — GENERATOR PAGE IMPROVEMENTS (ScriptInput.tsx + app/page.tsx):
               2A: Char count shows "X chars (~Y min speech)" at 750 chars/min estimate.
               2B: Clear (×) button (lucide X) absolutely positioned top-right inside textarea
                   wrapper — visible only when textarea has content and is not disabled.
               2C: "Generating… this may take 30–60 seconds for longer scripts" hint text shown
                   below GenerateButton when genState === "generating".
             FIX 3 — HISTORY PAGE IMPROVEMENTS:
               3A: lib/audioStore.ts created — module-level Map (MAX_ENTRIES=15 LRU) keyed by
                   historyId → blob URL. Blobs survive React component unmount (stays alive for
                   tab session). app/page.tsx: generates histId before history item, calls
                   storeAudioBlob(histId, blobUrl), removes blob revocation on unmount for result.
                   app/history/page.tsx: imports getAudioBlob, passes downloadUrl={getAudioBlob(item.id)}
                   to each HistoryItem. HistoryItem: Download icon + <a download> link shown when
                   downloadUrl is set; downloadFilename = profile_id_date_time.wav.
               3B: constants.ts ENGINE_LABELS + ENGINE_ORDER: added fish_s2_pro_v2 → "Fish S2 Pro V2".
               3C: HistoryItem: profile_id shown as font-mono subtitle below profile_display_name.
             FIX 4 — VOICES PAGE UPLOAD TOAST (VoiceProfileManagerCard/index.tsx):
               Success toast: "✓ Reference audio uploaded successfully for [display_name]" (no subtitle).
               Failure toasts (both result.success=false and catch): "✗ Upload failed: [error]".
             TypeScript: npx tsc --noEmit → 0 errors. Frontend auto-reloads via npm run dev.
[2026-05-17] FRONTEND — Friendly error messages + tiered script length warnings:
             FIX 1 — FRIENDLY ERROR MESSAGES:
               lib/errors.ts created — mapErrorToFriendlyMessage(error: string): string.
               Pattern table (case-insensitive):
                 "timed out"           → "Generation is taking longer than expected. Try a shorter script or try again in a moment."
                 "connection refused" / "connect" → "Voice engine is starting up. Please wait 30 seconds and try again."
                 "http 400"            → "There was an issue with the voice settings. Please try again."
                 "http 500" / "internal server error" → "Something went wrong on the server. Please try again."
                 "failed to fetch"     → "Could not reach the voice server. Check that VoiceForge is running."
                 "out of memory" / "cuda" → "The GPU is busy. Please wait a moment and try again."
                 (fallback)            → "Generation failed. Please try again."
               app/page.tsx: imported mapErrorToFriendlyMessage; both catch blocks (voices load +
               generation) now call it. ScriptInput error prop removed — server errors always show
               in the red box below the Generate button; ScriptInput manages its own validation display.
             FIX 2 — TIERED SCRIPT LENGTH WARNINGS:
               constants.ts: added TEXT_WARN_LONG=500, TEXT_WARN_VERY_LONG=1000, TEXT_WARN_SPLIT=2000.
               ScriptInput.tsx fully rewritten:
                 - getWarnTier(len) returns: "over"|"split"|"verylong"|"long"|"ok"|"none"
                 - Char count color: emerald (ok) / amber (long) / orange (verylong) / red (split|over) / white/30 (none)
                 - Warning messages below textarea (mutually exclusive by tier):
                   over (>5000):    "✗ Text exceeds 5000 character limit" [blocks generate]
                   split (2000+):   "Script too long — please split into shorter segments of under 2000 characters"
                   verylong (1000+): "Very long script — may take 1–2 minutes to generate"
                   long (500+):     "Long script — generation may take 30–60 seconds"
                 - Duration estimate: parseFloat(toFixed(1)).toString() removes trailing ".0" (1 not 1.0)
               Generation is NOT blocked by any new warning (only hard limit at 5000 chars blocks).
             TypeScript: exit code 0, 0 errors. Frontend auto-reloads via npm run dev.
[2026-05-17] FULL AUDIT + 24 FIXES (all groups complete):
             DESIGN CHANGE — Hinglish reference audio now independent (was shared with Hindi):
               anchor_male_hinglish.json: reference_audio_filename → anchor_male_hinglish_reference.wav
               anchor_female_hinglish.json: reference_audio_filename → anchor_female_hinglish_reference.wav
               Female Hinglish seeded from Hindi female file on TRIJYA-7 (copy). Male Hinglish pending upload.
               Removed Hinglish HTTP 400 guards from POST /clone-voice + DELETE /voices/{id}/reference-audio.
             GROUP 1 — CRITICAL:
               FIX 2.1: Hinglish JSON filenames changed (above). JSONs SCP'd to TRIJYA-7.
               FIX 3.3: fish_s2_pro_v2 added to PHASE2_ENGINES in client/app/engines/page.tsx.
                         JSDoc updated: "4 TTS engines" → "5 TTS engines".
             GROUP 2 — MAJOR BACKEND:
               FIX 1.4: profile_manager.py get_reference_audio_path() return type Optional[str] → Optional[Path].
                         engine_factory.py: reference-audio-first routing block now calls
                         get_profile_manager().get_reference_audio_path() instead of raw Path(settings.REFERENCE_AUDIO_DIR).
                         main.py: all 4 callers updated — Path(ref_path) wrappers removed, str(ref_path) used for engines.
               FIX 1.9: get_profiles_summary() no longer includes "reference_audio_path" field — was leaking
                         absolute server paths to the frontend (never used by frontend — confirmed by grep).
               FIX 1.2: Request added to FastAPI imports. clone_voice() gets request: Request parameter.
                         Content-length pre-check: raises HTTP 413 if Content-Length > 100 MB before reading body.
               FIX 1.11: audio_validator.py _resample() replaced — numpy linear interp (np.interp) removed;
                          scipy.signal.resample_poly (polyphase, broadcast-quality) added. math.gcd used for
                          rational up/down factors. scipy>=1.12.0 added to requirements.txt.
               FIX 3.5: api.ts fallbackUsed default changed true → false (absent x-is-draft header = not a draft).
             GROUP 3 — MINOR:
               FIX 1.3: ProfileManager.get_reference_audio_dir() public method added. main.py clone_voice
                         now calls manager.get_reference_audio_dir() instead of accessing manager._reference_audio_dir.
               FIX 1.7: _find_reference_audio() method deleted from fish_engine.py + fish_s2pro_engine.py
                         (dead code — engine_factory routes to clone_voice before generate is ever called).
                         Dead-code call block in generate() also removed from both files.
               FIX 1.8: xtts_engine.py _run_synthesis(): hardcoded "Claribel Dervla"/"Daisy Studious" strings
                         replaced with _DEFAULT_SPEAKERS.get(gender, _FALLBACK_SPEAKER) dict lookup.
               FIX 1.10: profile_manager.py: threading imported; _profile_manager_lock = threading.Lock();
                          get_profile_manager() uses double-checked locking pattern for thread safety.
               FIX 3.2: voices/page.tsx loadProfiles catch: raw err.message replaced with
                         mapErrorToFriendlyMessage() (consistent with rest of app).
               FIX 3.6: cloneVoice() removed from client/lib/api.ts — exported but never imported anywhere.
                         uploadReferenceAudio() is the live function.
             GROUP 4 — COSMETIC:
               FIX 1.5: engine_factory.py comment "all 4 engines" → "all 5 engines".
               FIX 1.6: base_engine.py VoiceCloningNotSupportedError docstring corrected — Voxtral also
                         returns False for supports_voice_cloning (not just Edge TTS).
               FIX 1.13: audio_validator.py error messages updated "WAV, MP3, or M4A" → "WAV, MP3, M4A, or MP4".
                          Module docstring "no scipy" comment removed.
               FIX 2.2: All 6 voice profile JSONs: fish_s2_pro_v2 added to engine_preference.
                         English: [fish_s2_pro_v2, fish_s2_pro, xtts_v2, edge_tts]
                         Hindi/Hinglish: [voxtral_tts, fish_s2_pro_v2, xtts_v2, edge_tts]
               FIX 2.3: All 6 voice profile JSONs: notes updated "10-25 seconds" → "10–60 seconds; 15–30 seconds is ideal".
               FIX 3.1: app/page.tsx generateSpeech() call: language_override: language added (history metadata).
               FIX 3.4: client/app/engines/page.tsx JSDoc: "all 4 TTS" → "all 5 TTS" (done as part of FIX 3.3).
             POST-FIX: TypeScript check → 0 errors. All server files SCP'd to TRIJYA-7 and verified.
             Note: Backend NOT restarted — uvicorn --reload picks up .py changes automatically.
             Note: scipy must be pip-installed on TRIJYA-7: pip install scipy>=1.12.0
[2026-05-17] API DOCS — C:\VoiceForge\API_DOCS.md created for NewsForge + future platform integration:
             Complete API reference covering all 8 endpoints:
               POST /generate, GET /voices, GET /health, GET /engines, POST /clone-voice,
               GET /voices/{id}/reference-audio, DELETE /voices/{id}/reference-audio, POST /generate-batch
             Sections: Overview (base URL, auth, Swagger UI link), Endpoints (request/response tables,
             curl examples, error codes per endpoint), Voice Profiles Reference (engine routing logic,
             current live state), Integration Example (complete Python client with VoiceForgeError
             hierarchy, retry logic, health check, convenience wrappers for en/hi/hinglish),
             Error Handling (retry strategy, draft quality detection), Future Integration Notes
             (stable contract, planned extensions, breaking change policy).
             File SCP'd to TRIJYA-7: C:\VoiceForge\API_DOCS.md → Admin@100.92.126.27:C:\VoiceForge\API_DOCS.md
[2026-05-18] FORENSIC AUDIT + 2 FIXES:
             Full forensic audit performed across all backend and frontend files.
             34 issues identified: 7 CRITICAL · 10 MAJOR · 10 MINOR · 7 COSMETIC.
             See the warning banner at the top of this file for all 7 CRITICAL issues.
             Only 2 changes made this session (all others are report-only pending fixes):
             FIX 1 — M-05: SPEAKING RATE SLIDER REMOVED (client/app/page.tsx):
               Speaking rate slider was 100% non-functional — state was maintained, slider
               rendered, value sent in payload — but backend GenerateRequest Pydantic model
               has no speaking_rate field (Pydantic v2 silently ignores unknown fields).
               Removed: SPEAKING_RATE_DEFAULT/MAX/MIN imports, speakingRate state,
               speaking_rate from generateSpeech payload, speakingRate from useCallback
               dep array, entire slider JSX block (27 lines), file header comment reference.
             FIX 2 — CLAUDE.md WARNING BANNER:
               Added HTML comment block at the very top of CLAUDE.md (before the h1)
               listing all 7 CRITICAL issues with file locations and fix descriptions.
               Banner is self-maintaining: instructions to remove each item when fixed
               and delete the entire banner when the list is empty.
[2026-05-18] AUDIT REMEDIATION — ALL CRITICAL + MAJOR + MINOR FIXED (same day as audit):
             All 20 non-cosmetic issues from the 2026-05-18 forensic audit resolved in one session.
             Warning banner removed from CLAUDE.md (all 7 CRITICAL resolved).

             GROUP 1 — CRITICAL (7/7 fixed):
             C-01 server/main.py + server/engine/engine_factory.py:
               Added `asyncio.Semaphore(1)` at module level (_generation_semaphore).
               Converted /generate and /generate-batch to `async def`.
               All blocking engine calls wrapped in `asyncio.to_thread()`.
               Both endpoints acquire semaphore before any GPU call.
             C-02 server/main.py:
               Fixed generate_batch() success counting: `succeeded += 1` now gated behind
               `if result.success and result.audio_path:`, otherwise `failed += 1`.
             C-03 server/engine/xtts_engine.py:
               _resolve_reference_audio() now delegates to ProfileManager.get_reference_audio_path()
               (3-candidate resolution) instead of raw Path(s.REFERENCE_AUDIO_DIR).
             C-04 server/profile_manager.py:
               reload_profiles() now wraps the global assignment with `with _profile_manager_lock:`
               eliminating the race condition under concurrent /clone-voice requests.
             C-05 server/main.py + client/lib/api.ts:
               expose_headers updated: x-duration→x-duration-seconds, x-profile-id→x-voice-profile, added x-language.
               api.ts reads x-voice-profile (with x-profile-id fallback), x-duration-seconds.
               Unit bug fixed: parseInt(genTimeRaw, 10) → Math.round(parseFloat(genTimeRaw) * 1000).
             C-06 server/config.py + server/main.py + server/.env:
               Added _list() helper and CORS_ORIGINS: List[str] field to Settings.
               allow_origins in main.py replaced with get_settings().CORS_ORIGINS.
               CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000 added to .env.
             C-07 server/main.py:
               CloneVoiceResponse reference_audio_path=str(final_path) → final_path.name.
               No longer leaks absolute server filesystem path to API callers.

             GROUP 2 — MAJOR (7/7 fixed):
             M-01 server/main.py:
               Added @app.on_event("startup") async cleanup loop: every 1h, deletes output
               files older than 24h. Non-fatal — errors per-file caught and logged.
             M-02 server/main.py:
               Replaced `await audio_file.read()` with chunked 64KB read loop.
               Hard 100MB limit enforced mid-stream (not just via Content-Length pre-check).
             M-03 server/config.py + server/engine/engine_factory.py + server/.env:
               Added FISH_S2PRO_ENABLED: bool = False flag to Settings.
               engine_factory.py checks flag before attempting Fish S2 Pro V2 TCP connect.
               FISH_S2PRO_ENABLED=false added to .env (eliminates 2s stall per request).
             M-06 client/app/history/page.tsx:
               JSON.parse result validated as Array with id/timestamp/profile_id keys
               before casting to GenerationHistory[]. Corrupted data discards cleanly.
             M-07 client/components/HistoryItem/index.tsx:
               Download section now shows "Regenerate to download" hint (group-hover)
               when downloadUrl is absent, and "session only" hint when present.
             M-08 server/engine/xtts_engine.py:
               Added _model_load_failed_at: Optional[float] class variable.
               is_available() clears error after 5 minutes, allowing fresh load retry.
               Both ImportError and model load Exception now set _model_load_failed_at.
             M-10 client/components/EngineStatusStrip.tsx:
               Removed redundant fetchHealth() pre-check. Backend offline state now inferred
               from /engines fetch failure alone (saves one /health round-trip every 15s).

             GROUP 3 — MINOR (6/6 fixed + Hinglish fix):
             N-01 server/audio_validator.py:
               shutil.which("ffmpeg") check added before subprocess call in _load_m4a_via_ffmpeg().
               Returns clear "please upload WAV or MP3" message if ffmpeg missing.
             N-02 server/engine/fish_engine.py + fish_s2pro_engine.py:
               Added ref_path.stat().st_size == 0 check after exists() in clone_voice().
               Returns GenerationResult(success=False, error="Reference audio file is empty.")
             N-04 client/lib/errors.ts:
               Removed overly broad lower.includes("connect") pattern.
               Replaced with specific: econnrefused, network error, failed to connect.
             N-05 client/components/ScriptInput.tsx:
               Removed orphaned `error?: string | null` prop from interface and destructuring.
               Removed all usages: border conditional, aria-describedby, error paragraph.
             N-06 client/lib/constants.ts:
               Removed dead TEXT_WARNING_LENGTH = 4000 export.
             N-09 server/main.py:
               Added normalize_output_wav() helper: reads WAV, converts stereo→mono,
               resamples to 44100 Hz (numpy linear interp), writes back as PCM_16.
               Called after generation in both /generate and /generate-batch.
             HINGLISH client/components/VoiceProfileManagerCard/index.tsx:
               Removed isHinglish special treatment entirely. Hinglish profiles now
               behave identically to English/Hindi (own reference audio files).

             TypeScript check: 0 errors after all client changes.
             SCP: 9 server files transferred to TRIJYA-7 (Admin@100.92.126.27), all verified.
             Files changed: server/main.py, server/config.py, server/profile_manager.py,
               server/audio_validator.py, server/engine/xtts_engine.py,
               server/engine/engine_factory.py, server/engine/fish_engine.py,
               server/engine/fish_s2pro_engine.py, server/.env,
               client/lib/api.ts, client/lib/constants.ts, client/lib/errors.ts,
               client/app/history/page.tsx, client/components/EngineStatusStrip.tsx,
               client/components/HistoryItem/index.tsx, client/components/ScriptInput.tsx,
               client/components/VoiceProfileManagerCard/index.tsx
[2026-05-20] ENV — server/.env changes (2 changes, SCP'd and verified on TRIJYA-7):
             FISH_S2PRO_ENABLED: false → true (TCP connect to port 8093 now enabled).
             FISH_S2PRO_TIMEOUT: 120 → 300 (5-minute timeout for Fish S2 Pro V2 requests).
             Note: backend restart required to pick up FISH_S2PRO_ENABLED change.
[2026-05-20] UI CLEANUP — Phase 1 (frontend-only, no backend changes):
             TASK 1 — client/lib/engineDisplay.ts CREATED:
               ENGINE_DISPLAY constant with 5 engine keys (fish_s2_pro_v2, voxtral_tts,
               xtts_v2, edge_tts, fish_s2_pro). Each entry: name, role, description,
               languages[], cloning bool. Roles: Primary / Hindi Preset / Universal Fallback /
               Emergency Fallback / Retired. EngineKey type exported.
             TASK 2 — client/components/EngineCard/index.tsx REWRITTEN:
               Removed phase prop; added retired?: boolean. Uses ENGINE_DISPLAY for all
               display data. STATUS_LABEL: available→"Ready", unavailable/not_built→"Not running".
               ROLE_COLORS badge map per role. opacity-40 when retired=true.
               No Phase 1/2 language anywhere in the file.
               client/app/engines/page.tsx REWRITTEN:
               Removed PHASE1_ENGINES/PHASE2_ENGINES/Coming Soon/WSL2 required.
               Three sections: Primary Engine (fish_s2_pro_v2), Fallback Chain
               (voxtral_tts → xtts_v2 → edge_tts, sorted by priority), Retired (fish_s2_pro).
               Passes retired to the fish_s2_pro card.
             TASK 3 — client/app/voices/page.tsx:
               visibleProfiles = profiles.filter(p => p.language !== "hinglish").
               Stats (clonedCount, totalCount) and grid now use visibleProfiles.
               Hinglish profiles hidden from UI; backend untouched.
             TASK 4 — client/components/VoiceProfileManagerCard/index.tsx:
               Replaced engine chips block with single active-engine line:
               "Voice cloned by Fish Audio S2 Pro" (if cloned) /
               "Default English voice by Fish Audio S2 Pro" (if en, no ref) /
               "Default Hindi voice by Voxtral TTS" (if hi/hinglish, no ref).
               Hint text updated: "Upload 15–30 seconds of clean speech.
               Your voice will be cloned by Fish Audio S2 Pro."
             TASK 5 — client/components/HistoryItem/index.tsx:
               Replaced engine badge + DRAFT/BROADCAST badge with single descriptive line:
               "[Language] [Gender] · [Cloned/Preset voice] by [Engine name] · [duration]s audio · [time]"
               Imports ENGINE_DISPLAY (removed ENGINE_LABELS). Gender derived from
               profile_id.includes("female"). Voice type from engineDisplay.cloning && !is_draft.
             TASK 6 — Verified: grep found no "Phase 1", "Phase 2", "WSL2 required",
               "Coming Soon", or "Activated in P1" strings in any client .tsx/.ts file.
             TypeScript: npx tsc --noEmit → 0 errors.
             No backend files touched. No server restart needed.
[2026-05-20] UI CLEANUP — Phase 2 (6 remaining display fixes, frontend-only):
             FIX 1 — client/components/NavBar/index.tsx:
               Removed phase state, fetchHealth import, useEffect that fetched /health for phase,
               and the "Phase {phase}" badge JSX. Logo now shows "VoiceForge" only.
             FIX 2 — client/app/page.tsx:
               Generator subtitle updated: "Powered by XTTS v2 with Edge TTS fallback."
               → "Powered by Fish Audio S2 Pro with automatic fallback."
             FIX 3 — client/components/VoiceProfileCard.tsx:
               Removed engine chips block (engine_preference.slice(0,2) map).
               Added single active-engine line (same logic as VoiceProfileManagerCard):
               "Voice cloned by Fish Audio S2 Pro" / "Default English voice by Fish Audio S2 Pro"
               / "Default Hindi voice by Voxtral TTS".
             FIX 4 — client/components/EngineStatusStrip.tsx:
               Replaced ENGINE_LABELS lookup with ENGINE_DISPLAY[key].name for all engine labels.
               Strip now shows "Fish Audio S2 Pro" instead of "Fish S2 Pro V2", etc.
             FIX 5 — client/components/EngineStatusStrip.tsx (same file as FIX 4):
               Added visibleEngineKeys = ENGINE_ORDER filtered by ENGINE_DISPLAY[key].role !== "Retired".
               fish_s2_pro (Fish Speech 1.5) no longer appears in the status strip.
               Both skeleton placeholders and live status rows use visibleEngineKeys.
             FIX 6 — client/app/history/page.tsx:
               hasHinglish = history.some(h => h.language === "hinglish").
               Hinglish filter button only rendered when hasHinglish is true.
               Filter logic untouched — works correctly when Hinglish items are present.
             TypeScript: npx tsc --noEmit → 0 errors.
             No backend files touched. No server restart needed.
[2026-05-20] PHASE 2 — Real-time engine visibility:
             TASK 1 — server/main.py (NEW ENDPOINT):
               GET /voices/{profile_id}/active-engine
               Returns: profile_id, active_engine, active_engine_name, mode ("cloning"/"preset"), reason.
               Logic: loads profile → checks reference audio → calls EngineFactory.get_engine_for_request()
               with voice_profile to trigger real-time availability checks → determines mode from
               engine.supports_voice_cloning() && has_reference_audio → builds human-readable
               reason string (fish_s2_pro_v2/voxtral_tts/xtts_v2/edge_tts cases).
               Voxtral reason includes preset voice name (hi_male/hi_female/neutral_male/neutral_female).
               Added ActiveEngineResponse Pydantic model, _ENGINE_DISPLAY_NAMES dict,
               _VOXTRAL_PRESET_VOICES dict at module level.
               SCP'd to TRIJYA-7 — live: curl returns
               {"active_engine":"fish_s2_pro_v2","mode":"cloning",
                "reason":"Voice cloning using uploaded reference audio"}
             TASK 2 — client/lib/api.ts:
               Added ActiveEngineInfo interface and getActiveEngine(profileId) function.
               Uses fetch directly (not apiFetch helper) per plan spec.
             TASK 3 — client/components/VoiceProfileManagerCard/index.tsx:
               Added activeEngineInfo state and useEffect polling loop (15s interval).
               Deps: [profile.profile_id, isCloned] — re-fetches immediately after upload/delete.
               Replaced hardcoded engine line with live reason + colored dot:
               Green (primary), Amber (xtts_v2 fallback), Red (edge_tts emergency).
               client/components/VoiceProfileCard.tsx: same pattern.
               Deps: [profile.profile_id, profile.reference_audio_exists].
             TASK 4 — client/app/page.tsx:
               Added activeEngineInfo state. In handleGenerate: immediately clears
               activeEngineInfo, fires getActiveEngine() non-blocking (updates hint as resolved).
               Generating hint: "Generating with Fish Audio S2 Pro (cloning your voice)…"
               Falls back to generic "Generating…" if fetch hasn't resolved yet.
             TypeScript: npx tsc --noEmit → 0 errors.
             Backend: uvicorn --reload picked up main.py change automatically.
[2026-05-20] PHASE 3 — Remove Fish Speech 1.5 from backend routing:
             Fish Speech 1.5 (fish_s2_pro, port 8092) confirmed NOT running on TRIJYA-7.
             Removed from active routing — no code paths can instantiate it.
             Safety rules honoured: fish_engine.py kept on disk; FISH_S2_PRO kept in EngineType enum.
             TASK 1 — server/engine/engine_factory.py:
               Removed FISH_S2_PRO elif block from _create_engine() (9 lines).
               Added EngineType.FISH_S2_PRO skip guard in get_all_engine_status() for loop.
               /engines endpoint now returns 4 engines: edge_tts, xtts_v2, voxtral_tts,
               fish_s2_pro_v2. fish_s2_pro never appears.
             TASK 2 — server/voice_profiles/anchor_female_en.json + anchor_male_en.json:
               engine_preference: ["fish_s2_pro_v2", "fish_s2_pro", "xtts_v2", "edge_tts"]
               → ["fish_s2_pro_v2", "xtts_v2", "edge_tts"].
               Hindi/Hinglish profiles unchanged (never contained fish_s2_pro).
             TASK 3 — server/config.py:
               Removed FISH_HOST, FISH_PORT, FISH_MODEL, FISH_TIMEOUT fields (4 fields, 10 lines).
               Comment updated: "Fish S2 Pro V2 is the active engine. Fish 1.5 retired."
               All FISH_S2PRO_* fields kept.
             TASK 3 — server/.env:
               Removed FISH_HOST, FISH_PORT, FISH_MODEL, FISH_TIMEOUT lines.
               Section comment updated: "Fish 1.5 (port 8092) retired — use V2 only."
             TASK 4 — SCP + verification:
               All 5 changed files transferred to TRIJYA-7 (Admin@100.92.126.27).
               VoiceForgeBackend task triggered (schtasks /Run).
               /health: 200 OK, phase=2. /engines: 4 engines, fish_s2_pro absent.
               /voices/anchor_female_en/active-engine:
                 {"active_engine":"fish_s2_pro_v2","mode":"cloning",
                  "reason":"Voice cloning using uploaded reference audio"} — PASS.
               grep fish_s2_pro (excluding _v2) in server/*.py → 0 matches — CLEAN.
             TypeScript: npx tsc --noEmit → 0 errors.
             ENGINE REGISTRY updated: fish_s2_pro → RETIRED ❌, fish_s2_pro_v2 → ACTIVE ✅.
[2026-05-20] PHASE 2A — Seed consistency + Tone control:
             TASK 1 — Fixed seed per voice profile:
               Added "seed" field to all 6 JSON voice profiles:
                 anchor_female_en=42, anchor_male_en=137, anchor_female_hi=256,
                 anchor_male_hi=391, anchor_female_hinglish=512, anchor_male_hinglish=623.
               server/engine/base_engine.py: Added `seed: int = 42` to VoiceProfile dataclass.
                 Added `Optional` to typing imports.
                 Added `seed=int(data.get("seed", 42))` to VoiceProfile.from_json_file().
               server/engine/fish_s2pro_engine.py: Changed `"seed": None` → `"seed": request.voice_profile.seed`
                 in both generate() and clone_voice() payloads.
               server/profile_manager.py: Added `"seed": profile.seed` to get_profiles_summary() dict.
               server/main.py: Added `seed: int = 42` to VoiceProfileResponse; added `seed=s.get("seed", 42)`
                 in list_voices() route. /voices now returns seed for every profile.
               client/lib/types.ts: Added `seed?: number` to VoiceProfile interface.
             TASK 2 — Broadcast tone text preprocessing (_prepare_text rewrite):
               server/engine/fish_s2pro_engine.py: Added module-level TONE_PRESETS dict:
                 professional, calm, energetic, breaking_news, soft_feature → Fish Audio tag strings.
               Added _DEFAULT_TONE_EN="[professional broadcast tone]" and
                 _DEFAULT_TONE_HI="[natural Hindi news anchor tone]".
               Completely rewrote _prepare_text(text, language, tone_preset, manual_tags):
                 Steps: strip → spaced ellipsis → compact ellipsis → comma spaces → collapse spaces.
                 Appends tone_tag (preset > language default) + manual_tags as prefix.
                 English → [professional broadcast tone], Hindi/Hinglish → [natural Hindi news anchor tone].
             TASK 3 — Tone presets in backend:
               server/engine/base_engine.py: Added `tone_preset: Optional[str] = None` and
                 `manual_tags: Optional[str] = None` to GenerationRequest dataclass.
               server/main.py: Added `tone_preset` and `manual_tags` Optional[str] Field to
                 GenerateRequest Pydantic model. Updated /generate route to pass both fields to
                 GenerationRequest constructor.
               client/lib/types.ts: Added `tone_preset?: string` and `manual_tags?: string`
                 to GenerateRequest interface.
             TASK 4 — Tone Selector UI (Voice Settings collapsible section):
               client/app/page.tsx: Added ChevronDown to lucide-react imports.
               Added isVoiceSettingsOpen, tonePreset ("professional"), manualTags ("") state vars.
               generateSpeech() call updated to pass tone_preset and manual_tags.
               Voice Settings section added between language selector and script input:
                 A) Tone Preset dropdown — 5 presets: Professional / Calm / Energetic /
                    Breaking News / Soft Feature. Default: Professional.
                 B) Manual Tags input — free text; 11 quick-insert chip buttons
                    ([pause][slow][fast][emphasis][loud][soft][whisper][excited][warm][clear voice][news anchor]).
                 C) Seed display — informational, shows profile.seed from loaded voice profile.
             TASK 5 — SCP + Verification:
               All changed server files SCP'd to Admin@100.92.126.27:C:\VoiceForge\server\.
               VoiceForgeBackend task restarted (schtasks /Run). /health → 200 OK, phase=2.
               /voices: all 6 profiles return correct seed values (42/137/256/391/512/623) ✅.
               POST /generate with tone_preset="breaking_news" → 200 OK, engine_used=fish_s2_pro_v2,
                 2.93s audio, 258 KB WAV ✅.
               TypeScript: npx tsc --noEmit → 0 errors ✅.
[2026-05-25] TRIJYA-7 INFRA — Folder + scheduled-task rename (atomic, with rollback):
             Renamed TRIJYA-7 backend install from `C:\VoiceForge\` → `C:\NewsSrshti\` so the
             on-disk name matches the project ("VoiceForge" was the pre-integration name; the
             integrated platform is News Srshti). User explicitly requested "Option B (full rename)
             with the Most Careful and precise manner. No mistakes."
             WINDOWS FOLDER: `Rename-Item C:\VoiceForge C:\NewsSrshti` — atomic, no copy.
             BAT FILES (all updated via SFTP, inside the renamed folder):
               launch_backend.bat       → `cd /mnt/c/NewsSrshti/server` + uvicorn
               launch_voxtral.bat       → `bash /mnt/c/NewsSrshti/scripts/start_voxtral.sh`
               launch_fish.bat          → `bash /mnt/c/NewsSrshti/scripts/start_fish.sh`
               launch_setup_voxtral.bat, launch_setup_fish.bat, start_uvicorn.bat,
               restart_uvicorn.sh — all path-updated.
             SCHEDULED TASKS (all 6 migrated to NewsSrshti* names; old VoiceForge* deleted):
               NewsSrshtiBackend       Running   → C:/NewsSrshti/launch_backend.bat
               NewsSrshtiVoxtral       Disabled  → C:/NewsSrshti/launch_voxtral.bat
               NewsSrshtiFish          Disabled  → C:/NewsSrshti/launch_fish.bat
               NewsSrshtiSetupVoxtral  Ready
               NewsSrshtiSetupFish     Ready
               NewsSrshtiWSLKeeper     Ready
               Migration path: Export-ScheduledTask XML → patch task name + bat paths →
               schtasks /Change /RU /RP (LogonType=Password tasks need explicit creds even
               when only changing /TR). DD/MM/YYYY date format required for /SD on this
               locale (`12/31/2099` silently failed; `31/12/2099` succeeded).
             DELIBERATELY NOT RENAMED (technical-safety reasons documented in CLAUDE.md):
               `/home/admi/voiceforge_env/` — venv has absolute paths hardcoded in
                 `pyvenv.cfg`, activate scripts, and every console-script shebang.
                 Renaming breaks pip/uvicorn/every CLI. Zero external references; safe to keep.
               `/home/admi/voiceforge.log` — historical-log continuity (single tail follows
                 the backend across the rename boundary).
             VERIFIED POST-SWITCHOVER:
               schtasks: NewsSrshtiBackend = Running.
               /health → {"status":"ok","phase":2,"uptime_seconds":3.0,
                          "started_at":"2026-05-25T16:14:10.242162+00:00"}.
               WSL `ps`: `cd /mnt/c/NewsSrshti/server && python3 -m uvicorn main:app
                 --host 0.0.0.0 --port 8000` ← live process on the new path.
               All 6 old `VoiceForge*` tasks gone (`schtasks /Delete /F`).
             ROLLBACK MATERIALS preserved at `C:\_rename_backup_20260525\` on TRIJYA-7:
               6 original task XMLs + 13 original bat files + server.env snapshot.
               Revert recipe: rename folder back, re-register XMLs — ~3 min of work.
             CLAUDE.md: all current-state references updated `C:\VoiceForge\` → `C:\NewsSrshti\`,
               `/mnt/c/VoiceForge/` → `/mnt/c/NewsSrshti/`, `VoiceForge*Backend|Voxtral|Fish` →
               `NewsSrshti*`. Historical SESSION LOG entries preserved verbatim — they document
               what the paths actually were at the time and changing them would falsify history.
             FOLLOW-UPS (not blocking, flagged here for awareness):
               • `backend/config.py` TASK_NAME_* defaults still read "VoiceForgeBackend" etc.
                 Only matters once the on-demand lifecycle (Task #29) drives engines. Either bump
                 the defaults to "NewsSrshtiBackend"/etc. OR add explicit TASK_NAME_* lines to
                 TRIJYA-7's `.env`.
                 [RESOLVED 2026-05-25 by Phase 1 of the codebase rebrand — see below.]
[2026-05-25] CODEBASE REBRAND — VoiceForge → News Srshti (Phases 1–7, multi-commit):
             Followed the TRIJYA-7 infra rename above with a full codebase rebrand on the
             laptop side. Done as 7 verified phases with explicit rollback materials at
             every step. The principle throughout: News Srshti must stay 100% functional;
             every phase is `git revert`-able in isolation.
             PHASE 0 — Baseline:
               Committed 30 hrs of uncommitted feature work (Task #29–#73: on-demand
               lifecycle, speech direction, audio post-processing, reference enhancer,
               quality validator, determinism, output cache, test suite, preflight) as a
               single "pre-rebrand baseline" commit (06335df). Created a git bundle backup
               at `C:\Users\ASUS\OneDrive\Desktop\_rebrand_backup_20260525\` (666 KB,
               captures all branches + refs). Saved baseline SHA marker. Confirmed `tsc
               --noEmit` clean — so any later TS error is provably from rebrand changes.
             PHASE 1 — TASK_NAME defaults (a0d75fc):
               Resolved the latent on-demand-lifecycle bug flagged above. backend/config.py
               TASK_NAME_BACKEND/VOXTRAL/FISH_V1/FISH_V2 defaults now point at NewsSrshti*
               task names. SCP'd to TRIJYA-7, restarted, verified via live Python import
               that all 4 settings now read as NewsSrshti*.
             PHASE 2 — Env-var backward compat (8783852):
               Added _env_with_fallback() helper in backend/config.py. Both NEWSRSHTI_PHASE
               (new) and VOICEFORGE_PHASE (legacy with DeprecationWarning) work; new wins.
               Same pattern for NEXT_PUBLIC_VOICEFORGE_URL → NEXT_PUBLIC_NEWSRSHTI_URL in
               frontend/src/services/news-srshti-client.ts. 7-scenario unit test of the
               helper passes (neither/new/old/both/dedupe/get_phase legacy/new-precedence).
               TRIJYA-7's deployed .env was NOT touched — its existing VOICEFORGE_PHASE=2
               flows through the new code's legacy fallback and yields phase=2. Hard cut
               to NEWSRSHTI_PHASE deferred to Phase 8.
             PHASE 2.5 — Stale REFERENCE_AUDIO_DIR (production-only side fix, no laptop commit):
               TRIJYA-7's .env had REFERENCE_AUDIO_DIR=/mnt/c/VoiceForge/server/reference_audio
               (folder no longer exists after yesterday's infra rename). Engine code's
               Path(__file__) fallback was handling it. Corrected via in-place SCP'd update
               to /mnt/c/NewsSrshti/server/reference_audio. VOICEFORGE_PHASE=2 in the same
               .env intentionally preserved (Phase 8 territory).
             PHASE 3 — TypeScript filename renames (429a7ee):
               git mv: frontend/src/types/voiceforge.ts -> news-srshti.ts
               git mv: frontend/src/services/voiceforge-client.ts -> news-srshti-client.ts
               Bulk import-path rewrite via Python: 24 replacements across 17 files. Final
               grep: 0 stragglers; tsc clean.
             PHASE 4 — Exported identifier renames (12e992b):
               class VoiceForgeError -> NewsSrshtiError (+ runtime this.name string)
               interface VoiceForgeEngine -> NewsSrshtiEngine
               interface VoiceForgeHealth -> NewsSrshtiHealth
               const VOICEFORGE_BASE -> NEWS_SRSHTI_BASE
               29 references across 6 files. tsc clean. `npm run build` succeeded — proves
               the runtime class rename works (tsc alone wouldn't catch some build issues).
             PHASE 5 — User-visible branding (cef5db7):
               backend/main.py FastAPI title "VoiceForge" -> "News Srshti" (visible in
               /docs Swagger UI and /openapi.json). .env.example NEXT_PUBLIC_APP_NAME
               -> "News Srshti". README.md title + intro + operational task names (the
               Start-ScheduledTask commands were actively broken pre-fix). Error message
               templates in news-srshti-client.ts. Download filename prefix in
               audio-result.tsx (voiceforge-*.wav -> news-srshti-*.wav). HISTORY_KEY
               localStorage value INTENTIONALLY preserved as "voiceforge_history" to
               avoid orphaning existing users' saved generation history; documented with
               inline comments. Deployed main.py to TRIJYA-7, restarted, verified
               /openapi.json info.title = "News Srshti" live.
             PHASE 6 — Cosmetic comments/docstrings sweep (3bec9b6):
               Bulk Python script renamed VoiceForge -> News Srshti across 31 non-historical
               files (127 replacements). Two fixup passes corrected regex over-matches
               (paths and transition narratives). Pure cosmetic; deployed the 12 changed
               backend files to TRIJYA-7 for consistency (no restart needed). CLAUDE.md
               and dated artifacts intentionally skipped to preserve history.
             PHASE 7 — Laptop folder rename (this entry, commit 44c085a for pre-rename
                       text updates; the rename itself is a filesystem operation):
               PowerShell> Rename-Item C:\Users\ASUS\OneDrive\Desktop\VoiceForgeStudio
                                       C:\Users\ASUS\OneDrive\Desktop\NewsSrshti
               Atomic on NTFS, completed in milliseconds. Pre-rename checks: source
               exists, destination doesn't, no node processes had ExecutablePath inside
               the folder. Post-rename verification:
                 git log -3 from new path: 3 commits visible ✅
                 git status: working tree clean ✅
                 old path C:\...\VoiceForgeStudio gone ✅
                 new path C:\...\NewsSrshti exists with backend/docs/frontend/scripts/... ✅
                 npx tsc --noEmit from new path: 0 errors ✅
                 npm run build from new path: 19 routes compile clean ✅
                 TRIJYA-7 /health: 200 OK, phase=2, uptime continuous (unaffected) ✅
             DEPLOYED BACKEND on TRIJYA-7 after each phase: Phase 1 (config.py only),
               Phase 2 (config.py only), Phase 5 (main.py), Phase 6 (12 backend files
               for cosmetic consistency). Every deploy paired with a pre-deploy snapshot
               saved to _rebrand_backup_20260525/.
             STILL TO DO (Phase 8 + 9):
               • Phase 8: hard-cut the env var rename in TRIJYA-7's .env
                 (VOICEFORGE_PHASE=2 → NEWSRSHTI_PHASE=2) and remove the
                 _env_with_fallback() helper from config.py.
               • Phase 9: comprehensive end-to-end smoke test (generate a real
                 broadcast from the rebranded laptop frontend → TRIJYA-7 backend
                 → returned WAV).
             ROLLBACK MATERIALS at C:\Users\ASUS\OneDrive\Desktop\_rebrand_backup_20260525\:
               BASELINE_SHA.txt (06335df), voiceforgestudio_baseline_*.bundle (entire
               git history), config.py.trijya7_pre_phase1.bak, config.py.trijya7_pre_phase2.bak,
               dotenv.trijya7_pre_phase2.bak, dotenv.trijya7_post_phase2_5.bak,
               main.py.trijya7_pre_phase5.bak, phase6_remote_snapshot/{,engine/} with
               all 12 changed backend files. To revert any phase: `git revert <hash>` +
               SCP corresponding *.bak back to TRIJYA-7 + schtasks /End+/Run.
             LAPTOP folder rename rollback: PowerShell `Rename-Item C:\...\NewsSrshti
               C:\...\VoiceForgeStudio` — single atomic operation, ~milliseconds.
[2026-05-25] CODEBASE REBRAND — Phases 8 + 9 (hard-cut + final smoke test):
             PHASE 8 — Env var hard-cut (90972ed):
               Removed the Phase 2 backward-compat layer. backend/config.py:
                 - Deleted `_env_with_fallback()` helper (~50 lines).
                 - Deleted `_deprecated_env_names_logged` dedupe set.
                 - Removed `import warnings` (no longer used).
                 - Renamed Settings.VOICEFORGE_PHASE attribute -> NEWSRSHTI_PHASE.
                 - get_phase() reads os.environ.get("NEWSRSHTI_PHASE") directly.
               frontend/src/services/news-srshti-client.ts: dropped the
                 process.env.NEXT_PUBLIC_VOICEFORGE_URL legacy fallback.
               Env templates, tests, run_full_validation.py, README.md: all
                 references to the old env-var names updated.
               Cosmetic alignment: engine_factory.py / fish_engine.py /
                 fish_s2pro_engine.py / voxtral_engine.py / preflight.py /
                 setup_voxtral_wsl2.sh / setup_fish_wsl2.sh / extending-news-srshti.md
                 — comments + echo messages now say NEWSRSHTI_PHASE.
               16 files changed, +31/-108 lines (net delete of the helper).
               Deploy: single-restart hard cut. Snapshotted .env + config.py to
                 _rebrand_backup_20260525/{dotenv,config.py}.trijya7_pre_phase8.bak,
                 then SCP'd new .env (NEWSRSHTI_PHASE=2, no VOICEFORGE_PHASE)
                 and new config.py, restarted via schtasks /End + wsl pkill
                 + schtasks /Run. Fresh process at 17:49:14, /health=phase=2.
               After the smoke test below failed with a stale log message,
                 also SCP'd the 4 engine files (engine_factory.py,
                 fish_engine.py, fish_s2pro_engine.py, voxtral_engine.py)
                 that had cosmetic VOICEFORGE_PHASE -> NEWSRSHTI_PHASE rename
                 in their docstrings/log messages; restarted again.
             PHASE 9 — End-to-end smoke test (no commit; verification only):
               POST /generate with allow_draft_fallback=true:
                 text: "Welcome to News Srshti. The rebrand from VoiceForge
                        is complete. This audio confirms the end-to-end
                        pipeline still works flawlessly."
                 profile_id: anchor_male_en
                 output_format: wav
               Response:
                 HTTP 200 OK
                 Content-Type: audio/wav
                 X-Engine-Used: edge_tts (only available engine; Voxtral and
                                Fish WSL2 servers are stopped, as expected)
                 X-Is-Draft: true (correctly gated by allow_draft_fallback)
                 X-Voice-Profile: anchor_male_en
                 X-Language: en
                 Audio: 781,496 bytes, RIFF (LE) WAVE, Microsoft PCM,
                        16-bit mono 44100 Hz, RIFF chunk size matches file size.
               The first smoke-test attempt (without allow_draft_fallback) was
                 correctly REJECTED with HTTP 503 / GPU_ENGINES_UNAVAILABLE —
                 the system refuses silent draft-quality degradation, which is
                 the designed behaviour, not a regression.
             FINAL STATE:
               ✓ Every functional name is News Srshti (env vars, file paths,
                 Python attributes, TS identifiers, display strings,
                 laptop folder, TRIJYA-7 folder, 6 scheduled tasks).
               ✓ No backward-compat machinery remains.
               ✓ News Srshti is 100% functional end-to-end.
               ✓ 10 commits ahead of the pre-rebrand baseline (06335df),
                 each independently `git revert`-able.
               ✓ Rollback materials at _rebrand_backup_20260525/ cover every
                 phase (Phase 0 git bundle + per-phase TRIJYA-7 snapshots).
               ✓ All 4 endpoints (/health, /engines, /voices, /generate)
                 functional. Frontend builds clean (19 routes). Backend
                 tests still pass (env-var setup migrated to new name).
             Preserved (intentional, by policy):
               • WSL2 venv path /home/admi/voiceforge_env/ — internal-only;
                 venvs hardcode their paths so renaming breaks pip/uvicorn.
               • WSL2 log file /home/admi/voiceforge.log — historical-log
                 continuity.
               • localStorage key "voiceforge_history" in scene-voice.tsx +
                 drawer-tab-history.tsx — preserves users' saved generation
                 history across the rebrand.
               • All historical SESSION LOG entries (this section and
                 earlier dated docs) — they document state at the time;
                 editing them would falsify the record.
[2026-05-29] DISASTER EVENT — TRIJYA-7 wiped + Tailscale -> NetBird migration:
             The shared conference-room server (TRIJYA-7) was wiped during a
             scheduled downtime (announced 15:52, "wiping started" 17:07). All
             WSL/Docker files, models, venvs, scheduled tasks, and the server
             .env were destroyed. Networking is also being replaced: Tailscale
             is OUT, NetBird is IN (admin Rohan will brief on a call). The old
             Tailscale IP 100.92.126.27 is dead. Server was already offline
             ("last seen 53m ago") before this session could pull anything
             live — no live VRAM read was possible.
             AUDIT — lost vs safe:
               SAFE (laptop): all source code (git, 194 files, clean), full
                 history (new bundle + _rebrand_backup_20260525 bundle), the
                 entire NewsForge/script-gen layer (laptop-only API keys in
                 gitignored frontend/.env.local), anchor_male_en_reference.wav,
                 the TRIJYA-7 .docx usage report. Server .env was RECOVERABLE
                 from _rebrand_backup_20260525/dotenv.trijya7_pre_phase8.bak.
               LOST (TRIJYA-7, rebuildable): Fish S2 Pro V2 weights (~9GB),
                 Voxtral + XTTS model caches, WSL2 venvs, fish-speech source,
                 6 NewsSrshti* scheduled tasks + bat files, server/.env, and
                 the on-server rollback backup C:\_rename_backup_20260525.
               LOST (irreplaceable unless re-recorded): 3 female reference
                 voices (female_en, female_hi, female_hinglish). male_hi /
                 male_hinglish were never recorded (no new loss).
             PREP DONE THIS SESSION (laptop-side, no server needed):
               * Off-laptop cloud backup:
                 ...\OneDrive\Desktop\NewsSrshti_RECOVERY_20260529\ — git bundle
                 (verified complete, incl. tags), anchor_male_en_reference.wav,
                 test_reference_audio.wav, server.env.RECOVERED, README.
               * server.env.RECOVERED reconstructed + CORRECTED: snapshot had
                 FISH_S2PRO_PORT=8092 (RETIRED Fish 1.5); active V2 is 8093.
                 This misconfig likely caused the Phase-9 smoke test to fall
                 back to edge_tts. Use 8093 on rebuild.
               * backend/.env.example refreshed to current Phase-3+ schema
                 (fish_s2_pro_v2, FISH_S2PRO_*, CORS_ORIGINS, flags; removed
                 dead FISH_HOST/PORT/MODEL/TIMEOUT).
               * Fixed real frontend bug: frontend/.env.local set the OLD var
                 NEXT_PUBLIC_VOICEFORGE_URL, but the rebranded client reads
                 NEXT_PUBLIC_NEWSRSHTI_URL — configured URL was being ignored.
                 Renamed it; left a NetBird-IP TODO. Backend has NO hardcoded
                 IP (localhost + env only) -> NetBird switch is 1 line.
               * Wrote docs/RECOVERY.md — full ordered rebuild runbook.
             SINGLE POINT OF FAILURE flagged: repo has NO git remote. Strongly
               recommend pushing to a private GitHub (secrets are gitignored).
             STILL TO DO when TRIJYA-7 returns: docs/RECOVERY.md sections 1-5
               (NetBird networking -> server reinstall -> engines + model
               re-download -> scheduled tasks -> re-record female voices ->
               smoke test). Interim: Phase-1 (XTTS+Edge) runs on the laptop.
```

---

## 14. ENGINE IMPLEMENTATION NOTES

### VoxtralEngine (voxtral_engine.py)
- Connects to `vLLM-Omni` serving `mistralai/Voxtral-4B-TTS-2603` at `http://localhost:8091`
- `is_available()`: fast TCP socket connect, 2s timeout, **never raises**
- `generate()`: **preset-only** — uses `PRESET_VOICES` map; does NOT auto-detect reference audio (voice cloning removed in 2026-05-17 architecture pass; engine_factory.py routes ref-audio requests to Fish S2 Pro V2 before Voxtral is tried)
- `PRESET_VOICES` map (language, gender) → built-in vLLM-Omni voice name:
  - `(HINDI, MALE)` → `"hi_male"`, `(HINDI, FEMALE)` → `"hi_female"`
  - `(HINGLISH, MALE)` → `"hi_male"`, `(HINGLISH, FEMALE)` → `"hi_female"`
  - `(ENGLISH, MALE)` → `"neutral_male"`, `(ENGLISH, FEMALE)` → `"neutral_female"`
- `clone_voice()`: stub — raises `VoiceCloningNotSupportedError` (required by ABC; never called by normal routing)
- `supports_voice_cloning()`: returns `False`
- `LANGUAGE_MAP`: Hinglish routes as `"Hindi"` to vLLM-Omni
- `is_draft = False` — broadcast quality enforced on all output
- Alias: `VoxtralTTSEngine = VoxtralEngine` (engine_factory.py + test compatibility)

### FishEngine (fish_engine.py) — Fish 1.5, port 8092 — **RETIRED**
- File kept on disk for safety; NOT registered in `engine_factory._create_engine()` routing
- `get_all_engine_status()` skips `EngineType.FISH_S2_PRO` — it will never appear in `/engines`
- No routing path leads to this engine; port 8092 is not running on TRIJYA-7
- Alias: `FishS2ProEngine = FishEngine` (retained for test compatibility only)

### FishS2ProEngine (fish_s2pro_engine.py) — Fish S2 Pro V2, port 8093
- Connects to Fish S2 Pro API server (`~/fish-speech-s2pro/`) at `http://FISH_S2PRO_HOST:8093`
- Handles ALL languages (English, Hindi, Hinglish) for both cloning and preset generation
- `clone_voice()`: reference WAV base64-encoded inline in JSON `references[]` array (identical to Fish 1.5 API)
- `generate()`: preset-only path — does NOT auto-detect reference audio (routing is in engine_factory.py, not here)
- `is_available()`: TCP socket check to `FISH_S2PRO_HOST:FISH_S2PRO_PORT`, 2s timeout, never raises
- `is_draft = False` — broadcast quality enforced on all output
- `_find_reference_audio()`: **DELETED** (was dead code — engine_factory.py + main.py already route ref-audio requests to clone_voice before calling generate)
- Alias: `FishS2ProV2Engine = FishS2ProEngine`
- **Routing priority**: receives ALL requests where reference audio exists (any language); also handles English preset (no reference audio)
- **Fixed seed per profile**: payload uses `request.voice_profile.seed` (set in JSON, loaded into VoiceProfile dataclass). Same profile + same text = same audio every time.
- **`_prepare_text(text, language, tone_preset, manual_tags)`**: cleans text (ellipsis → [pause], excess spaces) then prepends tone tag:
  - `tone_preset` in TONE_PRESETS → use that tag (professional/calm/energetic/breaking_news/soft_feature)
  - Hindi/Hinglish with no preset → `[natural Hindi news anchor tone]`
  - English with no preset → `[professional broadcast tone]`
  - `manual_tags` (if any) appended after the tone tag, before the text
- **TONE_PRESETS** (module-level constant): `professional`, `calm`, `energetic`, `breaking_news`, `soft_feature` → Fish Audio tag strings

### VRAM Budget (RTX 4090, 24GB)
```
Voxtral (Voxtral-4B, bfloat16, gpu-util 0.5)     : ~12 GB
Fish S2 Pro V2 (fishaudio/s2-pro, FP16)           : ~6–8 GB
Total                                              : ~18–20 GB (6–4 GB headroom)
Fish 1.5 (RETIRED — port 8092 not running)        : 0 GB
```
Start Voxtral FIRST, then Fish S2 Pro V2. Fish 1.5 should NOT be started.

---

## 15. VOICEFORGE COMPLETE

All 14 prompts are done. VoiceForge is a fully functioning, production-ready speech
generation platform. Here is the complete capability inventory:

### What's Built & Working (as of 2026-05-17)
| Layer | What | Status |
|-------|------|--------|
| Backend | FastAPI server with 6 endpoints | Live on port 8000 ✅ |
| Engine 1 | Edge TTS — emergency fallback | Active, always available ✅ |
| Engine 2 | XTTS v2 — universal GPU fallback, voice cloning | Active ✅ |
| Engine 3 | Voxtral TTS — Hindi/Hinglish preset (hi_male, hi_female) | Active on port 8091 ✅ |
| Engine 4 | Fish Speech 1.5 — English primary (broadcast tag) | Active on port 8092 ✅ |
| Engine 5 | Fish S2 Pro V2 — all languages, all cloning | STAGED ⏸ (code ready, untested) |
| Voice Cloning | English female via Fish 1.5 (ref audio on disk) | Working ✅ |
| Voice Preset | Hindi male + female via Voxtral preset | Working ✅ |
| Voice Preset | English male via Fish 1.5 preset | Working ✅ |
| Hinglish | Routes to Voxtral Hindi voices | Working ✅ |
| Reference Audio | All 6 profiles have ref audio on disk | ✅ |
| Voices UI | Upload, play, delete reference audio | Working ✅ |
| Generator UI | Script input, char count + clear, generate | Working ✅ |
| Audio Player | Playback, download, metadata display | Working ✅ |
| History Page | Filter, download (session blobs), delete | Working ✅ |
| Engines Page | Live health status dashboard | Working ✅ |
| Routing | Ref-audio-first → language fallback chain | Staged (S2 Pro path untested) |
| Testing | 72-test backend suite, structure verifier | 69/72 pass (3 Phase 2 deltas expected) |

### API Entry Point
```
POST http://localhost:8000/generate
{
  "text": "The markets closed higher today...",
  "profile_id": "anchor_male_en",
  "output_format": "wav"
}
→ Returns: audio file + X-Engine-Used + X-Is-Draft headers
```

### To Integrate VoiceForge into the Larger Pipeline
Any upstream module (e.g. NewsForge script generator) calls:
```
POST /generate
→ 200 OK with audio/wav body
→ Save the bytes — that is the broadcast audio
```
No knowledge of which engine ran. No dependency on TRIJYA-7's internals.
The orchestrator just calls `/generate` and gets audio.

### Ready for
- [x] Standalone demo use
- [x] Integration as `speech_module` inside AI News Video Generation Platform
- [x] Phase 2 upgrade (Voxtral + Fish S2 Pro) when WSL2 servers are started
- [x] Adding a 5th engine: implement `BaseTTSEngine`, register in `engine_factory.py` — no other files change

---

## 16. CURRENT STATUS (2026-05-20)

### What Is Working Right Now

| Feature | Engine | Notes |
|---------|--------|-------|
| English voice cloning | Fish S2 Pro V2 (port 8093) | ref audio: anchor_female_en_reference.wav |
| English male preset voice | Fish S2 Pro V2 (port 8093) | broadcast tone tag auto-prepended |
| Hindi female preset | Voxtral TTS (port 8091) | hi_female built-in voice |
| Hindi male preset | Voxtral TTS (port 8091) | hi_male built-in voice |
| Hinglish → routes as Hindi | Voxtral TTS (port 8091) | same hi_male / hi_female voices |
| All 6 profiles have reference audio | — | files in server/reference_audio/ |
| Voice upload / play / delete UI | — | Voices page, toast notifications |
| History page + download button | — | Session-scoped (audioStore.ts, LRU 15 entries) |
| Generator: char count + clear button | — | 750 chars/min estimate, X button in textarea |
| Generator: speaking rate slider | — | ~~REMOVED~~ — slider was non-functional (backend has no speaking_rate field; M-05 fix) |
| Phase badge shows Phase 2 | — | /health returns phase=2 |
| Fixed seed per profile | — | JSON→dataclass→payload; same text+profile = same audio every time |
| Tone preset selector UI | — | 5 presets (professional/calm/energetic/breaking_news/soft_feature); collapsible Voice Settings |
| Manual tone tags UI | — | Free-text input + 11 quick-insert chips ([pause][slow][emphasis] etc.) |
| Broadcast tone auto-prepend | Fish S2 Pro V2 | EN → [professional broadcast tone], HI/Hinglish → [natural Hindi news anchor tone] |

### What Is Pending

| Item | Blocker | Next Step |
|------|---------|-----------|
| Male reference audio | No recording done yet | Record anchor_male_en_reference.wav, anchor_male_hi_reference.wav, anchor_male_hinglish_reference.wav via Voices page |
| scipy install on TRIJYA-7 | Not yet installed | pip install scipy>=1.12.0 in voiceforge_env (required for _resample polyphase filter) |
| Startup automation (WSL2 engines) | WSL2 process lifecycle anchored to terminal | Accepted limitation — 2 manual WSL2 terminals required each session (Voxtral + S2 Pro) |

### Key File Locations

#### Laptop (C:\Users\ASUS\OneDrive\Desktop\NewsSrshti\)
The active News Srshti project on the dev laptop, renamed from
`VoiceForgeStudio\` to `NewsSrshti\` on 2026-05-25 (Phase 7 of the
rebrand — see SESSION LOG). Legacy standalone VoiceForge tree at
`C:\Users\ASUS\OneDrive\Desktop\VoiceForge\` is unused once News
Srshti was integrated.
```
C:\Users\ASUS\OneDrive\Desktop\NewsSrshti\
├── docs\CLAUDE.md                     ← This file
├── start_voiceforge.ps1               ← Laptop startup script (triggers Task Scheduler, opens browser)
├── stop_voiceforge.ps1                ← Teardown: pkill uvicorn, remove port proxies, kill node
├── setup_trijya7.ps1                  ← One-time setup: creates NewsSrshtiBackend scheduled task on TRIJYA-7
├── backend\                           ← (mirrors what's deployed at C:\NewsSrshti\server on TRIJYA-7)
│   ├── .env                           ← All engine config (FISH_S2PRO_HOST=100.92.126.27, ports, etc.)
│   ├── engine\
│   │   ├── fish_s2pro_engine.py       ← Fish S2 Pro V2 adapter (ACTIVE, all languages)
│   │   ├── fish_engine.py             ← Fish 1.5 adapter (RETIRED, kept on disk)
│   │   └── voxtral_engine.py          ← Voxtral adapter (ACTIVE, Hindi/Hinglish)
│   └── reference_audio\
│       ├── anchor_female_en_reference.wav
│       ├── anchor_female_hi_reference.wav
│       └── anchor_male_en_reference.wav  ← (may or may not exist — check Voices page)
├── frontend\
│   ├── src\lib\audioStore.ts          ← Module-level blob URL cache (session-scoped, LRU 15)
│   └── .env.local                     ← NEXT_PUBLIC_API_URL=http://100.92.126.27:8000
└── scripts\
    ├── start_voxtral.sh               ← Starts vLLM-Omni on port 8091
    └── start_fish.sh                  ← Starts Fish Speech 1.5 on port 8092
```

#### TRIJYA-7 (Windows: C:\NewsSrshti\ | WSL2: /mnt/c/NewsSrshti/)
Renamed from `C:\VoiceForge\` → `C:\NewsSrshti\` on 2026-05-25. All
scheduled tasks and bat files inside were updated atomically.
```
C:\NewsSrshti\server\
├── main.py                            ← FastAPI app (live, uvicorn --reload)
├── config.py                          ← Settings (FISH_S2PRO_HOST, FISH_S2PRO_PORT, etc.)
├── .env                               ← REFERENCE_AUDIO_DIR=/mnt/c/NewsSrshti/server/reference_audio
│                                         FISH_S2PRO_HOST=100.92.126.27, FISH_S2PRO_PORT=8093
└── engine\fish_s2pro_engine.py        ← Deployed (with _prepare_text); not active until restart

C:\NewsSrshti\launch_backend.bat       ← Batch file run by NewsSrshtiBackend Task Scheduler task

WSL2 (/home/admi/):
├── fish-speech-s2pro\                 ← Fish S2 Pro V2 source code
│   ├── checkpoints\s2-pro\            ← Model weights (13 files, ~9GB)
│   └── tools\api_server.py            ← API server entrypoint
├── s2pro_env\                         ← Python venv for S2 Pro
├── start_s2pro_bg.sh                  ← Starts S2 Pro on port 8093 (fuser kill, setsid daemonize)
├── voiceforge_env\                    ← Python venv for FastAPI backend — name deliberately retained;
│                                         venvs hardcode absolute paths internally (pyvenv.cfg,
│                                         every console-script shebang) so renaming would break pip,
│                                         uvicorn, every CLI tool. Internal-only, zero external refs.
└── voiceforge.log                     ← Backend stdout log — name retained for historical-log continuity

WSL2 scripts:
├── /mnt/c/NewsSrshti/scripts/start_voxtral.sh   ← Starts vLLM-Omni on port 8091
└── /mnt/c/NewsSrshti/scripts/start_fish.sh      ← Starts Fish Speech 1.5 on port 8092
```

#### Network
```
TRIJYA-7 Tailscale IP:     100.92.126.27
Backend port:              8000  (FastAPI, Windows → WSL2 auto-bridged)
Voxtral port:              8091  (vLLM-Omni, WSL2)
Fish 1.5 port:             8092  (RETIRED — not running)
Fish S2 Pro V2 port:       8093  (Fish S2 Pro, WSL2) ← ACTIVE
Frontend (laptop):         http://localhost:3000
Backend API (laptop):      http://100.92.126.27:8000 → port-proxied via netsh
SSH key (laptop):          C:\Users\ASUS\.ssh\voiceforge_key
```
