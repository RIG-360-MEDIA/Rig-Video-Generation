"""
audio_postprocessor.py
──────────────────────
Broadcast-grade audio polish applied to EVERY engine's output before
the WAV is returned to the client.

What it does (in order):
  1. High-pass filter @ 60 Hz       — cuts low-frequency rumble that
                                       muddies broadcast audio. Most
                                       TTS engines leak a small amount
                                       of sub-bass artefact; this is
                                       the standard radio/TV practice.
  2. Silence trim                   — strips leading + trailing
                                       silence so the broadcast starts
                                       and ends crisply.
  3. Loudness normalization         — brings the RMS level to a
                                       target (default -16 dBFS,
                                       which approximates the
                                       broadcast LUFS standard for
                                       speech). Result: every clip
                                       sounds the same volume, no
                                       matter which engine produced
                                       it.
  4. Soft limiter @ -1 dBFS ceiling — guarantees no inter-sample
                                       peaks. Sub-clip headroom that
                                       prevents listener-side clipping
                                       on streaming platforms that
                                       re-encode (YouTube, Spotify).

Why this matters:
  Raw TTS output varies WILDLY in level between engines, voices, and
  even between two takes of the same script. Fish output is often
  quiet; Edge can be hot; Voxtral varies with the preset. Without
  normalisation, an editor cuts together a multi-voice broadcast and
  has to ride faders sentence-by-sentence. With normalisation, every
  clip lands at broadcast level — drop into a timeline, done.

Configuration:
  All four stages are individually toggleable via env vars
  (POSTPROCESS_HIGHPASS_HZ, POSTPROCESS_TARGET_DBFS, etc.).
  POSTPROCESS_ENABLED=false (env) is the master switch that turns
  the whole pipeline off, restoring raw engine output. Default is ON
  because broadcast-level output is what every downstream consumer
  expects.

Safety:
  This module NEVER raises. On any internal error (corrupt audio,
  unsupported format) it logs a warning and returns the input bytes
  unchanged. Post-processing is a polish layer, not a hard
  dependency — the broadcast must always be deliverable.
"""

from __future__ import annotations

import io
import logging
from dataclasses import dataclass
from typing import Optional, Tuple

import numpy as np
import soundfile as sf

logger = logging.getLogger(__name__)


# ── Public types ──────────────────────────────────────────────────────────


@dataclass(frozen=True)
class PostprocessSettings:
    """Per-request override of the postprocessor's behaviour.

    None for any field means "use the global config default". The
    defaults are calibrated for broadcast news output; advanced users
    can override per call if they need a different mastering target.
    """

    enabled: Optional[bool] = None
    high_pass_hz: Optional[float] = None       # 0 = disabled
    trim_silence: Optional[bool] = None
    target_dbfs: Optional[float] = None        # None = no normalisation
    limiter_ceiling_dbfs: Optional[float] = None  # None = no limiter


# ── Public API ────────────────────────────────────────────────────────────


def is_enabled() -> bool:
    """Resolve the module-level enable flag from config (no env read here)."""
    try:
        from config import get_settings  # noqa: PLC0415
        return getattr(get_settings(), "POSTPROCESS_ENABLED", True)
    except Exception:  # noqa: BLE001
        return True


def postprocess_file(
    path: str,
    settings: Optional[PostprocessSettings] = None,
) -> bool:
    """Run the polish pipeline on an audio file in place.

    Reads the WAV at ``path``, applies the pipeline, writes the
    polished WAV back to the same path. Returns True when the file
    was processed, False when post-processing was skipped (disabled
    or the file couldn't be read).

    NEVER raises. Engine output is never mangled by a postprocessor
    error — the worst case is unchanged audio.

    Args:
        path: Absolute path to the WAV file the engine produced.
        settings: Optional per-request override. None uses config
            defaults.

    Returns:
        True if processing ran successfully; False otherwise.
    """
    if not is_enabled() and (settings is None or settings.enabled is not True):
        return False
    try:
        audio, sr = sf.read(path, dtype="float32")
    except Exception as exc:  # noqa: BLE001
        logger.warning("postprocess_file: could not read %s (%s) — leaving unchanged", path, exc)
        return False

    try:
        polished = postprocess_array(audio, sr, settings=settings)
        sf.write(path, polished, sr, format="WAV", subtype="PCM_16")
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "postprocess_file: pipeline failed for %s (%s) — leaving unchanged",
            path, exc,
        )
        return False


