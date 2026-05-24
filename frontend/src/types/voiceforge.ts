/**
 * VoiceForge type definitions — mirror the FastAPI Pydantic schemas
 * served by the TTS backend (typically TRIJYA-7 over Tailscale).
 *
 * Keep in sync with VoiceForge's `server/main.py` and `client/lib/types.ts`.
 */

export type EngineStatus = "available" | "unavailable" | "not_built" | "error";

export interface VoiceForgeEngine {
  engine_type: string;
  status: EngineStatus;
  is_available: boolean;
  supports_cloning: boolean;
  supported_languages: string[];
  error: string | null;
}

export type VoiceLanguage = "en" | "hi" | "hinglish";
export type VoiceGender = "male" | "female";
export type OutputFormat = "wav" | "mp3";

export interface VoiceProfile {
  profile_id: string;
  display_name: string;
  language: VoiceLanguage;
  gender: VoiceGender;
  engine_preference: string[];
  reference_audio_filename: string;
  speaking_rate: number;
  style: string;
  description: string;
  phase_available: number;
  cloning_enabled: boolean;
  reference_audio_exists: boolean;
  reference_audio_uploaded_at?: string | null;
  seed?: number;
}

export interface GenerateRequest {
  text: string;
  profile_id: string;
  output_format?: OutputFormat;
  speaking_rate?: number;
  /**
   * When true, the backend MUST route to a cloning-capable engine
   * (Fish S2 Pro v2 or XTTS v2) and SKIP preset-only engines (Voxtral,
   * Edge TTS). Use this whenever the user picked a library voice — it
   * guarantees their cloned reference is actually used.
   *
   * When omitted/false, the backend follows the profile's normal
   * engine_preference chain (which for Hindi puts Voxtral preset first
   * — appropriate only for the "Quick voiceover" path).
   */
  require_cloning?: boolean;
}

/**
 * The /generate endpoint returns audio bytes (FileResponse) with metadata in
 * response headers. We surface those headers as a typed result alongside the
 * blob URL the browser can play.
 */
export interface GenerationResult {
  blobUrl: string;
  contentType: string;
  bytes: number;
  engineUsed: string;
  isDraft: boolean;
  durationSeconds: number;
  generationTime: number;
  voiceProfile: string;
  language: string;
}

export interface VoiceForgeHealth {
  status: string;
  phase: number;
  uptime_seconds: number;
  started_at: string;
  version: string;
}

// ─── Voice cloning ───────────────────────────────────────────────────────────
export interface CloneVoiceResponse {
  success: boolean;
  profile_id: string;
  reference_audio_saved: boolean;
  duration_seconds: number;
  sample_rate?: number;
  warnings: string[];
  sample_generated: boolean;
  sample_audio_path?: string;
  sample_engine_used?: string;
  message: string;
  error?: string;
}

// ─── Live "active engine" inspection per profile ─────────────────────────────
export interface ActiveEngineInfo {
  profile_id: string;
  active_engine: string;
  mode: string;
  reason: string;
}

// ─── Generation history (lives in localStorage) ──────────────────────────────
export interface GenerationHistory {
  id: string;
  timestamp: string;
  profile_id: string;
  profile_display_name: string;
  language: string;
  text_preview: string;
  engine_used: string;
  is_draft: boolean;
  duration_seconds: number;
  file_size_bytes: number;
  generation_time_ms: number;
}
