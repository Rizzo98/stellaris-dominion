#!/usr/bin/env node
/* ============================================================
   AI HARNESS — the rival state machine's intent layer
   The app intentionally has no build step, so this harness loads the
   classic browser scripts in a Node VM with tiny UI stubs. Run it with:

       node tests/ai-harness.js

   It covers the five postures as utilities, the softmax that turns them
   into odds, the state roll, target quality, the memory of losses and the
   grudge it feeds, the withdrawal of a losing raid, the per-empire raid
   budget, the stronghold cap, outward colonisation, the research tiers and
   the destroyer they unlock, the yards and gates a power raises, the
   AI-vs-AI dispatch lines, the save round-trip and the two screens that read
   the decision trace.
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
  assert.strictEqual(actual, expected,
    message + " (got " + JSON.stringify(actual) + ", want " + JSON.stringify(expected) + ")");
  checks += 1;
}
function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    message + " (got " + actual + ", want " + expected + " +/- " + tolerance + ")");
  checks += 1;
}
function includes(haystack, needle, message) {
  assert.ok(String(haystack).indexOf(needle) !== -1, message + " (missing " + needle + ")");
  checks += 1;
}
function excludes(haystack, needle, message) {
  assert.ok(String(haystack).indexOf(needle) === -1, message + " (found " + needle + ")");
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
    refreshOpenSheet: function () {},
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

/* The shipped AI numbers, restated here so a test that tunes one knob cannot
   leak into the next. */
const RIVAL_DEFAULTS = {
  enabled: true,
  minCount: 5,
  maxCount: 7,
  onePerRing: true,
  raidMinTurn: 4,
  raidLaneRange: 2,
  maxConcurrentRaids: 2,
  stateMinTurns: 2,
  stateMaxTurns: 4,
  softmax: 0.22,
  threatLaneRange: 1,
  weights: {
    grow: { base: 0.30, ships: 0.35, colonize: 0.30, bias: 0.10 },
    patrol: { base: 0.25, threat: 0.50, fleet: 0.15 },
    fortify: { base: 0.20, need: 0.35, threat: 0.30, ring: 0.15 },
    raid: { base: 0.55, target: 0.45, near: 1.35, campaign: 1.2, threatDamp: 0.6, grudge: 0.35 },
    regroup: { base: 0.20, damage: 0.50, wear: 0.15 }
  },
  raidCooldown: 3,
  raidMaxTurns: 10,
  retreatHull: 0.5,
  retreatSolo: 0.25,
  retreatRatio: 0.7,
  grudgeDecay: 0.94,
  grudgeSpan: 4,
  grudgeRaid: 0.8,
  grudgeWar: 0.5,
  strongholdCap: 1,
  strongholdPerRing: 0.5,
  colonyReach: 4,
  tech: {
    enabled: true,
    researchBase: 0.8,
    researchPerColony: 0.5,
    researchPerRing: 0.2,
    firstCost: 6,
    costGrowth: 1.7,
    startRing: 3,
    destroyerLevel: 3
  },
  works: {
    enabled: true,
    chance: 0.5,
    spaceportTurn: 6,
    gateTurn: 12,
    gateColonies: 2
  }
};

function resetConfig() {
  run("CONFIG.rivals = " + JSON.stringify(RIVAL_DEFAULTS) + ";");
  run("CONFIG.war.enabled = true; CONFIG.war.minTurn = 7; CONFIG.war.declareChance = 0.14;");
  run("CONFIG.war.redeclare = true; CONFIG.war.redeclareOpinion = 0; CONFIG.war.redeclareChance = 0.5;");
  run("CONFIG.diplomacy.enabled = true; CONFIG.diplomacy.offerChance = 0.16;");
}

function reset() {
  run("state = createInitialState(null); state.phase = 'actions'; state.ethic = 'militarist';");
  resetConfig();
  clearFleets();
}

/* A deterministic board: no hulls anywhere, so a test places exactly the
   ships its scenario needs. */
function clearFleets() {
  run("(function () {" +
    "  state.galaxy.sectors.forEach(function (sector) {" +
    "    sector.rivalFleets = {};" +
    "    sector.fleets = {};" +
    "  });" +
    "})()");
}

function clearStructures() {
  run("(function () {" +
    "  state.galaxy.sectors.forEach(function (sector) {" +
    "    Object.keys(sector.structures || {}).forEach(function (key) { delete sector.structures[key]; });" +
    "  });" +
    "})()");
}

function empireId(index) {
  return run("state.empires[" + (index || 0) + "].id");
}

function empireRef(index) {
  return "getEmpire('" + empireId(index) + "')";
}

/* The first empire the player's colonial frontier reaches, or a rim power
   with no targets at all. */
function empireWithTargets() {
  return run("(function () {" +
    "  for (var i = 0; i < state.empires.length; i += 1) {" +
    "    if (getEmpireRaidTargets(state.empires[i]).length) return state.empires[i].id;" +
    "  }" +
    "  return null;" +
    "})()");
}

function empireWithoutTargets() {
  return run("(function () {" +
    "  for (var i = 0; i < state.empires.length; i += 1) {" +
    "    if (!getEmpireRaidTargets(state.empires[i]).length) return state.empires[i].id;" +
    "  }" +
    "  return null;" +
    "})()");
}

function homeSystemId() {
  return run("state.systems.find(function (s) { return s.home; }).id");
}

/* A hostile player corvette on a hex of the given sector. */
function placePlayerShip(sectorId, key, hull) {
  return run("(function () {" +
    "  var sector = getSector('" + sectorId + "');" +
    "  var ship = createShip('corvette', { id: 'probe-player', owner: 'player', hull: " +
      (typeof hull === "number" ? hull : "undefined") + " });" +
    "  sector.fleets['" + key + "'] = [ship];" +
    "  return ship.id;" +
    "})()");
}

function placeRivalShip(empireIdValue, sectorId, key, hull) {
  const hullLine = typeof hull === "number" ? "ship.hull = " + hull + ";" : "";
  return run("(function () {" +
    "  var sector = getSector('" + sectorId + "');" +
    "  var empire = getEmpire('" + empireIdValue + "');" +
    "  var ship = createRivalShip(empire, false);" +
    "  " + hullLine +
    "  sector.rivalFleets['" + key + "'] = (sector.rivalFleets['" + key + "'] || []).concat(ship);" +
    "  return ship.id;" +
    "})()");
}

function playerHomeSectorId() {
  return run("state.systems.find(function (s) { return s.home; }).sectorId");
}

function targetSectorId() {
  return run("(function () {" +
    "  var e = getEmpire('" + empireWithTargets() + "');" +
    "  var target = getEmpireAttackTargets(e)[0];" +
    "  return target ? target.sectorId : null;" +
    "})()");
}

/* ---------- 1. the knobs ---------- */

function testConfig() {
  reset();
  ok(run("typeof getRivalsConfig() === 'object' && getRivalsConfig() !== null"),
    "the rivals config reads back");
  ["grow", "patrol", "fortify", "raid", "regroup"].forEach(function (group) {
    eq(run("typeof getRivalWeight('" + group + "', 'base', -1)"), "number",
      group + " has a base weight");
    ok(run("getRivalWeight('" + group + "', 'base', -1)") > 0, group + " base weight is positive");
  });
  eq(run("getRivalWeight('nope', 'base', 7)"), 7, "an unknown group falls back");
  eq(run("getRivalWeight('grow', 'nope', 9)"), 9, "an unknown key falls back");
  eq(run("getRivalWeight('grow', 'base', 7)"), 0.30, "a known weight is read from CONFIG");
  run("delete CONFIG.rivals.weights;");
  eq(run("getRivalWeight('grow', 'base', 7)"), 7, "a missing weights table falls back");
  resetConfig();
  ok(run("typeof CONFIG.rivals.softmax === 'number'"), "the softmax temperature is a number");
  ok(run("typeof CONFIG.rivals.threatLaneRange === 'number'"), "the threat scan range is configured");
}

