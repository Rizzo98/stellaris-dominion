#!/usr/bin/env node
/* ============================================================
   TRADE ROUTES HARNESS — standing agreements, sector routes, settlement
   Run with: node tests/trade-routes-harness.js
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
function excludes(haystack, needle, message) {
  assert.ok(String(haystack).indexOf(needle) === -1, message + " (found \"" + needle + "\")");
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

function resetConfig() {
  run("(function () {" +
    "  const x = CONFIG.exchange;" +
    "  x.enabled = true;" +
    "  x.price = { minerals: 1, energy: 1, research: 3, influence: 6 };" +
    "  x.appetite = {" +
    "    marauder: { minerals: 1, energy: 1.4, research: 0.85, influence: 0.9 }," +
    "    builder: { minerals: 1.4, energy: 0.9, research: 1.25, influence: 1.1 }," +
    "    opportunist: { minerals: 1.15, energy: 1.1, research: 1, influence: 1 }" +
    "  };" +
    "  x.margin = 1.4;" +
    "  x.marginFloor = 1.05;" +
    "  x.marginOpinion = 40;" +
    "  x.maxAmount = 30;" +
    "  x.cooldown = 8;" +
    "  x.minOpinion = -20;" +
    "  x.opinionTrade = 3;" +
    "  CONFIG.diplomacy.enabled = true;" +
    "  CONFIG.war.enabled = true;" +
    "})()");
}

function reset() {
  run("state = createInitialState(null); state.phase = 'actions'; state.ethic = 'militarist';");
  run("state.empires.forEach(function (e) { e.energy = 80; });");
  resetConfig();
}

function empireId(index) {
  return run("state.empires[" + (index || 0) + "].id");
}
function homeSectorId() {
  return run("state.galaxy.sectors.find(function (s) { return s.home; }).id");
}
function meet(id) {
  run("getEmpire('" + id + "').met = true;");
}
function standing(id, stance, opinion) {
  run("setEmpireRelation(getEmpire('" + id + "'), 'player', " + JSON.stringify(stance) +
    ", { opinion: " + opinion + " })");
}
function forceArchetype(index, archetype) {
  run("state.empires[" + index + "].archetype = " + JSON.stringify(archetype) + ";");
}
function setSector(resource, amount, sectorId) {
  run("setSectorStock(" + JSON.stringify(sectorId || homeSectorId()) + ", " +
    JSON.stringify(resource) + ", " + amount + ");");
}
function stock(resource, sectorId) {
  return run("getSectorStock(" + JSON.stringify(sectorId || homeSectorId()) + ", " + JSON.stringify(resource) + ")");
}
function worldStock(resource) {
  return run("getPlayerStock(" + JSON.stringify(resource) + ")");
}
function sign(give, want) {
  return run("executeTrade(getEmpire('" + empireId(0) + "'), " + JSON.stringify(give) + ", " + JSON.stringify(want) + ")");
}
function settle() {
  return run("resolveTradeAgreements()");
}

/* ---------- fixtures and the first route ---------- */

