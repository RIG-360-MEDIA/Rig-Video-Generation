# News Srshti — UI/UX Revamp Design Spec

**Date:** 2026-05-23
**Status:** Approved — ready for implementation
**Predecessor name:** VoiceForge Studio
**New brand:** News Srshti (न्यूज़ सृष्टि)
**Scope:** Full visual + UX revamp of the unified script-to-voice platform

---

## 1. Identity

### Name
**News Srshti** — *Srshti* (सृष्टि) is the Sanskrit for "creation, manifestation, what brings something into being". The platform creates news: from raw idea to broadcast voice. The name carries simultaneous depth (Vedic creation principle) and direct accuracy (this thing literally creates news).

### Tagline
*Where every story comes into being.*

### Personality
A cinematic broadcast control room. Dark stage, focused light, intentional restraint. Reads as: serious news work, AI-native, dramatic without theatrical. Reference points: Bloomberg Terminal density, Linear/Vercel polish, a Christopher Nolan film's lighting.

### Logo
A pulsing red dot (the ON-AIR signal) followed by a wordmark set in italic serif:

> **● News Srshti**

The dot animates at the 2-second broadcast pulse rhythm whenever the page is interactive. On `prefers-reduced-motion`, the dot is static.

### Colour palette

```
Name           Hex        Usage
─────────────────────────────────────────────────────────────────────
Stage Black    #050507    Page background, canvas
Deep Charcoal  #0F0F12    Cards, raised surfaces
Steel          #1A1A1F    Dividers, secondary surfaces
Signal Red     #DC2626    Primary accent, CTAs, ON-AIR dot
Signal Glow    #FF3838    Hover / active glow (used at 20–30% alpha)
Bone           #F5F1E8    Hero serif headlines, cream warmth
Pearl          #E8E8EC    Body text, default content
Ash            #6B6B70    Muted text, captions, dividers
Live Green     #4ADE80    Engine availability, "Cloned" badges
Warning Amber  #F59E0B    Draft-quality tags, advisories
```

The signal-red is intentionally the same #DC2626 as the predecessor NewsForge palette — preserving brand lineage from the merger.

### Typography

| Role | Font | Where |
|------|------|-------|
| Display | **Fraunces** (variable serif) | Hero headlines (`Begin a story.`), scene titles, the wordmark |
| Body | **Inter** | All UI body, labels, button text |
| Mono | **JetBrains Mono** | Backend URLs, engine names, timestamps, code blocks |

All three are loaded via `next/font` for self-hosted, zero-flash rendering.

### Iconography

Lucide React, stroke width `1.5` (heavier than default `2` is unusual but reads more cinematic at sm/md sizes). Icons that represent live signals (mic, broadcast) get a small red ON-AIR dot indicator when active.

---

## 2. Information Architecture

The app has **exactly one primary route**: the Studio. Everything else lives in a slide-out Settings Drawer.

```
URL                          Surface                             Purpose
──────────────────────────────────────────────────────────────────────
/                            Studio canvas, Scene: Compose       Default landing
/?scene=voice                Studio canvas, Scene: Voice         Deep-link after script
/?scene=air                  Studio canvas, Scene: Air           Deep-link to result
/?panel=voices               Studio + drawer open on Voices      Settings deep-link
/?panel=engines              Studio + drawer open on Engines     Settings deep-link
/?panel=history              Studio + drawer open on History     Settings deep-link

# Backwards-compat redirects (preserve old bookmarks):
/voice    → /?scene=voice
/voices   → /?panel=voices
/history  → /?panel=history
/engines  → /?panel=engines
```

The drawer state is reflected in the URL so any state is shareable. Combinations work: `/?scene=air&panel=history` means "Air scene visible, History drawer open".

---

## 3. The Studio (the heart of the platform)

### Layout

```
┌──────────────────────────────────────────────────────────────────────┐
│  ● News Srshti      compose ●─── voice ○─── air ○            ⚙      │  64px top bar (sticky)
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│                                                                      │
│                                                                      │
│                    ╔══════════════════════════════╗                  │
│                    ║                              ║                  │
│                    ║       T H E   S T A G E      ║                  │
│                    ║                              ║                  │
│                    ║    (single scene at a time)  ║                  │
│                    ║                              ║                  │
│                    ╚══════════════════════════════╝                  │
│                                                                      │
│                    max-width 720 px, vertically centred              │
│                                                                      │
│                                                                      │
│   ──── engines: ● fish · ● voxtral · ● xtts · ● edge ────            │  thin pulse strip (32px)
└──────────────────────────────────────────────────────────────────────┘
```

