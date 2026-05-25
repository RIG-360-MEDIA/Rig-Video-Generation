# Extending News Srshti — Handover Guide

> If you're picking up News Srshti for the first time, this is the only
> document you have to read to make changes. Everything else is reference.

News Srshti was built around the rule that **every part of it must be
replaceable without rewriting the rest**. New TTS engines, new languages,
new LLM providers, new voice anchors, new audio formats — each lives in its
own small file behind a stable interface. This document tells you exactly
which file to touch for each kind of change.

---

## 1. The mental model

News Srshti is two halves talking over HTTP:

```
┌─────────────────────────────┐         ┌──────────────────────────────┐
│  Frontend (Next.js)          │  HTTP   │  Backend (FastAPI)            │
│  /frontend                   │ ◄────►  │  /backend                     │
│                              │         │                                │
│  • Compose scene (script)    │         │  • Pydantic request models    │
│  • Voice scene (broadcast)   │         │  • Engine factory (routing)   │
│  • Air scene (playback)      │         │  • Engine adapters (TTS impls)│
│  • Voice library (IndexedDB) │         │  • Lifecycle (load/unload)    │
└─────────────────────────────┘         └──────────────────────────────┘
                                                  │
                                                  ▼
                                        ┌──────────────────────────────┐
                                        │  TTS engines on the GPU host │
                                        │  • Fish S2 Pro V2  :8093     │
                                        │  • Voxtral         :8091     │
                                        │  • XTTS v2 (in-proc)         │
                                        │  • Edge TTS (cloud, no GPU)  │
                                        └──────────────────────────────┘
```

The two halves are completely independent. You can swap the LLM provider
on the frontend without touching the backend; you can add a TTS engine on
the backend without touching the frontend; you can change the voice
library schema in the browser without touching either.

---

## 2. The four extension points you'll hit most often

### 2.1 Adding a new TTS engine

**Time:** 30 minutes if the engine already has an HTTP API, 1–2 hours if you need a wrapper.

**Files to touch:**

1. **`backend/engine/<your_engine>_engine.py`** (new file)
   Subclass `BaseTTSEngine` and implement the six abstract methods.
   The simplest reference implementation is `backend/engine/edge_engine.py`.
   Copy that as a starting template.

2. **`backend/engine/base_engine.py`** (one line)
   Add a new value to the `EngineType` enum:
   ```python
   class EngineType(str, Enum):
       EDGE_TTS = "edge_tts"
       ...
       MY_NEW_ENGINE = "my_new_engine"   # ← here
   ```

3. **`backend/engine/engine_factory.py`** (one row)
   Add one entry to `_ENGINE_REGISTRY`:
   ```python
   EngineType.MY_NEW_ENGINE.value: (
       "engine.my_new_engine", "MyNewEngine",
       "Install hint shown in error messages.",
   ),
   ```

4. **`backend/engine/engine_subprocess.py`** (optional, only if the
   engine runs as a separate subprocess and needs lifecycle management)
   Add an `_EngineSpec` entry in `_build_specs()`. Use the existing
   Voxtral and Fish v2 entries as a template.

5. **`backend/config.py`** (optional)
   Add `<MY_ENGINE>_HOST`, `<MY_ENGINE>_PORT` env vars if the engine is
   a network service. If it's in-process Python, skip this.

6. **No frontend changes required.** The frontend never references engines
   by name — it relies on the backend's routing to pick the right one.

**Done.** Your engine now participates in the fallback chain, can be
warmed by `/prewarm`, appears in `/engines`, and is fully usable.

### 2.2 Adding a new language

**Time:** 1–2 hours including prompt tuning.

**Files to touch:**

1. **`backend/engine/base_engine.py`** (one line)
   Add to the `Language` enum:
   ```python
   class Language(str, Enum):
       ENGLISH = "en"
       HINDI = "hi"
       HINGLISH = "hinglish"
       SPANISH = "es"   # ← here
   ```

