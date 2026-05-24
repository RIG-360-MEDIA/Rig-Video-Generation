"use client";

/**
 * Voices tab content — reuses the existing VoiceProfileManagerCard.
 * Single audio player ref handles "click to play / click again to pause" UX
 * across all profile cards.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { VoiceProfileManagerCard } from "@/components/voice/voice-profile-manager-card";
import {
  getReferenceAudioUrl,
  getVoices,
} from "@/services/voiceforge-client";
import type { VoiceProfile } from "@/types/voiceforge";

export function DrawerTabVoices() {
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getVoices();
      setVoices(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function togglePlay(id: string) {
    if (playingId === id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    audioRef.current?.pause();
    const a = new Audio(getReferenceAudioUrl(id));
    a.onended = () => setPlayingId(null);
    a.onerror = () => setPlayingId(null);
    a.play().catch(() => setPlayingId(null));
    audioRef.current = a;
    setPlayingId(id);
  }

  // Clean up audio on unmount
  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  if (loading && voices.length === 0) {
    return (
      <p
        className="text-sm italic"
        style={{ color: "var(--srshti-ash)" }}
      >
        Loading voices…
      </p>
    );
  }

  if (error) {
    return (
      <p
        className="text-sm font-mono"
        style={{ color: "rgb(252, 165, 165)" }}
      >
        Failed to load voices: {error}
      </p>
    );
  }

  // Hide hinglish profiles from the manager — they re-use the Hindi
  // cloned voices automatically when the user picks Hinglish in SceneVoice.
  const managedProfiles = voices.filter((v) => v.language !== "hinglish");

  return (
    <div className="space-y-4">
      <p
        className="text-xs leading-relaxed"
        style={{ color: "var(--srshti-ash)" }}
      >
        Manage the cloned reference for each anchor voice. Hinglish
        broadcasts automatically use the matching Hindi voice — no separate
        upload needed.
      </p>
      <div className="grid grid-cols-1 gap-3">
        {managedProfiles.map((profile) => (
          <VoiceProfileManagerCard
            key={profile.profile_id}
            profile={profile}
            onChange={refresh}
            isPlaying={playingId === profile.profile_id}
            onTogglePlay={() => togglePlay(profile.profile_id)}
          />
        ))}
      </div>
    </div>
  );
}
