/**
 * export-builders.ts
 *
 * Pure export builder functions — no Next.js dependencies.
 * Importable by both the API route (src/app/api/export-script/route.ts)
 * and the service layer (src/services/newsforge.service.ts).
 *
 * Each builder accepts a GeneratedScript and export options,
 * and returns a Buffer suitable for file download.
 *
 * PHASE 2 NOTE: This file is rebuilt in Phase 2 to produce the
 * integrated timeline format (segments + script text unified).
 */

import {
  Document,
  Paragraph,
  TextRun,
  AlignmentType,
  Packer,
  BorderStyle,
  Table,
  TableRow,
  TableCell,
  WidthType,
  ShadingType,
} from "docx";
import type { GeneratedScript } from "@/types";
import fs from "fs";
import nodePath from "path";

// ─── Shared helpers ──────────────────────────────────────────────────────────

export function formatGeneratedAt(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}min`;
}

/** Format seconds as "MM:SS" for timeline display. */
export function formatTimeMMSS(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// ─── Professional script elements ────────────────────────────────────────────

const STOP_WORDS = new Set([
  "a","an","the","is","are","was","were","in","on","at","to","of",
  "and","but","for","with","has","have","had","its","it","that",
  "this","from","they","will","been","not","be","by","as","or",
]);

function extractKeywords(text: string, count: number): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z]/g, ""))
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w.toLowerCase()))
    .slice(0, count)
    .map((w) => w.toUpperCase());
}

export function generateSlug(script: GeneratedScript): string {
  const catPart = script.category
    .toUpperCase()
    .replace(/[ /&]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  const keywords = extractKeywords(script.fullText, 3);
  return keywords.length > 0 ? `${catPart}-${keywords.join("-")}` : catPart;
}

export function generateProducerCue(text: string): string {
  const firstSentence = text.split(/[.!?]/)[0]?.trim() ?? text.slice(0, 60);
  return firstSentence.length <= 60 ? firstSentence : firstSentence.slice(0, 57) + "...";
}

export function formatSlugDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return new Date().toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }
}

// ─── Devanagari font loader (PDF only) ───────────────────────────────────────

/**
 * Scans common OS font directories for a TTF file with Devanagari coverage.
 * Returns { base64, name } on success, null if no usable font is found.
 *
 * Windows : Nirmala UI (Win 8+) covers full Unicode including Devanagari.
 * Ubuntu  : Noto Sans if fonts-noto package is installed.
 * macOS   : Kohinoor Devanagari ships with macOS Sierra+.
 */
function loadDevanagariFont(): { base64: string; name: string } | null {
  const candidates = [
    "C:\\Windows\\Fonts\\NirmalaUI.ttf",     // Windows 8+ — full Unicode
    "C:\\Windows\\Fonts\\mangal.ttf",         // Windows — classic Devanagari
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
    "/usr/share/fonts/noto/NotoSans-Regular.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
    "/Library/Fonts/Kohinoor Devanagari.ttf", // macOS
    "/System/Library/Fonts/Supplemental/Kohinoor Devanagari Regular.ttf",
  ];
  for (const p of candidates) {
    try {
      const buf = fs.readFileSync(p);
      return { base64: buf.toString("base64"), name: nodePath.basename(p) };
    } catch { /* not present, try next */ }
  }
  return null;
}

// ─── TXT builder ─────────────────────────────────────────────────────────────

export function buildTxtContent(
  script: GeneratedScript,
  includeSegmentLabels: boolean,
  includeTimestamps: boolean
): string {
  const separator = "─".repeat(50);

  const slug = generateSlug(script);
  const cue = generateProducerCue(script.fullText);
  const date = formatSlugDate(script.generatedAt);

  const header = [
    "NEWSFORGE BROADCAST SCRIPT",
    separator,
    `SLUG     : ${slug}`,
    `DATE     : ${date}`,
    `DURATION : ${formatDuration(script.targetDuration)}`,
    `STATUS   : READY FOR AIR`,
    "",
    `PRODUCER CUE: "${cue}"`,
    separator,
    `Category : ${script.category}`,
    `Duration : ${formatDuration(script.targetDuration)}`,
    `Tone     : ${script.tone}`,
    `Format   : ${script.anchorFormat}`,
    `Language : ${script.language}`,
    `Generated: ${formatGeneratedAt(script.generatedAt)}`,
  ];

  if (includeTimestamps && script.ttsMetadata) {
    header.push(
      `Words    : ${script.ttsMetadata.spokenWordCount}`,
      `Est. dur.: ${script.ttsMetadata.effectiveDurationSeconds}s`,
      `Accuracy : ${script.ttsMetadata.accuracyPercentage}%`
    );
  }

  if (script.timeline && script.clips && script.clips.length > 0) {
    header.push("");
    header.push("BROADCAST TIMELINE");
    header.push(`Total duration : ${script.timeline.totalDurationSeconds.toFixed(1)}s`);
    header.push(`Script reading : ${script.timeline.scriptReadingDurationSeconds.toFixed(1)}s`);
    header.push(`Clips duration : ${script.timeline.clipsDurationSeconds.toFixed(1)}s`);
    header.push(`Clips          : ${script.clips.length}`);
    header.push("");
    for (const seg of script.timeline.segments) {
      const start = seg.startTime.toFixed(1).padStart(6);
      const end = seg.endTime.toFixed(1).padStart(6);
      const type = seg.type.toUpperCase().padEnd(18);
      header.push(`  ${start}s - ${end}s  ${type} ${seg.label}`);
    }
  }

  header.push(separator, "");

  const bodyLines: string[] = [];
  if (includeSegmentLabels) {
    for (const seg of script.segments) {
      bodyLines.push(`[ ${seg.label} ]`, "");
      bodyLines.push(seg.content, "");
    }
  } else {
    bodyLines.push(script.fullText, "");
  }

  const footer = [
    separator,
    `Generated by NewsForge | Words: ${script.wordCount} | Est. duration: ${Math.round(script.estimatedDuration)}s`,
  ];

  return [...header, ...bodyLines, ...footer].join("\n");
}

// ─── DOCX helpers ─────────────────────────────────────────────────────────────

/**
 * Builds a full-width, border-free table with a single solid-coloured header
 * cell.  This is used for segment headers (Anchor On Camera, B-Roll, etc.)
 * instead of paragraph shading, which Word renders inconsistently — shading
 * only covers the text line height and can leave visible gaps between bars.
 * A single-cell Table with solid cell shading fills perfectly to the margins.
 */
function makeDocxHeaderTable(text: string, fillHex: string): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    // Remove all table borders so it looks like a plain coloured bar
    borders: {
      top:    { style: BorderStyle.NONE, size: 0, color: "auto" },
      bottom: { style: BorderStyle.NONE, size: 0, color: "auto" },
      left:   { style: BorderStyle.NONE, size: 0, color: "auto" },
      right:  { style: BorderStyle.NONE, size: 0, color: "auto" },
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.SOLID, fill: fillHex, color: fillHex },
            // Cell padding (twips: 1/1440 inch).  100 top/bot ≈ 1.8 mm.
            margins: { top: 100, bottom: 100, left: 160, right: 160 },
            // Remove cell borders too
            borders: {
              top:    { style: BorderStyle.NONE, size: 0, color: "auto" },
              bottom: { style: BorderStyle.NONE, size: 0, color: "auto" },
              left:   { style: BorderStyle.NONE, size: 0, color: "auto" },
              right:  { style: BorderStyle.NONE, size: 0, color: "auto" },
            },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text,
                    bold: true,
                    color: "FFFFFF",
                    font: "Arial",
                    size: 18,   // 9 pt
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

// ─── DOCX builder ─────────────────────────────────────────────────────────────

export async function buildDocx(
  script: GeneratedScript,
  _includeSegmentLabels: boolean,
  includeTimestamps: boolean
): Promise<Buffer> {
  const hasTimeline =
    script.timeline != null &&
    script.clips != null &&
    script.clips.length > 0;

  const slug = generateSlug(script);
  const date = formatSlugDate(script.generatedAt);
  const cue = generateProducerCue(script.fullText);

  // ── Slug / professional header paragraphs ─────────────────────────────
  const slugParagraphs: Paragraph[] = [
    new Paragraph({
      spacing: { after: 80 },
      children: [
        new TextRun({ text: `SLUG: ${slug}`, bold: true, size: 20, font: "Arial", color: "000000" }),
      ],
    }),
    new Paragraph({
      spacing: { after: 80 },
      children: [
        new TextRun({ text: `DATE: ${date}`, size: 18, font: "Arial", color: "333333" }),
        new TextRun({ text: `   DURATION: ${formatDuration(script.targetDuration)}`, size: 18, font: "Arial", color: "333333" }),
        new TextRun({ text: `   STATUS: READY FOR AIR`, bold: true, size: 18, font: "Arial", color: "000000" }),
      ],
    }),
    new Paragraph({
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: `PRODUCER CUE: "${cue}"`,
          // Don't italicise if cue contains Devanagari — italic on Hindi fonts looks broken
          italics: !/[ऀ-ॿ]/.test(cue),
          size: 18,
          font: "Arial",
          color: "555555",
        }),
      ],
    }),
  ];

  // ── Technical rundown ──────────────────────────────────────────────────
  const rundownLines: string[] = [
    `TOTAL TIME: ${formatDuration(script.targetDuration)}`,
    `WORDS: ${script.wordCount}`,
    `LANGUAGE: ${script.language.toUpperCase()}`,
    ...(script.ttsMetadata ? [`ACCURACY: ${script.ttsMetadata.accuracyPercentage}%`] : []),
  ];

  if (hasTimeline && script.timeline) {
    rundownLines.push(
      `ANCHOR: ${script.timeline.scriptReadingDurationSeconds.toFixed(1)}s`,
      `CLIPS: ${script.clips!.length} (${script.timeline.clipsDurationSeconds.toFixed(1)}s)`
    );
  }

  const rundownParagraph = new Paragraph({
    spacing: { after: 0 },
    border: {
      bottom: { color: "BBBBBB", space: 1, style: BorderStyle.SINGLE, size: 6 },
    },
    children: rundownLines.map((line, i) =>
      new TextRun({
        text: (i > 0 ? "   " : "") + line,
        font: "Courier New",
        size: 16,
        color: "333333",
      })
    ),
  });

  // ── Title ──────────────────────────────────────────────────────────────
  const titleParagraph = new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 100, before: 200 },
    children: [
      new TextRun({ text: "NewsForge Broadcast Script", bold: true, size: 36, font: "Arial" }),
    ],
  });

  const categoryParagraph = new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 100 },
    children: [
      new TextRun({ text: script.category.toUpperCase(), bold: true, size: 18, color: "B91C1C", font: "Arial", allCaps: true }),
    ],
  });

  const metaParts = [
    formatDuration(script.targetDuration),
    script.tone,
    script.anchorFormat,
    script.language.toUpperCase(),
    formatGeneratedAt(script.generatedAt),
    ...(includeTimestamps && script.ttsMetadata
      ? [`${script.ttsMetadata.spokenWordCount} words · ${script.ttsMetadata.effectiveDurationSeconds}s`]
      : []),
  ].join("  ·  ");

  const metaParagraph = new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 160 },
    border: { bottom: { color: "B91C1C", space: 4, style: BorderStyle.SINGLE, size: 8 } },
    children: [new TextRun({ text: metaParts, size: 16, color: "888888", font: "Arial" })],
  });

  const topRule = new Paragraph({
    spacing: { after: 160 },
    border: { bottom: { color: "BBBBBB", space: 1, style: BorderStyle.SINGLE, size: 6 } },
    children: [],
  });

  // ── Body content: integrated timeline or plain paragraphs ─────────────
  // Mixed array — segments produce both Paragraphs (script text, clip details)
  // and Tables (full-width coloured header bars).
  const body: (Paragraph | Table)[] = [];

  if (hasTimeline && script.timeline) {
    // Track clip number counter
    let clipCounter = 0;

    for (const seg of script.timeline.segments) {
      const isAnchor =
        seg.type === "anchor-oncamera" || seg.type === "anchor-narration";
      const startFmt = formatTimeMMSS(seg.startTime);
      const endFmt = formatTimeMMSS(seg.endTime);

      if (isAnchor) {
        const fillColor = seg.type === "anchor-oncamera" ? "0F2744" : "1A3D6C";
        const headerText =
          seg.type === "anchor-oncamera"
            ? `[${startFmt} — ${endFmt}]   ANCHOR — ON CAMERA`
            : `[${startFmt} — ${endFmt}]   ANCHOR — NARRATION`;

        // Small spacer before each header (like margin-top in the PDF)
        body.push(new Paragraph({ spacing: { before: 200, after: 0 }, children: [] }));
        // Full-width coloured header bar via Table
        body.push(makeDocxHeaderTable(headerText, fillColor));

        // Script text — use Arial so Word auto-substitutes Nirmala UI
        // for Devanagari characters (Courier New has no Hindi glyphs).
        if (seg.scriptText) {
          body.push(
            new Paragraph({
              spacing: { after: 120, line: 360 },
              indent: { left: 360 },
              children: [
                new TextRun({
                  text: seg.scriptText,
                  font: "Arial",
                  size: 24,
                  color: "0A0A0A",
                }),
              ],
            })
          );
        }
      } else {
        // Clip segment
        clipCounter += 1;
        const clipN = clipCounter;
        const clipLabel =
          seg.type === "broll"
            ? `B-ROLL CLIP ${clipN}`
            : seg.type === "sot"
            ? `SOT CLIP ${clipN}`
            : `PACKAGE ${clipN}`;

        const fillColor =
          seg.type === "broll" ? "0A4058" : seg.type === "sot" ? "0D4030" : "693200";
        const innerText =
          seg.type === "broll"
            ? `INSERT CLIP ${clipN} HERE`
            : seg.type === "sot"
            ? "[ INTERVIEW CLIP — ANCHOR SILENT ]"
            : "[ REPORTER PACKAGE PLAYS ]";

        body.push(new Paragraph({ spacing: { before: 200, after: 0 }, children: [] }));
        body.push(
          makeDocxHeaderTable(
            `← INSERT ${clipLabel} →   [${startFmt} — ${endFmt}]`,
            fillColor
          )
        );

        body.push(
          new Paragraph({
            spacing: { after: 0 },
            indent: { left: 360 },
            children: [
              new TextRun({
                text: innerText,
                italics: true,
                font: "Arial",
                size: 20,
                color: "333333",
              }),
            ],
          })
        );

        if (seg.label) {
          body.push(
            new Paragraph({
              spacing: { after: 0 },
              indent: { left: 360 },
              children: [
                new TextRun({ text: seg.label, font: "Arial", size: 18, color: "555555" }),
              ],
            })
          );
        }

        body.push(
          new Paragraph({
            spacing: { after: 120 },
            indent: { left: 360 },
            border: { left: { color: "BBBBBB", space: 6, style: BorderStyle.SINGLE, size: 12 } },
            children: [
              new TextRun({
                text: `${seg.durationSeconds} seconds`,
                font: "Arial",
                size: 18,
                color: "777777",
              }),
            ],
          })
        );
      }
    }

    // Production summary table (uses makeDocxHeaderTable for its header row)
    const tl = script.timeline;
    const clips = script.clips!;

    const summaryRows = [
      ["Script Reading Time", `${Math.round(tl.scriptReadingDurationSeconds)}s`],
      ["Total Clips",         `${clips.length}`],
      ["Total Clip Time",     `${Math.round(tl.clipsDurationSeconds)}s`],
      ["Final Broadcast Length", `${Math.round(tl.totalDurationSeconds)}s`],
    ].map(
      ([label, value]) =>
        new TableRow({
          children: [
            new TableCell({
              borders: {
                top:    { style: BorderStyle.NONE, size: 0, color: "auto" },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: "EEEEEE" },
                left:   { style: BorderStyle.NONE, size: 0, color: "auto" },
                right:  { style: BorderStyle.NONE, size: 0, color: "auto" },
              },
              children: [
                new Paragraph({
                  spacing: { before: 80, after: 80 },
                  indent: { left: 120 },
                  children: [new TextRun({ text: label, font: "Arial", size: 18, color: "222222" })],
                }),
              ],
            }),
            new TableCell({
              borders: {
                top:    { style: BorderStyle.NONE, size: 0, color: "auto" },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: "EEEEEE" },
                left:   { style: BorderStyle.NONE, size: 0, color: "auto" },
                right:  { style: BorderStyle.NONE, size: 0, color: "auto" },
              },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 80, after: 80 },
                  indent: { right: 120 },
                  children: [new TextRun({ text: value, bold: true, font: "Courier New", size: 18, color: "000000" })],
                }),
              ],
            }),
          ],
        })
    );

    const summaryTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top:    { style: BorderStyle.NONE, size: 0, color: "auto" },
        bottom: { style: BorderStyle.NONE, size: 0, color: "auto" },
        left:   { style: BorderStyle.NONE, size: 0, color: "auto" },
        right:  { style: BorderStyle.NONE, size: 0, color: "auto" },
      },
      rows: summaryRows,
    });

    body.push(new Paragraph({ spacing: { before: 320, after: 0 }, children: [] }));
    body.push(makeDocxHeaderTable("PRODUCTION SUMMARY", "B91C1C"));
    body.push(summaryTable);

    // ── Footer ─────────────────────────────────────────────────────────
    const footerText = `Generated by NewsForge  ·  ${script.wordCount} words  ·  Est. ${Math.round(script.estimatedDuration)}s`;
    const doc = new Document({
      sections: [
        {
          properties: {},
          children: [
            titleParagraph,
            categoryParagraph,
            metaParagraph,
            topRule,
            ...slugParagraphs,
            rundownParagraph,
            new Paragraph({ spacing: { after: 100 }, children: [] }),
            ...body,
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 400 },
              border: { top: { color: "BBBBBB", space: 1, style: BorderStyle.SINGLE, size: 6 } },
              children: [new TextRun({ text: footerText, size: 14, color: "999999" })],
            }),
          ],
        },
      ],
    });

    return Buffer.from(await Packer.toBuffer(doc));
  }

  // ── Anchor-only (no timeline) — original format ────────────────────────
  const scriptParas = script.fullText
    .split("\n\n")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const lastIdx = scriptParas.length - 1;
  const scriptParagraphs = scriptParas.map((para, idx) => {
    const isSignoff = idx === lastIdx;
    return new Paragraph({
      spacing: { line: 360, after: isSignoff ? 0 : 240 },
      ...(isSignoff
        ? { border: { top: { color: "DDDDDD", space: 1, style: BorderStyle.SINGLE, size: 6 } } }
        : {}),
      children: [
        new TextRun({
          text: para,
          font: "Arial",
          size: 24,
          // Don't italicise if the sign-off contains non-Latin characters —
          // italic rendering of Devanagari in Word looks broken.
          italics: isSignoff && !/[^ -ɏ]/.test(para),
          color: isSignoff ? "555555" : "0A0A0A",
        }),
      ],
    });
  });

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          titleParagraph,
          categoryParagraph,
          metaParagraph,
          topRule,
          ...slugParagraphs,
          rundownParagraph,
          new Paragraph({ spacing: { after: 160 }, children: [] }),
          ...scriptParagraphs,
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 400 },
            border: { top: { color: "BBBBBB", space: 1, style: BorderStyle.SINGLE, size: 6 } },
            children: [
              new TextRun({
                text: `Generated by NewsForge  ·  ${script.wordCount} words  ·  Est. ${Math.round(script.estimatedDuration)}s`,
                size: 14,
                color: "999999",
              }),
            ],
          }),
        ],
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

// ─── PDF builder ─────────────────────────────────────────────────────────────

export async function buildPdf(
  script: GeneratedScript,
  _includeSegmentLabels: boolean,
  includeTimestamps: boolean
): Promise<Buffer> {
  const { jsPDF } = await import("jspdf");
  // ── Font setup: load a system Unicode font when script contains Devanagari ──
  // jsPDF's built-in fonts (Helvetica/Courier) are Latin-only.
  // Without a custom font, Hindi text renders as garbage characters.
  const hasDevanagari = /[ऀ-ॿ]/.test(script.fullText);
  let unicodeFontLoaded = false;
  const UFONT = "UniFont";

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  if (hasDevanagari) {
    const fd = loadDevanagariFont();
    if (fd) {
      try {
        doc.addFileToVFS(fd.name, fd.base64);
        doc.addFont(fd.name, UFONT, "normal");
        unicodeFontLoaded = true;
      } catch { /* fall through — will render with Latin fallback */ }
    }
  }

  // Font helpers — when a Unicode font is loaded, use it everywhere so that
  // Devanagari text never hits the Latin-only built-in fonts.
  const fH  = (bold = false) => unicodeFontLoaded ? doc.setFont(UFONT, "normal") : doc.setFont("helvetica", bold ? "bold" : "normal");
  const fHI = ()             => unicodeFontLoaded ? doc.setFont(UFONT, "normal") : doc.setFont("helvetica", "italic");
  const fC  = (bold = false) => unicodeFontLoaded ? doc.setFont(UFONT, "normal") : doc.setFont("courier",   bold ? "bold" : "normal");

  // RGB color palette matching the DOCX design
  const rgb = (hex: string): [number, number, number] => [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
  const COL = {
    NF_RED:     rgb("B91C1C"),
    ANCHOR_ON:  rgb("0F2744"),
    ANCHOR_NAR: rgb("1A3D6C"),
    BROLL:      rgb("0A4058"),
    SOT:        rgb("0D4030"),
    PACKAGE:    rgb("693200"),
    WHITE:      [255, 255, 255] as [number,number,number],
    NEAR_BLACK: [20,  20,  20 ] as [number,number,number],
    DARK_GRAY:  [60,  60,  60 ] as [number,number,number],
    MID_GRAY:   [110, 110, 110] as [number,number,number],
    LIGHT_GRAY: [160, 160, 160] as [number,number,number],
    RULE:       [210, 210, 210] as [number,number,number],
  };
  const fill = (c: [number,number,number]) => doc.setFillColor(c[0], c[1], c[2]);
  const tc   = (c: [number,number,number]) => doc.setTextColor(c[0], c[1], c[2]);
  const dc   = (c: [number,number,number]) => doc.setDrawColor(c[0], c[1], c[2]);

  const pageWidth = 210;
  const marginLeft = 18;
  const marginRight = 18;
  const marginTop = 20;
  const contentWidth = pageWidth - marginLeft - marginRight;
  const pageHeight = 297;
  const footerY = pageHeight - 10;
  const usableBottom = pageHeight - 20;

  function newPage(): number {
    doc.addPage();
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageWidth, pageHeight, "F");
    return marginTop;
  }

  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, pageHeight, "F");

  let yPos = marginTop;

  const slug = generateSlug(script);
  const date = formatSlugDate(script.generatedAt);
  const cue = generateProducerCue(script.fullText);

  // ── Title ─────────────────────────────────────────────────────────────
  fH(true); doc.setFontSize(18); tc(COL.NEAR_BLACK);
  doc.text("NewsForge Broadcast Script", pageWidth / 2, yPos, { align: "center" });
  yPos += 3;
  // Red accent rule under title
  dc(COL.NF_RED); doc.setLineWidth(0.8);
  doc.line(marginLeft + contentWidth * 0.25, yPos, pageWidth - marginRight - contentWidth * 0.25, yPos);
  yPos += 4;

  fH(true); doc.setFontSize(8); tc(COL.NF_RED);
  doc.text(script.category.toUpperCase(), pageWidth / 2, yPos, { align: "center" });
  yPos += 5;

  const metaLine = [
    formatDuration(script.targetDuration),
    script.tone,
    script.anchorFormat,
    script.language.toUpperCase(),
  ].join("  ·  ");
  fH(); doc.setFontSize(8); tc(COL.MID_GRAY);
  doc.text(metaLine, pageWidth / 2, yPos, { align: "center" });
  yPos += 4.5;

  if (includeTimestamps && script.ttsMetadata) {
    const timingLine = `${script.ttsMetadata.spokenWordCount} words  ·  ${script.ttsMetadata.effectiveDurationSeconds}s  ·  ${script.ttsMetadata.accuracyPercentage}% accuracy`;
    doc.text(timingLine, pageWidth / 2, yPos, { align: "center" });
    yPos += 4.5;
  }

  fH(); doc.setFontSize(7); tc(COL.LIGHT_GRAY);
  doc.text(`Generated: ${formatGeneratedAt(script.generatedAt)}`, pageWidth / 2, yPos, { align: "center" });
  yPos += 4;

  // ── Top rule ──────────────────────────────────────────────────────────
  dc(COL.RULE); doc.setLineWidth(0.4);
  doc.line(marginLeft, yPos, pageWidth - marginRight, yPos);
  yPos += 5;

  // ── Slug block ────────────────────────────────────────────────────────
  fH(true); doc.setFontSize(9); tc(COL.NEAR_BLACK);
  doc.text(`SLUG: ${slug}`, marginLeft, yPos);
  yPos += 4.5;

  fH(); doc.setFontSize(8); tc(COL.DARK_GRAY);
  doc.text(`DATE: ${date}     DURATION: ${formatDuration(script.targetDuration)}     STATUS: READY FOR AIR`, marginLeft, yPos);
  yPos += 4.5;

  fHI(); doc.setFontSize(8); tc(COL.MID_GRAY);
  doc.text(`PRODUCER CUE: "${cue}"`, marginLeft, yPos);
  yPos += 4;

  // ── Technical rundown ─────────────────────────────────────────────────
  const hasTimeline =
    script.timeline != null && script.clips != null && script.clips.length > 0;

  fC(); doc.setFontSize(7.5); tc(COL.DARK_GRAY);

  let rundown = `TOTAL TIME: ${formatDuration(script.targetDuration)}   WORDS: ${script.wordCount}   LANG: ${script.language.toUpperCase()}`;
  if (script.ttsMetadata) rundown += `   ACCURACY: ${script.ttsMetadata.accuracyPercentage}%`;
  if (hasTimeline && script.timeline) {
    rundown += `   ANCHOR: ${script.timeline.scriptReadingDurationSeconds.toFixed(0)}s`;
    rundown += `   CLIPS: ${script.clips!.length} (${script.timeline.clipsDurationSeconds.toFixed(0)}s)`;
  }
  doc.text(rundown, marginLeft, yPos);
  yPos += 3;

  // ── Rule after header block ────────────────────────────────────────────
  dc(COL.RULE); doc.setLineWidth(0.4);
  doc.line(marginLeft, yPos, pageWidth - marginRight, yPos);
  yPos += 5;

  // ─────────────────────────────────────────────────────────────────────
  // INTEGRATED TIMELINE (when clips are present)
  // ─────────────────────────────────────────────────────────────────────

  if (hasTimeline && script.timeline) {
    let clipCounter = 0;

    for (const seg of script.timeline.segments) {
      const isAnchor =
        seg.type === "anchor-oncamera" || seg.type === "anchor-narration";
      const startFmt = formatTimeMMSS(seg.startTime);
      const endFmt = formatTimeMMSS(seg.endTime);

      // Estimate block height before rendering to check page break
      const anchorLines = isAnchor && seg.scriptText
        ? doc.splitTextToSize(seg.scriptText, contentWidth - 8)
        : [];
      const blockHeight = 10 + (isAnchor ? anchorLines.length * 6.5 + 4 : 22);

      if (yPos + blockHeight > usableBottom) {
        yPos = newPage();
        fH(); doc.setFontSize(8); tc(COL.DARK_GRAY);
      }

      if (isAnchor) {
        // ── Coloured header bar ───────────────────────────────────────
        fill(seg.type === "anchor-oncamera" ? COL.ANCHOR_ON : COL.ANCHOR_NAR);
        doc.rect(marginLeft, yPos, contentWidth, 8, "F");

        fC(true); doc.setFontSize(8); tc(COL.WHITE);
        const headerLabel =
          seg.type === "anchor-oncamera"
            ? "ANCHOR — ON CAMERA"
            : "ANCHOR NARRATES OVER FOOTAGE";
        doc.text(`[${startFmt} — ${endFmt}]  ${headerLabel}`, marginLeft + 2, yPos + 5.5);
        yPos += 9;

        // ── Script text ────────────────────────────────────────────────
        if (seg.scriptText) {
          fC(); doc.setFontSize(11); tc(COL.NEAR_BLACK);
          const lines = doc.splitTextToSize(seg.scriptText, contentWidth - 8);
          doc.text(lines, marginLeft + 4, yPos);
          yPos += lines.length * 6.5 + 5;
        }
      } else {
        // ── Clip segment ───────────────────────────────────────────────
        clipCounter += 1;
        const clipN = clipCounter;

        fill(seg.type === "broll" ? COL.BROLL : seg.type === "sot" ? COL.SOT : COL.PACKAGE);
        doc.rect(marginLeft, yPos, contentWidth, 8, "F");

        fC(true); doc.setFontSize(8); tc(COL.WHITE);
        const clipTypeLabel =
          seg.type === "broll"
            ? `B-ROLL CLIP ${clipN}`
            : seg.type === "sot"
            ? `SOT CLIP ${clipN}`
            : `PACKAGE ${clipN}`;
        doc.text(
          `[${startFmt} — ${endFmt}]  ← INSERT ${clipTypeLabel} →`,
          marginLeft + 2,
          yPos + 5.5
        );
        yPos += 9;

        // Dashed placeholder box
        const boxH = 22;
        dc(COL.LIGHT_GRAY); doc.setLineWidth(0.4);
        try { (doc as any).setLineDashPattern([2, 1.5], 0); } catch { /* noop */ }
        doc.rect(marginLeft, yPos, contentWidth, boxH);
        try { (doc as any).setLineDashPattern([], 0); } catch { /* noop */ }

        const innerLabel =
          seg.type === "broll"
            ? `INSERT CLIP ${clipN} HERE`
            : seg.type === "sot"
            ? "[ INTERVIEW CLIP — ANCHOR SILENT ]"
            : "[ REPORTER PACKAGE PLAYS ]";

        fH(true); doc.setFontSize(11); tc(COL.MID_GRAY);
        doc.text(innerLabel, pageWidth / 2, yPos + 7, { align: "center" });

        if (seg.label) {
          fH(); doc.setFontSize(9); tc(COL.LIGHT_GRAY);
          const descLines = doc.splitTextToSize(seg.label, contentWidth - 8);
          doc.text(descLines, pageWidth / 2, yPos + 13, { align: "center" });
        }

        fH(); doc.setFontSize(9); tc(COL.LIGHT_GRAY);
        doc.text(`${seg.durationSeconds} seconds`, pageWidth / 2, yPos + 19, { align: "center" });
        yPos += boxH + 5;
      }
    }

    // ── Production summary box ─────────────────────────────────────────
    const tl = script.timeline;
    const clips = script.clips!;
    const sumH = 28;

    if (yPos + sumH + 10 > usableBottom) yPos = newPage();

    yPos += 4;
    // Red header bar for production summary
    fill(COL.NF_RED);
    doc.rect(marginLeft, yPos, contentWidth, 8, "F");
    fH(true); doc.setFontSize(8.5); tc(COL.WHITE);
    doc.text("PRODUCTION SUMMARY", marginLeft + 3, yPos + 5.5);
    yPos += 8;

    dc(COL.RULE); doc.setLineWidth(0.4);
    doc.rect(marginLeft, yPos, contentWidth, sumH - 8);

    const labels = ["Script Reading Time", "Clips", "Total Clip Time", "Final Broadcast Length"];
    const values = [
      `${Math.round(tl.scriptReadingDurationSeconds)}s`,
      `${clips.length} clip${clips.length !== 1 ? "s" : ""}`,
      `${Math.round(tl.clipsDurationSeconds)}s`,
      `${Math.round(tl.totalDurationSeconds)}s`,
    ];

    fH(); doc.setFontSize(8); tc(COL.DARK_GRAY);
    for (let i = 0; i < labels.length; i++) {
      const rowY = yPos + 5 + i * 4.5;
      doc.text(labels[i], marginLeft + 4, rowY);
      fC(); tc(COL.NEAR_BLACK);
      doc.text(values[i], marginLeft + contentWidth - 4, rowY, { align: "right" });
      fH(); tc(COL.DARK_GRAY);
    }
    yPos += sumH - 8 + 5;

  } else {
    // ─────────────────────────────────────────────────────────────────
    // ANCHOR-ONLY (no timeline) — existing paragraph format
    // ─────────────────────────────────────────────────────────────────
    const paragraphs = script.fullText
      .split("\n\n")
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    const lineHeightMm = 6.5;
    const paragraphGap = 5;
    const lastIdx = paragraphs.length - 1;

    for (let i = 0; i < paragraphs.length; i++) {
      const para = paragraphs[i];
      const isSignoff = i === lastIdx;

      if (isSignoff) { fHI(); } else { fC(); }
      doc.setFontSize(11);
      tc(isSignoff ? COL.MID_GRAY : COL.NEAR_BLACK);

      const lines = doc.splitTextToSize(para, contentWidth);
      const blockHeight = lines.length * lineHeightMm;

      if (yPos + blockHeight > usableBottom) {
        yPos = newPage();
        if (isSignoff) { fHI(); } else { fC(); }
        doc.setFontSize(11);
        tc(isSignoff ? COL.MID_GRAY : COL.NEAR_BLACK);
      }

      if (isSignoff && i > 0) {
        yPos += 2;
        dc(COL.RULE); doc.setLineWidth(0.3);
        doc.line(marginLeft, yPos, pageWidth - marginRight, yPos);
        yPos += 4;
      }

      doc.text(lines, marginLeft, yPos);
      yPos += blockHeight + paragraphGap;
    }
  }

  // ── Footer rule + text on every page ─────────────────────────────────
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    fH(); doc.setFontSize(7); tc(COL.LIGHT_GRAY);
    dc(COL.RULE); doc.setLineWidth(0.3);
    doc.line(marginLeft, footerY - 4, pageWidth - marginRight, footerY - 4);
    doc.text(
      `NewsForge  ·  ${script.wordCount} words  ·  Est. ${Math.round(script.estimatedDuration)}s  ·  Page ${i} / ${totalPages}`,
      pageWidth / 2,
      footerY,
      { align: "center" }
    );
  }

  const arrayBuffer = doc.output("arraybuffer");
  return Buffer.from(arrayBuffer);
}
