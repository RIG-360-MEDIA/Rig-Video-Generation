"use client";

/**
 * Scene 2 — Voice.
 * Reads the pending script from localStorage (written by SceneCompose on
 * "Continue to Voice"), shows language + anchor picker, hands off to Scene Air
 * on successful generation.
 *
 * Auto-saves every successful generation to localStorage history + in-memory
 * blob store (so /history can replay).
 */

import { useEffect, useMemo, useState } from "react";
import { Loader2, Mic2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { LanguageSelector } from "@/components/voice/language-selector";
import { VoiceProfileGrid } from "@/components/voice/voice-profile-grid";
import { CinematicLoader } from "./cinematic-loader";
import {
  generateSpeech,
  getVoices,
} from "@/services/voiceforge-client";
import { storeAudioBlob } from "@/lib/audio-store";
import { useStudio } from "@/lib/studio-state";
import { useAirResult } from "@/lib/air-result-store";
import type {
  GenerationHistory,
  GenerationResult,
  VoiceLanguage,
  VoiceProfile,
} from "@/types/voiceforge";

const SCRIPT_KEY = "studio:pending-script";
const HISTORY_KEY = "voiceforge_history";

function pushToHistory(
  r: GenerationResult,
  p: VoiceProfile,
  text: string,
): void {
  if (typeof window === "undefined") return;
  const item: GenerationHistory = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    profile_id: p.profile_id,
    profile_display_name: p.display_name,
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

  const [script, setScript] = useState("");
  const [language, setLanguage] = useState<VoiceLanguage>("en");
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [selectedProfile, setSelectedProfile] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  // Pull script from localStorage (set by SceneCompose)
  useEffect(() => {
    if (typeof window === "undefined") return;
    setScript((window.localStorage.getItem(SCRIPT_KEY) ?? "").trim());
  }, []);

  // Load voices
  useEffect(() => {
    let alive = true;
    getVoices()
      .then((v) => alive && setVoices(v))
      .catch((e) => alive && setLoadErr(String(e)));
    return () => {
      alive = false;
    };
  }, []);

  // Hinglish broadcasts re-use the Hindi cloned voices.
  // Map the picked language to the language of profiles we should show.
  const profileLanguage = language === "hinglish" ? "hi" : language;

  const filtered = useMemo(
    () => voices.filter((v) => v.language === profileLanguage),
    [voices, profileLanguage],
  );

  // Auto-select first profile when language changes
  useEffect(() => {
    setSelectedProfile(filtered[0]?.profile_id ?? null);
  }, [filtered]);

  async function handleGenerate() {
    if (!script.trim()) {
      toast.error("No script to speak. Go back to Compose.");
      return;
    }
    if (!selectedProfile) {
      toast.error("Pick a voice first.");
      return;
    }
    setGenerating(true);
    try {
      const r = await generateSpeech({
        text: script.trim(),
        profile_id: selectedProfile,
        output_format: "wav",
      });
      const profile = voices.find((v) => v.profile_id === selectedProfile);
      if (profile) pushToHistory(r, profile, script.trim());
      setResult(r);
      toast.success(
        `Generated ${r.durationSeconds.toFixed(1)}s of broadcast via ${r.engineUsed}`,
      );
      setScene("air");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Voice generation failed",
      );
    } finally {
      setGenerating(false);
    }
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

      <section>
        <h2
          className="text-xs uppercase tracking-widest mb-3 font-mono"
          style={{ color: "var(--srshti-ash)" }}
        >
          Language
        </h2>
        <LanguageSelector value={language} onChange={setLanguage} />
      </section>

      <section>
        <h2
          className="text-xs uppercase tracking-widest mb-3 font-mono"
          style={{ color: "var(--srshti-ash)" }}
        >
          Anchor Voice
        </h2>
        {loadErr && (
          <p
            className="text-xs font-mono"
            style={{ color: "rgb(252, 165, 165)" }}
          >
            {loadErr}
          </p>
        )}
        <VoiceProfileGrid
          profiles={filtered}
          value={selectedProfile}
          onChange={setSelectedProfile}
        />
      </section>

      {generating && (
        <CinematicLoader
          stages={[
            "Routing to broadcast engine",
            "Generating voice",
            "Cloning the anchor",
            "Encoding broadcast",
          ]}
          intervalMs={8000}
        />
      )}

      <div className="flex justify-end pt-4">
        <Button
          size="lg"
          onClick={handleGenerate}
          disabled={generating || !script || !selectedProfile}
          style={{
            backgroundColor: "var(--srshti-signal)",
            color: "white",
          }}
        >
          {generating ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Generating broadcast…
            </>
          ) : (
            <>
              <Mic2 className="mr-2 h-4 w-4" />
              Generate Broadcast
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
