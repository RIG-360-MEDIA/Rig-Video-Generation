/**
 * pipeline.types.ts
 *
 * Owns every type for the internal two-layer AI pipeline.
 *
 * ALL TYPES IN THIS FILE ARE SERVER-SIDE ONLY.
 * They must never be serialized and sent to the client in raw form.
 * The MasterPrompt in particular must never appear in any API response.
 */

import type { ScriptPreferences } from "./input.types";

// ─── Extracted story structure ─────────────────────────────────────────────

/**
 * A direct quote from a named source within the story.
 * @internal Server-side only — never exposed to client.
 */
export interface Quote {
  text: string;
  attribution: string;
  isVerified: boolean;
}

/**
 * A Sound-On-Tape block — a section where a source speaks on camera.
 * @internal Server-side only — never exposed to client.
 */
export interface SOTCue {
  speakerName: string;
  speakerTitle: string;
  introLine: string;
  duration?: number;
}

/**
 * The structured journalistic data Layer 1 (Prompt Architect) extracts
 * from the user's raw input before assembling the Master Prompt.
 * `missingFields` lists every 5W element not provided — these fields
 * are explicitly marked "do not fabricate" in the Master Prompt.
 * @internal Server-side only — never exposed to client.
 */
export interface ExtractedStoryData {
  who: string;
  what: string;
  where: string;
  when: string;
  why: string;
  how: string;
  primaryAngle: string;
  availableQuotes: Quote[];
  brollSuggestions: string[];
  sotCues: SOTCue[];
  backgroundContext?: string;
  missingFields: string[];
}

// ─── Master Prompt ─────────────────────────────────────────────────────────

/**
 * The complete internal brief passed from Layer 1 to Layer 2.
 * Assembled entirely on the server. Never sent to the client.
 * Never logged. Exists only in server memory during request processing.
 *
 * `fabricationWarning` is always populated when `missingFields` is non-empty.
 * `qualityBar` is a fixed string baked into every prompt to enforce output standard.
 * @internal Server-side only — never exposed to client.
 */
export interface MasterPrompt {
  storyData: ExtractedStoryData;
  preferences: ScriptPreferences;
  wordBudget: number;
  qualityBar: string;
  fabricationWarning: string;
  assembledAt: string;
}

// ─── Pipeline state ────────────────────────────────────────────────────────

/**
 * The current stage of the generation pipeline.
 * @internal Server-side only — never exposed to client.
 */
export type PipelineStage =
  | "idle"
  | "extracting"
  | "assembling"
  | "generating"
  | "complete"
  | "error";

/**
 * Machine-readable error codes for pipeline failures.
 * Used to determine whether the client should retry or surface a user error.
 * @internal Server-side only — never exposed to client.
 */
export type PipelineErrorCode =
  | "EXTRACTION_FAILED"
  | "ASSEMBLY_FAILED"
  | "GENERATION_FAILED"
  | "API_UNAVAILABLE"
  | "RATE_LIMIT_EXCEEDED"
  | "INVALID_INPUT"
  | "INSUFFICIENT_DATA";

/**
 * A pipeline error with enough context to drive retry logic and user messaging.
 * @internal Server-side only — never exposed to client.
 */
export interface PipelineError {
  code: PipelineErrorCode;
  message: string;
  stage: PipelineStage;
  retryable: boolean;
}

/**
 * The result returned after any pipeline stage completes or fails.
 * @internal Server-side only — never exposed to client.
 */
export interface PipelineResult {
  stage: PipelineStage;
  success: boolean;
  error?: PipelineError;
}
