"use client";

/**
 * language-detect.ts
 * ──────────────────
 * Best-effort classification of a broadcast script into one of three buckets:
 *   - "hi"        — Hindi (Devanagari script: हिन्दी)
 *   - "hinglish"  — Hindi grammar/vocabulary written in Latin letters
 *                   (the way Indians chat: "Aaj market acha tha bhai")
 *   - "en"        — English
 *
 * Used by SceneVoice to auto-pick the broadcast language so the user
 * doesn't have to confirm what's already obvious from their script.
 *
 * Heuristics, in order:
 *   1. If the text contains a meaningful fraction of Devanagari characters
 *      (Unicode block U+0900–U+097F), it's Hindi.
 *   2. Otherwise, scan for high-frequency Hinglish particles (hai/ka/ki/ko/
 *      mein/aur/nahi/karta/karega/…). Three or more distinct hits → Hinglish.
 *   3. Otherwise → English.
 *
 * This is intentionally simple. It catches the dominant patterns without
 * shipping a 200 KB language-detection library. Edge cases (single-word
 * inputs, very short scripts) default to English — which is safe because
 * the Voice scene exposes a one-click override.
 */

export type DetectedLanguage = "en" | "hi" | "hinglish";

/**
 * Common Hinglish particles — these are Hindi function words that almost
 * never appear in pure English text. Three or more distinct hits in a
 * script of reasonable length is a strong signal.
 *
 * Word boundaries (\b) prevent false positives like "main" (English) vs
 * "mein" (Hinglish). Case-insensitive.
 */
const HINGLISH_PARTICLES: RegExp[] = [
  // Auxiliaries / copulas
  /\b(hai|hain|tha|thi|the|ho|hota|hoti|hote|hua|huyi|hue|hoga|hogi|honge)\b/i,
  // Postpositions / connectors (the Hindi grammar backbone)
  /\b(ka|ki|ke|ko|se|mein|men|par|aur|ya|toh|bhi|ne|wala|wali|wale)\b/i,
  // Question words
  /\b(kya|kyun|kyon|kab|kahan|kahaan|kaise|kaisa|kaisi|kaun|kis|jab|jo|jis)\b/i,
  // Pronouns
  /\b(hum|tum|aap|woh|yeh|ye|wo|inka|unka|hamara|tumhara|aapka|mera|tera)\b/i,
  // Common verbs
  /\b(karna|karenge|karega|karegi|karta|karti|karte|karke|gaya|gayi|gaye)\b/i,
  /\b(rahna|rahega|rahegi|raha|rahi|rahe|aana|aayega|aayegi|jaana|jaayega)\b/i,
  // Negation / affirmation
  /\b(nahi|nahin|nahin|haan|han|haanji)\b/i,
  // Common adjectives / quantifiers
  /\b(bohot|bahut|bhaut|zyada|kam|achha|accha|theek|thik|sahi)\b/i,
  // Greetings / interjections
  /\b(namaste|namaskar|dhanyavad|shukriya|bhai|behen|didi|bhaiya)\b/i,
];

/** Threshold above which we classify text as Hinglish. */
const HINGLISH_HIT_THRESHOLD = 3;

/** Threshold (fraction of letters that are Devanagari) above which we say Hindi. */
const DEVANAGARI_THRESHOLD = 0.2;

export function detectScriptLanguage(text: string): DetectedLanguage {
  if (!text || text.trim().length === 0) return "en";

  // ── Hindi: significant Devanagari presence ────────────────────────────
  const devanagariMatches = text.match(/[ऀ-ॿ]/g);
  const devanagariCount = devanagariMatches?.length ?? 0;
  const letterMatches = text.match(/\p{L}/gu);
  const totalLetters = letterMatches?.length ?? 0;

  if (
    totalLetters > 0 &&
    devanagariCount / totalLetters > DEVANAGARI_THRESHOLD
  ) {
    return "hi";
  }

  // ── Hinglish: count distinct particle patterns that match ─────────────
  // We count DISTINCT patterns (not total hits) to avoid one stuffed
  // sentence dominating the signal.
  let distinctHits = 0;
  for (const pattern of HINGLISH_PARTICLES) {
    if (pattern.test(text)) distinctHits += 1;
    if (distinctHits >= HINGLISH_HIT_THRESHOLD) return "hinglish";
  }

  // ── Default: English ──────────────────────────────────────────────────
  return "en";
}

/**
 * Pretty-print a detected language for UI surfaces.
 */
export function languageLabel(lang: DetectedLanguage): string {
  if (lang === "hi") return "Hindi";
  if (lang === "hinglish") return "Hinglish";
  return "English";
}

/**
 * Validate that a value is a known language code; otherwise return null.
 * Useful when reading values from localStorage/URL that may be malformed.
 */
export function parseLanguage(value: unknown): DetectedLanguage | null {
  if (value === "en" || value === "hi" || value === "hinglish") return value;
  return null;
}
