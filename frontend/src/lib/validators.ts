/**
 * validators.ts
 *
 * All Zod schemas for the application.
 * Every API route body and critical user-submitted form uses a schema from here.
 * Import schemas by name — each schema's inferred type mirrors its TypeScript interface.
 */

import { z } from "zod";
import {
  NEWS_CATEGORIES,
  SCRIPT_TONES,
  ANCHOR_FORMATS,
  SCRIPT_DURATIONS,
  AUDIENCE_SCOPE,
} from "@/lib/constants";

// ─── Derived enum arrays ───────────────────────────────────────────────────
// Zod v4 z.enum() accepts a plain mutable array — spread readonly consts to satisfy it.

const durationValues = SCRIPT_DURATIONS.map((d) => d.value);
const audienceScopeValues = AUDIENCE_SCOPE.map((a) => a.value);

// ─── ScriptPreferencesSchema ───────────────────────────────────────────────

export const ScriptPreferencesSchema = z.object({
  duration: z.enum(durationValues),
  tone: z.enum([...SCRIPT_TONES]),
  anchorFormat: z.enum([...ANCHOR_FORMATS]),
  category: z.enum([...NEWS_CATEGORIES]),
  audienceScope: z.enum(audienceScopeValues).default("national"),
  // Anchor speaker gender — drives Hindi/Hinglish grammatical conjugation
  // in the generated script. Optional so existing callers without the field
  // still validate; default kept undefined here (script-generator falls
  // back to "male" via the unspecified-speaker convention).
  speakerGender: z.enum(["female", "male"]).optional(),
});

// ─── Input schemas ─────────────────────────────────────────────────────────

const ScriptLanguageSchema = z.enum(["english", "hindi", "hinglish"]);

export const TextInputSchema = z.object({
  method: z.literal("text"),
  content: z.string().min(10).max(10000),
  language: ScriptLanguageSchema,
});

const VoiceInputSchema = z.object({
  method: z.literal("voice"),
  transcript: z.string().min(1),
  originalLanguage: z.string().min(1),
  durationSeconds: z.number().positive(),
  language: ScriptLanguageSchema,
});

const DocumentInputSchema = z.object({
  method: z.literal("document"),
  extractedText: z.string().min(1),
  fileName: z.string().min(1),
  fileType: z.enum(["pdf", "docx", "txt"]),
  language: ScriptLanguageSchema,
});

const TemplateInputSchema = z.object({
  method: z.literal("template"),
  templateId: z.string().min(1),
  templateName: z.string().min(1),
  filledFields: z.record(z.string(), z.string()),
  language: ScriptLanguageSchema,
});

export const IdeaInputSchema = z.object({
  method: z.literal("idea"),
  ideaText: z.string().min(5),
  qaAnswers: z.array(
    z.object({
      questionId: z.string(),
      questionText: z.string(),
      answer: z.string(),
      answeredAt: z.string(),
    })
  ),
  language: ScriptLanguageSchema,
});

const RawUserInputSchema = z.discriminatedUnion("method", [
  TextInputSchema,
  VoiceInputSchema,
  DocumentInputSchema,
  TemplateInputSchema,
  IdeaInputSchema,
]);

// ─── Clip configuration schemas (must be before UserSubmissionSchema) ─────

const ClipTypeSchema = z.enum(["broll", "sot", "package"]);

export const ClipConfigSchema = z.object({
  id: z.string().min(1),
  type: ClipTypeSchema,
  // min(0) — label is optional text; user may leave it blank before generation
  label: z.string().max(200).default(""),
  durationSeconds: z.number().int().min(1).max(300),
  insertAfterParagraph: z.number().int().min(0).optional(),
});

const UserSubmissionSchema = z.object({
  id: z.string().min(1),
  input: RawUserInputSchema,
  preferences: ScriptPreferencesSchema,
  submittedAt: z.string().min(1),
  clips: z.array(ClipConfigSchema).max(8).optional(),
});

// ─── Timeline schemas (must be before GeneratedScriptSchema) ────────────

const TimelineSegmentTypeSchema = z.enum([
  "anchor-oncamera",
  "anchor-narration",
  "broll",
  "sot",
  "package",
]);

const TimelineSegmentSchema = z.object({
  id: z.string(),
  type: TimelineSegmentTypeSchema,
  label: z.string(),
  startTime: z.number().nonnegative(),
  endTime: z.number().nonnegative(),
  durationSeconds: z.number().nonnegative(),
  scriptText: z.string().optional(),
  clipId: z.string().optional(),
});

const TimelineSchema = z.object({
  segments: z.array(TimelineSegmentSchema),
  totalDurationSeconds: z.number().nonnegative(),
  scriptReadingDurationSeconds: z.number().nonnegative(),
  clipsDurationSeconds: z.number().nonnegative(),
  computedAt: z.string(),
});

// ─── Script segment schema (used in revision and export validation) ────────

const ScriptSegmentTypeSchema = z.enum([
  "cold-open",
  "lead",
  "body",
  "sot",
  "broll",
  "transition",
  "signoff",
]);

const ScriptSegmentSchema = z.object({
  type: ScriptSegmentTypeSchema,
  label: z.string(),
  content: z.string(),
  durationEstimate: z.number().optional(),
  speakerNote: z.string().optional(),
});

const TTSPauseBreakdownSchema = z.object({
  ellipsisCount: z.number().nonnegative(),
  emDashCount: z.number().nonnegative(),
  fullStopCount: z.number().nonnegative(),
  paragraphBreakCount: z.number().nonnegative(),
  commaCount: z.number().nonnegative(),
  totalPauseSeconds: z.number().nonnegative(),
});

