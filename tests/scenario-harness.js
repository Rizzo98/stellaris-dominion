#!/usr/bin/env node
/* ============================================================
   SCENARIO HARNESS — the committed home-page fixtures
   The app has no build step, so this harness loads the same classic scripts
   in a Node VM. It validates the manifest, the generated save files, both
   siege cards, the turn-by-turn ticks and the loader's focus hand-off.

       node tests/scenario-harness.js
   ============================================================ */

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const root = path.resolve(__dirname, "..");
const files = [
  "js/data/config.js",
  "js/data/ethics.js",
  "js/data/buildings.js",
  "js/data/edicts.js",
  "js/data/structures.js",
  "js/data/ships.js",
  "js/data/empires.js",
  "js/data/techs.js",
  "js/data/events.js",
  "js/data/anomalies.js",
  "js/data/resources.js",
  "js/data/systems.js",
  "js/data/standard-rules.js",
  "js/core/rng.js",
  "js/core/galaxy.js",
  "js/core/state.js",
  "js/core/run-rules.js",
  "js/core/helpers.js",
  "js/core/colony.js",
  "js/core/colony-economy.js",
  "js/core/colony-edicts.js",
  "js/core/hex-grid.js",
  "js/core/empires.js",
  "js/core/combat.js",
  "js/core/rival-ai.js",
  "js/core/effects.js",
  "js/core/survey.js",
  "js/core/event-engine.js",
  "js/core/trade.js",
  "js/core/economy.js",
  "js/core/save.js",
  "js/core/scenarios.js",
  "js/ui/planet-screen.js",
  "js/ui/start-screen.js",
  "js/game/scenario-actions.js"
];

let checks = 0;
function ok(condition, message) {
  assert.ok(condition, message);
  checks += 1;
}
function eq(actual, expected, message) {
  assert.strictEqual(actual, expected, message + " (got " + JSON.stringify(actual) + ", want " + JSON.stringify(expected) + ")");
  checks += 1;
}
function includes(haystack, needle, message) {
  assert.ok(String(haystack).indexOf(needle) !== -1, message + " (missing \"" + needle + "\")");
  checks += 1;
}
function excludes(haystack, needle, message) {
  assert.ok(String(haystack).indexOf(needle) === -1, message + " (unexpected \"" + needle + "\")");
  checks += 1;
}

function createContext() {
  const context = {
    console: console,
    Math: Math,
    Date: Date,
    JSON: JSON,
    Set: Set,
    Map: Map,
    Object: Object,
    Array: Array,
    Number: Number,
    String: String,
    Boolean: Boolean,
    isFinite: isFinite,
    parseInt: parseInt,
    parseFloat: parseFloat,
    performance: { now: function () { return 0; } },
    requestAnimationFrame: function () { return 0; },
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    document: {
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      getElementById: function () { return null; },
      addEventListener: function () {}
    },
    window: {},
    els: {},
    toast: function () {},
    renderAll: function () {},
    renderMap: function () {},
    renderNav: function () {},
    setResourceTexts: function () {},
    hideToast: function () {},
    closeSheet: function () {},
    showEventLayer: function () {},
    hideEventLayer: function () {}
  };
  vm.createContext(context);
  files.forEach(function (file) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  });
  ["scenarios/index.js", "scenarios/siege-enemy-colony.js", "scenarios/colony-under-siege.js"].forEach(function (file) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  });
  return context;
}

const context = createContext();
function run(code) {
  return vm.runInContext(code, context);
}

function saveFor(id) {
  return run("window.SCENARIO_SAVES[" + JSON.stringify(id) + "]");
}
function entryFor(id) {
  return run("getScenarioEntry(" + JSON.stringify(id) + ")");
}
function loadScenarioState(id) {
  run("state = restoreSaveSnapshot(window.SCENARIO_SAVES[" + JSON.stringify(id) + "])");
  return run("state");
}
function systemAt(id) {
  return run("getSystem(" + JSON.stringify(id) + ")");
}

/* ---------- manifest and home menu ---------- */

