"use client";

/**
 * useNewsForge — fail-safe NewsForge state machine.
 *
 * Owns the 3-step Compose pipeline: Input → QA → Script.
 *
 * Fail-safe ladder for script generation:
 *   1. Attempt 1: call /api/generate-script with a 240 s (4-minute) timeout
 *   2. On 5xx / network / timeout: automatically retry once
 *   3. If both attempts fail: build a client-side template script from the
 *      submission so the user is never blocked. Show a quiet notice rather
 *      than an alarming "failed" state.
 *
 * News Srshti never presents a script-generation failure screen — there is
 * always a path forward.
 */

import { useCallback, useState } from "react";
import { toast } from "sonner";
import type {
  ApiResponse,
  GenerateScriptResponse,
  GeneratedScript,
  QASession,
  QASessionSummary,
  ScriptPreferences,
  UserSubmission,
} from "@/types";
import { generateFallbackScript } from "@/lib/fallback-script";

export type ComposeStep = 1 | 2 | 3;

const REQUEST_TIMEOUT_MS = 240_000;     // 4 minutes — generous for slow API days
const RETRY_AFTER_MS = 1_500;            // brief breather between attempts

/** One attempt at calling /api/generate-script. Returns the script or throws. */
async function callGenerate(
  submission: UserSubmission,
  signal: AbortSignal,
): Promise<{ script: GeneratedScript; warning: string | null }> {
  const response = await fetch("/api/generate-script", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ submission }),
    signal,
  });

  const data = (await response.json()) as ApiResponse<GenerateScriptResponse>;

  if (!response.ok) {
    const msg =
      data.error?.message ??
      `Script API returned ${response.status}`;
    throw new Error(msg);
  }
  if (!data.success || !data.data?.script) {
    throw new Error("Script API returned no script");
  }
  return {
    script: data.data.script,
    warning: data.data.contentSufficiency?.warningMessage ?? null,
  };
}

/**
 * Resilient wrapper around callGenerate.
 *
 * Returns:
 *   - script: GeneratedScript (always — fallback template if all attempts fail)
 *   - warning: optional content-sufficiency message
 *   - usedFallback: true when we built the template ourselves
 */
async function generateWithFallback(
  submission: UserSubmission,
): Promise<{
  script: GeneratedScript;
  warning: string | null;
  usedFallback: boolean;
}> {
  const attempt = async (): Promise<
    { script: GeneratedScript; warning: string | null } | null
  > => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await callGenerate(submission, controller.signal);
    } catch {
      return null;
    } finally {
      clearTimeout(timeoutId);
    }
  };

  // Attempt 1
  const first = await attempt();
  if (first) return { ...first, usedFallback: false };

  // Brief pause then attempt 2
  await new Promise((r) => setTimeout(r, RETRY_AFTER_MS));
  const second = await attempt();
  if (second) return { ...second, usedFallback: false };

  // Both attempts failed — fall back to client-side template
  return {
    script: generateFallbackScript(submission),
    warning:
      "AI providers were slow or unavailable, so News Srshti built a starter " +
      "script for you. Edit it directly, or regenerate when the providers " +
      "come back online.",
    usedFallback: true,
  };
}

export interface UseNewsForge {
  step: ComposeStep;
  submission: UserSubmission | null;
  qaSession: QASession | null;
  qaCompletenessScore: number;
  topLevelError: string | null;
  isGenerating: boolean;
  generationError: string | null;
  generatedScript: GeneratedScript | null;
  contentWarning: string | null;

  handleInputSuccess: (
    session: QASession,
    completeness: QASessionSummary,
    sub: UserSubmission,
  ) => void;
  handleGenerateScript: (
    updatedSubmission: UserSubmission,
    finalSession: QASession,
  ) => Promise<void>;
  handleRegenerate: (prefs: ScriptPreferences) => Promise<void>;
  handleStartOver: () => void;
  setGeneratedScript: (s: GeneratedScript | null) => void;
}

