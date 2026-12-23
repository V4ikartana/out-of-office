# Design System — OUT OF OFFICE.

*Status: v0.1 (2026-12-15). Source: `docs/MASTER_BRD.md` §7 (BR-UX-01…03), §5 (BR-COM-01/02), NFR-08. Decisions cited from `docs/DECISIONS.md`.*

OOO should feel like a **premium consumer app**: calm, warm, fast and a little bit funny. It should **not** feel like a Power BI dashboard, a corporate ERP or an HR portal. There are no dense tables on mobile, no KPI walls and no grey enterprise chrome. One big number, a few clear actions, generous space.

---

## 1. Brand

| Element | Value |
|---|---|
| Wordmark | **OUT OF OFFICE.** (the full stop is part of the mark) |
| Short mark | **OOO** |
| Tagline | *Unfortunately, still with the same people.* |
| Secondary line | No hierarchy. No appraisals. No timesheets. Just bills. |
| Footer | An unnecessarily engineered solution to a perfectly manageable problem. |
| Product principle (About screen) | Individual consumption, individual expenses. Collective consumption, collective expenses. Collective savings, collective benefits. Equal say, always. |

**Hard rules:**
- No employer logos, names, colours or templates.
- No movie posters, stills or artwork (BR-UX-02).
- No stock photos of people.
- Residents are shown as initials avatars.

---

## 2. Colour

Base palette from the BRD: **ink `#191C24`**, **lime `#B7EF74`**, warm neutral backgrounds. Lime is a *fill* colour, never a text colour on light surfaces.

> **Since D-040 the app ships one dark theme only** (§2.0). §2.1 and §2.2 are kept as the history of the earlier light/dark pair; the live tokens are in `src/app/globals.css` and §2.0.

### 2.0 Live tokens (dark only, D-040)

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#0E1114` | Canvas (charcoal) |
| `--surface` | `#171B20` | Cards (`.card` adds a hairline and a gradient from `--surface-raised`) |
| `--surface-raised` | `#1F242A` | Sheets, pressed cards |
| `--surface-sunken` | `#090B0D` | Input wells, quoted lines |
| `--text` | `#F8F9F4` | Primary text (cloud) |
| `--text-muted` | `#A4AAB2` | Secondary text |
| `--border` / `--border-strong` | `#2A2F35` / `#6A717B` | Hairline (decorative) / control boundary |
| `--accent` = `--accent-text` = `--focus` | `#C6FF00` | Lime fill, lime text on dark, focus ring |
| `--accent-ink` | `#0E1114` | Text on lime |
| `--accent-soft` | `#242E0E` | Active tab, tinted callouts |
| `--positive` / `--negative` | `#8EDB8A` / `#FF8F85` | Owed to you / you owe |
| `--warning` / `--warning-soft` | `#F2C15A` / `#33290F` | Pending, provisional |
| `--danger` | `#FF7A70` | Destructive (ink text on the fill) |

Contrast (WCAG 2.x, recomputed 2026-12-16 for D-041): text on bg / surface / raised 17.90 / 16.35 / 14.77; muted on bg / surface / raised 8.09 / 7.39 / 6.67; lime on bg / surface / raised / soft 15.97 / 14.58 / 13.17 / 12.03; ink on lime 15.97; text on accent-soft 13.48; positive 10.42, negative 7.84, warning 10.34, danger 6.81 on surface (≥ 6.15 on raised); ink on danger 7.46; border-strong vs bg / surface 3.84 / 3.51 (≥ 3:1 for controls).

### 2.1 Light theme tokens

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#F6F3EC` | App background (warm paper) |
| `--surface` | `#FFFDF8` | Cards, sheets |
| `--surface-raised` | `#FFFFFF` | Dialogs, popovers, active card |
| `--surface-sunken` | `#EFEAE0` | Input wells, segmented control track |
| `--text` | `#191C24` | Primary text (ink) |
| `--text-muted` | `#585D68` | Secondary text, captions |
| `--text-subtle` | `#6B6F79` | Placeholder/meta. **Normal-size text on `--bg` only at ≥ 4.5:1; see table** |
| `--border` | `#DED8CB` | Hairline dividers (decorative, not a boundary that conveys meaning) |
| `--border-strong` | `#8C8778` | Input outlines, control boundaries (≥ 3:1) |
| `--accent` | `#B7EF74` | Lime fill: primary buttons, selected tab pill, FAB, BalanceHero highlight |
| `--accent-ink` | `#191C24` | Text/icons **on** `--accent` |
| `--accent-soft` | `#E6F8CF` | Lime tint background (selected chips, Intern bubble) |
| `--accent-text` | `#3B6410` | Lime-family colour when it must be **text/icon** on light surfaces (links, "selected" labels) |
| `--positive` | `#1E6B34` | Owed to you, success |
| `--positive-soft` | `#DDF0E1` | Positive pill background |
| `--negative` | `#B42318` | You owe |
| `--negative-soft` | `#FBE4E1` | Negative pill background |
| `--warning` | `#8A5300` | Warnings, pending, provisional cashback |
| `--warning-soft` | `#FCEFD6` | Warning pill background |
| `--danger` | `#B42318` | Destructive actions (button fill uses white text) |
| `--focus` | `#3B6410` | Focus ring (2px ring + 2px offset in `--bg`) |
| `--inverse-surface` | `#191C24` | BalanceHero card, toasts |
| `--inverse-text` | `#F3F0E8` | Text on inverse surface |

