/**
 * /api/test-architect — Layer 1 development verification endpoint.
 *
 * DEVELOPMENT ONLY. Remove or gate behind auth before production.
 *
 * Accepts a raw news story text, runs it through the Prompt Architect
 * (Layer 1), and returns a summary that proves extraction is working —
 * without exposing any internal pipeline data (MasterPrompt,
 * ExtractedStoryData) to the client.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runPromptArchitect } from "@/services/prompt-architect";
import type { ApiResponse, TextInput, ScriptPreferences } from "@/types";
import {
  NEWS_CATEGORIES,
  SCRIPT_TONES,
  ANCHOR_FORMATS,
  SCRIPT_DURATIONS,
} from "@/lib/constants";

// ─── Request validation ────────────────────────────────────────────────────

const durationValues = SCRIPT_DURATIONS.map((d) => d.value);

const TestArchitectRequestSchema = z.object({
  rawText: z.string().min(10, "rawText must be at least 10 characters"),
  duration: z.enum(durationValues),
  category: z.enum([...NEWS_CATEGORIES]),
  tone: z.enum([...SCRIPT_TONES]),
  anchorFormat: z.enum([...ANCHOR_FORMATS]),
  language: z.enum(["english", "hindi", "hinglish"]),
  targetNetwork: z.string().optional(),
});

// ─── Response summary shape ────────────────────────────────────────────────

interface ArchitectSummary {
  extractedFields: number;
  completenessScore: number;
  primaryAngle: string;
  missingFields: string[];
  wordBudget: number;
  hasFabricationWarning: boolean;
}

// ─── GET — browser-friendly info response ─────────────────────────────────

export function GET(): NextResponse {
  return NextResponse.json({
    endpoint: "/api/test-architect",
    method: "POST",
    description: "Layer 1 (Prompt Architect) dev verification endpoint. Send a POST request with a JSON body to test story extraction.",
    requiredFields: ["rawText", "duration", "category", "tone", "anchorFormat", "language"],
    example: {
      rawText: "Your raw news story text here...",
      duration: "60",
      category: "Breaking News",
      tone: "Urgent / Breaking",
      anchorFormat: "Single Anchor",
      language: "english",
    },
  });
}

// ─── POST — Route handler ──────────────────────────────────────────────────

export async function POST(
  request: NextRequest
): Promise<NextResponse<ApiResponse<ArchitectSummary>>> {
  const timestamp = new Date().toISOString();

  // ── Parse and validate request body ─────────────────────────────────────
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

  const parsed = TestArchitectRequestSchema.safeParse(body);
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

  const {
    rawText,
    duration,
    category,
    tone,
    anchorFormat,
    language,
    targetNetwork,
  } = parsed.data;

  // ── Build typed objects ──────────────────────────────────────────────────
  const input: TextInput = {
    method: "text",
    content: rawText,
    language,
  };

  const preferences: ScriptPreferences = {
    duration,
    tone,
    anchorFormat,
    category,
    ...(targetNetwork ? { targetNetwork } : {}),
  };

  // ── Run Layer 1 ──────────────────────────────────────────────────────────
  try {
    const masterPrompt = await runPromptArchitect(input, preferences, []);

    // Count how many 5W+H fields were actually provided (not "NOT PROVIDED")
    const { storyData } = masterPrompt;
    const coreFields = [
      storyData.who,
      storyData.what,
      storyData.where,
      storyData.when,
      storyData.why,
      storyData.how,
    ];
    const extractedFields = coreFields.filter(
      (v) => v !== "NOT PROVIDED" && v.trim().length > 0
    ).length;

    // Build summary — never include masterPrompt or storyData directly
    const summary: ArchitectSummary = {
      extractedFields,
      completenessScore: Math.round(
        (extractedFields / 6) * 100
      ),
      primaryAngle: storyData.primaryAngle,
      missingFields: storyData.missingFields,
      wordBudget: masterPrompt.wordBudget,
      hasFabricationWarning: masterPrompt.fabricationWarning.length > 0,
    };

    return NextResponse.json({ success: true, data: summary, timestamp });
  } catch (err) {
    const isTypedError =
      err !== null &&
      typeof err === "object" &&
      "code" in err &&
      "message" in err;

    const code = isTypedError
      ? String((err as { code: string }).code)
      : "INTERNAL_ERROR";
    const message = isTypedError
      ? String((err as { message: string }).message)
      : err instanceof Error
        ? err.message
        : "An unexpected error occurred";

    return NextResponse.json(
      {
        success: false,
        error: { code, message },
        timestamp,
      },
      { status: 500 }
    );
  }
}
