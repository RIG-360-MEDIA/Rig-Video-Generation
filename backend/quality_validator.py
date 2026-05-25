"""
quality_validator.py
────────────────────
Catches the rare "bad take" — silence gaps, clipping, wildly-wrong
duration — that even a tuned engine will occasionally produce.

Philosophy:
  We don't generate multiple takes and pick one (that's noise, not
  quality). We generate ONE take with deterministic params, validate
  it, and if a REAL problem is detected we retry ONCE with a different
  seed (which IS logged, so reproducibility is preserved). The vast
  majority of generations pass first time.

Checks (each independent, configurable):
  • Mid-script silence gap > 1.5 s
       Detects engine stutters / glitches. The director adds 800-1400ms
       pauses on purpose, so the threshold is set above those —
       1.5s is "definitely a glitch, not a directorial choice."
  • Clipping
       Any sample at or above 99.9% of full scale indicates the
       limiter failed or the engine output was already over.
  • Duration sanity
       expected = word_count * 60 / WPM_for_language
       actual must be within ±25% of expected. Outside that range
       suggests the engine truncated, looped, or otherwise glitched.
  • Empty / tiny audio
       Less than 200ms = engine returned essentially nothing.

Returns a structured Verdict the caller decides what to do with.
NEVER raises.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import List, Optional

import numpy as np
import soundfile as sf

logger = logging.getLogger(__name__)


# ── Public types ──────────────────────────────────────────────────────────


@dataclass
class Verdict:
    """The validator's structured opinion of one audio file.

    ``passed`` is True only when zero failures occurred. ``warnings``
    are non-fatal issues that don't trigger a retry but are logged
    and surfaced to the client via an X-Quality-Warning header.

    ``failures`` are real problems that warrant a retry; the caller
    re-runs the engine with a different seed.
    """

    passed: bool = True
    failures: List[str] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)
    duration_seconds: float = 0.0
    expected_duration_seconds: float = 0.0
    detected_silence_gap_seconds: float = 0.0
    peak_dbfs: float = 0.0


# ── Public API ────────────────────────────────────────────────────────────


def is_enabled() -> bool:
    """Resolve the validator's master enable flag from config."""
    try:
        from config import get_settings  # noqa: PLC0415
        return getattr(get_settings(), "QUALITY_VALIDATOR_ENABLED", True)
    except Exception:  # noqa: BLE001
        return True


def validate(
    audio_path: str,
    *,
    script_word_count: int,
    language: str,
) -> Verdict:
    """Inspect an engine-produced audio file and return a Verdict.

    Never raises. On any internal error (corrupt file, unsupported
    format, etc.) returns a passing Verdict with a single warning —
    we'd rather deliver "maybe questionable" audio than block on a
    validator hiccup.

    Args:
        audio_path: Path to the WAV the engine just wrote.
        script_word_count: Number of spoken words in the source script.
            Used to compute expected duration.
        language: 'en' | 'hi' | 'hinglish' — selects the WPM rate for
            the duration sanity check.
    """
    if not is_enabled():
        return Verdict()

    try:
        audio, sr = sf.read(audio_path, dtype="float32")
    except Exception as exc:  # noqa: BLE001
        v = Verdict(passed=True)
        v.warnings.append(f"could not read audio for validation: {exc}")
        return v

    if audio.ndim > 1:
        audio = audio.mean(axis=1)

    try:
        return _run_checks(
            audio=audio,
            sr=int(sr),
            script_word_count=script_word_count,
            language=language,
        )
    except Exception as exc:  # noqa: BLE001
        v = Verdict(passed=True)
        v.warnings.append(f"validator pipeline error: {exc}")
        return v


# ── Internal checks ──────────────────────────────────────────────────────


# Broadcast WPM per language. Mirror the speech-direction calibration
# in frontend/src/lib/constants.ts LANGUAGE_WPM.
_WPM = {
    "en": 150,
    "english": 150,
    "hi": 120,
    "hindi": 120,
    "hinglish": 130,
}


