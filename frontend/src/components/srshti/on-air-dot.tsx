"use client";

/**
 * OnAirDot — the pulsing red broadcast indicator.
 * Used in the logo, top bar, audio-stage header, and any "live signal" moment.
 *
 * The 2-second pulse rhythm is intentional broadcast-control-room cadence.
 * Honours `prefers-reduced-motion` (falls back to static).
 */

import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

interface OnAirDotProps {
  /** Diameter in px. Default 8. */
  size?: number;
  /** When true (default), the dot pulses. When false, it sits dim. */
  active?: boolean;
  className?: string;
}

export function OnAirDot({
  size = 8,
  active = true,
  className,
}: OnAirDotProps) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.span
      aria-hidden="true"
      className={cn("inline-block rounded-full", className)}
      style={{
        width: size,
        height: size,
        backgroundColor: "var(--srshti-signal)",
        boxShadow: active
          ? `0 0 ${size * 1.5}px var(--srshti-signal-glow)`
          : "none",
      }}
      animate={
        active && !reduceMotion
          ? { opacity: [0.55, 1, 0.55] }
          : { opacity: active ? 1 : 0.4 }
      }
      transition={{
        duration: 2,
        repeat: Infinity,
        ease: "easeInOut",
      }}
    />
  );
}
