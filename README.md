# News Srshti

> **Unified AI news production platform.** Type a topic → AI writes a polished
> broadcast script → AI speaks it in a broadcast-quality anchor voice.

News Srshti merges two predecessor projects into a single end-to-end
pipeline:

| Predecessor | Role | Now Lives In |
|------------|------|--------------|
| NewsForge | LLM-powered script generation (Gemini, Groq, OpenAI) | `frontend/` (Step 1) |
| VoiceForge | Multi-engine TTS (Edge, XTTS, Voxtral, Fish S2 Pro) | `backend/` + `frontend/` (Step 2) |

The flow is a 2-step wizard:

```
   ┌──────────────────────────┐         ┌──────────────────────────┐
   │  Step 1 — Script         │ ──────▶ │  Step 2 — Voice          │
   │  Topic/Doc → LLM script  │         │  Script → broadcast WAV  │
   │  (Next.js + Gemini/Groq) │         │  (Next.js → FastAPI TTS) │
   └──────────────────────────┘         └──────────────────────────┘
            localhost:3002 /                  localhost:3002 /voice
                  │                                  │
                  └────────── one Next.js app ───────┘
                                    │
                       calls News Srshti backend over Tailscale
                                    │
                                    ▼
                          ┌─────────────────────────┐
                          │  TRIJYA-7 (RTX 4090)    │
                          │  FastAPI :8000          │
                          │   ├─ Edge TTS           │
                          │   ├─ XTTS v2            │
                          │   ├─ Voxtral :8091      │
                          │   └─ Fish S2 Pro :8092  │
                          └─────────────────────────┘
```

---

## 📁 Folder layout

```
NewsSrshti/                     ← laptop project folder (renamed from
│                                  VoiceForgeStudio on 2026-05-25)
├── README.md                   ← you are here
├── .env.example                ← env template (copy → .env.local in frontend/)
├── .gitignore
│
├── frontend/                   ← Next.js 16 app — the only UI
│   ├── src/app/page.tsx        ← Step 1: NewsForge script generation
│   ├── src/app/voice/page.tsx  ← Step 2: News Srshti voice picker + audio
│   ├── src/services/           ← gemini-client.ts, groq-client.ts,
│   │                             news-srshti-client.ts, …
│   ├── src/components/voice/   ← LanguageSelector, VoiceProfileGrid,
│   │                             AudioResult
│   └── package.json
│
├── backend/                    ← FastAPI source for the TTS server
│   │                             (the running copy lives on TRIJYA-7)
│   ├── main.py                 ← API: /health /engines /voices /generate
│   ├── engine/                 ← edge_engine, xtts_engine, voxtral_engine,
│   │                             fish_s2pro_engine + base_engine ABC
│   ├── voice_profiles/         ← 6 anchor JSONs (en/hi/hinglish × m/f)
│   ├── reference_audio/        ← reference WAVs for voice cloning
│   └── requirements.txt
│
├── scripts/                    ← deployment + validation tooling
│   ├── voxtral_server.py       ← custom FastAPI wrapper for Voxtral
│   │                             (deploy on TRIJYA-7 inside WSL2)
│   ├── start_voxtral.sh        ← WSL2 launcher for voxtral_server.py
│   ├── start_fish.sh           ← WSL2 launcher for fish-speech
│   ├── setup_voxtral_wsl2.sh   ← one-time vLLM-Omni install
│   ├── setup_fish_wsl2.sh      ← one-time fish-speech install
│   ├── run_full_validation.py  ← end-to-end test orchestrator
│   ├── test_phase1_backend.py  ← 72-test API suite
│   ├── test_engines.py         ← engine availability table
│   ├── verify_structure.py     ← folder/file integrity check
│   ├── static_check_backend.py ← py_compile + import smoke test
│   └── create_test_reference_audio.py
│
└── docs/                       ← architecture + history
    ├── CLAUDE.md               ← full project brain (read first)
    ├── PHASE1_HEALTH_REPORT.md
    ├── PHASE2_HEALTH_REPORT.md
    ├── VALIDATION_REPORT.md
    ├── API_DOCS.md
    └── README.md               ← original VoiceForge README
```

---

## 🚀 Run locally

### Prerequisites
- Node.js 18+ (frontend)
- Python 3.10+ (backend, if running locally — usually you'll just point at TRIJYA-7)
- A reachable News Srshti backend (TRIJYA-7 via Tailscale, or local)

### 1. Configure
```bash
cd frontend
cp .env.example .env.local
# Edit .env.local — set GEMINI_API_KEY, GROQ_API_KEY, NEXT_PUBLIC_NEWSRSHTI_URL
# (NEXT_PUBLIC_VOICEFORGE_URL also still works for backward compat — Phase 8 hard-cut pending)
```

### 2. Install + start the frontend
```bash
cd frontend
npm install
npm run dev
# → http://localhost:3000
```

### 3. (Optional) Start the backend locally
You usually point the frontend at the TRIJYA-7 backend over Tailscale.
But to run the backend on your own machine instead:
```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

Then point the frontend at it: `NEXT_PUBLIC_NEWSRSHTI_URL=http://localhost:8000`.

---

## 🌍 Production deployment (TRIJYA-7)

The production backend lives on **TRIJYA-7** (Windows 11 + RTX 4090, reachable
via Tailscale at `100.92.126.27`).

| Component | Where it runs | Port |
|-----------|--------------|------|
| FastAPI backend | WSL2 Ubuntu | 8000 |
| Voxtral TTS (custom wrapper) | WSL2 Ubuntu | 8091 |
| Fish S2 Pro | WSL2 Ubuntu | 8092 |
| Windows port-proxies | Windows host | forward 0.0.0.0:8000/8091/8092 → WSL |

To redeploy / restart:
```powershell
# On TRIJYA-7 (tasks renamed News Srshti* → NewsSrshti* on 2026-05-25)
Start-ScheduledTask -TaskName NewsSrshtiBackend
Start-ScheduledTask -TaskName NewsSrshtiVoxtral
Start-ScheduledTask -TaskName NewsSrshtiFish
```

See `docs/CLAUDE.md` for the full setup history and architectural rationale.

---

## ✅ Validate the full pipeline

```bash
python scripts/run_full_validation.py
```

Produces `VALIDATION_REPORT.md` covering 6 layers: structure, backend static,
frontend static, backend live (72 tests), engine routing, frontend e2e.

---

## 📜 License

All TTS engines (XTTS v2 CPML, Voxtral CC BY-NC 4.0, Fish Audio Research) are
**non-commercial only** during the research/build phase. Re-evaluate before
any commercial deployment.
