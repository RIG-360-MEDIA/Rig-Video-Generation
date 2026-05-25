"""
test_engine_lifecycle.py

Unit tests for ``engine.engine_lifecycle`` — the on-demand engine
lifecycle manager (Task #29 / #37).

Approach:
  - The lifecycle module exposes a SubprocessController shim, so tests
    can wire in fully-controlled fakes that record every start / stop /
    health call without ever touching real engines or subprocesses.
  - The VRAM probe is patched per-test so we can simulate "plenty of
    free VRAM", "below floor", and "probe failed gracefully".
  - The feature flag is toggled via the ON_DEMAND_LIFECYCLE_ENABLED
    env var, then ``get_settings`` is cleared so the next read picks
    up the change.

Run from the backend/ directory:

    python -m unittest tests.test_engine_lifecycle -v
"""

from __future__ import annotations

import asyncio
import os
import time
import unittest
from dataclasses import dataclass, field
from typing import List
from unittest.mock import patch

# Force a deterministic environment BEFORE importing the module under
# test. We re-enable per test by patching get_settings() return values.
os.environ.setdefault("VOICEFORGE_PHASE", "2")
os.environ.setdefault("ON_DEMAND_LIFECYCLE_ENABLED", "true")
os.environ.setdefault("LIFECYCLE_IDLE_SECONDS", "300")

import config  # noqa: E402
from engine import engine_lifecycle as L  # noqa: E402
from engine.base_engine import EngineType  # noqa: E402
from engine.vram_probe import VramSnapshot  # noqa: E402


# ── Test doubles ──────────────────────────────────────────────────────────


@dataclass
class FakeController:
    """Records every start/stop/health call. start/stop return values are
    settable per-test; is_healthy follows the resident-engine state."""

    starts: List[EngineType] = field(default_factory=list)
    stops: List[EngineType] = field(default_factory=list)
    health_checks: List[EngineType] = field(default_factory=list)
    start_returns: bool = True
    stop_returns: bool = True
    healthy_after_start: bool = True

    async def start(self, engine: EngineType) -> bool:
        self.starts.append(engine)
        return self.start_returns

    async def stop(self, engine: EngineType) -> bool:
        self.stops.append(engine)
        return self.stop_returns

    async def is_healthy(self, engine: EngineType) -> bool:
        self.health_checks.append(engine)
        return self.healthy_after_start

    def install(self) -> None:
        L.set_subprocess_controller(
            L.SubprocessController(
                start=self.start,
                stop=self.stop,
                is_healthy=self.is_healthy,
            )
        )


def _async(coro):
    """Run an awaitable to completion in a synchronous test."""
    return asyncio.get_event_loop().run_until_complete(coro)


