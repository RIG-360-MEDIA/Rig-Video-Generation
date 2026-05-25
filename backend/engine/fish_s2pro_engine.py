"""
fish_s2pro_engine.py
News Srshti — Fish Audio S2 Pro V2 Engine (Phase 2, All Languages)

THE UNIVERSAL CLONER. Fish Audio S2 Pro (S2-Pro model, port 8093) handles
voice cloning AND generation for ALL languages — English, Hindi, Hinglish.

Key differences from fish_engine.py (Fish 1.5, port 8092):
  - Port 8093 (FISH_S2PRO_PORT in config / .env)
  - Engine type: FISH_S2_PRO_V2
  - No [professional broadcast tone] tag — S2 Pro achieves broadcast
    naturalness natively via its training on 10M+ hours of audio
  - Handles all three News Srshti languages for both cloning and preset
  - Parallel installation — does NOT replace Fish 1.5 on port 8092

HOW IT WORKS:
  1. Fish S2 Pro API server runs inside WSL2 Ubuntu on TRIJYA-7 on port 8093
  2. WSL2 bridges port 8093 to the Windows host automatically
  3. Windows FastAPI (port 8000) calls WSL2 via http://<host>:8093
  4. Endpoint: POST /v1/tts (identical schema to Fish 1.5)

ROUTING ROLE:
  - ANY profile with reference audio on disk → routed here (all languages)
  - English profiles without reference audio → routed here (preset)
  - Hindi/Hinglish without reference audio → Voxtral (better Hindi presets)
  - If unavailable → language-based fallback chain (xtts_v2 → edge_tts)

REQUIREMENTS:
  - WSL2 installed and Ubuntu running on TRIJYA-7
  - Fish S2 Pro installed in ~/s2pro_env and model in ~/fish-speech-s2pro/
  - S2 Pro server started: bash ~/start_s2pro_bg.sh (inside WSL2)
  - VOICEFORGE_PHASE=2 set in server/.env

API (identical schema to Fish 1.5 / fish_engine.py):
  TTS generation: POST /v1/tts  { "text": "...", "references": [], ... }
  Voice cloning:  POST /v1/tts  { "text": "...", "references": [{audio, text}] }
"""

from __future__ import annotations

import base64
import logging
import re
import socket
import time
from pathlib import Path
from typing import List, Optional

import httpx
import soundfile as sf

from engine.base_engine import (
    BaseTTSEngine,
    EngineGenerationError,
    EngineType,
    GenerationRequest,
    GenerationResult,
    Language,
    VoiceCloningNotSupportedError,
    UnsupportedLanguageError,
)
from config import get_settings

logger = logging.getLogger(__name__)

# ── Tone preset → Fish Audio tag mapping ──────────────────────────────────────
# Maps API tone_preset values to Fish Audio S2 Pro expression tag strings.
# Tags are prepended to the input text before sending to the model.
TONE_PRESETS: dict = {
    "professional":  "[professional broadcast tone]",
    "calm":          "[calm] [slow] [professional tone]",
    "energetic":     "[excited] [fast] [clear voice]",
    "breaking_news": "[urgent] [emphasis] [loud]",
    "soft_feature":  "[soft voice] [slow] [warm tone]",
    # Added 2026-05-25: cover the remaining Compose-form tone choices
    # so every tone the user can pick produces an audibly distinct
    # broadcast — the "every user choice must have an effect" rule.
    "investigative": "[serious tone] [slow] [measured voice]",
    "analytical":    "[clear voice] [measured] [precise tone]",
}

# Default tags by language when no tone_preset is specified
_DEFAULT_TONE_EN = "[professional broadcast tone]"
_DEFAULT_TONE_HI = "[natural Hindi news anchor tone]"


