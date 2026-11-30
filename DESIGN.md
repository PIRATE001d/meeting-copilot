---
name: Saidso
description: An AI note-taker whose every claim points back to what was said.
colors:
  ledger-spruce: "#1f5d50"
  ledger-spruce-foreground: "#ffffff"
  marker-yellow: "#ffde64"
  marker-ink: "#5c4b00"
  mint-paper: "#f2fcf6"
  sidebar-sage: "#e6f0eb"
  card-white: "#ffffff"
  secondary-mint: "#ecf6f1"
  accent-sage: "#e0eae5"
  ink: "#141d1a"
  muted-ink: "#47514d"
  outline-grey: "#646d69"
  hairline: "#c9d3ce"
  success-green: "#1d7445"
  warning-ochre: "#8a6a00"
  live-red: "#c62a1e"
  destructive-red: "#ba1a1a"
typography:
  display:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "32px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: "14px"
    letterSpacing: "0.06em"
  speech:
    fontFamily: "Newsreader Variable, Iowan Old Style, Georgia, serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.625
  timecode:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    letterSpacing: "0.01em"
    fontFeature: "tnum"
rounded:
  sm: "3px"
  md: "4px"
  lg: "6px"
  xl: "8px"
  shell: "16px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "20px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.ledger-spruce}"
    textColor: "{colors.ledger-spruce-foreground}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "36px"
  button-outline:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "36px"
  button-ghost:
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "36px"
  input:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
    height: "36px"
  card:
    backgroundColor: "{colors.card-white}"
    rounded: "{rounded.xl}"
    padding: "16px 20px"
  status-pill-review:
    backgroundColor: "{colors.marker-yellow}"
    textColor: "{colors.marker-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "3px 6px"
  evidence-quote:
    backgroundColor: "{colors.secondary-mint}"
    textColor: "{colors.ink}"
    typography: "{typography.speech}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  nav-item-active:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "7px 10px"
---

# Design System: Saidso

## Overview

**Creative North Star: "Marked-Up Minutes"**

Saidso looks like a set of meeting minutes that a careful reader has gone over with a highlighter. The page is pale mint paper, the interface is set in a plain grotesk, and anything a person actually said is set in a serif and struck through with a yellow marker. The interface exists to put what the AI proposed beside the words it came from, so the evidence is the one loud thing on any screen and everything around it stays quiet.

Density is that of a working tool: tight corners, hairline borders, 14 px body text, and headers that state the page and get out of the way. Controls are crisp and tactile. They are flat at rest, sit on a hairline, press down a pixel when clicked and show a clear spruce ring on focus. Motion is fast and small everywhere except one place: a marker stroke drawing across a quote, which is slow on purpose.

Light and dark themes share one set of semantic tokens (`frontend/src/index.css`). The values in the frontmatter are the light theme; dark values are listed in `.impeccable/design.json`.

**Key Characteristics:**
- Two typefaces with two jobs: Hanken Grotesk for the interface, Newsreader for speech.
- Marker yellow marks evidence and "needs review", and nothing else.
- Ledger Spruce is the only action colour; red is reserved for live recording and destructive actions.
- Flat surfaces, hairline borders, corners of 3–8 px.
- Review-first: pending counts and flags are highlighted in marker yellow wherever they appear.

## Colors

A cool, low-chroma mint-and-sage neutral range with one deep green for work and one warm yellow for evidence.

### Primary
- **Ledger Spruce**: buttons, focus rings, active navigation edge, links, timecodes, the primary tint behind default badges. In dark mode it lightens to a pale spruce so it keeps contrast.

### Secondary
- **Marker Yellow**: the highlighter stroke behind quoted speech, the left rule on evidence blocks, the review count in the sidebar, "review" status pills, warning-priority badges, AI flag banners, text selection. Paired with **Marker Ink** for any text sitting on it.

### Neutral
- **Mint Paper**: the page background inside the content panel.
- **Sidebar Sage**: the app frame and sidebar; also the muted fill.
- **Card White**: cards, inputs, popovers.
- **Secondary Mint** / **Accent Sage**: quiet fills for evidence blocks, hover states and secondary buttons.
- **Ink** / **Muted Ink**: primary and secondary text.
- **Outline Grey**: icons in chrome, chevrons, empty-state dashed borders.
- **Hairline**: every border.

### Status
- **Success Green**: approved, ready. **Warning Ochre**: text-level warnings. **Live Red**: recording dot and live pills only. **Destructive Red**: reject, delete, errors.

