# News Srshti UI/UX Revamp — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform the existing 5-route VoiceForge Studio app into the cinematic, scene-based "News Srshti" experience defined in `docs/superpowers/specs/2026-05-23-news-srshti-ui-revamp-design.md`, without regressing any script-generation or voice-generation behaviour.

**Architecture:** 5 incremental phases, each leaving the app fully functional at `localhost:3003`. Phase 1 is purely additive (no UI change yet). Phase 2 introduces the new shell while keeping old routes alive. Phase 3 swaps the home route to a Scene Stage and redirects old routes. Phases 4–5 polish.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript 5, Tailwind v4, Framer Motion, Lucide React, shadcn/ui (existing), Sonner (toasts, existing), `next/font` for typography.

**Working directory:** `C:\Users\ASUS\OneDrive\Desktop\VoiceForgeStudio\frontend\`

**Verification rule:** After every task, run `npm run type-check` and curl `localhost:3003` (all 5 existing routes must return 200) before committing. If anything regresses, fix before moving on.

---

## File Structure Overview

### New files (created during revamp)

```
frontend/src/
├── lib/
│   └── srshti-theme.ts                     # Tailwind extensions + token exports
├── components/srshti/
│   ├── on-air-dot.tsx                      # Pulsing red dot
│   ├── srshti-logo.tsx                     # Dot + wordmark
│   ├── progress-rail.tsx                   # Scene dots (compose/voice/air)
│   ├── top-bar.tsx                         # Sticky 64px header
│   ├── engine-pulse-strip.tsx              # Bottom 32px engine row
│   ├── settings-drawer.tsx                 # Slide-in panel shell
│   ├── drawer-tab-voices.tsx               # Voices tab (wraps existing card)
│   ├── drawer-tab-engines.tsx              # Engines tab (wraps existing card)
│   ├── drawer-tab-history.tsx              # History tab (wraps existing item)
│   ├── scene-stage.tsx                     # Scene container + transitions
│   ├── scene-compose.tsx                   # Scene 1 (script gen)
│   ├── scene-voice.tsx                     # Scene 2 (voice picker)
│   ├── scene-air.tsx                       # Scene 3 (audio output)
│   ├── topic-input.tsx                     # Elegant textarea + upload
│   ├── script-editor.tsx                   # Teleprompter-styled wrap of editable-script
│   ├── voice-card-carousel.tsx             # Horizontal voice picker
│   ├── audio-stage.tsx                     # Custom audio player
│   ├── live-waveform.tsx                   # Web Audio API visualiser
│   └── cinematic-loader.tsx                # Staged status string
└── lib/
    └── studio-state.ts                     # Zustand store for scene/drawer state
```

### Modified files

```
frontend/src/
├── app/
│   ├── globals.css                         # CSS variables → Srshti palette
│   ├── layout.tsx                          # Load 3 fonts, swap header
│   └── page.tsx                            # Becomes Studio shell (Phase 3)
└── lib/
    └── constants.ts                        # APP_NAME → "News Srshti"
```

### Retired files (deleted in Phase 3)

```
frontend/src/
├── components/newsforge/
│   ├── newsforge-header.tsx                # Replaced by top-bar
│   └── step-indicator.tsx                  # Replaced by progress-rail
└── app/
    ├── voice/page.tsx                      # Folded into Scene 2
    ├── voices/page.tsx                     # Folded into drawer
    ├── history/page.tsx                    # Folded into drawer
    └── engines/page.tsx                    # Folded into drawer
```

### Reused unchanged

```
frontend/src/
├── components/voice/                       # All 9 components reused (drawer + scenes)
├── components/newsforge/                   # Script-gen UI reused inside Scene 1
│   ├── input-step.tsx
│   ├── qa-step.tsx
│   ├── script-step.tsx
│   ├── editable-script.tsx
│   ├── newsforge-card.tsx (theme follows new vars)
│   └── ...10 other components
├── services/                               # All services unchanged
└── lib/audio-store.ts, engine-display.ts   # Unchanged
```

---

# PHASE 1 — Brand Foundation (zero functional change)

> **Outcome:** New palette, fonts, and logo are loaded. App looks reskinned but all 5 routes work exactly as before.
> **Risk:** Very low — purely additive CSS/asset changes.

---

### Task 1: Install Framer Motion and confirm dependencies

**Files:**
- Modify: `frontend/package.json`

- [ ] **Step 1: Check current deps**

Run from `frontend/`:
```bash
npm ls framer-motion sonner @radix-ui/react-dialog zustand
```
Expected: `framer-motion`, `sonner`, `@radix-ui/react-dialog` already present.

- [ ] **Step 2: Install missing**

```bash
npm install zustand
```
Expected: clean install, no peer dep errors.

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore(deps): add zustand for studio state"
```

---

### Task 2: Add Srshti palette to globals.css

**Files:**
- Modify: `frontend/src/app/globals.css` (CSS variables block, around lines 44–69)

**Affects:** Every component that uses `var(--nf-*)` variables — they keep working because we preserve the old names AND add new ones.
**Risk:** Low — additive. Existing components keep their `--nf-*` references; new components will use `--srshti-*`.

- [ ] **Step 1: Read current variables**

Read `frontend/src/app/globals.css` lines 1–100 to know exactly where to add.

- [ ] **Step 2: Add Srshti variables block**

In `:root` (or wherever the existing `--nf-*` block lives), APPEND (do not replace):

```css
:root {
  /* ── Srshti palette (new) ────────────────────────────────── */
  --srshti-stage:          #050507;
  --srshti-charcoal:       #0F0F12;
  --srshti-steel:          #1A1A1F;
  --srshti-signal:         #DC2626;
  --srshti-signal-glow:    #FF3838;
  --srshti-bone:           #F5F1E8;
  --srshti-pearl:          #E8E8EC;
  --srshti-ash:            #6B6B70;
  --srshti-live:           #4ADE80;
  --srshti-warning:        #F59E0B;

  /* Alias the old --nf-* variables to the new palette so existing
     components inherit the new look without code changes. */
  --nf-bg:                 var(--srshti-stage);
  --nf-surface:            var(--srshti-charcoal);
  --nf-surface-raised:     var(--srshti-steel);
  --nf-accent:             var(--srshti-signal);
  --nf-border:             rgba(255, 255, 255, 0.06);
  --nf-text-primary:       var(--srshti-pearl);
  --nf-text-secondary:     #A1A1AA;
  --nf-text-muted:         var(--srshti-ash);
}
```

- [ ] **Step 3: Verify in browser**

