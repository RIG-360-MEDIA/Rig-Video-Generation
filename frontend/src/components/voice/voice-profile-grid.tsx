"use client";

import { cn } from "@/lib/utils";
import { Mic2 } from "lucide-react";
import type { VoiceProfile } from "@/types/news-srshti";

interface Props {
  profiles: VoiceProfile[];
  value: string | null;
  onChange: (profileId: string) => void;
}

export function VoiceProfileGrid({ profiles, value, onChange }: Props) {
  if (profiles.length === 0) {
    return (
      <p
        className="text-sm italic"
        style={{ color: "var(--nf-text-muted)" }}
      >
        No voice profiles available for this language.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {profiles.map((p) => {
        const active = value === p.profile_id;
        return (
          <button
            key={p.profile_id}
            type="button"
            onClick={() => onChange(p.profile_id)}
            className={cn(
              "text-left rounded-lg border p-4 transition-all",
              "hover:border-[var(--nf-accent)]",
            )}
            style={{
              backgroundColor: active
                ? "rgba(220, 38, 38, 0.08)"
                : "var(--nf-surface-raised)",
              borderColor: active
                ? "var(--nf-accent)"
                : "var(--nf-border)",
            }}
          >
            <div className="flex items-start gap-3">
              <div
                className="rounded-md p-2 flex items-center justify-center"
                style={{
                  backgroundColor: active
                    ? "var(--nf-accent)"
                    : "var(--nf-surface)",
                }}
              >
                <Mic2
                  size={16}
                  color={active ? "white" : "var(--nf-text-secondary)"}
                />
              </div>
              <div className="flex-1 min-w-0">
                <div
                  className="font-semibold text-sm truncate"
                  style={{ color: "var(--nf-text-primary)" }}
                >
                  {p.display_name}
                </div>
                <div
                  className="text-xs mt-0.5"
                  style={{ color: "var(--nf-text-secondary)" }}
                >
                  {p.gender} · {p.style}
                </div>
                <div className="flex items-center gap-2 mt-2">
                  {p.reference_audio_exists && (
                    <span
                      className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded"
                      style={{
                        backgroundColor: "rgba(34, 197, 94, 0.15)",
                        color: "rgb(74, 222, 128)",
                      }}
                    >
                      Cloned
                    </span>
                  )}
                  <span
                    className="text-[10px] uppercase tracking-wide"
                    style={{ color: "var(--nf-text-muted)" }}
                  >
                    {p.engine_preference[0]}
                  </span>
                </div>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