function testSigning() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  setSector("minerals", 30);
  run("state.turn = 1;");
  const result = sign({ minerals: 10 }, { energy: 2 });
  eq(result.ok, true, "a quoted agreement signs");
  eq(run("state.trades.length"), 1, "the run records one agreement");
  eq(run("getActiveTradeAgreements().length"), 1, "it is active");
  eq(result.trade.status, "active", "the agreement carries its status");
  eq(result.trade.give.minerals, 10, "the per-turn bundle is stored");
  eq(result.trade.want.energy, 2, "the other side is stored");
  eq(result.trade.lastSettledTurn, null, "signing does not settle");
  eq(worldStock("minerals"), 30, "no ore moves at signing");
  eq(worldStock("energy"), 15, "no energy arrives at signing");
  eq(result.trade.routes.player.from.minerals[0], homeSectorId(),
    "the richest sector is the default source");
  eq(result.trade.routes.rival.to.minerals.length, 1,
    "the power chooses a destination sector");
  eq(result.trade.routes.rival.from.energy.length, 1,
    "physical goods have a sector route on their side too");
  const plan = run("getTradeRoutePlan(getTradeAgreement('" + result.trade.id + "'), getEmpire('" + id + "'))");
  eq(plan.ok, true, "the default route covers the first shipment");
  eq(plan.playerFrom.minerals[0].amount, 10, "the source allocation is the full bundle");

  run("state.turn = 2;");
  const report = settle();
  eq(report.settled, 1, "the first end turn settles the agreement");
  eq(worldStock("minerals"), 20, "the ore leaves the chosen sector");
  eq(worldStock("energy"), 17, "the energy arrives");
  eq(run("getEmpire('" + id + "').minerals") > 0, true, "the power receives the ore");
  eq(run("getTradeAgreement('" + result.trade.id + "').lastSettledTurn"), 2,
    "the settlement is stamped");
  eq(run("getTradeAgreement('" + result.trade.id + "').settlements"), 1,
    "the agreement counts its shipment");

  run("state.turn = 3;");
  settle();
  eq(worldStock("minerals"), 10, "a second turn ships again");
  eq(worldStock("energy"), 19, "the receipt repeats");
  const canceled = run("playerCancelTradeAgreement('" + result.trade.id + "')");
  eq(canceled, true, "the player can cancel");
  eq(run("getActiveTradeAgreements().length"), 0, "a canceled agreement is no longer active");
  eq(run("getTradeAgreement('" + result.trade.id + "').status"), "ended", "the record says ended");
  run("state.turn = 4;");
  settle();
  eq(worldStock("minerals"), 10, "a canceled agreement ships nothing");
  eq(worldStock("energy"), 19, "and receives nothing");
}

function testMultipleSourceSectors() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  const home = homeSectorId();
  const other = run("state.galaxy.sectors.find(function (s) { return s.id !== " + JSON.stringify(home) + " && s.ring === 1; }).id");
  setSector("minerals", 4, home);
  setSector("minerals", 6, other);
  run("state.turn = 1;");
  const result = sign({ minerals: 10 }, { energy: 2 });
  eq(result.ok, true, "the agreement signs with a split source");
  eq(result.trade.routes.player.from.minerals.length, 2,
    "the default source grows to a second sector to cover the bundle");
  includes(JSON.stringify(result.trade.routes.player.from.minerals), home,
    "the home sector is part of the route");
  includes(JSON.stringify(result.trade.routes.player.from.minerals), other,
    "the other sector is part of the route");
  const plan = run("getTradeRoutePlan(getTradeAgreement('" + result.trade.id + "'), getEmpire('" + id + "'))");
  eq(plan.playerFrom.minerals.length, 2, "both sectors contribute to the shipment");
  eq(plan.playerFrom.minerals[0].amount, 6, "the richest sector pays first");
  eq(plan.playerFrom.minerals[1].amount, 4, "the second pays the remainder");
}

function testMultiSectorSplitWhenCovered() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  const home = homeSectorId();
  const other = run("state.galaxy.sectors.find(function (s) { return s.id !== " + JSON.stringify(home) + " && s.ring === 1; }).id");
  setSector("minerals", 55, home);
  setSector("minerals", 20, other);
  run("state.turn = 1;");
  const result = sign({ minerals: 10 }, { energy: 2 });
  eq(result.ok, true, "the agreement signs");
  eq(result.trade.routes.player.from.minerals.length, 1,
    "the default source is the richest sector when it can cover the bundle");
  eq(run("setTradeAgreementRoute(" + JSON.stringify(result.trade.id) + ", 'give', 'minerals', [" +
    JSON.stringify(home) + ", " + JSON.stringify(other) + "])"), true,
    "the player can opt a second sector in even when the first can cover it");
  const plan = run("getTradeRoutePlan(getTradeAgreement(" + JSON.stringify(result.trade.id) +
    "), getEmpire('" + id + "'))");
  eq(plan.playerFrom.minerals.length, 2, "both selected sectors contribute");
  eq(plan.playerFrom.minerals[0].amount + plan.playerFrom.minerals[1].amount, 10,
    "the shipment is fully allocated");
  eq(plan.playerFrom.minerals[0].amount > 0 && plan.playerFrom.minerals[1].amount > 0, true,
    "neither selected sector is a no-op");
  eq(plan.playerFrom.minerals[0].amount, 7, "the richer ledger carries the larger share");
  eq(plan.playerFrom.minerals[1].amount, 3, "the smaller ledger carries the remainder");
}

