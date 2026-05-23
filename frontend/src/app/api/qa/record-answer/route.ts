/**
 * POST /api/qa/record-answer
 *
 * Records a user's answer to a single Q&A question.
 * Returns the updated session and a recalculated summary.
 */

import { NextRequest, NextResponse } from "next/server";
import { RecordAnswerRequestSchema } from "@/lib/validators";
import { recordAnswer, getSessionSummary } from "@/services/qa-engine";
import type { ApiResponse, QASession, QASessionSummary } from "@/types";

interface RecordAnswerData {
  session: QASession;
  summary: QASessionSummary;
}

export async function POST(
  request: NextRequest
): Promise<NextResponse<ApiResponse<RecordAnswerData>>> {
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

  const parsed = RecordAnswerRequestSchema.safeParse(body);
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

  const { session, questionId, answer } = parsed.data;

  // Validate the question exists in this session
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

  const updatedSession = recordAnswer(session as QASession, questionId, answer);
  // Use 0 for completenessScore — frontend tracks the original score from generation
  const summary = getSessionSummary(updatedSession, 0);

  return NextResponse.json({
    success: true,
    data: { session: updatedSession, summary },
    timestamp,
  });
}
