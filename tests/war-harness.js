#!/usr/bin/env node
/* ============================================================
   WAR HARNESS — who may fight whom, and wars between rival powers
   The app intentionally has no build step, so this harness loads the
   classic browser scripts in a Node VM with tiny UI stubs. Run it with:

       node tests/war-harness.js

   It covers the combat engagement gate (neutral neighbours do not shoot),
   target selection across every empire, declarations and peace, campaigns,
   fog on AI-vs-AI dispatches, the dossier and rival card, and the save
   round-trip for the diplomacy state.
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
  "js/game/military-actions.js",
  "js/game/turn.js",
  "js/ui/dom.js",
  "js/ui/sheet-content.js",
  "js/ui/empire-view.js"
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
    els: { empireRivalList: { innerHTML: "" } },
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
  resetWarFixture();
}

/* Every test starts from the shipped war numbers, so one test that tunes a
   knob cannot leak into the next. */
function resetWarFixture() {
  run("(function () {" +
    "  CONFIG.war.enabled = true;" +
    "  CONFIG.war.minTurn = 7;" +
    "  CONFIG.war.declareChance = 0.14;" +
    "  CONFIG.war.declareCooldown = 8;" +
    "  CONFIG.war.maxConcurrent = 1;" +
    "  CONFIG.war.minFleetRatio = 0.85;" +
    "  CONFIG.war.peaceAfterTurns = 18;" +
    "  CONFIG.war.peaceChance = 0.3;" +
    "})()");
}

function clearFleets() {
  run("state.galaxy.sectors.forEach(function (s) { s.fleets = {}; s.rivalFleets = {}; })");
}
function homeId() {
  return run("state.systems.find(function (s) { return s.home; }).id");
}
function homeSector() {
  return run("state.systems.find(function (s) { return s.home; }).sectorId");
}
function empireId(index) {
  return run("state.empires[" + (index || 0) + "].id");
}
function empireName(id) {
  return run("getEmpire(" + JSON.stringify(id) + ").name");
}
function empireShort(id) {
  return run("getEmpire(" + JSON.stringify(id) + ").short");
}
function emptyHex(sectorId) {
  return run("(function () {" +
    "  for (let r = 0; r < CONFIG.sector.rows; r += 1) {" +
    "    for (let c = 0; c < CONFIG.sector.cols; c += 1) {" +
    "      if (getSystemAtHex(r, c, " + JSON.stringify(sectorId) + ")) continue;" +
    "      if (getStructureAt(r, c, " + JSON.stringify(sectorId) + ")) continue;" +
    "      const key = hexKey(r, c);" +
    "      const sector = getSector(" + JSON.stringify(sectorId) + ");" +
    "      if ((sector.fleets[key] || []).length) continue;" +
    "      if ((sector.rivalFleets[key] || []).length) continue;" +
    "      return { row: r, col: c, key: key };" +
    "    }" +
    "  }" +
    "  return null;" +
    "})()");
}
function placeRivalShip(ownerId, sectorId, row, col, id, hull) {
  run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(sectorId) + ");" +
    "  const key = hexKey(" + row + ", " + col + ");" +
    "  const ship = createShip('corvette', { id: " + JSON.stringify(id || "war-ship") +
    ", owner: " + JSON.stringify(ownerId) + ", hull: " + (hull || 5) + " });" +
    "  sector.rivalFleets[key] = (sector.rivalFleets[key] || []).concat(ship);" +
    "  return ship;" +
    "})()");
}
function placePlayerShip(sectorId, row, col, id) {
  run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(sectorId) + ");" +
    "  const key = hexKey(" + row + ", " + col + ");" +
    "  const ship = createShip('corvette', { id: " + JSON.stringify(id || "war-player") + " });" +
    "  sector.fleets[key] = (sector.fleets[key] || []).concat(ship);" +
    "})()");
}
function hullOf(sectorId, key, id) {
  return run("(function () {" +
    "  const fleet = (getSector(" + JSON.stringify(sectorId) + ").rivalFleets[" + JSON.stringify(key) + "] || []);" +
    "  const ship = fleet.find(function (s) { return s.id === " + JSON.stringify(id) + "; });" +
    "  return ship ? getShipHull(ship) : null;" +
    "})()");
}
function reachablePair() {
  return run("(function () {" +
    "  for (let i = 0; i < state.empires.length; i += 1) {" +
    "    for (let j = 0; j < state.empires.length; j += 1) {" +
    "      if (i === j) continue;" +
    "      const d = getEmpireColonyLaneDistance(state.empires[i], state.empires[j]);" +
    "      if (d != null && d <= getRaidLaneRange()) {" +
    "        return { a: state.empires[i].id, b: state.empires[j].id, distance: d };" +
    "      }" +
    "    }" +
    "  }" +
    "  return null;" +
    "})()");
}
/* The declaration roll is capped at 95% by design, so a test that wants a
   certain war retries at the same turn instead of hoping. Gates that fail
   before the roll (turn, cooldown, limit, strength) consume nothing, so a
   retry never mutates state it should not. */
