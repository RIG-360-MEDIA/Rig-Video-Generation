/**
 * POST /api/v1/generate-audio-package
 *
 * @version     v1 — stable external integration endpoint
 * @integration Speech Generation Module (Module 2)
 * @description Returns complete TTS-ready package from raw story input.
 *   Use this endpoint when integrating NewsForge with a speech synthesis
 *   system. Returns SSML, BCP-47 language codes, per-segment SSML,
 *   and TTS calibration instructions in a single call.
 * @contract    SpeechGenerationInput — stable v1 contract
 *
 * ── Integration usage ──────────────────────────────────────────────────
 *
 * Module 2 (Speech Generation) calls this endpoint with a NewsForgeInput
 * and receives a SpeechGenerationInput object ready for TTS rendering:
 *
 *   const res = await fetch("/api/v1/generate-audio-package", {
 *     method: "POST",
 *     headers: { "Content-Type": "application/json" },
 *     body: JSON.stringify(newsForgeInput),
 *   })
 *   const { data } = await res.json()
 *   // data.ssmlText        → full SSML for the entire script
 *   // data.languageCode    → BCP-47 code (en-US / hi-IN / hi-Latn-IN)
 *   // data.segments        → per-segment SSML for granular audio
 *   // data.ttsInstructions → calibration parameters for TTS engine
 *
 * ── Data flow to Speech Generation ────────────────────────────────────
 *
 *  1. Caller sends raw story text + broadcast preferences
 *  2. NewsForge two-layer AI pipeline generates broadcast script
 *  3. Script is converted to SSML with timing/pause markers
 *  4. SpeechGenerationInput is assembled and returned
 *  5. Speech module uses ssmlText for SSML-aware TTS
 *     (ElevenLabs SSML, Google TTS, Amazon Polly)
 *  6. Segments allow different voices per segment if needed
 *  7. ttsInstructions calibrate speed, pauses, and delivery style
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { newsforgeService } from "@/services/newsforge.service";
import type { NewsForgeApiResponse, SpeechGenerationInput } from "@/types";

// ─── Input validation (same schema as /api/v1/generate-script) ──────────────

const NewsForgeInputSchema = z.object({
  rawText: z.string().min(10).max(10000),
  language: z.enum(["english", "hindi", "hinglish"]),
  duration: z.enum(["30", "60", "90", "120", "180"]),
  category: z.string().min(1),
  tone: z.string().min(1),
  anchorFormat: z.string().min(1),
  audienceScope: z.enum(["national", "international"]),
  qaAnswers: z
    .array(
      z.object({
        questionId: z.string(),
        questionText: z.string(),
        answer: z.string(),
      })
    )
    .optional(),
  clips: z
    .array(
      z.object({
        clipNumber: z.number().int().positive(),
        type: z.enum(["broll", "sot", "package"]),
        approximateDurationSeconds: z.number().positive(),
        description: z.string(),
      })
    )
    .max(8)
    .optional(),
});

// ─── Route handler ────────────────────────────────────────────────────────────

export async function POST(
  request: NextRequest
): Promise<NextResponse<NewsForgeApiResponse<SpeechGenerationInput>>> {
  const requestId = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const startTime = Date.now();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: { code: "INVALID_JSON", message: "Request body is not valid JSON", retryable: false },
        meta: { requestId, timestamp, version: "v1", processingTimeMs: Date.now() - startTime },
      },
      { status: 400 }
    );
  }

  const parsed = NewsForgeInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          retryable: false,
        },
        meta: { requestId, timestamp, version: "v1", processingTimeMs: Date.now() - startTime },
      },
      { status: 400 }
    );
  }

  try {
    const speechInput = await newsforgeService.generateSpeechInput(parsed.data);

    return NextResponse.json({
      success: true,
      data: speechInput,
      meta: { requestId, timestamp, version: "v1", processingTimeMs: Date.now() - startTime },
    });
  } catch (err) {
    const isPipelineError =
      err !== null &&
      typeof err === "object" &&
      "code" in err &&
      "message" in err &&
      "retryable" in err;

    if (isPipelineError) {
      const e = err as { code: string; message: string; retryable: boolean };
      return NextResponse.json(
        {
          success: false,
          error: { code: e.code, message: e.message, retryable: e.retryable },
          meta: { requestId, timestamp, version: "v1", processingTimeMs: Date.now() - startTime },
        },
        { status: 422 }
      );
    }

    const message = err instanceof Error ? err.message : "Audio package generation failed";
    return NextResponse.json(
      {
        success: false,
        error: { code: "INTERNAL_ERROR", message, retryable: true },
        meta: { requestId, timestamp, version: "v1", processingTimeMs: Date.now() - startTime },
      },
      { status: 500 }
    );
  }
}
