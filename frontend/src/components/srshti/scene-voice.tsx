"use client";

/**
 * Scene 2 — Voice.
 * User picks a language, then chooses one of their saved Library voices
 * (filtered by language). On Generate Broadcast:
 *   1. Read the chosen voice's reference WAV from IndexedDB
 *   2. POST it to the backend's matching profile slot via /clone-voice
 *   3. POST /generate with that profile_id
 *   4. Save the result to history + Scene Air
 *
 * Hinglish UI choice uses the user's Hindi library voices.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Mic2, Plus, Sparkles, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { LanguageSelector } from "@/components/voice/language-selector";
import { VoicePreviewButton } from "./voice-library/voice-preview-button";
import { AddVoiceModal } from "./voice-library/add-voice-modal";
import {
  deleteReferenceAudio,
  generateSpeech,
  uploadReferenceAudio,
} from "@/services/voiceforge-client";
import {
  detectScriptLanguage,
  languageLabel,
  parseLanguage,
} from "@/lib/language-detect";
import { getRefBlob } from "@/lib/voice-library/db";
import {
  backendProfileFor,
  libraryLanguageFor,
  useVoiceLibrary,
  type SavedVoice,
} from "@/lib/voice-library/store";
import { storeAudioBlob } from "@/lib/audio-store";
import { useStudio } from "@/lib/studio-state";
import { useAirResult } from "@/lib/air-result-store";
import type {
  GenerationHistory,
  GenerationResult,
  VoiceGender,
  VoiceLanguage,
} from "@/types/voiceforge";
import { cn } from "@/lib/utils";

const SCRIPT_KEY = "studio:pending-script";
const SCRIPT_LANG_KEY = "studio:pending-script-language";
const HISTORY_KEY = "voiceforge_history";

function pushToHistory(
  r: GenerationResult,
  voice: SavedVoice,
  text: string,
): void {
  if (typeof window === "undefined") return;
  const item: GenerationHistory = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    profile_id: voice.id,
    profile_display_name: voice.displayName,
    language: r.language,
    text_preview: text.slice(0, 120),
    engine_used: r.engineUsed,
    is_draft: r.isDraft,
    duration_seconds: r.durationSeconds,
    file_size_bytes: r.bytes,
    generation_time_ms: r.generationTime * 1000,
  };
  storeAudioBlob(item.id, r.blobUrl);
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    const list: GenerationHistory[] = raw ? JSON.parse(raw) : [];
    list.push(item);
    window.localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(list.slice(-50)),
    );
  } catch {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify([item]));
  }
}

export function SceneVoice() {
  const setScene = useStudio((s) => s.setScene);
  const setResult = useAirResult((s) => s.setResult);
  const openPanel = useStudio((s) => s.openPanel);

  const hydrate = useVoiceLibrary((s) => s.hydrate);
  const allVoices = useVoiceLibrary((s) => s.voices);
  const markUsed = useVoiceLibrary((s) => s.markUsed);

  const [script, setScript] = useState("");
  const [language, setLanguage] = useState<VoiceLanguage>("en");
  /** Whether the language above was set by user explicit override (true) or
   *  auto-detected from the script (false). Drives the "Auto-detected" UI. */
  const [userOverrodeLang, setUserOverrodeLang] = useState(false);
  /** What detection said about this script (separate from the active
   *  selection so we can show "Override?" hints even after user changes). */
  const [detectedLang, setDetectedLang] = useState<VoiceLanguage>("en");
  const [showLanguagePicker, setShowLanguagePicker] = useState(false);
  const [presetGender, setPresetGender] = useState<VoiceGender>("female");
  const [selectedVoiceId, setSelectedVoiceId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [stage, setStage] = useState<"idle" | "uploading" | "generating">("idle");
  const [addOpen, setAddOpen] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lastFailure, setLastFailure] = useState<{
    elapsedSec: number;
    message: string;
    wordCount: number;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Tick elapsed seconds while generating, so the UI shows real progress
  // instead of a static "Encoding broadcast" for 9 minutes.
  useEffect(() => {
    if (!generating) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const tick = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(tick);
  }, [generating]);

  function handleCancel() {
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setStage("idle");
    toast("Cancelled.", { duration: 3000 });
  }

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Pull script + carried language from localStorage (set by SceneCompose).
  // Auto-detect language from text as a fallback OR override when detection
  // sees Hinglish (which NewsForge can't distinguish from English).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const text = (window.localStorage.getItem(SCRIPT_KEY) ?? "").trim();
    setScript(text);

    const carried = parseLanguage(
      window.localStorage.getItem(SCRIPT_LANG_KEY),
    );
    const detected = text ? detectScriptLanguage(text) : "en";
    setDetectedLang(detected);

    // Pick the most trustworthy value:
    //   - If carried language was set by Compose, use it (it has access to
    //     NewsForge's structured language field).
    //   - Otherwise, use text detection.
    //   - Detection overrides carried when detection sees Hinglish — Hinglish
    //     is invisible to NewsForge's classifier.
    const finalLang: VoiceLanguage =
      detected === "hinglish"
        ? "hinglish"
        : carried ?? detected;
    setLanguage(finalLang);
    setUserOverrodeLang(false);
  }, []);

  const libLang = libraryLanguageFor(language);
  const filtered = useMemo(
    () => allVoices.filter((v) => v.language === libLang),
    [allVoices, libLang],
  );

  // When language changes: if the currently-selected voice no longer matches
  // (different language), reset to "no clone" so the user makes an explicit choice.
  useEffect(() => {
    if (
      selectedVoiceId !== null &&
      !filtered.find((v) => v.id === selectedVoiceId)
    ) {
      setSelectedVoiceId(null);
    }
  }, [filtered, selectedVoiceId]);

  /**
   * Fail-safe ladder for voice generation:
   *
   *   1. If user selected a library voice, try cloning:
   *      a. Upload the reference to the matching backend slot (auto-retries once)
   *      b. Generate with that profile (auto-retries once)
   *   2. If cloning fails OR no library voice selected, fall through to
   *      preset-voice generation using the matching backend profile WITHOUT
   *      uploading a new reference (the backend's engine_factory will route to
   *      the best available engine, including Edge TTS as final fallback).
   *
   * The user is never blocked by a missing voice library or a flaky cloning
   * engine — there is always a path to audio.
   */
  async function handleGenerate() {
    if (!script.trim()) {
      toast.error("No script to speak. Go back to Compose.");
      return;
    }

    const voice = allVoices.find((v) => v.id === selectedVoiceId);
    // If a library voice is picked, its gender wins. Otherwise the user's
    // explicit gender picker controls the preset broadcast.
    const profileGender = voice?.gender ?? presetGender;
    const profileLang = voice?.language ?? libLang;
    const profileId = backendProfileFor(profileGender, profileLang);

    setGenerating(true);
    setLastFailure(null);

    // ─── Path A: Library voice picked → clone ────────────────────────
    let cloningSucceeded = false;
    if (voice) {
      try {
        setStage("uploading");
        const blob = await getRefBlob(voice.id);
        if (!blob) {
          throw new Error("Reference audio missing from local storage");
        }
        const fileExt = blob.type.includes("webm") ? "webm" : "wav";
        const refFile = new File([blob], `${voice.id}.${fileExt}`, {
          type: blob.type || "audio/wav",
        });
        await uploadReferenceAudio(profileId, refFile, false);
        cloningSucceeded = true;
      } catch (err) {
        // Cloning upload failed — fall through to preset.
        console.warn(
          "Reference upload failed — falling back to preset:",
          err,
        );
        toast(
          "Cloning unavailable — using a preset voice for this take.",
          { duration: 5000 },
        );
      }
    }

    // ─── Path B: No library voice → genuinely preset (no cloning) ─────
    // Delete any leftover reference WAV in the backend's profile slot, so
    // the engine factory routes to a preset voice (Voxtral for Hindi/Hinglish,
    // Edge TTS for English). If the user EXPLICITLY didn't pick a voice,
    // they don't want their previous clone bleeding through.
    if (!voice) {
      try {
        setStage("uploading");
        await deleteReferenceAudio(profileId);
      } catch {
        // 404 if no reference existed — that's the desired state, ignore.
      }
    }

    // ─── Generate ─────────────────────────────────────────────────────
    //
    // require_cloning is THE critical flag for the cloned-voice path.
    //
    // Without it, the backend follows the profile's engine_preference chain.
    // For Hindi profiles that chain is: voxtral → fish → xtts → edge. Voxtral
    // doesn't support cloning — it just uses its preset hi_male/hi_female
    // voices, IGNORING the reference WAV we uploaded. The user thinks they're
    // getting their cloned voice but actually gets a preset.
    //
    // Sending require_cloning:true forces the backend to skip preset-only
    // engines (Voxtral, Edge) and route only to engines that actually clone
    // (Fish S2 Pro v2, XTTS v2). The user's reference is honoured.
    //
    // For Quick voiceover (no library voice picked) we DON'T send the flag —
    // we want the preset path.
    setStage("generating");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const r = await generateSpeech(
        {
          text: script.trim(),
          profile_id: profileId,
          output_format: "wav",
          // Only require cloning when the user actually picked a library voice
          // AND the cloning upload succeeded. If upload failed and we fell
          // through to preset, don't force cloning (backend would 503).
          ...(voice && cloningSucceeded ? { require_cloning: true } : {}),
        },
        controller.signal,
      );

      // Make a synthetic "voice" record for history if the user generated
      // without picking a library entry.
      const histVoice: SavedVoice =
        voice ??
        ({
          id: profileId,
          displayName: `Quick voiceover · ${profileGender} ${profileLang.toUpperCase()}`,
          language: profileLang as "en" | "hi",
          gender: profileGender,
          referenceFileName: "",
          referenceMimeType: "",
          referenceSizeBytes: 0,
          referenceDurationSeconds: null,
          createdAt: new Date().toISOString(),
          lastUsedAt: null,
          useCount: 0,
        } as SavedVoice);

      pushToHistory(r, histVoice, script.trim());
      if (voice) markUsed(voice.id);
      setResult(r);

      toast.success(
        cloningSucceeded
          ? `Generated ${r.durationSeconds.toFixed(1)}s in ${voice!.displayName}'s voice`
          : `Generated ${r.durationSeconds.toFixed(1)}s via ${r.engineUsed}`,
      );
      setScene("air");
    } catch (err) {
      // Distinguish cancellation from real failure
      const isAbort =
        controller.signal.aborted ||
        (err instanceof Error &&
          (err.name === "AbortError" || err.message.includes("aborted")));
      if (isAbort) {
        // Cancellation is already toasted by handleCancel; stay silent here.
      } else {
        // Record the failure for the retry panel — be honest about how long
        // it ran so the user can decide whether to retry or shorten the script.
        const wordCount = script.trim().split(/\s+/).filter(Boolean).length;
        const longScript = wordCount > 250;
        const failedAfterSec = elapsedSec;
        const msg =
          longScript && failedAfterSec > 120
            ? `Generation ran for ${Math.floor(failedAfterSec / 60)}m ${failedAfterSec % 60}s on this ${wordCount}-word script before the backend reported an error. Long scripts can stress the engine — try shorter segments, or retry.`
            : longScript
              ? `The broadcast engine returned an error during your ${wordCount}-word generation. Your script is saved.`
              : "The broadcast engine returned an error. Your script is saved.";
        setLastFailure({
          elapsedSec: failedAfterSec,
          message: msg,
          wordCount,
        });
        toast.error("Generation failed. See details below.", { duration: 4000 });
      }
    } finally {
      abortRef.current = null;
      setGenerating(false);
      setStage("idle");
    }
  }

  /** Re-run handleGenerate after user clicks "Retry" in the failure panel. */
  function handleRetry() {
    setLastFailure(null);
    void handleGenerate();
  }

  function dismissFailure() {
    setLastFailure(null);
  }

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <h1
          className="font-display text-3xl md:text-4xl leading-tight"
          style={{ color: "var(--srshti-bone)" }}
        >
          Find the voice for this story.
        </h1>
        {!script && (
          <p
            className="text-sm"
            style={{ color: "rgb(252, 165, 165)" }}
          >
            No script loaded yet — go back to <em>Compose</em> first.
          </p>
        )}
      </header>

      {/* Language — auto-detected from script, with an override disclosure.
          The user no longer has to "pick" a language; News Srshti reads it
          from the script content. They can override if detection is wrong. */}
      <section>
        <h2
          className="text-xs uppercase tracking-widest mb-3 font-mono"
          style={{ color: "var(--srshti-ash)" }}
        >
          Language
        </h2>
        <div
          className="rounded-lg border p-3 flex items-center justify-between gap-3"
          style={{
            backgroundColor: "var(--srshti-steel)",
            borderColor: "var(--srshti-steel)",
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="text-sm font-medium"
              style={{ color: "var(--srshti-bone)" }}
            >
              {languageLabel(language)}
            </span>
            {!userOverrodeLang && script && (
              <span
                className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded font-semibold"
                style={{
                  backgroundColor: "rgba(74, 222, 128, 0.15)",
                  color: "var(--srshti-live)",
                }}
                title="Detected automatically from your script"
              >
                Auto-detected
              </span>
            )}
            {language === "hinglish" && (
              <span
                className="text-[10px] hidden sm:inline"
                style={{ color: "var(--srshti-ash)" }}
              >
                · uses your Hindi library voices
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowLanguagePicker((v) => !v)}
            className="text-[11px] underline shrink-0"
            style={{ color: "var(--srshti-pearl)" }}
          >
            {showLanguagePicker ? "Hide" : "Change"}
          </button>
        </div>
        {showLanguagePicker && (
          <div className="mt-3">
            <LanguageSelector
              value={language}
              onChange={(lang) => {
                setLanguage(lang);
                setUserOverrodeLang(true);
              }}
            />
            {detectedLang !== language && (
              <p
                className="text-[11px] mt-2"
                style={{ color: "var(--srshti-ash)" }}
              >
                Detection said{" "}
                <strong style={{ color: "var(--srshti-pearl)" }}>
                  {languageLabel(detectedLang)}
                </strong>
                ; you set it to {languageLabel(language)}.
              </p>
            )}
            {language === "hinglish" && (
              <p
                className="text-[11px] mt-2 sm:hidden"
                style={{ color: "var(--srshti-ash)" }}
              >
                Hinglish broadcasts use your Hindi library voices.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Library picker */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2
            className="text-xs uppercase tracking-widest font-mono"
            style={{ color: "var(--srshti-ash)" }}
          >
            Voice from your library
          </h2>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setAddOpen(true)}
            className="h-7"
            style={{ color: "var(--srshti-pearl)" }}
          >
            <Plus size={13} className="mr-1" />
            <span className="text-[11px]">Add voice</span>
          </Button>
        </div>

        {filtered.length === 0 ? (
          <EmptyVoices
            language={libLang}
            onAdd={() => setAddOpen(true)}
            onOpenLibrary={() => openPanel("voices")}
          >
            <div className="mt-4 pt-4 border-t" style={{ borderColor: "var(--srshti-steel)" }}>
              <p
                className="text-[11px] mb-2"
                style={{ color: "var(--srshti-ash)" }}
              >
                Or generate a <strong style={{ color: "var(--srshti-pearl)" }}>
                  quick voiceover
                </strong> with a preset voice — no library needed.
              </p>
              <PresetGenderPicker
                value={presetGender}
                onChange={setPresetGender}
              />
            </div>
          </EmptyVoices>
        ) : (
          <div className="space-y-2">
            {/*
              "No clone" option — always available.
              NOTE: rendered as a <div role="button"> (not <button>) so it can
              host the nested PresetGenderPicker buttons without breaking HTML
              validity (a <button> may not contain another <button>).
            */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setSelectedVoiceId(null)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedVoiceId(null);
                }
              }}
              className="w-full text-left rounded-xl border p-3 flex items-center gap-3 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2"
              style={{
                backgroundColor:
                  selectedVoiceId === null
                    ? "rgba(220, 38, 38, 0.08)"
                    : "var(--srshti-steel)",
                borderColor:
                  selectedVoiceId === null
                    ? "var(--srshti-signal)"
                    : "var(--srshti-steel)",
                // @ts-expect-error custom property
                "--tw-ring-color": "var(--srshti-signal)",
              }}
              aria-pressed={selectedVoiceId === null}
            >
              <span
                className="inline-flex items-center justify-center w-10 h-10 rounded-full"
                style={{
                  backgroundColor: "var(--srshti-stage)",
                  color: "var(--srshti-pearl)",
                  border: "1px solid var(--srshti-steel)",
                }}
                aria-hidden="true"
              >
                <Sparkles size={16} />
              </span>
              <div className="flex-1 min-w-0">
                <div
                  className="font-semibold text-sm"
                  style={{ color: "var(--srshti-bone)" }}
                >
                  Quick voiceover (no cloning)
                </div>
                <div
                  className="text-[11px] font-mono mt-0.5"
                  style={{ color: "var(--srshti-ash)" }}
                >
                  Uses a preset broadcast voice — no library reference needed
                </div>
                {selectedVoiceId === null && (
                  <div
                    className="mt-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <PresetGenderPicker
                      value={presetGender}
                      onChange={setPresetGender}
                    />
                  </div>
                )}
              </div>
            </div>

            {filtered.map((v) => {
              const active = v.id === selectedVoiceId;
              return (
                // role=button (not <button>) so the nested VoicePreviewButton
                // doesn't violate "no button inside button" HTML rules.
                <div
                  key={v.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedVoiceId(v.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedVoiceId(v.id);
                    }
                  }}
                  className={cn(
                    "w-full text-left rounded-xl border p-3 flex items-center gap-3 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2",
                  )}
                  style={{
                    backgroundColor: active
                      ? "rgba(220, 38, 38, 0.08)"
                      : "var(--srshti-steel)",
                    borderColor: active
                      ? "var(--srshti-signal)"
                      : "var(--srshti-steel)",
                    // @ts-expect-error custom property
                    "--tw-ring-color": "var(--srshti-signal)",
                  }}
                  aria-pressed={active}
                >
                  <div onClick={(e) => e.stopPropagation()}>
                    <VoicePreviewButton
                      voiceId={v.id}
                      label={v.displayName}
                      size="md"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div
                      className="font-semibold text-sm truncate"
                      style={{ color: "var(--srshti-bone)" }}
                    >
                      {v.displayName}
                    </div>
                    <div
                      className="text-[11px] font-mono mt-0.5 flex items-center gap-2"
                      style={{ color: "var(--srshti-ash)" }}
                    >
                      <span className="uppercase">
                        {v.gender}
                      </span>
                      <span>·</span>
                      <span>
                        {v.referenceDurationSeconds
                          ? `${v.referenceDurationSeconds.toFixed(1)}s ref`
                          : "ref"}
                      </span>
                      {v.useCount > 0 && (
                        <>
                          <span>·</span>
                          <span>used {v.useCount}×</span>
                        </>
                      )}
                    </div>
                  </div>
                  {active && (
                    <span
                      className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full font-semibold"
                      style={{
                        backgroundColor: "var(--srshti-signal)",
                        color: "white",
                      }}
                    >
                      Selected
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Live progress while generating */}
      {generating && (
        <GenerationProgress
          stage={stage}
          elapsedSec={elapsedSec}
          onCancel={handleCancel}
        />
      )}

      {/* Failure panel — clear retry path after a long failed generation */}
      {!generating && lastFailure && (
        <GenerationFailurePanel
          failure={lastFailure}
          onRetry={handleRetry}
          onDismiss={dismissFailure}
        />
      )}

      {/* Generate */}
      <div className="flex justify-end pt-4">
        <Button
          size="lg"
          onClick={handleGenerate}
          disabled={generating || !script}
          style={{
            backgroundColor: "var(--srshti-signal)",
            color: "white",
          }}
        >
          {generating ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {stage === "uploading" ? "Uploading reference…" : "Generating broadcast…"}
            </>
          ) : (
            <>
              <Mic2 className="mr-2 h-4 w-4" />
              Generate Broadcast
            </>
          )}
        </Button>
      </div>

      <AddVoiceModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}

/**
 * Live progress card while a broadcast is generating.
 * - Shows the current stage and a cycling encouragement message
 * - Live elapsed-time clock (so the user knows it's still working)
 * - Cancel button that aborts the in-flight fetch immediately
 *
 * For very long scripts Fish S2 Pro can take many minutes; users panic
 * without feedback. This component is the antidote.
 */
function GenerationProgress({
  stage,
  elapsedSec,
  onCancel,
}: {
  stage: "idle" | "uploading" | "generating";
  elapsedSec: number;
  onCancel: () => void;
}) {
  // Cycle through reassuring messages — every 12 s past the first 6 s
  const messages = [
    "Routing to the best engine",
    "Loading the broadcast model",
    "Synthesising speech",
    "Shaping the prosody",
    "Encoding broadcast WAV",
    "Final mastering pass",
    "Still working — long scripts take a few minutes",
    "Almost there",
  ];
  const msgIndex =
    stage === "uploading"
      ? 0
      : Math.min(Math.floor(elapsedSec / 12), messages.length - 1);
  const headline =
    stage === "uploading" ? "Uploading reference" : messages[msgIndex];

  const mm = Math.floor(elapsedSec / 60);
  const ss = elapsedSec % 60;
  const elapsedLabel = `${mm}:${ss.toString().padStart(2, "0")}`;

  return (
    <section
      className="rounded-xl border p-4 flex items-center gap-4"
      style={{
        borderColor: "var(--srshti-steel)",
        backgroundColor: "var(--srshti-charcoal)",
      }}
      role="status"
      aria-live="polite"
    >
      <Loader2
        size={20}
        className="animate-spin shrink-0"
        style={{ color: "var(--srshti-signal)" }}
      />
      <div className="flex-1 min-w-0">
        <div
          className="font-mono text-xs uppercase tracking-widest"
          style={{ color: "var(--srshti-pearl)" }}
        >
          {headline}…
        </div>
        <div
          className="text-[11px] mt-0.5 font-mono"
          style={{ color: "var(--srshti-ash)" }}
        >
          elapsed {elapsedLabel}
          {elapsedSec > 120 && " · long scripts may take several minutes"}
        </div>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={onCancel}
        style={{
          borderColor: "var(--srshti-steel)",
          color: "var(--srshti-pearl)",
          backgroundColor: "transparent",
        }}
      >
        <X size={13} className="mr-1.5" />
        Cancel
      </Button>
    </section>
  );
}

/**
 * Failure panel shown after a generation request failed.
 *
 * Designed to be honest with the user rather than alarming:
 *   - States how long the attempt ran
 *   - Names the likely cause (long script vs. backend blip)
 *   - Offers a one-click Retry — but does NOT auto-retry, which would
 *     destructively double the wait for long-running requests
 *   - Dismiss closes the panel without retrying
 */
function GenerationFailurePanel({
  failure,
  onRetry,
  onDismiss,
}: {
  failure: { elapsedSec: number; message: string; wordCount: number };
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const mm = Math.floor(failure.elapsedSec / 60);
  const ss = failure.elapsedSec % 60;
  return (
    <section
      className="rounded-xl border p-4 space-y-3"
      style={{
        borderColor: "rgb(248, 113, 113)",
        backgroundColor: "rgba(220, 38, 38, 0.08)",
      }}
      role="alert"
    >
      <div className="flex items-start gap-3">
        <X
          size={18}
          className="shrink-0 mt-0.5"
          style={{ color: "rgb(248, 113, 113)" }}
        />
        <div className="flex-1 space-y-1">
          <h4
            className="font-semibold text-sm"
            style={{ color: "var(--srshti-bone)" }}
          >
            Generation failed
          </h4>
          <p
            className="text-xs leading-relaxed"
            style={{ color: "var(--srshti-pearl)" }}
          >
            {failure.message}
          </p>
          <p
            className="text-[11px] font-mono mt-1"
            style={{ color: "var(--srshti-ash)" }}
          >
            failed after {mm}:{ss.toString().padStart(2, "0")} ·{" "}
            {failure.wordCount} words
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 pt-1">
        <Button
          size="sm"
          onClick={onRetry}
          style={{
            backgroundColor: "var(--srshti-signal)",
            color: "white",
          }}
        >
          Retry generation
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onDismiss}
          style={{
            borderColor: "var(--srshti-steel)",
            color: "var(--srshti-pearl)",
            backgroundColor: "transparent",
          }}
        >
          Dismiss
        </Button>
      </div>
    </section>
  );
}

function PresetGenderPicker({
  value,
  onChange,
}: {
  value: VoiceGender;
  onChange: (g: VoiceGender) => void;
}) {
  return (
    <div
      className="inline-flex rounded-md p-0.5"
      style={{ backgroundColor: "var(--srshti-stage)" }}
      onClick={(e) => e.stopPropagation()}
    >
      {(["female", "male"] as const).map((g) => {
        const active = g === value;
        return (
          <button
            key={g}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange(g);
            }}
            className="px-3 py-1 text-[11px] uppercase tracking-wider rounded transition-colors"
            style={{
              backgroundColor: active
                ? "var(--srshti-signal)"
                : "transparent",
              color: active ? "white" : "var(--srshti-pearl)",
            }}
          >
            {g}
          </button>
        );
      })}
    </div>
  );
}

function EmptyVoices({
  language,
  onAdd,
  onOpenLibrary,
  children,
}: {
  language: "en" | "hi";
  onAdd: () => void;
  onOpenLibrary: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div
      className="rounded-xl border border-dashed py-8 px-5 text-center space-y-3"
      style={{
        borderColor: "var(--srshti-steel)",
        backgroundColor: "var(--srshti-stage)",
      }}
    >
      <Sparkles
        size={20}
        className="mx-auto"
        style={{ color: "var(--srshti-signal)" }}
      />
      <div>
        <p
          className="text-sm"
          style={{ color: "var(--srshti-pearl)" }}
        >
          No {language === "en" ? "English" : "Hindi"} voices in your library yet.
        </p>
        <p
          className="text-xs mt-1"
          style={{ color: "var(--srshti-ash)" }}
        >
          Record or upload a 10–60 s reference of any anchor to start.
        </p>
      </div>
      <div className="flex items-center justify-center gap-2">
        <Button
          size="sm"
          onClick={onAdd}
          style={{
            backgroundColor: "var(--srshti-signal)",
            color: "white",
          }}
        >
          <Plus size={13} className="mr-1.5" />
          Add voice
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onOpenLibrary}
          style={{
            borderColor: "var(--srshti-steel)",
            color: "var(--srshti-pearl)",
            backgroundColor: "transparent",
          }}
        >
          Open Library
        </Button>
      </div>
      {children}
    </div>
  );
}
