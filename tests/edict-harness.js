#!/usr/bin/env node
/* ============================================================
   EDICT HARNESS — colony population automation
   The app intentionally has no build step, so this harness loads the classic
   browser scripts in a Node VM with element stubs. Run it with:

       node tests/edict-harness.js

   It covers the three policies, the housing/training demand maths, the
   one-order-per-turn rule, region acquisition, the auto training split, the
   manual path, save normalisation and the population sheet's edict tab.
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
  "js/ui/planet-screen.js",
  "js/ui/sheet-content.js",
  "js/ui/sheets.js",
  "js/game/actions.js",
  "js/game/turn.js"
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
function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    message + " (got " + actual + ", want " + expected + " ± " + tolerance + ")");
  checks += 1;
}
function includes(haystack, needle, message) {
  assert.ok(String(haystack).indexOf(needle) !== -1,
    message + " (missing " + JSON.stringify(needle) + ")");
  checks += 1;
}
function excludes(haystack, needle, message) {
  assert.ok(String(haystack).indexOf(needle) === -1,
    message + " (unexpected " + JSON.stringify(needle) + ")");
  checks += 1;
}
function balanced(html, tag, message) {
  const opens = (String(html).match(new RegExp("<" + tag + "(?:\\s|>)", "g")) || []).length;
  const closes = (String(html).match(new RegExp("<\\/" + tag + ">", "g")) || []).length;
  assert.strictEqual(opens, closes, message + " (got " + opens + " <" + tag + "> and " + closes + " <\\/" + tag + ">)");
  checks += 1;
}

/* One fake element covers every DOM read the renderers make. */
function fakeElement() {
  return {
    innerHTML: "",
    textContent: "",
    style: {},
    attributes: {},
    dataset: {},
    scrollTop: 0,
    classList: {
      set: new Set(),
      add: function () {
        for (let i = 0; i < arguments.length; i += 1) this.set.add(arguments[i]);
      },
      remove: function () {
        for (let i = 0; i < arguments.length; i += 1) this.set.delete(arguments[i]);
      },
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
      getElementById: function () { return null; },
      addEventListener: function () {},
      activeElement: null
    },
    window: {},
    els: els,
    hideToast: function () {},
    toast: function () {},
    renderAll: function () {},
    renderMap: function () {},
    renderNav: function () {},
    setResourceTexts: function () {},
    showEventLayer: function () {},
    hideEventLayer: function () {}
  };
  vm.createContext(context);
  files.forEach(function (file) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  });
  vm.runInContext(`
    var toastMessages = [];
    toast = function (message) { toastMessages.push(message); };

    /* dom.js is not loaded (it caches real elements), so the shared markup
       helpers it provides are mirrored here for the renderers under test. */
    function signedClass(value) {
      if (value > 0) return "text-good";
      if (value < 0) return "text-bad";
      return "";
    }
    function deltaClass(value) {
      if (value > 0) return "good";
      if (value < 0) return "bad";
      return "";
    }
    function breakdownRow(label, amount, options) {
      const opts = options || {};
      const sub = opts.sub ? '<span class="breakdown-sub">' + opts.sub + "</span>" : "";
      const extraClass = opts.className ? " " + opts.className : "";
      return '<div class="breakdown-row' + extraClass + '">' +
        '<span class="breakdown-label">' + label + sub + "</span>" +
        '<span class="breakdown-amount ' + (opts.amountClass || "") + '">' + amount + "</span>" +
      "</div>";
    }
    function signedBreakdownRow(label, amount, sub) {
      return breakdownRow(
        label,
        formatSigned(amount),
        { sub: sub || "", amountClass: amount > 0 ? "text-good" : amount < 0 ? "text-bad" : "" }
      );
    }
    function renderEffectPills() { return ""; }

    /* One funded fixture: a home colony with a starting Housing Block, three
       free blocks and (by default) the capital's Power Plant and Mine. */
    function freshEdict(population, minerals) {
      state = createInitialState(null);
      state.phase = "actions";
      state.ethic = null;
      state.tech.active = null;
      state.empires = [];
      state.stability = CONFIG.stability.start;
      state.currentEvent = null;
      state.lastTraining = null;
      state.lastEdicts = null;
      state.events.nextTurn = 9999;
      const home = state.galaxy.sectors.find(function (sector) { return sector.home; });
      state.ui.activeSector = home.id;
      state.ui.activeTab = "map";
      state.ui.mapMode = "sector";
      state.ui.selectedHex = hexKey(home.entryRow, home.entryCol);
      state.ui.selectedSystem = null;
      state.ui.sheet = null;
      state.ui.shipSelection = [];
      state.ui.move = null;
      toastMessages.length = 0;
      const capital = state.systems.find(function (system) { return system.home; });
      capital.population = population || 5;
      capital.specializations = {
        worker: capital.population,
        scientist: 0,
        engineer: 0,
        bureaucrat: 0
      };
      capital.populationRegions = [createPopulationRegionRecord(capital, 0, 0, { type: "plain" })];
      capital.populationBlocks = [
        { type: "housing", underConstruction: false, bag: createPopulationBag() },
        null,
        null,
        null
      ];
      capital.training = null;
      capital.trainingReport = null;
      capital.edict = null;
      setSectorStock(home.id, "energy", 100);
      setSectorStock(home.id, "minerals", minerals == null ? 100 : minerals);
      return capital;
    }
  `, context, { filename: "edict-harness-helpers" });
  return { context: context, els: els };
}

