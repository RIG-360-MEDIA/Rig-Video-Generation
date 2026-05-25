"""
reference_enhancer.py
─────────────────────
Conservative, voice-preserving polish applied to user-uploaded
reference audio BEFORE it is saved as the active clone source.

Core constraint (the entire reason this file exists with this design):
  Voice cloning models capture the *fingerprint* of a speaker —
  breath, fry, sibilance pattern, micro-resonances, formant
  characteristics. Aggressive "cleanup" (spectral denoising,
  de-essing, compression, EQ) strips exactly the components that
  make a voice recognizable. We must NOT do that.

What this module does — the FOUR safe stages, no more:

  1. High-pass at 50 Hz (12 dB/oct)
       Cuts AC hum + sub-bass rumble. Voice fundamentals start
       around 80 Hz for the deepest male speakers — nothing of
       voice exists below 50 Hz.

  2. Edge silence trim (NEVER mid-recording)
       Cuts > 500 ms leading silence or > 1000 ms trailing silence.
       Threshold: -50 dBFS (conservative — a quiet breath at
       -40 dBFS is kept). Pads 200 ms either side so the cut never
       clips off a breath-in or breath-out.

  3. Linear loudness normalize to -18 dBFS RMS
       Pure gain change. Same character, consistent level. Cap gain
       at +12 dB so we never amplify a quiet noise floor up into
       audibility.

  4. Soft peak ceiling at -1 dBFS (only when needed)
       Prevents clipping if normalization pushes peaks over.
       Doesn't compress the body of the signal — only the few
       samples actually above the ceiling.

What this module deliberately DOES NOT DO (audit me on this):

  • Spectral / FFT-based noise reduction
  • De-essing
  • Compression / dynamic range reduction
  • Equalization beyond the high-pass
  • Aggressive noise gating
  • Dereverb
  • Pitch correction

Anyone adding any of those is breaking the voice fidelity contract.

Audit trail:
  Returns an EnhancementReport listing every transformation
  applied, with quantitative details ("normalize_-18dBFS:+4.2dB",
  "trim_silence:0.6s_lead", etc.). Used by /clone-voice to surface
  to the user via the JSON response. Never a black box.

Original preservation:
  Callers are expected to save the ORIGINAL upload to disk separately
  (e.g. as <profile>_reference_original.wav). This module operates
  on the polished version only and never destroys input data — it
  reads a path, returns enhanced bytes + report.
"""

from __future__ import annotations

import io
import logging
from dataclasses import dataclass, field
from typing import List, Optional, Tuple

import numpy as np
import soundfile as sf

logger = logging.getLogger(__name__)


# ── Public types ──────────────────────────────────────────────────────────


@dataclass
class EnhancementReport:
    """What the enhancer did to one reference file. Returned alongside
    the enhanced bytes so callers can show the user exactly what
    transformations ran (no black box)."""

    applied: List[str] = field(default_factory=list)
    skipped: List[str] = field(default_factory=list)
    original_duration_s: float = 0.0
    enhanced_duration_s: float = 0.0
    original_rms_dbfs: float = 0.0
    enhanced_rms_dbfs: float = 0.0


# ── Public API ────────────────────────────────────────────────────────────


def is_enabled() -> bool:
    """Resolve the enhancer's enable flag from config (default True).

    When False, the caller should save the raw upload exactly as
    received — no enhancement, no preservation issue to worry about.
    """
    try:
        from config import get_settings  # noqa: PLC0415
        return getattr(get_settings(), "REFERENCE_AUTO_ENHANCE", True)
    except Exception:  # noqa: BLE001
        return True


