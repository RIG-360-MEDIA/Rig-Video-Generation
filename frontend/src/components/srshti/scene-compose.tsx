"use client";

/**
 * Scene 1 — Compose.
 * Wraps the existing NewsForge state machine (Input → QA → Script).
 *
 * All script-generation logic lives in useNewsForge hook (extracted from
 * the original app/page.tsx). This component only handles:
 *   - cinematic hero ("Begin a story.")
 *   - rendering the 3 NewsForge steps
 *   - the "Continue to Voice" hand-off button on Step 3
 *
 * It MUST NOT modify NewsForge's existing scripts/QA/regenerate behaviour.
 */

import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  InputStep,
  QAStep,
  ScriptStep,
  NewsForgeCard,
} from "@/components/newsforge";
import { useNewsForge } from "@/hooks/use-newsforge";
import { useStudio } from "@/lib/studio-state";
import { detectScriptLanguage } from "@/lib/language-detect";

const SCRIPT_KEY = "studio:pending-script";
const SCRIPT_LANG_KEY = "studio:pending-script-language";
// Speaker gender the script was written for. Set on the compose→voice
// hand-off; the voice scene reads this once to default the picker AND to
// detect a mismatch if the user later picks a voice of the opposite
// gender (which would be grammatically wrong in Hindi/Hinglish).
const SCRIPT_GENDER_KEY = "studio:pending-script-gender";
// The Compose-form tone (e.g. "Investigative", "Urgent / Breaking") the
// LLM was told to write in. Carried through to the Voice scene so the
// /generate request gets a matching tone_preset, which drives both
// Fish's tag prefix AND the speech director's style_intent inference.
// Without this, the speech sounds "neutral" regardless of what tone
// the user picked on Compose — defeating the whole point of asking.
const SCRIPT_TONE_KEY = "studio:pending-script-tone";

export function SceneCompose() {
  const nf = useNewsForge();
  const setScene = useStudio((s) => s.setScene);

  function continueToVoice() {
    if (!nf.generatedScript) return;
    if (typeof window !== "undefined") {
      const text = nf.generatedScript.fullText;
      window.localStorage.setItem(SCRIPT_KEY, text);

      // Carry the script's language across to SceneVoice so it auto-picks
      // the right broadcast language. We prefer the NewsForge-reported
      // language (most accurate when generation succeeded) but fall back
      // to text-based detection in case of fallback templates or unusual
      // outputs. Hinglish often isn't tagged by NewsForge — detection
      // catches it from the Latin-script-Hindi mix.
      const nfLang = nf.generatedScript.language as string | undefined;
      const detected = detectScriptLanguage(text);
      // Trust detection when it disagrees with NewsForge AND detects
      // hinglish — NewsForge can't distinguish hinglish from English.
      const finalLang =
        detected === "hinglish"
          ? "hinglish"
          : nfLang === "en" || nfLang === "hi" || nfLang === "hinglish"
            ? nfLang
            : detected;
      window.localStorage.setItem(SCRIPT_LANG_KEY, finalLang);

      // Persist the speaker gender the script was written for, so the
      // voice scene can default the picker AND warn on later mismatch.
      // Falls back to "male" only when the field was genuinely missing on
      // the submission (matches the script-generator's unspecified-speaker
      // convention).
      const submissionGender =
        nf.submission?.preferences.speakerGender ?? "male";
      window.localStorage.setItem(SCRIPT_GENDER_KEY, submissionGender);

      // Persist the tone so the speech matches the script's register.
      const submissionTone =
        nf.submission?.preferences.tone ?? "Neutral / Informational";
      window.localStorage.setItem(SCRIPT_TONE_KEY, submissionTone);
    }
    setScene("voice");
  }

  return (
    <div className="space-y-8">
      {/* ── Step 1 — Input ──────────────────────────────────────────────── */}
      {nf.step === 1 && (
        <>
          <header className="space-y-2">
            <h1
              className="font-display text-4xl md:text-5xl leading-tight"
              style={{ color: "var(--srshti-bone)" }}
            >
              Begin a story.
            </h1>
            <p
              className="text-sm"
              style={{ color: "var(--srshti-ash)" }}
            >
              Type a topic, paste a document, or describe the angle you want
              to cover. AI drafts the broadcast script in seconds.
            </p>
          </header>

          <NewsForgeCard>
            <InputStep
              onSubmitSuccess={nf.handleInputSuccess}
              isLoading={false}
              error={nf.topLevelError}
            />
          </NewsForgeCard>
        </>
      )}

      {/* ── Step 2 — Q&A ────────────────────────────────────────────────── */}
      {nf.step === 2 && nf.qaSession && nf.submission && (
        <QAStep
          session={nf.qaSession}
          completenessScore={nf.qaCompletenessScore}
          userSubmission={nf.submission}
          onGenerateScript={nf.handleGenerateScript}
          onStartOver={nf.handleStartOver}
          isGenerating={nf.isGenerating}
          error={nf.generationError}
        />
      )}

      {/* ── Step 3 — Script + Continue to Voice ─────────────────────────── */}
      {nf.step === 3 && nf.generatedScript && nf.submission && (
        <>
          <ScriptStep
            script={nf.generatedScript}
            userSubmission={nf.submission}
            onRegenerate={nf.handleRegenerate}
            onStartOver={nf.handleStartOver}
            onUpdateScript={nf.setGeneratedScript}
            isRegenerating={nf.isGenerating}
            contentWarning={nf.contentWarning}
          />

          <NewsForgeCard
            title="Voiceover"
            description="The script is ready. Hand it off to the broadcast studio."
          >
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 justify-between">
              <p
                className="text-sm"
                style={{ color: "var(--srshti-ash)" }}
              >
                Pick a language and an anchor voice on the next step.
              </p>
              <Button
                size="lg"
                onClick={continueToVoice}
                style={{
                  backgroundColor: "var(--srshti-signal)",
                  color: "white",
                }}
              >
                Continue to Voice
                <ArrowRight size={14} className="ml-1.5" />
              </Button>
            </div>
          </NewsForgeCard>
        </>
      )}
    </div>
  );
}
