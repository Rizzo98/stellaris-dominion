#!/usr/bin/env node
/* ============================================================
   POPULATION HARNESS — the colony maintenance card, menu and crew controls
   The app intentionally has no build step, so this harness loads the classic
   browser scripts in a Node VM with element stubs. Run it with:

       node tests/population-harness.js

   It covers the clickable population card, the energy/housing readout, the
   two maintenance steppers, happiness/growth copy, the workforce section and
   reset button, the facility crew buttons, the build sheet's level/minimum
   population copy, and the resource/detail sheet rows.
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
  "js/ui/planet-screen.js",
  "js/ui/sheet-content.js",
  "js/ui/sheets.js",
  "js/game/actions.js"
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
  const closes = (String(html).match(new RegExp("</" + tag + ">", "g")) || []).length;
  assert.strictEqual(opens, closes, message + " (got " + opens + " <" + tag + "> and " + closes + " </" + tag + ">)");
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
      addEventListener: function () {}
    },
    window: {},
    els: els,
    hideToast: function () {},
    toast: function () {},
    renderAll: function () {},
    renderMap: function () {},
    setResourceTexts: function () {}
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

    function freshPopulation() {
      state = createInitialState(null);
      state.phase = "actions";
      state.ethic = null;
      state.tech.active = null;
      state.empires = [];
      state.stability = CONFIG.stability.start;
      const home = state.galaxy.sectors.find(function (sector) { return sector.home; });
      state.ui.activeSector = home.id;
      state.ui.activeTab = "map";
      state.ui.mapMode = "sector";
      state.ui.selectedHex = hexKey(home.entryRow, home.entryCol);
      state.ui.selectedSystem = null;
      state.ui.shipSelection = [];
      state.ui.move = null;
      state.ui.sheet = null;
      state.ui.spaceportOpen = false;
      toastMessages.length = 0;
      /* These UI fixtures use a mature 12-person capital so the card, crew
         and build-sheet tests can exercise full crews. The actual 3-person
         opening layout is covered by the colony and economy harnesses. */
      const capital = state.systems.find(function (system) { return system.home; });
      capital.population = 12;
      capital.specializations = { worker: 12, scientist: 0, engineer: 0, bureaucrat: 0 };
      /* Three Housing Blocks house the 12-person fixture at 100% happiness.
         The real 3-person opening is covered by the colony and economy
         harnesses. */
      capital.populationBlocks = [
        { type: "housing", underConstruction: false, bag: createPopulationBag() },
        { type: "housing", underConstruction: false, bag: createPopulationBag() },
        { type: "housing", underConstruction: false, bag: createPopulationBag() },
        null
      ];
      /* The UI fixtures are fully funded; the 15/15 opening stock is covered
         by the colony and economy harnesses. */
      setSectorStock(home.id, "energy", 100);
      setSectorStock(home.id, "minerals", 100);
      return capital;
    }

    function homeSectorId() {
      return state.galaxy.sectors.find(function (sector) { return sector.home; }).id;
    }

    function setMaintenance(system, energy) {
      system.maintenance = { energy: energy };
      return system;
    }

    function setStock(energy, minerals) {
      const sectorId = homeSectorId();
      setSectorStock(sectorId, "energy", energy);
      setSectorStock(sectorId, "minerals", minerals);
    }

    function finishBuildings(system) {
      (system.slots || []).forEach(function (slot) {
        if (slot) slot.underConstruction = false;
      });
      getPopulationBlocks(system).forEach(function (block) {
        if (block) block.underConstruction = false;
      });
      return system;
    }
  `, context, { filename: "population-harness-helpers" });
  return { context: context, els: els };
}

const harness = createContext();
const context = harness.context;
const els = harness.els;
function run(code) {
  return vm.runInContext(code, context);
}
function reset() {
  return run("freshPopulation()");
}

/* ---------- population card ---------- */

function testPopulationCard() {
  let system = reset();
  let planet = context.getPlanetBreakdown(system);
  let html = context.populationCardHTML(system, planet);
  includes(html, 'data-population-menu="' + system.id + '"', "the population card opens the menu");
  includes(html, "👥", "the card carries the population glyph");
  includes(html, "PEOPLE", "the card labels the population");
  includes(html, "⚡ 100%", "the card shows energy fulfillment");
  includes(html, "🏠 12/12", "the card shows the housed population");
  includes(html, "😊 100%", "the card shows happiness without the tier label");
  includes(html, "📈 60% / TURN", "the card forecasts the expected 5% growth");
  includes(html, "👷 8/8", "the card shows staffed posts");
  includes(html, "OPEN POPULATION", "the card opens the population menu");
  excludes(html, "100% ENERGY", "the long energy label is gone");
  excludes(html, "MANAGE POPULATION, HOUSING", "the long management label is gone");
  excludes(html, "Rolls:", "the card no longer carries the long growth paragraph");
  ok(html.indexOf('<button class="population-card"') === 0, "the card is a real button");
  balanced(html, "span", "the card markup is balanced");
  balanced(html, "button", "the card buttons are balanced");

  /* No energy: the colony reports the shortfall and stops growing. */
  run("setStock(0, 100)");
  planet = context.getPlanetBreakdown(system);
  html = context.populationCardHTML(system, planet);
  includes(html, "⚡ 0%", "the card reports zero energy supply");
  includes(html, "🏠 12/12", "housing survives an energy cut");
  includes(html, "😊 0%", "zero energy is miserable");
  includes(html, "NO ENERGY", "the card explains why growth stopped");

  /* No population buildings: no housing and no growth. */
  run("setStock(100, 100)");
  system.populationBlocks = [null, null, null, null];
  planet = context.getPlanetBreakdown(system);
  html = context.populationCardHTML(system, planet);
  includes(html, "🏠 0/12", "the card reports the missing housing");
  includes(html, "NO BLOCKS", "the card explains that no block can roll");

  /* A facility under its minimum population is called out in one short chip. */
  system.populationBlocks = [
    { type: "housing", underConstruction: false, bag: context.createPopulationBag() },
    null, null, null
  ];
  system.slots[0] = { type: "mine", level: 3, underConstruction: false };
  planet = context.getPlanetBreakdown(system);
  html = context.populationCardHTML(system, planet);
  includes(html, "⚠ 1 CREW", "the card counts facilities below their population gate");
  excludes(html, "below its minimum population", "the card keeps the long explanation off the face");
}

function testGrowthChanceCopy() {
  const system = reset();
  system.population = 3;
  system.specializations = { worker: 3, scientist: 0, engineer: 0, bureaucrat: 0 };
  eq(context.formatGrowthChance(0.15), "15% / TURN", "a small colony reads as a percentage chance");
  eq(context.formatGrowthChance(0.165), "16.5% / TURN", "the chance keeps one decimal");
  eq(context.formatGrowthChance(5), "5 / TURN", "a large expected growth reads as people per turn");
  eq(context.formatGrowthChance(0), "0%", "zero growth is zero");
  const planet = context.getPlanetBreakdown(system);
  eq(context.formatGrowthAmount(planet.populationMaintenance.growthAmount), "0.15",
    "the three-person colony expects 0.15 people");
  const card = context.populationCardHTML(system, planet);
  includes(card, "15% / TURN", "the card shows the chance");
  const sheet = context.populationSheetHTML(system, "population");
  includes(sheet, "15% / TURN", "the population sheet shows the chance");
  includes(sheet, ">Expected<", "the sheet names the expected growth without a formula label");
  includes(sheet, "X = P × 5%", "the growth formula lives in the info panel");
  excludes(sheet, "Expected growth X", "the old formula label is off the face of the sheet");

  /* No housing means zero happiness and zero growth, whatever the energy. */
  system.populationBlocks = [null, null, null, null];
  let noHousing = context.getPlanetBreakdown(system);
  eq(noHousing.populationMaintenance.growthAmount, 0, "no housing means no growth");
  eq(noHousing.populationMaintenance.growthBlockedBy, "blocks", "the block grid is the blocker");
  includes(context.populationCardHTML(system, noHousing), "NO BLOCKS", "the card names the blocked block grid");

  /* 200% energy still reaches the 2x growth multiplier. */
  system.populationBlocks = [
    { type: "housing", underConstruction: false, bag: context.createPopulationBag() },
    null, null, null
  ];
  run("setStock(100, 100)");
  system.maintenance = { energy: 200 };
  const over = context.getPlanetBreakdown(system);
  eq(over.populationMaintenance.growthMultiplier, 2, "200% energy doubles expected growth");
  eq(context.formatGrowthAmount(over.populationMaintenance.growthAmount), "0.3",
    "three people expect 0.30 at 200% energy");
  const overCard = context.populationCardHTML(system, over);
  includes(overCard, "30% / TURN", "the card shows the accelerated chance");
  excludes(overCard, "×2.00 GROWTH", "the card keeps the multiplier off the face");
  excludes(overCard, "Extra energy multiplies growth", "the card keeps the long note off the face");
  const overSheet = context.populationSheetHTML(system, "population");
  includes(overSheet, "200%", "the maintenance row shows the raised cap");
  includes(overSheet, "Energy bonus", "the sheet has a multiplier row");
  includes(overSheet, "×2.00", "the sheet reports the 2x multiplier");
  includes(overSheet, "30% / TURN", "the sheet reports the accelerated chance");
}

/* ---------- population menu ---------- */

function testPopulationSheet() {
  const system = reset();
  const population = context.populationSheetHTML(system, "population");
  includes(population, "DISTRIBUTION", "the population subtab has the pool distribution");
  includes(population, "ENERGY MAINTENANCE", "the population subtab has energy maintenance");
  includes(population, "GROWTH", "the population subtab keeps the growth line");
  includes(population, "MAINTENANCE", "the maintenance row is compact");
  includes(population, "data-pop-upkeep=\"energy:-1\"", "the energy stepper can go down");
  includes(population, "data-pop-upkeep=\"energy:1\"", "the energy stepper can go up");
  excludes(population, "data-pop-upkeep=\"minerals", "the retired mineral stepper is gone");
  excludes(population, "Housing investment", "housing investment is gone");
  includes(population, "E = P^1.1", "the energy formula lives in an info panel");
  includes(population, "X = P × 5%", "the growth formula lives in an info panel");
  includes(population, "class=\"info-btn\"", "the sheet uses info buttons");
  includes(population, ">Distribution<", "the population tab is named Distribution");
  includes(population, ">Regions<", "the block tab is named Regions");
  includes(population, ">Workforce<", "the crew tab is named Workforce");
  includes(population, 'data-pop-subtab="housing"', "the sheet offers the blocks subtab");
  includes(population, 'data-pop-subtab="workforce"', "the sheet offers the workforce subtab");
  excludes(population, "Housing Block", "the block grid stays on its own subtab");
  excludes(population, "AUTO CREW ORDER", "the crew strategy stays on the workforce subtab");
  excludes(population, "SUSTENANCE", "the old sustenance model is gone");
  excludes(population, "HARD CAP", "the old house cap is gone");
  balanced(population, "div", "the population tab keeps divs balanced");
  balanced(population, "span", "the population tab keeps spans balanced");
  balanced(population, "button", "the population tab keeps buttons balanced");

  const housing = context.populationSheetHTML(system, "housing");
  includes(housing, "HOUSING", "the population box subtab has housing");
  includes(housing, "POPULATION REGIONS", "the population box subtab has the region grid");
  includes(housing, "colony-fill housing", "the housing bar is on the population box subtab");
  includes(housing, "data-housing-slot=\"3\"", "the empty fourth block opens the builder");
  includes(housing, "Housing Block", "the completed housing block is listed");
  includes(housing, "GROWTH BY BLOCK", "the population box subtab groups block growth");
  excludes(housing, "DISTRIBUTION", "the distribution stays on the population subtab");
  balanced(housing, "div", "the housing tab keeps divs balanced");
  balanced(housing, "button", "the housing tab keeps buttons balanced");

  const workforce = context.populationSheetHTML(system, "workforce");
  includes(workforce, "CREW STRATEGY", "the workforce subtab has the crew strategy");
  includes(workforce, "AUTO CREW ORDER", "the workforce subtab has an automatic crew strategy control");
  includes(workforce, 'data-worker-strategy="roundRobin"', "round robin is offered");
  includes(workforce, 'data-worker-strategy="greedy"', "greedy is offered");
  includes(workforce, 'class="strategy-btn active" data-worker-strategy="roundRobin"', "round robin is selected by default");
  includes(workforce, "CREWS", "the workforce subtab has the crew summary");
  includes(workforce, "SPECIALISTS", "the workforce subtab has the specialist summary");
  excludes(workforce, "data-pop-upkeep", "the maintenance stepper stays on the population subtab");
  excludes(workforce, "RESET CREWS TO AUTO", "auto orders have no reset button until the player pins a crew");
  balanced(workforce, "div", "the workforce tab keeps divs balanced");
  balanced(workforce, "button", "the workforce tab keeps buttons balanced");

  /* The formulas are inside <details>, not printed on the visible sheet. */
  function withoutDisclosures(html) {
    return String(html).replace(/<details[\s\S]*?<\/details>/g, "");
  }
  excludes(withoutDisclosures(population), "E = P^1.1", "the energy formula is not printed on the face");
  excludes(withoutDisclosures(population), "X = P × 5%", "the growth formula is not printed on the face");
  includes(population, "E = P^1.1", "the energy formula is still available behind the info button");
}

function testPopulationSheetActions() {
  const system = reset();
  run("openPopulationSheet(" + JSON.stringify(system.id) + ")");
  eq(run("state.ui.sheet.kind"), "population", "the population menu opens");
  eq(run("state.ui.sheet.subtab"), "population", "the population subtab opens first");
  includes(els.sheetBody.innerHTML, 'data-pop-upkeep="energy:1"', "the open sheet carries the stepper");

  eq(context.adjustPopulationUpkeep(system.id, "energy", -1), true, "the energy stepper succeeds");
  eq(system.maintenance.energy, 90, "the energy policy falls by 10%");
  includes(els.sheetBody.innerHTML, '<b class="upkeep-step-value">90%</b>', "the sheet repaints the new percentage");

  eq(context.adjustPopulationUpkeep(system.id, "minerals", -1), false, "the retired mineral axis is refused");
  includes(run("toastMessages[toastMessages.length - 1]"), "Housing investment was replaced", "the refusal explains the replacement");
  eq(context.adjustPopulationUpkeep(system.id, "housing", -1), false, "the retired housing axis is refused");

  eq(context.adjustPopulationUpkeep(system.id, "sustenance", -1), true, "the legacy sustenance alias still works");
  eq(system.maintenance.energy, 80, "sustenance changes energy maintenance");

  run("setMaintenance(state.systems.find(function (s) { return s.home; }), 0)");
  includes(context.populationSheetHTML(system), 'data-pop-upkeep="energy:-1" disabled',
    "the energy stepper stops at zero");
  includes(context.populationSheetHTML(system), "Already at 0% maintenance.", "the zero bound is explained");

  run("setMaintenance(state.systems.find(function (s) { return s.home; }), 100)");
  excludes(context.populationSheetHTML(system), 'data-pop-upkeep="energy:1" disabled',
    "the energy stepper can cross 100%");

  run("setMaintenance(state.systems.find(function (s) { return s.home; }), 200)");
  includes(context.populationSheetHTML(system), 'data-pop-upkeep="energy:1" disabled',
    "the energy stepper stops at 200%");
  includes(context.populationSheetHTML(system), "At the maximum 200% maintenance.", "the gold bound is explained");
}

/* ---------- population buildings ---------- */

function testPopulationBuildings() {
  const system = reset();
  eq(context.isPopulationBuilding("housing"), true, "a housing block is a population building");
  eq(context.isPopulationBuilding("mine"), false, "a mine is not a population building");
  eq(context.getBuildingHousing("housing"), 5, "a housing block houses 5");
  eq(context.getBuildingHousing("academia"), 1, "academia houses 1");
  eq(context.getBuildingHousing("engineering"), 2, "an engineering school houses 2");
  eq(context.getBuildingHousing("schola"), 1, "a schola houses 1");
  eq(context.getBuildingHousing("theater"), 0, "a theater houses nobody");
  eq(context.getBuildingHappiness("theater"), 10, "a theater adds 10 happiness");

  run("openPopulationSheet(" + JSON.stringify(system.id) + ", 'housing')");
  eq(run("state.ui.sheet.subtab"), "housing", "the population box subtab opens");
  includes(els.sheetBody.innerHTML, 'data-housing-slot="3"', "the empty block opens the picker");
  run("openHousingBuildSheet(" + JSON.stringify(system.id) + ", 3)");
  eq(run("state.ui.sheet.kind"), "housing-build", "the block picker opens");
  const sheet = els.sheetBody.innerHTML;
  includes(sheet, 'data-build-housing="housing"', "housing is offered");
  includes(sheet, 'data-build-housing="academia"', "academia is offered");
  includes(sheet, 'data-build-housing="engineering"', "an engineering school is offered");
  includes(sheet, 'data-build-housing="schola"', "a schola is offered");
  includes(sheet, 'data-build-housing="theater"', "a theater is offered");
  includes(sheet, "+5.5 housing", "housing reports its region-adjusted capacity");
  includes(sheet, "grows scientists", "academia reports its specialization");
  includes(sheet, "+10 happiness", "the theater reports its happiness");
  includes(sheet, "data-housing-back", "the picker can return to the population menu");
  balanced(sheet, "div", "the picker keeps divs balanced");
  balanced(sheet, "button", "the picker keeps buttons balanced");

  const mineralsBefore = context.getSectorStock(system.sectorId, "minerals");
  eq(context.buildPopulationBuilding(system.id, 3, "academia"), true, "the academia order succeeds");
  eq(context.getSectorStock(system.sectorId, "minerals"), mineralsBefore - 8, "the block costs 8 minerals");
  eq(system.populationBlocks[3].type, "academia", "the block stores the chosen building");
  eq(system.populationBlocks[3].underConstruction, true, "the block starts under construction");
  eq(run("state.ui.sheet.kind"), "population", "the population menu reopens after the order");
  eq(run("state.ui.sheet.subtab"), "housing", "the population box subtab reopens after the order");
  includes(els.sheetBody.innerHTML, "UNDER CONSTRUCTION", "the new block is shown as a site");
  eq(context.isPopulationBlockBuildable(system, 3), false, "an occupied block cannot be built twice");
  eq(context.buildPopulationBuilding(system.id, 3, "theater"), false, "a second order on the block is refused");

  run("finishBuildings(state.systems.find(function (s) { return s.home; }))");
  eq(context.getColonyHousingCapacity(system), 17.6, "three housing blocks plus academia house 16, plus the plain region's 10%");
  const report = context.getColonyEconomy(system);
  const academia = report.populationBlocks.find(function (entry) { return entry.index === 3; });
  eq(academia.specialization, "scientist", "academia rolls scientists");
  ok(academia.share > 0 && academia.share < 0.1, "academia contributes a small housing share");

  /* A short ledger refuses the order and leaves the block empty. */
  reset();
  const home = run("state.systems.find(function (s) { return s.home; })");
  run("setStock(0, 0)");
  eq(context.buildPopulationBuilding(home.id, 3, "theater"), false, "an unaffordable block is refused");
  eq(home.populationBlocks[3], null, "the refused order leaves the block empty");
}

/* ---------- chance growth and sampling ---------- */

function testGrowthRolls() {
  const system = reset();
  system.population = 5;
  system.specializations = { worker: 5, scientist: 0, engineer: 0, bureaucrat: 0 };
  system.populationBlocks = [
    { type: "housing", underConstruction: false, bag: context.createPopulationBag() },
    null, null, null
  ];
  run("setStock(100, 100)");
  const report = context.getColonyEconomy(system);
  eq(context.formatGrowthAmount(report.growthAmount), "0.25", "five people expect 0.25 growth");
  system.economyReport = report;

  /* rng() = 0 draws unit 0, which is a success for a 25% chance. */
  run("state.growthRng = function () { return 0; };");
  const growth = context.applyColonyGrowth(system);
  eq(growth.added, 1, "a successful roll adds exactly one person");
  eq(system.population, 6, "the block's success adds one person");
  eq(system.specializations.worker, 6, "a housing block grows a generic worker");
  eq(system.populationBlocks[0].bag.length, 100, "a successful roll refills the block's bag");
  eq(growth.rolls[0].sample.success, true, "the roll reports its success");

  /* rng() = 0.999 draws the highest remaining unit, a failure for 25%. */
  system.population = 5;
  system.specializations = { worker: 5, scientist: 0, engineer: 0, bureaucrat: 0 };
  system.populationBlocks[0].bag = context.createPopulationBag();
  system.economyReport = context.getColonyEconomy(system);
  run("state.growthRng = function () { return 0.999; };");
  const failed = context.applyColonyGrowth(system);
  eq(failed.added, 0, "a failed roll adds nobody");
  eq(system.population, 5, "the failed roll leaves the population alone");
  eq(system.populationBlocks[0].bag.length, 99, "the drawn unit is removed from the bag");

  /* An exhausted bag refills itself instead of getting stuck. */
  system.populationBlocks[0].bag = [99];
  system.economyReport = context.getColonyEconomy(system);
  const emptied = context.applyColonyGrowth(system);
  eq(emptied.added, 0, "the last unit can still fail");
  eq(system.populationBlocks[0].bag.length, 100, "an emptied bag is refilled");

  /* Academia adds a scientist, not a worker. */
  const scholarly = reset();
  scholarly.population = 5;
  scholarly.specializations = { worker: 5, scientist: 0, engineer: 0, bureaucrat: 0 };
  scholarly.populationBlocks = [
    { type: "academia", underConstruction: false, bag: context.createPopulationBag() },
    null, null, null
  ];
  run("setStock(100, 100)");
  const academicReport = context.getColonyEconomy(scholarly);
  eq(academicReport.populationBlocks[0].specialization, "scientist", "academia's block grows scientists");
  scholarly.economyReport = academicReport;
  run("state.growthRng = function () { return 0; };");
  context.applyColonyGrowth(scholarly);
  eq(scholarly.specializations.scientist, 1, "the academia success adds a scientist");
  eq(scholarly.specializations.worker, 5, "the worker pool is untouched");

  /* The user's housing-share example: 5 + 1 + 1 + 2 + 1 = 10 houses. */
  const mixed = reset();
  mixed.population = 6;
  mixed.specializations = { worker: 6, scientist: 0, engineer: 0, bureaucrat: 0 };
  mixed.populationBlocks = [
    { type: "housing", underConstruction: false, bag: context.createPopulationBag() },
    { type: "academia", underConstruction: false, bag: context.createPopulationBag() },
    { type: "academia", underConstruction: false, bag: context.createPopulationBag() },
    { type: "engineering", underConstruction: false, bag: context.createPopulationBag() },
    { type: "schola", underConstruction: false, bag: context.createPopulationBag() }
  ];
  run("setStock(100, 100)");
  const mixedReport = context.getColonyEconomy(mixed);
  eq(context.formatGrowthAmount(mixedReport.growthAmount), "0.3", "six happy people expect 0.30");
  const byType = {};
  mixedReport.populationBlocks.forEach(function (entry) { byType[entry.type] = (byType[entry.type] || 0) + entry.expected; });
  near(byType.housing, 0.15, 1e-9, "the housing block carries 50% of growth");
  near(byType.academia, 0.06, 1e-9, "both academia blocks carry 20% between them");
  near(byType.engineering, 0.06, 1e-9, "the engineering school carries 20%");
  near(byType.schola, 0.03, 1e-9, "the schola carries 10%");
  const bags = mixed.populationBlocks.map(function (block) { return block.bag; });
  eq(new Set(bags).size, 5, "every population block owns its own sampling bag");
  const mixedCard = context.populationCardHTML(mixed, context.getPlanetBreakdown(mixed));
  includes(mixedCard, "30% / TURN", "the compact card shows the total expected growth");
  excludes(mixedCard, "Housing Block 15%", "the block breakdown lives in the population box subtab");
  const mixedSheet = context.populationSheetHTML(mixed, "housing");
  includes(mixedSheet, "Academia ×2", "the housing subtab groups the two Academia blocks");
  includes(mixedSheet, "3% per block", "the housing subtab explains the per-block split");
  includes(mixedSheet, "2 bags", "the housing subtab states that each Academia owns a bag");
}

function testSpecializationPools() {
  const system = reset();
  system.population = 5;
  system.specializations = { worker: 2, scientist: 2, engineer: 1, bureaucrat: 0 };
  eq(context.getColonySpecialistCount(system, "scientist"), 2, "specialist counts are readable");
  context.addColonyPopulation(system, "bureaucrat", 2);
  eq(system.population, 7, "adding specialists raises the head count");
  eq(system.specializations.bureaucrat, 2, "the new specialists land in their pool");
  const removed = context.removeColonyPopulation(system, 2);
  eq(removed, 2, "removal reports the people lost");
  eq(system.population, 5, "removal lowers the head count");
  eq(system.specializations.worker, 0, "generic workers are shed first");
  eq(system.specializations.scientist, 2, "scientists survive a two-person loss");
  system.specializations = { worker: 99, scientist: 99, engineer: 99, bureaucrat: 99 };
  const normalized = context.getColonySpecializations(system);
  const total = normalized.worker + normalized.scientist + normalized.engineer + normalized.bureaucrat;
  eq(total, 5, "an overfull specialization mix is trimmed to the head count");
}

/* ---------- workforce and specialization bonuses ---------- */

function testWorkerStrategyControls() {
  const system = reset();
  system.population = 3;
  system.specializations = { worker: 3, scientist: 0, engineer: 0, bureaucrat: 0 };
  eq(system.workerStrategy, "roundRobin", "the colony starts on round robin");
  let plan = context.getWorkforcePlan(system);
  eq(plan.entries[0].workersAssigned, 2, "round robin splits the opening 3 workers 2/1");
  eq(plan.entries[1].workersAssigned, 1, "the second starter gets the remaining worker");

  let html = context.populationSheetHTML(system, "workforce");
  includes(html, 'class="strategy-btn active" data-worker-strategy="roundRobin"',
    "the round-robin button is active");
  includes(html, "share workers across every eligible facility", "the active strategy is explained");

  eq(context.setWorkerStrategy(system.id, "greedy"), true, "the greedy switch succeeds");
  eq(system.workerStrategy, "greedy", "the colony stores the new strategy");
  plan = context.getWorkforcePlan(system);
  eq(plan.entries[0].workersAssigned, 3, "greedy hands all 3 workers to the first facility");
  eq(plan.entries[1].workersAssigned, 0, "greedy leaves the second facility idle");
  html = context.populationSheetHTML(system, "workforce");
  includes(html, 'class="strategy-btn active" data-worker-strategy="greedy"',
    "the greedy button is active after the switch");
  includes(html, "fill the earliest facility slots first", "the greedy strategy is explained");

  eq(context.setWorkerStrategy(system.id, "bogus"), false, "an unknown strategy is refused");
  eq(system.workerStrategy, "greedy", "the refused switch leaves the strategy alone");

  /* Explicit orders stay pinned when the strategy changes; reset applies it. */
  eq(context.setWorkerStrategy(system.id, "roundRobin"), true, "round robin can be selected again");
  eq(context.adjustFacilityWorkers(system.id, 0, -1), true, "the crew stepper pins the current split");
  eq(context.hasWorkerOrders(system), true, "the split is now an explicit order");
  eq(context.getWorkforcePlan(system).entries[0].workersAssigned, 1, "the pinned Power Plant drops to 1");
  eq(context.getWorkforcePlan(system).entries[1].workersAssigned, 1, "the Mine keeps its 1 worker");
  eq(context.setWorkerStrategy(system.id, "greedy"), true, "greedy can be selected with pinned crews");
  plan = context.getWorkforcePlan(system);
  eq(plan.entries[0].workersAssigned, 1, "pinned orders override the new strategy");
  eq(plan.entries[1].workersAssigned, 1, "the other pinned crew also stays put");
  includes(context.populationSheetHTML(system, "workforce"), "CREW POSTS ARE PINNED",
    "the sheet explains that reset is needed");
  eq(context.resetFacilityWorkers(system.id), true, "the reset action succeeds");
  plan = context.getWorkforcePlan(system);
  eq(plan.entries[0].workersAssigned, 3, "the reset applies greedy");
  eq(plan.entries[1].workersAssigned, 0, "the second facility is idle again");
}

function testSpecialistBonuses() {
  /* One scientist in a lab: 2 research × 1.20 = 2.4. */
  let system = reset();
  system.population = 4;
  system.specializations = { worker: 3, scientist: 1, engineer: 0, bureaucrat: 0 };
  system.slots[0] = { type: "lab", level: 1, underConstruction: false };
  let plan = context.getWorkforcePlan(system);
  let lab = plan.entries.find(function (entry) { return entry.type === "lab"; });
  eq(lab.specialistsAssigned, 1, "the scientist takes the lab post");
  eq(lab.specialistMultiplier, 1.2, "the lab gains +20%");
  near(context.getColonyProduction(system, plan).resources.research, 2.4, 1e-9,
    "the lab produces 2.4 research");
  plan = context.getWorkforcePlan(system);
  const labTile = context.slotTileHTML(system, 0, plan);
  includes(labTile, "1 SCIENTIST · +20% OUTPUT", "the slot tile shows the scientist bonus");
  includes(labTile, "2.4", "the slot tile shows the specialist-scaled output");

  /* Engineers in a four-worker mine: 8 × 1.2 = 9.6. */
  system = reset();
  system.population = 8;
  system.specializations = { worker: 4, scientist: 0, engineer: 4, bureaucrat: 0 };
  system.slots[0] = { type: "mine", level: 1, underConstruction: false };
  system.slots[1] = { type: "power", level: 1, underConstruction: false };
  plan = context.getWorkforcePlan(system);
  const mine = plan.entries[0];
  eq(mine.specialistsAssigned, 4, "all four engineers can crew the mine");
  eq(mine.specialistMultiplier, 1.4, "four engineers give +40%");
  near(context.getColonyProduction(system, plan).resources.minerals, 4 + 8 * 1.4, 1e-9,
    "the mine's output includes its engineers");

  /* A specialist with no matching post fills another crew at base output. */
  system = reset();
  system.population = 2;
  system.specializations = { worker: 0, scientist: 1, engineer: 1, bureaucrat: 0 };
  system.slots = [{ type: "lab", level: 1, underConstruction: false }, null, null, null];
  plan = context.getWorkforcePlan(system);
  lab = plan.entries[0];
  eq(lab.specialistsAssigned, 1, "the scientist takes the only lab post");
  eq(plan.idleSpecializations.engineer, 1, "the engineer has no matching building and stays idle");
  eq(lab.specialistMultiplier, 1.2, "the scientist still powers the lab");
}

/* ---------- crew controls ---------- */

function testCrewControls() {
  const system = reset();
  system.slots[0] = { type: "mine", level: 1, underConstruction: false };
  system.slots[1] = { type: "power", level: 1, underConstruction: false };
  let plan = context.getWorkforcePlan(system);
  let tile = context.slotTileHTML(system, 0, plan);
  includes(tile, 'data-facility-workers="0:-1"', "the mine has a crew down button");
  includes(tile, 'data-facility-workers="0:1"', "the mine has a crew up button");
  includes(tile, "4/4", "the mine reports its full crew");
  includes(tile, "ONLINE", "the staffed mine is online");
  includes(tile, "8 ⛏", "the mine reports its level 1 output");

  system.specializations = { worker: 11, scientist: 0, engineer: 1, bureaucrat: 0 };
  plan = context.getWorkforcePlan(system);
  const mineEntry = plan.entries.find(function (entry) { return entry.type === "mine"; });
  eq(mineEntry.specialistsAssigned, 1, "the engineer is assigned to the mine");
  tile = context.slotTileHTML(system, 0, plan);
  includes(tile, "1 ENGINEER · +10% OUTPUT", "the tile reports the engineer bonus");
  includes(context.buildingScaledYieldText("mine", 1, 1, 1.1), "8.8", "the scaled yield includes the bonus");

  eq(context.adjustFacilityWorkers(system.id, 0, -1), true, "the crew action takes a worker");
  plan = context.getWorkforcePlan(system);
  eq(plan.entries[0].workersAssigned, 3, "the mine is pinned at three workers");
  tile = context.slotTileHTML(system, 0, plan);
  includes(tile, "3/4", "the slot reports the pinned crew");
  includes(tile, "UNDERSTAFFED", "the slot flags the partial crew");

  run("openPopulationSheet(" + JSON.stringify(system.id) + ", 'workforce')");
  includes(context.populationSheetHTML(system, "workforce"), 'data-worker-auto="' + system.id + '"',
    "pinned crews grow a reset button");
  eq(context.resetFacilityWorkers(system.id), true, "the reset action succeeds");
  eq(Object.keys(system.workerOrders).length, 0, "the reset clears explicit orders");
  eq(context.getWorkforcePlan(system).entries[0].workersAssigned, 4,
    "automatic round robin refills the mine");

  system.slots[0] = { type: "mine", level: 2, underConstruction: false };
  plan = context.getWorkforcePlan(system);
  tile = context.slotTileHTML(system, 0, plan);
  includes(tile, "BLOCKED · NEEDS 15 POPULATION", "a level 2 facility is blocked below 15 population");
  includes(tile, 'data-facility-workers="0:-1" disabled', "a blocked facility disables its crew controls");

  system.slots[1] = { type: "power", level: 1, underConstruction: true };
  plan = context.getWorkforcePlan(system);
  tile = context.slotTileHTML(system, 1, plan);
  includes(tile, "UNDER CONSTRUCTION", "a building site is marked");
  includes(tile, "needs 4 workers", "the site reports its future crew");
  includes(tile, "3 population", "the site reports its future population gate");
}

/* ---------- production buildings and specialist posts ---------- */

function testProductionSheets() {
  const system = reset();
  const planet = context.getPlanetBreakdown(system);
  const card = context.productionBuildingsCardHTML(system, planet);
  includes(card, 'data-production-menu="' + system.id + '"', "the production card opens the building list");
  includes(card, "PRODUCTION BUILDINGS", "the card is labelled");
  includes(card, "OPEN BUILDINGS", "the card has a short call to action");
  includes(card, "🏭", "the card carries the industry glyph");
  includes(card, "⚡", "the card summarises net energy");
  includes(card, "⛏", "the card summarises minerals");
  excludes(card, "Production buildings occupy", "the long explanation stays behind the info button");
  balanced(card, "span", "the production card markup is balanced");
  balanced(card, "button", "the production card buttons are balanced");

  const sheet = context.productionBuildingsSheetHTML(system);
  includes(sheet, "production-slot-grid", "the sheet lists every slot in a grid");
  includes(sheet, 'data-building-detail="0"', "a completed building opens its detail");
  includes(sheet, 'data-build-slot="2"', "an empty slot opens the build picker");
  includes(sheet, "data-buildings-close", "the list can return to the planet");
  includes(sheet, "ONLINE", "the list reports online buildings");
  includes(sheet, "Empty slot", "the list reports empty slots");
  balanced(sheet, "div", "the building list keeps divs balanced");
  balanced(sheet, "button", "the building list keeps buttons balanced");

  run("openProductionBuildingsSheet(" + JSON.stringify(system.id) + ")");
  eq(run("state.ui.sheet.kind"), "buildings", "the production list opens");
  includes(els.sheetBody.innerHTML, 'data-building-detail="0"', "the open list carries the building button");

  run("openProductionBuildingSheet(" + JSON.stringify(system.id) + ", 0)");
  eq(run("state.ui.sheet.kind"), "building", "a completed building opens its own sheet");
  const detail = els.sheetBody.innerHTML;
  includes(detail, "OUTPUT", "the building sheet reports output");
  includes(detail, "CREW", "the building sheet reports the crew");
  includes(detail, "AUTO SUBSTITUTION", "the building sheet carries the auto-substitution control");
  includes(detail, 'data-building-specialist="0:engineer:1"', "engineers can be placed on the power plant");
  includes(detail, 'data-building-auto="0:', "the auto flag is wired for this building");
  includes(detail, 'data-facility-workers="0:-1"', "the post stepper is on the building sheet");
  includes(detail, "data-buildings-back", "the building sheet can return to the list");
  balanced(detail, "div", "the building detail keeps divs balanced");
  balanced(detail, "button", "the building detail keeps buttons balanced");

  run("openProductionBuildingsSheet(" + JSON.stringify(system.id) + ")");
  run("openProductionBuildingSheet(" + JSON.stringify(system.id) + ", 2)");
  eq(run("state.ui.sheet.kind"), "buildings", "an empty slot does not open a building sheet");

  /* A live siege marks the last completed slot as the next attrition burn,
     in the production list and in the building detail sheet. */
  run("(function () {" +
    "  const target = getSystem(" + JSON.stringify(system.id) + ");" +
    "  const sector = getSector(target.sectorId);" +
    "  state.empires = [{ id: 'pop-raider', name: 'Pop Raider', color: '#ff7a7a', ring: 1, relations: {} }];" +
    "  sector.rivalFleets[hexKey(target.row, target.col)] = " +
    "    [createShip('corvette', { id: 'pop-raider-1', owner: 'pop-raider' })];" +
    "  target.siege = { by: 'pop-raider', sinceTurn: state.turn, progress: 2, lastTickTurn: state.turn };" +
    "})()");
  const doomed = run("getSiegeDoomedBuilding(getSystem(" + JSON.stringify(system.id) + "))");
  eq(doomed.name, "Mine", "the siege helper names the next building to burn");
  const doomedSheet = context.productionBuildingsSheetHTML(system);
  includes(doomedSheet, "doomed", "the sheet rings the doomed building");
  includes(doomedSheet, "BURNS NEXT", "the doomed slot says what the ring means");
  const doomedDetail = context.buildingDetailSheetHTML(system, 1);
  includes(doomedDetail, "building-doom", "the detail sheet carries the burn warning");
  includes(doomedDetail, "BURNS NEXT", "the detail warning states the outcome");
  balanced(doomedSheet, "div", "the doomed building list keeps divs balanced");
  run("(function () {" +
    "  const target = getSystem(" + JSON.stringify(system.id) + ");" +
    "  const sector = getSector(target.sectorId);" +
    "  delete target.siege;" +
    "  delete sector.rivalFleets[hexKey(target.row, target.col)];" +
    "  state.empires = [];" +
    "})()");
}

function testSpecialistAssignment() {
  const system = reset();
  system.population = 4;
  system.specializations = { worker: 4, scientist: 0, engineer: 0, bureaucrat: 0 };
  system.slots = [{ type: "mine", level: 1, underConstruction: false }, null, null, null];
  system.facilityCrews = {};
  system.workerOrders = {};

  eq(context.getFacilityAutoSubstitute(system, 0), true, "auto substitution starts on");
  eq(context.setFacilityAutoSubstitution(system.id, 0, false), true, "auto substitution can be turned off");
  eq(context.getFacilityAutoSubstitute(system, 0), false, "the building stores the off flag");

  system.population = 5;
  system.specializations = { worker: 4, scientist: 0, engineer: 1, bureaucrat: 0 };
  let plan = context.getWorkforcePlan(system);
  eq(plan.idleSpecializations.engineer, 1, "the engineer is idle with auto substitution off");
  eq(plan.entries[0].specialistCounts.worker, 4, "the mine keeps four common workers");
  eq(context.getFacilitySpecialistChangeReason(system, 0, "engineer", 1), null,
    "the engineer can replace a common worker");
  eq(context.assignFacilitySpecialist(system.id, 0, "engineer"), true, "the specialist order succeeds");
  plan = context.getWorkforcePlan(system);
  eq(plan.entries[0].specialistCounts.engineer, 1, "the engineer is on the mine");
  eq(plan.entries[0].specialistCounts.worker, 3, "one common worker made room");
  eq(plan.entries[0].specialistsAssigned, 1, "the matching specialist counts toward the bonus");
  eq(plan.entries[0].specialistMultiplier, 1.1, "one engineer is +10% output");
  eq(plan.idleSpecializations.engineer, 0, "the engineer is no longer idle");
  includes(run("toastMessages[toastMessages.length - 1]"), "one common worker moved to the pool",
    "the action explains the swap");
  includes(context.getFacilitySpecialistChangeReason(system, 0, "engineer", 1),
    "No idle engineers", "placing a second engineer is refused without another idle specialist");

  eq(context.removeFacilitySpecialist(system.id, 0, "engineer"), true, "the specialist can be removed");
  plan = context.getWorkforcePlan(system);
  eq(plan.entries[0].specialistCounts.engineer, 0, "the specialist is back in the pool");
  eq(plan.entries[0].specialistCounts.worker, 4, "a common worker refills the post");
  eq(plan.entries[0].specialistMultiplier, 1, "the bonus is gone with the specialist");

  eq(context.setFacilityAutoSubstitution(system.id, 0, true), true, "auto substitution can be turned back on");
  plan = context.getWorkforcePlan(system);
  eq(plan.entries[0].specialistCounts.engineer, 1, "auto substitution puts the idle engineer back to work");
  eq(plan.entries[0].specialistMultiplier, 1.1, "auto substitution restores the engineer bonus");
  eq(context.removeFacilitySpecialist(system.id, 0, "engineer"), false,
    "a matching specialist cannot be removed while auto substitution is on");
  includes(run("toastMessages[toastMessages.length - 1]"), "Auto substitution is on",
    "the refusal explains the flag");

  eq(context.setFacilityAutoSubstitution(system.id, 0, false), true, "the flag can be turned off again");
  plan = context.getWorkforcePlan(system);
  eq(plan.entries[0].specialistCounts.engineer, 1, "turning the flag off freezes the current specialist");
  eq(context.removeFacilitySpecialist(system.id, 0, "engineer"), true, "the frozen specialist can now be removed");

  eq(context.setFacilityAutoSubstitution(system.id, 0, true), true, "auto substitution is on for the reset test");
  eq(context.resetFacilityCrew(system.id, 0), true, "a building can return to automatic crews");
  eq(Object.keys(system.facilityCrews).length, 0, "the reset clears the explicit crew mix");
  eq(Object.keys(system.workerOrders).length, 0, "the reset clears the pinned posts");
  plan = context.getWorkforcePlan(system);
  eq(plan.entries[0].autoSubstitute, true, "automatic substitution is the default again");
  eq(plan.entries[0].specialistCounts.engineer, 1, "the idle engineer is assigned automatically");
}

/* ---------- build sheet ---------- */

function testBuildSheet() {
  const system = reset();
  let html = context.buildSheetHTML(system, 0);
  includes(html, "needs 4 workers · colony 3+", "the level 1 facility crew and gate are shown");
  includes(html, "builds at LVL 1 (Primitive)", "the build sheet names the level");
  includes(html, "+8 ⛏", "the mine's level 1 output is shown");
  includes(html, "+8 ⚡", "the power plant's level 1 output is shown");
  includes(html, "CONSTRUCTION", "the build sheet has a compact construction header");
  includes(html, "👥 12", "the build sheet reads the colony population");
  includes(html, "👤 4", "the build sheet reads the free workforce");
  includes(html, "info-btn", "the construction rules live behind an info button");
  balanced(html, "div", "the build sheet keeps divs balanced");
  balanced(html, "button", "the build sheet keeps buttons balanced");

  /* One tech unlocks level 2, but the 12-person fixture cannot crew its
     15-person gate, so the picker keeps the order at level 1 and names the cap. */
  run("state.tech.done.push('mineTech1');");
  html = context.buildSheetHTML(system, 0);
  includes(html, "needs 4 workers · colony 3+", "a capped build keeps the level 1 crew and gate");
  includes(html, "builds at LVL 1 (Primitive)", "the build sheet caps the level to the colony's population");
  includes(html, "colony cap LVL 1 of 2", "the build sheet names the researched cap");
  includes(html, "+8 ⛏", "the capped build shows the level 1 output");

  /* Grow past the gate: the same picker now offers the unlocked level. */
  system.population = 20;
  system.specializations = { worker: 20, scientist: 0, engineer: 0, bureaucrat: 0 };
  html = context.buildSheetHTML(system, 0);
  includes(html, "needs 6 workers · colony 15+", "the level 2 facility crew and gate are shown");
  includes(html, "builds at LVL 2 (Industrial)", "the build sheet names the supported unlocked level");
  includes(html, "+16 ⛏", "the mine's level 2 output is shown");

  includes(context.buildingYieldText("mine", 1), "4 workers", "the yield text names the crew");
  includes(context.buildingYieldText("mine", 1), "+10% per engineer", "the yield text names the specialist bonus");
  includes(context.buildingYieldText("mine", 1), "needs 3 pop", "the yield text names the population gate");
  includes(context.buildingYieldText("mine", 1), "+8 ⛏", "the yield text names the output");
  includes(context.buildingYieldText("lab", 1), "1 worker", "support buildings keep their crew text");
  includes(context.buildingYieldText("lab", 1), "+20% per scientist", "support buildings name their specialist");
  excludes(context.buildingYieldText("lab", 1), "needs 0 pop", "support buildings have no population line");
}

/* ---------- resource and details sheets ---------- */

function testResourceAndDetailsSheets() {
  const system = reset();
  const energySheet = context.resourceSheetHTML("energy");
  includes(energySheet, "Population energy maintenance", "the energy sheet lists the population draw");
  includes(energySheet, "Population maintenance is paid first", "the energy sheet explains the order");
  const mineralSheet = context.resourceSheetHTML("minerals");
  excludes(mineralSheet, "Population housing investment", "the mineral sheet no longer lists housing investment");
  includes(mineralSheet, "housing is built in the population menu", "the mineral sheet explains the new housing rule");
  includes(mineralSheet, "costs minerals only when a block is ordered", "the mineral sheet explains the new building rule");

  const details = context.planetDetailsHTML(system);
  includes(details, "Happiness", "the details sheet lists happiness");
  includes(details, "Energy supplied", "the details sheet lists energy supply");
  includes(details, "Housing", "the details sheet lists housing");
  includes(details, "WORKERS", "the details sheet lists the generic pool");
  includes(details, "SCIENTISTS", "the details sheet lists scientists");
  includes(details, "Blocked by population", "the details sheet lists the population gate");
  includes(details, "Population energy maintenance", "the details sheet itemises the energy draw");
  excludes(details, "Population housing investment", "the details sheet no longer bills housing");
  excludes(details, "Population sustenance", "the details sheet no longer uses the old sustenance label");
  includes(details, "Net local energy", "the details sheet carries the net local energy line");
  includes(details, "Net local minerals", "the details sheet carries the net local mineral line");
  balanced(details, "div", "the details sheet keeps divs balanced");
  balanced(details, "span", "the details sheet keeps spans balanced");
}

/* ---------- removed model ---------- */

function testRemovedModel() {
  eq(typeof context.getPopulationPolicy, "undefined", "the old housing policy helper is gone");
  eq(typeof context.getMaxHousingUpkeep, "undefined", "the old housing cap helper is gone");
  eq(typeof context.getSustenanceState, "undefined", "the old sustenance helper is gone");
  eq(typeof context.getHousingCapacity, "undefined", "the old housing formula helper is gone");
  eq(typeof context.getRequiredHousingMinerals, "undefined", "the old housing inverse helper is gone");
  eq(run("typeof CONFIG.population"), "undefined", "the old population config block is gone");
  eq(run("typeof CONFIG.economy.population.housingExponent"), "undefined", "the housing exponent is gone");
  eq(run("typeof CONFIG.economy.maintenance.defaultMineralsPercent"), "undefined", "the mineral maintenance default is gone");
  eq(run("typeof CONFIG.economy"), "object", "the colony economy config block exists");
  eq(run("CONFIG.economy.facilities.levels.length"), 4, "four shared facility levels are configured");
  eq(run("CONFIG.economy.facilities.levels[3].output"), 64, "level 4 output is 64");
  eq(run("SPECIALIZATION_ORDER.length"), 4, "four population specializations exist");
  eq(run("POPULATION_BUILDING_ORDER.length"), 6, "six population buildings exist");
  eq(run("CONFIG.economy.population.samplingBagSize"), 100, "the growth bag holds 100 units");
  eq(run("CONFIG.economy.training.effortPerPromotion"), 10, "ten training points retrain one worker");
  eq(run("BUILDINGS.training.trainingEffort"), 1, "a Training Center supplies one effort per turn");
}

function main() {
  testPopulationCard();
  testGrowthChanceCopy();
  testPopulationSheet();
  testPopulationSheetActions();
  testPopulationBuildings();
  testGrowthRolls();
  testSpecializationPools();
  testWorkerStrategyControls();
  testSpecialistBonuses();
  testCrewControls();
  testProductionSheets();
  testSpecialistAssignment();
  testBuildSheet();
  testResourceAndDetailsSheets();
  testRemovedModel();
  console.log("population harness: " + checks + " checks passed");
}

main();
