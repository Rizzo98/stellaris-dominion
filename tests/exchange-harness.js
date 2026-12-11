#!/usr/bin/env node
/* ============================================================
   EXCHANGE HARNESS — trade, treaties and star charts
   The app intentionally has no build step, so this harness loads the
   classic browser scripts in a Node VM with tiny UI stubs. Run it with:

       node tests/exchange-harness.js

   It covers the pricing model (base prices, archetype appetites and the
   goodwill margin), the quote the dossier shows, the empire-wide purse, the
   instant trade and its cooldown, both directions of a trade offer, the
   non-aggression pact and its grip on declareWar, the research agreement's
   income line, the chart purchase, the war a truce can turn back into, the
   save round-trip and the two screens.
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

function reset() {
  run("state = createInitialState(null); state.phase = 'actions'; state.ethic = 'militarist';");
  run("state.empires.forEach(function (e) { e.energy = 80; });");
  resetConfig();
}

/* Every test starts from the shipped numbers, so one test that tunes a knob
   cannot leak into the next. */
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
    "  x.chartsCostPerSector = 100;" +
    "  x.chartsMinOpinion = 0;" +
    "  x.napTurns = 20;" +
    "  x.napMinOpinion = 10;" +
    "  x.researchTurns = 20;" +
    "  x.researchMinOpinion = 20;" +
    "  x.researchBonus = 0.25;" +
    "  x.opinionTrade = 3;" +
    "  x.opinionCharts = 5;" +
    "  x.opinionNap = 8;" +
    "  x.opinionNapBroken = -25;" +
    "  x.opinionResearch = 6;" +
    "  x.opinionResearchBroken = -12;" +
    "  const d = CONFIG.diplomacy;" +
    "  d.enabled = true;" +
    "  d.offerTurns = 3;" +
    "  d.maxOffers = 4;" +
    "  d.offerCooldown = 6;" +
    "  d.offerChance = 0.16;" +
    "  d.opinionDrift = 1;" +
    "  d.opinionCeiling = 60;" +
    "  d.allyMinOpinion = 25;" +
    "  const w = CONFIG.war;" +
    "  w.enabled = true;" +
    "  w.minTurn = 7;" +
    "  w.declareChance = 0.14;" +
    "  w.declareCooldown = 8;" +
    "  w.redeclare = true;" +
    "  w.redeclareOpinion = 0;" +
    "  w.redeclareChance = 0.5;" +
    "  CONFIG.rivals.raidLaneRange = 2;" +
    "})()");
}

/* ---------- fixtures ---------- */

function empireId(index) {
  return run("state.empires[" + (index || 0) + "].id");
}
function empireOf(index) {
  return run("getEmpire(state.empires[" + (index || 0) + "].id)");
}
function homeSystem() {
  return run("state.systems.find(function (s) { return s.home; })");
}
function meet(id) {
  run("getEmpire('" + id + "').met = true;");
}
function meetAll() {
  run("state.empires.forEach(function (e) { e.met = true; });");
}
function standing(id, stance, opinion) {
  run("setEmpireRelation(getEmpire('" + id + "'), 'player', " + JSON.stringify(stance) +
    ", { opinion: " + opinion + " })");
}
function opinionOf(id) {
  return run("getEmpireOpinion(getEmpire('" + id + "'), 'player')");
}
function stanceOf(id) {
  return run("getEmpireRelation(getEmpire('" + id + "'), 'player').stance");
}
function stubRng(value) {
  run("state.military.rng = function () { return " + value + "; };");
}
/* A power of a chosen archetype, so a test can price against a known appetite. */
function forceArchetype(index, archetype) {
  run("(function () {" +
    "  const e = state.empires[" + index + "];" +
    "  e.archetype = " + JSON.stringify(archetype) + ";" +
    "  e.aggression = RIVAL_ARCHETYPES[" + JSON.stringify(archetype) + "].aggressionMult * 0.2;" +
    "})()");
}
function giveMinerals(amount) {
  run("addSectorStock(getEconomySectorId(), 'minerals', " + amount + ")");
}
function giveEnergy(amount) {
  run("addSectorStock(getEconomySectorId(), 'energy', " + amount + ")");
}
function logText() {
  return run("state.military.log.map(function (e) { return e.text; }).join(' | ')");
}
function logTones() {
  return run("state.military.log.map(function (e) { return e.tone; }).join(',')");
}

/* ---------- prices and appetites ---------- */

function testPrices() {
  reset();
  const id = empireId(0);

  eq(run("getExchangePrice('minerals')"), 1, "ore is the unit of account");
  eq(run("getExchangePrice('research')"), 3, "science is worth three ore");
  eq(run("getExchangePrice('influence')"), 6, "influence is worth six");
  run("CONFIG.exchange.price.research = 5");
  eq(run("getExchangePrice('research')"), 5, "the price list is live config");
  run("CONFIG.exchange.price.research = 0");
  eq(run("getExchangePrice('research')"), 1, "a zero price falls back to one");
  resetConfig();

  forceArchetype(0, "builder");
  eq(run("getEmpireAppetite(getEmpire('" + id + "'), 'minerals')"), 1.4, "a builder wants ore");
  eq(run("getEmpireAppetite(getEmpire('" + id + "'), 'research')"), 1.25, "and holds its science dear");
  forceArchetype(0, "marauder");
  eq(run("getEmpireAppetite(getEmpire('" + id + "'), 'energy')"), 1.4, "a marauder wants fuel");
  eq(run("getEmpireAppetite(getEmpire('" + id + "'), 'research')"), 0.85, "and parts with data cheaply");
  forceArchetype(0, "opportunist");
  eq(run("getEmpireAppetite(getEmpire('" + id + "'), 'influence')"), 1, "an opportunist is neutral");

  /* An unknown good or a missing archetype has to price, not throw. */
  eq(run("getEmpireAppetite(getEmpire('" + id + "'), 'platinum')"), 1, "an unknown good prices at parity");
  run("getEmpire('" + id + "').archetype = 'nonesuch'");
  eq(run("getEmpireAppetite(getEmpire('" + id + "'), 'minerals')"), 1.15,
    "an unknown archetype falls back to the opportunist table");
  resetConfig();

  /* The margin is the whole honesty of the table: a stranger asks more. */
  meet(id);
  standing(id, "neutral", 0);
  eq(run("getExchangeMargin(getEmpire('" + id + "'))"), 1.4, "a stranger asks the full margin");
  standing(id, "neutral", 20);
  eq(run("getExchangeMargin(getEmpire('" + id + "'))"), 1.225, "goodwill halves the premium");
  standing(id, "neutral", 40);
  eq(run("getExchangeMargin(getEmpire('" + id + "'))"), 1.05, "a friend trades at the floor");
  standing(id, "neutral", 90);
  eq(run("getExchangeMargin(getEmpire('" + id + "'))"), 1.05, "the floor holds however liked the player is");
  standing(id, "neutral", -40);
  eq(run("getExchangeMargin(getEmpire('" + id + "'))"), 1.4, "a grudge cannot push the margin past its top");
}

/* ---------- terms and quotes ---------- */