function testManifest() {
  const entries = run("getScenarioEntries()");
  eq(entries.length, 2, "the manifest publishes two scenarios");
  eq(entries[0].name, "Siege an enemy colony", "the assault scenario keeps its requested name");
  eq(entries[1].name, "A colony is sieged", "the defence scenario keeps its requested name");
  eq(entries[0].id, "siege-enemy-colony", "the assault file id is stable");
  eq(entries[1].id, "colony-under-siege", "the defence file id is stable");
  eq(entries[0].tag, "ASSAULT", "the assault row is tagged");
  eq(entries[1].tag, "DEFENCE", "the defence row is tagged");
  eq(entries[0].turn, 7, "the assault row names the turn");
  eq(entries[1].turn, 7, "the defence row names the turn");
  ok(entries[0].summary.indexOf("Deneb") !== -1, "the assault summary names the world");
  ok(entries[1].summary.indexOf("Solara") !== -1, "the defence summary names the world");
  ok(entries[0].summary.indexOf("2 turns") !== -1, "the assault summary counts down");
  ok(entries[1].summary.indexOf("2 turns") !== -1, "the defence summary counts down");
  eq(entries[0].file, "siege-enemy-colony.js", "the assault file is a sibling script");
  eq(entries[1].file, "colony-under-siege.js", "the defence file is a sibling script");
  ok(run("getScenarioIndexVersion()").length > 0, "the index has a cache-busting version");
  eq(run("getScenarioEntry(\"missing\")"), null, "an unknown scenario resolves to null");
}

function testMenuMarkup() {
  const entries = run("getScenarioEntries()");
  const plain = run("scenarioListHTML")(entries, null);
  includes(plain, 'data-scenario="siege-enemy-colony"', "the assault card is a load button");
  includes(plain, 'data-scenario="colony-under-siege"', "the defence card is a load button");
  includes(plain, "Siege an enemy colony", "the assault name is in the menu");
  includes(plain, "A colony is sieged", "the defence name is in the menu");
  includes(plain, "ASSAULT · T7", "the assault card carries its tag and turn");
  includes(plain, "DEFENCE · T7", "the defence card carries its tag and turn");
  includes(plain, "LOAD", "a card says how it opens");
  includes(plain, 'aria-label="Load scenario: Siege an enemy colony"', "a card is keyboard-labelled");
  const loading = run("scenarioCardHTML")(entries[0], entries[0].id);
  includes(loading, "disabled", "a loading card cannot be clicked twice");
  includes(loading, "…", "a loading card shows progress");
  const empty = run("scenarioListHTML")([], null);
  includes(empty, "NO SCENARIO FILES FOUND", "an empty index explains itself");
  includes(empty, "generate-scenarios.js", "the empty state names the generator");
  const escaped = run("scenarioCardHTML")(
    { id: "x", name: "<script>", tag: "T", emoji: "🧪", turn: null, summary: "a & b" },
    null
  );
  includes(escaped, "&lt;script&gt;", "a scenario name is escaped");
  includes(escaped, "a &amp; b", "a scenario summary is escaped");
}

/* ---------- the generated files ---------- */

function testFiles() {
  ["siege-enemy-colony", "colony-under-siege"].forEach(function (id) {
    const raw = saveFor(id);
    ok(raw, id + " registers a save");
    const save = run("readScenarioSnapshot")(id, raw);
    eq(save.format, "stellar-dominion-save", id + " is a normal save");
    eq(save.version, 8, id + " uses the current save version");
    eq(save.state.phase, "actions", id + " starts on a playable turn");
    eq(save.state.turn, 7, id + " starts on turn 7");
    eq(save.scenario.id, id, id + " carries its own metadata");
    eq(save.scenario.turn, 7, id + " metadata names the turn");
    ok(!!save.rules && !!save.rules.config, id + " carries its rulebook");
    const focus = save.scenario.focusSystemId;
    ok(save.state.systems.some(function (system) { return system.id === focus; }),
      id + " names a system that is in the save");
    eq(save.state.empires.every(function (empire) { return empire.active === false; }), true,
      id + " freezes the other powers");
    eq(save.state.empires.every(function (empire) { return empire.met === true; }), true,
      id + " puts the involved power on the map");
    eq(save.state.events.nextTurn, 12, id + " parks the encounter deck");
    eq(save.state.stability, 100, id + " parks civil unrest");
  });
  const assault = saveFor("siege-enemy-colony");
  eq(assault.scenario.focusSystemId, "sec-r1-3-s1", "the assault focuses Deneb");
  eq(assault.state.systems.find(function (system) { return system.id === "sec-r1-3-s1"; }).owner,
    "emp-1", "Deneb belongs to Rigel");
  const defence = saveFor("colony-under-siege");
  eq(defence.scenario.focusSystemId, "sec-core-home", "the defence focuses Solara");
  eq(defence.state.systems.find(function (system) { return system.id === "sec-core-home"; }).siege.by,
    "emp-1", "Rigel is pressing Solara");
}

