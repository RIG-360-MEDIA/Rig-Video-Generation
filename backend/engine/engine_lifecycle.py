"""
engine_lifecycle.py — On-demand engine lifecycle manager.

Replaces the legacy "always-on" model (Fish + Voxtral both pinned in VRAM
via Windows scheduled tasks) with a "single engine on stage, loaded on
demand" model. The motivation, costs, and trade-offs are documented in
``docs/on-demand-engine-lifecycle.md``.

What this module owns:

  • A class-level state machine for *which* engine, if any, is currently
    resident in VRAM. Only one engine at a time. Switching engines (e.g.
    Fish → Voxtral) is an explicit unload-then-load transition.

  • An asyncio.Lock so concurrent requests cannot interleave a half-load
    of one engine on top of a still-running other engine.

  • A pre-flight VRAM gate (via :mod:`vram_probe`) that refuses to load
    an engine the GPU can't fit. When VRAM is tight, callers can hint
    a smaller-engine preference (e.g. XTTS instead of Fish).

  • An idle eviction loop: a background asyncio task that unloads the
    resident engine after ``LIFECYCLE_IDLE_SECONDS`` of no requests, so
    News Srshti is a polite GPU tenant on the shared TRIJYA-7 card.

What this module DOES NOT own:

  • The engine objects themselves (:mod:`engine_factory` still builds
    them via lazy import). This module only orchestrates load/unload
    *of those engines' underlying server processes* — the in-process
    Python object stays around between cycles, only the GPU memory
    behind it (the WSL2 server processes) is reclaimed.

  • The actual subprocess control of the WSL2 servers. That belongs in
    a future ``engine_subprocess.py`` shim that talks to the Windows
    Task Scheduler or `wsl exec`. This module defines the protocol
    (start / stop / health-poll) and a no-op default; integrators wire
    in the real shim by setting :func:`set_subprocess_controller`.

Feature flag:
    The whole module is dormant unless ``ON_DEMAND_LIFECYCLE_ENABLED``
    is True (default False). When dormant, :func:`ensure_loaded` and
    :func:`idle_loop` are no-ops — observable behaviour is identical to
    the legacy always-on model. This lets the code ship to TRIJYA-7
    alongside the existing scheduled tasks without changing anything
    until the flag is flipped after live verification.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass
from enum import Enum
from typing import Awaitable, Callable, Dict, Optional

from config import get_settings
from engine.base_engine import EngineType
from engine.vram_probe import VramSnapshot, probe as vram_probe

logger = logging.getLogger(__name__)


# ── State model ────────────────────────────────────────────────────────────


class EngineStageState(str, Enum):
    """The lifecycle state for an engine slot.

    Only one engine can be in LOADING / READY / GENERATING at a time —
    that constraint is enforced by the module-level lock, not by the enum.
    """

    IDLE = "idle"             # nothing on stage, GPU mostly free
    LOADING = "loading"       # subprocess starting, waiting for /health
    READY = "ready"           # engine is up; no active generation
    GENERATING = "generating" # /generate in progress
    UNLOADING = "unloading"   # SIGTERM sent, waiting for process exit
    FAILED = "failed"         # last load attempt failed; idle for retry


@dataclass
class StageStatus:
    """Snapshot of the current stage, safe to return from /engines."""

    engine: Optional[EngineType]
    state: EngineStageState
    loaded_at: Optional[float]
    last_request_at: Optional[float]
    reason: str = ""


# ── Subprocess controller protocol ────────────────────────────────────────


@dataclass
class SubprocessController:
    """Caller-provided shim for starting and stopping WSL2 engine servers.

    Each callback is an async function returning True on success. They are
    expected to be idempotent — calling ``start`` when the process is
    already running should be a fast no-op that returns True.

    The default implementation (returned by :func:`set_subprocess_controller`
    when called with None) succeeds without doing anything, which is the
    correct behaviour when the lifecycle feature flag is OFF.
    """

    start: Callable[[EngineType], Awaitable[bool]]
    stop: Callable[[EngineType], Awaitable[bool]]
    is_healthy: Callable[[EngineType], Awaitable[bool]]


async def _noop_start(_engine: EngineType) -> bool:
    return True


async def _noop_stop(_engine: EngineType) -> bool:
    return True


async def _noop_health(_engine: EngineType) -> bool:
    return True


_DEFAULT_CONTROLLER = SubprocessController(
    start=_noop_start,
    stop=_noop_stop,
    is_healthy=_noop_health,
)


# ── Module state ──────────────────────────────────────────────────────────


# The single source of truth for what's on stage.
_status: StageStatus = StageStatus(
    engine=None,
    state=EngineStageState.IDLE,
    loaded_at=None,
    last_request_at=None,
)

# Stage lock — serialises every load / unload / generate transition. Held
# for the *entire* load (8–30 s) so a second concurrent /generate cannot
# start a different engine in parallel. Generation itself does NOT hold
# the lock — only the state transition and the engine swap do.
_stage_lock = asyncio.Lock()

# The subprocess controller is injected by ``main.py`` at startup. Until
# it is set, all start/stop/health calls succeed silently — which means
# the lifecycle manager is a no-op for development hosts that don't have
# WSL2 engines to drive.
_controller: SubprocessController = _DEFAULT_CONTROLLER

# Per-engine VRAM floors — cached at module load so we don't refetch
# settings on every request. Refresh by reloading the module if you
# need to.
_VRAM_FLOORS_MB: Dict[EngineType, int] = {}


def _refresh_vram_floors() -> None:
    """Re-read the per-engine VRAM floor settings from config."""
    s = get_settings()
    _VRAM_FLOORS_MB[EngineType.FISH_S2_PRO_V2] = s.LIFECYCLE_FISH_MIN_FREE_MB
    _VRAM_FLOORS_MB[EngineType.VOXTRAL_TTS] = s.LIFECYCLE_VOXTRAL_MIN_FREE_MB
    _VRAM_FLOORS_MB[EngineType.XTTS_V2] = s.LIFECYCLE_XTTS_MIN_FREE_MB


_refresh_vram_floors()


# ── Public API ────────────────────────────────────────────────────────────


def set_subprocess_controller(
    controller: Optional[SubprocessController],
) -> None:
    """Install the start/stop/health shim. Pass None to reset to no-op."""
    global _controller
    _controller = controller if controller is not None else _DEFAULT_CONTROLLER


def get_status() -> StageStatus:
    """Return the current stage status (for /engines and debugging)."""
    return StageStatus(
        engine=_status.engine,
        state=_status.state,
        loaded_at=_status.loaded_at,
        last_request_at=_status.last_request_at,
        reason=_status.reason,
    )


def is_enabled() -> bool:
    """True when ON_DEMAND_LIFECYCLE_ENABLED is set in config."""
    return get_settings().ON_DEMAND_LIFECYCLE_ENABLED


async def ensure_loaded(
    engine: EngineType,
    *,
    timeout_s: float = 60.0,
) -> StageStatus:
    """Guarantee ``engine`` is the one on stage.

    Transitions (under stage lock):
      • If already READY/GENERATING with ``engine`` → no-op, updates
        last_request_at and returns.
      • If READY/GENERATING with a DIFFERENT engine → unload it, then
        VRAM-gate, then load ``engine``.
      • If IDLE → VRAM-gate then load ``engine``.

    When the lifecycle feature flag is OFF, this is a no-op (the legacy
    always-on engines are assumed already running). Callers can therefore
    sprinkle ``ensure_loaded`` throughout the API without breaking the
    legacy deployment.

    Args:
        engine: Which engine to make resident.
        timeout_s: Hard cap on the full transition (unload + load +
            health-poll). Generous default — Voxtral cold-starts in
            ~30 s and Fish in ~8 s.

    Returns:
        The status AFTER the transition completes. Caller can inspect
        ``state`` to confirm READY before proceeding.

    Raises:
        Never. On any failure, returns a status with state=FAILED and
        ``reason`` describing what went wrong; the caller decides what
        to do (typically fall through to the engine_factory chain).
    """
    if not is_enabled():
        # Feature flag OFF — pretend everything is fine and let the
        # legacy always-on engines handle the request.
        _status.last_request_at = time.time()
        return get_status()

    deadline = time.monotonic() + timeout_s

    async with _stage_lock:
        _status.last_request_at = time.time()

        # Already on stage with the right engine?
        if (
            _status.engine == engine
            and _status.state in (EngineStageState.READY, EngineStageState.GENERATING)
        ):
            logger.debug("ensure_loaded: %s already READY, no-op", engine.value)
            return get_status()

        # Different engine resident? Unload it first.
        if (
            _status.engine is not None
            and _status.engine != engine
            and _status.state in (EngineStageState.READY, EngineStageState.GENERATING, EngineStageState.LOADING)
        ):
            logger.info(
                "ensure_loaded: swapping engine %s → %s",
                _status.engine.value, engine.value,
            )
            await _unload_current(deadline)

        # VRAM pre-flight gate. Refuse the load only if probe says
        # definitively that the card cannot fit this engine — graceful
        # default (see vram_probe.has_enough_free) treats probe failure
        # as "go ahead".
        floor_mb = _VRAM_FLOORS_MB.get(engine)
        if floor_mb is not None:
            snap = vram_probe(timeout_s=3.0)
            if snap.ok and snap.free_mb < floor_mb:
                _set_failed(
                    f"VRAM pre-flight rejected {engine.value}: "
                    f"need {floor_mb} MB, only {snap.free_mb} MB free"
                )
                logger.warning(
                    "ensure_loaded: VRAM gate refused %s — %d MB free < %d MB floor",
                    engine.value, snap.free_mb, floor_mb,
                )
                return get_status()

        # Start the engine subprocess.
        await _load(engine, deadline)
        return get_status()


async def evict_idle() -> None:
    """If the current engine has been idle longer than the threshold,
    unload it. Safe to call as often as you like — it short-circuits
    quickly when no eviction is due.

    Intended to be driven by :func:`idle_loop` but exposed so tests and
    operational scripts can force an eviction immediately.
    """
    if not is_enabled():
        return
    if _status.engine is None or _status.state != EngineStageState.READY:
        return

    threshold = get_settings().LIFECYCLE_IDLE_SECONDS
    last = _status.last_request_at or 0.0
    if time.time() - last < threshold:
        return

    async with _stage_lock:
        # Re-check under the lock — another request may have just bumped
        # last_request_at.
        if _status.engine is None or _status.state != EngineStageState.READY:
            return
        if time.time() - (_status.last_request_at or 0.0) < threshold:
            return
        logger.info(
            "evict_idle: unloading %s after %.0fs of no traffic",
            _status.engine.value,
            time.time() - (_status.last_request_at or 0.0),
        )
        await _unload_current(deadline=time.monotonic() + 30.0)


async def idle_loop(poll_s: float = 30.0) -> None:
    """Background coroutine that calls :func:`evict_idle` every poll_s
    seconds. Wire it up in ``main.py`` on startup (and cancel it on
    shutdown) so idle eviction actually happens.

    Doing the loop here rather than in main.py keeps the policy local
    to the manager and makes the lifecycle module fully self-contained.
    """
    while True:
        try:
            await evict_idle()
        except Exception as exc:  # noqa: BLE001
            logger.exception("idle_loop tick raised: %s", exc)
        await asyncio.sleep(poll_s)


# ── Internal state transitions ────────────────────────────────────────────


def _set_failed(reason: str) -> None:
    _status.state = EngineStageState.FAILED
    _status.reason = reason
    _status.loaded_at = None


async def _unload_current(deadline: float) -> None:
    """Stop the resident engine's subprocess and update state.

    MUST be called with _stage_lock held. Never raises — failures are
    logged and state is forced back to IDLE so the next load attempt
    can proceed.
    """
    if _status.engine is None:
        _status.state = EngineStageState.IDLE
        return
    engine = _status.engine
    _status.state = EngineStageState.UNLOADING
    _status.reason = ""
    try:
        remaining = max(1.0, deadline - time.monotonic())
        ok = await asyncio.wait_for(_controller.stop(engine), timeout=remaining)
        if not ok:
            logger.warning("_unload_current: stop(%s) returned False", engine.value)
    except asyncio.TimeoutError:
        logger.warning("_unload_current: stop(%s) timed out", engine.value)
    except Exception as exc:  # noqa: BLE001
        logger.warning("_unload_current: stop(%s) raised: %s", engine.value, exc)

    _status.engine = None
    _status.loaded_at = None
    _status.state = EngineStageState.IDLE


async def _load(engine: EngineType, deadline: float) -> None:
    """Start the engine subprocess and wait for it to report healthy.

    MUST be called with _stage_lock held. State transitions on success:
    IDLE → LOADING → READY. On failure: IDLE → LOADING → FAILED.
    """
    _status.engine = engine
    _status.state = EngineStageState.LOADING
    _status.reason = ""
    _status.loaded_at = None

    # 1. Trigger the start.
    try:
        remaining = max(1.0, deadline - time.monotonic())
        started = await asyncio.wait_for(_controller.start(engine), timeout=remaining)
    except asyncio.TimeoutError:
        _set_failed(f"start({engine.value}) timed out")
        return
    except Exception as exc:  # noqa: BLE001
        _set_failed(f"start({engine.value}) raised: {exc}")
        return

    if not started:
        _set_failed(f"start({engine.value}) returned False")
        return

    # 2. Health-poll until ready or deadline. We re-check every second to
    # surface the eventual READY transition as fast as possible — engines
    # often become healthy several seconds before any conservative fixed
    # delay would expire.
    while time.monotonic() < deadline:
        try:
            healthy = await asyncio.wait_for(
                _controller.is_healthy(engine),
                timeout=2.0,
            )
        except (asyncio.TimeoutError, Exception):  # noqa: BLE001
            healthy = False
        if healthy:
            _status.state = EngineStageState.READY
            _status.loaded_at = time.time()
            _status.last_request_at = time.time()
            logger.info("_load: %s READY", engine.value)
            return
        await asyncio.sleep(1.0)

    _set_failed(f"is_healthy({engine.value}) never returned True before deadline")


__all__ = [
    "EngineStageState",
    "StageStatus",
    "SubprocessController",
    "set_subprocess_controller",
    "get_status",
    "is_enabled",
    "ensure_loaded",
    "evict_idle",
    "idle_loop",
]
