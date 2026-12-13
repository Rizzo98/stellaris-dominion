/* ============================================================
   DEBUG SCHEMA — the tab order, field labels and safe ranges used by the
   debug console (js/ui/debug-screen.js).

   The console itself renders every leaf of CONFIG and of the content tables,
   so a new balance field needs no UI code: it appears with a humanised label
   and a default 0..1000 range. This file is where a field earns a better
   label, a tighter range, a unit, a select or a list template.

   Keys are "<source>:<path>". A path below an array is normalised to use '*'
   for the index (economy.startingFacilities.*.type), so one entry covers every
   row of that list.
   ============================================================ */

const DEBUG_TABS = [
  {
    id: "general",
    label: "GENERAL",
    emoji: "⚙",
    blurb: "Starting stockpile, income, upkeep, stability, refits, construction time and input timing."
  },
  {
    id: "economy",
    label: "COLONY",
    emoji: "🏙️",
    blurb: "Colony equations, population growth, population regions and terrain, maintenance policy, planet slots, trade and gates."
  },
  {
    id: "buildings",
    label: "BUILDINGS",
    emoji: "🏗️",
    blurb: "Every colony building — construction time, mineral cost, throughput and housing — plus the strategic mineral catalogue and each colony's rolled deposits."
  },
  {
    id: "events",
    label: "EVENTS",
    emoji: "🎲",
    blurb: "Draw cadence, civil unrest and every encounter card: weights, unlock turns, category and deck membership."
  },
  {
    id: "galaxy",
    label: "GALAXY",
    emoji: "🌌",
    blurb: "Galaxy generation, sector geometry and survey-site density. Generation settings shape the next new match."
  },
  {
    id: "military",
    label: "MILITARY",
    emoji: "⚔",
    blurb: "Combat rules, rival powers, archetype behaviour and every hull's base stats."
  },
  {
    id: "content",
    label: "CONTENT",
    emoji: "📦",
    blurb: "Orbital structures, survey sites, origins, planet types and research costs."
  }
];
const DEBUG_TAB_ORDER = DEBUG_TABS.map(function (tab) { return tab.id; });

/* Which fields of a content entry the console shows, in order. Nested objects
   (cost, output, reward, upgrades) are rendered child by child. */
const DEBUG_CONTENT_FIELDS = {
  ships: ["attack", "hull", "power", "speed", "buildTime", "cost", "upgrades"],
  structures: ["cost", "buildTime", "energyUpkeep", "power", "attack", "hull", "patrolRadius"],
  buildings: ["buildTime", "cost", "output", "perLevel", "maxLevel", "energyUpkeep", "workers", "housing", "trainingEffort", "specialization", "specialistBonus", "happiness"],
  anomalies: ["weight", "studyTurns", "reward"],
  archetypes: ["aggressionMult", "fleetCapBonus", "colonyCapBonus", "incomeBonus", "raidBias", "growthBias"],
  ethics: ["mineralMult", "influenceFlat", "researchMult", "blocksMilitary", "unlocksXeno"],
  planetTypes: ["weight"]
};

/* Tech entries are a mix of a number cost and optional numeric payloads. */
const DEBUG_TECH_NUMERIC_KEYS = [
  "cost",
  "buildingLevel",
  "statLevel",
  "radarBonus",
  "gateOps",
  "tradeRoutes",
  "influenceBonus",
  "strongholdAttack",
  "strongholdHull",
  "strongholdRadius",
  "requiresTechs"
];

