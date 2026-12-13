#!/usr/bin/env node
/* ============================================================
   SIEGE HARNESS — colony assaults, capture, relations and the siege-aware AI
   The app intentionally has no build step, so this harness loads the
   classic browser scripts in a Node VM with tiny UI stubs. Run it with:

       node tests/siege-harness.js

   It covers the relation table that decides who may press a world, colony
   defence, the siege tick (loot, stability, attrition, capture), capture in
   both directions, capital reassignment, razing, the AI's siege awareness and
   decision trace, and the save round-trip for all of it.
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
  "js/game/planet-nav.js",
  "js/game/actions.js",
  "js/game/turn.js",
  "js/ui/planet-screen.js",
  "js/ui/map.js"
];

let checks = 0;
function ok(condition, message) {
  assert.ok(condition, message);
  checks += 1;
}
function eq(actual, expected, message) {
  assert.strictEqual(actual, expected, message + " (got " + actual + ", want " + expected + ")");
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
  return context;
}

const context = createContext();
function run(code) {
  return vm.runInContext(code, context);
}
function reset() {
  run("state = createInitialState(null); state.phase = 'actions'; state.ethic = 'militarist';");
}

/* No fleets anywhere, so a test only sees the ships it places. */
function clearFleets() {
  run("state.galaxy.sectors.forEach(function (s) { s.fleets = {}; s.rivalFleets = {}; })");
}
function homeId() {
  return run("state.systems.find(function (s) { return s.home; }).id");
}
function homeRow() {
  return run("state.systems.find(function (s) { return s.home; }).row");
}
function homeCol() {
  return run("state.systems.find(function (s) { return s.home; }).col");
}
function homeSector() {
  return run("state.systems.find(function (s) { return s.home; }).sectorId");
}
function placeRaider(empireId, row, col, sectorId, id) {
  run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(sectorId) + ");" +
    "  const ship = createShip('corvette', { id: " + JSON.stringify(id || "siege-raider") + ", owner: " + JSON.stringify(empireId) + " });" +
    "  sector.rivalFleets[hexKey(" + row + ", " + col + ")] = [ship];" +
    "})()");
}
function placePlayerShip(row, col, sectorId, id) {
  run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(sectorId) + ");" +
    "  const ship = createShip('corvette', { id: " + JSON.stringify(id || "siege-player") + " });" +
    "  sector.fleets[hexKey(" + row + ", " + col + ")] = [ship];" +
    "})()");
}
/* One end-turn of pressure. The siege only ticks once per turn, so the turn
   number advances between calls exactly as the pipeline does. */
function tick(turns) {
  const count = Math.max(1, turns || 1);
  for (let i = 0; i < count; i += 1) {
    run("state.turn += 1;");
    run("resolveColonyAssaults()");
  }
}
function siegeOf(systemId) {
  return run("state.systems.find(function (s) { return s.id === " + JSON.stringify(systemId) + "; }).siege");
}

/* ---------- relations ---------- */

function testRelations() {
  reset();
  const first = run("state.empires[0].id");
  const second = run("state.empires[1].id");
  eq(run("getEmpireRelation(state.empires[0], 'player').stance"), "war",
    "a rival starts at war with the player");
  eq(run("getEmpireRelation(state.empires[0], '" + second + "').stance"), "neutral",
    "two rivals start neutral toward each other");
  eq(run("areEmpiresHostile('player', '" + first + "')"), true,
    "player to rival is hostile");
  eq(run("areEmpiresHostile('" + first + "', 'player')"), true,
    "hostility reads the same from the rival side");
  eq(run("areEmpiresHostile('" + first + "', '" + second + "')"), false,
    "rivals are not hostile to each other by default");
  eq(run("areEmpiresHostile('" + first + "', '" + first + "')"), false,
    "an owner is never hostile to itself");
  eq(run("areEmpiresHostile('player', 'player')"), false,
    "the player is never hostile to itself");
  eq(run("areEmpiresHostile('missing-a', 'missing-b')"), false,
    "an unknown owner has no relations");
  eq(run("areEmpiresHostile('" + first + "', 'missing-owner')"), false,
    "a ship from an unknown power is not hostile");

  run("setEmpireRelation(state.empires[0], 'player', 'ally')");
  eq(run("areEmpiresHostile('" + first + "', 'player')"), false,
    "an alliance ends hostility");
  eq(run("getEmpireRelation(state.empires[0], 'player').sinceTurn"), run("state.turn"),
    "a stance records the turn it was set");
  eq(run("getEmpireRelation(state.empires[0], 'player').opinion"), -20,
    "a stance keeps the stored opinion when none is given");
  run("setEmpireRelation(state.empires[0], 'player', 'war', { opinion: -60 })");
  eq(run("getEmpireRelation(state.empires[0], 'player').stance"), "war",
    "a stance can be set back to war");
  eq(run("getEmpireRelation(state.empires[0], 'player').opinion"), -60,
    "an explicit opinion is written");
}

