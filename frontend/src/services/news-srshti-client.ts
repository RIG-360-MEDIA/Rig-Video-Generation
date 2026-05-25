/**
 * news-srshti-client.ts
 * ────────────────────
 * Typed browser client for the News Srshti FastAPI backend.
 *
 * Backend URL comes from `NEXT_PUBLIC_NEWSRSHTI_URL` (new, preferred) with
 * fallback to the legacy `NEXT_PUBLIC_VOICEFORGE_URL` (2026-05-25 rename
 * transition; legacy name is removed in a later rebrand phase). Set
 * either one in `.env.local` — new wins if both are present.
 */

import type {
  ActiveEngineInfo,
  CloneVoiceResponse,
  GenerateRequest,
  GenerateUnavailableDetail,
  GenerationResult,
  NewsSrshtiEngine,
  NewsSrshtiHealth,
  VoiceProfile,
} from "@/types/news-srshti";

// Read NEXT_PUBLIC_NEWSRSHTI_URL first (post-rename name), fall back to
// NEXT_PUBLIC_VOICEFORGE_URL (legacy). Trailing slash stripped so callers
// can safely concat "/health" etc. without a double slash.
const BASE =
  (process.env.NEXT_PUBLIC_NEWSRSHTI_URL ??
    process.env.NEXT_PUBLIC_VOICEFORGE_URL)?.replace(/\/$/, "") ??
  "http://localhost:8000";

export class NewsSrshtiError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "NewsSrshtiError";
    this.status = status;
    this.body = body;
  }
}

/**
 * If `err` is a 503 from /generate carrying our structured GPU-unavailable
 * payload, return the parsed detail. Otherwise return null.
 *
 * Use this in the UI layer to branch: if non-null and code is
 * GPU_ENGINES_UNAVAILABLE, show the wait/retry/draft modal. If null,
 * treat as a regular error.
 */
export function parseUnavailableDetail(
  err: unknown,
): GenerateUnavailableDetail | null {
  if (!(err instanceof NewsSrshtiError)) return null;
  if (err.status !== 503) return null;
  // FastAPI wraps the structured detail inside { detail: {...} }
  const body = err.body as { detail?: unknown } | null;
  const detail = body?.detail;
  if (
    detail &&
    typeof detail === "object" &&
    "code" in detail &&
    (detail as { code?: unknown }).code === "GPU_ENGINES_UNAVAILABLE"
  ) {
    return detail as GenerateUnavailableDetail;
  }
  if (
    detail &&
    typeof detail === "object" &&
    "code" in detail &&
    (detail as { code?: unknown }).code === "NO_ENGINE_AVAILABLE"
  ) {
    return detail as GenerateUnavailableDetail;
  }
  return null;
}

async function safeFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const r = await fetch(`${BASE}${path}`, {
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!r.ok) {
    let body: unknown;
    try {
      body = await r.json();
    } catch {
      body = await r.text().catch(() => null);
    }
    throw new NewsSrshtiError(
      `News Srshti ${r.status} ${r.statusText} on ${path}`,
      r.status,
      body,
    );
  }
  return r;
}

export async function getHealth(): Promise<NewsSrshtiHealth> {
  const r = await safeFetch("/health");
  return r.json();
}

export async function getEngines(): Promise<NewsSrshtiEngine[]> {
  const r = await safeFetch("/engines");
  return r.json();
}

export async function getVoices(): Promise<VoiceProfile[]> {
  const r = await safeFetch("/voices");
  return r.json();
}

// Resilience knobs for voice generation.
//
// A 3-minute spoken script generates at roughly real-time-factor 0.3 on
// Fish S2 Pro — meaning ~9 minutes of compute. We give each attempt 30
// minutes so even very long broadcasts finish without the frontend
// pulling the plug too early. Backend has its own timeout; the user can
// always click Cancel in the UI to bail out manually.
const GENERATE_TIMEOUT_MS = 1_800_000;     // 30 minutes per attempt
const GENERATE_RETRY_AFTER_MS = 2_000;

