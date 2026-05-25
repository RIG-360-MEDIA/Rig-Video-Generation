"""
voxtral_engine.py
News Srshti — Voxtral TTS Engine (Phase 2 Hindi/Hinglish Primary)

THE HINDI POWERHOUSE. Mistral's Voxtral-4B-TTS-2603 served via vLLM-Omni
inside WSL2 on TRIJYA-7. Best Hindi quality of any open-source TTS model —
~80% human preference win rate vs ElevenLabs for Hindi content.

HOW IT WORKS:
  1. vLLM-Omni runs inside WSL2 Ubuntu on TRIJYA-7 — port 8091
  2. WSL2 automatically bridges its ports to the Windows host
  3. Windows FastAPI (port 8000) calls WSL2 via http://localhost:8091
  4. This engine makes HTTP calls to vLLM-Omni's OpenAI-compatible TTS endpoint

REQUIREMENTS:
  - WSL2 installed and Ubuntu running on TRIJYA-7
  - vLLM-Omni installed inside WSL2 (run setup_voxtral_wsl2.sh once)
  - Voxtral server started: bash /mnt/c/NewsSrshti/scripts/start_voxtral.sh
  - VOICEFORGE_PHASE=2 set in server/.env

TRADE-OFFS:
  + Broadcast-quality Hindi and Hinglish output
  + Zero-shot voice cloning from 3-second reference audio
  + 4.1B parameter model on RTX 4090 — runs well under 24GB VRAM
  - Requires WSL2 setup and manual server start
  - First generation has ~30s cold start while model loads into VRAM
  - is_draft always False — this is the target quality level

API:
  Standard generation: POST /v1/audio/speech (JSON, preset voice)
  Health check:        GET  /health or GET /v1/models
"""

from __future__ import annotations

import logging
import socket
import time
from pathlib import Path
from typing import List

import httpx
import soundfile as sf

from engine.base_engine import (
    BaseTTSEngine,
    EngineGenerationError,
    EngineType,
    Gender,
    GenerationRequest,
    GenerationResult,
    Language,
    VoiceCloningNotSupportedError,
)
from config import get_settings

logger = logging.getLogger(__name__)


