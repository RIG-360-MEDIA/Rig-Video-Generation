/**
 * POST /api/upload-document
 *
 * Accepts a multipart form upload of a PDF, DOCX, or TXT file.
 * Extracts plain text and returns it along with file metadata.
 *
 * Request: multipart/form-data with field "file"
 * Response: { extractedText, fileName, fileType, charCount }
 *
 * Max file size: 5 MB (enforced client-side and here).
 */

import { NextRequest, NextResponse } from "next/server";

// ─── Constants ─────────────────────────────────────────────────────────────

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_TYPES = ["pdf", "docx", "txt"] as const;
type AllowedFileType = (typeof ALLOWED_TYPES)[number];

// ─── Helpers ───────────────────────────────────────────────────────────────

function getFileType(fileName: string): AllowedFileType | null {
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "txt") return "txt";
  return null;
}

async function extractFromPdf(buffer: Buffer): Promise<string> {
  // pdf-parse v2 uses a class-based API (PDFParse, not a default function).
  // Dynamic import keeps the module server-only.
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: buffer });
  const result = await parser.getText();
  return result.text?.trim() ?? "";
}

async function extractFromDocx(buffer: Buffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer });
  return result.value?.trim() ?? "";
}

function extractFromTxt(buffer: Buffer): string {
  return buffer.toString("utf-8").trim();
}

// ─── Route handler ─────────────────────────────────────────────────────────

export async function POST(
  request: NextRequest
): Promise<NextResponse> {
  const timestamp = new Date().toISOString();

  // ── Parse multipart body ──────────────────────────────────────────────
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "INVALID_FORM", message: "Could not parse multipart form data" }, timestamp },
      { status: 400 }
    );
  }

  const fileEntry = formData.get("file");
  if (!fileEntry || typeof fileEntry === "string") {
    return NextResponse.json(
      { success: false, error: { code: "MISSING_FILE", message: "No file provided. Send a 'file' field in the form." }, timestamp },
      { status: 400 }
    );
  }

  const file = fileEntry as File;
  const fileName = file.name ?? "upload";
  const fileType = getFileType(fileName);

  if (!fileType) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "UNSUPPORTED_FILE_TYPE",
          message: `Unsupported file type. Allowed: ${ALLOWED_TYPES.join(", ")}`,
        },
        timestamp,
      },
      { status: 415 }
    );
  }

  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "FILE_TOO_LARGE",
          message: `File exceeds the 5 MB limit (received ${(file.size / 1024 / 1024).toFixed(1)} MB).`,
        },
        timestamp,
      },
      { status: 413 }
    );
  }

  // ── Extract text ──────────────────────────────────────────────────────
  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  let extractedText = "";
  try {
    if (fileType === "pdf") {
      extractedText = await extractFromPdf(buffer);
    } else if (fileType === "docx") {
      extractedText = await extractFromDocx(buffer);
    } else {
      extractedText = extractFromTxt(buffer);
    }
  } catch (err) {
    console.error("[upload-document] Extraction error:", err);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "EXTRACTION_FAILED",
          message: `Could not extract text from ${fileType.toUpperCase()} file. Make sure the file is not password-protected or corrupted.`,
        },
        timestamp,
      },
      { status: 422 }
    );
  }

  if (!extractedText || extractedText.length < 10) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "EMPTY_DOCUMENT",
          message: "The uploaded document appears to be empty or contains no readable text.",
        },
        timestamp,
      },
      { status: 422 }
    );
  }

  // ── Truncate to 10 000 chars (matches TextInput.content max) ─────────
  const truncated = extractedText.length > 10000;
  const finalText = truncated ? extractedText.slice(0, 10000) : extractedText;

  return NextResponse.json({
    success: true,
    data: {
      extractedText: finalText,
      fileName,
      fileType,
      charCount: finalText.length,
      truncated,
    },
    timestamp,
  });
}