const harness = createContext();
const context = harness.context;
const els = harness.els;
function run(code) {
  return vm.runInContext(code, context);
}
function reset(population, minerals) {
  return run("freshEdict(" + (population == null ? 5 : population) + ", " +
    (minerals == null ? 100 : minerals) + ")");
}
function setEdict(system, id) {
  return context.setColonyEdict(system.id, id);
}
function plan(system) {
  return context.getColonyEdictPlan(system);
}
function addBlock(system, index, type, site) {
  system.populationBlocks[index] = {
    type: type,
    underConstruction: !!site,
    bag: context.createPopulationBag()
  };
  return system.populationBlocks[index];
}
function completeBlock(system, index) {
  system.populationBlocks[index].underConstruction = false;
  system.populationBlocks[index].bag = context.createPopulationBag();
  return system.populationBlocks[index];
}
function addSlot(system, index, type) {
  system.slots[index] = { type: type, level: 1, underConstruction: false };
  return system.slots[index];
}
function stock(system) {
  return context.getSectorStock(system.sectorId, "minerals");
}

/* ---------- data and the manual default ---------- */

function testData() {
  eq(run("EDICT_ORDER.length"), 3, "there are three edicts");
  ["balanced", "industrial", "scientific"].forEach(function (id) {
    ok(run("!!EDICTS[" + JSON.stringify(id) + "]"), "the " + id + " edict is defined");
    eq(run("EDICTS[" + JSON.stringify(id) + "].id"), id, "the " + id + " edict carries its id");
    ok(run("EDICTS[" + JSON.stringify(id) + "].description.length > 40"),
      "the " + id + " edict has a description");
  });
  eq(run("EDICTS.balanced.preferredBuilding"), null, "balanced has no preferred building");
  eq(run("EDICTS.balanced.trainingPools"), null, "balanced follows the production demand");
  eq(run("EDICTS.industrial.preferredBuilding"), "engineering", "industrial prefers Engineering Schools");
  eq(run("EDICTS.scientific.preferredBuilding"), "academia", "scientific prefers Academia");
  eq(run("EDICTS.industrial.trainingPools[0]"), "engineer", "industrial trains engineers");
  eq(run("EDICTS.scientific.trainingPools[0]"), "scientist", "scientific trains scientists");
  eq(run("EDICT_MANUAL.id"), null, "manual management is the absence of an edict");
  eq(run("CONFIG.economy.edicts.housingBuffer"), 0, "the default housing buffer is zero");
  eq(run("getColonyEdictHousingBuffer()"), 0, "the buffer reader returns the config");
  eq(run("EDICT_PACE_ORDER.length"), 3, "there are three buying paces");
  eq(run("EDICT_PACE_DEFAULT"), "conservative", "the default buying pace is conservative");
  eq(run("EDICT_PACES.conservative.leadTurns"), 0, "conservative looks at the current homes");
  eq(run("EDICT_PACES.standard.leadTurns"), 1, "standard looks one turn ahead");
  eq(run("EDICT_PACES.cautious.leadTurns"), 3, "cautious looks three turns ahead");

  const system = reset(5);
  eq(system.edict, null, "a fresh colony starts manual");
  eq(system.edictPace, "conservative", "a fresh colony starts on the conservative pace");
  eq(context.getColonyEdictId(system), null, "no id is reported");
  eq(context.getColonyEdictDef(system), null, "no definition is reported");
  eq(context.getColonyEdictPaceId(system), "conservative", "the pace is readable in manual mode");
  const manual = plan(system);
  eq(manual.active, false, "the plan is inactive");
  eq(manual.order.kind, "idle", "manual management has no order");
  eq(context.runColonyEdicts().length, 0, "the governor orders nothing in manual mode");
  eq(context.syncColonyEdictTraining(), 0, "manual training is left alone");
}

/* ---------- balanced: housing ---------- */

function testBalancedHousing() {
  const system = reset(6);
  setEdict(system, "balanced");
  eq(system.edict, "balanced", "the edict is stored on the colony");
  eq(context.getColonyEdictId(system), "balanced", "the id is readable");
  let current = plan(system);
  eq(current.active, true, "the plan is active");
  near(current.housing.capacity, 5.5, 1e-9, "the plain home region gives the starting block 5.5 housing");
  eq(current.housing.population, 6, "the population is six");
  near(current.housing.need, 0.5, 1e-9, "six people outgrow the 5.5 homes");
  eq(current.housing.forecast.turns, 0, "the conservative pace looks at the current homes");
  near(current.housing.forecast.need, 0.5, 1e-9, "the conservative forecast is the current gap");
  near(current.housing.orderNeed, 0.5, 1e-9, "the order uses the pace-adjusted gap");
  eq(current.housing.solution.type, "housing", "balanced offers the basic home");
  eq(current.order.kind, "building", "the governor wants a building");
  eq(current.order.type, "housing", "balanced builds a Housing Block");
  eq(current.order.blockIndex, 1, "it fills the first free block");
  eq(current.order.cost, 4, "the Housing Block costs 4 minerals");
  eq(current.desired[0], "housing", "housing is the first wish");

  const before = stock(system);
  const report = context.runColonyEdicts();
  eq(report.length, 1, "one order was placed");
  eq(stock(system), before - 4, "the order was paid from the sector");
  eq(system.populationBlocks[1].type, "housing", "the block holds the Housing Block");
  eq(system.populationBlocks[1].underConstruction, true, "it is a construction site");

  const after = plan(system);
  near(after.housing.incoming, 5.5, 1e-9, "the ordered home counts as incoming");
  eq(after.housing.need, 0, "the incoming home covers the deficit");
  eq(after.housing.forecast.need, 0, "the pace forecast is covered by the site");
  eq(after.housing.solution, null, "no housing choice is needed once the site exists");
  eq(after.desired.indexOf("housing"), -1, "no second home is wished for the same deficit");
  const second = context.runColonyEdicts();
  eq(second.length, 1, "the governor still has a training order to place");
  eq(second[0].type, "training", "it is the Training Center the capital's engineers demand");
  eq(context.getPopulationBlocks(system).filter(function (block) {
    return block && block.type === "housing";
  }).length, 2, "only one new home was ordered");
  eq(plan(system).desired.length, 0, "every wish is covered or already ordered");
  eq(context.runColonyEdicts().length, 0, "the grid is committed, so nothing more is ordered");
}

