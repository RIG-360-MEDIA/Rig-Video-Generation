/**
 * voiceforge-client.ts
 * ────────────────────
 * Typed browser client for the VoiceForge FastAPI backend.
 * Backend URL comes from `NEXT_PUBLIC_VOICEFORGE_URL` (.env.local).
 */

import type {
  ActiveEngineInfo,
  CloneVoiceResponse,
  GenerateRequest,
  GenerationResult,
  VoiceForgeEngine,
  VoiceForgeHealth,
  VoiceProfile,
} from "@/types/voiceforge";

const BASE =
  process.env.NEXT_PUBLIC_VOICEFORGE_URL?.replace(/\/$/, "") ??
  "http://localhost:8000";

class VoiceForgeError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "VoiceForgeError";
    this.status = status;
    this.body = body;
  }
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
    throw new VoiceForgeError(
      `VoiceForge ${r.status} ${r.statusText} on ${path}`,
      r.status,
      body,
    );
  }
  return r;
}

export async function getHealth(): Promise<VoiceForgeHealth> {
  const r = await safeFetch("/health");
  return r.json();
}

export async function getEngines(): Promise<VoiceForgeEngine[]> {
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
      throw new VoiceForgeError(
        `VoiceForge generate failed: ${r.status}`,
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
      err instanceof VoiceForgeError ? err.status : 0;
    const networkOr5xx = status === 0 || status >= 500;

    // Auto-retry ONLY if the failure was quick (transient blip) AND retryable.
    // If we already burned 14 minutes on the first attempt, retrying would
    // just double the wait; surface the failure now so the user can act.
    const eligibleForRetry =
      networkOr5xx && elapsedMs < QUICK_FAIL_THRESHOLD_MS;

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
      throw new VoiceForgeError(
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
    const status = err instanceof VoiceForgeError ? err.status : 0;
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

export { VoiceForgeError, BASE as VOICEFORGE_BASE };
