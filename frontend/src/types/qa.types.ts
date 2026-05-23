/**
 * qa.types.ts
 *
 * Owns every type related to the optional Q&A interview system.
 * The Q&A session is entirely user-controlled — users pick which
 * questions to answer, can skip any, and can abandon the session.
 * Skipped questions are recorded separately so the Master Prompt
 * can flag them as "do not fabricate" fields.
 *
 * No imports from other type files — this is a leaf node in the
 * dependency graph.
 */

// ─── Question categories ───────────────────────────────────────────────────

/**
 * The journalistic category a question belongs to.
 * Aligns with the classic 5W+H framework plus additional broadcast-specific
 * categories for quotes, visuals, background, and format preferences.
 */
export type QuestionCategory =
  | "who"
  | "what"
  | "where"
  | "when"
  | "why"
  | "how"
  | "quotes"
  | "visuals"
  | "background"
  | "format";

// ─── Individual question ───────────────────────────────────────────────────

/**
 * A single question in the Q&A interview menu.
 * `isRequired` is always false — the system never mandates an answer.
 */
export interface QAQuestion {
  id: string;
  category: QuestionCategory;
  questionText: string;
  helpText: string;
  isRequired: boolean;
  order: number;
}

// ─── Answer and skip records ───────────────────────────────────────────────

/**
 * A user's answer to a single question.
 * `questionText` is stored alongside the answer so the Master Prompt
 * can be assembled without needing to look up the question by ID.
 */
export interface QAAnswer {
  questionId: string;
  questionText: string;
  answer: string;
  answeredAt: string;
}

/**
 * A record that the user chose to skip a question.
 * Stored so the Master Prompt can explicitly mark the field as
 * "not provided — do not fabricate".
 */
export interface QASkippedQuestion {
  questionId: string;
  questionText: string;
  skippedAt: string;
}

// ─── Session ───────────────────────────────────────────────────────────────

/**
 * The full state of a Q&A interview session at any point in time.
 * `completedAt` is absent while the session is active or abandoned.
 */
export interface QASession {
  sessionId: string;
  questions: QAQuestion[];
  answers: QAAnswer[];
  skippedQuestions: QASkippedQuestion[];
  startedAt: string;
  completedAt?: string;
  status: "active" | "completed" | "abandoned";
}

/**
 * A lightweight summary of a session's progress.
 * Used to determine whether enough information exists to generate a script
 * without requiring the full session object.
 */
export interface QASessionSummary {
  totalQuestions: number;
  answeredCount: number;
  skippedCount: number;
  hasMinimumInfo: boolean;
}
