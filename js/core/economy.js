/* ============================================================
   ECONOMY — per-sector ledgers, planet breakdown and empire totals
   Energy and minerals are held by each sector: every colony, orbital
   structure and upkeep bill belongs to the sector it sits in. Research and
   influence are empire-wide and every sector feeds the same stockpile.
   getPlanetBreakdown() explains one colony, getSectorEconomy() one sector,
   getEconomy() the whole empire. Event drawing lives in
   core/event-engine.js; gate-linked transfers live in core/trade.js.

   Population maintenance is resolved by core/colony-economy.js. This file
   turns those reports into ledger lines, and it never lets a sector stock go
   below zero: a colony that cannot afford its maintenance spends what is
   there and reports lower happiness instead.
   ============================================================ */

function addEntry(list, label, amount, sub) {
  if (!amount) return;
  list.push({ label: label, amount: amount, sub: sub || "" });
}

function roundIncome(value) {
  return Math.round(value * 10) / 10;
}

function buildingWorkerSub(stat) {
  if (!stat.workersRequired) return "";
  const base = stat.workersAssigned + "/" + stat.workersRequired + " workers";
  if (stat.workersAssigned < stat.workersRequired) return base + " · understaffed";
  return base;
}

/* Every building carries its own level, so the ledger tells the player which
   refit the yield came from instead of assuming a researched tech applies. */
function buildingLevelSub(type, level) {
  if (!level || level <= 1) return "";
  const levelName = getBuildingLevelName(type, level);
  return "LVL " + level + (levelName ? " · " + levelName.toUpperCase() : "");
}

/* "⚙ 2 (+20%)" — the matching specialists that are multiplying this type's
   output. Only shown when at least one specialist is actually on a crew. */
function buildingSpecialistSub(stat) {
  if (!stat || !stat.specialistsAssigned) return "";
  const ids = SPECIALIZATION_ORDER.filter(function (id) {
    return id !== "worker" && stat.specialistCounts && stat.specialistCounts[id] > 0;
  });
  if (!ids.length) return "";
  const label = ids.map(function (id) {
    return getSpecializationDef(id).emoji + " " + stat.specialistCounts[id];
  }).join(" ");
  const bonus = Math.round((stat.specialistMultiplier - 1) * 100);
  return label + (bonus > 0 ? " · +" + bonus + "% output" : "");
}

function formatEconomic(value) {
  return formatAmount(Math.round(value * 100) / 100);
}

/* Local production for the planet screen and details. Production is
   staffed-facility output; upkeep is the standing colony overhead and the
   energy requested by the colony's maintenance policy. The population report
   also carries the actual spend, happiness and growth calculated for the
   current ledger. */