/* ---------- 2. the five utilities ---------- */

function testUtilities() {
  reset();
  const id = empireWithTargets();
  ok(!!id, "the galaxy seeds a power within reach of the player");
  const ref = "getEmpire('" + id + "')";
  eq(run("Object.keys(getRivalStateUtilities(" + ref + ", getRivalStateContext(" + ref + "))).sort().join(',')"),
    "fortify,grow,patrol,raid,regroup",
    "all five postures are scored");
  ok(run("(function () { var e = " + ref + "; var u = getRivalStateUtilities(e, getRivalStateContext(e));" +
    " return Object.keys(u).every(function (k) { return typeof u[k] === 'number' && u[k] >= 0 && u[k] <= 1; }); })()"),
    "every utility is a number in 0..1");

  /* Grow: a fleet below its cap is a reason to grow; a full one is not. */
  const growEmpty = run("(function () { var e = " + ref + "; var c = getRivalStateContext(e);" +
    " c.fleetGap = 1; c.canColonize = true; return getRivalStateUtilities(e, c).grow; })()");
  const growFull = run("(function () { var e = " + ref + "; var c = getRivalStateContext(e);" +
    " c.fleetGap = 0; c.canColonize = false; return getRivalStateUtilities(e, c).grow; })()");
  ok(growEmpty > growFull, "a power short of hulls and room values growth more");

  /* Patrol and fortify read the border. */
  const calm = run("(function () { var e = " + ref + "; var c = getRivalStateContext(e);" +
    " c.threat = { power: 0, ratio: 0, distance: null, byId: {}, sectors: 0 };" +
    " return getRivalStateUtilities(e, c); })()");
  const pressed = run("(function () { var e = " + ref + "; var c = getRivalStateContext(e);" +
    " c.threat = { power: 12, ratio: 1, distance: 0, byId: {}, sectors: 1 };" +
    " return getRivalStateUtilities(e, c); })()");
  ok(pressed.patrol > calm.patrol, "a hostile fleet at the border raises patrol");
  ok(pressed.fortify > calm.fortify, "a hostile fleet at the border raises fortify");

  /* Fortify also wants a slot it has not filled. */
  const noRoom = run("(function () { var e = " + ref + "; var c = getRivalStateContext(e);" +
    " c.strongholds = [1, 2, 3, 4, 5]; c.strongholdCap = 1; return getRivalStateUtilities(e, c).fortify; })()");
  const room = run("(function () { var e = " + ref + "; var c = getRivalStateContext(e);" +
    " c.strongholds = []; c.strongholdCap = 1; return getRivalStateUtilities(e, c).fortify; })()");
  ok(room > noRoom, "a stronghold it has not raised yet is a reason to fortify");

  /* Raid is gated by everything the empire can see. The power needs a hull
     in the water before any of it can be about a raid. */
  run("(function () { var e = " + ref + ";" +
    " var sector = getSector(e.sectorId);" +
    " sector.rivalFleets[e.capitalKey] = [createRivalShip(e, false)]; })()");
  ok(run("getEmpireShipCount(" + ref + ")") > 0, "the power has a hull to send");
  const base = "var e = " + ref + "; var c = getRivalStateContext(e); c.raidReady = true;";

  eq(run("(function () {" + base + " c.targets = []; return getRivalStateUtilities(e, c).raid; })()"), 0,
    "no target means no raid");
  eq(run("(function () {" + base + " c.fleetCount = 0; return getRivalStateUtilities(e, c).raid; })()"), 0,
    "no fleet means no raid");
  eq(run("(function () {" + base + " c.raidReady = false; return getRivalStateUtilities(e, c).raid; })()"), 0,
    "a raid on cooldown cannot be chosen");
  eq(run("(function () {" + base + " c.sieging = true; return getRivalStateUtilities(e, c).raid; })()"), 1,
    "a siege under way pins the raid posture at full");

  const raidPlain = run("(function () {" + base + " c.sieging = false; return getRivalStateUtilities(e, c).raid; })()");
  ok(raidPlain > 0, "with a target and a fleet the raid posture is available");
  const raidGrudge = run("(function () {" + base +
    " c.sieging = false; c.grudge = { id: 'player', value: 4, grudge: 1 };" +
    " return getRivalStateUtilities(e, c).raid; })()");
  ok(raidGrudge > raidPlain, "a grudge makes a raid on that power likelier");
  const raidPressed = run("(function () {" + base +
    " c.sieging = false; c.threat = { power: 12, ratio: 1, distance: 0, byId: {}, sectors: 1 };" +
    " return getRivalStateUtilities(e, c).raid; })()");
  ok(raidPressed < raidPlain, "a border on fire keeps the raiders home");

  /* Archetype bias: a marauder wants the fight more than a builder does. */
  const marauder = run("(function () { var e = " + ref + ";" +
    " e.archetype = 'marauder'; e.aggression = 0.5;" +
    " var c = getRivalStateContext(e); c.raidReady = true; c.sieging = false;" +
    " return getRivalStateUtilities(e, c).raid; })()");
  const builder = run("(function () { var e = " + ref + ";" +
    " e.archetype = 'builder'; e.aggression = 0.5;" +
    " var c = getRivalStateContext(e); c.raidReady = true; c.sieging = false;" +
    " return getRivalStateUtilities(e, c).raid; })()");
  ok(marauder > builder, "a marauder values a raid more than a builder");
  reset();

  /* Regroup reads the hulls it has left. */
  const id2 = empireWithTargets();
  const ref2 = "getEmpire('" + id2 + "')";
  const healthy = run("(function () { var e = " + ref2 + "; var c = getRivalStateContext(e);" +
    " c.hullShare = 1; return getRivalStateUtilities(e, c).regroup; })()");
  const broken = run("(function () { var e = " + ref2 + "; var c = getRivalStateContext(e);" +
    " c.hullShare = 0.2; return getRivalStateUtilities(e, c).regroup; })()");
  ok(broken > healthy, "damaged hulls make a power regroup");

  /* A content power still has a posture available. */
  const idle = run("(function () { var e = " + ref2 + "; var c = getRivalStateContext(e);" +
    " c.fleetGap = 0; c.canColonize = false; return getRivalStateUtilities(e, c); })()");
  ok(idle.patrol > 0 && idle.grow > 0, "every posture keeps a floor");
}

/* ---------- 3. the softmax ---------- */

