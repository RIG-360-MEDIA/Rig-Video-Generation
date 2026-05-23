/**
 * integration.types.ts
 *
 * PUBLIC API CONTRACTS for the NewsForge module.
 *
 * These types form the stable v1 integration surface that every downstream
 * module (Speech Generation, AI Human Model, etc.) depends on.
 *
 * VERSIONING RULE: Once a field is published in a `@public` type and consumed
 * by any external module, it may NEVER be renamed or removed without:
 *   1. Creating a new type (e.g. NewsForgeScriptOutputV2).
 *   2. Incrementing the `metadata.version` field.
 *   3. Incrementing the API version prefix from v1 to v2.
 *
 * Adding optional fields is always safe (backward compatible).
 */

// ─── Input ─────────────────────────────────────────────────────────────────

/**
 * @public — Part of NewsForge public API contract
 *
 * The input shape accepted by all v1 integration endpoints.
 * Passed to newsforgeService.generateScript() and
 * newsforgeService.generateSpeechInput().
 */
export interface NewsForgeInput {
  /** Raw story text: wire copy, bullet points, reporter notes. */
  rawText: string;
  /** Script output language. */
  language: "english" | "hindi" | "hinglish";
  /** Target broadcast duration in seconds (as string key). */
  duration: "30" | "60" | "90" | "120" | "180";
  /** Broadcast news category (e.g. "Breaking News", "Politics"). */
  category: string;
  /** Editorial tone (e.g. "Urgent / Breaking", "Neutral / Informational"). */
  tone: string;
  /** Anchor presentation format. */
  anchorFormat: string;
  /** Target audience geography. */
  audienceScope: "national" | "international";
  /**
   * Optional Q&A answers collected before script generation.
   * Improves script accuracy for ambiguous or sparse story inputs.
   */
  qaAnswers?: Array<{
    questionId: string;
    questionText: string;
    answer: string;
  }>;
  /**
   * Optional clip configuration.
   * Clips are ADDITIVE — they never reduce the script word budget.
   */
  clips?: Array<{
    clipNumber: number;
    type: "broll" | "sot" | "package";
    approximateDurationSeconds: number;
    description: string;
  }>;
}

// ─── Script output ─────────────────────────────────────────────────────────

/**
 * @public — Part of NewsForge public API contract
 *
 * The complete script generation output returned by the v1 API.
 * Safe to pass to any downstream module.
 */
export interface NewsForgeScriptOutput {
  /** Unique script identifier (UUID). */
  scriptId: string;
  /** Clean broadcast script text — no production cues, no brackets. */
  scriptText: string;
  /** Full SSML-tagged version of the script, ready for TTS input. */
  ssmlText: string;
  /**
   * BCP-47 language code:
   *   "en-US"      for english
   *   "hi-IN"      for hindi
   *   "hi-Latn-IN" for hinglish
   */
  languageCode: string;
  /** Estimated reading time in seconds (words / WPM). */
  estimatedDurationSeconds: number;
  /** Target broadcast duration in seconds. */
  targetDurationSeconds: number;
  /** Spoken word count. */
  wordCount: number;
  /** Whether the script is within the ±8% tolerance band. */
  withinTolerance: boolean;
  /** True when clips are configured and a timeline has been computed. */
  hasTimeline: boolean;
  /** Per-segment timeline data. Present only when hasTimeline is true. */
  timeline?: Array<{
    segmentId: string;
    segmentNumber: number;
    type: string;
    startTimeSeconds: number;
    endTimeSeconds: number;
    /** "MM:SS" formatted start time. */
    startTimeFormatted: string;
    /** "MM:SS" formatted end time. */
    endTimeFormatted: string;
    /** Script text spoken in this segment. null for clip segments. */
    anchorText: string | null;
    /** Word count for this segment (0 for clip segments). */
    wordCount: number;
    /** True for anchor-oncamera and anchor-narration segments. */
    isAnchorSpeaking: boolean;
    /** Clip number (1-based). Present for clip segments only. */
    clipNumber?: number;
    /** Clip type: "broll" | "sot" | "package". Present for clips only. */
    clipType?: string;
    /** User-provided clip description. Present for clips only. */
    clipDescription?: string;
  }>;
  metadata: {
    category: string;
    tone: string;
    anchorFormat: string;
    language: string;
    audienceScope: string;
    generatedAt: string;
    modelUsed: string;
    /**
     * Content contract version. Always "1.0" until a breaking change
     * requires downstream modules to update their integration code.
     */
    version: string;
  };
}

// ─── Speech generation input ───────────────────────────────────────────────

/**
 * @public — The exact contract NewsForge passes to the Speech Generation module.
 *
 * This is the handoff object from Module 1 (NewsForge) to Module 2 (Speech).
 * The Speech module uses this to produce anchor-quality audio output.
 *
 * Key fields for TTS integration:
 *   ssmlText        — full SSML for the entire script
 *   segments[].ssml — per-segment SSML for granular audio control
 *   languageCode    — BCP-47 code for voice model selection
 *   ttsInstructions — calibration parameters for the TTS engine
 */
export interface SpeechGenerationInput {
  scriptId: string;
  /** Plain script text (fallback for TTS engines that don't support SSML). */
  scriptText: string;
  /** Full SSML-tagged script. Use this for SSML-aware TTS (ElevenLabs, Google TTS). */
  ssmlText: string;
  /** BCP-47 language code. Use to select the correct voice model. */
  languageCode: string;
  estimatedDurationSeconds: number;
  targetDurationSeconds: number;
  wordCount: number;
  /**
   * Per-segment audio data.
   * anchor segments have text + ssml populated.
   * clip segments have empty text + ssml (they have their own audio source).
   */
  segments: Array<{
    segmentId: string;
    /** Spoken text for this segment. Empty string for clip segments. */
    text: string;
    /** SSML for this segment. Empty string for clip segments. */
    ssml: string;
    startTimeSeconds: number;
    endTimeSeconds: number;
    /** True when the anchor is speaking. False for broll/sot/package segments. */
    isAnchorSpeaking: boolean;
    speakerGender?: "male" | "female" | "neutral";
    speakerStyle?: "news" | "documentary";
  }>;
  /**
   * TTS engine calibration.
   * Pass these values to the TTS engine to reproduce broadcast-accurate timing.
   */
  ttsInstructions: {
    language: string;
    languageCode: string;
    wordsPerMinute: number;
    style: "broadcast_news";
    /** Pause in ms after "..." (ellipsis) */
    pauseAfterEllipsis: number;
    /** Pause in ms after "—" (em dash) */
    pauseAfterEmDash: number;
    /** Pause in ms after sentence-ending punctuation */
    pauseAfterSentence: number;
    /** Pause in ms between paragraphs */
    pauseAfterParagraph: number;
  };
  metadata: {
    scriptId: string;
    generatedAt: string;
    newsforgeVersion: string;
  };
}

// ─── Generic API response ──────────────────────────────────────────────────

/**
 * @public — Part of NewsForge public API contract
 *
 * Standard envelope for all v1 API responses.
 * Mirrors ApiResponse<T> but adds the `meta` block required for
 * external integration (requestId, API version, processing time).
 */
export interface NewsForgeApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    retryable: boolean;
  };
  meta: {
    requestId: string;
    timestamp: string;
    /** API version — always "v1" until a new version is published. */
    version: string;
    processingTimeMs: number;
  };
}
