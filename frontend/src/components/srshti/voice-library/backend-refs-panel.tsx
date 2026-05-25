"use client";

/**
 * BackendRefsPanel
 * ─────────────────
 * Audit + sync UI for leftover reference WAVs sitting on the backend.
 *
 * The backend's `/voices` endpoint reports `reference_audio_exists` per
 * profile. Any "true" means the user (or a previous session) uploaded a
 * reference there — those WAVs are used implicitly whenever someone
 * generates against that profile slot.
 *
 * This panel lets the user:
 *   - SEE which slots have references and when they were last uploaded
 *   - IMPORT each leftover reference into their local Library (downloads
 *     the WAV via `/voices/<id>/reference-audio`, names it, saves to IndexedDB)
 *   - CLEAR all server-side references in one click (DELETE each), restoring
 *     a clean "no cloning" state so 'Quick voiceover' uses pure preset voices
 *
 * Mounted at the top of the Voices drawer tab. Hidden when nothing exists
 * server-side to clean up.
 */

import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, RefreshCw, Server, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  deleteReferenceAudio,
  getReferenceAudioUrl,
  getVoices,
} from "@/services/news-srshti-client";
import {
  libraryLanguageFor,
  useVoiceLibrary,
  type LibraryLanguage,
} from "@/lib/voice-library/store";
import { probeAudioDuration } from "@/lib/voice-library/duration";
import type { VoiceGender, VoiceProfile } from "@/types/news-srshti";

interface ServerRef {
  profileId: string;
  displayName: string;
  language: LibraryLanguage;
  gender: VoiceGender;
  uploadedAt: string | null;
}

function fmtAgo(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.now() - new Date(iso).getTime();
  const day = Math.floor(ms / (1000 * 60 * 60 * 24));
  if (day > 1) return `${day} days ago`;
  if (day === 1) return "yesterday";
  const hr = Math.floor(ms / (1000 * 60 * 60));
  if (hr >= 1) return `${hr}h ago`;
  return "recently";
}

