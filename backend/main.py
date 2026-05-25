"""
main.py
News Srshti — FastAPI Application

THE FRONT DOOR. Defines the FastAPI app, all API routes, request/response
models, and error handling. This is the only file the outside world talks to.

WHAT THIS FILE DOES:
  - Instantiates the FastAPI app with CORS configured for local dev
  - Defines Pydantic request/response models for all endpoints
  - Implements 6 API routes (see ROUTES section below)
  - Loads voice profiles from server/voice_profiles/*.json on demand
  - Delegates all engine selection to EngineFactory (no engine logic here)
  - Streams generated audio files back as FileResponse

ROUTES:
  GET  /health          — Liveness probe (returns 200 OK with uptime/phase info)
  GET  /voices          — List all voice profiles with metadata
  GET  /engines         — Health status of all 4 TTS engines
  POST /generate        — Generate speech (text + profile_id → audio file)
  POST /clone-voice     — Upload reference audio; immediately generate a sample
  POST /generate-batch  — Generate multiple audio clips in one request

EXTERNAL DEPENDENCIES (all in requirements.txt):
  fastapi, uvicorn, pydantic, aiofiles, python-multipart

TO START:
  cd C:\\NewsSrshti\\server
  uvicorn main:app --host 0.0.0.0 --port 8000 --reload
"""

from __future__ import annotations

import asyncio
import glob
import logging
import os
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from config import get_phase, get_settings
from engine.base_engine import (
    EngineNotAvailableError,
    GenerationRequest,
    InvalidVoiceProfileError,
    Language,
    OutputFormat,
    UnsupportedLanguageError,
    VoiceProfile,
)
from engine.engine_factory import EngineFactory
from profile_manager import get_profile_manager, reload_profiles
from audio_validator import validate_reference_audio, process_reference_audio

# ── Logging ────────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)

# ── App startup timestamp (for /health uptime reporting) ──────────────────────
_STARTUP_TIME = time.monotonic()
_STARTUP_WALL = datetime.now(timezone.utc).isoformat()

# ── Concurrency guard — one GPU generation at a time ─────────────────────────
# Prevents concurrent XTTS/Fish calls from causing OOM on the RTX 4090.
# Both /generate and /generate-batch acquire this semaphore before calling
# any engine. Engine calls run in asyncio.to_thread() so the event loop
# stays responsive for /health and /engines while waiting.
_generation_semaphore = asyncio.Semaphore(1)

# ── FastAPI Application ────────────────────────────────────────────────────────
app = FastAPI(
    title="News Srshti",
    description=(
        "Broadcast-quality AI TTS platform. "
        "Generates professional voice audio in English, Hindi, and Hinglish "
        "using a swappable engine system with automatic fallback routing."
    ),
    version="0.1.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

# ── CORS ───────────────────────────────────────────────────────────────────────
# Allows the Next.js frontend (localhost:3000) to call the API during development.
# In production, restrict origins to the actual frontend domain.
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[
        "x-engine-used",
        "x-is-draft",
        "x-voice-profile",
        "x-duration-seconds",
        "x-generation-time",
        "x-language",
        "content-disposition",
    ],
)


# ═══════════════════════════════════════════════════════════════════════════════
# Pydantic Request / Response Models
# ═══════════════════════════════════════════════════════════════════════════════

class GenerateRequest(BaseModel):
    """Request body for POST /generate."""
    text: str = Field(
        ...,
        min_length=1,
        max_length=5000,
        description="The text to synthesise into speech.",
        examples=["Breaking news: Scientists discover a new species in the Amazon rainforest."],
    )
    profile_id: str = Field(
        ...,
        description=(
            "Voice profile ID. Must match one of the JSON filenames in "
            "server/voice_profiles/ (e.g. 'anchor_male_en')."
        ),
        examples=["anchor_male_en"],
    )
    output_format: str = Field(
        default="wav",
        description="Output audio format. 'wav' (default) or 'mp3'.",
        examples=["wav"],
    )
    require_cloning: bool = Field(
        default=False,
        description=(
            "If True, skip Edge TTS (it cannot clone voices). "
            "Use when voice identity consistency is required."
        ),
    )
    allow_draft_fallback: bool = Field(
        default=False,
        description=(
            "If True, allow Edge TTS (draft-quality, cloud) as a last-resort "
            "fallback when all broadcast-quality GPU engines (Fish, Voxtral, "
            "XTTS) are unavailable. Default False enforces the broadcast-"
            "first policy — when GPU engines are down, the API returns 503 "
            "with a structured detail so the client can explicitly prompt "
            "the user to wait, retry, or opt in to a draft."
        ),
    )
    tone_preset: Optional[str] = Field(
        default=None,
        description=(
            "Tone preset to use for generation. "
            "Options: professional, calm, energetic, breaking_news, soft_feature. "
            "Defaults to 'professional' when omitted."
        ),
        examples=["professional"],
    )
    manual_tags: Optional[str] = Field(
        default=None,
        description=(
            "Custom Fish Audio expression tags inserted after the tone preset. "
            "E.g. '[slow] [emphasis]'. Supports 15,000+ Fish Audio tags."
        ),
        examples=["[slow] [emphasis]"],
    )

    # ── Speech direction (Task #54-58) ────────────────────────────────────
    # When SPEECH_DIRECTION_ENABLED is true on the backend, these fields
    # tune the engine-side prosody (pauses, rate, emphasis, signoff
    # cadence) for ultra-realistic broadcast output. When the flag is off,
    # they're accepted but ignored — preserving backward-compatible
    # behaviour.
    style_intent: Optional[str] = Field(
        default=None,
        description=(
            "How the broadcast should feel: 'neutral' (default), 'urgent', "
            "'investigative', 'human', or 'analytical'. Drives the per-style "
            "baseline rate, tone preset, and pause feel."
        ),
        examples=["urgent", "human"],
    )
    pause_intensity: Optional[str] = Field(
        default=None,
        description=(
            "How long pauses should be at punctuation: 'light' (faster), "
            "'natural' (default), or 'dramatic' (slower, broadcast-grade). "
            "Affects commas, periods, ellipses, em-dashes, paragraph breaks."
        ),
        examples=["dramatic"],
    )
    emphasis_intensity: Optional[str] = Field(
        default=None,
        description=(
            "How aggressively the director marks emphasised words: 'subtle' "
            "(ALL-CAPS only), 'natural' (default, ALL-CAPS + obvious cues), "
            "or 'strong' (also weight-words like 'dead', 'none', 'never')."
        ),
        examples=["strong"],
    )
    speaking_rate_override: Optional[float] = Field(
        default=None,
        ge=0.7,
        le=1.3,
        description=(
            "Override the per-style baseline speaking rate. Range 0.7–1.3. "
            "Director clamps internally to broadcast-safe [0.85, 1.15] "
            "and applies _SIGNOFF_RATE_MULT on the closing sentence."
        ),
        examples=[1.0],
    )


class GenerateBatchItem(BaseModel):
    """One item in a batch generation request."""
    text: str = Field(..., min_length=1, max_length=5000)
    profile_id: str
    output_format: str = "wav"


class GenerateBatchRequest(BaseModel):
    """Request body for POST /generate-batch."""
    items: List[GenerateBatchItem] = Field(
        ...,
        min_length=1,
        max_length=20,
        description="List of up to 20 generation requests to process sequentially.",
    )
    require_cloning: bool = False
    allow_draft_fallback: bool = Field(
        default=False,
        description=(
            "Same semantics as on POST /generate. Defaults to False so the "
            "batch enforces broadcast quality. Set True only when the caller "
            "explicitly wants Edge TTS as a last-resort for every item that "
            "can't be served by a broadcast engine."
        ),
    )


class GenerateResponse(BaseModel):
    """Response body for POST /generate and POST /generate-batch items."""
    success: bool
    audio_path: str
    duration_seconds: float
    engine_used: str
    voice_profile_id: str
    language: str
    is_draft: bool
    error_message: str
    generation_time_seconds: float
    download_url: Optional[str] = None  # Set by the API layer if serving the file


class GenerateBatchResponse(BaseModel):
    """Response body for POST /generate-batch."""
    results: List[GenerateResponse]
    total_items: int
    succeeded: int
    failed: int
    total_time_seconds: float


class VoiceProfileResponse(BaseModel):
    """Voice profile metadata returned by GET /voices."""
    profile_id: str
    display_name: str
    language: str
    gender: str
    engine_preference: List[str]
    reference_audio_filename: str
    speaking_rate: float
    style: str
    description: str
    phase_available: int
    cloning_enabled: bool
    seed: int = 42                         # Fixed seed for reproducible output
    reference_audio_exists: bool          # Computed — is the .wav actually on disk?
    reference_audio_uploaded_at: Optional[str] = None  # ISO-8601 mtime of the file