function tryDeclare(empireExpr, attempts) {
  const tries = Math.max(1, attempts || 30);
  for (let i = 0; i < tries; i += 1) {
    if (run("maybeDeclareRivalWar(" + empireExpr + ")")) return true;
  }
  return false;
}

function atWarLogTones() {
  return run("state.military.log.filter(function (e) { return e.tone === 'war'; }).length");
}
function rivalLogTones() {
  return run("state.military.log.filter(function (e) { return e.tone === 'rival'; }).length");
}

/* ---------- the engagement gate ---------- */

function testEngagementGate() {
  reset();
  const first = empireId(0);
  const second = empireId(1);
  eq(run("canSidesEngage('player', '" + first + "')"), true,
    "the player and a rival may fight at the standing war");
  eq(run("canSidesEngage('" + first + "', '" + second + "')"), false,
    "two neutral rivals may not fight");
  eq(run("declareWar('" + first + "', '" + second + "')"), true, "a war can be declared");
  eq(run("canSidesEngage('" + first + "', '" + second + "')"), true,
    "an aggressor may engage its enemy");
  eq(run("canSidesEngage('" + second + "', '" + first + "')"), true,
    "engagement reads the same from the defender's side");
  eq(run("makePeace('" + first + "', '" + second + "')"), true, "a peace can be made");
  eq(run("canSidesEngage('" + first + "', '" + second + "')"), false,
    "peace ends engagement both ways");
  eq(run("canSidesEngage('" + first + "', '" + first + "')"), false,
    "a hull never engages its own side");
  /* A side with no empire record keeps the pre-relations rule, so a
     hand-edited save or an old test stub still fights. */
  eq(run("canSidesEngage('" + first + "', 'ghost-power')"), true,
    "an owner with no empire record still counts as hostile");
  eq(run("canSidesEngage('player', 'ghost-power')"), true,
    "an unknown owner is hostile to the player too");
  eq(run("canSidesEngage('player', 'player')"), false, "the player is one side");
}

/* ---------- combat honours the relation table ---------- */

function testCombatRespectsRelations() {
  reset();
  clearFleets();
  const first = empireId(0);
  const second = empireId(1);
  const sectorId = homeSector();
  const hex = emptyHex(sectorId);
  ok(!!hex, "found an empty hex for the stand-off");
  placeRivalShip(first, sectorId, hex.row, hex.col, "calm-a");
  placeRivalShip(second, sectorId, hex.row, hex.col, "calm-b");

  run("resolveMilitaryTurn()");
  eq(hullOf(sectorId, hex.key, "calm-a"), 5, "a neutral neighbour is not shot at");
  eq(hullOf(sectorId, hex.key, "calm-b"), 5, "the neutral neighbour does not shoot either");

  run("declareWar('" + first + "', '" + second + "')");
  run("resolveMilitaryTurn()");
  eq(hullOf(sectorId, hex.key, "calm-a"), 3, "an enemy fires once war is declared");
  eq(hullOf(sectorId, hex.key, "calm-b"), 3, "the exchange is mutual");

  /* The player's own war is untouched by a rival peace. */
  clearFleets();
  const hex2 = emptyHex(sectorId);
  placeRivalShip(first, sectorId, hex2.row, hex2.col, "player-target");
  placePlayerShip(sectorId, hex2.row, hex2.col, "player-ship");
  run("resolveMilitaryTurn()");
  eq(hullOf(sectorId, hex2.key, "player-target"), 3, "the standing war with the player still fights");
  eq(run("getShipHull(getSector(" + JSON.stringify(sectorId) + ").fleets[" +
    JSON.stringify(hex2.key) + "].find(function (s) { return s.id === 'player-ship'; }))"), 3,
    "the player takes return fire");

  /* An alliance is not an enemy, whatever the fleet posture says. */
  clearFleets();
  const hex3 = emptyHex(sectorId);
  run("setEmpireRelation(getEmpire('" + first + "'), 'player', 'ally', { opinion: 20 })");
  placeRivalShip(first, sectorId, hex3.row, hex3.col, "ally-ship");
  placePlayerShip(sectorId, hex3.row, hex3.col, "ally-player");
  run("resolveMilitaryTurn()");
  eq(hullOf(sectorId, hex3.key, "ally-ship"), 5, "an ally is never shot at");
}

/* ---------- patrol acquisition honours the relations ---------- */

