# On-Demand Engine Lifecycle — Architecture

> Status: **code-complete, feature flag OFF.** The lifecycle module ships in
> the backend (`engine/engine_lifecycle.py`) but is dormant until
> `ON_DEMAND_LIFECYCLE_ENABLED=true` is set on TRIJYA-7 and the live
> verification steps below have passed.

This document is the single source of truth for the on-demand engine
lifecycle work (Task #29). It covers what we're solving, the state
machine, the policy rules, the public protocol, and the rollout / rollback
plan.

---

## 1. The problem

TRIJYA-7's RTX 4090 (24 GB) is a **shared** GPU — other tenants on the
machine use it for unrelated workloads. The legacy News Srshti design
pins both Fish (~4 GB resident, ~14 GB peak) and Voxtral (~12 GB) via
Windows Scheduled Tasks, holding ~16 GB constantly even at idle. Two
consequences:

1. **The studio refuses to start** when another user has more than ~8 GB
   in use, because Fish + Voxtral can't both fit alongside the other
   workload.
2. **Long broadcasts OOM at peak.** A 3-minute Fish generation grows to
   ~14 GB on top of Voxtral's ~12 GB resident → 30 GB total → OOM on a
   24 GB card.

The fix is straightforward: **only the engine the current request needs
should be resident**. Peak VRAM falls from ~30 GB (impossible) to ~14 GB
(comfortable). Idle VRAM falls from ~16 GB to ~4 GB (driver only).

The cost is a one-time **cold-start per session per engine** (~8 s for
Fish, ~30 s for Voxtral). This is hidden inside the LLM script-generation
time (20–60 s), so the user never sees it.

---

## 2. The state machine

One engine occupies "the stage" at a time. The lifecycle manager tracks
state in `engine_lifecycle.py`:

```
       ┌───────────────────────────────────────┐
       │                                       │
       ▼                                       │ idle timer fires
   ┌────────┐  ensure_loaded   ┌──────────┐    │ (LIFECYCLE_IDLE_SECONDS)
   │  IDLE  │ ────────────────►│ LOADING  │    │
   └────────┘                  └──────────┘    │
       ▲                            │          │
       │                            │ health   │
       │ stop ok / process exit     ▼ ok       │
   ┌──────────┐                ┌──────────┐    │
   │UNLOADING │◄───────────────│  READY   │────┘
   └──────────┘  evict_idle    └──────────┘
       ▲                            │
       │                            │ /generate
       │                            ▼
       │   generation finishes  ┌──────────┐
       └────────────────────────│GENERATING│
                                └──────────┘

   (LOADING → FAILED on subprocess error or health-poll timeout;
    FAILED → LOADING on the next ensure_loaded retry)
```

Key invariants:

* Only one engine in `LOADING / READY / GENERATING / UNLOADING` at any
  moment. Enforced by a module-level `asyncio.Lock` held across every
  transition. Generation itself does NOT hold the lock — only the state
  transitions do — so a long-running request doesn't block parallel
  health checks.
* Engine **swap** is an explicit unload-then-load. There is no
  "load-then-unload" path that would briefly hold two engines in VRAM
  at once.
* When `ON_DEMAND_LIFECYCLE_ENABLED=false`, the entire module is a
  no-op: `ensure_loaded` returns immediately, `evict_idle` does nothing,
  the `idle_loop` task is never started.

---

## 3. Policy rules

### 3.1 VRAM pre-flight gate

Before any load, the manager calls `vram_probe.probe()` and compares
`free_mb` against the per-engine floor:

| Engine          | Floor (MB)              | Source of truth |
|-----------------|-------------------------|-----------------|
| Fish S2 Pro v2  | 14000 (`LIFECYCLE_FISH_MIN_FREE_MB`)    | Empirical peak on 3-min script |
| Voxtral TTS     | 12000 (`LIFECYCLE_VOXTRAL_MIN_FREE_MB`) | **Verified hard floor** — 0.4/0.45 utilisation both crash init |
| XTTS v2         | 5000  (`LIFECYCLE_XTTS_MIN_FREE_MB`)    | ~4 GB resident + ~1 GB cache headroom |
| Edge TTS        | (n/a)                                   | Cloud, no GPU |

If the probe runs cleanly AND free VRAM is below the floor, the load is
refused and the manager transitions to `FAILED`. The caller (typically
`engine_factory.get_engine_for_request`) falls through to the next
engine in the chain — XTTS if Fish was refused, Edge (if gated open) if
XTTS was refused.

**Probe failure** (nvidia-smi missing, timed out, unparseable) is treated
as "go ahead": we'd rather attempt the load and let the engine itself
fail clean than refuse pre-emptively on a flaky probe.

### 3.2 Idle eviction

A background `idle_loop` coroutine polls every 30 s. If the resident
engine has been READY (no `/generate` traffic) for longer than
`LIFECYCLE_IDLE_SECONDS` (default 300 = 5 min), it is gracefully
unloaded. The next request pays a cold-start in exchange for being
a polite tenant the rest of the time.

Tunable via env var; reasonable values:

* **180 s** — aggressive sharing, suitable for an actively-shared dev
  GPU
* **300 s** — default; tight enough between broadcasts, loose enough
  during iteration
* **600 s** — long solo sessions; minimises cold-starts

### 3.3 Engine swap during a session

When the user switches from "cloned English" (Fish) to "Quick Hindi
preset" (Voxtral), the manager:

1. Acquires the stage lock.
2. Sends `stop` to the current engine; waits for process exit.
3. Re-runs the VRAM pre-flight (the other tenant may have grabbed the
   freed memory in the interim).
4. If the gate passes, sends `start` for the new engine and polls
   `is_healthy` until READY or deadline.
5. Releases the lock.

Total swap time ≈ 3–5 s (stop) + 8–30 s (start) = ~10–35 s. This is
hidden inside the new script-gen call the user is making anyway.

### 3.4 Fallback semantics

The lifecycle manager **never decides** which engine to fall back to —
that policy lives in `engine_factory`. The lifecycle manager only ever
acts on an explicit `ensure_loaded(engine_X)` call. Callers wire the two
together like this:

```python
target = engine_factory.pick_engine(language, require_cloning, ...)
await engine_lifecycle.ensure_loaded(target)
result = await target.generate(request)
```

If `ensure_loaded` returns `FAILED`, the caller asks the factory for
the next-best engine and tries again. The same fallback ladder rules
from Task #31 apply (XTTS is a real fallback; Edge is gated behind
`allow_draft_fallback`).

