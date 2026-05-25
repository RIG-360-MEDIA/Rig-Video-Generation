"use client";

/**
 * AudioStage — the cinematic audio result card used in Scene Air.
 * Replaces the old AudioResult component.
 *
 * Has: ON AIR header with pulsing red dot, live waveform during playback,
 * custom play/pause button, scrubber, metadata grid.
 */

import { useEffect, useRef, useState } from "react";
import { Play, Pause, Download, Volume2 } from "lucide-react";

import { OnAirDot } from "./on-air-dot";
import { LiveWaveform } from "./live-waveform";
import type { GenerationResult } from "@/types/news-srshti";

interface AudioStageProps {
  result: GenerationResult;
}

function fmtTime(s: number): string {
  if (!Number.isFinite(s)) return "—";
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, "0")}`;
}

function fmtBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export function AudioStage({ result }: AudioStageProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioEl, setAudioEl] = useState<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(result.durationSeconds);

  // Wait until the <audio> ref is mounted before passing to LiveWaveform
  useEffect(() => {
    setAudioEl(audioRef.current);
  }, []);

  function togglePlay() {
    if (playing) {
      audioRef.current?.pause();
    } else {
      audioRef.current?.play().catch(() => undefined);
    }
  }

  function seekTo(pct: number) {
    if (!audioRef.current) return;
    audioRef.current.currentTime = pct * duration;
  }

  const scrubberPct = duration > 0 ? (current / duration) * 100 : 0;

  return (
    <div
      className="rounded-2xl border overflow-hidden"
      style={{
        borderColor: "var(--srshti-steel)",
        backgroundColor: "var(--srshti-charcoal)",
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-5 py-3 border-b"
        style={{ borderColor: "var(--srshti-steel)" }}
      >
        <div className="flex items-center gap-2">
          <OnAirDot size={8} active={playing} />
          <Volume2 size={14} style={{ color: "var(--srshti-bone)" }} />
          <span
            className="font-display text-sm italic"
            style={{ color: "var(--srshti-bone)" }}
          >
            On air
          </span>
          {result.isDraft ? (
            <span
              className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded font-medium ml-1"
              style={{
                backgroundColor: "rgba(245, 158, 11, 0.15)",
                color: "rgb(252, 211, 77)",
              }}
            >
              Draft
            </span>
          ) : (
            <span
              className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded font-medium ml-1"
              style={{
                backgroundColor: "rgba(34, 197, 94, 0.15)",
                color: "rgb(74, 222, 128)",
              }}
            >
              Broadcast
            </span>
          )}
          {/*
            Cloning honesty badge.
            Fish S2 Pro and XTTS v2 use the uploaded reference WAV to clone.
            Voxtral and Edge TTS only have preset voices — they ignore any
            reference. This badge tells the user instantly which they got.
          */}
          {(() => {
            const cloningEngines = new Set(["fish_s2_pro_v2", "fish_s2_pro", "xtts_v2"]);
            const wasCloned = cloningEngines.has(result.engineUsed);
            return (
              <span
                className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded font-medium ml-1"
                style={{
                  backgroundColor: wasCloned
                    ? "rgba(220, 38, 38, 0.2)"
                    : "rgba(107, 107, 112, 0.2)",
                  color: wasCloned ? "var(--srshti-signal-glow)" : "var(--srshti-ash)",
                  border: `1px solid ${
                    wasCloned ? "var(--srshti-signal)" : "var(--srshti-steel)"
                  }`,
                }}
                title={
                  wasCloned
                    ? "Audio used your cloned reference voice"
                    : "Audio used a preset voice (engine doesn't support cloning)"
                }
              >
                {wasCloned ? "Cloned" : "Preset"}
              </span>
            );
          })()}
        </div>
        <a
          href={result.blobUrl}
          download={`news-srshti-${result.voiceProfile}.wav`}
          className="flex items-center gap-1.5 text-xs hover:underline"
          style={{ color: "var(--srshti-pearl)" }}
        >
          <Download size={13} />
          Download
        </a>
      </div>

      {/* Player + waveform */}
      <div className="px-5 py-4 space-y-3">
        <audio
          ref={audioRef}
          src={result.blobUrl}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrent(0);
          }}
          onTimeUpdate={() =>
            audioRef.current && setCurrent(audioRef.current.currentTime)
          }
          onLoadedMetadata={() =>
            audioRef.current && setDuration(audioRef.current.duration)
          }
          preload="auto"
        />

        <LiveWaveform audioElement={audioEl} />

        {/* Scrubber */}
        <div
          className="relative w-full h-1.5 rounded-full cursor-pointer"
          style={{ backgroundColor: "var(--srshti-steel)" }}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            seekTo((e.clientX - rect.left) / rect.width);
          }}
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(current)}
        >
          <div
            className="absolute top-0 left-0 h-full rounded-full"
            style={{
              backgroundColor: "var(--srshti-signal)",
              width: `${scrubberPct}%`,
            }}
          />
        </div>

        <div className="flex items-center gap-3 mt-1">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? "Pause" : "Play"}
            className="rounded-full p-2.5 transition-transform hover:scale-105"
            style={{
              backgroundColor: "var(--srshti-signal)",
              color: "white",
            }}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <span
            className="font-mono text-xs"
            style={{ color: "var(--srshti-pearl)" }}
          >
            {fmtTime(current)} / {fmtTime(duration)}
          </span>
        </div>
      </div>

      {/* Metadata */}
      <div
        className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-5 py-3 border-t text-[11px] font-mono"
        style={{
          borderColor: "var(--srshti-steel)",
          color: "var(--srshti-ash)",
        }}
      >
        <Meta label="Engine" value={result.engineUsed} />
        <Meta label="Duration" value={fmtTime(result.durationSeconds)} />
        <Meta
          label="Gen time"
          value={`${result.generationTime.toFixed(1)}s`}
        />
        <Meta label="Size" value={fmtBytes(result.bytes)} />
      </div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="uppercase tracking-widest opacity-60">{label}</div>
      <div className="mt-0.5" style={{ color: "var(--srshti-pearl)" }}>
        {value}
      </div>
    </div>
  );
}
