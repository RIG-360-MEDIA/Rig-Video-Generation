"use client";

/**
 * Voices tab — the user's voice library manager.
 * Replaces the legacy 6-fixed-profile manager. Users can add many voices,
 * name them freely, preview, rename, delete. Hinglish broadcasts re-use
 * the matching Hindi voice automatically (no separate slots).
 */

import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useVoiceLibrary } from "@/lib/voice-library/store";
import { VoiceLibraryCard } from "./voice-library/voice-library-card";
import { AddVoiceModal } from "./voice-library/add-voice-modal";
import { BackendRefsPanel } from "./voice-library/backend-refs-panel";

export function DrawerTabVoices() {
  const hydrate = useVoiceLibrary((s) => s.hydrate);
  const voices = useVoiceLibrary((s) => s.voices);
  const [addOpen, setAddOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "en" | "hi">("all");

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const filtered = useMemo(() => {
    if (filter === "all") return voices;
    return voices.filter((v) => v.language === filter);
  }, [voices, filter]);

  return (
    <div className="space-y-5">
      {/* Intro */}
      <section>
        <h3
          className="font-display italic text-base"
          style={{ color: "var(--srshti-bone)" }}
        >
          Your voice library
        </h3>
        <p
          className="text-xs leading-relaxed mt-1"
          style={{ color: "var(--srshti-pearl)" }}
        >
          Every voice you record or upload is saved here. Pick which one
          to use at generation time — multiple voices per language and
          gender, named the way you think about them. Hinglish broadcasts
          automatically use your Hindi voices — no separate slot needed.
        </p>
      </section>

      {/* Audit: server-side reference WAVs from prior uploads */}
      <BackendRefsPanel />

      {/* Filter + add */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1">
          <FilterPill
            label="All"
            count={voices.length}
            active={filter === "all"}
            onClick={() => setFilter("all")}
          />
          <FilterPill
            label="English"
            count={voices.filter((v) => v.language === "en").length}
            active={filter === "en"}
            onClick={() => setFilter("en")}
          />
          <FilterPill
            label="Hindi"
            count={voices.filter((v) => v.language === "hi").length}
            active={filter === "hi"}
            onClick={() => setFilter("hi")}
          />
        </div>
        <Button
          size="sm"
          onClick={() => setAddOpen(true)}
          style={{
            backgroundColor: "var(--srshti-signal)",
            color: "white",
          }}
        >
          <Plus size={13} className="mr-1.5" />
          Add voice
        </Button>
      </div>

      {/* List or empty state */}
      {filtered.length === 0 ? (
        <EmptyState onAdd={() => setAddOpen(true)} totalVoices={voices.length} />
      ) : (
        <div className="space-y-3">
          {filtered.map((v) => (
            <VoiceLibraryCard key={v.id} voice={v} />
          ))}
        </div>
      )}

      <AddVoiceModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}

function FilterPill({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="px-2.5 py-1 rounded-md text-xs transition-colors"
      style={{
        backgroundColor: active
          ? "var(--srshti-signal)"
          : "var(--srshti-charcoal)",
        color: active ? "white" : "var(--srshti-pearl)",
        border: `1px solid ${
          active ? "var(--srshti-signal)" : "var(--srshti-steel)"
        }`,
      }}
    >
      {label}{" "}
      <span
        className="opacity-70 font-mono text-[10px] ml-0.5"
        style={{ color: active ? "white" : "var(--srshti-ash)" }}
      >
        {count}
      </span>
    </button>
  );
}

function EmptyState({
  onAdd,
  totalVoices,
}: {
  onAdd: () => void;
  totalVoices: number;
}) {
  return (
    <div
      className="rounded-xl border border-dashed py-12 px-6 text-center space-y-4"
      style={{
        borderColor: "var(--srshti-steel)",
        backgroundColor: "var(--srshti-stage)",
      }}
    >
      <div
        className="mx-auto w-32 h-px"
        style={{
          backgroundColor: "var(--srshti-bone)",
          opacity: 0.3,
        }}
      />
      <div>
        <p
          className="text-sm"
          style={{ color: "var(--srshti-pearl)" }}
        >
          {totalVoices === 0
            ? "Your library is empty."
            : "No voices match this filter."}
        </p>
        <p
          className="text-xs mt-1"
          style={{ color: "var(--srshti-ash)" }}
        >
          {totalVoices === 0
            ? "Add a 10–60 s recording of an anchor to start cloning their voice."
            : "Try a different filter or add a voice in this language."}
        </p>
      </div>
      <Button
        size="sm"
        onClick={onAdd}
        style={{
          backgroundColor: "var(--srshti-signal)",
          color: "white",
        }}
      >
        <Plus size={13} className="mr-1.5" />
        Add your first voice
      </Button>
    </div>
  );
}
