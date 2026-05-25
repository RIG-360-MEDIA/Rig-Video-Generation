"""
config.py
News Srshti — Centralized Configuration

THE SINGLE FILE where the engine stack is configured.
Change one environment variable here → entire engine behaviour changes.
Nothing in the engine logic reads os.environ directly — only this file does.

Loading order:
  1. If server/.env exists, load it (via python-dotenv)
  2. Read os.environ for each setting
  3. Fall back to hardcoded defaults

No .env file needed for Phase 1 development — defaults are Phase 1 safe.
"""

from __future__ import annotations

import os
import warnings
from dataclasses import dataclass, field
from pathlib import Path
from typing import List

# ── Load .env file (if present) ───────────────────────────────────────────────
# Must happen before any os.environ.get() calls below
try:
    from dotenv import load_dotenv as _load_dotenv
    _env_path = Path(__file__).parent / ".env"
    if _env_path.exists():
        _load_dotenv(dotenv_path=_env_path)
except ImportError:
    pass  # python-dotenv not installed — env vars still work via os.environ


# ── Private helpers ───────────────────────────────────────────────────────────

def _str(key: str, default: str) -> str:
    return os.environ.get(key, default)


def _int(key: str, default: int) -> int:
    try:
        return int(os.environ.get(key, str(default)))
    except (ValueError, TypeError):
        return default


def _bool(key: str, default: bool) -> bool:
    val = os.environ.get(key, str(default)).strip().lower()
    return val in ("1", "true", "yes", "on")


def _list(key: str, default: list) -> list:
    """Parse a comma-separated env var into a list of stripped strings."""
    val = os.environ.get(key)
    if val:
        return [v.strip() for v in val.split(",") if v.strip()]
    return default


# Set of (old_name, new_name) pairs already warned about, so a hot-reload
# call site like get_phase() doesn't spam the log on every request.
_deprecated_env_names_logged: set = set()


def _env_with_fallback(new_name: str, old_name: str, default: str) -> str:
    """Read an env var during a rename transition.

    Prefers ``new_name``. Falls back to ``old_name`` if ``new_name`` is unset,
    emitting a one-time DeprecationWarning telling the operator to rename it.
    Returns ``default`` if neither is set.

    Used during the 2026-05-25 VoiceForge → News Srshti env-var rebrand.
    This helper (and the old-name fallback) is removed in Phase 8 of the
    rebrand, after TRIJYA-7's deployed .env is fully migrated. Until then,
    both names work and the operator gets a clear signal that the old name
    is on its way out.

    See ``docs/CLAUDE.md`` SESSION LOG, Phase 2 entry, for the full
    migration plan.
    """
    new_val = os.environ.get(new_name)
    old_val = os.environ.get(old_name)

    if new_val is not None:
        if old_val is not None and old_name not in _deprecated_env_names_logged:
            _deprecated_env_names_logged.add(old_name)
            warnings.warn(
                f"Both {new_name} and {old_name} are set; preferring "
                f"{new_name}. Remove {old_name} from your .env to silence "
                "this warning.",
                DeprecationWarning,
                stacklevel=2,
            )
        return new_val

    if old_val is not None:
        if old_name not in _deprecated_env_names_logged:
            _deprecated_env_names_logged.add(old_name)
            warnings.warn(
                f"{old_name} is deprecated; rename to {new_name} in your "
                ".env. Backward compatibility will be removed in a later "
                "rebrand phase.",
                DeprecationWarning,
                stacklevel=2,
            )
        return old_val

    return default


# ── Settings Dataclass ────────────────────────────────────────────────────────

