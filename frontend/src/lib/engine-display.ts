/**
 * engine-display.ts
 * Maps engine_type → user-facing metadata for cards/strips.
 */

export type EngineKey =
  | "fish_s2_pro_v2"
  | "voxtral_tts"
  | "xtts_v2"
  | "edge_tts"
  | "fish_s2_pro";

export interface EngineDisplay {
  name: string;
  role: "Primary" | "Fallback" | "Retired";
  short: string;
  description: string;
  languages: string[];
  cloning: boolean;
  phase: 1 | 2;
}

export const ENGINE_DISPLAY: Record<EngineKey, EngineDisplay> = {
  fish_s2_pro_v2: {
    name: "Fish Speech S2 Pro v2",
    role: "Primary",
    short: "Broadcast-quality English & voice cloning.",
    description:
      "Runs in WSL2 on TRIJYA-7. Reference-audio voice cloning, ~12 GB VRAM, " +
      "broadcast quality. First request after restart includes a torch.compile warmup (~2 min).",
    languages: ["en", "hi", "hinglish"],
    cloning: true,
    phase: 2,
  },
  voxtral_tts: {
    name: "Voxtral TTS",
    role: "Fallback",
    short: "Mistral Voxtral-4B for Hindi/Hinglish.",
    description:
      "Custom FastAPI wrapper around the Voxtral offline pipeline. 20 preset voices " +
      "(hi_male, hi_female, neutral_*, etc.). No voice cloning — preset only.",
    languages: ["en", "hi", "hinglish"],
    cloning: false,
    phase: 2,
  },
  xtts_v2: {
    name: "XTTS v2",
    role: "Fallback",
    short: "Coqui XTTS — voice cloning fallback.",
    description:
      "Runs natively in the FastAPI process. Voice cloning from reference WAVs. " +
      "Smaller model, lower quality than Fish but more permissive.",
    languages: ["en", "hi", "hinglish"],
    cloning: true,
    phase: 1,
  },
  edge_tts: {
    name: "Edge TTS",
    role: "Fallback",
    short: "Microsoft Edge — emergency fallback.",
    description:
      "Zero-GPU, always available. Used only when every higher-quality engine is " +
      "unreachable. Audio is tagged DRAFT — never broadcast quality.",
    languages: ["en", "hi", "hinglish"],
    cloning: false,
    phase: 1,
  },
  fish_s2_pro: {
    name: "Fish Speech S2 Pro (retired)",
    role: "Retired",
    short: "Superseded by fish_s2_pro_v2.",
    description:
      "Earlier Fish adapter — kept registered for compatibility but routed past in " +
      "the engine factory. Use fish_s2_pro_v2.",
    languages: ["en"],
    cloning: true,
    phase: 2,
  },
};

export function getEngineDisplay(key: string): EngineDisplay {
  return (
    ENGINE_DISPLAY[key as EngineKey] ?? {
      name: key,
      role: "Fallback",
      short: "Unknown engine.",
      description: "No metadata registered for this engine type.",
      languages: [],
      cloning: false,
      phase: 1,
    }
  );
}
