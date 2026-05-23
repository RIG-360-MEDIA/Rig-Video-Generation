"use client";

import { NewsForgeCard } from "./newsforge-card";

interface GeneratingLoaderProps {
  stage: "extracting" | "assembling" | "generating";
}

const STAGE_MESSAGES: Record<GeneratingLoaderProps["stage"], string> = {
  extracting: "Analysing your story...",
  assembling: "Building editorial brief...",
  generating: "Writing your script...",
};

const STAGE_TIMING: Record<GeneratingLoaderProps["stage"], string> = {
  extracting: "5–10 seconds",
  assembling: "5–10 seconds",
  generating: "15–45 seconds",
};

const STAGE_INDEX: Record<GeneratingLoaderProps["stage"], number> = {
  extracting: 1,
  assembling: 2,
  generating: 3,
};

export function GeneratingLoader({ stage }: GeneratingLoaderProps) {
  const stageIndex = STAGE_INDEX[stage];

  return (
    <NewsForgeCard>
      <div className="flex flex-col items-center py-6 gap-5 text-center">
        {/* Pulsing red logo mark */}
        <div
          className="w-8 h-8 rounded-sm nf-pulse-dot"
          style={{ backgroundColor: "var(--nf-accent)" }}
          aria-hidden="true"
        />

        {/* Stage message */}
        <div>
          <p
            className="text-[17px] font-semibold"
            style={{ color: "var(--nf-text-primary)" }}
          >
            {STAGE_MESSAGES[stage]}
          </p>
          <p
            className="text-[13px] mt-1"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            This takes {STAGE_TIMING[stage]}
          </p>
        </div>

        {/* Indeterminate progress bar */}
        <div
          className="w-full max-w-xs h-1 rounded-full overflow-hidden"
          style={{ backgroundColor: "var(--nf-border)" }}
          role="progressbar"
          aria-label="Generating script"
        >
          <div
            className="h-full w-1/3 rounded-full nf-bar-slide"
            style={{ backgroundColor: "var(--nf-accent)" }}
          />
        </div>

        {/* Stage dots */}
        <div className="flex gap-2" aria-hidden="true">
          {[1, 2, 3].map((dot) => (
            <div
              key={dot}
              className="w-2 h-2 rounded-full transition-colors duration-500"
              style={{
                backgroundColor:
                  dot <= stageIndex
                    ? "var(--nf-accent)"
                    : "var(--nf-border)",
              }}
            />
          ))}
        </div>
      </div>
    </NewsForgeCard>
  );
}
