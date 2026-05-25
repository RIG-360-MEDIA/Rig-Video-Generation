"use client";

/**
 * EngineCard — transparency-first card for the Engines drawer tab.
 *
 * Collapsed: status pill + name + quality stars + 1-line "when to use".
 * Expanded: performance grid, capability matrix, technique paragraph, caveats,
 *           deployment, license, test button.
 *
 * Designed for news producers who need to decide which engine to trust
 * for a given broadcast — favours information density and honesty over polish.
 */

import { useState } from "react";
import {
  AlertTriangle,
  Beaker,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  generateSpeech,
  getVoices,
} from "@/services/news-srshti-client";
import { getEngineDisplay, type Tier } from "@/lib/engine-display";
import type { VoiceForgeEngine } from "@/types/news-srshti";

interface EngineCardProps {
  engine: VoiceForgeEngine;
  retired?: boolean;
}

const STATUS_ICON = {
  available:   { icon: CheckCircle2, color: "rgb(74, 222, 128)" },
  unavailable: { icon: XCircle,      color: "rgb(248, 113, 113)" },
  not_built:   { icon: Clock,        color: "rgb(156, 163, 175)" },
  error:       { icon: AlertTriangle,color: "rgb(252, 165, 165)" },
} as const;

/** Render a 5-segment quality bar. */
function StarTier({ value, label }: { value: Tier | 0; label?: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex gap-0.5" aria-label={`${value} out of 5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            className="inline-block w-2 h-2 rounded-sm"
            style={{
              backgroundColor:
                i <= value
                  ? "var(--srshti-signal)"
                  : "var(--srshti-steel)",
            }}
          />
        ))}
      </div>
      {label && (
        <span
          className="text-[10px] uppercase tracking-wider"
          style={{ color: "var(--srshti-pearl)" }}
        >
          {label}
        </span>
      )}
    </div>
  );
}

