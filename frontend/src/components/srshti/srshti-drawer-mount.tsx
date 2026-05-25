"use client";

/**
 * SrshtiDrawer — single mount point composing the SettingsDrawer with its
 * three tab contents and a footer showing the backend URL.
 * Imported once at the layout level.
 */

import { SettingsDrawer } from "./settings-drawer";
import { DrawerTabVoices } from "./drawer-tab-voices";
import { DrawerTabEngines } from "./drawer-tab-engines";
import { DrawerTabHistory } from "./drawer-tab-history";
import { NEWS_SRSHTI_BASE } from "@/services/news-srshti-client";

export function SrshtiDrawer() {
  return (
    <SettingsDrawer
      tabs={[
        { id: "voices", label: "Voices", content: <DrawerTabVoices /> },
        { id: "engines", label: "Engines", content: <DrawerTabEngines /> },
        { id: "history", label: "History", content: <DrawerTabHistory /> },
      ]}
      footer={
        <div className="flex items-center justify-between gap-3 text-[11px]">
          <span
            className="font-mono"
            style={{ color: "var(--srshti-ash)" }}
          >
            backend ·{" "}
            <span style={{ color: "var(--srshti-pearl)" }}>
              {NEWS_SRSHTI_BASE}
            </span>
          </span>
        </div>
      }
    />
  );
}
