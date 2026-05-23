/**
 * gemini-client.ts
 *
 * Singleton initialiser for the Google Gemini SDK.
 * Fails fast at module load if GEMINI_API_KEY is not set —
 * so the server surfaces a clear error at startup, not mid-request.
 *
 * Usage:
 *   import { getGeminiModel, getGeminiJsonModel } from "@/services/gemini-client";
 *
 *   // Standard (plaintext or markdown output):
 *   const model = getGeminiModel("Your system instruction here");
 *   const result = await model.generateContent(userPrompt);
 *
 *   // JSON-forced (script generator Layer 2 — no preamble, guaranteed JSON):
 *   const model = getGeminiJsonModel("Your system instruction here");
 *   const result = await model.generateContent(userPrompt);
 */

import {
  GoogleGenerativeAI,
  HarmCategory,
  HarmBlockThreshold,
  type GenerativeModel,
} from "@google/generative-ai";
import { API_CONFIG } from "@/config/api-config";

// ─── Key validation at module load time ───────────────────────────────────

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  throw new Error(
    "[gemini-client] GEMINI_API_KEY is not set in environment variables. " +
      "Add it to .env.local and restart the server."
  );
}

// ─── Singleton client ─────────────────────────────────────────────────────

const geminiClient = new GoogleGenerativeAI(apiKey);

/**
 * Safety settings tuned for broadcast news content.
 *
 * Default Gemini thresholds block MEDIUM severity and above, which causes
 * legitimate news content (deaths, disasters, crime, casualties) to be
 * refused. Broadcast journalism requires discussing these topics factually.
 * Setting BLOCK_ONLY_HIGH allows factual news reporting to pass through
 * while still blocking genuinely harmful content.
 */
const NEWS_SAFETY_SETTINGS = [
  {
    category: HarmCategory.HARM_CATEGORY_HARASSMENT,
    threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
  },
  {
    category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
    threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
  },
  {
    category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
    threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
  },
  {
    category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
    threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
  },
  {
    // Political and civic news can trigger this filter at default thresholds.
    // Set to BLOCK_ONLY_HIGH so factual reporting on elections, policy,
    // and government decisions passes through.
    category: HarmCategory.HARM_CATEGORY_CIVIC_INTEGRITY,
    threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
  },
];

/**
 * Returns a configured GenerativeModel instance with NEWS_SAFETY_SETTINGS.
 *
 * When `systemInstruction` is provided, a new model instance is created
 * with that instruction baked in. Each caller with a distinct system prompt
 * gets its own model instance (Layer 1 and Layer 2 have different personas).
 *
 * Model, temperature, and maxOutputTokens always come from API_CONFIG.
 * Do not pass a different model name — change API_CONFIG instead.
 */
export function getGeminiModel(
  systemInstruction?: string,
  modelName?: string
): GenerativeModel {
  return geminiClient.getGenerativeModel({
    model: modelName ?? API_CONFIG.gemini.model,
    generationConfig: {
      temperature: API_CONFIG.gemini.temperature,
      maxOutputTokens: API_CONFIG.gemini.maxTokens,
    },
    safetySettings: NEWS_SAFETY_SETTINGS,
    ...(systemInstruction ? { systemInstruction } : {}),
  });
}

/**
 * Returns a Gemini model for script generation (Layer 2).
 *
 * Intentionally does NOT set responseMimeType — Hindi and other
 * non-Latin scripts produce malformed JSON under the JSON-forced mode
 * because the model emits literal newline characters inside string values
 * instead of the required \\n escape sequences.  The prompt already
 * instructs the model to return raw JSON, and parseAndValidateLLMResponse()
 * handles extraction + validation robustly.
 *
 * Accepts an optional modelName override so callGemini() can cascade to
 * gemini-1.5-flash when the primary gemini-2.5-flash quota is exhausted.
 *
 * Layer 1 (prompt architect) uses getGeminiModel() unchanged.
 */
export function getGeminiJsonModel(
  systemInstruction?: string,
  modelName?: string
): GenerativeModel {
  return geminiClient.getGenerativeModel({
    model: modelName ?? API_CONFIG.gemini.model,
    generationConfig: {
      temperature: API_CONFIG.gemini.temperature,
      maxOutputTokens: API_CONFIG.gemini.maxTokens,
    },
    safetySettings: NEWS_SAFETY_SETTINGS,
    ...(systemInstruction ? { systemInstruction } : {}),
  });
}
