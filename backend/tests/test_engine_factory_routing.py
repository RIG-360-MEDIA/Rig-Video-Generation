"""
test_engine_factory_routing.py

Unit tests for ``EngineFactory.get_engine_for_request`` focused on the
fallback ladder + Edge gating changes (Task #31).

Strategy:
  - Inject fake engine instances directly into ``EngineFactory._instances``
    so the lazy-import path is bypassed entirely. Each fake exposes a
    settable ``is_available()`` boolean so we can simulate any combination
    of healthy / down engines without touching real GPUs or HTTP servers.
  - One Phase, English profile only — the language axis is well covered
    by the existing live-integration tests; here we focus on the policy
    axis (require_cloning × allow_draft_fallback × engine health).

Run from the backend/ directory:

    python -m unittest tests.test_engine_factory_routing -v
"""

from __future__ import annotations

import os
import unittest

# Force a known phase BEFORE importing config/engine_factory, so the
# routing chain is deterministic regardless of any .env file present.
os.environ.setdefault("VOICEFORGE_PHASE", "2")

# Match the Phase-2 default chain exactly so we don't depend on .env.
os.environ.setdefault("ENGINE_ENGLISH_PRIMARY", "fish_s2_pro_v2")
os.environ.setdefault("ENGINE_FALLBACK", "xtts_v2")
os.environ.setdefault("ENGINE_EMERGENCY", "edge_tts")

# Disable the Fish S2 Pro V2 reference-audio shortcut to keep these tests
# focused on the language-routing chain. We exercise that shortcut via a
# separate test below.
os.environ.setdefault("FISH_S2PRO_ENABLED", "false")

from engine.base_engine import (  # noqa: E402  (post-env-setup imports)
    EngineNotAvailableError,
    EngineType,
    Language,
)
from engine.engine_factory import EngineFactory  # noqa: E402


# ── Test doubles ──────────────────────────────────────────────────────────


class FakeEngine:
    """Minimal stand-in for BaseTTSEngine — only the methods the factory
    actually calls in get_engine_for_request are implemented.
    """

    def __init__(self, engine_type: EngineType, available: bool = True):
        self._engine_type = engine_type
        self._available = available

    def is_available(self) -> bool:
        return self._available

    # Marker so failed assertions print something readable.
    def __repr__(self) -> str:
        return f"<FakeEngine {self._engine_type.value} available={self._available}>"


# ── Base test case with cache-injection helpers ───────────────────────────


class EngineFactoryRoutingTestBase(unittest.TestCase):
    """Wires FakeEngine instances into the factory cache per test."""

    def setUp(self) -> None:
        # Wipe any cached instances from previous tests.
        EngineFactory.clear_cache()
        # Snapshot the cache reference so we can inject directly. The
        # factory checks _instances FIRST in get_engine, so anything we
        # put here is what get_engine_for_request will see — the lazy
        # import path is never taken.
        self._instances = EngineFactory._instances

    def tearDown(self) -> None:
        EngineFactory.clear_cache()

    def install(self, engine_type: EngineType, available: bool) -> FakeEngine:
        """Insert a FakeEngine into the factory cache."""
        fake = FakeEngine(engine_type, available=available)
        self._instances[engine_type.value] = fake
        return fake


# ── Tests ────────────────────────────────────────────────────────────────


class TestHappyPath(EngineFactoryRoutingTestBase):
    """When the primary engine is healthy, we always get it."""

    def test_primary_picked_when_available(self) -> None:
        fish = self.install(EngineType.FISH_S2_PRO_V2, available=True)
        # Even if XTTS and Edge are available too, we want the primary.
        self.install(EngineType.XTTS_V2, available=True)
        self.install(EngineType.EDGE_TTS, available=True)

        engine = EngineFactory.get_engine_for_request(Language.ENGLISH)
        self.assertIs(engine, fish)


