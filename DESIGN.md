---
name: Archiver
description: Calm white workspace where the references carry all the colour.
colors:
  primary: "#0052ff"
  primary-active: "#003ecc"
  primary-disabled: "#a8b8cc"
  white: "#ffffff"
  surface-soft: "#f7f7f7"
  surface-strong: "#eef0f3"
  surface-dark: "#0a0b0d"
  surface-dark-elevated: "#16181c"
  hairline: "#dee1e6"
  ink: "#0a0b0d"
  body: "#5b616e"
  muted: "#7c828a"
  muted-soft: "#a8acb3"
  up: "#05b169"
  down: "#cf202f"
typography:
  display:
    fontFamily: "Inter Variable, Inter, -apple-system, sans-serif"
    fontSize: "64px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Inter Variable, Inter, -apple-system, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.33
  body:
    fontFamily: "Inter Variable, Inter, -apple-system, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Inter Variable, Inter, -apple-system, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.4
  number:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 500
    fontFeature: "tnum"
rounded:
  input: "12px"
  card: "16px"
  dialog: "24px"
  pill: "999px"
spacing:
  xxs: "4px"
  xs: "8px"
  sm: "12px"
  base: "16px"
  md: "20px"
  lg: "24px"
  xl: "32px"
  xxl: "48px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.white}"
    rounded: "{rounded.pill}"
    height: "44px"
  button-primary-active:
    backgroundColor: "{colors.primary-active}"
  button-primary-disabled:
    backgroundColor: "{colors.primary-disabled}"
  button-secondary:
    backgroundColor: "{colors.surface-strong}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "44px"
  text-input:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.input}"
    height: "48px"
  search-pill:
    backgroundColor: "{colors.surface-strong}"
    rounded: "{rounded.pill}"
  asset-card:
    rounded: "{rounded.card}"
  dialog:
    backgroundColor: "{colors.white}"
    rounded: "{rounded.dialog}"
---

# Design System: Archiver

## Overview

**Creative North Star: "The Quiet Gallery Wall"**

Archiver's chrome is a white wall, and the references hanging on it are the only colour. The world is adapted from an institutional editorial system: quiet white chrome, ink text, cool gray secondary text, soft-gray canvas ground, and a single blue that appears only where an action, a selection, or the brand mark needs it. Display type stays at weight 400 and controls are pills. Depth is almost absent.

