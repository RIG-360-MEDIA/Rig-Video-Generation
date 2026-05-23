"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { toast } from "sonner";
import type {
  GeneratedScript,
  UserSubmission,
  ScriptPreferences,
  ScriptDuration,
  NewsCategory,
  ScriptTone,
  AnchorFormat,
  ExportScriptResponse,
  ApiResponse,
  ClipConfig,
  InsertClipsResponse,
} from "@/types";
import {
  SCRIPT_DURATIONS,
  NEWS_CATEGORIES,
  SCRIPT_TONES,
  ANCHOR_FORMATS,
} from "@/lib/constants";

import { calculateTimeline, splitScriptAtPositions } from "@/lib/timeline-engine";

// Direct sibling imports — avoids circular dependency via barrel
import { NewsForgeCard } from "./newsforge-card";
import { ScriptMetaBar } from "./script-meta-bar";
import { ExportBar } from "./export-bar";
import { ErrorDisplay } from "./error-display";
import { GeneratingLoader } from "./generating-loader";
import { ClipConfigurator } from "./clip-configurator";
import { TimelineDisplay } from "./timeline-display";
import { DraggableTimeline } from "./draggable-timeline";
import { EditableScript } from "./editable-script";

// ─── Props ─────────────────────────────────────────────────────────────────────

interface ScriptStepProps {
  script: GeneratedScript;
  userSubmission: UserSubmission;
  onRegenerate: (updatedPreferences: ScriptPreferences) => void;
  onStartOver: () => void;
  onUpdateScript?: (script: GeneratedScript) => void;
  isRegenerating: boolean;
  contentWarning?: string | null;
}

// ─── Small helpers ─────────────────────────────────────────────────────────────

function formatDurationLabel(seconds: number): string {
  if (seconds < 60) return `${seconds}-second`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (s === 0) return `${m}-minute`;
  return `${m}m ${s}s`;
}

function accuracyColor(pct: number): string {
  if (pct >= 95) return "#22c55e";
  if (pct >= 85) return "#d97706";
  return "#dc2626";
}

/** Decode a base64 string to an ArrayBuffer for binary-safe Blob construction. */
function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binaryStr = atob(b64);
  const buf = new ArrayBuffer(binaryStr.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < binaryStr.length; i++) {
    view[i] = binaryStr.charCodeAt(i);
  }
  return buf;
}

function triggerDownload(buffer: ArrayBuffer, fileName: string, mimeType: string): void {
  const blob = new Blob([buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── Stat box ─────────────────────────────────────────────────────────────────

interface StatBoxProps {
  label: string;
  value: string;
  color?: string;
  icon?: string;
}

function StatBox({ label, value, color, icon }: StatBoxProps) {
  return (
    <div
      className="flex flex-col items-center justify-center text-center px-4 py-3 rounded-lg"
      style={{ backgroundColor: "var(--nf-bg)", border: "1px solid var(--nf-border)" }}
    >
      <div
        className="text-2xl font-bold leading-none mb-1"
        style={{ color: color ?? "var(--nf-text-primary)" }}
      >
        {icon ? `${icon} ${value}` : value}
      </div>
      <div className="text-[11px] uppercase tracking-wider" style={{ color: "var(--nf-text-muted)" }}>
        {label}
      </div>
    </div>
  );
}

// ─── Select field ─────────────────────────────────────────────────────────────

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  getLabel?: (v: T) => string;
}

function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  getLabel,
}: SelectFieldProps<T>) {
  return (
    <div className="flex flex-col gap-1.5">
      <label
        className="text-[12px] uppercase tracking-wider font-medium"
        style={{ color: "var(--nf-text-secondary)" }}
      >
        {label}
      </label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="rounded-lg px-3 py-2 text-[13px] outline-none"
        style={{
          backgroundColor: "var(--nf-bg)",
          border: "1px solid var(--nf-border)",
          color: "var(--nf-text-primary)",
        }}
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {getLabel ? getLabel(opt) : opt}
          </option>
        ))}
      </select>
    </div>
  );
}

