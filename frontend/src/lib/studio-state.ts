"use client";

/**
 * studio-state.ts
 * ────────────────
 * Single source of truth for the News Srshti Studio shell.
 *
 * Tracks:
 *   - which scene is active (Compose / Voice / Air)
 *   - whether the Settings drawer is open
 *   - which drawer tab is selected
 *
 * Wired to URL search params by `app/page.tsx` so any state is shareable
 * (e.g. /?scene=voice&panel=engines).
 */

import { create } from "zustand";

export type Scene = "compose" | "voice" | "air";
export type Panel = "voices" | "engines" | "history";

/** Scene order — used for "have they reached this scene yet" comparisons. */
const SCENE_ORDER: Scene[] = ["compose", "voice", "air"];

function sceneIndex(s: Scene): number {
  return SCENE_ORDER.indexOf(s);
}

interface StudioState {
  scene: Scene;
  /** Furthest scene the user has reached so far. Lets them navigate back and forth freely. */
  maxReached: Scene;
  panel: Panel | null;
  drawerOpen: boolean;

  setScene: (s: Scene) => void;
  resetSceneProgress: () => void;
  openPanel: (p: Panel) => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
}

export const useStudio = create<StudioState>((set) => ({
  scene: "compose",
  maxReached: "compose",
  panel: null,
  drawerOpen: false,

  setScene: (s) =>
    set((state) => ({
      scene: s,
      maxReached:
        sceneIndex(s) > sceneIndex(state.maxReached) ? s : state.maxReached,
    })),

  /** Called by "Start a new story" — restart the progress rail too. */
  resetSceneProgress: () => set({ scene: "compose", maxReached: "compose" }),

  openPanel: (p) => set({ panel: p, drawerOpen: true }),

  closeDrawer: () => set({ drawerOpen: false }),

  toggleDrawer: () =>
    set((state) => ({
      drawerOpen: !state.drawerOpen,
      // First open lands on Voices if nothing was selected yet
      panel: state.panel ?? "voices",
    })),
}));

/** Helper for components: can the user click this scene? */
export function isSceneReachable(target: Scene, maxReached: Scene): boolean {
  return sceneIndex(target) <= sceneIndex(maxReached);
}
