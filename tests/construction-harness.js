#!/usr/bin/env node
/* ============================================================
   CONSTRUCTION HARNESS — buildings, refits and orbitals take turns
   The app intentionally has no build step, so this harness loads the classic
   browser scripts in a Node VM with tiny UI stubs. Run it with:

       node tests/construction-harness.js

   It covers the default build times (production buildings 3 turns, the
   Housing Block 1, the other population buildings 2, a gate 5, a stronghold
   4 and the remaining orbitals 3), the +2-turns-per-level rule, the
   population-capped build level, the difference-based refit timer and its
   per-level price, the direct level-1 → level-3 refit, the staged
   level-2-then-3 path when the colony cannot crew the top level yet, completion
   at the correct end-turn, the building staying online while a refit runs, the
   legacy no-readyTurn order, save/load of a running job and the debug-console
   knobs that drive all of it.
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
  "js/data/debug-schema.js",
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
  "js/ui/planet-screen.js",
  "js/ui/sheet-content.js",
  "js/game/actions.js",
  "js/game/turn.js"
];

let checks = 0;
function ok(condition, message) {
  assert.ok(condition, message);
  checks += 1;
}
function eq(actual, expected, message) {
  assert.strictEqual(actual, expected, message + " (got " + JSON.stringify(actual) +
    ", want " + JSON.stringify(expected) + ")");
  checks += 1;
}
function includes(haystack, needle, message) {
  assert.ok(String(haystack).indexOf(needle) !== -1,
    message + " (missing " + JSON.stringify(needle) + ")");
  checks += 1;
}

function fakeElement() {
  return {
    innerHTML: "",
    textContent: "",
    style: {},
    attributes: {},
    dataset: {},
    classList: {
      set: new Set(),
      add: function () { for (let i = 0; i < arguments.length; i += 1) this.set.add(arguments[i]); },
      remove: function () { for (let i = 0; i < arguments.length; i += 1) this.set.delete(arguments[i]); },
      toggle: function (name, force) {
        const next = force === undefined ? !this.set.has(name) : !!force;
        if (next) this.set.add(name);
        else this.set.delete(name);
        return next;
      },
      contains: function (name) { return this.set.has(name); }
    },
    setAttribute: function (key, value) { this.attributes[key] = String(value); },
    getAttribute: function (key) {
      return Object.prototype.hasOwnProperty.call(this.attributes, key) ? this.attributes[key] : null;
    },
    removeAttribute: function (key) { delete this.attributes[key]; },
    addEventListener: function () {},
    removeEventListener: function () {},
    focus: function () {},
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    getBoundingClientRect: function () { return { left: 0, top: 0, width: 0, height: 0 }; }
  };
}

function createContext() {
  const elements = {};
  const els = new Proxy(elements, {
    get: function (target, prop) {
      if (typeof prop === "symbol") return undefined;
      if (!Object.prototype.hasOwnProperty.call(target, prop)) target[prop] = fakeElement();
      return target[prop];
    }
  });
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
      getElementById: function (id) {
        if (!elements[id]) elements[id] = fakeElement();
        return elements[id];
      },
      addEventListener: function () {}
    },
    window: {},
    els: els
  };
  vm.createContext(context);
  files.forEach(function (file) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  });
  /* Helpers run inside the VM so generated systems share the game's lookups. */
  vm.runInContext(`
    var toastMessages = [];
    function toast(message) { toastMessages.push(message); }
    function closeSheet() {}
    function openSheet() {}
    function hideToast() {}
    function renderAll() {}
    function renderPlanet() {}
    function renderMap() {}
    function renderTopbar() {}
    function renderNav() {}
    function setResourceTexts() {}
    function breakdownRow(label, amount) {
      return '<div class="breakdown-row"><span>' + label + "</span><b>" + amount + "</b></div>";
    }

    function grantTech(id) {
      if (!TECHS[id] || hasTech(id)) return false;
      completeTech(id);
      return true;
    }

    function homeSystem() {
      return state.systems.find(function (system) { return system.home; });
    }

    function freshRun() {
      state = createInitialState(null);
      state.phase = "actions";
      state.ethic = null;
      state.empires = [];
      state.tech.active = null;
      state.tech.progress = {};
      TECH_ORDER.forEach(function (id) { state.tech.progress[id] = 0; });
      state.tech.done = [];
      state.tech.exclusiveChoice = null;
      state.resources.influence = 5;
      state.research = 0;
      state.turn = 1;
      state.ui.activeTab = "map";
      state.ui.activeSector = "sec-core";
      state.ui.selectedHex = null;
      state.ui.selectedSystem = null;
      state.ui.selectedTab = "world";
      state.ui.shipSelection = [];
      state.ui.move = null;
      state.ui.sheet = null;
      state.galaxy.sectors.forEach(function (sector) {
        sector.fleets = {};
        sector.rivalFleets = {};
        sector.structures = {};
        sector.explored = {};
        sector.economy = { energy: 100, minerals: 200 };
        sector.carry = { energy: 0, minerals: 0 };
      });
      setSectorStock("sec-core", "minerals", 200);
      setSectorStock("sec-core", "energy", 100);
      toastMessages.length = 0;
      return state;
    }

    /* One end-turn of construction: core/turn.js runs completeConstruction()
       and then advances the turn. Everything else is irrelevant here. */
    function endTurnConstruction() {
      completeConstruction();
      state.turn += 1;
    }

    /* Finish every running job immediately, for tests about an order's
       effect rather than its timer. The timer itself is exercised above. */
    function finishAllJobs() {
      state.systems.forEach(function (system) {
        (system.slots || []).forEach(function (slot) {
          if (!slot) return;
          if (slot.underConstruction) slot.readyTurn = state.turn;
          if (slot.refit) slot.refit.readyTurn = state.turn;
        });
        getPopulationBlocks(system).forEach(function (block) {
          if (block && block.underConstruction) block.readyTurn = state.turn;
        });
      });
      state.galaxy.sectors.forEach(function (sector) {
        Object.keys(sector.structures || {}).forEach(function (key) {
          const structure = sector.structures[key];
          if (structure && structure.underConstruction) structure.readyTurn = state.turn;
        });
      });
      completeConstruction();
    }

    /* A colony with empty production slots and a clean population grid. */
    function emptyColony(population) {
      const system = homeSystem();
      system.slots = createPlanetSlots(system);
      system.population = population == null ? 5 : population;
      system.populationBlocks = createPopulationBlocks(system);
      system.specializations = {
        worker: system.population,
        scientist: 0,
        engineer: 0,
        bureaucrat: 0
      };
      system.workerOrders = {};
      system.facilityCrews = {};
      system.completedNow = false;
      return system;
    }

    function addBuilder(sectorId, key) {
      const sector = getSector(sectorId);
      const ship = createShip("builder", { id: "builder-test", name: "Builder Test", owner: "player" });
      sector.fleets[key] = (sector.fleets[key] || []).concat(ship);
      return ship;
    }

    function emptyHex(sectorId) {
      const sector = getSector(sectorId);
      for (let row = 0; row < CONFIG.sector.rows; row += 1) {
        for (let col = 0; col < CONFIG.sector.cols; col += 1) {
          if (getSystemAtHex(row, col, sectorId)) continue;
          if (getStructureAt(row, col, sectorId)) continue;
          return hexKey(row, col);
        }
      }
      return null;
    }
  `, context, { filename: "construction-harness-helpers" });
  return context;
}