### Three scenes

Exactly one scene is mounted at a time. Transitions are 350 ms crossfade + 12 px upward translate via Framer Motion `AnimatePresence`.

#### Scene 1: Compose
- **Empty state:** Fraunces serif headline *"Begin a story."* (size 56/clamp(40px, 6vw, 72px)) centred. Below: a single elegant textarea (`<TopicInput>`) with placeholder "Type a topic, or paste a document…". Below that: "Or upload a document" link → opens file picker (PDF/DOCX/TXT). Below: a "Generate script ⚡" CTA, signal-red, full-width.
- **In-progress (loading):** Same headline morphs to *"Drafting your story."*. Status string cycles through `Analysing topic → Drafting → Polishing → Done` (~4 s each via NewsForge `/api/generate-script` stream).
- **After generate:** The headline shrinks to a "Script — anchor_male_en draft" subtitle. The canvas becomes the script editor (line-numbered, teleprompter-styled). Inline QA card on the right showing flags/suggestions from `/api/qa`. Beneath: `[Regenerate]` `[QA Check]` `[Continue to voice →]` buttons.

#### Scene 2: Voice
- Title fades in: *"Find the voice for this story."*
- Three language tiles at the top (EN / HI / Hinglish). Inactive ones are muted, active is signal-red.
- Below: horizontal carousel of anchor voice cards filtered by language. Each card shows: gender icon, display name, "Cloned" badge (if reference exists), preferred engine name. Active card glows red. Cards pulse gently on the broadcast rhythm.
- Big "Generate broadcast ⚡" CTA at the bottom.

#### Scene 3: Air
- The audio player slides in centred, large.
- Custom-styled player (not browser default): pause/play, scrubber, time, download icon.
- **Live waveform visualisation** beneath the seekbar (32 bars from Web Audio API `AnalyserNode`). Bars dance during playback.
- Big ON-AIR red dot animates while playing. Static when paused.
- Metadata grid beneath: Engine · Duration · Gen time · Size.
- Two actions: "Download .wav" / "Start a new story" (resets to Scene 1).

### Top bar

