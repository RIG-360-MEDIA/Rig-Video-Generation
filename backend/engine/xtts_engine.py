"""
xtts_engine.py
News Srshti — XTTS v2 Engine (Phase 1 Primary + Fallback)

THE PHASE 1 WORKHORSE. Runs natively on Windows via the Coqui TTS pip package.
No WSL2 required. Supports English, Hindi, and Hinglish with voice cloning.

ROLE IN THE ROUTING CHAIN:
  Phase 1: Primary engine for ALL languages (xtts_v2 → edge_tts)
  Phase 2: Fallback engine when Voxtral or Fish S2 Pro are unavailable

TRADE-OFFS:
  + High-quality voice cloning from a reference WAV file (~10–25 sec)
  + Multilingual: supports EN, HI natively; Hinglish mapped to EN
  + Runs on RTX 4090 (TRIJYA-7) — ~4 GB VRAM at fp16
  - First run downloads ~2 GB model to Coqui cache dir (one-time)
  - Model load takes ~30 seconds on first request
  - CPML license — non-commercial use only

SINGLETON MODEL:
  The TTS model is loaded once and cached at class level (_model).
  Subsequent requests reuse the loaded model — no reload per request.
  Model is loaded lazily (on first generate() or clone_voice() call).
  _model_lock prevents duplicate loading under concurrent requests.

LANGUAGE CODE MAPPING:
  XTTS v2 uses ISO 639-1 codes: "en", "hi", etc.
  Hinglish → "en" (closest supported language; XTTS handles code-switching)

MODEL CACHE PATHS (Coqui TTS auto-selects per OS):
  Windows: C:\\Users\\<user>\\AppData\\Local\\tts\\
  Linux:   ~/.local/share/tts/
  The XTTS v2 folder is named: tts_models--multilingual--multi-dataset--xtts_v2
"""

from __future__ import annotations

import logging
import os
import threading
import time
from pathlib import Path
from typing import List, Optional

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

# XTTS v2 language code mapping (XTTS uses ISO 639-1 codes)
_XTTS_LANGUAGE_CODES = {
    Language.ENGLISH:  "en",
    Language.HINDI:    "hi",
    Language.HINGLISH: "en",  # No Hinglish code — EN handles code-switching best
}

# Default XTTS v2 named speakers used when no reference audio is available.
# These are built-in speakers that ship with the xtts_v2 model weights.
# Never pass both speaker_wav AND speaker — XTTS v2 treats them as mutually exclusive.
_DEFAULT_SPEAKERS: dict[Gender, str] = {
    Gender.MALE:   "Claribel Dervla",
    Gender.FEMALE: "Daisy Studious",
}
_FALLBACK_SPEAKER = "Claribel Dervla"

# Coqui TTS converts model names to directory names by replacing "/" with "--"
_MODEL_DIR_NAME = "tts_models--multilingual--multi-dataset--xtts_v2"


