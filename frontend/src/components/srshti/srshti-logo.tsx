"use client";

/**
 * SrshtiLogo — the pulsing red ON-AIR dot followed by the wordmark in italic serif.
 * Used in the TopBar; also re-usable on any branding moment (loaders, errors).
 */

import Link from "next/link";
import { OnAirDot } from "./on-air-dot";

interface SrshtiLogoProps {
  /** "default" (1.15rem) for the top bar, "compact" (1rem) for tight spaces. */
  variant?: "default" | "compact";
  /** If provided, the logo wraps in a Link to that href. Defaults to "/". */
  href?: string;
  /** When false, the dot does not pulse (use in static contexts). */
  pulse?: boolean;
}

export function SrshtiLogo({
  variant = "default",
  href = "/",
  pulse = true,
}: SrshtiLogoProps) {
  const content = (
    <span className="inline-flex items-center gap-2.5">
      <OnAirDot
        size={variant === "compact" ? 6 : 8}
        active={pulse}
      />
      <span
        className="font-display italic font-semibold tracking-tight"
        style={{
          fontSize: variant === "compact" ? "1rem" : "1.15rem",
          color: "var(--srshti-bone)",
          lineHeight: 1,
        }}
      >
        News&nbsp;Srshti
      </span>
    </span>
  );

  if (href) {
    return (
      <Link href={href} className="inline-flex items-center" aria-label="News Srshti home">
        {content}
      </Link>
    );
  }
  return content;
}
