"use client";

import { useState } from "react";
import { Download, Play, Trash2 } from "lucide-react";

import { getAudioBlob, removeAudioBlob } from "@/lib/audio-store";
import type { GenerationHistory } from "@/types/news-srshti";

interface Props {
  item: GenerationHistory;
  onDelete: (id: string) => void;
}

export function HistoryItem({ item, onDelete }: Props) {
  const [playing, setPlaying] = useState(false);
  const blobUrl = getAudioBlob(item.id);

  return (
    <div
      className="rounded-lg border p-4 group"
      style={{
        backgroundColor: "var(--nf-surface-raised)",
        borderColor: "var(--nf-border)",
      }}
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span
              className="text-sm font-semibold"
              style={{ color: "var(--nf-text-primary)" }}
            >
              {item.profile_display_name}
            </span>
            <span
              className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded font-medium"
              style={{
                backgroundColor: item.is_draft
                  ? "rgba(245, 158, 11, 0.15)"
                  : "rgba(34, 197, 94, 0.15)",
                color: item.is_draft
                  ? "rgb(252, 211, 77)"
                  : "rgb(74, 222, 128)",
              }}
            >
              {item.is_draft ? "Draft" : "Broadcast"}
            </span>
            <span
              className="text-[10px] uppercase tracking-wide font-mono"
              style={{ color: "var(--nf-text-muted)" }}
            >
              {item.language}
            </span>
          </div>
          <p
            className="text-xs italic line-clamp-2"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            “{item.text_preview}”
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            removeAudioBlob(item.id);
            onDelete(item.id);
          }}
          className="opacity-0 group-hover:opacity-100 transition-opacity p-1.5 rounded hover:bg-white/5"
          aria-label="Delete entry"
          style={{ color: "rgb(248, 113, 113)" }}
        >
          <Trash2 size={14} />
        </button>
      </div>

      {/* Player */}
      {blobUrl ? (
        <audio
          src={blobUrl}
          controls
          className="w-full mt-2"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
      ) : (
        <div
          className="rounded p-2 text-[11px] italic mt-2"
          style={{
            backgroundColor: "var(--nf-surface)",
            color: "var(--nf-text-muted)",
          }}
        >
          Audio not in memory (page reloaded since generation). Re-generate to replay.
        </div>
      )}

      {/* Footer */}
      <div
        className="flex items-center justify-between gap-3 mt-3 pt-3 border-t text-[11px]"
        style={{
          borderColor: "var(--nf-border)",
          color: "var(--nf-text-muted)",
        }}
      >
        <div className="flex items-center gap-3 flex-wrap">
          <span>
            <span className="opacity-60">Engine:</span>{" "}
            <span className="font-mono" style={{ color: "var(--nf-text-primary)" }}>
              {item.engine_used}
            </span>
          </span>
          <span>
            <span className="opacity-60">Dur:</span>{" "}
            <span className="font-mono">{item.duration_seconds.toFixed(1)}s</span>
          </span>
          <span>
            <span className="opacity-60">Gen:</span>{" "}
            <span className="font-mono">
              {(item.generation_time_ms / 1000).toFixed(1)}s
            </span>
          </span>
          <span className="opacity-60">
            {new Date(item.timestamp).toLocaleString()}
          </span>
        </div>
        {blobUrl && (
          <a
            href={blobUrl}
            download={`${item.profile_id}-${item.id.slice(0, 8)}.wav`}
            className="inline-flex items-center gap-1 hover:underline"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            <Download size={11} /> Download
          </a>
        )}
      </div>
    </div>
  );
}
