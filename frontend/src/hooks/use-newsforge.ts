"use client";

/**
 * useNewsForge — extracted from the original app/page.tsx state machine.
 *
 * Owns the 3-step Compose pipeline: Input → QA → Script. The state machine
 * is REUSED inside the new SceneCompose. Logic is verbatim from the original
 * Home component — no behaviour change.
 */

import { useCallback, useState } from "react";
import type {
  ApiResponse,
  GenerateScriptResponse,
  GeneratedScript,
  QASession,
  QASessionSummary,
  ScriptPreferences,
  UserSubmission,
} from "@/types";

export type ComposeStep = 1 | 2 | 3;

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
  const [qaCompleteness, setQaCompleteness] = useState<QASessionSummary | null>(
    null,
  );
  const [topLevelError, setTopLevelError] = useState<string | null>(null);

  // ── Step 2 / 3 shared state ──────────────────────────────────────────────
  const [isGenerating, setIsGenerating] = useState(false);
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

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 115000);

      try {
        const response = await fetch("/api/generate-script", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ submission: updatedSubmission }),
          signal: controller.signal,
        });

        const data = (await response.json()) as ApiResponse<GenerateScriptResponse>;

        if (!response.ok) {
          const status = response.status;
          const apiMessage = data.error?.message;
          let message = apiMessage ?? "Script generation failed. Please try again.";
          if (status === 429) {
            message =
              "News Srshti is busy right now. Please wait a moment and try again.";
          } else if (status === 500 && !apiMessage) {
            message =
              "Our AI encountered an issue. Both providers are currently unavailable. Please try again in a few seconds.";
          } else if (status === 422 && !apiMessage) {
            message =
              "Script generation failed. Both AI providers are currently unavailable. Please try again in a few seconds.";
          }
          setGenerationError(message);
          setIsGenerating(false);
          return;
        }

        if (!data.success || !data.data?.script) {
          setGenerationError(
            "The script could not be generated. Please try again.",
          );
          setIsGenerating(false);
          return;
        }

        setGeneratedScript(data.data.script);
        setContentWarning(data.data.contentSufficiency?.warningMessage ?? null);
        setActiveStep(3);
        setIsGenerating(false);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          setGenerationError(
            "This is taking longer than expected. Please try again.",
          );
        } else {
          setGenerationError(
            "Connection lost. Please check your internet connection and try again.",
          );
        }
        setIsGenerating(false);
      } finally {
        clearTimeout(timeoutId);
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

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 115000);

      try {
        const response = await fetch("/api/generate-script", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ submission: updatedSubmission }),
          signal: controller.signal,
        });

        const data = (await response.json()) as ApiResponse<GenerateScriptResponse>;

        if (!response.ok) {
          const apiMessage = data.error?.message;
          setGenerationError(
            apiMessage ?? "Regeneration failed. Please try again.",
          );
          setIsGenerating(false);
          return;
        }

        if (!data.success || !data.data?.script) {
          setGenerationError("Could not regenerate script. Please try again.");
          setIsGenerating(false);
          return;
        }

        setGeneratedScript(data.data.script);
        setIsGenerating(false);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          setGenerationError(
            "This is taking longer than expected. Please try again.",
          );
        } else {
          setGenerationError(
            "Connection lost during regeneration. Please try again.",
          );
        }
        setIsGenerating(false);
      } finally {
        clearTimeout(timeoutId);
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
