#!/usr/bin/env node
/* ============================================================
   SCENARIO HARNESS — the committed home-page fixtures
   The app has no build step, so this harness loads the same classic scripts
   in a Node VM. It validates the manifest, the six generated save files, the
   three siege fixtures (the defended assault's opening battle and its hopeless
   ceasefire branch), the three treaty sequences (pact and research expiry, the
   chart funding turn and purchase) and the loader's focus hand-off.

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
  "js/game/planet-nav.js",
  "js/game/actions.js",
  "js/game/turn.js",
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
  ["scenarios/index.js",
    "scenarios/siege-enemy-colony.js",
    "scenarios/siege-defended-colony.js",
    "scenarios/colony-under-siege.js",
    "scenarios/non-aggression-pact.js",
    "scenarios/research-agreement.js",
    "scenarios/star-charts.js"].forEach(function (file) {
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
  eq(entries.length, 6, "the manifest publishes six scenarios");
  const names = [
    "Siege an enemy colony",
    "Break the orbital guard",
    "A colony is sieged",
    "The pact runs out",
    "The labs go quiet",
    "One turn from the charts"
  ];
  const ids = [
    "siege-enemy-colony",
    "siege-defended-colony",
    "colony-under-siege",
    "non-aggression-pact",
    "research-agreement",
    "star-charts"
  ];
  const tags = ["ASSAULT", "ASSAULT", "DEFENCE", "PACT", "SCIENCE", "CHARTS"];
  const turns = [7, 7, 7, 19, 19, 19];
  const focuses = ["sec-r1-3-s1", "sec-r1-3-s1", "sec-core-home", "sec-core-home", "sec-core-home", "sec-core-home"];
  entries.forEach(function (entry, index) {
    eq(entry.name, names[index], "scenario " + index + " keeps its name");
    eq(entry.id, ids[index], "scenario " + index + " keeps its id");
    eq(entry.tag, tags[index], "scenario " + index + " keeps its tag");
    eq(entry.turn, turns[index], "scenario " + index + " names the turn");
    eq(entry.focus, focuses[index], "scenario " + index + " names its focus colony");
    eq(entry.file, ids[index] + ".js", "scenario " + index + " is a sibling script");
    eq(entry.summary, saveFor(ids[index]).scenario.summary, "scenario " + index + " summary comes from its save");
  });
  ok(entries[0].summary.indexOf("Deneb") !== -1, "the assault summary names the world");
  ok(entries[0].summary.indexOf("2 turns") !== -1, "the assault summary counts down");
  const guarded = entryFor("siege-defended-colony");
  includes(guarded.summary, "Deneb", "the defended assault summary names the world");
  includes(guarded.summary, "2 ships guard it", "the defended assault summary names the guard");
  includes(guarded.summary, "2 turns", "the defended assault summary counts down");
  ok(entries[2].summary.indexOf("Solara") !== -1, "the defence summary names the world");
  ok(entries[2].summary.indexOf("2 turns") !== -1, "the defence summary counts down");
  ok(entries[3].summary.indexOf("Rigel") !== -1, "the pact summary names the power");
  ok(entries[3].summary.indexOf("2 turns") !== -1, "the pact summary counts down");
  ok(entries[4].summary.indexOf("research agreement") !== -1, "the research summary names the treaty");
  ok(entries[4].summary.indexOf("1🔬") !== -1, "the research summary names the share");
  ok(entries[4].summary.indexOf("2 turns") !== -1, "the research summary counts down");
  ok(entries[5].summary.indexOf("charts") !== -1, "the chart summary names the product");
  ok(entries[5].summary.indexOf("4 sectors") !== -1, "the chart summary names the stock");
  ok(entries[5].summary.indexOf("7 ⛏ short") !== -1, "the chart summary names the gap");
  ok(run("getScenarioIndexVersion()").length > 0, "the index has a cache-busting version");
  eq(run("getScenarioEntry(\"missing\")"), null, "an unknown scenario resolves to null");
}

function testMenuMarkup() {
  const entries = run("getScenarioEntries()");
  const plain = run("scenarioListHTML")(entries, null);
  includes(plain, 'data-scenario="siege-enemy-colony"', "the assault card is a load button");
  includes(plain, 'data-scenario="siege-defended-colony"', "the defended assault card is a load button");
  includes(plain, 'data-scenario="colony-under-siege"', "the defence card is a load button");
  includes(plain, 'data-scenario="non-aggression-pact"', "the pact card is a load button");
  includes(plain, 'data-scenario="research-agreement"', "the research card is a load button");
  includes(plain, 'data-scenario="star-charts"', "the chart card is a load button");
  includes(plain, "Siege an enemy colony", "the assault name is in the menu");
  includes(plain, "Break the orbital guard", "the defended assault name is in the menu");
  includes(plain, "A colony is sieged", "the defence name is in the menu");
  includes(plain, "The pact runs out", "the pact name is in the menu");
  includes(plain, "The labs go quiet", "the research name is in the menu");
  includes(plain, "One turn from the charts", "the chart name is in the menu");
  includes(plain, "ASSAULT · T7", "the assault card carries its tag and turn");
  includes(plain, "DEFENCE · T7", "the defence card carries its tag and turn");
  includes(plain, "PACT · T19", "the pact card carries its tag and turn");
  includes(plain, "SCIENCE · T19", "the research card carries its tag and turn");
  includes(plain, "CHARTS · T19", "the chart card carries its tag and turn");
  includes(plain, "LOAD", "a card says how it opens");
  includes(plain, 'aria-label="Load scenario: Siege an enemy colony"', "a card is keyboard-labelled");
  includes(plain, 'aria-label="Load scenario: Break the orbital guard"', "the defended card is keyboard-labelled");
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

const scenarioExpectations = {
  "siege-enemy-colony": { turn: 7, eventTurn: 12, active: [], met: "all" },
  "siege-defended-colony": { turn: 7, eventTurn: 12, active: [], met: "all" },
  "colony-under-siege": { turn: 7, eventTurn: 12, active: [], met: "all" },
  "non-aggression-pact": { turn: 19, eventTurn: 30, active: ["emp-1"], met: ["emp-1"] },
  "research-agreement": { turn: 19, eventTurn: 30, active: ["emp-1"], met: ["emp-1"] },
  "star-charts": { turn: 19, eventTurn: 30, active: ["emp-1"], met: ["emp-1"] }
};

function testFiles() {
  Object.keys(scenarioExpectations).forEach(function (id) {
    const expected = scenarioExpectations[id];
    const raw = saveFor(id);
    ok(raw, id + " registers a save");
    const save = run("readScenarioSnapshot")(id, raw);
    eq(save.format, "stellar-dominion-save", id + " is a normal save");
    eq(save.version, 8, id + " uses the current save version");
    eq(save.state.phase, "actions", id + " starts on a playable turn");
    eq(save.state.turn, expected.turn, id + " starts on its opening turn");
    eq(save.scenario.id, id, id + " carries its own metadata");
    eq(save.scenario.turn, expected.turn, id + " metadata names the turn");
    ok(!!save.rules && !!save.rules.config, id + " carries its rulebook");
    const focus = save.scenario.focusSystemId;
    ok(save.state.systems.some(function (system) { return system.id === focus; }),
      id + " names a system that is in the save");
    const active = save.state.empires.filter(function (empire) { return empire.active !== false; })
      .map(function (empire) { return empire.id; });
    eq(active.join(","), expected.active.join(","), id + " leaves exactly the needed powers awake");
    const met = save.state.empires.filter(function (empire) { return empire.met === true; })
      .map(function (empire) { return empire.id; });
    const wantedMet = expected.met === "all"
      ? save.state.empires.map(function (empire) { return empire.id; })
      : expected.met;
    eq(met.join(","), wantedMet.join(","), id + " puts the involved power on the map");
    eq(save.state.events.nextTurn, expected.eventTurn, id + " parks the encounter deck");
    eq(save.state.stability, 100, id + " parks civil unrest");
  });
  const assault = saveFor("siege-enemy-colony");
  eq(assault.scenario.focusSystemId, "sec-r1-3-s1", "the assault focuses Deneb");
  eq(assault.state.systems.find(function (system) { return system.id === "sec-r1-3-s1"; }).owner,
    "emp-1", "Deneb belongs to Rigel");
  const guarded = saveFor("siege-defended-colony");
  const guardedSystem = guarded.state.systems.find(function (system) { return system.id === "sec-r1-3-s1"; });
  eq(guarded.scenario.focusSystemId, "sec-r1-3-s1", "the defended assault focuses Deneb");
  eq(guardedSystem.owner, "emp-1", "the defended world still belongs to Rigel");
  eq(guardedSystem.siege.progress, 3, "the defended assault opens mid-siege");
  const guardedSector = guarded.state.galaxy.sectors.find(function (sector) {
    return sector.id === guardedSystem.sectorId;
  });
  eq((guardedSector.fleets["0,2"] || []).length, 3, "three player hulls press the world");
  eq((guardedSector.rivalFleets["0,2"] || []).length, 2, "two rival hulls guard it");
  eq(guardedSector.rivalFleets["0,2"][0].owner, "emp-1", "the guard belongs to Rigel");
  const defence = saveFor("colony-under-siege");
  eq(defence.scenario.focusSystemId, "sec-core-home", "the defence focuses Solara");
  eq(defence.state.systems.find(function (system) { return system.id === "sec-core-home"; }).siege.by,
    "emp-1", "Rigel is pressing Solara");
  const pact = saveFor("non-aggression-pact");
  eq(pact.scenario.focusSystemId, "sec-core-home", "the pact focuses the capital it protects");
  eq(pact.state.pacts["emp-1"].nap.untilTurn, 20, "the pact runs through turn 20");
  const research = saveFor("research-agreement");
  eq(research.scenario.focusSystemId, "sec-core-home", "the agreement focuses the capital that earns the share");
  eq(research.state.systems.find(function (system) { return system.home; }).slots[2].type,
    "lab", "the capital carries the laboratory the share pays on");
  const charts = saveFor("star-charts");
  eq(charts.scenario.focusSystemId, "sec-core-home", "the chart fixture focuses the chancellery capital");
  eq(charts.state.pacts["emp-1"].chartsSectors.join(","), "sec-r1-3",
    "the chart fixture starts with the seller's home sector already bought");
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

/* ---------- the defended assault ---------- */