const DEBUG_FIELD_META = {
  /* ---------- general ---------- */
  "config:startingResources.energy": { label: "Starting ⚡ energy", min: 0, max: 9999 },
  "config:startingResources.minerals": { label: "Starting ⛏ minerals", min: 0, max: 9999 },
  "config:startingResources.research": {
    label: "Legacy starting 🔬",
    min: 0,
    max: 9999,
    help: "Science is a per-turn flow now, so this old save field is ignored."
  },
  "config:startingResources.influence": { label: "Starting 🏛 influence", min: 0, max: 9999 },
  "config:baseIncome.energy": { label: "Baseline ⚡ energy / turn", min: 0, max: 1000 },
  "config:baseIncome.minerals": { label: "Baseline ⛏ minerals / turn", min: 0, max: 1000 },
  "config:baseIncome.research": { label: "Baseline 🔬 research / turn", min: 0, max: 1000 },
  "config:baseIncome.influence": { label: "Baseline 🏛 influence / turn", min: 0, max: 1000 },
  "config:colonizeCost.minerals": { label: "Colonise ⛏ minerals", min: 0, max: 9999 },
  "config:colonizeCost.influence": { label: "Colonise 🏛 influence", min: 0, max: 9999 },
  "config:colonyEnergyUpkeep": { label: "Colony ⚡ upkeep / turn", min: 0, max: 1000 },
  "config:research.energyUpkeep": { label: "Research ⚡ upkeep / turn", min: 0, max: 1000 },
  "config:stability.start": { label: "Opening stability", min: 0, max: 100, step: 1 },
  "config:stability.drag": {
    label: "Stability drag",
    help: "Share of yesterday's stability kept each turn. 0.7 = 70% old mood + 30% new mood.",
    min: 0,
    max: 1,
    step: 0.01
  },
  "config:stability.lowThreshold": { label: "Low-stability warning below", min: 0, max: 100 },
  "config:stability.energyDeficitPenalty": { label: "Deficit penalty", help: "Stability lost once per turn when any sector cannot pay its infrastructure upkeep.", min: 0, max: 100 },
  "config:stability.unrest.maxChance": { label: "Unrest max chance", help: "Chance at 0 stability. It falls to 0 at 100.", min: 0, max: 1, step: 0.01 },
  "config:stability.unrest.exponent": { label: "Unrest curve exponent", help: "p = maxChance × ((100 − S) / 100) ^ exponent", min: 0.1, max: 5, step: 0.1 },
  "config:upgrades.buildingCostShare": { label: "Building refit share of build cost", min: 0, max: 2, step: 0.05 },
  "config:construction.turnsPerLevel": {
    label: "Extra turns per building level",
    help: "A level-2 building adds this to its level-1 time. A refit waits the difference between the level it reaches and the level it leaves, so a level-1 → level-3 refit waits 2 × this value.",
    min: 0,
    max: 50,
    step: 1
  },
  "config:upgrades.shipMineralsPerLevel": { label: "Ship refit ⛏ per stat level", min: 0, max: 100, step: 1 },
  "config:upgrades.repairMineralsPerHull": { label: "Repair ⛏ per hull point", min: 0, max: 100, step: 0.1 },
  "config:hold.delayMs": { label: "Long-press delay (ms)", min: 0, max: 5000, step: 10 },
  "config:hold.slop": { label: "Long-press drift slop (px)", min: 0, max: 200, step: 1 },
  "config:swipeThreshold": { label: "Swipe card threshold (px)", min: 10, max: 400, step: 1 },
  "config:turnTickMs": { label: "Turn animation (ms)", min: 0, max: 5000, step: 10 },

  /* ---------- economy ---------- */
  "config:economy.startingPopulation.home": { label: "Capital population", min: 0, max: 1000 },
  "config:economy.startingPopulation.colony": { label: "New colony population", min: 0, max: 1000 },
  "config:economy.startingFacilities": { addLabel: "ADD FACILITY", minItems: 0, template: { type: "power", level: 1 } },
  "config:economy.startingFacilities.*.type": {
    label: "Building",
    options: function () {
      return BUILDING_ORDER.map(function (id) { return { value: id, label: BUILDINGS[id] ? BUILDINGS[id].name : id }; });
    }
  },
  "config:economy.startingFacilities.*.level": { label: "Level", min: 1, max: 10, step: 1 },
  "config:economy.population.baseGrowthRate": { label: "Base growth rate", help: "X = P × rate × (F / happinessMax) × energy multiplier, the expected people per turn", min: 0, max: 2, step: 0.005 },
  "config:economy.population.energyExponent": { label: "Energy exponent (a)", help: "E_required = population ^ a", min: 0.1, max: 4, step: 0.05 },
  "config:economy.population.happinessMax": { label: "Happiness ceiling (F_max)", min: 1, max: 1000, step: 1 },
  "config:economy.population.samplingBagSize": { label: "Growth bag size", help: "Units drawn without replacement per population building. 100 makes 15% mean 15 units in 100.", min: 10, max: 1000, step: 10 },
  "config:economy.training.effortPerPromotion": {
    label: "Training effort per promotion",
    help: "Points a specialist pool needs to retrain one generic worker. With the default 10, two assigned points take five turns and one takes ten. Each completed Training Center supplies its own trainingEffort per turn.",
    min: 1,
    max: 100,
    step: 1
  },
  "config:economy.edicts.housingBuffer": {
    label: "Edict housing buffer",
    help: "Spare homes added to the edict's pace forecast. 0 keeps no cushion; 1 keeps one place ahead of the projected population, on top of the Conservative / Standard / Cautious lead.",
    min: 0,
    max: 20,
    step: 1
  },
  "config:economy.populationRegions.unlockBaseMinerals": {
    label: "Region unlock base ⛏",
    help: "Minerals for a region one step from the home region. The price is this value times unlockGrowth raised to (distance − 1).",
    min: 0,
    max: 99999,
    step: 1
  },
  "config:economy.populationRegions.unlockGrowth": {
    label: "Region unlock growth factor",
    help: "cost = base × factor ^ (region distance − 1). 1.6 turns 10 into 10, 16, 26, 41 …",
    min: 1,
    max: 20,
    step: 0.05
  },
  "config:economy.populationRegions.types": {
    addLabel: "ADD REGION TYPE",
    minItems: 1,
    template: function (list) {
      return {
        id: "terrain" + (list.length + 1),
        label: "New terrain",
        emoji: "•",
        weight: 10,
        description: "A new population-region terrain.",
        housingBonus: 0,
        housingBuildings: ["*"],
        happinessBonus: 0,
        happinessBuildings: []
      };
    }
  },
  "config:economy.populationRegions.types.*.id": { label: "Terrain id" },
  "config:economy.populationRegions.types.*.label": { label: "Terrain name" },
  "config:economy.populationRegions.types.*.emoji": { label: "Terrain emoji" },
  "config:economy.populationRegions.types.*.weight": { label: "Terrain weight", min: 0, max: 1000, step: 1 },
  "config:economy.populationRegions.types.*.description": { label: "Terrain description" },
  "config:economy.populationRegions.types.*.housingBonus": {
    label: "Housing bonus",
    help: "Multiplier added to the listed buildings' housing. 0.10 means +10%.",
    min: 0,
    max: 10,
    step: 0.01
  },
  "config:economy.populationRegions.types.*.housingBuildings": {
    label: "Housing bonus targets",
    addLabel: "ADD BUILDING",
    minItems: 0,
    template: "engineering"
  },
  "config:economy.populationRegions.types.*.housingBuildings.*": { label: "Building id or *" },
  "config:economy.populationRegions.types.*.happinessBonus": {
    label: "Happiness bonus",
    help: "Multiplier added to the listed buildings' happiness. 0.10 means +10%.",
    min: 0,
    max: 10,
    step: 0.01
  },
  "config:economy.populationRegions.types.*.happinessBuildings": {
    label: "Happiness bonus targets",
    addLabel: "ADD BUILDING",
    minItems: 0,
    template: "theater"
  },
  "config:economy.populationRegions.types.*.happinessBuildings.*": { label: "Building id or *" },
  "config:economy.startingPopulationBuildings": {
    label: "Starting population buildings",
    addLabel: "ADD BUILDING",
    minItems: 0,
    template: "housing"
  },
  "config:economy.maintenance.minPercent": { label: "Maintenance floor (%)", min: 0, max: 100, step: 1 },
  "config:economy.maintenance.maxPercent": { label: "Maintenance ceiling (%)", min: 100, max: 1000, step: 10 },
  "config:economy.maintenance.stepPercent": { label: "Maintenance step (%)", min: 1, max: 100, step: 1 },
  "config:economy.maintenance.growthMultiplierMax": { label: "Growth multiplier ceiling", min: 1, max: 10, step: 0.1 },
  "config:economy.maintenance.defaultEnergyPercent": { label: "Default energy maintenance (%)", min: 0, max: 1000, step: 10 },
  "config:economy.happinessTiers": {
    addLabel: "ADD TIER",
    minItems: 1,
    template: function (list) {
      return { id: "custom" + (list.length + 1), label: "CUSTOM", min: 0 };
    }
  },
  "config:economy.happinessTiers.*.id": { label: "Tier id" },
  "config:economy.happinessTiers.*.label": { label: "Tier label" },
  "config:economy.happinessTiers.*.min": { label: "Minimum happiness", min: 0, max: 1000, step: 1 },
  "config:economy.facilities.levels": {
    addLabel: "ADD LEVEL",
    minItems: 1,
    template: function (list) {
      return { level: list.length + 1, name: "New level", minPopulation: 0, workers: 1, output: 1 };
    }
  },
  "config:economy.facilities.levels.*.level": { label: "Level", min: 1, max: 20, step: 1 },
  "config:economy.facilities.levels.*.name": { label: "Level name" },
  "config:economy.facilities.levels.*.minPopulation": { label: "Minimum population", min: 0, max: 10000, step: 1 },
  "config:economy.facilities.levels.*.workers": { label: "Workers required", min: 0, max: 1000, step: 1 },
  "config:economy.facilities.levels.*.output": { label: "Output per turn", min: 0, max: 10000, step: 1 },
  "config:economy.workforce.defaultStrategy": {
    label: "Default worker strategy",
    options: function () {
      const list = (CONFIG.economy && CONFIG.economy.workforce && CONFIG.economy.workforce.strategies) || [];
      return list.map(function (entry) { return { value: entry.id, label: entry.label || entry.id }; });
    }
  },
  "config:minerals.mineMinLevel": {
    label: "Mine level that unlocks deposits",
    help: "A Mine below this level always mines standard minerals; from it upward the player may pin one deposit.",
    min: 1,
    max: 10,
    step: 1
  },
  "config:minerals.depositsMin": {
    label: "Deposits per planet · minimum",
    help: "Raw minerals rolled on every planet. One is guaranteed so no world is barren.",
    min: 0,
    max: 4,
    step: 1
  },
  "config:minerals.depositsMax": {
    label: "Deposits per planet · maximum",
    help: "The upper end of the roll. Two keeps a colony to one or two lucrative minerals.",
    min: 0,
    max: 4,
    step: 1
  },
  "config:minerals.furnaceBatchesPerLevel": {
    label: "Furnace batches per level",
    help: "Crafted units a full-crew Furnace level completes per turn. Every batch eats the recipe's inputs.",
    min: 0,
    max: 10,
    step: 1
  },
  "config:minerals.efficiencyStep": {
    label: "Deposit efficiency step",
    help: "Rolled efficiencies are rounded to this step, so 30% stays 30% wherever it is printed.",
    min: 0.01,
    max: 0.5,
    step: 0.01
  },
  "config:minerals.types": {
    addLabel: "ADD MINERAL",
    minItems: 1,
    template: function (list) {
      return {
        id: "mineral" + (list.length + 1),
        name: "New mineral",
        emoji: "◆",
        kind: "raw",
        weight: 10,
        minEfficiency: 0.1,
        maxEfficiency: 0.4,
        description: "A new deposit."
      };
    }
  },
  "config:minerals.types.*.id": { label: "Mineral id" },
  "config:minerals.types.*.name": { label: "Mineral name" },
  "config:minerals.types.*.emoji": { label: "Mineral emoji" },
  "config:minerals.types.*.kind": {
    label: "Kind",
    options: [
      { value: "raw", label: "Raw · mine" },
      { value: "crafted", label: "Crafted · furnace" }
    ]
  },
  "config:minerals.types.*.weight": {
    label: "Deposit weight",
    help: "Relative chance this mineral is rolled on a planet. Higher is more common.",
    min: 0,
    max: 1000,
    step: 1
  },
  "config:minerals.types.*.minEfficiency": { label: "Efficiency floor", min: 0, max: 1, step: 0.05 },
  "config:minerals.types.*.maxEfficiency": { label: "Efficiency ceiling", min: 0, max: 1, step: 0.05 },
  "config:minerals.types.*.description": { label: "Description" },
  "config:minerals.types.*.recipe.*": { label: "Recipe input", min: 0, max: 100, step: 1 },
  "config:minerals.types.*.output": { label: "Crafted units per batch", min: 0, max: 100, step: 1 },

  "config:planetSlots.sizes": {
    addLabel: "ADD SIZE",
    minItems: 1,
    template: function (list) {
      return { id: "custom" + (list.length + 1), name: "Custom", slots: 4, weight: 10 };
    }
  },
  "config:planetSlots.sizes.*.id": { label: "Size id" },
  "config:planetSlots.sizes.*.name": { label: "Size name" },
  "config:planetSlots.sizes.*.slots": { label: "Standard slots", min: 0, max: 24, step: 1 },
  "config:planetSlots.sizes.*.weight": { label: "Roll weight", min: 0, max: 1000, step: 1 },
  "config:planetSlots.bonus.oneChance": { label: "One bonus slot chance", min: 0, max: 1, step: 0.01 },
  "config:planetSlots.bonus.twoChance": { label: "Two bonus slots chance", min: 0, max: 1, step: 0.01 },
  "config:planetSlots.bonus.max": { label: "Maximum bonus slots", min: 0, max: 10, step: 1 },
  "config:planetSlots.unlockCost.energy": { label: "Unlock slot ⚡ energy", min: 0, max: 9999 },
  "config:planetSlots.unlockCost.minerals": { label: "Unlock slot ⛏ minerals", min: 0, max: 9999 },
  "config:trade.maxHops": { label: "Trade reach (hops)", min: 1, max: 20, step: 1 },
  "config:trade.maxAmount": { label: "Trade amount cap", min: 0, max: 10000, step: 1 },
  "config:trade.baseRoutes": { label: "Routes per center", min: 0, max: 20, step: 1 },
  "config:gates.baseOps": { label: "Jumps per gate / turn", min: 0, max: 20, step: 1 },

  /* ---------- events ---------- */
  "config:events.openingTurn": { label: "Opening card turn", min: 0, max: 500, step: 1 },
  "config:events.interval": { label: "Turns between cards", min: 0, max: 100, step: 1 },
  "config:events.minInterval": { label: "Minimum interval", min: 0, max: 100, step: 1 },
  "config:events.maxInterval": { label: "Maximum interval", min: 1, max: 200, step: 1 },
  "config:events.intervalRamp": { addLabel: "ADD RAMP STEP", minItems: 0, template: { fromTurn: 10, interval: 2 } },
  "config:events.intervalRamp.*.fromTurn": { label: "From turn", min: 0, max: 5000, step: 1 },
  "config:events.intervalRamp.*.interval": { label: "New interval", min: 1, max: 200, step: 1 },

  /* ---------- galaxy ---------- */
  "config:galaxy.seed": { label: "Galaxy seed", min: 0, max: 4294967295, step: 1 },
  "config:galaxy.jumpEnergyCost": { label: "Gate jump ⚡ cost", min: 0, max: 1000, step: 1 },
  "config:galaxy.outerRings": { label: "Outer rings", min: 1, max: 12, step: 1 },
  "config:galaxy.ringOneMin": { label: "Ring one minimum sectors", min: 0, max: 24, step: 1 },
  "config:galaxy.ringOneMax": { label: "Ring one maximum sectors", min: 0, max: 24, step: 1 },
  "config:galaxy.ringGrowth": { label: "Sectors gained per ring", min: 0, max: 20, step: 1 },
  "config:galaxy.parentWindow": { label: "Parent lane window", min: 0, max: 20, step: 1 },
  "config:galaxy.ringShortcutsMin": { label: "Shortcuts minimum", min: 0, max: 10, step: 1 },
  "config:galaxy.ringShortcutsMax": { label: "Shortcuts maximum", min: 0, max: 10, step: 1 },
  "config:galaxy.minSystems": { label: "Systems per sector minimum", min: 0, max: 20, step: 1 },
  "config:galaxy.maxSystems": { label: "Systems per sector maximum", min: 0, max: 20, step: 1 },
  "config:galaxy.layout.width": { label: "Graph width", min: 200, max: 4000, step: 10 },
  "config:galaxy.layout.height": { label: "Graph height", min: 200, max: 4000, step: 10 },
  "config:galaxy.layout.centerX": { label: "Centre X", min: 0, max: 4000, step: 10 },
  "config:galaxy.layout.centerY": { label: "Centre Y", min: 0, max: 4000, step: 10 },
  "config:galaxy.layout.innerRadius": { label: "Inner radius", min: 0, max: 2000, step: 5 },
  "config:galaxy.layout.outerRadius": { label: "Outer radius", min: 0, max: 4000, step: 5 },
  "config:galaxy.layout.radiusCurve": { label: "Radius curve", min: 0, max: 2, step: 0.05 },
  "config:sector.rows": { label: "Sector rows", min: 1, max: 12, step: 1 },
  "config:sector.cols": { label: "Sector columns", min: 1, max: 16, step: 1 },
  "config:sector.entryRow": { label: "Capital row", min: 0, max: 12, step: 1 },
  "config:sector.entryCol": { label: "Capital column", min: 0, max: 16, step: 1 },
  "config:sector.hexSize": { label: "Hex size", min: 10, max: 120, step: 0.5 },
  "config:sector.hexRowGap": { label: "Hex row gap", min: 10, max: 200, step: 1 },
  "config:sector.mapWidth": { label: "Map width", min: 100, max: 1600, step: 10 },
  "config:sector.mapPaddingTop": { label: "Map top padding", min: 0, max: 300, step: 1 },
  "config:sector.mapPaddingBottom": { label: "Map bottom padding", min: 0, max: 300, step: 1 },
  "config:anomalies.homeSites": { label: "Home-sector sites", min: 0, max: 20, step: 1 },
  "config:anomalies.chancePerSector": { label: "Site chance per sector", min: 0, max: 1, step: 0.01 },
  "config:anomalies.ringChanceBonus": { label: "Ring chance bonus", min: 0, max: 1, step: 0.01 },
  "config:anomalies.maxChance": { label: "Site chance ceiling", min: 0, max: 1, step: 0.01 },
  "config:anomalies.maxPerSector": { label: "Sites per sector", min: 0, max: 20, step: 1 },

  /* ---------- military ---------- */
  "config:military.patrolRadius": { label: "Patrol radius", min: 0, max: 6, step: 1 },
  "config:military.repairPerTurn": { label: "Ship repair / turn", min: 0, max: 100, step: 1 },
  "config:military.strongholdRepairPerTurn": { label: "Stronghold repair / turn", min: 0, max: 100, step: 1 },
  "config:military.salvagePerShip": { label: "Salvage per ship", min: 0, max: 1000, step: 1 },
  "config:military.salvagePerStronghold": { label: "Salvage per stronghold", min: 0, max: 1000, step: 1 },
  "config:military.logLimit": { label: "Military log lines", min: 1, max: 200, step: 1 },
  "config:rivals.minCount": { label: "Minimum rival empires", min: 0, max: 30, step: 1 },
  "config:rivals.maxCount": { label: "Maximum rival empires", min: 0, max: 30, step: 1 },
  "config:rivals.raidMinTurn": { label: "First raid turn", min: 0, max: 500, step: 1 },
  "config:rivals.raidLaneRange": { label: "Raid lane range", min: 0, max: 20, step: 1 },
  "config:rivals.maxConcurrentRaids": { label: "Concurrent raids", min: 0, max: 20, step: 1 },
  "config:rivals.stateMinTurns": { label: "AI state minimum turns", min: 0, max: 50, step: 1 },
  "config:rivals.stateMaxTurns": { label: "AI state maximum turns", min: 1, max: 50, step: 1 },
  /* The intent layer: five postures scored 0..1, then a softmax. */
  "config:rivals.softmax": { label: "Intent temperature", min: 0.05, max: 2, step: 0.01 },
  "config:rivals.threatLaneRange": { label: "Threat scan range (lanes)", min: 0, max: 6, step: 1 },
  "config:rivals.weights.grow.base": { label: "GROW base", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.grow.ships": { label: "GROW per missing hull", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.grow.colonize": { label: "GROW with room to settle", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.grow.bias": { label: "GROW archetype bias", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.patrol.base": { label: "PATROL base", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.patrol.threat": { label: "PATROL per threat", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.patrol.fleet": { label: "PATROL with a fleet", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.fortify.base": { label: "FORTIFY base", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.fortify.need": { label: "FORTIFY under its cap", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.fortify.threat": { label: "FORTIFY per threat", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.fortify.ring": { label: "FORTIFY per ring", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.raid.base": { label: "RAID base", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.raid.target": { label: "RAID per target quality", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.raid.near": { label: "RAID multiplier, target one lane out", min: 0, max: 4, step: 0.01 },
  "config:rivals.weights.raid.campaign": { label: "RAID multiplier, existing war", min: 0, max: 4, step: 0.01 },
  "config:rivals.weights.raid.threatDamp": { label: "RAID damped per point of threat", min: 0, max: 1, step: 0.01 },
  "config:rivals.weights.raid.grudge": { label: "RAID bonus per point of grudge", min: 0, max: 3, step: 0.05 },
  "config:rivals.weights.regroup.base": { label: "REGROUP base", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.regroup.damage": { label: "REGROUP per hull lost", min: 0, max: 2, step: 0.01 },
  "config:rivals.weights.regroup.wear": { label: "REGROUP per war weariness", min: 0, max: 2, step: 0.01 },
  "config:rivals.raidCooldown": { label: "Raid cooldown (turns)", min: 0, max: 40, step: 1 },
  "config:rivals.raidMaxTurns": { label: "Maximum raid length", min: 1, max: 60, step: 1 },
  "config:rivals.retreatHull": { label: "Retreat at group hull share", min: 0, max: 1, step: 0.01 },
  "config:rivals.retreatSolo": { label: "Retreat at single hull share", min: 0, max: 1, step: 0.01 },
  "config:rivals.retreatRatio": { label: "Retreat firepower ratio", min: 0, max: 4, step: 0.05 },
  "config:rivals.grudgeDecay": { label: "Grudge decay per turn", min: 0, max: 1, step: 0.01 },
  "config:rivals.grudgeSpan": { label: "Hulls for a full grudge", min: 1, max: 30, step: 1 },
  "config:rivals.grudgeRaid": { label: "Grudge bonus for raids", min: 0, max: 3, step: 0.05 },
  "config:rivals.grudgeWar": { label: "Grudge bonus for war", min: 0, max: 3, step: 0.05 },
  "config:rivals.strongholdCap": { label: "Strongholds at ring 0", min: 1, max: 10, step: 1 },
  "config:rivals.strongholdPerRing": { label: "Strongholds per ring", min: 0, max: 3, step: 0.1 },
  "config:rivals.colonyReach": { label: "Colony reach (hexes)", min: 1, max: 20, step: 1 },
  "config:rivals.tech.researchBase": { label: "Rival research per turn", min: 0, max: 20, step: 0.05 },
  "config:rivals.tech.researchPerColony": { label: "Research per colony", min: 0, max: 10, step: 0.05 },
  "config:rivals.tech.researchPerRing": { label: "Research per ring", min: 0, max: 10, step: 0.05 },
  "config:rivals.tech.firstCost": { label: "First tier cost", min: 1, max: 200, step: 1 },
  "config:rivals.tech.costGrowth": { label: "Tier cost growth", min: 1, max: 4, step: 0.01 },
  "config:rivals.tech.startRing": { label: "Ring that starts one tier up", min: 0, max: 8, step: 1 },
  "config:rivals.tech.destroyerLevel": { label: "Tier that unlocks destroyers", min: 1, max: 6, step: 1 },
  "config:rivals.works.chance": { label: "Work order chance", min: 0, max: 1, step: 0.01 },
  "config:rivals.works.spaceportTurn": { label: "First yard turn", min: 0, max: 200, step: 1 },
  "config:rivals.works.gateTurn": { label: "First gate turn", min: 0, max: 200, step: 1 },
  "config:rivals.works.gateColonies": { label: "Colonies before a gate", min: 1, max: 20, step: 1 },
  "config:war.minTurn": { label: "First declaration turn", min: 0, max: 500, step: 1 },
  "config:war.declareChance": { label: "War chance / turn", min: 0, max: 1, step: 0.01 },
  "config:war.declareCooldown": { label: "Turns between declarations", min: 0, max: 200, step: 1 },
  "config:war.maxConcurrent": { label: "Rival wars at once", min: 0, max: 12, step: 1 },
  "config:war.minFleetRatio": {
    label: "Strength needed to declare",
    help: "The aggressor needs this share of the defender's fleet power before it will declare. Below 1 it will attack a stronger neighbour.",
    min: 0,
    max: 4,
    step: 0.05
  },
  "config:war.opinionDeclare": { label: "Opinion on declaration", min: -200, max: 0, step: 1 },
  "config:war.peaceAfterTurns": { label: "War turns before peace", min: 1, max: 200, step: 1 },
  "config:war.peaceChance": { label: "Peace chance after that", min: 0, max: 1, step: 0.05 },
  "config:war.opinionPeace": { label: "Opinion on peace", min: -200, max: 100, step: 1 },

  /* ---------- diplomacy and alliances ---------- */
  "config:diplomacy.offerTurns": { label: "Turns an offer stands", min: 1, max: 50, step: 1 },
  "config:diplomacy.maxOffers": { label: "Offers in the inbox", min: 1, max: 20, step: 1 },
  "config:diplomacy.offerCooldown": { label: "Turns between envoys", min: 0, max: 200, step: 1 },
  "config:diplomacy.offerChance": { label: "Envoy chance / turn", min: 0, max: 1, step: 0.01 },
  "config:diplomacy.opinionBaseline": { label: "Opinion baseline", min: -100, max: 100, step: 1 },
  "config:diplomacy.opinionDrift": { label: "Opinion drift / turn", min: 0, max: 20, step: 1 },
  "config:diplomacy.opinionCommonEnemy": { label: "Opinion: shared enemy", min: 0, max: 50, step: 1 },
  "config:diplomacy.opinionAlly": { label: "Opinion: allied", min: 0, max: 50, step: 1 },
  "config:diplomacy.opinionCeiling": {
    label: "Goodwill ceiling",
    help: "Opinion stops climbing here, so a long alliance cannot make itself unbreakable.",
    min: 0,
    max: 100,
    step: 1
  },
  "config:diplomacy.peaceChance": { label: "Ceasefire base chance", min: 0, max: 1, step: 0.05 },
  "config:diplomacy.peaceWeariness": {
    label: "Ceasefire from weariness",
    help: "War weariness adds up to this much acceptance chance. Weariness is the power's own hull losses plus a stalled campaign against you.",
    min: 0,
    max: 1,
    step: 0.05
  },
  "config:diplomacy.wearinessPerLoss": { label: "Weariness per hull lost", min: 0, max: 1, step: 0.01 },
  "config:diplomacy.peaceHopelessRatio": {
    label: "Ceasefire: hopeless under siege",
    help: "Player power divided by this power's power. At or above this ratio, with its capital under a player siege, it accepts a ceasefire outright.",
    min: 1,
    max: 20,
    step: 0.1
  },
  "config:diplomacy.peaceOverwhelmingRatio": {
    label: "Ceasefire: overwhelming fleet",
    help: "Player power divided by this power's power. At or above this ratio it accepts a ceasefire outright, siege or not.",
    min: 1,
    max: 20,
    step: 0.1
  },
  "config:diplomacy.allyMinOpinion": { label: "Opinion to ally", min: -100, max: 100, step: 1 },
  "config:diplomacy.allyBreakOpinion": { label: "Opinion that breaks it", min: -100, max: 100, step: 1 },
  "config:diplomacy.allyJoinWarOpinion": { label: "Opinion to join a war", min: -100, max: 100, step: 1 },
  "config:diplomacy.pressWindowTurns": { label: "Turns a raid still counts", min: 0, max: 100, step: 1 },
  "config:diplomacy.opinionCeasefire": { label: "Opinion on ceasefire", min: -100, max: 100, step: 1 },
  "config:diplomacy.opinionCeasefireBroken": {
    label: "Opinion on breaking a truce",
    min: -200,
    max: 100,
    step: 1
  },
  "config:diplomacy.opinionAlliance": { label: "Opinion on alliance", min: -100, max: 100, step: 1 },
  "config:diplomacy.opinionAllianceBroken": { label: "Opinion on break", min: -200, max: 100, step: 1 },
  "config:diplomacy.opinionRefused": { label: "Opinion when refused", min: -100, max: 100, step: 1 },
  "config:diplomacy.opinionIgnored": { label: "Opinion when ignored", min: -100, max: 100, step: 1 },

  /* ---------- trade and treaties ---------- */
  "config:exchange.price.minerals": { label: "⛏ value per unit", min: 0, max: 50, step: 1 },
  "config:exchange.price.energy": { label: "⚡ value per unit", min: 0, max: 50, step: 1 },
  "config:exchange.price.research": { label: "🔬 value per unit", min: 0, max: 50, step: 1 },
  "config:exchange.price.influence": { label: "🏛 value per unit", min: 0, max: 50, step: 1 },
  "config:exchange.margin": {
    label: "Margin on its own goods",
    help: "What a power asks on top of the value it hands over. It walks down to the floor below as goodwill grows.",
    min: 0.5,
    max: 4,
    step: 0.05
  },
  "config:exchange.marginFloor": { label: "Margin for a friend", min: 0.5, max: 4, step: 0.05 },
  "config:exchange.marginOpinion": { label: "Goodwill that cuts it", min: 1, max: 200, step: 1 },
  "config:exchange.maxAmount": { label: "Units per shipment", min: 1, max: 200, step: 1 },
  "config:exchange.cooldown": { label: "Turns between agreements", min: 0, max: 200, step: 1 },
  "config:exchange.graceTurns": { label: "Missed shipments to cancel", min: 1, max: 20, step: 1 },
  "config:exchange.minOpinion": { label: "Opinion to trade", min: -100, max: 100, step: 1 },
  "config:exchange.chartsCostPerSector": { label: "Star charts ⛏ / sector", min: 0, max: 9999, step: 1 },
  "config:exchange.chartsMinOpinion": { label: "Opinion for charts", min: -100, max: 100, step: 1 },
  "config:exchange.napTurns": { label: "Pact length (turns)", min: 1, max: 200, step: 1 },
  "config:exchange.napMinOpinion": { label: "Opinion for a pact", min: -100, max: 100, step: 1 },
  "config:exchange.researchTurns": { label: "Agreement length (turns)", min: 1, max: 200, step: 1 },
  "config:exchange.researchMinOpinion": { label: "Opinion for an agreement", min: -100, max: 100, step: 1 },
  "config:exchange.researchBonus": { label: "Agreement 🔬 share", min: 0, max: 2, step: 0.05 },
  "config:exchange.opinionTrade": { label: "Opinion on a trade", min: -100, max: 100, step: 1 },
  "config:exchange.opinionCharts": { label: "Opinion on charts", min: -100, max: 100, step: 1 },
  "config:exchange.opinionNap": { label: "Opinion on a pact", min: -100, max: 100, step: 1 },
  "config:exchange.opinionNapBroken": { label: "Opinion when broken", min: -200, max: 100, step: 1 },
  "config:exchange.opinionResearch": { label: "Opinion on an agreement", min: -100, max: 100, step: 1 },
  "config:exchange.opinionResearchBroken": { label: "Opinion when renounced", min: -200, max: 100, step: 1 },
  "config:war.redeclareOpinion": { label: "Opinion that renews a war", min: -100, max: 100, step: 1 },
  "config:war.redeclareChance": {
    label: "Truce-breaking chance",
    help: "A neutral power at or below the opinion above takes the war up again at this share of the normal declaration chance, unless a pact binds it.",
    min: 0,
    max: 1,
    step: 0.05
  },

  /* ---------- colony sieges ---------- */
  "config:siege.baseDefense": { label: "Base colony defence", min: 1, max: 200, step: 1 },
  "config:siege.populationDefensePer": {
    label: "People per defence point",
    help: "Every N people on a player colony add one defence point, up to the cap below.",
    min: 1,
    max: 100,
    step: 1
  },
  "config:siege.maxPopulationDefense": { label: "Population defence cap", min: 0, max: 200, step: 1 },
  "config:siege.rivalRingDefense": { label: "Rival defence per ring", min: 0, max: 20, step: 1 },
  "config:siege.maxHullsCounted": { label: "Hulls counted per siege", min: 1, max: 20, step: 1 },
  "config:siege.lootPerTurn": { label: "Loot ⛏ / turn", min: 0, max: 100, step: 1 },
  "config:siege.stabilityPerTurn": { label: "Stability lost / turn", min: 0, max: 100, step: 1 },
  "config:siege.attritionShare": {
    label: "Attrition at progress share",
    help: "A colony loses a building and some people once progress reaches this share of its defence.",
    min: 0,
    max: 1,
    step: 0.05
  },
  "config:siege.populationLossPerAttrition": { label: "People lost at attrition", min: 0, max: 100, step: 1 },
  "config:siege.capturedPopulationShare": { label: "Population kept on capture", min: 0, max: 1, step: 0.05 },
  "config:siege.minCapturedPopulation": { label: "Minimum captured people", min: 1, max: 100, step: 1 },
  "config:siege.retreatDecay": { label: "Progress lost / turn", min: 0, max: 20, step: 1 },

  /* ---------- content ---------- */
  "ships:attack": { label: "Attack", min: 0, max: 1000, step: 1 },
  "ships:hull": { label: "Hull", min: 1, max: 10000, step: 1 },
  "ships:power": { label: "Sector power", min: 0, max: 10000, step: 1 },
  "ships:speed": { label: "Speed (hexes / turn)", min: 0, max: 20, step: 1 },
  "ships:buildTime": { label: "Build time (turns)", min: 0, max: 50, step: 1 },
  "ships:cost.minerals": { label: "Build ⛏ minerals", min: 0, max: 10000, step: 1 },
  "ships:upgrades.*": { label: "Refit stat gain", min: 0, max: 100, step: 1 },
  "structures:cost.minerals": { label: "Build ⛏ minerals", min: 0, max: 10000, step: 1 },
  "structures:buildTime": { label: "Build time (turns)", min: 0, max: 50, step: 1 },
  "structures:energyUpkeep": { label: "⚡ upkeep / turn", min: 0, max: 1000, step: 1 },
  "structures:power": { label: "Sector power", min: 0, max: 10000, step: 1 },
  "structures:attack": { label: "Attack", min: 0, max: 1000, step: 1 },
  "structures:hull": { label: "Hull", min: 1, max: 10000, step: 1 },
  "structures:patrolRadius": { label: "Weapon range", min: 0, max: 12, step: 1 },
  "buildings:buildTime": {
    label: "Construction time · L1 (turns)",
    help: "Level 2 and above add the construction step. A refit waits the difference between its target and current level.",
    min: 0,
    max: 100,
    step: 1
  },
  "buildings:cost.minerals": { label: "Mineral cost", min: 0, max: 10000, step: 1 },
  "buildings:housing": {
    label: "Housing production",
    help: "Housing this population block adds to the colony. The Theater trades housing for happiness.",
    min: 0,
    max: 1000,
    step: 1
  },
  "buildings:happiness": { label: "Happiness bonus", min: 0, max: 1000, step: 1 },
  "buildings:trainingEffort": {
    label: "Training effort / turn",
    help: "Training capacity a completed center adds. The population menu splits the colony total across the specialist pools.",
    min: 0,
    max: 100,
    step: 1
  },
  "buildings:maxLevel": { label: "Maximum level", min: 1, max: 20, step: 1 },
  "buildings:energyUpkeep": { label: "⚡ upkeep / turn", min: 0, max: 1000, step: 1 },
  "buildings:workers": { label: "Workers", min: 0, max: 1000, step: 1 },
  "buildings:output.energy": { label: "Base ⚡ output", min: 0, max: 10000, step: 1 },
  "buildings:output.minerals": { label: "Base ⛏ output", min: 0, max: 10000, step: 1 },
  "buildings:output.research": { label: "Base 🔬 output", min: 0, max: 10000, step: 1 },
  "buildings:output.influence": { label: "Base 🏛 output", min: 0, max: 10000, step: 1 },
  "buildings:perLevel.energy": { label: "⚡ per extra level", min: 0, max: 10000, step: 1 },
  "buildings:perLevel.minerals": { label: "⛏ per extra level", min: 0, max: 10000, step: 1 },
  "buildings:perLevel.research": { label: "🔬 per extra level", min: 0, max: 10000, step: 1 },
  "buildings:perLevel.influence": { label: "🏛 per extra level", min: 0, max: 10000, step: 1 },
  "anomalies:weight": { label: "Roll weight", min: 0, max: 1000, step: 1 },
  "anomalies:studyTurns": { label: "Study turns", min: 0, max: 100, step: 1 },
  "anomalies:reward.energy": { label: "Reward ⚡ energy", min: -10000, max: 10000, step: 1 },
  "anomalies:reward.minerals": { label: "Reward ⛏ minerals", min: -10000, max: 10000, step: 1 },
  "anomalies:reward.research": { label: "Reward 🔬 research", min: -10000, max: 10000, step: 1 },
  "anomalies:reward.influence": { label: "Reward 🏛 influence", min: -10000, max: 10000, step: 1 },
  "anomalies:reward.stability": { label: "Reward stability", min: -100, max: 100, step: 1 },
  "anomalies:reward.population": { label: "Reward population", min: -100, max: 100, step: 1 },
  "archetypes:aggressionMult": { label: "Aggression multiplier", min: 0, max: 10, step: 0.05 },
  "archetypes:fleetCapBonus": { label: "Fleet cap bonus", min: -20, max: 20, step: 1 },
  "archetypes:colonyCapBonus": { label: "Colony cap bonus", min: -20, max: 20, step: 1 },
  "archetypes:incomeBonus": { label: "Income bonus", min: -20, max: 20, step: 1 },
  "archetypes:raidBias": { label: "Raid bias", min: 0, max: 10, step: 0.05 },
  "archetypes:growthBias": { label: "Growth bias", min: 0, max: 10, step: 0.05 },
  "ethics:mineralMult": { label: "⛏ output multiplier", min: 0, max: 10, step: 0.05 },
  "ethics:researchMult": { label: "🔬 output multiplier", min: 0, max: 10, step: 0.05 },
  "ethics:influenceFlat": { label: "🏛 influence / turn", min: -100, max: 100, step: 1 },
  "planetTypes:weight": { label: "Roll weight", min: 0, max: 1000, step: 1 },
  "techs:cost": { label: "Research cost", min: 0, max: 10000, step: 1 },
  "techs:buildingLevel": { label: "Building level", min: 1, max: 20, step: 1 },
  "techs:statLevel": { label: "Stat level", min: 1, max: 20, step: 1 },
  "techs:radarBonus": { label: "Radar INTEL bonus", min: 0, max: 100, step: 1 },
  "techs:gateOps": { label: "Gate ops", min: 0, max: 100, step: 1 },
  "techs:tradeRoutes": { label: "Trade routes", min: 0, max: 100, step: 1 },
  "techs:influenceBonus": { label: "Influence / turn", min: -100, max: 100, step: 1 },
  "techs:strongholdAttack": { label: "Stronghold attack", min: 0, max: 100, step: 1 },
  "techs:strongholdHull": { label: "Stronghold hull", min: 0, max: 100, step: 1 },
  "techs:strongholdRadius": { label: "Stronghold range", min: 0, max: 10, step: 1 },
  "techs:requiresTechs": { label: "Prerequisite count", min: 0, max: 20, step: 1 },
  "techs:requiresTech": { addLabel: "ADD PREREQUISITE", minItems: 0, template: "" },
  "techs:requiresTech.*": { label: "Required tech id" },
  "techs:exclusive": { label: "Exclusive with tech id" }
};