function getPlanetBreakdown(system, reportOverride) {
  const output = { energy: 0, minerals: 0, research: 0, influence: 0 };
  const counts = { mine: 0, power: 0, lab: 0, embassy: 0 };
  const typeStats = {};
  const workforce = getWorkforcePlan(system);
  const planByIndex = {};
  workforce.entries.forEach(function (entry) { planByIndex[entry.index] = entry; });
  let buildingUpkeep = 0;
  let builtCount = 0;
  const activeBuildings = [];
  let report = reportOverride;
  if (!report) {
    const allocations = system && system.sectorId != null
      ? getSectorColonyAllocations(system.sectorId)
      : null;
    report = allocations && allocations.byId[system.id]
      ? allocations.byId[system.id]
      : getColonyEconomy(system);
  }
  const populationEnergyUpkeep = report.energyRequested;
  const populationGroups = report.populationGroups || getColonySpecializations(system);
  const populationBlocks = report.populationBlocks || getPopulationBlockGrowthEntries(system, report.growthAmount);
  const populationBuildingCounts = getColonyPopulationBuildingCounts(system);

  if (system.colonized) {
    (system.slots || []).forEach(function (slot, index) {
      if (!slot) return;
      const planEntry = planByIndex[index];
      const level = getBuildingLevel(slot);
      const out = getBuildingOutput(slot.type, level);
      const upkeep = getBuildingUpkeep(slot.type);
      const ratio = !slot.underConstruction && planEntry ? planEntry.staffedRatio : 0;
      const multiplier = planEntry ? planEntry.specialistMultiplier || 1 : 1;
      const assigned = planEntry ? planEntry.workersAssigned : 0;
      const required = planEntry ? planEntry.workersRequired : getBuildingWorkers(slot.type, level);
      const minPopulation = planEntry ? planEntry.minPopulation : getBuildingMinPopulation(slot.type, level);
      activeBuildings.push({
        index: index,
        type: slot.type,
        level: level,
        levelName: getBuildingLevelName(slot.type, level),
        underConstruction: !!slot.underConstruction,
        eligible: planEntry ? planEntry.eligible : true,
        active: !slot.underConstruction && ratio > 0,
        workersRequired: required,
        workersAssigned: assigned,
        staffedRatio: ratio,
        specialistMultiplier: multiplier,
        specialistsAssigned: planEntry ? planEntry.specialistsAssigned || 0 : 0,
        specialistCounts: planEntry ? Object.assign({}, planEntry.specialistCounts) : {},
        minPopulation: minPopulation,
        output: out,
        upkeep: upkeep
      });
      if (slot.underConstruction) return;
      builtCount += 1;
      counts[slot.type] = (counts[slot.type] || 0) + 1;

      /* Completed buildings pay their energy upkeep even with no workers. */
      buildingUpkeep += upkeep;

      const stat = typeStats[slot.type] || {
        count: 0,
        level: 1,
        workersAssigned: 0,
        workersRequired: 0,
        specialistsAssigned: 0,
        specialistCounts: {},
        specialistMultiplier: 1,
        minPopulation: 0,
        blocked: 0,
        output: { energy: 0, minerals: 0, research: 0, influence: 0 }
      };
      stat.count += 1;
      stat.level = Math.max(stat.level || 1, level);
      stat.workersAssigned += assigned;
      stat.workersRequired += required;
      stat.specialistsAssigned += planEntry ? planEntry.specialistsAssigned || 0 : 0;
      SPECIALIZATION_ORDER.forEach(function (id) {
        stat.specialistCounts[id] += planEntry && planEntry.specialistCounts ? planEntry.specialistCounts[id] || 0 : 0;
      });
      stat.specialistMultiplier = Math.max(stat.specialistMultiplier, multiplier);
      stat.minPopulation = Math.max(stat.minPopulation || 0, minPopulation);
      if (!slot.underConstruction && planEntry && !planEntry.eligible) stat.blocked += 1;
      ["energy", "minerals", "research", "influence"].forEach(function (key) {
        const scaled = (out[key] || 0) * ratio * multiplier;
        stat.output[key] += scaled;
      });
      typeStats[slot.type] = stat;
    });
  }

  const sources = { energy: [], minerals: [], research: [], influence: [] };
  if (system.colonized && system.home) {
    addEntry(sources.energy, "Home capital", CONFIG.baseIncome.energy);
    addEntry(sources.minerals, "Home capital", CONFIG.baseIncome.minerals);
    addEntry(sources.research, "Home capital", CONFIG.baseIncome.research);
  }

  const sourceByType = {
    power: { key: "energy", label: "Power Plants" },
    mine: { key: "minerals", label: "Mines" },
    lab: { key: "research", label: "Labs" },
    embassy: { key: "influence", label: "Embassies" }
  };
  BUILDING_ORDER.forEach(function (type) {
    const stat = typeStats[type];
    const source = sourceByType[type];
    if (!stat || !source) return;
    const amount = stat.output[source.key] || 0;
    if (!amount) return;
    const sub = [buildingWorkerSub(stat), buildingSpecialistSub(stat), buildingLevelSub(type, stat.level)]
      .filter(Boolean).join(" · ");
    addEntry(sources[source.key], source.label + " ×" + stat.count, amount, sub);
  });

  Object.keys(report.production.resources).forEach(function (key) {
    if (key === "energy" || key === "minerals" || key === "research" || key === "influence") {
      output[key] = report.production.resources[key] || 0;
    }
  });

  const colonyUpkeep = system.colonized ? CONFIG.colonyEnergyUpkeep : 0;
  const upkeepItems = [];
  if (colonyUpkeep) addEntry(upkeepItems, "Colony overhead", colonyUpkeep);
  if (populationEnergyUpkeep) {
    addEntry(upkeepItems, "Population energy maintenance", populationEnergyUpkeep,
      report.request.energyPercent + "% funded · " + formatEconomic(report.energySpent) +
      " of " + formatEconomic(report.energyRequired) + " ⚡ supplied");
  }
  BUILDING_ORDER.forEach(function (type) {
    const count = counts[type] || 0;
    const upkeep = getBuildingUpkeep(type);
    if (count && upkeep) {
      addEntry(upkeepItems, BUILDINGS[type].name + " draw ×" + count, count * upkeep);
    }
  });

  /* The mineral ledger no longer carries population maintenance. The array
     stays for the resource sheet, which simply reports no housing bill. */
  const mineralUpkeepItems = [];
  const populationUpkeep = {
    energy: populationEnergyUpkeep,
    minerals: 0
  };
  const infrastructureUpkeep = colonyUpkeep + buildingUpkeep;

  return {
    output: output,
    sources: sources,
    counts: counts,
    typeStats: typeStats,
    activeBuildings: activeBuildings,
    builtCount: builtCount,
    population: report.population,
    populationGroups: populationGroups,
    populationBlocks: populationBlocks,
    populationBuildingCounts: populationBuildingCounts,
    workforce: workforce,
    colony: report,
    populationMaintenance: report,
    populationUpkeep: populationUpkeep,
    happiness: report.happiness,
    tier: report.tier,
    housingCapacity: report.housingCapacity,
    housingDeficit: report.housingDeficit,
    housingBonus: report.theaterBonus || 0,
    energyFulfillment: report.energyFulfillment,
    baseGrowthAmount: report.baseGrowthAmount,
    growthAmount: report.growthAmount,
    growthMultiplier: report.growthMultiplier,
    growthBlockedBy: report.growthBlockedBy,
    idleJobs: workforce.idleJobs,
    idleBuildings: workforce.idleBuildings,
    partialBuildings: workforce.partialBuildings,
    blockedBuildings: workforce.blockedBuildings,
    colonyUpkeep: colonyUpkeep,
    buildingUpkeep: buildingUpkeep,
    infrastructureUpkeep: infrastructureUpkeep,
    upkeep: infrastructureUpkeep + populationEnergyUpkeep,
    mineralUpkeep: 0,
    upkeepItems: upkeepItems,
    mineralUpkeepItems: mineralUpkeepItems,
    localNetEnergy: output.energy - (infrastructureUpkeep + populationEnergyUpkeep),
    localNetMinerals: output.minerals
  };
}

