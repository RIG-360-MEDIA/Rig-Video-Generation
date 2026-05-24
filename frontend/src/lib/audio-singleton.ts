"use client";

/**
 * audio-singleton.ts
 * ──────────────────
 * A single shared HTMLAudioElement for the whole app.
 *
 * Whenever ANY component plays audio (voice preview, history replay, audio
 * stage), it goes through this singleton. Playing a new clip automatically
 * stops the previous one — guaranteed no overlap, ever.
 *
 * Components subscribe via `useAudioSingleton(id)` to get a reactive
 * { playing, toggle } pair for a specific clip id. This means buttons
 * across the app automatically reflect playback state without prop drilling.
 */

import { useEffect, useState } from "react";

/* ── Module-level shared state ───────────────────────────────────────── */

let audio: HTMLAudioElement | null = null;
let currentId: string | null = null;
let currentSrc: string | null = null;
let isPlaying = false;

type Listener = () => void;
const listeners = new Set<Listener>();

function notify() {
  for (const l of listeners) l();
}

function ensureAudio(): HTMLAudioElement {
  if (audio) return audio;
  if (typeof window === "undefined") {
    // SSR fallback — should never actually be hit at runtime
    throw new Error("Audio singleton accessed during SSR");
  }
  audio = new Audio();
  audio.preload = "auto";
  audio.addEventListener("play", () => {
    isPlaying = true;
    notify();
  });
  audio.addEventListener("pause", () => {
    isPlaying = false;
    notify();
  });
  audio.addEventListener("ended", () => {
    isPlaying = false;
    currentId = null;
    notify();
  });
  audio.addEventListener("error", () => {
    isPlaying = false;
    currentId = null;
    notify();
  });

  // Whenever ANY other <audio> on the page starts playing (e.g. HistoryItem
  // native controls, AudioStage), stop our singleton — keeps the "one at
  // a time" guarantee end-to-end.
  document.addEventListener(
    "play",
    (e) => {
      const target = e.target as HTMLAudioElement | null;
      if (!target || target === audio) return;
      if (target.tagName === "AUDIO" && isPlaying) {
        audio!.pause();
      }
    },
    true, // capture phase — catch native <audio> events
  );

  return audio;
}

/**
 * Play `src` and identify it by `id`. If another clip is already playing,
 * it is stopped first. If the same `id` is already playing, it pauses
 * (toggle behaviour).
 */
/**
 * Pause every native <audio> element currently playing on the page,
 * EXCEPT our singleton's own element. Called whenever the singleton
 * begins a new clip to guarantee no overlap with HistoryItem players,
 * AudioStage, etc.
 */
function pauseAllOtherAudio(): void {
  if (typeof document === "undefined") return;
  const all = document.querySelectorAll("audio");
  for (const el of Array.from(all)) {
    if (el !== audio && !el.paused) {
      try {
        el.pause();
      } catch {
        /* ignore */
      }
    }
  }
}

export function play(id: string, src: string): void {
  if (typeof window === "undefined") return;
  const a = ensureAudio();

  // Same clip already playing → pause
  if (currentId === id && isPlaying) {
    a.pause();
    return;
  }

  // Silence any non-singleton <audio> elements first
  pauseAllOtherAudio();

  // Switching clips
  if (currentSrc !== src) {
    a.src = src;
    currentSrc = src;
  }
  currentId = id;
  a.currentTime = 0;
  a.play().catch(() => {
    // Autoplay blocked or media error — reset
    isPlaying = false;
    currentId = null;
    notify();
  });
}

export function pause(): void {
  if (audio && isPlaying) audio.pause();
}

export function stop(): void {
  if (!audio) return;
  audio.pause();
  audio.currentTime = 0;
  currentId = null;
  notify();
}

/**
 * Subscribe a component to playback state for a specific `id`.
 * Returns `{ playing, toggle }` where `toggle()` plays/pauses this clip.
 */
export function useAudioSingleton(id: string, src: string) {
  const [, setTick] = useState(0);

  useEffect(() => {
    const listener: Listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  // If component unmounts while it's the one playing, stop the audio.
  // (Optional safety net — avoids music continuing after navigating away.)
  useEffect(() => {
    return () => {
      if (currentId === id && isPlaying) {
        // Don't auto-stop; the user might be navigating quickly. Let it
        // finish naturally. Commented out, but kept here as a deliberate
        // design note.
      }
    };
  }, [id]);

  const isThisPlaying = currentId === id && isPlaying;

  return {
    playing: isThisPlaying,
    toggle: () => play(id, src),
  };
}

/** True if anything is playing (used by AudioStage to mute its own preview while history plays). */
export function isAnyPlaying(): boolean {
  return isPlaying;
}