function testSoftmax() {
  reset();
  const even = run("getRivalStateOdds({ grow: 0.5, patrol: 0.5, fortify: 0.5, raid: 0.5, regroup: 0.5 }, 0.22)");
  const sum = Object.keys(even).reduce(function (total, key) { return total + even[key]; }, 0);
  near(sum, 1, 1e-9, "the odds are shares and sum to one");
  eq(Object.keys(even).length, 5, "every posture has odds");
  near(even.grow, 0.2, 1e-9, "five equal utilities are a fifth each");

  const skewed = run("getRivalStateOdds({ grow: 0.9, patrol: 0.2, fortify: 0.2, raid: 0.2, regroup: 0.2 }, 0.22)");
  ok(skewed.grow > skewed.patrol, "a better utility gets better odds");
  near(skewed.grow + 4 * skewed.patrol, 1, 1e-9, "the tied postures share what is left");

  const cold = run("getRivalStateOdds({ grow: 1, patrol: 0.5, fortify: 0, raid: 0, regroup: 0 }, 0.1)");
  const warm = run("getRivalStateOdds({ grow: 1, patrol: 0.5, fortify: 0, raid: 0, regroup: 0 }, 1)");
  ok(cold.grow > 0.85, "a low temperature commits to the best option");
  near(warm.grow, 1 / (1 + Math.exp(-0.5)), 0.001, "a high temperature flattens the live options");
  ok(cold.grow > warm.grow, "and the two temperatures really differ");

  /* Zero is a veto: a gated posture gets no odds at all. */
  eq(run("getRivalStateOdds({ grow: 1, patrol: 0.5, fortify: 0, raid: 0, regroup: 0 }, 1).raid"), 0,
    "a vetoed posture has no odds");
  eq(run("getRivalStateOdds({ grow: 1, patrol: 0.5, fortify: 0, raid: 0, regroup: 0 }, 1).fortify"), 0,
    "and neither do the other vetoed ones");
  near(run("1 - getRivalStateOdds({ grow: 1, patrol: 0.5, fortify: 0, raid: 0, regroup: 0 }, 1).grow"),
    run("getRivalStateOdds({ grow: 1, patrol: 0.5, fortify: 0, raid: 0, regroup: 0 }, 1).patrol"),
    1e-9, "the live options share the whole table");

  near(run("getRivalStateOdds({}, 0.22).grow"), 0.2, 1e-9, "an empty table is five equal postures");
  near(run("getRivalStateOdds({ grow: 0, patrol: 0, fortify: 0, raid: 0, regroup: 0 }, 0).grow"), 0.2, 1e-9,
    "a zero temperature is clamped instead of dividing by zero");
  ok(run("(function () { var o = getRivalStateOdds({ grow: -5, patrol: 2, fortify: 0, raid: 0, regroup: 0 }, 0.22);" +
    " return isFinite(o.grow) && o.grow >= 0 && o.patrol > o.grow; })()"),
    "a negative utility still yields finite odds");

  /* The draw only returns a posture with odds. */
  const drawn = run("(function () {" +
    "  var odds = { grow: 0, patrol: 0, fortify: 0, raid: 0, regroup: 1 };" +
    "  var out = {};" +
    "  for (var i = 0; i < 50; i += 1) { var id = pickRivalStateFromOdds(state.military.rng, odds); out[id] = (out[id] || 0) + 1; }" +
    "  return JSON.stringify(out); })()");
  eq(drawn, JSON.stringify({ regroup: 50 }), "a certain posture is always drawn");
  const spread = run("(function () {" +
    "  var odds = getRivalStateOdds({ grow: 0.1, patrol: 0, fortify: 0, raid: 0.9, regroup: 0 }, 0.3);" +
    "  var raids = 0;" +
    "  for (var i = 0; i < 400; i += 1) { if (pickRivalStateFromOdds(state.military.rng, odds) === 'raid') raids += 1; }" +
    "  return raids; })()");
  ok(spread > 120, "a posture with most of the odds is drawn most of the time");
}

/* ---------- 4. the state roll ---------- */

function testStateRoll() {
  reset();
  run("state.turn = 20;");
  const id = empireWithTargets();
  const ref = "getEmpire('" + id + "')";
  const picked = run("(function () { var e = " + ref + "; e.stateTurns = 0; return chooseRivalState(e); })()");
  ok(run("RIVAL_AI_STATE_ORDER.indexOf(" + JSON.stringify(picked) + ")") !== -1,
    "the roll picks a real state");
  const decision = run(ref + ".lastDecision");
  eq(decision.stateId, picked, "the trace names the state it picked");
  ok(typeof decision.reason === "string" && decision.reason.length > 0, "the trace carries a reason");
  ok(!!decision.odds && typeof decision.odds === "object", "the trace carries the odds");
  near(Object.keys(decision.odds).reduce(function (t, k) { return t + decision.odds[k]; }, 0), 1, 1e-9,
    "the recorded odds are shares");
  ok(!!decision.utilities && typeof decision.utilities.grow === "number", "the trace carries the utilities");
  ok(run("getEmpireIntentLabel(" + ref + ").indexOf('%')") !== -1, "the dossier label prints a percentage");
  eq(run("getEmpireIntentLabel(" + ref + ").split(' \u00b7 ').length <= 3"), true,
    "the label shows at most three postures");

  /* The draw never leaves the support of the distribution. */
  ok(run("(function () {" +
    "  var e = " + ref + "; var bad = 0; e.raidCooldownUntil = state.turn + 50;" +
    "  for (var i = 0; i < 120; i += 1) {" +
    "    var id = chooseRivalState(e);" +
    "    if (id === 'raid') bad += 1;" +
    "  }" +
    "  return bad === 0; })()"),
    "a power on raid cooldown never rolls a raid");

  /* A rim power with nowhere to go never raids either. */
  const rim = empireWithoutTargets();
  ok(!!rim, "the galaxy seeds a power with no reach");
  const rimRun = run("(function () {" +
    "  var e = getEmpire('" + rim + "'); var bad = 0; var last = null; e.raidCooldownUntil = 0;" +
    "  for (var i = 0; i < 80; i += 1) { if (chooseRivalState(e) === 'raid') { bad += 1; last = e.lastDecision; } }" +
    "  return { bad: bad, decision: last, targets: getEmpireRaidTargets(e).length }; })()");
  eq(rimRun.bad, 0, "a power with no target never rolls a raid");
  eq(rimRun.targets, 0, "and it really had no target to raid");

  /* A siege holds the raid posture at full utility. */
  ok(run("(function () {" +
    "  var e = " + ref + "; e.raidCooldownUntil = 0;" +
    "  var c = getRivalStateContext(e); c.sieging = true; c.raidReady = true; c.targets = [{ distance: 1 }];" +
    "  return getRivalStateUtilities(e, c).raid === 1; })()"),
    "a siege holds the raid posture at full utility");
}

/* ---------- 5. target quality ---------- */

