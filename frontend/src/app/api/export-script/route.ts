/**
 * POST /api/export-script
 *
 * Generates a downloadable file (docx, pdf, or txt) from a GeneratedScript.
 * Returns a base64-encoded file string for client-side download triggering.
 *
 * Build logic lives in src/lib/export-builders.ts — no business logic here.
 */

import { NextRequest, NextResponse } from "next/server";
import { ExportScriptRequestSchema } from "@/lib/validators";
import { buildTxtContent, buildDocx, buildPdf } from "@/lib/export-builders";
import type { ApiResponse, ExportScriptResponse } from "@/types";
import type { GeneratedScript } from "@/types";

export async function POST(
  request: NextRequest
): Promise<NextResponse<ApiResponse<ExportScriptResponse>>> {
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

  const parsed = ExportScriptRequestSchema.safeParse(body);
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

  const { script, format, includeSegmentLabels, includeTimestamps } = parsed.data;

  try {
    let fileBase64: string;
    let fileName: string;
    let mimeType: string;

    if (format === "txt") {
      const content = buildTxtContent(script as GeneratedScript, includeSegmentLabels, includeTimestamps);
      fileBase64 = Buffer.from(content, "utf-8").toString("base64");
      fileName = `newsforge-script-${script.id}.txt`;
      mimeType = "text/plain";
    } else if (format === "docx") {
      const buffer = await buildDocx(script as GeneratedScript, includeSegmentLabels, includeTimestamps);
      fileBase64 = buffer.toString("base64");
      fileName = `newsforge-script-${script.id}.docx`;
      mimeType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    } else {
      const buffer = await buildPdf(script as GeneratedScript, includeSegmentLabels, includeTimestamps);
      fileBase64 = buffer.toString("base64");
      fileName = `newsforge-script-${script.id}.pdf`;
      mimeType = "application/pdf";
    }

    const fileSizeBytes = Buffer.from(fileBase64, "base64").length;

    return NextResponse.json({
      success: true,
      data: { fileBase64, fileName, mimeType, fileSizeBytes },
      timestamp,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Export failed";
    return NextResponse.json(
      { success: false, error: { code: "EXPORT_FAILED", message }, timestamp },
      { status: 500 }
    );
  }
}
