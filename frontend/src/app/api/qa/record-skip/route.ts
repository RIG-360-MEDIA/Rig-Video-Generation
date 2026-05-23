/**
 * POST /api/qa/record-skip
 *
 * Records that the user chose to skip a question.
 * Returns the updated session.
 */

import { NextRequest, NextResponse } from "next/server";
import { RecordSkipRequestSchema } from "@/lib/validators";
import { recordSkip, getSessionSummary } from "@/services/qa-engine";
import type { ApiResponse, QASession, QASessionSummary } from "@/types";

interface RecordSkipData {
  session: QASession;
  summary: QASessionSummary;
}

export async function POST(
  request: NextRequest
): Promise<NextResponse<ApiResponse<RecordSkipData>>> {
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

  const parsed = RecordSkipRequestSchema.safeParse(body);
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

  const { session, questionId } = parsed.data;

  const questionExists = session.questions.some((q) => q.id === questionId);
  if (!questionExists) {
    return NextResponse.json(
      {
        success: false,
        error: { code: "QUESTION_NOT_FOUND", message: `Question ${questionId} not found in session` },
        timestamp,
      },
      { status: 400 }
    );
  }

  const updatedSession = recordSkip(session as QASession, questionId);
  const summary = getSessionSummary(updatedSession, 0);

  return NextResponse.json({ success: true, data: { session: updatedSession, summary }, timestamp });
}
