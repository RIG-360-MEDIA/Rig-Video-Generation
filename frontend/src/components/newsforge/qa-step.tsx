"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type {
  QASession,
  QAQuestion,
  UserSubmission,
  TextInput,
  IdeaInput,
  ApiResponse,
  QASessionSummary,
} from "@/types";
import { NewsForgeCard }    from "./newsforge-card";
import { GeneratingLoader } from "./generating-loader";
import { QAQuestionCard }   from "./qa-question-card";
import { QAProgressBar }    from "./qa-progress-bar";
import { ErrorDisplay }     from "./error-display";

// ─── Types ────────────────────────────────────────────────────────────────────

type QAPhase = "menu" | "answering" | "done";
type LoaderStage = "extracting" | "assembling" | "generating";

interface QAStepProps {
  session: QASession;
  completenessScore: number;
  userSubmission: UserSubmission;
  onGenerateScript: (
    updatedSubmission: UserSubmission,
    finalSession: QASession
  ) => void;
  onStartOver: () => void;
  isGenerating: boolean;
  error: string | null;
}

// ─── API response shapes ──────────────────────────────────────────────────────

interface RecordAnswerData {
  session: QASession;
  summary: QASessionSummary;
}

interface CompleteSessionData {
  session: QASession;
  summary: QASessionSummary;
}

// ─── Helper: build updated UserSubmission with Q&A answers ───────────────────

function buildUpdatedSubmission(
  userSubmission: UserSubmission,
  localSession: QASession
): UserSubmission {
  if ((localSession?.answers ?? []).length === 0) {
    return userSubmission;
  }

  const originalInput = userSubmission.input;
  const ideaText =
    originalInput.method === "text"
      ? (originalInput as TextInput).content
      : originalInput.method === "idea"
        ? (originalInput as IdeaInput).ideaText
        : "";

  const updatedInput: IdeaInput = {
    method: "idea" as const,
    ideaText,
    qaAnswers: localSession?.answers ?? [],
    language: originalInput.language,
  };

  return { ...userSubmission, input: updatedInput };
}

// ─── Component ────────────────────────────────────────────────────────────────