function testColonyOwnership() {
  reset();
  const home = homeId();
  const rival = run("state.empires[0].capitalSystemId");
  eq(run("getColonyOwnerId(getSystem('" + home + "'))"), "player",
    "a colonised system with no owner belongs to the player");
  eq(run("getColonyOwnerId(getSystem('" + rival + "'))"), run("state.empires[0].id"),
    "a rival colony names its empire");
  eq(run("getColonyOwnerId(state.systems.find(function (s) { return !s.colonized && !s.owner; }))"), null,
    "an unclaimed system has no owner");
  eq(run("getColonyOwnerLabel(getSystem('" + home + "'))"), "Your Empire",
    "the owner label names the player's empire");
}

/* ---------- defence ---------- */

function testColonyDefense() {
  reset();
  const home = homeId();
  const base = run("CONFIG.siege.baseDefense");
  eq(run("getColonyDefense(getSystem('" + home + "'))"), base,
    "a small capital sits at the base defence");
  run("getSystem('" + home + "').population = 40");
  eq(run("getColonyDefense(getSystem('" + home + "'))"), base + 5,
    "population adds one defence point per configured step");
  run("getSystem('" + home + "').population = 400");
  eq(run("getColonyDefense(getSystem('" + home + "'))"), base + run("CONFIG.siege.maxPopulationDefense"),
    "population defence is capped");
  run("getSystem('" + home + "').population = 3");

  const empireRing = run("state.empires[0].ring");
  const rival = run("state.empires[0].capitalSystemId");
  eq(run("getColonyDefense(getSystem('" + rival + "'))"),
    base + empireRing * run("CONFIG.siege.rivalRingDefense"),
    "a rival world resists harder with its ring");
  eq(run("getColonyDefense(state.systems.find(function (s) { return !s.colonized && !s.owner; }))"), 0,
    "an unclaimed system has no defence");
}

/* ---------- the siege tick ---------- */

function testSiegeTick() {
  reset();
  clearFleets();
  const home = homeId();
  const empire = run("state.empires[0].id");
  run("setSectorStock('" + homeSector() + "', 'minerals', 10); state.stability = 70;");
  placeRaider(empire, homeRow(), homeCol(), homeSector());

  run("state.turn += 1; resolveColonyAssaults()");
  eq(siegeOf(home).progress, 1, "one besieging hull adds one progress a turn");
  eq(run("getSectorStock('" + homeSector() + "', 'minerals')"), 7, "a besieged colony is looted");
  eq(run("state.stability"), 69, "a siege costs stability");
  eq(run("state.military.raids"), 1, "the raid counter moves");
  const empireTreasury = run("getEmpire('" + empire + "').minerals");
  ok(empireTreasury >= 3, "the besieger banks the loot");

  run("resolveColonyAssaults()");
  eq(siegeOf(home).progress, 1, "a colony only ticks once per turn");
  eq(run("getSectorStock('" + homeSector() + "', 'minerals')"), 7, "a second call does not loot again");

  run("state.turn += 1; resolveColonyAssaults()");
  eq(siegeOf(home).progress, 2, "progress accumulates across turns");

  const info = run("getColonySiegeInfo(getSystem('" + home + "'))");
  eq(info.active, true, "the siege info reports an active siege");
  eq(info.besiegerId, empire, "the siege names the besieger");
  eq(info.needed, run("getColonyDefense(getSystem('" + home + "'))"), "the bar is the colony's defence");
  ok(info.percent > 0 && info.percent < 100, "the progress share is between empty and full");
  ok(info.turnsLeft >= 1, "the info forecasts the turns left");
}

/* ---------- the next tick's receipt ---------- */

