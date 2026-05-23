"use client";

/**
 * Engines tab content — reuses the existing EngineCard with a 3-section grouping:
 * Primary / Fallback chain / Retired.
 */

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EngineCard } from "@/components/voice/engine-card";
import { getEngines } from "@/services/voiceforge-client";
import type { VoiceForgeEngine } from "@/types/voiceforge";

const PRIMARY = ["fish_s2_pro_v2"];
const FALLBACK = ["voxtral_tts", "xtts_v2", "edge_tts"];
const RETIRED = ["fish_s2_pro"];

export function DrawerTabEngines() {
  const [engines, setEngines] = useState<VoiceForgeEngine[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setEngines(await getEngines());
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
    keys.map((k) => byType.get(k)).filter(Boolean) as VoiceForgeEngine[];

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={refresh}
          disabled={loading}
          style={{
            borderColor: "var(--srshti-steel)",
            color: "var(--srshti-pearl)",
            backgroundColor: "transparent",
          }}
        >
          <RefreshCw
            className={`mr-1.5 h-3 w-3 ${loading ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
      </div>

      {err && (
        <p
          className="text-xs font-mono"
          style={{ color: "rgb(252, 165, 165)" }}
        >
          {err}
        </p>
      )}

      <Section title="Primary">
        {get(PRIMARY).map((e) => (
          <EngineCard key={e.engine_type} engine={e} />
        ))}
      </Section>

      <Section title="Fallback chain">
        {get(FALLBACK).map((e) => (
          <EngineCard key={e.engine_type} engine={e} />
        ))}
      </Section>

      {get(RETIRED).length > 0 && (
        <Section title="Retired">
          {get(RETIRED).map((e) => (
            <EngineCard key={e.engine_type} engine={e} retired />
          ))}
        </Section>
      )}
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h3
        className="text-[10px] uppercase tracking-widest mb-2 font-mono"
        style={{ color: "var(--srshti-ash)" }}
      >
        {title}
      </h3>
      <div className="space-y-2">{children}</div>
    </div>
  );
}