/* ---------- the player's assault card ---------- */

function testAssaultLoad() {
  loadScenarioState("siege-enemy-colony");
  const target = systemAt("sec-r1-3-s1");
  eq(getOwner(target), "emp-1", "the world opens as a rival colony");
  eq(target.siege.by, "player", "the player is the besieger");
  eq(target.siege.progress, 4, "the assault opens at 4 progress");
  eq(target.siege.lastTickTurn, 7, "the next end-turn is the next tick");
  const info = run("getColonySiegeInfo")(target);
  eq(info.ownerId, "emp-1", "the card sees the rival owner");
  eq(info.active, true, "the assault is live");
  eq(info.needed, 7, "a ring-1 capital needs 7 progress");
  eq(info.percent, 57, "the card reads 57 percent");
  eq(info.turnsLeft, 2, "two turns are left");
  eq(info.hulls, 2, "two hulls press the world");
  eq(info.loot.minerals, 3, "the card promises three minerals");
  eq(info.loot.stability, 0, "a rival world has no stability to take");
  eq(info.capture.enabled, true, "the world can be taken");
  eq(info.capture.population, 2, "capture keeps two people");
  eq(info.capture.capital, true, "the world is a rival capital");
  const card = run("siegeSectionHTML")(target);
  includes(card, "ASSAULT", "the card is an assault");
  includes(card, "Deneb", "the card names the world");
  includes(card, "RIVAL CAPITAL · RING 1", "the card names the owner kind and ring");
  includes(card, "57%", "the card shows the percentage");
  includes(card, "2T LEFT", "the card shows the timer");
  includes(card, "YOU TAKE / TURN", "the card labels the gain");
  includes(card, "+3 ⛏", "the card shows the minerals gained");
  includes(card, "ON CAPTURE", "the card labels the capture result");
  includes(card, "+2 POP · NO PROD", "the card shows the captured population");
  includes(card, "YOUR FLEET · 2 HULLS", "the card names the attacker");
  includes(card, "RIVAL COVERAGE LIFTS", "the card names the counter");
  eq(run("capturedNoteHTML")(target), "", "a live siege has no capture receipt");
}

function testAssaultTicks() {
  loadScenarioState("siege-enemy-colony");
  const target = systemAt("sec-r1-3-s1");
  const reserveBefore = run("getEmpire(\"emp-1\").minerals");
  const sectorBefore = run("getSectorStock(" + JSON.stringify(target.sectorId) + ", \"minerals\")");
  run("state.turn = 8; resolveColonyAssaults();");
  eq(target.siege.progress, 6, "the first end-turn reaches 6/7");
  eq(run("getEmpire(\"emp-1\").minerals"), reserveBefore - 3, "the tick takes three from the rival reserve");
  eq(run("getSectorStock(" + JSON.stringify(target.sectorId) + ", \"minerals\")"), sectorBefore + 3,
    "the tick pays three into the local sector");
  includes(run("state.military.log[state.military.log.length - 1].text"),
    "Your fleet presses Deneb · 6/7 · +3 ⛏", "the dispatch names the tick");
  const card = run("siegeSectionHTML")(target);
  includes(card, "86%", "the card follows the progress");
  includes(card, "1T LEFT", "the card follows the timer");

  run("state.turn = 9; resolveColonyAssaults();");
  eq(target.owner, undefined, "the rival flag is gone");
  eq(target.colonized, true, "the world is a player colony");
  eq(target.capturedTurn, 9, "the capture turn is stamped");
  eq(target.capturedPopulation, 2, "the kept population is stamped");
  eq(run("getColonyPopulation")(target), 2, "the colony keeps two people");
  eq(run("getColonyOwnerId")(target), "player", "the player owns the world");
  eq(run("capturedNoteHTML")(target).indexOf("TAKEN T9") !== -1, true, "the receipt names the turn");
  includes(run("capturedNoteHTML")(target), "KEPT 2 POP · NO PROD", "the receipt names the spoils");
  eq(run("siegeSectionHTML")(target), "", "the siege card clears after capture");
  includes(run("state.military.log[state.military.log.length - 1].text"),
    "Deneb taken from Rigel Directorate · +2 pop", "the capture dispatch names the spoils");
}