function testSiegePreview() {
  reset();
  clearFleets();
  const home = homeId();
  const empire = run("state.empires[0].id");
  run("setSectorStock('" + homeSector() + "', 'minerals', 10); state.stability = 70;");
  placeRaider(empire, homeRow(), homeCol(), homeSector());
  tick(2);

  const info = run("getColonySiegeInfo(getSystem('" + home + "'))");
  eq(info.loot.minerals, 3, "the card previews the minerals the next tick takes");
  eq(info.loot.max, run("CONFIG.siege.lootPerTurn"), "the preview knows the configured loot cap");
  eq(info.loot.stability, 1, "the card previews the stability the next tick takes");
  eq(info.attrition.percent, 50, "the attrition threshold is a share of the defence");
  eq(info.attrition.buildings, 1, "one building is exposed at attrition");
  eq(info.attrition.building, "Mine", "the preview names the building it burns");
  eq(info.attrition.buildingIndex, 1, "the preview points at the last completed slot");
  eq(info.attrition.people, 1, "the attrition people loss is previewed");
  eq(info.attrition.done, false, "the attrition is still ahead");
  eq(run("getSiegeDoomedBuilding(getSystem('" + home + "'))").name, "Mine",
    "the screen helper marks the same building");
  eq(info.capture.capital, true, "the capital flags the run-ending stake");
  eq(info.capture.enabled, true, "capture is the default outcome");
  eq(info.hulls, 1, "the card counts the besieging hulls");
  eq(info.decaying, false, "a held siege is not decaying");
  eq(info.turnsLeft, 4, "four progress points remain at one hull a turn");

  /* Loot at zero means the resolver never reaches stability either. */
  run("CONFIG.siege.lootPerTurn = 0;");
  const noLoot = run("getColonySiegeInfo(getSystem('" + home + "'))");
  eq(noLoot.loot.minerals, 0, "a zero loot cap takes no minerals");
  eq(noLoot.loot.stability, 0, "a zero loot cap takes no stability");
  run("CONFIG.siege.lootPerTurn = 3;");

  /* With no hull left in the hex, the same record turns into a decay ledger. */
  run("getSector('" + homeSector() + "').rivalFleets = {};");
  const fading = run("getColonySiegeInfo(getSystem('" + home + "'))");
  eq(fading.decaying, true, "an empty hex leaves the siege fading");
  eq(fading.hulls, 0, "the card counts no besiegers");
  eq(fading.loot.minerals, 0, "a fading siege takes no minerals");
  eq(fading.loot.stability, 0, "a fading siege takes no stability");
  eq(fading.turnsLeft, 2, "two points of progress decay one a turn");
  eq(run("getSiegeDoomedBuilding(getSystem('" + home + "'))"), null,
    "a fading siege stops marking a building");

  /* A rival world shows what the player would gain, not the rival's loss. */
  reset();
  clearFleets();
  const target = run("(function () {" +
    "  const e = state.empires[0];" +
    "  e.minerals = 20;" +
    "  const s = getSystem(e.capitalSystemId);" +
    "  return { id: s.id, sectorId: s.sectorId, row: s.row, col: s.col, name: s.name };" +
    "})()");
  placePlayerShip(target.row, target.col, target.sectorId, "preview-assault");
  tick(1);
  const assault = run("getColonySiegeInfo(getSystem('" + target.id + "'))");
  eq(assault.loot.minerals, 3, "a player assault previews the minerals it takes");
  eq(assault.loot.stability, 0, "a rival colony loses no player stability");
  eq(assault.capture.population, 2, "a captured rival world keeps the configured people");
  eq(assault.capture.buildings, 0, "a captured rival world keeps no buildings");
  eq(assault.capture.capital, true, "the rival capital is flagged as the seat of power");
  eq(assault.hulls, 1, "the assault counts the player's hull");
  eq(assault.decaying, false, "the assault is still being pressed");
}

function testCoverageLiftsSiege() {
  reset();
  clearFleets();
  const home = homeId();
  const empire = run("state.empires[0].id");
  run("setSectorStock('" + homeSector() + "', 'minerals', 10); state.stability = 70;");
  placeRaider(empire, homeRow(), homeCol(), homeSector());

  run("state.turn += 1; resolveColonyAssaults()");
  eq(siegeOf(home).progress, 1, "the undefended colony starts to fall");

  /* A patrolling corvette one hex away covers the colony hex. */
  const neighbour = run("(function () {" +
    "  const ns = getNeighbors(" + homeRow() + ", " + homeCol() + ");" +
    "  for (let i = 0; i < ns.length; i += 1) {" +
    "    const n = ns[i];" +
    "    if (getSystemAtHex(n[0], n[1], " + JSON.stringify(homeSector()) + ")) continue;" +
    "    if (getStructureAt(n[0], n[1], " + JSON.stringify(homeSector()) + ")) continue;" +
    "    return n;" +
    "  }" +
    "  return null;" +
    "})()");
  ok(!!neighbour, "found a free neighbouring hex for the patrol");
  run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(homeSector()) + ");" +
    "  const ship = createShip('corvette', { id: 'siege-guard', patrol: true });" +
    "  setShipPatrolStation(ship, sector.id, hexKey(" + neighbour[0] + ", " + neighbour[1] + "));" +
    "  sector.fleets[hexKey(" + neighbour[0] + ", " + neighbour[1] + ")] = [ship];" +
    "})()");
  eq(run("getDefenseCoverageAt('" + homeSector() + "', " + homeRow() + ", " + homeCol() + ", 'player').length"), 1,
    "the patrol covers the colony hex");

  run("state.turn += 1; resolveColonyAssaults()");
  eq(siegeOf(home), undefined, "coverage lifts the siege outright");
  eq(run("getSectorStock('" + homeSector() + "', 'minerals')"), 7, "a covered colony is not looted again");

  /* A stronghold covering the hex works the same way. */
  run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(homeSector()) + ");" +
    "  sector.fleets = {};" +
    "  const ns = getNeighbors(" + homeRow() + ", " + homeCol() + ");" +
    "  const key = hexKey(ns[0][0], ns[0][1]);" +
    "  sector.structures[key] = { type: 'stronghold', owner: 'player', underConstruction: false, startedTurn: 1, hull: 10 };" +
    "})()");
  run("state.turn += 1; resolveColonyAssaults()");
  eq(siegeOf(home), undefined, "a stronghold covering the hex also lifts the siege");
}