def _run_checks(
    audio: np.ndarray,
    sr: int,
    script_word_count: int,
    language: str,
) -> Verdict:
    v = Verdict()
    n = audio.shape[0]
    v.duration_seconds = n / sr if sr else 0.0

    # Empty / tiny audio
    if v.duration_seconds < 0.2:
        v.passed = False
        v.failures.append(f"audio is only {v.duration_seconds*1000:.0f}ms — engine returned essentially nothing")
        return v  # No point running further checks

    # Peak / clipping
    peak = float(np.max(np.abs(audio))) if n > 0 else 0.0
    if peak > 0:
        v.peak_dbfs = 20.0 * float(np.log10(peak))
    if peak >= 0.999:
        v.failures.append(f"clipping detected (peak {v.peak_dbfs:.1f} dBFS)")
        v.passed = False

    # Mid-script silence gap
    try:
        from config import get_settings  # noqa: PLC0415
        max_gap_s = float(getattr(get_settings(), "QUALITY_MAX_SILENCE_GAP_SECONDS", 1.5))
        tol = float(getattr(get_settings(), "QUALITY_DURATION_TOLERANCE", 0.25))
    except Exception:  # noqa: BLE001
        max_gap_s = 1.5
        tol = 0.25
    gap = _max_silence_gap(audio, sr, threshold_db=-40.0)
    v.detected_silence_gap_seconds = gap
    if gap > max_gap_s:
        v.failures.append(
            f"mid-script silence gap {gap:.2f}s exceeds threshold {max_gap_s:.2f}s "
            f"(likely engine stutter, not directorial pause)"
        )
        v.passed = False

    # Duration sanity
    wpm = _WPM.get(language.lower(), 140)
    expected = script_word_count * 60.0 / wpm if script_word_count > 0 else 0.0
    v.expected_duration_seconds = expected
    if expected > 0:
        ratio = v.duration_seconds / expected
        if ratio < (1.0 - tol):
            v.failures.append(
                f"audio duration {v.duration_seconds:.1f}s is {(1-ratio)*100:.0f}% "
                f"SHORTER than expected ({expected:.1f}s) — engine likely truncated"
            )
            v.passed = False
        elif ratio > (1.0 + tol):
            # Long audio is usually fine (director adds dramatic pauses) —
            # WARN but don't fail unless catastrophically long
            if ratio > 1.5:
                v.failures.append(
                    f"audio duration {v.duration_seconds:.1f}s is {(ratio-1)*100:.0f}% "
                    f"LONGER than expected ({expected:.1f}s) — engine likely looped"
                )
                v.passed = False
            else:
                v.warnings.append(
                    f"audio runs {(ratio-1)*100:.0f}% longer than expected — "
                    f"may include intentional director pauses"
                )

    return v


def _max_silence_gap(
    audio: np.ndarray,
    sr: int,
    threshold_db: float = -40.0,
) -> float:
    """Return the longest contiguous silence inside the audio (seconds).

    Excludes leading and trailing silence — only mid-script gaps count
    (those are the suspicious ones). Uses 20ms RMS windows.
    """
    win = max(1, int(sr * 0.02))
    threshold = 10 ** (threshold_db / 20.0)
    rms = np.array([
        float(np.sqrt(np.mean(audio[i:i + win] ** 2)))
        for i in range(0, audio.shape[0], win)
    ])
    silent = rms < threshold
    if not np.any(~silent):
        return 0.0  # all silence — handled elsewhere
    # Trim leading + trailing silence
    first_voice = int(np.argmax(~silent))
    last_voice = int(len(silent) - np.argmax(~silent[::-1]) - 1)
    inner = silent[first_voice + 1:last_voice]
    if inner.size == 0:
        return 0.0
    # Find longest contiguous True run
    longest = 0
    current = 0
    for s in inner:
        if s:
            current += 1
            longest = max(longest, current)
        else:
            current = 0
    return longest * win / sr


__all__ = [
    "Verdict",
    "is_enabled",
    "validate",
]