/* ---------- balanced: training demand and the uniform split ---------- */

function testBalancedTraining() {
  const system = reset(5);
  setEdict(system, "balanced");
  let current = plan(system);
  eq(current.housing.need, 0, "five people fit in the starting homes");
  const engineers = current.demand.find(function (entry) { return entry.id === "engineer"; });
  eq(engineers.posts, 8, "the level-1 Power Plant and Mine ask for eight engineer posts");
  eq(engineers.specialists, 0, "the colony has no engineers yet");
  eq(engineers.need, 8, "all eight posts are open");
  eq(current.training.pools.length, 1, "only engineers are demanded");
  eq(current.training.pools[0], "engineer", "the demanded pool is the engineer");
  eq(current.training.target, 1, "one center covers one demanded pool");
  eq(current.training.needCenter, true, "balanced wants a Training Center");
  eq(current.order.kind, "building", "the governor wants a building");
  eq(current.order.type, "training", "it is the Training Center");
  eq(current.desired[0], "training", "training is the first wish once homes are covered");

  context.runColonyEdicts();
  eq(system.populationBlocks[1].type, "training", "the center is under construction");
  eq(plan(system).training.pending, 1, "the site counts as pending");
  eq(plan(system).training.needCenter, false, "no second center is ordered yet");
  completeBlock(system, 1);
  eq(plan(system).training.effort, 1, "the completed center supplies one point");
  eq(context.syncColonyEdictTraining() >= 0, true, "the training sync runs");
  eq(system.training.allocations.engineer, 1, "all effort goes to the one demanded pool");
  eq(system.training.allocations.scientist, 0, "nothing is wasted on an undemanded pool");

  /* A Lab adds scientist jobs and a second center gives each pool a point. */
  addSlot(system, 2, "lab");
  addBlock(system, 2, "training");
  current = plan(system);
  eq(current.training.pools.length, 2, "scientists and engineers are both demanded");
  eq(current.training.pools[0], "scientist", "the split follows the stable pool order");
  eq(current.training.pools[1], "engineer", "the engineer follows");
  eq(current.training.total, 2, "two centers are online");
  eq(current.training.target, 2, "two pools want two centers");
  eq(current.training.needCenter, false, "the center target is met");
  context.applyColonyEdictTraining(system);
  eq(system.training.allocations.scientist, 1, "one point trains scientists");
  eq(system.training.allocations.engineer, 1, "one point trains engineers");
  eq(system.training.allocations.bureaucrat, 0, "no Embassy means no bureaucrat point");

  /* Three points over two pools leave the spare point with the first pool. */
  addBlock(system, 3, "training");
  context.applyColonyEdictTraining(system);
  eq(context.getColonyTrainingEffort(system), 3, "three centers give three effort");
  eq(system.training.allocations.scientist, 2, "the remainder goes to the first pool");
  eq(system.training.allocations.engineer, 1, "the second pool keeps its share");
  eq(context.getColonyEdictPlan(system).training.split.bureaucrat, 0, "the split is zero outside the pools");
}

/* ---------- balanced: the demand follows the jobs, not the buildings ---------- */

function testBalancedDemandFollowsJobs() {
  const system = reset(8);
  setEdict(system, "balanced");
  addSlot(system, 2, "lab");
  addSlot(system, 3, "embassy");
  let current = plan(system);
  eq(current.training.pools.length, 3, "a Lab and an Embassy add two more pools");
  eq(current.training.target, 3, "balanced wants three centers for three pools");

  /* Fill the Lab job: the scientist is hired, so that pool is no longer wanted. */
  system.specializations = { worker: 7, scientist: 1, engineer: 0, bureaucrat: 0 };
  current = plan(system);
  const scientist = current.demand.find(function (entry) { return entry.id === "scientist"; });
  eq(scientist.need, 0, "the Lab post is covered");
  eq(current.training.pools.indexOf("scientist"), -1, "a covered pool leaves the demand");
  eq(current.training.pools.length, 2, "engineers and bureaucrats remain");
  eq(current.training.target, 2, "the center target follows the demanded pools");

  /* Once every job is covered the governor stops training. */
  system.specializations = { worker: 0, scientist: 1, engineer: 8, bureaucrat: 1 };
  system.population = 10;
  system.specializations.worker = 0;
  current = plan(system);
  eq(current.training.pools.length, 0, "no pool is demanded");
  eq(current.training.target, 0, "no center is wanted");
  eq(current.training.needCenter, false, "balanced stops ordering centers");
  eq(context.getColonyEdictTrainingSplit(3, []).engineer, 0, "effort is idle when no pool is demanded");
}

/* ---------- balanced: region acquisition when the grid is full ---------- */

