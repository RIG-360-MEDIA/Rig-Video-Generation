"use client";

/**
 * VoiceLibraryCard — one row in the user's voice library.
 * Inline rename, preview (singleton audio), delete with two-click confirm.
 */

import { useEffect, useRef, useState } from "react";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { useVoiceLibrary, type SavedVoice } from "@/lib/voice-library/store";
import { VoicePreviewButton } from "./voice-preview-button";

interface Props {
  voice: SavedVoice;
}

function fmtBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

function fmtAgo(iso: string | null): string {
  if (!iso) return "never used";
  const ms = Date.now() - new Date(iso).getTime();
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return `${day}d ago`;
}

export function VoiceLibraryCard({ voice }: Props) {
  const renameVoice = useVoiceLibrary((s) => s.renameVoice);
  const deleteVoice = useVoiceLibrary((s) => s.deleteVoice);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(voice.displayName);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  useEffect(() => {
    if (!confirmDelete) return;
    const t = setTimeout(() => setConfirmDelete(false), 3000);
    return () => clearTimeout(t);
  }, [confirmDelete]);

  function commitRename() {
    const cleaned = draft.trim();
    if (cleaned && cleaned !== voice.displayName) {
      renameVoice(voice.id, cleaned);
    } else {
      setDraft(voice.displayName);
    }
    setEditing(false);
  }

  function cancelRename() {
    setDraft(voice.displayName);
    setEditing(false);
  }

  function handleDelete() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    deleteVoice(voice.id);
  }

  return (
    <article
      className="rounded-xl border p-4 group"
      style={{
        backgroundColor: "var(--srshti-steel)",
        borderColor: "var(--srshti-steel)",
      }}
    >
      <div className="flex items-start gap-3">
        <VoicePreviewButton
          voiceId={voice.id}
          label={voice.displayName}
          size="md"
        />

        <div className="flex-1 min-w-0">
          {/* Title / rename */}
          {editing ? (
            <div className="flex items-center gap-1">
              <input
                ref={inputRef}
                value={draft}
                maxLength={64}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") cancelRename();
                }}
                className="flex-1 text-sm font-semibold rounded px-2 py-1 focus:outline-none focus:ring-2"
                style={{
                  backgroundColor: "var(--srshti-stage)",
                  color: "var(--srshti-bone)",
                  border: "1px solid var(--srshti-steel)",
                  // @ts-expect-error custom property
                  "--tw-ring-color": "var(--srshti-signal)",
                }}
              />
              <button
                type="button"
                onClick={commitRename}
                className="p-1 rounded hover:bg-white/5"
                style={{ color: "var(--srshti-live)" }}
                aria-label="Save name"
              >
                <Check size={14} />
              </button>
              <button
                type="button"
                onClick={cancelRename}
                className="p-1 rounded hover:bg-white/5"
                style={{ color: "var(--srshti-ash)" }}
                aria-label="Cancel rename"
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <h4
                className="font-semibold text-sm truncate"
                style={{ color: "var(--srshti-bone)" }}
                title={voice.displayName}
              >
                {voice.displayName}
              </h4>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-white/5"
                style={{ color: "var(--srshti-ash)" }}
                aria-label="Rename voice"
              >
                <Pencil size={11} />
              </button>
            </div>
          )}

          {/* Metadata row */}
          <div
            className="flex items-center gap-2 text-[11px] mt-1 font-mono"
            style={{ color: "var(--srshti-ash)" }}
          >
            <Badge>{voice.language === "en" ? "EN" : "HI"}</Badge>
            <Badge>{voice.gender}</Badge>
            <span>·</span>
            <span>
              {voice.referenceDurationSeconds
                ? `${voice.referenceDurationSeconds.toFixed(1)}s`
                : fmtBytes(voice.referenceSizeBytes)}
            </span>
          </div>

          {/* Usage row */}
          <div
            className="text-[10px] mt-1.5"
            style={{ color: "var(--srshti-ash)" }}
          >
            {voice.useCount > 0
              ? `Used ${voice.useCount} time${voice.useCount === 1 ? "" : "s"} · ${fmtAgo(voice.lastUsedAt)}`
              : "Not used yet"}
          </div>
        </div>

        {/* Delete */}
        <button
          type="button"
          onClick={handleDelete}
          className="p-1.5 rounded hover:bg-white/5 shrink-0 transition-opacity opacity-0 group-hover:opacity-100"
          style={{
            color: confirmDelete
              ? "rgb(248, 113, 113)"
              : "var(--srshti-ash)",
          }}
          aria-label={
            confirmDelete ? "Confirm delete" : "Delete voice"
          }
          title={
            confirmDelete
              ? "Click again to confirm delete"
              : "Delete voice"
          }
        >
          <Trash2 size={13} />
        </button>
      </div>
    </article>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="uppercase tracking-wider px-1.5 py-0.5 rounded text-[9px] font-semibold"
      style={{
        backgroundColor: "var(--srshti-stage)",
        color: "var(--srshti-pearl)",
        border: "1px solid var(--srshti-charcoal)",
      }}
    >
      {children}
    </span>
  );
}
