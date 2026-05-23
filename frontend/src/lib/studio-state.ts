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

interface StudioState {
  scene: Scene;
  panel: Panel | null;
  drawerOpen: boolean;

  setScene: (s: Scene) => void;
  openPanel: (p: Panel) => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
}

export const useStudio = create<StudioState>((set) => ({
  scene: "compose",
  panel: null,
  drawerOpen: false,

  setScene: (s) => set({ scene: s }),

  openPanel: (p) => set({ panel: p, drawerOpen: true }),

  closeDrawer: () => set({ drawerOpen: false }),

  toggleDrawer: () =>
    set((state) => ({
      drawerOpen: !state.drawerOpen,
      // First open lands on Voices if nothing was selected yet
      panel: state.panel ?? "voices",
    })),
}));