const context = createContext();
function run(code) {
  return vm.runInContext(code, context);
}
function reset() {
  return run("freshRun()");
}

/* ---------- 1. defaults ---------- */

function testDefaults() {
  eq(run("CONFIG.construction.turnsPerLevel"), 2, "each extra building level adds two turns");
  ["mine", "power", "lab", "embassy"].forEach(function (type) {
    eq(run("BUILDINGS." + type + ".buildTime"), 3, type + " is a three-turn production building");
  });
  eq(run("BUILDINGS.housing.buildTime"), 1, "the standard Housing Block takes one turn");
  ["academia", "engineering", "schola", "theater"].forEach(function (type) {
    eq(run("BUILDINGS." + type + ".buildTime"), 2, type + " is a two-turn population building");
  });
  eq(run("STRUCTURE_TYPES.gate.buildTime"), 5, "a gate takes five turns");
  eq(run("STRUCTURE_TYPES.stronghold.buildTime"), 4, "a stronghold takes four turns");
  ["spaceport", "radar", "trading"].forEach(function (type) {
    eq(run("STRUCTURE_TYPES." + type + ".buildTime"), 3, type + " is a three-turn orbital");
  });

  eq(run("getBuildingBuildTurns('mine', 1)"), 3, "a level 1 mine takes three turns");
  eq(run("getBuildingBuildTurns('mine', 2)"), 5, "a level 2 mine adds two turns");
  eq(run("getBuildingBuildTurns('mine', 3)"), 7, "a level 3 mine adds two more");
  eq(run("getBuildingBuildTurns('mine', 4)"), 9, "a level 4 mine adds two more again");
  eq(run("getBuildingBuildTurns('housing', 1)"), 1, "a Housing Block takes its own one turn");
  eq(run("getBuildingBuildTurns('academia', 1)"), 2, "an Academia takes its own two turns");
  eq(run("getStructureBuildTurns('gate')"), 5, "the gate helper reads its data field");
  eq(run("getStructureBuildTurns('stronghold')"), 4, "the stronghold helper reads its data field");

  eq(run("getBuildingRefitTurns('mine', 1, 2)"), 2, "one level waits one step");
  eq(run("getBuildingRefitTurns('mine', 1, 3)"), 4, "level 1 → 3 waits two steps");
  eq(run("getBuildingRefitTurns('mine', 2, 4)"), 4, "level 2 → 4 waits two steps");
  eq(run("getBuildingRefitOrderCost('mine', 1, 3).minerals"), 6, "a two-level refit costs two half-build-costs");
  eq(run("getBuildingRefitOrderCost('mine', 1, 2).minerals"), 3, "a one-level refit is unchanged");
}