/* ---------- sector ledgers ---------- */

/* Energy and minerals are stored on the sector itself. Every sector is
   created with a ledger, but a defensive default keeps older states valid. */
function getSectorLedger(sectorId) {
  const sector = getSector(sectorId);
  if (!sector) return { energy: 0, minerals: 0 };
  if (!sector.economy) sector.economy = { energy: 0, minerals: 0 };
  return sector.economy;
}

function getSectorStock(sectorId, key) {
  const ledger = getSectorLedger(sectorId);
  return typeof ledger[key] === "number" && isFinite(ledger[key]) ? ledger[key] : 0;
}

/* A ledger is never allowed below zero. Turn upkeep and actions both call
   this path, so an overdraw becomes a shortfall in the caller instead of an
   invalid balance. */
function setSectorStock(sectorId, key, value) {
  const ledger = getSectorLedger(sectorId);
  const numeric = typeof value === "number" && isFinite(value) ? value : 0;
  ledger[key] = Math.max(0, numeric);
  return ledger[key];
}

function addSectorStock(sectorId, key, amount) {
  if (!amount) return getSectorStock(sectorId, key);
  return setSectorStock(sectorId, key, getSectorStock(sectorId, key) + amount);
}

function getSectorCarry(sectorId) {
  const sector = getSector(sectorId);
  if (!sector) return { energy: 0, minerals: 0 };
  if (!sector.carry) sector.carry = { energy: 0, minerals: 0 };
  return sector.carry;
}

function canSectorAfford(sectorId, cost) {
  const wanted = cost || {};
  if ((wanted.energy || 0) > getSectorStock(sectorId, "energy") + 1e-9) return false;
  if ((wanted.minerals || 0) > getSectorStock(sectorId, "minerals") + 1e-9) return false;
  return true;
}

/* Spend from one sector's ledger. Returns false and changes nothing when the
   sector cannot cover the cost. */
function spendSectorCost(sectorId, cost) {
  const wanted = cost || {};
  if (!canSectorAfford(sectorId, wanted)) return false;
  if (wanted.energy) addSectorStock(sectorId, "energy", -wanted.energy);
  if (wanted.minerals) addSectorStock(sectorId, "minerals", -wanted.minerals);
  return true;
}

/* Costs belong to the sector where the action happens. When no sector is
   known (a stray event) the current sector pays. */
function getEconomySectorId() {
  if (!state || !state.galaxy) return null;
  const sector = getSector(state.ui ? state.ui.activeSector : null);
  if (sector) return sector.id;
  const home = state.systems ? state.systems.find(function (system) { return system.home; }) : null;
  return home ? home.sectorId : (state.galaxy.sectors[0] ? state.galaxy.sectors[0].id : null);
}

/* Sectors whose infrastructure bill will not be covered once this turn's
   population maintenance has left the ledger. The maintenance itself is not
   a deficit: a colony that cannot fully fund it loses happiness, not the
   empire's stability. The check mirrors paySectorUpkeep(), so the stability
   sheet forecasts the same penalty the turn will charge. */