function testSiegeDecay() {
  reset();
  clearFleets();
  const home = homeId();
  const empire = run("state.empires[0].id");
  placeRaider(empire, homeRow(), homeCol(), homeSector());
  tick(3);
  eq(siegeOf(home).progress, 3, "three turns of pressure");
  run("(function () { const s = getSector(" + JSON.stringify(homeSector()) + "); s.rivalFleets = {}; })()");
  tick(1);
  eq(siegeOf(home).progress, 2, "progress decays once the besiegers leave");
  tick(2);
  eq(siegeOf(home), undefined, "the siege lifts when progress reaches zero");
}

function testAttrition() {
  reset();
  clearFleets();
  const home = homeId();
  const empire = run("state.empires[0].id");
  run("(function () {" +
    "  const system = getSystem('" + home + "');" +
    "  system.slots[0] = { type: 'power', level: 1, underConstruction: false };" +
    "  system.slots[2] = { type: 'lab', level: 1, underConstruction: false };" +
    "  system.population = 8;" +
    "})()");
  run("initializeColonySpecializations(getSystem('" + home + "'))");
  placeRaider(empire, homeRow(), homeCol(), homeSector());
  const needed = run("getColonyDefense(getSystem('" + home + "'))");
  const half = Math.ceil(needed * run("CONFIG.siege.attritionShare"));
  tick(half);
  eq(run("getSystem('" + home + "').slots[2]"), null,
    "attrition destroys the last production building first");
  ok(run("getSystem('" + home + "').population < 8"), "attrition costs people");
  eq(siegeOf(home).attritionDone, true, "attrition only fires once");
  const populationAfter = run("getSystem('" + home + "').population");
  tick(1);
  eq(run("getSystem('" + home + "').population"), populationAfter,
    "a later turn does not burn a second building");
  eq(run("getSystem('" + home + "').slots[0].type"), "power",
    "the earlier building survives");
}

/* ---------- capture ---------- */

function testCapitalFalls() {
  reset();
  clearFleets();
  const home = homeId();
  const empire = run("state.empires[0].id");
  placeRaider(empire, homeRow(), homeCol(), homeSector());
  const needed = run("getColonyDefense(getSystem('" + home + "'))");
  tick(needed);
  const captured = run("getSystem('" + home + "')");
  eq(!!captured.owner, true, "the capital is owned by the besieger after the bar fills");
  eq(captured.owner, empire, "the besieging empire takes the world");
  eq(captured.colonized, false, "a captured capital leaves the player's colony list");
  eq(run("getColonyOwnerId(getSystem('" + home + "'))"), empire, "ownership answers the winner");
  eq(run("state.capitalLost"), true, "losing the capital raises the defeat flag");
  eq(run("state.phase"), "actions", "core combat never ends the run itself");
  eq(run("getSystem('" + home + "').siege"), undefined, "the capture clears the siege");
  eq(run("getEmpire('" + empire + "').systems.indexOf('" + home + "')") !== -1, true,
    "the captured world joins the empire's colony list");
  eq(run("state.systems.filter(function (s) { return s.colonized; }).length"), 0,
    "the player no longer counts the world as a colony");

  /* The turn pipeline turns the flag into the defeat screen. */
  ok(run("typeof endGame === 'function'"), "the pipeline owns the defeat screen");
}

