"use client";

import { cn } from "@/lib/utils";
import type { VoiceLanguage } from "@/types/news-srshti";

const LANGUAGES: { value: VoiceLanguage; label: string; native: string }[] = [
  { value: "en", label: "English", native: "English" },
  { value: "hi", label: "Hindi", native: "हिंदी" },
  { value: "hinglish", label: "Hinglish", native: "Hinglish" },
];

interface Props {
  value: VoiceLanguage;
  onChange: (v: VoiceLanguage) => void;
}

export function LanguageSelector({ value, onChange }: Props) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {LANGUAGES.map((lang) => {
        const active = value === lang.value;
        return (
          <button
            key={lang.value}
            type="button"
            onClick={() => onChange(lang.value)}
            className={cn(
              "rounded-lg border px-4 py-3 text-sm font-medium transition-all",
              "hover:border-[var(--nf-accent)]",
            )}
            style={{
              backgroundColor: active
                ? "var(--nf-accent)"
                : "var(--nf-surface-raised)",
              borderColor: active
                ? "var(--nf-accent)"
                : "var(--nf-border)",
              color: active ? "white" : "var(--nf-text-primary)",
            }}
          >
            <div className="font-semibold">{lang.label}</div>
            <div className="text-xs opacity-75">{lang.native}</div>
          </button>
        );
      })}
    </div>
  );
}
