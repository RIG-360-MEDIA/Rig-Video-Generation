"use client";

import { useState } from "react";
import { CheckCircle2, XCircle, Clock, AlertTriangle, Beaker } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { generateSpeech, getVoices } from "@/services/voiceforge-client";
import { getEngineDisplay } from "@/lib/engine-display";
import type { VoiceForgeEngine } from "@/types/voiceforge";

interface Props {
  engine: VoiceForgeEngine;
  retired?: boolean;
}

const STATUS_ICON = {
  available: { icon: CheckCircle2, color: "rgb(74, 222, 128)" },
  unavailable: { icon: XCircle, color: "rgb(248, 113, 113)" },
  not_built: { icon: Clock, color: "rgb(156, 163, 175)" },
  error: { icon: AlertTriangle, color: "rgb(252, 165, 165)" },
} as const;

export function EngineCard({ engine, retired = false }: Props) {
  const display = getEngineDisplay(engine.engine_type);
  const { icon: Icon, color } = STATUS_ICON[engine.status] ?? STATUS_ICON.error;

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const canTest =
    !retired && engine.engine_type === "edge_tts" && engine.is_available;

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const voices = await getVoices();
      const englishProfile = voices.find((v) => v.language === "en");
      if (!englishProfile) throw new Error("No English profile available");
      const r = await generateSpeech({
        text: "Engine test. VoiceForge is online and ready.",
        profile_id: englishProfile.profile_id,
        output_format: "wav",
      });
      setTestResult(
        `✓ Generated in ${r.generationTime.toFixed(1)}s · ${(r.bytes / 1024).toFixed(0)} KB`,
      );
      toast.success(`${display.name} test passed`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestResult(`✗ ${msg.slice(0, 100)}`);
      toast.error(`${display.name} test failed`);
    } finally {
      setTesting(false);
    }
  }

  return (
    <div
      className="rounded-xl border p-5"
      style={{
        backgroundColor: retired ? "var(--nf-surface)" : "var(--nf-surface-raised)",
        borderColor: "var(--nf-border)",
        opacity: retired ? 0.5 : 1,
      }}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Icon size={18} color={color} />
          <div className="min-w-0">
            <div
              className="font-semibold text-sm"
              style={{ color: "var(--nf-text-primary)" }}
            >
              {display.name}
            </div>
            <div
              className="text-[11px] uppercase tracking-wider mt-0.5"
              style={{ color }}
            >
              {engine.status.replace("_", " ")}
            </div>
          </div>
        </div>
        <span
          className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded font-medium shrink-0"
          style={{
            backgroundColor:
              display.role === "Primary" ? "var(--nf-accent)" : "var(--nf-surface)",
            color: display.role === "Primary" ? "white" : "var(--nf-text-secondary)",
          }}
        >
          {display.role}
        </span>
      </div>

      <p
        className="text-xs mb-3"
        style={{ color: "var(--nf-text-secondary)" }}
      >
        {display.short}
      </p>

      <div className="grid grid-cols-2 gap-2 text-[11px] mb-3">
        <div>
          <div className="uppercase tracking-wide opacity-60" style={{ color: "var(--nf-text-muted)" }}>
            Languages
          </div>
          <div className="mt-0.5 font-mono" style={{ color: "var(--nf-text-primary)" }}>
            {display.languages.join(", ")}
          </div>
        </div>
        <div>
          <div className="uppercase tracking-wide opacity-60" style={{ color: "var(--nf-text-muted)" }}>
            Cloning
          </div>
          <div className="mt-0.5 font-mono" style={{ color: "var(--nf-text-primary)" }}>
            {display.cloning ? "yes" : "no"}
          </div>
        </div>
      </div>

      {engine.error && (
        <div
          className="text-[11px] rounded p-2 mb-3 font-mono"
          style={{
            backgroundColor: "rgba(248, 113, 113, 0.08)",
            color: "rgb(252, 165, 165)",
          }}
        >
          {engine.error}
        </div>
      )}

      {canTest && (
        <Button
          size="sm"
          variant="outline"
          onClick={handleTest}
          disabled={testing}
          style={{
            borderColor: "var(--nf-border)",
            color: "var(--nf-text-secondary)",
            backgroundColor: "transparent",
          }}
        >
          <Beaker className="mr-1.5 h-3 w-3" />
          {testing ? "Testing…" : "Test engine"}
        </Button>
      )}

      {testResult && (
        <p
          className="text-[11px] mt-2 font-mono"
          style={{
            color: testResult.startsWith("✓")
              ? "rgb(74, 222, 128)"
              : "rgb(248, 113, 113)",
          }}
        >
          {testResult}
        </p>
      )}
    </div>
  );
}
