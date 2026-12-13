#!/usr/bin/env node
/* ============================================================
   EMPIRE TAB HARNESS — the chancellery revamp
   The app intentionally has no build step, so this harness loads the
   classic browser scripts in a Node VM with tiny UI stubs. Run it with:

       node tests/empire-tab-harness.js

   It covers the three-section empire tab (my empire / rivals / trade), the
   relative threat and relation helpers, the rival registry and its filters,
   the dedicated dossier, the debug telemetry panel, the trade desk draft and
   its instant deal, the tab/dossier navigation and the transient UI reset in
   the save snapshot.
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
    hideEventLayer: function () {},
    refreshOpenSheet: function () {},
    openRivalSheet: function () {}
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
  run("state = createInitialState('militarist'); state.phase = 'actions'; state.ethic = 'militarist'; state.turn = 6;");
}
function firstId(index) {
  return run("state.empires[" + index + "].id");
}
function firstName(index) {
  return run("state.empires[" + index + "].name");
}
function meetAll() {
  run("state.empires.forEach(function (empire) { markEmpireMet(empire); });");
}
function stand(id, stance, opinion) {
  run("setEmpireRelation(getEmpire(" + JSON.stringify(id) + "), 'player', " +
    JSON.stringify(stance) + ", { opinion: " + opinion + " });");
}

/* ---------- state and helpers ---------- */

function testStateDefaults() {
  reset();
  eq(run("state.ui.empireTab"), "empire", "the empire tab opens on my empire");
  eq(run("state.ui.empireFilter"), "all", "the rival registry starts unfiltered");
  eq(run("state.ui.empireDetail"), null, "no dossier is open at the start");
  eq(run("state.ui.empireTrade"), null, "no trade desk is selected at the start");
}

function testThreatHelpers() {
  reset();
  const id = firstId(0);
  const power = run("getPlayerEmpirePower()");
  ok(power > 0, "the player starts with a fieldable power total");
  const threat = run("getEmpireRelativeThreat(getEmpire(" + JSON.stringify(id) + "))");
  ok(["MINOR", "LESSER", "MATCHED", "MAJOR", "SEVERE"].indexOf(threat.label) !== -1,
    "the relative threat label names one of the five tiers");
  ok(threat.fill >= 3 && threat.fill <= 100, "the threat bar stays inside its track");
  ok(threat.ratio >= 0, "the threat ratio is a non-negative number");
  eq(threat.playerPower, power, "the card reports the same player power as the helper");

  /* A player with nothing fielded turns every armed rival into a severe one. */
  run("state.galaxy.sectors.forEach(function (sector) { sector.fleets = {}; sector.structures = {}; });");
  eq(run("getPlayerEmpirePower()"), 0, "clearing the map leaves no player power");
  const severe = run("getEmpireRelativeThreat(getEmpire(" + JSON.stringify(id) + "))");
  eq(severe.label, "SEVERE", "an armed rival reads severe against an empty player");
  eq(severe.fill, 100, "the severe bar fills its track");

  /* A rival with nothing left reads minor against the restored player. */
  reset();
  run("state.galaxy.sectors.forEach(function (sector) { sector.rivalFleets = {}; " +
    "Object.keys(sector.structures || {}).forEach(function (key) { " +
    "if (sector.structures[key].owner && sector.structures[key].owner !== 'player') delete sector.structures[key]; }); });");
  const minor = run("getEmpireRelativeThreat(getEmpire(" + JSON.stringify(id) + "))");
  eq(minor.label, "MINOR", "a rival with no hulls and no strongholds reads minor");
}

