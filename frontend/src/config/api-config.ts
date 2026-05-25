/**
 * api-config.ts
 *
 * Single source of truth for all AI provider model names, endpoints,
 * and generation parameters. No logic lives here — only constants.
 *
 * To change a model or tweak a generation parameter, update it here.
 * Every service that imports this file will pick up the change automatically.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * EXTENSION POINT — Upgrading or replacing an LLM model
 * ══════════════════════════════════════════════════════════════════════════
 * To upgrade a model within the same provider (e.g. gemini-2.5-flash →
 * gemini-3.0-flash):
 *   1. Edit the `model` field in the provider's block below.
 *   2. Rebuild + redeploy the frontend.
 *   3. No other code touches — every service imports this constant.
 *
 * To add a NEW LLM provider entirely (e.g. Anthropic, OpenAI, local
 * Ollama): see the EXTENSION POINT in script-generator.ts and the
 * full recipe in docs/extending-news-srshti.md §2.3.
 *
 * Model names are intentionally NOT in env vars because changing a model
 * typically requires prompt-template tuning — keeping the model + prompt
 * together as code prevents mismatched changes from shipping silently.
 * ══════════════════════════════════════════════════════════════════════════
 */

export const API_CONFIG = {
  gemini: {
    /** Primary model — higher quality but only 20 RPD on free tier. */
    model: "gemini-2.5-flash",
    /**
     * Fallback model when the primary hits its quota (429).
     * gemini-2.5-flash-lite is the lightweight 2.5-family model —
     * available on v1beta (gemini-1.5-flash was removed from v1beta → 404).
     */
    fallbackModel: "gemini-2.5-flash-lite",
    maxTokens: 8192,
    temperature: 0.3,
  },
  groq: {
    scriptModel: "llama-3.3-70b-versatile",
    whisperModel: "whisper-large-v3",
    maxTokens: 4096,
    temperature: 0.4,
  },
  /**
   * Cerebras — free tier with ~1M tokens/day, OpenAI-compatible API.
   * Requires CEREBRAS_API_KEY in .env.local (free at cerebras.ai).
   * Used as FALLBACK 2 (after Groq) — independent quota from all other providers.
   */
  cerebras: {
    baseURL: "https://api.cerebras.ai/v1",
    model: "llama-3.3-70b",
    maxTokens: 4096,
    temperature: 0.4,
  },
  openrouter: {
    baseURL: "https://openrouter.ai/api/v1",
    /**
     * Kept for single-reference backwards compat. The call functions use
     * fallbackModels array to cascade through multiple models automatically.
     */
    fallbackModel: "meta-llama/llama-3.3-70b-instruct:free",
    /**
     * Ordered list of free OpenRouter models tried in sequence.
     * Four independent upstream providers — Meta, Google (×2), NVIDIA.
     * If one upstream is 429, the next fires automatically.
     */
    fallbackModels: [
      "meta-llama/llama-3.3-70b-instruct:free",
      "google/gemma-4-31b-it:free",
      "google/gemma-4-26b-a4b-it:free",
      "nvidia/nemotron-3-super-120b-a12b:free",
    ] as const,
    maxTokens: 4096,
    temperature: 0.4,
  },
} as const;