function testPlayerTakesRivalWorld() {
  reset();
  clearFleets();
  const empireInfo = run("(function () {" +
    "  const e = state.empires[0];" +
    "  const system = getSystem(e.capitalSystemId);" +
    "  e.minerals = 20;" +
    "  return { id: e.id, systemId: e.capitalSystemId, sectorId: system.sectorId, row: system.row, col: system.col };" +
    "})()");
  placePlayerShip(empireInfo.row, empireInfo.col, empireInfo.sectorId, "player-assault");
  const needed = run("getColonyDefense(getSystem('" + empireInfo.systemId + "'))");
  const stockBefore = run("getSectorStock('" + empireInfo.sectorId + "', 'minerals')");
  tick(needed);

  const system = run("getSystem('" + empireInfo.systemId + "')");
  eq(system.colonized, true, "a taken rival world becomes a player colony");
  eq(system.owner, undefined, "a player colony carries no rival owner");
  eq(run("getColonyOwnerId(getSystem('" + empireInfo.systemId + "'))"), "player",
    "ownership answers the player");
  eq(system.population, run("Math.max(CONFIG.siege.minCapturedPopulation, Math.floor(getEconomyConfig().startingPopulation.colony * CONFIG.siege.capturedPopulationShare))"),
    "a captured world keeps a share of its people");
  eq(system.capturedPopulation, system.population, "the capture stamps the people kept");
  eq(system.slots.filter(Boolean).length, 0, "a captured world keeps no production buildings");
  ok(system.populationBlocks.length > 0, "a captured world still has its starting housing block");
  eq(run("getEmpire('" + empireInfo.id + "').systems.indexOf('" + empireInfo.systemId + "')"), -1,
    "the world leaves the rival's colony list");
  eq(run("state.military.sacks > 0"), true, "sacking a rival world is counted");
  ok(run("getSectorStock('" + empireInfo.sectorId + "', 'minerals')") > stockBefore,
    "the spoils are paid into the local ledger");
  eq(run("isHexExplored(" + empireInfo.row + ", " + empireInfo.col + ", '" + empireInfo.sectorId + "')"), true,
    "the taken hex is charted");

  const note = run("capturedNoteHTML(getSystem('" + empireInfo.systemId + "'))");
  ok(note.indexOf("TAKEN T") !== -1, "a captured world gets a receipt");
  ok(note.indexOf("KEPT 2 POP") !== -1, "the receipt says how many people were kept");
  ok(note.indexOf("NO PROD") !== -1, "the receipt says no production buildings survived");
  const captureLog = run("state.military.log.filter(function (entry) { return entry.text.indexOf('taken from') !== -1; }).pop()");
  ok(!!captureLog && captureLog.text.indexOf("+2 pop") !== -1,
    "the capture dispatch reports the people gained");
  run("getSystem('" + empireInfo.systemId + "').population = 5;");
  ok(run("capturedNoteHTML(getSystem('" + empireInfo.systemId + "'))").indexOf("KEPT 2 POP") !== -1,
    "the receipt keeps the head count stamped at capture");
  run("state.turn += 3;");
  eq(run("capturedNoteHTML(getSystem('" + empireInfo.systemId + "'))"), "",
    "the capture receipt fades after two turns");
}

function testRazeMode() {
  reset();
  clearFleets();
  const empireInfo = run("(function () {" +
    "  const e = state.empires[0];" +
    "  const system = getSystem(e.capitalSystemId);" +
    "  return { id: e.id, systemId: e.capitalSystemId, sectorId: system.sectorId, row: system.row, col: system.col };" +
    "})()");
  placePlayerShip(empireInfo.row, empireInfo.col, empireInfo.sectorId, "player-raze");
  run("CONFIG.siege.captureEnabled = false;");
  const needed = run("getColonyDefense(getSystem('" + empireInfo.systemId + "'))");
  tick(needed);
  const system = run("getSystem('" + empireInfo.systemId + "')");
  eq(system.colonized, false, "a razed world is not a player colony");
  eq(system.owner, undefined, "a razed world has no owner");
  eq(system.razedTurn, run("state.turn"), "the razing is stamped on the system");
  eq(run("getColonyOwnerId(getSystem('" + empireInfo.systemId + "'))"), null,
    "a razed world is unclaimed");
  eq(run("getEmpire('" + empireInfo.id + "').systems.length"), 0,
    "a razed world leaves the rival's colony list");
  run("CONFIG.siege.captureEnabled = true;");
}

function testRivalCapitalReassignment() {
  reset();
  clearFleets();
  const empireInfo = run("(function () {" +
    "  const e = state.empires[1];" +
    "  const system = getSystem(e.capitalSystemId);" +
    "  return { id: e.id, systemId: e.capitalSystemId, sectorId: system.sectorId, row: system.row, col: system.col };" +
    "})()");
  /* Give the empire a second world so the seat has somewhere to move. */
  run("(function () {" +
    "  const e = getEmpire('" + empireInfo.id + "');" +
    "  const sectorId = " + JSON.stringify(empireInfo.sectorId) + ";" +
    "  const spare = state.systems.filter(function (s) {" +
    "    return s.sectorId === sectorId && !s.owner && !s.colonized;" +
    "  })[0];" +
    "  spare.owner = e.id; e.systems.push(spare.id);" +
    "  e.spareId = spare.id;" +
    "  e.spareRow = spare.row; e.spareCol = spare.col;" +
    "})()");
  placePlayerShip(empireInfo.row, empireInfo.col, empireInfo.sectorId, "player-capital");
  const needed = run("getColonyDefense(getSystem('" + empireInfo.systemId + "'))");
  tick(needed);
  eq(run("getEmpire('" + empireInfo.id + "').capitalSystemId"), run("getEmpire('" + empireInfo.id + "').spareId"),
    "the seat moves to the next colony the empire still holds");
  eq(run("getEmpire('" + empireInfo.id + "').capitalKey"),
    run("hexKey(getEmpire('" + empireInfo.id + "').spareRow, getEmpire('" + empireInfo.id + "').spareCol)"),
    "the capital hex follows the new seat");
  eq(run("typeof maybeRecruit(getEmpire('" + empireInfo.id + "'))"), "boolean",
    "recruiting still resolves after a capital is lost");
}