function testPatrolRespectsRelations() {
  reset();
  clearFleets();
  const first = empireId(0);
  const second = empireId(1);
  const sectorId = homeSector();
  const hex = emptyHex(sectorId);
  const neighbour = run("(function () {" +
    "  const ns = getNeighbors(" + hex.row + ", " + hex.col + ");" +
    "  for (let i = 0; i < ns.length; i += 1) {" +
    "    const n = ns[i];" +
    "    if (getSystemAtHex(n[0], n[1], " + JSON.stringify(sectorId) + ")) continue;" +
    "    if (getStructureAt(n[0], n[1], " + JSON.stringify(sectorId) + ")) continue;" +
    "    return n;" +
    "  }" +
    "  return null;" +
    "})()");
  ok(!!neighbour, "found a neighbouring hex for the patrol test");

  run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(sectorId) + ");" +
    "  const ship = createShip('corvette', { id: 'watch-a', owner: " + JSON.stringify(first) + ", patrol: true });" +
    "  setShipPatrolStation(ship, sector.id, hexKey(" + hex.row + ", " + hex.col + "));" +
    "  sector.rivalFleets[hexKey(" + hex.row + ", " + hex.col + ")] = [ship];" +
    "})()");
  placeRivalShip(second, sectorId, neighbour[0], neighbour[1], "stray-b");

  eq(run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(sectorId) + ");" +
    "  const ship = sector.rivalFleets[" + JSON.stringify(hex.key) + "][0];" +
    "  const station = { row: " + hex.row + ", col: " + hex.col + ", key: " + JSON.stringify(hex.key) + " };" +
    "  return findPatrolTarget(sector, ship, station, " + hex.row + ", " + hex.col + ");" +
    "})()"), null, "a neutral neighbour does not pull a patrol off station");

  /* The same rule decides who pins whom on the move. */
  eq(run("getEngagedPatrolAt('" + sectorId + "', " + hex.row + ", " + hex.col + ", " + JSON.stringify(second) + ")"), null,
    "a neutral patrol does not pin a shipment");

  run("declareWar('" + first + "', '" + second + "')");
  const target = run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(sectorId) + ");" +
    "  const ship = sector.rivalFleets[" + JSON.stringify(hex.key) + "][0];" +
    "  const station = { row: " + hex.row + ", col: " + hex.col + ", key: " + JSON.stringify(hex.key) + " };" +
    "  return findPatrolTarget(sector, ship, station, " + hex.row + ", " + hex.col + ");" +
    "})()");
  ok(!!target, "war puts the neighbour in the patrol's reach");
  eq(target.key, run("hexKey(" + neighbour[0] + ", " + neighbour[1] + ")"),
    "the patrol picks the hostile hex");
  ok(!!run("getEngagedPatrolAt('" + sectorId + "', " + hex.row + ", " + hex.col + ", " + JSON.stringify(second) + ")"),
    "a hostile patrol pins the hex");
  eq(run("getEngagedPatrolAt('" + sectorId + "', " + hex.row + ", " + hex.col + ", " + JSON.stringify(first) + ")"), null,
    "a patrol does not pin its own side");
}

/* ---------- attack targets ---------- */

function testAttackTargets() {
  reset();
  clearFleets();
  const first = empireId(0);
  const home = homeId();

  const playerTargets = run("getEmpireAttackTargets(getEmpire('" + first + "'))");
  const homeTarget = playerTargets.find(function (target) { return target.systemId === home; });
  if (run("getEmpireColonyLaneDistance(getEmpire('" + first + "'), getPlayerEmpire())") <= run("getRaidLaneRange()")) {
    ok(!!homeTarget, "a rival lists the player's colony as an attack target");
    eq(homeTarget.enemyId, "player", "the target names the colony's owner");
    eq(homeTarget.defence, run("getColonyDefense(getSystem('" + home + "'))"),
      "the target carries the defence an assault would face");
  }

  const pair = reachablePair();
  ok(!!pair, "the galaxy seeds at least one reachable pair of rivals");
  const enemyCapital = run("getEmpire('" + pair.b + "').capitalSystemId");
  eq(run("getEmpireAttackTargets(getEmpire('" + pair.a + "')).some(function (t) { return t.systemId === " +
    JSON.stringify(enemyCapital) + "; })"), false,
    "a neutral rival's capital is not an attack target");
  run("declareWar('" + pair.a + "', '" + pair.b + "')");
  eq(run("getEmpireAttackTargets(getEmpire('" + pair.a + "')).some(function (t) { return t.systemId === " +
    JSON.stringify(enemyCapital) + "; })"), true,
    "declaring war puts the enemy capital on the target list");
  eq(run("getEmpireAttackTargets(getEmpire('" + pair.a + "')).every(function (t) { return t.distance <= getRaidLaneRange(); })"), true,
    "no target sits outside the raid reach");
  eq(run("getEmpireAttackTargets(getEmpire('" + pair.a + "')).every(function (t) { return !!getColonyOwnerId(t.system); })"), true,
    "every target is a colony");

  /* The campaign keeps the front where it was chosen, even when a closer
     world of a different enemy appears. */
  const pick = run("pickEmpireAttackTarget(getEmpire('" + pair.a + "'))");
  ok(!!pick, "a war produces at least one target to pick");
  eq(pick.enemyId, pair.b, "the picked target belongs to the enemy");
  run("startCampaign(getEmpire('" + pair.a + "'), '" + pair.b + "')");
  const ordered = run("getEmpireAttackTargets(getEmpire('" + pair.a + "'))");
  eq(ordered[0].enemyId, pair.b, "the campaign enemy's worlds sort first");

  /* An empire with no reach has no targets at all. */
  eq(run("getEmpireAttackTargets(getEmpire('" + first + "'))").every(function (target) {
    return target.distance <= run("getRaidLaneRange()");
  }), true, "every listed target is inside the lane reach");
}