function testTargetQuality() {
  reset();
  const id = empireWithTargets();
  const ref = "getEmpire('" + id + "')";
  const target = run("(function () { var e = " + ref + "; return getEmpireAttackTargets(e)[0]; })()");
  ok(!!target, "a power in reach has a target");
  ok(typeof target.value === "number" && target.value > 0, "a target carries what the world is worth");
  ok(typeof target.quality === "number" && target.quality > 0, "a target carries its quality");

  const soft = run("(function () { var e = " + ref + "; var t = getEmpireAttackTargets(e)[0];" +
    " var copy = Object.assign({}, t); copy.defence = 1; return getEmpireTargetQuality(e, copy); })()");
  const hard = run("(function () { var e = " + ref + "; var t = getEmpireAttackTargets(e)[0];" +
    " var copy = Object.assign({}, t); copy.defence = 30; return getEmpireTargetQuality(e, copy); })()");
  ok(soft > hard, "a softer world is a better target");

  const nearTarget = run("(function () { var e = " + ref + "; var t = getEmpireAttackTargets(e)[0];" +
    " var copy = Object.assign({}, t); copy.distance = 1; return getEmpireTargetQuality(e, copy); })()");
  const farTarget = run("(function () { var e = " + ref + "; var t = getEmpireAttackTargets(e)[0];" +
    " var copy = Object.assign({}, t); copy.distance = 6; return getEmpireTargetQuality(e, copy); })()");
  ok(nearTarget > farTarget, "a closer world is a better target");

  const rich = run("(function () { var e = " + ref + "; var t = getEmpireAttackTargets(e)[0];" +
    " var copy = Object.assign({}, t);" +
    " copy.system = Object.assign({}, t.system, { population: 40 });" +
    " return getEmpireTargetQuality(e, copy); })()");
  const poor = run("(function () { var e = " + ref + "; var t = getEmpireAttackTargets(e)[0];" +
    " var copy = Object.assign({}, t);" +
    " copy.system = Object.assign({}, t.system, { population: 1 });" +
    " return getEmpireTargetQuality(e, copy); })()");
  ok(rich > poor, "a richer world is a better target");

  const sieged = run("(function () { var e = " + ref + "; var t = getEmpireAttackTargets(e)[0];" +
    " var copy = Object.assign({}, t); copy.siege = true; return getEmpireTargetQuality(e, copy); })()");
  ok(sieged > target.quality, "a world already under siege is worth pressing");

  /* The grudge is a multiplier on the enemy that earned it. */
  run("(function () { var e = " + ref + "; e.memory.lossesBy['player'] = { n: 4, turn: state.turn }; })()");
  const hated = run("(function () { var e = " + ref + "; var t = getEmpireAttackTargets(e)[0];" +
    " return getEmpireTargetQuality(e, Object.assign({}, t, { enemyId: 'player' })); })()");
  const neutralQuality = run("(function () { var e = " + ref + "; var t = getEmpireAttackTargets(e)[0];" +
    " e.memory.lossesBy = {}; return getEmpireTargetQuality(e, Object.assign({}, t, { enemyId: 'player' })); })()");
  ok(hated > neutralQuality, "a grudge makes that enemy's worlds better targets");

  /* A colony's worth tracks its people. */
  const home = homeSystemId();
  ok(run("getColonyTargetValue(getSystem('" + home + "'))") > 0, "a player world is worth something");
  ok(run("(function () { var s = getSystem('" + home + "'); var a = getColonyTargetValue(s);" +
    " var copy = Object.assign({}, s, { population: s.population + 20 });" +
    " return getColonyTargetValue(copy) >= a; })()"),
    "a bigger population is worth no less");

  /* The campaign's enemy still sorts first: the front does not wander. */
  const pair = run("(function () {" +
    "  for (var i = 0; i < state.empires.length; i += 1) {" +
    "    var e = state.empires[i];" +
    "    var targets = getEmpireAttackTargets(e);" +
    "    for (var j = 0; j < targets.length; j += 1) {" +
    "      if (targets[j].enemyId !== 'player') return { empire: e.id, enemy: targets[j].enemyId };" +
    "    }" +
    "  }" +
    "  return null; })()");
  if (pair) {
    run("declareWar('" + pair.empire + "', '" + pair.enemy + "'); startCampaign(getEmpire('" + pair.empire + "'), '" + pair.enemy + "');");
    eq(run("getEmpireAttackTargets(getEmpire('" + pair.empire + "'))[0].enemyId"), pair.enemy,
      "the campaign enemy's worlds stay at the head of the list");
  } else {
    ok(true, "no rival-versus-rival target in this galaxy; campaign ordering is covered by the war harness");
  }
}

/* ---------- 6. memory and the grudge ---------- */

function testMemory() {
  reset();
  const id = empireId(0);
  const ref = "getEmpire('" + id + "')";
  eq(run("getEmpireGrudge(" + ref + ", 'player')"), 0, "a power that lost nothing holds no grudge");
  eq(run("getEmpireTopGrudge(" + ref + ")"), null, "and has nobody to blame");

  eq(run("recordEmpireLoss(" + ref + ", 'player')"), true, "a loss is recorded");
  eq(run(ref + ".memory.lossesBy.player.n"), 1, "the count starts at one");
  eq(run(ref + ".memory.lossesBy.player.turn"), run("state.turn"), "the loss is dated");
  eq(run(ref + ".memory.lastOutcome.kind"), "loss", "the outcome is remembered");
  eq(run("recordEmpireLoss(" + ref + ", '" + id + "')"), false, "a power cannot blame itself");
  eq(run("recordEmpireLoss(" + ref + ", null)"), false, "an unattributed loss is not remembered");

  run("state.turn = 10;");
  run("recordEmpireLoss(" + ref + ", 'player');");
  eq(run(ref + ".memory.lossesBy.player.n"), 2, "a second loss adds up");
  near(run("getEmpireGrudge(" + ref + ", 'player')"), 0.5, 1e-9, "two of four hulls is half a grudge");
  run("recordEmpireLoss(" + ref + ", 'player', 2);");
  near(run("getEmpireGrudge(" + ref + ", 'player')"), 1, 1e-9, "a colony loss is worth three hulls");
  eq(run("getEmpireGrudge(" + ref + ", 'player') <= 1"), true, "the grudge is clamped at one");

  /* Time forgives: the value decays from the turn of the last loss. */
  const before = run("getEmpireGrudgeRaw(" + ref + ", 'player')");
  run("state.turn = 40;");
  const after = run("getEmpireGrudgeRaw(" + ref + ", 'player')");
  ok(after < before, "an old grievance fades");
  ok(after > 0, "but never quite disappears");

  /* The worst offender wins, and ties break on the id. */
  run("state.turn = 50;");
  run("(function () { var e = " + ref + "; e.memory.lossesBy = {};" +
    " e.memory.lossesBy['emp-2'] = { n: 2, turn: 50 }; e.memory.lossesBy['emp-3'] = { n: 5, turn: 50 };" +
    " e.memory.lossesBy.player = { n: 2, turn: 50 }; })()");
  eq(run("getEmpireTopGrudge(" + ref + ").id"), "emp-3", "the worst offender is the one remembered");
  run("(function () { var e = " + ref + "; e.memory.lossesBy['emp-3'].n = 2; })()");
  eq(run("getEmpireTopGrudge(" + ref + ").id"), "emp-2", "a tie breaks on the id");

  /* The dossier label names the player and keeps a tally. */
  run("(function () { var e = " + ref + "; e.memory.lossesBy = { player: { n: 3, turn: state.turn } }; })()");
  eq(run("getEmpireGrudgeLabel(" + ref + ")"), "You \u00b7 3 hulls remembered",
    "the label reads a tally of three hulls");
  run("(function () { var e = " + ref + "; e.memory.lossesBy = { player: { n: 1, turn: state.turn } }; })()");
  eq(run("getEmpireGrudgeLabel(" + ref + ")"), "You \u00b7 1 hull remembered",
    "and a tally of one is singular");
  run("(function () { var e = " + ref + "; e.memory.lossesBy = { 'emp-2': { n: 2, turn: state.turn } }; })()");
  eq(run("getEmpireGrudgeLabel(" + ref + ")"), "an unknown power \u00b7 2 hulls remembered",
    "a power the player has not met is not named");
  run("(function () { var e = " + ref + "; e.memory.lossesBy = {}; })()");
  eq(run("getEmpireGrudgeLabel(" + ref + ")"), "", "no grudge prints nothing");

  /* A hull killed in combat writes the ledger, not only a test call. */
  reset();
  clearStructures();
  const victimId = empireId(1);
  const victim = "getEmpire('" + victimId + "')";
  const sectorId = run(victim + ".sectorId");
  const key = run(victim + ".capitalKey");
  run("(function () { var e = " + victim + "; e.memory.lossesBy = {}; })()");
  placePlayerShip(sectorId, key, 40);
  placeRivalShip(victimId, sectorId, key, 1);
  run("state.turn = 30; resolveMilitaryTurn();");
  eq(run("getEmpireShipCount(" + victim + ")"), 0, "the rival hull is destroyed");
  eq(run("(" + victim + ".memory.lossesBy.player || {}).n"), 1,
    "a hull lost to the player is written into the grudge");

  /* And a colony changing hands is the heaviest entry. */
  reset();
  run("trackWarCapture('player', '" + empireId(0) + "');");
  eq(run("getEmpire('" + empireId(0) + "').memory.lossesBy.player.n"), 3,
    "losing a colony is remembered as three hulls");
}

