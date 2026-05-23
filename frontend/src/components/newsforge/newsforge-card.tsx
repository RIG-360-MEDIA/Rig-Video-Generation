import { cn } from "@/lib/utils";

interface NewsForgeCardProps {
  children: React.ReactNode;
  title?: string;
  description?: string;
  className?: string;
}

export function NewsForgeCard({
  children,
  title,
  description,
  className,
}: NewsForgeCardProps) {
  const hasHeader = title ?? description;

  return (
    <div
      className={cn("rounded-xl border p-6", className)}
      style={{
        backgroundColor: "var(--nf-surface)",
        borderColor: "var(--nf-border)",
      }}
    >
      {hasHeader && (
        <>
          <div className="mb-4">
            {title && (
              <h2
                className="text-[18px] font-semibold leading-snug"
                style={{ color: "var(--nf-text-primary)" }}
              >
                {title}
              </h2>
            )}
            {description && (
              <p
                className="text-[14px] mt-1"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                {description}
              </p>
            )}
          </div>
          <div
            className="w-full h-px mb-4"
            style={{ backgroundColor: "var(--nf-border)" }}
            aria-hidden="true"
          />
        </>
      )}
      {children}
    </div>
  );
}
