"use client";

/**
 * voice-library/store.ts
 * ──────────────────────
 * User-managed library of named voices. Each saved voice has a custom
 * display name, language, gender, and an associated reference WAV blob
 * stored in IndexedDB.
 *
 * Persistence:
 *   - Metadata (everything except the blob) lives in localStorage as JSON
 *   - The blob lives in IndexedDB (see ./db.ts), keyed by voice id
 *
 * When the user picks a voice in Scene Voice for generation, we:
 *   1. Fetch the blob from IndexedDB
 *   2. POST it to the backend's matching profile slot (anchor_<gender>_<lang>)
 *      via /clone-voice
 *   3. Call /generate with that profile_id
 * The backend treats the just-uploaded reference as the voice to clone.
 */

import { create } from "zustand";
import type { VoiceGender, VoiceLanguage } from "@/types/news-srshti";
import { deleteRef, putRef } from "./db";

const STORAGE_KEY = "news-srshti:voice-library:v1";

/** Library language — Hinglish is folded into Hindi by the UI. */
export type LibraryLanguage = "en" | "hi";

export interface SavedVoice {
  id: string;
  displayName: string;
  language: LibraryLanguage;
  gender: VoiceGender;
  /** Original filename of the reference recording (informational). */
  referenceFileName: string;
  /** Mime type of the reference (e.g. "audio/wav", "audio/webm"). */
  referenceMimeType: string;
  /** Bytes of the reference WAV (informational). */
  referenceSizeBytes: number;
  /** Duration of the reference in seconds, if measurable. */
  referenceDurationSeconds: number | null;
  createdAt: string;       // ISO
  lastUsedAt: string | null;
  useCount: number;
}

export interface NewVoiceInput {
  displayName: string;
  language: LibraryLanguage;
  gender: VoiceGender;
  file: File | Blob;
  fileName: string;
  durationSeconds: number | null;
}

interface VoiceLibraryState {
  voices: SavedVoice[];
  hydrated: boolean;

  hydrate: () => void;
  addVoice: (input: NewVoiceInput) => Promise<SavedVoice>;
  renameVoice: (id: string, displayName: string) => void;
  deleteVoice: (id: string) => Promise<void>;
  markUsed: (id: string) => void;
  getVoice: (id: string) => SavedVoice | undefined;
  voicesFor: (language: LibraryLanguage) => SavedVoice[];
}

function persist(voices: SavedVoice[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(voices));
  } catch {
    /* quota, private mode, etc. — fail silently */
  }
}

function load(): SavedVoice[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedVoice[]) : [];
  } catch {
    return [];
  }
}

export const useVoiceLibrary = create<VoiceLibraryState>((set, get) => ({
  voices: [],
  hydrated: false,

  hydrate: () => {
    if (get().hydrated) return;
    set({ voices: load(), hydrated: true });
  },

  addVoice: async (input) => {
    const id = crypto.randomUUID();
    // Persist the blob to IndexedDB first
    await putRef({
      id,
      blob: input.file,
      mimeType: input.file instanceof File ? input.file.type || "audio/wav" : "audio/wav",
      name: input.fileName,
    });

    const entry: SavedVoice = {
      id,
      displayName: input.displayName.trim(),
      language: input.language,
      gender: input.gender,
      referenceFileName: input.fileName,
      referenceMimeType:
        input.file instanceof File
          ? input.file.type || "audio/wav"
          : "audio/wav",
      referenceSizeBytes: input.file.size,
      referenceDurationSeconds: input.durationSeconds,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      useCount: 0,
    };
    const next = [...get().voices, entry];
    persist(next);
    set({ voices: next });
    return entry;
  },

  renameVoice: (id, displayName) => {
    const cleaned = displayName.trim();
    if (!cleaned) return;
    const next = get().voices.map((v) =>
      v.id === id ? { ...v, displayName: cleaned } : v,
    );
    persist(next);
    set({ voices: next });
  },

  deleteVoice: async (id) => {
    try {
      await deleteRef(id);
    } catch {
      // ignore — proceed with metadata cleanup
    }
    const next = get().voices.filter((v) => v.id !== id);
    persist(next);
    set({ voices: next });
  },

  markUsed: (id) => {
    const next = get().voices.map((v) =>
      v.id === id
        ? {
            ...v,
            useCount: v.useCount + 1,
            lastUsedAt: new Date().toISOString(),
          }
        : v,
    );
    persist(next);
    set({ voices: next });
  },

  getVoice: (id) => get().voices.find((v) => v.id === id),

  voicesFor: (language) =>
    get().voices.filter((v) => v.language === language),
}));

/**
 * Map a (gender, language) library voice to the backend profile slot
 * we should upload the reference to before generating.
 */
export function backendProfileFor(
  gender: VoiceGender,
  language: LibraryLanguage,
): string {
  return `anchor_${gender}_${language}`;
}

/**
 * Map a UI language choice to the library language we filter on.
 * Hinglish UI choice → uses Hindi library voices (same anchors).
 */
export function libraryLanguageFor(uiLanguage: VoiceLanguage): LibraryLanguage {
  return uiLanguage === "hinglish" ? "hi" : uiLanguage;
}
