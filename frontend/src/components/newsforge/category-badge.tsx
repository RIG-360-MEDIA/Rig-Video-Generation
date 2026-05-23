import type { NewsCategory } from "@/types";
import { cn } from "@/lib/utils";

interface CategoryBadgeProps {
  category: NewsCategory;
}

export function CategoryBadge({ category }: CategoryBadgeProps) {
  const isBreaking = category === "Breaking News";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-widest"
      )}
      style={
        isBreaking
          ? {
              backgroundColor: "var(--nf-accent-muted)",
              color: "var(--nf-accent)",
            }
          : {
              backgroundColor: "var(--nf-surface-raised)",
              color: "var(--nf-text-secondary)",
              border: "1px solid var(--nf-border)",
            }
      }
    >
      {isBreaking && (
        <span
          className="w-1.5 h-1.5 rounded-full flex-shrink-0 nf-pulse-dot"
          style={{ backgroundColor: "var(--nf-accent)" }}
          aria-hidden="true"
        />
      )}
      {category}
    </span>
  );
}
