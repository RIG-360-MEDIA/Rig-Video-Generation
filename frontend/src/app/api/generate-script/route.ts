/**
 * POST /api/generate-script
 *
 * Production script generation route.
 * Accepts a UserSubmission, runs the full two-layer AI pipeline,
 * and returns a broadcast-standard GeneratedScript.
 *
 * SECURITY CONTRACT:
 * - MasterPrompt is NEVER included in any response.
 * - ExtractedStoryData is NEVER included in any response.
 * - Not even in error messages or debug fields.
 */

import { NextRequest, NextResponse } from "next/server";
import { GenerateScriptRequestSchema } from "@/lib/validators";

// Allow up to 120 s — the two-layer AI pipeline can easily take 60–90 s
// on the Groq free tier or when OpenRouter is the fallback.
export const maxDuration = 120;
import { runPromptArchitect, assessContentSufficiency } from "@/services/prompt-architect";
import { runScriptGenerator } from "@/services/script-generator";
import { applyClipsToScript } from "@/lib/timeline-engine";
import type {
  ApiResponse,
  GenerateScriptResponse,
  TextInput,
  IdeaInput,
  DocumentInput,
  QAAnswer,
} from "@/types";

export async function POST(
  request: NextRequest
): Promise<NextResponse<ApiResponse<GenerateScriptResponse>>> {
  const timestamp = new Date().toISOString();

  // ── Parse body ─────────────────────────────────────────────────────────
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "INVALID_JSON",
          message: "Request body is not valid JSON",
        },
        timestamp,
      },
      { status: 400 }
    );
  }

  // ── Validate body ──────────────────────────────────────────────────────
  const parsed = GenerateScriptRequestSchema.safeParse(body);
  if (!parsed.success) {
    // Log full issue list to terminal so validation problems are easy to diagnose
    console.error(
      "[generate-script] Validation failed:",
      JSON.stringify(parsed.error.issues, null, 2)
    );
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request body",
          // Include field paths in dev; omit raw schema details from clients
          details: parsed.error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        },
        timestamp,
      },
      { status: 400 }
    );
  }

  const { submission } = parsed.data;
  const startTime = Date.now();

  try {
    // ── Validate input method scope ───────────────────────────────────────
    // Supported: "text", "idea", "document"
    const inputMethod = submission.input.method;
    if (inputMethod !== "text" && inputMethod !== "idea" && inputMethod !== "document") {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "UNSUPPORTED_INPUT_METHOD",
            message: `Input method "${inputMethod}" is not yet supported. Use "text", "idea", or "document".`,
          },
          timestamp,
        },
        { status: 400 }
      );
    }

    // ── Normalise DocumentInput → TextInput so prompt-architect accepts it ─
    // runPromptArchitect only handles TextInput | IdeaInput.
    // DocumentInput carries extractedText — treat it as plain text content.
    let normalizedInput: TextInput | IdeaInput;
    if (submission.input.method === "document") {
      const docInput = submission.input as DocumentInput;
      normalizedInput = {
        method: "text",
        content: docInput.extractedText,
        language: docInput.language,
      } satisfies TextInput;
    } else if (submission.input.method === "text") {
      normalizedInput = submission.input;
    } else {
      normalizedInput = submission.input as IdeaInput;
    }

    // ── Extract Q&A answers from IdeaInput (if applicable) ───────────────
    const qaAnswers: QAAnswer[] =
      normalizedInput.method === "idea" ? normalizedInput.qaAnswers : [];

    // ── Layer 1 — Prompt Architect ────────────────────────────────────────
    // MasterPrompt stays in server memory. Never referenced after this block.
    const masterPrompt = await runPromptArchitect(
      normalizedInput,
      submission.preferences,
      qaAnswers
    );

    // ── Content sufficiency check ─────────────────────────────────────────
    const durationSeconds = parseInt(submission.preferences.duration, 10);
    const contentSufficiency = assessContentSufficiency(
      masterPrompt.storyData,
      durationSeconds
    );

    // ── Layer 2 — Script Generator ────────────────────────────────────────
    let script = await runScriptGenerator(masterPrompt, submission);

    // ── Timeline computation (Mode A — clips configured before generation) ─
    const clips = submission.clips ?? [];
    if (clips.length > 0) {
      script = applyClipsToScript(script, clips);
    }

    const processingTimeMs = Date.now() - startTime;

    return NextResponse.json({
      success: true,
      data: { script, processingTimeMs, contentSufficiency },
      timestamp,
    });
  } catch (err) {
    // Typed PipelineError — surface the code and message with 422
    if (
      err !== null &&
      typeof err === "object" &&
      "code" in err &&
      "message" in err &&
      "stage" in err &&
      "retryable" in err
    ) {
      const pipelineErr = (err as unknown) as { code: string; message: string; retryable: boolean };
      return NextResponse.json(
        {
          success: false,
          error: {
            code: pipelineErr.code,
            message: pipelineErr.message,
          },
          timestamp,
        },
        { status: 422 }
      );
    }

    // Unexpected error — generic 500
    const message =
      err instanceof Error ? err.message : "Failed to generate script";

    return NextResponse.json(
      {
        success: false,
        error: { code: "INTERNAL_ERROR", message },
        timestamp,
      },
      { status: 500 }
    );
  }
}
