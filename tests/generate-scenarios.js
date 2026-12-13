#!/usr/bin/env node
/* ============================================================
   SCENARIO GENERATOR — writes the committed scenario save files
   The app is a static classic-script page, so a scenario has to be readable
   without a fetch() (that would break double-clicking index.html). Each save
   is therefore wrapped in a tiny classic script that publishes it on
   window.SCENARIO_SAVES. The wrapper adds no build step: the browser simply
   loads the file as a script when a scenario is chosen.

   Run it with:

       node tests/generate-scenarios.js

   The state is built from the same createInitialState() a new match uses, then
   only the pieces a scenario needs are changed. Regenerate the files whenever
   the save shape or a scenario changes; the scenario harness validates them.
   ============================================================ */

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
/* The galaxy every committed fixture is built in. It is deliberately separate
   from CONFIG.galaxy.seed so the scenario library keeps its worlds (Deneb,
   Solara, Rigel) when the default new-game seed changes. */
const SCENARIO_SEED = 2886339632;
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
  "js/core/save.js"
];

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
/* Keep the fixture ids stable across regenerations. The fixture galaxy's seed
   is pinned too: it is a committed artifact, and letting a changing default
   seed rewrite every scenario's worlds would make a one-scenario edit churn
   the whole library. */
vm.runInContext(
  "runCounter = 0; shipIdCounter = 0; CONFIG.galaxy.seed = " + SCENARIO_SEED + ";",
  context
);

/* The builders run inside the game's VM so they use the real factories and
   helpers. They return both the save and the manifest row, because the row's
   summary and focus are derived from the same state the file holds. */
