"use client";

import { Download, Volume2 } from "lucide-react";
import type { GenerationResult } from "@/types/news-srshti";

interface Props {
  result: GenerationResult;
}

function fmtTime(s: number): string {
  if (!Number.isFinite(s)) return "—";
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, "0")}`;
}

function fmtBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export function AudioResult({ result }: Props) {
  return (
    <div
      className="rounded-lg border overflow-hidden"
      style={{
        backgroundColor: "var(--nf-surface-raised)",
        borderColor: "var(--nf-border)",
      }}
    >
      {/* header */}
      <div
        className="flex items-center justify-between px-4 py-3 border-b"
        style={{ borderColor: "var(--nf-border)" }}
      >
        <div className="flex items-center gap-2">
          <Volume2 size={16} color="var(--nf-accent)" />
          <span
            className="text-sm font-medium"
            style={{ color: "var(--nf-text-primary)" }}
          >
            Generated Audio
          </span>
          {result.isDraft ? (
            <span
              className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded"
              style={{
                backgroundColor: "rgba(245, 158, 11, 0.15)",
                color: "rgb(252, 211, 77)",
              }}
            >
              Draft
            </span>
          ) : (
            <span
              className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded"
              style={{
                backgroundColor: "rgba(34, 197, 94, 0.15)",
                color: "rgb(74, 222, 128)",
              }}
            >
              Broadcast
            </span>
          )}
        </div>
        <a
          href={result.blobUrl}
          download={`news-srshti-${result.voiceProfile}.wav`}
          className="flex items-center gap-1.5 text-xs hover:underline"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          <Download size={14} />
          Download
        </a>
      </div>

      {/* player */}
      <div className="px-4 py-3">
        <audio src={result.blobUrl} controls className="w-full" />
      </div>

      {/* metadata */}
      <div
        className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 py-3 border-t text-xs"
        style={{
          borderColor: "var(--nf-border)",
          color: "var(--nf-text-muted)",
        }}
      >
        <div>
          <div className="uppercase tracking-wide opacity-60">Engine</div>
          <div className="mt-0.5 font-mono" style={{ color: "var(--nf-text-primary)" }}>
            {result.engineUsed}
          </div>
        </div>
        <div>
          <div className="uppercase tracking-wide opacity-60">Duration</div>
          <div className="mt-0.5 font-mono" style={{ color: "var(--nf-text-primary)" }}>
            {fmtTime(result.durationSeconds)}
          </div>
        </div>
        <div>
          <div className="uppercase tracking-wide opacity-60">Gen. Time</div>
          <div className="mt-0.5 font-mono" style={{ color: "var(--nf-text-primary)" }}>
            {result.generationTime.toFixed(1)}s
          </div>
        </div>
        <div>
          <div className="uppercase tracking-wide opacity-60">Size</div>
          <div className="mt-0.5 font-mono" style={{ color: "var(--nf-text-primary)" }}>
            {fmtBytes(result.bytes)}
          </div>
        </div>
      </div>
    </div>
  );
}
