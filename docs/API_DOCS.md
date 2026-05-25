# News Srshti API Documentation

> **For:** NewsForge integration and the future AI News Video Generation Platform  
> **Version:** 2026-05-17 (post-audit)  
> **Maintained by:** See `CLAUDE.md` SESSION LOG for change history

---

## Table of Contents

1. [Overview](#1-overview)
2. [Endpoints](#2-endpoints)
   - [POST /generate](#post-generate) ← start here
   - [GET /voices](#get-voices)
   - [GET /health](#get-health)
   - [GET /engines](#get-engines)
   - [POST /clone-voice](#post-clone-voice)
   - [GET /voices/{id}/reference-audio](#get-voicesidreference-audio)
   - [DELETE /voices/{id}/reference-audio](#delete-voicesidreference-audio)
   - [POST /generate-batch](#post-generate-batch)
3. [Voice Profiles Reference](#3-voice-profiles-reference)
4. [Integration Example — NewsForge → News Srshti](#4-integration-example)
5. [Error Handling](#5-error-handling)
6. [Future Integration Notes](#6-future-integration-notes)

---

## 1. Overview

### What News Srshti Does

News Srshti takes a text script and returns a broadcast-quality WAV (or MP3) audio file spoken by a chosen news anchor voice. It runs a multi-engine TTS pipeline — automatically selecting the best available engine for the language and falling back gracefully if a primary engine is unavailable.

**Input:**  text script + voice profile ID  
**Output:** WAV audio file (binary bytes) + metadata headers  
**Languages:** English (`en`), Hindi (`hi`), Hinglish (`hinglish`)

### Base URL

```
http://100.92.126.27:8000
```

This is the Tailscale IP of TRIJYA-7 (the backend GPU server). The server is only reachable via Tailscale VPN — there is no public internet exposure.

### Interactive API Docs (Swagger UI)

```
http://100.92.126.27:8000/docs
```

All endpoints are browsable and testable from this URL when connected to Tailscale.

### Authentication

**None required.** The API is open on the Tailscale private network. Any machine on the Tailscale VPN can call it. Do not expose port 8000 to the public internet.

### Response Formats

| Endpoint | Response Type |
|----------|--------------|
| `POST /generate` | `audio/wav` or `audio/mpeg` binary stream + metadata in headers |
| `POST /generate-batch` | `application/json` — paths to saved files |
| `POST /clone-voice` | `application/json` |
| All `GET` endpoints | `application/json` |

---

## 2. Endpoints

---

### POST /generate

**The primary endpoint for NewsForge integration.**

Generates broadcast-quality speech from a text script. Returns the audio file directly as binary bytes. Engine selection, fallback routing, and voice cloning are handled automatically.

#### Request

```
POST http://100.92.126.27:8000/generate
Content-Type: application/json
```

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `text` | `string` | ✅ | — | Text to synthesise. 1–5000 characters. |
| `profile_id` | `string` | ✅ | — | Voice profile ID. See [Voice Profiles Reference](#3-voice-profiles-reference). |
| `output_format` | `string` | ❌ | `"wav"` | `"wav"` or `"mp3"`. WAV is lossless; use for post-processing. |
| `require_cloning` | `boolean` | ❌ | `false` | If `true`, skip Edge TTS (it cannot clone voices). Raises 503 if no cloning engine is available. Use when voice identity must be consistent. |

#### Response

**HTTP 200 OK** — audio file as binary body.

The response body **is the audio file** (not JSON). Save `response.content` directly to disk.

**Response Headers:**

| Header | Example | Description |
|--------|---------|-------------|
| `X-Engine-Used` | `fish_s2_pro` | Which TTS engine generated the audio |
| `X-Is-Draft` | `false` | `true` = Edge TTS quality (fallback); `false` = broadcast quality |
| `X-Duration-Seconds` | `4.32` | Audio duration in seconds |
| `X-Generation-Time` | `3.17` | Wall-clock time to generate, in seconds |
| `X-Voice-Profile` | `anchor_female_en` | Profile ID that was used |
| `X-Language` | `en` | Language of the generated audio |
| `Content-Type` | `audio/wav` | `audio/wav` or `audio/mpeg` |
| `Content-Disposition` | `attachment; filename="anchor_female_en_20260517_143022_a3f1.wav"` | Suggested save filename |

> **Important:** Always check `X-Is-Draft`. If `true`, Edge TTS was used as emergency fallback — the voice has no anchor identity. Retry with `"require_cloning": true` if broadcast quality is required (this will 503 instead of silently degrading).

#### Example Request

```bash
curl -X POST http://100.92.126.27:8000/generate \
  -H "Content-Type: application/json" \
  -d '{
    "text": "Breaking news: The Reserve Bank of India has announced a new interest rate decision, effective immediately.",
    "profile_id": "anchor_female_en",
    "output_format": "wav"
  }' \
  --output output.wav \
  -D headers.txt
```

#### Example Response Headers

```
HTTP/1.1 200 OK
Content-Type: audio/wav
X-Engine-Used: fish_s2_pro
X-Is-Draft: false
X-Duration-Seconds: 5.24
X-Generation-Time: 4.11
X-Voice-Profile: anchor_female_en
X-Language: en
Content-Disposition: attachment; filename="anchor_female_en_20260517_143022_a3f1.wav"
```

#### Error Codes

| Code | Meaning |
|------|---------|
| `404` | `profile_id` does not match any configured voice profile |
| `422` | `text` is empty, exceeds 5000 chars, invalid `output_format`, or Pydantic validation failed |
| `503` | No TTS engine available for this language/phase, OR `require_cloning=true` but no cloning engine is up |
| `500` | Engine reported success but output file was not found on disk |

---

### GET /voices

Returns metadata for all 6 configured voice profiles, including whether reference audio is uploaded on disk.

#### Request

```
GET http://100.92.126.27:8000/voices
```

No parameters.

#### Response

**HTTP 200 OK** — JSON array of voice profile objects.

```json
[
  {
    "profile_id": "anchor_female_en",
    "display_name": "Female News Anchor — English",
    "language": "en",
    "gender": "female",
    "engine_preference": ["fish_s2_pro_v2", "fish_s2_pro", "xtts_v2", "edge_tts"],
    "reference_audio_filename": "anchor_female_en_reference.wav",
    "speaking_rate": 1.0,
    "style": "professional_news",
    "description": "Professional female news anchor voice for English broadcast content",
    "phase_available": 1,
    "cloning_enabled": true,
    "reference_audio_exists": true,
    "reference_audio_uploaded_at": "2026-05-16T23:38:00+00:00"
  }
]
```

**Response fields:**

| Field | Type | Description |
|-------|------|-------------|
| `profile_id` | `string` | Unique ID — use in `POST /generate` |
| `display_name` | `string` | Human-readable name |
| `language` | `string` | `"en"`, `"hi"`, or `"hinglish"` |
| `gender` | `string` | `"male"` or `"female"` |
| `engine_preference` | `string[]` | Ordered fallback chain for this profile |
| `reference_audio_filename` | `string` | Expected filename in `reference_audio/` |
| `speaking_rate` | `float` | Default rate (1.0 = normal) |
| `cloning_enabled` | `boolean` | Whether voice cloning is supported for this profile |
| `reference_audio_exists` | `boolean` | Whether the reference WAV is actually on disk — if `false`, engine falls back to a preset/default voice |
| `reference_audio_uploaded_at` | `string \| null` | ISO-8601 datetime of last upload, or `null` |

#### Example Request

```bash
curl http://100.92.126.27:8000/voices
```

---

### GET /health

Liveness probe. Always returns HTTP 200 if the server is running.

#### Request

```
GET http://100.92.126.27:8000/health
```

No parameters.

#### Response

**HTTP 200 OK**

```json
{
  "status": "ok",
  "phase": 2,
  "uptime_seconds": 3612.4,
  "started_at": "2026-05-17T10:00:00+00:00",
  "version": "0.1.0"
}
```

| Field | Type | Description |
|-------|------|-------------|
| `status` | `string` | Always `"ok"` if reachable |
| `phase` | `int` | `1` = Edge TTS + XTTS only; `2` = all engines active |
| `uptime_seconds` | `float` | Seconds since server started |
| `started_at` | `string` | ISO-8601 wall-clock start time |
| `version` | `string` | Server version string |

#### Example Request

```bash
curl http://100.92.126.27:8000/health
```

**Use this endpoint to check if the backend is reachable before starting a generation session.**

---

### GET /engines

Returns real-time availability for all 5 TTS engines. Calls each engine's health check (fast — < 1 second each). Use this to understand which engines are ready before submitting generation requests.

#### Request

```
GET http://100.92.126.27:8000/engines
```

No parameters.

#### Response

**HTTP 200 OK** — JSON array, one entry per engine.

```json
[
  {
    "engine_type": "edge_tts",
    "status": "available",
    "is_available": true,
    "supports_cloning": false,
    "supported_languages": ["en", "hi", "hinglish"],
    "error": null
  },
  {
    "engine_type": "xtts_v2",
    "status": "available",
    "is_available": true,
    "supports_cloning": true,
    "supported_languages": ["en", "hi", "hinglish"],
    "error": null
  },
  {
    "engine_type": "voxtral_tts",
    "status": "available",
    "is_available": true,
    "supports_cloning": false,
    "supported_languages": ["hi", "hinglish"],
    "error": null
  },
  {
    "engine_type": "fish_s2_pro",
    "status": "available",
    "is_available": true,
    "supports_cloning": true,
    "supported_languages": ["en", "hi", "hinglish"],
    "error": null
  },
  {
    "engine_type": "fish_s2_pro_v2",
    "status": "not_built",
    "is_available": false,
    "supports_cloning": true,
    "supported_languages": ["en", "hi", "hinglish"],
    "error": null
  }
]
```

**`status` values:**

| Value | Meaning |
|-------|---------|
| `"available"` | Engine is up and accepting requests |
| `"unavailable"` | Engine is installed/configured but its server is not responding (WSL2 process not running) |
| `"not_built"` | Engine is staged but not yet activated |
| `"error"` | Engine health check threw an unexpected exception — see `error` field |

---

### POST /clone-voice

Uploads a reference audio file for a voice profile. The uploaded audio is validated, processed (mono, 22050 Hz, normalised), and saved as the reference WAV for that profile. Optionally generates a sample clip to confirm the pipeline works.

**This endpoint is for voice setup, not generation.** Call it once per profile when onboarding anchor voices. After upload, `POST /generate` automatically uses the reference audio for voice cloning.

#### Request

```
POST http://100.92.126.27:8000/clone-voice
Content-Type: multipart/form-data
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `profile_id` | `string` (Form) | ✅ | Target voice profile ID (e.g. `"anchor_male_en"`) |
| `audio_file` | `File` (WAV, MP3, M4A, or MP4) | ✅ | Reference audio — 10–60 seconds of clean anchor speech. 15–30 s is ideal. |
| `generate_sample` | `boolean` (Form) | ❌ (default: `true`) | If `true`, immediately generate a short sample clip after upload to verify the pipeline |

**Audio requirements:**
- Duration: 10–60 seconds (15–30 seconds is ideal)
- Format: WAV, MP3, M4A, or MP4
- File size: 50 KB – 50 MB
- Sample rate: ≥ 16,000 Hz (will be resampled to 22,050 Hz)
- Content: The anchor speaking cleanly — no background noise, no music, no reverb
- Processing applied automatically: stereo→mono, resample→22,050 Hz, peak normalisation→0.95

#### Response

**HTTP 200 OK**

```json
{
  "success": true,
  "profile_id": "anchor_male_en",
  "reference_audio_saved": true,
  "reference_audio_path": "C:\\NewsSrshti\\server\\reference_audio\\anchor_male_en_reference.wav",
  "duration_seconds": 22.6,
  "sample_rate": 22050,
  "warnings": [],
  "sample_generated": true,
  "sample_audio_path": "C:\\NewsSrshti\\server\\output\\anchor_male_en_sample_20260517_143500_b2c3.wav",
  "sample_engine_used": "edge_tts",
  "message": "Reference audio uploaded and validated for 'Male News Anchor — English'. Duration: 22.6s at 22050 Hz. Sample generated successfully."
}
```

#### Example Request

```bash
curl -X POST http://100.92.126.27:8000/clone-voice \
  -F "profile_id=anchor_male_en" \
  -F "audio_file=@/path/to/anchor_male_recording.wav" \
  -F "generate_sample=true"
```

#### Error Codes

| Code | Meaning |
|------|---------|
| `404` | `profile_id` not found |
| `413` | File exceeds 100 MB (Content-Length pre-check) |
| `422` | Audio validation failed — see `detail.error` for reason (too short, silent, wrong format, etc.) |
| `500` | File I/O error during processing or save |

**Validation failure example (422):**
```json
{
  "detail": {
    "success": false,
    "profile_id": "anchor_male_en",
    "error": "Audio is too short: 4.2 seconds (minimum 10 seconds required).",
    "duration_seconds": 4.2
  }
}
```

---

### GET /voices/{id}/reference-audio

Streams the reference audio WAV file for a voice profile. Used by the Voices page to play back the uploaded reference voice.

#### Request

```
GET http://100.92.126.27:8000/voices/{profile_id}/reference-audio
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `profile_id` | `string` (path) | Voice profile ID |

#### Response

**HTTP 200 OK** — `audio/wav` binary stream.

#### Example Request

```bash
curl http://100.92.126.27:8000/voices/anchor_female_en/reference-audio --output ref.wav
```

#### Error Codes

| Code | Meaning |
|------|---------|
| `404` | Profile not found, or no reference audio has been uploaded for this profile |

---

### DELETE /voices/{id}/reference-audio

Deletes the reference audio file for a voice profile. After deletion, `reference_audio_exists` will be `false` for that profile and generation will fall back to preset voices until a new reference is uploaded.

#### Request

```
DELETE http://100.92.126.27:8000/voices/{profile_id}/reference-audio
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `profile_id` | `string` (path) | Voice profile ID |

#### Response

**HTTP 200 OK**

```json
{
  "deleted": true,
  "filename": "anchor_female_en_reference.wav",
  "profile_id": "anchor_female_en"
}
```

#### Example Request

```bash
curl -X DELETE http://100.92.126.27:8000/voices/anchor_female_en/reference-audio
```

#### Error Codes

| Code | Meaning |
|------|---------|
| `404` | Profile not found, or no reference audio exists to delete |
| `500` | File deletion failed (permissions or I/O error) |

---

### POST /generate-batch

Generates multiple audio clips in a single request. Items are processed sequentially. Individual item failures do not abort the batch — failures are reported inline. Always returns HTTP 200.

#### Request

```
POST http://100.92.126.27:8000/generate-batch
Content-Type: application/json
```

```json
{
  "items": [
    {
      "text": "Breaking news: Markets close higher today.",
      "profile_id": "anchor_female_en",
      "output_format": "wav"
    },
    {
      "text": "आज के मुख्य समाचार: शेयर बाजार में तेज़ी।",
      "profile_id": "anchor_female_hi",
      "output_format": "wav"
    }
  ],
  "require_cloning": false
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `items` | `array` | ✅ | 1–20 generation items |
| `items[].text` | `string` | ✅ | Text for this item (1–5000 chars) |
| `items[].profile_id` | `string` | ✅ | Voice profile ID |
| `items[].output_format` | `string` | ❌ | `"wav"` (default) or `"mp3"` |
| `require_cloning` | `boolean` | ❌ | Apply to all items in the batch |

#### Response

**HTTP 200 OK** — always (failures are inline, not HTTP errors).

```json
{
  "results": [
    {
      "success": true,
      "audio_path": "C:\\NewsSrshti\\server\\output\\anchor_female_en_20260517_143022_a3f1.wav",
      "duration_seconds": 3.45,
      "engine_used": "fish_s2_pro",
      "voice_profile_id": "anchor_female_en",
      "language": "en",
      "is_draft": false,
      "error_message": "",
      "generation_time_seconds": 2.81,
      "download_url": null
    },
    {
      "success": false,
      "audio_path": "",
      "duration_seconds": 0.0,
      "engine_used": "",
      "voice_profile_id": "anchor_female_hi",
      "language": "",
      "is_draft": false,
      "error_message": "No TTS engine available for Hindi.",
      "generation_time_seconds": 0.0,
      "download_url": null
    }
  ],
  "total_items": 2,
  "succeeded": 1,
  "failed": 1,
  "total_time_seconds": 3.12
}
```

> **Note:** The batch endpoint returns server-side file **paths** (not audio bytes). The files are written to `server/output/` on TRIJYA-7. If you need the audio bytes, read the file via a separate SCP or shared filesystem access. For most integrations, `POST /generate` (single, returns bytes) is simpler.

---

## 3. Voice Profiles Reference

All 6 profiles are always available. The engine actually used depends on which engines are running at request time.

| `profile_id` | Language | Gender | Primary Engine | Voice Cloning | Ref Audio on Disk |
|-------------|----------|--------|---------------|---------------|-------------------|
| `anchor_male_en` | English | Male | Fish S2 Pro V2 → Fish S2 Pro → XTTS v2 → Edge TTS | ✅ | ❌ (not yet recorded) |
| `anchor_female_en` | English | Female | Fish S2 Pro V2 → Fish S2 Pro → XTTS v2 → Edge TTS | ✅ | ✅ |
| `anchor_male_hi` | Hindi | Male | Voxtral → Fish S2 Pro V2 → XTTS v2 → Edge TTS | ✅ | ❌ (not yet recorded) |
| `anchor_female_hi` | Hindi | Female | Voxtral → Fish S2 Pro V2 → XTTS v2 → Edge TTS | ✅ | ✅ |
| `anchor_male_hinglish` | Hinglish | Male | Voxtral → Fish S2 Pro V2 → XTTS v2 → Edge TTS | ✅ | ❌ (not yet recorded) |
| `anchor_female_hinglish` | Hinglish | Female | Voxtral → Fish S2 Pro V2 → XTTS v2 → Edge TTS | ✅ | ✅ |

**Engine column shows the full fallback chain** — first available engine wins at request time.

### Which Engine Actually Runs Per Profile

The actual engine selected at runtime follows this logic (implemented in `engine_factory.py`):

1. **Reference audio exists on disk** → always route to Fish S2 Pro V2 (voice cloning, any language). Falls through if S2 Pro V2 is not running.
2. **English, no ref audio** → Fish S2 Pro V2 → Fish S2 Pro (1.5) → XTTS v2 → Edge TTS
3. **Hindi, no ref audio** → Voxtral → XTTS v2 → Edge TTS
4. **Hinglish, no ref audio** → Voxtral (uses Hindi preset voices) → XTTS v2 → Edge TTS

Check `X-Engine-Used` in the response header to see which engine was actually selected.

### Current Live State (2026-05-17)

Fish S2 Pro V2 (port 8093) is **STAGED** — code is ready but the backend has not been restarted with S2 Pro active. Current live routing:
- English → Fish S2 Pro 1.5 (port 8092)
- Hindi / Hinglish → Voxtral (port 8091)
- Any profile with ref audio → Fish S2 Pro 1.5 (port 8092)

---

## 4. Integration Example

### Complete Python Client — NewsForge → News Srshti

```python
"""
newsforge_voice_client.py
Call News Srshti from NewsForge to generate broadcast audio.

Usage:
    from newsforge_voice_client import generate_audio

    path = generate_audio(
        text="Breaking news: Scientists discover new Amazon species.",
        profile_id="anchor_female_en",
        output_dir="/tmp/newsforge_audio",
    )
    print(f"Audio saved to: {path}")
"""

import os
import time
import logging
from pathlib import Path
from typing import Optional

import requests  # pip install requests

logger = logging.getLogger(__name__)

VOICEFORGE_URL = os.getenv("VOICEFORGE_URL", "http://100.92.126.27:8000")
GENERATE_TIMEOUT = 120  # seconds — long scripts can take 60+ seconds


class VoiceForgeError(Exception):
    """Raised when News Srshti returns an error or is unreachable."""
    pass


class VoiceForgeUnavailableError(VoiceForgeError):
    """Raised when News Srshti server is not reachable."""
    pass


class VoiceForgeGenerationError(VoiceForgeError):
    """Raised when generation fails (4xx/5xx response)."""
    def __init__(self, message: str, status_code: int):
        super().__init__(message)
        self.status_code = status_code


def check_health(timeout: float = 5.0) -> bool:
    """Return True if News Srshti is reachable and healthy."""
    try:
        resp = requests.get(f"{VOICEFORGE_URL}/health", timeout=timeout)
        return resp.status_code == 200
    except requests.exceptions.RequestException:
        return False


def generate_audio(
    text: str,
    profile_id: str,
    output_dir: str = ".",
    output_format: str = "wav",
    require_cloning: bool = False,
    filename: Optional[str] = None,
) -> str:
    """
    Generate broadcast audio via News Srshti.

    Args:
        text:            The script text to synthesise (max 5000 characters).
        profile_id:      Voice profile ID — one of:
                           anchor_male_en, anchor_female_en,
                           anchor_male_hi,  anchor_female_hi,
                           anchor_male_hinglish, anchor_female_hinglish
        output_dir:      Directory to save the audio file into.
        output_format:   "wav" (default, lossless) or "mp3".
        require_cloning: If True, raises VoiceForgeGenerationError (503) instead
                         of silently falling back to Edge TTS when no cloning
                         engine is available. Set True for broadcast use.
        filename:        Override the output filename (without extension).
                         Defaults to a timestamped name based on profile_id.

    Returns:
        Absolute path to the saved audio file.

    Raises:
        VoiceForgeUnavailableError: Server not reachable.
        VoiceForgeGenerationError:  Server returned an error response.
        ValueError:                 text is empty or exceeds 5000 characters.
    """
    # ── Validate inputs ────────────────────────────────────────────────────────
    text = text.strip()
    if not text:
        raise ValueError("text cannot be empty")
    if len(text) > 5000:
        raise ValueError(f"text exceeds 5000-character limit ({len(text)} chars)")

    # ── Build request ──────────────────────────────────────────────────────────
    payload = {
        "text": text,
        "profile_id": profile_id,
        "output_format": output_format,
        "require_cloning": require_cloning,
    }

    logger.info(
        "News Srshti generate: profile=%s format=%s text_len=%d require_cloning=%s",
        profile_id, output_format, len(text), require_cloning,
    )

    start = time.monotonic()

    # ── Call API ───────────────────────────────────────────────────────────────
    try:
        resp = requests.post(
            f"{VOICEFORGE_URL}/generate",
            json=payload,
            timeout=GENERATE_TIMEOUT,
        )
    except requests.exceptions.ConnectionError as exc:
        raise VoiceForgeUnavailableError(
            f"Could not connect to News Srshti at {VOICEFORGE_URL}. "
            f"Check Tailscale connection and that the backend is running."
        ) from exc
    except requests.exceptions.Timeout:
        raise VoiceForgeGenerationError(
            f"News Srshti timed out after {GENERATE_TIMEOUT}s. "
            f"Try a shorter script or check server load.",
            status_code=0,
        )

    # ── Handle HTTP errors ─────────────────────────────────────────────────────
    if not resp.ok:
        error_detail = "Unknown error"
        try:
            body = resp.json()
            if isinstance(body.get("detail"), str):
                error_detail = body["detail"]
            elif isinstance(body.get("detail"), dict):
                error_detail = body["detail"].get("error", str(body["detail"]))
        except Exception:
            error_detail = resp.text[:200] or f"HTTP {resp.status_code}"

        raise VoiceForgeGenerationError(
            f"News Srshti returned {resp.status_code}: {error_detail}",
            status_code=resp.status_code,
        )

    # ── Read metadata from headers ─────────────────────────────────────────────
    engine_used      = resp.headers.get("X-Engine-Used", "unknown")
    is_draft         = resp.headers.get("X-Is-Draft", "false").lower() == "true"
    duration         = float(resp.headers.get("X-Duration-Seconds", "0"))
    generation_time  = float(resp.headers.get("X-Generation-Time", "0"))

    elapsed = time.monotonic() - start

    logger.info(
        "News Srshti response: engine=%s is_draft=%s duration=%.2fs gen_time=%.2fs total=%.2fs",
        engine_used, is_draft, duration, generation_time, elapsed,
    )

    if is_draft:
        logger.warning(
            "News Srshti returned DRAFT quality (Edge TTS fallback). "
            "Engine '%s' was unavailable. Audio has no anchor voice identity.",
            engine_used,
        )

    # ── Save audio file ────────────────────────────────────────────────────────
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    if filename:
        save_name = f"{filename}.{output_format}"
    else:
        timestamp = time.strftime("%Y%m%d_%H%M%S")
        save_name = f"{profile_id}_{timestamp}.{output_format}"

    save_path = output_dir / save_name
    save_path.write_bytes(resp.content)

    logger.info("Audio saved: %s (%.1f KB)", save_path, save_path.stat().st_size / 1024)

    return str(save_path)


# ── Convenience wrappers by language ──────────────────────────────────────────

def generate_english(text: str, gender: str = "female", **kwargs) -> str:
    """Generate English broadcast audio. gender='male' or 'female'."""
    profile_id = f"anchor_{gender}_en"
    return generate_audio(text, profile_id, **kwargs)


def generate_hindi(text: str, gender: str = "female", **kwargs) -> str:
    """Generate Hindi broadcast audio. gender='male' or 'female'."""
    profile_id = f"anchor_{gender}_hi"
    return generate_audio(text, profile_id, **kwargs)


def generate_hinglish(text: str, gender: str = "female", **kwargs) -> str:
    """Generate Hinglish broadcast audio. gender='male' or 'female'."""
    profile_id = f"anchor_{gender}_hinglish"
    return generate_audio(text, profile_id, **kwargs)


# ── Example usage ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)

    # Check server is up first
    if not check_health():
        print("ERROR: News Srshti server is not reachable. Check Tailscale.")
        raise SystemExit(1)

    # English
    path = generate_english(
        text=(
            "Breaking news: Scientists have discovered a new species of deep-sea fish "
            "in the Bay of Bengal, marking a significant milestone in marine biology."
        ),
        gender="female",
        output_dir="/tmp/newsforge_audio",
        require_cloning=True,   # Fail if no anchor voice available
    )
    print(f"English audio: {path}")

    # Hindi
    path = generate_hindi(
        text="ताज़ा खबर: वैज्ञानिकों ने बंगाल की खाड़ी में एक नई मछली की प्रजाति खोजी है।",
        gender="female",
        output_dir="/tmp/newsforge_audio",
    )
    print(f"Hindi audio: {path}")
```

### Minimal One-Shot Call

For the simplest possible integration (no error handling):

```python
import requests

resp = requests.post(
    "http://100.92.126.27:8000/generate",
    json={"text": "Your script here.", "profile_id": "anchor_female_en"},
    timeout=120,
)
resp.raise_for_status()
open("output.wav", "wb").write(resp.content)
```

---

## 5. Error Handling

### HTTP Status Codes

| Code | Name | When It Occurs | How to Handle |
|------|------|---------------|---------------|
| `200` | OK | Successful generation | Save `response.content` to disk |
| `400` | Bad Request | Invalid operation (rare — only for malformed multipart on `/clone-voice`) | Fix the request |
| `404` | Not Found | Unknown `profile_id`, or no reference audio exists for the requested profile | Check `GET /voices` for valid profile IDs; upload reference audio if needed |
| `413` | Request Entity Too Large | File upload exceeds 100 MB | Send a smaller file |
| `422` | Unprocessable Entity | Text is empty/too long, invalid `output_format`, audio validation failure, Pydantic validation error | Check `detail` field in the JSON error body |
| `503` | Service Unavailable | No TTS engine available (all engines down), or `require_cloning=true` but no cloning engine is up | Wait and retry; check `/engines` for engine status; do not set `require_cloning=true` in Phase 1 without XTTS available |
| `500` | Internal Server Error | Engine reported success but the output file was not found on disk | Retry; report if persistent |

### Error Response Format

All errors return JSON with a `detail` field:

```json
{
  "detail": "Voice profile 'anchor_invalid' not found. Available profiles: ['anchor_male_en', ...]"
}
```

For audio validation errors (422 from `/clone-voice`):

```json
{
  "detail": {
    "success": false,
    "profile_id": "anchor_male_en",
    "error": "Audio duration too short: 4.2 seconds (minimum 10 seconds required).",
    "duration_seconds": 4.2
  }
}
```

### Retry Strategy

```python
import time
import requests

def generate_with_retry(text: str, profile_id: str, max_retries: int = 3) -> bytes:
    """Generate audio with exponential backoff retry."""
    for attempt in range(1, max_retries + 1):
        try:
            resp = requests.post(
                "http://100.92.126.27:8000/generate",
                json={"text": text, "profile_id": profile_id},
                timeout=120,
            )

            if resp.status_code == 200:
                return resp.content

            if resp.status_code in (404, 422):
                # Client errors — don't retry
                resp.raise_for_status()

            if resp.status_code == 503:
                # Engine unavailable — retry with backoff
                wait = 2 ** attempt
                print(f"Attempt {attempt} failed (503). Retrying in {wait}s...")
                time.sleep(wait)
                continue

            resp.raise_for_status()

        except requests.exceptions.ConnectionError:
            if attempt == max_retries:
                raise
            time.sleep(5)

    raise RuntimeError(f"All {max_retries} attempts failed")
```

### Draft Quality Detection

Always check `X-Is-Draft` in the response headers:

```python
resp = requests.post(url, json=payload, timeout=120)
is_draft = resp.headers.get("X-Is-Draft", "false").lower() == "true"
engine   = resp.headers.get("X-Engine-Used", "unknown")

if is_draft:
    # Edge TTS was used — no anchor voice identity
    # Options:
    #   1. Accept it (use as placeholder/preview)
    #   2. Retry with require_cloning=True (will 503 if still no engine)
    #   3. Wait for engines to start and retry
    pass
```

---

## 6. Future Integration Notes

### How News Srshti Becomes a Module

When the AI News Video Generation Platform is assembled, News Srshti will be called as one step in a pipeline:

```
NewsForge   →   News Srshti   →   Background Module
(script)        (audio)          (video assembly)
```

The integration contract will remain exactly `POST /generate` → binary audio bytes. The platform orchestrator never needs to know which engine ran.

### The Stable Contract (Will NOT Change)

These are guaranteed to stay the same regardless of which engine is upgraded, added, or removed:

| What | Stability guarantee |
|------|---------------------|
| `POST /generate` endpoint URL | Permanent |
| Request fields: `text`, `profile_id`, `output_format` | Permanent |
| Response body: binary audio bytes | Permanent |
| `Content-Type: audio/wav` or `audio/mpeg` | Permanent |
| `X-Engine-Used`, `X-Is-Draft`, `X-Duration-Seconds` headers | Permanent |
| All 6 `profile_id` values | Permanent (new profiles may be added; existing IDs never removed) |
| `/health` liveness probe | Permanent |

### What May Change

| What | Expected evolution |
|------|--------------------|
| Which engine handles a given profile | Transparent (Fish S2 Pro V2 will eventually replace Fish 1.5) |
| `X-Engine-Used` header value | Will change as engines are upgraded |
| New profiles may be added | `GET /voices` always returns the current list |
| Audio quality may improve | Same WAV format, same duration — just better voice |
| `phase` value in `/health` | Will stay `2` or increase |

### Recommended Integration Pattern

```python
# ── The minimal, future-proof integration ─────────────────────────────────────
# 1. Call POST /generate
# 2. Check resp.status_code == 200
# 3. Optionally check X-Is-Draft (warn if true)
# 4. Save resp.content to a WAV file
# 5. Pass the WAV file path to the next module
#
# That's it. Do NOT:
#   - Parse X-Engine-Used for routing decisions
#   - Depend on audio duration being a specific value
#   - Cache profile metadata (call GET /voices fresh if you need it)
#   - Send more than 5000 characters per request (split long scripts)
```

### Environment Variable for Platform Integration

When running as part of the unified platform, set:

```bash
# In the platform's .env or environment:
VOICEFORGE_URL=http://100.92.126.27:8000

# Or in Python:
import os
VOICEFORGE_URL = os.getenv("VOICEFORGE_URL", "http://100.92.126.27:8000")
```

This allows the URL to be changed at deployment time without touching code.

### Script Length Limits and Splitting

| Script length | Expected generation time | Recommendation |
|--------------|-------------------------|----------------|
| < 500 chars | 5–15 seconds | ✅ Normal |
| 500–1000 chars | 30–60 seconds | ⚠ Warn user if interactive |
| 1000–2000 chars | 1–2 minutes | ⚠ Async recommended |
| 2000–5000 chars | 2–5+ minutes | ❌ Split into segments |

For news broadcasts, a typical anchor segment is 30–150 words (~150–750 characters) — well within the fast generation range.

---

*Last updated: 2026-05-17. See `CLAUDE.md` Section 13 (SESSION LOG) for full change history.*
