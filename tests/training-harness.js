#!/usr/bin/env node
/* ============================================================
   TRAINING HARNESS — Training Centers, effort allocation and retraining
   The app intentionally has no build step, so this harness loads the classic
   browser scripts in a Node VM with element stubs. Run it with:

       node tests/training-harness.js

   It covers the new population building, the WORKERS card gate, the effort
   split, the end-turn conversion, the no-worker pause, the save normaliser and
   the turn pipeline wiring.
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

    /* One fixture: a funded colony with a Housing Block in block 0 and three
       free blocks. The population is all generic workers unless a test says
       otherwise. */
    function freshTraining(population) {
      state = createInitialState(null);
      state.phase = "actions";
      state.ethic = null;
      state.tech.active = null;
      state.empires = [];
      state.stability = CONFIG.stability.start;
      state.currentEvent = null;
      state.lastTraining = null;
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
      capital.populationBlocks = [
        { type: "housing", underConstruction: false, bag: createPopulationBag() },
        null,
        null,
        null
      ];
      capital.training = null;
      capital.trainingReport = null;
      setSectorStock(home.id, "energy", 100);
      setSectorStock(home.id, "minerals", 100);
      return capital;
    }

  `, context, { filename: "training-harness-helpers" });
  return { context: context, els: els };
}

const harness = createContext();
const context = harness.context;
const els = harness.els;
function run(code) {
  return vm.runInContext(code, context);
}
function reset(population) {
  return run("freshTraining(" + (population == null ? 5 : population) + ")");
}
function addCenter(system, index, site) {
  system.populationBlocks[index] = {
    type: "training",
    underConstruction: !!site,
    bag: context.createPopulationBag()
  };
  return system.populationBlocks[index];
}
function assign(system, id, delta) {
  return context.adjustColonyTrainingAllocation(system, id, delta);
}
function applyTurns(system, turns) {
  const reports = [];
  for (let i = 0; i < turns; i += 1) reports.push(context.applyColonyTraining(system));
  return reports;
}
function openTrainingSheet(system) {
  run("openPopulationSheet(" + JSON.stringify(system.id) + "); state.ui.sheet.trainingOpen = true;");
  return context.populationSheetHTML(system, "population");
}

/* ---------- data ---------- */

function testData() {
  eq(run("BUILDINGS.training.name"), "Training Center", "the population building is named Training Center");
  eq(run("BUILDINGS.training.populationBuilding"), true, "it is a population building");
  eq(run("BUILDINGS.training.trainingEffort"), 1, "one center supplies one training effort");
  eq(run("BUILDINGS.training.housing"), 0, "it adds no housing");
  eq(run("BUILDINGS.training.specialization"), null, "it grows no specialization by itself");
  eq(run("BUILDINGS.training.cost.minerals"), 8, "it costs 8 minerals");
  eq(run("BUILDINGS.training.buildTime"), 2, "it takes two turns");
  eq(run("POPULATION_BUILDING_ORDER.indexOf('training')"), 4,
    "the build picker lists it before the Theater");
  eq(run("CONFIG.economy.training.effortPerPromotion"), 10, "ten points retrain one worker");
  eq(run("getTrainingEffortPerPromotion()"), 10, "the promotion cost reads the config");
  eq(run("getTrainingEffortForBuilding('training')"), 1, "the building effort is read from its data");
  eq(run("getTrainingEffortForBuilding('housing')"), 0, "other population buildings give no effort");
  eq(run("TRAINING_SPECIALIZATIONS.length"), 3, "the three specialist pools can be trained");

  const system = reset(5);
  const picker = context.housingBuildSheetHTML(system, 1);
  includes(picker, "Training Center", "the empty block offers the Training Center");
  includes(picker, "+1 training effort", "the picker explains the effort");
  includes(picker, "2 turns", "the picker shows the build time");
}

/* ---------- gate: no Training Center ---------- */

function testNoTrainingCenter() {
  const system = reset(5);
  const plan = context.getColonyTrainingPlan(system);
  eq(plan.effort, 0, "no center means no effort");
  eq(plan.centers, 0, "no center is counted");
  eq(plan.used, 0, "nothing is assigned");
  eq(plan.slots.length, 3, "the plan still describes the three pools");
  eq(plan.slots[0].turns, null, "an empty pool has no ETA");
  eq(plan.active, false, "training is not active");

  const sheet = context.populationSheetHTML(system, "population");
  excludes(sheet, "data-training-toggle", "WORKERS stays a plain card without a center");
  excludes(sheet, "TRAINING EFFORT", "the training panel is absent without a center");
  includes(sheet, "ANY POST", "the workers card keeps its normal caption");

  const plus = assign(system, "engineer", 1);
  eq(plus.ok, false, "effort cannot be assigned without a center");
  includes(plus.reason, "Training Center", "the refusal names the building");
  const minus = assign(system, "engineer", -1);
  eq(minus.ok, false, "there is no point to remove");
  eq(context.adjustColonyTraining(system.id, "engineer", 1), false,
    "the UI action refuses without a center");
  includes(run("toastMessages[toastMessages.length - 1]"), "Training Center",
    "the player sees the refusal");
  eq(context.resetColonyTraining(system.id), false, "the reset action also needs a center");
  includes(run("toastMessages[toastMessages.length - 1]"), "Training Center",
    "the reset refusal explains why");
}

/* ---------- a center is only live once built ---------- */

function testConstructionGate() {
  const system = reset(5);
  eq(context.buildPopulationBuilding(system.id, 1, "training"), true, "the order succeeds");
  const block = system.populationBlocks[1];
  eq(block.type, "training", "the block holds the order");
  eq(block.underConstruction, true, "it starts as a site");
  includes(run("toastMessages[toastMessages.length - 1]"), "training effort",
    "the order toast names the effort");
  excludes(run("toastMessages[toastMessages.length - 1]"), "+0 happiness",
    "the order toast does not misreport the effect");
  eq(context.getColonyTrainingEffort(system), 0, "a site supplies no effort");
  eq(context.getColonyTrainingCenters(system), 0, "a site is not a center yet");
  excludes(context.populationSheetHTML(system, "population"), "data-training-toggle",
    "the WORKERS card is not clickable while the center is a site");

  /* An order placed on turn 1 for two turns completes on the second end-turn. */
  run("state.turn = 2; completeConstruction();");
  eq(block.underConstruction, false, "the center is online");
  eq(context.getColonyTrainingEffort(system), 1, "one completed center gives one effort");
  eq(context.getColonyTrainingCenters(system), 1, "one center is counted");

  const sheet = context.populationSheetHTML(system, "population");
  includes(sheet, 'data-training-toggle="1"', "WORKERS becomes the training door");
  includes(sheet, 'aria-expanded="false"', "the panel starts closed");
  includes(sheet, "🎓 0/1 EFFORT · TRAIN", "the card shows the split");
  balanced(sheet, "div", "the distribution tab keeps divs balanced");
  balanced(sheet, "button", "the distribution tab keeps buttons balanced");
}

/* ---------- allocation ---------- */

function testAllocation() {
  const system = reset(5);
  addCenter(system, 1);
  addCenter(system, 2);
  addCenter(system, 3);

  let plan = context.getColonyTrainingPlan(system);
  eq(plan.effort, 3, "three centers give three effort");
  eq(plan.centers, 3, "three centers are counted");
  eq(plan.unspent, 3, "all effort starts unassigned");
  eq(plan.workers, 5, "five generic workers are available");

  eq(assign(system, "scientist", 1).ok, true, "the first scientist point is accepted");
  eq(assign(system, "scientist", 1).ok, true, "the second scientist point is accepted");
  eq(assign(system, "engineer", 1).ok, true, "the engineer point is accepted");
  plan = context.getColonyTrainingPlan(system);
  eq(plan.used, 3, "all three points are assigned");
  eq(plan.unspent, 0, "nothing is idle");
  eq(plan.slots[0].points, 2, "the scientists hold two points");
  eq(plan.slots[1].points, 1, "the engineers hold one point");
  eq(plan.slots[0].turns, 5, "two points retrain a scientist in five turns");
  eq(plan.slots[1].turns, 10, "one point retrains an engineer in ten turns");

  const overflow = assign(system, "bureaucrat", 1);
  eq(overflow.ok, false, "a fourth point is refused");
  includes(overflow.reason, "All 3 training effort", "the refusal names the cap");
  const reason = context.getColonyTrainingChangeReason(system, "bureaucrat", 1);
  includes(reason, "already assigned", "the disabled + carries the reason");
  eq(context.getColonyTrainingChangeReason(system, "scientist", -1), null,
    "an assigned pool can give a point back");

  eq(assign(system, "engineer", -1).ok, true, "a point can be returned");
  plan = context.getColonyTrainingPlan(system);
  eq(plan.slots[1].points, 0, "the engineer pool is back to zero");
  eq(plan.unspent, 1, "the returned point is idle");
  eq(assign(system, "engineer", -1).ok, false, "a pool cannot go below zero");

  const sheet = openTrainingSheet(system);
  includes(sheet, 'data-training-assign="scientist:1"', "the panel stepper adds effort");
  includes(sheet, 'data-training-assign="scientist:-1"', "the panel stepper removes effort");
  includes(sheet, 'data-training-assign="engineer:-1" disabled', "an empty pool disables −");
  includes(sheet, "TRAINING EFFORT", "the panel has its own section");
  includes(sheet, "🎓 2/3 ASSIGNED", "the footer reports the split");
  includes(sheet, "⏸ 1 IDLE", "the footer reports the idle point");
  includes(sheet, "5 TURNS", "the scientist ETA is on the panel");

  eq(context.resetColonyTraining(system.id), true, "the reset action clears the split");
  plan = context.getColonyTrainingPlan(system);
  eq(plan.used, 0, "no point is assigned after the reset");
  eq(plan.unspent, 3, "every point is idle after the reset");
}

/* ---------- the user's example: N = 3, 2 scientists + 1 engineer ---------- */

function testPromotionTiming() {
  const system = reset(5);
  addCenter(system, 1);
  addCenter(system, 2);
  addCenter(system, 3);
  assign(system, "scientist", 1);
  assign(system, "scientist", 1);
  assign(system, "engineer", 1);

  let plan = context.getColonyTrainingPlan(system);
  eq(plan.slots[0].turns, 5, "two points take five turns");
  eq(plan.slots[1].turns, 10, "one point takes ten turns");

  applyTurns(system, 4);
  plan = context.getColonyTrainingPlan(system);
  eq(system.specializations.worker, 5, "nothing converts before the fifth turn");
  eq(system.specializations.scientist, 0, "the scientist pool is still empty");
  eq(plan.slots[0].progress, 8, "the scientist pool holds eight points");
  eq(plan.slots[0].turns, 1, "the scientist converts on the next turn");
  eq(plan.slots[1].progress, 4, "the engineer pool holds four points");

  context.applyColonyTraining(system);
  eq(system.specializations.scientist, 1, "the worker becomes a scientist on turn 5");
  eq(system.specializations.worker, 4, "one generic worker is consumed");
  eq(system.population, 5, "the head count does not change");
  plan = context.getColonyTrainingPlan(system);
  eq(plan.slots[0].progress, 0, "the scientist progress resets after the promotion");
  eq(plan.slots[1].progress, 5, "the engineer progress keeps counting");

  applyTurns(system, 5);
  eq(system.specializations.engineer, 1, "the worker becomes an engineer on turn 10");
  eq(system.specializations.scientist, 2, "the scientist pool keeps training after its first promotion");
  eq(system.specializations.worker, 2, "three workers were retrained in ten turns");
  eq(system.population, 5, "the head count still does not change");
}

/* ---------- one center, one point ---------- */

function testSingleCenterTiming() {
  const system = reset(5);
  addCenter(system, 1);
  assign(system, "engineer", 1);
  applyTurns(system, 9);
  eq(system.specializations.engineer, 0, "nine points are not enough");
  eq(context.getColonyTrainingPlan(system).slots[1].progress, 9, "nine points are banked");
  context.applyColonyTraining(system);
  eq(system.specializations.engineer, 1, "the tenth point retrains the worker");
  eq(system.specializations.worker, 4, "one worker is consumed");

  /* The new specialist joins a matching facility through the normal crew plan. */
  const workforce = context.getWorkforcePlan(system);
  eq(workforce.specializationAssigned.engineer, 1, "the promoted engineer staffs a matching facility");
  eq(workforce.idleSpecializations.engineer, 0, "the engineer is not idle");

  const sheet = openTrainingSheet(system);
  includes(sheet, "⬆ +1 ENGINEER", "the panel reports last turn's promotion");

  /* A report from an older turn is not shown. */
  run("state.turn = 9;");
  const stale = context.populationSheetHTML(system, "population");
  excludes(stale, "⬆ +1 ENGINEER", "the last-turn line survives only for the current turn");
}

/* ---------- no worker left ---------- */

function testNoWorkersPaused() {
  const system = reset(5);
  addCenter(system, 1);
  system.specializations = { worker: 0, scientist: 5, engineer: 0, bureaucrat: 0 };
  assign(system, "engineer", 1);
  const plan = context.getColonyTrainingPlan(system);
  eq(plan.workers, 0, "the generic pool is empty");
  eq(plan.paused, true, "training reports the pause");
  eq(plan.slots[1].turns, null, "a paused pool has no ETA");
  eq(plan.slots[1].points, 1, "the assignment is kept");
  context.applyColonyTraining(system);
  eq(context.getColonyTrainingProgress(system).engineer, 0, "no progress is made without a worker");
  eq(system.specializations.scientist, 5, "nobody is retrained");
  const sheet = openTrainingSheet(system);
  includes(sheet, "No generic worker left", "the panel explains the pause");
  includes(sheet, "PAUSED", "the row reads PAUSED");

  /* A worker becomes free: the held assignment starts working again. */
  system.specializations = { worker: 1, scientist: 4, engineer: 0, bureaucrat: 0 };
  const reason = context.getColonyTrainingChangeReason(system, "engineer", 1);
  includes(reason, "already assigned", "the point is still assigned while paused");
  applyTurns(system, 10);
  eq(system.specializations.engineer, 1, "training resumes when a worker is free");
}

/* ---------- progress and assignment are clamped ---------- */

function testClamps() {
  const system = reset(5);
  addCenter(system, 1);
  system.training = {
    allocations: { scientist: 5, engineer: 5, bureaucrat: 5, bogus: 2 },
    progress: { scientist: 999, engineer: -4, bureaucrat: "x", bogus: 7 }
  };
  const assignment = context.getColonyTrainingAssignment(system);
  eq(assignment.scientist + assignment.engineer + assignment.bureaucrat, 1,
    "the assignment is clamped to the one available point");
  eq(assignment.scientist, 1, "the first pool keeps the point");
  eq(assignment.bogus, undefined, "an unknown pool is dropped");
  const progress = context.getColonyTrainingProgress(system);
  eq(progress.scientist, 10, "progress is capped at one promotion");
  eq(progress.engineer, 0, "negative progress is reset");
  eq(progress.bureaucrat, 0, "bad progress is reset");
  eq(progress.bogus, undefined, "unknown progress is dropped");

  /* A full held promotion converts as soon as a point is assigned. */
  system.training.allocations = { scientist: 1, engineer: 0, bureaucrat: 0 };
  system.training.progress = { scientist: 10, engineer: 0, bureaucrat: 0 };
  context.applyColonyTraining(system);
  eq(system.specializations.scientist, 1, "a held full promotion converts immediately");
  eq(context.getColonyTrainingProgress(system).scientist, 1,
    "the point spent this turn carries into the next promotion");
}

/* ---------- the panel opens from WORKERS ---------- */

function testPanelToggle() {
  const system = reset(5);
  addCenter(system, 1);
  run("openPopulationSheet(" + JSON.stringify(system.id) + ")");
  eq(run("state.ui.sheet.kind"), "population", "the population menu opens");
  eq(context.isTrainingPanelOpen(system), false, "the training panel starts closed");
  excludes(els.sheetBody.innerHTML, "data-training-panel", "the closed panel does not render");
  includes(els.sheetBody.innerHTML, 'data-training-toggle="1"', "the WORKERS card is the door");

  run("state.ui.sheet.trainingOpen = true; refreshOpenSheet();");
  eq(context.isTrainingPanelOpen(system), true, "the flag opens the panel");
  const body = els.sheetBody.innerHTML;
  includes(body, "data-training-panel", "the open panel renders");
  includes(body, 'aria-expanded="true"', "the WORKERS card reports the open state");
  includes(body, "🎓 TRAINING CENTERS", "the panel names its source");
  includes(body, "+1 EFFORT / TURN", "the panel reports the colony effort");
  includes(body, 'data-training-assign="bureaucrat:1"', "every specialist pool has a stepper");
  includes(body, "10 points retrain one generic worker", "the panel explains the rule");
  balanced(body, "div", "the open panel keeps divs balanced");
  balanced(body, "button", "the open panel keeps buttons balanced");

  /* A stepper repaint keeps the panel open. */
  eq(context.adjustColonyTraining(system.id, "bureaucrat", 1), true, "the panel stepper assigns a point");
  eq(run("state.ui.sheet.trainingOpen"), true, "the repaint keeps the panel open");
  includes(els.sheetBody.innerHTML, '<b class="upkeep-step-value">1</b>', "the stepper repaints its value");
  eq(context.adjustColonyTraining(system.id, "bureaucrat", 1), false, "the cap is enforced through the action");
  includes(run("toastMessages[toastMessages.length - 1]"), "already assigned", "the action toasts the cap");

  context.resetColonyTraining(system.id);
  includes(els.sheetBody.innerHTML, "0/1 ASSIGNED", "the reset repaints the panel");
}

/* ---------- save normalisation ---------- */

function testSaveNormalisation() {
  const system = reset(5);
  addCenter(system, 1);
  system.training = {
    allocations: { scientist: 2.7, engineer: -1, bureaucrat: "x", bogus: 4 },
    progress: { scientist: 999, engineer: "x", bogus: 3 }
  };
  system.trainingReport = "not a report";
  context.normalizeSavedSystem(system);
  eq(system.training.allocations.scientist, 1, "the saved split is clamped to the effort");
  eq(system.training.allocations.engineer, 0, "a negative split is cleared");
  eq(system.training.allocations.bureaucrat, 0, "a non-numeric split is cleared");
  eq(system.training.allocations.bogus, undefined, "an unknown split is dropped");
  eq(system.training.progress.scientist, 10, "saved progress is capped at one promotion");
  eq(system.training.progress.engineer, 0, "bad progress is cleared on load");
  eq(system.trainingReport, null, "a malformed training report is dropped");

  /* An older save has no training record at all. */
  const legacy = reset(5);
  delete legacy.training;
  delete legacy.trainingReport;
  context.normalizeSavedSystem(legacy);
  ok(legacy.training && typeof legacy.training === "object", "a legacy colony still gets a training record");
  eq(legacy.training.allocations.scientist, 0, "a legacy colony starts with no split");
  eq(context.getColonyTrainingPlan(legacy).effort, 0, "and with no effort");
}

/* ---------- turn pipeline ---------- */

function testTurnPipeline() {
  const system = reset(5);
  addCenter(system, 1);
  assign(system, "engineer", 1);
  system.training.progress.engineer = 9;
  run("state.phase = 'actions'; state.currentEvent = null; endTurn();");
  eq(system.specializations.engineer, 1, "endTurn spends the assigned effort");
  eq(system.specializations.worker >= 3, true, "the head count only shrinks by the promotion");
  eq(run("state.lastTraining.turn"), run("state.turn"), "the run records the training turn");
  eq(run("state.lastTraining.colonies.length"), 1, "the promotion is reported for the colony");
  eq(run("state.lastTraining.colonies[0].promotions[0].id"), "engineer",
    "the report names the specialist");
  includes(String(context.endTurn), "trainPopulations()", "endTurn calls the training pass");

  /* A colony without a center costs the pipeline nothing and reports nothing. */
  const quiet = reset(5);
  run("state.phase = 'actions'; state.currentEvent = null; endTurn();");
  eq(run("state.lastTraining.colonies.length"), 0, "no promotions without a center");
  eq(quiet.specializations.engineer, 0, "no engineer appears without training");
}

/* ---------- removed / unchanged behaviour ---------- */

function testRegression() {
  const system = reset(12);
  const planet = context.getPlanetBreakdown(system);
  near(planet.populationMaintenance.housingCapacity, 5.5, 1e-9,
    "the Training Center adds no housing");
  eq(system.populationBlocks[0].type, "housing", "the starting Housing Block is untouched");
  eq(context.getColonyPopulationBuildingCounts(system).training, undefined,
    "a colony without a center has no training count");
  const card = context.populationCardHTML(system, planet);
  excludes(card, "🎓", "the population card has no training chip without a center");

  addCenter(system, 1);
  const trainedCard = context.populationCardHTML(system, context.getPlanetBreakdown(system));
  includes(trainedCard, "🎓 0/1", "the population card advertises the effort once a center exists");
  eq(run("typeof getPopulationPolicy"), "undefined", "the retired housing policy is still gone");
  eq(run("POPULATION_BUILDING_ORDER.length"), 6, "the population building list grew by one");
}

function main() {
  testData();
  testNoTrainingCenter();
  testConstructionGate();
  testAllocation();
  testPromotionTiming();
  testSingleCenterTiming();
  testNoWorkersPaused();
  testClamps();
  testPanelToggle();
  testSaveNormalisation();
  testTurnPipeline();
  testRegression();
  console.log("training harness: " + checks + " checks passed");
}

main();
