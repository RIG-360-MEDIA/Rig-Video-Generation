/**
 * POST /api/qa/complete-session
 *
 * Marks a Q&A session as completed or abandoned.
 * Returns the final session state and a summary.
 */

import { NextRequest, NextResponse } from "next/server";
import { CompleteSessionRequestSchema } from "@/lib/validators";
import { completeSession, abandonSession, getSessionSummary } from "@/services/qa-engine";
import type { ApiResponse, QASession, QASessionSummary } from "@/types";

interface CompleteSessionData {
  session: QASession;
  summary: QASessionSummary;
}

export async function POST(
  request: NextRequest
): Promise<NextResponse<ApiResponse<CompleteSessionData>>> {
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

  const parsed = CompleteSessionRequestSchema.safeParse(body);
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

  const { session, action } = parsed.data;

  const finalSession =
    action === "complete"
      ? completeSession(session as QASession)
      : abandonSession(session as QASession);

  // Use 0 — caller tracks the original completeness score
  const summary = getSessionSummary(finalSession, 0);

  return NextResponse.json({ success: true, data: { session: finalSession, summary }, timestamp });
}