// ─── Main component ────────────────────────────────────────────────────────────

export function ScriptStep({
  script,
  userSubmission,
  onRegenerate,
  onStartOver,
  onUpdateScript,
  isRegenerating,
  contentWarning,
}: ScriptStepProps) {
  // Copy state
  const [isCopied, setIsCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Export state
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Mode B clip state
  const [modeBClips, setModeBClips] = useState<ClipConfig[]>(script.clips ?? []);
  const [isInsertingClips, setIsInsertingClips] = useState(false);
  const [clipError, setClipError] = useState<string | null>(null);

  // ── Clip drag positions (parallel array indexed with script.clips) ───────
  // Initialized from insertAfterParagraph values; falls back to even distribution.
  const initClipPositions = useCallback(() => {
    const clips = script.clips ?? [];
    const paraCount = script.fullText
      .split("\n\n")
      .filter((p) => p.trim().length > 0).length;
    return clips.map((clip, i) => {
      if (clip.insertAfterParagraph !== undefined) return clip.insertAfterParagraph;
      return Math.floor((i / Math.max(clips.length, 1)) * Math.max(paraCount - 1, 0));
    });
  }, [script.clips, script.fullText]); // eslint-disable-line react-hooks/exhaustive-deps

  const [clipPositions, setClipPositions] = useState<number[]>(initClipPositions);

  // Keep clipPositions in sync when clips change (e.g. after Mode B apply or regen)
  useEffect(() => {
    setClipPositions(initClipPositions());
  }, [initClipPositions]);

  // Regenerate panel state
  const [showRegeneratePanel, setShowRegeneratePanel] = useState(false);
  const regenPanelRef = useRef<HTMLDivElement>(null);

  // Regen preference state — initialised from current script (not original submission)
  const durationValue = String(script.targetDuration) as ScriptDuration;
  const [regenDuration, setRegenDuration] = useState<ScriptDuration>(
    SCRIPT_DURATIONS.some((d) => d.value === durationValue)
      ? durationValue
      : userSubmission.preferences.duration
  );
  const [regenCategory, setRegenCategory] = useState<NewsCategory>(
    script.category ?? userSubmission.preferences.category
  );
  const [regenTone, setRegenTone] = useState<ScriptTone>(
    script.tone ?? userSubmission.preferences.tone
  );
  const [regenAnchorFormat, setRegenAnchorFormat] = useState<AnchorFormat>(
    script.anchorFormat ?? userSubmission.preferences.anchorFormat
  );

  // Hide regen panel when regeneration starts
  useEffect(() => {
    if (isRegenerating) {
      setShowRegeneratePanel(false);
    }
  }, [isRegenerating]);

  // Auto-dismiss export error after 5 seconds
  useEffect(() => {
    if (exportError) {
      exportErrorTimerRef.current = setTimeout(() => {
        setExportError(null);
      }, 5000);
    }
    return () => {
      if (exportErrorTimerRef.current) {
        clearTimeout(exportErrorTimerRef.current);
      }
    };
  }, [exportError]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (exportErrorTimerRef.current) clearTimeout(exportErrorTimerRef.current);
    };
  }, []);

  // ── Copy handler ─────────────────────────────────────────────────────────
  async function handleCopyText(): Promise<void> {
    try {
      await navigator.clipboard.writeText(script.fullText);
      setIsCopied(true);
      toast.success("Script copied to clipboard");
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setIsCopied(false), 2000);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  // ── Export handler for DOCX / TXT ───────────────────────────────────────
  async function handleExport(format: "docx" | "txt"): Promise<void> {
    setIsExporting(true);
    setExportError(null);

    try {
      const response = await fetch("/api/export-script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          script,
          format,
          includeSegmentLabels: false,
          includeTimestamps: true,
        }),
      });

      const data = (await response.json()) as ApiResponse<ExportScriptResponse>;

      if (!response.ok || !data.success || !data.data) {
        setExportError(
          data.error?.message ?? "Export failed. Please try again."
        );
        setIsExporting(false);
        return;
      }

      const buffer = base64ToArrayBuffer(data.data.fileBase64);
      triggerDownload(buffer, data.data.fileName, data.data.mimeType);

      const labels: Record<string, string> = {
        docx: "Script exported as Word document",
        txt:  "Script exported as text file",
      };
      toast.success(labels[format] ?? "Export complete");
    } catch {
      setExportError("Connection lost during export. Please try again.");
    } finally {
      setIsExporting(false);
    }
  }

  // ── PDF export — opens a print-ready page in a new tab ───────────────────
  // Uses the browser's native renderer instead of jsPDF so that Devanagari
  // (Hindi) and other complex scripts render correctly via Noto Sans fonts.
  async function handleExportPdf(): Promise<void> {
    setIsExporting(true);
    setExportError(null);

    try {
      const response = await fetch("/api/export-script/print", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          script,
          format: "pdf",
          includeSegmentLabels: false,
          includeTimestamps: true,
        }),
      });

      if (!response.ok) {
        setExportError("Failed to prepare print view. Please try again.");
        return;
      }

      const html = await response.text();

      // Build a Blob URL so the new tab has a real URL (not "about:blank").
      // Browsers show the page URL in print headers — blob: URLs are far cleaner
      // than about:blank.  The HTML itself handles the auto-print trigger once
      // fonts are loaded, so we just need to open the right URL.
      const blob    = new Blob([html], { type: "text/html; charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);

      // Revoke after 60 s — enough for fonts to load and the print dialog to open.
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

      const printWindow = window.open(blobUrl, "_blank");
      if (!printWindow) {
        // Popup blocked — trigger a file download of the HTML instead.
        const a    = document.createElement("a");
        a.href     = blobUrl;
        a.download = "newsforge-script-print.html";
        a.click();
        toast.success("Print page downloaded — open the HTML file to print");
        return;
      }

      toast.success("Print dialog opening — choose 'Save as PDF' to download");
    } catch {
      setExportError("Connection lost during PDF export. Please try again.");
    } finally {
      setIsExporting(false);
    }
  }

  // ── Regenerate handler ───────────────────────────────────────────────────
  function handleRegenerateClick(): void {
    const newPreferences: ScriptPreferences = {
      duration: regenDuration,
      category: regenCategory,
      tone: regenTone,
      anchorFormat: regenAnchorFormat,
      audienceScope: userSubmission.preferences.audienceScope ?? "national",
    };
    onRegenerate(newPreferences);
  }

  // ── Draggable clip repositioning (client-side, no API call) ─────────────
  function handleClipPositionsChange(newPositions: number[]): void {
    setClipPositions(newPositions);
    const clips = script.clips ?? [];
    if (!onUpdateScript || clips.length === 0) return;

    // Persist new positions into clip insertAfterParagraph so exports and
    // timeline recalculations always reflect the user's drag arrangement.
    const updatedClips = clips.map((clip, i) => ({
      ...clip,
      insertAfterParagraph: newPositions[i] ?? clip.insertAfterParagraph,
    }));

    const newTimeline = calculateTimeline(script, updatedClips, newPositions);
    onUpdateScript({ ...script, clips: updatedClips, timeline: newTimeline });
  }

  // ── Inline script text editing ────────────────────────────────────────────
  function handleScriptTextChange(updatedScript: GeneratedScript): void {
    if (!onUpdateScript) return;
    const clips = updatedScript.clips ?? [];
    if (clips.length > 0) {
      // Recalculate timeline to keep timestamps accurate after word changes
      const newTimeline = calculateTimeline(updatedScript, clips, clipPositions);
      onUpdateScript({ ...updatedScript, timeline: newTimeline });
    } else {
      onUpdateScript(updatedScript);
    }
  }

  // ── Mode B: Apply clips to existing script ────────────────────────────
  async function handleApplyClips(): Promise<void> {
    if (isInsertingClips || modeBClips.length === 0) return;
    setIsInsertingClips(true);
    setClipError(null);

    try {
      const response = await fetch("/api/insert-clips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script, clips: modeBClips }),
      });

      const data = (await response.json()) as ApiResponse<InsertClipsResponse>;

      if (!response.ok || !data.success || !data.data?.script) {
        setClipError(data.error?.message ?? "Could not compute timeline.");
        setIsInsertingClips(false);
        return;
      }

      onUpdateScript?.(data.data.script);
      toast.success("Timeline computed with clips");
    } catch {
      setClipError("Connection failed while computing timeline.");
    } finally {
      setIsInsertingClips(false);
    }
  }

  // ── Timing metadata ──────────────────────────────────────────────────────
  const meta = script.ttsMetadata;
  const spokenWords = meta?.spokenWordCount ?? script.wordCount;
  const effectiveDuration = meta?.effectiveDurationSeconds ?? script.estimatedDuration;
  const accuracy = meta?.accuracyPercentage ?? null;
  const withinTolerance = meta?.withinTolerance ?? null;
  const ttsConfirmation = meta?.ttsReadyConfirmation ?? null;

  // ── Duration label for success header ────────────────────────────────────
  const durationLabel = formatDurationLabel(script.targetDuration);

  return (
    <div className="flex flex-col gap-5">
      {/* ── SECTION 1: Success header ───────────────────────────────────── */}
      <div
        className="rounded-xl border px-5 py-4"
        style={{
          backgroundColor: "var(--nf-surface)",
          borderColor: "var(--nf-border)",
        }}
      >
        <div className="flex items-center justify-between gap-4">
          {/* Left: checkmark + title */}
          <div className="flex items-center gap-2.5">
            <div
              className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-[13px]"
              style={{ backgroundColor: "#14532d", color: "#22c55e" }}
            >
              ✓
            </div>
            <span
              className="font-semibold text-[15px]"
              style={{ color: "var(--nf-text-primary)" }}
            >
              Your script is ready
            </span>
          </div>

          {/* Right: Start Over */}
          <button
            type="button"
            onClick={onStartOver}
            className="text-[12px] px-3 py-1.5 rounded border transition-colors"
            style={{
              borderColor: "var(--nf-border)",
              color: "var(--nf-text-secondary)",
              backgroundColor: "transparent",
            }}
          >
            Start Over
          </button>
        </div>

        {/* Inline summary */}
        <p
          className="mt-2 text-[13px]"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          {durationLabel} {script.tone} script ·{" "}
          {spokenWords} spoken words ·{" "}
          {effectiveDuration.toFixed(1)}s estimated ·{" "}
          {withinTolerance === true ? (
            <span style={{ color: "#22c55e" }}>✓ TTS ready</span>
          ) : withinTolerance === false ? (
            <span style={{ color: "#dc2626" }}>✗ Check timing</span>
          ) : null}
        </p>
      </div>

      {/* ── SECTION 1.5: Content warning (shown only when input was thin) ── */}
      {contentWarning && (
        <div
          className="flex items-start gap-3 rounded-xl border px-4 py-3"
          style={{
            backgroundColor: "rgba(217, 119, 6, 0.1)",
            borderColor: "rgba(217, 119, 6, 0.4)",
          }}
          role="alert"
        >
          <span className="text-[15px] flex-shrink-0 mt-0.5">⚠</span>
          <p className="text-[13px] leading-snug" style={{ color: "#d97706" }}>
            {contentWarning}
          </p>
        </div>
      )}

      {/* ── SECTION 2: ScriptMetaBar ─────────────────────────────────────── */}
      <ScriptMetaBar script={script} />

      {/* ── SECTION 3: Script display (with regenerating overlay) ─────────── */}
      <div className="relative">
        <NewsForgeCard title="Broadcast Script">
          {/* Script text area — inline-editable */}
          <div
            className="rounded-lg overflow-x-auto p-4 sm:p-8"
            style={{
              backgroundColor: "var(--nf-surface-raised)",
              border: "1px solid var(--nf-border)",
            }}
          >
            <EditableScript
              script={script}
              onScriptChange={handleScriptTextChange}
            />
          </div>

          {/* Timing stats */}
          <div
            className="mt-5 pt-5"
            style={{ borderTop: "1px solid var(--nf-border)" }}
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatBox label="Spoken Words" value={String(spokenWords)} />
              <StatBox
                label="Est. Duration"
                value={`${effectiveDuration.toFixed(1)}s`}
              />
              {accuracy !== null && (
                <StatBox
                  label="Timing Accuracy"
                  value={`${accuracy.toFixed(1)}%`}
                  color={accuracyColor(accuracy)}
                />
              )}
              <StatBox
                label="TTS Status"
                value={withinTolerance === true ? "Ready" : withinTolerance === false ? "Check timing" : "—"}
                color={
                  withinTolerance === true
                    ? "#22c55e"
                    : withinTolerance === false
                    ? "#dc2626"
                    : "var(--nf-text-secondary)"
                }
                icon={
                  withinTolerance === true
                    ? "✓"
                    : withinTolerance === false
                    ? "✗"
                    : undefined
                }
              />
            </div>

            {/* TTS ready confirmation */}
            {ttsConfirmation && (
              <p
                className="mt-3 font-mono"
                style={{
                  fontSize: "11px",
                  color: "var(--nf-text-muted)",
                  lineHeight: "1.6",
                }}
              >
                {ttsConfirmation}
              </p>
            )}
          </div>
        </NewsForgeCard>

        {/* Regenerating overlay */}
        {isRegenerating && (
          <div
            className="absolute inset-0 rounded-xl flex items-center justify-center z-10"
            style={{ backgroundColor: "rgba(0,0,0,0.72)" }}
          >
            <div className="w-full max-w-sm">
              <GeneratingLoader stage="generating" />
            </div>
          </div>
        )}
      </div>

      {/* ── SECTION 3.5: Timeline (shown when clips are configured) ─────── */}
      {script.timeline && (
        <TimelineDisplay timeline={script.timeline} />
      )}

      {/* ── SECTION 3.55: Draggable clip placement (when clips exist) ────── */}
      {script.clips && script.clips.length > 0 && (
        <NewsForgeCard
          title="Reorder clips"
          description="Drag clip cards to different paragraphs to change where they appear in the broadcast."
        >
          <DraggableTimeline
            paragraphs={splitScriptAtPositions(script.fullText)}
            clips={script.clips}
            clipPositions={clipPositions}
            onPositionsChange={handleClipPositionsChange}
          />
        </NewsForgeCard>
      )}

      {/* ── SECTION 3.6: Mode B — Add clips after generation ────────────── */}
      <NewsForgeCard
        title="Add clips to timeline"
        description="B-Roll, SOT, or Package clips are additive — your script keeps its full word count."
      >
        <div className="space-y-3">
          <ClipConfigurator
            clips={modeBClips}
            onClipsChange={setModeBClips}
            disabled={isInsertingClips}
          />
          {modeBClips.length > 0 && (
            <button
              type="button"
              onClick={handleApplyClips}
              disabled={isInsertingClips}
              className="w-full py-2.5 rounded-lg text-[13px] font-semibold transition-colors disabled:opacity-50"
              style={{
                backgroundColor: "var(--nf-accent)",
                color: "#fff",
              }}
            >
              {isInsertingClips ? "Computing timeline..." : "Apply Clips & Compute Timeline"}
            </button>
          )}
          {clipError && (
            <p className="text-[12px]" style={{ color: "#dc2626" }}>
              {clipError}
            </p>
          )}
        </div>
      </NewsForgeCard>

      {/* ── SECTION 4a: Continue to Voice (Step 2) ──────────────────────── */}
      <NewsForgeCard
        title="Generate Voiceover"
        description="Hand this script off to VoiceForge to produce broadcast-quality anchor audio."
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 justify-between">
          <p
            className="text-sm"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            Script is ready. Pick a voice and language on the next step.
          </p>
          <a
            href="/voice"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.localStorage.setItem(
                  "studio:pending-script",
                  script.fullText,
                );
              }
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-sm font-semibold transition-colors"
            style={{
              backgroundColor: "var(--nf-accent)",
              color: "white",
            }}
          >
            Continue to Voice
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
              <path d="M5 12h14" />
              <path d="M12 5l7 7-7 7" />
            </svg>
          </a>
        </div>
      </NewsForgeCard>

      {/* ── SECTION 4: Export bar ────────────────────────────────────────── */}
      <NewsForgeCard>
        <ExportBar
          onExportDocx={() => handleExport("docx")}
          onExportPdf={handleExportPdf}
          onCopyText={handleCopyText}
          onRegenerate={() => {
            setShowRegeneratePanel((prev) => !prev);
            setTimeout(() => {
              regenPanelRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              });
            }, 50);
          }}
          isExporting={isExporting}
          isCopied={isCopied}
        />
      </NewsForgeCard>

      {/* ── SECTION 5: Export error ──────────────────────────────────────── */}
      {exportError && (
        <ErrorDisplay
          title="Export failed"
          message={exportError}
          retryable={false}
        />
      )}

      {/* ── SECTION 6: Regenerate panel ─────────────────────────────────── */}
      <div
        ref={regenPanelRef}
        style={{
          maxHeight: showRegeneratePanel ? "600px" : "0",
          overflow: "hidden",
          transition: "max-height 0.35s ease",
        }}
      >
        <NewsForgeCard
          title="Regenerate with different preferences"
          description="Change any setting below and generate a new version of your script."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-2">
            <SelectField<ScriptDuration>
              label="Script Duration"
              value={regenDuration}
              options={SCRIPT_DURATIONS.map((d) => d.value)}
              getLabel={(v) =>
                SCRIPT_DURATIONS.find((d) => d.value === v)?.label ?? v
              }
              onChange={setRegenDuration}
            />
            <SelectField<NewsCategory>
              label="News Category"
              value={regenCategory}
              options={NEWS_CATEGORIES}
              onChange={setRegenCategory}
            />
            <SelectField<ScriptTone>
              label="Tone"
              value={regenTone}
              options={SCRIPT_TONES}
              onChange={setRegenTone}
            />
            <SelectField<AnchorFormat>
              label="Anchor Format"
              value={regenAnchorFormat}
              options={ANCHOR_FORMATS}
              onChange={setRegenAnchorFormat}
            />
          </div>

          <div className="flex flex-col gap-2 mt-5">
            <button
              type="button"
              onClick={handleRegenerateClick}
              className="w-full py-3 rounded-lg font-semibold text-[14px] transition-colors"
              style={{
                backgroundColor: "var(--nf-accent)",
                color: "white",
              }}
            >
              Regenerate Script →
            </button>
            <button
              type="button"
              onClick={() => setShowRegeneratePanel(false)}
              className="w-full py-2.5 rounded-lg text-[13px] transition-colors"
              style={{
                backgroundColor: "transparent",
                border: "1px solid var(--nf-border)",
                color: "var(--nf-text-secondary)",
              }}
            >
              Cancel
            </button>
          </div>
        </NewsForgeCard>
      </div>
    </div>
  );
}