function testBalancedRegions() {
  const system = reset(30, 100);
  setEdict(system, "balanced");
  addBlock(system, 0, "housing");
  addBlock(system, 1, "housing");
  addBlock(system, 2, "housing");
  addBlock(system, 3, "housing");
  near(context.getColonyHousingCapacity(system), 22, 1e-9, "four plain Housing Blocks hold 22 people");
  let current = plan(system);
  eq(context.getColonyEdictFreeBlockIndex(system), -1, "every block is full");
  eq(current.order.kind, "region", "the governor opens a region");
  eq(current.order.region.cost, 10, "the next region costs 10 minerals");
  ok(Math.abs(current.order.region.x) <= 1 && Math.abs(current.order.region.y) <= 1,
    "the region touches the home region");
  const regionOrder = current.order.region;
  const regionReport = context.runColonyEdicts();
  eq(regionReport.length, 1, "one region order is placed");
  eq(regionReport[0].cost, 10, "the report carries the paid mineral number");
  eq(context.getPopulationRegions(system).length, 2, "the region is open");
  eq(context.getPopulationBlocks(system).length, 8, "the block grid grew to two regions");
  eq(stock(system), 90, "the region was paid from the sector");
  eq(context.getPopulationRegionView(system).x, regionOrder.x, "the viewer follows the region the governor bought");
  eq(context.getPopulationRegionView(system).y, regionOrder.y, "the viewer follows both coordinates");
  eq(run("state.pendingEdictReport.length"), 1, "the region purchase is queued for the end-turn confirmation");
  const regionMessage = context.announceColonyEdicts();
  includes(regionMessage, "Region " + regionOrder.x + "," + regionOrder.y + " opened",
    "the end-turn confirmation reads like a manual unlock");
  includes(regionMessage, "10 ⛏ spent", "the confirmation names the price");
  excludes(regionMessage, "[object Object]", "the confirmation never prints the cost object");
  eq(run("state.pendingEdictReport"), null, "the confirmation is consumed once");

  /* The next end-turn fills the first block of the new region. */
  current = plan(system);
  eq(current.order.kind, "building", "the next plan is a building");
  eq(current.order.type, "housing", "twelve people are short of homes");
  eq(current.order.blockIndex, 4, "the first block of the new region is used");
  eq(context.runColonyEdicts().length, 1, "the build order is placed");
  eq(system.populationBlocks[4].type, "housing", "the fifth block holds the Housing Block");

  /* An unaffordable region is a blocked plan, not a spend. */
  const poor = reset(30, 5);
  setEdict(poor, "balanced");
  addBlock(poor, 0, "housing");
  addBlock(poor, 1, "housing");
  addBlock(poor, 2, "housing");
  addBlock(poor, 3, "housing");
  const blocked = plan(poor);
  eq(blocked.order.kind, "blocked", "the region order is blocked");
  eq(blocked.order.affordable, false, "the plan says it is unaffordable");
  includes(blocked.order.detail, "more minerals", "the plan explains the shortfall");
  eq(context.runColonyEdicts().length, 0, "nothing is spent");
  eq(context.getPopulationRegions(poor).length, 1, "no region is opened");
}

/* ---------- industrial ---------- */

function testIndustrial() {
  /* At five people the homes fit. The conservative pace raises the Training
     Center the policy needs first and does not stack a school for a colony
     that already has roofs to spare. */
  const system = reset(5);
  setEdict(system, "industrial");
  let current = plan(system);
  eq(current.housing.orderNeed, 0, "five people fit in the starting homes");
  eq(current.training.needCenter, true, "industrial still wants its Training Center");
  eq(current.order.kind, "building", "the governor has an order");
  eq(current.order.type, "training", "the center comes before any school");
  eq(current.order.text, "Raise a Training Center", "the plan names the center");
  eq(current.desired[0], "training", "the center leads the wish list");
  eq(current.training.pools[0], "engineer", "training is fixed to engineers");
  eq(current.training.target, 1, "one Training Center is enough");
  eq(context.runColonyEdicts().length, 1, "the center order is placed");
  eq(system.populationBlocks[1].type, "training", "the center is a construction site");

  completeBlock(system, 1);
  current = plan(system);
  eq(current.housing.orderNeed, 0, "the homes still fit");
  eq(current.training.needCenter, false, "the center target is met");
  eq(current.desired.length, 0, "no school is stacked while the homes fit");
  eq(current.order.kind, "idle", "the governor waits for housing pressure");
  eq(current.housing.solution, null, "there is no housing choice to make");

  /* One person over the homes: the Engineering School is the smallest
     housing provider the policy allows, so it is chosen over a Housing Block. */
  system.population = 6;
  system.specializations.worker = 6;
  current = plan(system);
  eq(current.housing.forecast.need > 0, true, "the conservative pace sees the gap");
  eq(current.housing.solution.type, "engineering", "the school is smaller than a Housing Block");
  eq(current.order.type, "engineering", "the school is ordered");
  eq(current.order.text, "Raise an Engineering School", "the plan reads with the right article");
  eq(current.order.cost, 8, "the school costs 8 minerals");
  eq(current.desired[0], "engineering", "the school leads the wish list");
  eq(context.runColonyEdicts().length, 1, "the school order is placed");
  eq(system.populationBlocks[2].type, "engineering", "the school is a construction site");
  completeBlock(system, 2);
  eq(plan(system).order.kind, "idle", "the new school covers the gap and the governor stops");

  /* All effort goes to engineers, even when other production demand exists. */
  context.applyColonyEdictTraining(system);
  eq(context.getColonyTrainingEffort(system), 1, "one completed center supplies one point");
  eq(system.training.allocations.engineer, 1, "the point goes to engineers");
  addSlot(system, 2, "lab");
  addBlock(system, 3, "training");
  context.applyColonyEdictTraining(system);
  eq(context.getColonyTrainingEffort(system), 2, "two centers are online");
  eq(system.training.allocations.engineer, 2, "both points are engineers");
  eq(system.training.allocations.scientist, 0, "the Lab never redirects industrial effort");
  eq(system.training.allocations.bureaucrat, 0, "bureaucrats get nothing");

  /* A gap larger than the school's housing falls back to the Housing Block. */
  const big = reset(10);
  setEdict(big, "industrial");
  current = plan(big);
  eq(current.housing.solution.type, "housing", "a large gap uses the bigger basic home");
  eq(current.order.type, "housing", "the Housing Block is ordered");
  eq(current.order.cost, 4, "the basic home is cheaper than the school");

  /* An empty colony is not expanded. */
  const empty = reset(1);
  empty.population = 0;
  empty.specializations = { worker: 0, scientist: 0, engineer: 0, bureaucrat: 0 };
  setEdict(empty, "industrial");
  eq(plan(empty).order.kind, "idle", "an empty colony has no industrial order");
  includes(plan(empty).order.text, "No population", "the plan explains the idle governor");
  eq(context.runColonyEdicts().length, 0, "nothing is bought for an empty colony");
}