class EngineStatusResponse(BaseModel):
    """Engine status entry returned by GET /engines."""
    engine_type: str
    status: str
    is_available: bool
    supports_cloning: Optional[bool]
    supported_languages: List[str]
    error: Optional[str] = None


class HealthResponse(BaseModel):
    """Response body for GET /health."""
    status: str
    phase: int
    uptime_seconds: float
    started_at: str
    version: str


class CloneVoiceResponse(BaseModel):
    """Response body for POST /clone-voice (success 200)."""
    success: bool
    profile_id: str
    reference_audio_saved: bool
    reference_audio_path: Optional[str] = None
    duration_seconds: float = 0.0
    sample_rate: int = 0
    warnings: List[str] = []
    sample_generated: bool = False
    sample_audio_path: Optional[str] = None
    sample_engine_used: Optional[str] = None
    # Voice-preserving enhancement audit trail (Task #60/#68). Lists
    # the transformations actually applied to the upload before it was
    # saved as the active reference. Empty list = no enhancement
    # applied (either disabled or no changes needed). Never includes
    # spectral denoising, compression, EQ, or de-essing — see
    # reference_enhancer.py for the explicit blocklist.
    enhancement_applied: List[str] = []
    message: str


class ActiveEngineResponse(BaseModel):
    """Response for GET /voices/{profile_id}/active-engine."""
    profile_id: str
    active_engine: str
    active_engine_name: str
    mode: str   # "cloning" or "preset"
    reason: str


# ── Engine display metadata (mirrors client/lib/engineDisplay.ts) ─────────────
_ENGINE_DISPLAY_NAMES: dict = {
    "fish_s2_pro_v2": "Fish Audio S2 Pro",
    "voxtral_tts":    "Voxtral TTS",
    "xtts_v2":        "XTTS v2",
    "edge_tts":       "Edge TTS",
    "fish_s2_pro":    "Fish Speech 1.5",
}

# Voxtral preset voice names keyed by (language_value, gender_value)
_VOXTRAL_PRESET_VOICES: dict = {
    ("hi",       "female"): "hi_female",
    ("hi",       "male"):   "hi_male",
    ("hinglish", "female"): "hi_female",
    ("hinglish", "male"):   "hi_male",
    ("en",       "female"): "neutral_female",
    ("en",       "male"):   "neutral_male",
}


# ═══════════════════════════════════════════════════════════════════════════════
# Internal Helpers
# ═══════════════════════════════════════════════════════════════════════════════

def _load_voice_profile(profile_id: str) -> VoiceProfile:
    """Load and validate a voice profile by ID via the ProfileManager.

    Uses get_profile_manager() for correct path resolution regardless of
    which directory the server was started from.

    Args:
        profile_id: The profile_id string (no .json extension).

    Returns:
        A validated VoiceProfile instance.

    Raises:
        HTTPException 404: If the profile is not found.
        HTTPException 422: If the profile JSON is invalid (caught at load time).
    """
    manager = get_profile_manager()
    profile = manager.get_profile_by_id(profile_id)
    if profile is None:
        available = [p.profile_id for p in manager.get_all_profiles()]
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=(
                f"Voice profile '{profile_id}' not found. "
                f"Available profiles: {available}"
            ),
        )
    return profile


def _list_profile_ids() -> List[str]:
    """Return all available voice profile IDs via the ProfileManager."""
    manager = get_profile_manager()
    return [p.profile_id for p in manager.get_all_profiles()]


def _resolve_output_dir() -> Path:
    """Resolve OUTPUT_DIR to an absolute path regardless of server CWD.

    Uses __file__ so the path is always relative to this file's location
    (C:\\NewsSrshti\\server\\), not the working directory uvicorn was started from.
    This prevents the 'server/server/output' nested-directory bug that occurs
    when uvicorn is started from C:\\NewsSrshti\\server\\.

    Resolution order:
      1. Project-root-relative (parent of server/) — handles 'server/output' setting
      2. Direct sibling of main.py — hardcoded last resort

    Returns:
        Absolute Path to the output directory (created if missing).
    """
    s = get_settings()
    dir_setting = s.OUTPUT_DIR           # e.g. "server/output"
    server_dir  = Path(__file__).parent  # Always C:\NewsSrshti\server\
    project_root = server_dir.parent     # Always C:\NewsSrshti\

    # Candidate 1: project-root-relative (most common case for "server/output")
    candidate = (project_root / dir_setting).resolve()
    if candidate.exists() and candidate.is_dir():
        return candidate

    # Candidate 2: direct sibling of main.py
    fallback = (server_dir / "output").resolve()
    fallback.mkdir(parents=True, exist_ok=True)
    return fallback


def _apply_speech_direction(
    request,  # noqa: ANN001 — duck-typed (GenerateRequest or batch item)
    gen_request: GenerationRequest,
    engine,    # noqa: ANN001 — BaseTTSEngine subclass
    profile: VoiceProfile,
) -> None:
    """Run the speech director and mutate ``gen_request`` in place.

    NEVER raises. When SPEECH_DIRECTION_ENABLED is off, this is a true
    no-op — gen_request stays exactly as the caller built it. When the
    flag is on, the director's output overrides text / tone_preset /
    manual_tags / speaking_rate on the request before engine.generate()
    runs.

    The director itself catches its own internal errors and falls
    through to a passthrough DirectedOutput, so a malformed script or
    unexpected engine type can never break /generate — at worst we lose
    direction for that one request.
    """
    try:
        from speech_director import (  # noqa: PLC0415 — defer import
            DirectionSettings,
            direct,
            is_enabled,
        )
        if not is_enabled():
            return

        # When the caller (typically the frontend) didn't explicitly send
        # style_intent, derive it from the audio's voice profile tone /
        # script context. The point of this is the UX principle: don't
        # ask the user a second time for something we can infer.
        explicit_style = getattr(request, "style_intent", None)
        explicit_pause = getattr(request, "pause_intensity", None)
        derived_style = explicit_style or _infer_style_intent(request, profile)
        # Pause intensity tracks the derived style — urgent stories get
        # light pauses, human-interest gets dramatic ones, everything
        # else uses natural pacing.
        derived_pause = explicit_pause or _pause_for_style(derived_style)

        settings = DirectionSettings(
            style_intent=derived_style,
            pause_intensity=derived_pause,
            emphasis_intensity=getattr(request, "emphasis_intensity", None) or "natural",
            speaking_rate_override=getattr(request, "speaking_rate_override", None),
        )
        # Resolve engine type — engines expose it via get_engine_type()
        try:
            engine_type = engine.get_engine_type()
        except Exception:  # noqa: BLE001
            return  # unknown engine, skip direction

        directed = direct(
            gen_request.text,
            engine_type,
            settings,
            language=profile.language.value if hasattr(profile.language, "value") else None,
        )
        # Apply only the fields the director populated. None means
        # "keep what the caller set" — never clobber an explicit user
        # tone_preset / manual_tags / speaking_rate.
        gen_request.text = directed.text
        if directed.tone_preset is not None and not gen_request.tone_preset:
            gen_request.tone_preset = directed.tone_preset
        if directed.manual_tags and not gen_request.manual_tags:
            gen_request.manual_tags = directed.manual_tags
        if directed.speaking_rate is not None:
            # Speaking rate lives on the voice profile per the existing
            # contract; we shadow it here. The profile object is local
            # to this request — we're not mutating the cached version.
            gen_request.voice_profile = _profile_with_rate(
                profile, directed.speaking_rate,
            )
        # Propagate per-style Fish inference parameters. Engines that
        # don't consume these silently ignore them.
        if directed.inference_temperature is not None:
            gen_request.inference_temperature = directed.inference_temperature
        if directed.inference_top_p is not None:
            gen_request.inference_top_p = directed.inference_top_p
        if directed.inference_repetition_penalty is not None:
            gen_request.inference_repetition_penalty = directed.inference_repetition_penalty
        logger.info(
            "Speech direction applied: engine=%s style=%s rate=%.2f notes=%s",
            engine_type.value,
            settings.style_intent,
            directed.speaking_rate,
            "; ".join(directed.direction_notes),
        )
    except Exception as exc:  # noqa: BLE001
        # Defensive: never let direction break the broadcast path.
        logger.warning(
            "Speech direction skipped (defensive fallback): %s", exc,
        )


