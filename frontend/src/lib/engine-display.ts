/**
 * engine-display.ts
 * Rich per-engine metadata for the Engines drawer tab.
 *
 * Includes everything a news producer needs to decide which engine to trust:
 * model name, maintainer, license, performance tiers, how it works,
 * deployment topology, caveats.
 */

export type EngineKey =
  | "fish_s2_pro_v2"
  | "voxtral_tts"
  | "xtts_v2"
  | "edge_tts"
  | "fish_s2_pro";

/** Subjective 1–5 tier where 5 = best. */
export type Tier = 1 | 2 | 3 | 4 | 5;

/** Plain-language naturalness label. */
export type QualityLabel = "Draft" | "Studio" | "Broadcast" | "Reference";

export interface EngineDisplay {
  // ─ Identity ─────────────────────────────────────────────────────────────
  name: string;                  // Display name
  model: string;                 // HuggingFace / pip identifier
  maintainer: string;            // Who builds + maintains the model
  license: string;               // Plain-language license summary

  // ─ Routing role ─────────────────────────────────────────────────────────
  role: "Primary" | "Fallback" | "Retired";
  short: string;                 // One-liner shown in the collapsed card
  whenToUse: string;             // 2–3 sentence "use this when"

  // ─ Capabilities ─────────────────────────────────────────────────────────
  languages: string[];           // ["en","hi","hinglish"]
  cloning: boolean;
  presetVoices: number;          // 0 when cloning-only or unknown
  streaming: boolean;
  sampleRateHz: number;

  // ─ Performance (subjective tiers + human-readable hints) ────────────────
  qualityTier: Tier;             // perceived naturalness
  latencyTier: Tier;             // 5 = fastest
  cloningTier: Tier | 0;         // 0 if no cloning support
  qualityLabel: QualityLabel;
  latencyHint: string;           // "~3s per 10s of audio"

  // ─ Operations ───────────────────────────────────────────────────────────
  vramGb: number;                // 0 if cloud-hosted
  deployment: string;            // "WSL2 on TRIJYA-7 (port 8092)"

  // ─ Architecture summary ────────────────────────────────────────────────
  technique: string;             // 2–3 sentence explanation of HOW it works

  // ─ Caveats users should know ──────────────────────────────────────────
  caveats: string[];

  // ─ Lifecycle ────────────────────────────────────────────────────────────
  phase: 1 | 2;
}

