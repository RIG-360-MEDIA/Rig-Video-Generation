"use client";

/**
 * CinematicLoader — staged status text + pulsing on-air dot.
 * Cycles through `stages` at `intervalMs` rate, then settles on the last stage.
 * Used for "Analysing → Drafting → Polishing" type long-running operations.
 */

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { OnAirDot } from "./on-air-dot";

interface CinematicLoaderProps {
  stages: string[];
  intervalMs?: number;
}

export function CinematicLoader({
  stages,
  intervalMs = 1800,
}: CinematicLoaderProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
    const t = setInterval(() => {
      setIndex((i) => Math.min(i + 1, stages.length - 1));
    }, intervalMs);
    return () => clearInterval(t);
  }, [stages, intervalMs]);

  return (
    <div
      className="flex items-center gap-3 py-3"
      role="status"
      aria-live="polite"
    >
      <OnAirDot size={10} active />
      <motion.span
        key={index}
        initial={{ opacity: 0, x: 4 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.2 }}
        className="font-mono text-xs uppercase tracking-widest"
        style={{ color: "var(--srshti-pearl)" }}
      >
        {stages[index]}…
      </motion.span>
    </div>
  );
}
