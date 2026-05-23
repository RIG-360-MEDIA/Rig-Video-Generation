/**
 * newsforge.service.ts
 *
 * THE PUBLIC MODULE INTERFACE for NewsForge (Script Generation — Module 1).
 *
 * This is the single integration point for any external system that wants to
 * use NewsForge programmatically. Import this service — not individual service
 * files — to generate scripts, produce speech packages, or export documents.
 *
 * DESIGN CONSTRAINTS:
 *   - Zero Next.js dependencies (no "next/server", "next/headers", etc.)
 *   - Pure Node.js compatible TypeScript
 *   - Callable from any Node.js environment, not just Next.js
 *   - All HTTP-specific logic stays in src/app/api/
 *
 * USAGE:
 *   import { newsforgeService } from "@/services/newsforge.service"
 *   const output = await newsforgeService.generateScript(input)
 *   const speechInput = await newsforgeService.generateSpeechInput(input)
 */

import type {
  GeneratedScript,
  TextInput,
  ScriptPreferences,
  UserSubmission,
  QAAnswer,
  QAQuestion,
  ClipConfig,
  ScriptTone,
  NewsCategory,
  AnchorFormat,
  NewsForgeInput,
  NewsForgeScriptOutput,
  SpeechGenerationInput,
} from "@/types";
import { runPromptArchitect } from "./prompt-architect";
import { runScriptGenerator } from "./script-generator";
import { runQAEngine } from "./qa-engine";
import { applyClipsToScript } from "@/lib/timeline-engine";
import {
  convertToSSML,
  convertSegmentsToSSML,
  LANGUAGE_CODE,
} from "@/lib/ssml-converter";
import { LANGUAGE_WPM } from "@/lib/constants";
import { buildTxtContent, buildDocx, buildPdf } from "@/lib/export-builders";

// ─── Internal helpers ────────────────────────────────────────────────────────

