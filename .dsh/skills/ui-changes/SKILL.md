---
name: ui-changes
description: Apply the Stellar Dominion mobile UI rules when changing a screen, card, label, info disclosure, bottom sheet, or panel.
whenToUse: Use for any player-facing UI or copy change, especially when a feature adds explanation, a long label, a new section, a decision, or more content than the current surface can hold.
---

# UI changes

**If it needs a definition, it is an `i`. If it needs a whole section, it is a panel.**

- No paragraphs on the face.
- No long labels.
- Yes, an info button.
- New content opens a panel; it does not extend the current scroll.

## 1. Keep the face short

- One job per card, sheet or screen.
- Show one value plus one short label. No fine print, tutorial copy or "why" on the face.
- Labels are 1–3 words (or a compact `A · B` phrase), uppercase mono, like `PWR COVERAGE`, `2T LEFT`, `NO PROD`.
- Buttons and pills start with the verb or value: `MOVE`, `PATROL`, `SIGN TRADE`, `BUY 1 · 100 ⛏`.
- Buttons and pills are fragments. A toast can be one short sentence. If it needs a comma, "and", or a second sentence, it is detail.
- Use the units and symbols the app already uses: `+3 ⛏`, `−1 STAB`, `2T LEFT`, `PWR`.
- Empty states: one line and one action.
- A label that wraps at 320px is too long. If copy runs past two lines at that width, it is not a label.

## 2. Put detail behind the `i`

The shared pattern is a circled `i` that expands a small panel:

- `infoDisclosureHTML(title, body)` in `js/ui/planet-screen.js` for planet and sheet cards.
- `empireInfoHTML(title, body)` in `js/ui/empire-view.js` for the chancellery.
- `sheetSectionHeadingHTML(title, infoTitle, infoBody, extra)` in `js/ui/sheet-content.js` for a sheet section head.

Use it for:

- a definition, formula, edge case or exception;
- one or two sentences of "why";
- a number that needs context.

Keep it short:

- `title`: one short phrase, 1–3 words where possible.
- `body`: 1–2 short sentences. Formulas and exceptions are fine; a tutorial is not.
- Place it beside the heading or stat, not in the middle of the body. One `i` per section or stat, not one per row.
- Never use `INFO` or `MORE DETAILS` as a text button. The `i` is the control.
- Escape dynamic values with the local helper (`escapeEmpireHTML`, etc.); only pass trusted markup into the title or body.

The implementation already handles the hard parts. `details.info-disclosure` with `summary.info-btn` is keyboard accessible, only one stays open, a click outside closes it, Escape closes it, and `placeInfoPanel()` flips it upward near the bottom of the viewport. Do not add another tooltip or popover.

If the copy needs a list, table, stepper, choice or confirmation, it does not belong in an `i`. Use a panel.

## 3. Open a panel; do not grow the scroll

This is the default for substantial content:

- **Bottom sheet** — call `showSheet({ kind, kicker, title, body })` in `js/ui/sheets.js`; build the body with the screen's existing builder (`js/ui/sheet-content.js`, `js/ui/battle-view.js`, ...).
- **Full-screen in-tab panel** — follow the dossier pattern in `js/ui/empire-view.js`: store the panel in `state.ui`, repaint the tab, and return to the previous tab on close (`openEmpireDossier`, `closeEmpireDossier`, `openEmpireTelemetry`).
- **Picker** — a second sheet is fine when it carries an explicit Back to the parent, as the population build picker does.

Do not:

- append a new section below an existing card and expect the player to scroll;
- turn a card into a long accordion;
- add a "read more" link that expands a paragraph in place;
- hide a single paragraph behind a new subtab.

If the answer is "scroll down", it is a panel.

Keep the panel header short:

- `kicker` is context: `COLONY POPULATION · SOLARA`, `RIVAL POWER · RING 1`.
- `title` is 1–3 words: `Population`, `Production buildings`, `Patrol coverage`.
- The body is scannable: rows, chips, numbers, one action per row.

Reuse the existing machinery: `showSheet`, `closeSheet`, `refreshOpenSheet`, the backdrop, Escape handling and focus/scroll restoration. Do not create a second overlay stack. If a sheet must be replaced, close it first, as `openEmpireChartPreview()` does.

## 4. Fit the phone

The app is mobile-first and capped at **440px**:

- Test at **390 × 844** and **320 × 640**.
- No horizontal overflow, no clipped labels, no one-character-per-line wrapping.
- Reuse the shared components before adding CSS: `kicker`, `pill`, `section-head`, `sheet-*`, `info-*`.
- Do not shrink a tap target. The info button stays at the shared 20px style.
- For a long proper noun, shorten the label; if truncation is unavoidable, ellipsis plus a full `title`/`aria-label`.
- Hover is not the primary path. Every action must work on touch.

## 5. Copy examples

Good:

- `PWR COVERAGE` + `i`
- `2T LEFT`
- `TAKEN T9`
- `THEY ACCEPT`
- `OPEN DEBUG SETTINGS`

Bad:

- "This colony is currently under siege and will fall in two turns."
- "Click the button below to see more information."
- `INFO` or `MORE DETAILS` as a button.
- A paragraph on a card.

## Decision tree

1. One fact, formula or exception? → `i`.
2. A choice, list, stepper or confirmation? → sheet/panel.
3. A whole new view? → full-screen panel or dossier, with Back.
4. A paragraph on the face? → move it.

## Workflow

1. Open the screen and the closest existing pattern.
2. Write the face first: value, short label, action.
3. Put everything else behind an `i` or in a panel.
4. Wire it with the existing helper and delegated handlers; keep Escape/Back working.
5. Check both widths; open every `i` near the top and near the bottom; close with Escape and a click outside (a panel: its backdrop).
6. Update the harness strings that pin the old labels, then run the screen harness and the full suite.
7. Update `README.md` only when the change is a user-facing feature; keep the entry short.

## Definition of done

- [ ] The face has no paragraph.
- [ ] Every label fits at 320px.
- [ ] Detail lives in an `i` or a panel, not inline fine print.
- [ ] The `i` uses the shared helper and has an `aria-label` and `title`.
- [ ] New content opens a panel or subtab, not a longer scroll.
- [ ] For a panel, Escape, backdrop and Back work; focus and scroll are restored.
- [ ] 390 × 844 and 320 × 640: no overflow, no console errors.
- [ ] Harness updated; all tests pass.

## Where to change

- `js/ui/planet-screen.js` — `infoDisclosureHTML`, planet cards and section heads.
- `js/ui/empire-view.js` — `empireInfoHTML`, the dossier and the trade desk.
- `js/ui/sheets.js` — `showSheet`, `closeSheet`, `refreshOpenSheet`, openers.
- `js/ui/sheet-content.js` — sheet bodies and `sheetSectionHeadingHTML`.
- `js/main.js` — info disclosure and Escape handling, delegated actions.
- `css/sheets.css` — `.info-btn`, `.info-panel`, sheet layout.
- `css/base.css` — the 440px app frame and shared tokens.
- `tests/*-harness.js` — the markup strings and panel state.
