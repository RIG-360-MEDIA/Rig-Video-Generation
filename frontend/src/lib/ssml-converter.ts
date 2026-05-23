/**
 * ssml-converter.ts
 *
 * Pure utility — no AI calls, no network requests, no side effects.
 * Converts broadcast script text to SSML (Speech Synthesis Markup Language).
 *
 * Used by newsforge.service.ts to package scripts for the Speech Generation
 * module. The output is compatible with:
 *   - Google Cloud Text-to-Speech
 *   - Amazon Polly
 *   - ElevenLabs (SSML subset)
 *   - Azure Cognitive Services Speech
 */

import type { TimelineSegment } from "@/types";
import { LANGUAGE_WPM } from "@/lib/constants";

// ─── BCP-47 language codes ──────────────────────────────────────────────────

/**
 * Maps NewsForge language keys to BCP-47 codes used by TTS engines.
 * @public — referenced by integration.types.ts
 */
export const LANGUAGE_CODE: Record<string, string> = {
  english: "en-US",
  hindi: "hi-IN",
  hinglish: "hi-Latn-IN",
};

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Escape characters that are invalid inside XML/SSML text nodes. */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Common broadcast news abbreviations that should NOT receive TTS emphasis
 * even though they are written in ALLCAPS. These are neutral identifiers,
 * not emphatic stress words.
 */
const ABBREVIATION_EXCLUSIONS = new Set([
  // Networks / channels
  "BBC", "CNN", "NBC", "CBS", "ABC", "PBS", "NPR", "NDTV", "ANI", "PTI",
  // Indian institutions
  "BJP", "INC", "AAP", "NDA", "UPA", "RSS", "CBI", "CID", "IPS", "IAS",
  "RBI", "SEBI", "NHRC", "NCW", "NCPC", "SDM", "DCP", "ADM", "SHO",
  "NIA", "RAW", "BSF", "CRPF", "CISF", "SSB",
  // Broadcast / production terms
  "SOT", "NOC", "FIR", "PIL", "SIT", "WFI", "IOC",
  // Global institutions
  "UN", "WHO", "IMF", "WTO", "NATO", "EU", "US", "UK",
  // Units & identifiers (appear ALLCAPS in scripts)
  "PM", "CM", "MP", "MLA", "MLC", "CEO", "CFO", "CTO", "MD", "VP",
]);

/**
 * Converts a single paragraph of broadcast prose to inner SSML content.
 * Does NOT wrap in <speak> — that happens in the outer function.
 *
 * Processing order is deliberate — do not reorder steps:
 *   1. Strip production instructions (SUPER, OUTCUE) — not spoken by anchor
 *   2. Em dash → pause (before ellipsis, to avoid interaction with "—...")
 *   3. Ellipsis → pause, consuming any trailing ! or ? to prevent double-break
 *   4. ALLCAPS emphasis (after breaks inserted, skips known abbreviations)
 *   5. Sentence-ending punctuation → pause (after ellipsis consumed)
 *   6. Escape text-node XML special chars
 */
function paragraphToSSML(paragraph: string): string {
  // Step 1: strip inline production instructions — these are written for
  // the director/editor and must not be spoken by the TTS engine.
  //   (SUPER: Full Name | Title/Role)
  //   OUTCUE: last few words
  let result = paragraph
    .replace(/\(SUPER:[^)]*\)/gi, "")   // strip (SUPER: ...) inline cues
    .replace(/^OUTCUE:.*$/gim, "")       // strip OUTCUE: lines
    .replace(/\s{2,}/g, " ")            // collapse whitespace left behind
    .trim();

  // Step 2: replace em-dash first (avoid double-processing with ellipsis)
  result = result.replace(/—/g, `<break time="400ms"/> `);

  // Step 3: replace ellipsis (both unicode and ASCII variants).
  // Consume any immediately trailing ! or ? to prevent double-break in
  // constructions like "...!" or "...?" — the ellipsis pause is sufficient.
  result = result.replace(/(?:…|\.\.\.)([!?])?/g, `<break time="700ms"/> `);

  // Step 4: wrap intentional ALLCAPS emphasis words.
  // Skips known news abbreviations (BBC, NOC, FIR, etc.) that are written
  // in ALLCAPS as identifiers, not as prosodic stress markers.
  result = result.replace(/\b([A-Z]{2,})\b/g, (match) => {
    if (ABBREVIATION_EXCLUSIONS.has(match)) return match;
    return `<emphasis level="strong">${escapeXml(match)}</emphasis>`;
  });

  // Step 5: add sentence-break after sentence-ending punctuation.
  // Runs after ellipsis replacement so no dots from "..." remain to match.
  result = result.replace(/([.!?])\s+/g, `$1<break time="300ms"/> `);

  // Step 6: escape any remaining unescaped XML special chars in text nodes
  // (tags inserted above are left intact).
  result = escapeTagTextNodes(result);

  return result;
}