async def _validate_and_maybe_retry(
    result,           # noqa: ANN001 — GenerationResult
    gen_request: GenerationRequest,
    engine,           # noqa: ANN001
    profile: VoiceProfile,
    request,          # noqa: ANN001 — original API request
) -> Optional[str]:
    """Run the quality validator. If the take has real failures, retry
    ONCE with seed+1. Returns a short warning message for the
    X-Quality-Warning response header (or None if the take is clean).

    NEVER raises. Validator errors degrade silently to "no warning".

    Args:
        result: The GenerationResult from the engine. Modified in place
            if retry succeeds (the retry overwrites the same audio_path).
    """
    if not result.success or not result.audio_path:
        return None
    try:
        from quality_validator import is_enabled, validate  # noqa: PLC0415
        if not is_enabled():
            return None
        word_count = len([w for w in gen_request.text.split() if w.strip()])
        lang = profile.language.value if hasattr(profile.language, "value") else str(profile.language)
        verdict = validate(
            result.audio_path,
            script_word_count=word_count,
            language=lang,
        )
        if verdict.passed and not verdict.warnings:
            return None
        if verdict.passed:
            # Just warnings — log and surface via header, no retry
            msg = "; ".join(verdict.warnings)[:200]
            logger.info("Quality validator warnings: %s", msg)
            return msg

        # Real failures — retry once with seed+1.
        logger.warning(
            "Quality validator REJECT take: %s — retrying with seed+1",
            "; ".join(verdict.failures),
        )
        retry_seed = (gen_request.seed or 0) + 1
        gen_request.seed = retry_seed
        try:
            if profile.cloning_enabled:
                ref_path = get_profile_manager().get_reference_audio_path(profile)
                if engine.supports_voice_cloning() and ref_path:
                    new_result = await asyncio.to_thread(
                        engine.clone_voice, gen_request, str(ref_path)
                    )
                else:
                    new_result = await asyncio.to_thread(engine.generate, gen_request)
            else:
                new_result = await asyncio.to_thread(engine.generate, gen_request)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Quality retry failed (%s) — keeping original take", exc)
            return f"Generated audio had issues ({verdict.failures[0]}); retry also failed."

        if not new_result.success:
            logger.warning("Quality retry returned success=False — keeping original take")
            return f"Generated audio had issues ({verdict.failures[0]}); retry also failed."

        # Validate the retry too
        retry_verdict = validate(
            new_result.audio_path,
            script_word_count=word_count,
            language=lang,
        )
        if retry_verdict.passed:
            logger.info(
                "Quality retry SUCCEEDED with seed %d (was %d)",
                retry_seed, retry_seed - 1,
            )
            # Mutate the original result in place to point at the new audio
            result.audio_path = new_result.audio_path
            result.duration_seconds = new_result.duration_seconds
            result.generation_time_seconds += new_result.generation_time_seconds
            return None
        # Both takes failed — return the better one (longer = more likely complete)
        logger.warning("Quality retry ALSO failed — surfacing warning to client")
        return f"Quality issues detected ({verdict.failures[0]}); regeneration may help."
    except Exception as exc:  # noqa: BLE001
        logger.debug("_validate_and_maybe_retry: skipped due to %s", exc)
        return None


def _infer_style_intent(request, profile: VoiceProfile) -> str:  # noqa: ANN001
    """Derive a speech-direction style_intent from request context.

    Implements the "don't ask the user what we can infer" principle:
    the frontend already collects a script tone in the Compose flow
    (urgent breaking / investigative / human interest / etc). We map
    that tone to the director's style_intent so the user never has to
    pick a second knob.

    Priority order:
      1. Explicit ``style_intent`` on the request (caller knows best)
      2. The profile's documented broadcast ``style`` field, if recognisable
      3. Default "neutral" — broadcast-standard pacing

    Tone-to-style mapping (mirrors the LLM prompt's tone categories):
      "Urgent / Breaking"      → urgent
      "Investigative"          → investigative
      "Human Interest / Soft"  → human
      "Analytical"             → analytical
      "Neutral / Informational" / unknown → neutral
    """
    style_hint = (getattr(profile, "style", "") or "").lower()
    tone_hint = (getattr(request, "tone_preset", "") or "").lower()
    blob = f"{style_hint} {tone_hint}"
    if "urgent" in blob or "breaking" in blob:
        return "urgent"
    if "investigat" in blob:
        return "investigative"
    if "human" in blob or "soft" in blob or "feature" in blob:
        return "human"
    if "analytical" in blob or "analysis" in blob:
        return "analytical"
    return "neutral"


def _pause_for_style(style_intent: str) -> str:
    """Match pause intensity to the inferred style.

    Urgent broadcasts feel punchy with light pauses; human-interest
    feels warm with dramatic pauses; everything else uses natural
    pacing. Saves the user from picking a second knob they shouldn't
    have to think about.
    """
    if style_intent == "urgent":
        return "light"
    if style_intent in ("human", "investigative"):
        return "dramatic"
    return "natural"


def _build_request_fingerprint(
    request,         # noqa: ANN001
    gen_request: GenerationRequest,
    engine,          # noqa: ANN001
    profile: VoiceProfile,
):
    """Build a deterministic Fingerprint for cache + seed derivation.

    Returns None when the determinism / cache subsystem is disabled OR
    when fingerprint construction fails (defensive — request still
    succeeds via the normal engine path).
    """
    try:
        from speech_determinism import build_fingerprint, is_cache_enabled, is_determinism_enabled  # noqa: PLC0415
        if not (is_determinism_enabled() or is_cache_enabled()):
            return None
        return build_fingerprint(
            text=gen_request.text,
            profile_id=profile.profile_id,
            style_intent=getattr(request, "style_intent", None),
            speaking_rate=float(gen_request.voice_profile.speaking_rate),
            engine=engine.get_engine_type().value,
            output_format=gen_request.output_format.value,
            language=profile.language.value if hasattr(profile.language, "value") else str(profile.language),
            temperature=gen_request.inference_temperature,
            top_p=gen_request.inference_top_p,
            repetition_penalty=gen_request.inference_repetition_penalty,
        )
    except Exception as exc:  # noqa: BLE001
        logger.debug("_build_request_fingerprint: skipped (%s)", exc)
        return None


def _profile_with_rate(profile: VoiceProfile, rate: float) -> VoiceProfile:
    """Return a shallow copy of ``profile`` with speaking_rate overridden.

    The director only knows about rate; everything else on the profile
    (reference audio, engine preference, language, gender) is preserved.
    A copy keeps the ProfileManager cache untouched between requests.
    """
    from dataclasses import replace  # noqa: PLC0415

    return replace(profile, speaking_rate=rate)


async def _lifecycle_ensure(engine) -> None:
    """Ask the lifecycle manager to bring ``engine`` on stage before we
    use it.

    No-op when the lifecycle feature flag is off (legacy deployment).
    No-op when the engine has no lifecycle slot (Edge TTS, XTTS — both
    in-process or cloud, no subprocess to manage).
    Never raises — failures are logged and the request falls through to
    engine_factory's normal is_available() check, which surfaces the
    structured 503 to the client when nothing is reachable.

    The engine object passed in is what engine_factory resolved, so its
    ``engine_type`` attribute is the source of truth for which slot to
    load.
    """
    try:
        from engine import engine_lifecycle  # noqa: PLC0415

        if not engine_lifecycle.is_enabled():
            return
        et = getattr(engine, "engine_type", None)
        # Defensive: some engines expose engine_type as an enum, others as
        # a string via get_engine_info(); handle either.
        if et is None:
            info = getattr(engine, "get_engine_info", lambda: {})()
            type_str = info.get("engine_type")
            if not type_str:
                return
            from engine.base_engine import EngineType  # noqa: PLC0415

            try:
                et = EngineType(type_str)
            except ValueError:
                return
        await engine_lifecycle.ensure_loaded(et)
    except Exception as exc:  # noqa: BLE001
        logger.debug("Lifecycle ensure_loaded skipped: %s", exc)


def _make_output_path(profile_id: str, fmt: str) -> str:
    """Generate a unique output file path in the configured output directory.

    Args:
        profile_id: Voice profile ID (used as a readable prefix).
        fmt: File extension without leading dot — 'wav' or 'mp3'.

    Returns:
        Absolute path string for the output audio file.
    """
    output_dir = _resolve_output_dir()
    output_dir.mkdir(parents=True, exist_ok=True)

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    unique_id = uuid.uuid4().hex[:8]
    filename = f"{profile_id}_{timestamp}_{unique_id}.{fmt}"
    return str(output_dir / filename)


def _parse_output_format(fmt_str: str) -> OutputFormat:
    """Parse an output format string into an OutputFormat enum.

    Args:
        fmt_str: "wav" or "mp3" (case-insensitive).

    Returns:
        OutputFormat enum value.

    Raises:
        HTTPException 422: If the format string is not recognised.
    """
    try:
        return OutputFormat(fmt_str.lower().strip())
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid output format '{fmt_str}'. Valid values: wav, mp3",
        )