function testQuote() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 0);
  forceArchetype(0, "builder");
  run("CONFIG.exchange.margin = 1.4");
  run("CONFIG.exchange.marginOpinion = 40");

  eq(run("sanitizeOfferTerms(null)"), null, "no terms is not terms");
  eq(run("sanitizeOfferTerms({ give: { minerals: 5 } })"), null, "a one-sided bundle is not terms");
  eq(run("sanitizeOfferTerms({ give: { minerals: 5 }, want: { gold: 2 } })"), null,
    "a bundle of an unknown good is not terms");
  eq(run("EXCHANGE_WANT.join(',')"), "energy,minerals", "only physical goods can be received");
  const clean = run("sanitizeOfferTerms({ give: { minerals: 5, energy: 3 }, want: { energy: 2 } })");
  eq(clean.give.minerals, 5, "a readable bundle keeps what it was given");
  eq(clean.give.energy, 3, "both goods of a side survive");
  eq(clean.want.energy, 2, "the wanted good survives");
  eq(run("sanitizeOfferTerms({ give: { minerals: 5 }, want: { research: 1 } })"), null,
    "research cannot be received in a trade");
  eq(run("sanitizeOfferTerms({ give: { minerals: 5 }, want: { influence: 1 } })"), null,
    "influence cannot be received in a trade");
  const capped = run("sanitizeOfferTerms({ give: { minerals: 900 }, want: { energy: 900 } })");
  eq(capped.give.minerals, 30, "terms are capped at the per-deal maximum");
  eq(capped.want.energy, 30, "both sides are capped");

  /* An empty table is not a refusal, it is a question not yet asked. */
  const empty = run("getExchangeQuote(getEmpire('" + id + "'), {}, {})");
  eq(empty.ok, false, "an empty table is not a deal");
  eq(empty.reason, "set what you would give", "the quote asks for the giving side");
  const oneSided = run("getExchangeQuote(getEmpire('" + id + "'), { minerals: 10 }, {})");
  eq(oneSided.reason, "set what you would receive", "and then for the receiving side");

  /* 10 ore is worth 14 to a builder; energy costs it 0.9 per unit. */
  const good = run("getExchangeQuote(getEmpire('" + id + "'), { minerals: 10 }, { energy: 2 })");
  eq(good.credit, 14, "ten ore is worth fourteen value points to a builder");
  eq(good.ok, true, "two units of energy close the deal");
  eq(run("formatExchangeValue(13.78125)"), "13.8", "a quote rounds to one decimal for the sheet");

  const bad = run("getExchangeQuote(getEmpire('" + id + "'), { minerals: 10 }, { energy: 12 })");
  eq(bad.ok, false, "twelve energy do not");
  /* 12 energy costs the builder 15.12 and the ore is worth 14, so 1.12 value
     points are missing: one more ore at 1.4. */
  eq(bad.shortfallLabel, "1 more ⛏", "the quote names what would close it");
  eq(bad.shortfall.minerals, 1, "and the amount per resource");
  eq(bad.reason, "it wants 1 more ⛏", "the reason is the shortfall");

  /* Energy is the other way to pay, and a marauder wants it more. */
  forceArchetype(0, "marauder");
  const fuel = run("getExchangeQuote(getEmpire('" + id + "'), { energy: 10 }, { minerals: 2 })");
  eq(fuel.credit, 14, "ten energy is worth fourteen to a marauder");
  ok(fuel.ok, "and buys two units of ore");

  /* A green verdict also carries the cargo. A power that cannot spare the
     energy must refuse at the quote, not after the player presses SIGN. */
  run("getEmpire('" + id + "').energy = 1");
  const reserveShort = run("getExchangeQuote(getEmpire('" + id + "'), { minerals: 10 }, { energy: 5 })");
  eq(reserveShort.ok, false, "a deal it cannot physically pay is not accepted");
  eq(reserveShort.stockShort, "rival", "the quote names the power's reserve");
  eq(reserveShort.stockResource, "energy", "and the good it is short of");
  eq(reserveShort.reason, "it cannot spare that much energy", "with the same words the old toast used");
  run("getEmpire('" + id + "').energy = 5");
  eq(run("getExchangeQuote(getEmpire('" + id + "'), { minerals: 10 }, { energy: 5 })").ok, true,
    "exactly enough energy is enough");
  const playerShort = run("getExchangeQuote(getEmpire('" + id + "'), { minerals: 20 }, { energy: 1 })");
  eq(playerShort.ok, false, "a deal the player cannot pay is not accepted either");
  eq(playerShort.stockShort, "player", "the quote names the player's purse");
  eq(playerShort.reason, "you cannot cover that much minerals", "and says what is missing");

  /* A refuse is not a sale: the quote is the answer, so no offer is created. */
  eq(run("getDiplomacyOffers().length"), 0, "reading a quote never puts anything in the inbox");
}

function testBlockers() {
  reset();
  const id = empireId(0);

  eq(run("getTradeBlocker(getEmpire('" + id + "'))"), "you have not met it",
    "an unmet power cannot be traded with");
  meet(id);
  standing(id, "war", 0);
  eq(run("getTradeBlocker(getEmpire('" + id + "'))"), "you are at war with it",
    "a war closes the table");
  standing(id, "neutral", -30);
  eq(run("getTradeBlocker(getEmpire('" + id + "'))"), "it will not deal at -30 goodwill",
    "a grudge closes it too");
  standing(id, "neutral", 0);
  eq(run("getTradeBlocker(getEmpire('" + id + "'))"), null, "a neutral power will deal");

  run("CONFIG.exchange.enabled = false");
  eq(run("getTradeBlocker(getEmpire('" + id + "'))"), "trade is switched off for this run",
    "the switch closes every table");
  eq(run("isExchangeEnabled()"), false, "and the switch reports itself");
  resetConfig();

  /* The cooldown is per power and dated, so the sheet can say when it lifts. */
  giveMinerals(60);
  eq(run("executeTrade(getEmpire('" + id + "'), { minerals: 10 }, { energy: 2 }).ok"), true,
    "a first deal goes through");
  eq(run("getTradeBlocker(getEmpire('" + id + "'))"), "it signed a trade on turn 1 · ready again on turn 9",
    "the cooldown names the turn the table reopens");
  eq(run("executeTrade(getEmpire('" + id + "'), { minerals: 10 }, { energy: 2 }).ok"), false,
    "a second deal in the same window is refused");
  run("state.turn = 9");
  eq(run("getTradeBlocker(getEmpire('" + id + "'))"), null, "the table reopens on the named turn");
  eq(run("executeTrade(getEmpire('" + id + "'), { minerals: 10 }, { energy: 2 }).ok"), true,
    "and the deal goes through again");
}

/* ---------- the purse ---------- */

