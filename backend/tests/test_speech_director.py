"""
test_speech_director.py

Unit tests for speech_director — locks the rendering contract per
engine so future tweaks don't silently regress audio quality.

Live audio verification is NOT in scope here (no GPU available); these
tests verify the engine-facing fields (text, tone_preset, manual_tags,
speaking_rate) are populated as the design specifies.
"""

from __future__ import annotations

import os
import unittest

os.environ.setdefault("SPEECH_DIRECTION_ENABLED", "true")

import config  # noqa: E402
from engine.base_engine import EngineType  # noqa: E402


def _import_director():
    """Import director fresh per test so settings cache is honoured."""
    config.clear_settings_cache()
    import importlib
    import speech_director
    importlib.reload(speech_director)
    return speech_director


SAMPLE_SCRIPT = (
    "Three workers are DEAD tonight... killed inside a factory that "
    "had no right to be operating.\n\n"
    "Police arrested the owner within hours — but families are asking "
    "the harder question.\n\n"
    "The question is whether anyone answers for it."
)


class TestFeatureFlag(unittest.TestCase):
    def test_passthrough_when_disabled(self):
        os.environ["SPEECH_DIRECTION_ENABLED"] = "false"
        sd = _import_director()
        out = sd.direct(SAMPLE_SCRIPT, EngineType.FISH_S2_PRO_V2, sd.DirectionSettings())
        # Text unchanged, no tone preset injected, default rate
        self.assertEqual(out.text, SAMPLE_SCRIPT)
        self.assertIsNone(out.tone_preset)
        self.assertEqual(out.speaking_rate, 1.0)

    def test_active_when_enabled(self):
        os.environ["SPEECH_DIRECTION_ENABLED"] = "true"
        sd = _import_director()
        out = sd.direct(SAMPLE_SCRIPT, EngineType.FISH_S2_PRO_V2, sd.DirectionSettings())
        self.assertIsNotNone(out.tone_preset)


class TestFishRenderer(unittest.TestCase):
    def setUp(self):
        os.environ["SPEECH_DIRECTION_ENABLED"] = "true"
        self.sd = _import_director()

    def test_uses_breaking_news_preset_for_urgent_style(self):
        out = self.sd.direct(
            SAMPLE_SCRIPT, EngineType.FISH_S2_PRO_V2,
            self.sd.DirectionSettings(style_intent="urgent"),
        )
        self.assertEqual(out.tone_preset, "breaking_news")
        self.assertGreater(out.speaking_rate, 1.0)

    def test_uses_soft_feature_preset_for_human_style(self):
        out = self.sd.direct(
            SAMPLE_SCRIPT, EngineType.FISH_S2_PRO_V2,
            self.sd.DirectionSettings(style_intent="human"),
        )
        self.assertEqual(out.tone_preset, "soft_feature")
        self.assertLess(out.speaking_rate, 1.0)

    def test_signoff_beat_injected_once(self):
        out = self.sd.direct(
            SAMPLE_SCRIPT, EngineType.FISH_S2_PRO_V2,
            self.sd.DirectionSettings(pause_intensity="dramatic"),
        )
        # Exactly one [break:...] should appear, immediately before the
        # closing sentence.
        self.assertEqual(out.text.count("[break:"), 1)
        # The break ms should be the "dramatic" signoff value
        self.assertIn("[break:1400ms]", out.text)

    def test_no_inline_emphasis_tags_for_fish(self):
        # We deliberately don't inject [emphasis] for Fish — its cloned
        # voice handles ALL-CAPS naturally. Regression test for the
        # conservative-Fish rendering design decision.
        out = self.sd.direct(
            SAMPLE_SCRIPT, EngineType.FISH_S2_PRO_V2,
            self.sd.DirectionSettings(emphasis_intensity="strong"),
        )
        self.assertNotIn("[emphasis]", out.text)
        self.assertIsNone(out.manual_tags)

    def test_rate_override_clamped(self):
        # Below 0.85 should clamp UP to 0.85
        out_slow = self.sd.direct(
            SAMPLE_SCRIPT, EngineType.FISH_S2_PRO_V2,
            self.sd.DirectionSettings(speaking_rate_override=0.5),
        )
        self.assertGreaterEqual(out_slow.speaking_rate, 0.85)
        # Above 1.15 should clamp DOWN to 1.15
        out_fast = self.sd.direct(
            SAMPLE_SCRIPT, EngineType.FISH_S2_PRO_V2,
            self.sd.DirectionSettings(speaking_rate_override=2.0),
        )
        self.assertLessEqual(out_fast.speaking_rate, 1.15)