def _inference_overrides(request) -> dict:  # noqa: ANN001
    """Build the dict of extra payload fields the speech director may
    have populated on the GenerationRequest (temperature, top_p,
    repetition_penalty). Returns only fields that were explicitly set
    so we don't override the Fish server's tuned defaults unnecessarily.
    """
    extras: dict = {}
    t = getattr(request, "inference_temperature", None)
    if t is not None:
        extras["temperature"] = float(t)
    p = getattr(request, "inference_top_p", None)
    if p is not None:
        extras["top_p"] = float(p)
    rp = getattr(request, "inference_repetition_penalty", None)
    if rp is not None:
        extras["repetition_penalty"] = float(rp)
    return extras


class FishS2ProEngine(BaseTTSEngine):
    """Fish S2 Pro V2 Engine — All-language voice cloning and generation.

    Connects to the Fish S2 Pro API server (~/fish-speech-s2pro/) running
    inside WSL2 on TRIJYA-7 at port 8093. Handles English, Hindi, and
    Hinglish for both voice cloning (with reference audio) and preset
    generation.

    Unlike fish_engine.py (Fish 1.5), this engine does NOT inject the
    [professional broadcast tone] tag — S2 Pro achieves broadcast
    naturalness natively via its training on 10M+ hours of audio.

    is_draft: Always False — broadcast quality output.
    Cloning:  Zero-shot from 10–30 second reference WAV, all languages.

    To start:
        wsl
        bash ~/start_s2pro_bg.sh
    """

    # ── Abstract method implementations ───────────────────────────────────────

    def get_engine_type(self) -> EngineType:
        return EngineType.FISH_S2_PRO_V2

    def get_supported_languages(self) -> List[Language]:
        # S2 Pro supports 80+ languages — all three News Srshti languages
        # for both preset generation and zero-shot voice cloning
        return [Language.ENGLISH, Language.HINDI, Language.HINGLISH]

    def supports_voice_cloning(self) -> bool:
        return True

    def is_available(self) -> bool:
        """Check if the Fish S2 Pro server is reachable on port 8093.

        Makes a fast TCP socket connection — no HTTP round-trip, no model load.
        Returns within 2 seconds in all cases. Never raises.

        Returns:
            True if Fish S2 Pro is accepting connections on
            FISH_S2PRO_HOST:FISH_S2PRO_PORT. False on any error.
        """
        try:
            s = get_settings()
            host = s.FISH_S2PRO_HOST
            port = s.FISH_S2PRO_PORT

            with socket.create_connection((host, port), timeout=2.0):
                pass  # Connection accepted — server is listening

            logger.debug(
                "Fish S2 Pro is_available: True (%s:%s reachable)", host, port
            )
            return True

        except (socket.timeout, ConnectionRefusedError, OSError) as exc:
            logger.debug(
                "Fish S2 Pro is_available: False (%s:%s unreachable: %s)",
                get_settings().FISH_S2PRO_HOST,
                get_settings().FISH_S2PRO_PORT,
                exc,
            )
            return False

        except Exception as exc:
            logger.debug(
                "Fish S2 Pro is_available: False (unexpected error: %s)", exc
            )
            return False

    def generate(self, request: GenerationRequest) -> GenerationResult:
        """Generate speech using Fish S2 Pro via the HTTP API.

        If the voice profile has a reference audio file on disk, delegates
        to clone_voice() automatically. Otherwise generates with the
        model's default speaker — no style tag injected.

        API call (preset, no reference audio):
            POST http://<host>:8093/v1/tts
            Content-Type: application/json
            {
              "text": "<input text>",
              "format": "wav",
              "streaming": false,
              "references": [],
              "chunk_length": 200,
              "seed": null
            }

        Returns:
            GenerationResult with success=True and is_draft=False.
            On any error returns GenerationResult with success=False
            and error_message filled in — never raises.
        """
        self.validate_request(request)
        start_time = time.monotonic()
        s = get_settings()

        # Clean up script and apply tone tag
        prepared_text = self._prepare_text(
            request.text,
            language=request.voice_profile.language,
            tone_preset=request.tone_preset,
            manual_tags=request.manual_tags,
        )

        logger.info(
            "Fish S2 Pro generate: profile=%s lang=%s seed=%d tone=%s text_len=%d",
            request.voice_profile.profile_id,
            request.voice_profile.language.value,
            request.voice_profile.seed,
            request.tone_preset or "default",
            len(prepared_text),
        )

        payload = {
            "text": prepared_text,
            "format": request.output_format.value,
            "streaming": False,
            "references": [],       # No reference audio — model default speaker
            "chunk_length": 200,    # Optimal for news anchor pacing
            "seed": request.voice_profile.seed,
        }

        try:
            audio_bytes = self._post_json(
                endpoint="/v1/tts",
                payload=payload,
                timeout=s.FISH_S2PRO_TIMEOUT,
            )
        except EngineGenerationError as exc:
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.FISH_S2_PRO_V2,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=str(exc),
                generation_time_seconds=time.monotonic() - start_time,
            )
        except Exception as exc:
            logger.error("Fish S2 Pro generate unexpected error: %s", exc)
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.FISH_S2_PRO_V2,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=f"Unexpected error: {exc}",
                generation_time_seconds=time.monotonic() - start_time,
            )

        try:
            duration = self._save_audio_response(audio_bytes, request.output_path)
        except Exception as exc:
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.FISH_S2_PRO_V2,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=f"Failed to save audio: {exc}",
                generation_time_seconds=time.monotonic() - start_time,
            )

        generation_time = time.monotonic() - start_time
        logger.info(
            "Fish S2 Pro: generated %.1fs audio in %.2fs (is_draft=False)",
            duration, generation_time,
        )

        return GenerationResult(
            success=True,
            audio_path=request.output_path,
            duration_seconds=duration,
            engine_used=EngineType.FISH_S2_PRO_V2,
            voice_profile_id=request.voice_profile.profile_id,
            language=request.voice_profile.language,
            is_draft=False,
            error_message="",
            generation_time_seconds=generation_time,
        )

    def clone_voice(
        self,
        request: GenerationRequest,
        reference_audio_path: str,
    ) -> GenerationResult:
        """Generate speech using zero-shot voice cloning from reference audio.

        Works for ALL languages — English, Hindi, Hinglish. Fish S2 Pro
        is language-agnostic: it clones the speaker's vocal characteristics
        regardless of which language the reference audio is in.

        Reference audio is base64-encoded inline in the JSON body — no
        multipart upload required (identical API design to Fish 1.5).

        API call:
            POST http://<host>:8093/v1/tts
            Content-Type: application/json
            {
              "text": "<text>",
              "format": "wav",
              "streaming": false,
              "references": [
                {
                  "audio": "<base64-encoded WAV bytes>",
                  "text": ""
                }
              ],
              "chunk_length": 200,
              "seed": null
            }

        Args:
            request: GenerationRequest with text, profile, and output path.
            reference_audio_path: Absolute path to the reference WAV file.

        Returns:
            GenerationResult with success=True and is_draft=False.
        """
        self.validate_request(request)
        start_time = time.monotonic()
        s = get_settings()

        ref_path = Path(reference_audio_path)
        if not ref_path.exists():
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.FISH_S2_PRO_V2,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=f"Reference audio not found: {reference_audio_path}",
                generation_time_seconds=time.monotonic() - start_time,
            )
        if ref_path.stat().st_size == 0:
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.FISH_S2_PRO_V2,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message="Reference audio file is empty. Please re-upload.",
                generation_time_seconds=time.monotonic() - start_time,
            )

        # Clean up script and apply tone tag
        prepared_text = self._prepare_text(
            request.text,
            language=request.voice_profile.language,
            tone_preset=request.tone_preset,
            manual_tags=request.manual_tags,
        )

        logger.info(
            "Fish S2 Pro clone_voice: profile=%s lang=%s seed=%d tone=%s ref=%s text_len=%d",
            request.voice_profile.profile_id,
            request.voice_profile.language.value,
            request.voice_profile.seed,
            request.tone_preset or "default",
            ref_path.name,
            len(prepared_text),
        )

        # Encode reference audio as base64 for inline JSON embedding
        try:
            ref_bytes = ref_path.read_bytes()
            ref_b64 = base64.b64encode(ref_bytes).decode("utf-8")
        except OSError as exc:
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.FISH_S2_PRO_V2,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=f"Could not read reference audio: {exc}",
                generation_time_seconds=time.monotonic() - start_time,
            )

        payload = {
            "text": prepared_text,
            "format": request.output_format.value,
            "streaming": False,
            "references": [
                {
                    "audio": ref_b64,   # Base64-encoded WAV bytes
                    "text": "",         # Optional transcript — empty = auto-detect
                }
            ],
            "chunk_length": 200,
            "seed": request.seed if request.seed is not None else request.voice_profile.seed,
            **_inference_overrides(request),
        }

        try:
            audio_bytes = self._post_json(
                endpoint="/v1/tts",
                payload=payload,
                timeout=s.FISH_S2PRO_TIMEOUT,
            )
        except EngineGenerationError as exc:
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.FISH_S2_PRO_V2,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=f"Voice cloning failed: {exc}",
                generation_time_seconds=time.monotonic() - start_time,
            )
        except Exception as exc:
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.FISH_S2_PRO_V2,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=f"Unexpected cloning error: {exc}",
                generation_time_seconds=time.monotonic() - start_time,
            )

        try:
            duration = self._save_audio_response(audio_bytes, request.output_path)
        except Exception as exc:
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.FISH_S2_PRO_V2,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=f"Failed to save cloned audio: {exc}",
                generation_time_seconds=time.monotonic() - start_time,
            )

        generation_time = time.monotonic() - start_time
        logger.info(
            "Fish S2 Pro clone_voice: %.1fs audio in %.2fs from '%s' (is_draft=False)",
            duration, generation_time, ref_path.name,
        )

        return GenerationResult(
            success=True,
            audio_path=request.output_path,
            duration_seconds=duration,
            engine_used=EngineType.FISH_S2_PRO_V2,
            voice_profile_id=request.voice_profile.profile_id,
            language=request.voice_profile.language,
            is_draft=False,
            error_message="",
            generation_time_seconds=generation_time,
        )

    # ── Private helpers ────────────────────────────────────────────────────────

    def _prepare_text(
        self,
        text: str,
        language: Optional[Language] = None,
        tone_preset: Optional[str] = None,
        manual_tags: Optional[str] = None,
    ) -> str:
        """Clean input text, apply tone tags, and return text ready for Fish S2 Pro.

        Transformations (applied in order):
          1. Strip leading/trailing whitespace
          2. ". . ." or "..." → " [pause] "  — natural hesitation
          3. " , " (excessive comma spacing) → ", "
          4. Multiple consecutive spaces → single space
          5. Determine tone tag:
               - If tone_preset is given and recognised → use preset tag
               - Else if Hindi/Hinglish → "[natural Hindi news anchor tone]"
               - Else (English or unknown) → "[professional broadcast tone]"
          6. Append manual_tags after tone tag (if provided)
          7. Prepend combined tag + space before cleaned text

        Args:
            text:        Raw input text from the user or API.
            language:    Language enum for tone tag selection.
            tone_preset: Optional tone preset key (see TONE_PRESETS).
            manual_tags: Optional extra Fish Audio tags to append.

        Returns:
            Tone-tagged, cleaned text ready to send to Fish S2 Pro.
        """
        # ── 1–4: Text cleanup ─────────────────────────────────────────────────
        text = text.strip()
        # Spaced ellipsis: ". . ." or ". . . ."
        text = re.sub(r'\.\s*\.\s*\.', ' [pause] ', text)
        # Compact ellipsis: "..." "...." etc (2+ dots)
        text = re.sub(r'\.{2,}', ' [pause] ', text)
        # Excessive spaces around commas: " , " → ", "
        text = re.sub(r'\s+,\s+', ', ', text)
        # Collapse multiple spaces to one and strip again
        text = re.sub(r' {2,}', ' ', text).strip()

        # ── 5: Determine tone tag ─────────────────────────────────────────────
        if tone_preset and tone_preset in TONE_PRESETS:
            tone_tag = TONE_PRESETS[tone_preset]
        elif language in (Language.HINDI, Language.HINGLISH):
            tone_tag = _DEFAULT_TONE_HI
        else:
            tone_tag = _DEFAULT_TONE_EN

        # ── 6: Append manual_tags ─────────────────────────────────────────────
        if manual_tags and manual_tags.strip():
            tone_tag = f"{tone_tag} {manual_tags.strip()}"

        # ── 7: Prepend tone tag ───────────────────────────────────────────────
        return f"{tone_tag} {text}"

    def _get_base_url(self) -> str:
        """Return the Fish S2 Pro API base URL from config.

        Returns:
            URL string like 'http://localhost:8093'
        """
        s = get_settings()
        return f"http://{s.FISH_S2PRO_HOST}:{s.FISH_S2PRO_PORT}"

    def _post_json(
        self,
        endpoint: str,
        payload: dict,
        timeout: int,
    ) -> bytes:
        """POST a JSON payload to Fish S2 Pro and return raw audio bytes.

        Args:
            endpoint: API path, e.g. '/v1/tts'
            payload: JSON-serialisable request body dict.
            timeout: Request timeout in seconds.

        Returns:
            Raw audio bytes from the response body.

        Raises:
            EngineGenerationError: On connection failure, non-200 status,
                or empty/truncated audio response.
        """
        url = self._get_base_url() + endpoint

        try:
            with httpx.Client(timeout=timeout) as client:
                response = client.post(
                    url,
                    json=payload,
                    headers={"Accept": "audio/wav, audio/mpeg, */*"},
                )
        except httpx.ConnectError as exc:
            raise EngineGenerationError(
                f"Could not connect to Fish S2 Pro at {url}. "
                f"Start the server: bash ~/start_s2pro_bg.sh (run inside WSL2). "
                f"Error: {exc}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise EngineGenerationError(
                f"Fish S2 Pro timed out after {timeout}s at {url}. "
                f"Model may still be loading (~60s cold start). Error: {exc}"
            ) from exc
        except Exception as exc:
            raise EngineGenerationError(
                f"HTTP request to Fish S2 Pro failed: {exc}"
            ) from exc

        if response.status_code != 200:
            detail = response.text[:500] if response.text else "(no detail)"
            raise EngineGenerationError(
                f"Fish S2 Pro returned HTTP {response.status_code} at {url}. "
                f"Detail: {detail}"
            )

        audio_bytes = response.content
        if not audio_bytes or len(audio_bytes) < 100:
            raise EngineGenerationError(
                f"Fish S2 Pro returned empty or truncated audio "
                f"({len(audio_bytes)} bytes). "
                f"Input text may be too short or the model may have failed."
            )

        return audio_bytes

    def _save_audio_response(
        self,
        audio_bytes: bytes,
        output_path: str,
    ) -> float:
        """Save raw audio bytes to output_path and return duration in seconds.

        Creates parent directory if missing. Uses soundfile for exact
        duration. Falls back to byte-size estimate if soundfile cannot
        parse the audio format.

        Args:
            audio_bytes: Raw WAV bytes from Fish S2 Pro.
            output_path: Destination file path string.

        Returns:
            Duration of the audio in seconds (minimum 0.5).

        Raises:
            OSError: If the file cannot be written.
        """
        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(audio_bytes)

        try:
            info = sf.info(str(out))
            return info.duration
        except Exception as exc:
            logger.warning(
                "soundfile could not read duration from '%s' (%s). "
                "Estimating from file size (44.1kHz 16-bit mono baseline).",
                output_path, exc,
            )
            # S2 Pro outputs 44.1kHz 16-bit mono WAV ≈ 88 200 bytes/s
            return max(0.5, len(audio_bytes) / 88_200)



# ── Aliases ────────────────────────────────────────────────────────────────────
# engine_factory.py imports FishS2ProEngine (this class name).
# Tests may reference FishS2ProV2Engine (this alias).
# Both names point to the same class — no duplication.
FishS2ProV2Engine = FishS2ProEngine
