"use client";

import { Button } from "@/components/ui/button";

interface ExportBarProps {
  onExportDocx: () => void;
  onExportPdf: () => void;
  onCopyText: () => void;
  onRegenerate: () => void;
  isExporting: boolean;
  isCopied?: boolean;
}

function SpinnerIcon() {
  return (
    <svg
      className="w-3.5 h-3.5 animate-spin"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="12" cy="12" r="10"
        stroke="currentColor"
        strokeWidth="4"
        className="opacity-25"
      />
      <path
        d="M4 12a8 8 0 018-8v4"
        fill="currentColor"
        className="opacity-75"
      />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg
      className="w-3.5 h-3.5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 019-9 9.75 9.75 0 016.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 01-9 9 9.75 9.75 0 01-6.74-2.74L3 16" />
      <path d="M3 21v-5h5" />
    </svg>
  );
}

export function ExportBar({
  onExportDocx,
  onExportPdf,
  onCopyText,
  onRegenerate,
  isExporting,
  isCopied = false,
}: ExportBarProps) {
  return (
    <div
      className="flex items-center justify-between gap-3 pt-4 border-t"
      style={{ borderTopColor: "var(--nf-border)" }}
    >
      {/* Left group: export actions */}
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onExportDocx}
          disabled={isExporting}
          style={{
            borderColor: "var(--nf-border)",
            color: "var(--nf-text-secondary)",
            backgroundColor: "transparent",
          }}
        >
          {isExporting ? <SpinnerIcon /> : null}
          Export .docx
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={onExportPdf}
          disabled={isExporting}
          style={{
            borderColor: "var(--nf-border)",
            color: "var(--nf-text-secondary)",
            backgroundColor: "transparent",
          }}
        >
          Export PDF
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={onCopyText}
          disabled={isExporting}
          style={{
            borderColor: isCopied ? "#16a34a" : "var(--nf-border)",
            color: isCopied ? "#22c55e" : "var(--nf-text-secondary)",
            backgroundColor: "transparent",
          }}
        >
          {isCopied ? "Copied ✓" : "Copy Script"}
        </Button>
      </div>

      {/* Right: regenerate */}
      <Button
        variant="ghost"
        size="sm"
        onClick={onRegenerate}
        disabled={isExporting}
        className="flex items-center gap-1.5"
        style={{ color: "var(--nf-text-secondary)" }}
      >
        <RefreshIcon />
        Regenerate
      </Button>
    </div>
  );
}