/* ---------- declarations ---------- */

function testWarDeclaration() {
  reset();
  /* The seeded fleets stay in place: the strength gate compares real power,
     and an empire with nothing left to defend is legitimately a target. */
  const pair = reachablePair();
  ok(!!pair, "found a pair of neighbours for the declaration test");
  /* The declaration test needs a power with more than one neighbour, so the
     "looks again after the cooldown" step has somebody left to attack. */
  const attackerId = run("(function () {" +
    "  for (let i = 0; i < state.empires.length; i += 1) {" +
    "    if (getRivalWarCandidates(state.empires[i]).length > 1) return state.empires[i].id;" +
    "  }" +
    "  return null;" +
    "})()");
  ok(!!attackerId, "found a power with two rival neighbours");
  const attacker = "getEmpire('" + attackerId + "')";

  /* The gates are checked before the roll, so a disabled galaxy stays calm. */
  run("CONFIG.war.enabled = false; CONFIG.war.declareChance = 1; CONFIG.war.minTurn = 0;");
  eq(run("maybeDeclareRivalWar(" + attacker + ")"), false, "wars can be switched off entirely");
  eq(run("getRivalWars(" + attacker + ").length"), 0, "a disabled war writes no relation");

  resetWarFixture();
  run("CONFIG.war.declareChance = 1; CONFIG.war.minFleetRatio = 0; CONFIG.war.declareCooldown = 0;");
  run("state.turn = 3;");
  eq(run("maybeDeclareRivalWar(" + attacker + ")"), false,
    "no power attacks before the opening turns are over");

  run("state.turn = 12;");
  run("CONFIG.war.minFleetRatio = 99;");
  eq(run("maybeDeclareRivalWar(" + attacker + ")"), false,
    "a power will not attack an overwhelmingly stronger neighbour");
  run("CONFIG.war.minFleetRatio = 0;");
  ok(tryDeclare(attacker), "a good opportunity becomes a war");
  const enemies = run("getRivalWars(" + attacker + ").map(function (e) { return e.id; })");
  eq(enemies.length, 1, "one war is enough to count against the limit");
  const enemyId = enemies[0];
  eq(run("getEmpireRelation(getEmpire('" + attackerId + "'), '" + enemyId + "').stance"), "war",
    "the aggressor records the war");
  eq(run("getEmpireRelation(getEmpire('" + enemyId + "'), '" + attackerId + "').stance"), "war",
    "the defender records the same war");
  eq(run("getEmpire('" + attackerId + "').warDeclaredTurn"), 12, "the declaration records its turn");
  const campaign = run("getEmpire('" + attackerId + "').campaign");
  ok(!!campaign, "the aggressor opens a campaign");
  eq(campaign.enemyId, enemyId, "the campaign names the enemy");
  eq(campaign.sinceTurn, 12, "the campaign dates from the declaration");
  eq(campaign.taken, 0, "a fresh campaign has taken nothing");
  eq(run("getEmpireCampaign(" + attacker + ") !== null"), true, "the campaign reads back while the war stands");

  /* The cooldown and the per-empire limit keep one power from fighting the
     whole galaxy at once. */
  eq(run("maybeDeclareRivalWar(" + attacker + ")"), false,
    "a power at its war limit declares no second war");
  run("state.turn = 13;");
  eq(run("maybeDeclareRivalWar(" + attacker + ")"), false, "the war limit holds across turns");
  run("CONFIG.war.maxConcurrent = 3; CONFIG.war.declareCooldown = 10;");
  eq(run("maybeDeclareRivalWar(" + attacker + ")"), false,
    "the declaration cooldown still applies under a wider limit");
  run("state.turn = 40;");
  ok(tryDeclare(attacker), "after the cooldown the power looks for another war");

  /* Fog: a declaration is not published until both powers are known. */
  reset();
  run("CONFIG.war.declareChance = 1; CONFIG.war.minFleetRatio = 0; CONFIG.war.declareCooldown = 0; state.turn = 20;");
  const quietPair = reachablePair();
  run("(function () { state.empires.forEach(function (e) { e.met = false; }); })()");
  const logBefore = run("state.military.log.length");
  run("maybeDeclareRivalWar(getEmpire('" + quietPair.a + "'))");
  eq(run("state.military.log.length"), logBefore,
    "an unseen declaration writes no dispatch");
  run("(function () { state.empires.forEach(function (e) { e.met = true; }); })()");
  eq(run("(function () { const e = getEmpire('" + quietPair.a + "'); const o = getEmpire(e.campaign.enemyId); return logRivalWar(e, o, 'war'); })()"), true,
    "a declaration between two known powers is published");
  eq(atWarLogTones(), 1, "the dispatch uses the war tone");
}

