"use client";

import { Button } from "@/components/ui/button";

interface ErrorDisplayProps {
  title: string;
  message: string;
  retryable: boolean;
  onRetry?: () => void;
  onStartOver?: () => void;
}

function AlertIcon() {
  return (
    <svg
      className="w-5 h-5 flex-shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

export function ErrorDisplay({
  title,
  message,
  retryable,
  onRetry,
  onStartOver,
}: ErrorDisplayProps) {
  return (
    <div
      className="rounded-xl border-l-[3px] p-5"
      style={{
        backgroundColor: "var(--nf-accent-muted)",
        borderLeftColor: "var(--nf-accent)",
        borderTopWidth: "1px",
        borderRightWidth: "1px",
        borderBottomWidth: "1px",
        borderTopColor: "var(--nf-border)",
        borderRightColor: "var(--nf-border)",
        borderBottomColor: "var(--nf-border)",
      }}
    >
      {/* Title row */}
      <div
        className="flex items-center gap-2 mb-2"
        style={{ color: "var(--nf-accent)" }}
      >
        <AlertIcon />
        <span className="font-bold text-[15px]">{title}</span>
      </div>

      {/* Message */}
      <p
        className="text-[14px] leading-relaxed"
        style={{ color: "var(--nf-text-secondary)" }}
      >
        {message}
      </p>

      {/* Action buttons */}
      <div className="flex gap-2 mt-4">
        {retryable && onRetry && (
          <Button
            onClick={onRetry}
            size="sm"
            className="font-semibold"
            style={{
              backgroundColor: "var(--nf-accent)",
              color: "white",
            }}
          >
            Try Again
          </Button>
        )}
        {onStartOver && (
          <Button
            onClick={onStartOver}
            size="sm"
            variant="outline"
            className="font-semibold"
            style={{
              borderColor: "var(--nf-border)",
              color: "var(--nf-text-secondary)",
              backgroundColor: "transparent",
            }}
          >
            Start Over
          </Button>
        )}
      </div>
    </div>
  );
}