### Named Rules
**The One Loud Thing Rule.** Marker Yellow belongs to evidence and to what still needs a human. A yellow element that is neither of those is a bug.

**The Red Means Live Rule.** Red appears only for live recording or a destructive action. Errors use Destructive Red at a 5–12% tint, never as a solid fill except on a destructive button. Overdue work is Warning Ochre; blocked work is Outline Grey.

**The Muted Avatars Rule.** Person avatars use a hashed hue at low chroma (`oklch(0.52 0.07 h)`) so people never compete with spruce or the marker.

## Typography

**Interface Font:** Hanken Grotesk Variable (with ui-sans-serif, system-ui)
**Speech Font:** Newsreader Variable, italic with optical sizing (with Iowan Old Style, Georgia)

**Character:** A neutral, slightly warm grotesk carries the interface; a bookish serif carries the human voice. Seeing the serif means "someone said this".

### Hierarchy
- **Display** (700, 28 px on mobile → 32 px, tight −0.025em): page titles in the page header.
- **Headline** (700, 22 px, −0.02em): primary prompts inside a page, such as the capture chooser.
- **Title** (600, 18–20 px, −0.015em): section titles; report sections pair a light 26 px outline-grey index number ("01") with a 20 px title underlined in spruce.
- **Card title** (600, 15 px): card headers and empty-state titles.
- **Body** (400, 14 px; 15 px for page descriptions): everything else. Long text caps at 70ch.
- **Label** (600, 11 px, 0.06em, uppercase): table headers, status pills, speaker names. Never as a kicker above a heading.
- **Speech** (Newsreader, 15 px, relaxed leading, always `dir="auto"`): italic for quotes pulled out as evidence; upright for the full transcript, which is read at length.
- **Timecode** (600, 12 px, tabular figures): recording positions and counts that change.

### Named Rules
**The Speech Is Serif Rule.** Only words a person spoke are set in Newsreader. UI copy, AI summaries and labels are never set in the serif, and spoken quotes are never set in the grotesk.

**The Tabular Numbers Rule.** Timecodes, counts and stats use tabular figures so columns and ticking numbers don't jitter.

## Layout

A fixed 256 px sidebar on a sage frame; the content panel sits inset from it with a 16 px top-left radius and a hairline edge, as if a sheet of paper were laid on the desk. A 56 px translucent top bar (blurred Mint Paper at 82%) holds breadcrumbs and a search field.

Pages center in a `max-w-6xl` (1152 px) column, or 1600 px for wide views such as the board, with 16 px side padding on mobile and 32 px from 640 px. Every page opens with a header (display title, description up to `max-w-2xl`, actions on the right) separated by a hairline and 32 px of space.

Below 1024 px the sidebar becomes a slide-out sheet (`min(18rem, 85vw)`) and a 56 px mobile header appears with the logo and a "New" button. Tables scroll inside their card; nothing scrolls sideways at 375 px.

Spacing follows Tailwind's 4 px step; cards use 20 px horizontal and 16 px vertical padding, lists 6–8 px gaps.

## Elevation & Depth

Flat by default. Depth comes from tonal layering (sage frame → mint paper → white card) and hairline borders, not shadows. Small `shadow-sm` lifts are reserved for things you can press or that are selected: primary and outline buttons, the active nav item, the search field. Real shadows appear only on floating layers.

### Shadow Vocabulary
- **Press lift** (`shadow-sm`): buttons, the active nav item, the search field.
- **Menu** (`0 12px 32px -12px rgb(8 20 16 / 0.35)`): dropdown menus and popovers.
- **Dialog** (`0 24px 60px -20px rgb(8 20 16 / 0.45)`): dialogs and sheets.

### Named Rules
**The Paper Stack Rule.** Cards never cast shadows. If something needs to stand apart, change its tone or border before reaching for a shadow.

## Shapes

Tight, document-like corners: 3 px for timecode chips, 4 px for buttons, inputs, badges and pills, 6 px for icon tiles, 8 px for cards, menus and empty states, and 16 px only for the content panel's top-left corner. Circles are used for avatars, status dots and the sidebar review count. Evidence blocks carry a 2 px marker-yellow left rule; the active nav item carries a 3 px spruce left rule. Empty states use a dashed outline-grey border.

## Components

