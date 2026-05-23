"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import type { GeneratedScript } from "@/types";
import { LANGUAGE_WPM } from "@/lib/constants";

// ─── Props ────────────────────────────────────────────────────────────────────

interface EditableScriptProps {
  script: GeneratedScript;
  onScriptChange: (updatedScript: GeneratedScript) => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function countWords(text: string): number {
  return text
    .replace(/\n+/g, " ")
    .split(/\s+/)
    .filter((w) => w.trim().length > 0).length;
}

interface WordStatus {
  color: string;
  label: string;
}

function getWordStatus(current: number, target: number): WordStatus {
  if (target === 0)
    return { color: "var(--nf-text-muted)", label: `${current} words` };

  const diff = (current - target) / target;
  const absDiff = Math.abs(diff);

  if (absDiff <= 0.05)
    return { color: "#22c55e", label: `${current} words  ✓ on target` };

  const dir = diff > 0 ? "over" : "under";

  if (absDiff <= 0.15)
    return { color: "#d97706", label: `${current} words  (slightly ${dir})` };

  return {
    color: "#dc2626",
    label: `${current} words  (${dir} by ${Math.round(absDiff * 100)}%)`,
  };
}

// ─── Auto-resize textarea ─────────────────────────────────────────────────────

interface AutoTextareaProps {
  value: string;
  onChange: (v: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  isSignoff: boolean;
}

function AutoTextarea({
  value,
  onChange,
  onCommit,
  onCancel,
  isSignoff,
}: AutoTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  // Focus and auto-resize on mount
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, []);

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    onChange(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = `${e.target.scrollHeight}px`;
  }

  return (
    <textarea
      ref={ref}
      value={value}
      onChange={handleChange}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
      onBlur={onCommit}
      className="w-full font-mono resize-none outline-none rounded-md"
      style={{
        fontSize: "18px",
        lineHeight: "1.9",
        letterSpacing: "0.01em",
        color: isSignoff ? "var(--nf-text-secondary)" : "var(--nf-text-primary)",
        fontStyle: isSignoff ? "italic" : "normal",
        backgroundColor: "var(--nf-surface-raised)",
        border: "1px solid #6366f1",
        padding: "8px 10px",
        overflow: "hidden",
      }}
    />
  );
}

// ─── Main component ────────────────────────────────────────────────────────────

export function EditableScript({ script, onScriptChange }: EditableScriptProps) {
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editValue, setEditValue] = useState<string>("");

  // Cancel any open edit when the script is replaced externally (e.g. regeneration)
  useEffect(() => {
    setEditingIdx(null);
    setEditValue("");
  }, [script.id]);

  const paragraphs = script.fullText
    .split("\n\n")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const lastIdx = paragraphs.length - 1;

  // Target word count derived from duration and WPM
  const targetWords = useMemo(() => {
    const durationSecs = parseInt(String(script.targetDuration), 10);
    const wpm = LANGUAGE_WPM[script.language] ?? 150;
    return Math.round((durationSecs / 60) * wpm);
  }, [script.targetDuration, script.language]);

  // Live word count — reflects in-progress edit
  const liveWordCount = useMemo(() => {
    if (editingIdx === null) return script.wordCount;
    const updated = [...paragraphs];
    updated[editingIdx] = editValue;
    return countWords(updated.join("\n\n"));
  }, [editingIdx, editValue, paragraphs, script.wordCount]);

  const wordStatus = getWordStatus(liveWordCount, targetWords);

  // ── Edit lifecycle ────────────────────────────────────────────────────────

  function startEditing(idx: number) {
    setEditingIdx(idx);
    setEditValue(paragraphs[idx]);
  }

  function commitEdit() {
    if (editingIdx === null) return;

    const trimmed = editValue.trim();

    // Don't create empty paragraphs
    if (trimmed.length === 0) {
      cancelEdit();
      return;
    }

    const updated = [...paragraphs];
    updated[editingIdx] = trimmed;
    const newFullText = updated.join("\n\n");
    const newWordCount = countWords(newFullText);

    setEditingIdx(null);
    setEditValue("");

    onScriptChange({
      ...script,
      fullText: newFullText,
      wordCount: newWordCount,
    });
  }

  function cancelEdit() {
    setEditingIdx(null);
    setEditValue("");
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div>
      {/* Hint */}
      <p
        className="text-[11px] mb-4 italic"
        style={{ color: "var(--nf-text-muted)" }}
      >
        Click any paragraph to edit it. Press Escape to cancel, or click outside to save.
      </p>

      {/* Paragraphs */}
      {paragraphs.map((para, idx) => {
        const isSignoff = idx === lastIdx;
        const isEditing = editingIdx === idx;

        return (
          <div
            key={idx}
            style={{
              marginBottom: isSignoff ? "0" : "28px",
              marginTop: isSignoff ? "36px" : "0",
              borderTop: isSignoff ? "1px solid var(--nf-border)" : "none",
              paddingTop: isSignoff ? "20px" : "0",
            }}
          >
            {isEditing ? (
              <AutoTextarea
                value={editValue}
                onChange={setEditValue}
                onCommit={commitEdit}
                onCancel={cancelEdit}
                isSignoff={isSignoff}
              />
            ) : (
              <p
                onClick={() => startEditing(idx)}
                className="font-mono rounded cursor-text transition-opacity hover:opacity-80"
                style={{
                  fontSize: "18px",
                  lineHeight: "1.9",
                  letterSpacing: "0.01em",
                  color: isSignoff
                    ? "var(--nf-text-secondary)"
                    : "var(--nf-text-primary)",
                  fontStyle: isSignoff ? "italic" : "normal",
                  padding: "4px 6px",
                  margin: "-4px -6px",
                }}
                title="Click to edit"
              >
                {para}
              </p>
            )}
          </div>
        );
      })}

      {/* Live word count */}
      <div
        className="mt-5 pt-3 flex flex-wrap items-center gap-x-3 gap-y-1"
        style={{ borderTop: "1px solid var(--nf-border)" }}
      >
        <span
          className="text-[12px] font-mono tabular-nums font-semibold"
          style={{ color: wordStatus.color }}
        >
          {wordStatus.label}
        </span>
        <span
          className="text-[11px]"
          style={{ color: "var(--nf-text-muted)" }}
        >
          · target {targetWords} words
        </span>
      </div>
    </div>
  );
}