function testPhysicalReceipt() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  const home = homeSectorId();
  setSector("energy", 20, home);
  run("getEmpire('" + id + "').minerals = 50;");
  run("state.turn = 1;");
  const beforeMinerals = worldStock("minerals");
  const result = sign({ energy: 10 }, { minerals: 5 });
  eq(result.ok, true, "a physical receipt can be signed");
  eq(result.trade.routes.player.to.minerals.length, 1,
    "the default receipt goes to the poorest sector");
  eq(result.trade.routes.player.to.minerals[0], home,
    "the home sector is the only one, so it receives");
  const plan = run("getTradeRoutePlan(getTradeAgreement('" + result.trade.id + "'), getEmpire('" + id + "'))");
  eq(plan.playerTo.minerals[0].amount, 5, "the receipt is allocated to the destination");
  eq(plan.rivalFrom.minerals.length, 1, "the power chooses a source sector for its ore");
  run("state.turn = 2;");
  settle();
  eq(stock("energy", home), 10, "the energy leaves the routed sector");
  eq(worldStock("minerals"), beforeMinerals + 5, "the received ore lands in the player's purse");
  eq(run("getEmpire('" + id + "').minerals"), 45, "the power's reserve pays for the ore");
}

function testRouteEditing() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  const home = homeSectorId();
  const other = run("state.galaxy.sectors.find(function (s) { return s.id !== " + JSON.stringify(home) + " && s.ring === 1; }).id");
  setSector("minerals", 4, home);
  setSector("minerals", 6, other);
  run("state.turn = 1;");
  const result = sign({ minerals: 10 }, { energy: 2 });
  eq(result.ok, true, "the route editor starts from a live agreement");
  const tradeId = result.trade.id;
  eq(run("setTradeAgreementRoute(" + JSON.stringify(tradeId) + ", 'give', 'minerals', [" +
    JSON.stringify(home) + "])"), true, "the player can narrow the source to one sector");
  let plan = run("getTradeRoutePlan(getTradeAgreement(" + JSON.stringify(tradeId) + "), getEmpire('" + id + "'))");
  eq(plan.ok, false, "a sector that cannot cover the bundle makes the plan short");
  eq(plan.playerShort.minerals, 6, "the shortfall is named");
  eq(run("setTradeAgreementRoute(" + JSON.stringify(tradeId) + ", 'give', 'minerals', [" +
    JSON.stringify(home) + ", " + JSON.stringify(other) + "])"), true,
    "the player can add a second source sector");
  plan = run("getTradeRoutePlan(getTradeAgreement(" + JSON.stringify(tradeId) + "), getEmpire('" + id + "'))");
  eq(plan.ok, true, "two sectors cover the bundle");
  eq(plan.playerFrom.minerals.length, 2, "both sources contribute");
  eq(run("setTradeAgreementRoute(" + JSON.stringify(tradeId) + ", 'give', 'minerals', [])"), false,
    "an empty route is refused");
  eq(run("setTradeAgreementRoute(" + JSON.stringify(tradeId) + ", 'give', 'minerals', ['nonesuch'])"), false,
    "a route into an unknown sector is refused");
  eq(run("setTradeAgreementRoute(" + JSON.stringify(tradeId) + ", 'want', 'minerals', [" +
    JSON.stringify(home) + "])"), false, "a good that is not in the agreement has no route");
}

function testDestinationSplit() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  const home = homeSectorId();
  const other = run("state.galaxy.sectors.find(function (s) { return s.id !== " + JSON.stringify(home) + " && s.ring === 1; }).id");
  setSector("energy", 20, home);
  setSector("energy", 1, other);
  setSector("minerals", 0, home);
  setSector("minerals", 0, other);
  run("getEmpire('" + id + "').minerals = 50;");
  run("state.turn = 1;");
  const result = sign({ energy: 10 }, { minerals: 5 });
  eq(result.ok, true, "a physical receipt signs");
  eq(run("setTradeAgreementRoute(" + JSON.stringify(result.trade.id) + ", 'want', 'minerals', [" +
    JSON.stringify(home) + ", " + JSON.stringify(other) + "])"), true,
    "the receipt can be split across two sectors");
  const plan = run("getTradeRoutePlan(getTradeAgreement(" + JSON.stringify(result.trade.id) +
    "), getEmpire('" + id + "'))");
  eq(plan.playerTo.minerals.length, 2, "two destination sectors are allocated");
  eq(plan.playerTo.minerals[0].amount + plan.playerTo.minerals[1].amount, 5,
    "the whole receipt is allocated");
  run("state.turn = 2;");
  settle();
  eq(stock("minerals", home) + stock("minerals", other), 5, "both destination ledgers receive");
}