function testRelationHelpers() {
  reset();
  const id = firstId(0);
  stand(id, "war", -10);
  eq(run("getEmpireRelationMood(getEmpire(" + JSON.stringify(id) + ")).label"), "HOSTILE",
    "a war reads hostile");
  const war = run("getEmpireRelationMeter(getEmpire(" + JSON.stringify(id) + "))");
  ok(war.value >= 4 && war.value <= 30, "the hostile band stays below the neutral band");
  eq(war.stance, "war", "the meter carries the raw stance");

  stand(id, "neutral", 0);
  eq(run("getEmpireRelationMood(getEmpire(" + JSON.stringify(id) + ")).label"), "NEUTRAL",
    "a neutral power reads neutral");
  const neutral = run("getEmpireRelationMeter(getEmpire(" + JSON.stringify(id) + "))");
  ok(neutral.value >= 30 && neutral.value <= 70, "the neutral band sits in the middle");

  stand(id, "ally", 40);
  eq(run("getEmpireRelationMood(getEmpire(" + JSON.stringify(id) + ")).label"), "FRIENDLY",
    "an alliance reads friendly");
  const ally = run("getEmpireRelationMeter(getEmpire(" + JSON.stringify(id) + "))");
  ok(ally.value >= 70, "the friendly band sits at the top");
}

/* ---------- rival registry ---------- */

function testRivalRegistry() {
  reset();
  meetAll();
  const a = firstId(0);
  const b = firstId(1);
  const c = firstId(2);
  const d = firstId(3);
  stand(a, "neutral", 30);
  run("signEmpirePact(getEmpire(" + JSON.stringify(a) + "), 'nap');");
  stand(b, "ally", 40);
  stand(c, "war", -20);
  stand(d, "neutral", -5);

  run("els.empireRivalList = { innerHTML: '' }; renderRivalList();");
  const html = run("els.empireRivalList.innerHTML");
  includes(html, "data-empire-dossier", "a rival card opens the dedicated dossier");
  includes(html, firstName(0), "the registry names the first power");
  includes(html, "🛡 PACT", "a signed pact is chipped");
  includes(html, "🤝 ALLY", "an alliance is chipped");
  includes(html, "THREAT", "every card leads with its relative threat");
  includes(html, "HOSTILE", "a war shows its hostile relation label");
  includes(html, "FRIENDLY", "an alliance shows its friendly relation label");
  includes(html, "NEUTRAL", "a neutral power shows its neutral relation label");
  includes(html, "PWR", "the card prints the rival's power");
  excludes(html, "HULLS", "the card no longer prints a hull count");
  excludes(html, "AI STATE", "the card no longer prints the AI state");

  run("els.empireRivalFilters = { innerHTML: '' }; renderRivalFilters();");
  const filters = run("els.empireRivalFilters.innerHTML");
  includes(filters, 'data-empire-filter="all"', "the registry has an all filter");
  includes(filters, 'data-empire-filter="hostile"', "the registry has a hostile filter");
  includes(filters, 'data-empire-filter="neutral"', "the registry has a neutral filter");
  includes(filters, 'data-empire-filter="friendly"', "the registry has a friendly filter");

  run("els.empireRivalsSummary = { innerHTML: '' }; renderEmpireRivalsSummary();");
  const summary = run("els.empireRivalsSummary.innerHTML");
  includes(summary, "CONTACT REGISTRY", "the registry summary has a heading");
  includes(summary, "YOUR POWER", "the summary compares both sides' power");
  includes(summary, "HOSTILE", "the summary counts hostile powers");
  includes(summary, "info-btn", "the registry explains its bars through an info button");

  run("setEmpireRivalFilter('hostile');");
  eq(run("state.ui.empireFilter"), "hostile", "the filter chip updates the registry state");
  run("els.empireRivalList = { innerHTML: '' }; renderRivalList();");
  const hostileOnly = run("els.empireRivalList.innerHTML");
  excludes(hostileOnly, "🤝 ALLY", "the hostile filter hides an alliance card");
  includes(hostileOnly, "HOSTILE", "the hostile filter keeps hostile cards");
  run("setEmpireRivalFilter('all');");
}

/* A player with no hulls against a hostile galaxy needs the capped pressure
   label rather than a runaway 99x. */