@dataclass
class Settings:
    """All News Srshti configuration in one place.

    Every field reads from an environment variable with a safe default.
    To change engine behaviour: set the env var (or update .env).
    To add a new setting: add a field here — nowhere else.

    NEVER import os.environ in engine files — call get_settings() instead.
    """

    # ── CORS ──────────────────────────────────────────────────────────────────
    # Comma-separated list of allowed frontend origins.
    # Default: localhost:3000 + 127.0.0.1:3000 for local dev.
    # Override via CORS_ORIGINS env var in production.
    CORS_ORIGINS: List[str] = field(
        default_factory=lambda: _list(
            "CORS_ORIGINS",
            ["http://localhost:3000", "http://127.0.0.1:3000"],
        )
    )

    # ── Feature Flags ─────────────────────────────────────────────────────────
    # FISH_S2PRO_ENABLED: when False, engine_factory skips the Fish S2 Pro V2
    # TCP connection attempt (avoids 2s stall on every reference-audio request
    # when port 8093 is not running).
    FISH_S2PRO_ENABLED: bool = field(
        default_factory=lambda: _bool("FISH_S2PRO_ENABLED", False)
    )

    # ── Determinism + cache (Task #64-65) ─────────────────────────────────────
    # SPEECH_DETERMINISM_ENABLED makes regenerations of unchanged input
    # produce identical audio (hashed seed propagated to each engine's
    # sampling). OUTPUT_CACHE_ENABLED means subsequent identical
    # requests return the cached file instantly without re-invoking the
    # engine. Together these give the user the contract: "same script,
    # same voice, same style → same speech, every time."
    SPEECH_DETERMINISM_ENABLED: bool = field(
        default_factory=lambda: _bool("SPEECH_DETERMINISM_ENABLED", True)
    )
    OUTPUT_CACHE_ENABLED: bool = field(
        default_factory=lambda: _bool("OUTPUT_CACHE_ENABLED", True)
    )
    OUTPUT_CACHE_DIR: str = field(
        default_factory=lambda: _str("OUTPUT_CACHE_DIR", "")  # empty = default location
    )
    # Cache eviction window — files older than this get deleted by the
    # hourly cleanup task. 7 days is generous for a personal studio
    # while keeping disk usage bounded.
    OUTPUT_CACHE_TTL_SECONDS: int = field(
        default_factory=lambda: _int("OUTPUT_CACHE_TTL_SECONDS", 7 * 24 * 3600)
    )

    # ── Quality validator (Task #66) ──────────────────────────────────────────
    # Validates the audio engine output before delivery and auto-retries
    # ONCE with a different seed if a real problem is detected.
    QUALITY_VALIDATOR_ENABLED: bool = field(
        default_factory=lambda: _bool("QUALITY_VALIDATOR_ENABLED", True)
    )
    # The max mid-script silence gap that's acceptable (longer = TTS
    # glitch). 1.5s catches obvious failures without false-positives
    # on legitimate dramatic pauses our director adds.
    QUALITY_MAX_SILENCE_GAP_SECONDS: float = field(
        default_factory=lambda: float(os.environ.get("QUALITY_MAX_SILENCE_GAP_SECONDS", "1.5"))
    )
    # Acceptable duration variance: ±25% of expected (word count ÷ WPM).
    QUALITY_DURATION_TOLERANCE: float = field(
        default_factory=lambda: float(os.environ.get("QUALITY_DURATION_TOLERANCE", "0.25"))
    )

    # ── Reference audio enhancement (Task #60/#68) ────────────────────────────
    # When True, every reference WAV uploaded via /clone-voice is run
    # through reference_enhancer.py BEFORE being saved. The pipeline is
    # CONSERVATIVE BY DESIGN — high-pass 50 Hz, edge silence trim,
    # linear loudness normalize to -18 dBFS, peak ceiling — and does
    # NOT apply spectral denoising, de-essing, compression, or EQ. The
    # voice fingerprint (breath, fry, sibilance, formants) is preserved
    # precisely. See reference_enhancer.py for the explicit blocklist.
    #
    # The ORIGINAL upload is always preserved alongside the enhanced
    # version as <profile>_reference_original.wav so rollback per
    # voice is one file operation away.
    REFERENCE_AUTO_ENHANCE: bool = field(
        default_factory=lambda: _bool("REFERENCE_AUTO_ENHANCE", True)
    )

    # ── Audio Post-processing (Task #59) ──────────────────────────────────────
    # Broadcast-grade polish applied to EVERY engine's output before delivery
    # to the client. Default ON because broadcast-level audio is what every
    # downstream consumer expects; turning it off is a debugging convenience,
    # not a deployment choice. Each stage is individually tunable so a
    # different mastering target (podcast -16, streaming -14, etc.) is one
    # env var away.
    POSTPROCESS_ENABLED: bool = field(
        default_factory=lambda: _bool("POSTPROCESS_ENABLED", True)
    )
    POSTPROCESS_HIGHPASS_HZ: float = field(
        default_factory=lambda: float(os.environ.get("POSTPROCESS_HIGHPASS_HZ", "60"))
    )
    POSTPROCESS_TRIM_SILENCE: bool = field(
        default_factory=lambda: _bool("POSTPROCESS_TRIM_SILENCE", True)
    )
    POSTPROCESS_TARGET_DBFS: float = field(
        default_factory=lambda: float(os.environ.get("POSTPROCESS_TARGET_DBFS", "-16.0"))
    )
    POSTPROCESS_LIMITER_DBFS: float = field(
        default_factory=lambda: float(os.environ.get("POSTPROCESS_LIMITER_DBFS", "-1.0"))
    )

    # SPEECH_DIRECTION_ENABLED: when True, /generate runs the script through
    # the speech_director module before calling the engine, which populates
    # tone_preset / manual_tags / speaking_rate with the engine-best values
    # for the requested style. When False (default), the existing direct
    # path is used unchanged. Flip to True after live verification of
    # at least Fish + Voxtral + XTTS on the target host.
    SPEECH_DIRECTION_ENABLED: bool = field(
        default_factory=lambda: _bool("SPEECH_DIRECTION_ENABLED", False)
    )

    # ON_DEMAND_LIFECYCLE_ENABLED: when True, the engine lifecycle manager
    # takes over engine load/unload management — only one engine resident at
    # a time, loaded on demand, evicted after idle. When False (default),
    # the legacy always-on scheduled-task model is used unchanged. Kept
    # OFF by default so the lifecycle code can ship to TRIJYA-7 without
    # changing observable behavior until it has been live-verified.
    ON_DEMAND_LIFECYCLE_ENABLED: bool = field(
        default_factory=lambda: _bool("ON_DEMAND_LIFECYCLE_ENABLED", False)
    )

    # Idle eviction window (seconds) — engine is unloaded after this many
    # seconds of no /generate traffic. 300 s (5 min) is a reasonable studio
    # default: tight enough to free the GPU between broadcasts, loose
    # enough to avoid cold-starts during iterative voice work.
    LIFECYCLE_IDLE_SECONDS: int = field(
        default_factory=lambda: _int("LIFECYCLE_IDLE_SECONDS", 300)
    )

    # Minimum free VRAM (MB) required to attempt a load of Fish S2 Pro V2.
    # Fish weights are ~4 GB but KV cache grows to ~14 GB on a 3-min
    # script — 14000 MB leaves comfortable headroom on a 24 GB card.
    LIFECYCLE_FISH_MIN_FREE_MB: int = field(
        default_factory=lambda: _int("LIFECYCLE_FISH_MIN_FREE_MB", 14000)
    )

    # Minimum free VRAM (MB) for Voxtral. 12 GB is its empirically-verified
    # hard floor (0.4 / 0.45 utilisation both crash during init).
    LIFECYCLE_VOXTRAL_MIN_FREE_MB: int = field(
        default_factory=lambda: _int("LIFECYCLE_VOXTRAL_MIN_FREE_MB", 12000)
    )

    # Minimum free VRAM (MB) for XTTS v2 fallback (~4 GB resident, ~5 GB
    # peak). The smallest broadcast-quality option — used when GPU is
    # crowded.
    LIFECYCLE_XTTS_MIN_FREE_MB: int = field(
        default_factory=lambda: _int("LIFECYCLE_XTTS_MIN_FREE_MB", 5000)
    )

    # ── Audio Validation Thresholds (for /clone-voice uploads) ────────────────
    # Every threshold is overridable per-deployment so a host with stricter
    # broadcast standards (say, 30-second min reference audio) can tighten
    # the bar without code changes. Default values match the original
    # AudioValidator class constants exactly so existing deployments are
    # unaffected.
    AUDIO_MIN_DURATION_SECONDS: float = field(
        default_factory=lambda: float(os.environ.get("AUDIO_MIN_DURATION_SECONDS", "10.0"))
    )
    AUDIO_MAX_DURATION_SECONDS: float = field(
        default_factory=lambda: float(os.environ.get("AUDIO_MAX_DURATION_SECONDS", "60.0"))
    )
    AUDIO_MIN_FILE_SIZE_BYTES: int = field(
        default_factory=lambda: _int("AUDIO_MIN_FILE_SIZE_BYTES", 50_000)        # 50 KB
    )
    AUDIO_MAX_FILE_SIZE_BYTES: int = field(
        default_factory=lambda: _int("AUDIO_MAX_FILE_SIZE_BYTES", 50_000_000)    # 50 MB
    )
    AUDIO_TARGET_SAMPLE_RATE: int = field(
        default_factory=lambda: _int("AUDIO_TARGET_SAMPLE_RATE", 22050)   # XTTS native
    )
    AUDIO_MIN_SAMPLE_RATE: int = field(
        default_factory=lambda: _int("AUDIO_MIN_SAMPLE_RATE", 16000)
    )
    AUDIO_SILENCE_RMS_THRESHOLD: float = field(
        default_factory=lambda: float(os.environ.get("AUDIO_SILENCE_RMS_THRESHOLD", "0.01"))
    )

    # ── Engine Selection ──────────────────────────────────────────────────────
    # Primary engines per language. These are the Phase 2 targets.
    # In Phase 1, get_primary_engine_for_language() overrides these with xtts_v2.
    ENGINE_ENGLISH_PRIMARY: str = field(
        default_factory=lambda: _str("ENGINE_ENGLISH_PRIMARY", "fish_s2_pro")
    )
    ENGINE_HINDI_PRIMARY: str = field(
        default_factory=lambda: _str("ENGINE_HINDI_PRIMARY", "voxtral_tts")
    )
    ENGINE_HINGLISH_PRIMARY: str = field(
        default_factory=lambda: _str("ENGINE_HINGLISH_PRIMARY", "voxtral_tts")
    )

    # Fallback and emergency engines (same for all languages)
    ENGINE_FALLBACK: str = field(
        default_factory=lambda: _str("ENGINE_FALLBACK", "xtts_v2")
    )
    ENGINE_EMERGENCY: str = field(
        default_factory=lambda: _str("ENGINE_EMERGENCY", "edge_tts")
    )

    # ── WSL2 + Subprocess Lifecycle Settings ─────────────────────────────────
    # Every value here is overridable via env var so the lifecycle layer can
    # drive a different WSL distro, a different Linux user, or different
    # scheduled-task names without code changes. This is the flexibility
    # backbone for Task #47 — none of these strings should ever be hardcoded
    # inside ``engine_subprocess.py``.

    # WSL distribution name passed to ``wsl -d <name>``. Default "Ubuntu"
    # matches TRIJYA-7's current setup; change to "Ubuntu-22.04" or
    # "WSLDistro2" to deploy News Srshti against a different distro.
    WSL_DISTRO: str = field(
        default_factory=lambda: _str("WSL_DISTRO", "Ubuntu")
    )

    # WSL Linux username passed to ``wsl -u <name>``. Must be the user that
    # owns the Python venv and the engine start scripts inside WSL.
    WSL_USER: str = field(
        default_factory=lambda: _str("WSL_USER", "admi")
    )

    # Path to the Fish S2 Pro V2 start script INSIDE WSL (relative to the
    # WSL_USER's home dir or absolute). The engine_subprocess controller
    # invokes this via ``bash -lc 'nohup <path> >log 2>err &'`` when
    # Fish v2 needs to be brought on stage on demand.
    FISH_S2PRO_START_SCRIPT: str = field(
        default_factory=lambda: _str(
            "FISH_S2PRO_START_SCRIPT", "~/start_s2pro_bg.sh"
        )
    )

    # Windows Scheduled Task names. Each is a distinct env var so a
    # deployment can rename or replace any single task without editing
    # the controller. None of these names appear literally in code paths
    # — they all flow through these settings.
    # Defaults updated 2026-05-25 to match TRIJYA-7's renamed scheduled
    # tasks (News Srshti* → NewsSrshti*, see docs/CLAUDE.md SESSION LOG).
    # Each can still be overridden by an env var of the same name.
    TASK_NAME_BACKEND: str = field(
        default_factory=lambda: _str("TASK_NAME_BACKEND", "NewsSrshtiBackend")
    )
    TASK_NAME_VOXTRAL: str = field(
        default_factory=lambda: _str("TASK_NAME_VOXTRAL", "NewsSrshtiVoxtral")
    )
    TASK_NAME_FISH_V1: str = field(
        # Fish 1.5, retired. Keep the env var present so deployments can
        # disable / rename it without code changes.
        default_factory=lambda: _str("TASK_NAME_FISH_V1", "NewsSrshtiFish")
    )
    TASK_NAME_FISH_V2: str = field(
        # Optional — most deployments start Fish v2 via the start script
        # rather than a scheduled task. Set this only if a task exists.
        default_factory=lambda: _str("TASK_NAME_FISH_V2", "NewsSrshtiFishV2")
    )

    # ── Phase Control ─────────────────────────────────────────────────────────
    # "1" = Phase 1 only (XTTS v2 + Edge TTS, runs on Windows natively)
    # "2" = Phase 2 (Voxtral + Fish S2 Pro via WSL2 on TRIJYA-7)
    # get_phase() reads the env var directly from os.environ so it reflects
    # changes immediately without needing to reload the singleton.
    #
    # Env var name during the 2026-05-25 rename transition: prefers
    # NEWSRSHTI_PHASE, falls back to the legacy VOICEFORGE_PHASE with a
    # DeprecationWarning. The Python attribute name stays VOICEFORGE_PHASE
    # for now and is renamed to NEWSRSHTI_PHASE in Phase 4 of the rebrand.
    VOICEFORGE_PHASE: str = field(
        default_factory=lambda: _env_with_fallback(
            "NEWSRSHTI_PHASE", "VOICEFORGE_PHASE", "1"
        )
    )

    # ── Server Paths ──────────────────────────────────────────────────────────
    VOICE_PROFILES_DIR: str = field(
        default_factory=lambda: _str("VOICE_PROFILES_DIR", "server/voice_profiles")
    )
    REFERENCE_AUDIO_DIR: str = field(
        default_factory=lambda: _str("REFERENCE_AUDIO_DIR", "server/reference_audio")
    )
    OUTPUT_DIR: str = field(
        default_factory=lambda: _str("OUTPUT_DIR", "server/output")
    )

    # ── XTTS v2 Settings ──────────────────────────────────────────────────────
    XTTS_MODEL_NAME: str = field(
        default_factory=lambda: _str(
            "XTTS_MODEL_NAME",
            "tts_models/multilingual/multi-dataset/xtts_v2",
        )
    )
    XTTS_USE_GPU: bool = field(
        default_factory=lambda: _bool("XTTS_USE_GPU", True)
    )

    # ── Voxtral TTS Settings (Phase 2) ───────────────────────────────────────
    # vLLM-Omni runs inside WSL2 on TRIJYA-7.
    # WSL2 exposes its port to Windows on localhost — no Tailscale IP needed.
    VOXTRAL_HOST: str = field(
        default_factory=lambda: _str("VOXTRAL_HOST", "localhost")
    )
    VOXTRAL_PORT: int = field(
        default_factory=lambda: _int("VOXTRAL_PORT", 8091)
    )
    VOXTRAL_MODEL: str = field(
        default_factory=lambda: _str(
            "VOXTRAL_MODEL", "mistralai/Voxtral-4B-TTS-2603"
        )
    )
    VOXTRAL_TIMEOUT: int = field(
        default_factory=lambda: _int("VOXTRAL_TIMEOUT", 120)
    )

    # ── Fish S2 Pro V2 Settings (Phase 2, S2-Pro model, port 8093) ───────────
    # Fish S2 Pro V2 is the active engine. Fish 1.5 (port 8092) has been retired.
    # Start: bash ~/start_s2pro_bg.sh (inside WSL2 on TRIJYA-7)
    FISH_S2PRO_HOST: str = field(
        default_factory=lambda: _str("FISH_S2PRO_HOST", "localhost")
    )
    FISH_S2PRO_PORT: int = field(
        default_factory=lambda: _int("FISH_S2PRO_PORT", 8093)
    )
    FISH_S2PRO_TIMEOUT: int = field(
        default_factory=lambda: _int("FISH_S2PRO_TIMEOUT", 120)
    )

    # ── Audio Output ──────────────────────────────────────────────────────────
    DEFAULT_OUTPUT_FORMAT: str = field(
        default_factory=lambda: _str("DEFAULT_OUTPUT_FORMAT", "wav")
    )
    DEFAULT_SAMPLE_RATE: int = field(
        default_factory=lambda: _int("DEFAULT_SAMPLE_RATE", 24000)
    )

    # ── Edge TTS Voice Names ──────────────────────────────────────────────────
    # Microsoft Neural voices used as emergency fallback.
    # Full list: https://learn.microsoft.com/azure/cognitive-services/speech/language-support
    EDGE_TTS_VOICE_EN_MALE: str = field(
        default_factory=lambda: _str("EDGE_TTS_VOICE_EN_MALE", "en-US-GuyNeural")
    )
    EDGE_TTS_VOICE_EN_FEMALE: str = field(
        default_factory=lambda: _str("EDGE_TTS_VOICE_EN_FEMALE", "en-US-JennyNeural")
    )
    EDGE_TTS_VOICE_HI_MALE: str = field(
        default_factory=lambda: _str("EDGE_TTS_VOICE_HI_MALE", "hi-IN-MadhurNeural")
    )
    EDGE_TTS_VOICE_HI_FEMALE: str = field(
        default_factory=lambda: _str("EDGE_TTS_VOICE_HI_FEMALE", "hi-IN-SwaraNeural")
    )


