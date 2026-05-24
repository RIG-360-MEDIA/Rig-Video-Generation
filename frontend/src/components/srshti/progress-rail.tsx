"use client";

/**
 * ProgressRail — the 3-dot scene progress indicator in the top bar.
 * Compose ●─── Voice ○─── Air ○
 *
 * Active scene shows a pulsing OnAirDot. Completed scenes show a solid bone dot.
 * Pending scenes show an outline. Clicking a completed/active scene jumps to it.
 */

import {
  isSceneReachable,
  useStudio,
  type Scene,
} from "@/lib/studio-state";
import { OnAirDot } from "./on-air-dot";
import { cn } from "@/lib/utils";

const SCENES: { id: Scene; label: string }[] = [
  { id: "compose", label: "Compose" },
  { id: "voice", label: "Voice" },
  { id: "air", label: "Air" },
];

export function ProgressRail() {
  const scene = useStudio((s) => s.scene);
  const maxReached = useStudio((s) => s.maxReached);
  const setScene = useStudio((s) => s.setScene);
  const currentIndex = SCENES.findIndex((s) => s.id === scene);

  return (
    <ol
      className="flex items-center gap-3 text-xs"
      aria-label="Studio progress"
    >
      {SCENES.map((s, i) => {
        const active = s.id === scene;
        const reachable = isSceneReachable(s.id, maxReached);
        const visited = i < currentIndex || (reachable && !active);
        return (
          <li key={s.id} className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => reachable && setScene(s.id)}
              disabled={!reachable}
              className={cn(
                "flex items-center gap-1.5 px-1 py-1 rounded transition-opacity focus-visible:outline-none focus-visible:ring-2",
                !reachable && "opacity-40 cursor-not-allowed",
              )}
              style={{
                // @ts-expect-error custom property
                "--tw-ring-color": "var(--srshti-signal)",
              }}
              aria-current={active ? "step" : undefined}
            >
              {active ? (
                <OnAirDot size={6} />
              ) : (
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: visited
                      ? "var(--srshti-bone)"
                      : "transparent",
                    border: visited
                      ? "none"
                      : "1px solid var(--srshti-ash)",
                  }}
                  aria-hidden="true"
                />
              )}
              <span
                className="uppercase tracking-wider font-medium"
                style={{
                  color: active
                    ? "var(--srshti-bone)"
                    : visited
                    ? "var(--srshti-pearl)"
                    : "var(--srshti-ash)",
                }}
              >
                {s.label}
              </span>
            </button>
            {i < SCENES.length - 1 && (
              <span
                className="inline-block w-6 h-px"
                style={{
                  backgroundColor: "var(--srshti-ash)",
                  opacity: 0.4,
                }}
                aria-hidden="true"
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
