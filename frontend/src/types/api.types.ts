/**
 * api.types.ts
 *
 * Owns every API request and response contract for all Next.js API routes.
 * Every route handler must accept and return types defined here.
 * No business logic — only shapes.
 */

import type { RawUserInput, ScriptPreferences, UserSubmission } from "./input.types";
import type { QAQuestion } from "./qa.types";
import type {
  GeneratedScript,
  ScriptRevisionRequest,
  ExportFormat,
  ClipConfig,
} from "./script.types";

// ─── Generic response wrapper ──────────────────────────────────────────────

/**
 * Standard envelope for every API response in the application.
 * On success: `success: true`, `data` is present, `error` is absent.
 * On failure: `success: false`, `error` is present, `data` is absent.
 */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: ApiError;
  timestamp: string;
}

/**
 * Structured error payload included in any failed ApiResponse.
 * `details` carries developer-facing context and is never shown raw to users.
 */
export interface ApiError {
  code: string;
  message: string;
  details?: string;
}

// ─── Audio transcription ───────────────────────────────────────────────────

/** POST /api/transcribe — body shape. */
export interface TranscribeAudioRequest {
  audioBase64: string;
  mimeType: string;
  language?: string;
}

/** POST /api/transcribe — success data shape. */
export interface TranscribeAudioResponse {
  transcript: string;
  detectedLanguage: string;
  durationSeconds: number;
  confidence: number;
}

// ─── Document parsing ──────────────────────────────────────────────────────

/** POST /api/parse-document — body shape. */
export interface ParseDocumentRequest {
  fileBase64: string;
  fileName: string;
  mimeType: string;
}

/** POST /api/parse-document — success data shape. */
export interface ParseDocumentResponse {
  extractedText: string;
  pageCount?: number;
  wordCount: number;
}

// ─── Script generation ─────────────────────────────────────────────────────

/** POST /api/generate-script — body shape. */
export interface GenerateScriptRequest {
  submission: UserSubmission;
}

/** POST /api/generate-script — success data shape. */
export interface GenerateScriptResponse {
  script: GeneratedScript;
  processingTimeMs: number;
  contentSufficiency?: { sufficient: boolean; warningMessage: string | null };
}

// ─── Script revision ───────────────────────────────────────────────────────

/** POST /api/revise-script — body shape. */
export interface ReviseScriptRequest {
  revision: ScriptRevisionRequest;
  currentScript: GeneratedScript;
  originalSubmission: UserSubmission;
}

/** POST /api/revise-script — success data shape. */
export interface ReviseScriptResponse {
  script: GeneratedScript;
  processingTimeMs: number;
}

// ─── Q&A question generation ───────────────────────────────────────────────

/** POST /api/questions — body shape. */
export interface GetQuestionsRequest {
  input: RawUserInput;
  preferences: ScriptPreferences;
}

/** POST /api/questions — success data shape. */
export interface GetQuestionsResponse {
  questions: QAQuestion[];
  estimatedCompletionMinutes: number;
  minimumRequiredCount: number;
}

// ─── Clip insertion (Mode B — post-generation) ────────────────────────────

/** POST /api/insert-clips — body shape. */
export interface InsertClipsRequest {
  script: GeneratedScript;
  clips: ClipConfig[];
}

/** POST /api/insert-clips — success data shape. */
export interface InsertClipsResponse {
  script: GeneratedScript;
}

// ─── Script export ─────────────────────────────────────────────────────────

/** POST /api/export-script — body shape. */
export interface ExportScriptRequest {
  script: GeneratedScript;
  format: ExportFormat;
  includeSegmentLabels: boolean;
  includeTimestamps: boolean;
}

/** POST /api/export-script — success data shape. */
export interface ExportScriptResponse {
  fileBase64: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
}

