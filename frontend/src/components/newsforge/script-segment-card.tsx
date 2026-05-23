import type { ScriptSegment, ScriptSegmentType } from "@/types";

interface ScriptSegmentCardProps {
  segment: ScriptSegment;
}

const SEGMENT_COLORS: Record<ScriptSegmentType, string> = {
  "cold-open": "#dc2626",  /* nf-accent / red */
  lead:        "#2563eb",  /* blue */
  body:        "#f8fafc",  /* nf-text-primary / white */
  sot:         "#d97706",  /* amber */
  broll:       "#16a34a",  /* green */
  transition:  "#a1a1aa",  /* nf-text-secondary / muted */
  signoff:     "#7c3aed",  /* purple */
};

const SEGMENT_LABELS: Record<ScriptSegmentType, string> = {
  "cold-open": "Cold Open",
  lead:        "Lead",
  body:        "Body",
  sot:         "SOT",
  broll:       "B-Roll",
  transition:  "Transition",
  signoff:     "Sign-Off",
};

export function ScriptSegmentCard({ segment }: ScriptSegmentCardProps) {
  const color = SEGMENT_COLORS[segment.type];
  const label = segment.label || SEGMENT_LABELS[segment.type];

  return (
    <div
      className="rounded-lg p-4 border-l-[3px]"
      style={{
        backgroundColor: "var(--nf-surface)",
        borderLeftColor: color,
        borderTopWidth: "1px",
        borderRightWidth: "1px",
        borderBottomWidth: "1px",
        borderTopColor: "var(--nf-border)",
        borderRightColor: "var(--nf-border)",
        borderBottomColor: "var(--nf-border)",
      }}
    >
      {/* Segment type label */}
      <div
        className="text-[11px] font-semibold uppercase tracking-[0.12em] mb-2"
        style={{ color }}
      >
        {label}
        {segment.durationEstimate !== undefined && (
          <span
            className="ml-2 font-normal normal-case tracking-normal text-[11px]"
            style={{ color: "var(--nf-text-muted)" }}
          >
            ~{segment.durationEstimate}s
          </span>
        )}
      </div>

      {/* Script content */}
      <p
        className="font-mono text-[15px] leading-relaxed"
        style={{ color: "var(--nf-text-primary)" }}
      >
        {segment.content}
      </p>

      {/* Speaker note */}
      {segment.speakerNote && (
        <p
          className="text-[12px] italic mt-2"
          style={{ color: "var(--nf-text-muted)" }}
        >
          [{segment.speakerNote}]
        </p>
      )}
    </div>
  );
}
