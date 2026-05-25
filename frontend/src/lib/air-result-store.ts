"use client";

/**
 * air-result-store.ts
 * In-memory holder for the most recently generated audio. SceneVoice writes
 * here when generation succeeds; SceneAir reads. If the user reloads, the
 * blob URL is gone — Scene Air bounces back to Voice in that case.
 */

import { create } from "zustand";
import type { GenerationResult } from "@/types/news-srshti";

interface AirResultState {
  result: GenerationResult | null;
  setResult: (r: GenerationResult | null) => void;
}

export const useAirResult = create<AirResultState>((set) => ({
  result: null,
  setResult: (r) => set({ result: r }),
}));