/* ---------- 2. a colony building is a timed job ---------- */

function testSlotTiming() {
  reset();
  const system = run("emptyColony(5)");
  const systemId = system.id;
  const before = run("getSectorStock('sec-core', 'minerals')");
  run("buildInSlot(" + JSON.stringify(systemId) + ", 0, 'mine')");
  const slot = system.slots[0];
  eq(slot.underConstruction, true, "the mine is a construction site");
  eq(slot.level, 1, "the site still remembers its level");
  eq(slot.startedTurn, 1, "the job starts on the order turn");
  eq(slot.readyTurn, 4, "a three-turn job ordered on turn 1 is ready on turn 4");
  eq(run("getConstructionTurnsLeft(getSystem(" + JSON.stringify(systemId) + ").slots[0])"), 3,
    "three end-turns are left");
  eq(run("formatConstructionEta(getSystem(" + JSON.stringify(systemId) + ").slots[0])"), "READY IN 3 TURNS",
    "the ETA says how long is left");
  eq(run("getSectorStock('sec-core', 'minerals')"), before - 5, "the order is paid immediately");

  run("endTurnConstruction()");
  eq(slot.underConstruction, true, "one end-turn does not finish a three-turn mine");
  eq(run("getConstructionTurnsLeft(getSystem(" + JSON.stringify(systemId) + ").slots[0])"), 2,
    "two turns are left after the first end-turn");
  run("endTurnConstruction()");
  eq(slot.underConstruction, true, "two end-turns still do not finish it");
  run("endTurnConstruction()");
  eq(slot.underConstruction, false, "the third end-turn completes the job");
  eq(run("state.turn"), 4, "the mine is online on turn 4");
  eq(slot.level, 1, "the finished mine keeps its level");
  eq("readyTurn" in slot, false, "the finished slot drops its job fields");
  eq(run("state.systems.find(function (s) { return s.home; }).completedNow"), true,
    "the colony reports the completion");

  /* The build sheet advertises the time before the order. */
  reset();
  const sheetSystem = run("emptyColony(5)");
  const sheet = run("buildSheetHTML(getSystem(" + JSON.stringify(sheetSystem.id) + "), 0)");
  includes(sheet, "3 turns", "the production build sheet prints the three-turn build time");
  includes(sheet, "timed from the moment you order it", "the build sheet explains the timer");
}

/* ---------- 3. a researched level is capped by the colony population ---------- */