### 2.2 Dark theme tokens

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#14161C` | App background (deeper than ink) |
| `--surface` | `#191C24` | Cards (ink) |
| `--surface-raised` | `#232733` | Dialogs, sheets, popovers |
| `--surface-sunken` | `#101217` | Input wells |
| `--text` | `#F3F0E8` | Primary text (warm off-white) |
| `--text-muted` | `#A8ACB7` | Secondary text |
| `--border` | `#323846` | Hairlines (decorative) |
| `--border-strong` | `#6B7180` | Control boundaries (≥ 3:1) |
| `--accent` | `#B7EF74` | Lime fill |
| `--accent-ink` | `#191C24` | Text on lime |
| `--accent-soft` | `#2A3520` | Lime tint background |
| `--accent-text` | `#B7EF74` | Lime **is** allowed as text on dark surfaces |
| `--positive` | `#8EDB8A` | Owed to you |
| `--positive-soft` | `#1E3323` | |
| `--negative` | `#FF8F85` | You owe |
| `--negative-soft` | `#3D2220` | |
| `--warning` | `#F2C15A` | Pending, provisional |
| `--warning-soft` | `#3A2F17` | |
| `--danger` | `#FF7A70` | Destructive (button fill uses ink text) |
| `--focus` | `#B7EF74` | Focus ring |
| `--inverse-surface` | `#F3F0E8` | Toasts in dark mode |
| `--inverse-text` | `#191C24` | |

Theme follows `prefers-color-scheme`, and the user can override it in Profile → Appearance (System / Light / Dark). The `<meta name="theme-color">` is set per theme (`#F6F3EC` / `#14161C`).

### 2.3 Verified contrast ratios (WCAG 2.x relative luminance)

Ratios were computed with the WCAG formula (sRGB linearisation, `(L1+0.05)/(L2+0.05)`) on 2026-12-15. AA thresholds: normal text ≥ 4.5:1, large text (≥ 24px, or ≥ 18.66px bold) and UI components ≥ 3:1.

**Light:**

| Foreground → background | Ratio | Result |
|---|---:|---|
| `--text` #191C24 on `--bg` #F6F3EC | **15.37:1** | AAA |
| `--text` on `--surface` #FFFDF8 | 16.76:1 | AAA |
| `--text` on `--surface-raised` #FFFFFF | 17.03:1 | AAA |
| `--text` on `--surface-sunken` #EFEAE0 | 14.21:1 | AAA |
| `--text-muted` #585D68 on `--bg` | **5.96:1** | AA |
| `--text-muted` on `--surface` | 6.49:1 | AA |
| `--text-muted` on `--surface-sunken` | 5.51:1 | AA |
| `--text-subtle` #6B6F79 on `--bg` | 4.54:1 | AA (just). Use on `--bg`/`--surface` only |
| `--accent-ink` #191C24 on `--accent` #B7EF74 | **12.66:1** | AAA (ink on lime) |
| `--accent-text` #3B6410 on `--bg` | 6.28:1 | AA |
| `--accent-text` on `--accent-soft` #E6F8CF | 6.20:1 | AA |
| `--text` on `--accent-soft` | 15.16:1 | AAA |
| `--positive` #1E6B34 on `--bg` / `--surface` | 5.91:1 / 6.44:1 | AA |
| `--positive` on `--positive-soft` #DDF0E1 | 5.49:1 | AA |
| `--negative` #B42318 on `--bg` / `--surface` | 5.93:1 / 6.47:1 | AA |
| `--negative` on `--negative-soft` #FBE4E1 | 5.41:1 | AA |
| `--warning` #8A5300 on `--bg` / `--surface` | 5.71:1 / 6.23:1 | AA |
| `--warning` on `--warning-soft` #FCEFD6 | 5.56:1 | AA |
| white on `--danger` #B42318 (button) | 6.57:1 | AA |
| `--inverse-text`/lime on `--inverse-surface` #191C24 | lime 12.66:1, white 17.03:1 | AAA |
| `--focus` #3B6410 vs `--bg` (non-text) | 6.28:1 | ≥ 3:1 |
| `--border-strong` #8C8778 vs `--bg` (non-text) | 3.24:1 | ≥ 3:1 |
| `--border` #DED8CB vs `--bg` | 1.28:1 | Decorative only; never the sole boundary of a control |
| **lime #B7EF74 on `--bg` #F6F3EC** | **1.21:1** | **FAIL: never use** |
| **lime #B7EF74 on #FFFFFF** | **1.35:1** | **FAIL: never use** |

**Dark:**

| Foreground → background | Ratio | Result |
|---|---:|---|
| `--text` #F3F0E8 on `--bg` #14161C | **15.88:1** | AAA |
| `--text` on `--surface` #191C24 | 14.96:1 | AAA |
| `--text` on `--surface-raised` #232733 | 13.08:1 | AAA |
| `--text-muted` #A8ACB7 on `--bg` / `--surface` / `--surface-raised` | 7.97 / 7.50 / 6.56:1 | AA+ |
| lime #B7EF74 on ink #191C24 | **12.66:1** | AAA (lime on ink) |
| lime on `--bg` / `--surface-raised` | 13.44 / 11.08:1 | AAA |
| lime on `--accent-soft` #2A3520 | 9.59:1 | AAA |
| ink on lime (buttons) | 12.66:1 | AAA |
| `--positive` #8EDB8A on `--bg` / `--surface` / raised | 10.89 / 10.26 / 8.97:1 | AAA |
| `--positive` on `--positive-soft` #1E3323 | 8.15:1 | AAA |
| `--negative` #FF8F85 on `--bg` / `--surface` / raised | 8.20 / 7.72 / 6.75:1 | AA+ |
| `--negative` on `--negative-soft` #3D2220 | 6.57:1 | AA |
| `--warning` #F2C15A on `--bg` / `--surface` / raised | 10.81 / 10.18 / 8.90:1 | AAA |
| `--warning` on `--warning-soft` #3A2F17 | 7.85:1 | AAA |
| `--danger` #FF7A70 on `--bg` / `--surface` / raised | 7.12 / 6.71 / 5.87:1 | AA |
| ink on `--danger` (button) | 6.71:1 | AA |
| `--focus` lime vs `--bg` / raised | 13.44 / 11.08:1 | ≥ 3:1 |
| `--border-strong` #6B7180 vs `--bg` / `--surface` | 3.70 / 3.49:1 | ≥ 3:1 |