function testRivalPressureCap() {
  reset();
  meetAll();
  run("state.galaxy.sectors.forEach(function (sector) { sector.fleets = {}; sector.structures = {}; });");
  run("els.empireRivalsSummary = { innerHTML: '' }; renderEmpireRivalsSummary();");
  includes(run("els.empireRivalsSummary.innerHTML"), "10×+ YOUR POWER",
    "the hostile pressure is capped at ten-times-plus");
}

/* ---------- dossier ---------- */

function testDossier() {
  reset();
  meetAll();
  const id = firstId(0);
  stand(id, "neutral", 30);

  const neutralTable = run("empireDossierHTML(getEmpire(" + JSON.stringify(id) + "))");
  includes(neutralTable, "RIVAL DOSSIER", "the dedicated dossier carries its own heading");
  includes(neutralTable, "POWER &amp; THREAT", "the dossier shows power and threat in one simple block");
  includes(neutralTable, "POWER", "the dossier prints the power level");
  includes(neutralTable, "THREAT", "the dossier prints the relative threat");
  includes(neutralTable, "DIPLOMACY", "the dossier carries the diplomacy panel");
  includes(neutralTable, "HOSTILE", "the relation bar keeps its hostile end");
  includes(neutralTable, "NEUTRAL", "the relation bar keeps its neutral band");
  includes(neutralTable, "FRIENDLY", "the relation bar keeps its friendly end");
  includes(neutralTable, "OFFER ALLIANCE", "a neutral dossier offers an alliance");
  includes(neutralTable, "info-btn", "the dossier explains its numbers behind info buttons");
  excludes(neutralTable, "AI STATE", "the dossier hides the AI state");
  excludes(neutralTable, "HULL TECH", "the dossier hides the hull tech");
  excludes(neutralTable, "FLEET CAP", "the dossier hides the fleet cap");
  excludes(neutralTable, "WORLD CAP", "the dossier hides the world cap");
  excludes(neutralTable, "Border watch", "the dossier hides the border watch");
  excludes(neutralTable, "Current action", "the dossier hides the current action");
  excludes(neutralTable, "Standing orders", "the dossier hides standing orders");
  excludes(neutralTable, "OPEN TRADE DESK", "the dossier points at the dedicated trade tab instead");
  excludes(neutralTable, "data-empire-trade-step", "the dossier has no barter table");
  includes(neutralTable, "DEBUG · OPEN EMPIRE TELEMETRY", "the debug footer is present");
  includes(neutralTable, 'data-empire-debug="' + id + '"', "the debug button names the power");
  const debugIndex = neutralTable.lastIndexOf("dossier-debug-foot");
  const diplomacyIndex = neutralTable.lastIndexOf("DIPLOMACY");
  ok(debugIndex !== -1 && diplomacyIndex !== -1 && debugIndex > diplomacyIndex,
    "the debug button follows the diplomacy panel");

  stand(id, "war", -10);
  run("removeOffersBetween('player', " + JSON.stringify(id) + ");");
  const warTable = run("empireDossierHTML(getEmpire(" + JSON.stringify(id) + "))");
  includes(warTable, "OFFER CEASEFIRE", "a war dossier offers a ceasefire");
  excludes(warTable, "War weariness", "the war dossier no longer prints a weariness row");

  stand(id, "ally", 40);
  const allyTable = run("empireDossierHTML(getEmpire(" + JSON.stringify(id) + "))");
  includes(allyTable, "BREAK ALLIANCE", "an allied dossier offers the break action");

  stand(id, "neutral", 0);
  run("createOffer(" + JSON.stringify(id) + ", 'player', 'alliance');");
  const incoming = run("empireDossierHTML(getEmpire(" + JSON.stringify(id) + "))");
  includes(incoming, "THEIR OFFER", "an incoming offer is labelled");
  includes(incoming, "ACCEPT", "an incoming offer can be accepted from the dossier");
  includes(incoming, "DECLINE", "an incoming offer can be declined from the dossier");
  run("removeOffersBetween('player', " + JSON.stringify(id) + ");");

  run("createOffer('player', " + JSON.stringify(id) + ", 'alliance');");
  const outgoing = run("empireDossierHTML(getEmpire(" + JSON.stringify(id) + "))");
  includes(outgoing, "YOUR OFFER", "an outgoing offer is labelled");
  includes(outgoing, "WITHDRAW OFFER", "an outgoing offer can be withdrawn");
}

