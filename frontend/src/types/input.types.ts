/**
 * input.types.ts
 *
 * Owns every type related to how a user provides raw story information.
 * All five input methods are represented as a discriminated union on `method`.
 * Import `RawUserInput` and narrow on `method` to get the correct shape.
 */

import type {
  NEWS_CATEGORIES,
  SCRIPT_TONES,
  ANCHOR_FORMATS,
  SCRIPT_DURATIONS,
  AudienceScope,
} from "@/lib/constants";
import type { ClipConfig } from "./script.types";
// Re-exported so the @/types barrel can expose it to the rest of the codebase.
export type { AudienceScope } from "@/lib/constants";
import type { QAAnswer } from "./qa.types";

// ─── Primitive union types derived from constants ──────────────────────────

/** One of the five ways a user can provide story information. */
export type InputMethod = "text" | "voice" | "document" | "template" | "idea";

/** News category — values are kept in sync with NEWS_CATEGORIES constant. */
export type NewsCategory = (typeof NEWS_CATEGORIES)[number];

/** Script tone — values are kept in sync with SCRIPT_TONES constant. */
export type ScriptTone = (typeof SCRIPT_TONES)[number];

/** Anchor presentation format — values kept in sync with ANCHOR_FORMATS. */
export type AnchorFormat = (typeof ANCHOR_FORMATS)[number];

/** Script output language. */
export type ScriptLanguage = "english" | "hindi" | "hinglish";

/** Target duration in seconds as a string key — matches SCRIPT_DURATIONS values. */
export type ScriptDuration = (typeof SCRIPT_DURATIONS)[number]["value"];

// ─── Input type per method ─────────────────────────────────────────────────

/** User typed or pasted a raw text brain dump. */
export interface TextInput {
  method: "text";
  content: string;
  language: ScriptLanguage;
}

/** User provided an audio recording. The file has already been transcribed. */
export interface VoiceInput {
  method: "voice";
  transcript: string;
  originalLanguage: string;
  durationSeconds: number;
  language: ScriptLanguage;
}

/** User uploaded a document. The file has already been parsed to text. */
export interface DocumentInput {
  method: "document";
  extractedText: string;
  fileName: string;
  fileType: "pdf" | "docx" | "txt";
  language: ScriptLanguage;
}

/** User selected a saved recurring story template and filled its fields. */
export interface TemplateInput {
  method: "template";
  templateId: string;
  templateName: string;
  filledFields: Record<string, string>;
  language: ScriptLanguage;
}

/** User described a vague idea, optionally supplemented by a Q&A session. */
export interface IdeaInput {
  method: "idea";
  ideaText: string;
  qaAnswers: QAAnswer[];
  language: ScriptLanguage;
}

// ─── Discriminated union — narrow on `method` ─────────────────────────────

/**
 * The complete raw input from the user, regardless of how it was provided.
 * Discriminated on `method` — TypeScript narrows to the correct shape
 * inside any `if (input.method === "text")` or `switch (input.method)` block.
 */
export type RawUserInput =
  | TextInput
  | VoiceInput
  | DocumentInput
  | TemplateInput
  | IdeaInput;

// ─── Script preferences and submission ────────────────────────────────────

/** User-selected generation preferences applied to any input type. */
export interface ScriptPreferences {
  duration: ScriptDuration;
  tone: ScriptTone;
  anchorFormat: AnchorFormat;
  category: NewsCategory;
  audienceScope?: AudienceScope;
}

/** The complete payload the client sends to start a script generation job. */
export interface UserSubmission {
  id: string;
  input: RawUserInput;
  preferences: ScriptPreferences;
  submittedAt: string;
  /** Optional clip configuration (Mode A — before generation). */
  clips?: ClipConfig[];
}
