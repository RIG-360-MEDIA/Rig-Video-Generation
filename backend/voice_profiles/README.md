# Voice Profiles — Extension Point

This directory is the declarative source of truth for every anchor voice
News Srshti can produce. Each JSON file in this folder defines one anchor.

The backend's `ProfileManager` scans this directory at startup; the
frontend's voice picker calls `GET /voices` which returns the list. There
is **no other place to register a voice** — drop a JSON here and it's
live.

---

## To add a new anchor (same language/gender slot as an existing one)

Browser-local: use the Voice Library on the frontend → Add voice → upload
reference WAV. The library lives in IndexedDB so multiple anchors per
language can coexist without backend changes.

## To add a new anchor SLOT (new language or new role)

1. Create a new JSON in this directory, e.g. `anchor_male_es.json`.
2. Fields and their meaning:

   | Field | Required | Notes |
   |---|---|---|
   | `profile_id` | yes | Must match the filename without `.json`. Used as the API handle. |
   | `display_name` | yes | Human-friendly label shown in the UI. |
   | `language` | yes | One of `en`, `hi`, `hinglish`, or any value added to the `Language` enum in `backend/engine/base_engine.py`. |
   | `gender` | yes | `male` or `female`. |
   | `engine_preference` | yes | Ordered list of `EngineType` values (see `engine_factory.py` registry). The router tries them in order. |
   | `reference_audio_filename` | yes | Filename inside `backend/reference_audio/` to use for voice cloning. Empty string for preset-only voices. |
   | `seed` | no | Random seed for engines that support it. |
   | `speaking_rate` | no | Default 1.0 — engine-specific. |
   | `style` | no | Free-form hint passed to engines that accept a style/tone parameter. |
   | `cloning_enabled` | no | When true and reference audio is present, the engine_factory routes to a cloning-capable engine. |
   | `description`, `notes` | no | Documentation only — not consumed by code. |

3. Drop the reference WAV (10–60 seconds, clean speech) in
   `backend/reference_audio/` matching `reference_audio_filename`.
4. Restart `VoiceForgeBackend` or call `POST /clone-voice` to trigger a
   ProfileManager reload.

---

## Don't edit profile JSON during a request

The ProfileManager caches the parsed profiles. Edits are picked up on
backend restart or on the next `/clone-voice` upload (which reloads).
Live edits while requests are in flight are unsupported — a request
might see either the old or new shape.

---

## See also

- Extension recipes: `docs/extending-news-srshti.md` §2.2 (new language)
  and §3.1 (new anchor).
- Engine registry: `backend/engine/engine_factory.py`
  (`_ENGINE_REGISTRY`).
- Audio validation rules: `backend/audio_validator.py` (durations,
  sample rates, silence thresholds — all env-overridable).