class TestXTTSRenderer(unittest.TestCase):
    def setUp(self):
        os.environ["SPEECH_DIRECTION_ENABLED"] = "true"
        self.sd = _import_director()

    def test_no_inline_tags_for_xtts(self):
        # XTTS would read inline tags as text — never inject them.
        out = self.sd.direct(
            SAMPLE_SCRIPT, EngineType.XTTS_V2,
            self.sd.DirectionSettings(emphasis_intensity="strong",
                                       pause_intensity="dramatic"),
        )
        self.assertNotIn("[", out.text)
        self.assertNotIn("[emphasis", out.text)
        self.assertNotIn("[break", out.text)

    def test_rate_propagated_for_xtts(self):
        out = self.sd.direct(
            SAMPLE_SCRIPT, EngineType.XTTS_V2,
            self.sd.DirectionSettings(style_intent="urgent"),
        )
        self.assertGreater(out.speaking_rate, 1.0)


class TestVoxtralRenderer(unittest.TestCase):
    def setUp(self):
        os.environ["SPEECH_DIRECTION_ENABLED"] = "true"
        self.sd = _import_director()

    def test_voxtral_passes_rate_only(self):
        out = self.sd.direct(
            SAMPLE_SCRIPT, EngineType.VOXTRAL_TTS,
            self.sd.DirectionSettings(style_intent="investigative"),
        )
        # Voxtral can't consume our tone preset map — None is correct
        self.assertIsNone(out.tone_preset)
        self.assertIsNone(out.manual_tags)
        # Rate IS honoured
        self.assertLess(out.speaking_rate, 1.0)

    def test_voxtral_no_inline_tags(self):
        out = self.sd.direct(
            SAMPLE_SCRIPT, EngineType.VOXTRAL_TTS,
            self.sd.DirectionSettings(emphasis_intensity="strong"),
        )
        self.assertNotIn("[emphasis", out.text)
        self.assertNotIn("[break", out.text)


class TestPassthroughOnError(unittest.TestCase):
    """The director must NEVER raise. Failures fall through to
    passthrough — direction is an enhancement, never a hard dependency."""

    def setUp(self):
        os.environ["SPEECH_DIRECTION_ENABLED"] = "true"
        self.sd = _import_director()

    def test_empty_text_does_not_crash(self):
        out = self.sd.direct("", EngineType.FISH_S2_PRO_V2, self.sd.DirectionSettings())
        # Empty input gives empty/safe output, no exception
        self.assertIsNotNone(out)

    def test_single_sentence_does_not_crash(self):
        out = self.sd.direct(
            "One sentence only.", EngineType.FISH_S2_PRO_V2,
            self.sd.DirectionSettings(),
        )
        # No signoff beat (need 2+ spans for that)
        self.assertNotIn("[break:", out.text)


class TestStyleIntentTable(unittest.TestCase):
    """Each style intent should produce its calibrated tone preset and
    rate. Regression test for the calibration table."""

    def setUp(self):
        os.environ["SPEECH_DIRECTION_ENABLED"] = "true"
        self.sd = _import_director()

    def test_all_styles_have_distinct_settings(self):
        seen_rates = set()
        seen_presets = set()
        for style in ("neutral", "urgent", "investigative", "human", "analytical"):
            out = self.sd.direct(
                SAMPLE_SCRIPT, EngineType.FISH_S2_PRO_V2,
                self.sd.DirectionSettings(style_intent=style),
            )
            seen_rates.add(round(out.speaking_rate, 2))
            seen_presets.add(out.tone_preset)
        # At least 4 distinct rates (neutral and analytical may share preset
        # but rates differ; this asserts the table is meaningfully varied)
        self.assertGreaterEqual(len(seen_rates), 4)
        # At least 3 distinct presets (neutral & analytical both use
        # "professional" by design — different rates differentiate them)
        self.assertGreaterEqual(len(seen_presets), 3)


if __name__ == "__main__":
    unittest.main()