function testHigherLevelBuild() {
  reset();
  const system = run("emptyColony(5)");
  const systemId = system.id;
  run("grantTech('mineTech1'); grantTech('mineTech2')");
  eq(run("getBuildingUnlockedLevel('mine')"), 3, "two building techs unlock level 3");
  eq(run("getBuildingBuildLevel(getSystem(" + JSON.stringify(systemId) + "), 'mine')"), 1,
    "a five-person colony can only crew level 1");

  /* The picker must advertise the capped level, not the tech cap. */
  const sheet = run("buildSheetHTML(getSystem(" + JSON.stringify(systemId) + "), 0)");
  includes(sheet, "builds at LVL 1 (Primitive)", "the picker names the level the colony can crew");
  includes(sheet, "colony cap LVL 1 of 3", "the picker names the higher researched cap");
  includes(sheet, "3 turns", "the picker times the capped level, not the unlocked one");

  run("buildInSlot(" + JSON.stringify(systemId) + ", 0, 'mine')");
  const slot = system.slots[0];
  eq(slot.level, 1, "new construction opens at the level the colony can crew");
  eq(slot.readyTurn, 4, "a level 1 mine ordered on turn 1 is ready on turn 4");
  eq(run("getConstructionTurnsLeft(getSystem(" + JSON.stringify(systemId) + ").slots[0])"), 3,
    "three turns are left, not the unlocked level's seven");
  run("endTurnConstruction()");
  eq(slot.underConstruction, true, "it is still building after one end-turn");

  /* When the colony grows, the same building can take the higher level. */
  run("finishAllJobs()");
  eq(run("getBuildingLevel(getSystem(" + JSON.stringify(systemId) + ").slots[0])"), 1,
    "the finished mine stays at level 1");
  run("state.systems.find(function (s) { return s.home; }).population = 20");
  eq(run("getBuildingBuildLevel(getSystem(" + JSON.stringify(systemId) + "), 'mine')"), 2,
    "at 20 population new construction would open at level 2");
  eq(run("upgradeBuilding(" + JSON.stringify(systemId) + ", 0)"), true,
    "the standing level 1 mine can be refitted once the colony grows");
  eq(run("getSystem(" + JSON.stringify(systemId) + ").slots[0].refit.toLevel"), 2,
    "the refit targets the newly supported level");

  /* A supported unlocked level still pays its extra build time. */
  reset();
  const rich = run("emptyColony(20)");
  const richId = rich.id;
  run("grantTech('mineTech1'); grantTech('mineTech2')");
  run("buildInSlot(" + JSON.stringify(richId) + ", 0, 'mine')");
  eq(rich.slots[0].level, 2, "at 20 population new construction opens at level 2");
  eq(rich.slots[0].readyTurn, 6, "a level 2 mine ordered on turn 1 is ready on turn 6");
  eq(run("getConstructionTurnsLeft(getSystem(" + JSON.stringify(richId) + ").slots[0])"), 5,
    "five turns are left at level 2");
}

/* ---------- 4. population buildings ---------- */

function testPopulationTiming() {
  reset();
  const system = run("emptyColony(5)");
  const systemId = system.id;
  eq(run("buildPopulationBuilding(" + JSON.stringify(systemId) + ", 0, 'housing')"), true,
    "the Housing Block order succeeds");
  const housing = system.populationBlocks[0];
  eq(housing.readyTurn, 2, "a Housing Block ordered on turn 1 is ready on turn 2");
  eq(run("getConstructionTurnsLeft(getPopulationBlock(getSystem(" +
    JSON.stringify(systemId) + "), 0))"), 1, "it has one end-turn left");
  run("endTurnConstruction()");
  eq(housing.underConstruction, false, "the Housing Block is online after one end-turn");
  eq(run("getColonyHousingCapacity(getSystem(" + JSON.stringify(systemId) + "))"), 5.5,
    "its housing counts as soon as it completes, with the plain region's 10%");

  eq(run("buildPopulationBuilding(" + JSON.stringify(systemId) + ", 1, 'academia')"), true,
    "the Academia order succeeds");
  const academia = system.populationBlocks[1];
  eq(academia.readyTurn, 4, "an Academia ordered on turn 2 is ready on turn 4");
  eq(run("getConstructionTurnsLeft(getPopulationBlock(getSystem(" +
    JSON.stringify(systemId) + "), 1))"), 2, "it has two end-turns left");
  run("endTurnConstruction()");
  eq(academia.underConstruction, true, "one end-turn is not enough for a two-turn Academia");
  run("endTurnConstruction()");
  eq(academia.underConstruction, false, "the Academia is online after its second end-turn");

  const picker = run("housingBuildSheetHTML(getSystem(" + JSON.stringify(systemId) + "), 2)");
  includes(picker, "1 turn", "the Housing Block advertises its single turn");
  includes(picker, "2 turns", "the specialised population buildings advertise two turns");
  const tile = run("populationBlockTileHTML(getSystem(" + JSON.stringify(systemId) + "), " +
    "getPopulationBlocks(getSystem(" + JSON.stringify(systemId) + "))[2], 2, null)");
  ok(tile.indexOf("Tap to build".toUpperCase()) !== -1 || tile.indexOf("TAP TO BUILD") !== -1,
    "the empty block still opens the picker");
}