/* ---------- debug telemetry ---------- */

function testDebugPanel() {
  reset();
  meetAll();
  const id = firstId(0);
  stand(id, "neutral", 12);
  run("chooseRivalState(getEmpire(" + JSON.stringify(id) + "));");
  const html = run("empireDebugHTML(getEmpire(" + JSON.stringify(id) + "))");
  includes(html, "IDENTITY & FLAGS", "the telemetry has an identity block");
  includes(html, "AI STATE", "the telemetry prints the AI state");
  includes(html, "Standing orders", "the telemetry prints standing orders");
  includes(html, "INTENT ODDS", "the telemetry prints the intent odds");
  includes(html, "Current action", "the telemetry prints the current action");
  includes(html, "HULL TECH & INDUSTRY", "the telemetry prints the hull tech and industry");
  includes(html, "DIPLOMACY & PACT CONDITIONS", "the telemetry prints the pact conditions");
  includes(html, "Alliance needs", "the telemetry prints the alliance bar");
  includes(html, "Non-aggression pact", "the telemetry prints the non-aggression pact state");
  includes(html, "Research agreement", "the telemetry prints the research agreement state");
  includes(html, "RAW EMPIRE RECORD", "the telemetry offers the raw record");
  includes(html, "utilities ·", "the telemetry shows the utility line behind the odds");
  includes(html, 'data-empire-debug-back="1"', "the telemetry can return to the dossier");
}

/* ---------- trade desk ---------- */

