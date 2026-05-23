/**
 * POST /api/insert-clips
 *
 * Mode B — Post-generation clip insertion.
 * Accepts an existing GeneratedScript and an array of ClipConfigs,
 * runs the deterministic timeline engine, and returns the updated script
 * with clips and timeline attached.
 *
 * No AI calls. Pure computation. Fast response.
 *
 * CRITICAL: Clips are ADDITIVE. The script word count and text are unchanged.
 * Only the clips and timeline fields are added/updated.
 */

import { NextRequest, NextResponse } from "next/server";
import { InsertClipsRequestSchema } from "@/lib/validators";
import { applyClipsToScript } from "@/lib/timeline-engine";
import type { ApiResponse, InsertClipsResponse } from "@/types";
import type { GeneratedScript, ClipConfig } from "@/types";

export async function POST(
  request: NextRequest
): Promise<NextResponse<ApiResponse<InsertClipsResponse>>> {
  const timestamp = new Date().toISOString();

  // ── Parse body ──────────────────────────────────────────────────────────
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: { code: "INVALID_JSON", message: "Request body is not valid JSON" },
        timestamp,
      },
      { status: 400 }
    );
  }

  // ── Validate body ───────────────────────────────────────────────────────
  const parsed = InsertClipsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message).join("; "),
        },
        timestamp,
      },
      { status: 400 }
    );
  }

  const { script, clips } = parsed.data;

  try {
    // applyClipsToScript is pure computation — no network calls.
    const updatedScript = applyClipsToScript(
      script as GeneratedScript,
      clips as ClipConfig[]
    );

    return NextResponse.json({
      success: true,
      data: { script: updatedScript },
      timestamp,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Timeline computation failed";
    return NextResponse.json(
      {
        success: false,
        error: { code: "TIMELINE_ERROR", message },
        timestamp,
      },
      { status: 500 }
    );
  }
}