/**
 * Escape XML special characters in text nodes only — leave tag markup intact.
 * Simple approach: split on < and >, escape text portions, reassemble.
 */
function escapeTagTextNodes(ssml: string): string {
  const parts = ssml.split(/(<[^>]*>)/);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part; // It's a tag — leave as-is
      // It's a text node — escape ampersands that aren't already entities
      return part.replace(/&(?!(?:amp|lt|gt|quot|apos);)/g, "&amp;");
    })
    .join("");
}

// ─── WPM → prosody rate ─────────────────────────────────────────────────────

/**
 * Converts a words-per-minute value to an SSML prosody rate string.
 *
 * Rationale: TTS engines default to ~150 WPM for English. Hindi broadcast
 * pace is ~100 WPM and Hinglish is ~120 WPM. We apply a gentle downward
 * adjustment so the anchor's delivery matches the intended timing without
 * making the voice sound unnaturally slow.
 *
 * Mapping:
 *   ≥ 140 WPM  → "medium"   (English, 150 WPM — engine default is correct)
 *   115–139    → "90%"      (Hinglish, 120 WPM — slightly slower)
 *   < 115      → "85%"      (Hindi, 100 WPM — noticeably slower delivery)
 */
function wpmToRate(wpm: number): string {
  if (wpm >= 140) return "medium";
  if (wpm >= 115) return "90%";
  return "85%";
}

// ─── Main SSML conversion ───────────────────────────────────────────────────

/**
 * Converts a broadcast script text string to full SSML.
 *
 * @param text      - The broadcast script (plain text, may contain paragraphs).
 * @param language  - NewsForge language key: "english" | "hindi" | "hinglish".
 * @param wpm       - Optional WPM override (defaults to LANGUAGE_WPM[language]).
 * @returns         Full SSML string ready for TTS engine input.
 *
 * @example
 * convertToSSML(
 *   "Three workers are dead tonight... killed inside a factory — that should
 *    never have been allowed.",
 *   "english"
 * )
 * // → <speak><prosody rate="medium" pitch="low">Three workers are dead
 * //    tonight...<break time="700ms"/>  <break time="400ms"/> ...</prosody></speak>
 */
export function convertToSSML(text: string, language: string, wpm?: number): string {
  const resolvedWpm = wpm ?? LANGUAGE_WPM[language] ?? 150;
  const rate = wpmToRate(resolvedWpm);

  const paragraphs = text
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const innerParts = paragraphs.map((para) => paragraphToSSML(para));
  const innerContent = innerParts.join(`<break time="800ms"/> `);

  // Language-specific SSML wrapping.
  //
  // FIX: xml:lang must live on a <lang> element, NOT on <prosody>.
  // Placing xml:lang on <prosody> is non-standard — Google TTS, Azure, and
  // Polly ignore or reject it there. <lang> is the correct W3C SSML carrier.
  if (language === "hindi") {
    return [
      `<speak>`,
      `  <lang xml:lang="hi-IN">`,
      `    <prosody rate="${rate}">`,
      `      ${innerContent}`,
      `    </prosody>`,
      `  </lang>`,
      `</speak>`,
    ].join("\n");
  }

  if (language === "hinglish") {
    // FIX: was <prosody xml:lang="hi-Latn"> — xml:lang moved to <lang> wrapper.
    // Also corrected hi-Latn → hi-Latn-IN (full BCP-47 with region subtag).
    return [
      `<speak>`,
      `  <lang xml:lang="hi-Latn-IN">`,
      `    <prosody rate="${rate}">`,
      `      ${innerContent}`,
      `    </prosody>`,
      `  </lang>`,
      `</speak>`,
    ].join("\n");
  }

  // English (default)
  return [
    `<speak>`,
    `  <prosody rate="${rate}" pitch="low">`,
    `    ${innerContent}`,
    `  </prosody>`,
    `</speak>`,
  ].join("\n");
}

// ─── Segment-level SSML ─────────────────────────────────────────────────────

/**
 * Converts an array of timeline segments to per-segment SSML.
 *
 * Anchor segments (anchor-oncamera, anchor-narration) get full SSML from
 * their scriptText. Non-anchor segments (broll, sot, package) return empty
 * SSML — they play their own pre-produced audio.
 *
 * @param segments  - Timeline segments from a GeneratedScript.
 * @param language  - NewsForge language key.
 * @returns         Array of { segmentId, ssml } pairs in segment order.
 */
export function convertSegmentsToSSML(
  segments: TimelineSegment[],
  language: string
): Array<{ segmentId: string; ssml: string }> {
  return segments.map((seg) => {
    const isAnchor =
      seg.type === "anchor-oncamera" || seg.type === "anchor-narration";

    if (isAnchor && seg.scriptText && seg.scriptText.trim().length > 0) {
      return {
        segmentId: seg.id,
        ssml: convertToSSML(seg.scriptText, language),
      };
    }

    return { segmentId: seg.id, ssml: "" };
  });
}