/* ---------- peace ---------- */

function testPeace() {
  reset();
  const pair = reachablePair();
  run("declareWar('" + pair.a + "', '" + pair.b + "')");
  run("startCampaign(getEmpire('" + pair.a + "'), '" + pair.b + "')");
  ok(!!run("getEmpire('" + pair.a + "').campaign"), "the war starts with a campaign");

  run("CONFIG.war.peaceAfterTurns = 2; CONFIG.war.peaceChance = 1; state.turn = 20;");
  eq(run("maybeEndRivalWars(getEmpire('" + pair.a + "'))"), 1, "a stalled war ends in peace");
  eq(run("getEmpireRelation(getEmpire('" + pair.a + "'), '" + pair.b + "').stance"), "neutral",
    "the aggressor records the peace");
  eq(run("getEmpireRelation(getEmpire('" + pair.b + "'), '" + pair.a + "').stance"), "neutral",
    "the defender records the peace");
  eq(run("getEmpire('" + pair.a + "').campaign"), undefined, "peace clears the campaign");
  eq(run("getEmpireCampaign(getEmpire('" + pair.a + "'))"), null, "a cleared campaign reads back empty");

  /* A power that is winning does not stop. */
  reset();
  run("declareWar('" + pair.a + "', '" + pair.b + "')");
  run("startCampaign(getEmpire('" + pair.a + "'), '" + pair.b + "'); getEmpire('" + pair.a + "').campaign.taken = 2;");
  run("CONFIG.war.peaceAfterTurns = 1; CONFIG.war.peaceChance = 1; state.turn = 30;");
  eq(run("maybeEndRivalWars(getEmpire('" + pair.a + "'))"), 0,
    "a campaign that is taking worlds keeps fighting");
  eq(run("getEmpireRelation(getEmpire('" + pair.a + "'), '" + pair.b + "').stance"), "war",
    "the war stands while it is winning");

  /* A beaten enemy has nothing left to defend, so its wars lapse at once. */
  run("(function () { const e = getEmpire('" + pair.b + "'); e.systems = []; e.capitalKey = null; })()");
  eq(run("maybeEndRivalWars(getEmpire('" + pair.a + "'))"), 1,
    "a power with no worlds left is granted peace");
  eq(run("getEmpireRelation(getEmpire('" + pair.a + "'), '" + pair.b + "').stance"), "neutral",
    "the war really ends");

  /* A campaign statistic: a world changing hands counts for both sides. */
  reset();
  run("declareWar('" + pair.a + "', '" + pair.b + "')");
  run("startCampaign(getEmpire('" + pair.a + "'), '" + pair.b + "'); startCampaign(getEmpire('" + pair.b + "'), '" + pair.a + "');");
  run("trackWarCapture('" + pair.a + "', '" + pair.b + "')");
  eq(run("getEmpire('" + pair.a + "').campaign.taken"), 1, "the winner counts the world it took");
  eq(run("getEmpire('" + pair.b + "').campaign.lost"), 1, "the loser counts the world it lost");
}

/* ---------- a power with nothing left ---------- */

function testRumpState() {
  reset();
  const pair = reachablePair();
  run("declareWar('" + pair.a + "', '" + pair.b + "')");
  run("(function () { const e = getEmpire('" + pair.a + "'); e.systems = []; e.capitalKey = null; e.met = false; })()");
  const before = run("state.military.log.length");
  eq(run("rivalDiplomacyTick(getEmpire('" + pair.a + "'))"), true,
    "the diplomacy tick notices a power with no colonies");
  eq(run("getEmpireRelation(getEmpire('" + pair.b + "'), '" + pair.a + "').stance"), "neutral",
    "its war against another power lapses");
  eq(run("getEmpireRelation(getEmpire('" + pair.a + "'), 'player').stance"), "war",
    "the war with the player stands: only the player can end it");
  eq(run("state.military.log.length"), before, "an unmet power's collapse is not published");
  eq(run("getEmpire('" + pair.a + "').lastAction"), "Lost its last colony",
    "the trace records what happened");
}

/* ---------- a war between two other powers reaches the log ---------- */

