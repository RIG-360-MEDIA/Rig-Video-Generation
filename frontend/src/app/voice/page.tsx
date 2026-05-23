"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Mic2, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { NewsForgeCard } from "@/components/newsforge/newsforge-card";
import { LanguageSelector } from "@/components/voice/language-selector";
import { VoiceProfileGrid } from "@/components/voice/voice-profile-grid";
import { AudioResult } from "@/components/voice/audio-result";

import {
  generateSpeech,
  getEngines,
  getVoices,
  VOICEFORGE_BASE,
} from "@/services/voiceforge-client";
import { storeAudioBlob } from "@/lib/audio-store";
import type {
  GenerationHistory,
  GenerationResult,
  VoiceForgeEngine,
  VoiceLanguage,
  VoiceProfile,
} from "@/types/voiceforge";

const SCRIPT_KEY = "studio:pending-script";
const HISTORY_KEY = "voiceforge_history";

function pushToHistory(
  result: GenerationResult,
  profile: VoiceProfile,
  text: string,
): void {
  if (typeof window === "undefined") return;
  const item: GenerationHistory = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    profile_id: profile.profile_id,
    profile_display_name: profile.display_name,
    language: result.language,
    text_preview: text.slice(0, 120),
    engine_used: result.engineUsed,
    is_draft: result.isDraft,
    duration_seconds: result.durationSeconds,
    file_size_bytes: result.bytes,
    generation_time_ms: result.generationTime * 1000,
  };
  storeAudioBlob(item.id, result.blobUrl);
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    const list: GenerationHistory[] = raw ? JSON.parse(raw) : [];
    list.push(item);
    const trimmed = list.slice(-50); // cap newest 50
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify([item]));
  }
}

export default function VoicePage() {
  const [script, setScript] = useState<string>("");
  const [language, setLanguage] = useState<VoiceLanguage>("en");
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [engines, setEngines] = useState<VoiceForgeEngine[]>([]);
  const [selectedProfile, setSelectedProfile] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<GenerationResult | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);

  // Pull the script from localStorage (NewsForge wrote it) or URL `?script=`
  useEffect(() => {
    if (typeof window === "undefined") return;
    const urlScript = new URLSearchParams(window.location.search).get("script");
    const stored = window.localStorage.getItem(SCRIPT_KEY);
    setScript((urlScript ?? stored ?? "").trim());
  }, []);

  // Load voices + engines on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [vs, es] = await Promise.all([getVoices(), getEngines()]);
        if (!cancelled) {
          setVoices(vs);
          setEngines(es);
          setBackendOnline(true);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(String(err));
          setBackendOnline(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const profilesForLanguage = useMemo(
    () => voices.filter((v) => v.language === language),
    [voices, language],
  );

  // Pre-select first profile when language changes
  useEffect(() => {
    if (profilesForLanguage.length > 0) {
      setSelectedProfile(profilesForLanguage[0].profile_id);
    } else {
      setSelectedProfile(null);
    }
  }, [profilesForLanguage]);

  async function handleGenerate() {
    if (!script.trim()) {
      toast.error("No script to speak. Generate one in NewsForge first.");
      return;
    }
    if (!selectedProfile) {
      toast.error("Pick a voice first.");
      return;
    }
    setGenerating(true);
    setResult(null);
    try {
      const r = await generateSpeech({
        text: script.trim(),
        profile_id: selectedProfile,
        output_format: "wav",
      });
      setResult(r);
      const profile = voices.find((v) => v.profile_id === selectedProfile);
      if (profile) pushToHistory(r, profile, script.trim());
      toast.success(
        `Generated ${r.durationSeconds.toFixed(1)}s of audio via ${r.engineUsed}`,
      );
    } catch (err) {
      console.error(err);
      toast.error(
        err instanceof Error ? err.message : "Voice generation failed",
      );
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Step header */}
      <div className="flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm hover:underline"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          <ArrowLeft size={14} />
          Back to script
        </Link>
        <div
          className="text-xs uppercase tracking-wider"
          style={{ color: "var(--nf-text-muted)" }}
        >
          Step 2 of 2 · Voice
        </div>
      </div>

      {/* Backend status */}
      {backendOnline === false && (
        <NewsForgeCard className="border-amber-700/40">
          <p
            className="text-sm"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            <strong style={{ color: "rgb(252, 165, 165)" }}>
              VoiceForge backend offline
            </strong>{" "}
            — could not reach <code className="font-mono">{VOICEFORGE_BASE}</code>.
            Check Tailscale and that TRIJYA-7 is running.{" "}
            {loadError && (
              <span className="block mt-2 font-mono text-xs opacity-70">
                {loadError}
              </span>
            )}
          </p>
        </NewsForgeCard>
      )}

      {/* Script preview */}
      <NewsForgeCard
        title="Script"
        description={
          script
            ? `${script.length} characters · ~${Math.max(1, Math.round(script.split(/\s+/).filter(Boolean).length / 150))} min spoken`
            : "No script loaded yet — generate one in NewsForge"
        }
      >
        {script ? (
          <div
            className="rounded-md p-4 max-h-48 overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap"
            style={{
              backgroundColor: "var(--nf-surface-raised)",
              color: "var(--nf-text-primary)",
              border: "1px solid var(--nf-border)",
            }}
          >
            {script}
          </div>
        ) : (
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm hover:underline"
            style={{ color: "var(--nf-accent)" }}
          >
            <Sparkles size={14} />
            Go generate a script in NewsForge
          </Link>
        )}
      </NewsForgeCard>

      {/* Language */}
      <NewsForgeCard
        title="Language"
        description="The whole audio will use this language."
      >
        <LanguageSelector value={language} onChange={setLanguage} />
      </NewsForgeCard>

      {/* Voice */}
      <NewsForgeCard
        title="Anchor Voice"
        description={
          backendOnline === null
            ? "Loading voices…"
            : `${profilesForLanguage.length} profile${profilesForLanguage.length === 1 ? "" : "s"} for ${language}`
        }
      >
        <VoiceProfileGrid
          profiles={profilesForLanguage}
          value={selectedProfile}
          onChange={setSelectedProfile}
        />
      </NewsForgeCard>

      {/* Generate button */}
      <div className="flex justify-end">
        <Button
          size="lg"
          onClick={handleGenerate}
          disabled={generating || !script.trim() || !selectedProfile || backendOnline === false}
          style={{
            backgroundColor: "var(--nf-accent)",
            color: "white",
          }}
        >
          {generating ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Generating broadcast audio…
            </>
          ) : (
            <>
              <Mic2 className="mr-2 h-4 w-4" />
              Generate Voiceover
            </>
          )}
        </Button>
      </div>

      {/* Result */}
      {result && (
        <NewsForgeCard
          title="Output"
          description="Audio is held in your browser memory. Download to save permanently."
        >
          <AudioResult result={result} />
        </NewsForgeCard>
      )}

      {/* Engine status footer */}
      {engines.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-3 text-xs"
          style={{ color: "var(--nf-text-muted)" }}
        >
          <span>VoiceForge engines:</span>
          {engines.map((e) => (
            <span key={e.engine_type} className="inline-flex items-center gap-1">
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: e.is_available
                    ? "rgb(74, 222, 128)"
                    : "rgb(248, 113, 113)",
                }}
              />
              <span className="font-mono">{e.engine_type}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
