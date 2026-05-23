/**
 * groq-client.ts
 *
 * Singleton initialiser for the Groq SDK.
 * Used by Layer 1 as a fallback when Gemini fails,
 * and by Layer 2 as the primary script generation model.
 *
 * Fails fast at module load if GROQ_API_KEY is not set.
 *
 * Usage:
 *   import { getGroqClient, getGroqScriptModel } from "@/services/groq-client";
 *   const client = getGroqClient();
 *   const model = getGroqScriptModel();
 */

import Groq from "groq-sdk";
import { API_CONFIG } from "@/config/api-config";

// ─── Key validation at module load time ───────────────────────────────────

const apiKey = process.env.GROQ_API_KEY;

if (!apiKey) {
  throw new Error(
    "[groq-client] GROQ_API_KEY is not set in environment variables. " +
      "Add it to .env.local and restart the server."
  );
}

// ─── Singleton ────────────────────────────────────────────────────────────

let cachedClient: Groq | null = null;

/**
 * Returns a configured Groq client instance.
 * Cached after first call.
 */
export function getGroqClient(): Groq {
  if (!cachedClient) {
    cachedClient = new Groq({ apiKey });
  }
  return cachedClient;
}

/**
 * Returns the model identifier string for Groq script generation.
 * Centralised here so both Layer 1 fallback and Layer 2 use the
 * same model name, sourced from API_CONFIG.
 */
export function getGroqScriptModel(): string {
  return API_CONFIG.groq.scriptModel;
}