class VoxtralEngine(BaseTTSEngine):
    """Voxtral TTS Engine — Hindi/Hinglish Primary (Phase 2).

    Serves Mistral's Voxtral-4B-TTS-2603 via vLLM-Omni running inside
    WSL2 on TRIJYA-7. Calls the vLLM-Omni HTTP API on port 8091.

    is_draft: Always False — broadcast quality output.
    Voices:   Built-in preset voices only (hi_male, hi_female, neutral_male, neutral_female).

    To start:
        wsl
        bash /mnt/c/NewsSrshti/scripts/start_voxtral.sh
    """

    # ── Preset voice names understood by vLLM-Omni Voxtral ───────────────────
    # Map (language, gender) → vLLM-Omni preset voice name.
    # These are built-in voices used when no reference audio is available.
    # Voice names confirmed from /v1/audio/voices endpoint on live server.
    PRESET_VOICES = {
        (Language.HINDI,    Gender.MALE):    "hi_male",
        (Language.HINDI,    Gender.FEMALE):  "hi_female",
        (Language.HINGLISH, Gender.MALE):    "hi_male",
        (Language.HINGLISH, Gender.FEMALE):  "hi_female",
        (Language.ENGLISH,  Gender.MALE):    "neutral_male",
        (Language.ENGLISH,  Gender.FEMALE):  "neutral_female",
    }

    # Map Language enum → language string Voxtral understands
    LANGUAGE_MAP = {
        Language.ENGLISH:  "English",
        Language.HINDI:    "Hindi",
        Language.HINGLISH: "Hindi",   # Hinglish uses Hindi language model
    }

    # ── Abstract method implementations ───────────────────────────────────────

    def get_engine_type(self) -> EngineType:
        return EngineType.VOXTRAL_TTS

    def get_supported_languages(self) -> List[Language]:
        return [Language.ENGLISH, Language.HINDI, Language.HINGLISH]

    def supports_voice_cloning(self) -> bool:
        return False  # Voxtral uses built-in preset voices only — no reference audio cloning

    def is_available(self) -> bool:
        """Check if vLLM-Omni is reachable on the configured host:port.

        Makes a fast TCP socket connection attempt — does NOT make an HTTP
        request or load any model. Returns within 2 seconds in all cases.

        Returns:
            True if vLLM-Omni is accepting connections on VOXTRAL_HOST:VOXTRAL_PORT.
            False on any error — network timeout, connection refused, etc.
            Never raises.
        """
        try:
            s = get_settings()
            host = s.VOXTRAL_HOST
            port = s.VOXTRAL_PORT

            # Fast TCP connect — much faster than an HTTP round-trip
            with socket.create_connection((host, port), timeout=2.0):
                pass  # Connection succeeded — server is listening

            logger.debug("Voxtral is_available: True (%s:%s reachable)", host, port)
            return True

        except (socket.timeout, ConnectionRefusedError, OSError) as exc:
            logger.debug(
                "Voxtral is_available: False (%s:%s unreachable: %s)",
                get_settings().VOXTRAL_HOST,
                get_settings().VOXTRAL_PORT,
                exc,
            )
            return False

        except Exception as exc:
            # Catch-all — is_available() must never raise
            logger.debug("Voxtral is_available: False (unexpected error: %s)", exc)
            return False

    def generate(self, request: GenerationRequest) -> GenerationResult:
        """Generate speech using Voxtral TTS via vLLM-Omni API.

        Always uses a built-in preset voice — no reference audio or cloning.
        Voice is selected from PRESET_VOICES by (language, gender).

        API call:
            POST http://localhost:8091/v1/audio/speech
            Content-Type: application/json
            {
              "model": "mistralai/Voxtral-4B-TTS-2603",
              "input": "<text>",
              "voice": "hi_male",
              "language": "Hindi",
              "speed": 1.0,
              "response_format": "wav"
            }

        Returns:
            GenerationResult with success=True and is_draft=False.
            On any error returns GenerationResult with success=False
            and error_message filled in — never raises.
        """
        self.validate_request(request)
        start_time = time.monotonic()
        s = get_settings()

        # Always use built-in preset voice — no reference audio cloning
        preset_voice = self.PRESET_VOICES.get(
            (request.voice_profile.language, request.voice_profile.gender),
            "hi_male",
        )
        language_str = self.LANGUAGE_MAP.get(
            request.voice_profile.language, "Hindi"
        )

        logger.info(
            "Voxtral generate: profile=%s lang=%s voice=%s text_len=%d",
            request.voice_profile.profile_id,
            language_str,
            preset_voice,
            len(request.text),
        )

        payload = {
            "model": s.VOXTRAL_MODEL,
            "input": request.text,
            "voice": preset_voice,
            "language": language_str,
            "speed": request.voice_profile.speaking_rate,
            "response_format": request.output_format.value,
        }

        try:
            audio_bytes = self._post_json(
                endpoint="/v1/audio/speech",
                payload=payload,
                timeout=s.VOXTRAL_TIMEOUT,
            )
        except EngineGenerationError as exc:
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.VOXTRAL_TTS,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=str(exc),
                generation_time_seconds=time.monotonic() - start_time,
            )
        except Exception as exc:
            logger.error("Voxtral generate unexpected error: %s", exc)
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.VOXTRAL_TTS,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=f"Unexpected error: {exc}",
                generation_time_seconds=time.monotonic() - start_time,
            )

        # Save audio and compute duration
        try:
            duration = self._save_audio_response(audio_bytes, request.output_path)
        except Exception as exc:
            return GenerationResult(
                success=False,
                audio_path="",
                duration_seconds=0.0,
                engine_used=EngineType.VOXTRAL_TTS,
                voice_profile_id=request.voice_profile.profile_id,
                language=request.voice_profile.language,
                is_draft=False,
                error_message=f"Failed to save audio: {exc}",
                generation_time_seconds=time.monotonic() - start_time,
            )

        generation_time = time.monotonic() - start_time
        logger.info(
            "Voxtral: generated %.1fs audio in %.2fs (is_draft=False)",
            duration, generation_time,
        )

        return GenerationResult(
            success=True,
            audio_path=request.output_path,
            duration_seconds=duration,
            engine_used=EngineType.VOXTRAL_TTS,
            voice_profile_id=request.voice_profile.profile_id,
            language=request.voice_profile.language,
            is_draft=False,  # Broadcast quality — never True for Voxtral
            error_message="",
            generation_time_seconds=generation_time,
        )

    def clone_voice(
        self,
        request: GenerationRequest,
        reference_audio_path: str,
    ) -> GenerationResult:
        raise VoiceCloningNotSupportedError("Voxtral uses built-in preset voices. Voice cloning is not supported.")

    # ── Private helpers ────────────────────────────────────────────────────────

    def _get_base_url(self) -> str:
        """Return the vLLM-Omni base URL from config.

        Returns:
            URL string like 'http://localhost:8091'
        """
        s = get_settings()
        return f"http://{s.VOXTRAL_HOST}:{s.VOXTRAL_PORT}"

    def _post_json(
        self,
        endpoint: str,
        payload: dict,
        timeout: int,
    ) -> bytes:
        """POST a JSON payload to vLLM-Omni and return the raw audio bytes.

        Args:
            endpoint: API path, e.g. '/v1/audio/speech'
            payload: JSON-serialisable dict.
            timeout: Request timeout in seconds.

        Returns:
            Raw audio bytes from the response body.

        Raises:
            EngineGenerationError: On connection failure, non-200 status,
                or empty audio response.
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
                f"Could not connect to vLLM-Omni at {url}. "
                f"Start the server: bash /mnt/c/NewsSrshti/scripts/start_voxtral.sh "
                f"(run inside WSL2). Error: {exc}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise EngineGenerationError(
                f"vLLM-Omni timed out after {timeout}s at {url}. "
                f"Model may still be loading (allow ~30s cold start). Error: {exc}"
            ) from exc
        except Exception as exc:
            raise EngineGenerationError(
                f"HTTP request to vLLM-Omni failed: {exc}"
            ) from exc

        if response.status_code != 200:
            detail = response.text[:500] if response.text else "(no detail)"
            raise EngineGenerationError(
                f"vLLM-Omni returned HTTP {response.status_code} at {url}. "
                f"Detail: {detail}"
            )

        audio_bytes = response.content
        if not audio_bytes or len(audio_bytes) < 100:
            raise EngineGenerationError(
                f"vLLM-Omni returned empty or truncated audio "
                f"({len(audio_bytes)} bytes). "
                f"Input text may be too short, or the model may have failed."
            )

        return audio_bytes

    def _save_audio_response(
        self,
        audio_bytes: bytes,
        output_path: str,
    ) -> float:
        """Save raw audio bytes to output_path and return duration in seconds.

        Creates parent directory if missing.
        Uses soundfile to compute exact duration from the saved file.
        Falls back to byte-size estimate if soundfile cannot parse the audio.

        Args:
            audio_bytes: Raw audio bytes from vLLM-Omni.
            output_path: Destination file path string.

        Returns:
            Duration of the audio in seconds (minimum 0.5).

        Raises:
            OSError: If the file cannot be written.
        """
        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(audio_bytes)

        # Compute exact duration using soundfile
        try:
            info = sf.info(str(out))
            return info.duration
        except Exception as exc:
            logger.warning(
                "soundfile could not read duration from '%s' (%s). "
                "Estimating from file size (24kHz 16-bit mono baseline).",
                output_path, exc,
            )
            # Rough estimate: 24kHz 16-bit mono WAV ≈ 48 000 bytes/s
            return max(0.5, len(audio_bytes) / 48_000)


# ── Alias ──────────────────────────────────────────────────────────────────────
# engine_factory.py imports VoxtralEngine (this class name).
# P12 verification tests reference VoxtralTTSEngine (this alias).
# Both names point to the same class — no duplication.
VoxtralTTSEngine = VoxtralEngine