/* ---------- the AI ---------- */

function testAiSiegeAwareness() {
  reset();
  clearFleets();
  const home = homeId();
  const empire = run("state.empires[0].id");
  run("(function () { const e = getEmpire('" + empire + "'); e.stateId = 'raid'; e.stateTurns = 1; })()");
  placeRaider(empire, homeRow(), homeCol(), homeSector());
  tick(1);
  run("(function () { const e = getEmpire('" + empire + "'); runRivalTurn(); })()");
  eq(run("getEmpire('" + empire + "').stateId"), "raid",
    "a raid with a siege under way is not re-rolled away");
  ok(run("getEmpire('" + empire + "').stateTurns") >= 2,
    "the raid timer is extended while the siege holds");
  const decision = run("getEmpire('" + empire + "').lastDecision");
  ok(!!decision, "the empire records a decision");
  ok(String(decision.activity || "").indexOf("Pressing") === 0,
    "the decision trace names the siege");
  eq(run("getEmpireSieges(getEmpire('" + empire + "')).length"), 1,
    "the empire knows it is pressing a world");
  eq(run("getPlayerSieges().length"), 1, "the player tab sees the colony under siege");
}

function testDecisionTrace() {
  reset();
  run("state.turn = 6;");
  run("(function () { const e = state.empires[0]; e.stateTurns = 0; runRivalTurn(); })()");
  const decision = run("state.empires[0].lastDecision");
  ok(!!decision && typeof decision === "object", "the state roll writes a decision trace");
  ok(run("RIVAL_AI_STATE_ORDER.indexOf('" + decision.stateId + "')") !== -1,
    "the trace names a real state");
  ok(typeof decision.reason === "string" && decision.reason.length > 0,
    "the trace explains why the posture was chosen");
  ok(typeof decision.activity === "string" && decision.activity.length > 0,
    "the trace says what the fleet is doing");
  ok(run("getEmpireDecisionLabel(state.empires[0]).length") > 0,
    "the dossier label joins the trace");
}

/* ---------- save ---------- */

function testSaveRoundTrip() {
  reset();
  clearFleets();
  const home = homeId();
  const empire = run("state.empires[0].id");
  placeRaider(empire, homeRow(), homeCol(), homeSector());
  tick(2);
  run("setEmpireRelation(state.empires[0], 'player', 'ally', { opinion: 15 })");
  const text = run("JSON.stringify(createSaveSnapshot(state))");
  context.__saveText = text;
  const restored = run("restoreSaveSnapshot(parseSaveText(__saveText))");
  const restoredSiege = restored.systems.find(function (system) { return system.id === home; }).siege;
  ok(!!restoredSiege, "a siege survives a save round-trip");
  eq(restoredSiege.progress, 2, "the siege progress survives");
  eq(restoredSiege.by, empire, "the besieger survives");
  const restoredEmpire = restored.empires.find(function (e) { return e.id === empire; });
  eq(restoredEmpire.relations.player.stance, "ally", "a relation survives the round-trip");
  eq(restoredEmpire.relations.player.opinion, 15, "the opinion survives");

  /* An older save has neither field: the defaults restore the shipped rules. */
  const legacy = run("(function () {" +
    "  const copy = JSON.parse(JSON.stringify(state));" +
    "  copy.systems.forEach(function (system) { delete system.siege; });" +
    "  copy.empires.forEach(function (empire) { delete empire.relations; delete empire.memory; delete empire.lastDecision; });" +
    "  delete copy.capitalLost;" +
    "  return JSON.stringify(copy);" +
    "})()");
  context.__legacyText = legacy;
  const legacyRestored = run("restoreSaveSnapshot({ format: 'stellar-dominion-save', version: SAVE_VERSION, state: JSON.parse(__legacyText), rngStreams: {} })");
  eq(legacyRestored.systems.some(function (system) { return !!system.siege; }), false,
    "a legacy save opens with no phantom siege");
  eq(legacyRestored.capitalLost, false, "a legacy save starts without the defeat flag");
  ok(legacyRestored.empires.every(function (entry) {
    return entry.relations && entry.memory;
  }), "a legacy save rebuilds the relation and memory records");
  eq(legacyRestored.empires[0].relations.player, undefined,
    "a legacy save stores no invented player relation: the default applies on read");
  context.__legacyState = legacyRestored;
  run("state = __legacyState;");
  eq(run("areEmpiresHostile('" + legacyRestored.empires[0].id + "', 'player')"), true,
    "the default player relation still reads as war");
  eq(run("getEmpireRelation(getEmpire('" + legacyRestored.empires[0].id + "'), 'player').stance"), "war",
    "the default relation is readable through the helper");
}

