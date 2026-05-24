"use client";

/**
 * Scene 3 — Air.
 * Displays the most recently generated audio. If the user landed here
 * without a result (page reload), bounces back to Voice.
 */

import { useEffect } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AudioStage } from "./audio-stage";
import { useAirResult } from "@/lib/air-result-store";
import { useStudio } from "@/lib/studio-state";

export function SceneAir() {
  const result = useAirResult((s) => s.result);
  const setResult = useAirResult((s) => s.setResult);
  const setScene = useStudio((s) => s.setScene);
  const resetSceneProgress = useStudio((s) => s.resetSceneProgress);

  // If we landed here without a result (e.g. page reload, or direct deeplink),
  // bounce back to Voice — Scene Air requires a fresh generation.
  useEffect(() => {
    if (!result) setScene("voice");
  }, [result, setScene]);

  if (!result) return null;

  function startNewStory() {
    setResult(null);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("studio:pending-script");
      window.localStorage.removeItem("studio:pending-script-language");
    }
    // Reset progress rail too, so the new run starts fresh visually
    resetSceneProgress();
  }

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <h1
          className="font-display text-3xl md:text-4xl leading-tight"
          style={{ color: "var(--srshti-bone)" }}
        >
          On air.
        </h1>
        <p className="text-sm" style={{ color: "var(--srshti-ash)" }}>
          Your story is voiced. Listen back, download, or start something new.
        </p>
      </header>

      <AudioStage result={result} />

      <div className="flex justify-end pt-2">
        <Button
          size="lg"
          variant="outline"
          onClick={startNewStory}
          style={{
            borderColor: "var(--srshti-steel)",
            color: "var(--srshti-pearl)",
            backgroundColor: "transparent",
          }}
        >
          <Plus size={14} className="mr-1.5" />
          Start a new story
        </Button>
      </div>
    </div>
  );
}