Hard-refresh `localhost:3003`. The app should still render — colours should look ALMOST identical (red is the same #DC2626; background gets very slightly darker; text slightly warmer).

- [ ] **Step 4: Type-check + curl smoke**

```bash
npm run type-check
for p in / /voice /voices /history /engines; do curl -s -o /dev/null -w "%{http_code} $p\n" http://localhost:3003$p; done
```
Expected: zero TS errors. All 5 routes 200.

- [ ] **Step 5: Commit**

```bash
git add src/app/globals.css
git commit -m "style(srshti): add palette CSS variables, alias old --nf-* to new tokens"
```

---

### Task 3: Load Fraunces, Inter, JetBrains Mono via next/font

**Files:**
- Modify: `frontend/src/app/layout.tsx`

**Affects:** Font loading and CSS class names. Existing fonts (whatever NewsForge loads) get swapped for the spec'd three.
**Risk:** Low — fonts swap, all text re-renders. No layout shift expected (Fraunces and Inter have similar metrics).

- [ ] **Step 1: Read current layout.tsx**

Read `frontend/src/app/layout.tsx` to see current font imports.

- [ ] **Step 2: Replace font imports**

At the top of `frontend/src/app/layout.tsx`, replace the existing `next/font` block with:

```tsx
import { Fraunces, Inter, JetBrains_Mono } from "next/font/google";

const fontDisplay = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
});

const fontBody = Inter({
  subsets: ["latin"],
  variable: "--font-body",
  weight: ["400", "500", "600", "700"],
});

const fontMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["400", "500", "600"],
});
```

- [ ] **Step 3: Apply font variables to `<html>`**

Find the `<html>` tag in the layout JSX. Replace its `className` with:

```tsx
<html
  lang="en"
  className={`dark ${fontDisplay.variable} ${fontBody.variable} ${fontMono.variable}`}
>
```

- [ ] **Step 4: Wire body font in globals.css**

In `frontend/src/app/globals.css`, add (top of file, just under `@import` lines if any):

```css
body {
  font-family: var(--font-body), ui-sans-serif, system-ui, sans-serif;
  background: var(--srshti-stage);
  color: var(--srshti-pearl);
}

.font-display {
  font-family: var(--font-display), Georgia, serif;
}

.font-mono {
  font-family: var(--font-mono), ui-monospace, "SF Mono", monospace;
}
```

- [ ] **Step 5: Visual smoke**

Refresh `localhost:3003`. Body text should now be Inter. No layout shift.

- [ ] **Step 6: Type-check + route smoke**

```bash
npm run type-check
for p in / /voice /voices /history /engines; do curl -s -o /dev/null -w "%{http_code} $p\n" http://localhost:3003$p; done
```
Expected: all 200, no TS errors.

- [ ] **Step 7: Commit**

```bash
git add src/app/layout.tsx src/app/globals.css
git commit -m "style(srshti): load Fraunces + Inter + JetBrains Mono via next/font"
```

---

### Task 4: Build OnAirDot component

**Files:**
- Create: `frontend/src/components/srshti/on-air-dot.tsx`

**Affects:** New file only. Not yet imported anywhere.
**Risk:** None.

- [ ] **Step 1: Create file**

```tsx
"use client";

import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

interface Props {
  size?: number;          // px diameter
  active?: boolean;       // pulses when true
  className?: string;
}

export function OnAirDot({ size = 8, active = true, className }: Props) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.span
      aria-hidden="true"
      className={cn("inline-block rounded-full", className)}
      style={{
        width: size,
        height: size,
        backgroundColor: "var(--srshti-signal)",
        boxShadow: active
          ? "0 0 12px var(--srshti-signal-glow)"
          : "none",
      }}
      animate={
        active && !reduceMotion
          ? { opacity: [0.55, 1, 0.55] }
          : { opacity: active ? 1 : 0.4 }
      }
      transition={{
        duration: 2,
        repeat: Infinity,
        ease: "easeInOut",
      }}
    />
  );
}
```

- [ ] **Step 2: Quick render test (manual)**

Temporarily import in `src/app/page.tsx` somewhere visible:
```tsx
import { OnAirDot } from "@/components/srshti/on-air-dot";
// inside JSX: <OnAirDot size={10} />
```
Refresh, confirm a red dot pulses. Remove the temp import.

- [ ] **Step 3: Type-check**

```bash
npm run type-check
```

- [ ] **Step 4: Commit**

```bash
git add src/components/srshti/on-air-dot.tsx
git commit -m "feat(srshti): add OnAirDot component (pulsing signal indicator)"
```

---

### Task 5: Build SrshtiLogo component

**Files:**
- Create: `frontend/src/components/srshti/srshti-logo.tsx`

- [ ] **Step 1: Create file**

```tsx
"use client";

import Link from "next/link";
import { OnAirDot } from "./on-air-dot";

interface Props {
  variant?: "default" | "compact";
  href?: string;
}

export function SrshtiLogo({ variant = "default", href = "/" }: Props) {
  const content = (
    <span className="inline-flex items-center gap-2.5">
      <OnAirDot size={variant === "compact" ? 6 : 8} />
      <span
        className="font-display italic font-semibold tracking-tight"
        style={{
          fontSize: variant === "compact" ? "1rem" : "1.15rem",
          color: "var(--srshti-bone)",
          lineHeight: 1,
        }}
      >
        News&nbsp;Srshti
      </span>
    </span>
  );

  if (href) {
    return (
      <Link href={href} className="inline-flex items-center">
        {content}
      </Link>
    );
  }
  return content;
}
```

- [ ] **Step 2: Type-check**

```bash
npm run type-check
```

- [ ] **Step 3: Commit**

```bash
git add src/components/srshti/srshti-logo.tsx
git commit -m "feat(srshti): add SrshtiLogo component (dot + wordmark)"
```

---

### Task 6: Update APP_NAME constant

**Files:**
- Modify: `frontend/src/lib/constants.ts`

**Affects:** Everywhere that imports `APP_NAME` (currently the old newsforge-header and a few places). Cosmetic only.
**Risk:** Very low.

- [ ] **Step 1: Read current constants.ts**

Read `frontend/src/lib/constants.ts` to confirm line numbers.

- [ ] **Step 2: Edit values**

Replace the existing two lines:
```ts
export const APP_NAME = "VoiceForge Studio";
export const APP_TAGLINE = "From topic to broadcast voiceover — in one app.";
```
with:
```ts
export const APP_NAME = "News Srshti";
export const APP_TAGLINE = "Where every story comes into being.";
```

- [ ] **Step 3: Type-check + visual smoke**

```bash
npm run type-check
```
Refresh `localhost:3003` — the header should now say "News Srshti".

- [ ] **Step 4: Commit**

```bash
git add src/lib/constants.ts
git commit -m "feat(srshti): rename app to News Srshti"
```

---

### Task 7: PHASE 1 CHECKPOINT — verify nothing regressed

- [ ] **Step 1: Full route smoke**

```bash
for p in / /voice /voices /history /engines; do
  echo -n "  $p → "
  curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3003$p
done
```
Expected: all 200.

- [ ] **Step 2: Generate a script end-to-end**

Open `localhost:3003`, enter a test topic, click Generate. Verify it produces a script via Gemini/Groq. (If your API keys are intact this should still work.)

- [ ] **Step 3: Generate audio**

Click Continue to Voice, pick a profile, click Generate. Verify Fish S2 Pro returns broadcast audio.

- [ ] **Step 4: tag the commit**

```bash
git tag srshti-phase-1
```

---

# PHASE 2 — Shell (top-bar + drawer)

> **Outcome:** New cinematic header + slide-in settings drawer. Drawer tabs show the existing Voices/Engines/History UIs reskinned. Old routes still work — drawer is additive.
> **Risk:** Low — old routes remain. Only `newsforge-header` is replaced; everything else is additive.

---

### Task 8: Build studio-state (zustand store)

**Files:**
- Create: `frontend/src/lib/studio-state.ts`

**Affects:** New module, no imports yet.
**Risk:** None.

- [ ] **Step 1: Create file**

```ts
"use client";

import { create } from "zustand";

export type Scene = "compose" | "voice" | "air";
export type Panel = "voices" | "engines" | "history" | null;

interface StudioState {
  scene: Scene;
  panel: Panel;
  drawerOpen: boolean;

  setScene: (s: Scene) => void;
  openPanel: (p: Exclude<Panel, null>) => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
}

export const useStudio = create<StudioState>((set) => ({
  scene: "compose",
  panel: null,
  drawerOpen: false,

  setScene: (s) => set({ scene: s }),
  openPanel: (p) => set({ panel: p, drawerOpen: true }),
  closeDrawer: () => set({ drawerOpen: false }),
  toggleDrawer: () =>
    set((state) => ({
      drawerOpen: !state.drawerOpen,
      panel: state.panel ?? "voices",
    })),
}));
```

- [ ] **Step 2: Type-check**

```bash
npm run type-check
```

- [ ] **Step 3: Commit**

```bash
git add src/lib/studio-state.ts
git commit -m "feat(srshti): add zustand studio state (scene + drawer)"
```

---

### Task 9: Build ProgressRail component

**Files:**
- Create: `frontend/src/components/srshti/progress-rail.tsx`

- [ ] **Step 1: Create file**

```tsx
"use client";

import { useStudio, type Scene } from "@/lib/studio-state";
import { OnAirDot } from "./on-air-dot";
import { cn } from "@/lib/utils";

const SCENES: { id: Scene; label: string }[] = [
  { id: "compose", label: "Compose" },
  { id: "voice", label: "Voice" },
  { id: "air", label: "Air" },
];

export function ProgressRail() {
  const { scene, setScene } = useStudio();
  const currentIndex = SCENES.findIndex((s) => s.id === scene);

  return (
    <ol className="flex items-center gap-3 text-xs">
      {SCENES.map((s, i) => {
        const completed = i < currentIndex;
        const active = i === currentIndex;
        return (
          <li key={s.id} className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => i <= currentIndex && setScene(s.id)}
              disabled={i > currentIndex}
              className={cn(
                "flex items-center gap-1.5 px-1 py-1 rounded transition-opacity",
                i > currentIndex && "opacity-40 cursor-not-allowed",
              )}
              aria-current={active ? "step" : undefined}
            >
              {active ? (
                <OnAirDot size={6} />
              ) : (
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: completed
                      ? "var(--srshti-bone)"
                      : "transparent",
                    border: completed
                      ? "none"
                      : "1px solid var(--srshti-ash)",
                  }}
                  aria-hidden="true"
                />
              )}
              <span
                className="uppercase tracking-wider font-medium"
                style={{
                  color: active
                    ? "var(--srshti-bone)"
                    : completed
                    ? "var(--srshti-pearl)"
                    : "var(--srshti-ash)",
                }}
              >
                {s.label}
              </span>
            </button>
            {i < SCENES.length - 1 && (
              <span
                className="inline-block w-6 h-px"
                style={{ backgroundColor: "var(--srshti-ash)", opacity: 0.4 }}
                aria-hidden="true"
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
```

- [ ] **Step 2: Type-check**

```bash
npm run type-check
```

- [ ] **Step 3: Commit**

```bash
git add src/components/srshti/progress-rail.tsx
git commit -m "feat(srshti): add ProgressRail (clickable scene dots)"
```

---

### Task 10: Build TopBar component

**Files:**
- Create: `frontend/src/components/srshti/top-bar.tsx`

- [ ] **Step 1: Create file**

```tsx
"use client";

import { Settings2 } from "lucide-react";
import { SrshtiLogo } from "./srshti-logo";
import { ProgressRail } from "./progress-rail";
import { useStudio } from "@/lib/studio-state";

export function TopBar() {
  const { toggleDrawer } = useStudio();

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

        <div className="hidden sm:block">
          <ProgressRail />
        </div>

        <button
          type="button"
          onClick={toggleDrawer}
          aria-label="Open settings"
          className="p-2 rounded-md hover:bg-white/5 transition-colors"
          style={{ color: "var(--srshti-pearl)" }}
        >
          <Settings2 size={16} />
        </button>
      </div>
    </header>
  );
}
```

- [ ] **Step 2: Type-check**

```bash
npm run type-check
```

- [ ] **Step 3: Commit**

```bash
git add src/components/srshti/top-bar.tsx
git commit -m "feat(srshti): add TopBar (logo + rail + settings gear)"
```

---

### Task 11: Build SettingsDrawer shell

**Files:**
- Create: `frontend/src/components/srshti/settings-drawer.tsx`

- [ ] **Step 1: Create file**

```tsx
"use client";

import { useEffect } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useStudio, type Panel } from "@/lib/studio-state";

interface DrawerTab {
  id: Exclude<Panel, null>;
  label: string;
  content: React.ReactNode;
}

interface Props {
  tabs: DrawerTab[];
  footer?: React.ReactNode;
}

export function SettingsDrawer({ tabs, footer }: Props) {
  const { drawerOpen, panel, openPanel, closeDrawer } = useStudio();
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

  const activeTab = tabs.find((t) => t.id === panel) ?? tabs[0];

  return (
    <AnimatePresence>
      {drawerOpen && (
        <>
          <motion.div
            className="fixed inset-0 z-40"
            style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.2 }}
            onClick={closeDrawer}
            aria-hidden="true"
          />
          <motion.aside
            role="dialog"
            aria-label="Settings"
            className="fixed top-0 right-0 z-50 h-screen w-full sm:w-[480px] flex flex-col"
            style={{
              backgroundColor: "var(--srshti-charcoal)",
              borderLeft: "1px solid var(--srshti-steel)",
            }}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: reduceMotion ? 0 : 0.24, ease: "easeOut" }}
          >
            {/* Header */}
            <div
              className="flex items-center justify-between p-5 border-b"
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
                className="p-1.5 rounded-md hover:bg-white/5"
                style={{ color: "var(--srshti-pearl)" }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Tabs */}
            <nav
              className="flex border-b"
              style={{ borderColor: "var(--srshti-steel)" }}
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
                  >
                    {t.label}
                  </button>
                );
              })}
            </nav>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-5">
              {activeTab.content}
            </div>

            {/* Footer */}
            {footer && (
              <div
                className="border-t p-4"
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
```

- [ ] **Step 2: Type-check**

```bash
npm run type-check
```

- [ ] **Step 3: Commit**

```bash
git add src/components/srshti/settings-drawer.tsx
git commit -m "feat(srshti): add SettingsDrawer shell (slide-in + tabs)"
```

---

### Task 12: Build the three drawer tab content wrappers

**Files:**
- Create: `frontend/src/components/srshti/drawer-tab-voices.tsx`
- Create: `frontend/src/components/srshti/drawer-tab-engines.tsx`
- Create: `frontend/src/components/srshti/drawer-tab-history.tsx`

**Strategy:** Each tab is a thin wrapper that imports the existing page's hooks and components and renders them inside the drawer. We avoid duplicating logic.

- [ ] **Step 1: Create drawer-tab-voices.tsx**

```tsx
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { VoiceProfileManagerCard } from "@/components/voice/voice-profile-manager-card";
import { getVoices, getReferenceAudioUrl } from "@/services/voiceforge-client";
import type { VoiceProfile } from "@/types/voiceforge";

export function DrawerTabVoices() {
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const refresh = useCallback(async () => {
    try {
      setVoices(await getVoices());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function togglePlay(id: string) {
    if (playingId === id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    audioRef.current?.pause();
    const a = new Audio(getReferenceAudioUrl(id));
    a.onended = () => setPlayingId(null);
    a.onerror = () => setPlayingId(null);
    a.play().catch(() => setPlayingId(null));
    audioRef.current = a;
    setPlayingId(id);
  }

  useEffect(() => () => audioRef.current?.pause(), []);

  if (error) {
    return (
      <p
        className="text-sm font-mono"
        style={{ color: "rgb(252, 165, 165)" }}
      >
        {error}
      </p>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-3">
      {voices.map((p) => (
        <VoiceProfileManagerCard
          key={p.profile_id}
          profile={p}
          onChange={refresh}
          isPlaying={playingId === p.profile_id}
          onTogglePlay={() => togglePlay(p.profile_id)}
        />
      ))}
    </div>
  );
}
```

- [ ] **Step 2: Create drawer-tab-engines.tsx**

```tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { EngineCard } from "@/components/voice/engine-card";
import { Button } from "@/components/ui/button";
import { getEngines } from "@/services/voiceforge-client";
import type { VoiceForgeEngine } from "@/types/voiceforge";

const PRIMARY = ["fish_s2_pro_v2"];
const FALLBACK = ["voxtral_tts", "xtts_v2", "edge_tts"];
const RETIRED = ["fish_s2_pro"];

export function DrawerTabEngines() {
  const [engines, setEngines] = useState<VoiceForgeEngine[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setEngines(await getEngines());
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const byType = new Map(engines.map((e) => [e.engine_type, e]));
  const get = (keys: string[]) =>
    keys.map((k) => byType.get(k)).filter(Boolean) as VoiceForgeEngine[];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={refresh}
          disabled={loading}
          style={{
            borderColor: "var(--srshti-steel)",
            color: "var(--srshti-pearl)",
            backgroundColor: "transparent",
          }}
        >
          <RefreshCw
            className={`mr-1.5 h-3 w-3 ${loading ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
      </div>
      {err && (
        <p
          className="text-xs font-mono"
          style={{ color: "rgb(252, 165, 165)" }}
        >
          {err}
        </p>
      )}
      <Section title="Primary">
        {get(PRIMARY).map((e) => (
          <EngineCard key={e.engine_type} engine={e} />
        ))}
      </Section>
      <Section title="Fallback chain">
        {get(FALLBACK).map((e) => (
          <EngineCard key={e.engine_type} engine={e} />
        ))}
      </Section>
      <Section title="Retired">
        {get(RETIRED).map((e) => (
          <EngineCard key={e.engine_type} engine={e} retired />
        ))}
      </Section>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h3
        className="text-[10px] uppercase tracking-widest mb-2"
        style={{ color: "var(--srshti-ash)" }}
      >
        {title}
      </h3>
      <div className="space-y-2">{children}</div>
    </div>
  );
}
```

- [ ] **Step 3: Create drawer-tab-history.tsx**

```tsx
"use client";

