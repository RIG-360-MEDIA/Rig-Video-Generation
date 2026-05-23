"use client";

import { useState } from "react";
import type { ClipConfig, ClipType } from "@/types";
import { CLIP_TYPES, MAX_CLIPS_PER_SCRIPT } from "@/lib/constants";

// ─── DurationInput ────────────────────────────────────────────────────────────
//
// Numeric-only duration field.
// Uses type="tel" to surface the numeric keypad on mobile devices without
// triggering the browser's scroll-to-increment behaviour that type="number"
// produces on desktop. Commits the value on blur so intermediate keystrokes
// (e.g. clearing the field to retype) do not push invalid state upward.

interface DurationInputProps {
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  disabled?: boolean;
  onChange: (seconds: number) => void;
}

function DurationInput({
  value,
  min,
  max,
  defaultValue,
  disabled,
  onChange,
}: DurationInputProps) {
  // draft holds the raw string the user is typing; committed value lives in props
  const [draft, setDraft] = useState<string | null>(null);

  const displayValue = draft !== null ? draft : String(value);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    // Allow only digits while typing
    const raw = e.target.value.replace(/[^0-9]/g, "");
    setDraft(raw);
  }

  function handleBlur() {
    const parsed = parseInt(displayValue, 10);
    if (!isNaN(parsed) && parsed >= min) {
      onChange(Math.min(parsed, max));
    } else {
      // Reset to default if empty or below minimum
      onChange(defaultValue);
    }
    setDraft(null);
  }

  function handleWheel(e: React.WheelEvent<HTMLInputElement>) {
    // Prevent trackpad / mouse-wheel from nudging the value
    e.preventDefault();
    e.currentTarget.blur();
  }

  return (
    <input
      type="tel"
      value={displayValue}
      onChange={handleChange}
      onBlur={handleBlur}
      onWheel={handleWheel}
      disabled={disabled}
      className="w-14 text-[12px] text-center px-1 py-1.5 rounded border outline-none tabular-nums"
      style={{
        backgroundColor: "var(--nf-surface)",
        borderColor: "var(--nf-border)",
        color: "var(--nf-text-primary)",
      }}
    />
  );
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface ClipConfiguratorProps {
  clips: ClipConfig[];
  onClipsChange: (clips: ClipConfig[]) => void;
  disabled?: boolean;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ClipConfigurator({
  clips,
  onClipsChange,
  disabled,
}: ClipConfiguratorProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  function handleAddClip(type: ClipType) {
    if (clips.length >= MAX_CLIPS_PER_SCRIPT) return;

    const clipMeta = CLIP_TYPES.find((c) => c.value === type);
    if (!clipMeta) return;

    const newClip: ClipConfig = {
      id: crypto.randomUUID(),
      type,
      label: "",
      durationSeconds: clipMeta.defaultDuration,
    };

    onClipsChange([...clips, newClip]);
  }

  function handleRemoveClip(clipId: string) {
    onClipsChange(clips.filter((c) => c.id !== clipId));
  }

  function handleUpdateClip(clipId: string, updates: Partial<ClipConfig>) {
    onClipsChange(
      clips.map((c) => (c.id === clipId ? { ...c, ...updates } : c))
    );
  }

  const canAdd = clips.length < MAX_CLIPS_PER_SCRIPT && !disabled;

  return (
    <div
      className="rounded-md border"
      style={{
        backgroundColor: "var(--nf-surface)",
        borderColor: "var(--nf-border)",
      }}
    >
      {/* Header toggle */}
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
        disabled={disabled}
      >
        <div className="flex items-center gap-2">
          <span
            className="text-[12px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            Clip configuration
          </span>
          {clips.length > 0 && (
            <span
              className="text-[11px] px-1.5 py-0.5 rounded-full font-medium"
              style={{
                backgroundColor: "var(--nf-accent)",
                color: "#fff",
              }}
            >
              {clips.length}
            </span>
          )}
        </div>
        <span
          className="text-[12px] transition-transform"
          style={{
            color: "var(--nf-text-muted)",
            transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)",
          }}
        >
          ▼
        </span>
      </button>

      {/* Expandable content */}
      <div
        style={{
          maxHeight: isExpanded ? "800px" : "0",
          overflow: "hidden",
          transition: "max-height 0.3s ease",
        }}
      >
        <div className="px-4 pb-4 space-y-3">
          {/* Description */}
          <p className="text-[11px]" style={{ color: "var(--nf-text-muted)" }}>
            Add B-Roll, SOT, or Package clips. Clips are additive — your script keeps its full word count.
            Clip durations stack on top.
          </p>

          {/* Add clip buttons */}
          <div className="flex flex-wrap gap-2">
            {CLIP_TYPES.map((ct) => (
              <button
                key={ct.value}
                type="button"
                onClick={() => handleAddClip(ct.value)}
                disabled={!canAdd}
                className="text-[11px] px-2.5 py-1.5 rounded border font-medium transition-colors disabled:opacity-40"
                style={{
                  borderColor: "var(--nf-border)",
                  color: "var(--nf-text-secondary)",
                  backgroundColor: "var(--nf-surface-raised)",
                }}
                title={ct.description}
              >
                + {ct.label}
              </button>
            ))}
          </div>

          {/* Clip list */}
          {clips.length > 0 && (
            <div className="space-y-2">
              {clips.map((clip, idx) => {
                const meta = CLIP_TYPES.find((c) => c.value === clip.type);
                const typeColor =
                  clip.type === "broll"
                    ? "#3b82f6"
                    : clip.type === "sot"
                    ? "#22c55e"
                    : "#d97706";

                return (
                  <div
                    key={clip.id}
                    className="rounded-md p-3"
                    style={{
                      backgroundColor: "var(--nf-surface-raised)",
                      borderLeft: `3px solid ${typeColor}`,
                      border: "1px solid var(--nf-border)",
                      borderLeftWidth: "3px",
                      borderLeftColor: typeColor,
                    }}
                  >
                    {/* Row 1: Type badge + remove button */}
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor: typeColor,
                            color: "#fff",
                          }}
                        >
                          {meta?.label ?? clip.type}
                        </span>
                        <span
                          className="text-[11px]"
                          style={{ color: "var(--nf-text-muted)" }}
                        >
                          Clip {idx + 1}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveClip(clip.id)}
                        disabled={disabled}
                        className="text-[11px] px-1.5 py-0.5 rounded hover:opacity-80"
                        style={{ color: "#dc2626" }}
                      >
                        Remove
                      </button>
                    </div>

                    {/* Row 2: Label input + duration */}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={clip.label}
                        onChange={(e) =>
                          handleUpdateClip(clip.id, { label: e.target.value })
                        }
                        placeholder={`Describe this ${meta?.label ?? "clip"}...`}
                        disabled={disabled}
                        className="flex-1 text-[12px] px-2 py-1.5 rounded border outline-none"
                        style={{
                          backgroundColor: "var(--nf-surface)",
                          borderColor: "var(--nf-border)",
                          color: "var(--nf-text-primary)",
                        }}
                        maxLength={200}
                      />
                      <div className="flex items-center gap-1">
                        <DurationInput
                          value={clip.durationSeconds}
                          min={meta?.minDuration ?? 1}
                          max={meta?.maxDuration ?? 300}
                          defaultValue={meta?.defaultDuration ?? 5}
                          disabled={disabled}
                          onChange={(seconds) =>
                            handleUpdateClip(clip.id, { durationSeconds: seconds })
                          }
                        />
                        <span
                          className="text-[11px]"
                          style={{ color: "var(--nf-text-muted)" }}
                        >
                          sec
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Summary */}
          {clips.length > 0 && (
            <p
              className="text-[11px] pt-1"
              style={{ color: "var(--nf-text-muted)" }}
            >
              {clips.length} clip{clips.length !== 1 ? "s" : ""} configured
              {" "}({clips.reduce((sum, c) => sum + c.durationSeconds, 0)}s total clip time)
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
