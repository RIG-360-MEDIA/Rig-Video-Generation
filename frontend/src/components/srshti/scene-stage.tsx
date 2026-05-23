"use client";

/**
 * SceneStage — the canvas that holds exactly one scene at a time.
 * Cinematic crossfade + 12 px upward translate on scene transitions.
 * Honours prefers-reduced-motion (degrades to opacity-only).
 *
 * Also emits an aria-live announcement on every scene change so screen
 * readers know the user moved to a new "scene" of the studio.
 */

import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { useStudio, type Scene } from "@/lib/studio-state";

interface SceneNode {
  id: Scene;
  node: React.ReactNode;
}

interface SceneStageProps {
  scenes: SceneNode[];
}

const SCENE_LABELS: Record<Scene, string> = {
  compose: "Now composing",
  voice: "Now voicing",
  air: "Now on air",
};

export function SceneStage({ scenes }: SceneStageProps) {
  const scene = useStudio((s) => s.scene);
  const reduceMotion = useReducedMotion();
  const active = scenes.find((s) => s.id === scene);

  return (
    <div className="relative w-full max-w-3xl mx-auto py-8">
      {/* Screen-reader live region — announces every transition */}
      <div role="status" aria-live="polite" className="sr-only">
        {SCENE_LABELS[scene]}.
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={scene}
          initial={
            reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }
          }
          animate={{ opacity: 1, y: 0 }}
          exit={
            reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }
          }
          transition={{
            duration: reduceMotion ? 0 : 0.35,
            ease: "easeOut",
          }}
        >
          {active?.node ?? null}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
