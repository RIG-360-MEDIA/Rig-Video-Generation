/**
 * POST /api/qa/generate-questions
 *
 * Generates context-aware interview questions based on what Layer 1
 * found missing in the journalist's raw text input.
 *
 * Returns a QASession and a summary — never the full ExtractedStoryData.
 */

import { NextRequest, NextResponse } from "next/server";
import { GetQuestionsRequestSchema } from "@/lib/validators";
import { extractStoryData } from "@/services/prompt-architect";
import { runQAEngine, getSessionSummary } from "@/services/qa-engine";
import type {
  ApiResponse,
  TextInput,
  ScriptPreferences,
  ScriptTone,
  AnchorFormat,
  NewsCategory,
  AudienceScope,
  QASession,
  QASessionSummary,
} from "@/types";

interface GenerateQuestionsData {
  session: QASession;
  summary: QASessionSummary;
  completenessScore: number;
}

export function GET(): NextResponse {
  return NextResponse.json({
    endpoint: "/api/qa/generate-questions",
    method: "POST",
    description: "Generate context-aware Q&A questions based on missing story details.",
    requiredFields: ["rawText", "duration", "category", "tone", "anchorFormat", "language"],
  });
}

export async function POST(
  request: NextRequest
): Promise<NextResponse<ApiResponse<GenerateQuestionsData>>> {
  const timestamp = new Date().toISOString();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "INVALID_JSON", message: "Request body is not valid JSON" }, timestamp },
      { status: 400 }
    );
  }

  const parsed = GetQuestionsRequestSchema.safeParse(body);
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

  const { rawText, duration, category, tone, anchorFormat, language, audienceScope } = parsed.data;

  const input: TextInput = { method: "text", content: rawText, language };
  const preferences: ScriptPreferences = {
    duration,
    tone: tone as ScriptTone,
    anchorFormat: anchorFormat as AnchorFormat,
    category: category as NewsCategory,
    audienceScope: audienceScope as AudienceScope,
  };

  try {
    // Run Layer 1 extraction to find missing fields
    const storyData = await extractStoryData(input, preferences, []);

    // Calculate completeness score from 5W+H fields
    const coreFields = ["who", "what", "where", "when", "why", "how"] as const;
    const filledCount = coreFields.filter(
      (f) => storyData[f] !== "NOT PROVIDED" && storyData[f].trim().length > 0
    ).length;
    const completenessScore = Math.round((filledCount / 6) * 100);

    // Run Q&A engine — generates questions for missing fields
    const session = await runQAEngine(input, preferences, storyData);
    const summary = getSessionSummary(session, completenessScore);

    return NextResponse.json({
      success: true,
      data: { session, summary, completenessScore },
      timestamp,
    });
  } catch (err) {
    // PipelineError is a plain object — check for it before instanceof Error
    let message = "Failed to generate questions";
    let code = "INTERNAL_ERROR";

    if (err !== null && typeof err === "object" && "code" in err && "message" in err) {
      code = String((err as { code: string }).code);
      message = String((err as { message: string }).message);
    } else if (err instanceof Error) {
      message = err.message;
    }

    return NextResponse.json(
      { success: false, error: { code, message }, timestamp },
      { status: 500 }
    );
  }
}