/* ---------- 5. builder orbitals ---------- */

function testStructureTiming() {
  reset();
  const key = run("emptyHex('sec-core')");
  ok(!!key, "the home sector has an empty hex");
  run("addBuilder('sec-core', " + JSON.stringify(key) + ")");
  run("state.ui.selectedHex = " + JSON.stringify(key));
  run("buildStructure('gate')");
  const pos = run("parseHexKey(" + JSON.stringify(key) + ")");
  const structure = run("getStructureAt(" + pos.row + ", " + pos.col + ", 'sec-core')");
  eq(structure.type, "gate", "the builder lays a gate");
  eq(structure.underConstruction, true, "the gate starts as a construction site");
  eq(structure.readyTurn, 6, "a five-turn gate ordered on turn 1 is ready on turn 6");
  eq(run("getConstructionTurnsLeft(getStructureAt(" + pos.row + ", " + pos.col + ", 'sec-core'))"), 5,
    "the gate has five end-turns left");
  const section = run("structureSectionHTML(getStructureAt(" + pos.row + ", " + pos.col + ", 'sec-core'), 'sec-core', " + JSON.stringify(key) + ")");
  includes(section, "online in 5 turns", "the orbital dossier counts the gate down");
  eq(run("hasOperationalGateInSector('sec-core')"), false, "a building gate opens no lane");
  run("endTurnConstruction()");
  eq(structure.underConstruction, true, "one end-turn does not finish a five-turn gate");
  eq(structure.readyTurn, 6, "the ready turn does not move");
  run("state.turn = 6; completeConstruction();");
  eq(structure.underConstruction, false, "the gate is online once its ready turn arrives");
  eq(run("hasOperationalGateInSector('sec-core')"), true, "the completed gate opens the lane");

  const card = run("structureCardHTML({ type:'gate', owner:'player', underConstruction:true, readyTurn: state.turn + 5, key:'0,0', sectorId:'sec-core' })");
  includes(card, "READY IN 5 TURNS", "the orbital card prints the remaining turns");
  const builderList = run("builderOperationsHTML(" + pos.row + ", " + pos.col + ")");
  includes(builderList, "5 turns", "the builder list prints the gate time");
  includes(builderList, "4 turns", "the builder list prints the stronghold time");
}

/* ---------- 5b. the real end-turn pipeline ---------- */

function testRealEndTurn() {
  reset();
  const system = run("emptyColony(5)");
  const systemId = system.id;
  run("buildInSlot(" + JSON.stringify(systemId) + ", 0, 'mine')");
  run("state.currentEvent = null; state.phase = 'actions'; endTurn();");
  eq(run("state.turn"), 2, "the real pipeline advances the turn");
  eq(run("getSystem(" + JSON.stringify(systemId) + ").slots[0].underConstruction"), true,
    "the real pipeline leaves a three-turn mine building after one turn");
  run("state.currentEvent = null; state.phase = 'actions'; endTurn();");
  eq(run("getSystem(" + JSON.stringify(systemId) + ").slots[0].underConstruction"), true,
    "the real pipeline still has it building after two turns");
  run("state.currentEvent = null; state.phase = 'actions'; endTurn();");
  eq(run("getSystem(" + JSON.stringify(systemId) + ").slots[0].underConstruction"), false,
    "the real pipeline completes it on the third end-turn");
  eq(run("state.turn"), 4, "it is online on turn 4");
}

/* ---------- 6. refits ---------- */