function testStock() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 0);
  const home = homeSystem();

  /* Everything the player holds is one purse for a single payment. */
  eq(run("getPlayerStock('minerals')"), 15, "the home ledger starts with its minerals");
  giveMinerals(10);
  eq(run("getPlayerStock('minerals')"), 25, "a sector ledger adds to the purse");
  run("addSectorStock(state.galaxy.sectors.find(function (s) { return s.id !== '" + home.sectorId + "'; }).id, 'minerals', 5)");
  eq(run("getPlayerStock('minerals')"), 30, "another sector's stock counts too");
  eq(run("getPlayerStock('research')"), 0, "research is read from the empire stockpile");
  eq(run("getPlayerStock('influence')"), 5, "and so is influence");
  eq(run("getPlayerStock('platinum')"), 0, "an unknown resource is worth nothing");

  eq(run("spendPlayerStock('minerals', 20)"), 20, "a payment takes what it asked for");
  eq(run("getPlayerStock('minerals')"), 10, "and the purse is lighter by it");
  eq(run("spendPlayerStock('minerals', 400)"), 10, "an overdraw takes only what is there");
  eq(run("getPlayerStock('minerals')"), 0, "and leaves the purse at zero");
  eq(run("getSectorDrawOrder()[0]"), run("getEconomySectorId()"),
    "the sector in view pays first, so the topbar number is the one that moves");

  run("state.resources.influence = 2");
  eq(run("spendPlayerStock('influence', 5)"), 2, "influence pays from the empire stockpile");
  eq(run("state.resources.influence"), 0, "and never goes negative");
  eq(run("grantPlayerStock('influence', 3)"), 3, "a receipt lands in the stockpile");
  eq(run("state.resources.influence"), 3, "the stockpile counts it");
  const before = run("getSectorStock(getEconomySectorId(), 'minerals')");
  eq(run("grantPlayerStock('minerals', 4)"), 4, "a mineral receipt lands in the sector");
  eq(run("getSectorStock(getEconomySectorId(), 'minerals')"), before + 4, "and the ledger shows it");
  eq(run("grantPlayerStock('platinum', 4)"), 0, "an unknown resource cannot be granted");
}

/* ---------- the trade ---------- */

function testTrade() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  forceArchetype(0, "builder");
  giveMinerals(50);
  const reserve = run("getEmpire('" + id + "').minerals");

  const result = run("executeTrade(getEmpire('" + id + "'), { minerals: 10 }, { energy: 3 })");
  eq(result.ok, true, "a quoted agreement signs");
  eq(run("getPlayerStock('minerals')"), 65, "signing does not pay the first shipment");
  eq(run("getPlayerStock('energy')"), 15, "and no energy arrives yet");
  eq(run("getEmpire('" + id + "').minerals"), reserve,
    "the power's reserve is untouched at signing");
  eq(run("getEmpire('" + id + "').stats.trades"), 1, "the power counts the agreement");
  const benefit = run("getTradeBenefit(getEmpire('" + id + "'), { minerals: 10 }, { energy: 3 })");
  eq(benefit.leader, "rival", "the power gains the larger share of this deal");
  eq(run("getTradeOpinionReward(getEmpire('" + id + "'), { minerals: 10 }, { energy: 3 })"), 6,
    "a trade the power gains most from is worth extra goodwill");
  eq(opinionOf(id), 26, "a good agreement is worth goodwill");
  eq(run("getEmpirePacts(getEmpire('" + id + "'))").lastTradeTurn, 1, "and the cooldown is stamped");
  includes(logText(), "signed · 10 ⛏ for 3 ⚡ per turn",
    "the dispatch log records both sides of the agreement");
  includes(logText(), "goodwill +6", "and reports the goodwill the deal earned");
  includes(logTones(), "diplo", "a trade is a diplomacy line");
  eq(run("getActiveTradeAgreements().length"), 1, "the agreement is live");

  run("state.turn = 2;");
  run("resolveTradeAgreements();");
  eq(run("getPlayerStock('minerals')"), 55, "the first end turn pays the ore");
  eq(run("getPlayerStock('energy')"), 18, "and the energy arrives");
  eq(run("getEmpire('" + id + "').minerals"), reserve + 10,
    "the ore lands in the power's reserve, so the deal arms it");

  /* A short purse refuses the next agreement whole, not half of it. */
  run("state.turn = 20");
  run("playerCancelTradeAgreement('" + result.trade.id + "');");
  setMineralStock(0);
  const short = run("executeTrade(getEmpire('" + id + "'), { minerals: 10 }, { energy: 2 })");
  eq(short.ok, false, "a purse that cannot pay refuses");
  eq(short.reason, "It refuses: you cannot cover that much minerals.", "and says what is short");
  eq(run("getPlayerStock('energy')"), 18, "nothing arrives from a refused agreement");

  /* Two resources on the giving side, one on the receiving side. */
  run("state.turn = 40");
  giveMinerals(20);
  giveEnergy(20);
  const mixed = run("executeTrade(getEmpire('" + id + "'), { minerals: 5, energy: 5 }, { minerals: 2 })");
  eq(mixed.ok, true, "a mixed payment signs as one agreement");
  eq(run("getPlayerStock('energy')"), 38, "the energy has not moved at signing");
  run("state.turn = 41;");
  run("resolveTradeAgreements();");
  eq(run("getPlayerStock('energy')"), 33, "the energy leaves on the first shipment");
  eq(run("getPlayerStock('minerals')"), 17, "the ore receipt lands after the ore payment");

  /* The side that gains the larger share earns the edge. A deal that favours
     the player still warms the table, but only by the base courtesy. */
  forceArchetype(0, "marauder");
  standing(id, "neutral", 20);
  const playerLead = run("getTradeBenefit(getEmpire('" + id + "'), { energy: 10 }, { minerals: 11 })");
  eq(playerLead.leader, "player", "the player can be the side that gains most");
  eq(run("getTradeOpinionReward(getEmpire('" + id + "'), { energy: 10 }, { minerals: 11 })"), 3,
    "the power still warms by the base amount when the player leads");

  /* The player-facing action needs a playable turn, like every other action. */
  run("state.phase = 'ended'");
  eq(run("playerTradeWith('" + id + "', { minerals: 10 }, { energy: 2 })"), false,
    "a trade is refused outside a playable turn");
  run("state.phase = 'actions'");
}

function setMineralStock(amount) {
  run("state.galaxy.sectors.forEach(function (s) { setSectorStock(s.id, 'minerals', 0); });");
  if (amount) run("addSectorStock(getEconomySectorId(), 'minerals', " + amount + ")");
}

/* ---------- the draft ---------- */

function testDraft() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 0);
  run("state.ui.sheet = { kind: 'rival', empireId: '" + id + "', systemId: null, slotIndex: null };");

  eq(run("adjustTradeDraft('give', 'minerals', 5)"), 5, "a stepper moves the giving side");
  eq(run("adjustTradeDraft('want', 'energy', 2)"), 2, "and the receiving side");
  eq(run("getTradeDraft().give.minerals"), 5, "the draft holds the amount");
  eq(run("adjustTradeDraft('give', 'minerals', -9)"), 0, "a stepper cannot go below zero");
  eq(run("adjustTradeDraft('give', 'research', 4)"), 0, "research cannot be given");
  eq(run("adjustTradeDraft('want', 'research', 4)"), 0, "research cannot be received either");
  eq(run("adjustTradeDraft('want', 'influence', 4)"), 0, "influence cannot be received");
  eq(run("adjustTradeDraft('want', 'minerals', 4)"), 4, "physical goods can be wanted");
  eq(run("adjustTradeDraft('give', 'minerals', 500)"), 30, "a stepper stops at the per-deal cap");
  eq(run("getTradeDraft().give.minerals"), 30, "and the draft holds the cap");

  run("clearTradeDraft()");
  eq(run("getTradeDraft().give.minerals"), 0, "the draft can be cleared");
  eq(run("getTradeDraft().want.energy"), 0, "on both sides");

  /* A draft is a form on a sheet: with no dossier open there is nothing to
     hold it. */
  run("state.ui.sheet = null");
  const orphan = run("adjustTradeDraft('give', 'minerals', 5)");
  eq(orphan, 5, "the draft still answers");
  eq(run("state.ui.sheet"), null, "but opening one creates no sheet");
}