function getSectorsInDeficit() {
  if (!state || !state.galaxy) return [];
  return state.galaxy.sectors.filter(function (sector) {
    const due = Math.max(0, getSectorEconomy(sector.id).infrastructureUpkeep || 0);
    if (due <= 0) return false;
    const allocation = getSectorColonyAllocations(sector.id);
    const remaining = Math.max(0, allocation.energy.available - allocation.energy.spent);
    return remaining + 1e-9 < due;
  });
}

/* ---------- stability ----------
   Stability is a moving average of the empire's mood. Each turn it keeps
   'drag' of its value and takes the rest from the population-weighted
   happiness of every colony, then takes the one-off infrastructure penalty.
   The projection is pure so the stability sheet can explain the next turn
   before the player ends it. */

function getStabilityConfig() {
  const cfg = (CONFIG && CONFIG.stability) || {};
  const numberOr = function (value, fallback) {
    return typeof value === "number" && isFinite(value) ? value : fallback;
  };
  const drag = clamp(numberOr(cfg.drag, 0.7), 0, 1);
  return {
    start: numberOr(cfg.start, 70),
    drag: drag,
    weight: 1 - drag,
    lowThreshold: numberOr(cfg.lowThreshold, 30),
    energyDeficitPenalty: Math.max(0, numberOr(cfg.energyDeficitPenalty, 2))
  };
}

/* One entry per colony for the sheet: the report the turn would use, with
   the colony's name attached. Only colonized player worlds are in the
   allocation, so rival colonies never pull the empire's mood. */
function getStabilityColonySources() {
  const sources = [];
  if (!state || !state.galaxy) return sources;
  state.galaxy.sectors.forEach(function (sector) {
    const allocation = getSectorColonyAllocations(sector.id);
    Object.keys(allocation.byId).forEach(function (systemId) {
      const system = getSystem(systemId);
      const report = allocation.byId[systemId];
      sources.push({
        systemId: systemId,
        name: system ? system.name : systemId,
        population: report.population,
        happiness: report.happiness
      });
    });
  });
  return sources;
}

/* The happiness target behind the drag. A resolved maintenance summary is
   reused when the turn pipeline supplies one; without it every colony is
   measured against the live ledger, which is what the sheet previews. */
function getStabilityTarget(maintenance) {
  if (maintenance && Array.isArray(maintenance.sectors)) {
    const reports = [];
    maintenance.sectors.forEach(function (allocation) {
      (allocation.systems || []).forEach(function (report) { reports.push(report); });
    });
    return summarizeColonyHappiness(reports);
  }
  return summarizeColonyHappiness(getStabilityColonySources());
}

/* Where stability stands, where the colonies pull it and what the next turn
   would make of it. Pure: the sheet and the turn pipeline share this math. */
function getStabilityProjection(maintenance, deficit) {
  const cfg = getStabilityConfig();
  const current = clamp(Number(state && state.stability) || 0, 0, 100);
  const target = getStabilityTarget(maintenance);
  const blended = target.happiness === null
    ? current
    : clamp(cfg.drag * current + cfg.weight * target.happiness, 0, 100);
  const penalty = deficit ? cfg.energyDeficitPenalty : 0;
  const next = clamp(blended - penalty, 0, 100);
  return {
    current: current,
    drag: cfg.drag,
    weight: cfg.weight,
    target: target.happiness,
    targetPopulation: target.population,
    targetColonies: target.colonies,
    contributions: target.contributions,
    blend: blended,
    penalty: penalty,
    next: next
  };
}

/* The turn step. A result the topbar would round to 0 is stored as 0, so the
   usual stability check ends the run instead of leaving a faint pulse. */
function advanceStability(maintenance, options) {
  const projection = getStabilityProjection(maintenance, !!(options && options.deficit));
  state.stability = projection.next < 0.5 ? 0 : projection.next;
  return projection;
}

/* The research directorate draws its upkeep from the capital's sector grid. */
function getCapitalSectorId() {
  if (!state || !state.systems) return null;
  const home = state.systems.find(function (system) { return system.home; });
  return home ? home.sectorId : null;
}

/* ---------- per-sector economy ---------- */