async function generateOnce(
  req: GenerateRequest,
  externalSignal?: AbortSignal,
): Promise<GenerationResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GENERATE_TIMEOUT_MS);

  // Bridge: if the caller aborts, propagate to our internal controller
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onAbort);

  try {
    const r = await fetch(`${BASE}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ output_format: "wav", ...req }),
      signal: controller.signal,
    });

    if (!r.ok) {
      let body: unknown;
      try {
        body = await r.json();
      } catch {
        body = await r.text().catch(() => null);
      }
      throw new NewsSrshtiError(
        `News Srshti generate failed: ${r.status}`,
        r.status,
        body,
      );
    }

    const blob = await r.blob();
    const blobUrl = URL.createObjectURL(blob);
    return {
      blobUrl,
      contentType: r.headers.get("content-type") ?? "audio/wav",
      bytes: blob.size,
      engineUsed: r.headers.get("x-engine-used") ?? "unknown",
      isDraft: (r.headers.get("x-is-draft") ?? "true") === "true",
      durationSeconds: Number(r.headers.get("x-duration-seconds") ?? 0),
      generationTime: Number(r.headers.get("x-generation-time") ?? 0),
      voiceProfile: r.headers.get("x-voice-profile") ?? req.profile_id,
      language: r.headers.get("x-language") ?? "unknown",
    };
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", onAbort);
  }
}

/**
 * Resilient generateSpeech.
 *
 *   - 30-minute timeout per attempt (Fish S2 Pro is ~0.3× real-time;
 *     a 3-minute audio script needs ~9 minutes of compute)
 *   - SMART retry: only auto-retries when the first attempt failed FAST
 *     (under 2 minutes). Long-running requests that fail late won't be
 *     auto-retried — doubling a 14-minute wait is destructive to the user.
 *   - Caller-supplied AbortSignal lets the user cancel an in-flight request
 *   - Throws on 4xx (bad input — retry won't help)
 *   - Throws AbortError if the caller cancels (caller should distinguish this
 *     from a real failure)
 */
const QUICK_FAIL_THRESHOLD_MS = 120_000; // 2 minutes

export async function generateSpeech(
  req: GenerateRequest,
  signal?: AbortSignal,
): Promise<GenerationResult> {
  const startedAt = Date.now();
  try {
    return await generateOnce(req, signal);
  } catch (err) {
    // User cancellation — do NOT retry
    if (signal?.aborted) throw err;

    const elapsedMs = Date.now() - startedAt;
    const status =
      err instanceof NewsSrshtiError ? err.status : 0;
    const networkOr5xx = status === 0 || status >= 500;

    // Never auto-retry the structured "GPU engines unavailable" 503 — that
    // payload is user-actionable (wait / retry manually / opt in to draft).
    // Silently retrying would defeat the explicit-consent design.
    const isGpuUnavailable = parseUnavailableDetail(err) !== null;

    // Auto-retry ONLY if the failure was quick (transient blip) AND retryable
    // AND not the user-actionable GPU-unavailable case.
    // If we already burned 14 minutes on the first attempt, retrying would
    // just double the wait; surface the failure now so the user can act.
    const eligibleForRetry =
      networkOr5xx &&
      elapsedMs < QUICK_FAIL_THRESHOLD_MS &&
      !isGpuUnavailable;

    if (!eligibleForRetry) throw err;

    await new Promise((r) => setTimeout(r, GENERATE_RETRY_AFTER_MS));
    return await generateOnce(req, signal);
  }
}

// ─── Voice cloning ───────────────────────────────────────────────────────────

const UPLOAD_TIMEOUT_MS = 60_000;
const UPLOAD_RETRY_AFTER_MS = 1_500;

async function uploadOnce(
  profileId: string,
  file: File,
  generateSample: boolean,
): Promise<CloneVoiceResponse> {
  const form = new FormData();
  form.append("profile_id", profileId);
  form.append("audio_file", file);
  form.append("generate_sample", String(generateSample));

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const r = await fetch(`${BASE}/clone-voice`, {
      method: "POST",
      body: form,
      signal: controller.signal,
    });
    if (!r.ok) {
      let body: unknown;
      try {
        body = await r.json();
      } catch {
        body = await r.text().catch(() => null);
      }
      throw new NewsSrshtiError(
        `Upload failed: ${r.status}`,
        r.status,
        body,
      );
    }
    return r.json();
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Resilient reference-audio upload. One auto-retry on network / 5xx.
 */
export async function uploadReferenceAudio(
  profileId: string,
  file: File,
  generateSample: boolean = true,
): Promise<CloneVoiceResponse> {
  try {
    return await uploadOnce(profileId, file, generateSample);
  } catch (err) {
    const status = err instanceof NewsSrshtiError ? err.status : 0;
    const retryable = status === 0 || status >= 500;
    if (!retryable) throw err;
    await new Promise((r) => setTimeout(r, UPLOAD_RETRY_AFTER_MS));
    return await uploadOnce(profileId, file, generateSample);
  }
}

export async function deleteReferenceAudio(profileId: string): Promise<void> {
  await safeFetch(`/voices/${profileId}/reference-audio`, { method: "DELETE" });
}

/** Direct URL to the stored reference WAV (for playback). */
export function getReferenceAudioUrl(profileId: string): string {
  return `${BASE}/voices/${profileId}/reference-audio`;
}

/** Which engine the backend would route a request to right now for this profile. */
export async function getActiveEngine(
  profileId: string,
): Promise<ActiveEngineInfo> {
  const r = await safeFetch(`/voices/${profileId}/active-engine`);
  return r.json();
}

// ─── On-demand engine pre-warm ───────────────────────────────────────────────

/**
 * Possible response statuses from POST /prewarm. The shape mirrors the
 * backend's PrewarmResponse model.
 */
export type PrewarmStatus = "ready" | "failed" | "disabled";

export interface PrewarmResult {
  status: PrewarmStatus;
  engine: string | null;
  reason: string | null;
}

/**
 * Ask the backend to bring a TTS engine on stage in advance of a
 * /generate call. Used by the Voice scene the moment the user picks
 * voice intent (cloned-vs-preset, library voice, etc.) so engine
 * cold-start overlaps with the user's reading / editing time.
 *
 * The call is safe in every deployment:
 *   - When the on-demand lifecycle is enabled on the backend, this
 *     actually triggers a load. The UI shows "Warming up…" while in
 *     flight and the next /generate sees zero cold-start.
 *   - When the lifecycle is disabled (legacy always-on engines), the
 *     backend returns status='disabled' immediately. The UI suppresses
 *     the warming indicator in that case — no observable difference.
 *
 * NEVER throws. Network failures resolve to a synthetic
 * { status: "failed", reason: ... } so callers don't need a try/catch.
 *
 * @param engine The engine identifier, matching the backend EngineType
 *   enum values: 'fish_s2_pro_v2' | 'voxtral_tts' | 'xtts_v2'.
 *   Edge TTS doesn't need warming and shouldn't be passed.
 * @param signal Caller-supplied AbortSignal for cancellation (e.g. if
 *   the user switches voice mid-warmup, the previous prewarm can be
 *   aborted to avoid wasting a load on the wrong engine).
 */
export async function prewarmEngine(
  engine: string,
  signal?: AbortSignal,
): Promise<PrewarmResult> {
  // Per-attempt cap. Voxtral takes ~30 s cold; we give 45 s of slack.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 50_000);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);

  try {
    const r = await fetch(`${BASE}/prewarm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ engine, timeout_s: 45 }),
      signal: controller.signal,
    });

    if (!r.ok) {
      return {
        status: "failed",
        engine,
        reason: `prewarm HTTP ${r.status}`,
      };
    }
    const body = (await r.json()) as PrewarmResult;
    return body;
  } catch (err) {
    return {
      status: "failed",
      engine,
      reason:
        err instanceof Error
          ? err.message
          : "prewarm threw a non-Error value",
    };
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener("abort", onAbort);
  }
}

export { BASE as NEWS_SRSHTI_BASE };
