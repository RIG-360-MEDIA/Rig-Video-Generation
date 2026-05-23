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

export async function generateSpeech(
  req: GenerateRequest,
): Promise<GenerationResult> {
  const r = await fetch(`${BASE}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      output_format: "wav",
      ...req,
    }),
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
}

// ─── Voice cloning ───────────────────────────────────────────────────────────

export async function uploadReferenceAudio(
  profileId: string,
  file: File,
  generateSample: boolean = true,
): Promise<CloneVoiceResponse> {
  const form = new FormData();
  form.append("profile_id", profileId);
  form.append("audio_file", file);
  form.append("generate_sample", String(generateSample));

  const r = await fetch(`${BASE}/clone-voice`, {
    method: "POST",
    body: form,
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
