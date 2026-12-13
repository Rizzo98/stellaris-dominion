#!/usr/bin/env node
/* ============================================================
   DIPLOMACY HARNESS — offers, opinion, alliances and mutual defence
   The app intentionally has no build step, so this harness loads the
   classic browser scripts in a Node VM with tiny UI stubs. Run it with:

       node tests/diplomacy-harness.js

   It covers the offer inbox and its three-turn expiry, the opinion model
   (drift, shared enemies, alliance warmth), ceasefires decided by war
   weariness or a hopeless power gap, the answer receipts and notifications,
   the alliance gates and archetype bias, shared vision, allied colony
   coverage, mutual defence, the break conditions, the player actions, the
   save round-trip and the empire-tab/dossier surfaces.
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
  assert.strictEqual(actual, expected, message + " (got " + JSON.stringify(actual) + ", want " + JSON.stringify(expected) + ")");
  checks += 1;
}
function includes(haystack, needle, message) {
  assert.ok(String(haystack).indexOf(needle) !== -1, message + " (missing \"" + needle + "\")");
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
  resetConfig();
}

/* Every test starts from the shipped numbers, so one test that tunes a knob
   cannot leak into the next. */
function resetConfig() {
  run("(function () {" +
    "  const d = CONFIG.diplomacy;" +
    "  d.enabled = true;" +
    "  d.offerTurns = 3;" +
    "  d.maxOffers = 4;" +
    "  d.offerCooldown = 6;" +
    "  d.offerChance = 0.16;" +
    "  d.opinionBaseline = 0;" +
    "  d.opinionDrift = 1;" +
    "  d.opinionCommonEnemy = 4;" +
    "  d.opinionAlly = 2;" +
    "  d.opinionCeiling = 60;" +
    "  d.peaceChance = 0.15;" +
    "  d.peaceWeariness = 0.75;" +
    "  d.wearinessPerLoss = 0.1;" +
    "  d.peaceHopelessRatio = 1.5;" +
    "  d.peaceOverwhelmingRatio = 2.5;" +
    "  d.allyMinOpinion = 25;" +
    "  d.allyBreakOpinion = 5;" +
    "  d.allyJoinWarOpinion = 15;" +
    "  d.pressWindowTurns = 10;" +
    "  d.opinionCeasefire = 15;" +
    "  d.opinionCeasefireBroken = -30;" +
    "  d.opinionAlliance = 10;" +
    "  d.opinionAllianceBroken = -20;" +
    "  d.opinionRefused = -8;" +
    "  d.opinionIgnored = -5;" +
    "  d.sharedVision = true;" +
    "  d.allyDefense = true;" +
    "  CONFIG.rivals.raidLaneRange = 2;" +
    "  CONFIG.war.enabled = true;" +
    "  CONFIG.war.declareChance = 0.14;" +
    "  CONFIG.war.minTurn = 7;" +
    "})()");
}

/* ---------- fixtures ---------- */

