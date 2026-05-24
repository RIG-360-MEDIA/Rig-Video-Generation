"use client";

/**
 * VoicePreviewButton — plays/pauses a reference WAV from IndexedDB,
 * routed through the global audio singleton (so only one clip plays
 * at a time, app-wide).
 *
 * Designed to be tiny so it sits inside cards without dominating them.
 */

import { useEffect, useState } from "react";
import { Pause, Play, Loader2 } from "lucide-react";
import { useAudioSingleton } from "@/lib/audio-singleton";
import { getRefBlobUrl } from "@/lib/voice-library/db";
import { cn } from "@/lib/utils";

interface Props {
  voiceId: string;
  label?: string;
  size?: "sm" | "md";
}

export function VoicePreviewButton({
  voiceId,
  label = "Preview",
  size = "sm",
}: Props) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  // Lazy-load the blob URL the first time the button is mounted
  useEffect(() => {
    let alive = true;
    setLoading(true);
    getRefBlobUrl(voiceId)
      .then((url) => {
        if (!alive) return;
        if (url) setBlobUrl(url);
        else setError(true);
      })
      .catch(() => alive && setError(true))
      .finally(() => alive && setLoading(false));

    return () => {
      alive = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceId]);

  const { playing, toggle } = useAudioSingleton(voiceId, blobUrl ?? "");

  const dim = size === "sm" ? 26 : 36;
  const icon = size === "sm" ? 13 : 16;

  return (
    <button
      type="button"
      onClick={() => blobUrl && toggle()}
      disabled={!blobUrl || loading || error}
      className={cn(
        "inline-flex items-center justify-center rounded-full transition-transform hover:scale-105 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2",
      )}
      style={{
        width: dim,
        height: dim,
        backgroundColor: playing
          ? "var(--srshti-signal)"
          : "var(--srshti-stage)",
        color: playing ? "white" : "var(--srshti-pearl)",
        border: `1px solid ${
          playing ? "var(--srshti-signal)" : "var(--srshti-steel)"
        }`,
        // @ts-expect-error custom property
        "--tw-ring-color": "var(--srshti-signal)",
      }}
      aria-label={
        error
          ? "Reference unavailable"
          : playing
          ? `Pause ${label}`
          : `Play ${label}`
      }
      title={error ? "Reference audio missing" : label}
    >
      {loading ? (
        <Loader2 size={icon} className="animate-spin" />
      ) : playing ? (
        <Pause size={icon} />
      ) : (
        <Play size={icon} />
      )}
    </button>
  );
}
