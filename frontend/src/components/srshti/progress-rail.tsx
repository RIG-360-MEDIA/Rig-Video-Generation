"use client";

/**
 * ProgressRail — the 3-dot scene progress indicator in the top bar.
 * Compose ●─── Voice ○─── Air ○
 *
 * Active scene shows a pulsing OnAirDot. Completed scenes show a solid bone dot.
 * Pending scenes show an outline. Clicking a completed/active scene jumps to it.
 */

import { useStudio, type Scene } from "@/lib/studio-state";
import { OnAirDot } from "./on-air-dot";
import { cn } from "@/lib/utils";

const SCENES: { id: Scene; label: string }[] = [
  { id: "compose", label: "Compose" },
  { id: "voice", label: "Voice" },
  { id: "air", label: "Air" },
];

export function ProgressRail() {
  const { scene, setScene } = useStudio();
  const currentIndex = SCENES.findIndex((s) => s.id === scene);

  return (
    <ol
      className="flex items-center gap-3 text-xs"
      aria-label="Studio progress"
    >
      {SCENES.map((s, i) => {
        const completed = i < currentIndex;
        const active = i === currentIndex;
        const future = i > currentIndex;
        return (
          <li key={s.id} className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => !future && setScene(s.id)}
              disabled={future}
              className={cn(
                "flex items-center gap-1.5 px-1 py-1 rounded transition-opacity focus-visible:outline-none focus-visible:ring-2",
                future && "opacity-40 cursor-not-allowed",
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
                    backgroundColor: completed
                      ? "var(--srshti-bone)"
                      : "transparent",
                    border: completed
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
                    : completed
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
