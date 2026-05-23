import { cn } from "@/lib/utils";

interface StepIndicatorProps {
  currentStep: 1 | 2 | 3;
}

const STEPS = [
  { number: 1, label: "Enter Story" },
  { number: 2, label: "Refine (Optional)" },
  { number: 3, label: "Your Script" },
] as const;

export function StepIndicator({ currentStep }: StepIndicatorProps) {
  return (
    <div className="flex items-center justify-center w-full py-3">
      {STEPS.map((step, idx) => {
        const isCompleted = step.number < currentStep;
        const isActive = step.number === currentStep;

        return (
          <div key={step.number} className="flex items-center">
            {/* Step node */}
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={cn(
                  "w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold transition-all",
                  isActive &&
                    "text-white ring-2 ring-offset-2 ring-offset-nf-bg",
                  isCompleted && "text-nf-text-secondary",
                  !isActive && !isCompleted && "border-2 border-nf-border text-nf-text-muted"
                )}
                style={{
                  backgroundColor: isActive
                    ? "var(--nf-accent)"
                    : isCompleted
                    ? "var(--nf-surface-raised)"
                    : "transparent",
                  ...(isActive ? { "--tw-ring-color": "var(--nf-accent)" } as React.CSSProperties : {}),
                }}
              >
                {isCompleted ? (
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 14 14"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M2 7L5.5 10.5L12 3.5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  step.number
                )}
              </div>
              <span
                className={cn(
                  "text-[11px] font-medium tracking-wide whitespace-nowrap",
                  isActive && "font-semibold",
                  !isActive && "text-nf-text-muted"
                )}
                style={{
                  color: isActive
                    ? "var(--nf-text-primary)"
                    : undefined,
                }}
              >
                {step.label}
              </span>
            </div>

            {/* Connecting line (not after last step) */}
            {idx < STEPS.length - 1 && (
              <div
                className="w-16 h-px mx-3 mb-5"
                style={{
                  backgroundColor:
                    step.number < currentStep
                      ? "var(--nf-accent)"
                      : "var(--nf-border)",
                }}
                aria-hidden="true"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