const builders = vm.runInContext(`(function () {
  function prepareBase() {
    state = createInitialState("militarist");
    state.phase = "actions";
    state.currentEvent = null;
    state.turn = 7;
    state.ethic = "militarist";
    state.ui.activeTab = "map";
    state.ui.mapMode = "sector";
    state.military.log = [];
    /* The two end-turns a scenario asks for must not be interrupted by the
       encounter deck or a civil-unrest roll. A future deck turn and a full
       stability bar keep the fixture focused on the siege. */
    state.events.nextTurn = 12;
    state.events.count = 0;
    state.events.history = [];
    state.stability = 100;
    state.empires.forEach(function (empire) {
      /* Curated fixtures freeze the other powers: a scenario should show one
         mechanic, not whatever the AI happens to roll that turn. */
      empire.active = false;
      empire.met = true;
      empire.stateId = "patrol";
      empire.stateTurns = 4;
      empire.campaign = null;
    });
    return state;
  }

  function clearAt(sector, key) {
    if (sector.fleets && sector.fleets[key]) delete sector.fleets[key];
    if (sector.rivalFleets && sector.rivalFleets[key]) delete sector.rivalFleets[key];
  }

  function removeStrongholds(sector, ownerId) {
    Object.keys(sector.structures || {}).forEach(function (key) {
      const structure = sector.structures[key];
      if (!structure || structure.owner !== ownerId) return;
      if (typeof isStrongholdStructure === "function" && isStrongholdStructure(structure)) {
        delete sector.structures[key];
      }
    });
  }

  function corvette(id, name, owner) {
    return createShip("corvette", { id: id, name: name, owner: owner });
  }

  function destroyer(id, name, owner) {
    return createShip("destroyer", { id: id, name: name, owner: owner });
  }

  function finish(id, name, tag, emoji, summary, focusId) {
    const save = createSaveSnapshot(state);
    save.savedAt = new Date().toISOString();
    save.scenario = {
      id: id,
      name: name,
      tag: tag,
      emoji: emoji,
      summary: summary,
      focusSystemId: focusId,
      turn: state.turn,
      generatedBy: "tests/generate-scenarios.js"
    };
    const meta = {
      id: id,
      name: name,
      tag: tag,
      emoji: emoji,
      turn: state.turn,
      summary: summary,
      file: id + ".js",
      focus: focusId
    };
    return { save: save, meta: meta };
  }

  function buildAssault() {
    prepareBase();
    const empire = state.empires.find(function (entry) { return entry.ring === 1; }) || state.empires[0];
    const target = getSystem(empire.capitalSystemId);
    if (!target) throw new Error("The assault target has no capital.");
    const sector = getSector(target.sectorId);
    const key = hexKey(target.row, target.col);
    empire.active = false;
    empire.met = true;
    empire.minerals = 9;
    empire.lastAction = "Holding " + target.name;
    empire.lastActionTurn = 6;
    /* No defending hull and no stronghold on the world: the card and the two
       end-turns are the only thing under test. */
    clearAt(sector, key);
    removeStrongholds(sector, empire.id);
    sector.fleets[key] = [
      corvette("scenario-assault-1", "Assault Corvette"),
      corvette("scenario-assault-2", "Assault Corvette")
    ];
    sector.explored[key] = true;
    sector.visited = true;
    target.siege = {
      by: "player",
      sinceTurn: 6,
      progress: 4,
      lastTickTurn: 7,
      attritionDone: false
    };
    target.raidIntercepted = false;
    state.ui.activeSector = target.sectorId;
    state.military.sacks = 1;
    state.military.salvage = 3;
    pushMilitaryLog({
      tone: "victory",
      empireId: empire.id,
      text: "Your fleet presses " + target.name + " · 4/7 · +3 ⛏"
    });
    const info = getColonySiegeInfo(target);
    const summary = target.name + " is at " + info.percent + "%. " +
      info.turnsLeft + " turns from falling.";
    return finish(
      "siege-enemy-colony",
      "Siege an enemy colony",
      "ASSAULT",
      "🏴",
      summary,
      target.id
    );
  }

  function buildDefended() {
    prepareBase();
    const empire = state.empires.find(function (entry) { return entry.ring === 1; }) || state.empires[0];
    const target = getSystem(empire.capitalSystemId);
    if (!target) throw new Error("The defended assault target has no capital.");
    const sector = getSector(target.sectorId);
    const key = hexKey(target.row, target.col);
    empire.active = false;
    empire.met = true;
    empire.minerals = 9;
    empire.lastAction = "Reinforced " + target.name;
    empire.lastActionTurn = 6;
    /* The relief squadron keeps the siege from ticking while it lives: the
       first end-turn is the battle that clears the orbit, not a free tick. */
    clearAt(sector, key);
    removeStrongholds(sector, empire.id);
    const guard = [
      corvette("scenario-defended-guard-1", "Rigel Guard", empire.id),
      corvette("scenario-defended-guard-2", "Rigel Guard", empire.id)
    ];
    sector.fleets[key] = [
      destroyer("scenario-defended-1", "Siege Destroyer"),
      destroyer("scenario-defended-2", "Siege Destroyer"),
      corvette("scenario-defended-3", "Siege Corvette")
    ];
    sector.rivalFleets[key] = guard;
    sector.explored[key] = true;
    sector.visited = true;
    target.siege = {
      by: "player",
      sinceTurn: 6,
      progress: 3,
      lastTickTurn: 7,
      attritionDone: false
    };
    target.raidIntercepted = false;
    state.ui.activeSector = target.sectorId;
    state.military.sacks = 1;
    state.military.salvage = 3;
    const info = getColonySiegeInfo(target);
    pushMilitaryLog({
      tone: "rival",
      empireId: empire.id,
      text: empire.short + " relief squadron reaches " + target.name +
        " · siege at " + info.progress + "/" + info.needed
    });
    const summary = target.name + " is at " + info.percent + "%. " +
      guard.length + " ships guard it. " + info.turnsLeft + " turns from falling.";
    return finish(
      "siege-defended-colony",
      "Break the orbital guard",
      "ASSAULT",
      "⚔",
      summary,
      target.id
    );
  }

  function buildDefence() {
    prepareBase();
    const home = state.systems.find(function (system) { return system.home; });
    if (!home) throw new Error("The run has no capital.");
    const sector = getSector(home.sectorId);
    const key = hexKey(home.row, home.col);
    const empire = state.empires.find(function (entry) { return entry.ring === 1; }) || state.empires[0];
    empire.active = false;
    empire.met = true;
    empire.lastAction = "Pressing " + home.name;
    empire.lastActionTurn = 6;
    /* The capital's own fleet is removed so the first end-turn shows the
       siege tick, not a battle that happens to share the hex. */
    clearAt(sector, key);
    sector.rivalFleets[key] = [
      corvette("scenario-defence-1", "Rigel Raider", empire.id),
      corvette("scenario-defence-2", "Rigel Raider", empire.id)
    ];
    sector.economy.minerals = 12;
    home.siege = {
      by: empire.id,
      sinceTurn: 6,
      progress: 2,
      lastTickTurn: 7,
      attritionDone: false
    };
    home.raidIntercepted = false;
    state.military.raids = 1;
    state.ui.activeSector = home.sectorId;
    pushMilitaryLog({
      tone: "raid",
      empireId: empire.id,
      text: empire.name + " presses " + home.name + " · 2/6 · −3 ⛏"
    });
    const info = getColonySiegeInfo(home);
    const summary = home.name + " is at " + info.percent + "%. " +
      info.turnsLeft + " turns from falling.";
    return finish(
      "colony-under-siege",
      "A colony is sieged",
      "DEFENCE",
      "🛡",
      summary,
      home.id
    );
  }

  /* ---------- treaties ---------- */

  /* A treaty needs a power that can still answer. A dormant empire offers no
     pact, pays no research share and sells no charts, so the partner is the
     one power left awake. Its fleet decisions and its envoy are parked: the
     fixture is about the paper, not what the AI happens to roll. */
  function prepareTreaty(opinion) {
    prepareBase();
    state.turn = 19;
    /* A pact signed on turn 1 runs until turn 20, so this opening is two turns
       from the end. The deck is parked beyond both tested turns. */
    state.events.nextTurn = 30;
    const partner = state.empires.find(function (entry) { return entry.ring === 1; }) || state.empires[0];
    if (!partner || !partner.capitalSystemId) {
      throw new Error("The treaty scenario has no partner.");
    }
    partner.active = true;
    partner.met = true;
    partner.stateId = "patrol";
    partner.stateTurns = 6;
    partner.campaign = null;
    /* A fresh declaration or a fresh envoy would be a second mechanic and a
       die roll on top of the treaty. */
    partner.warDeclaredTurn = state.turn;
    partner.minerals = 40;
    state.diplomacy.lastOfferTurn[partner.id] = state.turn;
    setEmpireRelation(partner, "player", "neutral", { opinion: opinion, sinceTurn: 1 });
    state.empires.forEach(function (entry) {
      if (entry && entry.id !== partner.id) entry.met = false;
    });
    const home = state.systems.find(function (system) { return system.home; });
    if (!home) throw new Error("The treaty scenario has no capital.");
    state.ui.activeSector = home.sectorId;
    return { partner: partner, home: home };
  }

  /* A dispatch written today would be stamped T19, but the pact's birthday is
     turn 1; stamp the signature on the day it was actually signed. */
  function pushPriorLog(turn, entry) {
    const current = state.turn;
    state.turn = turn;
    pushMilitaryLog(entry);
    state.turn = current;
  }

  function buildPact() {
    const base = prepareTreaty(18);
    const partner = base.partner;
    const pact = { sinceTurn: 1, untilTurn: 20 };
    state.pacts[partner.id] = { nap: pact };
    partner.lastAction = "Signed a pact with you";
    partner.lastActionTurn = 1;
    pushPriorLog(1, {
      tone: "alliance",
      empireId: partner.id,
      text: "Non-aggression pact signed with " + partner.name + " · until turn " + pact.untilTurn
    });
    const turns = getPactTurnsLeft(partner, "nap");
    const summary = partner.short + "'s pact lapses in " + turns +
      (turns === 1 ? " turn." : " turns.");
    return finish(
      "non-aggression-pact",
      "The pact runs out",
      "PACT",
      "🛡",
      summary,
      base.home.id
    );
  }

  function buildResearch() {
    const base = prepareTreaty(24);
    const partner = base.partner;
    const pact = { sinceTurn: 1, untilTurn: 20 };
    state.pacts[partner.id] = { research: pact };
    partner.lastAction = "Shared its laboratories";
    partner.lastActionTurn = 1;
    /* The agreement pays a share of what the empire already produces, so the
       capital gets the laboratory that makes the share real. */
    base.home.slots[2] = { type: "lab", level: 1, underConstruction: false, workers: 0 };
    pushPriorLog(1, {
      tone: "alliance",
      empireId: partner.id,
      text: "Research agreement signed with " + partner.name + " · until turn " + pact.untilTurn
    });
    const turns = getPactTurnsLeft(partner, "research");
    const line = getEconomy().sources.research.find(function (source) {
      return source && source.label.indexOf("Research agreement · " + partner.name) === 0;
    });
    const bonus = line ? line.amount : 0;
    if (bonus <= 0) throw new Error("The research agreement pays nothing.");
    const summary = partner.short + "'s research agreement adds " + bonus + "🔬. " +
      turns + (turns === 1 ? " turn left." : " turns left.");
    return finish(
      "research-agreement",
      "The labs go quiet",
      "SCIENCE",
      "🔬",
      summary,
      base.home.id
    );
  }

  function buildCharts() {
    const base = prepareTreaty(22);
    const partner = base.partner;
    const sector = getSector(partner.sectorId);
    if (!sector) throw new Error("The chart seller has no home sector.");
    /* One prior purchase: the seller's home sector is already in the atlas,
       so the chart office opens with a bought sector behind it. */
    const charted = revealEmpireCharts(partner, [sector.id]);
    const record = ensureEmpirePacts(partner);
    record.chartsSectors = [sector.id];
    record.chartsTurn = state.turn;
    partner.lastAction = "Sold you 1 sector of charts";
    partner.lastActionTurn = state.turn;
    pushMilitaryLog({
      tone: "diplo",
      empireId: partner.id,
      text: "Charts of " + partner.name + " bought · 1 sector for " +
        getChartsCost(1) + " ⛏ · " + charted + " hexes charted"
    });
    /* One end-turn short of the next sector: the next turn's ore covers it,
       so the fixture reaches the buy button through the turn pipeline. */
    const cost = getChartsCost(1);
    const income = getSectorEconomy(base.home.sectorId).income.minerals;
    setSectorStock(base.home.sectorId, "minerals", Math.max(0, cost - Math.floor(income)));
    if (getPlayerStock("minerals") >= cost) {
      throw new Error("The chart purse already covers the price.");
    }
    const availability = getEmpireChartAvailability(partner);
    if (!availability.available.length) throw new Error("The chart seller has nothing for sale.");
    const shortfall = Math.max(0, cost - getPlayerStock("minerals"));
    const sectors = availability.available.length;
    const summary = partner.short + "'s charts: " + sectors +
      (sectors === 1 ? " sector" : " sectors") + " left, " + shortfall + " ⛏ short.";
    return finish(
      "star-charts",
      "One turn from the charts",
      "CHARTS",
      "🗺",
      summary,
      base.home.id
    );
  }

  return {
    buildAssault: buildAssault,
    buildDefended: buildDefended,
    buildDefence: buildDefence,
    buildPact: buildPact,
    buildResearch: buildResearch,
    buildCharts: buildCharts
  };
})()`, context);