export const ENGINE_DISPLAY: Record<EngineKey, EngineDisplay> = {
  // ═════════════════════════════════════════════════════════════════════════
  // PRIMARY — Fish Speech S2 Pro v2
  // ═════════════════════════════════════════════════════════════════════════
  fish_s2_pro_v2: {
    name: "Fish Speech S2 Pro v2",
    model: "fishaudio/fish-speech-1.5",
    maintainer: "Fish Audio (independent open-source lab)",
    license: "Apache 2.0 — model weights & code",

    role: "Primary",
    short: "Broadcast-grade voice cloning for English and Hindi/Hinglish.",
    whenToUse:
      "First choice for any voiceover that needs a cloned anchor voice. " +
      "Recommended for English broadcasts, but produces excellent Hindi/" +
      "Hinglish output when given a matching reference WAV.",

    languages: ["en", "hi", "hinglish"],
    cloning: true,
    presetVoices: 0,
    streaming: false,
    sampleRateHz: 44_100,

    qualityTier: 5,
    latencyTier: 3,
    cloningTier: 5,
    qualityLabel: "Broadcast",
    latencyHint: "~3 s per 10 s of audio",

    vramGb: 12,
    deployment: "WSL2 on TRIJYA-7 · port 8092 · GPU: RTX 4090",

    technique:
      "Diffusion-based vocoder paired with a transformer LLM that predicts " +
      "speech tokens from text. A short reference WAV (3–10 s) conditions a " +
      "speaker embedding so the output mimics the anchor's voice with " +
      "natural prosody.",

    caveats: [
      "First request after server restart includes a ~2-minute torch.compile warmup",
      "Cloning quality depends on reference clarity — quiet, single-speaker, no music",
      "Output is mono 44.1 kHz; mix as-is into broadcast post-production",
    ],

    phase: 2,
  },

  // ═════════════════════════════════════════════════════════════════════════
  // PRIMARY (Hindi specialist) — Voxtral TTS
  // ═════════════════════════════════════════════════════════════════════════
  voxtral_tts: {
    name: "Voxtral TTS",
    model: "mistralai/Voxtral-4B-TTS-2603",
    maintainer: "Mistral AI",
    license: "Apache 2.0 — research & commercial use",

    role: "Fallback",
    short: "Mistral's 4-billion-parameter TTS — best preset Hindi accent.",
    whenToUse:
      "Excellent Hindi/Hinglish output without voice cloning. Use the " +
      "preset Hindi voices (hi_male, hi_female) when no reference recording " +
      "is available. Acts as fallback for Hindi when Fish S2 Pro is busy.",

    languages: ["en", "hi", "hinglish"],
    cloning: false,
    presetVoices: 20,
    streaming: false,
    sampleRateHz: 24_000,

    qualityTier: 5,
    latencyTier: 4,
    cloningTier: 0,
    qualityLabel: "Broadcast",
    latencyHint: "~2 s per 10 s of audio",

    vramGb: 12,
    deployment:
      "WSL2 on TRIJYA-7 · port 8091 · vLLM-Omni + custom FastAPI wrapper",

    technique:
      "4-billion-parameter Mistral-architecture LLM extended with an " +
      "acoustic_transformer head that predicts audio tokens directly. Each " +
      "preset voice is a pre-trained speaker embedding — Voxtral cannot " +
      "clone arbitrary voices but its 20 presets cover most needs.",

    caveats: [
      "No voice cloning — pick from 20 preset voices (hi_male, hi_female, neutral_male, casual_female, …)",
      "First load after restart takes ~97 s while the 4B model loads to VRAM",
      "Mono 24 kHz output; resample if your broadcast pipeline expects 48 kHz",
    ],

    phase: 2,
  },

  // ═════════════════════════════════════════════════════════════════════════
  // FALLBACK — XTTS v2
  // ═════════════════════════════════════════════════════════════════════════
  xtts_v2: {
    name: "XTTS v2",
    model: "tts_models/multilingual/multi-dataset/xtts_v2",
    maintainer: "Coqui (project archived — model still distributed)",
    license: "Coqui Public Model License (CPML) — research / non-commercial",

    role: "Fallback",
    short: "Multilingual voice cloning across 16 languages.",
    whenToUse:
      "Backup voice-cloning engine for when Fish S2 Pro is unreachable. " +
      "Slightly lower naturalness than Fish but covers 16 languages and " +
      "runs in-process (no separate server needed).",

    languages: ["en", "hi", "hinglish"],
    cloning: true,
    presetVoices: 0,
    streaming: true,
    sampleRateHz: 24_000,

    qualityTier: 4,
    latencyTier: 3,
    cloningTier: 4,
    qualityLabel: "Studio",
    latencyHint: "~5 s per 10 s on GPU",

    vramGb: 4,
    deployment: "In-process · runs inside the FastAPI backend",

    technique:
      "16-language autoregressive transformer that consumes a reference WAV " +
      "(≥ 6 s) and a target text. Decodes speech tokens via a GAN vocoder. " +
      "Lightweight enough to share a GPU with Fish or run CPU-only.",

    caveats: [
      "CPML license restricts commercial use — review for production deployment",
      "Coqui shut down (Jan 2024); model is no longer actively updated",
      "Reference WAV should be ≥ 6 s of clean speech; shorter clips degrade cloning",
    ],

    phase: 1,
  },

  // ═════════════════════════════════════════════════════════════════════════
  // FALLBACK (always-on emergency) — Microsoft Edge TTS
  // ═════════════════════════════════════════════════════════════════════════
  edge_tts: {
    name: "Edge TTS",
    model: "Microsoft Edge Neural TTS (Azure-backed)",
    maintainer: "Microsoft",
    license: "Microsoft Edge Software License — free for personal & dev use",

    role: "Fallback",
    short: "Cloud-backed emergency fallback. Always available.",
    whenToUse:
      "Last resort when every GPU engine is unreachable (TRIJYA-7 offline, " +
      "Tailscale down, WSL2 not running). Produces a usable draft to keep " +
      "the show on air, but tag the output as DRAFT — not for broadcast.",

    languages: ["en", "hi", "hinglish"],
    cloning: false,
    presetVoices: 400,
    streaming: true,
    sampleRateHz: 24_000,

    qualityTier: 3,
    latencyTier: 5,
    cloningTier: 0,
    qualityLabel: "Draft",
    latencyHint: "~1 s per 10 s of audio",

    vramGb: 0,
    deployment: "Edge TTS package via `edge-tts` pip · routes to Microsoft Azure",

    technique:
      "Wraps Microsoft Edge browser's neural voices (the same Azure " +
      "Cognitive Services backend that powers Read Aloud). Output is fetched " +
      "over HTTPS — no model runs locally. ~400 voices across 140+ languages.",

    caveats: [
      "Internet required — fails if the dev laptop is offline",
      "No voice cloning ever — preset voices only",
      "Output tagged DRAFT in News Srshti — quality below broadcast threshold",
      "Subject to Microsoft's rate limits and terms — not for high-volume production",
    ],

    phase: 1,
  },

  // ═════════════════════════════════════════════════════════════════════════
  // RETIRED — Fish S2 Pro v1
  // ═════════════════════════════════════════════════════════════════════════
  fish_s2_pro: {
    name: "Fish Speech S2 Pro (v1)",
    model: "fishaudio/fish-speech-1.4",
    maintainer: "Fish Audio (superseded by v1.5 / v2 adapter)",
    license: "Apache 2.0",

    role: "Retired",
    short: "Earlier Fish adapter. Kept registered for backward compatibility.",
    whenToUse:
      "Do not use. The engine_factory routes past this adapter to fish_s2_pro_v2. " +
      "Listed here for transparency about historical configuration.",

    languages: ["en"],
    cloning: true,
    presetVoices: 0,
    streaming: false,
    sampleRateHz: 44_100,

    qualityTier: 4,
    latencyTier: 3,
    cloningTier: 4,
    qualityLabel: "Studio",
    latencyHint: "n/a — routed past",

    vramGb: 12,
    deployment: "Not deployed (superseded)",

    technique:
      "Predecessor of fish_s2_pro_v2. Same architecture, older model weights.",

    caveats: ["Routed past — do not select"],

    phase: 2,
  },
};

export function getEngineDisplay(key: string): EngineDisplay {
  return (
    ENGINE_DISPLAY[key as EngineKey] ?? {
      name: key,
      model: key,
      maintainer: "unknown",
      license: "unknown",
      role: "Fallback",
      short: "Unregistered engine.",
      whenToUse: "No metadata available for this engine type.",
      languages: [],
      cloning: false,
      presetVoices: 0,
      streaming: false,
      sampleRateHz: 0,
      qualityTier: 1,
      latencyTier: 1,
      cloningTier: 0,
      qualityLabel: "Draft",
      latencyHint: "—",
      vramGb: 0,
      deployment: "unknown",
      technique: "No architecture summary registered.",
      caveats: [],
      phase: 1,
    }
  );
}