function testRefitTiming() {
  reset();
  const system = run("emptyColony(12)");
  const systemId = system.id;
  run("buildInSlot(" + JSON.stringify(systemId) + ", 0, 'mine')");
  run("finishAllJobs()");
  eq(run("getBuildingLevel(getSystem(" + JSON.stringify(systemId) + ").slots[0])"), 1,
    "the starting mine is level 1");

  run("grantTech('mineTech1'); grantTech('mineTech2')");
  eq(run("getBuildingUnlockedLevel('mine')"), 3, "levels 2 and 3 are unlocked");
  run("state.systems.find(function (s) { return s.home; }).population = 12");
  const before = run("getSectorStock('sec-core', 'minerals')");
  eq(run("upgradeBuilding(" + JSON.stringify(systemId) + ", 0)"), false,
    "the direct level 3 refit is refused below its 40-population gate");
  eq(run("getSectorStock('sec-core', 'minerals')"), before, "the refused refit spends nothing");
  eq(run("getBuildingLevel(getSystem(" + JSON.stringify(systemId) + ").slots[0])"), 1,
    "the refused refit leaves the mine at level 1");

  run("state.systems.find(function (s) { return s.home; }).population = 40");
  eq(run("upgradeBuilding(" + JSON.stringify(systemId) + ", 0)"), true,
    "the direct level 3 refit is allowed at 40 population");
  const slot = run("getSystem(" + JSON.stringify(systemId) + ").slots[0]");
  eq(slot.level, 1, "the refitting mine keeps its old level");
  eq(slot.refit.fromLevel, 1, "the refit remembers where it started");
  eq(slot.refit.toLevel, 3, "the refit targets every unlocked level");
  eq(slot.refit.readyTurn, 5, "level 1 → 3 ordered on turn 1 waits four turns");
  eq(run("getConstructionTurnsLeft(getSystem(" + JSON.stringify(systemId) + ").slots[0])"), 4,
    "four end-turns are left");
  eq(run("getSectorStock('sec-core', 'minerals')"), before - 6,
    "the two-level refit is priced per level gained");
  eq(run("getPlanetBreakdown(getSystem(" + JSON.stringify(systemId) + ")).typeStats.mine.output.minerals"), 8,
    "the level 1 mine keeps producing while it refits");
  eq(run("upgradeBuilding(" + JSON.stringify(systemId) + ", 0)"), false,
    "a second refit order is refused while one is running");

  const tile = run("slotTileHTML(getSystem(" + JSON.stringify(systemId) + "), 0, getWorkforcePlan(getSystem(" +
    JSON.stringify(systemId) + ")))");
  includes(tile, "REFIT L3", "the slot shows the refit target");
  includes(tile, "4 TURNS LEFT", "the slot counts the remaining turns");
  const sheet = run("buildingDetailSheetHTML(getSystem(" + JSON.stringify(systemId) + "), 0)");
  includes(sheet, "REFIT L3", "the building sheet shows the running refit");
  includes(sheet, "Level 3 arrives in 4 turns", "the sheet prints the refit timer");

  run("endTurnConstruction()");
  eq(slot.level, 1, "the level is still 1 after one end-turn");
  run("endTurnConstruction()");
  run("endTurnConstruction()");
  eq(slot.level, 1, "the level is still 1 after three end-turns");
  run("endTurnConstruction()");
  eq(slot.level, 3, "the refit lands on the fourth end-turn");
  eq("refit" in slot, false, "the finished slot drops its refit record");
  eq(run("getPlanetBreakdown(getSystem(" + JSON.stringify(systemId) + ")).typeStats.mine.output.minerals"), 32,
    "the refitted mine produces its level 3 output");

  /* A single level is the same machinery: level 3 → 4 takes one step. */
  const beforeSecond = run("getSectorStock('sec-core', 'minerals')");
  run("grantTech('mineTech3')");
  run("state.systems.find(function (s) { return s.home; }).population = 100");
  eq(run("upgradeBuilding(" + JSON.stringify(systemId) + ", 0)"), true,
    "the level 4 refit is ordered");
  eq(run("getSystem(" + JSON.stringify(systemId) + ").slots[0].refit.readyTurn"), 7,
    "one level from turn 5 waits two turns");
  eq(run("getSectorStock('sec-core', 'minerals')"), beforeSecond - 3,
    "one level costs one half-build-cost");
  run("endTurnConstruction()");
  run("endTurnConstruction()");
  eq(run("getBuildingLevel(getSystem(" + JSON.stringify(systemId) + ").slots[0])"), 4,
    "the single-level refit lands after two end-turns");
}

/* ---------- 6b. a supported intermediate level is not blocked ---------- */

