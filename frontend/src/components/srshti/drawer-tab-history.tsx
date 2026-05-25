"use client";

/**
 * History tab content — localStorage-backed list of past broadcasts.
 * Reuses HistoryItem. Includes two-click confirm clear-all.
 */

import { useEffect, useState } from "react";
import { Trash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HistoryItem } from "@/components/voice/history-item";
import { clearAudioBlobs } from "@/lib/audio-store";
import type { GenerationHistory } from "@/types/news-srshti";

// localStorage key intentionally retained as "voiceforge_history" to preserve
// existing users' saved history across the 2026-05-25 VoiceForge → News
// Srshti rebrand. Must match the writer in components/srshti/scene-voice.tsx.
const HISTORY_KEY = "voiceforge_history";

export function DrawerTabHistory() {
  const [history, setHistory] = useState<GenerationHistory[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) setHistory(parsed);
    } catch {
      /* corrupt — start empty */
    }
  }, []);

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

  const sorted = [...history].reverse(); // newest first

  if (sorted.length === 0) {
    return (
      <div className="py-16 text-center">
        <div
          className="mx-auto w-32 h-px mb-4"
          style={{
            backgroundColor: "var(--srshti-bone)",
            opacity: 0.3,
          }}
        />
        <p
          className="text-sm"
          style={{ color: "var(--srshti-ash)" }}
        >
          Your broadcasts will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={handleClear}
          style={{
            borderColor: confirmClear
              ? "rgb(248, 113, 113)"
              : "var(--srshti-steel)",
            color: confirmClear
              ? "rgb(248, 113, 113)"
              : "var(--srshti-pearl)",
            backgroundColor: "transparent",
          }}
        >
          <Trash size={13} className="mr-1.5" />
          {confirmClear ? "Click again to confirm" : "Clear all"}
        </Button>
      </div>
      {sorted.map((item) => (
        <HistoryItem key={item.id} item={item} onDelete={handleDelete} />
      ))}
    </div>
  );
}