function testDefendedLoad() {
  loadScenarioState("siege-defended-colony");
  const target = systemAt("sec-r1-3-s1");
  eq(getOwner(target), "emp-1", "the guarded world opens as a rival colony");
  eq(target.siege.by, "player", "the player is the besieger");
  eq(target.siege.progress, 3, "the assault opens at 3 progress");
  eq(target.siege.lastTickTurn, 7, "the next end-turn is the next tick");
  eq(run("state.stability"), 100, "the fixture starts at full stability");
  eq(run("isEventDue(8)"), false, "the battle end-turn draws no encounter card");
  eq(run("isEventDue(9)"), false, "the capture end-turn draws no encounter card");
  const info = run("getColonySiegeInfo")(target);
  eq(info.ownerId, "emp-1", "the card sees the rival owner");
  eq(info.active, true, "the assault is live");
  eq(info.needed, 7, "a ring-1 capital needs 7 progress");
  eq(info.percent, 43, "the card reads 43 percent");
  eq(info.turnsLeft, 2, "two turns are left");
  eq(info.hulls, 3, "three hulls press the world");
  eq(info.loot.minerals, 3, "the card promises three minerals");
  eq(info.capture.population, 2, "capture keeps two people");

  const sector = run("getSector(" + JSON.stringify(target.sectorId) + ")");
  const guard = sector.rivalFleets["0,2"] || [];
  eq(guard.length, 2, "two ships guard the colony");
  eq(guard[0].owner, "emp-1", "the guard belongs to Rigel");
  eq(run("getShipHull")(guard[0]), 5, "the guard opens at full hull");
  eq(run("getShipHull")(guard[1]), 5, "the second guard opens at full hull");
  eq((sector.fleets["0,2"] || []).length, 3, "three siege hulls hold the hex");
  const battle = run("getHexBattleReadout")("sec-r1-3", 0, 2);
  ok(!!battle, "the shared hex is a live battle");
  eq(battle.player.totals.ships, 3, "the forecast sees the siege fleet");
  eq(battle.rival.totals.ships, 2, "the forecast sees the guard");
  eq(battle.rival.empires[0].id, "emp-1", "the forecast names Rigel");
  eq(battle.inHex, true, "both fleets are in the colony hex");

  const card = run("siegeSectionHTML")(target);
  includes(card, "ASSAULT", "the card is an assault");
  includes(card, "Deneb", "the card names the world");
  includes(card, "RIVAL CAPITAL · RING 1", "the card names the owner kind and ring");
  includes(card, "43%", "the card shows the percentage");
  includes(card, "2T LEFT", "the card shows the timer");
  includes(card, "YOUR FLEET · 3 HULLS", "the card names the attacker");
  includes(card, "RIVAL COVERAGE LIFTS", "the card names the guard's counter");
  const log = run("state.military.log");
  eq(log.length, 1, "one prior dispatch explains the guard");
  eq(log[0].turn, 7, "the relief arrives on the opening turn");
  includes(log[0].text, "Rigel relief squadron reaches Deneb", "the dispatch names the relief");
  includes(log[0].text, "siege at 3/7", "the dispatch names the standing siege");
}

