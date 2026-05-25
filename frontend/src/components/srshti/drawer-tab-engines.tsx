"use client";

/**
 * Engines tab content.
 * Three sections: Primary / Fallback chain / Retired. Each card is the
 * transparency-first EngineCard. Topped with a routing explainer + a
 * "Why News Srshti?" positioning panel that contrasts the platform's
 * open-infrastructure approach against closed competitors.
 */

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EngineCard } from "@/components/voice/engine-card";
import { getEngines, NEWS_SRSHTI_BASE } from "@/services/news-srshti-client";
import type { NewsSrshtiEngine } from "@/types/news-srshti";

const PRIMARY = ["fish_s2_pro_v2"];
const FALLBACK = ["voxtral_tts", "xtts_v2", "edge_tts"];
const RETIRED = ["fish_s2_pro"];

export function DrawerTabEngines() {
  const [engines, setEngines] = useState<NewsSrshtiEngine[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setEngines(await getEngines());
      setLastUpdated(new Date());
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const byType = new Map(engines.map((e) => [e.engine_type, e]));
  const get = (keys: string[]) =>
    keys.map((k) => byType.get(k)).filter(Boolean) as NewsSrshtiEngine[];
  const availableCount = engines.filter((e) => e.is_available).length;
  const visibleTotal = engines.length - get(RETIRED).length;

  return (
    <div className="space-y-6">
      {/* ── Intro: routing philosophy ─────────────────────────────────── */}
      <section>
        <h3
          className="font-display italic text-base mb-2"
          style={{ color: "var(--srshti-bone)" }}
        >
          The engine chain.
        </h3>
        <p
          className="text-xs leading-relaxed mb-3"
          style={{ color: "var(--srshti-pearl)" }}
        >
          News Srshti runs every voiceover through a chain of TTS engines.
          The <strong>primary</strong> engine takes the first attempt; if it's
          unreachable, the chain falls back to the next available engine.
          You always get audio — but the further down the chain you go,
          the less it sounds like a real anchor.
        </p>
        <div
          className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest"
          style={{ color: "var(--srshti-ash)" }}
        >
          <span
            className="inline-block w-1.5 h-1.5 rounded-full"
            style={{
              backgroundColor: err
                ? "rgb(248, 113, 113)"
                : "var(--srshti-live)",
            }}
            aria-hidden="true"
          />
          <span>
            <strong style={{ color: "var(--srshti-pearl)" }}>
              {availableCount}
            </strong>{" "}
            / {visibleTotal} engines live
          </span>
          {lastUpdated && (
            <>
              <span>·</span>
              <span>updated {lastUpdated.toLocaleTimeString()}</span>
            </>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={refresh}
            disabled={loading}
            className="ml-auto h-6 px-2"
            style={{ color: "var(--srshti-ash)" }}
          >
            <RefreshCw
              className={`mr-1 h-3 w-3 ${loading ? "animate-spin" : ""}`}
            />
            <span className="text-[10px]">Refresh</span>
          </Button>
        </div>
        {err && (
          <p
            className="text-[11px] font-mono mt-2"
            style={{ color: "rgb(252, 165, 165)" }}
          >
            {err}
          </p>
        )}
      </section>

      {/* ── PRIMARY ─────────────────────────────────────────────────── */}
      <EngineSection
        title="Primary"
        caption="First attempt for every voiceover when available."
        engines={get(PRIMARY)}
      />

      {/* ── FALLBACK ────────────────────────────────────────────────── */}
      <EngineSection
        title="Fallback chain"
        caption="Tried in order if the primary is unreachable. Last engine (Edge TTS) is always available."
        engines={get(FALLBACK)}
      />

      {/* ── RETIRED ─────────────────────────────────────────────────── */}
      {get(RETIRED).length > 0 && (
        <EngineSection
          title="Retired"
          caption="Kept registered for backward compatibility. The engine factory routes past these."
          engines={get(RETIRED)}
          retired
        />
      )}

      {/* ── Why News Srshti? ───────────────────────────────────────── */}
      <section
        className="rounded-xl border p-4 space-y-3"
        style={{
          borderColor: "var(--srshti-steel)",
          backgroundColor: "var(--srshti-stage)",
        }}
      >
        <h3
          className="font-display italic text-base"
          style={{ color: "var(--srshti-bone)" }}
        >
          Why News Srshti?
        </h3>
        <p
          className="text-xs leading-relaxed"
          style={{ color: "var(--srshti-pearl)" }}
        >
          Most TTS platforms hide their engine. We show you exactly which
          model voices each broadcast, where it runs, what licence it ships
          under, and what it's good for. Pick the right tool — or let the
          chain pick for you.
        </p>
        <div className="grid grid-cols-1 gap-2 text-[11px]">
          <Compare
            ours="Self-hosted on your GPU. $0 ongoing cost."
            theirs="ElevenLabs · Murf · Play.ht: $0.08–0.30 / min, metered."
          />
          <Compare
            ours="Scripts and reference voices never leave your server."
            theirs="Closed platforms ship every script to their cloud."
          />
          <Compare
            ours="Four engines, transparently compared. Pick the right tool."
            theirs="Single proprietary model. No visibility into how it works."
          />
          <Compare
            ours="Open models (Apache 2.0 / Coqui CPML). Auditable, swappable."
            theirs="Closed weights, opaque training data."
          />
          <Compare
            ours="Multi-engine fallback — always on air."
            theirs="Single point of failure. If their API is down, you're silent."
          />
        </div>
        <p
          className="text-[10px] font-mono pt-2"
          style={{ color: "var(--srshti-ash)" }}
        >
          backend · <span style={{ color: "var(--srshti-pearl)" }}>{NEWS_SRSHTI_BASE}</span>
        </p>
      </section>
    </div>
  );
}

// ── Section group ───────────────────────────────────────────────────────

function EngineSection({
  title,
  caption,
  engines,
  retired = false,
}: {
  title: string;
  caption: string;
  engines: NewsSrshtiEngine[];
  retired?: boolean;
}) {
  if (engines.length === 0) return null;
  return (
    <section>
      <header className="mb-2">
        <h4
          className="text-[10px] uppercase tracking-widest font-mono"
          style={{ color: "var(--srshti-ash)" }}
        >
          {title}
        </h4>
        <p
          className="text-[11px] mt-1"
          style={{ color: "var(--srshti-ash)" }}
        >
          {caption}
        </p>
      </header>
      <div className="space-y-3">
        {engines.map((e) => (
          <EngineCard
            key={e.engine_type}
            engine={e}
            retired={retired}
          />
        ))}
      </div>
    </section>
  );
}

// ── Comparison row for "Why News Srshti?" ──────────────────────────────

function Compare({
  ours,
  theirs,
}: {
  ours: string;
  theirs: string;
}) {
  return (
    <div className="grid grid-cols-[16px_1fr] gap-2 items-start">
      <span
        aria-hidden="true"
        className="font-mono mt-0.5"
        style={{ color: "var(--srshti-signal)" }}
      >
        ✓
      </span>
      <div>
        <p
          className="leading-relaxed"
          style={{ color: "var(--srshti-pearl)" }}
        >
          {ours}
        </p>
        <p
          className="text-[10px] leading-relaxed opacity-70 italic"
          style={{ color: "var(--srshti-ash)" }}
        >
          vs {theirs}
        </p>
      </div>
    </div>
  );
}