class XTTSEngine(BaseTTSEngine):
    """Phase 1 primary TTS engine using Coqui XTTS v2.

    Supports all three News Srshti languages with voice cloning.
    The model is loaded once and cached — never reloaded between requests.

    Usage (via EngineFactory — never instantiate directly):
        engine = EngineFactory.get_engine(EngineType.XTTS_V2)
        result = engine.clone_voice(request, reference_audio_path)
    """

    # ── Singleton model state (shared across all XTTSEngine instances) ─────────
    _model = None                          # Loaded TTS object (None until first use)
    _model_lock: threading.Lock = threading.Lock()
    _model_load_attempted: bool = False    # True after first load attempt (success or fail)
    _model_load_error: Optional[str] = None  # Set if load failed — surfaced in generate()
    _model_load_failed_at: Optional[float] = None  # monotonic timestamp of load failure

    # ── Abstract method implementations ───────────────────────────────────────

    def get_engine_type(self) -> EngineType:
        return EngineType.XTTS_V2

    def get_supported_languages(self) -> List[Language]:
        return [Language.ENGLISH, Language.HINDI, Language.HINGLISH]

    def supports_voice_cloning(self) -> bool:
        return True

    # Class-level cache: did the TTS library import probe succeed? Set the
    # first time is_available() is called and never re-evaluated for the
    # life of the process (importing a broken library doesn't suddenly fix
    # itself, and importing a working library is idempotent + cached by
    # Python anyway). Three states:
    #   None  — not yet probed
    #   True  — import works; XTTS is genuinely runnable
    #   False — import failed; XTTS must be treated as unavailable
    _import_probe_result: "bool | None" = None
    _import_probe_error: "str | None" = None

    @classmethod
    def _probe_tts_import(cls) -> bool:
        """One-shot import probe — does the Coqui TTS library actually load?

        XTTS v2 depends on the ``TTS`` pip package, which in turn pulls in
        a specific transformers version. Version drift in the Python env
        (e.g. transformers upgraded for another project, breaking the
        ``GPT2PreTrainedModel`` symbol) leaves the model files on disk
        but renders the library un-importable. Checking the disk cache
        alone (as we did before) reports a false positive in that case.

        This method imports the modules XTTS actually needs and caches
        the result. Pure read — no model load, no GPU touch. Runs once,
        ~100 ms first call, then a no-op.
        """
        if cls._import_probe_result is not None:
            return cls._import_probe_result
        try:
            # The exact import paths the synthesizer eventually walks.
            # If any of these fails, XTTS will fail in generate() too.
            from TTS.config import load_config  # noqa: F401, PLC0415
            from TTS.tts.configs.xtts_config import XttsConfig  # noqa: F401, PLC0415
            from TTS.tts.models.xtts import XttsArgs  # noqa: F401, PLC0415
            cls._import_probe_result = True
            cls._import_probe_error = None
        except Exception as exc:  # noqa: BLE001
            cls._import_probe_result = False
            cls._import_probe_error = f"{type(exc).__name__}: {exc}"
            logger.warning(
                "XTTS v2 unavailable: TTS library import failed: %s",
                cls._import_probe_error,
            )
        return cls._import_probe_result

    def is_available(self) -> bool:
        """Return True if XTTS v2 can actually serve a request right now.

        Combines three checks:

        1. Cached load failure — if a previous ``generate()`` call failed
           to load the model, return False for 5 minutes (then retry).

        2. Import probe — verify the ``TTS`` library is genuinely
           importable (catches transformers version drift and similar
           dependency rot that would otherwise produce a misleading
           "available" status followed by a 500 on generate).

        3. Model cache — verify the model directory exists on disk.

        Fast: probe runs once per process (~100 ms), then cached;
        every subsequent call is < 1 ms. Never raises.

        Returns:
            True only when XTTS would genuinely respond to a request.
            False otherwise — fallback chain will route elsewhere.
        """
        # 1. Cached load failure (5-min retry window).
        if self._model_load_attempted and self._model_load_error:
            if (
                self._model_load_failed_at is not None
                and (time.monotonic() - self._model_load_failed_at) > 300
            ):
                logger.info("XTTS: 5-minute retry window elapsed — clearing cached load error.")
                self.__class__._model_load_error = None
                self.__class__._model_load_attempted = False
                self.__class__._model_load_failed_at = None
            else:
                return False

        # 2. Import probe (one-shot, cached for process lifetime).
        if not self._probe_tts_import():
            return False

        # 3. Model files present on disk.
        try:
            return self._model_cache_dir().exists()
        except Exception as exc:
            logger.debug("XTTS is_available() disk-check failed: %s", exc)
            return False

    def generate(self, request: GenerationRequest) -> GenerationResult:
        """Generate speech using XTTS v2, with voice cloning if reference audio exists.

        If the voice profile's reference audio file exists in REFERENCE_AUDIO_DIR,
        voice cloning is used (best quality). Otherwise, falls back to XTTS v2's
        default speaker for the language/gender (lower quality, no reference needed).

        Args:
            request: GenerationRequest with text, voice_profile, and output_path.

        Returns:
            GenerationResult with is_draft=False and full metadata.

        Raises:
            EngineGenerationError: If the model cannot be loaded or synthesis fails.
        """
        self.validate_request(request)

        # Resolve reference audio path
        reference_path = self._resolve_reference_audio(request)

        if reference_path is not None:
            logger.debug(
                "XTTS generate(): using voice cloning from '%s'", reference_path
            )
            return self._run_synthesis(
                request=request,
                reference_audio_path=str(reference_path),
            )
        else:
            logger.warning(
                "XTTS generate(): reference audio not found for profile '%s' "
                "(expected: %s). Falling back to default speaker. "
                "Drop a reference .wav in REFERENCE_AUDIO_DIR for cloned voice.",
                request.voice_profile.profile_id,
                request.voice_profile.reference_audio_filename,
            )
            return self._run_synthesis(
                request=request,
                reference_audio_path=None,
            )

    def clone_voice(
        self,
        request: GenerationRequest,
        reference_audio_path: str,
    ) -> GenerationResult:
        """Generate speech using voice cloned from an explicit reference audio file.

        Unlike generate(), this method requires a reference audio path — it does
        NOT fall back to a default speaker. Use this when the caller has already
        located the reference audio and wants explicit cloning.

        Args:
            request: GenerationRequest with text, voice_profile, and output_path.
            reference_audio_path: Absolute path to a .wav reference clip.
                Requirements: 10–25 seconds, clean speech, broadcast quality.

        Returns:
            GenerationResult with is_draft=False and full metadata.

        Raises:
            EngineGenerationError: If the reference file is missing, the model
                cannot be loaded, or synthesis fails.
        """
        self.validate_request(request)

        ref_path = Path(reference_audio_path)
        if not ref_path.exists():
            raise EngineGenerationError(
                f"Reference audio file not found: '{reference_audio_path}'. "
                f"Ensure the file exists before calling clone_voice()."
            )

        logger.debug(
            "XTTS clone_voice(): cloning from '%s'", reference_audio_path
        )
        return self._run_synthesis(
            request=request,
            reference_audio_path=reference_audio_path,
        )

    # ── Private helpers ────────────────────────────────────────────────────────

    def _run_synthesis(
        self,
        request: GenerationRequest,
        reference_audio_path: Optional[str],
    ) -> GenerationResult:
        """Core synthesis logic — loads model if needed, calls tts_to_file().

        Args:
            request: The full GenerationRequest.
            reference_audio_path: Path to reference .wav, or None for default speaker.

        Returns:
            Populated GenerationResult.

        Raises:
            EngineGenerationError: On model load failure or synthesis failure.
        """
        start_time = time.monotonic()

        # Ensure model is loaded (thread-safe, loaded once)
        model = self._get_or_load_model()

        # Build output path
        output_path = Path(request.output_path)
        output_path.parent.mkdir(parents=True, exist_ok=True)

        # Map News Srshti language → XTTS language code
        lang_code = _XTTS_LANGUAGE_CODES.get(
            request.voice_profile.language, "en"
        )

        if lang_code == "en" and request.voice_profile.language == Language.HINGLISH:
            logger.debug(
                "Hinglish request mapped to XTTS language code 'en' "
                "(XTTS handles code-switching in English mode)."
            )

        try:
            # Resolve speaker_wav / speaker — XTTS v2 is multi-speaker and requires
            # exactly one of these. Never pass both as None or the model raises
            # "Model is multi-speaker but no speaker is provided".
            speaker_wav = None
            speaker = None

            if reference_audio_path and os.path.exists(reference_audio_path):
                # Voice cloning mode — use reference WAV for highest quality
                speaker_wav = reference_audio_path
            else:
                # Default named speaker — gender-appropriate built-in voice
                if reference_audio_path and not os.path.exists(reference_audio_path):
                    logger.warning(
                        "XTTS: reference audio path set but file missing on disk: '%s'. "
                        "Falling back to default speaker.",
                        reference_audio_path,
                    )
                speaker = _DEFAULT_SPEAKERS.get(
                    request.voice_profile.gender, _FALLBACK_SPEAKER
                )
                logger.debug(
                    "XTTS default speaker mode: using '%s' for gender=%s",
                    speaker,
                    request.voice_profile.gender.value,
                )

            model.tts_to_file(
                text=request.text,
                speaker_wav=speaker_wav,
                speaker=speaker,
                language=lang_code,
                file_path=str(output_path),
            )
        except Exception as exc:
            raise EngineGenerationError(
                f"XTTS v2 synthesis failed (language='{lang_code}', "
                f"reference='{reference_audio_path}'): {exc}"
            ) from exc

        generation_time = time.monotonic() - start_time
        duration = self._read_audio_duration(output_path)

        logger.info(
            "XTTS v2: generated '%s' (lang=%s, cloned=%s, time=%.2fs)",
            output_path.name,
            lang_code,
            reference_audio_path is not None,
            generation_time,
        )

        return GenerationResult(
            success=True,
            audio_path=str(output_path),
            duration_seconds=duration,
            engine_used=EngineType.XTTS_V2,
            voice_profile_id=request.voice_profile.profile_id,
            language=request.voice_profile.language,
            is_draft=False,  # XTTS v2 is broadcast-quality (not draft)
            error_message="",
            generation_time_seconds=generation_time,
        )

    @classmethod
    def _get_or_load_model(cls):
        """Return the cached TTS model, loading it on the first call.

        Thread-safe — uses _model_lock. After the first successful load,
        subsequent calls return immediately without acquiring the lock.

        Returns:
            A loaded Coqui TTS model object.

        Raises:
            EngineGenerationError: If the model cannot be loaded (library
                not installed, model not downloaded, or CUDA error).
        """
        # Fast path — model already loaded (no lock needed for read)
        if cls._model is not None:
            return cls._model

        with cls._model_lock:
            # Double-check inside lock (another thread may have loaded it)
            if cls._model is not None:
                return cls._model

            # If a previous load attempt failed, surface the cached error
            if cls._model_load_attempted and cls._model_load_error:
                raise EngineGenerationError(
                    f"XTTS v2 model failed to load on previous attempt: "
                    f"{cls._model_load_error}. "
                    f"Restart the server to retry."
                )

            cls._model_load_attempted = True
            logger.info(
                "Loading XTTS v2 model for the first time — "
                "this takes ~30s and requires ~4 GB VRAM..."
            )

            try:
                from TTS.api import TTS  # noqa: PLC0415
            except ImportError as exc:
                cls._model_load_error = str(exc)
                cls._model_load_failed_at = time.monotonic()
                raise EngineGenerationError(
                    f"Coqui TTS library not installed: {exc}. "
                    f"Run: pip install TTS"
                ) from exc

            s = get_settings()
            try:
                model = TTS(
                    model_name=s.XTTS_MODEL_NAME,
                    gpu=s.XTTS_USE_GPU,
                )
                cls._model = model
                logger.info("XTTS v2 model loaded successfully.")
                return cls._model

            except Exception as exc:
                cls._model_load_error = str(exc)
                cls._model_load_failed_at = time.monotonic()
                raise EngineGenerationError(
                    f"XTTS v2 model load failed (model='{s.XTTS_MODEL_NAME}', "
                    f"gpu={s.XTTS_USE_GPU}): {exc}. "
                    f"Ensure PyTorch + CUDA are installed and the model is downloaded."
                ) from exc

    def _resolve_reference_audio(self, request: GenerationRequest) -> Optional[Path]:
        """Resolve the reference audio path for a voice profile.

        Delegates to ProfileManager.get_reference_audio_path() which uses a
        3-candidate resolution strategy (absolute path, WSL path, project-relative)
        — correct regardless of CWD when uvicorn was started.

        Args:
            request: GenerationRequest with a populated voice_profile.

        Returns:
            Path to the reference .wav file, or None if not found.
        """
        if not request.voice_profile.cloning_enabled:
            logger.debug(
                "Voice cloning disabled for profile '%s' — skipping reference audio.",
                request.voice_profile.profile_id,
            )
            return None

        try:
            from profile_manager import get_profile_manager  # noqa: PLC0415
            ref_path = get_profile_manager().get_reference_audio_path(
                request.voice_profile
            )
        except Exception as exc:
            logger.debug(
                "ProfileManager.get_reference_audio_path() failed for '%s': %s",
                request.voice_profile.profile_id, exc,
            )
            return None

        if ref_path is not None and ref_path.exists():
            return ref_path

        # Not found — log at DEBUG (generate() logs the warning)
        logger.debug(
            "Reference audio not found for profile '%s'. "
            "Drop the file in the configured reference_audio dir to enable voice cloning.",
            request.voice_profile.profile_id,
        )
        return None

    @staticmethod
    def _model_cache_dir() -> Path:
        """Return the expected Coqui TTS model cache directory for XTTS v2.

        Coqui TTS stores models in an OS-specific location:
          Windows: %LOCALAPPDATA%\\tts\\
          Linux/macOS: ~/.local/share/tts/

        Returns:
            Path to the XTTS v2 model cache subdirectory.
        """
        # Windows: use LOCALAPPDATA env var
        local_app_data = os.environ.get("LOCALAPPDATA")
        if local_app_data:
            base = Path(local_app_data) / "tts"
        else:
            # Linux / macOS
            base = Path.home() / ".local" / "share" / "tts"

        return base / _MODEL_DIR_NAME

    @staticmethod
    def _read_audio_duration(audio_path: Path) -> float:
        """Read the actual duration of the generated WAV file.

        Uses soundfile for an exact sample count ÷ sample rate calculation.
        Falls back to a rough estimate if soundfile is unavailable.

        Args:
            audio_path: Path to the generated .wav file.

        Returns:
            Duration in seconds (minimum 0.1 seconds).
        """
        try:
            import soundfile as sf  # noqa: PLC0415
            info = sf.info(str(audio_path))
            return max(0.1, info.duration)
        except Exception:
            # soundfile not installed or file unreadable — rough estimate
            try:
                size_bytes = audio_path.stat().st_size
                # WAV at 24 kHz mono 16-bit ≈ 48000 bytes/second
                return max(0.1, size_bytes / 48_000)
            except Exception:
                return 1.0

    @classmethod
    def reset_model_cache(cls) -> None:
        """Unload the cached model and reset load state.

        Used in tests to force a fresh model load. Not called in production.
        Acquires the class-level lock before clearing.
        """
        with cls._model_lock:
            cls._model = None
            cls._model_load_attempted = False
            cls._model_load_error = None
        logger.debug("XTTS v2 model cache reset.")