export function BackendRefsPanel() {
  const addVoice = useVoiceLibrary((s) => s.addVoice);
  const localVoices = useVoiceLibrary((s) => s.voices);

  const [refs, setRefs] = useState<ServerRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const profiles: VoiceProfile[] = await getVoices();
      const withRefs = profiles
        .filter((p) => p.reference_audio_exists)
        // Drop hinglish slots from the audit — Hinglish broadcasts re-use Hindi.
        .filter((p) => p.language !== "hinglish")
        .map((p) => ({
          profileId: p.profile_id,
          displayName: p.display_name,
          language: libraryLanguageFor(p.language as never),
          gender: p.gender,
          uploadedAt: p.reference_audio_uploaded_at ?? null,
        }));
      setRefs(withRefs);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 3500);
    return () => clearTimeout(t);
  }, [confirmClear]);

  async function importOne(r: ServerRef) {
    setImporting(r.profileId);
    try {
      const url = getReferenceAudioUrl(r.profileId);
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const duration = await probeAudioDuration(blob);
      await addVoice({
        displayName: `${r.displayName.replace(/—.*/, "").trim()} (imported)`,
        language: r.language,
        gender: r.gender,
        file: blob,
        fileName: `${r.profileId}.wav`,
        durationSeconds: duration,
      });
      toast.success(`Imported ${r.displayName}`);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? `Import failed: ${err.message}`
          : "Import failed",
      );
    } finally {
      setImporting(null);
    }
  }

  async function importAll() {
    for (const r of refs) {
      // eslint-disable-next-line no-await-in-loop
      await importOne(r);
    }
    refresh();
  }

  async function clearAllServerRefs() {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setClearing(true);
    setConfirmClear(false);
    let cleared = 0;
    for (const r of refs) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await deleteReferenceAudio(r.profileId);
        cleared += 1;
      } catch {
        // 404 means the slot was already empty — count it as cleared
        cleared += 1;
      }
    }
    setClearing(false);
    toast.success(`Cleared ${cleared} server reference${cleared === 1 ? "" : "s"}`);
    refresh();
  }

  if (loading && refs.length === 0) {
    return null;
  }
  if (error || refs.length === 0) {
    return null;
  }

  // Hide once the user has imported / cleared everything
  const allInLocal = refs.every((r) =>
    localVoices.some(
      (v) =>
        v.language === r.language &&
        v.gender === r.gender &&
        v.displayName.toLowerCase().includes("imported"),
    ),
  );
  if (allInLocal) return null;

  return (
    <section
      className="rounded-xl border p-4 space-y-3"
      style={{
        borderColor: "var(--srshti-steel)",
        backgroundColor: "var(--srshti-stage)",
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Server
            size={16}
            className="mt-0.5 shrink-0"
            style={{ color: "var(--srshti-signal)" }}
          />
          <div>
            <h4
              className="font-semibold text-sm"
              style={{ color: "var(--srshti-bone)" }}
            >
              {refs.length} reference{refs.length === 1 ? "" : "s"} on the backend
            </h4>
            <p
              className="text-[11px] mt-0.5 leading-relaxed"
              style={{ color: "var(--srshti-ash)" }}
            >
              Server-side WAVs from earlier uploads. Import them into your
              library to manage as named voices, or clear them all so
              &quot;Quick voiceover&quot; truly uses preset voices.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={refresh}
          disabled={loading}
          className="h-7 shrink-0"
          style={{ color: "var(--srshti-ash)" }}
          aria-label="Refresh server reference list"
        >
          <RefreshCw
            size={11}
            className={loading ? "animate-spin" : ""}
          />
        </Button>
      </div>

      {/* Per-ref rows */}
      <ul className="space-y-2">
        {refs.map((r) => (
          <li
            key={r.profileId}
            className="flex items-center justify-between gap-3 rounded-md px-3 py-2"
            style={{
              backgroundColor: "var(--srshti-charcoal)",
              border: "1px solid var(--srshti-steel)",
            }}
          >
            <div className="min-w-0">
              <div
                className="text-sm font-medium truncate"
                style={{ color: "var(--srshti-pearl)" }}
              >
                {r.displayName}
              </div>
              <div
                className="text-[10px] font-mono uppercase tracking-wider mt-0.5"
                style={{ color: "var(--srshti-ash)" }}
              >
                {r.language} · {r.gender} · uploaded {fmtAgo(r.uploadedAt)}
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => importOne(r)}
              disabled={importing !== null}
              className="h-7 shrink-0"
              style={{
                borderColor: "var(--srshti-steel)",
                color: "var(--srshti-pearl)",
                backgroundColor: "transparent",
              }}
            >
              {importing === r.profileId ? (
                <Loader2 size={11} className="animate-spin" />
              ) : (
                <>
                  <Download size={11} className="mr-1" />
                  <span className="text-[10px]">Import</span>
                </>
              )}
            </Button>
          </li>
        ))}
      </ul>

      {/* Bulk actions */}
      <div className="flex items-center gap-2 pt-1">
        <Button
          size="sm"
          onClick={importAll}
          disabled={importing !== null || clearing}
          style={{
            backgroundColor: "var(--srshti-signal)",
            color: "white",
          }}
        >
          <Download size={11} className="mr-1.5" />
          <span className="text-[11px]">Import all</span>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={clearAllServerRefs}
          disabled={importing !== null || clearing}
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
          {clearing ? (
            <Loader2 size={11} className="mr-1.5 animate-spin" />
          ) : (
            <Trash2 size={11} className="mr-1.5" />
          )}
          <span className="text-[11px]">
            {confirmClear
              ? "Click again to clear"
              : `Clear server (${refs.length})`}
          </span>
        </Button>
      </div>
    </section>
  );
}