/* ---------- pacts ---------- */

function testPactGate() {
  reset();
  const id = empireId(0);
  forceArchetype(0, "builder");
  meet(id);
  standing(id, "neutral", 0);

  eq(run("getPactOpinionThreshold(getEmpire('" + id + "'), 'nap')"), 8,
    "a builder signs a pact at eight goodwill");
  eq(run("getPactOpinionThreshold(getEmpire('" + id + "'), 'research')"), 16,
    "and shares its laboratories at sixteen");
  forceArchetype(0, "marauder");
  eq(run("getPactOpinionThreshold(getEmpire('" + id + "'), 'nap')"), 14,
    "a marauder wants more for the same paper");
  forceArchetype(0, "builder");

  eq(run("getPactBlocker(getEmpire('" + id + "'), 'nap')"),
    "it wants more goodwill (0 of 8)", "goodwill is the barrier");
  standing(id, "neutral", 20);
  eq(run("getPactBlocker(getEmpire('" + id + "'), 'nap')"), null, "the barrier lifts with goodwill");
  standing(id, "war", 20);
  eq(run("getPactBlocker(getEmpire('" + id + "'), 'nap')"), "it is at war with you",
    "no paper is signed across a war");
  standing(id, "neutral", 20);
  run("signEmpirePact(getEmpire('" + id + "'), 'nap')");
  eq(run("getPactBlocker(getEmpire('" + id + "'), 'nap')"), "the pact already holds",
    "a pact cannot be signed twice");

  run("CONFIG.exchange.enabled = false");
  eq(run("getPactBlocker(getEmpire('" + id + "'), 'nap')"), "treaties are switched off for this run",
    "the switch closes the chancery too");
  resetConfig();
}

function testPactLifecycle() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  run("state.turn = 6");

  eq(run("playerProposePact('" + id + "', 'nap')"), true, "the player can propose a pact");
  eq(run("getOutgoingOffers().length"), 1, "it waits in the outbox");
  eq(run("getEmpirePact(getEmpire('" + id + "'), 'nap')"), null, "and nothing is signed yet");
  eq(run("answerPlayerOffers(getEmpire('" + id + "'))"), true, "the power answers on its tick");
  const pact = run("getEmpirePact(getEmpire('" + id + "'), 'nap')");
  ok(!!pact, "the pact is signed");
  eq(pact.sinceTurn, 6, "it is dated");
  eq(pact.untilTurn, 25, "and runs for twenty turns from the one it was signed");
  eq(run("getPactTurnsLeft(getEmpire('" + id + "'), 'nap')"), 20, "the sheet can count them down");
  eq(opinionOf(id), 28, "signing is worth goodwill");
  eq(run("getDiplomacyOffers().length"), 0, "the offer leaves the outbox");
  includes(logText(), "Non-aggression pact signed with " + run("getEmpire('" + id + "').name"),
    "the dispatch log records the signature");
  eq(stanceOf(id), "neutral", "a pact is a promise, not a standing");

  /* It binds both sides. */
  eq(run("declareWar('player', '" + id + "')"), false, "the player cannot declare war on a pact partner");
  eq(run("declareWar('" + id + "', 'player')"), false, "and the power cannot either");
  eq(stanceOf(id), "neutral", "the standing is untouched by the refused declaration");

  /* It lapses on the first turn it no longer covers. */
  run("state.turn = 25");
  eq(run("expireDiplomacyPacts()"), 0, "a pact still covers its last turn");
  ok(!!run("getEmpirePact(getEmpire('" + id + "'), 'nap')"), "and is still there");
  run("state.turn = 26");
  eq(run("expireDiplomacyPacts()"), 1, "a pact lapses the turn after its last");
  eq(run("getEmpirePact(getEmpire('" + id + "'), 'nap')"), null, "and is gone from the record");
  includes(logText(), "lapses", "the dispatch log reports the lapse");
  eq(run("declareWar('player', '" + id + "')"), true, "the pair may fight again");
}

function testPactBreak() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);
  run("signEmpirePact(getEmpire('" + id + "'), 'nap')");
  const before = opinionOf(id);

  eq(run("playerBreakPact('" + id + "', 'nap')"), true, "the player can tear a pact up");
  eq(stanceOf(id), "war", "tearing it up is a war footing");
  eq(opinionOf(id), before - 25, "and it costs the goodwill the promise bought");
  eq(run("getEmpirePact(getEmpire('" + id + "'), 'nap')"), null, "no pact survives the break");
  includes(logText(), "You tear up the pact with", "the log says who broke it");
  includes(logTones(), "war", "and reports it as a war");
  eq(run("playerBreakPact('" + id + "', 'nap')"), false, "there is nothing left to break");

  /* The research agreement is a quieter document. */
  reset();
  meet(id);
  standing(id, "neutral", 30);
  run("signEmpirePact(getEmpire('" + id + "'), 'research')");
  const beforeResearch = opinionOf(id);
  eq(run("playerBreakPact('" + id + "', 'research')"), true, "an agreement can be renounced");
  eq(stanceOf(id), "neutral", "renouncing it does not start a war");
  eq(opinionOf(id), beforeResearch - 12, "and costs less goodwill than a broken pact");
  includes(logText(), "renounced", "the log records the renunciation");
}

function testPactToggles() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 30);
  eq(run("playerPactAction('" + id + "', 'nap')"), true, "the one button signs while there is no pact");
  eq(run("getOutgoingOffers().length"), 1, "by putting a question on the table");
  run("answerPlayerOffers(getEmpire('" + id + "'))");
  ok(!!run("getEmpirePact(getEmpire('" + id + "'), 'nap')"), "the pact is in force");
  eq(run("playerPactAction('" + id + "', 'nap')"), true, "and the same button tears it up");
  eq(run("getEmpirePact(getEmpire('" + id + "'), 'nap')"), null, "the pact is gone");
  eq(run("playerPactAction('" + id + "', 'supply')"), false, "an unknown document is refused");

  /* An alliance supersedes paper: a pact with an ally would only block the
     wars the alliance is for. */
  reset();
  meet(id);
  standing(id, "neutral", 40);
  run("signEmpirePact(getEmpire('" + id + "'), 'nap')");
  ok(!!run("getEmpirePact(getEmpire('" + id + "'), 'nap')"), "the pact is in force first");
  eq(run("formAlliance('" + id + "', 'player')"), true, "the alliance is signed");
  eq(run("getEmpirePact(getEmpire('" + id + "'), 'nap')"), null,
    "and it clears the pact with the same power");
  eq(stanceOf(id), "ally", "the alliance is the standing");
}

