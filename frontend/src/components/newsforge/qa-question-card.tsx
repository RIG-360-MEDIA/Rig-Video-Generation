"use client";

import { useState } from "react";
import type { QAQuestion } from "@/types";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface QAQuestionCardProps {
  question: QAQuestion;
  onAnswer: (questionId: string, answer: string) => void;
  onSkip: (questionId: string) => void;
  isActive: boolean;
}

export function QAQuestionCard({
  question,
  onAnswer,
  onSkip,
  isActive,
}: QAQuestionCardProps) {
  const [answerText, setAnswerText] = useState("");

  function handleSubmit() {
    const trimmed = answerText.trim();
    if (!trimmed) return;
    onAnswer(question.id, trimmed);
    setAnswerText("");
  }

  return (
    <div
      className={cn(
        "rounded-xl border p-5 transition-all duration-300",
        isActive ? "opacity-100" : "opacity-50 pointer-events-none"
      )}
      style={{
        backgroundColor: "var(--nf-surface)",
        borderColor: isActive ? "var(--nf-accent)" : "var(--nf-border)",
      }}
    >
      {/* Header row */}
      <div className="flex items-start justify-between gap-3 mb-3">
        <p
          className="text-[16px] font-semibold leading-snug"
          style={{ color: "var(--nf-text-primary)" }}
        >
          {question.questionText}
        </p>

        {/* Category badge */}
        <span
          className="text-[10px] font-semibold uppercase tracking-widest px-2 py-0.5 rounded-full flex-shrink-0"
          style={{
            backgroundColor: "var(--nf-surface-raised)",
            color: "var(--nf-text-muted)",
            border: "1px solid var(--nf-border)",
          }}
        >
          {question.category}
        </span>
      </div>

      {/* Help text */}
      {question.helpText && (
        <p
          className="text-[13px] italic mb-4"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          {question.helpText}
        </p>
      )}

      {/* Answer textarea */}
      <Textarea
        value={answerText}
        onChange={(e) => setAnswerText(e.target.value)}
        placeholder="Type your answer here..."
        rows={3}
        className="resize-none text-[14px] mb-3"
        style={{
          backgroundColor: "var(--nf-surface-raised)",
          borderColor: "var(--nf-border)",
          color: "var(--nf-text-primary)",
        }}
        disabled={!isActive}
      />

      {/* Action buttons */}
      <div className="flex items-center gap-2">
        <Button
          onClick={handleSubmit}
          disabled={!isActive || !answerText.trim()}
          size="sm"
          className="font-semibold"
          style={{
            backgroundColor: "var(--nf-accent)",
            color: "white",
          }}
        >
          Submit Answer
        </Button>
        <Button
          onClick={() => onSkip(question.id)}
          disabled={!isActive}
          variant="ghost"
          size="sm"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          Skip this question
        </Button>
      </div>
    </div>
  );
}