function testTradeDesk() {
  reset();
  meetAll();
  const id = firstId(0);
  stand(id, "neutral", 20);
  run("addSectorStock(state.galaxy.sectors.find(function (sector) { return sector.home; }).id, 'minerals', 20);");
  run("state.ui.empireTab = 'trade';");

  const summary = run("empireTradeSummaryHTML()");
  includes(summary, "EXCHANGE LEDGER", "the trade tab leads with the exchange ledger");
  includes(summary, "ACTIVE", "the ledger counts active trade agreements");
  includes(summary, "PARTNERS", "the ledger counts partners");
  includes(summary, "READY", "the ledger counts ready partners");
  excludes(summary, "PACTS", "the ledger no longer counts pacts as trade");
  includes(summary, "info-btn", "the ledger explains standing trade behind an info button");

  const body = run("empireTradeBodyHTML()");
  includes(body, "BARTER TABLE", "the trade desk has a barter table");
  includes(body, "YOU GIVE", "the table has a give side");
  includes(body, "YOU RECEIVE", "the table has a receive side");
  includes(body, "data-empire-trade-step", "the table has steppers");
  includes(body, "data-empire-trade-submit", "the table has a sign button");
  includes(body, "ONGOING TRADES", "the trade desk lists standing agreements");
  includes(body, "SET TERMS", "an empty table asks for terms rather than refusing");
  includes(body, "VIEW MAP", "the desk sells star charts through a map preview");
  includes(body, "100 ⛏ / SECTOR", "the chart row prices charts by the sector");
  excludes(body, 'data-empire-trade-step="want:research', "research is not on the barter table");
  excludes(body, 'data-empire-trade-step="want:influence', "influence is not on the barter table");

  const draft = run("getEmpireTabTradeDraft(" + JSON.stringify(id) + ")");
  eq(draft.give.minerals, 0, "the draft starts empty");
  eq(draft.want.energy, 0, "the receive side starts empty");
  eq(draft.want.research, undefined, "research is not a trade good");
  eq(run("adjustEmpireTabTradeDraft('give', 'minerals', 3);"), 3, "the give stepper adds whole units");
  eq(run("adjustEmpireTabTradeDraft('give', 'minerals', -9);"), 0, "the give stepper clamps at zero");
  eq(run("adjustEmpireTabTradeDraft('want', 'research', 99);"), 0,
    "a research stepper is refused");
  eq(run("adjustEmpireTabTradeDraft('want', 'energy', 99);"),
    run("getExchangeMaxAmount()"), "the receive stepper clamps at the exchange cap");
  run("resetEmpireTabTradeDraft(" + JSON.stringify(id) + ");");
  eq(run("getEmpireTabTradeDraft(" + JSON.stringify(id) + ").want.energy"), 0,
    "the draft resets cleanly");

  run("getEmpireTabTradeDraft(" + JSON.stringify(id) + ").give.minerals = 10;");
  run("getEmpireTabTradeDraft(" + JSON.stringify(id) + ").want.energy = 1;");
  const quote = run("getExchangeQuote(getEmpire(" + JSON.stringify(id) + "), " +
    "getEmpireTabTradeDraft(" + JSON.stringify(id) + ").give, " +
    "getEmpireTabTradeDraft(" + JSON.stringify(id) + ").want)");
  ok(quote.ok, "ten minerals for one energy clears at this goodwill");
  eq(run("submitEmpireTrade(" + JSON.stringify(id) + ")"), true, "the exchange buttons lands the deal");
  eq(run("getEmpirePacts(getEmpire(" + JSON.stringify(id) + ")).lastTradeTurn"), 6,
    "the deal stamps the power's last trade turn");
  eq(run("getEmpire(" + JSON.stringify(id) + ").stats.trades"), 1,
    "the deal counts in the power's record");
  eq(run("getEmpireTabTradeDraft(" + JSON.stringify(id) + ").give.minerals"), 0,
    "a landed deal clears the draft");
  includes(run("getTradeBlocker(getEmpire(" + JSON.stringify(id) + "))"), "signed a trade on turn",
    "the cooldown closes the table afterwards");
}

function testTradeAutoSelect() {
  reset();
  meetAll();
  const warId = firstId(0);
  const readyId = firstId(1);
  stand(warId, "war", -20);
  stand(readyId, "neutral", 30);
  run("state.ui.empireTab = 'rivals';");
  run("state.ui.empireTrade = { empireId: " + JSON.stringify(warId) +
    ", give: { minerals: 0, energy: 0 }, want: { energy: 0, minerals: 0 } };");
  run("changeEmpireTab('trade');");
  eq(run("state.ui.empireTab"), "trade", "the trade tab opens");
  eq(run("state.ui.empireTrade.empireId"), readyId,
    "a closed partner is replaced by the first ready one when the desk opens");
}

/* ---------- siege signals ---------- */