def _result_to_response(result, download_url: Optional[str] = None) -> GenerateResponse:
    """Convert a GenerationResult dataclass to a GenerateResponse Pydantic model."""
    return GenerateResponse(
        success=result.success,
        audio_path=result.audio_path,
        duration_seconds=result.duration_seconds,
        engine_used=result.engine_used.value,
        voice_profile_id=result.voice_profile_id,
        language=result.language.value,
        is_draft=result.is_draft,
        error_message=result.error_message,
        generation_time_seconds=result.generation_time_seconds,
        download_url=download_url,
    )


def normalize_output_wav(audio_path: str) -> None:
    """Normalize a generated WAV to 44100 Hz, 16-bit, mono (in-place).

    Silently skips non-WAV files and any errors — never crashes the request.
    Uses soundfile + numpy only (no scipy / ffmpeg dependency).

    Args:
        audio_path: Absolute path to the generated audio file.
    """
    if not audio_path.lower().endswith(".wav"):
        return
    try:
        import soundfile as _sf  # noqa: PLC0415
        import numpy as _np      # noqa: PLC0415

        data, sr = _sf.read(audio_path, always_2d=False)
        # Stereo → mono
        if data.ndim > 1:
            data = data.mean(axis=1)
        # Resample to 44100 if needed (linear interpolation — speech quality)
        if sr != 44100:
            n_out = int(round(len(data) * 44100 / sr))
            xp = _np.linspace(0.0, 1.0, len(data))
            x  = _np.linspace(0.0, 1.0, n_out)
            data = _np.interp(x, xp, data).astype(_np.float32)
        _sf.write(audio_path, data, 44100, subtype="PCM_16")
    except Exception as _exc:
        logger.warning("normalize_output_wav() skipped for '%s': %s", audio_path, _exc)


# ═══════════════════════════════════════════════════════════════════════════════
# Background Tasks
# ═══════════════════════════════════════════════════════════════════════════════

@app.on_event("startup")
async def _start_output_cleanup_task() -> None:
    """Schedule hourly cleanup of output files older than 24 hours.

    Runs as a background asyncio task. Errors per-file are caught and logged
    so a single unreadable file never stops the rest of the cleanup.
    """
    async def _cleanup_loop() -> None:
        while True:
            await asyncio.sleep(3600)  # 1 hour
            try:
                output_dir = _resolve_output_dir()
                cutoff = time.time() - 86400  # 24 hours ago
                deleted = 0
                for f in output_dir.iterdir():
                    try:
                        if f.is_file() and f.stat().st_mtime < cutoff:
                            f.unlink()
                            deleted += 1
                    except Exception as exc:
                        logger.debug("Output cleanup: could not remove '%s': %s", f, exc)
                if deleted:
                    logger.info("Output cleanup: removed %d files older than 24 h", deleted)
            except Exception as exc:
                logger.warning("Output cleanup task error: %s", exc)

    asyncio.create_task(_cleanup_loop())
    logger.info("Output file cleanup task started (runs every 1 h, removes files >24 h old).")


@app.on_event("startup")
async def _start_cache_cleanup_task() -> None:
    """Schedule hourly eviction of output_cache files older than the TTL.

    The cache is content-hash-keyed and never overwritten, so without
    eviction it grows unboundedly. This loop calls
    ``cache_evict_older_than(OUTPUT_CACHE_TTL_SECONDS)`` once an hour to
    bound disk usage. Per-file errors are swallowed inside the helper;
    the loop itself never raises.

    Runs only when OUTPUT_CACHE_ENABLED is True — if the cache is off,
    there is nothing to evict.
    """
    settings = get_settings()
    if not settings.OUTPUT_CACHE_ENABLED:
        logger.info("Cache cleanup task: SKIPPED (OUTPUT_CACHE_ENABLED=false).")
        return

    async def _cache_cleanup_loop() -> None:
        while True:
            await asyncio.sleep(3600)  # 1 hour
            try:
                from speech_determinism import cache_evict_older_than  # noqa: PLC0415
                ttl = settings.OUTPUT_CACHE_TTL_SECONDS
                removed = cache_evict_older_than(ttl)
                if removed:
                    logger.info(
                        "Cache cleanup: evicted %d output_cache files older than %d s",
                        removed, ttl,
                    )
            except Exception as exc:
                logger.warning("Cache cleanup task error: %s", exc)

    asyncio.create_task(_cache_cleanup_loop())
    logger.info(
        "Cache cleanup task started (runs every 1 h, evicts files older than %d s).",
        settings.OUTPUT_CACHE_TTL_SECONDS,
    )


# ═══════════════════════════════════════════════════════════════════════════════
# On-demand engine lifecycle
# ═══════════════════════════════════════════════════════════════════════════════
# When ON_DEMAND_LIFECYCLE_ENABLED is true, the lifecycle manager takes over
# engine load/unload — only one engine resident in VRAM at a time, loaded on
# demand, evicted after idle. When the flag is false (default), this whole
# section is a no-op and the legacy always-on Scheduled-Tasks model runs
# unchanged. See docs/on-demand-engine-lifecycle.md for the full design.


@app.on_event("startup")
async def _start_engine_lifecycle() -> None:
    """Install the subprocess controller and start the idle-eviction loop
    when the feature flag is on. Silently no-ops otherwise so the legacy
    deployment is unaffected.
    """
    settings = get_settings()
    if not settings.ON_DEMAND_LIFECYCLE_ENABLED:
        logger.info(
            "On-demand engine lifecycle: DISABLED "
            "(set ON_DEMAND_LIFECYCLE_ENABLED=true to enable). "
            "Legacy always-on scheduled tasks are expected to manage engines.",
        )
        return

    # Defer imports so a host without the lifecycle module (or without WSL/
    # schtasks installed) doesn't crash on startup.
    from engine import engine_lifecycle, engine_subprocess  # noqa: PLC0415

    engine_lifecycle.set_subprocess_controller(
        engine_subprocess.make_controller()
    )
    app.state.lifecycle_task = asyncio.create_task(engine_lifecycle.idle_loop())
    logger.info(
        "On-demand engine lifecycle: ENABLED "
        "(idle eviction every %ds, Fish floor %d MB, Voxtral floor %d MB).",
        settings.LIFECYCLE_IDLE_SECONDS,
        settings.LIFECYCLE_FISH_MIN_FREE_MB,
        settings.LIFECYCLE_VOXTRAL_MIN_FREE_MB,
    )


@app.on_event("shutdown")
async def _stop_engine_lifecycle() -> None:
    """Cancel the idle loop and best-effort stop the resident engine so
    we leave no orphans behind. Safe to call when the lifecycle was
    never started — every step is guarded.
    """
    task = getattr(app.state, "lifecycle_task", None)
    if task is not None:
        task.cancel()
        try:
            await task
        except (asyncio.CancelledError, Exception):
            pass
    # Optionally unload the resident engine on shutdown so we don't leak
    # VRAM if the backend is restarted while engines are loaded. Best-
    # effort — never blocks shutdown.
    try:
        from engine import engine_lifecycle  # noqa: PLC0415

        if engine_lifecycle.is_enabled():
            await engine_lifecycle.evict_idle()
    except Exception as exc:  # noqa: BLE001
        logger.debug("Lifecycle shutdown: evict_idle raised: %s", exc)


# ═══════════════════════════════════════════════════════════════════════════════
# Routes
# ═══════════════════════════════════════════════════════════════════════════════

@app.get(
    "/health",
    response_model=HealthResponse,
    summary="Liveness probe",
    tags=["System"],
)
def health() -> HealthResponse:
    """Return server liveness status, current phase, and uptime.

    Always returns HTTP 200 if the server is running. Used by load balancers,
    orchestrators, and the frontend engine dashboard.
    """
    return HealthResponse(
        status="ok",
        phase=get_phase(),
        uptime_seconds=round(time.monotonic() - _STARTUP_TIME, 1),
        started_at=_STARTUP_WALL,
        version=app.version,
    )


