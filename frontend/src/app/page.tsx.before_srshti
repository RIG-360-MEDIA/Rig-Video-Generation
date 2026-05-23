"use client";

import { useState } from "react";
import type {
  UserSubmission,
  QASession,
  QASessionSummary,
  GeneratedScript,
  ScriptPreferences,
} from "@/types";
import type { ApiResponse, GenerateScriptResponse } from "@/types";
import {
  StepIndicator,
  InputStep,
  QAStep,
  ScriptStep,
  NewsForgeCard,
} from "@/components/newsforge";

// ─── Step type ────────────────────────────────────────────────────────────────

type ActiveStep = 1 | 2 | 3;

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Home() {
  // ── Step 1 state ────────────────────────────────────────────────────────
  const [activeStep, setActiveStep] = useState<ActiveStep>(1);
  const [submission, setSubmission] = useState<UserSubmission | null>(null);
  const [qaSession, setQaSession] = useState<QASession | null>(null);
  const [qaCompleteness, setQaCompleteness] = useState<QASessionSummary | null>(null);
  const [topLevelError, setTopLevelError] = useState<string | null>(null);

  // ── Step 2 / 3 shared state ──────────────────────────────────────────────
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);

  // ── Step 3 state ────────────────────────────────────────────────────────
  const [generatedScript, setGeneratedScript] = useState<GeneratedScript | null>(null);
  const [contentWarning, setContentWarning] = useState<string | null>(null);

  // ── Derived: approximate completeness score from QASessionSummary ───────
  const qaCompletenessScore = qaCompleteness?.hasMinimumInfo ? 70 : 35;

  // ── Step 1 → 2 handler ──────────────────────────────────────────────────
  function handleInputSuccess(
    session: QASession,
    completeness: QASessionSummary,
    sub: UserSubmission
  ) {
    setSubmission(sub);
    setQaSession(session);
    setQaCompleteness(completeness);
    setTopLevelError(null);
    setGenerationError(null);
    setActiveStep(2);
  }

  // ── Step 2 → 3 handler: calls /api/generate-script ──────────────────────
  async function handleGenerateScript(
    updatedSubmission: UserSubmission,
    _finalSession: QASession
  ): Promise<void> {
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
        // Prefer the actual error message from the API — it describes the real cause.
        const apiMessage = data.error?.message;
        let message = apiMessage ?? "Script generation failed. Please try again.";
        if (status === 429) {
          message =
            "NewsForge is busy right now. Please wait a moment and try again.";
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
          "The script could not be generated. Please try again."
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
          "This is taking longer than expected. Please try again."
        );
      } else {
        setGenerationError(
          "Connection lost. Please check your internet connection and try again."
        );
      }
      setIsGenerating(false);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // ── Step 3 regenerate handler ────────────────────────────────────────────
  async function handleRegenerate(
    updatedPreferences: ScriptPreferences
  ): Promise<void> {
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
        setGenerationError(apiMessage ?? "Regeneration failed. Please try again.");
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
          "This is taking longer than expected. Please try again."
        );
      } else {
        setGenerationError(
          "Connection lost during regeneration. Please try again."
        );
      }
      setIsGenerating(false);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // ── Reset to Step 1 ──────────────────────────────────────────────────────
  function handleStartOver(): void {
    setActiveStep(1);
    setSubmission(null);
    setQaSession(null);
    setQaCompleteness(null);
    setTopLevelError(null);
    setIsGenerating(false);
    setGenerationError(null);
    setGeneratedScript(null);
    setContentWarning(null);
  }

  return (
    <div className="w-full">
      {/* Step progress indicator */}
      <div className="mb-8">
        <StepIndicator currentStep={activeStep} />
      </div>

      {/* Step 1 — Input collection */}
      {activeStep === 1 && (
        <NewsForgeCard>
          <InputStep
            onSubmitSuccess={handleInputSuccess}
            isLoading={false}
            error={topLevelError}
          />
        </NewsForgeCard>
      )}

      {/* Step 2 — Q&A Interview */}
      {activeStep === 2 && qaSession && submission && (
        <QAStep
          session={qaSession}
          completenessScore={qaCompletenessScore}
          userSubmission={submission}
          onGenerateScript={handleGenerateScript}
          onStartOver={handleStartOver}
          isGenerating={isGenerating}
          error={generationError}
        />
      )}

      {/* Step 3 — Script display */}
      {activeStep === 3 && generatedScript && submission && (
        <ScriptStep
          script={generatedScript}
          userSubmission={submission}
          onRegenerate={handleRegenerate}
          onStartOver={handleStartOver}
          onUpdateScript={setGeneratedScript}
          isRegenerating={isGenerating}
          contentWarning={contentWarning}
        />
      )}
    </div>
  );
}
