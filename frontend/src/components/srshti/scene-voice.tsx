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
  parseUnavailableDetail,
  prewarmEngine,
  uploadReferenceAudio,
} from "@/services/news-srshti-client";
import type { GenerateUnavailableDetail } from "@/types/news-srshti";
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
} from "@/types/news-srshti";
import { cn } from "@/lib/utils";

const SCRIPT_KEY = "studio:pending-script";
const SCRIPT_LANG_KEY = "studio:pending-script-language";
// localStorage key intentionally retained as "voiceforge_history" to preserve
// existing users' saved history across the 2026-05-25 VoiceForge → News
// Srshti rebrand. Renaming would orphan their browser-stored history.
// A future migration phase can copy the key over if alignment is desired.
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
  // Structured "GPU engines unavailable" 503 detail from the backend.
  // When set, we render a dedicated panel that lets the user explicitly
  // wait & retry OR opt in to an Edge TTS draft (poorer quality, no
  // cloning) — instead of silently falling to Edge as the old design did.
  const [unavailableDetail, setUnavailableDetail] =
    useState<GenerateUnavailableDetail | null>(null);
  // Gender the script was written for. Captured from the compose→voice
  // hand-off. When non-null and the user's current voice selection has the
  // OPPOSITE gender (for Hindi/Hinglish broadcasts), we surface a small
  // warning panel — the script's verb conjugations won't match the
  // anchor's spoken gender otherwise.
  const [scriptGender, setScriptGender] =
    useState<VoiceGender | null>(null);
  // Tone the LLM was told to write in (e.g. "Investigative", "Urgent /
  // Breaking"). Carried through from Compose so the /generate request
  // can include the matching tone_preset, which makes the speech
  // delivery audibly match the script's register. Without this, every
  // broadcast sounds neutral regardless of compose-form tone.
  const [scriptTone, setScriptTone] = useState<string | null>(null);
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

  // Mount-only: read the script's intended speaker gender from the compose
  // hand-off and default the preset-gender picker to match. Clears the
  // localStorage slot after reading so re-visits or new generations start
  // clean. The value stays in `scriptGender` state for the entire session
  // so we can detect later voice changes that would create a grammar
  // mismatch (see GenderMismatchWarning below).
  useEffect(() => {
    if (typeof window === "undefined") return;
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem("studio:pending-script-gender");
      if (raw) window.localStorage.removeItem("studio:pending-script-gender");
    } catch {
      return;
    }
    if (raw === "female" || raw === "male") {
      setScriptGender(raw);
      // The script's gender wins over any restored last-voice memory — it's
      // the most specific signal ("this exact script needs this gender").
      setPresetGender(raw);
    }

    // Tone hand-off — same pattern as gender. Read once, then clear the
    // localStorage slot so a fresh navigation starts clean.
    let toneRaw: string | null = null;
    try {
      toneRaw = window.localStorage.getItem("studio:pending-script-tone");
      if (toneRaw) window.localStorage.removeItem("studio:pending-script-tone");
    } catch {
      toneRaw = null;
    }
    if (toneRaw && toneRaw.trim().length > 0) {
      setScriptTone(toneRaw);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // ── Last-voice memory per language ─────────────────────────────────────────
  //
  // Repeat broadcasts in News Srshti almost always reuse the same anchor.
  // We persist the last (voice, preset-gender) pair per broadcast language
  // and restore it the next time the user lands on this scene in that
  // language. Saves an explicit click every session.
  //
  // Schema: localStorage["studio:last-voice:<language>"] = JSON
  //         { voiceId: string | null, presetGender: "female" | "male" }
  //
  // language here is the UI broadcast language (english / hindi / hinglish),
  // not the library filter language, so users get distinct memory slots even
  // for hindi vs hinglish broadcasts that share the same voice library.

  const lastVoiceKey = `studio:last-voice:${language}`;

  // Restore memory whenever the language switches. Pure read — never overrides
  // a non-null current selection mid-session unless the language genuinely
  // changed (the effect only fires on language change).
  useEffect(() => {
    if (typeof window === "undefined") return;
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(lastVoiceKey);
    } catch {
      return; // localStorage disabled (incognito, etc.) — silently skip
    }
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as {
        voiceId?: string | null;
        presetGender?: VoiceGender;
      };
      if (parsed.presetGender === "female" || parsed.presetGender === "male") {
        setPresetGender(parsed.presetGender);
      }
      if (typeof parsed.voiceId === "string") {
        // Only restore the voice if it still exists in the library for this
        // language — otherwise leave selection at null so the user picks fresh.
        if (allVoices.some((v) => v.id === parsed.voiceId)) {
          setSelectedVoiceId(parsed.voiceId);
        }
      } else if (parsed.voiceId === null) {
        setSelectedVoiceId(null);
      }
    } catch {
      // Corrupt JSON — ignore, the next write will overwrite it.
    }
    // We intentionally exclude allVoices from the deps: the library load
    // happens once after this scene mounts; we only want to restore on the
    // language switch. Re-running on every library refresh would clobber the
    // user's current selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastVoiceKey]);

  // Persist whenever the user changes voice or preset gender for the current
  // language. Debounced via React's batching — no extra throttling needed for
  // a single localStorage write per state transition.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        lastVoiceKey,
        JSON.stringify({
          voiceId: selectedVoiceId,
          presetGender,
        }),
      );
    } catch {
      // Disk full, quota, or incognito — silently skip; memory just won't
      // survive the session, which is acceptable degradation.
    }
  }, [lastVoiceKey, selectedVoiceId, presetGender]);

  // ── On-demand pre-warm ────────────────────────────────────────────────────
  //
  // The moment the user makes a voice-intent decision (picks a library voice,
  // changes the preset gender, or switches broadcast language), we can predict
  // which backend engine the eventual /generate call will route to. We fire
  // a /prewarm request immediately so the engine cold-start (~8 s for Fish,
  // ~30 s for Voxtral) happens IN PARALLEL with the user reading the script
  // and clicking Generate — the perceived latency drops to ~0 s.
  //
  // Safe in every deployment: when the backend's on-demand lifecycle flag is
  // OFF, /prewarm returns status='disabled' immediately and the warming
  // indicator stays hidden — so this code is observably a no-op on the
  // legacy always-on deployment.
  const [warmingEngine, setWarmingEngine] = useState<string | null>(null);

  /**
   * Predict the backend engine the current voice intent will use, mirroring
   * the routing rules in engine_factory.get_engine_for_request:
   *
   *   - Any cloned voice (library voice selected) → fish_s2_pro_v2
   *   - Hindi/Hinglish preset (no library voice)  → voxtral_tts
   *   - English preset (no library voice)         → fish_s2_pro_v2
   *
   * Returns null when no warming is needed (Edge / XTTS — both load
   * instantly or don't have a subprocess to warm).
   */
  function predictEngine(): string | null {
    if (selectedVoiceId !== null) return "fish_s2_pro_v2";
    if (language === "hi" || language === "hinglish") return "voxtral_tts";
    return "fish_s2_pro_v2";
  }

  /**
   * Map the Compose-form tone (e.g. "Investigative", "Urgent / Breaking")
   * to a tone_preset key the backend Fish engines + speech director both
   * understand. The backend uses this for:
   *   • Fish tag prefix (TONE_PRESETS lookup in fish_s2pro_engine.py)
   *   • speech_director style_intent inference (substring match
   *     "breaking" → urgent, "investigat" → investigative, etc.)
   *
   * Without this mapping the user's tone choice on Compose would only
   * affect the SCRIPT register, never the SPEECH delivery — a real
   * "user picked something but nothing changed" bug.
   */
  function toneToPreset(composeTone: string): string {
    const t = composeTone.toLowerCase();
    if (t.includes("urgent") || t.includes("breaking")) return "breaking_news";
    if (t.includes("investigat")) return "investigative";
    if (t.includes("human") || t.includes("soft") || t.includes("feature")) return "soft_feature";
    if (t.includes("analytical") || t.includes("analysis")) return "analytical";
    return "professional";  // covers "Neutral / Informational" + anything unrecognised
  }

  // Debounced effect: when voice intent changes, wait 600 ms (so rapid pill
  // clicks don't spam /prewarm) then fire one warm-up. Older in-flight
  // warmups are aborted so we never load the "wrong" engine when the user
  // toggles back and forth quickly.
  useEffect(() => {
    if (generating) return; // never pre-warm during an active generation
    const predicted = predictEngine();
    if (predicted == null) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setWarmingEngine(predicted);
      void prewarmEngine(predicted, controller.signal)
        .then((res) => {
          // 'disabled' means lifecycle flag is off — silently clear the
          // indicator so the legacy deployment looks identical to today.
          if (res.status === "disabled") {
            setWarmingEngine(null);
            return;
          }
          // Either 'ready' or 'failed' — clear the indicator either way.
          // Failures are surfaced via /generate's normal error paths
          // (the 503 GPU_ENGINES_UNAVAILABLE panel), not pre-warm noise.
          setWarmingEngine(null);
        })
        .catch(() => {
          setWarmingEngine(null);
        });
    }, 600);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [selectedVoiceId, presetGender, language, generating]);

  // ── Speaker / script gender-mismatch detection ─────────────────────────────
  //
  // Hindi and Hinglish verb conjugations change with the speaker's gender.
  // A script written for a male anchor read aloud by a female anchor (or
  // vice versa) is grammatically wrong and will sound off to native ears.
  //
  // We surface a small warning panel — never a hard block — when the
  // current selection (library voice's gender, or the preset gender) is
  // opposite the gender the script was generated with. The user is given
  // a one-click path back to Compose to regenerate. English broadcasts
  // skip this entirely (no self-referential gendered verbs).
  const selectedVoiceObj = allVoices.find((v) => v.id === selectedVoiceId);
  const effectiveGender: VoiceGender =
    selectedVoiceObj?.gender ?? presetGender;
  const genderMismatch: boolean =
    scriptGender !== null &&
    scriptGender !== effectiveGender &&
    (language === "hi" || language === "hinglish");

  /** Take the user back to Compose so they can regenerate. The original
   *  topic and submission are still held by the useNewsForge hook in the
   *  Compose scene, so they only need to click Regenerate there. */
  function rewriteWithCurrentGender() {
    // Clear the pending script so Compose doesn't immediately show the old
    // result on arrival — a fresh regeneration is what the user wants.
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem("studio:pending-script");
      } catch {
        // ignore
      }
    }
    setScene("compose");
  }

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
  /**
   * Generate the broadcast.
   *
   * @param allowDraft When true, the request is sent with allow_draft_fallback,
   * permitting Edge TTS as the final fallback. The user only reaches this
   * path by explicitly clicking "Use Edge draft" on the GPU-unavailable
   * panel — Edge is never the silent default.
   */
  async function handleGenerate(allowDraft: boolean = false) {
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
    setUnavailableDetail(null);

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
          // Edge TTS is gated behind explicit user consent — only sent when
          // the user clicked "Use Edge draft" on the GPU-unavailable panel.
          ...(allowDraft ? { allow_draft_fallback: true } : {}),
          // Carry the Compose-form tone through to the engine + speech
          // director. Drives BOTH the Fish tag prefix (audible voice
          // character) AND the director's style_intent inference (pause
          // intensity, rate, sampling params). Without this the user's
          // tone choice would only affect the SCRIPT, not the SPEECH.
          ...(scriptTone ? { tone_preset: toneToPreset(scriptTone) } : {}),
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
        // Structured "GPU engines unavailable" — broadcast engines are merely
        // down (someone else using the card, or TRIJYA-7 mid-recovery). Show
        // the actionable wait/retry/draft panel instead of the generic error
        // so the user can choose what to do.
        const detail = parseUnavailableDetail(err);
        if (detail && detail.code === "GPU_ENGINES_UNAVAILABLE") {
          setUnavailableDetail(detail);
          toast(
            "Broadcast engines busy — choose an option below.",
            { duration: 5000 },
          );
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
          toast.error("Generation failed. See details below.", {
            duration: 4000,
          });
        }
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

  /** Re-attempt the request, still requiring broadcast quality. */
  function handleUnavailableRetry() {
    setUnavailableDetail(null);
    void handleGenerate(false);
  }

  /**
   * User explicitly accepted a draft. Re-run with allow_draft_fallback=true
   * so the backend permits Edge TTS as the final step. The honesty badge
   * on the result card will surface "Draft" so the user is reminded.
   */
  function handleAcceptDraft() {
    setUnavailableDetail(null);
    void handleGenerate(true);
  }

  function dismissUnavailable() {
    setUnavailableDetail(null);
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

      {/*
        Speaker / script gender mismatch warning.
        Fires only for Hindi / Hinglish broadcasts when the picked voice's
        gender disagrees with the gender the script was generated for.
        Soft warning — never blocks generation. The user can rewrite the
        script (recommended) or proceed knowing the grammar will be off.
      */}
      {!generating && genderMismatch && (
        <div
          role="status"
          className="rounded-2xl border p-5"
          style={{
            borderColor: "var(--srshti-steel)",
            backgroundColor: "var(--srshti-charcoal)",
          }}
        >
          <div className="flex items-start gap-3">
            <div
              className="mt-0.5 h-2 w-2 rounded-full flex-shrink-0"
              style={{ backgroundColor: "rgb(252, 211, 77)" }}
              aria-hidden="true"
            />
            <div className="flex-1 space-y-3">
              <div>
                <p
                  className="font-display text-base"
                  style={{ color: "var(--srshti-bone)" }}
                >
                  Anchor gender doesn't match the script
                </p>
                <p
                  className="text-sm mt-1 leading-snug"
                  style={{ color: "var(--srshti-ash)" }}
                >
                  This {language === "hi" ? "Hindi" : "Hinglish"} script
                  was written for a{" "}
                  <strong style={{ color: "var(--srshti-pearl)" }}>
                    {scriptGender}
                  </strong>{" "}
                  anchor. You've selected a{" "}
                  <strong style={{ color: "var(--srshti-pearl)" }}>
                    {effectiveGender}
                  </strong>{" "}
                  voice. Hindi grammar depends on the speaker's gender —
                  the verb conjugations and self-references won't match
                  unless the script is regenerated.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={rewriteWithCurrentGender}
                  style={{
                    backgroundColor: "var(--srshti-signal)",
                    color: "white",
                  }}
                >
                  Rewrite script for {effectiveGender} anchor
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setScriptGender(effectiveGender)}
                >
                  Use as-is anyway
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/*
        GPU-engines-unavailable panel.
        Renders when the backend returned 503 with code
        GPU_ENGINES_UNAVAILABLE — broadcast engines are temporarily down
        and Edge TTS is gated behind explicit consent. We give the user
        three clear paths instead of silently degrading to Edge.
      */}
      {!generating && unavailableDetail && (
        <div
          role="alert"
          className="rounded-2xl border p-5"
          style={{
            borderColor: "var(--srshti-steel)",
            backgroundColor: "var(--srshti-charcoal)",
          }}
        >
          <div className="flex items-start gap-3">
            <div
              className="mt-0.5 h-2 w-2 rounded-full flex-shrink-0"
              style={{ backgroundColor: "rgb(252, 211, 77)" }}
              aria-hidden="true"
            />
            <div className="flex-1 space-y-3">
              <div>
                <p
                  className="font-display text-base"
                  style={{ color: "var(--srshti-bone)" }}
                >
                  Broadcast engines unavailable
                </p>
                <p
                  className="text-sm mt-1 leading-snug"
                  style={{ color: "var(--srshti-ash)" }}
                >
                  {unavailableDetail.code === "GPU_ENGINES_UNAVAILABLE" ? (
                    <>
                      Fish, Voxtral and XTTS are all unreachable on
                      TRIJYA-7 right now. This usually means someone else
                      is using the GPU, or the engines are mid-restart.
                      {unavailableDetail.retry_hint_seconds != null ? (
                        <>
                          {" "}Try again in about{" "}
                          {unavailableDetail.retry_hint_seconds} seconds,
                          or use a draft if you need audio immediately.
                        </>
                      ) : null}
                    </>
                  ) : (
                    unavailableDetail.message
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={handleUnavailableRetry}
                  style={{
                    backgroundColor: "var(--srshti-signal)",
                    color: "white",
                  }}
                >
                  Retry broadcast
                </Button>
                {unavailableDetail.draft_available ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleAcceptDraft}
                  >
                    Use Edge draft instead
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={dismissUnavailable}
                >
                  Dismiss
                </Button>
              </div>
              {unavailableDetail.draft_available ? (
                <p
                  className="text-[11px] leading-snug"
                  style={{ color: "var(--srshti-ash)" }}
                >
                  Edge TTS is cloud-based and uses preset voices only —
                  your cloned voice cannot be used. Quality is noticeably
                  lower than broadcast engines. The result will be
                  labelled "Draft".
                </p>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Generate */}
      <div className="flex justify-end pt-4">
        <Button
          size="lg"
          onClick={() => void handleGenerate(false)}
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
      {/*
        Quiet "engine is warming up" line under the Generate button.
        Shows only when on-demand pre-warm is actually doing work — when
        the backend lifecycle is disabled, /prewarm returns immediately
        and warmingEngine stays null, so this row is invisible on
        the legacy deployment.
      */}
      {warmingEngine && !generating && (
        <div
          className="flex justify-end -mt-1"
          aria-live="polite"
        >
          <span
            className="inline-flex items-center gap-1.5 text-[11px]"
            style={{ color: "var(--srshti-ash)" }}
          >
            <Loader2
              className="h-3 w-3 animate-spin"
              style={{ color: "var(--srshti-signal)" }}
            />
            Warming up {warmingEngine.replace(/_/g, " ")}… engine will
            be ready when you click Generate
          </span>
        </div>
      )}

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