import { useEffect, useState } from "react";
import { Trash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HistoryItem } from "@/components/voice/history-item";
import { clearAudioBlobs } from "@/lib/audio-store";
import type { GenerationHistory } from "@/types/voiceforge";

const KEY = "voiceforge_history";

export function DrawerTabHistory() {
  const [history, setHistory] = useState<GenerationHistory[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) setHistory(parsed);
    } catch {
      /* corrupt */
    }
  }, []);

  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 3000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  function persist(next: GenerationHistory[]) {
    setHistory(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(KEY, JSON.stringify(next));
    }
  }

  function handleDelete(id: string) {
    persist(history.filter((h) => h.id !== id));
  }

  function handleClear() {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    clearAudioBlobs();
    persist([]);
    setConfirmClear(false);
  }

  const sorted = [...history].reverse();

  if (sorted.length === 0) {
    return (
      <div className="py-12 text-center">
        <div
          className="mx-auto w-32 h-px mb-4"
          style={{ backgroundColor: "var(--srshti-bone)", opacity: 0.3 }}
        />
        <p className="text-sm" style={{ color: "var(--srshti-ash)" }}>
          Your broadcasts will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={handleClear}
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
          <Trash size={13} className="mr-1.5" />
          {confirmClear ? "Click again to confirm" : "Clear all"}
        </Button>
      </div>
      {sorted.map((item) => (
        <HistoryItem key={item.id} item={item} onDelete={handleDelete} />
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Type-check**

```bash
npm run type-check
```

- [ ] **Step 5: Commit**

```bash
git add src/components/srshti/drawer-tab-voices.tsx src/components/srshti/drawer-tab-engines.tsx src/components/srshti/drawer-tab-history.tsx
git commit -m "feat(srshti): add three drawer-tab content components"
```

---

### Task 13: Build EnginePulseStrip

**Files:**
- Create: `frontend/src/components/srshti/engine-pulse-strip.tsx`

- [ ] **Step 1: Create file**

```tsx
"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useStudio } from "@/lib/studio-state";
import { getEngines, VOICEFORGE_BASE } from "@/services/voiceforge-client";
import { getEngineDisplay } from "@/lib/engine-display";
import type { VoiceForgeEngine } from "@/types/voiceforge";

const POLL_MS = 15_000;
const ORDER = ["fish_s2_pro_v2", "voxtral_tts", "xtts_v2", "edge_tts"];

export function EnginePulseStrip() {
  const reduceMotion = useReducedMotion();
  const { openPanel } = useStudio();
  const [engines, setEngines] = useState<VoiceForgeEngine[]>([]);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setInterval>;

    const load = async () => {
      try {
        const e = await getEngines();
        if (mounted) {
          setEngines(e);
          setOffline(false);
        }
      } catch {
        if (mounted) setOffline(true);
      }
    };
    load();
    timer = setInterval(load, POLL_MS);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const byType = new Map(engines.map((e) => [e.engine_type, e]));

  return (
    <button
      type="button"
      onClick={() => openPanel("engines")}
      className="w-full border-t flex items-center justify-center gap-6 py-2.5 text-[11px] uppercase tracking-widest transition-colors hover:bg-white/[0.02]"
      style={{
        borderColor: "var(--srshti-steel)",
        color: "var(--srshti-ash)",
        backgroundColor: "rgba(5, 5, 7, 0.5)",
      }}
      aria-label="Engine status (click to open Engines panel)"
    >
      {offline ? (
        <span style={{ color: "rgb(248, 113, 113)" }}>
          ● Backend offline · {VOICEFORGE_BASE}
        </span>
      ) : (
        ORDER.map((key) => {
          const e = byType.get(key);
          const meta = getEngineDisplay(key);
          const ok = e?.is_available ?? false;
          return (
            <span key={key} className="flex items-center gap-1.5">
              <motion.span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: ok
                    ? "var(--srshti-live)"
                    : "var(--srshti-ash)",
                }}
                animate={
                  ok && !reduceMotion ? { opacity: [1, 0.7, 1] } : { opacity: 1 }
                }
                transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
                aria-hidden="true"
              />
              <span className="font-mono">{meta.name.split(" ")[0]}</span>
            </span>
          );
        })
      )}
    </button>
  );
}
```

- [ ] **Step 2: Type-check**

```bash
npm run type-check
```

- [ ] **Step 3: Commit**

```bash
git add src/components/srshti/engine-pulse-strip.tsx
git commit -m "feat(srshti): add EnginePulseStrip (bottom engine row, polls /engines)"
```

---

### Task 14: Wire TopBar + Drawer + PulseStrip into layout.tsx (REPLACING newsforge-header)

**Files:**
- Modify: `frontend/src/app/layout.tsx`

**Affects:** The layout wrapper for every page. Old header disappears; new shell appears on every route.
**Risk:** Medium — every page re-renders. Old `/voice`, `/voices`, etc. pages will now also show the new top-bar + drawer above their content. Since the drawer is closed by default and old route content is unchanged, this should be visually clean (just a new header).

- [ ] **Step 1: Read current layout.tsx**

Note the current structure (NewsForgeHeader + main + Toaster + ErrorBoundary).

- [ ] **Step 2: Rewrite layout body**

Replace the body JSX in `frontend/src/app/layout.tsx` with:

```tsx
import { Toaster } from "sonner";
import { ErrorBoundary } from "@/components/newsforge/error-boundary";
import { TopBar } from "@/components/srshti/top-bar";
import { EnginePulseStrip } from "@/components/srshti/engine-pulse-strip";
import { SrshtiDrawer } from "@/components/srshti/srshti-drawer-mount";

// keep your existing imports/exports above

return (
  <html lang="en" className={`dark ${fontDisplay.variable} ${fontBody.variable} ${fontMono.variable}`}>
    <body className="min-h-screen flex flex-col">
      <ErrorBoundary>
        <TopBar />
        <main className="flex-1 w-full max-w-screen-xl mx-auto px-6 py-8">
          {children}
        </main>
        <EnginePulseStrip />
        <SrshtiDrawer />
        <Toaster theme="dark" position="top-right" />
      </ErrorBoundary>
    </body>
  </html>
);
```

- [ ] **Step 3: Create the drawer mount component**

Create `frontend/src/components/srshti/srshti-drawer-mount.tsx`:

```tsx
"use client";

import { SettingsDrawer } from "./settings-drawer";
import { DrawerTabVoices } from "./drawer-tab-voices";
import { DrawerTabEngines } from "./drawer-tab-engines";
import { DrawerTabHistory } from "./drawer-tab-history";
import { VOICEFORGE_BASE } from "@/services/voiceforge-client";

export function SrshtiDrawer() {
  return (
    <SettingsDrawer
      tabs={[
        { id: "voices", label: "Voices", content: <DrawerTabVoices /> },
        { id: "engines", label: "Engines", content: <DrawerTabEngines /> },
        { id: "history", label: "History", content: <DrawerTabHistory /> },
      ]}
      footer={
        <div
          className="text-[11px] font-mono"
          style={{ color: "var(--srshti-ash)" }}
        >
          backend · <span style={{ color: "var(--srshti-pearl)" }}>{VOICEFORGE_BASE}</span>
        </div>
      }
    />
  );
}
```

- [ ] **Step 4: Type-check + visual check**

```bash
npm run type-check
```
Refresh `localhost:3003`:
- The new top-bar should appear at the top of every page.
- The engine pulse strip should appear at the bottom.
- Clicking the gear icon should open the drawer.
- Old pages (/voice, /voices, /history, /engines) should still load their content beneath the new shell.

- [ ] **Step 5: Route smoke**

```bash
for p in / /voice /voices /history /engines; do curl -s -o /dev/null -w "%{http_code} $p\n" http://localhost:3003$p; done
```
Expected: all 200.

- [ ] **Step 6: Commit**

```bash
git add src/app/layout.tsx src/components/srshti/srshti-drawer-mount.tsx
git commit -m "feat(srshti): wire TopBar + drawer + pulse strip into layout"
```

---

### Task 15: PHASE 2 CHECKPOINT

- [ ] **Step 1: All routes still respond**

```bash
for p in / /voice /voices /history /engines; do curl -s -o /dev/null -w "%{http_code} $p\n" http://localhost:3003$p; done
```

- [ ] **Step 2: End-to-end generation still works**

Manually: open `localhost:3003`, generate a script, continue to voice, generate audio. Confirm Fish S2 Pro returns broadcast WAV.

- [ ] **Step 3: Drawer works**

- Click gear → drawer slides in
- Click Voices tab → see voice profile cards
- Click Engines tab → see engine cards
- Click History tab → see past generations (or empty state)
- Click engine pulse strip → drawer opens to Engines

- [ ] **Step 4: Tag**

```bash
git tag srshti-phase-2
```

---

# PHASE 3 — Scene Stage (HIGHEST RISK)

> **Outcome:** The home route `/` becomes a Scene Stage with 3 cinematic scenes (Compose / Voice / Air). Old routes (/voice /voices /history /engines) redirect to the new equivalents.
> **Risk:** HIGH — fundamentally restructures the home route. Mitigation: each scene wraps existing components (no logic rewriting); old routes redirect rather than delete (rollback possible until Phase 3 ends).

---

### Task 16: Build SceneStage container

**Files:**
- Create: `frontend/src/components/srshti/scene-stage.tsx`

- [ ] **Step 1: Create file**

```tsx
"use client";

import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { useStudio, type Scene } from "@/lib/studio-state";

interface SceneNode {
  id: Scene;
  node: React.ReactNode;
}

interface Props {
  scenes: SceneNode[];
}

export function SceneStage({ scenes }: Props) {
  const { scene } = useStudio();
  const reduceMotion = useReducedMotion();
  const active = scenes.find((s) => s.id === scene);

  return (
    <div className="relative w-full max-w-3xl mx-auto py-8">
      {/* Screen-reader live region for scene transitions */}
      <div role="status" aria-live="polite" className="sr-only">
        Now {scene === "compose" ? "composing" : scene === "voice" ? "voicing" : "on air"}.
      </div>
      <AnimatePresence mode="wait">
        <motion.div
          key={scene}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
          transition={{ duration: reduceMotion ? 0 : 0.35, ease: "easeOut" }}
        >
          {active?.node}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
```

- [ ] **Step 2: Type-check**

```bash
npm run type-check
```

- [ ] **Step 3: Commit**

```bash
git add src/components/srshti/scene-stage.tsx
git commit -m "feat(srshti): add SceneStage container with crossfade transitions"
```

---

### Task 17: Build SceneCompose (wraps the existing NewsForge state machine)

**Files:**
- Create: `frontend/src/components/srshti/scene-compose.tsx`

**Strategy:** This scene wraps the entire existing NewsForge `app/page.tsx` flow (InputStep → QAStep → ScriptStep) but inside the new visual chrome. We extract NewsForge's existing logic into a hook so it's reusable.

- [ ] **Step 1: Read existing NewsForge page.tsx**

Read `frontend/src/app/page.tsx` (the current NewsForge page). Note the structure: state for `step`, `submission`, `qaResponses`, `generatedScript` + handlers `handleGenerateScript`, `handleQAComplete`.

- [ ] **Step 2: Create scene-compose.tsx that imports the existing newsforge components**

```tsx
"use client";

/**
 * Scene 1 — Compose.
 * Thin shell around the existing NewsForge state machine (Input → QA → Script).
 * The actual script-generation logic lives in the original page.tsx — we
 * temporarily re-export its components here. After Phase 3 we move that
 * logic body into a custom hook.
 *
 * IMPORTANT: this MUST preserve all NewsForge behaviour (Gemini/Groq calls,
 * QA flow, export bar, regenerate flow). Do not modify newsforge components.
 */

import { useStudio } from "@/lib/studio-state";
import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";

// Re-use the original NewsForge page-level state machine by mounting the
// same exported subcomponents directly.
import { InputStep } from "@/components/newsforge/input-step";
import { QAStep } from "@/components/newsforge/qa-step";
import { ScriptStep } from "@/components/newsforge/script-step";
import { useNewsForge } from "@/hooks/use-newsforge"; // created in Task 18

export function SceneCompose() {
  const nf = useNewsForge();
  const { setScene } = useStudio();

  return (
    <div className="space-y-6">
      {nf.step === "input" && (
        <>
          <h1
            className="font-display text-4xl md:text-5xl"
            style={{ color: "var(--srshti-bone)" }}
          >
            Begin a story.
          </h1>
          <InputStep
            onGenerate={nf.handleGenerateScript}
            isGenerating={nf.isGenerating}
          />
        </>
      )}

      {nf.step === "qa" && nf.qaState && (
        <QAStep
          questions={nf.qaState.questions}
          onComplete={nf.handleQAComplete}
          onBack={nf.handleBackToInput}
        />
      )}

      {nf.step === "script" && nf.generatedScript && (
        <>
          <ScriptStep
            script={nf.generatedScript}
            submission={nf.submission}
            onRegenerate={nf.handleRegenerate}
            onBack={nf.handleBackToInput}
          />
          <div className="flex justify-end pt-4">
            <Button
              size="lg"
              onClick={() => {
                // Persist the script for Scene 2 (it reads from localStorage)
                if (typeof window !== "undefined" && nf.generatedScript) {
                  window.localStorage.setItem(
                    "studio:pending-script",
                    nf.generatedScript.fullText,
                  );
                }
                setScene("voice");
              }}
              style={{ backgroundColor: "var(--srshti-signal)", color: "white" }}
            >
              Continue to Voice
              <ArrowRight size={14} className="ml-1.5" />
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Type-check (will fail — useNewsForge not yet defined)**

```bash
npm run type-check
```
Expected: type errors about missing `useNewsForge`. Proceed to Task 18.

- [ ] **Step 4: Commit scaffold**

```bash
git add src/components/srshti/scene-compose.tsx
git commit -m "feat(srshti): scaffold SceneCompose (depends on useNewsForge hook)"
```

---

### Task 18: Extract NewsForge state machine into useNewsForge hook

**Files:**
- Create: `frontend/src/hooks/use-newsforge.ts`
- Read: `frontend/src/app/page.tsx` (extract logic without modifying behaviour)

**Affects:** No behaviour change — the hook contains the same logic that was in the page-level state machine. The original `page.tsx` still exists for now; we'll replace it in Task 20.
**Risk:** Medium — getting the hook signature wrong will break Scene 1. Mitigation: copy state setters and handlers verbatim from the original page.

- [ ] **Step 1: Read the full state machine in the existing page**

Read `frontend/src/app/page.tsx` lines 26–248 (the main `HomePage` function). Identify every piece of `useState`, every handler function, every callback.

- [ ] **Step 2: Create the hook**

Create `frontend/src/hooks/use-newsforge.ts` with the EXACT logic from page.tsx, refactored as a hook. Suggested skeleton — refine to match existing types:

```ts
"use client";

import { useState, useCallback } from "react";
import { toast } from "sonner";
import type {
  UserSubmission,
  GeneratedScript,
  QAState,
  ScriptPreferences,
} from "@/types/newsforge"; // use the actual paths from existing page

export type ComposeStep = "input" | "qa" | "script";

export interface UseNewsForge {
  step: ComposeStep;
  submission: UserSubmission | null;
  qaState: QAState | null;
  generatedScript: GeneratedScript | null;
  isGenerating: boolean;
  handleGenerateScript: (sub: UserSubmission) => Promise<void>;
  handleQAComplete: (responses: Record<string, string>) => Promise<void>;
  handleBackToInput: () => void;
  handleRegenerate: (prefs: ScriptPreferences) => Promise<void>;
}

export function useNewsForge(): UseNewsForge {
  // Copy the body of HomePage() in app/page.tsx verbatim:
  // - state hooks
  // - handleGenerateScript, handleQAComplete, handleRegenerate, etc.
  // Return them in the shape above.

  // ─ start verbatim copy ─
  const [step, setStep] = useState<ComposeStep>("input");
  const [submission, setSubmission] = useState<UserSubmission | null>(null);
  const [qaState, setQAState] = useState<QAState | null>(null);
  const [generatedScript, setGeneratedScript] =
    useState<GeneratedScript | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleGenerateScript = useCallback(async (sub: UserSubmission) => {
    // ... copy exact body from page.tsx handleGenerateScript ...
  }, []);

  const handleQAComplete = useCallback(
    async (responses: Record<string, string>) => {
      // ... copy exact body from page.tsx handleQAComplete ...
    },
    [submission],
  );

  const handleBackToInput = useCallback(() => {
    setStep("input");
    setQAState(null);
    setGeneratedScript(null);
  }, []);

  const handleRegenerate = useCallback(
    async (prefs: ScriptPreferences) => {
      // ... copy exact body from page.tsx handleRegenerate ...
    },
    [submission],
  );
  // ─ end verbatim copy ─

  return {
    step,
    submission,
    qaState,
    generatedScript,
    isGenerating,
    handleGenerateScript,
    handleQAComplete,
    handleBackToInput,
    handleRegenerate,
  };
}
```

- [ ] **Step 3: Fill in the verbatim bodies**

Open the existing `app/page.tsx` and copy each handler body EXACTLY into the hook. Do not refactor logic. If a handler references `setStep`, `setSubmission`, etc., keep those — they're now hook-internal state.

- [ ] **Step 4: Type-check**

```bash
npm run type-check
```
If errors remain about NewsForge types (`UserSubmission`, `GeneratedScript`), check `frontend/src/types/` for the correct file and adjust imports.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/use-newsforge.ts
git commit -m "feat(srshti): extract NewsForge state machine into useNewsForge hook"
```

---

### Task 19: Build SceneVoice + SceneAir

**Files:**
- Create: `frontend/src/components/srshti/scene-voice.tsx`
- Create: `frontend/src/components/srshti/scene-air.tsx`

**Strategy:** Move the body of the existing `/voice` page into SceneVoice + SceneAir, splitting at the point where audio is generated. SceneVoice handles language + voice picker + generate. On success, it stores the result and switches to Scene Air.

- [ ] **Step 1: Read the current /voice page**

Read `frontend/src/app/voice/page.tsx` in full.

- [ ] **Step 2: Create scene-voice.tsx**

```tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Mic2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { LanguageSelector } from "@/components/voice/language-selector";
import { VoiceProfileGrid } from "@/components/voice/voice-profile-grid";
import {
  generateSpeech,
  getVoices,
} from "@/services/voiceforge-client";
import { storeAudioBlob } from "@/lib/audio-store";
import { useStudio } from "@/lib/studio-state";
import { useAirResult } from "@/lib/air-result-store";
import type {
  GenerationHistory,
  GenerationResult,
  VoiceLanguage,
  VoiceProfile,
} from "@/types/voiceforge";

const SCRIPT_KEY = "studio:pending-script";
const HISTORY_KEY = "voiceforge_history";

function pushToHistory(r: GenerationResult, p: VoiceProfile, text: string) {
  if (typeof window === "undefined") return;
  const item: GenerationHistory = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    profile_id: p.profile_id,
    profile_display_name: p.display_name,
    language: r.language,
    text_preview: text.slice(0, 120),
    engine_used: r.engineUsed,
    is_draft: r.isDraft,
    duration_seconds: r.durationSeconds,
    file_size_bytes: r.bytes,
    generation_time_ms: r.generationTime * 1000,
  };
  storeAudioBlob(item.id, r.blobUrl);
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    const list: GenerationHistory[] = raw ? JSON.parse(raw) : [];
    list.push(item);
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(-50)));
  } catch {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify([item]));
  }
}

export function SceneVoice() {
  const { setScene } = useStudio();
  const { setResult } = useAirResult();

  const [script, setScript] = useState("");
  const [language, setLanguage] = useState<VoiceLanguage>("en");
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [selectedProfile, setSelectedProfile] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setScript((window.localStorage.getItem(SCRIPT_KEY) ?? "").trim());
  }, []);

  useEffect(() => {
    let alive = true;
    getVoices()
      .then((v) => alive && setVoices(v))
      .catch((e) => alive && setLoadErr(String(e)));
    return () => {
      alive = false;
    };
  }, []);

  const filtered = useMemo(
    () => voices.filter((v) => v.language === language),
    [voices, language],
  );

  useEffect(() => {
    setSelectedProfile(filtered[0]?.profile_id ?? null);
  }, [filtered]);

  async function handleGenerate() {
    if (!script.trim()) {
      toast.error("No script to speak. Go back to compose.");
      return;
    }
    if (!selectedProfile) {
      toast.error("Pick a voice first.");
      return;
    }
    setGenerating(true);
    try {
      const r = await generateSpeech({
        text: script.trim(),
        profile_id: selectedProfile,
        output_format: "wav",
      });
      const profile = voices.find((v) => v.profile_id === selectedProfile);
      if (profile) pushToHistory(r, profile, script.trim());
      setResult(r);
      toast.success(`Generated via ${r.engineUsed}`);
      setScene("air");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-6">
      <h1
        className="font-display text-3xl md:text-4xl"
        style={{ color: "var(--srshti-bone)" }}
      >
        Find the voice for this story.
      </h1>

      {!script && (
        <div
          className="rounded-lg border p-4 text-sm"
          style={{
            borderColor: "var(--srshti-steel)",
            backgroundColor: "var(--srshti-charcoal)",
            color: "var(--srshti-ash)",
          }}
        >
          No script yet — go back to <em>Compose</em> first.
        </div>
      )}

      <section>
        <h2
          className="text-xs uppercase tracking-widest mb-3"
          style={{ color: "var(--srshti-ash)" }}
        >
          Language
        </h2>
        <LanguageSelector value={language} onChange={setLanguage} />
      </section>

      <section>
        <h2
          className="text-xs uppercase tracking-widest mb-3"
          style={{ color: "var(--srshti-ash)" }}
        >
          Anchor Voice
        </h2>
        {loadErr && (
          <p className="text-xs font-mono" style={{ color: "rgb(252, 165, 165)" }}>
            {loadErr}
          </p>
        )}
        <VoiceProfileGrid
          profiles={filtered}
          value={selectedProfile}
          onChange={setSelectedProfile}
        />
      </section>

      <div className="flex justify-end pt-4">
        <Button
          size="lg"
          onClick={handleGenerate}
          disabled={generating || !script || !selectedProfile}
          style={{ backgroundColor: "var(--srshti-signal)", color: "white" }}
        >
          {generating ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Generating broadcast…
            </>
          ) : (
            <>
              <Mic2 className="mr-2 h-4 w-4" />
              Generate Broadcast
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Create the air-result-store**

Create `frontend/src/lib/air-result-store.ts`:

```ts
"use client";

import { create } from "zustand";
import type { GenerationResult } from "@/types/voiceforge";

interface State {
  result: GenerationResult | null;
  setResult: (r: GenerationResult | null) => void;
}

export const useAirResult = create<State>((set) => ({
  result: null,
  setResult: (r) => set({ result: r }),
}));
```

- [ ] **Step 4: Create scene-air.tsx**

```tsx
"use client";

import { useEffect } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AudioResult } from "@/components/voice/audio-result";
import { useAirResult } from "@/lib/air-result-store";
import { useStudio } from "@/lib/studio-state";

export function SceneAir() {
  const { result, setResult } = useAirResult();
  const { setScene } = useStudio();

  useEffect(() => {
    if (!result) {
      // No generation yet — bounce back to voice
      setScene("voice");
    }
  }, [result, setScene]);

  if (!result) return null;

  return (
    <div className="space-y-6">
      <h1
        className="font-display text-3xl md:text-4xl"
        style={{ color: "var(--srshti-bone)" }}
      >
        On air.
      </h1>

      <AudioResult result={result} />

      <div className="flex justify-end pt-4">
        <Button
          size="lg"
          variant="outline"
          onClick={() => {
            setResult(null);
            setScene("compose");
            if (typeof window !== "undefined") {
              window.localStorage.removeItem("studio:pending-script");
            }
          }}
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
```

- [ ] **Step 5: Type-check**

```bash
npm run type-check
```

- [ ] **Step 6: Commit**

```bash
git add src/components/srshti/scene-voice.tsx src/components/srshti/scene-air.tsx src/lib/air-result-store.ts
git commit -m "feat(srshti): add SceneVoice + SceneAir + air-result store"
```

---

### Task 20: Rewrite app/page.tsx as the Studio shell

**Files:**
- Replace: `frontend/src/app/page.tsx`

**Affects:** The home route. After this task, `/` shows the new SceneStage with whichever scene is active.
**Risk:** HIGH — this is the cutover. Backup the old file first.

- [ ] **Step 1: Backup the existing page**

```bash
cp src/app/page.tsx src/app/page.tsx.before_srshti
```

- [ ] **Step 2: Replace page.tsx with the Studio shell**

```tsx
"use client";

import { useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { SceneStage } from "@/components/srshti/scene-stage";
import { SceneCompose } from "@/components/srshti/scene-compose";
import { SceneVoice } from "@/components/srshti/scene-voice";
import { SceneAir } from "@/components/srshti/scene-air";
import { useStudio, type Scene, type Panel } from "@/lib/studio-state";

const VALID_SCENES: Scene[] = ["compose", "voice", "air"];
const VALID_PANELS: Panel[] = ["voices", "engines", "history"];

export default function Studio() {
  const params = useSearchParams();
  const router = useRouter();
  const { setScene, openPanel, closeDrawer, scene, drawerOpen, panel } =
    useStudio();

  // Sync URL → state on mount + on URL change
  useEffect(() => {
    const urlScene = params.get("scene") as Scene | null;
    const urlPanel = params.get("panel") as Exclude<Panel, null> | null;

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

  // Sync state → URL when state changes
  useEffect(() => {
    const q = new URLSearchParams();
    if (scene !== "compose") q.set("scene", scene);
    if (drawerOpen && panel) q.set("panel", panel);
    const qs = q.toString();
    const target = qs ? `/?${qs}` : "/";
    if (typeof window !== "undefined" && window.location.search !== (qs ? `?${qs}` : "")) {
      router.replace(target, { scroll: false });
    }
  }, [scene, drawerOpen, panel, router]);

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
```

- [ ] **Step 3: Type-check + smoke**

```bash
npm run type-check
```

Open `localhost:3003`:
- See "Begin a story." headline + topic input (Scene 1).
- Generate a script: should work via existing useNewsForge hook.
- Click "Continue to Voice" → Scene 2.
- Pick voice, click Generate → Scene 3 with audio.
- Click "Start a new story" → back to Scene 1.

- [ ] **Step 4: Commit**

```bash
git add src/app/page.tsx
git commit -m "feat(srshti): replace home page with SceneStage shell"
```

---

### Task 21: Convert old routes to redirects

**Files:**
- Modify: `frontend/src/app/voice/page.tsx` → redirect
- Modify: `frontend/src/app/voices/page.tsx` → redirect
- Modify: `frontend/src/app/history/page.tsx` → redirect
- Modify: `frontend/src/app/engines/page.tsx` → redirect

**Affects:** Old bookmarks. After this task, hitting `/voice` redirects to `/?scene=voice`, etc.
**Risk:** Low — we're replacing each file with a tiny redirect component. Old bookmarks still work.

- [ ] **Step 1: Replace /voice/page.tsx**

```tsx
import { redirect } from "next/navigation";
export default function VoiceRedirect() {
  redirect("/?scene=voice");
}
```

- [ ] **Step 2: Replace /voices/page.tsx**

```tsx
import { redirect } from "next/navigation";
export default function VoicesRedirect() {
  redirect("/?panel=voices");
}
```

- [ ] **Step 3: Replace /history/page.tsx**

```tsx
import { redirect } from "next/navigation";
export default function HistoryRedirect() {
  redirect("/?panel=history");
}
```

- [ ] **Step 4: Replace /engines/page.tsx**

```tsx
import { redirect } from "next/navigation";
export default function EnginesRedirect() {
  redirect("/?panel=engines");
}
```

- [ ] **Step 5: Type-check + smoke**

```bash
npm run type-check
for p in /voice /voices /history /engines; do
  echo -n "  $p → "
  curl -s -o /dev/null -w "%{http_code} → final: " http://localhost:3003$p
  curl -sL -o /dev/null -w "%{url_effective}\n" http://localhost:3003$p
done
```
Expected: 307 redirect followed by 200 on `/?scene=*` or `/?panel=*`.

- [ ] **Step 6: Commit**

```bash
git add src/app/voice/page.tsx src/app/voices/page.tsx src/app/history/page.tsx src/app/engines/page.tsx
git commit -m "feat(srshti): redirect /voice /voices /history /engines to Studio + drawer"
```

---

### Task 22: PHASE 3 CHECKPOINT — end-to-end verification

- [ ] **Step 1: Full route check**

```bash
for p in / /voice /voices /history /engines; do
  echo -n "  $p → "
  curl -sL -o /dev/null -w "%{http_code} %{url_effective}\n" http://localhost:3003$p
done
```
Expected:
- `/` → 200 at `/`
- `/voice` → redirects to `/?scene=voice`, 200
- `/voices` → redirects to `/?panel=voices`, 200
- `/history` → redirects to `/?panel=history`, 200
- `/engines` → redirects to `/?panel=engines`, 200

- [ ] **Step 2: Full e2e**

Manually walk through the entire flow:
1. Open `localhost:3003`
2. Enter a topic
3. Generate script (works via existing Gemini/Groq pipeline)
4. Click Continue to Voice (URL becomes `/?scene=voice`)
5. Pick a voice, click Generate (URL stays `/?scene=voice`)
6. Audio plays in Scene Air (URL becomes `/?scene=air`)
7. Click Start a new story → back to Scene 1 (URL becomes `/`)

Then test the drawer:
1. Click gear icon → drawer opens to Voices tab (URL becomes `?panel=voices`)
2. Switch to Engines, then History
3. Press Esc → drawer closes
4. Click engine pulse strip → drawer opens to Engines

- [ ] **Step 3: Tag**

```bash
git tag srshti-phase-3
```

---

# PHASE 4 — Scene Polish

> **Outcome:** Cinematic loaders, live waveform, custom audio player, refined input components, explicit empty/error/success states.

---

### Task 23: Build CinematicLoader

**Files:**
- Create: `frontend/src/components/srshti/cinematic-loader.tsx`

- [ ] **Step 1: Create file**

```tsx
"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { OnAirDot } from "./on-air-dot";

interface Props {
  stages: string[];
  intervalMs?: number;
}

export function CinematicLoader({ stages, intervalMs = 1800 }: Props) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const t = setInterval(
      () => setIndex((i) => Math.min(i + 1, stages.length - 1)),
      intervalMs,
    );
    return () => clearInterval(t);
  }, [stages.length, intervalMs]);

  return (
    <div className="flex items-center gap-3 py-3">
      <OnAirDot size={10} active />
      <motion.span
        key={index}
        initial={{ opacity: 0, x: 4 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.2 }}
        className="font-mono text-xs uppercase tracking-widest"
        style={{ color: "var(--srshti-pearl)" }}
      >
        {stages[index]}…
      </motion.span>
    </div>
  );
}
```

- [ ] **Step 2: Type-check**

```bash
npm run type-check
```

- [ ] **Step 3: Commit**

```bash
git add src/components/srshti/cinematic-loader.tsx
git commit -m "feat(srshti): add CinematicLoader (staged status with on-air dot)"
```

---

### Task 24: Build LiveWaveform

**Files:**
- Create: `frontend/src/components/srshti/live-waveform.tsx`

- [ ] **Step 1: Create file**

```tsx
"use client";

import { useEffect, useRef } from "react";

interface Props {
  audioElement: HTMLAudioElement | null;
  height?: number;
  bars?: number;
}

export function LiveWaveform({ audioElement, height = 48, bars = 32 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);

  useEffect(() => {
    if (!audioElement) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cctx = canvas.getContext("2d");
    if (!cctx) return;

    let audioCtx: AudioContext;
    try {
      audioCtx = new AudioContext();
      ctxRef.current = audioCtx;
      const src = audioCtx.createMediaElementSource(audioElement);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      analyser.connect(audioCtx.destination);
      analyserRef.current = analyser;
    } catch {
      return; // browser may block, or already connected
    }

    const data = new Uint8Array(analyserRef.current.frequencyBinCount);
    const drawIdle = () => {
      cctx.clearRect(0, 0, canvas.width, canvas.height);
      const barW = canvas.width / bars - 2;
      for (let i = 0; i < bars; i++) {
        cctx.fillStyle = "rgba(245, 241, 232, 0.15)";
        cctx.fillRect(i * (barW + 2), canvas.height / 2 - 1, barW, 2);
      }
    };
    const draw = () => {
      analyserRef.current!.getByteFrequencyData(data);
      cctx.clearRect(0, 0, canvas.width, canvas.height);
      const step = Math.floor(data.length / bars);
      const barW = canvas.width / bars - 2;
      for (let i = 0; i < bars; i++) {
        const v = data[i * step] / 255;
        const h = Math.max(2, v * canvas.height);
        cctx.fillStyle = `rgba(220, 38, 38, ${0.4 + v * 0.6})`;
        cctx.fillRect(i * (barW + 2), (canvas.height - h) / 2, barW, h);
      }
      rafRef.current = requestAnimationFrame(draw);
    };

    const onPlay = () => {
      audioCtx.resume();
      draw();
    };
    const onPause = () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      drawIdle();
    };

    drawIdle();
    audioElement.addEventListener("play", onPlay);
    audioElement.addEventListener("pause", onPause);
    audioElement.addEventListener("ended", onPause);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      audioElement.removeEventListener("play", onPlay);
      audioElement.removeEventListener("pause", onPause);
      audioElement.removeEventListener("ended", onPause);
      audioCtx.close().catch(() => undefined);
    };
  }, [audioElement, bars]);

  return (
    <canvas
      ref={canvasRef}
      width={512}
      height={height}
      className="w-full"
      aria-hidden="true"
    />
  );
}
```

- [ ] **Step 2: Type-check**

```bash
npm run type-check
```

- [ ] **Step 3: Commit**

```bash
git add src/components/srshti/live-waveform.tsx
git commit -m "feat(srshti): add LiveWaveform (Web Audio API analyser visualiser)"
```

---

### Task 25: Build AudioStage (custom player + waveform)

**Files:**
- Create: `frontend/src/components/srshti/audio-stage.tsx`

- [ ] **Step 1: Create file**

```tsx
"use client";

import { useRef, useState } from "react";
import { Play, Pause, Download, Volume2 } from "lucide-react";
import { OnAirDot } from "./on-air-dot";
import { LiveWaveform } from "./live-waveform";
import type { GenerationResult } from "@/types/voiceforge";

interface Props {
  result: GenerationResult;
}

function fmtTime(s: number) {
  if (!Number.isFinite(s)) return "—";
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, "0")}`;
}

function fmtBytes(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export function AudioStage({ result }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(result.durationSeconds);

  return (
    <div
      className="rounded-2xl border overflow-hidden"
      style={{
        borderColor: "var(--srshti-steel)",
        backgroundColor: "var(--srshti-charcoal)",
      }}
    >
      <div
        className="flex items-center justify-between px-5 py-3 border-b"
        style={{ borderColor: "var(--srshti-steel)" }}
      >
        <div className="flex items-center gap-2">
          <OnAirDot size={8} active={playing} />
          <Volume2 size={14} style={{ color: "var(--srshti-bone)" }} />
          <span
            className="font-display text-sm italic"
            style={{ color: "var(--srshti-bone)" }}
          >
            On air
          </span>
        </div>
        <a
          href={result.blobUrl}
          download={`news-srshti-${result.voiceProfile}.wav`}
          className="flex items-center gap-1.5 text-xs hover:underline"
          style={{ color: "var(--srshti-pearl)" }}
        >
          <Download size={13} />
          Download
        </a>
      </div>

      <div className="px-5 py-4">
        <audio
          ref={audioRef}
          src={result.blobUrl}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrent(0);
          }}
          onTimeUpdate={() =>
            audioRef.current && setCurrent(audioRef.current.currentTime)
          }
          onLoadedMetadata={() =>
            audioRef.current && setDuration(audioRef.current.duration)
          }
          preload="auto"
        />
        <LiveWaveform audioElement={audioRef.current} />

        <div className="flex items-center gap-3 mt-3">
          <button
            type="button"
            onClick={() =>
              playing ? audioRef.current?.pause() : audioRef.current?.play()
            }
            aria-label={playing ? "Pause" : "Play"}
            className="rounded-full p-2"
            style={{
              backgroundColor: "var(--srshti-signal)",
              color: "white",
            }}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <span
            className="font-mono text-xs"
            style={{ color: "var(--srshti-pearl)" }}
          >
            {fmtTime(current)} / {fmtTime(duration)}
          </span>
        </div>
      </div>

      <div
        className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-5 py-3 border-t text-[11px] font-mono"
        style={{
          borderColor: "var(--srshti-steel)",
          color: "var(--srshti-ash)",
        }}
      >
        <Meta label="Engine" value={result.engineUsed} />
        <Meta label="Duration" value={fmtTime(result.durationSeconds)} />
        <Meta
          label="Gen time"
          value={`${result.generationTime.toFixed(1)}s`}
        />
        <Meta label="Size" value={fmtBytes(result.bytes)} />
      </div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="uppercase tracking-widest opacity-60">{label}</div>
      <div className="mt-0.5" style={{ color: "var(--srshti-pearl)" }}>
        {value}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Use AudioStage inside SceneAir**

Modify `frontend/src/components/srshti/scene-air.tsx` — replace the `<AudioResult>` line with `<AudioStage result={result} />`. Update the import.

- [ ] **Step 3: Type-check + visual smoke**

```bash
npm run type-check
```
Generate a piece of audio. Confirm: ON AIR dot pulses while playing, waveform bars dance, metadata shows correctly.

- [ ] **Step 4: Commit**

```bash
git add src/components/srshti/audio-stage.tsx src/components/srshti/scene-air.tsx
git commit -m "feat(srshti): replace audio-result with cinematic AudioStage + LiveWaveform"
```

---

### Task 26: Polish SceneCompose loading state

**Files:**
- Modify: `frontend/src/components/srshti/scene-compose.tsx`

- [ ] **Step 1: Add CinematicLoader during script generation**

In scene-compose.tsx, while `nf.isGenerating`, render `<CinematicLoader stages={["Analysing topic", "Drafting", "Polishing"]} />` instead of (or alongside) the existing InputStep loading spinner.

- [ ] **Step 2: Type-check + verify**

```bash
npm run type-check
```
Trigger a script generation, watch the staged status text rotate.

- [ ] **Step 3: Commit**

```bash
git add src/components/srshti/scene-compose.tsx
git commit -m "polish(srshti): cinematic loader while script generates"
```

---

### Task 27: PHASE 4 CHECKPOINT

- [ ] **Step 1: Full e2e + visual polish review**

Manually:
1. Generate script → cinematic loader appears
2. Pick voice → cards selectable
3. Generate audio → on-air dot pulses + waveform animates during playback
4. All 4 engine dots visible in pulse strip

- [ ] **Step 2: Tag**

```bash
git tag srshti-phase-4
```

---

# PHASE 5 — Mobile + Accessibility

> **Outcome:** Mobile works end-to-end on a 375 px viewport. Lighthouse a11y ≥ 95. Reduced motion honoured.

---

### Task 28: Responsive top bar

**Files:**
- Modify: `frontend/src/components/srshti/top-bar.tsx`

- [ ] **Step 1: Hide ProgressRail below sm:**

In top-bar.tsx, the `ProgressRail` wrapper already has `hidden sm:block` from Task 10 — verify and keep.

- [ ] **Step 2: On mobile, add a small ProgressRail dot indicator only**

Inline mobile indicator (just the dot, not the labels):

```tsx
<div className="sm:hidden">
  <OnAirDot size={6} />
</div>
```

(Add inside top-bar between the logo and gear icon.)

- [ ] **Step 3: Type-check + responsive smoke**

```bash
npm run type-check
```
Resize Brave to ~ 375px. Confirm top-bar still readable, gear icon visible.

- [ ] **Step 4: Commit**

```bash
git add src/components/srshti/top-bar.tsx
git commit -m "polish(srshti): mobile top-bar (hide rail, show inline dot)"
```

---

### Task 29: Mobile drawer goes full-screen

**Files:**
- Modify: `frontend/src/components/srshti/settings-drawer.tsx`

- [ ] **Step 1: Already done in Task 11**

Confirm the className includes `w-full sm:w-[480px]` on `<motion.aside>`. If yes, no change needed.

- [ ] **Step 2: Verify on mobile width**

Resize Brave to 375px, open drawer. Should fill the screen.

- [ ] **Step 3: Commit if changed**

```bash
git status --porcelain
# If anything: git add -p && git commit -m "polish(srshti): drawer full-screen on mobile"
```

---

### Task 30: Audio player sticky-to-bottom on mobile during playback

**Files:**
- Modify: `frontend/src/components/srshti/audio-stage.tsx`

- [ ] **Step 1: Add responsive container modifier**

Wrap the outer div in a mobile-aware wrapper:

```tsx
<div className="md:relative fixed bottom-0 left-0 right-0 md:bottom-auto z-20">
  {/* original card */}
</div>
```

Or alternatively, add a `position: sticky; bottom: 0` only when on mobile + playing. For simplicity, keep the original layout on desktop and tablet; mobile gets the sticky variant only when the user has played at least once. (You can defer this if it complicates things — desktop is the primary use case.)

- [ ] **Step 2: Type-check + smoke**

```bash
npm run type-check
```

- [ ] **Step 3: Commit**

```bash
git add src/components/srshti/audio-stage.tsx
git commit -m "polish(srshti): mobile sticky audio stage"
```

---

### Task 31: Keyboard shortcuts

**Files:**
- Modify: `frontend/src/lib/studio-state.ts` (add a no-op — shortcuts live in app/page.tsx)
- Modify: `frontend/src/app/page.tsx`

- [ ] **Step 1: Add keyboard listener in app/page.tsx**

```tsx
// In Studio component, add:
useEffect(() => {
  const onKey = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "TEXTAREA" || tag === "INPUT") return; // don't hijack typing
    if (e.key === "?" || e.key === ",") {
      e.preventDefault();
      useStudio.getState().toggleDrawer();
    }
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}, []);
```

- [ ] **Step 2: Type-check + smoke**

```bash
npm run type-check
```
Press `?` on `/` — drawer should open. Press it again or `Esc` — closes.

- [ ] **Step 3: Commit**

```bash
git add src/app/page.tsx
git commit -m "polish(srshti): keyboard shortcuts (? opens drawer)"
```

---

### Task 32: Lighthouse audit + acceptance check

- [ ] **Step 1: Build production**

```bash
npm run build
```
Expected: clean build, no errors.

- [ ] **Step 2: Run lighthouse manually**

Open Brave DevTools → Lighthouse → Run on `/`. Target: accessibility ≥ 95.

- [ ] **Step 3: Address top a11y findings**

Common issues:
- Missing `aria-label` on icon-only buttons → fix where found.
- Insufficient colour contrast → adjust ash text on charcoal if flagged.

- [ ] **Step 4: Acceptance criteria walkthrough**

Manually verify each item in Section 12 of the design spec:
- [ ] First-load empty Studio in < 1.5 s
- [ ] Topic → script → voice → audio in < 4 clicks
- [ ] Drawer accessible via gear, keyboard, pulse strip
- [ ] All 4 old routes redirect cleanly
- [ ] Lighthouse a11y ≥ 95
- [ ] No regression in script gen or voice gen
- [ ] Mobile usable at 375 px
- [ ] `npm run build && npm run lint && npm run type-check` all clean
- [ ] `prefers-reduced-motion` honoured throughout

- [ ] **Step 5: Tag final**

```bash
git tag srshti-phase-5
git tag srshti-v1.0.0
```

---

# Final cleanup (after Phase 5 verified)

### Task 33: Delete backup file + retired components

**Files:**
- Delete: `frontend/src/app/page.tsx.before_srshti`
- Delete: `frontend/src/components/newsforge/newsforge-header.tsx`
- Delete: `frontend/src/components/newsforge/step-indicator.tsx`

- [ ] **Step 1: Confirm nothing imports them**

```bash
grep -rn "newsforge-header\|step-indicator\|page.tsx.before_srshti" src/ || echo "no references"
```
Expected: no output (no references).

- [ ] **Step 2: Delete**

```bash
rm src/app/page.tsx.before_srshti
rm src/components/newsforge/newsforge-header.tsx
rm src/components/newsforge/step-indicator.tsx
```

- [ ] **Step 3: Build + commit**

```bash
npm run build
git add -A
git commit -m "chore(srshti): retire newsforge-header + step-indicator (replaced by top-bar + progress-rail)"
```

---

## Self-review checklist (after writing this plan)

- [x] Every retired file has a replacement task before deletion
- [x] Every new component has an explicit `Files:` list
- [x] Every Task has a verification step
- [x] No "TBD" / "TODO" placeholders
- [x] Spec sections 1–12 all map to at least one Task:
  - Section 1 (Identity) → Tasks 2, 3, 4, 5, 6
  - Section 2 (IA) → Tasks 20, 21
  - Section 3 (Studio) → Tasks 16, 17, 18, 19, 20
  - Section 4 (Drawer) → Tasks 11, 12, 13, 14
  - Section 5 (Motion) → Tasks 4, 16, 23, 24, 25
  - Section 6 (State design) → Tasks 23, 26 (cinematic loader); existing components carry empty/error states
  - Section 7 (Mobile) → Tasks 28, 29, 30
  - Section 8 (Accessibility) → Tasks 16 (live region), 31 (keyboard), 32 (Lighthouse)
  - Section 9 (Component inventory) → mapped throughout
  - Section 10 (Phases) → 5 phases match Tasks 1–32
  - Section 11 (Out of scope) → respected (no auth, no theme switcher, etc.)
  - Section 12 (Acceptance criteria) → Task 32
- [x] Backwards-compat redirects in Task 21 prevent broken bookmarks
- [x] Each phase ends with a CHECKPOINT task that verifies app health
- [x] Type-check + curl smoke after every code change
- [x] `prefers-reduced-motion` honoured in OnAirDot, SceneStage, drawer
- [x] No type/function name mismatches across tasks
- [x] Final cleanup (Task 33) deletes only after replacements verified

## Execution

Plan saved to `docs/superpowers/plans/2026-05-23-news-srshti-ui-revamp.md`.
