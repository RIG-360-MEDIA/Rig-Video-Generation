interface QAProgressBarProps {
  totalQuestions: number;
  answeredCount: number;
  skippedCount: number;
}

export function QAProgressBar({
  totalQuestions,
  answeredCount,
  skippedCount,
}: QAProgressBarProps) {
  const answeredPct =
    totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0;
  const skippedPct =
    totalQuestions > 0 ? (skippedCount / totalQuestions) * 100 : 0;

  return (
    <div className="w-full">
      {/* Labels */}
      <div className="flex items-center justify-between mb-1.5">
        <span
          className="text-[13px] font-medium"
          style={{ color: "var(--nf-text-primary)" }}
        >
          {answeredCount} of {totalQuestions} questions answered
        </span>
        {skippedCount > 0 && (
          <span
            className="text-[12px]"
            style={{ color: "var(--nf-text-muted)" }}
          >
            {skippedCount} skipped
          </span>
        )}
      </div>

      {/* Progress track */}
      <div
        className="w-full h-2 rounded-full overflow-hidden"
        style={{ backgroundColor: "var(--nf-border)" }}
        role="progressbar"
        aria-valuenow={answeredCount}
        aria-valuemax={totalQuestions}
        aria-label={`${answeredCount} of ${totalQuestions} questions answered`}
      >
        {/* Answered (red) */}
        <div
          className="h-full float-left transition-all duration-500"
          style={{
            width: `${answeredPct}%`,
            backgroundColor: "var(--nf-accent)",
          }}
        />
        {/* Skipped (zinc) */}
        <div
          className="h-full float-left transition-all duration-500"
          style={{
            width: `${skippedPct}%`,
            backgroundColor: "var(--nf-surface-raised)",
          }}
        />
      </div>
    </div>
  );
}
