---
name: create-scenario
description: Create, regenerate, or extend a committed Stellar Dominion MVP scenario fixture for the home-page SCENARIOS drawer.
whenToUse: Use when the user asks for a new curated scenario save, invokes create-scenario, or wants an existing fixture regenerated, renamed, or removed.
---

# Create a scenario

A scenario is a **curated, committed save** that drops the player at a chosen moment, opens the relevant colony, and demonstrates one mechanic in as few End Turns as possible. It is player-facing content, not a test-only branch: the player loads it from the debug **SCENARIOS** drawer on the home page.

All paths below are relative to the app root, the directory containing `index.html` (normally `MVP V3.0/`). The shell commands assume you start in the directory that contains that app root.

## Non-negotiable rules

1. **Evocative name.** The name must promise the moment, not describe the fixture. Preserve the user's exact wording when they give one, including grammar. Good: `Siege an enemy colony`, `A colony is sieged`, `Relieve the blockade`. Bad: `Test siege 2`, `Scenario - combat`, `Debug fixture`.
2. **Minimum fixture.** Include only the state the mechanic reads, the focus colony, the hulls or resources on its hex, and at most one prior dispatch. Do not ship a whole campaign to test one screen.
3. **One mechanic.** Freeze the other powers, park the encounter deck, and keep unrelated colonies and fleets out of the contested hex. A scenario should show one thing happening, not whatever the AI rolls.
4. **Committed source.** Scenario files are deliverable content. Keep them in git so the library can grow. Do not add `scenarios/` to `.gitignore`.
5. **Generated, never hand-edited.** `tests/generate-scenarios.js` writes the save wrapper and manifest. If a value is wrong, fix the builder and regenerate.
6. **Real focus.** `focus` must name a system that exists in the generated save. It is the screen the player lands on after **LOAD**.
7. **Observable turns.** Every fixture must prove its mechanic through the normal turn pipeline. Default to an opening setup screen plus the smallest number of End Turns that reaches the payoff; for siege capture or capital loss, that is two.
8. **No save-schema change.** A scenario is an ordinary save with extra top-level `scenario` metadata. Do not bump the save version or add a parallel state shape for a fixture.
9. **Feature first.** If the mechanic under test does not exist or cannot be observed, implement and test the feature first. A scenario is a fixture, not a substitute for missing gameplay.

## 1. Fix the spec before writing

Write this down; the builder and manifest both use it.

| Field | Rule |
|---|---|
| `id` | Stable kebab-case; becomes `<id>.js`. Must match `/^[a-z0-9][a-z0-9-]*$/`; no path separators. |
| `name` | 2–5 words, sentence case, at most ~30 characters. User-visible. |
| `tag` | One uppercase word, at most ~8 characters, e.g. `ASSAULT`, `DEFENCE`. |
| `emoji` | One thematic emoji. |
| `turn` | The start turn. Usually 7. Must match `state.turn`; the manifest copies it. |
| `focus` | A system id that exists in the save, ideally the colony the scenario is about. |
| `summary` | One line, at most ~60 characters, naming the world and the countdown. Derive it from live state, never hardcode it. |
| `timeline` | What End Turn 1 and End Turn 2 prove. If you cannot state both, the fixture is not ready. |

For sieges the established summary shape is:

```text
Deneb is at 57%. 2 turns from falling.
```

Read the existing fixtures and infrastructure first:

- `tests/generate-scenarios.js` — builders and writer.
- `scenarios/index.js` — generated manifest; the menu's only source.
- `js/core/scenarios.js` — manifest validation and `readScenarioSnapshot()`.
- `js/game/scenario-actions.js` — script loader and focus hand-off.
- `tests/scenario-harness.js` — the checks a fixture must pass.

## 2. Build the fixture

Add a builder **inside the `vm.runInContext` template string** in `tests/generate-scenarios.js`. The code runs inside the game VM, so `createInitialState`, `getSystem`, `getSector`, `hexKey`, `createShip`, `pushMilitaryLog` and the other classic-script globals are available only there.

```js
function buildMyScenario() {
  prepareBase();

  const focus = getSystem("..."); // or state.systems.find(...)
  if (!focus) throw new Error("My scenario has no focus.");

  // Only the changes this mechanic needs.
  // ...

  const info = getColonySiegeInfo(focus);
  const summary = focus.name + " is at " + info.percent + "%. " +
    info.turnsLeft + " turns from falling.";

  return finish(
    "my-scenario-id",
    "My evocative name",
    "TAG",
    "🧪",
    summary,
    focus.id
  );
}
```

Then export it from the returned object at the bottom of that same template string:

```js
return { buildAssault: buildAssault, buildDefence: buildDefence, buildMyScenario: buildMyScenario };
```

And register it in draw order:

```js
metas.push(writeScenario(builders.buildMyScenario()));
```