function empireId(index) {
  return run("state.empires[" + (index || 0) + "].id");
}
function empireName(index) {
  return run("state.empires[" + (index || 0) + "].name");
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
function clearFleets() {
  run("state.galaxy.sectors.forEach(function (s) { s.fleets = {}; s.rivalFleets = {}; })");
}
function meet(id) {
  run("getEmpire('" + id + "').met = true;");
}
function meetAll() {
  run("state.empires.forEach(function (e) { e.met = true; });");
}
/* The one way a test stands up a power at a chosen standing with the player. */
function standing(id, stance, opinion) {
  run("setEmpireRelation(getEmpire('" + id + "'), 'player', " + JSON.stringify(stance) +
    ", { opinion: " + opinion + " })");
}
function relationOf(id) {
  return run("getEmpireRelation(getEmpire('" + id + "'), 'player')");
}
function accuse(id, stance) {
  assert.strictEqual(relationOf(id).stance, stance, "fixture: " + id + " should be " + stance);
}
/* An alliance stood up the way the game signs one: a standing, then the pact. */
function allyWith(id, opinion) {
  meet(id);
  standing(id, "neutral", opinion);
  run("formAlliance('" + id + "', 'player')");
}
function stubRng(value) {
  run("state.military.rng = function () { return " + value + "; };");
}
function placeRivalShip(empireId, row, col, sectorId, id, patrol) {
  run("(function () {" +
    "  const sector = getSector(" + JSON.stringify(sectorId) + ");" +
    "  const key = hexKey(" + row + ", " + col + ");" +
    "  const ship = createShip('corvette', { id: " + JSON.stringify(id) + ", owner: " + JSON.stringify(empireId) +
      ", patrol: " + (patrol ? "true" : "false") + " });" +
    "  sector.rivalFleets[key] = (sector.rivalFleets[key] || []).concat(ship);" +
    "})()");
}
function siegeOf(systemId) {
  return run("state.systems.find(function (s) { return s.id === " + JSON.stringify(systemId) + "; }).siege");
}
/* Put one player destroyer over the power's capital and a live siege on it.
   The starting player fleet stays home, so the power is outmatched but not
   annihilated; the capital siege is what makes the difference. */
function stageCapitalSiege(id, progress) {
  run("(function () {" +
    "  const empire = getEmpire(" + JSON.stringify(id) + ");" +
    "  const capital = getSystem(empire.capitalSystemId);" +
    "  const sector = getSector(capital.sectorId);" +
    "  const key = hexKey(capital.row, capital.col);" +
    "  sector.fleets[key] = (sector.fleets[key] || []).concat(createShip('destroyer', { id: 'test-siege-dd' }));" +
    "  capital.siege = { by: 'player', sinceTurn: state.turn - 1, progress: " + (progress || 2) +
      ", lastTickTurn: state.turn, attritionDone: false };" +
    "  capital.raidIntercepted = false;" +
    "})()");
}
function addPlayerDestroyers(count) {
  run("(function () {" +
    "  const sector = getSector('" + homeSector() + "');" +
    "  const key = hexKey(" + homeRow() + ", " + homeCol() + ");" +
    "  for (let i = 0; i < " + count + "; i += 1) {" +
    "    sector.fleets[key] = (sector.fleets[key] || []).concat(" +
    "      createShip('destroyer', { id: 'test-overwhelm-' + i }));" +
    "  }" +
    "})()");
}
function logText() {
  return run("state.military.log.map(function (e) { return e.text; }).join(' | ')");
}
function logTones() {
  return run("state.military.log.map(function (e) { return e.tone; }).join(',')");
}

/* ---------- offers: creation and expiry ---------- */

function testOfferLifecycle() {
  reset();
  const id = empireId(0);

  eq(run("createOffer('player', '" + id + "', 'peace')"), null,
    "an offer cannot be made to a power the player has never met");
  meet(id);
  const offer = run("createOffer('player', '" + id + "', 'peace')");
  ok(!!offer, "a met power can be offered a ceasefire");
  eq(offer.fromId, "player", "the offer records who asked");
  eq(offer.toId, id, "the offer records who must answer");
  eq(offer.expiresTurn, run("state.turn") + 3, "an offer lives for three turns");
  eq(run("getOutgoingOffers().length"), 1, "an outgoing offer is listed");
  eq(run("getPlayerOffers().length"), 0, "an outgoing offer is not in the player's inbox");
  eq(run("createOffer('player', '" + id + "', 'peace')"), null,
    "a second offer to the same power is refused while one stands");
  eq(run("createOffer('player', '" + id + "', 'alliance')"), null,
    "the one-question-per-pair rule covers both kinds");
  eq(run("createOffer('" + id + "', 'player', 'alliance')"), null,
    "a power cannot put its own question while one of the pair's stands");

  run("removeOffersBetween('player', '" + id + "')");
  eq(run("getDiplomacyOffers().length"), 0, "both sides of a pair can be cleared at once");

  const fromRival = run("createOffer('" + id + "', 'player', 'alliance')");
  ok(!!fromRival, "the same power may now offer the player an alliance");
  eq(run("getPlayerOffers().length"), 1, "an incoming offer lands in the inbox");
  eq(run("getEmpireOffers(getEmpire('" + id + "')).length"), 1, "the dossier sees its own offer");

  /* The inbox is capped. */
  run("CONFIG.diplomacy.maxOffers = 1");
  const capped = run("createOffer('" + empireId(1) + "', 'player', 'peace')");
  eq(capped, null, "the inbox refuses more offers than its cap");
  run("CONFIG.diplomacy.maxOffers = 4");

  /* A power that no longer exists cannot hold a question open. */
  run("state.empires[2].met = true");
  run("createOffer('" + empireId(2) + "', 'player', 'peace')");
  eq(run("getPlayerOffers().length"), 2, "a second power can propose too");
  run("state.empires.splice(2, 1)");
  eq(run("getPlayerOffers().length"), 1, "an offer from a vanished power is dropped");

  /* Diplomacy off: no offers at all. */
  run("CONFIG.diplomacy.enabled = false");
  eq(run("createOffer('player', '" + empireId(1) + "', 'peace')"), null,
    "diplomacy switched off refuses every offer");
  run("CONFIG.diplomacy.enabled = true");
}

function testOfferExpiry() {
  reset();
  const id = empireId(0);
  meet(id);
  const offer = run("createOffer('player', '" + id + "', 'peace')");
  const expires = offer.expiresTurn;
  run("state.turn = " + (expires - 1));
  eq(run("expireDiplomacyOffers()"), 0, "an offer short of its last turn stands");
  run("state.turn = " + expires);
  eq(run("expireDiplomacyOffers()"), 1, "an offer lapses on its expiry turn");
  eq(run("getDiplomacyOffers().length"), 0, "the lapsed offer leaves the inbox");
  eq(run("getEmpireOpinion(getEmpire('" + id + "'), 'player')"), -20,
    "a player offer nobody answered costs no goodwill");

  /* The turn pipeline is what expires an offer in a real run. */
  reset();
  meet(id);
  const piped = run("createOffer('" + id + "', 'player', 'peace')");
  run("state.turn = " + (piped.expiresTurn - 1));
  run("runRivalTurn()");
  eq(run("getDiplomacyOffers().length"), 1, "an offer survives the turn before its last");
  run("state.turn = " + piped.expiresTurn);
  run("runRivalTurn()");
  eq(run("getDiplomacyOffers().length"), 0, "the turn pipeline expires the offer");

  /* An ignored offer does cost goodwill, and it is reported. */
  standing(id, "war", 10);
  run("createOffer('" + id + "', 'player', 'peace')");
  run("state.turn = " + (run("state.turn") + 3));
  eq(run("expireDiplomacyOffers()"), 1, "an ignored incoming offer lapses too");
  eq(run("getEmpireOpinion(getEmpire('" + id + "'), 'player')"), 5,
    "ignoring an offer costs the configured goodwill");
  includes(logText(), "withdraws its ceasefire offer · unanswered",
    "the dispatch log reports the withdrawn offer");
}

/* ---------- envoys from the powers ---------- */

function testEnvoySending() {
  reset();
  const id = empireId(0);
  meet(id);
  stubRng(0);

  /* A power at war with the player only sends an envoy once the war hurt. */
  eq(run("maybeOfferPlayer(getEmpire('" + id + "'))"), false,
    "an untouched enemy sends no envoy");
  run("state.turn = 6");
  run("getEmpire('" + id + "').stats.losses = 4");
  eq(run("maybeOfferPlayer(getEmpire('" + id + "'))"), true,
    "a hurt enemy sues for peace");
  eq(run("getPlayerOffers().length"), 1, "the envoy lands in the inbox");
  eq(run("getPlayerOffers()[0].kind"), "peace", "the envoy proposes a ceasefire");
  eq(run("state.diplomacy.lastOfferTurn['" + id + "']"), run("state.turn"),
    "sending an envoy starts its cooldown");
  eq(run("maybeOfferPlayer(getEmpire('" + id + "'))"), false,
    "no second envoy while one is on the table");

  run("removeOffersBetween('player', '" + id + "')");
  eq(run("maybeOfferPlayer(getEmpire('" + id + "'))"), false,
    "the cooldown holds after the offer is answered");
  run("state.turn += CONFIG.diplomacy.offerCooldown");
  eq(run("maybeOfferPlayer(getEmpire('" + id + "'))"), true,
    "the cooldown expires and the envoy may return");

  /* A friendly neutral offers the pact it already wants. */
  reset();
  meet(id);
  stubRng(0);
  standing(id, "neutral", 60);
  eq(run("maybeOfferPlayer(getEmpire('" + id + "'))"), true, "a friendly power sends an envoy");
  eq(run("getPlayerOffers()[0].kind"), "alliance", "it proposes the alliance it wants");
  eq(run("getPlayerOffers()[0].expiresTurn"), run("state.turn") + 3, "the envoy's offer lives three turns");

  /* A power that has not been met never writes. */
  reset();
  stubRng(0);
  standing(empireId(0), "neutral", 60);
  eq(run("maybeOfferPlayer(getEmpire('" + empireId(0) + "'))"), false,
    "an unmet power sends no envoy");
  eq(run("getPlayerOffers().length"), 0, "the inbox stays empty");

  /* A cold or indifferent power says nothing. */
  reset();
  meet(id);
  stubRng(0);
  standing(id, "neutral", 0);
  eq(run("maybeOfferPlayer(getEmpire('" + id + "'))"), false,
    "a power short of goodwill sends no alliance offer");
}

/* ---------- opinion ---------- */

function testOpinionModel() {
  reset();
  const a = empireId(0);
  const b = empireId(1);
  meetAll();

  eq(run("getEmpireOpinion(getEmpire('" + a + "'), 'player')"), -20,
    "a rival starts at the shipped opening opinion");
  run("empireOpinionTick(getEmpire('" + a + "'))");
  eq(run("getEmpireOpinion(getEmpire('" + a + "'), 'player')"), -19,
    "opinion drifts one point toward the baseline each turn");
  includes(run("getOpinionTrendLabel(getEmpire('" + a + "'))"), "+1",
    "the trend label reports the drift");

  /* The enemy of my enemy. The bridge only opens once the shooting stops. */
  run("declareWar('" + a + "', '" + b + "')");
  eq(run("getSharedEnemies(getEmpire('" + a + "'), 'player').length"), 1,
    "a power fighting another power shares an enemy with the player");
  run("empireOpinionTick(getEmpire('" + a + "'))");
  eq(run("getEmpireOpinion(getEmpire('" + a + "'), 'player')"), -18,
    "a power still at war with the player is not warmed by a shared enemy");
  eq(run("getOpinionTrendLabel(getEmpire('" + a + "'))").indexOf("shared enemy"), -1,
    "the trend label hides a bonus that is not being applied");
  standing(a, "neutral", 0);
  run("empireOpinionTick(getEmpire('" + a + "'))");
  eq(run("getEmpireOpinion(getEmpire('" + a + "'), 'player')"), 4,
    "a shared enemy adds its bonus once the two are not fighting");
  includes(run("getOpinionTrendLabel(getEmpire('" + a + "'))"), "shared enemy",
    "the trend label names the shared enemy");

  /* An alliance warms on its own and holds above the baseline. The war
     between the two rivals is ended first, so only the alliance term is left. */
  run("makePeace('" + a + "', '" + b + "')");
  standing(a, "ally", 40);
  run("empireOpinionTick(getEmpire('" + a + "'))");
  eq(run("getEmpireOpinion(getEmpire('" + a + "'), 'player')"), 41,
    "an alliance adds warmth beyond the drift");
  run("setEmpireRelation(getEmpire('" + a + "'), 'player', 'ally', { opinion: 60 })");
  run("empireOpinionTick(getEmpire('" + a + "'))");
  eq(run("getEmpireOpinion(getEmpire('" + a + "'), 'player')"), 60,
    "goodwill stops climbing at the ceiling");
  run("setEmpireRelation(getEmpire('" + a + "'), 'player', 'ally', { opinion: 100 })");
  run("empireOpinionTick(getEmpire('" + a + "'))");
  eq(run("getEmpireOpinion(getEmpire('" + a + "'), 'player')"), 100,
    "opinion is clamped at its hard limit");
  run("setEmpireRelation(getEmpire('" + a + "'), 'player', 'war', { opinion: -100 })");
  run("adjustEmpireOpinion(getEmpire('" + a + "'), 'player', -10)");
  eq(run("getEmpireOpinion(getEmpire('" + a + "'), 'player')"), -100,
    "opinion is clamped at its floor");
  run("empireOpinionTick(getEmpire('" + a + "'))");
  eq(run("getEmpireOpinion(getEmpire('" + a + "'), 'player')"), -99,
    "a power at the floor still drifts back toward the baseline");

  /* A write lands on the stored relation, not on a temporary default. */
  eq(run("state.empires[3].relations.player.opinion"), -20,
    "a fresh pair starts from the default");
  run("adjustEmpireOpinion(state.empires[3], 'player', -7)");
  eq(run("state.empires[3].relations.player.opinion"), -27,
    "adjusting a pair that was never written stores the relation");
}

/* ---------- ceasefires ---------- */

function testPeaceOffers() {
  reset();
  const id = empireId(0);
  meet(id);
  stubRng(0.5);

  let decision = run("evaluateOffer(getEmpire('" + id + "'), 'peace')");
  ok(!decision.accept, "an unhurt power will not stop fighting");
  eq(decision.reason, "it still believed it could win", "the refusal is a historical clause");

  standing(id, "neutral", 20);
  decision = run("evaluateOffer(getEmpire('" + id + "'), 'peace')");
  ok(!decision.accept, "a power not at war cannot make peace");
  eq(decision.reason, "it is not at war with you", "the refusal says why in one clause");

  standing(id, "war", -20);
  run("getEmpire('" + id + "').systems = []");
  decision = run("evaluateOffer(getEmpire('" + id + "'), 'peace')");
  ok(decision.accept, "a power with no worlds left always accepts");
  eq(decision.chance, 1, "its acceptance is certain");
  eq(decision.reason, "it had no worlds left to defend", "the reason names its collapse");

  /* Weariness is the gate, and it is losses that raise it. */
  reset();
  meet(id);
  stubRng(0.5);
  eq(run("getPeaceChance(getEmpire('" + id + "')) < 0.5"), true,
    "an untouched power is unlikely to give up");
  run("getEmpire('" + id + "').stats.losses = 9");
  ok(run("getPeaceChance(getEmpire('" + id + "')) > 0.5"),
    "a power that has lost hulls is likely to give up");
  eq(run("getEmpireWarWeariness(getEmpire('" + id + "'))"), 0.7,
    "weariness is capped well below certainty");
  decision = run("evaluateOffer(getEmpire('" + id + "'), 'peace')");
  ok(decision.accept, "losses alone can bring a power to the table");
  eq(decision.reason, "the war had worn it down", "the weariness reason reads as the cause");

  /* A capital under a player siege is proof, not a die roll. */
  reset();
  meet(id);
  stubRng(0.999);
  stageCapitalSiege(id);
  let outlook = run("getPeaceOutlook(getEmpire('" + id + "'))");
  eq(outlook.capitalSiege, true, "the outlook sees the capital siege");
  ok(outlook.hopeless, "a besieged capital at a real power gap is hopeless");
  decision = run("evaluateOffer(getEmpire('" + id + "'), 'peace')");
  ok(decision.accept, "a hopeless power accepts");
  eq(decision.chance, 1, "its acceptance is certain");
  eq(decision.reason, "your fleet held its capital and it could not break the siege",
    "the reason names the siege that decided it");

  /* An overwhelming fleet is enough without a siege. */
  reset();
  meet(id);
  stubRng(0.999);
  addPlayerDestroyers(3);
  outlook = run("getPeaceOutlook(getEmpire('" + id + "'))");
  eq(outlook.capitalSiege, false, "no siege is staged");
  ok(outlook.ratio >= 2.5, "the player has an overwhelming power lead");
  ok(outlook.hopeless, "the power cannot match the fleet");
  decision = run("evaluateOffer(getEmpire('" + id + "'), 'peace')");
  ok(decision.accept, "the outmatched power accepts");
  eq(decision.chance, 1, "no roll is needed");
  eq(decision.reason, "it could not match your fleet", "the reason names the fleet gap");

  /* A peace clears the siege that the war was holding. */
  reset();
  meet(id);
  stageCapitalSiege(id);
  const capitalId = run("getEmpire('" + id + "').capitalSystemId");
  ok(!!siegeOf(capitalId), "the fixture holds a live siege");
  run("makePeace('player', '" + id + "')");
  eq(siegeOf(capitalId), undefined, "a ceasefire lifts the siege with the war");

  /* The answer arrives on the power's own tick. */
  reset();
  meet(id);
  stubRng(0);
  run("createOffer('player', '" + id + "', 'peace')");
  eq(run("answerPlayerOffers(getEmpire('" + id + "'))"), true, "the power answers the offer");
  eq(run("getDiplomacyOffers().length"), 0, "an answered offer leaves the inbox");
  accuse(id, "neutral");
  eq(run("getEmpireOpinion(getEmpire('" + id + "'), 'player')"), -5,
    "a ceasefire writes the configured relief on top of the standing opinion");
  includes(logText(), "agrees to a ceasefire", "the dispatch log reports the ceasefire");
  eq(run("getEmpireCampaign(getEmpire('" + id + "'))"), null, "a ceasefire leaves no campaign behind");

  /* A refusal keeps the war and says so. */
  reset();
  meet(id);
  stubRng(0.999);
  run("createOffer('player', '" + id + "', 'peace')");
  eq(run("answerPlayerOffers(getEmpire('" + id + "'))"), true, "the power still answers");
  accuse(id, "war");
  includes(logText(), "refuses your ceasefire offer · because it still believed it could win",
    "a refusal is logged with the reason");

  /* The refusal also leaves a receipt and a notification. */
  reset();
  meet(id);
  stubRng(0.999);
  run("toastMessages = []; toast = function (message) { toastMessages.push(message); };");
  run("createOffer('player', '" + id + "', 'peace')");
  eq(run("answerPlayerOffers(getEmpire('" + id + "'))"), true, "the refusal is answered");
  const answer = run("getLastOfferAnswer('" + id + "')");
  eq(answer.accepted, false, "the refusal is stored");
  eq(answer.expired, false, "a refusal is not an expiry");
  eq(answer.kind, "peace", "the receipt names the question");
  eq(answer.turn, run("state.turn"), "the receipt is dated");
  includes(answer.reason, "still believed", "the receipt keeps the reason");
  includes(run("toastMessages").join(" | "), "refuses your ceasefire", "the refusal raises a toast");
  const dossier = run("empireDossierHTML(getEmpire('" + id + "'))");
  includes(dossier, "CEASEFIRE · REFUSED", "the dossier shows the refusal");
  includes(dossier, "still believed it could win", "the dossier keeps the reason");
  const sheet = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(sheet, "Last answer", "the bottom sheet labels the receipt");
  includes(sheet, "CEASEFIRE · REFUSED", "the bottom sheet shows the refusal");

  /* An offer nobody answers leaves an expiry receipt too. */
  reset();
  meet(id);
  run("createOffer('player', '" + id + "', 'peace')");
  const pending = run("getOutgoingOffers()[0]");
  run("state.turn = " + pending.expiresTurn + "; expireDiplomacyOffers();");
  const expired = run("getLastOfferAnswer('" + id + "')");
  eq(expired.expired, true, "the lapsed offer is marked expired");
  includes(expired.reason, "unanswered", "the receipt says it went unanswered");
  includes(logText(), "never answered your ceasefire", "the dispatch names the silence");

  /* A frozen scenario power still reads its mail, even without a fleet turn. */
  reset();
  meet(id);
  stubRng(0.999);
  run("state.empires.forEach(function (e) { e.active = false; });");
  run("createOffer('player', '" + id + "', 'peace')");
  run("runRivalTurn();");
  eq(run("getOutgoingOffers().length"), 0, "the frozen power still answers");
  eq(run("getLastOfferAnswer('" + id + "').accepted"), false, "the frozen answer is recorded");
}

/* ---------- breaking a ceasefire ---------- */

function testCeasefireBreak() {
  reset();
  const id = empireId(0);
  meet(id);
  run("state.turn = 8; makePeace('player', '" + id + "', { opinion: 20 });");
  const ceasefire = run("getPlayerCeasefire(getEmpire('" + id + "'))");
  ok(ceasefire, "a signed peace leaves a ceasefire mark");
  eq(ceasefire.sinceTurn, 8, "the mark is dated");
  eq(run("getPlayerTreatyLabel(getEmpire('" + id + "'))"), "CEASEFIRE",
    "the treaty label names the truce");
  eq(run("getActiveCeasefires().length"), 1, "the inbox can find the truce");

  /* A frozen scenario power still signs and still shows its standing. */
  reset();
  meet(id);
  run("getEmpire('" + id + "').active = false; state.turn = 8; makePeace('player', '" + id + "');");
  eq(run("getActiveCeasefires().length"), 1, "a dormant power still shows its truce");
  reset();
  meet(id);
  run("state.turn = 8; makePeace('player', '" + id + "', { opinion: 20 });");
  const dossier = run("empireDossierHTML(getEmpire('" + id + "'))");
  includes(dossier, "CEASEFIRE", "the dossier names the standing");
  includes(dossier, "since turn 8", "the dossier dates the truce");
  includes(dossier, "BREAK CEASEFIRE", "the dossier offers to break it");
  const sheet = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(sheet, "CEASEFIRE", "the rival sheet names the standing");
  includes(sheet, "BREAK CEASEFIRE", "the rival sheet offers to break it");

  eq(run("requestBreakCeasefire('" + id + "')"), true, "the break asks for confirmation");
  eq(run("isBreakingCeasefire('" + id + "')"), true, "the confirmation is pending");
  const confirmDossier = run("empireDossierHTML(getEmpire('" + id + "'))");
  includes(confirmDossier, "BREAK THE CEASEFIRE?", "the dossier asks before restarting the war");
  includes(confirmDossier, "YES, DECLARE WAR", "the dossier offers the confirmation");
  includes(confirmDossier, "KEEP THE PEACE", "the dossier offers the way out");
  const confirmSheet = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(confirmSheet, "BREAK THE CEASEFIRE?", "the rival sheet asks too");

  eq(run("cancelBreakCeasefire()"), true, "the confirmation can be cancelled");
  eq(run("isBreakingCeasefire('" + id + "')"), false, "cancelling clears the question");
  eq(run("getEmpireRelation(getEmpire('" + id + "'), 'player').stance"), "neutral",
    "cancelling keeps the peace");

  run("toastMessages = []; toast = function (message) { toastMessages.push(message); };");
  eq(run("requestBreakCeasefire('" + id + "')"), true, "the break can be asked again");
  eq(run("confirmBreakCeasefire('" + id + "')"), true, "the confirmation declares war");
  eq(run("getEmpireRelation(getEmpire('" + id + "'), 'player').stance"), "war",
    "the truce becomes a war");
  eq(run("getPlayerCeasefire(getEmpire('" + id + "'))"), null,
    "the ceasefire mark dies with the truce");
  eq(run("getEmpire('" + id + "').relations.player.ceasefireTurn"), undefined,
    "no stale ceasefire date survives");
  eq(run("getEmpireOpinion(getEmpire('" + id + "'), 'player')"), -10,
    "breaking the word costs thirty goodwill");
  includes(logText(), "You break the ceasefire", "the dispatch names the broken word");
  includes(run("toastMessages").join(" | "), "Ceasefire broken", "the break raises a toast");
  const warDossier = run("empireDossierHTML(getEmpire('" + id + "'))");
  includes(warDossier, "OFFER CEASEFIRE", "the dossier returns to the war footing");
  eq(warDossier.indexOf("BREAK CEASEFIRE"), -1, "the broken truce cannot be broken twice");

  /* A non-aggression pact is stronger paper: the truce cannot be torn up
     under it, and the treaty desk is where that promise is broken. */
  reset();
  meet(id);
  run("state.turn = 8; makePeace('player', '" + id + "', { opinion: 50 });");
  run("signEmpirePact(getEmpire('" + id + "'), 'nap');");
  eq(run("hasNonAggressionPact(getEmpire('" + id + "'))"), true, "the pact is live");
  eq(run("getActiveCeasefires().length"), 0, "a pacted pair is left to the treaty desk");
  run("toastMessages = []; toast = function (message) { toastMessages.push(message); };");
  eq(run("requestBreakCeasefire('" + id + "')"), false, "the pact blocks the break");
  includes(run("toastMessages").join(" | "), "non-aggression pact",
    "the refusal names the paper that binds");
}

/* ---------- alliance gates ---------- */

function testAllianceGates() {
  reset();
  const id = empireId(0);
  meet(id);

  standing(id, "war", 30);
  let decision = run("evaluateOffer(getEmpire('" + id + "'), 'alliance')");
  ok(!decision.accept, "an enemy will not ally with the player");
  eq(decision.reason, "it will not ally with an enemy", "the refusal names the war");

  standing(id, "neutral", 10);
  const threshold = run("getAllianceOpinionThreshold(getEmpire('" + id + "'))");
  decision = run("evaluateOffer(getEmpire('" + id + "'), 'alliance')");
  ok(!decision.accept, "an alliance needs goodwill");
  includes(decision.reason, "more goodwill (10 of " + threshold + ")",
    "the refusal states the bar it wants");

  standing(id, "neutral", threshold);
  decision = run("evaluateOffer(getEmpire('" + id + "'), 'alliance')");
  ok(decision.accept, "goodwill at the bar is enough");

  /* The archetype sets the bar: a marauder wants more than a builder. */
  run("getEmpire('" + id + "').archetype = 'marauder'");
  const marauder = run("getAllianceOpinionThreshold(getEmpire('" + id + "'))");
  run("getEmpire('" + id + "').archetype = 'builder'");
  const builder = run("getAllianceOpinionThreshold(getEmpire('" + id + "'))");
  ok(marauder > builder, "a marauder asks for more goodwill than a builder");

  /* Two of the player's allies cannot be at war with each other and one. */
  reset();
  meetAll();
  const enemyAlly = empireId(1);
  const newAlly = empireId(2);
  allyWith(enemyAlly, 40);
  standing(newAlly, "neutral", 50);
  run("declareWar('" + newAlly + "', '" + enemyAlly + "')");
  decision = run("evaluateOffer(getEmpire('" + newAlly + "'), 'alliance')");
  ok(!decision.accept, "a power at war with an ally of the player cannot join");
  includes(decision.reason, "at war with your ally", "the refusal names the conflict");
}

/* ---------- what an alliance does ---------- */

function testAllianceEffects() {
  reset();
  clearFleets();
  const id = empireId(0);
  allyWith(id, 40);

  eq(run("getEmpireRelation(getEmpire('" + id + "'), 'player').stance"), "ally", "the pact is written");
  eq(run("getEmpireRelation(getEmpire('" + id + "'), 'player').opinion"), 50,
    "signing an alliance writes the configured goodwill");
  eq(run("canSidesEngage('player', '" + id + "')"), false, "allies never shoot at each other");
  eq(run("areOwnersAllied('player', '" + id + "')"), true, "the alliance reads from either side");
  eq(run("getPlayerAllies().length"), 1, "the ally is listed");
  eq(run("getPlayerTreatyLabel(getEmpire('" + id + "'))"), "ALLIED", "the card labels the pact");
  includes(logText(), "Alliance signed with " + empireName(0), "signing is reported in the log");
  eq(run("getEmpireOffers(getEmpire('" + id + "')).length"), 0, "signing clears the pair's offers");

  /* Allied colony coverage: the pact is worth something on the map. */
  reset();
  clearFleets();
  const home = homeId();
  const besieger = empireId(0);
  const friend = empireId(1);
  meet(besieger);
  meet(friend);
  placeRivalShip(besieger, homeRow(), homeCol(), homeSector(), "besieger-1", false);
  run("state.turn = 5");
  run("resolveColonyAssaults()");
  ok(!!siegeOf(home), "a hostile fleet in the colony hex opens a siege");

  /* A neutral neighbour parked over the colony does not help. */
  placeRivalShip(friend, homeRow(), homeCol(), homeSector(), "friend-1", true);
  run("state.turn = 6");
  run("resolveColonyAssaults()");
  ok(!!siegeOf(home), "a neutral neighbour's patrol does not defend the colony");
  eq(run("getDefenseCoverageAt('" + homeSector() + "', " + homeRow() + ", " + homeCol() +
    ", 'player', { allies: true }).length"), 0,
    "a neutral patrol is not counted as allied coverage");

  allyWith(friend, 40);
  run("state.turn = 7");
  run("resolveColonyAssaults()");
  eq(siegeOf(home), undefined, "an ally's patrol lifts the siege on the player's colony");
  includes(logText(), "Defences hold", "the lift is reported");
  ok(run("getDefenseCoverageAt('" + homeSector() + "', " + homeRow() + ", " + homeCol() +
    ", 'player', { allies: true }).length") >= 1,
    "the ally's patrol now counts as coverage");

  run("CONFIG.diplomacy.allyDefense = false");
  eq(run("getDefenseCoverageAt('" + homeSector() + "', " + homeRow() + ", " + homeCol() +
    ", 'player', { allies: true }).length"), 0,
    "the allied-defence switch turns the coverage off");
  run("CONFIG.diplomacy.allyDefense = true");

  /* Shared vision: the ally's holdings are charted, and only while the pact
     stands. */
  reset();
  meetAll();
  const ally = empireId(1);
  const allySystem = run("getSystem(getEmpire('" + ally + "').capitalSystemId)");
  const allyRow = allySystem.row;
  const allyCol = allySystem.col;
  const allySector = allySystem.sectorId;
  eq(run("isHexExplored(" + allyRow + ", " + allyCol + ", '" + allySector + "')"), false,
    "an ally's capital is fog before the pact");
  eq(run("sectorHasCharts('" + allySector + "')"), false, "its sector is uncharted too");
  allyWith(ally, 40);
  eq(run("isHexExplored(" + allyRow + ", " + allyCol + ", '" + allySector + "')"), true,
    "an ally's capital is charted through the pact");
  eq(run("sectorHasCharts('" + allySector + "')"), true, "shared vision charts the sector");
  eq(run("!!state.galaxy.sectors.find(function (s) { return s.id === '" + allySector + "'; }).explored[hexKey(" +
    allyRow + ", " + allyCol + ")]"), false,
    "nothing is written into the exploration map: the vision is computed");
  run("breakAlliance('" + ally + "', 'player', 'test')");
  eq(run("isHexExplored(" + allyRow + ", " + allyCol + ", '" + allySector + "')"), false,
    "the fog returns when the pact ends");

  reset();
  meetAll();
  const quietAlly = empireId(1);
  allyWith(quietAlly, 40);
  run("CONFIG.diplomacy.sharedVision = false");
  eq(run("getAllyVisionHexes('" + run("getEmpire('" + quietAlly + "').sectorId") + "').length"), 0,
    "shared vision can be switched off");
  run("CONFIG.diplomacy.sharedVision = true");
}

/* ---------- breaking an alliance ---------- */

function testAllianceBreaks() {
  reset();
  meetAll();
  const id = empireId(0);
  allyWith(id, 30);
  eq(run("checkAllianceBreaks(getEmpire('" + id + "'))"), false, "a warm alliance holds");

  standing(id, "ally", 5);
  eq(run("checkAllianceBreaks(getEmpire('" + id + "'))"), true, "an alliance at the floor dissolves");
  accuse(id, "neutral");
  eq(run("getEmpireOpinion(getEmpire('" + id + "'), 'player')"), -15,
    "breaking a pact writes the configured penalty");
  includes(logText(), "dissolved · goodwill fell to 5", "the reason is written to the log");

  /* A power with nothing left cannot keep a pact. */
  reset();
  meetAll();
  const broken = empireId(1);
  allyWith(broken, 40);
  run("getEmpire('" + broken + "').systems = []");
  eq(run("checkAllianceBreaks(getEmpire('" + broken + "'))"), true, "a landless ally lets go");
  includes(logText(), "it lost its last colony", "the reason names the cause");

  /* Two allies at war: the one the player can spare breaks first, once. */
  reset();
  meetAll();
  const liked = empireId(1);
  const disliked = empireId(2);
  allyWith(liked, 60);
  allyWith(disliked, 30);
  run("declareWar('" + liked + "', '" + disliked + "')");
  eq(run("checkAllianceBreaks(getEmpire('" + liked + "'))"), false,
    "the better-liked ally keeps the pact");
  eq(run("checkAllianceBreaks(getEmpire('" + disliked + "'))"), true,
    "the less-liked ally lets go");
  accuse(disliked, "neutral");
  accuse(liked, "ally");
  includes(logText(), "at war with your ally", "the reason names the conflict");

  /* The player may dissolve a pact by hand. */
  reset();
  meetAll();
  const cancelled = empireId(0);
  allyWith(cancelled, 40);
  eq(run("playerBreakAlliance('" + cancelled + "')"), true, "the player can break an alliance");
  accuse(cancelled, "neutral");
  includes(logText(), "dissolved · you dissolved it", "the player's own break is reported");
  eq(run("playerBreakAlliance('" + cancelled + "')"), false, "there is nothing left to break");
}

/* ---------- mutual defence ---------- */

function testMutualDefence() {
  reset();
  clearFleets();
  meetAll();
  const ally = empireId(1);
  const aggressor = empireId(0);
  allyWith(ally, 40);
  eq(run("isEmpirePressingPlayer(getEmpire('" + aggressor + "'))"), false,
    "a quiet power is not pressing the player");

  placeRivalShip(aggressor, homeRow(), homeCol(), homeSector(), "press-1", false);
  run("state.turn = 9");
  run("resolveColonyAssaults()");
  ok(run("isEmpirePressingPlayer(getEmpire('" + aggressor + "'))"),
    "a power besieging a player colony is pressing the player");

  /* Out of reach: an ally does not cross the galaxy for a fight. */
  run("CONFIG.rivals.raidLaneRange = 0");
  eq(run("joinAllianceWars(getEmpire('" + ally + "'))"), false,
    "an ally out of reach does not join");
  run("CONFIG.rivals.raidLaneRange = 20");
  eq(run("joinAllianceWars(getEmpire('" + ally + "'))"), true,
    "an ally in reach joins the war");
  eq(run("getEmpireRelation(getEmpire('" + ally + "'), '" + aggressor + "').stance"), "war",
    "the ally is now at war with the aggressor");
  includes(logText(), empireName(1) + " enters the war against", "the entry is reported");

  /* A cold ally stays home. */
  reset();
  clearFleets();
  meetAll();
  const cold = empireId(1);
  const target = empireId(0);
  allyWith(cold, 40);
  standing(cold, "ally", 5);
  run("CONFIG.rivals.raidLaneRange = 20");
  placeRivalShip(target, homeRow(), homeCol(), homeSector(), "press-2", false);
  run("state.turn = 9");
  run("resolveColonyAssaults()");
  eq(run("joinAllianceWars(getEmpire('" + cold + "'))"), false,
    "an ally below the war opinion stays neutral");

  /* A neutral power that is not pressing the player is left alone. */
  reset();
  clearFleets();
  meetAll();
  const friend = empireId(1);
  const neighbour = empireId(0);
  allyWith(friend, 40);
  run("CONFIG.rivals.raidLaneRange = 20");
  eq(run("joinAllianceWars(getEmpire('" + friend + "'))"), false,
    "an ally does not declare on a power that is not pressing the player");
  eq(run("getEmpireRelation(getEmpire('" + friend + "'), '" + neighbour + "').stance"), "neutral",
    "the quiet neighbour keeps its peace");
}

/* ---------- signing drags the player into the ally's wars ---------- */

function testAllianceBringsPlayerIn() {
  reset();
  meetAll();
  const ally = empireId(1);
  const rival = empireId(2);
  run("declareWar('" + ally + "', '" + rival + "')");
  run("makePeace('player', '" + rival + "')");
  accuse(rival, "neutral");
  allyWith(ally, 40);
  accuse(rival, "war");
  includes(logText(), "brings you into its war with " + empireName(2),
    "signing reports the war the player joined");

  /* A power at peace with the player but not at war with the ally is not
     touched. */
  reset();
  meetAll();
  const ally2 = empireId(1);
  const quiet = empireId(3);
  run("makePeace('player', '" + quiet + "')");
  allyWith(ally2, 40);
  accuse(quiet, "neutral");
}

/* ---------- the player's own actions ---------- */

function testPlayerActions() {
  reset();
  const id = empireId(0);
  meet(id);

  eq(run("playerOfferDiplomacy('" + id + "', 'alliance')"), false,
    "an alliance cannot be offered to an enemy");
  eq(run("playerOfferDiplomacy('" + id + "', 'peace')"), true, "a ceasefire can be offered");
  eq(run("getOutgoingOffers().length"), 1, "the offer is on the table");
  includes(logText(), "You propose a ceasefire to " + empireName(0), "the proposal is logged");
  eq(run("playerOfferDiplomacy('" + id + "', 'peace')"), false,
    "a second offer is refused while the first stands");

  const offerId = run("getOutgoingOffers()[0].id");
  eq(run("playerWithdrawOffer('" + offerId + "')"), true, "the player can withdraw the offer");
  eq(run("getOutgoingOffers().length"), 0, "the withdrawn offer is gone");

  /* Declining an incoming offer costs goodwill and answers it. */
  const incoming = run("createOffer('" + id + "', 'player', 'peace')");
  eq(run("playerAnswerOffer('" + incoming.id + "', false)"), false,
    "declining returns false and leaves the war standing");
  accuse(id, "war");
  eq(run("getEmpireOpinion(getEmpire('" + id + "'), 'player')"), -28,
    "declining costs the configured goodwill");
  includes(logText(), "You decline", "the refusal is reported");

  /* Accepting an alliance signs it. */
  standing(id, "neutral", 40);
  const allianceOffer = run("createOffer('" + id + "', 'player', 'alliance')");
  eq(run("playerAnswerOffer('" + allianceOffer.id + "', true)"), true, "accepting signs the pact");
  accuse(id, "ally");

  /* Accepting a ceasefire ends a war. */
  reset();
  meet(id);
  const peaceOffer = run("createOffer('" + id + "', 'player', 'peace')");
  eq(run("playerAnswerOffer('" + peaceOffer.id + "', true)"), true, "accepting ends the war");
  accuse(id, "neutral");
  eq(run("getEmpireOpinion(getEmpire('" + id + "'), 'player')"), -5,
    "accepting a ceasefire relaxes the standing opinion by the relief bonus");

  /* Diplomacy needs a playable turn. */
  reset();
  meet(id);
  run("state.phase = 'event'");
  eq(run("playerOfferDiplomacy('" + id + "', 'peace')"), false,
    "no offer during an encounter card");
  run("state.phase = 'actions'");
  run("CONFIG.diplomacy.enabled = false");
  eq(run("playerOfferDiplomacy('" + id + "', 'peace')"), false,
    "no offer when diplomacy is switched off");
  run("CONFIG.diplomacy.enabled = true");
}

/* ---------- save round-trip ---------- */

function testSaveRoundTrip() {
  reset();
  meetAll();
  const id = empireId(0);
  run("state.turn = 8");
  run("createOffer('player', '" + id + "', 'peace')");
  run("createOffer('" + empireId(1) + "', 'player', 'alliance')");
  run("state.diplomacy.lastOfferTurn['" + empireId(1) + "'] = 7");
  run("recordOfferAnswer(getEmpire('" + id + "'), { kind: 'peace' }," +
    " { accept: false, reason: 'it still believed it could win' }, false)");
  context.__dipSave = run("JSON.stringify(createSaveSnapshot(state))");
  const restored = run("restoreSaveSnapshot(parseSaveText(__dipSave))");
  eq(restored.diplomacy.offers.length, 2, "offers survive a save round-trip");
  const outgoing = restored.diplomacy.offers.find(function (offer) { return offer.fromId === "player"; });
  const incoming = restored.diplomacy.offers.find(function (offer) { return offer.toId === "player"; });
  eq(outgoing.kind, "peace", "an outgoing offer keeps its kind");
  eq(outgoing.expiresTurn, 11, "an outgoing offer keeps its expiry");
  eq(incoming.kind, "alliance", "an incoming offer keeps its kind");
  eq(restored.diplomacy.lastOfferTurn[empireId(1)], 7, "the envoy cooldowns survive");
  eq(restored.diplomacy.answers[id].accepted, false, "an answer survives a save round-trip");
  includes(restored.diplomacy.answers[id].reason, "still believed",
    "an answer keeps the clause it gave");
  ok(restored.diplomacy.offerSerial >= 2, "the offer serial is lifted past the inbox");

  /* A corrupted inbox is filtered, not trusted. */
  const broken = run("(function () {" +
    "  const copy = JSON.parse(JSON.stringify(state));" +
    "  copy.diplomacy.offers = [" +
    "    { id: 'offer-9', fromId: 'player', toId: '" + id + "', kind: 'trade' }," +
    "    { id: 'offer-10', fromId: '" + id + "', toId: '" + id + "', kind: 'peace' }," +
    "    { id: '', fromId: 'player', toId: '" + id + "', kind: 'peace' }," +
    "    'not an object'," +
    "    { id: 'offer-11', fromId: '" + id + "', toId: 'player', kind: 'alliance', turn: 9 }" +
    "  ];" +
    "  copy.diplomacy.offerSerial = 1;" +
    "  return JSON.stringify(copy);" +
    "})()");
  context.__dipBroken = broken;
  const brokenRestored = run("restoreSaveSnapshot({ format: 'stellar-dominion-save', version: SAVE_VERSION, state: JSON.parse(__dipBroken), rngStreams: {} })");
  eq(brokenRestored.diplomacy.offers.length, 1, "only the well-formed offer survives");
  eq(brokenRestored.diplomacy.offers[0].id, "offer-11", "the survivor is the readable one");
  eq(brokenRestored.diplomacy.offers[0].expiresTurn, 12, "a missing expiry gets the shipped lifespan");
  eq(brokenRestored.diplomacy.offerSerial, 11, "the serial is lifted past a stored id");

  /* A malformed receipt is dropped, not rendered as a status. */
  const brokenAnswers = run("(function () {" +
    "  const copy = JSON.parse(JSON.stringify(state));" +
    "  copy.diplomacy.answers = {" +
    "    '" + id + "': { kind: 'peace', accepted: false, reason: 'kept', turn: 8 }," +
    "    'bad': { kind: 'unknown', accepted: true, turn: 8 }," +
    "    'bad-turn': { kind: 'peace', accepted: true, turn: 0 }" +
    "  };" +
    "  return JSON.stringify(copy);" +
    "})()");
  context.__dipBrokenAnswers = brokenAnswers;
  const answersRestored = run("restoreSaveSnapshot({ format: 'stellar-dominion-save', version: SAVE_VERSION, state: JSON.parse(__dipBrokenAnswers), rngStreams: {} })");
  eq(Object.keys(answersRestored.diplomacy.answers).length, 1, "only the well-formed receipt survives");
  eq(answersRestored.diplomacy.answers[id].reason, "kept", "the receipt keeps its readable clause");

  /* A legacy save predates the inbox entirely. */
  const legacy = run("(function () {" +
    "  const copy = JSON.parse(JSON.stringify(state));" +
    "  delete copy.diplomacy;" +
    "  return JSON.stringify(copy);" +
    "})()");
  context.__dipLegacy = legacy;
  const legacyRestored = run("restoreSaveSnapshot({ format: 'stellar-dominion-save', version: SAVE_VERSION, state: JSON.parse(__dipLegacy), rngStreams: {} })");
  eq(legacyRestored.diplomacy.offers.length, 0, "a legacy save opens with an empty inbox");
  eq(legacyRestored.diplomacy.offerSerial, 0, "a legacy save opens at serial zero");
  eq(Object.keys(legacyRestored.diplomacy.lastOfferTurn).length, 0,
    "a legacy save opens with no envoy cooldowns");
  eq(Object.keys(legacyRestored.diplomacy.answers).length, 0,
    "a legacy save opens with no answer receipts");
}

/* ---------- the ceasefire mark survives a save ---------- */

function testCeasefireSave() {
  reset();
  const id = empireId(0);
  meet(id);
  run("state.turn = 8; makePeace('player', '" + id + "', { opinion: 20 });");
  context.__truceSave = run("JSON.stringify(createSaveSnapshot(state))");
  const restored = run("restoreSaveSnapshot(parseSaveText(__truceSave))");
  eq(restored.empires.find(function (empire) { return empire.id === id; })
    .relations.player.ceasefireTurn, 8, "the ceasefire date survives a save");
  eq(run("getPlayerCeasefire(getEmpire('" + id + "'))").sinceTurn, 8,
    "the restored truce still names its first turn");
  eq(run("getPlayerTreatyLabel(getEmpire('" + id + "'))"), "CEASEFIRE",
    "the restored truce still labels the standing");

  const broken = run("(function () {" +
    "  const copy = JSON.parse(JSON.stringify(state));" +
    "  copy.empires.forEach(function (empire) {" +
    "    if (empire.id === '" + id + "' && empire.relations.player) empire.relations.player.ceasefireTurn = 0;" +
    "  });" +
    "  return JSON.stringify(copy);" +
    "})()");
  context.__truceBroken = broken;
  const brokenRestored = run("restoreSaveSnapshot({ format: 'stellar-dominion-save', version: SAVE_VERSION, state: JSON.parse(__truceBroken), rngStreams: {} })");
  eq(brokenRestored.empires.find(function (empire) { return empire.id === id; })
    .relations.player.ceasefireTurn, undefined, "a malformed ceasefire date is dropped");

  const stray = run("(function () {" +
    "  const copy = JSON.parse(JSON.stringify(state));" +
    "  copy.empires.forEach(function (empire) {" +
    "    if (empire.id === '" + id + "' && empire.relations.player) {" +
    "      empire.relations.player.stance = 'war';" +
    "      empire.relations.player.ceasefireTurn = 8;" +
    "    }" +
    "  });" +
    "  return JSON.stringify(copy);" +
    "})()");
  context.__truceStray = stray;
  const strayRestored = run("restoreSaveSnapshot({ format: 'stellar-dominion-save', version: SAVE_VERSION, state: JSON.parse(__truceStray), rngStreams: {} })");
  eq(strayRestored.empires.find(function (empire) { return empire.id === id; })
    .relations.player.ceasefireTurn, undefined, "a war cannot carry a ceasefire date");
}

/* ---------- surfaces ---------- */

function testUi() {
  reset();
  meetAll();
  const id = empireId(0);

  /* An empty inbox hides its heading. */
  run("els.empireEnvoyInbox = { innerHTML: '' }; els.empireEnvoyLabel = { hidden: false }; renderEnvoyInbox();");
  eq(run("els.empireEnvoyLabel.hidden"), true, "an empty inbox hides the section");
  eq(run("els.empireEnvoyInbox.innerHTML"), "", "an empty inbox renders nothing");

  /* An offer renders an answerable card. */
  run("createOffer('" + id + "', 'player', 'alliance')");
  run("renderEnvoyInbox();");
  const inbox = run("els.empireEnvoyInbox.innerHTML");
  eq(run("els.empireEnvoyLabel.hidden"), false, "an offer reveals the section");
  includes(inbox, empireName(0), "the inbox names the power");
  includes(inbox, "proposes an alliance", "the inbox says what is proposed");
  includes(inbox, "ACCEPT", "the inbox offers an accept button");
  includes(inbox, "DECLINE", "the inbox offers a decline button");
  includes(inbox, "expires in", "the inbox counts down the expiry");

  /* The rival card carries the treaty. */
  run("els.empireRivalList = { innerHTML: '' }; renderRivalList();");
  const warCard = run("els.empireRivalList.innerHTML");
  eq(warCard.indexOf("🤝 ALLY"), -1, "a war-time card shows no treaty chip");
  standing(id, "ally", 40);
  run("renderRivalList();");
  includes(run("els.empireRivalList.innerHTML"), "🤝 ALLY", "an allied card shows the pact");
  standing(id, "neutral", 20);
  run("renderRivalList();");
  includes(run("els.empireRivalList.innerHTML"), ">NEUTRAL<", "a neutral card shows its neutral relation");

  /* The dossier carries the same standing and the actions. */
  standing(id, "war", -20);
  run("removeOffersBetween('player', '" + id + "')");
  const warSheet = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(warSheet, "DIPLOMACY", "the dossier has a diplomacy section");
  includes(warSheet, "OFFER CEASEFIRE", "a war-time dossier offers a ceasefire");
  includes(warSheet, "War weariness", "the dossier reports how the war is going");

  const neutralSheet = run("(function () {" +
    "  const empire = getEmpire('" + id + "');" +
    "  setEmpireRelation(empire, 'player', 'neutral', { opinion: 0 });" +
    "  return rivalSheetHTML(empire);" +
    "})()");
  includes(neutralSheet, "OFFER ALLIANCE", "a neutral dossier offers an alliance");
  includes(neutralSheet, "Alliance needs", "the dossier states the alliance bar");
  includes(neutralSheet, "disabled", "the alliance button is disabled below the bar");

  const allySheet = run("(function () {" +
    "  const empire = getEmpire('" + id + "');" +
    "  setEmpireRelation(empire, 'player', 'ally', { opinion: 40 });" +
    "  return rivalSheetHTML(empire);" +
    "})()");
  includes(allySheet, "BREAK ALLIANCE", "an allied dossier offers the break");

  /* A pending offer takes over the action row. */
  standing(id, "war", -20);
  const offer = run("createOffer('player', '" + id + "', 'peace')");
  const pendingSheet = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(pendingSheet, "Your offer", "the dossier reports the player's own offer");
  includes(pendingSheet, "WITHDRAW OFFER", "a pending offer can be withdrawn");
  includes(pendingSheet, "expires turn " + offer.expiresTurn, "the dossier dates the offer");

  /* The envoy inbox carries the outgoing question and its receipt. */
  run("els.empireEnvoyInbox = { innerHTML: '' }; els.empireEnvoyLabel = { hidden: false };" +
    " els.empireEnvoyCount = { textContent: '' }; renderEnvoyInbox();");
  const outgoingInbox = run("els.empireEnvoyInbox.innerHTML");
  includes(outgoingInbox, "YOUR CEASEFIRE", "the inbox shows the player's question");
  includes(outgoingInbox, "waiting for an answer", "the inbox says the answer is pending");
  includes(outgoingInbox, "WITHDRAW", "the inbox can withdraw the question");
  run("removeOffer('" + offer.id + "');" +
    " recordOfferAnswer(getEmpire('" + id + "'), { kind: 'peace' }," +
    " { accept: false, reason: 'it still believed it could win' }, false);" +
    " renderEnvoyInbox();");
  const answeredInbox = run("els.empireEnvoyInbox.innerHTML");
  includes(answeredInbox, "REFUSED your CEASEFIRE", "the inbox shows the refusal");
  includes(answeredInbox, "still believed it could win", "the inbox keeps the reason");
  includes(answeredInbox, "because it still believed it could win", "the inbox reads the reason as a clause");
  includes(run("els.empireEnvoyCount.textContent"), "1 ANSWER", "the inbox counts the answer");

  /* A live truce replaces its receipt with a standing card and a way in. */
  run("recordOfferAnswer(getEmpire('" + id + "'), { kind: 'peace' }," +
    " { accept: true, reason: 'it could not match your fleet' }, false);" +
    " makePeace('player', '" + id + "', { opinion: 20 });" +
    " renderEnvoyInbox();");
  const truceInbox = run("els.empireEnvoyInbox.innerHTML");
  includes(truceInbox, "CEASEFIRE IN FORCE", "the inbox names the standing truce");
  includes(truceInbox, "SINCE T" + run("state.turn"), "the inbox dates the truce");
  includes(truceInbox, "because it could not match your fleet", "the truce keeps the clause that won it");
  includes(truceInbox, "MANAGE", "the truce card opens the dossier");
  eq(String(run("els.empireEnvoyCount.textContent")).indexOf("ANSWER"), -1,
    "the live truce replaces its own acceptance receipt");
  includes(run("els.empireEnvoyCount.textContent"), "1 CEASEFIRE", "the inbox counts the truce");
  run("renderRivalList();");
  includes(run("els.empireRivalList.innerHTML"), "🕊 CEASEFIRE", "the rival card wears the truce");
}

/* ---------- a long run ---------- */

function testLongRun() {
  reset();
  meetAll();
  run("(function () {" +
    "  CONFIG.diplomacy.offerChance = 1;" +
    "  CONFIG.diplomacy.offerCooldown = 0;" +
    "  CONFIG.war.minTurn = 3;" +
    "  CONFIG.war.declareChance = 0.5;" +
    "  CONFIG.war.minFleetRatio = 0;" +
    "  /* Everyone is well disposed so the inbox actually fills. */" +
    "  state.empires.forEach(function (e) {" +
    "    setEmpireRelation(e, 'player', 'neutral', { opinion: 40 });" +
    "  });" +
    "})()");

  for (let turn = 0; turn < 40; turn += 1) {
    run("state.turn += 1; runRivalTurn(); resolveMilitaryTurn();");
  }

  ok(run("getPlayerOffers().length <= CONFIG.diplomacy.maxOffers"), "the inbox stays within its cap");
  ok(run("getDiplomacyOffers().every(function (o) { return DIPLOMACY_OFFER_KINDS.indexOf(o.kind) !== -1; })"),
    "every standing offer has a known kind");
  ok(run("getDiplomacyOffers().every(function (o) { return o.toId !== o.fromId; })"),
    "no offer is addressed to its own sender");
  ok(run("getDiplomacyOffers().every(function (o) {" +
    "  return (o.fromId === 'player' || !!getEmpire(o.fromId)) &&" +
    "         (o.toId === 'player' || !!getEmpire(o.toId));" +
    "})"), "no offer names a power that does not exist");
  ok(run("Object.keys(state.diplomacy.lastOfferTurn).length > 0"),
    "the run produces envoys");
  ok(run("state.empires.every(function (e) {" +
    "  return ['war', 'neutral', 'ally'].indexOf(getEmpireRelation(e, 'player').stance) !== -1;" +
    "})"), "every power keeps a valid standing");
  eq(run("getEmpireRelation(getEmpire('" + empireId(0) + "'), 'player').stance === 'ally'"), false,
    "the player never signs an alliance it did not answer");
  ok(run("state.military.log.length <= CONFIG.military.logLimit"), "the dispatch log stays capped");
}

function main() {
  testOfferLifecycle();
  testOfferExpiry();
  testEnvoySending();
  testOpinionModel();
  testPeaceOffers();
  testCeasefireBreak();
  testAllianceGates();
  testAllianceEffects();
  testAllianceBreaks();
  testMutualDefence();
  testAllianceBringsPlayerIn();
  testPlayerActions();
  testSaveRoundTrip();
  testCeasefireSave();
  testUi();
  testLongRun();
  console.log("diplomacy harness: " + checks + " checks passed");
}

main();