/* ---------- 7. the withdrawal ---------- */

function raiderFixture(empireIndex, hullShare) {
  const id = empireId(empireIndex);
  const ref = "getEmpire('" + id + "')";
  const sectorId = run(ref + ".sectorId");
  const key = run(ref + ".capitalKey");
  const targetSector = targetSectorId();
  placeRivalShip(id, sectorId, key, 1);
  placeRivalShip(id, sectorId, key, 1);
  run("(function () {" +
    "  var e = " + ref + ";" +
    "  var entries = getEmpireShipsWithPositions(e);" +
    "  entries.forEach(function (entry) {" +
    "    entry.ship.hull = Math.max(1, Math.floor(getShipHullMax(entry.ship) * " + hullShare + "));" +
    "    entry.ship.raidTargetSectorId = '" + targetSector + "';" +
    "    entry.ship.returnHome = false;" +
    "  });" +
    "})()");
  return { id: id, ref: ref, sectorId: sectorId, key: key, targetSector: targetSector };
}

function strongholdIn(sectorId) {
  run("(function () {" +
    "  var sector = getSector('" + sectorId + "');" +
    "  var key = hexKey(1, 1);" +
    "  sector.structures[key] = { type: 'stronghold', owner: 'player', underConstruction: false, hull: 12 };" +
    "})()");
}

function testRetreat() {
  reset();
  clearStructures();
  let fixture = raiderFixture(0, 0.45);
  run(fixture.ref + ".met = true;");
  strongholdIn(fixture.targetSector);
  eq(run("getEmpireRaiders(" + fixture.ref + ").length"), 2, "two raiders are in the field");
  const withdrawn = run("maybeRetreatRaiders(" + fixture.ref + ")");
  ok(withdrawn >= 1, "a losing raid comes home");
  eq(run("getEmpireRaiders(" + fixture.ref + ").length"), 0, "no raider is left in the field");
  eq(run("(" + fixture.ref + ".memory.lastOutcome || {}).kind"), "retreat",
    "the withdrawal is remembered as an outcome");
  eq(run(fixture.ref + ".raidCooldownUntil"), run("state.turn") + 3, "the withdrawal spends the raid budget");
  ok(run("state.military.log.some(function (row) { return String(row.text).indexOf('withdraws') !== -1; })"),
    "the withdrawal reaches the dispatch log");
  ok(run("(function () { var e = " + fixture.ref + ";" +
    " return getEmpireShipsWithPositions(e).every(function (entry) { return !entry.ship.raidTargetSectorId; }); })()"),
    "every hull has stopped raiding");

  /* A healthy group stays in the field. */
  reset();
  clearStructures();
  fixture = raiderFixture(0, 1);
  strongholdIn(fixture.targetSector);
  eq(run("maybeRetreatRaiders(" + fixture.ref + ")"), 0, "a healthy raid holds its ground");
  eq(run("getEmpireRaiders(" + fixture.ref + ").length"), 2, "and keeps its raiders");

  /* A single crippled hull breaks off with nothing shooting at it. */
  reset();
  clearStructures();
  fixture = raiderFixture(0, 0.1);
  eq(run("maybeRetreatRaiders(" + fixture.ref + ")"), 2, "a crippled group comes home anyway");

  /* The withdrawal is a posture change on the next tick, not only a flag. */
  reset();
  clearStructures();
  fixture = raiderFixture(0, 0.1);
  run("(function () { var e = " + fixture.ref + "; e.stateId = 'raid'; e.stateTurns = 9; })()");
  run("state.turn += 1; runRivalTurn();");
  ok(run(fixture.ref + ".stateId !== 'raid'"), "the tick answers the withdrawal with a new posture");
  ok(run(fixture.ref + ".raidCooldownUntil > state.turn"), "and the raid budget is spent");
}

/* ---------- 8. the raid budget ---------- */

function testRaidBudget() {
  reset();
  const id = empireId(0);
  const ref = "getEmpire('" + id + "')";
  run("state.turn = 3;");
  eq(run("isEmpireRaidReady(" + ref + ")"), false, "no raid before the opening turns are over");
  run("state.turn = 20; " + ref + ".raidCooldownUntil = 25;");
  eq(run("isEmpireRaidReady(" + ref + ")"), false, "a raid on cooldown is not ready");
  run(ref + ".raidCooldownUntil = 18;");
  eq(run("isEmpireRaidReady(" + ref + ")"), true, "the cooldown expires");
  eq(run("markRaidEnded(" + ref + ")"), true, "a raid can be closed");
  eq(run(ref + ".raidCooldownUntil"), 23, "closing it stamps the cooldown");
  eq(run(ref + ".raidEndedTurn"), 20, "and the turn it ended");

  /* The galaxy-wide cap still limits how many powers are in the field. */
  run("(function () {" +
    "  state.turn = 30;" +
    "  state.empires[0].raidCooldownUntil = 0;" +
    "  state.empires[1].raidCooldownUntil = 0;" +
    "  var a = getEmpire(state.empires[1].id); var b = getEmpire(state.empires[2].id);" +
    "  var sectorA = getSector(a.sectorId); var sectorB = getSector(b.sectorId);" +
    "  var shipA = createRivalShip(a, false); var shipB = createRivalShip(b, false);" +
    "  shipA.raidTargetSectorId = 'sec-core'; shipB.raidTargetSectorId = 'sec-core';" +
    "  sectorA.rivalFleets[a.capitalKey] = [shipA];" +
    "  sectorB.rivalFleets[b.capitalKey] = [shipB];" +
    "})()");
  eq(run("countActiveRaids()"), 2, "two powers are in the field");
  eq(run("isEmpireRaidReady(" + ref + ")"), false, "a third power waits its turn");
  eq(run("getRivalStateContext(getEmpire('" + empireId(1) + "')).raidReady"), true,
    "a power already in the field keeps its budget");
  eq(run("getRivalStateContext(" + ref + ").raidReady"), false,
    "a power waiting on the cap has no raid budget");

  /* A recall spends the budget; a recall with nothing to recall does not. */
  reset();
  run("state.turn = 25;");
  const quiet = empireId(2);
  eq(run("recallRaiders(getEmpire('" + quiet + "'))"), undefined, "a quiet recall returns nothing");
  eq(run("getEmpire('" + quiet + "').raidCooldownUntil"), null,
    "a power that never raided is not on cooldown");
	fixtureRecall();

  /* A new group starts the clock and clears the cooldown. */
  reset();
  clearStructures();
  run("state.turn = 12;");
  const raiderId = empireWithTargets();
  placeRivalShip(raiderId, run("getEmpire('" + raiderId + "').sectorId"),
    run("getEmpire('" + raiderId + "').capitalKey"), 1);
  run("(function () { var e = getEmpire('" + raiderId + "'); e.raidCooldownUntil = 40; e.stateId = 'raid'; })()");
  ok(run("launchRaid(getEmpire('" + raiderId + "'))"), "a raid can still be ordered by hand");
  eq(run("getEmpire('" + raiderId + "').raidBeganTurn"), 12, "the new group starts the raid clock");
  eq(run("getEmpire('" + raiderId + "').raidCooldownUntil"), 0, "and clears the cooldown it was waiting on");
  eq(run("getEmpireRaiders(getEmpire('" + raiderId + "')).length"), 1, "and a hull is really in the field");

  /* The raid has a maximum length, unless a siege is about to land. */
  reset();
  clearStructures();
  run("state.turn = 20;");
  const longId = empireWithTargets();
  placeRivalShip(longId, run("getEmpire('" + longId + "').sectorId"),
    run("getEmpire('" + longId + "').capitalKey"), 1);
  run("(function () { var e = getEmpire('" + longId + "'); e.stateId = 'raid'; })()");
  ok(run("launchRaid(getEmpire('" + longId + "'))"), "a long raid can be started");
  eq(run("retireLongRaids(getEmpire('" + longId + "'))"), false, "a fresh raid is not retired");
  run("state.turn = 40;");
  eq(run("retireLongRaids(getEmpire('" + longId + "'))"), true, "a raid that has run its course comes home");
  eq(run("getEmpireRaiders(getEmpire('" + longId + "')).length"), 0, "no raider is left out");
}