The infinite canvas sits on a soft gray ground (#f7f7f7) with a dot grid that moves and scales with the camera, so the space reads as physical. The only dark surface is the sign-in hero band, where floating moodboard cards preview the product.

Motion is soft and fast. It confirms actions and keeps the user oriented, and it never makes them wait. The one authored moment is the copy to Figma: the card presses in, a blue ring sweeps around it once, and a "Ready to paste in Figma" toast rises.

**Key Characteristics:**
- One blue (#0052ff) for primary actions, selection rings, focus, and the wordmark mark.
- Pills for every interactive control, 16px cards, 24px dialogs, circular avatars and icon buttons.
- Display type at weight 400 with negative tracking. Every number is set in JetBrains Mono with tabular numerals.
- Flat surfaces with hairlines, plus one soft shadow tier and one lifted tier.

## Colors

The neutrals are cool, and blue is the only accent.

### Primary
- **Signal Blue** (#0052ff): primary CTA pills (Copy PNG, Sign in, Create, Add image), the selection ring on canvas cards, focus rings, the wordmark mark, and the Figma-copy ring sweep.
- **Pressed Blue** (#003ecc): the pressed state of primary pills.
- **Faded Blue** (#a8b8cc): disabled primary pills.

### Neutral
- **White** (#ffffff): topbar, toolbar, side panel, dialogs.
- **Gallery Gray** (#f7f7f7): the infinite canvas ground behind the dot grid.
- **Plate Gray** (#eef0f3): secondary pills, the search pill, segmented tab track, icon plates.
- **Night Ink** (#0a0b0d): headings and primary text, plus the sign-in hero band.
- **Night Raised** (#16181c): floating mockup cards inside the hero band.
- **Cool Body** (#5b616e): running text and secondary labels.
- **Muted** (#7c828a), **Muted Soft** (#a8acb3): meta text, and disabled text.
- **Hairline** (#dee1e6): 1px dividers and input strokes.

### Semantic
- **Up** (#05b169): success icon in toasts. Used for text and icons only.
- **Down** (#cf202f): text, icons, and the dashed pending-deletion outline for danger and deletion. Never used as a fill.

**The One Voice Rule.** Blue appears at most once or twice per region. If a second element turns blue, the first one stops meaning anything.

## Typography

**Display / UI Font:** Inter Variable, self-hosted via @fontsource
**Numbers:** JetBrains Mono 500, self-hosted

**Character:** a neutral, quiet sans with a mono reserved for measurements.

### Hierarchy
- **Display** (400, 64px, 1.0, -0.03em): used only for the sign-in hero headline.
- **Title** (600, 18px): inspector asset name and dialog titles.
- **Body** (400, 14px, 1.5): UI text, inputs, panel copy.
- **Label** (500, 13px): field labels, tab labels, button text.
- **Number** (Mono 500, 12px, tabular): zoom %, counts, file sizes, dates, hearts and votes.

**The Calm Display Rule.** Display headings never go bold, and nothing sits above a heading as an eyebrow or kicker.

## Layout

The app shell has a 64px topbar, a 56px pill toolbar, a canvas that fills the remaining space, and a 340px side panel. The panel holds a segmented tab control: Inspector, Activity, Trash. Spacing is built on a 4px base. Below 768px the side panel becomes a right-hand sheet with a scrim, opened from a topbar toggle, and the toolbar scrolls horizontally. Sign-in uses a dark hero band on the left and a white form on the right, stacked on mobile.

## Elevation & Depth

Surfaces are flat at rest, separated by 1px hairlines.

- **Soft** (`0 4px 12px rgba(0,0,0,0.04)`): canvas cards at rest and the HUD pill.
- **Lifted** (`0 12px 32px rgba(10,11,13,0.10)`): canvas cards on hover, dialogs, toasts, menus.

**The One Edge Rule.** Each element gets either a hairline or a shadow, never both.

## Shapes

Every interactive element is a pill. Content containers use 16px corners, dialogs 24px, and form text inputs 12px. Avatars and icon buttons are full circles. The design has no sharp corners.

## Components

### Buttons
- **Primary:** Signal Blue pill, white 600 label, 44px tall. Pressed state is Pressed Blue, disabled is Faded Blue.
- **Secondary:** Plate Gray pill with an ink label.
- **Ghost:** transparent pill with a hairline border, used for Share, Invite, Add URL, and Brief.
- **Danger:** a pill with Down text and an icon, for example "Request deletion".

### Canvas asset card
- 16px corners and a soft shadow. On hover the card lifts 2px and takes the lifted shadow.
- When selected, a 2px blue ring springs in.
- Pending deletion: the card is desaturated, gets a dashed Down outline, and shows a "Pending deletion" badge.
- New cards drop in from 1.04 scale over 380ms. Cards already on the board when it first loads do not animate.

### Inspector
- The preview, asset name, and size (in mono) come first, followed by the Name and Tags fields.
- The palette swatches stagger in, and clicking one filters the board by that colour.
- Heart and vote are pill buttons whose icon pops and whose count rolls when it changes.
- Copy PNG is the panel's only blue element.

### Inputs / Fields
- White fill, 1px hairline stroke, 12px corners, 48px tall. On focus the stroke turns Signal Blue.
- The search box is a Plate Gray pill.

### Navigation
- The project switcher menu scales open from its top-left corner, and its items stagger in.
- Side panel tabs are a segmented pill with a white thumb that slides between tabs.

### Dialogs and toasts
- Dialogs are native `<dialog>` elements. The scrim fades in while the card scales from 0.96 to 1. Closing runs faster than opening.
- Toasts spring up from the bottom and stack. Success toasts dismiss automatically after 2.6s, and errors stay until dismissed.

## Do's and Don'ts

### Do:
- **Do** use only the easing tokens: out `cubic-bezier(0.16,1,0.3,1)`, snap `(0.23,1,0.32,1)`, sheet `(0.32,0.72,0,1)`, exit `(0.4,0,1,1)`. Feedback takes 120–150ms, state changes 200–280ms, overlays 320–420ms, and the focal moment 500–650ms.
- **Do** limit canvas cards to transform, opacity, and box-shadow animation.
- **Do** keep feedback that carries meaning (opacity and colour) under `prefers-reduced-motion`, and drop spatial movement.
- **Do** use lucide icons at a 1.75 stroke.

### Don't:
- **Don't** add a second accent colour. Use Up and Down only for text and icons.
- **Don't** bold display type or add eyebrow labels.
- **Don't** pair a border with a wide shadow on the same element.
- **Don't** use Unicode glyphs or emoji as icons.
