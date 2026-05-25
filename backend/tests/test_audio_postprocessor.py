"""
test_audio_postprocessor.py

Unit tests for the audio post-processing pipeline. Verify each stage
independently and the full pipeline produces broadcast-safe output.
"""

from __future__ import annotations

import os
import unittest
import numpy as np

os.environ.setdefault("POSTPROCESS_ENABLED", "true")

import config  # noqa: E402

config.clear_settings_cache()
import audio_postprocessor as app  # noqa: E402


def _tone(freq: float, sr: int = 22050, dur: float = 1.0, amp: float = 0.3) -> np.ndarray:
    t = np.linspace(0, dur, int(sr * dur), endpoint=False, dtype=np.float32)
    return (np.sin(2 * np.pi * freq * t) * amp).astype(np.float32)


def _dbfs(audio: np.ndarray) -> float:
    rms = float(np.sqrt(np.mean(audio ** 2)))
    if rms <= 1e-9:
        return -120.0
    return 20.0 * np.log10(rms)


class TestHighPassFilter(unittest.TestCase):
    def test_attenuates_below_cutoff(self):
        sr = 22050
        # 30 Hz rumble should be attenuated by the 60 Hz high-pass
        rumble = _tone(30, sr=sr, amp=0.5)
        filtered = app._highpass(rumble, sr, cutoff_hz=60.0)
        # The filter should attenuate the rumble noticeably
        self.assertLess(_dbfs(filtered), _dbfs(rumble) - 5.0)

    def test_preserves_speech_band(self):
        sr = 22050
        # 1 kHz tone — well above the cutoff
        speech = _tone(1000, sr=sr, amp=0.3)
        filtered = app._highpass(speech, sr, cutoff_hz=60.0)
        # Within 1 dB of original
        self.assertAlmostEqual(_dbfs(filtered), _dbfs(speech), delta=1.0)


class TestSilenceTrim(unittest.TestCase):
    def test_trims_leading_silence(self):
        sr = 22050
        silence = np.zeros(sr, dtype=np.float32)  # 1s silence
        speech = _tone(440, sr=sr, dur=0.5)
        signal = np.concatenate([silence, speech])
        trimmed = app._trim_silence(signal, sr, threshold_db=-40.0)
        # Should be shorter than original
        self.assertLess(trimmed.shape[0], signal.shape[0])
        # But longer than just the speech (pad keeps some breathing room)
        self.assertGreaterEqual(trimmed.shape[0], speech.shape[0])

    def test_preserves_speech_with_no_silence(self):
        sr = 22050
        speech = _tone(440, sr=sr, dur=2.0)
        trimmed = app._trim_silence(speech, sr, threshold_db=-40.0)
        # No leading/trailing silence to remove — output ~= input length
        self.assertAlmostEqual(trimmed.shape[0], speech.shape[0], delta=int(sr * 0.2))


class TestLoudnessNormalize(unittest.TestCase):
    def test_brings_quiet_audio_up_to_target(self):
        quiet = _tone(440, amp=0.01)  # ~-40 dBFS
        normalized = app._normalize_rms(quiet, target_dbfs=-16.0)
        self.assertAlmostEqual(_dbfs(normalized), -16.0, delta=0.5)

    def test_brings_loud_audio_down_to_target(self):
        loud = _tone(440, amp=0.9)  # ~-3 dBFS
        normalized = app._normalize_rms(loud, target_dbfs=-16.0)
        self.assertAlmostEqual(_dbfs(normalized), -16.0, delta=0.5)

    def test_silence_left_unchanged(self):
        silence = np.zeros(1000, dtype=np.float32)
        out = app._normalize_rms(silence, target_dbfs=-16.0)
        # Still silence — would have divided by zero without our guard
        self.assertTrue(np.all(out == 0))


class TestSoftLimiter(unittest.TestCase):
    def test_caps_peaks_at_ceiling(self):
        hot = _tone(440, amp=1.5)  # would clip without limiter
        limited = app._soft_limit(hot, ceiling_dbfs=-1.0)
        ceiling = 10 ** (-1.0 / 20.0)
        self.assertLessEqual(np.max(np.abs(limited)), ceiling + 1e-3)

    def test_low_signal_passes_through(self):
        quiet = _tone(440, amp=0.1)
        limited = app._soft_limit(quiet, ceiling_dbfs=-1.0)
        # Very close to original (soft saturation only kicks in near ceiling)
        self.assertLess(float(np.max(np.abs(quiet - limited))), 0.05)


class TestFullPipeline(unittest.TestCase):
    def test_passes_through_when_disabled(self):
        os.environ["POSTPROCESS_ENABLED"] = "false"
        config.clear_settings_cache()
        signal = _tone(440, amp=0.5)
        # Disabled at config level — but postprocess_array always runs
        # the stages (it's called by postprocess_file which checks the
        # gate). Verify the gate function.
        self.assertFalse(app.is_enabled())
        os.environ["POSTPROCESS_ENABLED"] = "true"
        config.clear_settings_cache()

    def test_full_pipeline_produces_broadcast_safe_output(self):
        os.environ["POSTPROCESS_ENABLED"] = "true"
        config.clear_settings_cache()
        sr = 22050
        # Hot signal with leading silence + low-frequency rumble
        silence = np.zeros(sr // 2, dtype=np.float32)
        rumble = _tone(30, sr=sr, dur=1.0, amp=0.4)
        speech = _tone(440, sr=sr, dur=1.0, amp=0.8) + _tone(880, sr=sr, dur=1.0, amp=0.4)
        raw = np.concatenate([silence, rumble + speech, silence])
        polished = app.postprocess_array(raw, sr)

        # 1. Final loudness near target -16 dBFS
        self.assertAlmostEqual(_dbfs(polished), -16.0, delta=1.5)
        # 2. Peaks below limiter ceiling
        ceiling = 10 ** (-1.0 / 20.0)
        self.assertLessEqual(np.max(np.abs(polished)), ceiling + 1e-3)
        # 3. Output should be SHORTER than input (silence trimmed)
        self.assertLess(polished.shape[0], raw.shape[0])
        # 4. Output should still be substantial (didn't trim too aggressively)
        self.assertGreater(polished.shape[0], sr // 2)


class TestNeverRaises(unittest.TestCase):
    def test_corrupt_audio_returns_unchanged(self):
        # postprocess_file should never raise on bad input
        result = app.postprocess_file("/nonexistent/path/that/does/not/exist.wav")
        self.assertFalse(result)

    def test_empty_array_does_not_crash(self):
        empty = np.zeros(0, dtype=np.float32)
        out = app.postprocess_array(empty, 22050)
        # Empty in, empty out, no exception
        self.assertEqual(out.shape[0], 0)


if __name__ == "__main__":
    unittest.main()