/* Everything that answers 'what does this sector earn and spend?'. */
function getSectorEconomy(sectorId) {
  const sector = getSector(sectorId);
  const counts = { mine: 0, power: 0, lab: 0, embassy: 0 };
  const raw = { energy: 0, minerals: 0, research: 0, influence: 0 };
  const sources = { energy: [], minerals: [], research: [], influence: [] };
  const upkeepItems = [];
  const mineralUpkeepItems = [];
  const planets = [];
  let colonyCount = 0;
  let colonyUpkeep = 0;
  let buildingUpkeep = 0;
  let populationUpkeepEnergy = 0;
  let populationEnergySpent = 0;
  let happinessTotal = 0;
  let growthTotal = 0;
  let population = 0;
  let housingCapacity = 0;
  let builtCount = 0;
  let idleJobs = 0;
  let idleBuildings = 0;
  let blockedBuildings = 0;
  const allocations = sector ? getSectorColonyAllocations(sector.id) : null;

  if (sector) {
    getSectorSystems(sector.id).forEach(function (system) {
      if (!system.colonized) return;
      colonyCount += 1;
      const planet = getPlanetBreakdown(system, allocations ? allocations.byId[system.id] : null);
      planets.push({ system: system, planet: planet });
      counts.mine += planet.counts.mine;
      counts.power += planet.counts.power;
      counts.lab += planet.counts.lab;
      counts.embassy += planet.counts.embassy;
      raw.energy += planet.output.energy;
      raw.minerals += planet.output.minerals;
      raw.research += planet.output.research;
      raw.influence += planet.output.influence;
      colonyUpkeep += planet.colonyUpkeep;
      buildingUpkeep += planet.buildingUpkeep;
      populationUpkeepEnergy += planet.populationUpkeep.energy;
      populationEnergySpent += planet.populationMaintenance.energySpent;
      happinessTotal += planet.populationMaintenance.happiness;
      growthTotal += planet.populationMaintenance.growthAmount;
      population += planet.population;
      housingCapacity += planet.housingCapacity;
      builtCount += planet.builtCount;
      idleJobs += planet.idleJobs;
      idleBuildings += planet.idleBuildings;
      blockedBuildings += planet.blockedBuildings;
    });
  }

  /* Orbital works pay upkeep in the sector that hosts them. */
  const structureCounts = {};
  if (sector) {
    Object.keys(sector.structures || {}).forEach(function (key) {
      const structure = sector.structures[key];
      if (!structure || structure.underConstruction) return;
      if (!isPlayerStructure(structure)) return;
      const def = STRUCTURE_TYPES[structure.type];
      if (!def || !def.energyUpkeep) return;
      structureCounts[structure.type] = (structureCounts[structure.type] || 0) + 1;
    });
  }
  let structureUpkeep = 0;
  STRUCTURE_ORDER.forEach(function (type) {
    const count = structureCounts[type] || 0;
    const def = STRUCTURE_TYPES[type];
    if (!count || !def || !def.energyUpkeep) return;
    const amount = count * def.energyUpkeep;
    structureUpkeep += amount;
    addEntry(upkeepItems, def.name + " ×" + count, amount);
  });

  /* The research directorate sits in the capital sector. */
  const researchUpkeep = sector && sector.id === getCapitalSectorId() && state.tech.active
    ? getTechEnergyUpkeep(state.tech.active)
    : 0;
  if (researchUpkeep) {
    addEntry(upkeepItems, "Research: " + TECHS[state.tech.active].name, researchUpkeep);
  }

  if (colonyUpkeep) addEntry(upkeepItems, "Colony overhead ×" + colonyCount, colonyUpkeep);
  if (populationUpkeepEnergy) {
    addEntry(upkeepItems, "Population energy maintenance ×" + colonyCount, populationUpkeepEnergy,
      populationEnergySpent < populationUpkeepEnergy
        ? "Short of " + formatEconomic(populationUpkeepEnergy - populationEnergySpent) + " ⚡"
        : "");
  }
  BUILDING_ORDER.forEach(function (type) {
    const count = counts[type] || 0;
    const upkeep = getBuildingUpkeep(type);
    if (count && upkeep) {
      addEntry(upkeepItems, BUILDINGS[type].name + " draw ×" + count, count * upkeep);
    }
  });
  /* Housing is a building output now, so no mineral line is added here. The
     mineralUpkeepItems array stays for the resource sheet's empty state. */

  /* Per-colony source rows, so the resource sheet can name the world. */
  planets.forEach(function (entry) {
    ["energy", "minerals", "research", "influence"].forEach(function (key) {
      (entry.planet.sources[key] || []).forEach(function (source) {
        sources[key].push({
          label: entry.system.name + " · " + source.label,
          amount: source.amount,
          sub: source.sub
        });
      });
    });
  });

  const ethic = getEthic();
  const mineralMult = ethic && ethic.mineralMult ? ethic.mineralMult : 1;
  const researchMult = ethic && ethic.researchMult ? ethic.researchMult : 1;

  const income = {
    energy: roundIncome(raw.energy),
    minerals: roundIncome(raw.minerals * mineralMult),
    research: roundIncome(raw.research * researchMult),
    influence: roundIncome(raw.influence)
  };
  const infrastructureUpkeep = colonyUpkeep + buildingUpkeep + structureUpkeep + researchUpkeep;
  const upkeep = infrastructureUpkeep + populationUpkeepEnergy;
  const mineralUpkeep = 0;
  const tradeFlow = sector ? getSectorTradeFlow(sector.id) : {
    in: { energy: 0, minerals: 0 },
    out: { energy: 0, minerals: 0 },
    entries: []
  };
  const net = {
    energy: roundIncome(income.energy - upkeep + tradeFlow.in.energy - tradeFlow.out.energy),
    minerals: roundIncome(income.minerals - mineralUpkeep + tradeFlow.in.minerals - tradeFlow.out.minerals)
  };

  const mineralMods = [];
  if (mineralMult !== 1) mineralMods.push({ label: "Militarist doctrine", mult: mineralMult });
  const researchMods = [];
  if (researchMult !== 1) researchMods.push({ label: "Xenophile doctrine", mult: researchMult });
  const energyMods = [];
  const influenceMods = [];

  const strongholdCount = structureCounts.stronghold || 0;
  const strongholdUpkeep = strongholdCount * ((STRUCTURE_TYPES.stronghold && STRUCTURE_TYPES.stronghold.energyUpkeep) || 0);
  const tradeCenterCount = structureCounts.trading || 0;
  const tradeCenterUpkeep = tradeCenterCount * ((STRUCTURE_TYPES.trading && STRUCTURE_TYPES.trading.energyUpkeep) || 0);
  const populationMaintenance = {
    colonies: colonyCount,
    energyRequested: populationUpkeepEnergy,
    energySpent: populationEnergySpent,
    mineralsRequested: 0,
    mineralsSpent: 0,
    happiness: colonyCount ? happinessTotal / colonyCount : 0,
    growth: growthTotal,
    shortfallEnergy: Math.max(0, populationUpkeepEnergy - populationEnergySpent),
    shortfallMinerals: 0
  };

  return {
    sector: sector,
    sectorId: sector ? sector.id : sectorId,
    colonyCount: colonyCount,
    counts: counts,
    builtCount: builtCount,
    population: population,
    housingCapacity: housingCapacity,
    idleJobs: idleJobs,
    idleBuildings: idleBuildings,
    blockedBuildings: blockedBuildings,
    planets: planets,
    raw: raw,
    income: income,
    upkeep: upkeep,
    upkeepItems: upkeepItems,
    colonyUpkeep: colonyUpkeep,
    buildingUpkeep: buildingUpkeep,
    infrastructureUpkeep: infrastructureUpkeep,
    populationUpkeepEnergy: populationUpkeepEnergy,
    populationUpkeepMinerals: 0,
    populationMaintenance: populationMaintenance,
    structureUpkeep: structureUpkeep,
    strongholdCount: strongholdCount,
    strongholdUpkeep: strongholdUpkeep,
    tradeCenterCount: tradeCenterCount,
    tradeCenterUpkeep: tradeCenterUpkeep,
    researchUpkeep: researchUpkeep,
    mineralUpkeep: mineralUpkeep,
    mineralUpkeepItems: mineralUpkeepItems,
    trade: tradeFlow,
    net: net,
    sources: sources,
    mineralMult: mineralMult,
    researchMult: researchMult,
    mods: {
      energy: energyMods,
      minerals: mineralMods,
      research: researchMods,
      influence: influenceMods
    }
  };
}