const TTSMetadataSchema = z.object({
  spokenWordCount: z.number().int().nonnegative(),
  pauseBreakdown: TTSPauseBreakdownSchema,
  effectiveDurationSeconds: z.number().nonnegative(),
  accuracyPercentage: z.number().nonnegative(),
  withinTolerance: z.boolean(),
  ttsReadyConfirmation: z.string(),
});

const GeneratedScriptSchema = z.object({
  id: z.string(),
  segments: z.array(ScriptSegmentSchema),
  fullText: z.string(),
  wordCount: z.number().int().nonnegative(),
  estimatedDuration: z.number().nonnegative(),
  targetDuration: z.number().nonnegative(),
  language: ScriptLanguageSchema,
  category: z.enum([...NEWS_CATEGORIES]),
  tone: z.enum([...SCRIPT_TONES]),
  anchorFormat: z.enum([...ANCHOR_FORMATS]),
  generatedAt: z.string(),
  modelUsed: z.string(),
  version: z.number().int().positive(),
  ttsMetadata: TTSMetadataSchema.optional(),
  clips: z.array(ClipConfigSchema).max(8).optional(),
  timeline: TimelineSchema.optional(),
});

// ─── LLM response validation schema ───────────────────────────────────────

/**
 * Validates the raw JSON response from the Layer 2 broadcast script generator.
 * The model returns a single scriptText string plus its self-computed timing data.
 * All GeneratedScript metadata (id, generatedAt, etc.) is built by the service.
 * Applied after every LLM call before accepting the result.
 */
export const LLMScriptResponseSchema = z.object({
  scriptText: z
    .string()
    .min(20, "LLM must return a non-empty script in scriptText"),
  spokenWordCount: z.number().int().positive(),
  pauseBreakdown: z.object({
    ellipsisCount: z.number().nonnegative(),
    emDashCount: z.number().nonnegative(),
    fullStopCount: z.number().nonnegative(),
    paragraphBreakCount: z.number().nonnegative(),
    commaCount: z.number().nonnegative(),
    totalPauseSeconds: z.number().nonnegative(),
  }),
  effectiveDurationSeconds: z.number().positive(),
  targetDurationSeconds: z.number().positive(),
  accuracyPercentage: z.number().nonnegative(),
  withinTolerance: z.boolean(),
  ttsReadyConfirmation: z.string().min(10),
});

// ─── API route body schemas ────────────────────────────────────────────────

/** Validates the request body for POST /api/generate-script. */
export const GenerateScriptRequestSchema = z.object({
  submission: UserSubmissionSchema,
});

/** Validates the request body for POST /api/revise-script. */
export const ReviseScriptRequestSchema = z.object({
  revision: z.object({
    scriptId: z.string().min(1),
    revisionType: z.enum(["tone", "length", "section", "full"]),
    targetSection: ScriptSegmentTypeSchema.optional(),
    instruction: z.string().min(1),
  }),
  currentScript: GeneratedScriptSchema,
  originalSubmission: UserSubmissionSchema,
});

/** Validates the request body for POST /api/insert-clips (Mode B). */
export const InsertClipsRequestSchema = z.object({
  script: GeneratedScriptSchema,
  clips: z.array(ClipConfigSchema).min(1).max(8),
});

/** Validates the request body for POST /api/export-script. */
export const ExportScriptRequestSchema = z.object({
  script: GeneratedScriptSchema,
  format: z.enum(["docx", "pdf", "txt"]),
  includeSegmentLabels: z.boolean(),
  includeTimestamps: z.boolean(),
});

// ─── Q&A route schemas ─────────────────────────────────────────────────────

/** Validates the body of POST /api/qa/generate-questions. */
export const GetQuestionsRequestSchema = z.object({
  rawText: z.string().min(10, "rawText must be at least 10 characters"),
  duration: z.enum(durationValues),
  category: z.string().min(1),
  tone: z.string().min(1),
  anchorFormat: z.string().min(1),
  language: z.enum(["english", "hindi", "hinglish"]),
  audienceScope: z.enum(audienceScopeValues).default("national"),
  // Optional speaker gender — not used by the QA layer (which only asks
  // clarifying questions about facts) but accepted so the client can send
  // a single uniform payload shape and never have it silently dropped.
  speakerGender: z.enum(["female", "male"]).optional(),
});

/** Reusable QASession shape for request validation. */
const QAAnswerSchema = z.object({
  questionId: z.string(),
  questionText: z.string(),
  answer: z.string(),
  answeredAt: z.string(),
});

const QASkippedQuestionSchema = z.object({
  questionId: z.string(),
  questionText: z.string(),
  skippedAt: z.string(),
});

const QAQuestionSchema = z.object({
  id: z.string(),
  category: z.string(),
  questionText: z.string(),
  helpText: z.string(),
  isRequired: z.boolean(),
  order: z.number(),
});

const QASessionSchema = z.object({
  sessionId: z.string(),
  questions: z.array(QAQuestionSchema),
  answers: z.array(QAAnswerSchema),
  skippedQuestions: z.array(QASkippedQuestionSchema),
  startedAt: z.string(),
  completedAt: z.string().optional(),
  status: z.enum(["active", "completed", "abandoned"]),
});

/** Validates the body of POST /api/qa/record-answer. */
export const RecordAnswerRequestSchema = z.object({
  session: QASessionSchema,
  questionId: z.string().min(1),
  answer: z.string().min(1).max(1000),
});

/** Validates the body of POST /api/qa/record-skip. */
export const RecordSkipRequestSchema = z.object({
  session: QASessionSchema,
  questionId: z.string().min(1),
});

/** Validates the body of POST /api/qa/complete-session. */
export const CompleteSessionRequestSchema = z.object({
  session: QASessionSchema,
  action: z.enum(["complete", "abandon"]),
});