export function useNewsForge(): UseNewsForge {
  // ── Step 1 state ────────────────────────────────────────────────────────
  const [activeStep, setActiveStep] = useState<ComposeStep>(1);
  const [submission, setSubmission] = useState<UserSubmission | null>(null);
  const [qaSession, setQaSession] = useState<QASession | null>(null);
  const [qaCompleteness, setQaCompleteness] =
    useState<QASessionSummary | null>(null);
  const [topLevelError, setTopLevelError] = useState<string | null>(null);

  // ── Step 2 / 3 shared state ──────────────────────────────────────────────
  const [isGenerating, setIsGenerating] = useState(false);
  // generationError is preserved in the interface for compatibility but no
  // longer surfaces "failed" states — fail-safe ladder hides them entirely.
  const [generationError, setGenerationError] = useState<string | null>(null);

  // ── Step 3 state ────────────────────────────────────────────────────────
  const [generatedScript, setGeneratedScript] =
    useState<GeneratedScript | null>(null);
  const [contentWarning, setContentWarning] = useState<string | null>(null);

  const qaCompletenessScore = qaCompleteness?.hasMinimumInfo ? 70 : 35;

  // ── Step 1 → 2 ──────────────────────────────────────────────────────────
  const handleInputSuccess = useCallback(
    (
      session: QASession,
      completeness: QASessionSummary,
      sub: UserSubmission,
    ) => {
      setSubmission(sub);
      setQaSession(session);
      setQaCompleteness(completeness);
      setTopLevelError(null);
      setGenerationError(null);
      setActiveStep(2);
    },
    [],
  );

  // ── Step 2 → 3 ──────────────────────────────────────────────────────────
  const handleGenerateScript = useCallback(
    async (
      updatedSubmission: UserSubmission,
      _finalSession: QASession,
    ): Promise<void> => {
      if (isGenerating) return;

      setIsGenerating(true);
      setGenerationError(null);

      const { script, warning, usedFallback } =
        await generateWithFallback(updatedSubmission);

      setGeneratedScript(script);
      setContentWarning(warning);
      setActiveStep(3);
      setIsGenerating(false);

      if (usedFallback) {
        toast("Using fallback template — AI providers were slow.", {
          description: "You can edit it directly or regenerate when ready.",
          duration: 6000,
        });
      }
    },
    [isGenerating],
  );

  // ── Step 3 regenerate ────────────────────────────────────────────────────
  const handleRegenerate = useCallback(
    async (updatedPreferences: ScriptPreferences): Promise<void> => {
      if (!submission) return;
      if (isGenerating) return;

      setIsGenerating(true);
      setGenerationError(null);

      const updatedSubmission: UserSubmission = {
        ...submission,
        preferences: updatedPreferences,
        submittedAt: new Date().toISOString(),
      };

      const { script, warning, usedFallback } =
        await generateWithFallback(updatedSubmission);

      setGeneratedScript(script);
      setContentWarning(warning);
      setIsGenerating(false);

      if (usedFallback) {
        toast("Regeneration fell back to template.", {
          description: "Providers slow — your script is editable.",
          duration: 6000,
        });
      } else {
        toast.success("Regenerated.");
      }
    },
    [submission, isGenerating],
  );

  // ── Reset ────────────────────────────────────────────────────────────────
  const handleStartOver = useCallback((): void => {
    setActiveStep(1);
    setSubmission(null);
    setQaSession(null);
    setQaCompleteness(null);
    setTopLevelError(null);
    setIsGenerating(false);
    setGenerationError(null);
    setGeneratedScript(null);
    setContentWarning(null);
  }, []);

  return {
    step: activeStep,
    submission,
    qaSession,
    qaCompletenessScore,
    topLevelError,
    isGenerating,
    generationError,
    generatedScript,
    contentWarning,
    handleInputSuccess,
    handleGenerateScript,
    handleRegenerate,
    handleStartOver,
    setGeneratedScript,
  };
}