/* ---------- the research agreement ---------- */

function testResearchTreaty() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 30);
  /* A laboratory in the capital gives the empire research worth boosting. */
  run("(function () {" +
    "  const home = state.systems.find(function (s) { return s.colonized; });" +
    "  home.slots.push({ type: 'lab', level: 3, underConstruction: false, workers: 0 });" +
    "  home.population = 12;" +
    "})()");
  const before = run("getEconomy().income.research");
  ok(before > 0, "the fixture produces research");
  eq(run("getResearchTreatyBonus().empires.length"), 0, "no agreement, no bonus");
  eq(run("getEconomy().income.research"), before, "and the income is untouched");

  eq(run("signEmpirePact(getEmpire('" + id + "'), 'research')"), true, "an agreement is signed");
  eq(run("getResearchTreatyBonus().share"), 0.25, "it adds a quarter of output");
  eq(run("getResearchTreatyBonus().empires.length"), 1, "for the power that signed it");
  const after = run("getEconomy().income.research");
  eq(after, before + Math.round(before * 0.25), "the income line carries the bonus");
  const sources = run("getEconomy().sources.research");
  ok(sources.some(function (source) {
    return source.label.indexOf("Research agreement") === 0 && source.amount > 0;
  }), "and the ledger names the agreement that paid");

  /* The bonus stops when the document does. */
  run("state.turn = 20");
  eq(run("expireDiplomacyPacts()"), 0, "an agreement still covers its last turn");
  eq(run("getEconomy().income.research"), after, "the bonus still pays");
  run("state.turn = 21");
  eq(run("expireDiplomacyPacts()"), 1, "the agreement lapses");
  eq(run("getEconomy().income.research"), before, "and the bonus goes with it");
  eq(run("getResearchTreatyBonus().share"), 0, "no live agreement, no share");
}

/* ---------- charts ---------- */

function testCharts() {
  reset();
  const id = empireId(0);
  const homeSector = homeSystem().sectorId;
  meet(id);
  standing(id, "neutral", 10);
  run("getEmpire('" + id + "').sectorId = " + JSON.stringify(homeSector));

  eq(run("getChartsCostPerSector()"), 100, "a charted sector has a deliberately high price");
  eq(run("getChartsCost(3)"), 300, "the price is per sector, not for the whole bundle");
  const chartSectors = run("getEmpireChartSectors(getEmpire('" + id + "')).map(function (s) { return s.id; })");
  ok(chartSectors.length > 1, "the office has more than one charted sector to sell");
  includes(JSON.stringify(chartSectors), homeSector, "the player's home sector is in the rival's bundle");
  const availability = run("getEmpireChartAvailability(getEmpire('" + id + "'))");
  ok(availability.available.length > 0, "sectors the player has not fully charted are for sale");
  eq(availability.available.length + availability.owned.length, chartSectors.length,
    "every charted sector is either for sale or already on the map");
  eq(run("getChartsMissingCount(getEmpire('" + id + "'))") > 0, true,
    "the sale starts with hexes to chart");

  setMineralStock(0);
  run("state.turn = 4");
  eq(run("getChartsBlocker(getEmpire('" + id + "'))"), null,
    "being short of ore does not close the map office");
  eq(run("getChartPurchaseBlocker(getEmpire('" + id + "'), [" + JSON.stringify(availability.available[0].id) + "])"),
    "not enough minerals (need 100 ⛏)", "the purchase quote names the shortfall");
  giveMinerals(140);
  eq(run("getChartsBlocker(getEmpire('" + id + "'))"), null, "with ore in hand the charts are for sale");

  eq(run("openEmpireChartPreview('" + id + "')"), true, "the chart preview opens");
  eq(run("state.ui.empireTrade.chartPreviewId"), id, "the preview remembers the power");
  eq(run("state.ui.empireTrade.chartSelection").length, 0,
    "the player chooses what to chart from an empty selection");
  const preview = run("empireTradeBodyHTML()");
  includes(preview, "chart-map-svg", "the preview shows a galaxy map");
  includes(preview, "GALAXY CHART OFFICE", "the map is a chart office");
  includes(preview, "data-chart-sector=", "available sectors are selectable on the map");
  includes(preview, "data-chart-select-all", "the map can select every sector");
  includes(preview, "data-chart-clear", "the map can clear the selection");
  includes(preview, "data-empire-charts-buy", "the preview carries the purchase button");
  includes(preview, "100 ⛏", "the preview prints the per-sector price");
  includes(preview, "PER SECTOR", "the price is labelled per sector");
  includes(preview, "NO CHARTS", "sectors outside the power's charts have their own legend");
  includes(preview, "chart-node unavailable", "sectors outside its charts are drawn in the unavailable colour");
  includes(preview, "SELECT SECTORS", "an empty selection asks for sectors before it sells");
  const nodeCount = preview.split('<g class="chart-node').length - 1;
  eq(nodeCount, run("state.galaxy.sectors.length"), "the map shows every galaxy sector");
  const selectableCount = preview.split("data-chart-sector=").length - 1;
  eq(selectableCount, availability.available.length, "only available sectors are selectable");

  const first = availability.available[0].id;
  eq(run("toggleEmpireChartSector('" + first + "')"), true, "a tap changes the selection");
  eq(run("getChartPreviewSelection(getEmpire('" + id + "'))").indexOf(first), 0,
    "the tapped sector is added");
  run("clearEmpireChartSectors()");
  eq(run("getChartPreviewSelection(getEmpire('" + id + "'))").length, 0, "clear empties the selection");
  run("toggleEmpireChartSector('" + first + "')");
  eq(run("confirmEmpireChartPurchase()"), true, "the preview button buys the selected sector");
  eq(run("state.ui.empireTrade.chartPreviewId"), id, "the map stays open for another sector");
  eq(run("getPlayerStock('minerals')"), 40, "one sector costs one per-sector price");
  eq(run("hasEmpireCharts(getEmpire('" + id + "'))"), true, "and the purchase is recorded");
  eq(run("getEmpirePacts(getEmpire('" + id + "'))").chartsTurn, 4, "dated to the turn it was made");
  eq(run("getEmpirePacts(getEmpire('" + id + "'))").chartsSectors.join(','), first,
    "the record names the sector that was bought");
  eq(run("isSectorFullyCharted('" + first + "')"), true, "the bought sector is fully charted");
  eq(run("getEmpireChartAvailability(getEmpire('" + id + "'))").available.some(function (s) { return s.id === '" + first + "'; }), false,
    "a fully charted sector is no longer for sale");
  includes(run("empireTradeBodyHTML()"), "chart-node mapped", "the bought sector turns green on the map");
  includes(logText(), "1 sector for 100 ⛏", "the log counts the sector and the ore");
  eq(run("getChartsMissingCount(getEmpire('" + id + "'))") > 0, true,
    "the rest of the bundle is still missing");
  const partialTreaty = run("empireTreatiesHTML(getEmpire('" + id + "'))");
  includes(partialTreaty, "100 ⛏ / SECTOR", "the treaty row still quotes a per-sector price");
  includes(partialTreaty, "VIEW MAP", "and the player can come back for another sector");

  /* The second purchase is a separate treaty, not a re-buy of the first. */
  giveMinerals(1200);
  run("selectAllEmpireChartSectors()");
  eq(run("confirmEmpireChartPurchase()"), true, "the remaining sectors can be bought later");
  const remaining = run("getEmpireChartAvailability(getEmpire('" + id + "'))").available;
  eq(remaining.length, 0, "after the second purchase nothing is left for sale");
  eq(run("getChartsBlocker(getEmpire('" + id + "'))"), "its charted sectors are already on your map",
    "a fully charted bundle has no chart to sell");
  eq(run("playerBuyCharts('" + id + "')"), false, "and cannot be bought again");
  const doneTreaty = run("empireTreatiesHTML(getEmpire('" + id + "'))");
  includes(doneTreaty, "ON YOUR MAP", "the treaty row reports the finished map");
  excludes(doneTreaty, "VIEW MAP", "and offers no empty chart office");
  eq(run("getChartsMissingCount(getEmpire('" + id + "'))"), 0, "the whole bundle is charted");
  ok(run("isHexExplored(" + run("state.systems.find(function (s) { return s.home; }).row") + ", " +
    run("state.systems.find(function (s) { return s.home; }).col") + ", '" + homeSector + "')"),
    "the atlas really holds the home hexes");
  const chartedCounts = run("getEmpireChartSectors(getEmpire('" + id + "')).map(function (s) { return Object.keys(s.explored).length; })");
  ok(chartedCounts.every(function (count) { return count === 24; }),
    "every hex in every charted sector is written into the atlas");

  /* Charts are data: they stay after the purchase, unlike an ally's vision. */
  run("state.empires.forEach(function (e) { setEmpireRelation(e, 'player', 'neutral'); })");
  eq(run("Object.keys(getSector('" + homeSector + "').explored).length"), 24,
    "the charts survive the standing that bought them");

  reset();
  meet(id);
  standing(id, "war", 10);
  giveMinerals(140);
  eq(run("getChartsBlocker(getEmpire('" + id + "'))"), "it will not sell charts to an enemy",
    "a war closes the map office");
  eq(run("playerBuyCharts('" + id + "')"), false, "and nothing is sold");
}