function testRivalWarLog() {
  reset();
  clearFleets();
  const first = empireId(0);
  const second = empireId(1);
  const sectorId = homeSector();
  run("declareWar('" + first + "', '" + second + "')");
  ok(run("sectorHasCharts('" + sectorId + "')"), "the home sector is charted");

  const hex = emptyHex(sectorId);
  placeRivalShip(first, sectorId, hex.row, hex.col, "kill-a");
  placeRivalShip(second, sectorId, hex.row, hex.col, "kill-b", 1);
  run("resolveMilitaryTurn()");
  eq(run("getEmpire('" + second + "').stats.losses"), 1, "the loser's loss counter moves");
  eq(run("getEmpire('" + first + "').stats.kills"), 1, "the winner's kill counter moves");
  eq(rivalLogTones(), 1, "a charted AI kill is published");
  const entry = run("state.military.log[state.military.log.length - 1]");
  eq(entry.empireId, first, "the dispatch names the victor");
  ok(entry.text.indexOf(empireName(first)) === 0, "the dispatch leads with the victor");

  /* Three kills in one turn must not flood the feed. */
  reset();
  clearFleets();
  run("declareWar('" + first + "', '" + second + "')");
  [[0, 0], [0, 2], [1, 1]].forEach(function (slot, index) {
    const spot = run("(function () {" +
      "  const key = hexKey(" + slot[0] + ", " + slot[1] + ");" +
      "  const sector = getSector(" + JSON.stringify(sectorId) + ");" +
      "  if (getSystemAtHex(" + slot[0] + ", " + slot[1] + ", " + JSON.stringify(sectorId) + ")) return null;" +
      "  if (getStructureAt(" + slot[0] + ", " + slot[1] + ", " + JSON.stringify(sectorId) + ")) return null;" +
      "  return { row: " + slot[0] + ", col: " + slot[1] + ", key: key };" +
      "})()");
    if (!spot) return;
    placeRivalShip(first, sectorId, spot.row, spot.col, "budget-a-" + index);
    placeRivalShip(second, sectorId, spot.row, spot.col, "budget-b-" + index, 1);
  });
  run("resolveMilitaryTurn()");
  eq(run("getEmpire('" + second + "').stats.losses"), 3, "all three hulls are destroyed");
  eq(rivalLogTones() <= 2, true, "the AI battle feed is capped per turn");

  /* An uncharted fight is not published, but it still counts. */
  reset();
  clearFleets();
  run("declareWar('" + first + "', '" + second + "')");
  const hiddenSector = run("getEmpire('" + first + "').sectorId");
  eq(run("sectorHasCharts('" + hiddenSector + "')"), false, "a rival home sector starts uncharted");
  const hiddenHex = emptyHex(hiddenSector);
  ok(!!hiddenHex, "found an empty hex in the rival's home sector");
  placeRivalShip(first, hiddenSector, hiddenHex.row, hiddenHex.col, "hidden-a");
  placeRivalShip(second, hiddenSector, hiddenHex.row, hiddenHex.col, "hidden-b", 1);
  const logBefore = run("state.military.log.length");
  run("resolveMilitaryTurn()");
  eq(run("state.military.log.length"), logBefore, "an uncharted AI kill writes no dispatch");
  eq(run("getEmpire('" + first + "').stats.kills"), 1, "the kill is still counted");
}

/* ---------- where a raid aims ---------- */

function testRaidFocus() {
  reset();
  clearFleets();
  const pair = reachablePair();
  const enemy = run("getEmpire('" + pair.b + "')");
  const capital = run("getSystem(" + JSON.stringify(enemy.capitalSystemId) + ")");

  ok(run("getRaidFocusKey(getEmpire('" + pair.a + "'), " + JSON.stringify(capital.sectorId) + ", 0, 0)") !==
    run("hexKey(" + capital.row + ", " + capital.col + ")"),
    "a neutral colony is not the focus of a raid");

  run("declareWar('" + pair.a + "', '" + pair.b + "')");
  eq(run("getRaidFocusKey(getEmpire('" + pair.a + "'), " + JSON.stringify(capital.sectorId) + ", 0, 0)"),
    run("hexKey(" + capital.row + ", " + capital.col + ")"),
    "the enemy colony becomes the raid focus");

  /* A neutral power's station in the same sector does not steal the focus. */
  const third = run("(function () { const used = ['" + pair.a + "', '" + pair.b + "']; return state.empires.filter(function (e) { return used.indexOf(e.id) === -1; })[0]; })()");
  ok(!!third, "the galaxy seeds a third power");
  run("(function () { const sector = getSector(" + JSON.stringify(capital.sectorId) + "); sector.structures[hexKey(3, 5)] = " +
    "{ type: 'stronghold', owner: '" + third.id + "', underConstruction: false, startedTurn: 1, hull: 10 }; })()");
  eq(run("getRaidFocusKey(getEmpire('" + pair.a + "'), " + JSON.stringify(capital.sectorId) + ", 0, 0)"),
    run("hexKey(" + capital.row + ", " + capital.col + ")"),
    "a neutral station is not a target");

  run("makePeace('" + pair.a + "', '" + pair.b + "')");
  run("(function () { const sector = getSector(" + JSON.stringify(capital.sectorId) + "); delete sector.structures[hexKey(3, 5)]; })()");
  eq(run("getRaidFocusKey(getEmpire('" + pair.a + "'), " + JSON.stringify(capital.sectorId) + ", 0, 0)"),
    run("hexKey(" + run("getSector(" + JSON.stringify(capital.sectorId) + ").entryRow") + ", " +
      run("getSector(" + JSON.stringify(capital.sectorId) + ").entryCol") + ")"),
    "with nothing hostile to aim at the raid falls back to the lane port");
}

