"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { NewsForgeCard } from "@/components/newsforge/newsforge-card";
import { EngineCard } from "@/components/voice/engine-card";
import { getEngines, VOICEFORGE_BASE } from "@/services/voiceforge-client";
import type { VoiceForgeEngine } from "@/types/voiceforge";

const PRIMARY_ENGINES = ["fish_s2_pro_v2"];
const FALLBACK_ENGINES = ["voxtral_tts", "xtts_v2", "edge_tts"];
const RETIRED_ENGINES = ["fish_s2_pro"];

export default function EnginesPage() {
  const [engines, setEngines] = useState<VoiceForgeEngine[]>([]);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getEngines();
      setEngines(data);
      setLastUpdated(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const byType = new Map(engines.map((e) => [e.engine_type, e]));
  const availableCount = engines.filter((e) => e.is_available).length;
  const primary = PRIMARY_ENGINES.map((k) => byType.get(k)).filter(Boolean) as VoiceForgeEngine[];
  const fallbacks = FALLBACK_ENGINES.map((k) => byType.get(k)).filter(Boolean) as VoiceForgeEngine[];
  const retired = RETIRED_ENGINES.map((k) => byType.get(k)).filter(Boolean) as VoiceForgeEngine[];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold" style={{ color: "var(--nf-text-primary)" }}>
            Engine Status
          </h1>
          <p
            className="text-sm mt-1"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            Real-time availability of all TTS engines on{" "}
            <code className="font-mono text-xs">{VOICEFORGE_BASE}</code>.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={refresh}
          disabled={loading}
          style={{
            borderColor: "var(--nf-border)",
            color: "var(--nf-text-secondary)",
            backgroundColor: "transparent",
          }}
        >
          <RefreshCw className={`mr-1.5 h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Status line */}
      <div
        className="flex flex-wrap items-center gap-3 text-xs"
        style={{ color: "var(--nf-text-muted)" }}
      >
        <span>
          {lastUpdated
            ? `Last updated ${lastUpdated.toLocaleTimeString()}`
            : "Loading…"}
        </span>
        <span>·</span>
        <span>
          <strong style={{ color: "var(--nf-text-primary)" }}>{availableCount}</strong> /{" "}
          {engines.length - retired.length} engines available
        </span>
      </div>

      {error && (
        <NewsForgeCard>
          <p
            className="text-sm font-mono"
            style={{ color: "rgb(252, 165, 165)" }}
          >
            Failed to load: {error}
          </p>
        </NewsForgeCard>
      )}

      {/* Primary */}
      {primary.length > 0 && (
        <NewsForgeCard
          title="Primary Engine"
          description="First choice for every generation when available."
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {primary.map((e) => (
              <EngineCard key={e.engine_type} engine={e} />
            ))}
          </div>
        </NewsForgeCard>
      )}

      {/* Fallback chain */}
      {fallbacks.length > 0 && (
        <NewsForgeCard
          title="Fallback Chain"
          description="Tried in order if the primary engine is unavailable."
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {fallbacks.map((e) => (
              <EngineCard key={e.engine_type} engine={e} />
            ))}
          </div>
        </NewsForgeCard>
      )}

      {/* Retired */}
      {retired.length > 0 && (
        <NewsForgeCard
          title="Retired"
          description="Kept registered for backward compatibility — engine factory routes past these."
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {retired.map((e) => (
              <EngineCard key={e.engine_type} engine={e} retired />
            ))}
          </div>
        </NewsForgeCard>
      )}
    </div>
  );
}
