/**
 * timeline-engine.ts
 *
 * Pure TypeScript deterministic timeline calculator.
 * No AI calls. No network requests. No side effects.
 *
 * Takes a script (with word count and language) and an array of ClipConfigs,
 * then computes a precise broadcast timeline with timestamps.
 *
 * CRITICAL RULE: Clips are ADDITIVE. The script always gets its full word
 * budget regardless of how many clips are added. Clip durations stack on top
 * of the script reading time — they never reduce it.
 *
 * The anchor narrates continuously through B-Roll segments (anchor-narration),
 * but pauses during SOT and Package segments (those have their own audio).
 */

import type {
  ClipConfig,
  Timeline,
  TimelineSegment,
  GeneratedScript,
} from "@/types";
import { LANGUAGE_WPM } from "@/lib/constants";

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Counts words in a string. Matches the authoritative countWords() in
 * script-generator.ts — collapses whitespace, splits, filters empties.
 */
function countWords(text: string): number {
  return text
    .replace(/\n+/g, " ")
    .split(/\s+/)
    .filter((w) => w.trim().length > 0).length;
}

/**
 * Splits script fullText into paragraphs (double-newline separated).
 * Returns array of { text, wordCount } for each paragraph.
 */
function splitIntoParagraphs(
  fullText: string
): Array<{ text: string; wordCount: number }> {
  return fullText
    .split("\n\n")
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .map((text) => ({ text, wordCount: countWords(text) }));
}

/** Generate a short unique ID for timeline segments. */
function segmentId(): string {
  return `seg_${crypto.randomUUID().slice(0, 8)}`;
}

// ─── Public utilities ───────────────────────────────────────────────────────

/**
 * Splits script fullText into paragraphs and returns them with their indices.
 * Used by the draggable timeline UI to render paragraph content and drop zones.
 */
export function splitScriptAtPositions(
  fullText: string
): Array<{ index: number; text: string; wordCount: number }> {
  return splitIntoParagraphs(fullText).map((para, index) => ({
    index,
    ...para,
  }));
}

// ─── Main calculation ───────────────────────────────────────────────────────

/**
 * Computes the broadcast timeline from a generated script and optional clips.
 *
 * Algorithm:
 * 1. Split the script into paragraphs.
 * 2. Resolve each clip's paragraph position (clipPositions[i] overrides
 *    clips[i].insertAfterParagraph when provided — used by the drag UI).
 * 3. Walk through paragraphs, inserting anchor-reading segments.
 * 4. After each paragraph, insert any clips assigned to that position.
 * 5. B-Roll: anchor CONTINUES narrating (anchor-narration segment).
 * 6. SOT and Package: anchor PAUSES — clip has its own audio.
 * 7. Accumulate timestamps as we go.
 *
 * @param script        - The generated script (must have fullText and language).
 * @param clips         - Array of clip configurations, or empty array.
 * @param clipPositions - Optional per-clip paragraph-position overrides.
 *                        clipPositions[i] overrides clips[i].insertAfterParagraph.
 *                        Used by the draggable timeline UI without mutating clips.
 * @returns Complete Timeline with all segments and timing data.
 */
export function calculateTimeline(
  script: GeneratedScript,
  clips: ClipConfig[] = [],
  clipPositions?: number[]
): Timeline {
  const wpm = LANGUAGE_WPM[script.language] ?? 150;
  const paragraphs = splitIntoParagraphs(script.fullText);

  if (paragraphs.length === 0) {
    return {
      segments: [],
      totalDurationSeconds: 0,
      scriptReadingDurationSeconds: 0,
      clipsDurationSeconds: 0,
      computedAt: new Date().toISOString(),
    };
  }

  const maxParagraph = paragraphs.length - 1;

  // Resolve each clip's effective paragraph position.
  // Priority: drag override → explicit insertAfterParagraph → even distribution.
  //
  // The "even distribution" default spreads clips evenly across the script so
  // they appear interleaved with narration paragraphs (not bunched at the end).
  // Example — 3 clips, 9 paragraphs (maxParagraph = 8):
  //   clip 0 → after para 0  (right after intro)
  //   clip 1 → after para 2
  //   clip 2 → after para 5
  const resolvedPositions = clips.map((clip, i) =>
    Math.min(
      clipPositions?.[i] ??
        clip.insertAfterParagraph ??
        Math.floor((i / Math.max(clips.length, 1)) * maxParagraph),
      maxParagraph
    )
  );

  // Sort clip indices by resolved position so clips appear in timeline order.
  const clipOrder = clips
    .map((_, i) => i)
    .sort((a, b) => resolvedPositions[a] - resolvedPositions[b]);

  // Build map: paragraphIndex → ordered ClipConfigs
  const clipsByPosition = new Map<number, ClipConfig[]>();
  for (const idx of clipOrder) {
    const pos = resolvedPositions[idx];
    const existing = clipsByPosition.get(pos) ?? [];
    existing.push(clips[idx]);
    clipsByPosition.set(pos, existing);
  }

  const segments: TimelineSegment[] = [];
  let currentTime = 0;
  let totalScriptReading = 0;
  let totalClipsDuration = 0;

  for (let i = 0; i < paragraphs.length; i++) {
    const para = paragraphs[i];
    const readingDuration = (para.wordCount / wpm) * 60;

    // Anchor reading segment for this paragraph.
    const anchorSegment: TimelineSegment = {
      id: segmentId(),
      type: i === 0 ? "anchor-oncamera" : "anchor-narration",
      label: i === 0 ? "Anchor — On Camera" : `Anchor — Narration (P${i + 1})`,
      startTime: Math.round(currentTime * 100) / 100,
      endTime: Math.round((currentTime + readingDuration) * 100) / 100,
      durationSeconds: Math.round(readingDuration * 100) / 100,
      scriptText: para.text,
    };

    segments.push(anchorSegment);
    currentTime += readingDuration;
    totalScriptReading += readingDuration;

    // Insert clips positioned after this paragraph.
    const clipsHere = clipsByPosition.get(i);
    if (clipsHere) {
      for (const clip of clipsHere) {
        const clipSegment: TimelineSegment = {
          id: segmentId(),
          type: clip.type,
          label: clip.label || clipTypeLabel(clip.type),
          startTime: Math.round(currentTime * 100) / 100,
          endTime: Math.round((currentTime + clip.durationSeconds) * 100) / 100,
          durationSeconds: clip.durationSeconds,
          clipId: clip.id,
        };

        segments.push(clipSegment);
        currentTime += clip.durationSeconds;
        totalClipsDuration += clip.durationSeconds;
      }
    }
  }

  return {
    segments,
    totalDurationSeconds: Math.round(currentTime * 100) / 100,
    scriptReadingDurationSeconds: Math.round(totalScriptReading * 100) / 100,
    clipsDurationSeconds: Math.round(totalClipsDuration * 100) / 100,
    computedAt: new Date().toISOString(),
  };
}

/** Default display label for a clip type. */
function clipTypeLabel(type: ClipConfig["type"]): string {
  switch (type) {
    case "broll":
      return "B-Roll";
    case "sot":
      return "SOT";
    case "package":
      return "Package";
    default:
      return "Clip";
  }
}

/**
 * Convenience: recalculates the timeline on an existing GeneratedScript.
 * Returns a new GeneratedScript with updated clips and timeline fields.
 * Does NOT mutate the input.
 */
export function applyClipsToScript(
  script: GeneratedScript,
  clips: ClipConfig[]
): GeneratedScript {
  const timeline = calculateTimeline(script, clips);
  return {
    ...script,
    clips,
    timeline,
  };
}