/* ---------- the player's defence card ---------- */

function testDefenceLoad() {
  loadScenarioState("colony-under-siege");
  const home = systemAt("sec-core-home");
  eq(run("getColonyOwnerId")(home), "player", "Solara opens as the player's capital");
  eq(home.siege.by, "emp-1", "Rigel is the besieger");
  eq(home.siege.progress, 2, "the siege opens at 2 progress");
  eq(run("state.stability"), 100, "the fixture starts at full stability");
  eq(run("isEventDue(8)"), false, "the first end-turn draws no encounter card");
  eq(run("isEventDue(9)"), false, "the second end-turn draws no encounter card");
  eq(run("getSectorStock(\"sec-core\", \"minerals\")"), 12, "the prior loot is out of the ledger");
  const info = run("getColonySiegeInfo")(home);
  eq(info.ownerId, "player", "the card sees the player owner");
  eq(info.needed, 6, "the capital needs 6 progress");
  eq(info.percent, 33, "the card reads 33 percent");
  eq(info.turnsLeft, 2, "two turns are left");
  eq(info.hulls, 2, "two raiders press the world");
  eq(info.loot.minerals, 3, "the card promises three minerals lost");
  eq(info.loot.stability, 1, "the card promises one stability lost");
  eq(info.attrition.percent, 50, "the attrition mark is 50 percent");
  eq(info.attrition.buildings, 1, "the next attrition burns a building");
  eq(info.attrition.building, "Mine", "the preview names the building it burns");
  eq(info.attrition.buildingIndex, 1, "the doomed building is the last completed slot");
  eq(info.attrition.people, 1, "the next attrition takes a person");
  eq(info.capture.capital, true, "the world is the player's capital");
  const card = run("siegeSectionHTML")(home);
  includes(card, "UNDER SIEGE", "the card is a defence");
  includes(card, "Solara", "the card names the world");
  includes(card, "YOUR CAPITAL · 3 POP · 2 BLD", "the card names what is inside");
  includes(card, "33%", "the card shows the percentage");
  includes(card, "2T LEFT", "the card shows the timer");
  includes(card, "THEY TAKE / TURN", "the card labels the loss");
  includes(card, "−3 ⛏ · −1 STAB", "the card shows the per-turn cost");
  includes(card, "AT 50%", "the card shows the attrition mark");
  includes(card, "MINE BURNS · −1 POP", "the card names the building the attrition burns");
  includes(card, "IF FALLS · RUN ENDS", "the card spells out the capital stake");
  const homeSystem = run("getSystem('" + home.id + "')");
  const planet = run("getPlanetBreakdown")(homeSystem);
  const productionCard = run("productionBuildingsCardHTML")(homeSystem, planet);
  includes(productionCard, "production-icon online doomed", "the production preview rings the doomed icon");
  includes(productionCard, "Mine burns on the next siege tick", "the doomed icon explains itself");
  const doomedTile = run("productionSlotTileHTML")(homeSystem, 1, planet.workforce);
  includes(doomedTile, "doomed", "the slot list rings the doomed building");
  includes(doomedTile, "BURNS NEXT", "the doomed slot says what the ring means");
  const safeTile = run("productionSlotTileHTML")(homeSystem, 0, planet.workforce);
  excludes(safeTile, "doomed", "a safe building is not marked");
  includes(card, "Rigel Directorate · 2 HULLS", "the card names the attacker");
  includes(card, "PATROL / STRONGHOLD LIFTS", "the card names the counter");
  eq(run("capturedNoteHTML")(home), "", "a besieged colony has no capture receipt");
}

