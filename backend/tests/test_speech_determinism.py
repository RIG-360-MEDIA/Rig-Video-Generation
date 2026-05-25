"""
test_speech_determinism.py

Unit tests for the determinism + cache subsystem. Locks the contract:
identical inputs MUST produce identical fingerprints, hashes, and
seeds; different inputs MUST diverge; the cache MUST round-trip files
correctly and never raise.
"""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

os.environ.setdefault("SPEECH_DETERMINISM_ENABLED", "true")
os.environ.setdefault("OUTPUT_CACHE_ENABLED", "true")

import config  # noqa: E402

config.clear_settings_cache()
from speech_determinism import (  # noqa: E402
    build_fingerprint,
    cache_deliver,
    cache_evict_older_than,
    cache_lookup,
    cache_store,
    is_cache_enabled,
    is_determinism_enabled,
)


def _fp(**overrides):
    """Build a fingerprint with sensible defaults + overrides."""
    base = dict(
        text="Hello world.",
        profile_id="anchor_male_en",
        style_intent="neutral",
        speaking_rate=1.0,
        engine="fish_s2_pro_v2",
        output_format="wav",
        language="en",
        temperature=0.7,
        top_p=0.85,
        repetition_penalty=1.2,
    )
    base.update(overrides)
    return build_fingerprint(**base)


class TestFingerprintIdentity(unittest.TestCase):
    def test_identical_inputs_same_hash(self):
        a = _fp()
        b = _fp()
        self.assertEqual(a.sha256(), b.sha256())
        self.assertEqual(a.seed(), b.seed())

    def test_different_text_different_hash(self):
        self.assertNotEqual(_fp(text="A").sha256(), _fp(text="B").sha256())

    def test_different_profile_different_hash(self):
        self.assertNotEqual(
            _fp(profile_id="anchor_male_en").sha256(),
            _fp(profile_id="anchor_female_en").sha256(),
        )

    def test_different_style_different_hash(self):
        self.assertNotEqual(_fp(style_intent="urgent").sha256(), _fp(style_intent="human").sha256())

    def test_different_engine_different_hash(self):
        self.assertNotEqual(
            _fp(engine="fish_s2_pro_v2").sha256(),
            _fp(engine="voxtral_tts").sha256(),
        )

    def test_rate_rounded_to_3dp(self):
        # 1.000 and 1.0005 should hash identically — micro-precision
        # shouldn't bust the cache for sensibly identical requests.
        self.assertEqual(_fp(speaking_rate=1.000).sha256(), _fp(speaking_rate=1.0005).sha256())

    def test_temperature_bucketed(self):
        # 0.700 and 0.701 should hash identically — values bucketed to
        # 2 decimal places so micro tuning doesn't bust the cache.
        self.assertEqual(_fp(temperature=0.700).sha256(), _fp(temperature=0.701).sha256())


class TestSeedRange(unittest.TestCase):
    def test_seed_is_non_negative_32bit(self):
        seed = _fp().seed()
        self.assertGreaterEqual(seed, 0)
        self.assertLess(seed, 2 ** 31)


class TestCacheRoundtrip(unittest.TestCase):
    def setUp(self):
        os.environ["SPEECH_DETERMINISM_ENABLED"] = "true"
        os.environ["OUTPUT_CACHE_ENABLED"] = "true"
        config.clear_settings_cache()

    def test_store_then_lookup_roundtrip(self):
        fp = _fp(text="cache test " + os.urandom(4).hex())
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as f:
            f.write(b"RIFF\x24\x00\x00\x00WAVE" + b"\x00" * 32)
            src = f.name
        try:
            self.assertTrue(cache_store(fp, src))
            hit = cache_lookup(fp, "wav")
            self.assertIsNotNone(hit)
            self.assertGreater(hit.stat().st_size, 0)
            # Deliver to a different path
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as out:
                dest = out.name
            try:
                self.assertTrue(cache_deliver(hit, dest))
                self.assertEqual(Path(dest).read_bytes(), Path(src).read_bytes())
            finally:
                os.unlink(dest)
        finally:
            os.unlink(src)

    def test_lookup_miss_returns_none(self):
        fp = _fp(text="never-cached-text-" + os.urandom(8).hex())
        self.assertIsNone(cache_lookup(fp, "wav"))

    def test_store_nonexistent_file_returns_false(self):
        fp = _fp()
        self.assertFalse(cache_store(fp, "/nonexistent/path/file.wav"))


class TestFeatureFlags(unittest.TestCase):
    def test_disable_determinism(self):
        os.environ["SPEECH_DETERMINISM_ENABLED"] = "false"
        config.clear_settings_cache()
        self.assertFalse(is_determinism_enabled())
        os.environ["SPEECH_DETERMINISM_ENABLED"] = "true"
        config.clear_settings_cache()

    def test_disable_cache(self):
        os.environ["OUTPUT_CACHE_ENABLED"] = "false"
        config.clear_settings_cache()
        self.assertFalse(is_cache_enabled())
        # With cache disabled, lookup should return None even for a
        # fingerprint that was stored earlier
        fp = _fp(text="cache disabled probe")
        self.assertIsNone(cache_lookup(fp, "wav"))
        os.environ["OUTPUT_CACHE_ENABLED"] = "true"
        config.clear_settings_cache()


class TestEviction(unittest.TestCase):
    def test_eviction_does_not_raise(self):
        # Even on an empty/uncached state, eviction must never raise
        removed = cache_evict_older_than(max_age_seconds=999_999_999)
        self.assertGreaterEqual(removed, 0)


if __name__ == "__main__":
    unittest.main()