---

## 4. Public protocol

### 4.1 `ensure_loaded(engine, *, timeout_s=60)`

Idempotent. Guarantees `engine` is the one on stage by the time it
returns. Never raises — returns a `StageStatus`; check `state == READY`
before trusting the engine is usable.

When the feature flag is OFF, returns immediately with whatever state
is current (which is always `IDLE` in legacy mode). The legacy
always-on engines handle the request.

### 4.2 `evict_idle()`

Force-check whether the idle timer has expired and unload if so. Wired
into the `idle_loop` background task; also callable from tests and ops
scripts.

### 4.3 `idle_loop(poll_s=30)`

Background coroutine. Wire it in `main.py`'s `on_event("startup")`
handler when the feature flag is enabled:

```python
@app.on_event("startup")
async def _start_lifecycle_loop():
    if engine_lifecycle.is_enabled():
        app.state.lifecycle_task = asyncio.create_task(engine_lifecycle.idle_loop())

@app.on_event("shutdown")
async def _stop_lifecycle_loop():
    task = getattr(app.state, "lifecycle_task", None)
    if task:
        task.cancel()
```

### 4.4 `set_subprocess_controller(controller)`

Inject the real start/stop/health shim. The default is a no-op (every
callback returns True) so the lifecycle module behaves correctly during
unit tests and on dev hosts that don't have WSL2 engines.

The real controller (`engine_subprocess.py`, **not yet written**) will:

* `start(engine)` — call `wsl` to launch the relevant `start_*.sh` or
  trigger the matching Windows Scheduled Task.