const outDir = path.join(root, "scenarios");
fs.mkdirSync(outDir, { recursive: true });

function writeModule(file, assignment) {
  const content = "/* Generated by tests/generate-scenarios.js — do not edit by hand. */\n" +
    "(function (root) {\n" +
    "  " + assignment + "\n" +
    "})(typeof window !== \"undefined\" ? window : globalThis);\n";
  fs.writeFileSync(path.join(outDir, file), content, "utf8");
}

function writeScenario(built) {
  const save = built.save;
  context.__scenarioSave = save;
  vm.runInContext("readSaveSnapshot(__scenarioSave)", context);
  const focusId = save.scenario.focusSystemId;
  const focus = save.state.systems.find(function (system) { return system && system.id === focusId; });
  if (!focus) throw new Error(built.meta.id + ": focus " + focusId + " is not in the save.");
  const json = JSON.stringify(save, null, 2);
  const assignment = "root.SCENARIO_SAVES = root.SCENARIO_SAVES || {};\n" +
    "  root.SCENARIO_SAVES[" + JSON.stringify(built.meta.id) + "] = " + json + ";";
  writeModule(built.meta.file, assignment);
  return built.meta;
}

const metas = [];
metas.push(writeScenario(builders.buildAssault()));
metas.push(writeScenario(builders.buildDefended()));
metas.push(writeScenario(builders.buildDefence()));
/* The three treaties share one partner and one habit: they open on their last
   whole week so the next couple of end-turns show the paper change. */
metas.push(writeScenario(builders.buildPact()));
metas.push(writeScenario(builders.buildResearch()));
metas.push(writeScenario(builders.buildCharts()));

const manifest = {
  format: "stellar-dominion-scenarios",
  version: 1,
  updated: new Date().toISOString(),
  scenarios: metas
};
writeModule("index.js", "root.SCENARIO_INDEX = " + JSON.stringify(manifest, null, 2) + ";");

console.log("Generated " + metas.length + " scenario files in " + outDir);
metas.forEach(function (meta) {
  const file = path.join(outDir, meta.file);
  const size = fs.statSync(file).size;
  console.log("  " + meta.name + "  ·  " + meta.tag + "  ·  " +
    Math.round(size / 1024) + " KB  ·  " + meta.summary);
});