/* ---------- the powers move ---------- */

function testRivalTradeOffer() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 6);
  forceArchetype(0, "builder");
  stubRng(0);
  run("getEmpire('" + id + "').minerals = 0");

  const terms = run("buildRivalTradeOffer(getEmpire('" + id + "'))");
  ok(!!terms, "a power with an empty reserve asks for ore");
  eq(terms.give.minerals > 0, true, "it asks for a bundle of minerals");
  eq(terms.want.energy > 0, true, "and pays in energy from its reserve");
  eq(!!terms.want.research || !!terms.want.influence, false, "it never pays in research or influence");
  const pay = terms.want.energy;
  ok(pay >= 2, "a single crate is not worth an envoy");
  eq(run("getExchangeQuote(getEmpire('" + id + "'), " + JSON.stringify(terms.give) + ", " +
    JSON.stringify(terms.want) + ").ok"), true,
    "the power is offering its own asking price, so the deal clears");

  eq(run("maybeOfferPlayer(getEmpire('" + id + "'))"), true, "it sends an envoy with the offer");
  const offer = run("getPlayerOffers()[0]");
  eq(offer.kind, "trade", "the envoy proposes a trade");
  eq(!!offer.terms, true, "the offer carries its terms");
  includes(run("getOfferTermsLabel(getPlayerOffers()[0])"), " for ",
    "the inbox can print what is being swapped");

  /* A power that is doing fine has no reason to ask. */
  run("getEmpire('" + id + "').minerals = 500");
  eq(run("buildRivalTradeOffer(getEmpire('" + id + "'))"), null,
    "a full reserve does not shop for ore");

  /* The player can take the deal, and both sides move. */
  reset();
  meet(id);
  standing(id, "neutral", 6);
  stubRng(0);
  run("getEmpire('" + id + "').minerals = 0");
  run("maybeOfferPlayer(getEmpire('" + id + "'))");
  const incoming = run("getPlayerOffers()[0]");
  const ore = incoming.terms.give.minerals;
  const goods = incoming.terms.want.energy;
  const energy = run("getPlayerStock('energy')");
  giveMinerals(40);
  eq(run("playerAnswerOffer('" + incoming.id + "', true)"), true, "the player can accept the trade");
  eq(run("getPlayerStock('minerals')"), 55, "accepting signs the agreement without paying it");
  eq(run("getDiplomacyOffers().length"), 0, "the offer leaves the inbox");
  eq(run("getActiveTradeAgreements('" + id + "').length"), 1, "the accepted offer becomes a standing trade");
  run("state.turn = 2;");
  run("resolveTradeAgreements();");
  eq(run("getPlayerStock('minerals')"), 55 - ore, "the first shipment pays the ore");
  eq(run("getPlayerStock('energy')"), energy + goods, "and the energy arrives");
}

function testOfferAnswering() {
  reset();
  const id = empireId(0);
  meet(id);
  standing(id, "neutral", 20);

  /* A player's pact offer waits for the power's own tick, like a ceasefire. */
  eq(run("createOffer('player', '" + id + "', 'nap')").kind, "nap", "a pact offer can be created");
  eq(run("answerPlayerOffers(getEmpire('" + id + "'))"), true, "the power answers it");
  ok(!!run("getEmpirePact(getEmpire('" + id + "'), 'nap')"), "and signs");
  eq(run("getDiplomacyOffers().length"), 0, "the inbox is clear");

  /* A trade offer without terms is not a question the player can be asked. */
  eq(run("createOffer('" + id + "', 'player', 'trade')"), null,
    "a trade with no terms is refused at creation");
  eq(run("createOffer('" + id + "', 'player', 'trade', { give: { minerals: 5 }, want: { energy: 1 } })") !== null, true,
    "a trade with terms is accepted");
  eq(run("getPlayerOffers().length"), 1, "and lands in the inbox");

  /* Declining a trade costs nothing: it is commerce, not a proposal. */
  const offer = run("getPlayerOffers()[0]");
  eq(run("playerAnswerOffer('" + offer.id + "', false)"), false, "declining answers false");
  eq(run("getPlayerOffers().length"), 0, "and clears the inbox");
}