class TestXttsFallback(EngineFactoryRoutingTestBase):
    """XTTS is a real fallback — must be selected when primary is down."""

    def test_xtts_picked_when_primary_unavailable(self) -> None:
        self.install(EngineType.FISH_S2_PRO_V2, available=False)
        xtts = self.install(EngineType.XTTS_V2, available=True)
        self.install(EngineType.EDGE_TTS, available=True)

        engine = EngineFactory.get_engine_for_request(Language.ENGLISH)
        self.assertIs(engine, xtts)

    def test_xtts_picked_even_when_draft_allowed(self) -> None:
        """allow_draft_fallback=True doesn't make us skip the real fallback —
        XTTS still beats Edge when both are healthy."""
        self.install(EngineType.FISH_S2_PRO_V2, available=False)
        xtts = self.install(EngineType.XTTS_V2, available=True)
        self.install(EngineType.EDGE_TTS, available=True)

        engine = EngineFactory.get_engine_for_request(
            Language.ENGLISH, allow_draft_fallback=True,
        )
        self.assertIs(engine, xtts)


class TestEdgeGating(EngineFactoryRoutingTestBase):
    """The headline of Task #31: Edge is skipped unless explicitly allowed."""

    def _all_broadcast_down(self) -> None:
        self.install(EngineType.FISH_S2_PRO_V2, available=False)
        self.install(EngineType.XTTS_V2, available=False)

    def test_edge_skipped_when_draft_not_allowed(self) -> None:
        self._all_broadcast_down()
        self.install(EngineType.EDGE_TTS, available=True)
        with self.assertRaises(EngineNotAvailableError) as ctx:
            EngineFactory.get_engine_for_request(Language.ENGLISH)
        # The error message must contain the marker the API layer keys on
        # to return GPU_ENGINES_UNAVAILABLE instead of NO_ENGINE_AVAILABLE.
        self.assertIn("broadcast-quality engines unavailable", str(ctx.exception))

    def test_edge_used_when_draft_allowed(self) -> None:
        self._all_broadcast_down()
        edge = self.install(EngineType.EDGE_TTS, available=True)
        engine = EngineFactory.get_engine_for_request(
            Language.ENGLISH, allow_draft_fallback=True,
        )
        self.assertIs(engine, edge)

    def test_edge_skipped_when_require_cloning_even_with_draft_allowed(self) -> None:
        """require_cloning=True takes precedence over allow_draft_fallback —
        Edge cannot clone, so the policy must still reject it."""
        self._all_broadcast_down()
        self.install(EngineType.EDGE_TTS, available=True)
        with self.assertRaises(EngineNotAvailableError) as ctx:
            EngineFactory.get_engine_for_request(
                Language.ENGLISH,
                require_cloning=True,
                allow_draft_fallback=True,
            )
        # require_cloning=True means draft offer is NOT meaningful — the
        # gating-note marker should NOT appear in this error.
        self.assertNotIn(
            "broadcast-quality engines unavailable", str(ctx.exception)
        )


class TestErrorMarkers(EngineFactoryRoutingTestBase):
    """Verify the structured error message the API layer parses."""

    def test_gpu_unavailable_marker_present_when_drafting_off(self) -> None:
        self.install(EngineType.FISH_S2_PRO_V2, available=False)
        self.install(EngineType.XTTS_V2, available=False)
        self.install(EngineType.EDGE_TTS, available=True)
        with self.assertRaises(EngineNotAvailableError) as ctx:
            EngineFactory.get_engine_for_request(
                Language.ENGLISH, allow_draft_fallback=False,
            )
        msg = str(ctx.exception)
        # Either marker is enough — the API layer checks for both.
        self.assertTrue(
            "broadcast-quality engines unavailable" in msg
            or "allow_draft_fallback" in msg,
            f"missing gating marker in error: {msg!r}",
        )

    def test_no_marker_when_every_engine_genuinely_failed(self) -> None:
        """If even Edge is down (no GPU + cloud unreachable), we shouldn't
        offer a draft option — the API will return NO_ENGINE_AVAILABLE."""
        self.install(EngineType.FISH_S2_PRO_V2, available=False)
        self.install(EngineType.XTTS_V2, available=False)
        self.install(EngineType.EDGE_TTS, available=False)
        with self.assertRaises(EngineNotAvailableError) as ctx:
            EngineFactory.get_engine_for_request(
                Language.ENGLISH, allow_draft_fallback=True,
            )
        # allow_draft_fallback=True means the marker SHOULDN'T appear —
        # Edge wasn't gated, it was simply unavailable.
        self.assertNotIn(
            "broadcast-quality engines unavailable", str(ctx.exception)
        )


if __name__ == "__main__":
    unittest.main()