function testIndustrialHousing() {
  const system = reset(20, 100);
  setEdict(system, "industrial");
  /* One school and one completed center; the population is far above the
     housing supply, so housing outranks extra schools. */
  addBlock(system, 1, "engineering");
  addBlock(system, 2, "training");
  near(context.getColonyHousingCapacity(system), 7.7, 1e-9, "the school adds 2.2 homes");
  let current = plan(system);
  eq(current.housing.need > 0, true, "the colony is short of homes");
  eq(current.order.kind, "building", "the governor has an order");
  eq(current.order.type, "housing", "housing is ordered before another school");
  eq(current.desired[0], "housing", "housing leads the wish list");
  eq(context.runColonyEdicts().length, 1, "the housing order is placed");
  eq(system.populationBlocks[3].type, "housing", "a Housing Block is under construction");

  /* A poor colony falls back to the affordable basic home when the chosen
     school costs more than the sector holds. */
  const poor = reset(6, 4);
  setEdict(poor, "industrial");
  current = plan(poor);
  eq(current.housing.need > 0, true, "the poor colony is also short of homes");
  eq(current.housing.solution.type, "engineering", "the school is the smallest sufficient choice");
  eq(current.order.type, "housing", "the unaffordable school falls back to housing");
  eq(context.runColonyEdicts().length, 1, "the affordable order is placed");
  eq(poor.populationBlocks[1].type, "housing", "the Housing Block was bought");
  eq(stock(poor), 0, "the ledger paid the 4 minerals");
}

/* ---------- scientific ---------- */

function testScientific() {
  /* Five people fit, so the conservative pace waits and raises the Training
     Center first instead of stacking an Academia the colony does not need. */
  const system = reset(5);
  setEdict(system, "scientific");
  let current = plan(system);
  eq(current.housing.orderNeed, 0, "five people fit in the starting homes");
  eq(current.training.needCenter, true, "scientific still wants its Training Center");
  eq(current.order.type, "training", "the center comes before the Academia");
  eq(current.order.text, "Raise a Training Center", "the plan names the center");
  eq(current.training.pools[0], "scientist", "training is fixed to scientists");
  eq(context.runColonyEdicts().length, 1, "the center order is placed");
  eq(system.populationBlocks[1].type, "training", "the center is a construction site");

  completeBlock(system, 1);
  current = plan(system);
  eq(current.housing.orderNeed, 0, "the homes still fit");
  eq(current.training.needCenter, false, "the center target is met");
  eq(current.desired.length, 0, "no Academia is stacked while the homes fit");
  eq(current.order.kind, "idle", "the governor waits for housing pressure");

  /* One person over the homes: the Academia is the smallest housing provider
     the policy allows. */
  system.population = 6;
  system.specializations.worker = 6;
  current = plan(system);
  eq(current.housing.orderNeed > 0, true, "the conservative pace sees the gap");
  eq(current.housing.solution.type, "academia", "the Academia is smaller than a Housing Block");
  eq(current.order.type, "academia", "the Academia is ordered");
  eq(current.order.text, "Raise an Academia", "the plan reads with the right article");
  eq(current.order.cost, 8, "the Academia costs 8 minerals");
  eq(current.desired[0], "academia", "the Academia leads the wish list");
  eq(context.runColonyEdicts().length, 1, "the Academia order is placed");
  eq(system.populationBlocks[2].type, "academia", "the Academia is a construction site");
  completeBlock(system, 2);
  eq(plan(system).order.kind, "idle", "the new Academia covers the gap and the governor stops");

  /* Every effort point becomes a scientist, even with other production demand. */
  context.applyColonyEdictTraining(system);
  eq(context.getColonyTrainingEffort(system), 1, "one completed center supplies one point");
  eq(system.training.allocations.scientist, 1, "the point goes to scientists");
  addBlock(system, 3, "training");
  context.applyColonyEdictTraining(system);
  eq(context.getColonyTrainingEffort(system), 2, "two centers are online");
  eq(system.training.allocations.scientist, 2, "both points are scientists");
  eq(system.training.allocations.engineer, 0, "engineers get nothing");

  /* A gap larger than the Academia's housing uses the Housing Block. */
  const big = reset(8);
  setEdict(big, "scientific");
  current = plan(big);
  eq(current.housing.solution.type, "housing", "a large gap uses the bigger basic home");
  eq(current.order.type, "housing", "the Housing Block is ordered");
}

/* ---------- the shared buying pace ---------- */

function paceFixture(population, edict, pace) {
  const system = reset(population);
  /* A completed center keeps the training target covered so the only order
     left to inspect is the housing choice. */
  addBlock(system, 1, "training");
  setEdict(system, edict);
  system.edictPace = pace;
  return system;
}