function testRefitStaging() {
  reset();
  const system = run("emptyColony(20)");
  const systemId = system.id;
  run("buildInSlot(" + JSON.stringify(systemId) + ", 0, 'mine')");
  run("finishAllJobs()");
  run("grantTech('mineTech1'); grantTech('mineTech2')");
  eq(run("getBuildingUnlockedLevel('mine')"), 3, "levels 2 and 3 are unlocked");
  eq(run("getBuildingRefitTarget(getSystem(" + JSON.stringify(systemId) + "), 'mine', 1)"), 2,
    "at 20 population the supported target is level 2");
  eq(run("getBuildingRefitBlockedLevel(getSystem(" + JSON.stringify(systemId) + "), 'mine', 1)"), 3,
    "level 3 is the first blocked level");
  const tile = run("slotTileHTML(getSystem(" + JSON.stringify(systemId) + "), 0, getWorkforcePlan(getSystem(" +
    JSON.stringify(systemId) + ")))");
  includes(tile, 'data-upgrade-building="0"', "the supported level gets a refit button");
  includes(tile, "L2 · 3 ⛏", "the button prices the supported level");
  ok(tile.indexOf('data-upgrade-building="0" disabled') === -1,
    "a supported intermediate level is not disabled by the higher gate");
  eq(tile.indexOf("NEEDS 40 POP"), -1, "the higher gate is not shown while a supported level is available");

  eq(run("upgradeBuilding(" + JSON.stringify(systemId) + ", 0)"), true,
    "the level 2 refit can be ordered at 20 population");
  eq(run("getSystem(" + JSON.stringify(systemId) + ").slots[0].refit.toLevel"), 2,
    "the order targets level 2");
  eq(run("getSystem(" + JSON.stringify(systemId) + ").slots[0].refit.readyTurn"), 3,
    "level 1 → 2 waits one step of two turns");
  run("finishAllJobs()");
  eq(run("getBuildingLevel(getSystem(" + JSON.stringify(systemId) + ").slots[0])"), 2,
    "the first refit lands on level 2");
  eq(run("upgradeBuilding(" + JSON.stringify(systemId) + ", 0)"), false,
    "level 3 is still gated at 20 population");

  run("state.systems.find(function (s) { return s.home; }).population = 40");
  eq(run("getBuildingRefitTarget(getSystem(" + JSON.stringify(systemId) + "), 'mine', 2)"), 3,
    "at 40 population the supported target is level 3");
  eq(run("upgradeBuilding(" + JSON.stringify(systemId) + ", 0)"), true,
    "the level 3 refit can now be ordered");
  eq(run("getSystem(" + JSON.stringify(systemId) + ").slots[0].refit.toLevel"), 3,
    "the second order targets level 3");
  eq(run("getSystem(" + JSON.stringify(systemId) + ").slots[0].refit.readyTurn"), 3,
    "level 2 → 3 waits one step of two turns");
}

/* ---------- 7. the debug knobs drive every rule ---------- */

function testDebugOverrides() {
  reset();
  eq(run("DEBUG_CONTENT_FIELDS.buildings.indexOf('buildTime') !== -1"), true,
    "the building content editor offers buildTime");
  eq(run("DEBUG_CONTENT_FIELDS.structures.indexOf('buildTime') !== -1"), true,
    "the structure content editor offers buildTime");
  eq(run("DEBUG_FIELD_META['config:construction.turnsPerLevel'] !== undefined"), true,
    "the per-level step has a debug field");
  eq(run("DEBUG_FIELD_META['buildings:buildTime'] !== undefined"), true,
    "the per-building base time has a debug label");

  run("CONFIG.construction.turnsPerLevel = 1");
  eq(run("getBuildingBuildTurns('mine', 3)"), 5, "the level step follows the debug value");
  eq(run("getBuildingRefitTurns('mine', 1, 3)"), 2, "a direct level 3 refit follows the shorter step");
  run("BUILDINGS.mine.buildTime = 5");
  eq(run("getBuildingBaseBuildTurns('mine')"), 5, "the per-building base time follows the content edit");
  eq(run("getBuildingBuildTurns('mine', 1)"), 5, "a level 1 mine uses the edited base");
  run("STRUCTURE_TYPES.gate.buildTime = 1");
  eq(run("getStructureBuildTurns('gate')"), 1, "the orbital base time follows the content edit");
  run("resetRunRules()");
  eq(run("getBuildingBuildTurns('mine', 1)"), 3, "reset restores the building base time");
  eq(run("getStructureBuildTurns('gate')"), 5, "reset restores the gate build time");
  eq(run("CONFIG.construction.turnsPerLevel"), 2, "reset restores the level step");
}