function testShortfallAndCancel() {
  reset();
  eq(run("getTradeGraceTurns()"), 3, "the shipped grace period is three missed shipments");
  run("CONFIG.exchange.graceTurns = 2");
  eq(run("getTradeGraceTurns()"), 2, "the grace period is a live config knob");
  run("CONFIG.exchange.graceTurns = 3");
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  setSector("minerals", 10);
  run("state.turn = 1;");
  const result = sign({ minerals: 10 }, { energy: 2 });
  eq(result.ok, true, "the agreement signs with exactly one shipment in stock");
  run("state.turn = 2;");
  settle();
  eq(worldStock("minerals"), 0, "the first shipment spends the stock");
  eq(worldStock("energy"), 17, "and pays the first receipt");
  run("state.turn = 3;");
  let report = settle();
  eq(report.settled, 0, "an empty route does not settle");
  eq(run("getTradeAgreement(" + JSON.stringify(result.trade.id) + ").shortTurns"), 1,
    "the agreement counts the missed shipment");
  eq(run("getTradeAgreement(" + JSON.stringify(result.trade.id) + ").lastResult"), "short",
    "the last result is a shortfall");
  eq(worldStock("energy"), 17, "a shortfall moves no energy");
  run("state.turn = 4;");
  settle();
  eq(run("getTradeAgreement(" + JSON.stringify(result.trade.id) + ").shortTurns"), 2,
    "the second miss is counted");
  run("state.turn = 5;");
  report = settle();
  eq(report.canceled, 1, "the third miss cancels the agreement");
  eq(run("getTradeAgreement(" + JSON.stringify(result.trade.id) + ").status"), "ended",
    "the agreement is ended");
  eq(run("getTradeAgreement(" + JSON.stringify(result.trade.id) + ").endReason"),
    "shipments kept falling short", "the reason is on the record");
  eq(run("getActiveTradeAgreements().length"), 0, "no active agreement survives the grace period");
  includes(run("state.military.log.map(function (e) { return e.text; }).join(' | ')"),
    "held back", "the dispatch log names the held shipment");
}

function testWarCancels() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  setSector("minerals", 20);
  run("state.turn = 1;");
  const result = sign({ minerals: 5 }, { energy: 1 });
  eq(result.ok, true, "the agreement signs before the war");
  eq(run("declareWar('player', '" + id + "')"), true, "the player can declare war");
  eq(run("getTradeAgreement(" + JSON.stringify(result.trade.id) + ").status"), "ended",
    "a declaration ends the standing trade");
  eq(run("getTradeAgreement(" + JSON.stringify(result.trade.id) + ").endReason"), "the war ended it",
    "the reason names the war");
  eq(run("getActiveTradeAgreements().length"), 0, "the trade no longer settles");
  eq(run("getEmpire('" + id + "').minerals") >= 0, true, "the reserve survives the cancellation");
}

function testSaveRoundTrip() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  const home = homeSectorId();
  const other = run("state.galaxy.sectors.find(function (s) { return s.id !== " + JSON.stringify(home) + " && s.ring === 1; }).id");
  setSector("minerals", 4, home);
  setSector("minerals", 6, other);
  run("state.turn = 1;");
  const result = sign({ minerals: 10 }, { energy: 2 });
  run("setTradeAgreementRoute(" + JSON.stringify(result.trade.id) + ", 'give', 'minerals', [" +
    JSON.stringify(home) + ", " + JSON.stringify(other) + "])");
  const restored = run("restoreSaveSnapshot(createSaveSnapshot())");
  eq(restored.trades.length, 1, "the standing agreement survives the save");
  eq(restored.trades[0].id, result.trade.id, "with its id");
  eq(restored.trades[0].give.minerals, 10, "and its per-turn terms");
  eq(restored.trades[0].want.energy, 2, "on both sides");
  eq(restored.trades[0].routes.player.from.minerals.length, 2,
    "and both chosen source sectors");
  eq(restored.tradeSerial, 1, "the id serial is restored");
  context.__restored = restored;
  run("state = __restored; state.phase = 'actions'; state.turn = 2;");
  settle();
  eq(worldStock("minerals"), 0, "the restored agreement settles on the next turn");
  eq(worldStock("energy"), 17, "and pays its receipt");

  run("state.trades[0].routes.player.from.minerals = ['sec-nonesuch'];");
  const repaired = run("restoreSaveSnapshot(createSaveSnapshot())");
  eq(repaired.trades[0].routes.player.from.minerals.length, 0,
    "a route into a vanished sector is dropped on load");
  context.__restored = repaired;
  run("state = __restored; state.phase = 'actions';");
  run("getTradeRoutePlan(state.trades[0], getEmpire('" + id + "'))");
  eq(run("state.trades[0].routes.player.from.minerals.length > 0"), true,
    "the plan refills the logical default and the trade can recover");
}

