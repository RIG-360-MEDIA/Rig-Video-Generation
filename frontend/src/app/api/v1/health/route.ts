/**
 * GET /api/v1/health
 *
 * @version v1 — stable capability discovery endpoint
 * @module  NewsForge — Script Generation (Module 1)
 *
 * Module capability discovery endpoint.
 * Call this first when integrating to verify NewsForge is available
 * and discover its current capabilities and integration endpoints.
 *
 * No authentication required. No body required.
 * Always returns 200 if the service is running.
 */

import { NextResponse } from "next/server";

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    status: "ok",
    version: "v1",
    module: "newsforge-script-generator",
    capabilities: [
      "text-input",
      "document-upload",
      "multilingual",
      "timeline-generation",
      "ssml-output",
      "speech-integration",
      "docx-export",
      "pdf-export",
      "qa-interview",
      "clip-configuration",
      "hinglish-support",
    ],
    integrationEndpoints: {
      generateScript: "/api/v1/generate-script",
      generateAudioPackage: "/api/v1/generate-audio-package",
      health: "/api/v1/health",
    },
    supportedLanguages: [
      { key: "english", bcp47: "en-US", label: "English" },
      { key: "hindi", bcp47: "hi-IN", label: "Hindi (Devanagari)" },
      { key: "hinglish", bcp47: "hi-Latn-IN", label: "Hinglish (Roman script)" },
    ],
    supportedDurations: ["30", "60", "90", "120", "180"],
    apiVersion: "1.0.0",
    timestamp: new Date().toISOString(),
  });
}