2. **`backend/config.py`** (one block)
   Add a primary engine env var:
   ```python
   ENGINE_SPANISH_PRIMARY: str = field(
       default_factory=lambda: _str("ENGINE_SPANISH_PRIMARY", "fish_s2_pro_v2")
   )
   ```
   And register it in `get_primary_engine_for_language()`.

3. **`backend/voice_profiles/anchor_male_es.json`** + female
   (new files) — copy `anchor_male_en.json` and adjust:
   ```json
   {
     "profile_id": "anchor_male_es",
     "language": "es",
     "gender": "male",
     "display_name": "Anchor (Spanish, Male)",
     "engine_preference": ["fish_s2_pro_v2", "xtts_v2", "edge_tts"],
     "reference_audio_filename": "anchor_male_es.wav"
   }
   ```

4. **`frontend/src/types/input.types.ts`** (one line)
   Extend `ScriptLanguage`:
   ```ts
   export type ScriptLanguage = "english" | "hindi" | "hinglish" | "spanish";
   ```

5. **`frontend/src/lib/constants.ts`** (one row)
   Add to `LANGUAGE_WPM`:
   ```ts
   spanish: 145,   // typical broadcast pace
   ```
   And add UI strings for the language picker.

6. **`frontend/src/services/script-generator.ts`** (one block)
   Add Spanish-specific instructions to the `BROADCAST_SYSTEM_PROMPT`.
   Use the existing Hindi/Hinglish sections as a template — explicitly
   call out: alphabet, number formatting conventions, gendered grammar
   rules (if applicable), broadcast register, sign-off phrases.

7. **`backend/lib/validators.ts`** (if frontend) + Pydantic validators
   on the backend — update the enum literal in:
   ```ts
   language: z.enum(["english", "hindi", "hinglish", "spanish"])
   ```

**Done.** Spanish now flows through the full pipeline.

### 2.3 Adding a new LLM provider (frontend)

**Time:** 1 hour.

**Files to touch:**

1. **`frontend/src/services/<provider>-client.ts`** (new file)
   Copy `gemini-client.ts` as the template. Implement the `getModel()`
   factory function.

2. **`frontend/src/config/api-config.ts`** (one block)
   Add the provider's config:
   ```ts
   anthropic: {
     model: "claude-3-5-sonnet-20241022",
     baseURL: "https://api.anthropic.com/v1",
     maxTokens: 8192,
     temperature: 0.4,
   },
   ```

3. **`frontend/src/services/script-generator.ts`** (one entry)
   Add the provider to `providerChain` in `runScriptGenerator`:
   ```ts
   {
     name: "anthropic",
     initial: () => callAnthropic(storyBriefing),
     expand: retryWithAnthropic,
     modelLabel: () => API_CONFIG.anthropic.model,
   },
   ```

4. **Same for `prompt-architect.ts`** — add the fallback function +
   register in the cascade.

5. **`.env.local`** — add `ANTHROPIC_API_KEY` (server-side, not exposed
   to the browser).

**Done.** The new provider is now in the cascade. If Gemini, Groq, and
Cerebras all 429, your new provider takes over automatically.

### 2.4 Replacing a model version (same provider)

**Time:** 5 minutes.

For a backend TTS model (e.g. Voxtral 4B → Voxtral 7B):

1. Update `VOXTRAL_MODEL=mistralai/Voxtral-7B-TTS-XYZ` in `backend/.env`.
2. Restart `NewsSrshtiBackend` scheduled task.
3. Re-run `python scripts/preflight.py --base-url http://...` to verify.

For a frontend LLM (e.g. `gemini-2.5-flash` → `gemini-3.0-flash`):

1. Edit `frontend/src/config/api-config.ts`:
   ```ts
   gemini: {
     model: "gemini-3.0-flash",   // ← here
     fallbackModel: "gemini-3.0-flash-lite",
     ...
   }
   ```
2. Rebuild + redeploy the frontend.

That's it. No other files change.

---

## 3. Less-frequent extension points

### 3.1 Adding a new voice anchor (no new language)

