#!/usr/bin/env node
/* ============================================================
   POPULATION REGION HARNESS — 2 x 2 regions, terrain and unlock prices
   The app has no build step, so this harness loads the classic browser scripts
   in a Node VM with tiny UI stubs. Run it with:

       node tests/population-region-harness.js

   It covers the four-block home region, terrain multipliers, the exponential
   mineral price, adjacency and ledger gates on unlocking, the region viewer
   markup, and the v5 save round trip of an opened region.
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
    function breakdownRow(label, amount, options) {
      const opts = options || {};
      const sub = opts.sub ? '<span class="breakdown-sub">' + opts.sub + "</span>" : "";
      return '<div class="breakdown-row">' +
        '<span class="breakdown-label">' + label + sub + "</span>" +
        '<span class="breakdown-amount ' + (opts.amountClass || "") + '">' + amount + "</span>" +
      "</div>";
    }
    function signedBreakdownRow(label, amount, sub) {
      return breakdownRow(label, formatSigned(amount), { sub: sub || "" });
    }
    function renderEffectPills() { return ""; }

    function freshColony() {
      state = createInitialState(null);
      state.phase = "actions";
      state.ethic = null;
      toastMessages.length = 0;
      const home = state.systems.find(function (system) { return system.home; });
      state.ui.activeSector = home.sectorId;
      state.ui.sheet = null;
      setSectorStock(home.sectorId, "energy", 1000);
      setSectorStock(home.sectorId, "minerals", 1000);
      return home;
    }
  `, context, { filename: "population-region-harness-helpers" });
  return context;
}

const context = createContext();
function run(code) {
  return vm.runInContext(code, context);
}
function reset() {
  return run("freshColony()");
}

/* ---------- the home region ---------- */

function testHomeRegion() {
  const home = reset();
  eq(context.getPopulationRegions(home).length, 1, "a colony starts with one open region");
  const region = context.getPopulationRegions(home)[0];
  eq(region.x, 0, "the home region is at x = 0");
  eq(region.y, 0, "the home region is at y = 0");
  eq(region.type, "plain", "the home region is plain");
  eq(region.unlocked, true, "the home region is unlocked");
  eq(home.populationBlocks.length, 4, "the first region has four blocks");
  eq(home.populationBlocks[0].type, "housing", "the starting Housing Block is in the first block");
  near(context.getColonyHousingCapacity(home), 5.5, 1e-9,
    "a plain region gives the opening Housing Block +10% housing");
  eq(context.getPopulationBlockRegion(home, 3).x, 0, "block 3 belongs to the home region");
  eq(context.getPopulationBlockRegionSlot(home, 3), 3, "block 3 is the fourth local slot");
  eq(context.getPopulationBlockRegionSlot(home, 4), 0, "block 4 starts the next region");
}

/* ---------- terrain ---------- */

function testTerrainBonuses() {
  const plain = { type: "plain" };
  const mountains = { type: "mountains" };
  const archipelago = { type: "archipelago" };
  near(context.getPopulationRegionHousingMultiplier(plain, "housing"), 1.1, 1e-9,
    "plain adds 10% housing to everything");
  near(context.getPopulationRegionHousingMultiplier(plain, "theater"), 1.1, 1e-9,
    "plain applies even to a zero-housing building");
  near(context.getPopulationRegionHousingMultiplier(mountains, "engineering"), 1.1, 1e-9,
    "mountains add 10% housing to an Engineering School");
  near(context.getPopulationRegionHousingMultiplier(mountains, "academia"), 1.1, 1e-9,
    "mountains add 10% housing to Academia");
  near(context.getPopulationRegionHousingMultiplier(mountains, "housing"), 1, 1e-9,
    "mountains leave a Housing Block alone");
  near(context.getPopulationRegionHappinessMultiplier(mountains, "theater"), 1, 1e-9,
    "mountains leave Theater happiness alone");
  near(context.getPopulationRegionHousingMultiplier(archipelago, "schola"), 1.1, 1e-9,
    "an archipelago adds 10% housing to a Schola Iuris");
  near(context.getPopulationRegionHappinessMultiplier(archipelago, "theater"), 1.1, 1e-9,
    "an archipelago adds 10% Theater happiness");
  near(context.getPopulationRegionHousingMultiplier(archipelago, "housing"), 1, 1e-9,
    "an archipelago leaves a Housing Block alone");
  includes(context.getPopulationRegionTypeEffectText("mountains"), "Engineering School",
    "the terrain line names the boosted building");
  includes(context.getPopulationRegionTypeEffectText("archipelago"), "Theater",
    "the archipelago line names its happiness target");

  const home = reset();
  const seen = {};
  for (let x = -4; x <= 4; x += 1) {
    for (let y = -4; y <= 4; y += 1) {
      if (x === 0 && y === 0) continue;
      seen[context.pickPopulationRegionType(home, x, y)] = true;
    }
  }
  ok(seen.plain && seen.mountains && seen.archipelago, "the seeded map contains every terrain");
  eq(context.pickPopulationRegionType(home, 0, 0), "plain", "the home region is always plain");
}