function testPace() {
  const conservative = paceFixture(5, "balanced", "conservative");
  let current = plan(conservative);
  eq(current.pace, "conservative", "the colony carries the conservative pace");
  eq(current.paceDef.name, "Conservative", "the pace definition is resolved");
  eq(current.housing.forecast.turns, 0, "conservative looks at the current homes");
  eq(current.housing.forecast.need, 0, "the current homes fit five people");
  eq(current.order.kind, "idle", "conservative has no order when the homes fit");

  const standard = paceFixture(5, "balanced", "standard");
  current = plan(standard);
  eq(current.pace, "standard", "the colony carries the standard pace");
  eq(current.housing.forecast.turns, 1, "standard projects one turn");
  eq(current.housing.forecast.need, 0, "the next turn still fits the homes");
  eq(current.order.kind, "idle", "standard also waits when next turn fits");

  const cautious = paceFixture(5, "balanced", "cautious");
  current = plan(cautious);
  eq(current.pace, "cautious", "the colony carries the cautious pace");
  eq(current.housing.forecast.turns, 3, "cautious projects three turns");
  eq(current.housing.forecast.need > 0, true, "three turns of growth outgrow the homes");
  eq(current.housing.solution.type, "housing", "balanced buys the basic home");
  eq(current.order.kind, "building", "cautious has a housing order");
  eq(current.order.type, "housing", "the order is a Housing Block");
  includes(current.order.detail, "Region 0,0", "the order names the target region");
  includes(current.order.detail, "block 3", "the order names the target block");

  /* The same pace drives Industrial and Scientific to their own school. */
  const industrial = paceFixture(5, "industrial", "cautious");
  current = plan(industrial);
  eq(current.housing.solution.type, "engineering", "industrial offers its school as housing");
  eq(current.order.type, "engineering", "cautious industrial raises an Engineering School");

  const scientific = paceFixture(5, "scientific", "cautious");
  current = plan(scientific);
  eq(current.housing.solution.type, "academia", "scientific offers its Academia as housing");
  eq(current.order.type, "academia", "cautious scientific raises an Academia");

  /* The action stores the pace and the toast names it. */
  const action = paceFixture(5, "balanced", "conservative");
  eq(context.setColonyEdictPace(action.id, "standard"), true, "the action changes the pace");
  eq(action.edictPace, "standard", "the colony stores the standard pace");
  includes(run("toastMessages[toastMessages.length - 1]"), "Standard", "the toast names the pace");
  eq(context.setColonyEdictPace(action.id, "bogus"), true, "an unknown pace falls back safely");
  eq(action.edictPace, "conservative", "the fallback is conservative");

  /* A manual colony keeps the stored pace, but the governor ignores it. */
  action.edictPace = "cautious";
  setEdict(action, "manual");
  eq(context.getColonyEdictPaceId(action), "cautious", "manual keeps the stored pace");
  eq(context.runColonyEdicts().length, 0, "manual ignores the pace");

  /* Normalisation: unknown and missing pace both become conservative. */
  action.edictPace = "bogus";
  context.normalizeColonyEdict(action);
  eq(action.edictPace, "conservative", "a bogus pace normalises to conservative");
  delete action.edictPace;
  context.normalizeColonyEdict(action);
  eq(action.edictPace, "conservative", "a missing pace normalises to conservative");
}

/* A completed edge-to-edge pattern: no new housing building is ordered while
   the pace says the homes fit, even for Industrial and Scientific. This is the
   regression that stops their preferred schools from stacking housing. */
function testNoHousingStacking() {
  const industrial = reset(6);
  addBlock(industrial, 1, "engineering");
  addBlock(industrial, 2, "training");
  setEdict(industrial, "industrial");
  near(context.getColonyHousingCapacity(industrial), 7.7, 1e-9, "the school supplies 7.7 homes");
  let current = plan(industrial);
  eq(current.housing.forecast.need, 0, "six people fit the school's homes");
  eq(current.desired.length, 0, "industrial does not stack another school");
  eq(current.order.kind, "idle", "the industrial governor is idle");

  const scientific = reset(6);
  addBlock(scientific, 1, "academia");
  addBlock(scientific, 2, "training");
  setEdict(scientific, "scientific");
  near(context.getColonyHousingCapacity(scientific), 6.6, 1e-9, "the Academia supplies 6.6 homes");
  current = plan(scientific);
  eq(current.housing.forecast.need, 0, "six people fit the Academia's homes");
  eq(current.desired.length, 0, "scientific does not stack another Academia");
  eq(current.order.kind, "idle", "the scientific governor is idle");
}

/* ---------- manual training management is locked while an edict is active ---------- */

function testTrainingLock() {
  const system = reset(5);
  addBlock(system, 1, "training");
  addBlock(system, 2, "training");
  addBlock(system, 3, "training");
  setEdict(system, "balanced");
  context.syncColonyEdictTraining();
  eq(system.training.allocations.engineer, 3, "the edict assigned all three points");
  const reason = context.getColonyTrainingChangeReason(system, "engineer", -1);
  includes(reason, "edict", "the stepper reason names the edict");
  eq(context.adjustColonyTraining(system.id, "engineer", -1), false, "the UI action is refused");
  includes(run("toastMessages[toastMessages.length - 1]"), "edict", "the toast explains why");
  eq(context.resetColonyTraining(system.id), false, "the reset is refused too");
  eq(system.training.allocations.engineer, 3, "the refused actions changed nothing");

  setEdict(system, "manual");
  eq(context.getColonyTrainingChangeReason(system, "engineer", -1), null,
    "manual management unlocks the steppers");
  eq(context.adjustColonyTraining(system.id, "engineer", -1), true, "the point can be moved again");
  eq(context.resetColonyTraining(system.id), true, "the reset works again");
  eq(context.getColonyTrainingPlan(system).used, 0, "the reset cleared the split");
}

/* ---------- the population sheet and the population card ---------- */

