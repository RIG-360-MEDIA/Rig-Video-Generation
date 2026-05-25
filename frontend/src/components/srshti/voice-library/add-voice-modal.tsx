"use client";

/**
 * AddVoiceModal — creates a new entry in the user's voice library.
 *
 * Two ways to provide the reference recording:
 *   1. Record live (reuses existing RecordModal capture flow)
 *   2. Upload a WAV/MP3 (reuses existing UploadZone)
 *
 * Required metadata: display name, language (en/hi), gender (male/female).
 * On save: blob → IndexedDB, metadata → localStorage.
 */

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, Loader2, Mic, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { UploadZone } from "@/components/voice/upload-zone";
import { RecordModal } from "@/components/voice/record-modal";
import { useVoiceLibrary, type LibraryLanguage } from "@/lib/voice-library/store";
import { probeAudioDuration } from "@/lib/voice-library/duration";
import type { VoiceGender } from "@/types/news-srshti";
import { cn } from "@/lib/utils";

const LANG_OPTS: { id: LibraryLanguage; label: string; native: string }[] = [
  { id: "en", label: "English", native: "English" },
  { id: "hi", label: "Hindi", native: "हिंदी / Hinglish" },
];

const GENDER_OPTS: { id: VoiceGender; label: string }[] = [
  { id: "female", label: "Female" },
  { id: "male", label: "Male" },
];

interface Props {
  open: boolean;
  onClose: () => void;
}

export function AddVoiceModal({ open, onClose }: Props) {
  const addVoice = useVoiceLibrary((s) => s.addVoice);

  const [displayName, setDisplayName] = useState("");
  const [language, setLanguage] = useState<LibraryLanguage>("en");
  const [gender, setGender] = useState<VoiceGender>("female");
  const [file, setFile] = useState<File | null>(null);
  const [recordOpen, setRecordOpen] = useState(false);
  const [duration, setDuration] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  // Reset whenever the modal closes
  useEffect(() => {
    if (!open) {
      setDisplayName("");
      setLanguage("en");
      setGender("female");
      setFile(null);
      setDuration(null);
      setSaving(false);
    }
  }, [open]);

  // Probe duration when a new file lands
  useEffect(() => {
    if (!file) {
      setDuration(null);
      return;
    }
    let alive = true;
    probeAudioDuration(file).then((d) => {
      if (alive) setDuration(d);
    });
    return () => {
      alive = false;
    };
  }, [file]);

  // Esc to close
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !recordOpen) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, recordOpen]);

  const canSave = displayName.trim().length >= 2 && file !== null && !saving;

  async function handleSave() {
    if (!canSave || !file) return;
    setSaving(true);
    try {
      await addVoice({
        displayName: displayName.trim(),
        language,
        gender,
        file,
        fileName:
          file instanceof File
            ? file.name
            : `${displayName.trim().toLowerCase().replace(/\s+/g, "-")}.webm`,
        durationSeconds: duration,
      });
      toast.success(`Saved "${displayName.trim()}" to library`);
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not save voice",
      );
      setSaving(false);
    }
  }

  return (
    <>
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              className="fixed inset-0 z-50"
              style={{ backgroundColor: "rgba(0,0,0,0.7)" }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={onClose}
              aria-hidden="true"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Add a voice"
              className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
            >
              <div
                className="rounded-2xl border max-w-md w-full p-6 space-y-5 pointer-events-auto"
                style={{
                  backgroundColor: "var(--srshti-charcoal)",
                  borderColor: "var(--srshti-steel)",
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <header className="flex items-start justify-between">
                  <div>
                    <h2
                      className="font-display italic text-lg"
                      style={{ color: "var(--srshti-bone)" }}
                    >
                      Add a voice to your library
                    </h2>
                    <p
                      className="text-xs mt-1"
                      style={{ color: "var(--srshti-ash)" }}
                    >
                      Name it, pick its language and gender, then record or
                      upload a 10–60 s clean reference.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="p-1.5 rounded hover:bg-white/5"
                    style={{ color: "var(--srshti-pearl)" }}
                    aria-label="Close"
                  >
                    <X size={16} />
                  </button>
                </header>

                {/* Name */}
                <Field label="Voice name">
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Sarah Marketwatch"
                    maxLength={64}
                    className="w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2"
                    style={{
                      backgroundColor: "var(--srshti-stage)",
                      color: "var(--srshti-pearl)",
                      border: "1px solid var(--srshti-steel)",
                      // @ts-expect-error custom property
                      "--tw-ring-color": "var(--srshti-signal)",
                    }}
                  />
                </Field>

                {/* Language + Gender */}
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Language">
                    <Pills
                      options={LANG_OPTS}
                      value={language}
                      onChange={setLanguage}
                    />
                  </Field>
                  <Field label="Gender">
                    <Pills
                      options={GENDER_OPTS}
                      value={gender}
                      onChange={setGender}
                    />
                  </Field>
                </div>

                {/* Reference: record or upload */}
                <Field label="Reference recording">
                  <UploadZone file={file} onChange={setFile} />
                  <div className="flex items-center gap-2 mt-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setRecordOpen(true)}
                      style={{
                        borderColor: "var(--srshti-steel)",
                        color: "var(--srshti-pearl)",
                        backgroundColor: "transparent",
                      }}
                    >
                      <Mic size={13} className="mr-1.5" />
                      Record live
                    </Button>
                    {duration !== null && (
                      <span
                        className="text-[11px] font-mono"
                        style={{ color: "var(--srshti-ash)" }}
                      >
                        · {duration.toFixed(1)} s
                      </span>
                    )}
                  </div>
                </Field>

                {/* Save */}
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onClose}
                    style={{
                      borderColor: "var(--srshti-steel)",
                      color: "var(--srshti-pearl)",
                      backgroundColor: "transparent",
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    onClick={handleSave}
                    disabled={!canSave}
                    style={{
                      backgroundColor: "var(--srshti-signal)",
                      color: "white",
                    }}
                  >
                    {saving ? (
                      <>
                        <Loader2 size={14} className="mr-1.5 animate-spin" />
                        Saving…
                      </>
                    ) : (
                      <>
                        <Check size={14} className="mr-1.5" />
                        Save voice
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Live record sub-modal */}
      <RecordModal
        open={recordOpen}
        onClose={() => setRecordOpen(false)}
        onCapture={(captured) => {
          setFile(captured);
          setRecordOpen(false);
        }}
        profileName={displayName || "this voice"}
      />
    </>
  );
}

// ── Layout helpers ──────────────────────────────────────────────────────

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label
        className="block text-[10px] uppercase tracking-widest font-mono"
        style={{ color: "var(--srshti-ash)" }}
      >
        {label}
      </label>
      {children}
    </div>
  );
}

function Pills<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { id: T; label: string; native?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={cn(
              "rounded-md px-2 py-1.5 text-xs transition-colors",
            )}
            style={{
              backgroundColor: active
                ? "var(--srshti-signal)"
                : "var(--srshti-stage)",
              color: active ? "white" : "var(--srshti-pearl)",
              border: `1px solid ${
                active ? "var(--srshti-signal)" : "var(--srshti-steel)"
              }`,
            }}
          >
            <div className="font-medium">{o.label}</div>
            {o.native && o.native !== o.label && (
              <div className="text-[9px] opacity-70">{o.native}</div>
            )}
          </button>
        );
      })}
    </div>
  );
}