**Colour rules:**
1. **Lime text on light surfaces is banned.** Use `--accent-text` (#3B6410) or lime as a *fill* with ink text. A lint check greps for `text-[#B7EF74]` / `text-accent` usage outside `.dark`.
2. **Never rely on colour alone.** Money also uses a sign (+ / −), words ("you owe" / "owed to you") and an accessible label. Status pills include text.
3. **Red is not "bad person".** `--negative` means *you owe*, which is neutral bookkeeping. Copy stays matter-of-fact.
4. Lime is reserved for: primary action, current selection, the FAB, the brand light spill, and positive emphasis in dark mode. Don't paint whole screens lime.

---

## 3. Typography

**Font stack (system, no web-font download):**

```css
--font-sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI",
             Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif;
--font-display: ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI",
             Roboto, "Noto Sans", sans-serif;
--font-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;   /* only for ids in debug screens */
```

`Noto Sans` covers Devanagari if residents type Hindi script.

**Money and numbers:** `font-variant-numeric: tabular-nums lining-nums;` on every `MoneyAmount`, table cell, counter and AmountInput, so digits align and don't jitter when animating.

**Type scale** (rem, base 16px; respects Dynamic Type / browser zoom; never `px` for font size):

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `display` | 2.5rem / 1.1 (40px) | 700, tracking −0.02em | BalanceHero amount |
| `title-1` | 1.75rem / 1.15 (28px) | 700 | Screen titles |
| `title-2` | 1.375rem / 1.2 (22px) | 650 | Section headers, sheet titles |
| `title-3` | 1.125rem / 1.3 (18px) | 600 | Card titles |
| `body` | 1.0625rem / 1.45 (17px) | 400 | Default body (iOS native size) |
| `body-strong` | 1.0625rem / 1.45 | 600 | Amounts in rows, emphasis |
| `callout` | 1rem / 1.4 (16px) | 400 | Inputs (**≥ 16px avoids iOS zoom on focus**) |
| `footnote` | 0.875rem / 1.35 (14px) | 400 | Meta, timestamps |
| `caption` | 0.8125rem / 1.3 (13px) | 500 | Pills, tab labels |
| `wordmark` | display stack, 800, uppercase, tracking 0.04em | | "OUT OF OFFICE." |

There is no text below 13px. Humorous secondary labels use `footnote` in `--text-muted` beneath the plain label.

---

## 4. Spacing, radii, elevation

**Spacing:** a 4px base scale: `space-0.5 = 2`, `1 = 4`, `2 = 8`, `3 = 12`, `4 = 16`, `5 = 20`, `6 = 24`, `8 = 32`, `10 = 40`, `12 = 48`, `16 = 64`.
- Screen gutter is 16px (mobile) / 24px (≥ 768px).
- Card padding is 16px; the gap between cards is 12px; sections are separated by 32px.
- List row min height is 56px, with 16px horizontal padding.

**Radii:**

| Token | px | Use |
|---|---|---|
| `radius-sm` | 8 | Pills, chips, inputs inside cards |
| `radius-md` | 12 | Inputs, buttons |
| `radius-lg` | 16 | Cards |
| `radius-xl` | 24 | Sheets (top corners), BalanceHero |
| `radius-full` | 9999 | Avatars, FAB, IconButton, tab pill |

**Elevation.** In light mode, use warm-tinted, soft shadows. In dark mode, use lighter surfaces plus a hairline instead of shadows.

| Level | Light | Dark |
|---|---|---|
| `e0` | none | none |
| `e1` card | `0 1px 2px rgb(25 28 36 / .06), 0 1px 1px rgb(25 28 36 / .04)` | `--surface` + 1px `--border` |
| `e2` raised / sticky tab bar | `0 4px 12px rgb(25 28 36 / .08)` | `--surface-raised` + 1px `--border` |
| `e3` sheet / dialog / FAB | `0 12px 32px rgb(25 28 36 / .16)` | `--surface-raised` + `0 12px 32px rgb(0 0 0 / .5)` |

Backdrop for sheets/dialogs: `rgb(25 28 36 / .4)` in light, `rgb(0 0 0 / .6)` in dark. Tab bar and top bar use `backdrop-filter: blur(16px) saturate(1.4)` over a 85%-opacity surface, with a solid fallback when unsupported.

---

## 5. Motion

| Token | Duration | Easing | Use |
|---|---|---|---|
| `motion-instant` | 80ms | `linear` | Press state, toggle |
| `motion-fast` | 140ms | `cubic-bezier(.2,0,0,1)` (standard) | Hover, pills, fades |
| `motion-base` | 220ms | `cubic-bezier(.2,0,0,1)` | Card expand, segmented control thumb |
| `motion-sheet` | 320ms | `cubic-bezier(.32,.72,0,1)` (iOS-like decelerate) | Sheet/dialog enter |
| `motion-exit` | 180ms | `cubic-bezier(.3,0,1,1)` (accelerate) | Sheet/dialog/toast exit |
| `motion-celebrate` | 600ms | spring-ish `cubic-bezier(.34,1.56,.64,1)` | "Settled up" check, cashback credited (once) |

**The living flat (D-085)** adds two springs, `--settle` and `--bounce` (from `src/lib/spring.ts`), a camera that moves between rooms, and props: receipt, tickets, stamp, lids. Colours that never change with the theme: the sky and rooms (`.on-sky`) are dark, paper (`.paper`) is cream.

**Principles:** motion explains *where things came from* (the sheet rises from the FAB, a toast slides from the bottom). It never delays input. The only looping animations are the skeleton shimmer, the spinner, and small ones inside the drawing (steam and TV in a lit room, the Intern blinking).

**Reduced motion** (`prefers-reduced-motion: reduce` **or** Profile → Accessibility → Reduce motion):
- All translate, scale and spring animations are replaced by a ≤ 120ms opacity fade, or none.
- The BalanceHero count-up is disabled, and the final value is shown immediately.
- The skeleton shimmer becomes a static tint. The celebrate animation becomes a static check.
- There is no parallax and no auto-advancing carousels, in any mode.
- The setting is respected by JS-driven animations as well (check `matchMedia` and the user setting).

**Sound (D-085):** six short effects after a tap or a save, off per device in Display and accessibility, never on the emergency page, never the only sign that something happened.

**Haptics:** not advertised or relied on (BR-UX-03). Web Vibration is unsupported on iOS Safari.

---

## 6. Iconography and the OOO mark

> **D-041:** the mark is now an open door with an exit arrow and three short strokes, defined once in `src/lib/brand-mark.ts` (48×48). The arrow is outlined in the background colour so it reads as passing through the frame. Drop the strokes below 24px. App icons: lime mark on charcoal with a soft lime glow (`scripts/generate-icons.mts`). Wordmark: "out of office" in Sora Bold, lower case, lime full stop. The text below this note describes the earlier mark.

**UI icons:** use a single outline set (for example Lucide, MIT licensed) at 24px with 1.75px stroke and `currentColor`. Filled variants are used only for the active tab. Every icon-only control has an `aria-label`. Decorative icons get `aria-hidden="true"`.

**The OOO mark (original concept): "door ajar, light spill".** It shows a simple front door, slightly open, with a wedge of lime light spilling across the floor. The idea is that you've clocked out and you're home.

- **Construction** (48×48 grid, 2px keyline margin):
  - The door frame is an upright rounded rectangle outline in ink (stroke 3).
  - The door leaf is a slightly narrower parallelogram hinged on the left, rotated in perspective so a vertical gap shows on the right.
  - Through the gap, a lime (#B7EF74) trapezoid fans out from the door's base towards the bottom-right: the light spill.
  - A small round knob dot sits on the leaf.
- **No** people, no briefcase, no employer cues, no "exit sign" pictogram copy (avoid ISO safety-sign likeness).
- **App icon:** ink `#191C24` rounded-square background with the door in warm off-white `#F3F0E8` strokes and the lime spill. The maskable variant keeps all artwork inside the central 80% safe zone. Sizes: 180 (apple-touch-icon), 192, 512, 512-maskable, plus a monochrome SVG for `mask-icon`.
- **Lockup:** mark + "OUT OF OFFICE." wordmark. Short form "OOO" appears in the tab title and the splash.

Reference SVG (starting point; refine in implementation):

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" role="img" aria-label="Out of Office">
  <rect width="48" height="48" rx="11" fill="#191C24"/>
  <!-- light spill -->
  <path d="M27 38 L42 44 L18 44 L19 38 Z" fill="#B7EF74"/>
  <!-- frame -->
  <rect x="14" y="7" width="20" height="31" rx="2" fill="none" stroke="#F3F0E8" stroke-width="2.5"/>
  <!-- door leaf, ajar -->
  <path d="M15.5 8.5 L26 11 L26 36 L15.5 36.5 Z" fill="#F3F0E8"/>
  <!-- gap glow -->
  <path d="M27 9.5 L32.5 9.5 L32.5 36.5 L27 36.5 Z" fill="#B7EF74" opacity=".9"/>
  <circle cx="23.5" cy="23.5" r="1.3" fill="#191C24"/>
</svg>
```

---

## 7. Layout

### 7.1 Mobile (default, < 768px)

```
┌───────────────────────────────┐  ← env(safe-area-inset-top) padding
│ Top bar: title · bell · avatar│  sticky, blurred, 52px
├───────────────────────────────┤
│                               │
│  Content (single column,      │
│  16px gutter, max 560px)      │
│                               │
│                        ( + )  │  ← FAB 56px, right 16px, above tab bar
├───────────────────────────────┤
│ After  Cost   Intern House Pro│  tab bar 56px + env(safe-area-inset-bottom)
│ Hours  Centre        hold  file│
└───────────────────────────────┘
```

**Bottom tab bar (5 tabs, D-040):**

| Tab | Humorous label (default) | Plain label (plain-language mode) | Icon | Route |
|---|---|---|---|---|
| 1 | After Hours | Home | door | `/` |
| 2 | Cost Centre | Money | rupee | `/finance` |
| 3 | Downtime | Movies | clapperboard | `/household/movies` (also owns `/household/polls`) |
| 4 | Intern | Assistant | robot | `/intern` |
| 5 | Household (no joke label, D-075) | Household | grid | `/household` |

Profile is the people button in the top bar (and a link in the desktop rail). The active tab is a lime-tinted pill (`--accent-soft`, lime label) with `aria-current="page"`; the longest owned path prefix wins.

- Each tab target is at least 44×44 (actual ≈ 75×56). The label is always visible, not icon-only.
- The active tab has a lime pill behind the icon with ink icon and `aria-current="page"`.
- Badge counts (unread notifications, pending proposals) are shown as a small ink-on-lime dot, with a count in `aria-label` ("Cost Centre, 2 pending").
- Tab bar padding: `padding-bottom: max(8px, env(safe-area-inset-bottom))`. `viewport-fit=cover` is set in the viewport meta. The left/right insets are respected in landscape.
- Standalone PWA: the top bar adds `env(safe-area-inset-top)`. In browser mode, test in Safari with the collapsing toolbar (BR-UX-03).

### 7.2 Quick-add "+" (30-second task goal)

The FAB opens a bottom **Sheet** with four large tiles (2×2 grid, each ≥ 72px tall):

| Tile | Opens | Taps to the form |
|---|---|---|
| Expense | Add expense sheet: amount focused, payer = you, date = today (IST), split chip "Equally · everyone" visible and editable | 2 |
| Grocery | Add item: name focused, quantity stepper | 2 |
| Guest | Guest notice: date chips (Today / Tomorrow / Pick), count stepper | 2 |
| Skip a meal | Meal opt-out: next upcoming meal pre-selected, plus a toggle for others. **No reason field.** | 2 |

- Target: each routine task completes in **under 30 seconds** (BRD §1.1). This is measured in usability testing, not assumed.
- Defaults are always **visible**, never silent. The manual expense form may default to an equal split among everyone because the user sees it before saving. Only the AI path forbids defaulted beneficiaries (AI_TOOL_REGISTRY §8).
- The PWA manifest `shortcuts` expose the same four actions on long-press of the home-screen icon (where supported).
- Keyboard: on desktop, `N` opens quick-add and `E`/`G`/`V`/`M` choose a tile while the sheet is open.

### 7.3 Desktop / tablet fallback (≥ 1024px)

- A left **side rail** (240px, collapsible to 72px icon rail at 768–1023px) holds the wordmark, the 5 destinations and the "+ New" button. The bottom tab bar is hidden.
- Content max width is 720px for forms and lists. Cost Centre and Household may use two columns (list + detail) up to 1200px.
- Sheets become centred dialogs (max 520px) or a right-side panel for detail views.
- Full keyboard support: visible focus, `Esc` closes overlays, `/` focuses the Intern input.

### 7.4 Home: After Hours content order (D-040)

1. Urgent repairs (plain text, no humour), if any.
2. Brand title, time-of-day greeting with the display name, subline.
3. Four section tiles: Cost Centre, Food for Thought, Mandatory Downtime, Household.
4. Needs you: decisions waiting on you, house rules to accept, payments to confirm.
5. Your balance.
6. The Cost Centre card (this month's shared spend, change vs last month so far, budget bar, top categories) and the Mandatory Downtime card (next confirmed movie night, else an open vote).
7. Food for Thought: the next three meals, each with its own dish (D-085).
8. The Unpaid Intern: one honest status line, never a claimed action.
9. Inbox, guests this week, emergency numbers, footer line.

---

## 8. Components

All components live in `src/components/ui/`. They are built on accessible primitives (Radix-style or native elements), styled with Tailwind 4 using the tokens above via CSS variables, and expose `className` for composition only, not for overriding colours.

**Global rules:**
- Every interactive target is ≥ 44×44 CSS px (hit area, which can exceed the visual).
- Focus ring: `outline: 2px solid var(--focus); outline-offset: 2px`. It is never removed.
- Disabled controls keep ≥ 3:1 for their boundary and are explained ("Add an amount to continue").

### Button
- **Variants:**
  - `primary`: lime fill, ink text.
  - `secondary`: `--surface` fill, 1px `--border-strong`, ink text.
  - `ghost`: transparent, `--text`.
  - `danger`: `--danger` fill, white (light) / ink (dark) text.
  - `link`: `--accent-text`, underlined.
- **Sizes:** `md` 44px high (default), `lg` 52px (sheet primary, full-width), `sm` 36px visual with a 44px hit area.
- **States:** hover (darken 4%), pressed (scale .98 except reduced motion), loading (spinner replaces the leading icon, label stays, `aria-busy`), disabled.
- At most one `primary` per view region. Financial/destructive primaries name the action ("Add ₹500 expense", not "OK").

### IconButton
- 44×44 circle or rounded square, 24px icon. `aria-label` is required (a TypeScript-required prop).
- Optional badge dot.
- Tooltip on desktop hover/focus.

### Card
- `--surface`, `radius-lg`, `e1`, 16px padding.
- Optional header (title-3 + humorous footnote label + trailing action) and footer.
- Clickable cards are rendered as a single `<a>`/`<button>` with an inner layout; nested interactive elements are not allowed.
- `variant="inverse"` (ink background) is used only for BalanceHero.

### MoneyAmount
- **Props:** `paise: number` (safe integer, D-002), `mode: 'plain' | 'balance'`, `size`, `showPaise?: 'auto' | 'always'`.
- **Formatting:** `en-IN` grouping (₹1,23,456.78). `auto` hides `.00` for whole rupees in plain lists and always shows paise in balances and splits. The conversion paise → rupees happens **only here** (D-002), with no float math: `rupees = Math.trunc(p / 100)` and `paise = Math.abs(p % 100)`.
- **Balance mode:** positive means owed to you: `--positive`, "+" prefix, word chip "owed to you". Negative means you owe: `--negative`, "−" (U+2212), word chip "you owe". Zero: `--text-muted`, "Settled up".
- **Accessible label** (`aria-label` on the wrapper, visual text `aria-hidden`):
  - "you are owed 500 rupees"
  - "you owe 333 rupees 34 paise"
  - "settled up"
  - plain mode: "500 rupees", "1,23,456 rupees 78 paise"
- Always uses `tabular-nums`.

### BalanceHero
- An inverse (ink) card, `radius-xl`, 24px padding.
- The `display` size amount is in `--inverse-text`. The lime accent appears in the label chip and the spill motif in the corner.
- Content: "Your position this month" · MoneyAmount (balance) · secondary line ("Pay Demo Resident B ₹250 to settle", or "Settled up. Suspiciously efficient.") · actions: [Settle up] [Details].
- Provisional cashback is shown as a separate, clearly labelled warning-pill line ("₹250 cashback expected · not counted yet").
- Count-up animation on first paint is disabled under reduced motion.

### ListRow
- 56px min height. Anatomy: leading (Avatar/icon 40px) · title (body) + subtitle (footnote, muted) · trailing (MoneyAmount / StatusPill / chevron).
- The whole row is one tap target. Swipe actions are **not** used as the only path (an overflow menu is always available).
- Dividers use an inset `--border` hairline.

### Sheet
- Bottom sheet on mobile: `radius-xl` top corners, a drag handle (decorative), and a title + close IconButton.
- Max height 92dvh. Content scrolls inside and the primary action is sticky at the bottom above the safe area.
- Focus is trapped and returned to the trigger on close. `Esc`, the backdrop and swipe-down all close it, unless there are unsaved changes, in which case an inline "Discard changes?" appears.
- On desktop it is a dialog or side panel.

### Dialog (confirmations)
- Required for destructive and financial actions that are not already a full-detail preview: delete or cancel anything, reverse an entry, record a settlement, change a split after save, leave household.
- The content restates **what will happen in numbers and names**: "Reverse 'Wi-Fi Dec' (₹1,000)? A reversal entry will be added; the original stays in history."
- The buttons are [Cancel] (secondary, default focus for destructive actions) and [Reverse ₹1,000] (danger/primary).
- `role="alertdialog"`, labelled and described.
- A ProposalCard counts as the confirmation surface for AI drafts (it shows full detail), so no second dialog appears, **except** for destructive drafts (guest cancel), which use the danger variant.

### Toast
- An inverse surface, bottom-centred above the tab bar, max 2 lines, auto-dismissed after 4s. It is **not** auto-dismissed if it contains an action ("Undo").
- `role="status"` (polite). Errors use `role="alert"` and persist until dismissed.
- Toasts never carry the only copy of important information; the record exists in the inbox or history as well.

### EmptyState
- Simple illustration slot (the door motif, line art, no characters), a title, one helpful sentence, and a primary action.
- The **plain line is always present**. The funny line is optional (§11.4) and hidden in plain-language mode.

### Skeleton
- Shapes mirror the final layout, using `--surface-sunken` with a shimmer (static under reduced motion).
- Content is shown immediately if it is cached in memory. After 10s, a "Still loading…" line with a retry appears.
- `aria-busy="true"` is set on the region, with a visually hidden "Loading expenses".

### Badge / StatusPill
- `caption` text, `radius-sm`, soft background + strong foreground pairs (verified in §2.3).
- **Statuses:**
  - `pending` (warning)
  - `confirmed` / `paid` (positive)
  - `overdue` (negative)
  - `provisional` (warning, dashed border)
  - `cancelled` (muted, strikethrough title elsewhere)
  - `Joke metric` (accent-soft + accent-text)
  - `Demo data` (warning)
- The text is always present.

### Avatar
- Initials (first letter of first + last name, or the first two letters), on a deterministic tint from a 6-colour set that meets ≥ 4.5:1 with ink text.
- Sizes 24/32/40/56. No photos are required. If an optional photo is added, it is never shown on lock-screen previews.
- `aria-label` is the display name, unless adjacent text already names the person (then `aria-hidden`).

### SegmentedControl
- 2–4 options on a `--surface-sunken` track, with a sliding `--surface-raised` thumb (motion-base, or none under reduced motion). The selected label is bold.
- Implemented as `role="radiogroup"` with arrow-key navigation. Each segment is ≥ 44px high.
- Used for split method, period filters and theme.

### AmountInput (paise-safe)
- `<input inputmode="decimal" autocomplete="off">` with a ₹ prefix, `callout` ≥ 16px and `tabular-nums`.
- **Parsing (no floats):**
  1. Strip spaces and commas.
  2. Match `^\d{1,9}(\.\d{0,2})?$`.
  3. Compute `paise = Number(int) * 100 + Number((frac ?? '').padEnd(2, '0'))`.
  4. Check `Number.isSafeInteger`, and that the value is ≤ the configured max.
- Rejects a third decimal, negatives (refunds and reversals have their own flows) and exponent notation.
- Shows the live formatted value beneath ("₹1,23,456.50") and announces errors through `aria-describedby`.
- Emits `onChange(paise: number | null)`, never a string or float, to parents.

### SplitEditor
- **Modes** (SegmentedControl): Equal · Fixed · Percent · Weight · Items.
- **Participant chips:** toggle who benefits. Excluded members are visibly struck. At least one participant is required.
- **Live remainder bar** (sticky): "₹12.50 left to assign" (warning), "Over by ₹3.00" (negative), or "All ₹1,000 assigned ✓" (positive).
  - Percent mode uses integer basis points ("33.34%" = 3334 bp) and shows "0.01% left".
  - Weight mode shows the computed rupee shares live.
  - Items mode has line items, each with its own beneficiary chips, plus "Tax / service charge" lines.
- **Computed preview:** the per-person shares come from the **same domain function** used on the server (`src/domain/finance/split.ts`, D-003). A footnote says which person receives the extra paisa ("1 paisa rounding goes to A for this expense").
- Save is disabled until the remainder is exactly 0, and the reason is shown.
- Screen reader: the remainder region is `aria-live="polite"`.

### ProposalCard (AI preview)
- **Anatomy:** family icon + title ("Add expense", "Guest notice") · preview lines (from the tool's preview template, rendered as structured rows, not model prose) · "Will notify: …" row when applicable · warnings (duplicate, after cutoff) in warning pills · meta: "Prepared by the Intern for you · expires in 4:32" (countdown, `aria-live="off"`; announced at 1 minute) · actions.
- **Actions:** [Confirm] (primary, names the action, for example "Add ₹1,000 expense") · [Edit in form] (secondary, opens the prefilled manual form) · [Cancel] (ghost).
- **States:**
  - `pending`
  - `confirming` (button loading, other actions disabled)
  - `executed` ("Done ✓", link to the record)
  - `cancelled`
  - `expired` ("Expired: ask again or use the form")
  - `conflict` ("Something changed since this was prepared" + [Refresh preview])
  - `error` (truthful message; nothing saved)
- **Variants:** `default`, `danger` (cancel/delete drafts: danger confirm button + red left border), `financial` (amount shown in large MoneyAmount at top).
- **Multi-action:** cards stack and are independently actionable. There is no combined confirm for financial or notifying cards.
- The Confirm button is disabled during in-flight requests (double-tap guard). Server idempotency is the real guarantee.

### NotificationItem
- ListRow variant: category icon · title (plain factual) · optional humorous footnote · relative time ("2h ago", with the absolute IST time in the `title`/label) · unread dot (`--accent` fill with ink border for contrast + "Unread" in the label).
- Tapping deep-links to the record. Swipe and the overflow menu offer mark read/unread.
- **Urgent/emergency items:** neutral copy, no humorous label, `--negative` icon, and a pin at the top until opened.
- Lock-screen/push text is privacy-safe (no amounts, no guest descriptions, no names unless the user enables detailed previews).

### OfflineBanner
- A sticky banner under the top bar with warning-soft background, warning text and an icon: "You're offline. You can browse what's loaded; nothing new will be saved." (D-016)
- While offline, forms show "You're offline — nothing was saved" on submit and do not queue the write.
- On reconnect: a 3s toast "Back online", and data refreshes.
- `role="status"`.

### PendingActionBadge
- A small pill on a list row or card: "Sending…" (spinner) → "Saved" (positive, fades) or "Not saved: retry" (negative, persistent, with an action).
- It is used only for in-flight requests, because no offline queue exists at launch. It never shows "Saved" before server acknowledgement.
- Also used for "Awaiting {name}'s confirmation" (settlements) and "Needs everyone's approval (1 of 3)" (proposals). No silence-as-consent wording.

---

## 9. States checklist per screen

Every screen ships with:
- **loading** (Skeleton)
- **empty** (EmptyState)
- **error** (truthful: what failed, whether anything was saved, and Retry)
- **offline** (OfflineBanner)
- **not configured** for integrations that are off (D-017): "Push notifications aren't set up yet", and never a fake success.

Demo environments show a persistent `Demo data` pill in the top bar (BR-ONB-01).

---

## 10. Voice and copy

### 10.1 Principles
1. **Plain first, joke second.** Every label has a plain version. The humorous label is decoration and must never be the only way to understand the screen.
2. **Facts are never jokes.** Amounts, dates, names and statuses are exact. Humour lives in labels, empty states and loading lines only.
3. **Punch up at the situation, never at people.** The household's costs, the app's own over-engineering, the Intern's limits and data/AI culture are fair game.
4. **Short.** Buttons are verbs. Toasts are ≤ 2 lines. No exclamation-mark stacking.
5. **Indian English, INR, IST.** "₹1,23,456", "Tue 15 Dec", "7 PM". Hinglish is welcome in Intern replies when the user writes Hinglish.

### 10.2 Label map (`src/lib/copy.ts`)

| Plain label | Humorous label | Where |
|---|---|---|
| Home | After Hours | Tab 1 |
| Money / Finance | Cost Centre | Tab 2, finance screens |
| Assistant | Unpaid Intern | Tab 3, AI chat |
| Meals | Food for Thought | Household → Meals |
| Groceries | Resource Provisioning | Household → Groceries |
| Guests | External Stakeholders | Household → Guests |
| Cook & cleaning | Managed Services | Household → Staff/services |
| Repairs | Production Incidents | Household → Maintenance |
| Things we own | Asset Registry | Household → Assets |
| Documents | Household Vault | Household → Docs |
| Decisions & polls | Steering Committee | Household → Polls |
| Movie night | Mandatory Downtime | Household → Movies (attendance is *never* mandatory, and the subtitle says so) |
| Moving out | Offboarding | Profile → Moving out |

**Event lines from the BRD** (humorous variant, then plain):
- Rent due: "Another financial tragedy" / "Rent is due on {date}"
- Cashback credited: "Successful cost optimisation" / "Cashback of ₹{x} credited on {bill}"
- Cook absent: "Managed service interruption" / "Cook unavailable {date}"
- Movie night: "Mandatory downtime" / "Movie night on {date}"
- Guest: "External stakeholder incoming" / "A guest is expected at {time}"
- Settlement: "Financial closure" / "Your monthly settlement is ready"

### 10.3 Joke metrics

Fictional numbers appear **only** in a card titled with a `Joke metric` pill and never next to real figures. Examples from the BRD:
- "Household revenue: ₹0"
- "EBITDA: aggressively negative"
- "AI adoption: unnecessarily high"
- "Business value realised: at least we're eating at home"

Original additions:
- "Meetings scheduled: 0. Productivity: unmeasured, on purpose."
- "Dashboards built: 1 (this one, regrettably)."

Joke metrics are never computed from household data, so they can't be mistaken for, or leak, real figures. They are hidden in plain-language mode.

### 10.4 Empty, loading and error lines (original)

Each line pairs with a plain line that is always shown. Movie-flavoured lines are **original paraphrases**: at most a few words echo a famous line, and nothing is quoted verbatim at length.

**Data & AI:**

| # | Context | Humorous line |
|---|---|---|
| 1 | No expenses yet | "Pipeline idle. Zero rows ingested. Suspiciously frugal." |
| 2 | Loading balances | "Reconciling ledgers. The paise are being counted by hand." |
| 3 | Grocery list empty | "SELECT * FROM fridge returned 0 rows. Add something?" |
| 4 | Meal plan empty | "Menu schema defined. Data pending. Dinner pending." |
| 5 | No guests | "No external stakeholders on the calendar. Enjoy the quiet sprint." |
| 6 | Error (generic) | "Something failed upstream. Nothing was saved, and no one is blaming the intern." |
| 7 | Intern thinking | "The Intern is thinking. Unpaid, but thinking." |
| 8 | Intern can't help | "That's outside the Intern's training data. The form can do it." |
| 9 | AI budget reached | "The Intern has exhausted this month's budget. Like the rest of us." (shown alongside the neutral explanation) |
| 10 | No savings baseline | "p > 0.05: no significant evidence of savings yet. Agree a baseline first." |
| 11 | Polls empty | "Steering Committee has no agenda. Historic." |
| 12 | Duplicate detected | "Schema drift? This looks a lot like an expense from yesterday." |
| 13 | Settled up | "Balanced to the paisa. Auditors weep with joy." |
| 14 | No repairs | "Zero open incidents. Uptime: impressive." |
| 15 | Loading anything | "Warming up the cache. And the kettle." |
| 16 | Receipt low confidence | "The Intern squinted at this receipt. Please double-check before we hallucinate a samosa." |

**Movie-reference style (original wording):**

| # | Context | Humorous line |
|---|---|---|
| 17 | Watchlist empty | "No films queued. Someone has to pick, and it won't be the algorithm." |
| 18 | Movie poll tie | "A tie. The sequel to this decision will be released shortly." |
| 19 | Offline | "Signal lost somewhere over the balcony. Nothing new was saved." |
| 20 | Pantry empty | "We're going to need a bigger grocery run." |
| 21 | Loading Intern | "Assembling the household. Fewer capes, more chai." |
| 22 | Rent due soon | "Winter is coming. So is rent." |
| 23 | Long load | "Still loading. This is the slow-motion part of the film." |
| 24 | Proposal expired | "This draft self-destructed after five minutes, as drafts do." |
| 25 | All tasks done | "Credits are rolling. No post-credits scene today." |
| 26 | Not found | "This page went out of office. Permanently." |

### 10.5 Where humour is not allowed

- **Hierarchy jokes aimed at a resident.** Never "boss", "manager", "reportee", "appraisal of {name}", or anything that maps workplace roles onto people. Jokes about the *app's* corporate cosplay are fine; jokes about a person's rank are not.
- **Guests.** No commentary on who visits, how often, or why. No relationship inference. Guest notices are factual.
- **Staff.** The cook, maid or others are never the punchline. Absence copy is neutral ("Managed service interruption" describes the household's situation, not the person).
- **Emergencies, safety, health, money disputes, offboarding, errors that lose data.** Plain language only. Emergency issue copy leads with "Call {contact} now".
- **Notifications marked urgent, and lock-screen previews.** Plain only.
- **Anything with a real number.** It must be accurate and unlabelled-as-joke, or fictional and labelled as a joke, never ambiguous.
- **Copyright.** No song lyrics, no verbatim movie dialogue beyond a few words, no character names used as branding, no movie artwork.

### 10.6 Plain-language mode

Profile → Accessibility → **Plain-language mode** (per user; also offered during onboarding).
- Replaces every humorous label with its plain label (tabs included).
- Hides joke metrics and humorous empty/loading lines, keeping only the plain lines.
- Notifications use plain variants only.
- Passes `plainLanguage: true` to the Intern's system prompt (no humour in replies).
- Implementation: `copy(key, { plain })` returns `{ label, flavour? }`. Components render `flavour` only when plain mode is off. A unit test asserts every key has a non-empty plain label.

---

## 11. Accessibility checklist (NFR-08, BR-UX-03)

- [ ] All text pairs meet AA (§2.3). **No lime text on light surfaces.**
- [ ] UI component boundaries and focus rings are ≥ 3:1 against adjacent colours.
- [ ] Information is never conveyed by colour alone: money uses a sign and words, statuses use text.
- [ ] Touch targets are ≥ 44×44 CSS px, with ≥ 8px spacing between adjacent targets.
- [ ] Inputs are ≥ 16px font (no iOS focus zoom). Labels are visible, not placeholder-only. Errors are linked via `aria-describedby`.
- [ ] Every icon-only control has an `aria-label`. Decorative SVGs have `aria-hidden`.
- [ ] MoneyAmount exposes a spoken label ("you owe 333 rupees 34 paise").
- [ ] Sheets and dialogs trap focus, restore focus on close, close with `Esc`, and use `role="dialog"`/`alertdialog` with labels.
- [ ] Live regions: SplitEditor remainder (polite), Toast (status/alert), OfflineBanner (status), Skeleton regions use `aria-busy`.
- [ ] Full keyboard operation on desktop: logical tab order, visible focus, arrow keys in SegmentedControl and tabs, skip-to-content link.
- [ ] `prefers-reduced-motion` and the in-app Reduce motion setting are both honoured, including JS animations.
- [ ] Text scales to 200% (browser zoom / iOS text size) without loss of content or horizontal scrolling at 320px width.
- [ ] Light and dark themes are both verified, along with Safari standalone and browser modes, and safe-area insets in portrait and landscape.
- [ ] Destructive and financial actions confirm with explicit amounts and names.
- [ ] Plain-language mode removes all humour, and every copy key has a plain variant.
- [ ] Lock-screen and notification previews are privacy-safe by default.
- [ ] Automated: axe-core in Playwright on each main screen (light + dark). Manual: VoiceOver on iPhone for the four quick-add flows and the ProposalCard confirm flow.
