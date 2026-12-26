# Stackforge design guide

This is the working design brief for the interface. `src/ui/styles.css` is the source of truth for tokens and
component styles; if this guide and the CSS disagree, the CSS wins and this file should be updated. Read it before
changing or adding a screen.

## What it should feel like

A dense, readable management sim with the calm of a good developer console — not a marketing website. One screen per
decision area, a HUD with the numbers that matter, compact panels, controlled colour and numbers that line up.
The game is played for decades at a time, so clarity under long data matters more than decoration.

## Type and colour

- **Body:** IBM Plex Sans, 14.5px / 1.5. **Display/headings:** Chakra Petch, 700, tight tracking. **Numbers, labels,
  metadata, keyboard hints:** JetBrains Mono, `font-variant-numeric: tabular-nums`.
- **Palette:** use the semantic CSS variables in `:root` and `:root[data-theme="light"]` — `--bg`, `--bg2`, `--panel`,
  `--panel2`, `--line`, `--line2`, `--ink`, `--mute`, `--dim`, `--acc`, `--cyan`/`--info`, `--good`, `--warn`, `--bad`,
  `--violet` and chart series `--s1`–`--s4`. Don't hard-code a new colour when a token exists.
- **Themes:** dark is the default; every screen must work in dark and light (`:root[data-theme="light"]`). Text meets
  WCAG 2.2 AA contrast (4.5:1) on every surface; bright fills use `--on`/`--acc-ink` text. Never communicate state by
  colour alone — pair it with text, a label or an icon.
- **Dimming:** use the semantic class (`mute`, `dim`, `faded`), not `opacity` on text. Charts follow the validated
  series order `--s1`–`--s4` and need an accessible `label` when the series names aren't enough.

## Layout and components

- **Shell:** “app” grid at desktop: 220px side nav + fluid main column + 340px contextual side column, 60px top HUD.
  Below the breakpoints the shell collapses and navigation moves to the mobile bar; no horizontal page scroll at
  375–390px.
- **Cards and spacing:** `--r: 10px` radius, 1px `--line` border on `--panel`, 16px card padding. Use `.stack`/`.row`
  and the 10–14px gaps. Prefer one well-organised card or table over many nested cards; group dense controls and put
  secondary detail in a modal or expandable row.
- **Buttons and controls:** real `<button>` elements; `.btn` (36px min height), `.btn.sm` (30px), `.primary` for the
  one main action, `.ghost` for secondary, `.danger` only for destructive actions. Every input has an accessible
  label; focus uses `:focus-visible`. Dialogs use the shared backdrop/modal pattern, scroll inside the modal and
  return focus sensibly.
- **Tables and lists:** use compact tables for many comparable records (jobs, applicants, transactions, roles) with a
  clear row action or detail modal. Don't render every candidate as a full card in a long page. Keep totals and
  counts beside the section heading, and let dense lists scroll or collapse instead of pushing the page forever.
- **Copy and labels:** plain, short labels that say what the player gets. Cut taglines, repeated helper text and
  secondary labels when the layout can explain the screen; put longer explanations in a tooltip or expandable detail.
  Keep the restrained, practical tone and avoid generic AI-landing-page filler.

## Unslop rules — do not look AI-made

Stackforge should read as a long-lived operator tool made by people who play and maintain it, not a generated
template. These rules are a gate on every visual/redesign task (adapted from Copybook's Unslop and senior-designer
audit prompts).

### Five-line direction before touching UI

Write this in the issue/PR and get approval before changing visuals:

1. **Product:** one sentence on what it does and who it is for.
2. **Character:** two or three concrete words — never *clean, modern, sleek, minimal* or *premium*.
3. **World:** the setting or material the product naturally belongs to.
4. **Focus:** one or two spots that get rich colour/detail; everything else stays quiet.
5. **Signature:** one small detail only this product would have.

`Stackforge` baseline until a direction is approved: **Product** — a browser management sim for running a software
company from 1996 in any of 321 cities, played over decades. **Character** — dense, dry, procedural, ledger-like,
late-90s/2000s business software. **World** — a pragmatic founder's operating console: ledgers, payroll tables,
memos, leases and market lists beside a live game clock. **Focus** — the current company numbers/clock and the active
decision or workspace; everything else stays quiet. **Signature** — real dated company records and exact tabular
numbers/labels, not generic dashboard cards.

### Audit: AI-slop signs to remove