/* ---------- exponential price ---------- */

function testUnlockCost() {
  const home = reset();
  eq(context.getPopulationRegionUnlockCost(home, 1, 0).minerals, 10,
    "the first ring costs the base price");
  eq(context.getPopulationRegionUnlockCost(home, 2, 0).minerals, 16,
    "the second ring costs base × growth");
  eq(context.getPopulationRegionUnlockCost(home, 3, 0).minerals, 26,
    "the third ring rounds the exponential up");
  eq(context.getPopulationRegionUnlockCost(home, 4, 0).minerals, 41,
    "the fourth ring keeps growing");
  eq(context.getPopulationRegionUnlockCost(home, 1, 1).minerals, 10,
    "the price uses Chebyshev distance, so a diagonal is one ring");
  eq(context.getPopulationRegionUnlockCost(home, -2, 2).distance, 2,
    "negative coordinates use the same distance");
  const first = context.getPopulationRegionUnlockCost(home, 1, 0).minerals;
  const second = context.getPopulationRegionUnlockCost(home, 2, 0).minerals;
  const third = context.getPopulationRegionUnlockCost(home, 3, 0).minerals;
  ok(second > first && third > second, "the mineral price is strictly increasing");
  eq(run('DEBUG_FIELD_META["config:economy.populationRegions.unlockBaseMinerals"] !== undefined'), true,
    "the base price is exposed in the debug console");
  eq(run('DEBUG_FIELD_META["config:economy.populationRegions.unlockGrowth"] !== undefined'), true,
    "the growth factor is exposed in the debug console");
  eq(run('DEBUG_FIELD_META["config:economy.populationRegions.types"] !== undefined'), true,
    "the terrain table is exposed in the debug console");
}

/* ---------- adjacency, ledger and the unlock action ---------- */

function testUnlockRules() {
  const home = reset();
  includes(context.getPopulationRegionUnlockBlockReason(home, 2, 0), "next to",
    "a region across the map cannot be opened first");
  eq(context.unlockPopulationRegion(home.id, 2, 0), false, "a non-adjacent unlock is refused");
  eq(context.getPopulationRegions(home).length, 1, "the refusal leaves the map alone");

  eq(context.getPopulationRegionUnlockBlockReason(home, 1, 0), null,
    "an adjacent region with a full ledger can be opened");
  const before = context.getSectorStock(home.sectorId, "minerals");
  eq(context.unlockPopulationRegion(home.id, 1, 0), true, "the adjacent region unlocks");
  eq(context.getPopulationRegions(home).length, 2, "the map gains one region");
  eq(home.populationBlocks.length, 8, "the new region appends four blocks");
  eq(context.getSectorStock(home.sectorId, "minerals"), before - 10,
    "the unlock is paid in minerals");
  eq(context.isPopulationRegionUnlocked(home, 1, 0), true, "the new region is open");
  eq(context.getPopulationRegionView(home).x, 1, "the viewer follows the new region");
  eq(context.unlockPopulationRegion(home.id, 1, 0), false, "the same region cannot be opened twice");

  run("setSectorStock(" + JSON.stringify(home.sectorId) + ", 'minerals', 0)");
  includes(context.getPopulationRegionUnlockBlockReason(home, 2, 0), "Need 16 more minerals",
    "the ledger gate names the shortfall");
  eq(context.unlockPopulationRegion(home.id, 2, 0), false, "a short ledger refuses the unlock");
  eq(context.getPopulationRegions(home).length, 2, "the refused order does not add a region");
  eq(context.getSectorStock(home.sectorId, "minerals"), 0, "the refused order spends nothing");
}

