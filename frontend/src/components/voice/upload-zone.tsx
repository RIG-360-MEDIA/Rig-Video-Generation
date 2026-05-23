"use client";

import { useRef, useState } from "react";
import { Upload, X } from "lucide-react";

interface Props {
  file: File | null;
  onChange: (file: File | null) => void;
  accept?: string;
  disabled?: boolean;
}

export function UploadZone({
  file,
  onChange,
  accept = ".wav,.mp3,audio/wav,audio/mpeg",
  disabled = false,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    onChange(files[0]);
  }

  if (file) {
    return (
      <div
        className="rounded-lg border p-3 flex items-center justify-between gap-3"
        style={{
          backgroundColor: "var(--nf-surface-raised)",
          borderColor: "var(--nf-border)",
        }}
      >
        <div className="min-w-0">
          <div
            className="text-sm font-medium truncate"
            style={{ color: "var(--nf-text-primary)" }}
          >
            {file.name}
          </div>
          <div className="text-[11px]" style={{ color: "var(--nf-text-muted)" }}>
            {(file.size / 1024).toFixed(0)} KB
          </div>
        </div>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="p-1.5 rounded hover:bg-white/5 shrink-0"
          aria-label="Remove file"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (disabled) return;
        handleFiles(e.dataTransfer.files);
      }}
      disabled={disabled}
      className="w-full rounded-lg border-2 border-dashed p-6 flex flex-col items-center gap-2 transition-colors hover:bg-white/[0.02] disabled:opacity-50 disabled:cursor-not-allowed"
      style={{
        backgroundColor: dragOver ? "rgba(220, 38, 38, 0.08)" : "transparent",
        borderColor: dragOver ? "var(--nf-accent)" : "var(--nf-border)",
        color: "var(--nf-text-secondary)",
      }}
    >
      <Upload size={20} />
      <div className="text-sm">
        <span style={{ color: "var(--nf-text-primary)" }}>Click to upload</span>{" "}
        or drag &amp; drop
      </div>
      <div className="text-[11px]" style={{ color: "var(--nf-text-muted)" }}>
        WAV or MP3 · 10–60 s · clean speech
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
    </button>
  );
}
