"use client";

/**
 * TopBar — the sticky 64 px header for every News Srshti page.
 * Layout: [SrshtiLogo] ─── [ProgressRail (sm+)] ─── [SettingsGear]
 *
 * Replaces the legacy NewsForgeHeader.
 */

import { Settings2 } from "lucide-react";
import { SrshtiLogo } from "./srshti-logo";
import { ProgressRail } from "./progress-rail";
import { OnAirDot } from "./on-air-dot";
import { useStudio } from "@/lib/studio-state";

export function TopBar() {
  const toggleDrawer = useStudio((s) => s.toggleDrawer);

  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur-md"
      style={{
        backgroundColor: "rgba(5, 5, 7, 0.85)",
        borderBottomColor: "var(--srshti-steel)",
      }}
    >
      <div className="max-w-screen-xl mx-auto h-16 px-6 flex items-center justify-between gap-6">
        <SrshtiLogo />

        {/* Desktop: full progress rail */}
        <div className="hidden sm:block">
          <ProgressRail />
        </div>

        {/* Mobile: just a single active-scene dot */}
        <div className="sm:hidden">
          <OnAirDot size={6} />
        </div>

        <button
          type="button"
          onClick={toggleDrawer}
          aria-label="Open settings drawer"
          className="p-2 rounded-md hover:bg-white/5 transition-colors focus-visible:outline-none focus-visible:ring-2"
          style={{
            color: "var(--srshti-pearl)",
            // @ts-expect-error custom property
            "--tw-ring-color": "var(--srshti-signal)",
          }}
        >
          <Settings2 size={16} />
        </button>
      </div>
    </header>
  );
}