### Buttons
Crisp and tactile: flat colour on a hairline, a one-pixel press on click, a ring you can't miss on focus.
- **Shape:** small corners (4 px); heights 28 / 32 / 36 / 44 px for icon-sm / sm / default / lg.
- **Primary:** Ledger Spruce fill, white 14 px semibold text, `shadow-sm`. Hover darkens spruce by mixing in 18% black.
- **Outline:** Card White on a hairline with `shadow-sm`; hover darkens the border and fills Secondary Mint.
- **Secondary:** Secondary Mint on a hairline; hover Accent Sage.
- **Ghost:** text only at 80% ink; hover Accent Sage. Reject buttons are ghost buttons tinted Destructive Red.
- **Success / Destructive:** solid fills at 90% on hover.
- **Focus:** 2 px spruce ring, offset 2 px from the background. **Active:** `translateY(1px)`. **Disabled:** 50% opacity. A loading button shows a spinner and is disabled.

### Badges and Status Pills
- **Badge:** 12 px semibold, 4 px corners, tinted fills at 12–14% of their tone (spruce, success, destructive) or muted/outline neutrals.
- **Status pill:** uppercase 11 px label with a 6 px leading dot. Tones: neutral, success, review (marker yellow), primary, danger, live. Processing and live pills pulse their dot.

### Cards / Containers
- **Corner Style:** 8 px.
- **Background:** Card White on Mint Paper.
- **Shadow Strategy:** none (see The Paper Stack Rule).
- **Border:** hairline.
- **Internal Padding:** 20 px horizontal, 16 px top, 8 px under the header.

### Inputs / Fields
- **Style:** Card White, hairline border, 4 px corners, 36 px tall, 14 px text.
- **Hover:** border darkens toward Outline Grey.
- **Focus:** border turns spruce plus a 3 px spruce ring at 20%.
- **Labels:** 13 px semibold above the field; hints 12 px muted below.

### Navigation
- **Sidebar items:** 14 px medium muted ink with a 16 px icon; hover Accent Sage. Active: Card White fill, semibold ink, `shadow-sm`, 3 px spruce left rule.
- **Review count:** a marker-yellow rounded count beside "Overview" that ticks when it changes.
- **Top bar:** breadcrumbs in muted ink with the current page in semibold ink; a 224 px search field "Search what was said…".
- **Mobile:** the sidebar slides in from the left over a 45% dark overlay.

### Evidence Quote (signature)
The component the whole system is built around. A button-like block on Secondary Mint with a 2 px marker-yellow left rule. The top line has a timecode chip (3 px corners, white, spruce tabular text) and the speaker as an uppercase label. Below it the quote is set in Newsreader italic inside curly quotes, with a marker stroke that draws across it over 900 ms when it scrolls into view, staggered 160 ms per quote. Clicking plays that moment.

### Review Queue
The Review tab of a meeting: pending items only, flagged first and then in spoken order, each a card with its type, the AI's flags, its quotes and labelled Edit / Reject / Approve buttons. A sticky bar counts what's left ("7 of 21 left to review") and approves everything unflagged with Undo. `j`/`k` move between items, `a`/`r` approve or reject, and focus moves to the next item. When the queue empties it says so and offers the report.

### AI Flag Banner
A full-width strip across the top of a flagged item: marker yellow at 35% with a stronger marker bottom border, a warning icon, "AI flag: check this one closely", then the reasons in 13 px.

### Empty State
Left-aligned, never centered: a 36 px spruce-tinted icon tile, a 15 px semibold title, a muted description up to `max-w-md`, then an optional action, all inside a dashed outline-grey border.

## Do's and Don'ts

### Do:
- **Do** set every spoken quote in Newsreader italic with `dir="auto"`, so Arabic, Darija and French quotes render correctly side by side.
- **Do** attach a timecode chip to every quote that can be played.
- **Do** keep motion quick (120–320 ms, ease-out in, faster ease-in out) and reserve the 900 ms marker draw for evidence.
- **Do** respect `prefers-reduced-motion`; the global rule in `index.css` cuts animations to near zero.
- **Do** show uncertainty states (unassigned, flagged, AI-suggested) as visible badges, never by hiding the item.
- **Do** keep a visible spruce focus ring on every interactive element.

### Don't:
- **Don't** use Marker Yellow for decoration, promotion or generic highlights.
- **Don't** use red for anything but live recording and destructive actions.
- **Don't** put shadows on cards or nest cards inside cards.
- **Don't** use corners larger than 8 px outside the content panel.
- **Don't** center empty states or page headers; the system reads top-left like a document.
- **Don't** introduce a third typeface or set interface copy in the serif.