@app.get(
    "/voices",
    response_model=List[VoiceProfileResponse],
    summary="List all voice profiles",
    tags=["Voices"],
)
def list_voices() -> List[VoiceProfileResponse]:
    """Return metadata for all configured voice profiles.

    Uses ProfileManager for correct path resolution and centralised loading.
    Also reports whether the reference audio file exists on disk —
    if missing, the engine will fall back to a default speaker.

    Returns:
        List of VoiceProfileResponse objects, one per loaded .json profile file.
    """
    manager = get_profile_manager()
    summaries = manager.get_profiles_summary()

    return [
        VoiceProfileResponse(
            profile_id=s["profile_id"],
            display_name=s["display_name"],
            language=s["language"],
            gender=s["gender"],
            engine_preference=s["engine_preference"],
            reference_audio_filename=s["reference_audio_filename"],
            speaking_rate=s["speaking_rate"],
            style=s["style"],
            description=s["description"],
            phase_available=s["phase_available"],
            cloning_enabled=s["cloning_enabled"],
            seed=s.get("seed", 42),
            reference_audio_exists=s["reference_audio_exists"],
            reference_audio_uploaded_at=s.get("reference_audio_uploaded_at"),
        )
        for s in summaries
    ]


@app.get(
    "/voices/{profile_id}/reference-audio",
    summary="Stream reference audio for a voice profile",
    tags=["Voices"],
)
def get_reference_audio(profile_id: str) -> FileResponse:
    """Return the reference audio WAV file for a voice profile.

    Used by the frontend Play button to preview the uploaded reference voice.

    Args:
        profile_id: Voice profile ID (path parameter).

    Returns:
        The reference audio file as audio/wav.

    HTTP errors:
        404: Profile not found or reference audio file does not exist.
    """
    profile = _load_voice_profile(profile_id)
    manager = get_profile_manager()
    ref_path = manager.get_reference_audio_path(profile)
    if ref_path is None or not ref_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No reference audio uploaded for profile '{profile_id}'.",
        )
    return FileResponse(
        path=str(ref_path),
        media_type="audio/wav",
        filename=ref_path.name,
    )


@app.delete(
    "/voices/{profile_id}/reference-audio",
    summary="Delete reference audio for a voice profile",
    tags=["Voices"],
)
def delete_reference_audio(profile_id: str) -> dict:
    """Delete the reference audio file for a voice profile.

    Called by the frontend Delete button on the Voices page.
    After deletion, reference_audio_exists will be False for this profile.
    ProfileManager is reloaded so /voices reflects the change immediately.

    Args:
        profile_id: Voice profile ID (path parameter).

    Returns:
        JSON dict with ``deleted: true`` and the filename that was removed.

    HTTP errors:
        404: Profile not found or reference audio file does not exist.
        500: File deletion failed.
    """
    profile = _load_voice_profile(profile_id)
    manager = get_profile_manager()
    ref_path = manager.get_reference_audio_path(profile)
    if ref_path is None or not ref_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No reference audio to delete for profile '{profile_id}'.",
        )
    filename = ref_path.name
    try:
        ref_path.unlink()
        logger.info("Deleted reference audio: profile=%s, file=%s", profile_id, filename)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete reference audio: {exc}",
        )
    reload_profiles()
    return {"deleted": True, "filename": filename, "profile_id": profile_id}


@app.get(
    "/voices/{profile_id}/active-engine",
    response_model=ActiveEngineResponse,
    summary="Get the engine that will handle this profile right now",
    tags=["Voices"],
)
def get_active_engine_for_profile(profile_id: str) -> ActiveEngineResponse:
    """Return which TTS engine will handle generation for this voice profile.

    Reflects **real-time** engine availability — if the primary engine goes down,
    this endpoint immediately returns the fallback that would be used instead.

    Considers reference audio: profiles with uploaded reference audio route to
    Fish Audio S2 Pro for voice cloning regardless of language setting.

    Args:
        profile_id: Voice profile ID (path parameter).

    Returns:
        ActiveEngineResponse with active_engine, active_engine_name, mode, reason.

    HTTP errors:
        404: Profile not found.
        503: No engine available for this profile right now.
    """
    profile = _load_voice_profile(profile_id)
    manager = get_profile_manager()

    # ── Determine reference audio presence ────────────────────────────────────
    ref_path = manager.get_reference_audio_path(profile)
    has_reference_audio = (
        ref_path is not None
        and ref_path.exists()
        and ref_path.stat().st_size > 0
    )

    # ── Get the engine that would handle this request right now ───────────────
    try:
        engine = EngineFactory.get_engine_for_request(
            profile.language,
            voice_profile=profile,
        )
    except EngineNotAvailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        )

    # ── Determine engine type string ──────────────────────────────────────────
    engine_info   = engine.get_engine_info()
    engine_type_str: str = engine_info.get("engine_type", "unknown")

    # ── Determine mode ────────────────────────────────────────────────────────
    supports_cloning = engine.supports_voice_cloning()
    mode = "cloning" if (supports_cloning and has_reference_audio) else "preset"

    # ── Build reason string ───────────────────────────────────────────────────
    lang_str   = profile.language.value
    gender_str = profile.gender.value

    if engine_type_str == "fish_s2_pro_v2":
        if mode == "cloning":
            reason = "Voice cloning using uploaded reference audio"
        else:
            lang_label = {"en": "English", "hi": "Hindi", "hinglish": "Hinglish"}.get(
                lang_str, lang_str.title()
            )
            reason = f"Fish Audio S2 Pro default {lang_label} voice"

    elif engine_type_str == "voxtral_tts":
        voice_name = _VOXTRAL_PRESET_VOICES.get((lang_str, gender_str), "hi_male")
        reason = f"Voxtral {voice_name} preset voice"

    elif engine_type_str == "xtts_v2":
        reason = (
            "Voice cloning via XTTS v2 (primary engine unavailable)"
            if mode == "cloning"
            else "XTTS v2 preset voice (primary engine unavailable)"
        )

    elif engine_type_str == "edge_tts":
        reason = "Edge TTS preset voice (all other engines unavailable)"

    else:
        display = _ENGINE_DISPLAY_NAMES.get(engine_type_str, engine_type_str)
        reason  = f"Voice generation via {display}"

    active_engine_name = _ENGINE_DISPLAY_NAMES.get(engine_type_str, engine_type_str)

    logger.debug(
        "active-engine: profile=%s engine=%s mode=%s reason=%r",
        profile_id, engine_type_str, mode, reason,
    )

    return ActiveEngineResponse(
        profile_id=profile_id,
        active_engine=engine_type_str,
        active_engine_name=active_engine_name,
        mode=mode,
        reason=reason,
    )


@app.get(
    "/engines",
    response_model=List[EngineStatusResponse],
    summary="Engine health status",
    tags=["System"],
)
def engine_status() -> List[EngineStatusResponse]:
    """Return real-time availability status for all 4 TTS engines.

    Calls is_available() on each engine — this is fast (< 1 second each).
    Engines that are placeholder-only or missing dependencies return status='not_built'.
    Never crashes — errors per engine are caught and reported in the 'error' field.

    Returns:
        List of 4 EngineStatusResponse objects, one per EngineType.
    """
    raw_statuses = EngineFactory.get_all_engine_status()
    return [
        EngineStatusResponse(
            engine_type=s["engine_type"],
            status=s["status"],
            is_available=s.get("is_available", False),
            supports_cloning=s.get("supports_cloning"),
            supported_languages=s.get("supported_languages", []),
            error=s.get("error"),
        )
        for s in raw_statuses
    ]


# ── Lifecycle / pre-warm ───────────────────────────────────────────────────


class PrewarmRequest(BaseModel):
    """Request body for POST /prewarm.

    Client calls this AS SOON AS the user picks voice intent (language +
    cloned-vs-preset) so the engine load can overlap with the slower
    LLM script-generation call. When script generation finishes, the
    engine is already READY and /generate sees zero cold-start.
    """

    engine: str = Field(
        ...,
        description=(
            "Engine to bring on stage. One of 'fish_s2_pro_v2', "
            "'voxtral_tts', 'xtts_v2'. Edge TTS doesn't need warming."
        ),
        examples=["fish_s2_pro_v2"],
    )
    timeout_s: float = Field(
        default=45.0,
        ge=5.0,
        le=180.0,
        description="Hard cap on the warmup call. Fish ~8 s, Voxtral ~30 s.",
    )


class PrewarmResponse(BaseModel):
    """Status snapshot returned by /prewarm.

    When the lifecycle feature flag is OFF, every call short-circuits
    with status='disabled' and the legacy always-on engines are
    expected to handle requests. This lets the frontend wire /prewarm
    unconditionally without depending on the rollout state.
    """

    status: str = Field(
        ...,
        description=(
            "'ready' — engine on stage and healthy. "
            "'failed' — load attempt did not succeed (see reason). "
            "'disabled' — lifecycle feature flag is off (no-op)."
        ),
    )
    engine: Optional[str] = None
    reason: Optional[str] = None


