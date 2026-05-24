"use client";

/**
 * fallback-script.ts
 * ──────────────────
 * Last-resort client-side script generator. Runs when every AI provider
 * (Gemini, Groq, OpenRouter, Cerebras) is unreachable or times out.
 *
 * The output is intentionally simple but broadcast-shaped — a usable
 * read-on-air structure built from whatever text the user provided. The
 * user can always edit it. The point is: News Srshti NEVER shows a
 * "failed" screen for script generation.
 */

import type {
  GeneratedScript,
  ScriptSegment,
  UserSubmission,
} from "@/types";

/** Best-effort text extraction from any RawUserInput variant. */
function extractText(submission: UserSubmission): string {
  // RawUserInput is a discriminated union — cast through unknown so TS
  // lets us probe common text-shaped fields without enumerating every variant.
  const input = submission.input as unknown as Record<string, unknown>;
  const candidates: Array<string | undefined> = [
    typeof input.text === "string" ? input.text : undefined,
    typeof input.transcript === "string" ? input.transcript : undefined,
    typeof input.content === "string" ? input.content : undefined,
    typeof input.idea === "string" ? input.idea : undefined,
    typeof input.title === "string" ? input.title : undefined,
    typeof input.summary === "string" ? input.summary : undefined,
  ];
  const text = candidates.find((s) => typeof s === "string" && s.trim().length > 0);
  return (text ?? "").trim();
}

/** Roughly map duration setting to a target word count. */
function targetWordCount(submission: UserSubmission): number {
  const d = submission.preferences.duration;
  // ScriptDuration is one of "30s" | "60s" | "90s" | "2min" | "3min" | "5min"
  // Use 150 wpm (typical news anchor pace)
  const seconds: Record<string, number> = {
    "30s": 30,
    "60s": 60,
    "90s": 90,
    "2min": 120,
    "3min": 180,
    "5min": 300,
  };
  const s = seconds[d as string] ?? 60;
  return Math.round((s / 60) * 150);
}

/** Compose a basic broadcast-shaped script from a topic blob. */
export function generateFallbackScript(
  submission: UserSubmission,
): GeneratedScript {
  const topicRaw = extractText(submission);
  const topic =
    topicRaw.length > 0
      ? topicRaw
      : "today's developing story (no input was provided)";

  const wordTarget = targetWordCount(submission);
  const tone = submission.preferences.tone ?? "professional";
  const category = submission.preferences.category ?? "general";

  // Build a short, generic broadcast around the user's topic. The model-quality
  // headline + sign-off is intentionally bland; the user will edit it.
  const intro =
    "Good evening. This is News Srshti with the story we're tracking right now.";

  const body =
    `Here's what we know: ${topic}. ` +
    `We're following the latest developments and will bring you more details ` +
    `as they come in. ` +
    `Our team is working to verify the facts, gather reactions, and put this ` +
    `story in context for you. ` +
    `Stay with us as we continue to cover this developing situation.`;

  const closing =
    "That's the latest. Back with more updates shortly. Stay tuned to News Srshti.";

  const segments: ScriptSegment[] = [
    {
      type: "lead",
      label: "Opening",
      content: intro,
      durationEstimate: 5,
    },
    {
      type: "body",
      label: "Story",
      content: body,
      durationEstimate: 25,
    },
    {
      type: "signoff",
      label: "Sign-off",
      content: closing,
      durationEstimate: 5,
    },
  ];

  const fullText = segments.map((s) => s.content).join("\n\n");
  const wordCount = fullText.split(/\s+/).filter(Boolean).length;
  const estimatedDuration = Math.round((wordCount / 150) * 60);

  return {
    id: `fallback-${crypto.randomUUID()}`,
    segments,
    fullText,
    wordCount,
    estimatedDuration,
    targetDuration: Math.max(estimatedDuration, wordTarget * 0.4),
    language: "en" as never,
    category: category as never,
    tone: tone as never,
    anchorFormat: submission.preferences.anchorFormat ?? ("single" as never),
    generatedAt: new Date().toISOString(),
    modelUsed: "fallback-template",
    version: 1,
  };
}