Order in `metas` is order in the drawer. Keep related scenarios together.

### Start from `prepareBase()`

`prepareBase()` already gives you:

- `state = createInitialState("militarist")` on turn 7, phase `actions`, no current event;
- an empty military log;
- every empire frozen (`active = false`), met, patrolling, with no campaign;
- the encounter deck parked at `events.nextTurn = 12`;
- `stability = 100`.

Do not duplicate those lines in a builder. If the scenario runs past turn 11, move `events.nextTurn` beyond the last tested turn.

### The minimum siege fixture

The existing siege builders are the reference:

- `buildAssault()` — player hulls on a rival capital, `siege.by = "player"`, progress just below the capture threshold.
- `buildDefence()` — rival hulls on the player's capital, `siege.by = empire.id`, progress just below the fall threshold.

For either, the core is:

```js
const sector = getSector(focus.sectorId);
const key = hexKey(focus.row, focus.col);

// Remove anything that would turn the first End Turn into a battle:
clearAt(sector, key);
removeStrongholds(sector, focus.owner); // for an assault on a rival world

// Place exactly the hulls the card should count:
sector.fleets[key] = [
  corvette("scenario-my-id-1", "Assault Corvette", "player"),
  corvette("scenario-my-id-2", "Assault Corvette", "player")
];
sector.explored[key] = true;
sector.visited = true;

focus.siege = {
  by: "player",                 // or the rival empire id for a defence
  sinceTurn: state.turn - 1,
  progress: 4,                  // must be below getColonySiegeInfo(focus).needed
  lastTickTurn: state.turn,     // makes the next End Turn tick
  attritionDone: false
};
focus.raidIntercepted = false;

state.ui.activeSector = focus.sectorId;
```

For a defence, use `sector.rivalFleets[key]` with the rival empire's hulls instead of `sector.fleets`, and do not remove the player's stronghold.

Rules that matter:

- **`lastTickTurn` must equal `state.turn`** or the next End Turn does nothing.
- **`progress` must be below `needed`** or the siege resolves before the player sees it. Read `needed` from `getColonySiegeInfo(target)`; it depends on ring and capital status. Never hardcode 6 or 7.
- **`clearAt` removes both `fleets` and `rivalFleets`** for that hex. A leftover defending hull makes the first End Turn a battle.
- **`removeStrongholds`** removes the defender's stronghold; a stronghold can lift the siege and hide the mechanic.
- **Fund the side the tick moves.** Set the rival `empire.minerals` for an assault, or the sector's mineral stock for a defence, or the first dispatch will report 0.
- **One prior dispatch.** Use `pushMilitaryLog({ tone: "victory", empireId: ..., text: "..." })` (use `raid` for a defence) so the log explains why the siege is already in progress. Keep it to one line.
- **Set `state.ui.activeSector`** to the focus sector. The loader opens the colony, but the save should already point at the right sector.
- **Do not preset capture fields.** `capturedPopulation`, `capturedTurn` and `capitalLost` are stamped by the resolver when the siege ends.

### Pick progress so the arc works

For a two-End-Turn siege, pick a starting progress that leaves one turn after the first tick:

1. Build the candidate fixture.
2. Read `getColonySiegeInfo(focus)`.
3. Confirm `turnsLeft` is 2 (or 1 if a single tick is the whole point).
4. Run the resolver twice in the harness and confirm the first tick leaves 1T and the second reaches capture or fall.

The existing values are examples, not constants: `4/7` for a ring-1 rival capital and `2/6` for the player's capital. Different rings, capitals, or rules change the threshold.

### Non-siege scenarios

Use the same shape: find the state the mechanic reads, set only those fields, add one dispatch, derive the summary from the live state, and call `finish()`. Do not copy siege fields into an unrelated mechanic.

## 3. Generate

```bash
cd "MVP V3.0"
node tests/generate-scenarios.js
```

The generator writes:

- `scenarios/<id>.js` — the save wrapped in a classic-script IIFE that publishes it on `window.SCENARIO_SAVES`. This is why the drawer works from `file://`; a `fetch()` of JSON would be blocked.
- `scenarios/index.js` — manifest with `format`, `version`, `updated`, and one row per scenario.

It also validates every snapshot with `readSaveSnapshot()` and checks that the focus system exists. If it throws, fix the builder; do not patch the generated output.

Expected output ends with the new row's name, tag, size and summary. Then run:

```bash
node --check tests/generate-scenarios.js
node --check tests/scenario-harness.js
for f in scenarios/*.js; do node --check "$f"; done
```

Regeneration rewrites the timestamps in every fixture and the manifest. That churn is expected; do not hand-edit it away.

## 4. Extend the harness

`tests/scenario-harness.js` carries explicit expectations for every shipped fixture. Adding a scenario requires all of these:

1. Add `scenarios/<id>.js` to the scenario-script list in `createContext()`.
2. Update the hardcoded `entries.length` in `testManifest()` and add name, id, file, focus and turn assertions. Prefer `entryFor(id)` for new checks instead of raw indices.
3. Add `<id>` to the loop in `testFiles()`.
4. Add a load test and a tick test, and call both from `main()`.

Each new fixture should assert at least:

- the manifest row is present and matches the save;
- `readScenarioSnapshot(id, raw)` accepts it;
- the focus system exists and is the promised colony;
- every empire is `active === false`, the deck is parked, and stability is 100;
- the first screen/card shows the expected name, percentage, timer and attacker;
- End Turn 1 changes the state and the card;
- End Turn 2 produces the payoff (capture, fall, relief, etc.);
- the player-visible dispatch names the event.

Run:

```bash
node tests/scenario-harness.js
for f in tests/*-harness.js; do node "$f" || break; done
```

There is no test runner. The loop is the full suite; all harnesses must pass (currently 25). If the new checks change the totals, update the counts in `README.md` (the scenario section and the top-level verification paragraph).

## 5. Verify in the browser

Serve the app root, or open `index.html` directly:

```bash
cd "MVP V3.0"
python3 -m http.server 8000
```

At **390 × 844** and **320 × 640**:

- open **SCENARIOS** and confirm the new card's name, `TAG · T<N>` and summary;
- click **LOAD** and confirm the focus colony opens;
- press End Turn exactly through the scenario's timeline;
- confirm the card updates, the payoff appears, and the run is not interrupted by an event;
- confirm no console errors and no horizontal overflow;
- repeat at least once from a `file://` URL, because direct opening is a supported path.

If the browser serves an old file, the manifest's `updated` value is the cache-buster; hard-refresh rather than editing the generated file.

## 6. Finish the change

Update `README.md`:

- the scenario feature paragraph and the `## Scenarios` section;
- the new fixture's name, focus, starting state and two-turn payoff;
- the scenario harness check count and the total check count.

Keep these files together in the change set:

- `scenarios/<id>.js`
- `scenarios/index.js`
- `tests/generate-scenarios.js`
- `tests/scenario-harness.js`
- `README.md`

Commit only when the user asks or the surrounding workflow commits. A fixture left as scratch is not part of the library yet.

### Renaming or removing

- **Rename**: change `id` and `name` in the builder and every harness reference; regenerate. The old `scenarios/<old-id>.js` is not deleted by the generator, so remove it explicitly.
- **Remove**: remove the builder and its `metas.push`, regenerate the manifest, delete the stale `scenarios/<id>.js`, and remove the harness tests and README mention.
- **Reorder**: reorder `metas.push` calls; the drawer follows the manifest order.

## Definition of done

- [ ] `id` is stable, kebab-case and unique; `file` is `<id>.js`.
- [ ] `name` is evocative and preserves the user's wording.
- [ ] The fixture contains only the state the mechanic needs.
- [ ] Other empires are frozen; the deck is parked; stability is 100.
- [ ] The focus system exists and is the colony the player lands on.
- [ ] The summary is derived from live state, not hardcoded.
- [ ] The opening screen shows the setup; the first End Turn advances it; the second shows the payoff (or the minimum number the mechanic needs).
- [ ] `node tests/generate-scenarios.js` succeeds and prints the row.
- [ ] `node tests/scenario-harness.js` passes, including the new fixture.
- [ ] The full 25-harness loop passes and `node --check` is clean.
- [ ] Browser checks pass at 390 × 844 and 320 × 640, plus `file://`.
- [ ] README counts and the `## Scenarios` section are current.
- [ ] The fixture is tracked, not ignored.

## Common failures

| Symptom | Likely cause |
|---|---|
| Card missing from the drawer | Builder not pushed into `metas`, or manifest not regenerated. |
| `LOAD` does nothing / 404 | `file` is not `<id>.js`, or `id` fails the kebab-case regex. |
| Opens the wrong colony | `focus` does not match `scenario.focusSystemId`, or a stale `index.js`. |
| First End Turn is a battle | A defending hull or stronghold was left on the hex; use `clearAt` and `removeStrongholds`. |
| First End Turn resolves the siege | `progress` is at or above `getColonySiegeInfo(focus).needed`. |
| First End Turn does nothing | `lastTickTurn` is not the current turn, or `siege.by` is wrong. |
| An event interrupts the test | `events.nextTurn` is too near, or stability was not left at 100. |
| Summary is stale | It was hardcoded instead of read from `getColonySiegeInfo()`. |
| Harness counts or loops still expect the old fixture set | `entries.length`, `testFiles()` and `createContext()` were not updated. |
| `file://` load fails | The wrapper was changed to `fetch()` or JSON; keep the classic-script wrapper. |