* `stop(engine)` — `pkill -TERM` the matching process inside WSL, then
  poll `pgrep` until exit (with a hard kill after grace period).
* `is_healthy(engine)` — TCP-poll the engine's port until /health
  returns 200 or times out.

---

## 5. Frontend integration

`POST /prewarm` exists today (Task #38), behind the same feature flag.
The frontend wires the call as soon as the user picks voice intent:

```typescript
// On the Compose scene, when the user clicks "Generate":
fetch("/prewarm", {
  method: "POST",
  body: JSON.stringify({ engine: "fish_s2_pro_v2" }),
});
// (concurrent with the LLM script-generation call)
```

The endpoint returns `{ status: "ready" | "failed" | "disabled" }`. The
frontend's UI is identical whether the call succeeds or returns
"disabled" — the engine warming becomes a no-op fallback when the
lifecycle feature flag is off, so the wiring is safe to ship today.

When the flag flips on, the existing call will start actually warming
engines in parallel with script-gen. No frontend redeploy needed.

---

## 6. Rollout plan

| Step | What | Risk | Verifies |
|------|------|------|----------|
| 1 | Recover TRIJYA-7 (`wsl --shutdown`, restart engines) | Low — known good baseline | Box is reachable; baseline behaviour unchanged |
| 2 | Deploy backend changes (code is already feature-flagged OFF) | **None** — flag default is False so observable behaviour is identical | Smoke-test today's UX changes (gender pill, fallback ladder, last-voice memory) |
| 3 | Run `python -m unittest tests.test_engine_factory_routing -v` on TRIJYA-7 | None | Policy invariants still pass on the deployment host |
| 4 | Implement `engine_subprocess.py` | Medium — touches Windows Task Scheduler / WSL | Each callback unit-tested with mocked subprocess |
| 5 | Set `ON_DEMAND_LIFECYCLE_ENABLED=true` in dev / a non-production session | Medium — first time the lifecycle code runs end-to-end | Single broadcast completes; idle eviction observed after 5 min |
| 6 | Disable the always-on Scheduled Tasks one at a time | High — last legacy fallback gone | Engine cold-start works under live load |
| 7 | Run a 3-minute Hindi cloned broadcast | This is THE goal | Pre-warm overlap visible in logs; no OOM; correct gendered grammar |

Steps 5 and 6 are reversible: turning the flag back off restores the
legacy behaviour immediately (assuming the Scheduled Tasks are
re-enabled).

---

## 7. Rollback

If anything goes wrong after step 5:

1. `ON_DEMAND_LIFECYCLE_ENABLED=false` in `.env`, restart backend.
2. Re-enable `VoiceForgeVoxtral` and `VoiceForgeFish` Scheduled Tasks.
3. The legacy always-on model is back. The lifecycle code is dormant.
4. Investigate, fix, repeat from step 5.

Because the feature flag is a hard gate inside every lifecycle entry
point (`ensure_loaded`, `evict_idle`, `idle_loop`), there is no code path
that can re-engage the lifecycle without the flag. Rollback is
genuinely a single env-var flip.

---

## 8. Open questions / future work

* **Predictive pre-warm.** Today the frontend pre-warms on the
  Generate-Script click. The earliest possible moment to start would be
  when the user picks voice intent (language + cloned/preset), giving
  the engine even more head start. Worth measuring once #29 is live to
  see whether the existing overlap is already large enough.

* **VRAM-aware engine pick.** `engine_factory` currently doesn't know
  about VRAM at routing time — the lifecycle manager's pre-flight gate
  is the only consumer. A future refinement: if probe shows
  `free_mb` between 5000 and 14000, route directly to XTTS without
  attempting Fish (saves one failed load attempt). Not required for
  v1.

* **Multi-tenant signalling.** Today we passively probe `nvidia-smi`. A
  future polite-tenant feature: if another tenant requests memory we're
  holding, voluntarily unload. Out of scope for v1.

* **Two-rail progress UI.** The "Warming engine…" lane in the frontend
  needs `GET /prewarm/status` to poll. Add when wiring the UX.