1. Drop a reference WAV file into `backend/reference_audio/`.
2. Use the frontend Voices page → "Add voice" → upload the WAV.
3. The Voice Library is browser-local (IndexedDB) by design, so multiple
   anchors per language are first-class without backend changes.

### 3.2 Adding a new audio output format (e.g. OGG)

1. Backend: add `OGG = "ogg"` to `OutputFormat` enum in `base_engine.py`.
2. Backend: each engine that supports OGG handles it in its `generate()`.
3. Frontend: add `"ogg"` to the `OutputFormat` union in `news-srshti.ts`.

WAV is the universal fallback — engines that don't support OGG should
emit WAV and let the API layer convert if needed.

### 3.3 Adding a new API endpoint

1. Backend: add the route in `backend/main.py` with a Pydantic request/
   response model. Use the existing `/generate` and `/clone-voice`
   handlers as templates — they show the full pattern (validation,
   semaphore, error mapping).
2. Frontend: add a typed wrapper in
   `frontend/src/services/news-srshti-client.ts` next to the existing
   `generateSpeech`, `prewarmEngine`, etc.
3. Both halves use the same Pydantic / Zod schema shape — keep them in
   sync by hand (or by codegen if you set that up later).

### 3.4 Adding a new on-screen scene

1. Create `frontend/src/components/srshti/scene-<name>.tsx`.
2. Register the scene in the studio state machine
   (`frontend/src/lib/studio-state.ts`) — one entry.
3. Add a route case in the top-bar / drawer that switches to your scene.

---

## 4. The handful of things you CAN'T change without thinking carefully

These exist because they're the contract between two parts of the system.
You CAN change them, but you have to change both sides in lockstep:

| Thing | Owner | Co-owner |
|---|---|---|
| Voice profile JSON shape | `backend/voice_profiles/*.json` | `backend/profile_manager.py` |
| `EngineType` enum values | `backend/engine/base_engine.py` | All engine adapters that key on it |
| `/generate` request schema | `backend/main.py` `GenerateRequest` | `frontend/src/types/news-srshti.ts` `GenerateRequest` |
| `/prewarm` request schema | `backend/main.py` `PrewarmRequest` | `frontend/src/services/news-srshti-client.ts` `prewarmEngine` |
| Audio response headers (`X-Engine-Used`, `X-Is-Draft`, etc.) | `backend/main.py` `/generate` | `frontend/src/services/news-srshti-client.ts` |
| Script-language enum | `frontend/src/types/input.types.ts` | `backend/engine/base_engine.py Language` + Pydantic validators |

Whenever you change a row, update both sides AND add or update a unit
test in `backend/tests/` that locks the new contract.

---

## 5. Operational knobs (env vars only — no code changes)

Everything in this list can be tuned per deployment without recompiling:

| Env var | Effect |
|---|---|
| `NEWSRSHTI_PHASE` | `1` = legacy XTTS-only, `2` = full GPU lineup |
| `ON_DEMAND_LIFECYCLE_ENABLED` | `true` = on-demand load/unload, `false` = always-on |
| `ENGINE_ENGLISH_PRIMARY`, `ENGINE_HINDI_PRIMARY`, `ENGINE_HINGLISH_PRIMARY` | Per-language primary engine |
| `ENGINE_FALLBACK`, `ENGINE_EMERGENCY` | Global fallback + emergency engines |
| `VOXTRAL_HOST`, `VOXTRAL_PORT`, `VOXTRAL_MODEL` | Voxtral connection |
| `FISH_S2PRO_HOST`, `FISH_S2PRO_PORT` | Fish v2 connection |
| `FISH_S2PRO_START_SCRIPT` | Bash command that starts Fish v2 in WSL |
| `WSL_DISTRO`, `WSL_USER` | WSL distro + user the lifecycle drives |
| `TASK_NAME_VOXTRAL`, `TASK_NAME_FISH_V1`, `TASK_NAME_FISH_V2`, `TASK_NAME_BACKEND` | Windows scheduled task names |
| `LIFECYCLE_FISH_MIN_FREE_MB`, `LIFECYCLE_VOXTRAL_MIN_FREE_MB`, `LIFECYCLE_XTTS_MIN_FREE_MB` | VRAM floors per engine |
| `LIFECYCLE_IDLE_SECONDS` | Idle window before auto-eviction |
| `EDGE_TTS_VOICE_EN_MALE`, `EDGE_TTS_VOICE_EN_FEMALE`, `EDGE_TTS_VOICE_HI_MALE`, `EDGE_TTS_VOICE_HI_FEMALE` | Edge TTS preset voice IDs |
| `AUDIO_MIN_DURATION_SECONDS`, `AUDIO_MAX_DURATION_SECONDS` | Reference audio length bounds |
| `AUDIO_MIN_FILE_SIZE_BYTES`, `AUDIO_MAX_FILE_SIZE_BYTES` | Reference audio file size bounds |
| `AUDIO_TARGET_SAMPLE_RATE`, `AUDIO_MIN_SAMPLE_RATE` | Audio processing sample rate |
| `AUDIO_SILENCE_RMS_THRESHOLD` | Silence detection threshold |
| `CORS_ORIGINS` | Frontend origins allowed to call the backend |
| `NEXT_PUBLIC_NEWSRSHTI_URL` | Frontend's backend URL |

