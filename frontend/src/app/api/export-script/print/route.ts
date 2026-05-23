/**
 * POST /api/export-script/print
 *
 * Returns a complete, print-ready HTML page for a GeneratedScript.
 * The client opens this in a new tab; the page auto-triggers window.print()
 * after Google Fonts (Noto Sans Devanagari) finish loading.
 *
 * This replaces the jsPDF approach for PDF export. jsPDF has no text-shaping
 * engine and cannot render Devanagari / Hindi correctly — it loads the font
 * but outputs disconnected glyphs. The browser's native renderer handles
 * all complex scripts perfectly when the right font is provided.
 */

import { NextRequest, NextResponse } from "next/server";
import { buildPrintHtml } from "@/lib/print-html-builder";
import { ExportScriptRequestSchema } from "@/lib/validators";

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new NextResponse("Invalid JSON body", { status: 400 });
  }

  const parsed = ExportScriptRequestSchema.safeParse(body);
  if (!parsed.success) {
    return new NextResponse(
      `Invalid request: ${parsed.error.issues.map((i) => i.message).join(", ")}`,
      { status: 400 }
    );
  }

  const { script, includeTimestamps } = parsed.data;

  try {
    const html = buildPrintHtml(script, includeTimestamps ?? true);
    return new NextResponse(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        // No caching — script data is user-specific
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return new NextResponse(`HTML generation failed: ${msg}`, { status: 500 });
  }
}