/* ---------- terrain affects real housing and happiness ---------- */

function testRegionBonusesInColony() {
  const home = reset();
  context.unlockPopulationRegion(home.id, 1, 0);
  const region = context.getPopulationRegions(home)[1];
  region.type = "mountains";
  home.populationBlocks[4] = { type: "engineering", underConstruction: false, bag: context.createPopulationBag() };
  near(context.getPopulationBlockHousing(home, 4), 2.2, 1e-9,
    "the Engineering School in a mountain region houses 10% more");
  near(context.getColonyHousingCapacity(home), 7.7, 1e-9,
    "the colony capacity includes the mountain bonus");
  region.type = "archipelago";
  home.populationBlocks[5] = { type: "theater", underConstruction: false, bag: context.createPopulationBag() };
  near(context.getPopulationBlockHappiness(home, 5), 11, 1e-9,
    "a Theater in an archipelago adds 10% happiness");
  near(context.getColonyHappinessBonus(home), 11, 1e-9,
    "the colony happiness bonus includes the terrain multiplier");
}

/* ---------- legacy grid migration ---------- */

function testLegacyShortGrid() {
  const home = reset();
  home.populationBlocks = [
    { type: "housing", underConstruction: false, bag: context.createPopulationBag() },
    null, null, null,
    { type: "academia", underConstruction: false, bag: context.createPopulationBag() },
    null
  ];
  home.populationRegions = null;
  const regions = context.getPopulationRegions(home);
  eq(regions.length, 2, "six legacy blocks migrate into two regions");
  eq(regions[0].type, "plain", "the migrated home region is plain");
  eq(regions[1].type, "plain", "a migrated extra region is plain too");
  eq(context.getPopulationBlockCount(home), 8, "the two regions offer eight block slots");
  eq(context.getPopulationBlockRegionSlot(home, 6), 2, "slot 6 is the third block of the second region");
  eq(context.isPopulationBlockBuildable(home, 6), true, "a trailing legacy slot is still buildable");
  eq(context.isPopulationBlockBuildable(home, 7), true, "the fourth legacy region slot is buildable too");
  eq(context.buildPopulationBuilding(home.id, 6, "housing"), true, "a trailing slot accepts a building");
  eq(home.populationBlocks.length, 7, "the grid grows only as far as the chosen slot");
  eq(home.populationBlocks[6].type, "housing", "the chosen slot stores its building");
}

/* ---------- viewer markup ---------- */