function fixtureRecall() {
  const id = empireId(3);
  const ref = "getEmpire('" + id + "')";
  const sectorId = run(ref + ".sectorId");
  placeRivalShip(id, sectorId, run(ref + ".capitalKey"), 1);
  run("(function () { var e = " + ref + "; var entry = getEmpireShipsWithPositions(e)[0];" +
    " entry.ship.raidTargetSectorId = 'sec-core'; })()");
  eq(run("getEmpireRaiders(" + ref + ").length"), 1, "a raider is in the field");
  run("recallRaiders(" + ref + ");");
  eq(run("getEmpireRaiders(" + ref + ").length"), 0, "the recall brings it home");
  ok(run(ref + ".raidCooldownUntil > state.turn"), "and the recall spends the budget");
}

/* ---------- 9. strongholds ---------- */

function testStrongholds() {
  reset();
  clearFleets();
  clearStructures();
  eq(run("getStrongholdCap(getEmpire('" + empireId(0) + "'))"),
    run("(function () { var e = getEmpire('" + empireId(0) + "');" +
      " return Math.max(1, Math.floor(1 + e.ring * 0.5)); })()"),
    "the stronghold cap follows the ring");
  eq(run("getStrongholdCap(getEmpire('" + empireId(0) + "')) >= 1"), true,
    "a near-core power holds at least one");
  run("CONFIG.rivals.strongholdCap = 1; CONFIG.rivals.strongholdPerRing = 0;");
  eq(run("getStrongholdCap(getEmpire('" + empireId(3) + "'))"), 1,
    "a flat cap can hold every power to one platform");
  reset();

  /* The platform goes over the capital first, then the lane port. */
  const id = run("(function () { for (var i = 0; i < state.empires.length; i += 1) {" +
    " if (getEmpire(state.empires[i].id).ring >= 2) return state.empires[i].id; } return state.empires[0].id; })()");
  const ref = "getEmpire('" + id + "')";
  const spots = run("getStrongholdSpots(" + ref + ")");
  ok(spots.length > 0, "a power has somewhere to build");
  eq(spots[0], run(ref + ".capitalKey"), "the first platform covers the capital");
  ok(run("getStrongholdCap(" + ref + ") >= 2"), "an outer power holds more than one platform");
  run("(function () { var e = " + ref + "; e.minerals = 400; })()");
  run("(function () { var e = " + ref + "; e.stateId = 'fortify';" +
    " for (var i = 0; i < 200; i += 1) { maybeBuildStronghold(e); } })()");
  const built = run("getEmpireStrongholds(" + ref + ")");
  eq(built.length, run("getStrongholdCap(" + ref + ")"),
    "a power builds up to its cap and no further");
  ok(built.length > 1, "and a second platform is really raised");
  eq(new Set(built.map(function (entry) { return entry.sectorId + ":" + entry.key; })).size, built.length,
    "no hex holds two platforms");

  /* An occupied hex is never rebuilt on. */
  reset();
  clearStructures();
  const occupied = run("(function () { var e = getEmpire('" + empireId(0) + "');" +
    " var sector = getSector(e.sectorId);" +
    " sector.structures[e.capitalKey] = { type: 'stronghold', owner: e.id, underConstruction: false, hull: 12 };" +
    " return getStrongholdSpots(e).indexOf(e.capitalKey); })()");
  eq(occupied, -1, "a hex that already holds a platform is skipped");
}

/* ---------- 10. outward colonisation ---------- */

function testColonisation() {
  reset();
  clearFleets();
  const id = empireId(0);
  const ref = "getEmpire('" + id + "')";
  const candidates = run("getColonizableSystems(" + ref + ")");
  ok(candidates.length > 0, "the home sector has room to settle");
  eq(run("getColonizableSystems(" + ref + ").every(function (s) { return s.sectorId === " + ref + ".sectorId; })"),
    true, "every candidate is in the power's own sector");
  eq(run("getColonizableSystems(" + ref + ").every(function (s) { return !s.owner && !s.colonized; })"),
    true, "and nobody owns it yet");

  /* The list is ordered outward from the empire's own worlds. */
  ok(run("(function () {" +
    "  var e = " + ref + ";" +
    "  var list = getColonizableSystems(e);" +
    "  function reach(system) {" +
    "    var best = Infinity;" +
    "    e.systems.forEach(function (ownedId) {" +
    "      var owned = getSystem(ownedId);" +
    "      if (!owned || owned.owner !== e.id) return;" +
    "      best = Math.min(best, hexDistance(owned.row, owned.col, system.row, system.col));" +
    "    });" +
    "    return best;" +
    "  }" +
    "  return reach(list[0]) <= reach(list[list.length - 1]); })()"),
    "the nearest ground comes first");

  /* A short reach still yields a candidate: growth never freezes. */
  run("CONFIG.rivals.colonyReach = 0;");
  ok(run("getColonizableSystems(" + ref + ").length") > 0,
    "a power with nothing inside its reach still finds the nearest system");
  run("CONFIG.rivals.colonyReach = 4;");

  /* The settlement takes the head of the list. */
  const expected = run("getColonizableSystems(" + ref + ")[0].id");
  run("(function () { var e = " + ref + "; e.minerals = 400; })()");
  const founded = run("(function () {" +
    "  var e = " + ref + ";" +
    "  var before = getEmpireColonyCount(e);" +
    "  for (var i = 0; i < 400; i += 1) {" +
    "    if (getEmpireColonyCount(e) > before) return true;" +
    "    maybeColonize(e);" +
    "  }" +
    "  return false; })()");
  ok(founded, "colonisation eventually happens");
  eq(run(ref + ".systems.indexOf('" + expected + "') !== -1"), true,
    "the colony is planted on the nearest system, not a random one");
}

/* ---------- 11. the save round-trip ---------- */

