#!/usr/bin/env node
/* ============================================================
   MINERAL HARNESS — strategic minerals, Mine deposits and the Furnace
   The app intentionally has no build step, so this harness loads the classic
   browser scripts in a Node VM with tiny UI stubs. Run it with:

       node tests/mineral-harness.js

   It covers the CONFIG catalogue, the deterministic planetary geology, the
   Mine level gate and efficiency maths, the furnace recipe ledger and its
   banked batches, the turn-pipeline step, save/load of the new fields and the
   sheets that expose the choices.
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
  "js/ui/dom.js",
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
    els: {
      planetScroll: { scrollTop: 0 },
      planetScreen: { classList: { add: function () {}, remove: function () {} } },
      sheet: { dataset: {} },
      sheetLayer: { classList: { add: function () {}, remove: function () {} }, setAttribute: function () {} },
      sheetKicker: { textContent: "" },
      sheetTitle: { textContent: "" },
      sheetBody: { innerHTML: "", scrollTop: 0, querySelector: function () { return null; } }
    },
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
  vm.runInContext(`
    /* A controlled home colony: 40 people, a level-2 Mine and a Furnace, and
       a geology the tests set by hand. */
    function resetMinerals(profile) {
      state = createInitialState(null);
      state.phase = "actions";
      state.ethic = null;
      state.empires = [];
      state.tech.active = null;
      state.tech.done = [];
      state.ui.activeSector = "sec-core";
      state.ui.sheet = null;
      state.turn = 1;
      state.galaxy.sectors.forEach(function (sector) {
        sector.fleets = {};
        sector.rivalFleets = {};
        sector.structures = {};
        sector.explored = {};
        sector.economy = { energy: 0, minerals: 0 };
        sector.carry = { energy: 0, minerals: 0 };
      });
      const home = state.systems.find(function (system) { return system.home; });
      state.systems = [home];
      home.population = 40;
      home.specializations = { worker: 40, scientist: 0, engineer: 0, bureaucrat: 0 };
      home.slots = createPlanetSlots(home);
      home.slots[0] = { type: "mine", level: 2, underConstruction: false };
      home.slots[1] = { type: "furnace", level: 1, underConstruction: false };
      home.unlockedBonusSlots = 0;
      home.workerOrders = {};
      home.facilityCrews = {};
      home.mineralProfile = profile || { iridium: 0.5, niobium: 0.25 };
      return home;
    }
  `, context, { filename: "mineral-harness-bootstrap.js" });
  return context;
}

const context = createContext();
function run(code) {
  return vm.runInContext(code, context);
}

/* ---------- 1. the catalogue ---------- */
eq(run("getMineralOrder('raw').join(',')"), "iridium,niobium,voidite,exonite",
  "the four raw minerals keep their rarity order");
eq(run("getMineralOrder('crafted').join(',')"), "lumite,voidium,xenite",
  "the three crafted minerals are catalogued");
eq(run("getMineralDef('lumite').kind"), "crafted", "Lumite is a crafted mineral");
eq(run("JSON.stringify(getMineralRecipe('lumite'))"), '{"iridium":2,"niobium":1}',
  "Lumite costs 2 Iridium and 1 Niobium");
eq(run("JSON.stringify(getMineralRecipe('voidium'))"), '{"niobium":1,"voidite":1}',
  "Voidium costs 1 Niobium and 1 Voidite");
eq(run("JSON.stringify(getMineralRecipe('xenite'))"), '{"exonite":1,"voidite":1,"niobium":1}',
  "Xenite costs 1 Exonite, 1 Voidite and 1 Niobium");
eq(run("getMineralRecipeOutput('lumite')"), 1, "a batch returns one Lumite");
eq(run("getMineMineralMinLevel()"), 2, "deposits open at Mine level 2");
eq(run("RESOURCE_META.iridium.name"), "Iridium", "the resource table knows the raw minerals");
eq(run("RESOURCE_META.lumite.icon"), getMineralIconExpectation(), "the resource table knows the crafted minerals");
eq(run("RESOURCE_KEYS.length"), 4, "the top bar keeps its four standard stocks");

function getMineralIconExpectation() {
  return run("getMineralDef('lumite').emoji");
}

/* ---------- 2. planetary geology ---------- */
const geology = run("(function () {" +
  "  const system = { id: 'probe-world', sectorId: 'sec-core', name: 'Probe' };" +
  "  const first = rollColonyMineralProfile(system);" +
  "  const second = rollColonyMineralProfile({ id: 'probe-world' });" +
  "  const keys = Object.keys(first);" +
  "  const inBand = keys.every(function (id) {" +
  "    const def = getMineralDef(id);" +
  "    return first[id] >= def.minEfficiency - 1e-9 && first[id] <= def.maxEfficiency + 1e-9;" +
  "  });" +
  "  const stepped = keys.every(function (id) { return Math.abs(Math.round(first[id] * 20) - first[id] * 20) < 1e-6; });" +
  "  return { first: first, second: second, count: keys.length, inBand: inBand, stepped: stepped," +
  "    rawOnly: keys.every(function (id) { return isRawMineral(id); }) };" +
  "})()");
eq(JSON.stringify(geology.first), JSON.stringify(geology.second),
  "the same planet always rolls the same geology");
ok(geology.count >= 1 && geology.count <= 2, "a planet carries one or two deposits (got " + geology.count + ")");
ok(geology.inBand, "every efficiency sits inside its own band");
ok(geology.stepped, "efficiencies land on the configured step");
ok(geology.rawOnly, "only raw minerals become deposits");

eq(run("(function () {" +
  "  const system = { id: 'round', mineralProfile: { iridium: 0.333, voidite: 0.72, bogus: 0.4 } };" +
  "  normalizeColonyMineralProfile(system);" +
  "  return JSON.stringify(system.mineralProfile);" +
  "})()"), '{"iridium":0.35,"voidite":0.7}',
  "a stored geology is rounded and unknown minerals are dropped");

eq(run("(function () {" +
  "  const system = { id: 'empty', mineralProfile: {} };" +
  "  return Object.keys(normalizeColonyMineralProfile(system)).length;" +
  "})()"), 0, "an explicitly empty geology is respected");

ok(run("(function () {" +
  "  const system = resetMinerals();" +
  "  return !!system.mineralProfile && !!getColonyMineralProfile(system);" +
  "})()"), "a colonised world always reports a geology");

/* ---------- 3. the Mine gate and efficiency ---------- */
run("resetMinerals();");
eq(run("getMineSelection(state.systems[0], state.systems[0].slots[0])"), null,
  "a level-2 Mine still mines standard minerals until a deposit is pinned");
eq(run("getBuildingTurnOutput(state.systems[0], state.systems[0].slots[0], 1, 1).standard.minerals"), 16,
  "the standard minerals line is unchanged without a selection");
eq(run("setMineMineral(state.systems[0], 0, 'iridium').ok"), true,
  "a level-2 Mine accepts a deposit with efficiency");
eq(run("getMineSelection(state.systems[0], state.systems[0].slots[0])"), "iridium",
  "the pinned deposit is stored on the slot");
const iridiumYield = run("getBuildingTurnOutput(state.systems[0], state.systems[0].slots[0], 1, 1)");
near(iridiumYield.mineralAmount, 8, 1e-9, "50% of a level-2 Mine pays 8 Iridium per turn");
eq(iridiumYield.standard.minerals, undefined, "a pinned deposit replaces the standard minerals line");
eq(iridiumYield.efficiency, 0.5, "the yield report carries the deposit efficiency");
near(run("getBuildingTurnOutput(state.systems[0], state.systems[0].slots[0], 0.5, 1).mineralAmount"), 4, 1e-9,
  "a half staffed Mine pays half the deposit output");
eq(run("setMineMineral(state.systems[0], 0, 'voidite').ok"), false,
  "a mineral with no deposit cannot be pinned");
includes(run("setMineMineral(state.systems[0], 0, 'voidite').reason"), "No Voidite deposit",
  "the refusal names the missing deposit");
eq(run("setMineMineral(state.systems[0], 0, 'lumite').ok"), false,
  "a crafted mineral cannot be mined");
eq(run("setMineMineral(state.systems[0], 0, 'minerals').ok"), true,
  "the standard minerals line can be selected again");
eq(run("state.systems[0].slots[0].mineral"), undefined, "switching back clears the slot field");

const gated = run("(function () {" +
  "  const system = resetMinerals();" +
  "  system.slots[0] = { type: 'mine', level: 1, underConstruction: false };" +
  "  return {" +
  "    reason: setMineMineral(system, 0, 'iridium').reason," +
  "    selection: getMineSelection(system, system.slots[0])," +
  "    pinned: (system.slots[0].mineral = 'iridium', getMineSelection(system, system.slots[0]))" +
  "  };" +
  "})()");
includes(gated.reason, "from level 2", "a level-1 Mine is refused by the gate");
eq(gated.pinned, null, "a stale selection on a low-level Mine is ignored, not trusted");
eq(run("state.systems[0].slots[0] && state.systems[0].slots[0].type"), "mine", "the Mine fixture is intact");

/* ---------- 4. the Furnace ledger ---------- */
run("resetMinerals();");
run("state.systems[0].slots[0].mineral = 'iridium';");
eq(run("getFurnaceRecipeId(state.systems[0].slots[1])"), null, "a new Furnace idles");
eq(run("getFurnaceBatchRate(state.systems[0].slots[1], 1, 1, 1)"), 1, "a full-crew level-1 Furnace runs one batch");
eq(run("getFurnaceBatchRate(state.systems[0].slots[1], 2, 0.5, 1)"), 1, "batch rate scales with level and crew");
eq(run("setFurnaceRecipe(state.systems[0], 1, 'lumite').ok"), true, "a Furnace accepts a crafted recipe");
const furnace = run("getBuildingTurnOutput(state.systems[0], state.systems[0].slots[1], 1, 1)");
eq(furnace.recipe, "lumite", "the recipe is reported on the yield");
near(furnace.batches, 1, 1e-9, "one batch per turn at a full crew");
near(furnace.crafted, 1, 1e-9, "one Lumite per batch");
near(furnace.consumption.iridium, 2, 1e-9, "a batch eats 2 Iridium");
near(furnace.consumption.niobium, 1, 1e-9, "a batch eats 1 Niobium");
eq(run("setFurnaceRecipe(state.systems[0], 1, 'iridium').ok"), false, "a raw mineral is not a recipe");
eq(run("setFurnaceRecipe(state.systems[0], 1, null).ok"), true, "the idle recipe clears the selection");
eq(run("state.systems[0].slots[1].recipe"), undefined, "an idle Furnace carries no recipe");

/* ---------- 5. the sector ledger and the turn step ---------- */
run("resetMinerals({ iridium: 0.3 });");
run("state.systems[0].slots[0].mineral = 'iridium';");
run("state.systems[0].slots[1].recipe = 'lumite';");
const ledger = run("getSectorMineralLedger('sec-core')");
near(ledger.income.iridium, 4.8, 1e-9, "a 30% deposit on a level-2 Mine projects 4.8 per turn");
eq(ledger.furnaces.length, 1, "the sector reports its working Furnace");
near(ledger.crafted.lumite, 1, 1e-9, "the projected Lumite output is one batch");
eq(ledger.stock.iridium, 0, "the sector starts with no strategic stock");

run("resolveSectorMinerals('sec-core')");
eq(run("getSectorStock('sec-core', 'iridium')"), 4, "the first turn banks four whole Iridium");
eq(run("getSectorStock('sec-core', 'lumite')"), 0, "a Furnace with no Niobium stalls");
run("resolveSectorMinerals('sec-core')");
eq(run("getSectorStock('sec-core', 'iridium')"), 9, "the banked fraction pays the fifth unit next turn");
eq(run("getSectorStock('sec-core', 'lumite')"), 0, "the starved Furnace still crafts nothing");
run("addSectorStock('sec-core', 'niobium', 1);");
const funded = run("resolveSectorMinerals('sec-core')");
eq(funded.crafted.lumite, 1, "the held batch lands as soon as the missing input arrives");
eq(run("getSectorStock('sec-core', 'niobium')"), 0, "the recipe spends 1 Niobium");
eq(run("getSectorStock('sec-core', 'lumite')"), 1, "one batch pays one Lumite");
eq(run("getSectorStock('sec-core', 'iridium')"), 12,
  "two more Iridium are eaten on top of the fourteen banked");

run("resetMinerals({ iridium: 0.3, niobium: 0.2 });");
run("state.systems[0].slots[0].mineral = 'iridium';");
run("state.systems[0].slots[1].recipe = 'lumite';");
run("addSectorStock('sec-core', 'iridium', 10); addSectorStock('sec-core', 'niobium', 1);");
const crafted = run("resolveSectorMinerals('sec-core')");
eq(crafted.crafted.lumite, 1, "a funded Furnace crafts on the same turn");
eq(run("getSectorStock('sec-core', 'iridium')"), 12,
  "the recipe spends 2 Iridium after mining 4 (4.8 banks one)");
eq(run("getSectorStock('sec-core', 'niobium')"), 0, "the recipe spends 1 Niobium");

/* A furnace with no inputs stalls instead of going negative. */
run("resetMinerals({ iridium: 0.0 });");
run("state.systems[0].slots[1].recipe = 'xenite';");
const stalled = run("resolveSectorMinerals('sec-core')");
eq(stalled.crafted.xenite || 0, 0, "a starved Furnace crafts nothing");
eq(run("getSectorStock('sec-core', 'exonite')"), 0, "a stalled Furnace never writes a negative ledger");
eq(stalled.stalled.length, 1, "the stalled Furnace is reported");

/* The whole-empire pass walks every sector. */
ok(run("(function () { const report = resolveSectorMineralProduction(); return report && Array.isArray(report.sectors); })()"),
  "the turn pass resolves every sector");

/* ---------- 6. save and load ---------- */
const saved = run("(function () {" +
  "  resetMinerals({ iridium: 0.45, niobium: 0.3 });" +
  "  state.systems[0].slots[0].mineral = 'niobium';" +
  "  state.systems[0].slots[1].recipe = 'lumite';" +
  "  addSectorStock('sec-core', 'iridium', 6);" +
  "  getSector('sec-core').mineralCarry = { iridium: 0.5 };" +
  "  const text = JSON.stringify(createSaveSnapshot(state));" +
  "  const restored = restoreSaveSnapshot(JSON.parse(text));" +
  "  const home = restored.systems.find(function (entry) { return entry.home; });" +
  "  const sector = restored.galaxy.sectors.find(function (entry) { return entry.id === 'sec-core'; });" +
  "  return {" +
  "    mineral: home.slots[0].mineral," +
  "    recipe: home.slots[1].recipe," +
  "    profile: home.mineralProfile," +
  "    carry: sector.mineralCarry," +
  "    stock: sector.economy.iridium" +
  "  };" +
  "})()");
eq(saved.mineral, "niobium", "a pinned deposit survives the save round trip");
eq(saved.recipe, "lumite", "a pinned recipe survives the save round trip");
near(saved.profile.niobium, 0.3, 1e-9, "the colony geology survives the save round trip");
near(saved.carry.iridium, 0.5, 1e-9, "the fractional extraction carry survives the save round trip");
eq(saved.stock, 6, "the strategic stock survives the save round trip");

eq(run("(function () {" +
  "  const system = { id: 'legacy', colonized: true, slots: [] };" +
  "  normalizeSavedSystem(system);" +
  "  return Object.keys(system.mineralProfile).length > 0;" +
  "})()"), true, "an older save without a geology is rolled on load");

/* ---------- 7. the sheets ---------- */
run("resetMinerals({ iridium: 0.4, niobium: 0.2 });");
run("state.systems[0].slots[0].mineral = 'iridium';");
const mineSheet = run("buildingDetailSheetHTML(state.systems[0], 0)");
includes(mineSheet, "DEPOSIT", "the Mine sheet carries a deposit section");
includes(mineSheet, "Iridium", "the deposit section names the pinned mineral");
includes(mineSheet, "40% deposit efficiency", "the deposit section reports its efficiency");
includes(mineSheet, 'data-mine-mineral-open="0"', "the deposit section opens the picker");
const minePicker = run("mineMineralSheetHTML(state.systems[0], 0)");
["Standard minerals", "Iridium", "Niobium", "Voidite", "Exonite"].forEach(function (label) {
  includes(minePicker, label, "the deposit picker lists " + label);
});
includes(minePicker, 'data-mine-mineral="minerals"', "the picker can return to the standard line");
includes(minePicker, 'data-mine-mineral="voidite" disabled', "a dry deposit is shown disabled");
includes(minePicker, "No deposit on this world", "a dry deposit says why it is disabled");
includes(minePicker, "data-mine-mineral-back", "the picker carries a Back control");

const lockedMine = run("(function () {" +
  "  const system = resetMinerals({ iridium: 0.4 });" +
  "  system.slots[0] = { type: 'mine', level: 1, underConstruction: false };" +
  "  return buildingDetailSheetHTML(system, 0);" +
  "})()");
includes(lockedMine, "Deposits unlock at level 2", "a level-1 Mine explains the deposit gate");
ok(lockedMine.indexOf("data-mine-mineral-open") === -1, "a level-1 Mine cannot open the deposit picker");

const furnaceSheet = run("buildingDetailSheetHTML(state.systems[0], 1)");
includes(furnaceSheet, "RECIPE", "the Furnace sheet carries a recipe section");
includes(furnaceSheet, "No recipe", "an idle Furnace says so on its sheet");
includes(furnaceSheet, 'data-furnace-recipe-open="1"', "the recipe section opens the picker");
run("state.systems[0].slots[1].recipe = 'lumite';");
const furnacePicker = run("furnaceRecipeSheetHTML(state.systems[0], 1)");
["Lumite", "Voidium", "Xenite", "Idle"].forEach(function (label) {
  includes(furnacePicker, label, "the recipe picker lists " + label);
});
includes(furnacePicker, 'data-furnace-recipe="lumite"', "the picker can pin a recipe");
includes(furnacePicker, "eats 2 💠 · 1 🔩", "the recipe picker prices a batch");
includes(furnacePicker, "data-furnace-recipe-back", "the picker carries a Back control");

const productionSheet = run("productionBuildingsSheetHTML(state.systems[0])");
includes(productionSheet, "Strategic minerals", "the production sheet carries the sector mineral ledger");
includes(productionSheet, "Iridium", "the ledger names the raw minerals");
includes(productionSheet, "Lumite", "the ledger names the crafted minerals");
const buildSheet = run("buildSheetHTML(state.systems[0], 2)");
includes(buildSheet, "Furnace", "the build list offers the Furnace");
includes(buildSheet, "crafts 1 batch / turn", "the Furnace build row explains its output");

/* ---------- 8. the planet card ---------- */
run("resetMinerals({ iridium: 0.4, niobium: 0.2 });");
run("state.systems[0].slots[0].mineral = 'iridium';");
const colonyCard = run("worldTabHTML(state.systems[0], true, state.systems[0].row, state.systems[0].col)");
const sizeLabel = run("getPlanetSizeDef(state.systems[0].planetSize).name.toUpperCase()");
includes(colonyCard, "CAPITAL COLONY", "the colony card names the capital");
includes(colonyCard, "GARDEN · " + sizeLabel, "the colony card carries the planet type and size");
includes(colonyCard, "DEPOSITS", "the colony card carries a deposits block");
includes(colonyCard, "IRIDIUM", "the deposits block names the first deposit");
includes(colonyCard, "40%", "the deposits block prints the first efficiency");
includes(colonyCard, "NIOBIUM", "the deposits block names the second deposit");
includes(colonyCard, "20%", "the deposits block prints the second efficiency");
includes(colonyCard, "2 FOUND", "the deposits block counts the deposits");
includes(colonyCard, 'class="colony-deposit working"', "a pinned Mine marks its deposit as worked");
includes(colonyCard, "worked by 1 Mine", "the worked deposit says which Mine takes it");
includes(colonyCard, "PEOPLE", "the colony vitals include population");
includes(colonyCard, "HAPPY", "the colony vitals include happiness");
includes(colonyCard, "ENERGY", "the colony vitals include net energy");
includes(colonyCard, "MINERALS", "the colony vitals include minerals");
includes(colonyCard, "RESEARCH", "the colony vitals include research");
includes(colonyCard, "SLOTS", "the colony vitals include building slots");
includes(colonyCard, 'aria-label="Info: Solara"', "the colony card carries the blurb behind an info button");
includes(colonyCard, 'aria-label="Info: Deposits"', "the deposits block explains itself behind an info button");
includes(colonyCard, "The cradle world", "the blurb lives in the info panel");
ok(colonyCard.indexOf('class="planet-desc"') === -1, "the blurb is not a paragraph on the colony card");

const colonyDetails = run("planetDetailsHTML(state.systems[0])");
includes(colonyDetails, "MINERAL DEPOSITS", "the colony details sheet carries a deposits section");
includes(colonyDetails, "40%", "the details sheet prints the deposit efficiency");
includes(colonyDetails, "Worked by 1 Mine", "the details sheet names the Mine working a deposit");

const dryCard = run("(function () {" +
  "  const system = state.systems[0];" +
  "  system.mineralProfile = {};" +
  "  return worldTabHTML(system, true, system.row, system.col);" +
  "})()");
includes(dryCard, "No surveyed deposits on this world.", "a world without geology says so");
includes(dryCard, "NONE", "the deposits count reads NONE");

const unclaimedCard = run("(function () {" +
  "  const system = {" +
  "    id: 'test-unclaimed', sectorId: 'sec-core', name: 'Test World', emoji: '🌍'," +
  "    type: 'garden', row: state.systems[0].row + 1, col: state.systems[0].col," +
  "    planetSize: 'medium', bonusSlots: 1, colonized: false, owner: null," +
  "    blurb: 'A test world.', mineralProfile: { exonite: 0.3 }" +
  "  };" +
  "  state.systems.push(system);" +
  "  markHexExplored(system.row, system.col, system.sectorId);" +
  "  return worldTabHTML(system, true, system.row, system.col);" +
  "})()");
includes(unclaimedCard, "EXONITE 30%", "an unclaimed world advertises its deposit before colonisation");
includes(unclaimedCard, "UNCLAIMED SYSTEM", "the unclaimed card keeps its status tag");

/* ---------- done ---------- */
console.log("mineral harness: " + checks + " checks passed");