/* A war between two other powers is real, but it must stay behind the fog
   until the player can see the sector. */
function testRivalSiegeFog() {
  reset();
  clearFleets();
  const info = run("(function () {" +
    "  const attacker = state.empires[0];" +
    "  const defender = state.empires[1];" +
    "  setEmpireRelation(attacker, defender.id, 'war');" +
    "  setEmpireRelation(defender, attacker.id, 'war');" +
    "  const target = getSystem(defender.capitalSystemId);" +
    "  return { attacker: attacker.id, defender: defender.id, systemId: target.id," +
    "    sectorId: target.sectorId, row: target.row, col: target.col, name: target.name };" +
    "})()");
  ok(!run("sectorHasCharts('" + info.sectorId + "')"), "the rival home sector starts uncharted");
  placeRaider(info.attacker, info.row, info.col, info.sectorId, "fog-raider");
  const logBefore = run("state.military.log.length");
  const metBefore = run("getEmpire('" + info.attacker + "').met");

  tick(1);
  eq(run("getSystem('" + info.systemId + "').siege.by"), info.attacker,
    "one rival presses another rival's world");
  eq(run("state.military.log.length"), logBefore,
    "an unseen siege writes no dispatch");
  eq(run("getEmpire('" + info.attacker + "').met"), metBefore,
    "an unseen siege does not leak contact");
  const activity = run("describeRivalActivity(getEmpire('" + info.attacker + "'))");
  ok(activity.indexOf(info.name) === -1,
    "the activity line does not name an uncharted colony");

  /* The same siege becomes visible once the sector is charted. */
  run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(info.sectorId) + ");" +
    "  sector.fleets[hexKey(0, 0)] = [createShip('science', { id: 'fog-scout' })];" +
    "  markHexExplored(0, 0, sector.id);" +
    "})()");
  tick(1);
  ok(run("state.military.log.length") > logBefore,
    "a charted sector publishes the siege");
}

/* ---------- the siege card ---------- */

function testSiegeCard() {
  reset();
  clearFleets();
  const home = homeId();
  const homeName = run("getSystem('" + home + "').name");
  const empire = run("state.empires[0].id");
  const empireName = run("getEmpire('" + empire + "').name");
  eq(run("siegeSectionHTML(getSystem('" + home + "'))"), "",
    "a quiet colony has no siege card");

  run("setSectorStock('" + homeSector() + "', 'minerals', 20); state.stability = 70;");
  placeRaider(empire, homeRow(), homeCol(), homeSector());
  tick(2);
  const card = run("siegeSectionHTML(getSystem('" + home + "'))");
  ok(card.indexOf("UNDER SIEGE") !== -1, "the card marks a player colony under siege");
  ok(card.indexOf(homeName) !== -1, "the card names the world under attack");
  ok(card.indexOf("YOUR CAPITAL") !== -1, "the card says whose world it is");
  ok(card.indexOf("3 POP") !== -1 && card.indexOf("2 BLD") !== -1,
    "the card says what is on the world");
  ok(card.indexOf("siege-bar") !== -1, "the card draws the progress bar");
  ok(card.indexOf("siege-readout") !== -1, "the card prints the share and the timer");
  ok(card.indexOf("4T LEFT") !== -1, "the card says how long the world has");
  ok(card.indexOf("THEY TAKE / TURN") !== -1, "the card labels the next tick's loss");
  ok(card.indexOf("−3 ⛏") !== -1, "the card shows the minerals taken");
  ok(card.indexOf("−1 STAB") !== -1, "the card shows the stability taken");
  ok(card.indexOf("BURNS AT 50%") !== -1, "the card shows the attrition threshold");
  ok(card.indexOf("MINE BURNS · −1 POP") !== -1,
    "the card names the building the attrition burns");
  ok(card.indexOf("IF FALLS · RUN ENDS") !== -1, "the capital states the run-ending stake");
  const homeSystem = run("getSystem('" + home + "')");
  const planet = run("getPlanetBreakdown")(homeSystem);
  const productionCard = run("productionBuildingsCardHTML")(homeSystem, planet);
  ok(productionCard.indexOf("production-icon online doomed") !== -1,
    "the production preview rings the doomed icon");
  ok(productionCard.indexOf("Mine burns on the next siege tick") !== -1,
    "the doomed icon explains itself");
  const doomedTile = run("productionSlotTileHTML")(homeSystem, 1, planet.workforce);
  ok(doomedTile.indexOf("doomed") !== -1,
    "the slot list rings the doomed building");
  ok(doomedTile.indexOf("BURNS NEXT") !== -1, "the doomed slot says what the ring means");
  const safeTile = run("productionSlotTileHTML")(homeSystem, 0, planet.workforce);
  ok(safeTile.indexOf("doomed") === -1, "a safe building keeps its normal border");
  ok(card.indexOf(empireName) !== -1, "the card names the besieger");
  ok(card.indexOf("1 HULL") !== -1, "the card counts the pressing hull");
  ok(card.indexOf("PATROL / STRONGHOLD LIFTS") !== -1, "the card says what lifts the siege");
  ok(card.indexOf("defending") !== -1, "the card uses the defensive variant");

  const rival = run("state.empires[0].capitalSystemId");
  const rivalName = run("getSystem('" + rival + "').name");
  const rivalRow = run("getSystem('" + rival + "').row");
  const rivalCol = run("getSystem('" + rival + "').col");
  const rivalSector = run("getSystem('" + rival + "').sectorId");
  placePlayerShip(rivalRow, rivalCol, rivalSector, "card-assault");
  tick(1);
  const rivalCard = run("siegeSectionHTML(getSystem('" + rival + "'))");
  ok(rivalCard.indexOf("ASSAULT") !== -1, "a rival world under assault gets the pressing card");
  ok(rivalCard.indexOf(rivalName) !== -1, "the card names the rival world");
  ok(rivalCard.indexOf("RIVAL CAPITAL") !== -1,
    "the card says the target is the rival capital");
  ok(rivalCard.indexOf("YOU TAKE / TURN") !== -1, "the card labels the player's gain");
  ok(rivalCard.indexOf("+3 ⛏") !== -1, "the card shows the minerals gained");
  ok(rivalCard.indexOf("ON CAPTURE") !== -1, "the card says what capture yields");
  ok(rivalCard.indexOf("+2 POP") !== -1, "the card shows the people kept");
  ok(rivalCard.indexOf("NO PROD") !== -1, "the card says no production buildings survive");
  ok(rivalCard.indexOf("YOUR FLEET") !== -1, "the card speaks from the player's side");
  ok(rivalCard.indexOf("1 HULL") !== -1, "the card counts the player's hull");
  ok(rivalCard.indexOf("pressing") !== -1, "the pressing variant is used");
}

