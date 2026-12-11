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
/* Keep the fixture ids stable across regenerations. */
vm.runInContext("runCounter = 0; shipIdCounter = 0;", context);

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

  return { buildAssault: buildAssault, buildDefence: buildDefence };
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
metas.push(writeScenario(builders.buildDefence()));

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
