/**
 * POST /api/v1/generate-script
 *
 * @version v1 — stable external integration endpoint
 * @module  NewsForge — Script Generation (Module 1)
 *
 * Versioned script generation endpoint for external integrations.
 * Accepts NewsForgeInput, returns NewsForgeApiResponse<NewsForgeScriptOutput>.
 *
 * This route is the stable v1 contract. The existing /api/generate-script
 * route continues to serve the frontend for backward compatibility.
 * External modules (Speech Generation, AI Human Model, orchestrators)
 * should call this versioned endpoint.
 *
 * Differences from /api/generate-script:
 *   - Input: NewsForgeInput (simplified flat shape for external callers)
 *   - Output: NewsForgeApiResponse<NewsForgeScriptOutput> (includes meta block)
 *   - Includes: meta.requestId, meta.processingTimeMs, meta.version:"v1"
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { newsforgeService } from "@/services/newsforge.service";
import type { NewsForgeApiResponse, NewsForgeScriptOutput } from "@/types";

// ─── Input validation ────────────────────────────────────────────────────────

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
): Promise<NextResponse<NewsForgeApiResponse<NewsForgeScriptOutput>>> {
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
    const output = await newsforgeService.generateScript(parsed.data);

    return NextResponse.json({
      success: true,
      data: output,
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

    const message = err instanceof Error ? err.message : "Script generation failed";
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
