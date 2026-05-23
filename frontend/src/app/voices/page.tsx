"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic2 } from "lucide-react";

import { NewsForgeCard } from "@/components/newsforge/newsforge-card";
import { VoiceProfileManagerCard } from "@/components/voice/voice-profile-manager-card";
import { getVoices, getReferenceAudioUrl } from "@/services/voiceforge-client";
import type { VoiceProfile } from "@/types/voiceforge";

export default function VoicesPage() {
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getVoices();
      setVoices(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function handleTogglePlay(profileId: string) {
    if (playingId === profileId) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(getReferenceAudioUrl(profileId));
    audio.onended = () => setPlayingId(null);
    audio.onerror = () => setPlayingId(null);
    audio.play().catch(() => setPlayingId(null));
    audioRef.current = audio;
    setPlayingId(profileId);
  }

  const clonedCount = voices.filter((v) => v.reference_audio_exists).length;

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1
            className="text-2xl font-semibold flex items-center gap-2"
            style={{ color: "var(--nf-text-primary)" }}
          >
            <Mic2 size={22} style={{ color: "var(--nf-accent)" }} />
            Voice Manager
          </h1>
          <p
            className="text-sm mt-1"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            Upload or record a reference audio sample to clone an anchor’s voice.
            Cloned profiles route to Fish S2 Pro v2 for broadcast quality.
          </p>
        </div>
        <div
          className="text-xs font-mono"
          style={{ color: "var(--nf-text-muted)" }}
        >
          <strong style={{ color: "var(--nf-text-primary)" }}>
            {clonedCount}
          </strong>
          /{voices.length} cloned
        </div>
      </div>

      {error && (
        <NewsForgeCard>
          <p
            className="text-sm font-mono"
            style={{ color: "rgb(252, 165, 165)" }}
          >
            Failed to load voices: {error}
          </p>
        </NewsForgeCard>
      )}

      {/* Grid */}
      <NewsForgeCard
        title="Anchor Profiles"
        description={loading ? "Loading…" : `${voices.length} profiles available`}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {voices.map((p) => (
            <VoiceProfileManagerCard
              key={p.profile_id}
              profile={p}
              onChange={refresh}
              isPlaying={playingId === p.profile_id}
              onTogglePlay={() => handleTogglePlay(p.profile_id)}
            />
          ))}
        </div>
      </NewsForgeCard>

      {/* Tips */}
      <NewsForgeCard
        title="Tips for good reference audio"
        description="A clean reference dramatically improves cloning quality."
      >
        <ul
          className="text-sm space-y-1 list-disc list-inside"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          <li>10–60 seconds of clean speech (no music, no overlapping voices)</li>
          <li>Quiet room — avoid traffic, AC hum, echo</li>
          <li>Speak in the natural pace and tone you want the clone to use</li>
          <li>WAV preferred; MP3 accepted. Mono mic with pop filter ideal</li>
          <li>For news anchor profiles, read a sample news script</li>
        </ul>
      </NewsForgeCard>
    </div>
  );
}