export function QAStep({
  session,
  completenessScore,
  userSubmission,
  onGenerateScript,
  onStartOver,
  isGenerating,
  error,
}: QAStepProps) {
  const hasQuestions = (session?.questions?.length ?? 0) > 0;

  const [phase, setPhase] = useState<QAPhase>("menu");
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>(
    () => (session?.questions ?? []).map((q) => q.id)
  );
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [localSession, setLocalSession] = useState<QASession>(session);
  // currentAnswer tracks text while answering; QAQuestionCard manages its own textarea
  const [currentAnswer, setCurrentAnswer] = useState("");
  const [isRecordingAnswer, setIsRecordingAnswer] = useState(false);

  // Stage cycling for the generating loader
  const [loaderStage, setLoaderStage] = useState<LoaderStage>("extracting");

  // Track last submission for error retry
  const lastSubmissionRef = useRef<UserSubmission>(userSubmission);

  // ── Auto-trigger generation when there are no questions ──────────────────
  const autoTriggered = useRef(false);
  useEffect(() => {
    if (!hasQuestions && !autoTriggered.current) {
      autoTriggered.current = true;
      onGenerateScript(userSubmission, session);
    }
  // onGenerateScript intentionally omitted — only runs on mount for zero-question case
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Loader stage progression ──────────────────────────────────────────────
  useEffect(() => {
    if (!isGenerating) {
      setLoaderStage("extracting");
      return;
    }
    const t1 = setTimeout(() => setLoaderStage("assembling"), 4000);
    const t2 = setTimeout(() => setLoaderStage("generating"),  8000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [isGenerating]);

  // ── Derived: selected question objects in order ───────────────────────────
  const selectedQuestions: QAQuestion[] = (session?.questions ?? []).filter((q) =>
    selectedQuestionIds.includes(q.id)
  );
  const currentQuestion = selectedQuestions[currentQuestionIndex] ?? null;

  // ── Toggle question selection ─────────────────────────────────────────────
  function toggleQuestion(id: string) {
    setSelectedQuestionIds((prev) =>
      prev.includes(id) ? prev.filter((qid) => qid !== id) : [...prev, id]
    );
  }

  // ── Advance to next question or to "done" phase ───────────────────────────
  function advanceQuestion() {
    setCurrentAnswer("");
    if (currentQuestionIndex < selectedQuestions.length - 1) {
      setCurrentQuestionIndex((i) => i + 1);
    } else {
      setPhase("done");
    }
  }

  // ── Record answer via API ─────────────────────────────────────────────────
  async function handleAnswer(questionId: string, answerText: string) {
    setIsRecordingAnswer(true);
    try {
      const res = await fetch("/api/qa/record-answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session: localSession,
          questionId,
          answer: answerText,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as ApiResponse<RecordAnswerData>;
        if (json.success && json.data) {
          setLocalSession(json.data.session);
        }
      }
    } catch {
      // Non-fatal — proceed even if recording fails
    } finally {
      setIsRecordingAnswer(false);
      advanceQuestion();
    }
  }

  // ── Record skip via API ───────────────────────────────────────────────────
  async function handleSkip(questionId: string) {
    setIsRecordingAnswer(true);
    try {
      const res = await fetch("/api/qa/record-skip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session: localSession,
          questionId,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as ApiResponse<RecordAnswerData>;
        if (json.success && json.data) {
          setLocalSession(json.data.session);
        }
      }
    } catch {
      // Non-fatal — proceed even if recording fails
    } finally {
      setIsRecordingAnswer(false);
      advanceQuestion();
    }
  }

  // ── Trigger generation (used by all three paths) ─────────────────────────
  const triggerGeneration = useCallback(
    async (sessionToComplete: QASession, action: "complete" | "abandon") => {
      let finalSession = sessionToComplete;

      // Best-effort complete/abandon the session
      try {
        const res = await fetch("/api/qa/complete-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session: sessionToComplete, action }),
        });
        if (res.ok) {
          const json = (await res.json()) as ApiResponse<CompleteSessionData>;
          if (json.success && json.data) {
            finalSession = json.data.session;
          }
        }
      } catch {
        // Non-fatal — proceed with local session state
      }

      const updatedSubmission = buildUpdatedSubmission(userSubmission, finalSession);
      lastSubmissionRef.current = updatedSubmission;
      onGenerateScript(updatedSubmission, finalSession);
    },
    [userSubmission, onGenerateScript]
  );

  // ── Skip All (from menu) ──────────────────────────────────────────────────
  async function handleSkipAll() {
    await triggerGeneration(localSession, "abandon");
  }

  // ── Stop Here (from answering phase) ─────────────────────────────────────
  async function handleStopHere() {
    await triggerGeneration(localSession, "abandon");
  }

  // ── Generate My Script (from done phase) ─────────────────────────────────
  async function handleGenerateFromDone() {
    await triggerGeneration(localSession, "complete");
  }

  // ── Error retry ───────────────────────────────────────────────────────────
  function handleRetry() {
    onGenerateScript(lastSubmissionRef.current, localSession);
  }

  // ── Guard: session not yet ready ─────────────────────────────────────────
  if (!session || !session.questions) {
    return (
      <NewsForgeCard title="Loading...">
        <p className="text-[13px]" style={{ color: "var(--nf-text-secondary)" }}>
          Preparing your questions...
        </p>
      </NewsForgeCard>
    );
  }

  // ── Generating: show loader (covers all three generation trigger paths) ───
  if (isGenerating || (!hasQuestions && !error)) {
    return (
      <div className="w-full">
        <GeneratingLoader stage={loaderStage} />
        <p
          className="text-center text-[13px] mt-3"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          Writing to BBC World Service standard.
        </p>
        <p
          className="text-center text-[12px] mt-1"
          style={{ color: "var(--nf-text-secondary)", opacity: 0.6 }}
        >
          This takes 8–15 seconds.
        </p>
      </div>
    );
  }

  // ── Error state ───────────────────────────────────────────────────────────
  if (error) {
    return (
      <ErrorDisplay
        title="Script generation failed"
        message={error}
        retryable={true}
        onRetry={handleRetry}
        onStartOver={onStartOver}
      />
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // PHASE: menu
  // ─────────────────────────────────────────────────────────────────────────
  if (phase === "menu") {
    const answeredCount = (localSession?.answers ?? []).length;
    const skippedCount  = (localSession?.skippedQuestions ?? []).length;

    return (
      <div className="w-full flex flex-col gap-4">
        {/* Header card */}
        <NewsForgeCard
          title="A few questions could strengthen your script"
          description="Based on your story, we found some gaps that — if filled — will significantly improve your script. Answer what you can. Skip anything you cannot. Your script will be written either way."
        >
          {/* Completeness indicator */}
          <div className="mb-4">
            <QAProgressBar
              totalQuestions={(localSession?.questions ?? []).length}
              answeredCount={(localSession?.answers ?? []).length}
              skippedCount={(localSession?.skippedQuestions ?? []).length}
            />
            <p
              className="text-[12px] mt-2"
              style={{
                color:
                  completenessScore >= 80
                    ? "#22c55e"
                    : completenessScore >= 60
                      ? "#f59e0b"
                      : "var(--nf-accent)",
              }}
            >
              {completenessScore >= 80
                ? "✓ Strong story coverage"
                : completenessScore >= 60
                  ? "Good coverage — a few answers will sharpen the script"
                  : "More detail will significantly improve script quality"}
            </p>
          </div>
        </NewsForgeCard>

        {/* Question selection list */}
        <div>
          <p
            className="text-[13px] font-semibold mb-1"
            style={{ color: "var(--nf-text-primary)" }}
          >
            Select questions to answer
          </p>
          <p
            className="text-[12px] mb-3"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            All selected by default — uncheck any you want to skip
          </p>

          <div className="flex flex-col gap-2">
            {(session?.questions ?? []).map((q) => {
              const checked = selectedQuestionIds.includes(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => toggleQuestion(q.id)}
                  className="w-full text-left rounded-lg border p-3 transition-all"
                  style={{
                    backgroundColor: checked
                      ? "var(--nf-surface-raised)"
                      : "var(--nf-surface)",
                    borderColor: checked ? "var(--nf-accent)" : "var(--nf-border)",
                    opacity: checked ? 1 : 0.7,
                  }}
                  aria-pressed={checked}
                >
                  <div className="flex items-start gap-3">
                    {/* Checkbox indicator */}
                    <div
                      className="mt-0.5 w-4 h-4 rounded flex-shrink-0 flex items-center justify-center border transition-colors"
                      style={{
                        backgroundColor: checked ? "var(--nf-accent)" : "transparent",
                        borderColor: checked ? "var(--nf-accent)" : "var(--nf-border)",
                      }}
                    >
                      {checked && (
                        <svg
                          className="w-2.5 h-2.5"
                          viewBox="0 0 10 10"
                          fill="none"
                          aria-hidden="true"
                        >
                          <path
                            d="M1.5 5L4 7.5L8.5 2.5"
                            stroke="white"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className="text-[14px] font-semibold leading-snug"
                          style={{ color: "var(--nf-text-primary)" }}
                        >
                          {q.questionText}
                        </p>
                        {/* Category badge */}
                        <span
                          className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full flex-shrink-0"
                          style={{
                            backgroundColor: "var(--nf-surface)",
                            color: "var(--nf-text-secondary)",
                            border: "1px solid var(--nf-border)",
                          }}
                        >
                          {q.category}
                        </span>
                      </div>
                      {q.helpText && (
                        <p
                          className="text-[12px] italic mt-1 leading-snug"
                          style={{ color: "var(--nf-text-secondary)" }}
                        >
                          {q.helpText}
                        </p>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex flex-col gap-2 mt-2">
          {selectedQuestionIds.length > 0 && (
            <button
              type="button"
              onClick={() => setPhase("answering")}
              className="w-full h-12 rounded-md text-[15px] font-semibold transition-colors"
              style={{ backgroundColor: "var(--nf-accent)", color: "#fff" }}
            >
              Answer {selectedQuestionIds.length} Selected Question
              {selectedQuestionIds.length !== 1 ? "s" : ""} →
            </button>
          )}

          <button
            type="button"
            onClick={handleSkipAll}
            className="w-full py-2.5 rounded-md text-[13px] font-medium transition-colors border"
            style={{
              backgroundColor: "transparent",
              borderColor: "var(--nf-border)",
              color: "var(--nf-text-secondary)",
            }}
          >
            Skip All — Generate My Script Now
          </button>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // PHASE: answering
  // ─────────────────────────────────────────────────────────────────────────
  if (phase === "answering") {
    const answeredCount = (localSession?.answers ?? []).length;
    const skippedCount  = (localSession?.skippedQuestions ?? []).length;

    return (
      <div className="w-full flex flex-col gap-4">
        {/* Header */}
        <p
          className="text-center text-[12px]"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          Question {currentQuestionIndex + 1} of {selectedQuestions.length}
        </p>

        {/* Progress */}
        <QAProgressBar
          totalQuestions={(localSession?.questions ?? []).length}
          answeredCount={(localSession?.answers ?? []).length}
          skippedCount={(localSession?.skippedQuestions ?? []).length}
        />

        {/* Current question */}
        {currentQuestion && (
          <div className="relative">
            <QAQuestionCard
              question={currentQuestion}
              onAnswer={handleAnswer}
              onSkip={handleSkip}
              isActive={!isRecordingAnswer}
            />
            {isRecordingAnswer && (
              <div
                className="absolute inset-0 rounded-xl flex items-center justify-center"
                style={{ backgroundColor: "rgba(10,10,10,0.6)" }}
              >
                <p
                  className="text-[13px] font-medium"
                  style={{ color: "var(--nf-text-secondary)" }}
                >
                  Saving your answer...
                </p>
              </div>
            )}
          </div>
        )}

        {/* Stop here */}
        <button
          type="button"
          onClick={handleStopHere}
          className="w-full py-2.5 rounded-md text-[13px] font-medium border transition-colors"
          style={{
            backgroundColor: "transparent",
            borderColor: "var(--nf-border)",
            color: "var(--nf-text-secondary)",
          }}
        >
          Stop here — Generate My Script
        </button>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // PHASE: done
  // ─────────────────────────────────────────────────────────────────────────
  const finalAnsweredCount = (localSession?.answers ?? []).length;
  const finalSkippedCount  = (localSession?.skippedQuestions ?? []).length;

  return (
    <div className="w-full flex flex-col gap-4">
      <NewsForgeCard title="Ready to write your script">
        {/* Final progress */}
        <QAProgressBar
          totalQuestions={(localSession?.questions ?? []).length}
          answeredCount={(localSession?.answers ?? []).length}
          skippedCount={(localSession?.skippedQuestions ?? []).length}
        />

        {/* Summary line */}
        <p
          className="text-[13px] mt-3"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          {finalAnsweredCount} question{finalAnsweredCount !== 1 ? "s" : ""} answered
          {finalSkippedCount > 0 ? ` · ${finalSkippedCount} skipped` : ""}
        </p>

        <p
          className="text-[13px] mt-3 leading-relaxed"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          Your answers have been added to the story brief. News Srshti will now
          write your script to broadcast standard.
        </p>
      </NewsForgeCard>

      {/* Generate button */}
      <button
        type="button"
        onClick={handleGenerateFromDone}
        className="w-full h-14 rounded-md text-[16px] font-bold transition-colors"
        style={{ backgroundColor: "var(--nf-accent)", color: "#fff" }}
      >
        Generate My Script →
      </button>

      <p
        className="text-center text-[12px]"
        style={{ color: "var(--nf-text-secondary)", opacity: 0.7 }}
      >
        Writing to BBC World Service standard. This takes 8–15 seconds.
      </p>
    </div>
  );
}