def enhance_file(input_path: str) -> Tuple[bytes, EnhancementReport]:
    """Read a reference audio file, run the conservative pipeline,
    return polished WAV bytes + a report.

    NEVER raises. On any error (unreadable file, unsupported format,
    pipeline glitch) returns the input bytes unchanged + a report
    saying "skipped: <reason>".
    """
    report = EnhancementReport()
    try:
        with open(input_path, "rb") as f:
            raw_bytes = f.read()
    except Exception as exc:  # noqa: BLE001
        report.skipped.append(f"could_not_read: {exc}")
        return b"", report

    if not is_enabled():
        report.skipped.append("disabled_via_config")
        return raw_bytes, report

    try:
        audio, sr = sf.read(io.BytesIO(raw_bytes), dtype="float32")
    except Exception as exc:  # noqa: BLE001
        report.skipped.append(f"unsupported_format: {exc}")
        return raw_bytes, report

    if audio.ndim > 1:
        audio = audio.mean(axis=1)

    report.original_duration_s = audio.shape[0] / sr if sr else 0.0
    report.original_rms_dbfs = _rms_dbfs(audio)

    # Stage 1: high-pass at 50 Hz (cuts AC hum + sub-bass rumble)
    audio = _highpass_50hz(audio, sr)
    report.applied.append("high_pass_50hz")

    # Stage 2: edge silence trim (NEVER mid-recording)
    trimmed_audio, lead_s, trail_s = _trim_edge_silence(audio, sr)
    if lead_s > 0 or trail_s > 0:
        report.applied.append(
            f"trim_silence:{lead_s:.1f}s_lead+{trail_s:.1f}s_trail"
        )
        audio = trimmed_audio
    else:
        report.skipped.append("trim_silence:no_edge_silence")

    # Stage 3: linear loudness normalize to -18 dBFS RMS, gain capped
    audio, gain_db = _normalize_capped(audio, target_dbfs=-18.0, max_gain_db=12.0)
    if abs(gain_db) > 0.1:
        sign = "+" if gain_db > 0 else ""
        report.applied.append(f"normalize_-18dBFS:{sign}{gain_db:.1f}dB")
    else:
        report.skipped.append("normalize:already_on_target")

    # Stage 4: soft peak ceiling at -1 dBFS (only on samples over)
    audio, n_clipped = _ceiling_only(audio, ceiling_dbfs=-1.0)
    if n_clipped > 0:
        report.applied.append(f"peak_ceiling_-1dBFS:{n_clipped}_samples_softened")

    report.enhanced_duration_s = audio.shape[0] / sr if sr else 0.0
    report.enhanced_rms_dbfs = _rms_dbfs(audio)

    # Serialize back to WAV bytes (PCM_16 — standard reference format)
    buf = io.BytesIO()
    try:
        sf.write(buf, audio, sr, format="WAV", subtype="PCM_16")
        return buf.getvalue(), report
    except Exception as exc:  # noqa: BLE001
        report.skipped.append(f"write_failed: {exc}")
        return raw_bytes, report


# ── Internal: stages ──────────────────────────────────────────────────────


def _rms_dbfs(audio: np.ndarray) -> float:
    """RMS level in dBFS for the report. Returns -120 for silence."""
    if audio.size == 0:
        return -120.0
    rms = float(np.sqrt(np.mean(audio ** 2)))
    if rms <= 1e-9:
        return -120.0
    return 20.0 * float(np.log10(rms))


def _highpass_50hz(audio: np.ndarray, sr: int) -> np.ndarray:
    """2nd-order Butterworth high-pass at 50 Hz. Gentle enough to
    not affect the voice band; effective against AC hum (50/60 Hz)
    and sub-bass rumble.
    """
    fs = float(sr)
    cutoff = 50.0
    omega = np.tan(np.pi * cutoff / fs)
    q = 1.0 / np.sqrt(2.0)
    norm = 1.0 / (1.0 + omega / q + omega * omega)
    b0, b1, b2 = norm, -2.0 * norm, norm
    a1 = 2.0 * (omega * omega - 1.0) * norm
    a2 = (1.0 - omega / q + omega * omega) * norm
    out = np.zeros_like(audio)
    z1 = z2 = 0.0
    for i in range(audio.shape[0]):
        x = float(audio[i])
        y = b0 * x + z1
        z1 = b1 * x - a1 * y + z2
        z2 = b2 * x - a2 * y
        out[i] = y
    return out


