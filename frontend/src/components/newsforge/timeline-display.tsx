"use client";

import type { Timeline, TimelineSegment } from "@/types";

// ─── Props ────────────────────────────────────────────────────────────────────

interface TimelineDisplayProps {
  timeline: Timeline;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (m === 0) return `${s}s`;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function segmentColor(type: TimelineSegment["type"]): string {
  switch (type) {
    case "anchor-oncamera":
      return "#6366f1"; // indigo
    case "anchor-narration":
      return "#8b5cf6"; // violet
    case "broll":
      return "#3b82f6"; // blue
    case "sot":
      return "#22c55e"; // green
    case "package":
      return "#d97706"; // amber
    default:
      return "var(--nf-text-muted)";
  }
}

function segmentIcon(type: TimelineSegment["type"]): string {
  switch (type) {
    case "anchor-oncamera":
      return "🎙";
    case "anchor-narration":
      return "🗣";
    case "broll":
      return "🎬";
    case "sot":
      return "💬";
    case "package":
      return "📦";
    default:
      return "•";
  }
}

// ─── Component ────────────────────────────────────────────────────────────────

export function TimelineDisplay({ timeline }: TimelineDisplayProps) {
  if (timeline.segments.length === 0) return null;

  const totalDuration = timeline.totalDurationSeconds;

  return (
    <div
      className="rounded-xl border p-4"
      style={{
        backgroundColor: "var(--nf-surface)",
        borderColor: "var(--nf-border)",
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <p
          className="text-[13px] font-semibold"
          style={{ color: "var(--nf-text-primary)" }}
        >
          Broadcast Timeline
        </p>
        <p
          className="text-[11px] tabular-nums"
          style={{ color: "var(--nf-text-muted)" }}
        >
          {formatTime(totalDuration)} total
        </p>
      </div>

      {/* Visual bar */}
      <div
        className="flex rounded-md overflow-hidden mb-3"
        style={{ height: "28px" }}
        role="img"
        aria-label="Timeline segments visualisation"
      >
        {timeline.segments.map((seg) => {
          const widthPct = totalDuration > 0
            ? (seg.durationSeconds / totalDuration) * 100
            : 0;
          if (widthPct < 0.5) return null;

          return (
            <div
              key={seg.id}
              className="flex items-center justify-center text-[9px] font-bold text-white overflow-hidden"
              style={{
                width: `${widthPct}%`,
                backgroundColor: segmentColor(seg.type),
                minWidth: widthPct > 3 ? "auto" : "4px",
              }}
              title={`${seg.label} (${formatTime(seg.startTime)} - ${formatTime(seg.endTime)})`}
            >
              {widthPct > 8 && (
                <span className="truncate px-1">
                  {segmentIcon(seg.type)} {seg.durationSeconds}s
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Segment list */}
      <div className="space-y-1.5">
        {timeline.segments.map((seg) => {
          const isAnchor =
            seg.type === "anchor-oncamera" || seg.type === "anchor-narration";
          const clipPlaceholder =
            seg.type === "sot"
              ? "[ INTERVIEW CLIP PLAYS — ANCHOR SILENT ]"
              : seg.type === "package"
              ? "[ REPORTER PACKAGE PLAYS ]"
              : seg.type === "broll"
              ? "[ B-ROLL PLAYS ]"
              : null;

          return (
            <div
              key={seg.id}
              className="rounded px-2 pt-1.5 pb-2 text-[12px]"
              style={{ backgroundColor: "var(--nf-surface-raised)" }}
            >
              {/* Top row: dot / time / icon / label / duration */}
              <div className="flex items-center gap-2">
                {/* Color dot */}
                <div
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: segmentColor(seg.type) }}
                />

                {/* Time range */}
                <span
                  className="tabular-nums w-[80px] shrink-0"
                  style={{ color: "var(--nf-text-muted)" }}
                >
                  {formatTime(seg.startTime)} - {formatTime(seg.endTime)}
                </span>

                {/* Icon + label */}
                <span className="shrink-0">{segmentIcon(seg.type)}</span>
                <span
                  className="flex-1 truncate font-medium"
                  style={{ color: "var(--nf-text-primary)" }}
                >
                  {seg.label}
                </span>

                {/* Duration */}
                <span
                  className="tabular-nums shrink-0"
                  style={{ color: "var(--nf-text-secondary)" }}
                >
                  {seg.durationSeconds.toFixed(1)}s
                </span>
              </div>

              {/* Content preview row */}
              {isAnchor && seg.scriptText && (
                <p
                  className="mt-1.5 ml-[100px] text-[11px] leading-snug line-clamp-3"
                  style={{ color: "var(--nf-text-secondary)" }}
                >
                  {seg.scriptText}
                </p>
              )}
              {!isAnchor && clipPlaceholder && (
                <p
                  className="mt-1.5 ml-[100px] text-[11px] italic"
                  style={{ color: "var(--nf-text-muted)" }}
                >
                  {clipPlaceholder}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Summary stats */}
      <div
        className="flex gap-4 mt-3 pt-3"
        style={{ borderTop: "1px solid var(--nf-border)" }}
      >
        <div>
          <p
            className="text-[10px] uppercase tracking-wider"
            style={{ color: "var(--nf-text-muted)" }}
          >
            Anchor reading
          </p>
          <p
            className="text-[13px] font-semibold tabular-nums"
            style={{ color: "#8b5cf6" }}
          >
            {formatTime(timeline.scriptReadingDurationSeconds)}
          </p>
        </div>
        <div>
          <p
            className="text-[10px] uppercase tracking-wider"
            style={{ color: "var(--nf-text-muted)" }}
          >
            Clips
          </p>
          <p
            className="text-[13px] font-semibold tabular-nums"
            style={{ color: "#3b82f6" }}
          >
            {formatTime(timeline.clipsDurationSeconds)}
          </p>
        </div>
        <div>
          <p
            className="text-[10px] uppercase tracking-wider"
            style={{ color: "var(--nf-text-muted)" }}
          >
            Total broadcast
          </p>
          <p
            className="text-[13px] font-semibold tabular-nums"
            style={{ color: "var(--nf-text-primary)" }}
          >
            {formatTime(timeline.totalDurationSeconds)}
          </p>
        </div>
      </div>
    </div>
  );
}
