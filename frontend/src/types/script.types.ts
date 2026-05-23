/**
 * script.types.ts
 *
 * Owns every type related to the final script output the user sees,
 * interacts with, and exports. These types are safe to send to the client.
 */

import type {
  ScriptLanguage,
  NewsCategory,
  ScriptTone,
  AnchorFormat,
} from "./input.types";

// ─── Clip & timeline types ────────────────────────────────────────────────

/** The three clip types a journalist can insert into a broadcast timeline. */
export type ClipType = "broll" | "sot" | "package";

/**
 * A single clip configured by the journalist.
 * Clips are ADDITIVE — they never reduce the script word budget.
 * The script always gets its full word count; clip durations stack on top.
 */
export interface ClipConfig {
  id: string;
  type: ClipType;
  /** Short user-provided description, e.g. "Aerial shot of factory" */
  label: string;
  /** Duration of this clip in seconds. */
  durationSeconds: number;
  /**
   * Insert after this paragraph index (0-based).
   * e.g. 1 means "after the second paragraph".
   * If omitted, appended at end of script.
   */
  insertAfterParagraph?: number;
}

/** The five segment types that appear in a computed broadcast timeline. */
export type TimelineSegmentType =
  | "anchor-oncamera"
  | "anchor-narration"
  | "broll"
  | "sot"
  | "package";

/** A single segment in the computed timeline. */
export interface TimelineSegment {
  id: string;
  type: TimelineSegmentType;
  label: string;
  /** Seconds from start of broadcast. */
  startTime: number;
  /** Seconds from start of broadcast. */
  endTime: number;
  durationSeconds: number;
  /** For anchor segments — the portion of script text read during this segment. */
  scriptText?: string;
  /** For clip segments — reference back to the user's clip config. */
  clipId?: string;
}

/**
 * The complete computed timeline for a broadcast.
 * Built deterministically by the timeline engine — no AI calls.
 */
export interface Timeline {
  segments: TimelineSegment[];
  /** Total broadcast duration including all clips. */
  totalDurationSeconds: number;
  /** Duration the anchor spends reading (script words / WPM). */
  scriptReadingDurationSeconds: number;
  /** Sum of all clip durations. */
  clipsDurationSeconds: number;
  computedAt: string;
}

// ─── Script structure ──────────────────────────────────────────────────────

/**
 * The type of a single structural segment in a broadcast news script.
 * Segments appear in this canonical order:
 * cold-open → lead → body → sot → broll → transition → signoff
 */
export type ScriptSegmentType =
  | "cold-open"
  | "lead"
  | "body"
  | "sot"
  | "broll"
  | "transition"
  | "signoff";

/**
 * A single labeled block of the broadcast script.
 * `durationEstimate` and `speakerNote` are optional —
 * they may not be present for every segment type.
 */
export interface ScriptSegment {
  type: ScriptSegmentType;
  label: string;
  content: string;
  durationEstimate?: number;
  speakerNote?: string;
}

// ─── Generated script ──────────────────────────────────────────────────────

/**
 * The complete script output delivered to the user.
 * `fullText` is the concatenation of all segment content — used for
 * copy-to-clipboard and plain text export.
 * `version` starts at 1 and increments with each regeneration or revision.
 */
/** TTS timing metadata produced by the Layer 2 self-verification loop. */
export interface TTSPauseBreakdown {
  ellipsisCount: number;
  emDashCount: number;
  fullStopCount: number;
  paragraphBreakCount: number;
  commaCount: number;
  totalPauseSeconds: number;
}

export interface TTSMetadata {
  spokenWordCount: number;
  pauseBreakdown: TTSPauseBreakdown;
  effectiveDurationSeconds: number;
  accuracyPercentage: number;
  withinTolerance: boolean;
  ttsReadyConfirmation: string;
}

export interface GeneratedScript {
  id: string;
  segments: ScriptSegment[];
  fullText: string;
  wordCount: number;
  estimatedDuration: number;
  targetDuration: number;
  language: ScriptLanguage;
  category: NewsCategory;
  tone: ScriptTone;
  anchorFormat: AnchorFormat;
  generatedAt: string;
  modelUsed: string;
  version: number;
  /** Precision timing data from Layer 2 self-verification. Present on all newly generated scripts. */
  ttsMetadata?: TTSMetadata;
  /** Journalist-configured clips. Additive — never reduce the script word budget. */
  clips?: ClipConfig[];
  /** Computed broadcast timeline. Present when clips are configured. */
  timeline?: Timeline;
}

// ─── Revision ─────────────────────────────────────────────────────────────

/**
 * A user's request to revise an existing script.
 * `targetSection` is only required when `revisionType` is "section".
 */
export interface ScriptRevisionRequest {
  scriptId: string;
  revisionType: "tone" | "length" | "section" | "full";
  targetSection?: ScriptSegmentType;
  instruction: string;
}

// ─── Export ───────────────────────────────────────────────────────────────

/** File format for script export. */
export type ExportFormat = "docx" | "pdf" | "txt";

/** Parameters for a script export job. */
export interface ExportRequest {
  scriptId: string;
  format: ExportFormat;
  includeSegmentLabels: boolean;
  includeTimestamps: boolean;
}