/* ---------- 8. save and load ---------- */

function testSaveRoundTrip() {
  reset();
  const system = run("emptyColony(5)");
  const systemId = system.id;
  run("buildInSlot(" + JSON.stringify(systemId) + ", 0, 'mine')");
  run("var constructionSave = JSON.parse(JSON.stringify(createSaveSnapshot(state)));");
  run("var restoredConstruction = restoreSaveSnapshot(constructionSave);");
  const restoredSlot = run("restoredConstruction.systems.find(function (s) { return s.home; }).slots[0]");
  eq(restoredSlot.underConstruction, true, "a saved construction site stays a site");
  eq(restoredSlot.readyTurn, 4, "the saved ready turn survives the round-trip");
  eq(run("getConstructionTurnsLeft(restoredConstruction.systems.find(function (s) { return s.home; }).slots[0])"), 3,
    "the restored job still has three turns left");

  /* A refit record round-trips too. */
  run("finishAllJobs()");
  run("grantTech('mineTech1'); grantTech('mineTech2')");
  run("state.systems.find(function (s) { return s.home; }).population = 40");
  run("setSectorStock('sec-core', 'minerals', 200)");
  run("upgradeBuilding(" + JSON.stringify(systemId) + ", 0)");
  run("var refitSave = JSON.parse(JSON.stringify(createSaveSnapshot(state)));");
  run("var restoredRefit = restoreSaveSnapshot(refitSave);");
  const restoredRefitSlot = run("restoredRefit.systems.find(function (s) { return s.home; }).slots[0]");
  eq(restoredRefitSlot.refit.fromLevel, 1, "the saved refit remembers its starting level");
  eq(restoredRefitSlot.refit.toLevel, 3, "the saved refit remembers its target");
  eq(restoredRefitSlot.refit.readyTurn, 5, "the saved refit keeps its ready turn");
  eq(run("getBuildingLevel(restoredRefit.systems.find(function (s) { return s.home; }).slots[0])"), 1,
    "the restored building is still at its old level");

  /* A legacy under-construction entry with no timer finishes next end-turn. */
  reset();
  const legacy = run("emptyColony(5)");
  legacy.slots[0] = { type: "mine", level: 1, underConstruction: true };
  run("completeConstruction()");
  eq(legacy.slots[0].underConstruction, false, "a timer-less legacy site completes on the next end-turn");
}

/* ---------- 9. browser markup ---------- */

function testMarkup() {
  reset();
  const system = run("emptyColony(5)");
  const systemId = system.id;
  run("buildInSlot(" + JSON.stringify(systemId) + ", 0, 'mine')");
  const legacyTile = run("slotTileHTML(getSystem(" + JSON.stringify(systemId) + "), 0, getWorkforcePlan(getSystem(" +
    JSON.stringify(systemId) + ")))");
  includes(legacyTile, "online in 3 turns", "the colony slot prints the remaining turns");
  includes(legacyTile, "UNDER CONSTRUCTION", "the colony slot still flags the site");
  const productionTile = run("productionSlotTileHTML(getSystem(" + JSON.stringify(systemId) + "), 0, " +
    "getPlanetBreakdown(getSystem(" + JSON.stringify(systemId) + ")).workforce)");
  includes(productionTile, "online in 3 turns", "the production slot prints the remaining turns");

  run("endTurnConstruction()");
  const blocked = run("buildPopulationBuilding(" + JSON.stringify(systemId) + ", 0, 'academia')");
  eq(blocked, true, "a population block order succeeds");
  const populationTile = run("populationBlockTileHTML(getSystem(" + JSON.stringify(systemId) + "), " +
    "getPopulationBlocks(getSystem(" + JSON.stringify(systemId) + "))[0], 0, null)");
  includes(populationTile, "READY IN 2 TURNS", "the population block counts its two turns");
}

/* ---------- run ---------- */
testDefaults();
testSlotTiming();
testHigherLevelBuild();
testPopulationTiming();
testStructureTiming();
testRealEndTurn();
testRefitTiming();
testRefitStaging();
testDebugOverrides();
testSaveRoundTrip();
testMarkup();
console.log("construction harness: " + checks + " checks passed");