export function EngineCard({ engine, retired = false }: EngineCardProps) {
  const meta = getEngineDisplay(engine.engine_type);
  const status = STATUS_ICON[engine.status] ?? STATUS_ICON.error;
  const Icon = status.icon;

  const [expanded, setExpanded] = useState(false);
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
        text: "Engine test. News Srshti is online and ready.",
        profile_id: englishProfile.profile_id,
        output_format: "wav",
      });
      setTestResult(
        `✓ Generated in ${r.generationTime.toFixed(1)}s · ${(r.bytes / 1024).toFixed(0)} KB · ${r.engineUsed}`,
      );
      toast.success(`${meta.name} test passed`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestResult(`✗ ${msg.slice(0, 140)}`);
      toast.error(`${meta.name} test failed`);
    } finally {
      setTesting(false);
    }
  }

  return (
    <article
      className="rounded-xl border overflow-hidden"
      style={{
        backgroundColor: retired
          ? "var(--srshti-stage)"
          : "var(--srshti-steel)",
        borderColor: "var(--srshti-steel)",
        opacity: retired ? 0.55 : 1,
      }}
    >
      {/* ── Header (always visible) ──────────────────────────────────── */}
      <header className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <Icon size={16} color={status.color} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h4
                className="font-semibold text-sm leading-tight"
                style={{ color: "var(--srshti-bone)" }}
              >
                {meta.name}
              </h4>
              <p
                className="text-[10px] font-mono mt-0.5 truncate"
                style={{ color: "var(--srshti-ash)" }}
                title={meta.model}
              >
                {meta.model}
              </p>
              <p
                className="text-[10px] uppercase tracking-wider mt-1"
                style={{ color: status.color }}
              >
                {engine.status.replace("_", " ")}
              </p>
            </div>
          </div>
          <span
            className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded font-semibold shrink-0"
            style={{
              backgroundColor:
                meta.role === "Primary"
                  ? "var(--srshti-signal)"
                  : meta.role === "Retired"
                  ? "var(--srshti-stage)"
                  : "var(--srshti-charcoal)",
              color:
                meta.role === "Primary"
                  ? "white"
                  : "var(--srshti-pearl)",
              border:
                meta.role !== "Primary"
                  ? "1px solid var(--srshti-steel)"
                  : "none",
            }}
          >
            {meta.role}
          </span>
        </div>

        <p
          className="text-xs leading-relaxed"
          style={{ color: "var(--srshti-pearl)" }}
        >
          {meta.short}
        </p>

        {/* Quality tier row */}
        <div className="flex items-center justify-between gap-3">
          <StarTier value={meta.qualityTier} label={meta.qualityLabel} />
          <span
            className="text-[10px] font-mono"
            style={{ color: "var(--srshti-ash)" }}
          >
            {meta.cloning ? "✓ cloning" : "preset only"} · {meta.languages.join("·").toUpperCase()}
          </span>
        </div>

        {engine.error && (
          <div
            className="text-[11px] rounded p-2 font-mono"
            style={{
              backgroundColor: "rgba(248, 113, 113, 0.08)",
              color: "rgb(252, 165, 165)",
            }}
          >
            {engine.error}
          </div>
        )}

        {/* Expand toggle */}
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="flex items-center gap-1 text-[11px] uppercase tracking-wider hover:underline"
          style={{ color: "var(--srshti-ash)" }}
          aria-expanded={expanded}
        >
          {expanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
          {expanded ? "Hide details" : "Show details"}
        </button>
      </header>

      {/* ── Expanded body ────────────────────────────────────────────── */}
      {expanded && (
        <div
          className="px-4 pb-4 space-y-4 border-t"
          style={{ borderColor: "var(--srshti-charcoal)" }}
        >
          {/* When to use */}
          <Section title="When to use">
            <p
              className="text-xs leading-relaxed"
              style={{ color: "var(--srshti-pearl)" }}
            >
              {meta.whenToUse}
            </p>
          </Section>

          {/* Performance */}
          <Section title="Performance">
            <ul className="space-y-1.5 text-[11px]">
              <Row label="Naturalness">
                <StarTier value={meta.qualityTier} label={meta.qualityLabel} />
              </Row>
              <Row label="Latency">
                <StarTier value={meta.latencyTier} />
                <span
                  className="text-[10px] font-mono ml-2"
                  style={{ color: "var(--srshti-ash)" }}
                >
                  {meta.latencyHint}
                </span>
              </Row>
              {meta.cloningTier > 0 ? (
                <Row label="Cloning">
                  <StarTier value={meta.cloningTier as Tier} />
                </Row>
              ) : (
                <Row label="Cloning">
                  <span
                    className="text-[10px] uppercase tracking-wider font-mono"
                    style={{ color: "var(--srshti-ash)" }}
                  >
                    Not supported · {meta.presetVoices > 0 ? `${meta.presetVoices} presets` : "n/a"}
                  </span>
                </Row>
              )}
            </ul>
          </Section>

          {/* Capabilities matrix */}
          <Section title="Capabilities">
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] font-mono">
              <KV k="Languages" v={meta.languages.join(", ")} />
              <KV
                k="Voices"
                v={meta.cloning ? "cloned (reference)" : `${meta.presetVoices} preset`}
              />
              <KV k="Streaming" v={meta.streaming ? "yes" : "no"} />
              <KV k="Sample" v={`${(meta.sampleRateHz / 1000).toFixed(1)} kHz`} />
              <KV k="VRAM" v={meta.vramGb ? `~${meta.vramGb} GB` : "cloud (0 GB)"} />
              <KV k="Phase" v={`Phase ${meta.phase}`} />
            </div>
          </Section>

          {/* How it works */}
          <Section title="How it works">
            <p
              className="text-xs leading-relaxed"
              style={{ color: "var(--srshti-pearl)" }}
            >
              {meta.technique}
            </p>
          </Section>

          {/* Caveats */}
          {meta.caveats.length > 0 && (
            <Section title="Worth knowing">
              <ul className="space-y-1 text-[11px] leading-relaxed">
                {meta.caveats.map((c, i) => (
                  <li
                    key={i}
                    className="flex gap-2"
                    style={{ color: "var(--srshti-pearl)" }}
                  >
                    <span
                      style={{ color: "var(--srshti-ash)" }}
                      aria-hidden="true"
                    >
                      ·
                    </span>
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {/* Operations */}
          <Section title="Operations">
            <ul className="space-y-1 text-[11px] font-mono">
              <KV k="Deploy" v={meta.deployment} stacked />
              <KV k="License" v={meta.license} stacked />
              <KV k="Maintainer" v={meta.maintainer} stacked />
            </ul>
          </Section>

          {/* Test button + result */}
          {canTest && (
            <div className="pt-1">
              <Button
                size="sm"
                variant="outline"
                onClick={handleTest}
                disabled={testing}
                style={{
                  borderColor: "var(--srshti-steel)",
                  color: "var(--srshti-pearl)",
                  backgroundColor: "transparent",
                }}
              >
                <Beaker className="mr-1.5 h-3 w-3" />
                {testing ? "Testing…" : "Run test broadcast"}
              </Button>
              {testResult && (
                <p
                  className="text-[11px] mt-2 font-mono"
                  style={{
                    color: testResult.startsWith("✓")
                      ? "var(--srshti-live)"
                      : "rgb(248, 113, 113)",
                  }}
                >
                  {testResult}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

// ── Small layout helpers ────────────────────────────────────────────────

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h5
        className="text-[10px] uppercase tracking-widest mb-2 font-mono"
        style={{ color: "var(--srshti-ash)" }}
      >
        {title}
      </h5>
      {children}
    </section>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span
        className="font-mono uppercase tracking-wider opacity-70"
        style={{ color: "var(--srshti-ash)" }}
      >
        {label}
      </span>
      <span className="flex items-center">{children}</span>
    </li>
  );
}

function KV({
  k,
  v,
  stacked = false,
}: {
  k: string;
  v: string;
  stacked?: boolean;
}) {
  if (stacked) {
    return (
      <li>
        <span
          className="uppercase tracking-wider opacity-60 text-[10px]"
          style={{ color: "var(--srshti-ash)" }}
        >
          {k}
        </span>
        <div style={{ color: "var(--srshti-pearl)" }}>{v}</div>
      </li>
    );
  }
  return (
    <div className={cn("flex items-baseline gap-2")}>
      <span
        className="uppercase tracking-wider opacity-60"
        style={{ color: "var(--srshti-ash)" }}
      >
        {k}
      </span>
      <span style={{ color: "var(--srshti-pearl)" }}>{v}</span>
    </div>
  );
}