function testDefendedTicks() {
  loadScenarioState("siege-defended-colony");
  const target = systemAt("sec-r1-3-s1");
  const reserveBefore = run("getEmpire(\"emp-1\").minerals");
  run("state.phase = 'actions'; state.currentEvent = null; endTurn();");
  eq(run("state.turn"), 8, "the first end-turn advances the run");
  eq(run("state.currentEvent"), null, "the battle is not interrupted by an event");
  eq(run("getEmpire(\"emp-1\").minerals"), reserveBefore - 3, "the tick takes three from the rival reserve");
  eq(target.siege.progress, 6, "the battle clears the orbit and the siege reaches 6/7");
  const guardAfter = run("getSector(\"sec-r1-3\").rivalFleets[\"0,2\"] || []");
  eq(guardAfter.length, 0, "the defending squadron is destroyed");
  const fleet = run("getSector(\"sec-r1-3\").fleets[\"0,2\"] || []");
  eq(fleet.length, 3, "all three siege hulls survive the battle");
  ok(fleet.every(function (ship) { return run("getShipHull")(ship) > 0; }), "no siege hull is destroyed");
  const report = run("state.military.lastReport");
  eq(report.playerKills, 2, "the volley destroys both guards");
  eq(report.playerLosses, 0, "the siege fleet loses no hull");
  eq(report.sieges.length, 1, "the report carries the siege tick");
  eq(report.sieges[0].systemName, "Deneb", "the report names the world");
  const card = run("siegeSectionHTML")(target);
  includes(card, "86%", "the card follows the progress");
  includes(card, "1T LEFT", "the card follows the timer");
  includes(card, "YOUR FLEET · 3 HULLS", "the card still names the siege fleet");
  includes(run("state.military.log[state.military.log.length - 1].text"),
    "Your fleet presses Deneb · 6/7 · +3 ⛏", "the dispatch names the tick");

  run("state.phase = 'actions'; state.currentEvent = null; endTurn();");
  eq(run("state.turn"), 9, "the second end-turn advances the run");
  eq(run("state.currentEvent"), null, "the capture is not interrupted by an event");
  eq(target.owner, undefined, "the rival flag is gone");
  eq(target.colonized, true, "the world is a player colony");
  eq(target.capturedTurn, 9, "the capture turn is stamped");
  eq(target.capturedPopulation, 2, "the kept population is stamped");
  eq(run("getColonyPopulation")(target), 2, "the colony keeps two people");
  eq(run("getColonyOwnerId")(target), "player", "the player owns the world");
  eq(run("siegeSectionHTML")(target), "", "the siege card clears after capture");
  includes(run("capturedNoteHTML")(target), "TAKEN T9", "the receipt names the turn");
  includes(run("state.military.log[state.military.log.length - 1].text"),
    "Deneb taken from Rigel Directorate · +2 pop", "the capture dispatch names the spoils");
}