function testRegionViewerMarkup() {
  const home = reset();
  const report = context.getPlanetBreakdown(home).populationMaintenance;
  let panel = context.populationRegionPanelHTML(home, report);
  includes(panel, "data-region-viewport", "the panel carries the region viewport marker");
  includes(panel, "REGION 0,0", "the panel names the current region");
  includes(panel, "PLAIN", "the panel names the terrain");
  includes(panel, "TERRAIN", "the panel explains the terrain bonus");
  includes(panel, 'data-region-step="0:-1"', "the compass can move north");
  includes(panel, 'data-region-step="1:0"', "the compass can move east");
  includes(panel, 'data-region-step="0:1"', "the compass can move south");
  includes(panel, 'data-region-step="-1:0"', "the compass can move west");
  includes(panel, "USE THE COMPASS ARROWS", "the panel says the compass is the only way to move");
  excludes(panel, "DRAG", "the panel does not advertise drag navigation");
  excludes(panel, "SCROLL", "the panel does not advertise scroll navigation");
  excludes(panel, "ARROW KEYS", "the panel does not advertise keyboard navigation");
  balanced(panel, "div", "the unlocked region panel keeps divs balanced");

  /* Locked but adjacent: the unlock button is live. */
  context.setPopulationRegionView(home, 0, -1);
  panel = context.populationRegionPanelHTML(home, report);
  includes(panel, "LOCKED REGION", "a locked region shows its lock state");
  includes(panel, 'data-region-unlock="0:-1"', "a locked region offers an unlock button");
  excludes(panel, 'data-region-unlock="0:-1" disabled', "an affordable adjacent region can be unlocked");
  balanced(panel, "div", "the locked region panel keeps divs balanced");

  /* Locked and far: the button explains why it cannot be opened. */
  context.setPopulationRegionView(home, 2, 0);
  panel = context.populationRegionPanelHTML(home, report);
  includes(panel, 'data-region-unlock="2:0" disabled', "a far region cannot be unlocked");
  includes(panel, "next to", "the far region explains the adjacency rule");

  /* Locked and short: the ledger reason wins. */
  context.setPopulationRegionView(home, 0, -1);
  run("setSectorStock(" + JSON.stringify(home.sectorId) + ", 'minerals', 0)");
  panel = context.populationRegionPanelHTML(home, report);
  includes(panel, "Need 10 more minerals", "the locked region names the mineral shortfall");

  const sheet = context.populationSheetHTML(home, "housing");
  includes(sheet, "POPULATION REGIONS", "the housing subtab hosts the region viewer");
  includes(sheet, "REGION 0,-1", "the housing subtab opens on the last viewed region");
  const housingAt = sheet.indexOf("<h3>HOUSING");
  const growthAt = sheet.indexOf("<h3>GROWTH BY BLOCK");
  const regionsAt = sheet.indexOf("<h3>POPULATION REGIONS");
  ok(housingAt !== -1 && growthAt !== -1 && regionsAt !== -1, "the housing, growth and region sections all render");
  ok(housingAt < growthAt && growthAt < regionsAt,
    "growth by block sits under capacity and above the region viewer");

  const tile = context.populationBlockTileHTML(home, home.populationBlocks[0], 0, null);
  includes(tile, "+5.5 housing", "a home-region Housing Block shows its terrain-adjusted yield");
  const picker = context.housingBuildSheetHTML(home, 3);
  includes(picker, "REGION 0,0", "the build picker names the region");
  includes(picker, "PLAIN", "the build picker names the terrain");
  includes(picker, "+5.5 housing", "the picker previews the region-adjusted housing");
}

/* ---------- save round trip ---------- */

function testSaveRoundTrip() {
  const home = reset();
  context.unlockPopulationRegion(home.id, 1, 0);
  const type = context.getPopulationRegions(home)[1].type;
  const view = context.getPopulationRegionView(home);
  const snapshot = run("createSaveSnapshot(state)");
  context.__regionSnapshot = snapshot;
  const restored = run("globalThis.__regionRestored = restoreSaveSnapshot(__regionSnapshot)");
  const restoredHome = restored.systems.find(function (system) { return system.home; });
  eq(restoredHome.populationRegions.length, 2, "the opened region is saved");
  eq(restoredHome.populationRegions[1].type, type, "the terrain type is saved");
  eq(restoredHome.populationBlocks.length, 8, "the appended blocks are saved");
  eq(restored.ui.populationRegionView.x, view.x, "the viewer position is saved");
  eq(restored.ui.populationRegionView.systemId, restoredHome.id, "the viewer remembers the colony");
}

/* ---------- run ---------- */
testHomeRegion();
testTerrainBonuses();
testUnlockCost();
testUnlockRules();
testRegionBonusesInColony();
testLegacyShortGrid();
testRegionViewerMarkup();
testSaveRoundTrip();
console.log("population region harness: " + checks + " checks passed");