@app.post(
    "/prewarm",
    response_model=PrewarmResponse,
    summary="Pre-warm a TTS engine on demand",
    tags=["Lifecycle"],
)
async def prewarm(request: PrewarmRequest) -> PrewarmResponse:
    """Bring an engine on stage in advance of a /generate call.

    Idempotent — if the requested engine is already READY, returns
    immediately. If a different engine is resident, swaps it out
    transparently under a stage lock.

    Returns 200 with status='disabled' when the lifecycle feature flag
    (ON_DEMAND_LIFECYCLE_ENABLED) is OFF. The frontend can call this
    safely in every environment without checking the flag first.

    Never returns 5xx — every failure path is captured in the response
    body so the client can decide whether to fall through to /generate
    (which will discover the same problem via the legacy chain) or
    surface a "still warming" hint to the user.
    """
    # Defer the import so this route's wiring doesn't pull in the
    # lifecycle module on hosts where the file isn't installed.
    from engine import engine_lifecycle  # noqa: PLC0415
    from engine.base_engine import EngineType as _EngineType  # noqa: PLC0415

    if not engine_lifecycle.is_enabled():
        return PrewarmResponse(
            status="disabled",
            engine=request.engine,
            reason="ON_DEMAND_LIFECYCLE_ENABLED is False",
        )

    # Parse the engine string into the typed enum. Reject unknown values
    # with a clear message rather than a 422 schema error.
    try:
        engine_type = _EngineType(request.engine)
    except ValueError:
        return PrewarmResponse(
            status="failed",
            engine=request.engine,
            reason=(
                f"unknown engine '{request.engine}'. "
                f"Expected one of: {[t.value for t in _EngineType]}"
            ),
        )

    status_snap = await engine_lifecycle.ensure_loaded(
        engine_type,
        timeout_s=request.timeout_s,
    )
    return PrewarmResponse(
        status="ready"
        if status_snap.state == engine_lifecycle.EngineStageState.READY
        else "failed",
        engine=engine_type.value,
        reason=status_snap.reason or None,
    )


@app.post(
    "/generate",
    summary="Generate speech from text",
    tags=["Generation"],
)
async def generate(request: GenerateRequest) -> FileResponse:
    """Generate broadcast-quality speech from a text script.

    Selects the best available engine for the voice profile's language using the
    configured fallback chain. Returns the generated audio file directly.

    Args (JSON body):
        text: The text to synthesise (1–5000 characters).
        profile_id: Voice profile ID (e.g. 'anchor_male_en').
        output_format: 'wav' (default) or 'mp3'.
        require_cloning: If True, skip Edge TTS (no voice cloning support).

    Returns:
        The generated audio file as a binary download (audio/wav or audio/mpeg).

    HTTP errors:
        404: Voice profile not found.
        422: Invalid profile JSON or unsupported output format.
        503: No TTS engine is available for the requested language/phase.
        500: Engine returned an unexpected error.
    """
    # 1. Load and validate voice profile
    profile = _load_voice_profile(request.profile_id)

    # 2. Parse output format
    fmt = _parse_output_format(request.output_format)

    # 3. Build output path
    output_path = _make_output_path(request.profile_id, fmt.value)

    # 4. Build GenerationRequest (intermediate — direction may overwrite
    #    text/tone_preset/manual_tags/speaking_rate after engine resolution)
    gen_request = GenerationRequest(
        text=request.text,
        voice_profile=profile,
        output_path=output_path,
        output_format=fmt,
        tone_preset=request.tone_preset,
        manual_tags=request.manual_tags,
    )

    # 5. Route to best available engine.
    #
    # When on-demand lifecycle is enabled, we let the lifecycle manager
    # ensure the resolved engine's WSL2 subprocess is on stage BEFORE
    # the engine_factory's is_available() check runs. This means a cold
    # engine gets loaded transparently here rather than being treated
    # as "unavailable" and falling through to XTTS/Edge.
    #
    # The lifecycle hook is a no-op when the feature flag is off, so
    # the legacy always-on deployment is unaffected.
    try:
        engine = EngineFactory.get_engine_for_request(
            language=profile.language,
            require_cloning=request.require_cloning,
            voice_profile=profile,
            allow_draft_fallback=request.allow_draft_fallback,
        )
        await _lifecycle_ensure(engine)
    except EngineNotAvailableError as exc:
        # Structured detail so the frontend can distinguish "GPU temporarily
        # busy — offer wait/retry/draft prompt" from "permanently broken".
        # When Edge is gated off and broadcast engines are all down, return
        # a typed payload the UI can render as an actionable modal.
        exc_msg = str(exc)
        gpu_down = (
            "broadcast-quality engines unavailable" in exc_msg
            or "allow_draft_fallback" in exc_msg
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "GPU_ENGINES_UNAVAILABLE" if gpu_down else "NO_ENGINE_AVAILABLE",
                "message": exc_msg,
                "broadcast_quality_available": False,
                "draft_available": gpu_down and not request.require_cloning,
                "retry_hint_seconds": 60 if gpu_down else None,
            },
        )

    # 5b. Run the speech director — converts clean broadcast prose into
    # engine-native directed text + tone_preset + speaking_rate. NO-OP
    # when SPEECH_DIRECTION_ENABLED is False (default), preserving the
    # existing path exactly. The director NEVER raises — failures fall
    # through to passthrough so /generate is never broken by direction.
    _apply_speech_direction(request, gen_request, engine, profile)

    # 5c. Determinism + content cache (Task #64-65).
    # Builds a canonical fingerprint of the resolved request, derives a
    # deterministic seed from it, and checks the cache for an identical
    # past generation. Cache HIT → copy bytes to output_path and return
    # them immediately (skip engine entirely). Cache MISS → engine runs
    # with the seed; on success the result is stored to cache.
    cache_fingerprint = _build_request_fingerprint(request, gen_request, engine, profile)
    served_from_cache = False
    if cache_fingerprint is not None:
        from speech_determinism import (  # noqa: PLC0415
            cache_lookup, is_determinism_enabled,
        )
        if is_determinism_enabled():
            gen_request.seed = cache_fingerprint.seed()
        cached = cache_lookup(cache_fingerprint, gen_request.output_format.value)
        if cached is not None:
            from speech_determinism import cache_deliver  # noqa: PLC0415
            if cache_deliver(cached, gen_request.output_path):
                served_from_cache = True
                logger.info(
                    "Cache HIT for fingerprint %s — delivered without engine call",
                    cache_fingerprint.sha256()[:16],
                )

    # 6. Generate audio — acquire semaphore before any blocking engine call.
    # asyncio.to_thread() runs the synchronous engine in a thread pool so the
    # event loop stays responsive for /health and /engines during generation.
    # When served_from_cache=True (cache HIT above), the engine call is
    # skipped and we synthesise a GenerationResult from the cached file.
    async with _generation_semaphore:
        try:
            if served_from_cache:
                # Synthesise result for cache hit — no engine invocation.
                from engine.base_engine import GenerationResult  # noqa: PLC0415
                import soundfile as _sf  # noqa: PLC0415
                try:
                    _info = _sf.info(gen_request.output_path)
                    _dur = float(_info.duration)
                except Exception:  # noqa: BLE001
                    _dur = 0.0
                result = GenerationResult(
                    success=True,
                    audio_path=gen_request.output_path,
                    duration_seconds=_dur,
                    engine_used=engine.get_engine_type(),
                    voice_profile_id=profile.profile_id,
                    language=profile.language,
                    is_draft=getattr(engine, "is_draft", False),
                    error_message="",
                    generation_time_seconds=0.0,
                )
            elif profile.cloning_enabled:
                # Prefer clone_voice() if supported and reference audio is uploaded.
                # Use ProfileManager for correct path resolution regardless of which
                # directory uvicorn was started from (avoids the server/server/ bug).
                ref_path = get_profile_manager().get_reference_audio_path(profile)
                if engine.supports_voice_cloning() and ref_path:
                    result = await asyncio.to_thread(
                        engine.clone_voice, gen_request, str(ref_path)
                    )
                else:
                    result = await asyncio.to_thread(engine.generate, gen_request)
            else:
                result = await asyncio.to_thread(engine.generate, gen_request)
            # Note: we cache the audio AFTER post-processing further down,
            # so the cached file matches exactly what the client receives.
            # Storing the raw engine output here would cause cache hits to
            # drift slightly when re-post-processed.

        except UnsupportedLanguageError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            )
        except Exception as exc:
            logger.error("Generation failed for profile '%s': %s", request.profile_id, exc, exc_info=True)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Generation failed: {exc}",
            )

    # 7. Return generated file
    # Guard first: engine returns success=False + audio_path="" instead of raising.
    # Path("").exists() is True in Python (resolves to CWD), so it bypasses the
    # exists() check below and crashes FileResponse — catch it explicitly here.
    if not result.success or not result.audio_path:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=result.error_message or "Generation failed with no error detail.",
        )

    if not Path(result.audio_path).exists():
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Engine reported success but output file not found: '{result.audio_path}'",
        )

    # 6b. Quality validation + at-most-one retry (Task #66).
    # Skipped for cache hits (the audio already passed validation when
    # it was originally cached). Skipped when the validator is off.
    quality_warning: Optional[str] = None
    if not served_from_cache:
        quality_warning = await _validate_and_maybe_retry(
            result, gen_request, engine, profile, request,
        )

    # Audio polish (normalize + broadcast post-process). SKIPPED entirely
    # for cache hits — the cached file was already polished when it was
    # first stored, so re-applying these stages would slightly drift the
    # bytes and bust the determinism guarantee.
    if not served_from_cache:
        # Normalize output to 44100 Hz 16-bit mono WAV (in-place, non-fatal)
        normalize_output_wav(result.audio_path)

        # Broadcast-grade audio polish (Task #59): high-pass + trim silence +
        # loudness normalize to -16 dBFS + soft limiter. NEVER raises. Skipped
        # silently when POSTPROCESS_ENABLED is False. Applied unconditionally
        # to all engine outputs so the broadcast level is consistent
        # regardless of which engine produced the audio.
        try:
            from audio_postprocessor import postprocess_file  # noqa: PLC0415
            postprocess_file(result.audio_path)
        except Exception as exc:  # noqa: BLE001
            logger.warning("audio_postprocessor skipped: %s", exc)

        # Re-cache after post-processing so the cached bytes are the
        # finished, polished audio the client gets (not the raw engine
        # output). Idempotent — overwrites the empty/partial entry
        # cache_store created earlier (if any).
        if cache_fingerprint is not None and result.success:
            try:
                from speech_determinism import cache_store  # noqa: PLC0415
                cache_store(cache_fingerprint, result.audio_path)
            except Exception:  # noqa: BLE001
                pass

    media_type = "audio/mpeg" if result.audio_path.endswith(".mp3") else "audio/wav"
    filename = Path(result.audio_path).name

    logger.info(
        "Served audio: profile=%s, engine=%s, draft=%s, duration=%.1fs, file=%s",
        request.profile_id, result.engine_used.value,
        result.is_draft, result.duration_seconds, filename,
    )

    return FileResponse(
        path=result.audio_path,
        media_type=media_type,
        filename=filename,
        headers={
            "X-Engine-Used": result.engine_used.value,
            "X-Is-Draft": str(result.is_draft).lower(),
            "X-Duration-Seconds": str(round(result.duration_seconds, 2)),
            "X-Generation-Time": str(round(result.generation_time_seconds, 2)),
            "X-Voice-Profile": result.voice_profile_id,
            "X-Language": result.language.value,
            **({"X-Served-From-Cache": "true"} if served_from_cache else {}),
            **({"X-Quality-Warning": quality_warning} if quality_warning else {}),
        },
    )