/* ---------- the sector map ---------- */

function testSiegeMap() {
  reset();
  clearFleets();
  const home = homeId();
  const empire = run("state.empires[0].id");
  const sectorId = homeSector();
  placeRaider(empire, homeRow(), homeCol(), sectorId, "map-raider");
  tick(1);
  run("markHexExplored(" + homeRow() + ", " + homeCol() + ", '" + sectorId + "')");

  const mapEl = {
    innerHTML: "",
    setAttribute: function () {},
    classList: {
      add: function () {},
      remove: function () {},
      toggle: function () {},
      contains: function () { return false; }
    }
  };
  function stubElement() {
    return {
      textContent: "",
      innerHTML: "",
      setAttribute: function () {},
      classList: {
        add: function () {},
        remove: function () {},
        toggle: function () {},
        contains: function () { return false; }
      }
    };
  }
  context.els = new Proxy({}, {
    get: function (target, key) { return key === "sectorMap" ? mapEl : stubElement(); }
  });
  run("state.ui.mapMode = 'sector'; state.ui.activeSector = '" + sectorId + "';");
  run("renderMap()");

  const html = mapEl.innerHTML;
  ok(html.length > 0, "the sector map renders behind stubs");
  ok(html.indexOf("has-siege") !== -1, "a besieged colony's hex is tagged on the map");
  ok(html.indexOf("siege-outline") !== -1, "the map draws the siege outline");
  ok(html.indexOf("siege-badge") !== -1, "the map draws the breach chip");
  ok(/aria-label="[^"]*under siege by [^"]*percent/.test(html),
    "the hex label reads the siege out loud");
}

/* ---------- run ---------- */

function main() {
  const tests = [
    testRelations,
    testColonyOwnership,
    testColonyDefense,
    testSiegeTick,
    testSiegePreview,
    testCoverageLiftsSiege,
    testSiegeDecay,
    testAttrition,
    testCapitalFalls,
    testPlayerTakesRivalWorld,
    testRazeMode,
    testRivalCapitalReassignment,
    testAiSiegeAwareness,
    testDecisionTrace,
    testSaveRoundTrip,
    testRivalSiegeFog,
    testSiegeCard,
    testSiegeMap
  ];
  tests.forEach(function (test) {
    test();
  });
  console.log("siege harness: " + checks + " checks passed");
}

try {
  main();
} catch (error) {
  console.error("siege harness: FAILED after " + checks + " checks");
  console.error(error);
  process.exit(1);
}