function testRedeclare() {
  reset();
  const id = empireId(0);
  meet(id);
  run("CONFIG.war.minTurn = 1");
  run("CONFIG.war.declareChance = 1");
  run("CONFIG.war.declareCooldown = 0");
  run("CONFIG.war.redeclareChance = 1");
  stubRng(0);

  standing(id, "neutral", 10);
  eq(run("maybeDeclareWarOnPlayer(getEmpire('" + id + "'))"), false,
    "a power with goodwill keeps the truce");
  standing(id, "neutral", -5);
  eq(run("maybeDeclareWarOnPlayer(getEmpire('" + id + "'))"), true,
    "a power with none takes the war up again");
  eq(stanceOf(id), "war", "the pair is at war");
  includes(logText(), "declares war on you", "the dispatch log says so");

  /* The pact is the answer to that, so it has to hold. */
  reset();
  meet(id);
  run("CONFIG.war.minTurn = 1");
  run("CONFIG.war.declareChance = 1");
  run("CONFIG.war.declareCooldown = 0");
  run("CONFIG.war.redeclareChance = 1");
  stubRng(0);
  standing(id, "neutral", -5);
  run("writeEmpirePact(getEmpire('" + id + "'), 'nap', 20)");
  eq(run("maybeDeclareWarOnPlayer(getEmpire('" + id + "'))"), false,
    "a pact keeps the war away even at zero goodwill");
  eq(stanceOf(id), "neutral", "the truce holds");

  /* An alliance is stronger paper still. */
  run("writeEmpirePact(getEmpire('" + id + "'), 'nap', 1)");
  run("state.turn = 50; expireDiplomacyPacts()");
  run("setEmpireRelation(getEmpire('" + id + "'), 'player', 'ally', { opinion: 40 })");
  eq(run("maybeDeclareWarOnPlayer(getEmpire('" + id + "'))"), false, "an ally never declares");
  eq(stanceOf(id), "ally", "the alliance stands");

  /* The switch turns the whole rule off. */
  run("CONFIG.war.redeclare = false");
  run("setEmpireRelation(getEmpire('" + id + "'), 'player', 'neutral', { opinion: -40 })");
  eq(run("maybeDeclareWarOnPlayer(getEmpire('" + id + "'))"), false,
    "a run may keep its truces permanent");
}

/* ---------- save ---------- */

function testSaveRoundTrip() {
  reset();
  meetAll();
  const id = empireId(0);
  run("state.turn = 9");
  standing(id, "neutral", 30);
  run("signEmpirePact(getEmpire('" + id + "'), 'nap')");
  run("signEmpirePact(getEmpire('" + id + "'), 'research')");
  giveMinerals(600);
  run("playerBuyCharts('" + id + "')");
  const chartBuy = run("getChartsPurchasedSectorIds(getEmpire('" + id + "'))");
  ok(chartBuy.length > 1, "the fixture buys more than one sector");
  run("executeTrade(getEmpire('" + id + "'), { minerals: 10 }, { energy: 2 })");
  run("createOffer('" + empireId(1) + "', 'player', 'trade', { give: { minerals: 12 }, want: { energy: 3 } })");

  context.__exSave = run("JSON.stringify(createSaveSnapshot(state))");
  const restored = run("restoreSaveSnapshot(parseSaveText(__exSave))");
  ok(!!restored.pacts[id], "the pacts survive a save round-trip");
  eq(restored.pacts[id].nap.untilTurn, 28, "a pact keeps its last turn");
  eq(restored.pacts[id].research.sinceTurn, 9, "an agreement keeps its birthday");
  eq(restored.pacts[id].chartsTurn, 9, "a chart purchase keeps its turn");
  eq(restored.pacts[id].chartsSectors.length, chartBuy.length, "and every bought sector survives");
  eq(restored.pacts[id].lastTradeTurn, 9, "and a deal keeps its cooldown");
  const tradeOffer = restored.diplomacy.offers.find(function (offer) { return offer.kind === "trade"; });
  ok(!!tradeOffer, "a trade offer survives");
  eq(tradeOffer.terms.give.minerals, 12, "with its terms");
  eq(tradeOffer.terms.want.energy, 3, "on both sides");

  /* Corrupted treaties are filtered, not trusted. */
  const broken = run("(function () {" +
    "  const copy = JSON.parse(JSON.stringify(state));" +
    "  copy.pacts = {" +
    "    '" + id + "': { nap: { sinceTurn: 3, untilTurn: 22 }, chartsTurn: 4," +
    "      chartsSectors: [state.galaxy.sectors[0].id, state.galaxy.sectors[0].id, 'sec-nonesuch', 42]," +
    "      lastTradeTurn: 5 }," +
    "    'emp-nonesuch': { nap: { sinceTurn: 'x', untilTurn: 0 } }," +
    "    '" + empireId(1) + "': { research: { sinceTurn: 2, untilTurn: 21 } }," +
    "    'bad-record': 'not a pact'" +
    "  };" +
    "  copy.diplomacy.offers = [" +
    "    { id: 'offer-20', fromId: 'player', toId: '" + id + "', kind: 'trade' }," +
    "    { id: 'offer-21', fromId: 'player', toId: '" + id + "', kind: 'trade'," +
    "      terms: { give: { minerals: 4 }, want: { energy: 1 } } }" +
    "  ];" +
    "  return JSON.stringify(copy);" +
    "})()");
  context.__exBroken = broken;
  const brokenRestored = run("restoreSaveSnapshot({ format: 'stellar-dominion-save', version: SAVE_VERSION, state: JSON.parse(__exBroken), rngStreams: {} })");
  eq(Object.keys(brokenRestored.pacts).length, 2, "only the readable pact records survive");
  eq(brokenRestored.pacts[id].chartsSectors.length, 1,
    "a corrupt chart list keeps only the sector the map still has");
  eq(brokenRestored.pacts[id].chartsSectors[0], run("state.galaxy.sectors[0].id"),
    "and keeps the valid sector id");
  eq(!!brokenRestored.pacts[empireId(1)], true, "a record with one good pact is kept");
  eq(brokenRestored.diplomacy.offers.length, 1, "a trade offer with no terms is dropped");
  eq(brokenRestored.diplomacy.offers[0].id, "offer-21", "the readable trade offer survives");

  /* A save from before treaties opens with none of it. */
  const legacy = run("(function () {" +
    "  const copy = JSON.parse(JSON.stringify(state));" +
    "  delete copy.pacts;" +
    "  return JSON.stringify(copy);" +
    "})()");
  context.__exLegacy = legacy;
  const legacyRestored = run("restoreSaveSnapshot({ format: 'stellar-dominion-save', version: SAVE_VERSION, state: JSON.parse(__exLegacy), rngStreams: {} })");
  eq(Object.keys(legacyRestored.pacts).length, 0, "a legacy save opens with no treaties");
}

/* ---------- surfaces ---------- */