@app.post(
    "/clone-voice",
    response_model=CloneVoiceResponse,
    summary="Upload reference audio for voice cloning",
    tags=["Voices"],
)
async def clone_voice(
    request: Request,
    profile_id: str = Form(
        ...,
        description="Target voice profile ID (e.g. 'anchor_male_en').",
    ),
    audio_file: UploadFile = File(
        ...,
        description="Reference audio file — WAV or MP3, 10–60 seconds of clear speech.",
    ),
    generate_sample: bool = Form(
        default=True,
        description=(
            "If True (default), immediately generate a short sample clip "
            "after upload to confirm the pipeline is working."
        ),
    ),
) -> CloneVoiceResponse:
    """Upload and validate a reference audio file for voice cloning.

    Full pipeline:
      1. Validate profile exists
      2. Save upload to a temp file (preserving extension)
      3. Validate audio quality (duration, sample rate, silence, size)
      4. If validation fails: delete temp, return 422 with error details
      5. Back up existing reference audio if present
      6. Process audio (convert to WAV, mono, 22050 Hz, normalise amplitude)
      7. Save processed WAV to server/reference_audio/<profile's filename>
      8. Delete temp file; reload ProfileManager
      9. Optionally generate a sample clip to confirm the upload worked

    Args (multipart/form-data):
        profile_id:      Voice profile ID (determines save filename).
        audio_file:      WAV or MP3 — 10–60 seconds, broadcast-quality speech.
        generate_sample: Whether to immediately generate a sample clip (default True).

    Returns:
        CloneVoiceResponse with saved-path, audio metrics, warnings, sample info.

    HTTP errors:
        404: Voice profile not found.
        422: Audio validation failed (too short, silent, wrong format, etc.).
        500: Unexpected file I/O or processing error.
    """
    import tempfile  # noqa: PLC0415 (stdlib — always available)
    import shutil    # noqa: PLC0415

    # ── Step 1: Validate profile ──────────────────────────────────────────────
    profile = _load_voice_profile(profile_id)

    # ── Content-length pre-check (before reading the body) ───────────────────
    content_length = request.headers.get("content-length")
    if content_length and int(content_length) > 100 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="File too large. Maximum upload size is 100 MB.",
        )

    # ── Step 2: Save upload to temp file (keep original extension) ────────────
    original_filename = audio_file.filename or "upload.wav"
    ext = Path(original_filename).suffix.lower() or ".wav"
    if ext not in (".wav", ".mp3", ".m4a", ".mp4"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "success": False,
                "profile_id": profile_id,
                "error": (
                    f"Unsupported file type '{ext}'. "
                    f"Upload a WAV, MP3, M4A, or MP4 file."
                ),
                "duration_seconds": 0.0,
            },
        )

    manager = get_profile_manager()
    ref_dir = manager.get_reference_audio_dir()
    ref_dir.mkdir(parents=True, exist_ok=True)

    # Write upload to a uniquely-named temp file in the output dir
    tmp_name = f"_tmp_upload_{uuid.uuid4().hex[:8]}{ext}"
    tmp_path = _resolve_output_dir() / tmp_name

    try:
        # Chunked read with hard 100 MB limit — prevents memory exhaustion on
        # malformed uploads that bypass the Content-Length pre-check above.
        _MAX_BYTES = 100 * 1024 * 1024  # 100 MB
        _CHUNK = 64 * 1024              # 64 KB
        total_bytes = 0
        with tmp_path.open("wb") as _fh:
            while True:
                chunk = await audio_file.read(_CHUNK)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > _MAX_BYTES:
                    _fh.close()
                    tmp_path.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail="File too large. Maximum upload size is 100 MB.",
                    )
                _fh.write(chunk)
        logger.debug("Saved upload to temp: %s (%d bytes)", tmp_path, total_bytes)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to save uploaded file to temp location: {exc}",
        )

    final_path = ref_dir / profile.reference_audio_filename
    backup_path: Optional[Path] = None

    try:
        # ── Step 3: Validate audio ────────────────────────────────────────────
        validation = validate_reference_audio(str(tmp_path))
        if not validation.is_valid:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={
                    "success": False,
                    "profile_id": profile_id,
                    "error": validation.error_message,
                    "duration_seconds": validation.duration_seconds,
                },
            )

        # ── Step 4: Back up existing reference audio if present ───────────────
        if final_path.exists():
            ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
            backup_path = final_path.with_name(
                f"{final_path.stem}_backup_{ts}{final_path.suffix}"
            )
            shutil.copy2(str(final_path), str(backup_path))
            logger.info(
                "Backed up existing reference audio: %s → %s",
                final_path.name, backup_path.name,
            )

        # ── Step 5: Process and save to final location ────────────────────────
        process_result = process_reference_audio(str(tmp_path), str(final_path))
        if not process_result.is_valid:
            # Processing failed — restore backup if we made one
            if backup_path and backup_path.exists():
                shutil.copy2(str(backup_path), str(final_path))
                backup_path.unlink(missing_ok=True)
                logger.warning("Restored backup after processing failure")
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={
                    "success": False,
                    "profile_id": profile_id,
                    "error": f"Audio processing failed: {process_result.error_message}",
                    "duration_seconds": process_result.duration_seconds,
                },
            )

        logger.info(
            "Reference audio saved: profile=%s, path=%s, duration=%.1fs, rate=%d Hz",
            profile_id, final_path,
            process_result.duration_seconds, process_result.sample_rate,
        )

        # ── Step 5b: Voice-preserving enhancement (Task #60/#68) ─────────────
        # Conservative pipeline: high-pass 50 Hz + edge silence trim + linear
        # loudness normalize + peak ceiling. NEVER touches the voice band,
        # NEVER applies spectral denoising / compression / EQ / de-essing.
        # The voice fingerprint is preserved precisely; only AC hum, sub-
        # bass rumble, edge silence, and level inconsistency are addressed.
        # The ORIGINAL upload is preserved as <name>_original.wav alongside
        # the enhanced reference so rollback is one file operation away.
        enhancement_summary: List[str] = []
        try:
            from reference_enhancer import (  # noqa: PLC0415
                enhance_file, is_enabled as enhancer_enabled,
            )
            if enhancer_enabled():
                # Preserve original alongside enhanced version
                original_archive = final_path.with_name(
                    f"{final_path.stem}_original{final_path.suffix}"
                )
                if not original_archive.exists():
                    shutil.copy2(str(final_path), str(original_archive))

                enhanced_bytes, report = enhance_file(str(final_path))
                if enhanced_bytes:
                    final_path.write_bytes(enhanced_bytes)
                    enhancement_summary = report.applied
                    logger.info(
                        "Reference enhanced: profile=%s, applied=%s, "
                        "duration %.1fs→%.1fs, RMS %.1f→%.1f dBFS",
                        profile_id,
                        report.applied,
                        report.original_duration_s, report.enhanced_duration_s,
                        report.original_rms_dbfs, report.enhanced_rms_dbfs,
                    )
        except Exception as exc:  # noqa: BLE001
            # NEVER let enhancement break the upload — fall back to the
            # un-enhanced file already written by process_reference_audio.
            logger.warning("Reference enhancement skipped (%s) — using raw upload", exc)

        # Clean up backup on success
        if backup_path and backup_path.exists():
            backup_path.unlink(missing_ok=True)

    finally:
        # ── Step 6: Always delete temp file ──────────────────────────────────
        try:
            tmp_path.unlink(missing_ok=True)
        except Exception:
            pass

    # ── Step 7: Reload ProfileManager (reference_audio_exists now True) ───────
    reload_profiles()

    # ── Step 8: Optionally generate a sample clip ─────────────────────────────
    sample_generated = False
    sample_audio_path: Optional[str] = None
    sample_engine_used: Optional[str] = None

    if generate_sample:
        sample_text = (
            f"This is a sample of the cloned anchor voice "
            f"for {profile.display_name}."
        )
        sample_output = _make_output_path(f"{profile_id}_sample", "wav")
        try:
            # Use require_cloning=False so Edge TTS is available in Phase 1
            # (XTTS v2 model not downloaded yet — Edge TTS confirms upload pipeline).
            #
            # allow_draft_fallback=True is INTENTIONAL here: this is a sample
            # preview of the upload, not a broadcast. Draft quality (Edge TTS)
            # is acceptable as a final fallback so the user always gets *some*
            # audible confirmation that the upload pipeline worked, even when
            # the GPU engines are temporarily down. The /generate route applies
            # the broadcast-quality gate elsewhere.
            engine = EngineFactory.get_engine_for_request(
                language=profile.language,
                require_cloning=False,
                voice_profile=profile,
                allow_draft_fallback=True,
            )
            gen_request = GenerationRequest(
                text=sample_text,
                voice_profile=profile,
                output_path=sample_output,
                output_format=OutputFormat.WAV,
            )
            # Run generate() in a thread pool: this is an async endpoint so there's
            # already an event loop running — engine.generate() calls asyncio.run()
            # internally (Edge TTS), which would fail if called directly here.
            # asyncio.to_thread() runs it in a worker thread where no loop is active.
            import asyncio as _asyncio  # noqa: PLC0415
            result = await _asyncio.to_thread(engine.generate, gen_request)
            sample_generated = True
            sample_audio_path = result.audio_path
            sample_engine_used = result.engine_used.value
            logger.info(
                "Sample generated: engine=%s, path=%s",
                sample_engine_used, sample_audio_path,
            )
        except Exception as exc:
            logger.warning(
                "Sample generation skipped (%s). Upload still succeeded.",
                exc,
            )

    # ── Step 9: Return success ────────────────────────────────────────────────
    msg_parts = [
        f"Reference audio uploaded and validated for '{profile.display_name}'.",
        f"Duration: {process_result.duration_seconds:.1f}s at {process_result.sample_rate} Hz.",
    ]
    if process_result.warnings:
        msg_parts.append(f"Warnings: {'; '.join(process_result.warnings)}")
    msg_parts.append(
        "Sample generated successfully." if sample_generated
        else "Sample generation skipped."
    )

    return CloneVoiceResponse(
        success=True,
        profile_id=profile_id,
        reference_audio_saved=True,
        reference_audio_path=final_path.name,
        duration_seconds=process_result.duration_seconds,
        sample_rate=process_result.sample_rate,
        warnings=process_result.warnings,
        sample_generated=sample_generated,
        sample_audio_path=sample_audio_path,
        sample_engine_used=sample_engine_used,
        enhancement_applied=enhancement_summary,
        message=" ".join(msg_parts),
    )