/** Format seconds as "MM:SS". */
function formatTimeMMSS(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Count words in a string (same algorithm as timeline engine). */
function countWords(text: string): number {
  return text
    .replace(/\n+/g, " ")
    .split(/\s+/)
    .filter((w) => w.trim().length > 0).length;
}

/**
 * Convert a NewsForgeInput into the ClipConfig array used internally.
 * Returns both the configs (for the pipeline) and a lookup map
 * (clipConfigId → original NewsForgeInput clip metadata).
 */
function buildClipConfigs(input: NewsForgeInput): {
  clipConfigs: ClipConfig[];
  nfClipByConfigId: Map<string, { clipNumber: number; description: string }>;
} {
  const clipConfigs: ClipConfig[] = [];
  const nfClipByConfigId = new Map<string, { clipNumber: number; description: string }>();

  for (const c of input.clips ?? []) {
    const id = crypto.randomUUID();
    clipConfigs.push({
      id,
      type: c.type,
      label: c.description,
      durationSeconds: c.approximateDurationSeconds,
    });
    nfClipByConfigId.set(id, { clipNumber: c.clipNumber, description: c.description });
  }

  return { clipConfigs, nfClipByConfigId };
}

/**
 * Map a GeneratedScript (internal type) to NewsForgeScriptOutput (public type).
 */
function mapToScriptOutput(
  script: GeneratedScript,
  ssmlText: string,
  audienceScope: string,
  nfClipByConfigId: Map<string, { clipNumber: number; description: string }>
): NewsForgeScriptOutput {
  const languageCode = LANGUAGE_CODE[script.language] ?? "en-US";
  const hasTimeline =
    script.timeline != null && script.clips != null && script.clips.length > 0;

  let timeline: NewsForgeScriptOutput["timeline"] = undefined;

  if (hasTimeline && script.timeline) {
    let segmentNumber = 0;
    timeline = script.timeline.segments.map((seg) => {
      segmentNumber += 1;
      const isAnchor =
        seg.type === "anchor-oncamera" || seg.type === "anchor-narration";
      const nfClip = seg.clipId ? nfClipByConfigId.get(seg.clipId) : undefined;

      return {
        segmentId: seg.id,
        segmentNumber,
        type: seg.type,
        startTimeSeconds: seg.startTime,
        endTimeSeconds: seg.endTime,
        startTimeFormatted: formatTimeMMSS(seg.startTime),
        endTimeFormatted: formatTimeMMSS(seg.endTime),
        anchorText: seg.scriptText ?? null,
        wordCount: seg.scriptText ? countWords(seg.scriptText) : 0,
        isAnchorSpeaking: isAnchor,
        clipNumber: nfClip?.clipNumber,
        clipType: isAnchor ? undefined : seg.type,
        clipDescription: nfClip?.description,
      };
    });
  }

  return {
    scriptId: script.id,
    scriptText: script.fullText,
    ssmlText,
    languageCode,
    estimatedDurationSeconds: script.estimatedDuration,
    targetDurationSeconds: script.targetDuration,
    wordCount: script.wordCount,
    withinTolerance: script.ttsMetadata?.withinTolerance ?? true,
    hasTimeline,
    timeline,
    metadata: {
      category: script.category,
      tone: script.tone,
      anchorFormat: script.anchorFormat,
      language: script.language,
      audienceScope,
      generatedAt: script.generatedAt,
      modelUsed: script.modelUsed,
      version: "1.0",
    },
  };
}

// ─── NewsForgeService ────────────────────────────────────────────────────────

/**
 * Singleton service — the public integration interface for Module 1.
 *
 * External systems (Module 2: Speech Generation, Module 3: AI Human Model)
 * call this service directly or via the v1 HTTP endpoints that wrap it.
 */
export class NewsForgeService {
  private static _instance: NewsForgeService | null = null;

  private constructor() {}

  /** Returns the singleton instance (lazy-initialised). */
  static getInstance(): NewsForgeService {
    if (!NewsForgeService._instance) {
      NewsForgeService._instance = new NewsForgeService();
    }
    return NewsForgeService._instance;
  }

  // ── Core generation ───────────────────────────────────────────────────────

  /**
   * Generate a complete broadcast script from raw story input.
   *
   * @param input - NewsForgeInput with story text, preferences, and optional clips.
   * @returns     NewsForgeScriptOutput with script text, SSML, and timeline data.
   */
  async generateScript(input: NewsForgeInput): Promise<NewsForgeScriptOutput> {
    // Build internal input types
    const textInput: TextInput = {
      method: "text",
      content: input.rawText,
      language: input.language,
    };

    const preferences: ScriptPreferences = {
      duration: input.duration,
      tone: input.tone as ScriptTone,
      anchorFormat: input.anchorFormat as AnchorFormat,
      category: input.category as NewsCategory,
      audienceScope: input.audienceScope,
    };

    const qaAnswers: QAAnswer[] = (input.qaAnswers ?? []).map((qa) => ({
      questionId: qa.questionId,
      questionText: qa.questionText,
      answer: qa.answer,
      answeredAt: new Date().toISOString(),
    }));

    const { clipConfigs, nfClipByConfigId } = buildClipConfigs(input);

    // Build full UserSubmission for the pipeline
    const submission: UserSubmission = {
      id: crypto.randomUUID(),
      input: textInput,
      preferences,
      submittedAt: new Date().toISOString(),
      ...(clipConfigs.length > 0 ? { clips: clipConfigs } : {}),
    };

    // Layer 1 — Prompt Architect
    const masterPrompt = await runPromptArchitect(textInput, preferences, qaAnswers);

    // Layer 2 — Script Generator
    let script = await runScriptGenerator(masterPrompt, submission);

    // Apply clips and compute timeline (if clips provided)
    if (clipConfigs.length > 0) {
      script = applyClipsToScript(script, clipConfigs);
    }

    // Generate SSML from script text
    const ssmlText = convertToSSML(script.fullText, input.language);

    return mapToScriptOutput(script, ssmlText, input.audienceScope, nfClipByConfigId);
  }

  // ── Speech Generation integration ─────────────────────────────────────────

  /**
   * Generate a complete TTS-ready package for the Speech Generation module.
   *
   * This is THE handoff method from Module 1 (NewsForge) to Module 2 (Speech).
   * Returns everything the speech system needs in a single object:
   *   - Full SSML for the entire script
   *   - Per-segment SSML for granular audio control
   *   - BCP-47 language code for voice model selection
   *   - TTS calibration instructions
   *
   * @param input - Same NewsForgeInput as generateScript().
   * @returns     SpeechGenerationInput — the v1 contract for Module 2.
   */
  async generateSpeechInput(input: NewsForgeInput): Promise<SpeechGenerationInput> {
    const scriptOutput = await this.generateScript(input);
    const languageCode = LANGUAGE_CODE[input.language] ?? "en-US";
    const wpm = LANGUAGE_WPM[input.language] ?? 150;

    // Build per-segment speech data
    // If we have a timeline, each segment gets its own SSML.
    // Otherwise, single segment for the whole script.
    const speechSegments: SpeechGenerationInput["segments"] = [];

    if (scriptOutput.hasTimeline && scriptOutput.timeline) {
      for (const seg of scriptOutput.timeline) {
        if (seg.isAnchorSpeaking && seg.anchorText) {
          const segSsml = convertToSSML(seg.anchorText, input.language);
          speechSegments.push({
            segmentId: seg.segmentId,
            text: seg.anchorText,
            ssml: segSsml,
            startTimeSeconds: seg.startTimeSeconds,
            endTimeSeconds: seg.endTimeSeconds,
            isAnchorSpeaking: true,
            speakerStyle: "news",
          });
        } else {
          // Clip segment — no anchor audio
          speechSegments.push({
            segmentId: seg.segmentId,
            text: "",
            ssml: "",
            startTimeSeconds: seg.startTimeSeconds,
            endTimeSeconds: seg.endTimeSeconds,
            isAnchorSpeaking: false,
          });
        }
      }
    } else {
      // No timeline — entire script is one continuous anchor segment
      speechSegments.push({
        segmentId: `seg_full_${scriptOutput.scriptId}`,
        text: scriptOutput.scriptText,
        ssml: scriptOutput.ssmlText,
        startTimeSeconds: 0,
        endTimeSeconds: scriptOutput.estimatedDurationSeconds,
        isAnchorSpeaking: true,
        speakerStyle: "news",
      });
    }

    return {
      scriptId: scriptOutput.scriptId,
      scriptText: scriptOutput.scriptText,
      ssmlText: scriptOutput.ssmlText,
      languageCode,
      estimatedDurationSeconds: scriptOutput.estimatedDurationSeconds,
      targetDurationSeconds: scriptOutput.targetDurationSeconds,
      wordCount: scriptOutput.wordCount,
      segments: speechSegments,
      ttsInstructions: {
        language: input.language,
        languageCode,
        wordsPerMinute: wpm,
        style: "broadcast_news",
        pauseAfterEllipsis: 700,
        pauseAfterEmDash: 400,
        pauseAfterSentence: 300,
        pauseAfterParagraph: 800,
      },
      metadata: {
        scriptId: scriptOutput.scriptId,
        generatedAt: scriptOutput.metadata.generatedAt,
        newsforgeVersion: "1.0.0",
      },
    };
  }

  // ── Q&A ───────────────────────────────────────────────────────────────────

  /**
   * Generate clarifying questions for a given story input.
   * Used to improve script quality before generation when input is sparse.
   * Runs the Prompt Architect first to extract story data, then generates
   * targeted questions from the gaps found in that analysis.
   */
  async generateQuestions(input: NewsForgeInput): Promise<QAQuestion[]> {
    const textInput: TextInput = {
      method: "text",
      content: input.rawText,
      language: input.language,
    };

    const preferences: ScriptPreferences = {
      duration: input.duration,
      tone: input.tone as ScriptTone,
      anchorFormat: input.anchorFormat as AnchorFormat,
      category: input.category as NewsCategory,
      audienceScope: input.audienceScope,
    };

    // Layer 1 extracts story data; QA engine generates questions from gaps
    const masterPrompt = await runPromptArchitect(textInput, preferences, []);
    const session = await runQAEngine(textInput, preferences, masterPrompt.storyData);
    return session.questions;
  }

  // ── Export ────────────────────────────────────────────────────────────────

  /**
   * Export a GeneratedScript to a downloadable file buffer.
   * Equivalent to calling /api/export-script but returns a Buffer directly.
   *
   * @param script  - The GeneratedScript to export.
   * @param format  - "docx" | "pdf" | "txt"
   * @returns       Buffer containing the file contents.
   */
  async exportScript(
    script: GeneratedScript,
    format: "docx" | "pdf" | "txt"
  ): Promise<Buffer> {
    if (format === "txt") {
      return Buffer.from(buildTxtContent(script, true, true), "utf-8");
    }
    if (format === "docx") {
      return buildDocx(script, true, true);
    }
    return buildPdf(script, true, true);
  }
}

// ─── Singleton export ────────────────────────────────────────────────────────

/**
 * Pre-initialised singleton instance.
 * Import this directly — do not call NewsForgeService.getInstance() externally.
 *
 * @example
 *   import { newsforgeService } from "@/services/newsforge.service"
 *   const output = await newsforgeService.generateScript(input)
 */
export const newsforgeService = NewsForgeService.getInstance();
