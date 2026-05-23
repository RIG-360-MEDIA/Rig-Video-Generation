"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Clock, Sparkles, Trash } from "lucide-react";

import { Button } from "@/components/ui/button";
import { NewsForgeCard } from "@/components/newsforge/newsforge-card";
import { HistoryItem } from "@/components/voice/history-item";
import { clearAudioBlobs } from "@/lib/audio-store";
import type { GenerationHistory } from "@/types/voiceforge";

const HISTORY_KEY = "voiceforge_history";

type Filter = "all" | "draft" | "broadcast" | "en" | "hi" | "hinglish";

export default function HistoryPage() {
  const [history, setHistory] = useState<GenerationHistory[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [confirmClear, setConfirmClear] = useState(false);

  // Load on mount — SSR safe
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      setHistory(parsed);
    } catch {
      /* corrupted — start fresh */
    }
  }, []);

  // Two-click confirm timeout reset
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 3000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  function persist(next: GenerationHistory[]) {
    setHistory(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    }
  }

  function handleDelete(id: string) {
    persist(history.filter((h) => h.id !== id));
  }

  function handleClear() {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    clearAudioBlobs();
    persist([]);
    setConfirmClear(false);
  }

  const hasHinglish = history.some((h) => h.language === "hinglish");
  const filtered = history.filter((h) => {
    if (filter === "all") return true;
    if (filter === "draft") return h.is_draft;
    if (filter === "broadcast") return !h.is_draft;
    return h.language === filter;
  });
  // Newest first
  const sorted = [...filtered].reverse();

  const draftCount = history.filter((h) => h.is_draft).length;
  const broadcastCount = history.length - draftCount;

  const FILTERS: { value: Filter; label: string; show: boolean }[] = [
    { value: "all", label: "All", show: true },
    { value: "en", label: "🇬🇧 English", show: true },
    { value: "hi", label: "🇮🇳 Hindi", show: true },
    { value: "hinglish", label: "🔀 Hinglish", show: hasHinglish },
    { value: "draft", label: "Draft only", show: true },
    { value: "broadcast", label: "Broadcast only", show: true },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1
            className="text-2xl font-semibold flex items-center gap-2"
            style={{ color: "var(--nf-text-primary)" }}
          >
            <Clock size={22} style={{ color: "var(--nf-accent)" }} />
            Generation History
          </h1>
          <p
            className="text-sm mt-1"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            {history.length} generation{history.length === 1 ? "" : "s"} ·{" "}
            <span style={{ color: "rgb(74, 222, 128)" }}>{broadcastCount} broadcast</span>{" "}
            ·{" "}
            <span style={{ color: "rgb(252, 211, 77)" }}>{draftCount} draft</span>
          </p>
        </div>
        {history.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleClear}
            style={{
              borderColor: confirmClear ? "rgb(248, 113, 113)" : "var(--nf-border)",
              color: confirmClear ? "rgb(248, 113, 113)" : "var(--nf-text-secondary)",
              backgroundColor: "transparent",
            }}
          >
            <Trash size={13} className="mr-1.5" />
            {confirmClear ? "Click again to confirm" : "Clear all"}
          </Button>
        )}
      </div>

      {/* Filter bar */}
      {history.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {FILTERS.filter((f) => f.show).map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors"
              style={{
                backgroundColor:
                  filter === f.value ? "var(--nf-accent)" : "var(--nf-surface-raised)",
                color:
                  filter === f.value ? "white" : "var(--nf-text-secondary)",
                border: `1px solid ${
                  filter === f.value ? "var(--nf-accent)" : "var(--nf-border)"
                }`,
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* List / empty states */}
      {history.length === 0 ? (
        <NewsForgeCard>
          <div className="py-12 text-center">
            <div
              className="mx-auto w-24 h-12 rounded mb-4"
              style={{
                background:
                  "linear-gradient(90deg, transparent, var(--nf-border), transparent)",
              }}
            />
            <p
              className="text-sm mb-3"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              No generations yet.
            </p>
            <Link
              href="/voice"
              className="inline-flex items-center gap-2 text-sm hover:underline"
              style={{ color: "var(--nf-accent)" }}
            >
              <Sparkles size={14} />
              Generate your first voiceover
            </Link>
          </div>
        </NewsForgeCard>
      ) : sorted.length === 0 ? (
        <NewsForgeCard>
          <p
            className="text-sm italic text-center py-8"
            style={{ color: "var(--nf-text-muted)" }}
          >
            No generations match this filter.
          </p>
        </NewsForgeCard>
      ) : (
        <div className="space-y-3">
          {sorted.map((item) => (
            <HistoryItem
              key={item.id}
              item={item}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
}
