"use client";

/**
 * SettingsDrawer — slide-in panel from the right that holds the secondary
 * surfaces (Voices, Engines, History). Closed by default; opened via the
 * gear icon in TopBar, the engine pulse strip, or keyboard shortcut.
 *
 * Spec: 480 px on desktop, full-width on mobile, internal tabs across the top,
 * always-visible footer with backend URL + engine status.
 */

import { useEffect } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useStudio, type Panel } from "@/lib/studio-state";

interface DrawerTab {
  id: Panel;
  label: string;
  content: React.ReactNode;
}

interface SettingsDrawerProps {
  tabs: DrawerTab[];
  footer?: React.ReactNode;
}

export function SettingsDrawer({ tabs, footer }: SettingsDrawerProps) {
  const drawerOpen = useStudio((s) => s.drawerOpen);
  const panel = useStudio((s) => s.panel);
  const openPanel = useStudio((s) => s.openPanel);
  const closeDrawer = useStudio((s) => s.closeDrawer);
  const reduceMotion = useReducedMotion();

  // Esc to close
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, closeDrawer]);

  // Lock body scroll while open
  useEffect(() => {
    if (drawerOpen) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = prev;
      };
    }
  }, [drawerOpen]);

  const activeTab = tabs.find((t) => t.id === panel) ?? tabs[0];

  return (
    <AnimatePresence>
      {drawerOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            className="fixed inset-0 z-40"
            style={{ backgroundColor: "rgba(0, 0, 0, 0.5)" }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.2 }}
            onClick={closeDrawer}
            aria-hidden="true"
          />

          {/* Panel */}
          <motion.aside
            role="dialog"
            aria-label="Settings"
            aria-modal="true"
            className="fixed top-0 right-0 z-50 h-screen w-full sm:w-[480px] flex flex-col"
            style={{
              backgroundColor: "var(--srshti-charcoal)",
              borderLeft: "1px solid var(--srshti-steel)",
            }}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{
              duration: reduceMotion ? 0 : 0.24,
              ease: "easeOut",
            }}
          >
            {/* Header */}
            <div
              className="flex items-center justify-between px-5 py-4 border-b shrink-0"
              style={{ borderColor: "var(--srshti-steel)" }}
            >
              <h2
                className="font-display text-lg italic"
                style={{ color: "var(--srshti-bone)" }}
              >
                Settings
              </h2>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close settings"
                className="p-1.5 rounded-md hover:bg-white/5 transition-colors focus-visible:outline-none focus-visible:ring-2"
                style={{
                  color: "var(--srshti-pearl)",
                  // @ts-expect-error custom property
                  "--tw-ring-color": "var(--srshti-signal)",
                }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Tab bar */}
            <nav
              className="flex border-b shrink-0"
              style={{ borderColor: "var(--srshti-steel)" }}
              aria-label="Settings sections"
            >
              {tabs.map((t) => {
                const active = activeTab.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openPanel(t.id)}
                    className={cn(
                      "flex-1 py-3 text-xs uppercase tracking-wider transition-colors",
                      active && "font-semibold",
                    )}
                    style={{
                      color: active
                        ? "var(--srshti-bone)"
                        : "var(--srshti-ash)",
                      borderBottom: active
                        ? "2px solid var(--srshti-signal)"
                        : "2px solid transparent",
                    }}
                    aria-current={active ? "page" : undefined}
                  >
                    {t.label}
                  </button>
                );
              })}
            </nav>

            {/* Active tab content */}
            <div className="flex-1 overflow-y-auto p-5">
              {activeTab.content}
            </div>

            {/* Footer */}
            {footer && (
              <div
                className="border-t p-4 shrink-0"
                style={{
                  borderColor: "var(--srshti-steel)",
                  backgroundColor: "var(--srshti-stage)",
                }}
              >
                {footer}
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