function testSave() {
  reset();
  const id = empireId(0);
  const ref = "getEmpire('" + id + "')";
  run("state.turn = 14;");
  run("recordEmpireLoss(" + ref + ", 'player');");
  run("recordEmpireLoss(" + ref + ", 'player');");
  run("markRaidEnded(" + ref + ");");
  run(ref + ".techLevel = 4; " + ref + ".techPoints = 77.5;");
  run("state.turn = 16;");
  const save = run("JSON.stringify(createSaveSnapshot(state))");
  const restored = run("restoreSaveSnapshot(parseSaveText(" + JSON.stringify(save) + "))");
  ok(!!restored, "a snapshot restores");
  const empire = restored.empires.find(function (entry) { return entry.id === id; });
  ok(!!empire, "the power survives the round-trip");
  eq(empire.memory.lossesBy.player.n, 2, "the grudge keeps its count");
  eq(empire.memory.lossesBy.player.turn, 14, "and the turn of the last loss");
  eq(empire.memory.lastOutcome.kind, "loss", "the last outcome survives");
  eq(empire.raidCooldownUntil, 17, "the raid cooldown survives");
  eq(empire.raidEndedTurn, 14, "and the turn the raid ended");
  eq(empire.techLevel, 4, "the hull tier survives");
  eq(empire.techPoints, 77.5, "and the banked research");

  /* A legacy entry was a bare number; a hand-edited one may be rubbish. */
  const legacy = run("JSON.parse(" + JSON.stringify(save) + ")");
  legacy.state.empires.forEach(function (entry) {
    if (entry.id !== id) return;
    entry.memory.lossesBy.player = 3;
    entry.memory.lossesBy["emp-2"] = { n: "rubbish" };
    entry.memory.lossesBy[entry.id] = { n: 4, turn: 2 };
    entry.techLevel = 99;
    entry.techPoints = "rubbish";
  });
  const repaired = run("restoreSaveSnapshot(" + JSON.stringify(legacy) + ")");
  const fixed = repaired.empires.find(function (entry) { return entry.id === id; });
  eq(fixed.memory.lossesBy.player.n, 3, "a bare number is read as a count");
  eq(fixed.memory.lossesBy.player.turn, 1, "and dated to the opening turn");
  eq(fixed.memory.lossesBy["emp-2"], undefined, "a rubbish entry is dropped");
  eq(fixed.memory.lossesBy[id], undefined, "a power cannot blame itself in a save either");
  eq(fixed.techLevel, 5, "a hand-edited tier is clamped to the table");
  eq(fixed.techPoints, 0, "and a rubbish research balance is dropped");

  /* The decision trace is data, so the dossier can read it after a load. */
  reset();
  run("state.turn = 20;");
  run("(function () { var e = getEmpire('" + empireId(0) + "'); e.stateTurns = 0; runRivalTurn(); })()");
  const trace = run("JSON.stringify(createSaveSnapshot(state))");
  const reloaded = run("restoreSaveSnapshot(parseSaveText(" + JSON.stringify(trace) + "))");
  const keeper = reloaded.empires.find(function (entry) { return entry.id === empireId(0); });
  ok(!!keeper.lastDecision && !!keeper.lastDecision.odds, "the intent odds survive a save");
}

/* ---------- 12. the screens ---------- */

function testScreens() {
  reset();
  run("state.turn = 20;");
  const id = empireWithTargets();
  const ref = "getEmpire('" + id + "')";
  run("(function () { var e = " + ref + "; e.met = true; e.stateTurns = 0; runRivalTurn(); })()");
  run("(function () { var e = " + ref + "; e.memory.lossesBy.player = { n: 3, turn: state.turn }; })()");
  /* A hostile hull in its home sector is what the border row reports. */
  placePlayerShip(run(ref + ".sectorId"), run(ref + ".capitalKey"), 20);
  const html = run("rivalSheetHTML(" + ref + ")");
  includes(html, "THREAT PROFILE", "the dossier still opens with its profile");
  includes(html, "Hull tech", "the dossier prints the power's hull tier");
  /* A yard in its home sector is a row on the dossier, not only a map icon. */
  run("(function () { var e = " + ref + "; var s = getSector(e.sectorId); " +
    "s.structures[e.capitalKey] = { type: 'spaceport', owner: e.id, underConstruction: false, startedTurn: 1 }; })()");
  const worksHtml = run("rivalSheetHTML(" + ref + ")");
  includes(worksHtml, "Orbital works", "the dossier prints the power's yards and gates");
  includes(worksHtml, "1 yard", "and counts them");
  excludes(worksHtml, "undefined", "the works row prints no undefined");
  includes(html, "Intent odds", "the dossier prints the odds behind the last roll");
  includes(html, "Border watch", "the dossier prints what the power can see at its border");
  includes(html, "Grudge", "the dossier prints who the power blames");
  includes(html, "You \u00b7 3 hulls remembered", "and the tally of hulls it holds against the player");
  excludes(html, "undefined", "the dossier never prints undefined");

  /* A power with no border pressure and no grudge prints neither row. */
  reset();
  run("state.turn = 20;");
  const quiet = empireWithoutTargets();
  run("(function () { var e = getEmpire('" + quiet + "'); e.met = true; e.stateTurns = 0; runRivalTurn(); })()");
  const quietHtml = run("rivalSheetHTML(getEmpire('" + quiet + "'))");
  includes(quietHtml, "Intent odds", "a quiet power still shows its odds");
  excludes(quietHtml, "Grudge", "and shows no grudge it does not hold");
  excludes(quietHtml, "undefined", "a quiet dossier prints no undefined either");

  /* The decision trace label joins the activity and the reason. */
  ok(run("getEmpireDecisionLabel(getEmpire('" + quiet + "')).length") > 0,
    "the dossier label joins the trace");
}

/* ---------- 13. technology tiers ---------- */

function testTechTiers() {
  reset();
  const id = empireId(0);
  const ref = "getEmpire(" + JSON.stringify(id) + ")";
  /* Technology is positional: ring-3 powers open one tier ahead. */
  ok(run("state.empires.every(function (e) { return getRivalTechLevel(e) === (e.ring >= 3 ? 1 : 0); })"),
    "outer powers open the game one tier ahead");
  eq(run("getRivalTechThreshold(0)"), 0, "the opening tier is free");
  ok(run("getRivalTechThreshold(2) > getRivalTechThreshold(1)"),
    "each tier costs more banked research than the one before");
  ok(run("getRivalTechResearch(" + ref + ") > 0"), "a power banks research every turn");
  eq(run("getRivalShipUpgrades(" + ref + ").power >= 0"), true, "a tier maps onto refit levels");

  /* A banked balance buys the next tier and refits the standing fleet. */
  const sectorId = run(ref + ".sectorId");
  const key = run(ref + ".capitalKey");
  placeRivalShip(id, sectorId, key);
  run("state.military.rng = function () { return 0; };");
  run(ref + ".techLevel = 2; " + ref + ".techPoints = getRivalTechThreshold(3) - 0.01;");
  eq(run("isRivalHullUnlocked(" + ref + ", 'destroyer')"), false,
    "the destroyer is locked before its tier");
  eq(run("maybeAdvanceRivalTech(" + ref + ")"), 1, "banked research buys the next tier");
  eq(run("getRivalTechLevel(" + ref + ")"), 3, "the power reaches the destroyer tier");
  eq(run("isRivalHullUnlocked(" + ref + ", 'destroyer')"), true,
    "the destroyer opens with that tier");
  eq(run("getEmpireShips(" + ref + ")[0].type"), "destroyer",
    "its flagship is rebuilt on the new keel");
  eq(run("getShipPower(getEmpireShips(" + ref + ")[0])"), 11,
    "the new hull carries the tier refits (8 + 3 power)");
  eq(run("getShipHullMax(getEmpireShips(" + ref + ")[0])"), 16,
    "and the armour (9 + 7 hull)");
  const summary = run("getRivalTechSummary(" + ref + ")");
  eq(summary.level, 3, "the summary reads the tier");
  eq(summary.destroyers, true, "and knows the destroyer is fielded");
  ok(summary.turns == null || summary.turns >= 1, "the next tier has an ETA");

  /* The player hull is locked the same way, by its own technology. */
  reset();
  eq(run("isShipUnlocked('corvette')"), true, "the corvette needs no research");
  eq(run("isShipUnlocked('destroyer')"), false, "the destroyer starts locked");
  eq(run("SHIP_TYPES.destroyer.requiresTech"), "destroyerHull", "and names its technology");
  run("state.tech.done.push('destroyerHull');");
  eq(run("isShipUnlocked('destroyer')"), true, "completing the technology opens the yard");
  eq(run("TECHS.destroyerHull.unlocksShip"), "destroyer",
    "the technology declares the hull it opens");
  eq(run("TECHS.destroyerPower1.requiresTech.join(',')"), "destroyerHull",
    "a destroyer refit waits for the hull itself");
  eq(run("TECHS.destroyerHull.group"), "destroyer", "the technology sits in the destroyer group");
}