- purple/blue gradients, gradient text, glows or coloured shadows;
- emoji used as UI icons or labels (country flags are domain data, not decorative icons);
- “New ✨”/exclamation marks, vague AI copy (`seamless`, `supercharge`, `your all-in-one workspace`);
- wide-tracked all-caps labels used as decoration;
- looping/decorative motion, `transition-all`, hover scale-ups;
- border + shadow + background stacked on one element; drifting type scale, spacing rhythm or radii;
- invented metrics, testimonials, logos or fake activity.

### Pass order after approval (one pass at a time, whole page before next)

**Spacing → colour → icons → copy → type → layout → details → visuals → motion.**

- **Spacing:** existing 4/8px rhythm; things of the same kind use the same size/gap.
- **Colour:** existing semantic tokens only; no hue gradients/glows; keep the theme's text levels quiet.
- **Icons:** existing `Icon` line set, consistent size/stroke; no decorative emoji.
- **Copy:** plain, specific to running a software company; no exclamation marks, no “Welcome back!”, no hero
  taglines; cut explanatory filler that tells the player about the system instead of helping them act.
- **Type:** use defined token sizes/weights only; no ad-hoc new weights or sizes.
- **Motion:** intentional only (brief fades/ring); respect `prefers-reduced-motion`; remove endless loops and hover
  scale-ups.
- **Check:** swap another company name/product into the screen. If it still makes sense as a generic SaaS page, push
  its World and Signature further.

## Visual review workflow

Before calling a UI change done:

1. Check **1440×900** and **375×844 / 390×844**, in **night and day** themes, in **English and Spanish**. Check a
   fresh company, a mid-game company and a long/high-density game where relevant.
2. Exercise empty, loading, error, warning and large-list states; check keyboard focus, dialog scroll and axe results.
3. Run `npm run e2e` (all screens/tabs, both themes, Spanish and a11y). For visual review, generate the saved states
   and screenshots with:
   ```sh
   DUMP=e2e/states.js STRICT=1 npx vite-node scripts/monkey.ts 1,2 3
   npm run build
   node e2e/shots.mjs
   ```
   Screenshots go to `shots/` (untracked) at 1440×900 in Spanish/dark and English/light; inspect the changed screens
   on desktop and with a mobile viewport before finishing.
4. **Look at the rendered screen**, not just the diff: fix clipping, awkward wrapping, misaligned rows, unreadable
   contrast, excessive whitespace/card walls and broken focus states.

## UI research rule

When a new pattern is unfamiliar, don't answer from memory. Check **4–6 real references** (including one outside the
tycoon genre and an accessibility pattern), label each finding as **measured / read in source / documented / seen in
a screenshot**, and return **one recommendation** with the evidence and trade-off. For this codebase, prefer the
existing pattern, table, modal and tokens over adopting a new design system or third-party UI framework.

## Prompting and AI design work

Use this five-part contract for design prompts and briefs: **role**, **context** (the brief, `docs/DESIGN.md`, real
tokens and screenshots), **task** (one job per prompt), **constraints** (stack, WCAG 2.2 AA, files to touch, what to
avoid), and **output format**. Context beats adjectives: paste the actual tokens and current screen instead of asking
for "modern, clean" design.

- Ask up to five blocking questions first, or state assumptions; end with the **three biggest assumptions or risks**.
- Ask for options or a plan before code when the direction is open; build one section at a time. Three visual
  directions must differ in **layout and hierarchy**, not only colour.
- For a component: use only existing tokens, include default/hover/focus-visible/disabled/empty/loading/error states,
  semantic HTML, accessible names and a heading level that fits where the component is placed.
- Never put passwords, keys, personal data or private player saves in prompts. Do not invent testimonials, numbers,
  reviews or logos; check licences for any font, icon or image.

### Design/UX audit format

Review screenshots (not just code) and report at most the highest-impact issues. For each: **screen/location**, what a
first-time player experiences, the **Nielsen heuristic or WCAG 2.2 criterion** it breaks, **impact** (high/medium/low)
and a concrete fix (with replacement copy when relevant). State the three biggest assumptions/risks and mark
anything you could not verify as unverified. Do not comment on controls or content that are not visible/checked.

For accessibility and responsiveness, review the code alongside the screenshot: semantic elements, accessible names,
label/input association, heading hierarchy, focus order/visibility, keyboard operation, contrast using actual token
values, motion/reduced-motion, touch target size and container/breakpoint behaviour. Say "no issue found" for checks
that pass rather than padding the list.

For copy, rewrite labels, hints, buttons and errors to state what happened and what happens next in plain, kind words
(no blame or jargon; keep the player's language and all locale files in sync).
