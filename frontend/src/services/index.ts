/**
 * services/index.ts — Service barrel export
 *
 * Public API for the services layer.
 * Import service functions from "@/services" — never from individual files.
 *
 * Internal symbols (PROMPT_ARCHITECT_SYSTEM_PROMPT, buildUserPrompt,
 * parseModelResponse, mapToExtractedStoryData) are NOT exported here.
 */

export { runPromptArchitect, assembleMasterPrompt, extractStoryData } from "./prompt-architect";
export { runScriptGenerator } from "./script-generator";
export { getGeminiModel } from "./gemini-client";
export { getGroqClient, getGroqScriptModel } from "./groq-client";
export {
  runQAEngine,
  createQASession,
  recordAnswer,
  recordSkip,
  completeSession,
  abandonSession,
  getSessionSummary,
} from "./qa-engine";
