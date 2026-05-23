"use client";

/**
 * News Srshti — Studio.
 * Single primary route. Renders the SceneStage with three scenes:
 *   Compose → Voice → Air.
 *
 * Scene + drawer state lives in studio-state (zustand). This page wires
 * the URL search params to the store, so any state (?scene=voice,
 * ?panel=engines, etc.) is shareable.
 */

import { Suspense, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";

import { SceneStage } from "@/components/srshti/scene-stage";
import { SceneCompose } from "@/components/srshti/scene-compose";
import { SceneVoice } from "@/components/srshti/scene-voice";
import { SceneAir } from "@/components/srshti/scene-air";
import {
  useStudio,
  type Scene,
  type Panel,
} from "@/lib/studio-state";

const VALID_SCENES: Scene[] = ["compose", "voice", "air"];
const VALID_PANELS: Panel[] = ["voices", "engines", "history"];

function StudioInner() {
  const params = useSearchParams();
  const router = useRouter();

  const scene = useStudio((s) => s.scene);
  const drawerOpen = useStudio((s) => s.drawerOpen);
  const panel = useStudio((s) => s.panel);
  const setScene = useStudio((s) => s.setScene);
  const openPanel = useStudio((s) => s.openPanel);
  const closeDrawer = useStudio((s) => s.closeDrawer);
  const toggleDrawer = useStudio((s) => s.toggleDrawer);

  // URL → state (one-way, on URL change)
  useEffect(() => {
    const urlScene = params.get("scene") as Scene | null;
    const urlPanel = params.get("panel") as Panel | null;

    if (urlScene && VALID_SCENES.includes(urlScene) && urlScene !== scene) {
      setScene(urlScene);
    }
    if (urlPanel && VALID_PANELS.includes(urlPanel)) {
      openPanel(urlPanel);
    } else if (!urlPanel && drawerOpen) {
      closeDrawer();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // State → URL (one-way, on state change)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const q = new URLSearchParams();
    if (scene !== "compose") q.set("scene", scene);
    if (drawerOpen && panel) q.set("panel", panel);

    const qs = q.toString();
    const target = qs ? `/?${qs}` : "/";
    const current = window.location.pathname + window.location.search;
    const desired = qs ? `/?${qs}` : "/";
    if (current !== desired) {
      router.replace(target, { scroll: false });
    }
  }, [scene, drawerOpen, panel, router]);

  // Keyboard shortcut: ? toggles the drawer (works anywhere except inputs)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT") return;
      if (e.key === "?" || (e.key === "," && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        toggleDrawer();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleDrawer]);

  return (
    <SceneStage
      scenes={[
        { id: "compose", node: <SceneCompose /> },
        { id: "voice", node: <SceneVoice /> },
        { id: "air", node: <SceneAir /> },
      ]}
    />
  );
}

export default function Studio() {
  return (
    <Suspense fallback={null}>
      <StudioInner />
    </Suspense>
  );
}