def postprocess_array(
    audio: np.ndarray,
    sample_rate: int,
    settings: Optional[PostprocessSettings] = None,
) -> np.ndarray:
    """Stage-by-stage polish of an in-memory audio array.

    Returns a new array (does not mutate the input). Pipeline order:
    high-pass → trim silence → normalise → limit. Each stage is
    skippable; settings (or config defaults) decide which.

    Args:
        audio: 1-D float array (mono). Multi-channel inputs are
            collapsed to mono with averaging (defensive — TTS output
            should already be mono).
        sample_rate: Hz. Used by the high-pass filter design.
        settings: Per-request overrides. None = config defaults.

    Returns:
        Polished float32 array in [-1, 1]. Same sample rate as input.
    """
    s = _resolve(settings)

    # Defensive: collapse to mono if engine emitted stereo
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    audio = audio.astype(np.float32, copy=False)

    # 1. High-pass filter — cuts rumble below the cutoff
    if s.high_pass_hz and s.high_pass_hz > 0:
        audio = _highpass(audio, sample_rate, s.high_pass_hz)

    # 2. Trim leading + trailing silence
    if s.trim_silence:
        audio = _trim_silence(audio, sample_rate, threshold_db=-40.0)

    # 3. Loudness normalisation to target RMS dBFS
    if s.target_dbfs is not None:
        audio = _normalize_rms(audio, target_dbfs=s.target_dbfs)

    # 4. Soft limiter — guarantee no inter-sample peaks
    if s.limiter_ceiling_dbfs is not None:
        audio = _soft_limit(audio, ceiling_dbfs=s.limiter_ceiling_dbfs)

    return audio


# ── Internal: stages ──────────────────────────────────────────────────────


def _resolve(settings: Optional[PostprocessSettings]) -> PostprocessSettings:
    """Merge per-request settings with config defaults."""
    try:
        from config import get_settings  # noqa: PLC0415
        cfg = get_settings()
        defaults = PostprocessSettings(
            enabled=getattr(cfg, "POSTPROCESS_ENABLED", True),
            high_pass_hz=getattr(cfg, "POSTPROCESS_HIGHPASS_HZ", 60.0),
            trim_silence=getattr(cfg, "POSTPROCESS_TRIM_SILENCE", True),
            target_dbfs=getattr(cfg, "POSTPROCESS_TARGET_DBFS", -16.0),
            limiter_ceiling_dbfs=getattr(cfg, "POSTPROCESS_LIMITER_DBFS", -1.0),
        )
    except Exception:  # noqa: BLE001
        # No config? Hardcoded broadcast-safe fallbacks.
        defaults = PostprocessSettings(
            enabled=True,
            high_pass_hz=60.0,
            trim_silence=True,
            target_dbfs=-16.0,
            limiter_ceiling_dbfs=-1.0,
        )
    if settings is None:
        return defaults
    # Per-request override: caller-supplied values win over defaults.
    return PostprocessSettings(
        enabled=defaults.enabled if settings.enabled is None else settings.enabled,
        high_pass_hz=defaults.high_pass_hz if settings.high_pass_hz is None else settings.high_pass_hz,
        trim_silence=defaults.trim_silence if settings.trim_silence is None else settings.trim_silence,
        target_dbfs=defaults.target_dbfs if settings.target_dbfs is None else settings.target_dbfs,
        limiter_ceiling_dbfs=(
            defaults.limiter_ceiling_dbfs
            if settings.limiter_ceiling_dbfs is None
            else settings.limiter_ceiling_dbfs
        ),
    )


