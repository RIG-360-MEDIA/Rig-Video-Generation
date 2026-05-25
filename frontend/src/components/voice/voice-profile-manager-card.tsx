"use client";

import { useState } from "react";
import { Mic, Upload, CheckCircle2, Trash2, Play, Pause, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { UploadZone } from "./upload-zone";
import { RecordModal } from "./record-modal";
import {
  deleteReferenceAudio,
  getReferenceAudioUrl,
  uploadReferenceAudio,
} from "@/services/news-srshti-client";
import type { VoiceProfile } from "@/types/news-srshti";

interface Props {
  profile: VoiceProfile;
  onChange: () => void;          // refetch /voices
  isPlaying: boolean;
  onTogglePlay: () => void;
}

export function VoiceProfileManagerCard({
  profile,
  onChange,
  isPlaying,
  onTogglePlay,
}: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [showRecord, setShowRecord] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const hasRef = profile.reference_audio_exists;

  async function handleUpload() {
    if (!file) return;
    setUploading(true);
    try {
      const r = await uploadReferenceAudio(profile.profile_id, file, false);
      if (r.success) {
        toast.success(`Cloned voice for ${profile.display_name}`);
        setFile(null);
        onChange();
      } else {
        toast.error(r.error || r.message || "Clone failed");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    try {
      await deleteReferenceAudio(profile.profile_id);
      toast.success(`Removed reference for ${profile.display_name}`);
      onChange();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
    setConfirmDelete(false);
  }

  return (
    <>
      <div
        className="rounded-xl border p-5"
        style={{
          backgroundColor: "var(--nf-surface-raised)",
          borderColor: hasRef
            ? "rgba(74, 222, 128, 0.3)"
            : "var(--nf-border)",
        }}
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <div
              className="font-semibold text-sm flex items-center gap-2"
              style={{ color: "var(--nf-text-primary)" }}
            >
              {profile.display_name}
              {hasRef && (
                <CheckCircle2 size={14} style={{ color: "rgb(74, 222, 128)" }} />
              )}
            </div>
            <div
              className="text-[11px] mt-0.5"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              {profile.language} · {profile.gender} · {profile.style}
            </div>
          </div>
          <span
            className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded shrink-0"
            style={{
              backgroundColor: hasRef
                ? "rgba(34, 197, 94, 0.15)"
                : "var(--nf-surface)",
              color: hasRef
                ? "rgb(74, 222, 128)"
                : "var(--nf-text-muted)",
            }}
          >
            {hasRef ? "Cloned" : "No reference"}
          </span>
        </div>

        {/* Current reference playback */}
        {hasRef && (
          <div
            className="rounded-lg border p-2 flex items-center gap-2 mb-3"
            style={{
              backgroundColor: "var(--nf-surface)",
              borderColor: "var(--nf-border)",
            }}
          >
            <button
              type="button"
              onClick={onTogglePlay}
              className="p-1.5 rounded hover:bg-white/5"
              style={{ color: "var(--nf-accent)" }}
            >
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <span
              className="text-xs flex-1 truncate"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              {profile.reference_audio_filename}
            </span>
            <button
              type="button"
              onClick={handleDelete}
              className="p-1.5 rounded hover:bg-white/5"
              style={{
                color: confirmDelete
                  ? "rgb(248, 113, 113)"
                  : "var(--nf-text-muted)",
              }}
              aria-label={confirmDelete ? "Confirm delete" : "Delete reference"}
            >
              <Trash2 size={13} />
            </button>
          </div>
        )}

        {/* Upload / record */}
        <UploadZone file={file} onChange={setFile} disabled={uploading} />

        <div className="flex gap-2 mt-3">
          <Button
            onClick={() => setShowRecord(true)}
            variant="outline"
            size="sm"
            disabled={uploading}
            style={{
              borderColor: "var(--nf-border)",
              color: "var(--nf-text-secondary)",
              backgroundColor: "transparent",
              flex: 1,
            }}
          >
            <Mic size={13} className="mr-1.5" />
            Record
          </Button>
          <Button
            onClick={handleUpload}
            disabled={!file || uploading}
            size="sm"
            style={{
              backgroundColor: "var(--nf-accent)",
              color: "white",
              flex: 1,
            }}
          >
            {uploading ? (
              <>
                <Loader2 size={13} className="mr-1.5 animate-spin" />
                Uploading…
              </>
            ) : (
              <>
                <Upload size={13} className="mr-1.5" />
                {hasRef ? "Replace" : "Upload"}
              </>
            )}
          </Button>
        </div>
      </div>

      <RecordModal
        open={showRecord}
        onClose={() => setShowRecord(false)}
        onCapture={(f) => {
          setFile(f);
          setShowRecord(false);
        }}
        profileName={profile.display_name}
      />
    </>
  );
}