function testSheet() {
  const system = reset(5);
  let body = context.populationSheetHTML(system, "edict");
  includes(body, "COLONY EDICT", "the edict tab has its section");
  includes(body, "MANUAL MANAGEMENT", "the manual path is described");
  includes(body, 'data-colony-edict="manual"', "manual is one of the choices");
  ["balanced", "industrial", "scientific"].forEach(function (id) {
    includes(body, 'data-colony-edict="' + id + '"', "the picker offers " + id);
  });
  includes(body, 'aria-pressed="true"', "the current choice reports its state");
  excludes(body, "AUTOMATION PLAN", "the plan is absent without an edict");
  excludes(body, "BUYING PACE", "the pace picker is absent in manual mode");
  balanced(body, "div", "the edict tab keeps divs balanced");
  balanced(body, "button", "the edict tab keeps buttons balanced");

  eq(setEdict(system, "balanced"), true, "the edict can be set from the action");
  eq(run("state.ui.sheet"), null, "the action works without an open sheet");
  includes(run("toastMessages[toastMessages.length - 1]"), "Balanced edict", "the toast names the edict");

  /* The card picks up the active policy. */
  const card = context.populationCardHTML(system, context.getPlanetBreakdown(system));
  includes(card, "⚖️ BALANCED", "the population card carries the edict chip");
  includes(card, "Balanced edict active", "the card's accessible label names it");

  /* Open the real sheet on the edict subtab and inspect the rendered plan. */
  run("openPopulationSheet(" + JSON.stringify(system.id) + ", 'edict');");
  eq(run("state.ui.sheet.kind"), "population", "the population sheet opens");
  eq(run("state.ui.sheet.subtab"), "edict", "the edict subtab is active");
  body = els.sheetBody.innerHTML;
  includes(body, "AUTOMATION PLAN", "the active plan renders");
  includes(body, "NEXT END-TURN", "the plan says when it acts");
  includes(body, "5.5/5", "the plan shows capacity against population, not the housed minimum");
  includes(body, "Training Center", "the plan names the next building");
  includes(body, "AUTOMATION PLAN", "the plan section is present");
  includes(body, "JOBS", "the demand rows render");
  includes(body, "ENGINEERS", "the engineer pool is on the plan");
  includes(body, "PT", "the split is shown in points");
  includes(body, "BUYING PACE", "the active plan offers the pace picker");
  ["conservative", "standard", "cautious"].forEach(function (id) {
    includes(body, 'data-colony-edict-pace="' + id + '"', "the pace picker offers " + id);
  });
  includes(body, "CONSERVATIVE", "the active pace is named");
  includes(body, "The Conservative pace", "the plan explains the pace forecast");
  eq(context.getColonyEdictPlan(system).order.type, "training", "the plan previews the center order");
  balanced(body, "div", "the rendered plan keeps divs balanced");
  balanced(body, "button", "the rendered plan keeps buttons balanced");

  /* The pace action changes the same picker in place. */
  eq(context.setColonyEdictPace(system.id, "cautious"), true, "the pace can be changed from the sheet");
  body = els.sheetBody.innerHTML;
  includes(body, 'data-colony-edict-pace="cautious" aria-pressed="true"', "the cautious pace becomes active");
  includes(body, "CAUTIOUS", "the section header follows the pace");
  eq(context.getColonyEdictPlan(system).housing.forecast.turns, 3, "the plan previews three turns");
  eq(context.getColonyEdictPlan(system).order.type, "housing", "cautious balanced orders a home at five people");

  /* Manual again: the chip disappears and the manual note returns. */
  setEdict(system, "manual");
  excludes(context.populationCardHTML(system, context.getPlanetBreakdown(system)), "⚖️",
    "the card drops the edict chip");
  includes(context.populationSheetHTML(system, "edict"), "MANUAL MANAGEMENT",
    "the sheet returns to manual management");
  excludes(context.populationSheetHTML(system, "edict"), "BUYING PACE",
    "the pace picker disappears in manual mode");
  run("refreshOpenSheet();");
  includes(els.sheetBody.innerHTML, "MANUAL MANAGEMENT", "the open sheet repaints on the change");

  /* The training panel points at the edict and hides the manual reset. */
  addBlock(system, 1, "training");
  setEdict(system, "balanced");
  run("openPopulationSheet(" + JSON.stringify(system.id) + "); state.ui.sheet.trainingOpen = true; refreshOpenSheet();");
  const trainingBody = els.sheetBody.innerHTML;
  includes(trainingBody, "edict manages this split", "the training panel names the edict");
  includes(trainingBody, 'data-pop-subtab="edict"', "the panel links to the edict tab");
  excludes(trainingBody, "data-training-reset", "the manual reset is hidden while the edict owns the split");
}

/* ---------- save normalisation ---------- */

function testSave() {
  eq(run("SAVE_VERSION"), 8, "the save format moved to v8");
  eq(run("SAVE_READ_VERSION_MIN"), 2, "older saves are still readable");
  const system = reset(5);
  system.edict = "industrial";
  system.edictPace = "cautious";
  context.normalizeSavedSystem(system);
  eq(system.edict, "industrial", "a known edict survives normalisation");
  eq(system.edictPace, "cautious", "a known pace survives normalisation");
  system.edict = "bogus";
  context.normalizeSavedSystem(system);
  eq(system.edict, null, "an unknown edict falls back to manual");
  system.edictPace = "bogus";
  context.normalizeSavedSystem(system);
  eq(system.edictPace, "conservative", "an unknown pace falls back to conservative");
  delete system.edict;
  delete system.edictPace;
  context.normalizeSavedSystem(system);
  eq(system.edict, null, "a v6 save without the edict loads as manual");
  eq(system.edictPace, "conservative", "a v7 save without the pace loads as conservative");
  system.edict = "balanced";
  system.edictPace = "standard";
  system.colonized = false;
  context.normalizeColonyEdict(system);
  eq(system.edict, null, "a non-colony never keeps an edict");
  eq(system.edictPace, "conservative", "a non-colony never keeps a pace");

  /* A full snapshot round-trip keeps both the policy and the pace. */
  const saveSystem = reset(5);
  saveSystem.edict = "scientific";
  saveSystem.edictPace = "cautious";
  const snapshot = context.createSaveSnapshot(run("state"));
  eq(snapshot.version, 8, "the snapshot carries v8");
  const savedHome = snapshot.state.systems.find(function (entry) { return entry.home; });
  eq(savedHome.edict, "scientific", "the snapshot stores the edict");
  eq(savedHome.edictPace, "cautious", "the snapshot stores the pace");
  const restored = context.restoreSaveSnapshot(JSON.parse(JSON.stringify(snapshot)));
  const restoredHome = restored.systems.find(function (entry) { return entry.home; });
  eq(restoredHome.edict, "scientific", "a restored run keeps the edict");
  eq(restoredHome.edictPace, "cautious", "a restored run keeps the pace");
  eq(context.getColonyEdictId(restoredHome), "scientific", "the restored policy is a known edict");
  eq(context.getColonyEdictPaceId(restoredHome), "cautious", "the restored pace is known");

  /* A v7 snapshot has no pace field, so its colonies load conservative. */
  const old = JSON.parse(JSON.stringify(snapshot));
  old.version = 7;
  old.state.systems.forEach(function (entry) { delete entry.edictPace; });
  const restoredOld = context.restoreSaveSnapshot(old);
  const oldHome = restoredOld.systems.find(function (entry) { return entry.home; });
  eq(oldHome.edict, "scientific", "a v7 save keeps its edict");
  eq(oldHome.edictPace, "conservative", "a v7 save loads the conservative pace");
}