/* Empire-wide output. Research and influence are summed across every sector
   into one stockpile; energy and minerals stay local but the ledger view
   totals them. This powers the topbar, the empire tab and the sheets. */
function getEconomy() {
  const sectors = state.galaxy ? state.galaxy.sectors.map(function (sector) {
    return getSectorEconomy(sector.id);
  }) : [];

  const counts = { mine: 0, power: 0, lab: 0, embassy: 0 };
  const raw = { energy: 0, minerals: 0, research: 0, influence: 0 };
  const income = { energy: 0, minerals: 0, research: 0, influence: 0 };
  const sources = { energy: [], minerals: [], research: [], influence: [] };
  const upkeepItems = [];
  const mineralUpkeepItems = [];
  let colonyCount = 0;
  let colonyUpkeep = 0;
  let buildingUpkeep = 0;
  let infrastructureUpkeep = 0;
  let structureUpkeep = 0;
  let researchUpkeep = 0;
  let populationUpkeepEnergy = 0;
  let mineralUpkeep = 0;
  let populationEnergySpent = 0;
  let happinessTotal = 0;
  let growthTotal = 0;
  let strongholdCount = 0;
  let strongholdUpkeep = 0;
  let tradeCenterCount = 0;
  let tradeCenterUpkeep = 0;
  let population = 0;
  let housingCapacity = 0;
  let builtCount = 0;
  let idleJobs = 0;
  let idleBuildings = 0;
  let blockedBuildings = 0;
  let netEnergy = 0;
  let netMinerals = 0;

  sectors.forEach(function (sectorEcon) {
    const sectorName = sectorEcon.sector ? sectorEcon.sector.name : sectorEcon.sectorId;
    colonyCount += sectorEcon.colonyCount;
    ["mine", "power", "lab", "embassy"].forEach(function (key) {
      counts[key] += sectorEcon.counts[key];
    });
    ["energy", "minerals", "research", "influence"].forEach(function (key) {
      raw[key] += sectorEcon.raw[key];
      income[key] += sectorEcon.income[key];
      (sectorEcon.sources[key] || []).forEach(function (source) {
        sources[key].push({
          label: sectorName + " · " + source.label,
          amount: source.amount,
          sub: source.sub
        });
      });
    });
    sectorEcon.upkeepItems.forEach(function (item) {
      upkeepItems.push({ label: sectorName + " · " + item.label, amount: item.amount });
    });
    (sectorEcon.mineralUpkeepItems || []).forEach(function (item) {
      mineralUpkeepItems.push({ label: sectorName + " · " + item.label, amount: item.amount });
    });
    colonyUpkeep += sectorEcon.colonyUpkeep;
    buildingUpkeep += sectorEcon.buildingUpkeep;
    infrastructureUpkeep += sectorEcon.infrastructureUpkeep;
    populationUpkeepEnergy += sectorEcon.populationUpkeepEnergy;
    mineralUpkeep += sectorEcon.mineralUpkeep;
    populationEnergySpent += sectorEcon.populationMaintenance.energySpent;
    happinessTotal += sectorEcon.populationMaintenance.happiness * sectorEcon.colonyCount;
    growthTotal += sectorEcon.populationMaintenance.growth;
    structureUpkeep += sectorEcon.structureUpkeep;
    researchUpkeep += sectorEcon.researchUpkeep;
    strongholdCount += sectorEcon.strongholdCount;
    strongholdUpkeep += sectorEcon.strongholdUpkeep;
    tradeCenterCount += sectorEcon.tradeCenterCount;
    tradeCenterUpkeep += sectorEcon.tradeCenterUpkeep;
    population += sectorEcon.population;
    housingCapacity += sectorEcon.housingCapacity;
    builtCount += sectorEcon.builtCount;
    idleJobs += sectorEcon.idleJobs;
    idleBuildings += sectorEcon.idleBuildings;
    blockedBuildings += sectorEcon.blockedBuildings;
    netEnergy += sectorEcon.net.energy;
    netMinerals += sectorEcon.net.minerals;
  });

  /* Influence is empire-wide: a baseline, doctrines and tech, plus every
     Embassy in every sector. */
  const influenceSources = [];
  addEntry(influenceSources, "Imperial baseline", CONFIG.baseIncome.influence);
  const ethic = getEthic();
  if (ethic && ethic.influenceFlat) {
    addEntry(influenceSources, ethic.name + " doctrine", ethic.influenceFlat);
  }
  if (hasTech("diplomacyNetwork")) {
    addEntry(influenceSources, "Diplomacy Network", TECHS.diplomacyNetwork.influenceBonus);
  }
  sectors.forEach(function (sectorEcon) {
    (sectorEcon.sources.influence || []).forEach(function (source) {
      addEntry(influenceSources, source.label, source.amount, source.sub);
    });
  });
  sources.influence = influenceSources;
  const rawInfluence = raw.influence + CONFIG.baseIncome.influence +
    (ethic && ethic.influenceFlat ? ethic.influenceFlat : 0) +
    (hasTech("diplomacyNetwork") ? TECHS.diplomacyNetwork.influenceBonus : 0);
  income.influence = roundIncome(rawInfluence);

  /* A research agreement adds a share of the empire's own output. It is read
     here, once, so the ledger, the topbar and the income line report the same
     bonus, and the source line names the power whose laboratories paid. */
  if (typeof getResearchTreatyBonus === "function") {
    const treaty = getResearchTreatyBonus();
    const base = income.research;
    if (treaty.share > 0 && base > 0) {
      treaty.empires.forEach(function (partner) {
        const bonus = Math.round(base * treaty.share);
        if (bonus <= 0) return;
        addEntry(sources.research, "Research agreement · " + partner.name, bonus);
        income.research += bonus;
      });
    }
  }

  const upkeep = infrastructureUpkeep + populationUpkeepEnergy;
  income.energy = roundIncome(income.energy);
  income.minerals = roundIncome(income.minerals);
  income.research = roundIncome(income.research);
  netEnergy = roundIncome(netEnergy);
  netMinerals = roundIncome(netMinerals);

  const trade = getTradeSummary();

  const mineralMods = [];
  const mineralMult = ethic && ethic.mineralMult ? ethic.mineralMult : 1;
  if (mineralMult !== 1) mineralMods.push({ label: "Militarist doctrine", mult: mineralMult });

  const researchMods = [];
  const researchMult = ethic && ethic.researchMult ? ethic.researchMult : 1;
  if (researchMult !== 1) researchMods.push({ label: "Xenophile doctrine", mult: researchMult });
  const energyMods = [];
  const influenceMods = [];
  const populationMaintenance = {
    colonies: colonyCount,
    energyRequested: populationUpkeepEnergy,
    energySpent: populationEnergySpent,
    mineralsRequested: 0,
    mineralsSpent: 0,
    happiness: colonyCount ? happinessTotal / colonyCount : 0,
    growth: growthTotal,
    shortfallEnergy: Math.max(0, populationUpkeepEnergy - populationEnergySpent),
    shortfallMinerals: 0
  };

  return {
    sectors: sectors,
    trade: trade,
    colonyCount: colonyCount,
    counts: counts,
    builtCount: builtCount,
    population: population,
    housingCapacity: housingCapacity,
    idleJobs: idleJobs,
    idleBuildings: idleBuildings,
    blockedBuildings: blockedBuildings,
    strongholdCount: strongholdCount,
    strongholdUpkeep: strongholdUpkeep,
    tradeCenterCount: tradeCenterCount,
    tradeCenterUpkeep: tradeCenterUpkeep,
    structureUpkeep: structureUpkeep,
    researchUpkeep: researchUpkeep,
    colonyUpkeep: colonyUpkeep,
    buildingUpkeep: buildingUpkeep,
    infrastructureUpkeep: infrastructureUpkeep,
    populationUpkeepEnergy: populationUpkeepEnergy,
    mineralUpkeep: mineralUpkeep,
    mineralUpkeepItems: mineralUpkeepItems,
    populationMaintenance: populationMaintenance,
    raw: raw,
    income: income,
    netEnergy: netEnergy,
    netMinerals: netMinerals,
    upkeep: upkeep,
    sources: sources,
    upkeepItems: upkeepItems,
    net: { energy: netEnergy, minerals: netMinerals },
    mods: {
      minerals: mineralMods,
      research: researchMods,
      energy: energyMods,
      influence: influenceMods
    },
    mineralMult: mineralMult,
    researchMult: researchMult
  };
}