function testDefendedCeasefire() {
  loadScenarioState("siege-defended-colony");
  const target = systemAt("sec-r1-3-s1");
  run("scenarioToastMessages = []; toast = function (text) { scenarioToastMessages.push(text); };");
  eq(run("playerOfferDiplomacy('emp-1', 'peace')"), true, "the signed-offer path accepts a ceasefire");
  eq(run("getOutgoingOffers().length"), 1, "the ceasefire waits in the inbox");
  run("state.phase = 'actions'; state.currentEvent = null; endTurn();");
  eq(run("state.turn"), 8, "the end-turn answers the offer");
  eq(run("getOutgoingOffers().length"), 0, "the answer clears the pending offer");
  eq(run("getEmpireRelation(getEmpire('emp-1'), 'player').stance"), "neutral",
    "the outmatched guard accepts the ceasefire");
  eq(target.siege, undefined, "the ceasefire lifts the siege");
  eq(run("getHexBattleReadout('sec-r1-3', 0, 2)"), null,
    "the ceasefire ends the battle readout over the shared hex");
  includes(run("getPlayerTreatyLabel(getEmpire('emp-1'))"), "CEASEFIRE",
    "the truce is a standing the dossier can name");
  eq(run("getSector('sec-r1-3').rivalFleets['0,2'] || []").length, 2,
    "the guard survives because no battle is fought");
  eq(run("getSector('sec-r1-3').fleets['0,2'] || []").length, 3,
    "the player fleet still holds the hex");
  const answer = run("getLastOfferAnswer('emp-1')");
  eq(answer.accepted, true, "the acceptance is stored as a receipt");
  includes(answer.reason, "capital", "the receipt names the siege that decided it");
  const log = run("state.military.log").map(function (entry) { return entry.text; }).join(" | ");
  includes(log, "You propose a ceasefire to Rigel Directorate", "the proposal is dispatched");
  includes(log, "agrees to a ceasefire", "the acceptance is dispatched");
  includes(run("scenarioToastMessages").join(" | "), "Ceasefire with Rigel Directorate",
    "the acceptance raises a notification");
  eq(run("siegeSectionHTML")(target), "", "the siege card clears with the war");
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

/* ---------- the non-aggression pact ---------- */

function testPactLoad() {
  loadScenarioState("non-aggression-pact");
  const partner = run("getEmpire('emp-1')");
  const home = systemAt("sec-core-home");
  eq(run("getColonyOwnerId")(home), "player", "the pact fixture opens on the capital it protects");
  eq(partner.active, true, "the partner can still answer");
  eq(partner.met, true, "the partner is on the map");
  eq(run("getPactTurnsLeft")(partner, "nap"), 2, "the pact has two turns left");
  eq(run("getEmpireRelation")(partner, "player").stance, "neutral", "the pact is a neutral standing");
  eq(run("getEmpireOpinion")(partner, "player"), 18, "the goodwill is enough to sign again");
  eq(run("hasNonAggressionPact")(partner), true, "the pact is live");
  eq(run("declareWar")("player", "emp-1"), false, "the pact refuses a declaration from the player's side");
  eq(run("getPactLabel")("nap"), "Non-aggression pact", "the treaty row names the paper");
  eq(run("getPactOpinionThreshold")(partner, "nap"), 10, "it takes ten goodwill to sign");
  const log = run("state.military.log");
  eq(log.length, 1, "one prior dispatch explains the pact");
  eq(log[0].turn, 1, "the signature is stamped on the pact's birthday");
  includes(log[0].text, "Non-aggression pact signed with Rigel Directorate", "the dispatch is the signature");
  includes(log[0].text, "until turn 20", "the dispatch names the last turn it binds");
}

function testPactTicks() {
  loadScenarioState("non-aggression-pact");
  const partner = run("getEmpire('emp-1')");
  run("state.turn = 20; runRivalTurn();");
  eq(run("getPactTurnsLeft")(partner, "nap"), 1, "the first end-turn leaves one turn");
  ok(run("getEmpirePact")(partner, "nap"), "the pact still holds through its last turn");
  run("state.turn = 21; runRivalTurn();");
  eq(run("getEmpirePact")(partner, "nap"), null, "the second end-turn lapses the pact");
  eq(run("getPactBlocker")(partner, "nap"), null, "with goodwill left the pact can be signed again");
  eq(run("getEmpireRelation")(partner, "player").stance, "neutral", "without the pact the pair is still neutral");
  const log = run("state.military.log");
  includes(log[log.length - 1].text, "Non-aggression pact with Rigel Directorate lapses",
    "the dispatch names the lapse");
  eq(run("declareWar")("player", "emp-1"), true, "with the pact gone the declaration lands");
}

/* ---------- the research agreement ---------- */

function testResearchLoad() {
  loadScenarioState("research-agreement");
  const partner = run("getEmpire('emp-1')");
  const home = systemAt("sec-core-home");
  eq(run("getColonyOwnerId")(home), "player", "the agreement fixture opens on the capital that earns the share");
  eq(partner.active, true, "the partner pays its share");
  eq(run("getPactTurnsLeft")(partner, "research"), 2, "the agreement has two turns left");
  eq(run("getPactLabel")("research"), "Research agreement", "the treaty row names the paper");
  eq(run("getResearchTreatyBonus")().empires.length, 1, "one agreement pays");
  eq(run("getResearchTreatyBonus")().share, 0.25, "it pays a quarter");
  const sources = run("getEconomy().sources.research");
  const line = sources.find(function (source) {
    return source.label.indexOf("Research agreement · Rigel Directorate") === 0;
  });
  ok(!!line, "the ledger names the agreement that pays");
  eq(line.amount, 1, "the agreement adds one science");
  eq(run("getEconomy().income.research"), 3, "the income line carries the share");
  eq(home.slots[2].type, "lab", "the capital carries the laboratory the share pays on");
  const log = run("state.military.log");
  eq(log.length, 1, "one prior dispatch explains the agreement");
  eq(log[0].turn, 1, "the signature is stamped on the agreement's birthday");
  includes(log[0].text, "Research agreement signed with Rigel Directorate", "the dispatch is the signature");
  includes(log[0].text, "until turn 20", "the dispatch names the last turn it binds");
}

function testResearchTicks() {
  loadScenarioState("research-agreement");
  const partner = run("getEmpire('emp-1')");
  run("state.turn = 20; runRivalTurn();");
  eq(run("getPactTurnsLeft")(partner, "research"), 1, "the first end-turn leaves one turn");
  eq(run("getEconomy().income.research"), 3, "the share still pays on the last turn");
  run("state.turn = 21; runRivalTurn();");
  eq(run("getEmpirePact")(partner, "research"), null, "the second end-turn lapses the agreement");
  eq(run("getResearchTreatyBonus")().share, 0, "no agreement, no share");
  eq(run("getEconomy().income.research"), 2, "the income drops back to the laboratories");
  eq(run("getEconomy().sources.research").some(function (source) {
    return source.label.indexOf("Research agreement") === 0;
  }), false, "the ledger no longer names the agreement");
  const log = run("state.military.log");
  includes(log[log.length - 1].text, "Research agreement with Rigel Directorate lapses",
    "the dispatch names the lapse");
  eq(run("getPactBlocker")(partner, "research"), null, "with goodwill left it can be signed again");
}

/* ---------- the star charts ---------- */

function testChartsLoad() {
  loadScenarioState("star-charts");
  const partner = run("getEmpire('emp-1')");
  const home = systemAt("sec-core-home");
  eq(run("getColonyOwnerId")(home), "player", "the chart fixture opens on the chancellery capital");
  eq(partner.active, true, "the chart seller can still answer");
  eq(run("hasEmpireCharts")(partner), true, "one purchase is already on the map");
  eq(run("getChartsPurchasedSectorIds")(partner).join(","), "sec-r1-3", "the home charts were bought first");
  eq(run("isSectorFullyCharted")("sec-r1-3"), true, "the bought sector is fully charted");
  eq(run("getEmpirePacts")(partner).chartsTurn, 19, "the purchase is dated");
  const availability = run("getEmpireChartAvailability")(partner);
  eq(availability.owned.length, 1, "one sector is on the map");
  eq(availability.available.length, 4, "four sectors are still for sale");
  eq(run("getPlayerStock")("minerals"), 93, "the purse is short of the price");
  eq(run("getChartPurchaseBlocker")(partner, [availability.available[0].id]),
    "not enough minerals (need 100 ⛏)", "the quote names the shortfall");
  eq(run("getChartsBlocker")(partner), null, "the office is otherwise open");
  eq(run("getChartsCost")(1), 100, "a sector costs one hundred ore");
  const log = run("state.military.log");
  eq(log.length, 1, "one prior dispatch explains the purchase");
  eq(log[0].turn, 19, "the purchase is stamped on the opening turn");
  includes(log[0].text, "Charts of Rigel Directorate bought", "the dispatch is the first purchase");
  includes(log[0].text, "1 sector for 100 ⛏", "the dispatch names the price");
  includes(log[0].text, "24 hexes charted", "the first purchase charted a whole sector");
}

function testChartsTicks() {
  loadScenarioState("star-charts");
  const partner = run("getEmpire('emp-1')");
  const target = "sec-r1-2";
  eq(run("isSectorFullyCharted")(target), false, "the target sector is still fogged");
  eq(run("getChartPurchaseBlocker")(partner, [target]), "not enough minerals (need 100 ⛏)",
    "the purse is short at the opening");
  run("state.phase = 'actions'; state.currentEvent = null; endTurn();");
  eq(run("state.turn"), 20, "the end-turn advances the run");
  ok(run("getPlayerStock")("minerals") >= 100, "the turn's ore covers the price");
  eq(run("getChartPurchaseBlocker")(partner, [target]), null, "the buy button is live");
  run("state.phase = 'actions';");
  eq(run("playerBuyCharts")("emp-1", [target]), true, "the sector is bought");
  eq(run("isSectorFullyCharted")(target), true, "the whole sector is on the map");
  eq(run("getEmpireChartAvailability")(partner).available.some(function (sector) {
    return sector.id === target;
  }), false, "the bought sector is no longer for sale");
  eq(run("getEmpireChartAvailability")(partner).owned.some(function (sector) {
    return sector.id === target;
  }), true, "and it is on the player's map");
  const log = run("state.military.log");
  includes(log[log.length - 1].text, "Charts of Rigel Directorate bought", "the purchase is dispatched");
  includes(log[log.length - 1].text, "1 sector for 100 ⛏", "the dispatch names the price");
  includes(log[log.length - 1].text, "24 hexes charted", "the dispatch names the reveal");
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

  const pact = entryFor("non-aggression-pact");
  eq(run("applyScenarioSave")(saveFor("non-aggression-pact"), pact), true,
    "the loader accepts the pact save");
  eq(run("scenarioOpened")[2], "sec-core-home", "the loader opens the pact's focus capital");
  eq(run("state.ui.activeSector"), "sec-core", "the pact loads on the home sector");
  includes(run("scenarioToasts")[2], "END TURN", "the pact tells the player how to advance");

  const guarded = entryFor("siege-defended-colony");
  eq(run("applyScenarioSave")(saveFor("siege-defended-colony"), guarded), true,
    "the loader accepts the defended assault save");
  eq(run("scenarioOpened")[3], "sec-r1-3-s1", "the loader opens the guarded colony");
  eq(run("state.ui.activeSector"), "sec-r1-3", "the defended assault loads on the target sector");
  includes(run("scenarioToasts")[3], "END TURN", "the defended assault tells the player how to advance");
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
  testDefendedLoad();
  testDefendedTicks();
  testDefendedCeasefire();
  testDefenceLoad();
  testDefenceTicks();
  testPactLoad();
  testPactTicks();
  testResearchLoad();
  testResearchTicks();
  testChartsLoad();
  testChartsTicks();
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