/* ---------- fog ---------- */

function testFogGuards() {
  reset();
  clearFleets();
  const route = run("(function () {" +
    "  const target = getSector('" + homeSector() + "');" +
    "  const from = getSector(target.neighbors[0]);" +
    "  return { target: target.id, from: from.id, departure: getLandingHexFor(from, target.id) };" +
    "})()");
  const raider = empireId(0);
  run("(function () {" +
    "  const from = getSector('" + route.from + "');" +
    "  const ship = createShip('corvette', { id: 'spanish-raider', owner: '" + raider + "' });" +
    "  ship.raidTargetSectorId = '" + route.target + "';" +
    "  from.rivalFleets['" + route.departure + "'] = [ship];" +
    "})()");
  eq(run("getRaidWarningsForSector('" + route.target + "').length"), 1,
    "a hostile raider is forecast");
  run("setEmpireRelation(getEmpire('" + raider + "'), 'player', 'neutral')");
  eq(run("getRaidWarningsForSector('" + route.target + "').length"), 0,
    "a raid between other powers is not the player's warning");
  run("setEmpireRelation(getEmpire('" + raider + "'), 'player', 'war')");

  /* A siege that fades on an uncharted colony stays silent. */
  clearFleets();
  const pair = reachablePair();
  const enemy = run("getEmpire('" + pair.b + "')");
  const capital = run("getSystem(" + JSON.stringify(enemy.capitalSystemId) + ")");
  run("declareWar('" + pair.a + "', '" + pair.b + "')");
  placeRivalShip(pair.a, capital.sectorId, capital.row, capital.col, "fading-raider");
  run("state.turn += 1; resolveColonyAssaults()");
  ok(!!run("getSystem('" + capital.id + "').siege"), "the enemy colony is pressed");
  run("(function () { const sector = getSector(" + JSON.stringify(capital.sectorId) + "); delete sector.rivalFleets[hexKey(" +
    capital.row + ", " + capital.col + ")]; })()");
  const before = run("state.military.log.length");
  run("state.turn += 1; resolveColonyAssaults()");
  eq(run("getSystem('" + capital.id + "').siege"), undefined, "the siege fades when the fleet leaves");
  eq(run("state.military.log.length"), before, "a lift on an uncharted colony stays silent");
}

/* ---------- save ---------- */

function testSaveRoundTrip() {
  reset();
  const pair = reachablePair();
  run("declareWar('" + pair.a + "', '" + pair.b + "')");
  run("startCampaign(getEmpire('" + pair.a + "'), '" + pair.b + "'); getEmpire('" + pair.a + "').campaign.taken = 2;");
  run("getEmpire('" + pair.a + "').warDeclaredTurn = 9; state.turn = 12;");
  context.__warSave = run("JSON.stringify(createSaveSnapshot(state))");
  const restored = run("restoreSaveSnapshot(parseSaveText(__warSave))");
  const attacker = restored.empires.find(function (empire) { return empire.id === pair.a; });
  ok(!!attacker.campaign, "a campaign survives a save round-trip");
  eq(attacker.campaign.enemyId, pair.b, "the campaign enemy survives");
  eq(attacker.campaign.taken, 2, "the campaign tally survives");
  eq(attacker.warDeclaredTurn, 9, "the declaration turn survives");
  eq(attacker.relations[pair.b].stance, "war", "the war survives");
  const defender = restored.empires.find(function (empire) { return empire.id === pair.b; });
  eq(defender.relations[pair.a].stance, "war", "the defender's side of the war survives");

  /* A legacy save has no diplomacy fields: the run opens calm. */
  const legacy = run("(function () {" +
    "  const copy = JSON.parse(JSON.stringify(state));" +
    "  copy.empires.forEach(function (empire) { delete empire.campaign; delete empire.warDeclaredTurn; });" +
    "  return JSON.stringify(copy);" +
    "})()");
  context.__legacyWarSave = legacy;
  const legacyRestored = run("restoreSaveSnapshot({ format: 'stellar-dominion-save', version: SAVE_VERSION, state: JSON.parse(__legacyWarSave), rngStreams: {} })");
  ok(legacyRestored.empires.every(function (empire) {
    return empire.campaign === null && empire.warDeclaredTurn === null;
  }), "a legacy save opens with no phantom campaign");

  /* A corrupted campaign is dropped rather than trusted. */
  const broken = run("(function () {" +
    "  const copy = JSON.parse(JSON.stringify(state));" +
    "  copy.empires[0].campaign = { enemyId: copy.empires[0].id, taken: -4 };" +
    "  copy.empires[1].campaign = { enemyId: 'missing-power' };" +
    "  copy.empires[2].campaign = 'not an object';" +
    "  return JSON.stringify(copy);" +
    "})()");
  context.__brokenWarSave = broken;
  const brokenRestored = run("restoreSaveSnapshot({ format: 'stellar-dominion-save', version: SAVE_VERSION, state: JSON.parse(__brokenWarSave), rngStreams: {} })");
  eq(brokenRestored.empires[0].campaign, null, "a campaign against itself is dropped");
  eq(brokenRestored.empires[1].campaign.enemyId, "missing-power",
    "a campaign against a vanished power is kept but reads as ended");
  eq(brokenRestored.empires[2].campaign, null, "a campaign that is not an object is dropped");
  context.__brokenState = brokenRestored;
  run("state = __brokenState;");
  eq(run("getEmpireCampaign(getEmpire('" + brokenRestored.empires[1].id + "'))"), null,
    "a campaign against a vanished power resolves to nothing");
}

