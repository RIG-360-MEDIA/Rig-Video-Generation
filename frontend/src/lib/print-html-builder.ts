/**
 * print-html-builder.ts
 *
 * Builds a complete, print-ready HTML page from a GeneratedScript.
 * Returned by POST /api/export-script/print and opened in a new tab.
 *
 * Why HTML-to-print instead of jsPDF:
 *   jsPDF has no text-shaping engine — it cannot render Devanagari (Hindi),
 *   Arabic, or any script that requires glyph substitution / ligature rules.
 *   The browser's renderer DOES handle shaping correctly via the OS layout
 *   engine.  We load Noto Sans Devanagari from Google Fonts so the output
 *   is beautiful even before saving as PDF.
 */

import type { GeneratedScript } from "@/types";
import {
  formatGeneratedAt,
  formatDuration,
  formatTimeMMSS,
  generateSlug,
  generateProducerCue,
  formatSlugDate,
} from "./export-builders";

// ─── HTML entity escaping ──────────────────────────────────────────────────

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ─── Main builder ──────────────────────────────────────────────────────────

export function buildPrintHtml(
  script: GeneratedScript,
  includeTimestamps: boolean
): string {
  const slug        = generateSlug(script);
  const date        = formatSlugDate(script.generatedAt);
  const cue         = generateProducerCue(script.fullText);
  const duration    = formatDuration(script.targetDuration);
  const generatedAt = formatGeneratedAt(script.generatedAt);

  const metaParts: string[] = [
    duration,
    script.tone,
    script.anchorFormat,
    script.language.toUpperCase(),
  ];
  if (includeTimestamps && script.ttsMetadata) {
    metaParts.push(
      `${script.ttsMetadata.spokenWordCount} words · ` +
      `${script.ttsMetadata.effectiveDurationSeconds}s · ` +
      `${script.ttsMetadata.accuracyPercentage}% accuracy`
    );
  }
  const metaLine = metaParts.join("  ·  ");

  const rundownParts: string[] = [
    `TOTAL TIME: ${duration}`,
    `WORDS: ${script.wordCount}`,
    `LANG: ${script.language.toUpperCase()}`,
    ...(script.ttsMetadata ? [`ACCURACY: ${script.ttsMetadata.accuracyPercentage}%`] : []),
  ];

  const hasTimeline =
    script.timeline != null &&
    script.clips   != null &&
    script.clips.length > 0;

  if (hasTimeline && script.timeline) {
    rundownParts.push(
      `ANCHOR: ${script.timeline.scriptReadingDurationSeconds.toFixed(1)}s`,
      `CLIPS: ${script.clips!.length} (${script.timeline.clipsDurationSeconds.toFixed(1)}s)`
    );
  }

  // ── Segment blocks ───────────────────────────────────────────────────────
  let segmentsHtml = "";
  let clipCounter  = 0;

  if (hasTimeline && script.timeline) {
    for (const seg of script.timeline.segments) {
      const startFmt  = formatTimeMMSS(seg.startTime);
      const endFmt    = formatTimeMMSS(seg.endTime);
      const timeLabel = `[${startFmt} — ${endFmt}]`;
      const isAnchor  = seg.type === "anchor-oncamera" || seg.type === "anchor-narration";

      if (isAnchor) {
        const cls  = seg.type === "anchor-oncamera" ? "seg-anchor-on" : "seg-anchor-nar";
        const label = seg.type === "anchor-oncamera"
          ? "ANCHOR — ON CAMERA"
          : "ANCHOR — NARRATION";

        segmentsHtml += `<div class="seg-header ${cls}">${esc(timeLabel)}&emsp;${esc(label)}</div>\n`;
        if (seg.scriptText) {
          segmentsHtml += `<div class="script-text">${esc(seg.scriptText).replace(/\n/g, "<br>")}</div>\n`;
        }
      } else {
        clipCounter += 1;
        const n         = clipCounter;
        const typeStr   = seg.type === "broll" ? "B-ROLL" : seg.type === "sot" ? "SOT" : "PACKAGE";
        const typeLabel = seg.type === "broll" ? "B-Roll" : seg.type === "sot" ? "SOT" : "Package";
        const cls       = seg.type === "broll" ? "seg-broll" : seg.type === "sot" ? "seg-sot" : "seg-package";
        const innerText = seg.type === "broll"
          ? `INSERT CLIP ${n} HERE`
          : seg.type === "sot"
          ? "[ INTERVIEW CLIP — ANCHOR SILENT ]"
          : "[ REPORTER PACKAGE PLAYS ]";

        segmentsHtml += `
<div class="seg-header ${cls}">← INSERT ${esc(typeStr)} CLIP ${n} →&emsp;${esc(timeLabel)}</div>
<div class="clip-box">
  <div class="clip-inner">${esc(innerText)}</div>
  ${seg.label ? `<div class="clip-meta">${esc(seg.label)}</div>` : ""}
  <div class="clip-meta">${esc(typeLabel)} &nbsp;·&nbsp; ${seg.durationSeconds} seconds</div>
</div>\n`;
      }
    }
  } else {
    // No timeline — render as plain paragraphs
    const paragraphs = script.fullText.split(/\n\n+/).filter((p) => p.trim());
    for (const para of paragraphs) {
      segmentsHtml += `<div class="script-text">${esc(para).replace(/\n/g, "<br>")}</div>\n`;
    }
  }

  // ── Production summary table ─────────────────────────────────────────────
  let summaryHtml = "";
  if (hasTimeline && script.timeline) {
    const tl   = script.timeline;
    const rows = [
      ["Script Reading Time",    `${Math.round(tl.scriptReadingDurationSeconds)}s`],
      ["Total Clips",            `${script.clips!.length}`],
      ["Total Clip Time",        `${Math.round(tl.clipsDurationSeconds)}s`],
      ["Final Broadcast Length", `${Math.round(tl.totalDurationSeconds)}s`],
    ]
      .map(([label, val]) =>
        `<tr class="sr"><td>${esc(label)}</td><td>${esc(val)}</td></tr>`
      )
      .join("\n");

    summaryHtml = `
<table class="summary-table">
  <tr class="sh"><td colspan="2">PRODUCTION SUMMARY</td></tr>
  ${rows}
</table>`;
  }

  // ── Assemble full HTML page ──────────────────────────────────────────────
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>News Srshti Script — ${esc(slug)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;700&family=Noto+Sans:ital,wght@0,400;0,700;1,400&family=Noto+Sans+Mono:wght@400;700&display=swap" rel="stylesheet">
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
body{
  font-family:'Noto Sans','Noto Sans Devanagari',Arial,sans-serif;
  font-size:10.5pt;color:#111;background:#fff;
  padding:16mm 20mm 20mm;
}
/* ── Print-trigger banner ── */
.print-banner{
  position:fixed;top:0;left:0;right:0;z-index:999;
  background:#1e3a8a;color:#fff;
  padding:8px 20px;display:flex;align-items:center;justify-content:center;gap:12px;
  font-family:'Noto Sans',sans-serif;font-size:13px;
}
.print-banner button{
  background:#fff;color:#1e3a8a;border:none;
  padding:4px 14px;border-radius:4px;cursor:pointer;
  font-weight:700;font-size:13px;font-family:inherit;
}
.banner-spacer{height:44px}
/* ── Document ── */
.doc-title{text-align:center;font-size:20pt;font-weight:700;margin-top:6pt}
.doc-category{text-align:center;color:#B91C1C;font-size:8pt;font-weight:700;letter-spacing:3px;text-transform:uppercase;margin-top:3pt}
.rule-red{border:none;border-top:2px solid #B91C1C;margin:7pt auto;width:55%}
.doc-meta{text-align:center;color:#777;font-size:8pt;margin-bottom:4pt}
.doc-gen{text-align:center;color:#aaa;font-size:7.5pt;margin-bottom:10pt}
/* ── Slug block ── */
.slug-block{margin:12pt 0 8pt}
.slug-line{font-size:9.5pt;font-weight:700;letter-spacing:0.4px}
.meta-line{font-size:9pt;color:#333;margin-top:3pt}
.cue-line{font-size:9pt;color:#555;font-style:italic;margin-top:2pt}
/* ── Rundown ── */
.rule-gray{border:none;border-top:1px solid #ccc;margin:8pt 0}
.rundown{
  font-family:'Noto Sans Mono',monospace;
  font-size:8pt;color:#444;letter-spacing:0.3px;
  border-bottom:1px solid #bbb;padding-bottom:5pt;margin-bottom:14pt;
}
/* ── Segment headers ── */
.seg-header{
  padding:5pt 10pt;color:#fff;font-size:9pt;font-weight:700;
  margin-top:14pt;font-family:'Noto Sans',sans-serif;letter-spacing:0.4px;
}
.seg-anchor-on {background:#0F2744}
.seg-anchor-nar{background:#1A3D6C}
.seg-broll     {background:#0A4058}
.seg-sot       {background:#0D4030}
.seg-package   {background:#693200}
/* ── Script text ── */
.script-text{
  font-family:'Noto Sans Mono','Noto Sans Devanagari',monospace;
  font-size:12pt;line-height:1.80;
  color:#0a0a0a;padding:9pt 14pt 5pt;
}
/* ── Clip box ── */
.clip-box{
  border:1.5pt dashed #bbb;padding:8pt 14pt;margin:4pt 0;
}
.clip-inner{font-size:10.5pt;color:#444;font-style:italic}
.clip-meta{font-size:8.5pt;color:#888;margin-top:3pt;font-family:'Noto Sans Mono',monospace}
/* ── Summary table ── */
.summary-table{width:100%;border-collapse:collapse;margin-top:22pt}
.summary-table .sh td{
  background:#B91C1C;color:#fff;font-weight:700;
  padding:5pt 10pt;font-size:9.5pt;
}
.summary-table .sr td{
  padding:4pt 10pt;font-size:9pt;border-bottom:1px solid #eee;
}
.summary-table .sr td:last-child{
  text-align:right;
  font-family:'Noto Sans Mono',monospace;font-weight:700;
}
/* ── Footer ── */
.doc-footer{
  text-align:center;font-size:7.5pt;color:#aaa;
  margin-top:18pt;padding-top:7pt;border-top:1px solid #ddd;
}
/* ── Print rules ── */
@media print{
  .print-banner,.banner-spacer{display:none}
  body{padding:10mm 12mm}
  @page{size:A4 portrait;margin:12mm}
  .seg-header,.summary-table .sh td{
    -webkit-print-color-adjust:exact;
    print-color-adjust:exact;
  }
  .script-text{page-break-inside:avoid}
  .seg-header{page-break-after:avoid}
  .clip-box{page-break-inside:avoid}
}
</style>
</head>
<body>
<!-- Print-trigger banner (hidden when printing) -->
<div class="print-banner">
  Script ready — print dialog should open automatically.
  <button onclick="window.print()">🖨 Print / Save as PDF</button>
</div>
<div class="banner-spacer"></div>

<!-- Title block -->
<h1 class="doc-title">News Srshti Broadcast Script</h1>
<div class="doc-category">${esc(script.category)}</div>
<hr class="rule-red">
<div class="doc-meta">${esc(metaLine)}</div>
<div class="doc-gen">Generated: ${esc(generatedAt)}</div>

<!-- Slug / status block -->
<div class="slug-block">
  <div class="slug-line">SLUG: ${esc(slug)}</div>
  <div class="meta-line">DATE: ${esc(date)}&emsp;&emsp;DURATION: ${esc(duration)}&emsp;&emsp;STATUS: <strong>READY FOR AIR</strong></div>
  <div class="cue-line">PRODUCER CUE: &ldquo;${esc(cue)}&rdquo;</div>
</div>
<hr class="rule-gray">

<!-- Technical rundown -->
<div class="rundown">${rundownParts.map(esc).join(" &nbsp;&nbsp;&nbsp; ")}</div>

<!-- Script segments / body -->
${segmentsHtml}

<!-- Production summary -->
${summaryHtml}

<!-- Footer -->
<div class="doc-footer">
  Generated by News Srshti &nbsp;&middot;&nbsp; ${script.wordCount} words &nbsp;&middot;&nbsp; Est. ${Math.round(script.estimatedDuration)}s
</div>

<script>
// Wait for fonts to fully load before triggering print
// so Devanagari text renders correctly in the print dialog.
window.addEventListener('load', function() {
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function() {
      setTimeout(function() { window.print(); }, 400);
    });
  } else {
    setTimeout(function() { window.print(); }, 1200);
  }
});
</script>
</body>
</html>`;
}