function testUiMarkup() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  setSector("minerals", 20);
  run("state.turn = 1;");
  const result = sign({ minerals: 5 }, { energy: 1 });
  eq(result.ok, true, "the markup fixture signs");
  run("state.ui.empireTab = 'trade'; state.ui.empireTrade = { empireId: '" + id +
    "', give: { minerals: 0, energy: 0 }, want: { energy: 0, minerals: 0 }, manageId: null, confirmCancel: null };");
  const body = run("empireTradeBodyHTML()");
  includes(body, "ONGOING TRADES", "the trade desk lists standing agreements");
  includes(body, "data-empire-trade-manage", "an agreement opens its route editor");
  includes(body, "NEW AGREEMENT", "the desk keeps a signing table");
  includes(body, "5 ⛏ ⇄ 1 ⚡", "the signed terms are on the card");
  includes(body, "TREATIES", "the desk keeps the shared treaty paper");
  includes(body, "VIEW MAP", "the desk offers a star chart preview");
  const panel = run("tradeRoutePanelHTML(getTradeAgreement(" + JSON.stringify(result.trade.id) + "))");
  includes(panel, "YOUR ROUTES", "the route editor has the player's side");
  includes(panel, "THEIR ROUTES", "the route editor shows the power's side");
  includes(panel, "data-empire-trade-sector", "the player can select source sectors");
  includes(panel, "CANCEL TRADE", "the agreement can be cancelled");
  const dossier = run("empireDossierHTML(getEmpire('" + id + "'))");
  excludes(dossier, "ACTIVE AGREEMENTS", "the rival dossier does not repeat the dedicated trade desk");
  excludes(dossier, "data-empire-trade-manage", "and has no route links");
  const debug = run("empireDebugHTML(getEmpire('" + id + "'))");
  includes(debug, "TRADE & SECTOR ROUTES", "the telemetry has a trade and route card");
  includes(debug, "Agreement " + result.trade.id, "the telemetry names the agreement");
  run("openEmpireTradeRoute(" + JSON.stringify(result.trade.id) + ")");
  eq(run("state.ui.empireTrade.manageId"), result.trade.id, "opening the route editor records the trade");
  includes(run("empireTradeBodyHTML()"), "THEIR ROUTES", "the body opens on the route panel");
  run("closeEmpireTradeRoute()");
  eq(run("state.ui.empireTrade.manageId"), null, "closing the route editor returns to the desk");
}

function testOfferAcceptance() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  setSector("minerals", 40);
  run("state.turn = 1;");
  const offer = run("createOffer('" + id + "', 'player', 'trade', { give: { minerals: 5 }, want: { energy: 1 } })");
  ok(!!offer, "a power can put a trade offer on the table");
  eq(run("playerAnswerOffer(" + JSON.stringify(offer.id) + ", true)"), true,
    "accepting the offer signs a standing agreement");
  eq(run("getActiveTradeAgreements('" + id + "').length"), 1,
    "the accepted offer appears in the ongoing list");
  eq(run("state.trades[0].give.minerals"), 5, "with the offered terms");
  eq(run("state.trades[0].want.energy"), 1, "on both sides");
}

function main() {
  testSigning();
  testMultipleSourceSectors();
  testMultiSectorSplitWhenCovered();
  testPhysicalReceipt();
  testRouteEditing();
  testDestinationSplit();
  testShortfallAndCancel();
  testWarCancels();
  testSaveRoundTrip();
  testUiMarkup();
  testOfferAcceptance();
  console.log(checks + " checks passed");
}

main();