A full deployment swap (new GPU host, new WSL distro, new TTS engine
versions) is just editing `backend/.env`. No code touches.

---

## 6. Validation before any handover

Before you ship a change or hand the platform to someone else, run:

```bash
# Static + live checks; exits non-zero on any failure
python scripts/preflight.py --base-url http://<host>:8000
```

It checks: file layout, imports, voice profile JSON validity, .env
presence, unit tests, /health, /engines, /prewarm. The output is the
single canonical "is this thing healthy" report.

---

## 7. Where to look when something is wrong

| Symptom | First file to read |
|---|---|
| Script generation 500s | `backend/main.py` (request handling) + `frontend/src/services/script-generator.ts` |
| Audio generation 503 with `GPU_ENGINES_UNAVAILABLE` | `backend/engine/engine_factory.py` (fallback chain) |
| Engine won't start on demand | `backend/engine/engine_subprocess.py` (subprocess controller) |
| Wrong engine picked for a request | `backend/engine/engine_factory.py` `get_engine_for_request` |
| Hindi grammar wrong gender | `frontend/src/services/script-generator.ts` SPEAKER GENDER block |
| Cross-lingual input ignored | `frontend/src/services/script-generator.ts` INPUT/OUTPUT LANGUAGE block |
| Pre-warm not happening | `frontend/src/components/srshti/scene-voice.tsx` `predictEngine` |
| Voice library lost on browser reset | Expected — IndexedDB is browser-local. Add export/import as future work. |

---

## 8. Architectural principles to preserve

When extending News Srshti, please keep these — they're the reason
extension is cheap:

1. **No engine knows about another engine.** Every TTS adapter is
   self-contained. Routing is the factory's job.
2. **No engine references the GPU directly.** Engines talk to their
   inference server (or in-process model); they never call CUDA APIs
   or `nvidia-smi`. VRAM management lives in `vram_probe.py` +
   `engine_lifecycle.py`.
3. **The frontend never hardcodes an engine name.** It picks by
   intent (cloned vs preset, language, gender) and lets the backend
   resolve. The `predictEngine()` in `scene-voice.tsx` is for
   pre-warming optimisation only — if it predicts wrong, the request
   still works.
4. **No file touches `os.environ` directly except `config.py`.**
   This guarantees a single audit point for every tunable setting.
5. **Lazy imports for every optional dependency.** Placeholder or
   broken engines never crash startup — they fail honestly on first
   use.
6. **Shared-tenant rules** (CLAUDE.md section 12) — never touch a
   process or file we don't own on the GPU host.

If you keep these six rules, every future extension lands in the
"add one entry to a registry" pattern. Break them, and you'll start
finding yourself "scraping the whole platform to add a new model" —
which is exactly the thing this architecture exists to prevent.

Good luck, and don't hesitate to grow it.