# ── Singleton ──────────────────────────────────────────────────────────────────

_settings: "Settings | None" = None


def get_settings() -> Settings:
    """Return the singleton Settings instance.

    Created on first call. Reads environment variables at creation time.
    Call clear_settings_cache() in tests when you need to change env vars
    and have the new values picked up.

    Returns:
        The singleton Settings instance.
    """
    global _settings
    if _settings is None:
        _settings = Settings()
    return _settings


def clear_settings_cache() -> None:
    """Reset the Settings singleton. Used in tests only.

    After calling this, the next get_settings() call will re-read all
    environment variables and create a fresh Settings instance.
    """
    global _settings
    _settings = None


# ── Public helper functions ────────────────────────────────────────────────────

def get_phase() -> int:
    """Return the current active phase as an integer (1 or 2).

    IMPORTANT: Reads the phase env var directly from os.environ on every
    call (does NOT use the Settings singleton). This ensures that setting
    os.environ['NEWSRSHTI_PHASE'] = '1' (or the legacy VOICEFORGE_PHASE) in
    tests is reflected immediately without needing to call
    clear_settings_cache().

    Env var precedence (2026-05-25 rename transition):
      NEWSRSHTI_PHASE (new, preferred) → VOICEFORGE_PHASE (legacy, deprecated)
      → default of "1". A one-time DeprecationWarning fires if the legacy
      name is used. See _env_with_fallback() above for the full helper.

    Returns:
        1 for Phase 1 (XTTS v2 + Edge TTS, Windows native)
        2 for Phase 2 (all 4 engines, Voxtral + Fish via WSL2)
        1 as safe default for any invalid/missing value
    """
    try:
        return int(_env_with_fallback("NEWSRSHTI_PHASE", "VOICEFORGE_PHASE", "1"))
    except (ValueError, TypeError):
        return 1


def get_primary_engine_for_language(language: str) -> str:
    """Return the configured primary engine name for the given language.

    Respects VOICEFORGE_PHASE:
      Phase 1 → always returns 'xtts_v2' (Phase 2 engines not available)
      Phase 2 → returns the configured ENGINE_*_PRIMARY for the language

    Args:
        language: Language string value — "en", "hi", "hinglish",
                  or Language enum value (coerced to str automatically).

    Returns:
        Engine name string matching an EngineType enum value
        (e.g. "xtts_v2", "fish_s2_pro", "voxtral_tts").
    """
    if get_phase() == 1:
        return "xtts_v2"

    s = get_settings()
    lang = str(language).lower().strip()

    if lang in ("en", "english"):
        return s.ENGINE_ENGLISH_PRIMARY
    elif lang in ("hi", "hindi"):
        return s.ENGINE_HINDI_PRIMARY
    elif lang in ("hinglish",):
        return s.ENGINE_HINGLISH_PRIMARY
    else:
        # Unknown language — fall back to xtts_v2 (most multilingual Phase 1 engine)
        return s.ENGINE_FALLBACK