/* ---------- 14. yards and gates ---------- */

function testWorks() {
  reset();
  run("state.turn = 20;");
  const id = empireId(0);
  const ref = "getEmpire(" + JSON.stringify(id) + ")";
  run(ref + ".minerals = 100;");
  eq(run("getEmpireSpaceports(" + ref + ").length"), 0, "a power opens with no yard");
  eq(run("getRivalWorkPlan(" + ref + ")"), "spaceport", "the first work is a yard");
  run("state.military.rng = function () { return 0; };");
  eq(run("maybeBuildWorks(" + ref + ")"), true, "the yard is ordered");
  const port = run("getEmpireSpaceports(" + ref + ")[0]");
  ok(!!port && port.structure.underConstruction === true, "the yard takes its build time");
  eq(port.key, run(ref + ".capitalKey"), "it goes at the capital");
  eq(run("getRivalWorkPlan(" + ref + ")"), null, "one yard is enough for the quota");

  /* A completed yard becomes the shipyard; a gate is the corridor. */
  run("(function () { var p = getEmpireSpaceports(" + ref + ")[0]; p.structure.underConstruction = false; })()");
  const yard = run("getRivalShipyard(" + ref + ")");
  eq(yard.key, port.key, "the completed yard is where hulls are laid down");
  eq(run("getEmpireRaidReach(" + ref + ")"), run("getRaidLaneRange()"),
    "a yard does not change raid reach");

  const second = run("(function () { var e = " + ref + "; var list = state.systems.filter(function (s) { return s.sectorId === e.sectorId && !s.owner; }); return list.length ? list[0].id : null; })()");
  ok(!!second, "the sector holds an unsettled system to claim");
  if (second) {
    run("(function () { getSystem(" + JSON.stringify(second) + ").owner = " + JSON.stringify(id) + "; " +
      ref + ".systems.push(" + JSON.stringify(second) + "); })()");
  }
  run(ref + ".minerals = 100;");
  eq(run("getRivalWorkPlan(" + ref + ")"), "gate", "a two-colony power wants a gate next");
  eq(run("maybeBuildWorks(" + ref + ")"), true, "the gate is ordered");
  eq(run("getEmpireGates(" + ref + ").length"), 1, "the gate is on the map");
  eq(run("getEmpireRaidReach(" + ref + ")"), run("getRaidLaneRange()"),
    "a gate under construction is not a corridor yet");
  run("(function () { var g = getEmpireGates(" + ref + ")[0]; g.structure.underConstruction = false; })()");
  eq(run("getEmpireRaidReach(" + ref + ")"), run("getRaidLaneRange()") + 1,
    "an operational gate extends raid reach by one lane");
  ok(run("getEmpireAttackTargets(" + ref + ").every(function (t) { return t.distance <= getEmpireRaidReach(" + ref + "); })"),
    "every target respects the gated reach");
  /* A yard heals the hulls docked on it, not only those at the capital. */
  const repairKey = run("(function () { var s = getSector(" + ref + ".sectorId); for (var r = 0; r < CONFIG.sector.rows; r += 1) { for (var c = 0; c < CONFIG.sector.cols; c += 1) { if (getStructureAt(r, c, s.id) || getSystemAtHex(r, c, s.id)) continue; return hexKey(r, c); } } return null; })()");
  ok(!!repairKey && repairKey !== run(ref + ".capitalKey"), "the sector holds a free hex away from the capital");
  placeRivalShip(id, run(ref + ".sectorId"), repairKey, 1);
  run("repairMilitaryUnits();");
  const damagedHull = "(function () { var s = getSector(" + ref + ".sectorId); return getShipHull(s.rivalFleets[" + JSON.stringify(repairKey) + "][0]); })()";
  eq(run(damagedHull), 1, "a damaged hull away from a yard does not heal");
  run("(function () { var s = getSector(" + ref + ".sectorId); s.structures[" + JSON.stringify(repairKey) + "] = { type: " + JSON.stringify("spaceport") + ", owner: " + JSON.stringify(id) + ", underConstruction: false, startedTurn: 1 }; })()");
  run("repairMilitaryUnits();");
  eq(run(damagedHull), 3, "a yard repairs the hull docked on it");
  ok(run("getRivalBuildReserve(" + ref + ") >= 0"), "the build reserve is readable");
}

/* ---------- 15. AI wars in the dispatch log ---------- */

function testWarLog() {
  reset();
  const idA = empireId(0);
  const idB = empireId(1);
  const refA = "getEmpire(" + JSON.stringify(idA) + ")";
  const refB = "getEmpire(" + JSON.stringify(idB) + ")";
  const names = run("({a: " + refA + ".name, b: " + refB + ".name})");
  const silent = run("(function () { " + refA + ".met = false; " + refB + ".met = false; state.military.log = []; return { ok: logRivalWar(" + refA + ", " + refB + ", 'war'), n: state.military.log.length }; })()");
  eq(silent.ok, false, "a war between two unknown powers is not printed");
  eq(silent.n, 0, "and files no dispatch");
  const one = run("(function () { " + refA + ".met = true; state.military.log = []; var ok = logRivalWar(" + refA + ", " + refB + ", 'war'); return { ok: ok, text: state.military.log[0].text, tone: state.military.log[0].tone }; })()");
  eq(one.ok, true, "a known aggressor reaches the log");
  eq(one.text, names.a + " declares war on a neighbouring power",
    "an uncharted target is not named");
  eq(one.tone, "war", "and the dispatch reads as a war");
  const two = run("(function () { " + refB + ".met = true; state.military.log = []; logRivalWar(" + refA + ", " + refB + ", 'war'); return state.military.log[0].text; })()");
  eq(two, names.a + " declares war on " + names.b, "two known powers are both named");
  const defender = run("(function () { " + refA + ".met = false; " + refB + ".met = true; state.military.log = []; logRivalWar(" + refA + ", " + refB + ", 'war'); return state.military.log[0].text; })()");
  eq(defender, names.b + " is attacked by an uncharted power",
    "a known defender is named even when the aggressor is not");
  const peace = run("(function () { state.military.log = []; var ok = logRivalWar(" + refA + ", " + refB + ", 'peace'); return { ok: ok, n: state.military.log.length }; })()");
  eq(peace.ok, false, "a peace with an unknown side is not guessed at");
  eq(peace.n, 0, "and files no dispatch");
}

/* ---------- run ---------- */

const suites = [
  ["config", testConfig],
  ["utilities", testUtilities],
  ["softmax", testSoftmax],
  ["state roll", testStateRoll],
  ["targets", testTargetQuality],
  ["memory", testMemory],
  ["retreat", testRetreat],
  ["raid budget", testRaidBudget],
  ["strongholds", testStrongholds],
  ["colonisation", testColonisation],
  ["save", testSave],
  ["screens", testScreens],
  ["tech tiers", testTechTiers],
  ["works", testWorks],
  ["war log", testWarLog]
];

suites.forEach(function (entry) {
  const before = checks;
  entry[1]();
  console.log("  " + entry[0] + ": " + (checks - before) + " checks");
});

console.log("ai harness: " + checks + " checks passed");