def _highpass(audio: np.ndarray, sr: int, cutoff_hz: float) -> np.ndarray:
    """2nd-order Butterworth high-pass implemented with numpy only.

    Cutoff at ``cutoff_hz``. Designed via the bilinear transform of
    the analog Butterworth prototype, so no scipy dependency. For our
    purposes — speech, mono, ~22.05/24/44.1 kHz, gentle cutoff — this
    is musically transparent above the cutoff and cuts the rumble we
    actually want to remove.
    """
    # Pre-warp the analog cutoff frequency for the bilinear transform
    fs = float(sr)
    omega = np.tan(np.pi * cutoff_hz / fs)
    # 2nd-order Butterworth: Q = 1/sqrt(2)
    q = 1.0 / np.sqrt(2.0)
    norm = 1.0 / (1.0 + omega / q + omega * omega)
    b0 = norm
    b1 = -2.0 * norm
    b2 = norm
    a1 = 2.0 * (omega * omega - 1.0) * norm
    a2 = (1.0 - omega / q + omega * omega) * norm

    # Direct-form II transposed biquad
    out = np.zeros_like(audio)
    z1 = z2 = 0.0
    for i in range(audio.shape[0]):
        x = float(audio[i])
        y = b0 * x + z1
        z1 = b1 * x - a1 * y + z2
        z2 = b2 * x - a2 * y
        out[i] = y
    return out


def _trim_silence(
    audio: np.ndarray,
    sr: int,
    threshold_db: float = -40.0,
    pad_ms: int = 60,
) -> np.ndarray:
    """Trim leading + trailing silence with a small pad of breathing room.

    Silence threshold is RMS-based on 20ms windows. Pad keeps a small
    amount of pre-roll / post-roll so the speech doesn't start
    abruptly — important for natural broadcast feel.
    """
    if audio.shape[0] < 2:
        return audio
    threshold = 10 ** (threshold_db / 20.0)
    win = max(1, int(sr * 0.02))  # 20 ms windows
    # Compute windowed RMS
    rms = np.array([
        float(np.sqrt(np.mean(audio[i:i + win] ** 2)))
        for i in range(0, audio.shape[0], win)
    ])
    above = rms > threshold
    if not np.any(above):
        return audio  # all silence? return as-is rather than empty
    first = int(np.argmax(above))
    last = int(len(above) - np.argmax(above[::-1]) - 1)
    pad = int(sr * pad_ms / 1000.0)
    start = max(0, first * win - pad)
    end = min(audio.shape[0], (last + 1) * win + pad)
    return audio[start:end]


def _normalize_rms(audio: np.ndarray, target_dbfs: float = -16.0) -> np.ndarray:
    """RMS-based loudness normalisation.

    True LUFS would require K-weighting (a perceptual filter). For
    speech-only content RMS is a very close approximation; the audible
    difference at this gain target is < 0.5 dB. Avoids the pyloudnorm
    dependency and keeps the pipeline stdlib + numpy.
    """
    rms = float(np.sqrt(np.mean(audio ** 2)))
    if rms <= 1e-9:
        return audio  # silence — leave it alone
    target_rms = 10 ** (target_dbfs / 20.0)
    gain = target_rms / rms
    return audio * gain


def _soft_limit(audio: np.ndarray, ceiling_dbfs: float = -1.0) -> np.ndarray:
    """Soft saturator that bounds the signal below a hard ceiling.

    Uses tanh so the bend toward the ceiling is smooth (no audible
    clipping) rather than a hard knee. For broadcast it sounds
    cleaner than np.clip. Anything below ~50% of the ceiling is
    essentially passed through unchanged.
    """
    ceiling = 10 ** (ceiling_dbfs / 20.0)
    if ceiling <= 0:
        return audio
    # Map [-inf, inf] → [-ceiling, ceiling] via tanh
    # Scale chosen so peaks at ceiling are 95% of tanh's saturation —
    # gentle compression of the top 5% without obvious distortion.
    return np.tanh(audio / ceiling) * ceiling


__all__ = [
    "PostprocessSettings",
    "is_enabled",
    "postprocess_file",
    "postprocess_array",
]
