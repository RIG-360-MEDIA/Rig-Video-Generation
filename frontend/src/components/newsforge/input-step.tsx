"use client";

import { useRef, useState } from "react";
import type {
  ScriptDuration,
  NewsCategory,
  ScriptTone,
  AnchorFormat,
  ScriptLanguage,
  AudienceScope,
  SpeakerGender,
  TextInput,
  DocumentInput,
  ScriptPreferences,
  UserSubmission,
  QASession,
  QASessionSummary,
  ClipConfig,
} from "@/types";
import {
  SCRIPT_DURATIONS,
  NEWS_CATEGORIES,
  SCRIPT_TONES,
  ANCHOR_FORMATS,
  AUDIENCE_SCOPE,
} from "@/lib/constants";
import { GeneratingLoader } from "@/components/newsforge";
import { ClipConfigurator } from "./clip-configurator";
import type { ApiResponse } from "@/types";

// ─── Types ────────────────────────────────────────────────────────────────────

type InputMode = "text" | "document";

interface UploadedDocument {
  fileName: string;
  fileType: "pdf" | "docx" | "txt";
  extractedText: string;
  charCount: number;
  truncated: boolean;
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface InputStepProps {
  onSubmitSuccess: (
    session: QASession,
    completeness: QASessionSummary,
    submission: UserSubmission
  ) => void;
  isLoading: boolean;
  error: string | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function translateError(status: number | null): string {
  if (status === null) return "Connection failed. Please check your internet.";
  if (status === 400) return "Invalid input. Please check your story text.";
  if (status === 429) return "Too many requests. Please wait a moment and try again.";
  if (status === 500) return "Server error. Please try again in a few seconds.";
  return "Something went wrong. Please try again.";
}

function fileTypeFromName(name: string): "pdf" | "docx" | "txt" | null {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "txt") return "txt";
  return null;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function InputStep({ onSubmitSuccess, isLoading, error }: InputStepProps) {
  // ── Input mode ────────────────────────────────────────────────────────
  const [inputMode, setInputMode] = useState<InputMode>("text");

  // ── Text mode state ───────────────────────────────────────────────────
  const [rawText, setRawText] = useState("");

  // ── Document mode state ───────────────────────────────────────────────
  const [uploadedDoc, setUploadedDoc] = useState<UploadedDocument | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Shared preferences ────────────────────────────────────────────────
  const [duration, setDuration] = useState<ScriptDuration>("60");
  const [category, setCategory] = useState<NewsCategory>("Breaking News");
  const [tone, setTone] = useState<ScriptTone>("Urgent / Breaking");
  const [anchorFormat, setAnchorFormat] = useState<AnchorFormat>("Single Anchor");
  const [language, setLanguage] = useState<ScriptLanguage>("english");
  const [audienceScope, setAudienceScope] = useState<AudienceScope>("national");
  // Speaker (anchor) gender — drives Hindi/Hinglish verb conjugation in the
  // generated script. Default female is intentional: News Srshti's brand uses
  // a female anchor profile most often, and Hindi female forms are the
  // historically under-represented case in unspecified-speaker journalism —
  // making it the default ensures the LLM actually exercises feminine forms
  // rather than defaulting to male every time.
  const [speakerGender, setSpeakerGender] =
    useState<SpeakerGender>("female");
  // Advanced settings start collapsed — News Srshti's UX principle is
  // "show only what the user must decide." Category, Tone, Anchor
  // format, and Audience scope have sensible defaults that produce
  // broadcast-quality output for ~90% of generations. Power users
  // expand this section when they want fine control.
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [clips, setClips] = useState<ClipConfig[]>([]);

  // ── Submit state ──────────────────────────────────────────────────────
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const charCount = rawText.length;
  const wordCount = rawText.trim() === "" ? 0 : rawText.trim().split(/\s+/).length;
  const MAX_CHARS = 10000;

  // ── Current effective text (for validation + Q&A) ─────────────────────
  const effectiveText =
    inputMode === "document" ? (uploadedDoc?.extractedText ?? "") : rawText;

  // ─── Document upload handler ────────────────────────────────────────────

  async function handleFileUpload(file: File) {
    setUploadError(null);

    const ft = fileTypeFromName(file.name);
    if (!ft) {
      setUploadError("Unsupported file type. Please upload a PDF, DOCX, or TXT file.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError("File is too large. Maximum size is 5 MB.");
      return;
    }

    setIsUploading(true);
    setUploadedDoc(null);

    try {
      const form = new FormData();
      form.append("file", file);

      const res = await fetch("/api/upload-document", {
        method: "POST",
        body: form,
      });

      const json = await res.json() as ApiResponse<{
        extractedText: string;
        fileName: string;
        fileType: "pdf" | "docx" | "txt";
        charCount: number;
        truncated: boolean;
      }>;

      if (!res.ok || !json.success || !json.data) {
        setUploadError(json.error?.message ?? "Failed to read the file. Please try another.");
        return;
      }

      setUploadedDoc({
        fileName: json.data.fileName,
        fileType: json.data.fileType,
        extractedText: json.data.extractedText,
        charCount: json.data.charCount,
        truncated: json.data.truncated,
      });
    } catch {
      setUploadError("Upload failed. Please check your connection and try again.");
    } finally {
      setIsUploading(false);
    }
  }

  function handleFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) handleFileUpload(file);
    // Reset so same file can be re-picked
    e.target.value = "";
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileUpload(file);
  }

  function handleDragOver(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragOver(true);
  }

  function handleDragLeave() {
    setIsDragOver(false);
  }

  // ─── Submit ─────────────────────────────────────────────────────────────

  if (isSubmitting) {
    return <GeneratingLoader stage="extracting" />;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setValidationError(null);
    setSubmitError(null);

    if (effectiveText.trim().length < 10) {
      setValidationError(
        inputMode === "document"
          ? "Please upload a document first."
          : "Please enter at least 10 characters to describe your story."
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const preferences: ScriptPreferences = {
        duration,
        tone,
        anchorFormat,
        category,
        audienceScope,
        speakerGender,
      };

      // Build the UserSubmission input based on active mode
      let inputPayload: TextInput | DocumentInput;
      if (inputMode === "document" && uploadedDoc) {
        inputPayload = {
          method: "document",
          extractedText: uploadedDoc.extractedText,
          fileName: uploadedDoc.fileName,
          fileType: uploadedDoc.fileType,
          language,
        } satisfies DocumentInput;
      } else {
        inputPayload = {
          method: "text",
          content: rawText.trim(),
          language,
        } satisfies TextInput;
      }

      const submission: UserSubmission = {
        id: crypto.randomUUID(),
        input: inputPayload,
        preferences,
        submittedAt: new Date().toISOString(),
        ...(clips.length > 0 ? { clips } : {}),
      };

      // Q&A API always receives rawText (the effective story text)
      const requestBody = {
        rawText: effectiveText.trim(),
        duration,
        category,
        tone,
        anchorFormat,
        language,
        audienceScope,
        speakerGender,
      };

      let res: Response;
      try {
        res = await fetch("/api/qa/generate-questions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        });
      } catch {
        setSubmitError(translateError(null));
        setIsSubmitting(false);
        return;
      }

      const json = (await res.json()) as ApiResponse<{
        session: QASession;
        summary: QASessionSummary;
        completenessScore: number;
      }>;

      if (!res.ok) {
        const apiMessage = json.error?.message;
        setSubmitError(apiMessage ?? translateError(res.status));
        setIsSubmitting(false);
        return;
      }

      if (!json.success || !json.data) {
        setSubmitError(json.error?.message ?? translateError(500));
        setIsSubmitting(false);
        return;
      }

      const { session, summary } = json.data;
      onSubmitSuccess(session, summary, submission);
    } catch {
      setSubmitError(translateError(500));
      setIsSubmitting(false);
    }
  }

  const displayError = error ?? submitError;

  // ─── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="w-full">
      {/* Hero heading */}
      <div className="mb-6">
        <h1
          className="text-[28px] font-bold tracking-tight leading-tight"
          style={{ color: "var(--nf-text-primary)" }}
        >
          What&apos;s the story?
        </h1>
        <p className="text-[14px] mt-1" style={{ color: "var(--nf-text-secondary)" }}>
          Paste your notes, facts, or wire copy. News Srshti handles the rest.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate>

        {/* ── Input mode tab toggle ────────────────────────────────── */}
        <div className="flex gap-1 mb-4 p-1 rounded-md w-fit"
          style={{ backgroundColor: "var(--nf-surface-raised)" }}>
          {(
            [
              { value: "text", label: "Text Input" },
              { value: "document", label: "Document Upload" },
            ] as { value: InputMode; label: string }[]
          ).map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setInputMode(value);
                setValidationError(null);
              }}
              disabled={isLoading}
              className="px-3 py-1.5 text-[12px] font-medium rounded transition-colors"
              style={{
                backgroundColor:
                  inputMode === value ? "var(--nf-surface)" : "transparent",
                color:
                  inputMode === value
                    ? "var(--nf-text-primary)"
                    : "var(--nf-text-muted)",
                boxShadow:
                  inputMode === value
                    ? "0 1px 3px rgba(0,0,0,0.3)"
                    : "none",
              }}
              aria-pressed={inputMode === value}
            >
              {label}
            </button>
          ))}
        </div>

        {/* ── Text mode ───────────────────────────────────────────────── */}
        {inputMode === "text" && (
          <div className="mb-5">
            <label
              htmlFor="story-input"
              className="block text-[13px] font-medium mb-1.5"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              Story notes &amp; raw copy
            </label>
            <textarea
              id="story-input"
              value={rawText}
              onChange={(e) => {
                if (e.target.value.length <= MAX_CHARS) {
                  setRawText(e.target.value);
                }
              }}
              placeholder="Paste wire copy, bullet points, quotes, or a rough outline. The more context you give, the better the script."
              className="w-full font-mono text-[14px] resize-y rounded-md border px-3 py-2.5 leading-relaxed outline-none transition-colors"
              style={{
                minHeight: "200px",
                maxHeight: "400px",
                backgroundColor: "var(--nf-surface)",
                borderColor: validationError ? "var(--nf-accent)" : "var(--nf-border)",
                color: "var(--nf-text-primary)",
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = validationError
                  ? "var(--nf-accent)"
                  : "var(--nf-text-secondary)";
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = validationError
                  ? "var(--nf-accent)"
                  : "var(--nf-border)";
              }}
              aria-describedby={validationError ? "story-error" : "char-count"}
              aria-invalid={validationError ? "true" : "false"}
              disabled={isLoading}
            />

            {/* Char count + validation error */}
            <div className="flex items-start justify-between mt-1.5 gap-2">
              {validationError ? (
                <p
                  id="story-error"
                  className="text-[12px]"
                  style={{ color: "var(--nf-accent)" }}
                  role="alert"
                >
                  {validationError}
                </p>
              ) : (
                <span />
              )}
              <p
                id="char-count"
                className="text-[12px] tabular-nums shrink-0"
                style={{
                  color:
                    charCount > MAX_CHARS * 0.9
                      ? "var(--nf-accent)"
                      : "var(--nf-text-secondary)",
                }}
                aria-live="polite"
                aria-atomic="true"
              >
                {wordCount > 0 && (
                  <span className="mr-2" style={{ color: "var(--nf-text-muted)" }}>
                    {wordCount} {wordCount === 1 ? "word" : "words"} ·
                  </span>
                )}
                {charCount.toLocaleString()} / {MAX_CHARS.toLocaleString()}
              </p>
            </div>
          </div>
        )}

        {/* ── Document mode ───────────────────────────────────────────── */}
        {inputMode === "document" && (
          <div className="mb-5">
            <label
              className="block text-[13px] font-medium mb-1.5"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              Upload document
            </label>

            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt"
              onChange={handleFilePick}
              className="hidden"
              disabled={isLoading || isUploading}
            />

            {/* Drop zone */}
            {!uploadedDoc && (
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click();
                }}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                className="rounded-md border-2 border-dashed flex flex-col items-center justify-center gap-3 cursor-pointer transition-colors select-none"
                style={{
                  minHeight: "160px",
                  borderColor: isDragOver
                    ? "var(--nf-accent)"
                    : uploadError
                    ? "var(--nf-error)"
                    : "var(--nf-border)",
                  backgroundColor: isDragOver
                    ? "var(--nf-accent-muted)"
                    : "var(--nf-surface)",
                }}
              >
                {isUploading ? (
                  <>
                    <div
                      className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin"
                      style={{ borderColor: "var(--nf-text-muted)", borderTopColor: "transparent" }}
                    />
                    <p className="text-[13px]" style={{ color: "var(--nf-text-muted)" }}>
                      Reading document…
                    </p>
                  </>
                ) : (
                  <>
                    <svg
                      width="32"
                      height="32"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ color: "var(--nf-text-muted)" }}
                    >
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                      <line x1="12" y1="18" x2="12" y2="12" />
                      <line x1="9" y1="15" x2="15" y2="15" />
                    </svg>
                    <div className="text-center">
                      <p className="text-[13px] font-medium" style={{ color: "var(--nf-text-secondary)" }}>
                        Drop file here or{" "}
                        <span style={{ color: "var(--nf-accent)" }}>browse</span>
                      </p>
                      <p className="text-[11px] mt-0.5" style={{ color: "var(--nf-text-muted)" }}>
                        PDF, DOCX, or TXT — max 5 MB
                      </p>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Uploaded file card */}
            {uploadedDoc && (
              <div
                className="rounded-md border p-3 flex items-start justify-between gap-3"
                style={{
                  backgroundColor: "var(--nf-surface)",
                  borderColor: "var(--nf-border)",
                }}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {/* File type badge */}
                  <span
                    className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 mt-0.5"
                    style={{
                      backgroundColor:
                        uploadedDoc.fileType === "pdf"
                          ? "#dc2626"
                          : uploadedDoc.fileType === "docx"
                          ? "#2563eb"
                          : "#16a34a",
                      color: "#fff",
                    }}
                  >
                    {uploadedDoc.fileType}
                  </span>
                  <div className="min-w-0">
                    <p
                      className="text-[13px] font-medium truncate"
                      style={{ color: "var(--nf-text-primary)" }}
                    >
                      {uploadedDoc.fileName}
                    </p>
                    <p className="text-[11px] mt-0.5" style={{ color: "var(--nf-text-muted)" }}>
                      {uploadedDoc.charCount.toLocaleString()} characters extracted
                      {uploadedDoc.truncated && " (truncated to 10,000)"}
                    </p>
                    {/* Preview snippet */}
                    <p
                      className="text-[11px] mt-1.5 line-clamp-2 font-mono"
                      style={{ color: "var(--nf-text-secondary)" }}
                    >
                      {uploadedDoc.extractedText.slice(0, 200)}…
                    </p>
                  </div>
                </div>
                {/* Replace button */}
                <button
                  type="button"
                  onClick={() => {
                    setUploadedDoc(null);
                    setUploadError(null);
                    fileInputRef.current?.click();
                  }}
                  disabled={isLoading || isUploading}
                  className="text-[11px] px-2 py-1 rounded border shrink-0 hover:opacity-80 transition-opacity"
                  style={{
                    borderColor: "var(--nf-border)",
                    color: "var(--nf-text-secondary)",
                    backgroundColor: "var(--nf-surface-raised)",
                  }}
                >
                  Replace
                </button>
              </div>
            )}

            {/* Upload error */}
            {uploadError && (
              <p
                className="text-[12px] mt-1.5"
                style={{ color: "var(--nf-error)" }}
                role="alert"
              >
                {uploadError}
              </p>
            )}

            {/* Validation error (no doc uploaded) */}
            {validationError && !uploadError && (
              <p
                className="text-[12px] mt-1.5"
                style={{ color: "var(--nf-accent)" }}
                role="alert"
              >
                {validationError}
              </p>
            )}
          </div>
        )}

        {/* ── Preferences grid ─────────────────────────────────────────── */}
        <div
          className="rounded-md border p-4 mb-5"
          style={{
            backgroundColor: "var(--nf-surface)",
            borderColor: "var(--nf-border)",
          }}
        >
          <p
            className="text-[12px] font-semibold uppercase tracking-wider mb-3"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            Script preferences
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Duration — always visible (essential decision) */}
            <div>
              <label
                htmlFor="pref-duration"
                className="block text-[12px] font-medium mb-1"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                Duration
              </label>
              <select
                id="pref-duration"
                value={duration}
                onChange={(e) => setDuration(e.target.value as ScriptDuration)}
                className="w-full text-[13px] rounded border px-2.5 py-1.5 outline-none cursor-pointer"
                style={{
                  backgroundColor: "var(--nf-surface-raised)",
                  borderColor: "var(--nf-border)",
                  color: "var(--nf-text-primary)",
                }}
                disabled={isLoading}
              >
                {SCRIPT_DURATIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            {/*
              Category / Tone / Anchor format — wrapped behind the
              "Advanced settings" disclosure (default collapsed). The
              user's job is to write the topic + pick language /
              duration / voice; everything else has a sensible default
              and rarely needs touching.
            */}
            {showAdvanced && (
            <>
            {/* Category */}
            <div>
              <label
                htmlFor="pref-category"
                className="block text-[12px] font-medium mb-1"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                Category
              </label>
              <select
                id="pref-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as NewsCategory)}
                className="w-full text-[13px] rounded border px-2.5 py-1.5 outline-none cursor-pointer"
                style={{
                  backgroundColor: "var(--nf-surface-raised)",
                  borderColor: "var(--nf-border)",
                  color: "var(--nf-text-primary)",
                }}
                disabled={isLoading}
              >
                {NEWS_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* Tone */}
            <div>
              <label
                htmlFor="pref-tone"
                className="block text-[12px] font-medium mb-1"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                Tone
              </label>
              <select
                id="pref-tone"
                value={tone}
                onChange={(e) => setTone(e.target.value as ScriptTone)}
                className="w-full text-[13px] rounded border px-2.5 py-1.5 outline-none cursor-pointer"
                style={{
                  backgroundColor: "var(--nf-surface-raised)",
                  borderColor: "var(--nf-border)",
                  color: "var(--nf-text-primary)",
                }}
                disabled={isLoading}
              >
                {SCRIPT_TONES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            {/* Anchor format */}
            <div>
              <label
                htmlFor="pref-anchor"
                className="block text-[12px] font-medium mb-1"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                Anchor format
              </label>
              <select
                id="pref-anchor"
                value={anchorFormat}
                onChange={(e) => setAnchorFormat(e.target.value as AnchorFormat)}
                className="w-full text-[13px] rounded border px-2.5 py-1.5 outline-none cursor-pointer"
                style={{
                  backgroundColor: "var(--nf-surface-raised)",
                  borderColor: "var(--nf-border)",
                  color: "var(--nf-text-primary)",
                }}
                disabled={isLoading}
              >
                {ANCHOR_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            </>
            )}
          </div>

          {/* Language toggles */}
          <div className="mt-3">
            <p
              className="text-[12px] font-medium mb-1.5"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              Language
            </p>
            <div className="flex gap-2" role="group" aria-label="Script language">
              {(
                [
                  { value: "english", label: "English" },
                  { value: "hindi", label: "Hindi" },
                  { value: "hinglish", label: "Hinglish" },
                ] as { value: ScriptLanguage; label: string }[]
              ).map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLanguage(value)}
                  className="px-3 py-1 text-[12px] font-medium rounded border transition-colors"
                  style={{
                    backgroundColor:
                      language === value ? "var(--nf-accent)" : "var(--nf-surface-raised)",
                    borderColor:
                      language === value ? "var(--nf-accent)" : "var(--nf-border)",
                    color:
                      language === value ? "#fff" : "var(--nf-text-secondary)",
                  }}
                  aria-pressed={language === value}
                  disabled={isLoading}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Audience scope toggles — behind the same disclosure as
              the other advanced fields. Default "national" works for
              99% of News Srshti broadcasts. */}
          {showAdvanced && (
          <div className="mt-3">
            <p
              className="text-[12px] font-medium mb-1.5"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              Audience scope
            </p>
            <div className="flex gap-2" role="group" aria-label="Audience scope">
              {AUDIENCE_SCOPE.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setAudienceScope(value as AudienceScope)}
                  className="px-3 py-1 text-[12px] font-medium rounded border transition-colors"
                  style={{
                    backgroundColor:
                      audienceScope === value
                        ? "var(--nf-accent)"
                        : "var(--nf-surface-raised)",
                    borderColor:
                      audienceScope === value
                        ? "var(--nf-accent)"
                        : "var(--nf-border)",
                    color:
                      audienceScope === value ? "#fff" : "var(--nf-text-secondary)",
                  }}
                  aria-pressed={audienceScope === value}
                  disabled={isLoading}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          )}

          {/*
            Anchor (speaker) gender — grammatically critical for Hindi /
            Hinglish output. The LLM uses this to pick masculine vs feminine
            verb conjugations ("करता हूँ" vs "करती हूँ", etc.). Choosing
            here, before the script is written, prevents the costly
            regenerate-from-scratch that would otherwise be needed if the
            user discovered the mismatch only after picking a voice.

            English is largely gender-neutral in self-reference, but we
            still capture the field so the downstream voice picker can
            default to the matching preset on the Voice scene.
          */}
          <div className="mt-3">
            <p
              className="text-[12px] font-medium mb-1.5"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              Anchor voice
            </p>
            <div
              className="flex gap-2"
              role="group"
              aria-label="Anchor speaker gender"
            >
              {([
                { value: "female", label: "Female anchor" },
                { value: "male",   label: "Male anchor"   },
              ] as const).map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setSpeakerGender(value)}
                  className="px-3 py-1 text-[12px] font-medium rounded border transition-colors"
                  style={{
                    backgroundColor:
                      speakerGender === value
                        ? "var(--nf-accent)"
                        : "var(--nf-surface-raised)",
                    borderColor:
                      speakerGender === value
                        ? "var(--nf-accent)"
                        : "var(--nf-border)",
                    color:
                      speakerGender === value
                        ? "#fff"
                        : "var(--nf-text-secondary)",
                  }}
                  aria-pressed={speakerGender === value}
                  disabled={isLoading}
                >
                  {label}
                </button>
              ))}
            </div>
            {(language === "hindi" || language === "hinglish") && (
              <p
                className="text-[11px] mt-1.5 leading-snug"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                Hindi grammar depends on the speaker's gender. Pick this
                before generating — switching after will require a
                regeneration to keep verbs and conjugations correct.
              </p>
            )}
          </div>

          {/*
            Advanced-settings disclosure toggle. Surfaces Category,
            Tone, Anchor format, and Audience scope — all of which
            have sensible broadcast-quality defaults. Default
            collapsed; power users open it when they need fine
            control. The button is intentionally small/subtle so it
            doesn't visually compete with the essential controls
            above.
          */}
          <div className="mt-4 pt-3 border-t" style={{ borderColor: "var(--nf-border)" }}>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-[11px] font-medium uppercase tracking-wider transition-colors hover:underline"
              style={{ color: "var(--nf-text-secondary)" }}
              aria-expanded={showAdvanced}
              aria-controls="advanced-script-settings"
            >
              {showAdvanced ? "− Hide advanced settings" : "+ Advanced settings"}
            </button>
            {!showAdvanced && (
              <p
                className="text-[11px] mt-1 leading-snug"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                Category, tone, anchor format, audience scope — sensible
                defaults applied. Open only if you need to override.
              </p>
            )}
          </div>
        </div>

        {/* ── Clip configuration (Mode A — before generation) ─────────── */}
        <div className="mb-5">
          <ClipConfigurator
            clips={clips}
            onClipsChange={setClips}
            disabled={isLoading}
          />
        </div>

        {/* ── Submit error ─────────────────────────────────────────────── */}
        {displayError && (
          <div
            className="flex items-start gap-2 rounded-md border px-3 py-2.5 mb-4"
            style={{
              backgroundColor: "var(--nf-accent-muted)",
              borderColor: "var(--nf-accent)",
            }}
            role="alert"
          >
            <span
              className="text-[13px] leading-snug"
              style={{ color: "var(--nf-text-primary)" }}
            >
              {displayError}
            </span>
          </div>
        )}

        {/* ── Submit button ────────────────────────────────────────────── */}
        <button
          type="submit"
          disabled={
            isLoading ||
            isUploading ||
            (inputMode === "text" && rawText.trim().length < 10) ||
            (inputMode === "document" && !uploadedDoc)
          }
          className="w-full py-3 rounded-md text-[15px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            backgroundColor: "var(--nf-accent)",
            color: "#fff",
          }}
          onMouseEnter={(e) => {
            if (!isLoading) {
              e.currentTarget.style.backgroundColor = "var(--nf-accent-hover)";
            }
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = "var(--nf-accent)";
          }}
        >
          {isLoading ? "Processing…" : "Generate Script →"}
        </button>
      </form>
    </div>
  );
}
