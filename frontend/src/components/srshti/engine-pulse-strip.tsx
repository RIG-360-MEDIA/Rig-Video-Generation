"use client";

/**
 * EnginePulseStrip — thin bottom row showing 4 engine status dots.
 * Polls /engines every 15 s. Clicking opens the Engines tab of the drawer.
 * Shows red "Backend offline" if the request fails.
 */

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useStudio } from "@/lib/studio-state";
import {
  getEngines,
  NEWS_SRSHTI_BASE,
} from "@/services/news-srshti-client";
import { getEngineDisplay } from "@/lib/engine-display";
import type { NewsSrshtiEngine } from "@/types/news-srshti";

const POLL_MS = 15_000;
const ORDER = ["fish_s2_pro_v2", "voxtral_tts", "xtts_v2", "edge_tts"];

export function EnginePulseStrip() {
  const reduceMotion = useReducedMotion();
  const openPanel = useStudio((s) => s.openPanel);
  const [engines, setEngines] = useState<NewsSrshtiEngine[]>([]);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      try {
        const e = await getEngines();
        if (mounted) {
          setEngines(e);
          setOffline(false);
        }
      } catch {
        if (mounted) setOffline(true);
      }
    };
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const byType = new Map(engines.map((e) => [e.engine_type, e]));

  return (
    <button
      type="button"
      onClick={() => openPanel("engines")}
      className="w-full border-t flex items-center justify-center gap-6 py-2.5 text-[11px] uppercase tracking-widest transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2"
      style={{
        borderColor: "var(--srshti-steel)",
        color: "var(--srshti-ash)",
        backgroundColor: "rgba(5, 5, 7, 0.6)",
        // @ts-expect-error custom property
        "--tw-ring-color": "var(--srshti-signal)",
      }}
      aria-label="Engine status — click to open Engines panel"
    >
      {offline ? (
        <span
          className="flex items-center gap-2"
          style={{ color: "rgb(248, 113, 113)" }}
        >
          <span
            className="inline-block w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: "currentColor" }}
            aria-hidden="true"
          />
          Backend offline · <span className="font-mono normal-case">{NEWS_SRSHTI_BASE}</span>
        </span>
      ) : (
        ORDER.map((key) => {
          const e = byType.get(key);
          const meta = getEngineDisplay(key);
          const ok = e?.is_available ?? false;
          return (
            <span key={key} className="flex items-center gap-1.5">
              <motion.span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: ok
                    ? "var(--srshti-live)"
                    : "var(--srshti-ash)",
                }}
                animate={
                  ok && !reduceMotion
                    ? { opacity: [1, 0.7, 1] }
                    : { opacity: 1 }
                }
                transition={{
                  duration: 4,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
                aria-hidden="true"
              />
              <span className="font-mono normal-case">
                {meta.name.split(" ")[0].toLowerCase()}
              </span>
            </span>
          );
        })
      )}
    </button>
  );
}