function testDefenceTicks() {
  loadScenarioState("colony-under-siege");
  const home = systemAt("sec-core-home");
  run("state.turn = 8; resolveColonyAssaults();");
  eq(home.siege.progress, 4, "the first end-turn reaches 4/6");
  eq(run("getColonyPopulation")(home), 2, "attrition removes one person");
  eq(home.slots.filter(function (slot) { return !!slot; }).length, 1, "attrition removes one building");
  eq(run("state.stability"), 99, "the tick takes one stability");
  eq(run("getSectorStock(\"sec-core\", \"minerals\")"), 9, "the tick takes three minerals");
  eq(home.siege.attritionDone, true, "attrition is stamped once");
  const card = run("siegeSectionHTML")(home);
  includes(card, "67%", "the card follows the progress");
  includes(card, "1T LEFT", "the card follows the timer");
  includes(card, "BURNED", "the attrition row is spent");
  includes(card, "DONE", "the attrition row says done");
  const afterInfo = run("getColonySiegeInfo")(home);
  eq(afterInfo.attrition.building, null, "a spent attrition names no next building");
  const afterCard = run("productionBuildingsCardHTML")(home, run("getPlanetBreakdown")(home));
  excludes(afterCard, "doomed", "the production preview clears the ring after the burn");
  includes(run("state.military.log").map(function (entry) { return entry.text; }).join(" | "),
    "presses Solara · 4/6", "the dispatch names the defence tick");
  includes(run("state.military.log").map(function (entry) { return entry.text; }).join(" | "),
    "Solara burns", "the dispatch names the attrition");

  run("state.turn = 9; resolveColonyAssaults();");
  eq(run("state.capitalLost"), true, "losing the capital ends the run");
  eq(home.owner, "emp-1", "the capital changes hands");
  eq(home.colonized, false, "a rival-held world is not a player colony");
  eq(run("getColonyOwnerId")(home), "emp-1", "Rigel now owns Solara");
  includes(run("state.military.log[state.military.log.length - 1].text"),
    "Solara falls to Rigel Directorate · CAPITAL LOST", "the fall is dispatched");
}

/* ---------- the loader's focus hand-off ---------- */

function testApplyScenario() {
  run("scenarioApplyCalls = []; scenarioOpened = []; scenarioToasts = [];");
  run("applySaveState = function (save, label) { state = restoreSaveSnapshot(save); scenarioApplyCalls.push(label); return true; };");
  run("openPlanet = function (id) { scenarioOpened.push(id); };");
  run("closeScenarioMenu = function () { scenarioMenuOpen = false; };");
  run("toast = function (text) { scenarioToasts.push(text); };");
  const entry = entryFor("siege-enemy-colony");
  const raw = saveFor("siege-enemy-colony");
  eq(run("applyScenarioSave")(raw, entry), true, "the loader accepts the assault save");
  eq(run("scenarioApplyCalls")[0], "scenario", "the loader uses the save-restore path");
  eq(run("scenarioOpened")[0], "sec-r1-3-s1", "the loader opens the focus colony");
  eq(run("state.ui.activeTab"), "map", "the loader returns to the map");
  eq(run("state.ui.mapMode"), "sector", "the loader opens the sector view");
  eq(run("state.ui.activeSector"), "sec-r1-3", "the loader selects the target sector");
  includes(run("scenarioToasts")[0], "END TURN", "the loader tells the player how to advance");

  const defence = entryFor("colony-under-siege");
  eq(run("applyScenarioSave")(saveFor("colony-under-siege"), defence), true,
    "the loader accepts the defence save");
  eq(run("scenarioOpened")[1], "sec-core-home", "the loader opens the besieged capital");
}

function getOwner(system) {
  return run("getColonyOwnerId")(system);
}

/* ---------- main ---------- */

function main() {
  testManifest();
  testMenuMarkup();
  testFiles();
  testAssaultLoad();
  testAssaultTicks();
  testDefenceLoad();
  testDefenceTicks();
  testApplyScenario();
  console.log("scenario harness: " + checks + " checks passed");
}

try {
  main();
} catch (error) {
  console.error("scenario harness: FAILED after " + checks + " checks");
  console.error(error);
  process.exit(1);
}