def _trim_edge_silence(
    audio: np.ndarray, sr: int,
) -> Tuple[np.ndarray, float, float]:
    """Trim leading + trailing silence — never mid-recording. Returns
    (trimmed_audio, seconds_trimmed_at_start, seconds_trimmed_at_end).

    Conservative threshold (-50 dBFS) so a quiet breath at the very
    start/end isn't classified as silence. 200 ms padding kept either
    side so we never cut into a breath-in.

    Hard limits:
      • At least 500 ms of leading silence required before we trim
      • At least 1000 ms of trailing silence required before we trim
      • Mid-recording silence is untouched — only the edges
    """
    if audio.shape[0] < 2 or sr <= 0:
        return audio, 0.0, 0.0
    threshold = 10 ** (-50.0 / 20.0)
    win = max(1, int(sr * 0.02))  # 20 ms RMS windows
    rms = np.array([
        float(np.sqrt(np.mean(audio[i:i + win] ** 2)))
        for i in range(0, audio.shape[0], win)
    ])
    above = rms > threshold
    if not np.any(above):
        # All silence — leave alone (the validator already rejects this)
        return audio, 0.0, 0.0

    first_voice_win = int(np.argmax(above))
    last_voice_win = int(len(above) - np.argmax(above[::-1]) - 1)

    pad_samples = int(sr * 0.2)  # 200 ms breath-room
    start_sample = first_voice_win * win - pad_samples
    end_sample = (last_voice_win + 1) * win + pad_samples
    start_sample = max(0, start_sample)
    end_sample = min(audio.shape[0], end_sample)

    leading_silence_s = (first_voice_win * win - pad_samples) / sr
    trailing_silence_s = (
        audio.shape[0] - ((last_voice_win + 1) * win + pad_samples)
    ) / sr

    # Apply hard minimum-silence-required thresholds
    trim_lead = leading_silence_s > 0.5
    trim_trail = trailing_silence_s > 1.0

    if not trim_lead and not trim_trail:
        return audio, 0.0, 0.0

    new_start = start_sample if trim_lead else 0
    new_end = end_sample if trim_trail else audio.shape[0]
    trimmed = audio[new_start:new_end]
    return (
        trimmed,
        max(0.0, leading_silence_s) if trim_lead else 0.0,
        max(0.0, trailing_silence_s) if trim_trail else 0.0,
    )


def _normalize_capped(
    audio: np.ndarray, target_dbfs: float = -18.0, max_gain_db: float = 12.0,
) -> Tuple[np.ndarray, float]:
    """Linear gain to bring RMS to target_dbfs, capped at max_gain_db.

    The cap is critical: if the recording is very quiet, we don't want
    to amplify the noise floor up into audibility. Better to under-
    normalize than reveal noise.

    Returns (scaled_audio, gain_applied_db).
    """
    rms = float(np.sqrt(np.mean(audio ** 2)))
    if rms <= 1e-9:
        return audio, 0.0
    target_rms = 10 ** (target_dbfs / 20.0)
    gain = target_rms / rms
    gain_db = 20.0 * float(np.log10(gain))
    if gain_db > max_gain_db:
        gain_db = max_gain_db
        gain = 10 ** (max_gain_db / 20.0)
    return audio * gain, gain_db


def _ceiling_only(
    audio: np.ndarray, ceiling_dbfs: float = -1.0,
) -> Tuple[np.ndarray, int]:
    """Hard ceiling that only acts on samples actually above the limit.
    Returns (limited_audio, num_samples_softened).

    Unlike a compressor / soft saturator, this does NOTHING to samples
    below the ceiling — only the few peaks that would clip are pulled
    down. Preserves dynamic range completely below the limit.
    """
    ceiling = 10 ** (ceiling_dbfs / 20.0)
    out = audio.copy()
    mask = np.abs(out) > ceiling
    n = int(mask.sum())
    if n > 0:
        out[mask] = np.sign(out[mask]) * ceiling
    return out, n


__all__ = ["EnhancementReport", "is_enabled", "enhance_file"]