function testSiegeSignals() {
  reset();
  run("state.galaxy.sectors.forEach(function (s) { s.fleets = {}; s.rivalFleets = {}; });");
  const home = run("state.systems.find(function (s) { return s.home; }).id");
  const homeName = run("getSystem('" + home + "').name");
  const id = firstId(0);
  run("(function () {" +
    "  const system = getSystem('" + home + "');" +
    "  const sector = getSector(system.sectorId);" +
    "  setSectorStock(system.sectorId, 'minerals', 20);" +
    "  sector.rivalFleets[hexKey(system.row, system.col)] = " +
    "    [createShip('corvette', { id: 'pill-raider', owner: " + JSON.stringify(id) + " })];" +
    "  system.siege = { by: " + JSON.stringify(id) + ", sinceTurn: state.turn, progress: 4, lastTickTurn: state.turn };" +
    "})()");

  const info = run("getColonySiegeInfo(getSystem('" + home + "'))");
  eq(info.turnsLeft, 2, "the colony card can forecast the siege");
  const pill = run("getColonyAttentionPill(getSystem('" + home + "'), getPlanetBreakdown(getSystem('" + home + "')))");
  includes(pill, "🏴", "the colony card keeps the siege glyph");
  includes(pill, "SIEGE 2T", "the colony card names the siege and its timer");
  includes(pill, "falls in 2 turns", "the pill carries a readable title");

  run("els.empireMilitary = { innerHTML: '' }; renderEmpireMilitary({}, { kills: 0, losses: 0, battles: 0, raids: 0 });");
  const foot = run("els.empireMilitary.innerHTML");
  includes(foot, "🏴", "the military foot keeps the siege glyph");
  includes(foot, homeName, "the military foot names the besieged colony");
  includes(foot, "2T", "the military foot carries the timer");
  includes(foot, "falls in 2 turns", "the military foot carries a readable title");

  const sheet = run("rivalSheetHTML(getEmpire('" + id + "'))");
  includes(sheet, "Pressing", "the dossier keeps the pressing row");
  includes(sheet, homeName, "the dossier names the besieged colony");
  includes(sheet, "Falls in 2T", "the dossier carries the siege timer");
  includes(sheet, "−3 ⛏/T", "the dossier carries the per-turn mineral loss");
  includes(sheet, "−1 STAB/T", "the dossier carries the per-turn stability loss");
  includes(sheet, "Mine burns", "the dossier names the building the attrition will burn");
}

/* ---------- navigation ---------- */

function testNavigation() {
  reset();
  meetAll();
  const id = firstId(0);
  run("state.ui.empireTab = 'rivals';");
  run("openEmpireDossier(" + JSON.stringify(id) + ");");
  eq(run("state.ui.empireDetail.id"), id, "the dossier remembers its power");
  eq(run("state.ui.empireDetail.page"), "actions", "the dossier opens on the action page");
  eq(run("state.ui.empireDetail.returnTab"), "rivals", "the dossier remembers where it came from");
  run("openEmpireTelemetry();");
  eq(run("state.ui.empireDetail.page"), "debug", "the debug button opens the telemetry page");
  run("closeEmpireTelemetry();");
  eq(run("state.ui.empireDetail.page"), "actions", "the telemetry back button returns to the dossier");
  run("closeEmpireDossier();");
  eq(run("state.ui.empireDetail"), null, "the dossier closes");
  eq(run("state.ui.empireTab"), "rivals", "closing the dossier returns to its source tab");
  run("changeEmpireTab('empire');");
  eq(run("state.ui.empireTab"), "empire", "the section tabs switch");
  eq(run("state.ui.empireDetail"), null, "a section switch clears the dossier");
}

/* ---------- save transient state ---------- */

function testSaveTransientReset() {
  reset();
  run("state.ui.empireTab = 'trade'; state.ui.empireFilter = 'hostile';" +
    "state.ui.empireDetail = { id: 'emp-1', page: 'debug', returnTab: 'trade' };" +
    "state.ui.empireTrade = { empireId: 'emp-1', give: { minerals: 3, energy: 0 }, " +
    "want: { energy: 0, minerals: 0 } };");
  const clone = run("cloneSaveState(state)");
  eq(clone.ui.empireTab, "trade", "the open empire section is saved as a preference");
  eq(clone.ui.empireFilter, "hostile", "the rival filter is saved as a preference");
  eq(clone.ui.empireDetail, null, "the dossier is not written into a save");
  eq(clone.ui.empireTrade, null, "the trade draft is not written into a save");
}

/* ---------- run ---------- */

testStateDefaults();
testThreatHelpers();
testRelationHelpers();
testRivalRegistry();
testRivalPressureCap();
testDossier();
testDebugPanel();
testTradeDesk();
testTradeAutoSelect();
testSiegeSignals();
testNavigation();
testSaveTransientReset();

console.log("empire tab harness: " + checks + " checks passed");
