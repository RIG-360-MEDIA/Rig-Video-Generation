import type { GeneratedScript } from "@/types";
import { CategoryBadge } from "./category-badge";

interface ScriptMetaBarProps {
  script: GeneratedScript;
}

function MetaDivider() {
  return (
    <div
      className="w-px h-4 flex-shrink-0"
      style={{ backgroundColor: "var(--nf-border)" }}
      aria-hidden="true"
    />
  );
}

function MetaPill({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="text-[12px]"
      style={{ color: "var(--nf-text-secondary)" }}
    >
      {children}
    </span>
  );
}

function deriveProvider(modelUsed: string): string {
  if (modelUsed.startsWith("meta-llama") || modelUsed.includes("openrouter")) {
    return "via OpenRouter";
  }
  return "via Groq";
}

function formatLanguage(lang: string): string {
  const map: Record<string, string> = {
    english: "English",
    hindi: "Hindi",
    bilingual: "Bilingual",
  };
  return map[lang] ?? lang;
}

export function ScriptMetaBar({ script }: ScriptMetaBarProps) {
  return (
    <div
      className="flex items-center gap-3 flex-wrap px-4 py-2.5 rounded-lg border"
      style={{
        backgroundColor: "var(--nf-surface-raised)",
        borderColor: "var(--nf-border)",
      }}
    >
      <MetaPill>{script.wordCount} words</MetaPill>
      <MetaDivider />
      <MetaPill>~{script.estimatedDuration}s</MetaPill>
      <MetaDivider />
      <CategoryBadge category={script.category} />
      <MetaDivider />
      <MetaPill>{formatLanguage(script.language)}</MetaPill>
      <MetaDivider />
      <MetaPill>{deriveProvider(script.modelUsed)}</MetaPill>
    </div>
  );
}