function testUi() {
  reset();
  meetAll();
  const id = empireId(0);
  standing(id, "neutral", 30);
  giveMinerals(40);
  run("state.ui.sheet = { kind: 'rival', empireId: '" + id + "', systemId: null, slotIndex: null };");

  let html = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(html, "TREATIES", "the dossier shows the treaties section");
  includes(html, "EXCHANGE", "the dossier shows the barter table");
  includes(html, "NON-AGGRESSION PACT", "a neutral power offers a pact");
  includes(html, "RESEARCH AGREEMENT", "and a research agreement");
  includes(html, "VIEW MAP", "and previews its charts");
  includes(html, "YOU GIVE", "the table names the giving side");
  includes(html, "YOU RECEIVE", "and the receiving side");
  includes(html, "THEY REFUSE", "an empty table is refused");
  ok(html.indexOf('data-exchange="give:minerals:1"') !== -1, "the steppers carry the side and the good");
  ok(html.indexOf('data-exchange="want:energy:-1"') !== -1, "both directions are steppable");
  ok(html.indexOf('data-exchange="want:research:-1"') === -1, "research has no stepper");

  run("adjustTradeDraft('give', 'minerals', 10); adjustTradeDraft('want', 'energy', 2);");
  html = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(html, "THEY ACCEPT", "a clearing table is accepted");
  includes(html, "SIGN TRADE</button>", "and the button is there to take it");
  ok(!/data-exchange-submit="1" disabled/.test(html), "the button is enabled");

  /* A power that cannot pay must not get a green THEY ACCEPT. */
  run("getEmpire('" + id + "').energy = 1; adjustTradeDraft('want', 'energy', 3);");
  html = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(html, "STOCK SHORT", "a short reserve is shown as a stock problem");
  excludes(html, "THEY ACCEPT", "and never as a green acceptance");
  ok(/data-exchange-submit="1" disabled/.test(html), "the sign button is disabled");
  includes(html, "cannot spare that much energy", "the quote names the missing cargo");

  /* The chancellery table reads the same quote. */
  run("getEmpireTabTradeDraft('" + id + "'); adjustEmpireTabTradeDraft('give', 'minerals', 10); adjustEmpireTabTradeDraft('want', 'energy', 5);");
  html = run("empireBarterTableHTML(getEmpire('" + id + "'))");
  includes(html, "STOCK SHORT", "the trade desk also names a short reserve");
  excludes(html, "THEY ACCEPT", "and does not green-light the deal");
  ok(html.indexOf('data-empire-trade-submit="' + id + '" disabled') !== -1, "the desk sign button is disabled");
  includes(html, "cannot spare that much energy", "the desk quote names the missing cargo");

  run("getEmpire('" + id + "').energy = 80; adjustTradeDraft('want', 'energy', 30);");
  html = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(html, "THEY REFUSE", "a table that does not clear is refused");
  ok(/data-exchange-submit="1" disabled/.test(html), "and the button is disabled");
  includes(html, "more ⛏", "the sheet names what would close it");

  /* Signed paper reads back as a standing, not as an offer. */
  run("signEmpirePact(getEmpire('" + id + "'), 'nap')");
  html = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(html, "SIGNED · 20 TURNS", "the pact shows its remaining turns");
  includes(html, "BREAK", "and the button that ends it");
  includes(run("getPlayerTreatyLabel(getEmpire('" + id + "'))"), "PACTED",
    "the rival card gets a pact word instead of neutral");
  /* The rival card carries the pact chip, not the neutral one. */
  run("els.empireRivalList = { innerHTML: '' };");
  run("renderRivalList()");
  const cards = run("els.empireRivalList.innerHTML");
  includes(cards, "🛡 PACT", "the rival card shows the pact");
  excludes(cards, "⚖ NEUTRAL", "and no longer reads as a plain neutral");

  /* The envelope in the empire tab prints the terms of a trade. */
  run("els.empireEnvoyInbox = { innerHTML: '' }; els.empireEnvoyLabel = { hidden: true };");
  run("createOffer('" + empireId(1) + "', 'player', 'trade', { give: { minerals: 12 }, want: { energy: 3 } })");
  run("renderEnvoyInbox()");
  const inbox = run("els.empireEnvoyInbox.innerHTML");
  includes(inbox, "12 ⛏", "the inbox shows what the trade asks for");
  includes(inbox, "3 ⚡", "and what it pays");
  includes(inbox, "proposes a trade", "the card names the offer");
  eq(run("els.empireEnvoyLabel.hidden"), false, "an offer un-hides the envoys section");
}

/* ---------- a long run ---------- */

function testLongRun() {
  reset();
  meetAll();
  run("(function () {" +
    "  CONFIG.diplomacy.offerChance = 1;" +
    "  CONFIG.diplomacy.offerCooldown = 0;" +
    "  CONFIG.exchange.cooldown = 0;" +
    "  CONFIG.war.minTurn = 3;" +
    "  CONFIG.war.declareChance = 0.4;" +
    "  CONFIG.war.minFleetRatio = 0;" +
    "  state.empires.forEach(function (e) {" +
    "    setEmpireRelation(e, 'player', 'neutral', { opinion: 30 });" +
    "  });" +
    "  addSectorStock(getEconomySectorId(), 'minerals', 400);" +
    "  addSectorStock(getEconomySectorId(), 'energy', 400);" +
    "})()");

  for (let turn = 0; turn < 40; turn += 1) {
    run("state.turn += 1; runRivalTurn(); resolveMilitaryTurn();");
    /* The player answers every trade put in front of them, and takes the
       table whenever it clears. That is the loop the package is for. */
    run("(function () {" +
      "  getPlayerOffers().filter(function (o) { return o.kind === 'trade'; }).forEach(function (o) {" +
      "    playerAnswerOffer(o.id, true);" +
      "  });" +
      "  state.empires.forEach(function (e) {" +
      "    if (!e.met || getTradeBlocker(e)) return;" +
      "    const quote = getExchangeQuote(e, { minerals: 8 }, { energy: 1 });" +
      "    if (quote.ok) playerTradeWith(e.id, { minerals: 8 }, { energy: 1 });" +
      "  });" +
      "  resolveTradeAgreements();" +
      "})()");
  }

  ok(run("getDiplomacyOffers().every(function (o) { return DIPLOMACY_OFFER_KINDS.indexOf(o.kind) !== -1; })"),
    "every standing offer has a known kind");
  ok(run("getDiplomacyOffers().every(function (o) { return o.kind !== 'trade' || !!sanitizeOfferTerms(o.terms); })"),
    "every trade in the inbox carries readable terms");
  ok(run("state.empires.every(function (e) {" +
    "  return ['war', 'neutral', 'ally'].indexOf(getEmpireRelation(e, 'player').stance) !== -1;" +
    "})"), "every power keeps a valid standing");
  ok(run("(function () {" +
    "  return Object.keys(state.pacts).every(function (id) {" +
    "    const record = state.pacts[id];" +
    "    return ['nap', 'research'].every(function (kind) {" +
    "      const pact = record[kind];" +
    "      return !pact || (pact.untilTurn >= pact.sinceTurn && pact.untilTurn >= state.turn);" +
    "    });" +
    "  });" +
    "})()"), "no pact is over or upside down");
  ok(run("Object.keys(state.pacts).length > 0"), "the run produces treaties");
  ok(run("state.empires.some(function (e) { return e.stats && e.stats.trades > 0; })"),
    "the run produces trade");
  ok(run("state.empires.every(function (e) { return (e.minerals || 0) >= 0; })"),
    "no power goes into mineral debt");
  ok(run("state.resources.research >= 0 && state.resources.influence >= 0"),
    "the empire stockpile never goes negative");
  ok(run("state.military.log.length <= CONFIG.military.logLimit"), "the dispatch log stays capped");
}

function main() {
  testPrices();
  testQuote();
  testBlockers();
  testStock();
  testTrade();
  testDraft();
  testPactGate();
  testPactLifecycle();
  testPactBreak();
  testPactToggles();
  testResearchTreaty();
  testCharts();
  testRivalTradeOffer();
  testOfferAnswering();
  testRedeclare();
  testSaveRoundTrip();
  testUi();
  testLongRun();
  console.log("exchange harness: " + checks + " checks passed");
}

main();