/* ---------- the dossier and the rival card ---------- */

function testUi() {
  reset();
  const pair = reachablePair();
  run("declareWar('" + pair.a + "', '" + pair.b + "')");
  run("startCampaign(getEmpire('" + pair.a + "'), '" + pair.b + "'); getEmpire('" + pair.a + "').campaign.taken = 1;");
  eq(run("getEmpireWarLabel(getEmpire('" + pair.a + "'))"), "",
    "an unmet enemy is not named on the card");
  run("getEmpire('" + pair.a + "').met = true;");
  eq(run("getEmpireWarLabel(getEmpire('" + pair.a + "'))"), "",
    "half a contact is not enough to name a war");
  run("getEmpire('" + pair.b + "').met = true;");
  eq(run("getEmpireWarLabel(getEmpire('" + pair.a + "'))"), empireShort(pair.b),
    "a known war names the enemy");

  /* dom.js resolves its node cache from the document, so the harness installs
     the one node the rival list writes to. */
  run("els.empireRivalList = { innerHTML: '' }; renderRivalList();");
  const card = run("els.empireRivalList.innerHTML");
  ok(card.indexOf("VS " + empireShort(pair.b)) !== -1, "the rival card shows the foreign war");

  const sheet = run("rivalSheetHTML(getEmpire('" + pair.a + "'))");
  ok(sheet.indexOf("Foreign wars") !== -1, "the dossier lists the foreign wars");
  ok(sheet.indexOf(empireName(pair.b)) !== -1, "the dossier names the enemy");
  ok(sheet.indexOf("Campaign") !== -1, "the dossier describes the campaign");
  ok(sheet.indexOf("1 world taken") !== -1, "the campaign row counts the worlds taken");
  ok(sheet.indexOf("Hulls destroyed") !== -1, "the dossier counts hulls destroyed");

  /* An unmet enemy never reaches the dossier. */
  reset();
  run("declareWar('" + pair.a + "', '" + pair.b + "')");
  run("(function () { state.empires.forEach(function (e) { e.met = false; }); })()");
  const quietSheet = run("rivalSheetHTML(getEmpire('" + pair.a + "'))");
  eq(quietSheet.indexOf(empireName(pair.b)), -1, "an unmet enemy is not named in the dossier");
}

/* ---------- a long run ---------- */

function testLongRun() {
  reset();
  run("CONFIG.war.minTurn = 4; CONFIG.war.declareChance = 0.5; CONFIG.war.minFleetRatio = 0;");
  for (let turn = 0; turn < 40; turn += 1) {
    run("state.turn += 1; runRivalTurn(); resolveMilitaryTurn();");
  }
  const wars = run("(function () {" +
    "  let n = 0;" +
    "  state.empires.forEach(function (a) {" +
    "    state.empires.forEach(function (b) {" +
    "      if (a.id !== b.id && getEmpireRelation(a, b.id).stance === 'war') n += 1;" +
    "    });" +
    "  });" +
    "  return n / 2;" +
    "})()");
  ok(wars >= 1, "a forty-turn run produces at least one war between rivals");
  ok(run("state.empires.every(function (e) { return RIVAL_AI_STATE_ORDER.indexOf(e.stateId) !== -1; })"),
    "every empire keeps a valid posture");
  ok(run("state.empires.every(function (e) { return !e.campaign || !!getEmpire(e.campaign.enemyId); })"),
    "no campaign points at a power that does not exist");
  ok(run("state.military.log.length <= CONFIG.military.logLimit"), "the dispatch log stays capped");
  ok(run("state.empires.some(function (e) { return (e.stats.kills || 0) + (e.stats.losses || 0) > 0; })") ||
     run("state.military.kills > 0"), "the run produces combat");
}

function main() {
  testEngagementGate();
  testCombatRespectsRelations();
  testPatrolRespectsRelations();
  testAttackTargets();
  testWarDeclaration();
  testPeace();
  testRumpState();
  testRivalWarLog();
  testRaidFocus();
  testFogGuards();
  testSaveRoundTrip();
  testUi();
  testLongRun();
  console.log("war harness: " + checks + " checks passed");
}

main();