# Compatibility shim: Python ≥3.10 deprecates get_event_loop() in some
# contexts. Use a fresh loop per test to keep behaviour deterministic.
def _run(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


# ── Base test fixture ────────────────────────────────────────────────────


class LifecycleTestBase(unittest.TestCase):
    """Resets module state between tests so each one runs in isolation."""

    def setUp(self) -> None:
        # Reset the resident-engine state to IDLE / None.
        L._status.engine = None
        L._status.state = L.EngineStageState.IDLE
        L._status.loaded_at = None
        L._status.last_request_at = None
        L._status.reason = ""
        # Make sure settings reflect what each test wants. Default to ON
        # for the flag; individual tests override via patch.
        config.clear_settings_cache()
        os.environ["ON_DEMAND_LIFECYCLE_ENABLED"] = "true"
        os.environ["LIFECYCLE_IDLE_SECONDS"] = "300"

    def tearDown(self) -> None:
        L.set_subprocess_controller(None)  # restore the no-op shim
        config.clear_settings_cache()


# ── Tests ────────────────────────────────────────────────────────────────


class TestFeatureFlag(LifecycleTestBase):
    """When the feature flag is off, every lifecycle call must be a no-op."""

    def test_ensure_loaded_is_noop_when_flag_off(self) -> None:
        os.environ["ON_DEMAND_LIFECYCLE_ENABLED"] = "false"
        config.clear_settings_cache()
        ctrl = FakeController()
        ctrl.install()

        status = _run(L.ensure_loaded(EngineType.FISH_S2_PRO_V2))

        self.assertEqual(status.state, L.EngineStageState.IDLE)
        self.assertEqual(ctrl.starts, [])
        self.assertEqual(ctrl.stops, [])

    def test_evict_idle_is_noop_when_flag_off(self) -> None:
        os.environ["ON_DEMAND_LIFECYCLE_ENABLED"] = "false"
        config.clear_settings_cache()
        ctrl = FakeController()
        ctrl.install()
        # Even if state claims an engine is READY, evict shouldn't fire.
        L._status.engine = EngineType.VOXTRAL_TTS
        L._status.state = L.EngineStageState.READY
        L._status.last_request_at = 0.0  # ancient

        _run(L.evict_idle())
        self.assertEqual(ctrl.stops, [])


class TestEnsureLoaded(LifecycleTestBase):

    def test_load_into_idle_slot(self) -> None:
        ctrl = FakeController()
        ctrl.install()

        with patch.object(
            L, "vram_probe", return_value=VramSnapshot(ok=True, total_mb=24000, used_mb=2000, free_mb=22000),
        ):
            status = _run(L.ensure_loaded(EngineType.FISH_S2_PRO_V2))

        self.assertEqual(status.state, L.EngineStageState.READY)
        self.assertEqual(status.engine, EngineType.FISH_S2_PRO_V2)
        self.assertEqual(ctrl.starts, [EngineType.FISH_S2_PRO_V2])
        self.assertEqual(ctrl.stops, [])

    def test_same_engine_is_idempotent(self) -> None:
        ctrl = FakeController()
        ctrl.install()
        # Pre-set the resident engine to FISH and mark READY.
        L._status.engine = EngineType.FISH_S2_PRO_V2
        L._status.state = L.EngineStageState.READY
        L._status.loaded_at = time.time()

        with patch.object(
            L, "vram_probe", return_value=VramSnapshot(ok=True, total_mb=24000, used_mb=2000, free_mb=22000),
        ):
            status = _run(L.ensure_loaded(EngineType.FISH_S2_PRO_V2))

        self.assertEqual(status.state, L.EngineStageState.READY)
        # No start or stop should fire — the engine is already on stage.
        self.assertEqual(ctrl.starts, [])
        self.assertEqual(ctrl.stops, [])

    def test_swap_unloads_then_loads(self) -> None:
        ctrl = FakeController()
        ctrl.install()
        # Pre-resident: Voxtral READY.
        L._status.engine = EngineType.VOXTRAL_TTS
        L._status.state = L.EngineStageState.READY
        L._status.loaded_at = time.time()

        with patch.object(
            L, "vram_probe", return_value=VramSnapshot(ok=True, total_mb=24000, used_mb=2000, free_mb=22000),
        ):
            status = _run(L.ensure_loaded(EngineType.FISH_S2_PRO_V2))

        self.assertEqual(status.state, L.EngineStageState.READY)
        self.assertEqual(status.engine, EngineType.FISH_S2_PRO_V2)
        # Old engine must have been stopped BEFORE the new one started.
        self.assertEqual(ctrl.stops, [EngineType.VOXTRAL_TTS])
        self.assertEqual(ctrl.starts, [EngineType.FISH_S2_PRO_V2])


class TestVramGate(LifecycleTestBase):

    def test_refuses_load_when_below_floor(self) -> None:
        ctrl = FakeController()
        ctrl.install()

        # 8 GB free is below Fish's 14 GB floor.
        with patch.object(
            L, "vram_probe", return_value=VramSnapshot(ok=True, total_mb=24000, used_mb=16000, free_mb=8000),
        ):
            status = _run(L.ensure_loaded(EngineType.FISH_S2_PRO_V2))

        self.assertEqual(status.state, L.EngineStageState.FAILED)
        self.assertIn("VRAM pre-flight", status.reason)
        # We must NOT have asked the controller to start anything.
        self.assertEqual(ctrl.starts, [])

    def test_probe_failure_is_graceful_proceed(self) -> None:
        """When nvidia-smi can't be probed at all, we proceed with the load
        rather than refuse — the engine itself will fail clean if it
        genuinely can't fit, but we don't want to block on a flaky probe.
        """
        ctrl = FakeController()
        ctrl.install()

        with patch.object(
            L, "vram_probe", return_value=VramSnapshot(ok=False, reason="probe failed"),
        ):
            status = _run(L.ensure_loaded(EngineType.FISH_S2_PRO_V2))

        self.assertEqual(status.state, L.EngineStageState.READY)
        self.assertEqual(ctrl.starts, [EngineType.FISH_S2_PRO_V2])


class TestIdleEviction(LifecycleTestBase):

    def test_evicts_after_threshold(self) -> None:
        ctrl = FakeController()
        ctrl.install()
        # Resident engine that has been idle longer than the threshold.
        L._status.engine = EngineType.FISH_S2_PRO_V2
        L._status.state = L.EngineStageState.READY
        L._status.loaded_at = time.time() - 1000
        L._status.last_request_at = time.time() - 1000  # 16+ min ago

        _run(L.evict_idle())

        self.assertEqual(ctrl.stops, [EngineType.FISH_S2_PRO_V2])
        self.assertEqual(L._status.state, L.EngineStageState.IDLE)
        self.assertIsNone(L._status.engine)

    def test_does_not_evict_recent_traffic(self) -> None:
        ctrl = FakeController()
        ctrl.install()
        L._status.engine = EngineType.FISH_S2_PRO_V2
        L._status.state = L.EngineStageState.READY
        L._status.last_request_at = time.time()  # just now

        _run(L.evict_idle())

        # Nothing should have been stopped.
        self.assertEqual(ctrl.stops, [])
        self.assertEqual(L._status.state, L.EngineStageState.READY)


class TestLoadFailureSurfaces(LifecycleTestBase):

    def test_failed_start_yields_failed_state(self) -> None:
        ctrl = FakeController(start_returns=False)
        ctrl.install()

        with patch.object(
            L, "vram_probe", return_value=VramSnapshot(ok=True, total_mb=24000, used_mb=2000, free_mb=22000),
        ):
            status = _run(L.ensure_loaded(EngineType.FISH_S2_PRO_V2))

        self.assertEqual(status.state, L.EngineStageState.FAILED)
        self.assertIn("returned False", status.reason)

    def test_unhealthy_after_start_yields_failed(self) -> None:
        ctrl = FakeController(healthy_after_start=False)
        ctrl.install()

        with patch.object(
            L, "vram_probe", return_value=VramSnapshot(ok=True, total_mb=24000, used_mb=2000, free_mb=22000),
        ):
            # Tight timeout so the health-poll loop doesn't burn 60s.
            status = _run(L.ensure_loaded(EngineType.FISH_S2_PRO_V2, timeout_s=3.0))

        self.assertEqual(status.state, L.EngineStageState.FAILED)
        self.assertIn("never returned True", status.reason)


if __name__ == "__main__":
    unittest.main()
