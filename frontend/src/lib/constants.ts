/**
 * constants.ts
 *
 * Application-level string constants and configuration values.
 * These are safe to import in both server and client components.
 * Do not put secrets or API keys here — use process.env exclusively for those.
 */

export const APP_NAME = "VoiceForge Studio";
export const APP_TAGLINE = "From topic to broadcast voiceover — in one app.";

export const SUPPORTED_AUDIO_FORMATS = [
  "audio/mp3",
  "audio/mpeg",
  "audio/wav",
  "audio/webm",
  "audio/mp4",
  "audio/m4a",
] as const;

export const SUPPORTED_FILE_FORMATS = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
] as const;

export const SCRIPT_DURATIONS = [
  {
    label: "30 seconds",
    value: "30",
    wordCount: 75,
    minWords: 68,
    maxWords: 82,
    description: "A short sharp update",
  },
  {
    label: "60 seconds",
    value: "60",
    wordCount: 150,
    minWords: 140,
    maxWords: 162,
    description: "Standard news bulletin item",
  },
  {
    label: "90 seconds",
    value: "90",
    wordCount: 225,
    minWords: 210,
    maxWords: 240,
    description: "Full news report",
  },
  {
    label: "2 minutes",
    value: "120",
    wordCount: 300,
    minWords: 280,
    maxWords: 320,
    description: "In-depth report",
  },
  {
    label: "3 minutes",
    value: "180",
    wordCount: 450,
    minWords: 420,
    maxWords: 480,
    description: "Extended feature report",
  },
] as const;

/** Single source of word targets — imported by script-generator.ts for enforcement. */
export const DURATION_WORD_TARGETS: Record<
  string,
  { target: number; min: number; max: number }
> = {
  "30":  { target: 75,  min: 68,  max: 82  },
  "60":  { target: 150, min: 140, max: 162 },
  "90":  { target: 225, min: 210, max: 240 },
  "120": { target: 300, min: 280, max: 320 },
  "180": { target: 450, min: 420, max: 480 },
};

/**
 * Words-per-minute calibration per broadcast language.
 * English broadcast pace: 150 WPM (BBC/CNN standard).
 * Hindi broadcast pace: 125 WPM (NDTV/Aaj Tak standard — Devanagari is denser).
 * Bilingual uses the slower pace to give both languages room to breathe.
 */
export const LANGUAGE_WPM: Record<string, number> = {
  english: 150,
  hindi: 100,   // Real Hindi broadcast pace (NDTV/Aaj Tak: ~95–105 WPM)
  hinglish: 120,
};

/**
 * Returns language-calibrated word targets for a given duration and language.
 * Use this instead of DURATION_WORD_TARGETS whenever language is known.
 */
export function getLanguageWordTargets(
  durationSeconds: number,
  language: string
): { target: number; min: number; max: number; wpm: number } {
  const wpm = LANGUAGE_WPM[language] ?? 150;
  const target = Math.round((durationSeconds / 60) * wpm);
  // ±8% tolerance band, rounded to whole words
  const min = Math.round(target * 0.92);
  const max = Math.round(target * 1.08);
  return { target, min, max, wpm };
}

export const AUDIENCE_SCOPE = [
  { label: "National (India)",  value: "national"      },
  { label: "International",     value: "international" },
] as const;

export type AudienceScope = "national" | "international";

export const NEWS_CATEGORIES = [
  "Breaking News",
  "Politics",
  "Crime & Justice",
  "Business & Economy",
  "International",
  "Technology",
  "Health",
  "Environment",
  "Sports",
  "Entertainment",
  "Human Interest",
  "Investigative",
] as const;

export const SCRIPT_TONES = [
  "Urgent / Breaking",
  "Neutral / Informational",
  "Investigative",
  "Human Interest / Soft",
  "Analytical",
] as const;

// ─── Clip configuration defaults ──────────────────────────────────────────

export const CLIP_TYPES = [
  {
    value: "broll" as const,
    label: "B-Roll",
    description: "Supplementary footage played while the anchor continues narrating",
    defaultDuration: 8,
    minDuration: 3,
    maxDuration: 30,
  },
  {
    value: "sot" as const,
    label: "SOT (Sound-On-Tape)",
    description: "A source speaks on camera — their audio replaces the anchor",
    defaultDuration: 12,
    minDuration: 5,
    maxDuration: 45,
  },
  {
    value: "package" as const,
    label: "Package",
    description: "A pre-produced report from a correspondent or field team",
    defaultDuration: 20,
    minDuration: 10,
    maxDuration: 120,
  },
] as const;

/** Maximum number of clips a journalist can add to a single script. */
export const MAX_CLIPS_PER_SCRIPT = 8;

export const ANCHOR_FORMATS = [
  "Single Anchor",
  "Anchor + Field Reporter Toss",
  "Voiceover Only",
  "Anchor + SOT Heavy",
] as const;