@app.post(
    "/generate-batch",
    response_model=GenerateBatchResponse,
    summary="Generate multiple audio clips in one request",
    tags=["Generation"],
)
async def generate_batch(request: GenerateBatchRequest) -> GenerateBatchResponse:
    """Generate multiple audio segments sequentially in a single request.

    Each item is processed independently — failures in one item do not
    stop processing of subsequent items. Each failed item is included
    in the results with success=False and error_message populated.

    Args (JSON body):
        items: List of up to 20 GenerateBatchItem objects.
        require_cloning: If True, skip Edge TTS for all items.

    Returns:
        GenerateBatchResponse with per-item results and aggregate statistics.
    """
    start_time = time.monotonic()
    results: List[GenerateResponse] = []
    succeeded = 0
    failed = 0

    # Acquire semaphore once for the entire batch — prevents a multi-item batch
    # from interleaving with a concurrent /generate request mid-batch.
    async with _generation_semaphore:
        for item in request.items:
            try:
                # Load profile (fast — dict lookup)
                profile = _load_voice_profile(item.profile_id)
                fmt = _parse_output_format(item.output_format)
                output_path = _make_output_path(item.profile_id, fmt.value)

                gen_request = GenerationRequest(
                    text=item.text,
                    voice_profile=profile,
                    output_path=output_path,
                    output_format=fmt,
                )

                # Route to engine (fast)
                engine = EngineFactory.get_engine_for_request(
                    language=profile.language,
                    require_cloning=request.require_cloning,
                    voice_profile=profile,
                    allow_draft_fallback=request.allow_draft_fallback,
                )
                # On-demand: bring the resolved engine on stage if it
                # isn't already. No-op when lifecycle is disabled.
                await _lifecycle_ensure(engine)

                # Generate — run blocking engine call in a thread pool
                ref_path = get_profile_manager().get_reference_audio_path(profile)
                if (
                    profile.cloning_enabled
                    and engine.supports_voice_cloning()
                    and ref_path
                ):
                    result = await asyncio.to_thread(
                        engine.clone_voice, gen_request, str(ref_path)
                    )
                else:
                    result = await asyncio.to_thread(engine.generate, gen_request)

                # Normalize output (non-fatal)
                normalize_output_wav(result.audio_path)

                # C-02: gate success on result content, not just absence of exception
                if result.success and result.audio_path:
                    succeeded += 1
                else:
                    failed += 1
                results.append(_result_to_response(result))

            except HTTPException as exc:
                # Re-package HTTP exceptions as failed items (don't abort the batch)
                results.append(
                    GenerateResponse(
                        success=False,
                        audio_path="",
                        duration_seconds=0.0,
                        engine_used="",
                        voice_profile_id=item.profile_id,
                        language="",
                        is_draft=False,
                        error_message=exc.detail,
                        generation_time_seconds=0.0,
                    )
                )
                failed += 1
            except Exception as exc:
                logger.error(
                    "Batch item failed (profile=%s): %s", item.profile_id, exc, exc_info=True
                )
                results.append(
                    GenerateResponse(
                        success=False,
                        audio_path="",
                        duration_seconds=0.0,
                        engine_used="",
                        voice_profile_id=item.profile_id,
                        language="",
                        is_draft=False,
                        error_message=str(exc),
                        generation_time_seconds=0.0,
                    )
                )
                failed += 1

    total_time = time.monotonic() - start_time
    logger.info(
        "Batch complete: %d/%d succeeded in %.2fs",
        succeeded, len(request.items), total_time,
    )

    return GenerateBatchResponse(
        results=results,
        total_items=len(request.items),
        succeeded=succeeded,
        failed=failed,
        total_time_seconds=round(total_time, 2),
    )


# ── Dev runner ─────────────────────────────────────────────────────────────────
# Run directly for development: python main.py
# For production: uvicorn main:app --host 0.0.0.0 --port 8000
if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