- Left: logo (clickable → resets to Scene 1, with confirmation if there's an unsaved script).
- Center: progress rail = three dots labelled `compose / voice / air`. Active dot is signal-red, completed dots are filled bone, incomplete are outline ash. Each dot is clickable to jump back. Forward jumps are disabled if the previous scene isn't completed.
- Right: settings gear icon `⚙` opens drawer.

### Bottom pulse strip

A thin 32-px row at the bottom of every page showing 4 engine status dots. Healthy = Live Green pulsing every 4 s. Unavailable = Ash, static, with thin red underline. Clicking the strip opens the drawer to the Engines tab.

---

## 4. The Settings Drawer

A right-side slide-in panel. Closed by default. Width 480 px on desktop, full-width on mobile.

```
                                  ╭────────────────────────────────╮
                                  │  News Srshti — Settings  [✕]   │
                                  ├────────────────────────────────┤
                                  │  ┌Voices┐ Engines  History     │  tabs
                                  ├────────────────────────────────┤
                                  │                                │
                                  │  Active tab content scrolls    │
                                  │                                │
                                  │                                │
                                  │                                │
                                  ├────────────────────────────────┤
                                  │  ● 100.92.126.27:8000          │  footer (sticky)
                                  │  Phase 2 · 4 / 4 engines       │
                                  ╰────────────────────────────────╯
```

### Open/close mechanics

- Open via: `⚙` icon · click bottom engine strip · keyboard `?` or `,`
- Close via: `✕` · click outside · `Esc`
- Internal tab state preserved across opens
- URL reflects state (`?panel=voices` etc.)

### Tabs

1. **Voices** — reskinned `/voices` page. Per-profile cards with Record / Upload / Delete actions. Reference WAV inline playback. Live "Cloned" indicator.
2. **Engines** — reskinned `/engines` page. Sections: Primary (fish_s2_pro_v2) / Fallback (voxtral, xtts, edge) / Retired (fish_s2_pro). Per-engine card with status, test button on edge_tts, refresh.
3. **History** — reskinned `/history` page. Reverse-chronological broadcasts list with inline players, filters (lang / draft / broadcast), delete-on-hover, two-click clear-all.

### Footer

Always visible at the bottom of the drawer:
- Backend URL (mono font)
- Phase number
- Engine count `X/Y available`
- Clicking the footer jumps to the Engines tab

---

## 5. Motion

| Animation | Spec | Purpose |
|-----------|------|---------|
| Scene transition | 350 ms crossfade + 12 px Y-translate, ease-out | Cinematic cut, not a slide |
| ON-AIR dot pulse | opacity 0.55 ↔ 1.0, 2 s rhythm | Calm, broadcast-like, signature |
| Engine status dot | 30% opacity drop every 4 s when healthy; static when not | Glanceable health |
| Generate-button loading | left-to-right gradient sheen | "Signal travelling through" |
| Audio waveform | 32 bars from `AnalyserNode`, 24 fps | Real-time playback feedback |
| Hover lift | translate-y -1 px + 8 px red glow at 20% alpha | Subtle, not bouncy |
| Drawer open | 240 ms ease-out slide from right | Reveals settings, not theatrical |
| Toast | 200 ms slide-in from top-right, 4 s auto-dismiss | Already in `sonner`, restyled |

All transitions degrade to instant + opacity-only under `prefers-reduced-motion`.

---

## 6. State design

Every surface has explicit states for **empty, loading, error, success**.

### Studio

- **Empty (first-load, no script):** *"Begin a story."* hero, topic input.
- **Loading (script gen):** Cinematic spinner + staged status string.
- **Loading (voice gen):** ON-AIR red dot pulses faster; status string cycles `Routing to fish_s2_pro_v2 → Generating → Encoding → Done`.
- **Error (backend offline):** Full-bleed banner at top of canvas, signal-red border, retry CTA.
- **Error (generation 500):** Inline error card with detail + retry. Never lose user input.
- **Success (script ready):** Brief ON-AIR pulse, scene transitions to script editor.
- **Success (audio ready):** ON-AIR dot lights solid for 800 ms, audio player slides in.

### Drawer — Voices

- **Empty:** Default 6 profiles always present. "Add custom voice" pseudo-card prompts upload.
- **Loading (upload):** Card shows progress bar + "Uploading reference… 0:14 / 0:24".
- **Error (validation failed):** Card stays in upload state, red inline error text, retry.
- **Success (cloned):** Green badge animates from 0 → 1 opacity in 300 ms.

### Drawer — Engines

- **Empty:** N/A (always shows live status; "fetching…" briefly on first load).
- **Loading (refresh):** Spinner on the refresh icon, cards in skeleton state.
- **Error (network):** Per-card error string under the name.
- **Success:** Refresh tick + updated timestamps.

### Drawer — History

- **Empty:** A subtle bone-coloured waveform line + *"Your broadcasts will appear here."*
- **Loading:** N/A (synchronous from localStorage).
- **Error:** Per-row badge if the blob URL was lost (tab restart) — falls back to "Audio not in memory" line.
- **Success:** New broadcasts drop in at the top with a 200 ms fade.

---

## 7. Mobile (≤ 768 px)

| Element | Desktop | Mobile |
|---------|---------|--------|
| Top bar | Full progress rail visible | Logo + hamburger; rail moves into menu |
| Studio canvas | 720 px max | Full-width, generous side padding (16 px) |
| Voice cards | Horizontal carousel | Vertical stack |
| Drawer | 480 px side panel | Full-screen overlay |
| Engine pulse strip | Always visible | Hidden; swipe-up from bottom to peek |
| Audio player | Centred inline | Sticky to bottom of viewport while playing |
| Touch targets | n/a | ≥ 44 × 44 px enforced |

---

## 8. Accessibility

- **Contrast** WCAG AA min everywhere. Bone on Stage Black is ~16 : 1.
- **Focus rings** 2 px Signal Red on every interactive, never removed.
- **ARIA** every icon-only button has an `aria-label`. Scene transitions announce via a `role="status"` live region: "Now composing." / "Now voicing." / "Now on air."
- **Keyboard** Tab through controls, `Enter`/`Space` to activate, `?` opens drawer, `Esc` closes, arrow keys navigate voice cards, `Cmd/Ctrl+Enter` triggers the current scene's primary CTA.
- **Reduced motion** all transitions opacity-only.
- **Screen reader** the live waveform is decorative — `aria-hidden`. Audio metadata is read.

---

## 9. Component inventory (what changes vs reuses)

### New components (to build)

- `app-shell/top-bar.tsx` — sticky 64 px header with progress rail
- `app-shell/engine-pulse-strip.tsx` — bottom 32 px engine dots
- `app-shell/settings-drawer.tsx` — slide-in panel with internal tabs
- `studio/scene-stage.tsx` — the canvas that holds one scene at a time + transitions
- `studio/scene-compose.tsx` — Scene 1
- `studio/scene-voice.tsx` — Scene 2
- `studio/scene-air.tsx` — Scene 3
- `studio/topic-input.tsx` — the elegant textarea + upload link
- `studio/script-editor.tsx` — teleprompter-style editable script
- `studio/voice-card-carousel.tsx` — horizontal voice picker
- `studio/audio-stage.tsx` — custom-styled audio player + live waveform
- `studio/on-air-dot.tsx` — the pulsing signal indicator (reused everywhere)
- `studio/cinematic-loader.tsx` — staged-status loading display
- `lib/srshti-theme.ts` — CSS variables + Tailwind extensions

### Reused (re-skinned only)

- `components/voice/voice-profile-manager-card.tsx` (drawer Voices tab)
- `components/voice/engine-card.tsx` (drawer Engines tab)
- `components/voice/history-item.tsx` (drawer History tab)
- `components/voice/record-modal.tsx` (used inside Voices tab)
- `components/voice/upload-zone.tsx` (used inside Voices tab)
- `services/voiceforge-client.ts` (no changes; same API)
- `lib/audio-store.ts` (no changes)
- All NewsForge service modules (`gemini-client`, `groq-client`, etc.) — unchanged

### Retired (deleted)

- `components/newsforge/newsforge-header.tsx` — replaced by `top-bar`
- `components/newsforge/step-indicator.tsx` — replaced by progress rail in top-bar
- `app/voice/page.tsx` — folded into `/` Scene 2
- `app/voices/page.tsx` — folded into drawer
- `app/history/page.tsx` — folded into drawer
- `app/engines/page.tsx` — folded into drawer

### Tweaked

- `app/page.tsx` — becomes the Studio shell (top-bar + scene-stage + pulse-strip + drawer)
- `app/layout.tsx` — strip the old `<NewsForgeHeader>` and footer, load new fonts
- `app/globals.css` — replace CSS variables with the Srshti palette

---

## 10. Implementation phases

The revamp will land in 5 phases. Each leaves the app in a working state.

| # | Phase | Outcome |
|---|-------|---------|
| 1 | Brand foundation | Fonts loaded, palette swapped in `globals.css`, logo + ON-AIR dot component. Existing pages still render but with new colours. |
| 2 | Top bar + drawer shell | New header with progress rail + ⚙ icon. Drawer opens/closes. Tabs in drawer load reskinned existing components. |
| 3 | Scene stage | Studio at `/` becomes scene-based with Framer Motion transitions. Old `/voice`, `/voices` etc. redirect to `?scene=*` or `?panel=*`. |
| 4 | Scene polish | Cinematic loader, live waveform, ON-AIR pulse on every active surface. Empty/error/success states implemented. |
| 5 | Mobile + accessibility | Responsive breakpoints, hamburger menu, full-screen drawer on mobile, ARIA labels, focus rings, reduced-motion. |

---

## 11. Out of scope (explicit YAGNI)

- User accounts / auth — single-user dev tool for now.
- Cloud project storage — localStorage is fine.
- Real-time collaboration — single-user.
- Theme switcher (light mode) — dark-only is the brand.
- I18n of the UI itself — content is multi-language but chrome stays English.
- Onboarding tour / first-run wizard — the empty Studio is self-explanatory.
- Analytics dashboard — not the platform's job.

---

## 12. Acceptance criteria

Before declaring the revamp done:

- [ ] All 5 phases shipped, app runs at `localhost:3003`
- [ ] First-load experience: empty Studio with serif headline in under 1.5 s
- [ ] Topic → script → voice → audio: < 4 clicks
- [ ] Drawer accessible from every screen via gear icon or keyboard
- [ ] Engine pulse strip glanceable from every screen
- [ ] All 4 routes (`/voice`, `/voices`, `/history`, `/engines`) redirect cleanly
- [ ] Lighthouse accessibility ≥ 95 on `/`
- [ ] No regression in script-generation or voice-generation flows vs current Studio
- [ ] Mobile usable end-to-end on a 375 px viewport (tested on emulator)
- [ ] `npm run build` clean, `npm run lint` clean, `npm run type-check` clean
- [ ] `prefers-reduced-motion` honoured throughout