/* ---------- the end-turn pipeline ---------- */

function testTurnPipeline() {
  const system = reset(5);
  setEdict(system, "balanced");
  run("state.phase = 'actions'; state.currentEvent = null; endTurn();");
  eq(run("state.lastEdicts.length"), 1, "the turn records one governed colony");
  eq(run("state.lastEdicts[0].kind"), "building", "the governor ordered a building");
  eq(run("state.lastEdicts[0].label"), "Training Center", "the report names the Training Center");
  eq(system.populationBlocks[1].type, "training", "the center is a site after the turn");
  eq(system.populationBlocks[1].underConstruction, true, "it is not online on the order turn");
  eq(system.populationBlocks[1].startedTurn, 1, "the order is stamped with the turn that ended");
  eq(system.populationBlocks[1].readyTurn, 3, "two build turns from the order turn");
  const buildingMessage = context.announceColonyEdicts();
  includes(buildingMessage, "Training Center under construction",
    "the end-turn confirmation names the building and its ETA");
  includes(buildingMessage, "8 ⛏", "the confirmation names the paid price");
  excludes(buildingMessage, "[object Object]", "the building confirmation never prints the cost object");

  /* The second end-turn lands the two-turn center and assigns its effort. */
  run("state.phase = 'actions'; state.currentEvent = null; endTurn();");
  eq(system.populationBlocks[1].underConstruction, false, "the center is online after its two turns");
  eq(system.training.allocations.engineer, 1, "the completed center feeds the engineer pool");

  /* A one-turn Housing Block ordered by the governor is online next turn,
     exactly like the same order placed by hand. */
  const housing = reset(8);
  setEdict(housing, "balanced");
  run("state.phase = 'actions'; state.currentEvent = null; endTurn();");
  eq(housing.populationBlocks[1].type, "housing", "the governor ordered a home");
  eq(housing.populationBlocks[1].underConstruction, false,
    "a Housing Block ordered through the edict is online next turn");
  eq(housing.populationBlocks[1].readyTurn, undefined,
    "the completed home clears its construction timer");

  /* Manual colonies stay out of the report. */
  const quiet = reset(5);
  run("state.phase = 'actions'; state.currentEvent = null; endTurn();");
  eq(run("state.lastEdicts.length"), 0, "manual colonies report no order");
  eq(quiet.populationBlocks[1], null, "manual colonies keep their free blocks");
  ok(run("String(endTurn).indexOf('runColonyEdicts()') !== -1"), "endTurn calls the governor");
  ok(run("String(endTurn).indexOf('syncColonyEdictTraining()') !== -1"),
    "endTurn sets the training split before training");
}

/* ---------- unchanged manual behaviour ---------- */

function testRegression() {
  const system = reset(5);
  eq(run("typeof getColonyEdictPlan"), "function", "the plan reader is available");
  eq(context.getPopulationBlocks(system).filter(Boolean).length, 1,
    "a manual colony still starts with one Housing Block");
  eq(run("POPULATION_BUILDING_ORDER.length"), 6, "the population building list is unchanged");
  eq(run("BUILDINGS.engineering.name"), "Engineering School", "the industrial school is the existing building");
  eq(run("BUILDINGS.academia.name"), "Academia", "the scientific building is the existing Academia");
  eq(run("BUILDINGS.training.name"), "Training Center", "the training center is shared by every policy");

  /* A hand-built edict id that is not known never drives the governor. */
  system.edict = "despotic";
  eq(context.getColonyEdictId(system), null, "an unknown id reads as manual");
  eq(context.runColonyEdicts().length, 0, "an unknown id orders nothing");

  /* The manual build helper still enforces the same price and block rules. */
  system.edict = null;
  const before = stock(system);
  eq(context.buildPopulationBuilding(system.id, 1, "training"), true, "the manual build still works");
  eq(stock(system), before - 8, "the manual build still pays 8 minerals");
  eq(context.buildPopulationBuilding(system.id, 1, "training"), false, "an occupied block is still refused");
  includes(run("toastMessages[toastMessages.length - 1]"), "already occupied", "the manual refusal is unchanged");
}

function main() {
  testData();
  testBalancedHousing();
  testBalancedTraining();
  testBalancedDemandFollowsJobs();
  testBalancedRegions();
  testIndustrial();
  testIndustrialHousing();
  testScientific();
  testPace();
  testNoHousingStacking();
  testTrainingLock();
  testSheet();
  testSave();
  testTurnPipeline();
  testRegression();
  console.log("edict harness: " + checks + " checks passed");
}

main();