/* ---------- income application ---------- */

/* Fractional output is banked per sector, so a half-staffed mine pays a
   whole mineral every other turn instead of losing the fraction. */
function applySectorIncome(sectorId, key, amount) {
  if (key !== "energy" && key !== "minerals") return 0;
  const carry = getSectorCarry(sectorId);
  const total = amount + (carry[key] || 0);
  const gain = Math.floor(total + 1e-9);
  carry[key] = Math.max(0, total - gain);
  addSectorStock(sectorId, key, gain);
  return gain;
}

/* Empire-wide income for research and influence. Energy and minerals are
   routed to the sector ledger so the old call sites keep working. */
function applyResourceIncome(key, amount) {
  if (key === "energy" || key === "minerals") {
    return applySectorIncome(getEconomySectorId(), key, amount);
  }
  if (!state.resourceCarry) state.resourceCarry = { research: 0, influence: 0 };
  const carry = state.resourceCarry[key] || 0;
  const total = amount + carry;
  const gain = Math.floor(total + 1e-9);
  state.resourceCarry[key] = Math.max(0, total - gain);
  state.resources[key] = Math.max(0, (state.resources[key] || 0) + gain);
  return gain;
}

/* Snapshot used by the topbar and the end-of-turn number animation: local
   energy and minerals, empire-wide research and influence. */
function getDisplayResources() {
  const sectorId = getEconomySectorId();
  return {
    energy: sectorId ? getSectorStock(sectorId, "energy") : 0,
    minerals: sectorId ? getSectorStock(sectorId, "minerals") : 0,
    research: state.resources.research || 0,
    influence: state.resources.influence || 0
  };
}
