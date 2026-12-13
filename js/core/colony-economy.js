/* ============================================================
   COLONY ECONOMY — population, maintenance, housing and chance growth
   This module owns the formulas, not the UI. Every economic parameter comes
   from CONFIG.economy, so balancing is a data edit.

   The turn order is deliberately separated into three pure stages:
     1. production   — getColonyProduction() sums staffed facility output,
                       including the bonus every matching specialist adds.
     2. consumption  — getSectorColonyAllocations() shares the sector ledger
                       between colonies and computes the energy spent on
                       population. Housing is no longer bought with minerals;
                       it comes from completed population buildings.
     3. growth       — getPopulationGrowthForHappiness() turns happiness into
                       the expected number of new people X. applyColonyGrowth()
                       then rolls every population block's housing share of X
                       against its own sampling bag.

   Maintenance is requested as a percentage of the full energy requirement. A
   colony can never overdraw its sector: the allocation is capped by the stock
   on hand, and the shortfall shows up as lower energy fulfillment, never as a
   negative resource balance.

   Sampling without replacement: every population building owns a bag of
   samplingBagSize units. A roll draws one unit from the bag and removes it; a
   success adds one person of that building's specialization and refills the
   bag, so a 15% block succeeds exactly 15 times out of every 100 rolls instead
   of drifting on independent coin flips.
   ============================================================ */

function getEconomyConfig() {
  const cfg = (CONFIG && CONFIG.economy) || {};
  const population = cfg.population || {};
  const maintenance = cfg.maintenance || {};
  const facilities = cfg.facilities || {};
  const levels = Array.isArray(facilities.levels) && facilities.levels.length
    ? facilities.levels
    : [{ level: 1, name: "Primitive", minPopulation: 3, workers: 4, output: 8 }];
  const numberOr = function (value, fallback) {
    return typeof value === "number" && isFinite(value) ? value : fallback;
  };
  const workforce = cfg.workforce || {};
  const fallbackStrategies = [
    { id: "roundRobin", label: "ROUND ROBIN", description: "Share workers across every eligible facility, one at a time." },
    { id: "greedy", label: "GREEDY", description: "Fill the earliest facility slots first." }
  ];
  const workerStrategies = (Array.isArray(workforce.strategies) ? workforce.strategies : [])
    .filter(function (entry) { return entry && typeof entry.id === "string" && entry.id; })
    .map(function (entry) {
      return {
        id: entry.id,
        label: typeof entry.label === "string" && entry.label ? entry.label : entry.id.toUpperCase(),
        description: typeof entry.description === "string" ? entry.description : ""
      };
    });
  if (!workerStrategies.length) workerStrategies.push.apply(workerStrategies, fallbackStrategies);
  const requestedStrategy = workforce.defaultStrategy;
  const defaultWorkerStrategy = workerStrategies.some(function (entry) { return entry.id === requestedStrategy; })
    ? requestedStrategy
    : workerStrategies[0].id;
  const startingPopulationBuildings = Array.isArray(cfg.startingPopulationBuildings)
    ? cfg.startingPopulationBuildings.filter(function (type) { return typeof type === "string" && type; })
    : ["housing"];
  return {
    workerStrategies: workerStrategies,
    defaultWorkerStrategy: defaultWorkerStrategy,
    startingFacilities: Array.isArray(cfg.startingFacilities)
      ? cfg.startingFacilities.map(function (entry) {
          if (typeof entry === "string") return { type: entry, level: 1 };
          if (!entry || typeof entry.type !== "string") return null;
          return { type: entry.type, level: Math.max(1, Math.floor(numberOr(entry.level, 1))) };
        }).filter(Boolean)
      : [{ type: "power", level: 1 }, { type: "mine", level: 1 }],
    startingPopulationBuildings: startingPopulationBuildings.length ? startingPopulationBuildings : ["housing"],
    startingPopulation: {
      home: Math.max(0, Math.floor(numberOr(cfg.startingPopulation && cfg.startingPopulation.home, 3))),
      colony: Math.max(0, Math.floor(numberOr(cfg.startingPopulation && cfg.startingPopulation.colony, 5)))
    },
    growthRate: Math.max(0, numberOr(population.baseGrowthRate, 0.05)),
    energyExponent: numberOr(population.energyExponent, 1.1),
    happinessMax: Math.max(1, numberOr(population.happinessMax, 100)),
    samplingBagSize: Math.max(1, Math.floor(numberOr(population.samplingBagSize, 100))),
    minPercent: numberOr(maintenance.minPercent, 0),
    maxPercent: Math.max(100, numberOr(maintenance.maxPercent, 200)),
    maxGrowthMultiplier: Math.max(1, numberOr(maintenance.growthMultiplierMax, 2)),
    stepPercent: Math.max(1, numberOr(maintenance.stepPercent, 10)),
    defaultEnergyPercent: numberOr(maintenance.defaultEnergyPercent, 100),
    tiers: Array.isArray(cfg.happinessTiers) && cfg.happinessTiers.length
      ? cfg.happinessTiers
      : [{ id: "miserable", label: "MISERABLE", min: 0 }],
    facilityLevels: levels
  };
}

function getColonyPopulation(system) {
  const raw = system && typeof system.population === "number" && isFinite(system.population)
    ? system.population
    : 0;
  return Math.max(0, Math.floor(raw));
}

/* E_required = P ^ energyExponent */
function getPopulationEnergyRequirement(population) {
  const cfg = getEconomyConfig();
  const p = Math.max(0, Number(population) || 0);
  return Math.pow(p, cfg.energyExponent);
}

/* Standing maintenance is a percentage of the full energy requirement. The
   object is created lazily and clamped on read so generated, restored or
   hand-built systems always report a valid policy. Only energy remains: the
   old minerals axis was the housing investment and is retired. */
function getColonyMaintenancePolicy(system) {
  const cfg = getEconomyConfig();
  if (!system || typeof system !== "object") {
    return { energy: cfg.defaultEnergyPercent };
  }
  if (!system.maintenance || typeof system.maintenance !== "object") {
    system.maintenance = { energy: cfg.defaultEnergyPercent };
  }
  const policy = system.maintenance;
  const raw = typeof policy.energy === "number" && isFinite(policy.energy)
    ? policy.energy
    : cfg.defaultEnergyPercent;
  policy.energy = clamp(Math.round(raw), cfg.minPercent, cfg.maxPercent);
  return policy;
}

/* The required and requested energy for one colony. */
function getColonyMaintenanceRequest(system) {
  const population = getColonyPopulation(system);
  const policy = getColonyMaintenancePolicy(system);
  const cfg = getEconomyConfig();
  const energyRequired = getPopulationEnergyRequirement(population);
  return {
    population: population,
    energyRequired: energyRequired,
    energyPercent: policy.energy,
    energyRequested: energyRequired * (policy.energy / 100),
    energyFullPercent: cfg.maxPercent
  };
}

function getHappinessTier(happiness) {
  const tiers = getEconomyConfig().tiers;
  for (let i = 0; i < tiers.length; i += 1) {
    if (typeof tiers[i].min !== "number" || happiness >= tiers[i].min) return tiers[i];
  }
  return tiers[tiers.length - 1];
}

/* F = clamp(F_max × min(1, G) × max(0, 1 − h) + theaterBonus, 0, F_max).
   Housing capacity comes from completed population buildings. Excess energy
   stops at the formula's ceiling instead of creating a bonus; the extra energy
   is spent on the growth multiplier instead (see below). */
function getColonyHappiness(energySpent, population, housingCapacity, happinessBonus) {
  const cfg = getEconomyConfig();
  const p = Math.max(0, Number(population) || 0);
  const energyRequired = getPopulationEnergyRequirement(p);
  const housing = Math.max(0, Number(housingCapacity) || 0);
  const rawHousingDeficit = Math.max(0, p - housing);
  /* Float pow() can leave a funded colony a hair short of P. Treat that as
     full housing instead of shaving a fraction off every happy colony. */
  const housingDeficit = rawHousingDeficit > 1e-9 ? rawHousingDeficit : 0;
  const normalizedHousingDeficit = p > 0 ? housingDeficit / p : 0;
  const spentEnergy = Math.max(0, Number(energySpent) || 0);
  const energyFulfillment = energyRequired > 0
    ? (spentEnergy >= energyRequired - 1e-9 ? 1 : spentEnergy / energyRequired)
    : 1;
  const baseHappiness = cfg.happinessMax *
    Math.min(1, Math.max(0, energyFulfillment)) *
    Math.max(0, 1 - normalizedHousingDeficit);
  const bonus = Math.max(0, Number(happinessBonus) || 0);
  const happiness = clamp(baseHappiness + bonus, 0, cfg.happinessMax);
  return {
    population: p,
    energyRequired: energyRequired,
    energySpent: spentEnergy,
    energyFulfillment: energyFulfillment,
    housingCapacity: housing,
    housingDeficit: housingDeficit,
    normalizedHousingDeficit: normalizedHousingDeficit,
    theaterBonus: bonus,
    baseHappiness: baseHappiness,
    happiness: happiness,
    tier: getHappinessTier(happiness)
  };
}

/* X = P × base_growth_rate × (F / happinessMax). This is the expected number
   of new people next turn; applyColonyGrowth() turns it into block rolls. */
function getPopulationGrowthForHappiness(population, happiness) {
  const cfg = getEconomyConfig();
  const p = Math.max(0, Number(population) || 0);
  const f = clamp(Number(happiness) || 0, 0, cfg.happinessMax);
  return p * cfg.growthRate * (f / cfg.happinessMax);
}

/* Population-weighted happiness across a set of colony reports. This is the
   'felicità' signal the empire's stability drags toward: a 20-person colony
   counts four times as much as a 5-person one, so one big unhappy world can
   outweigh several small content ones. Colonies with no population carry no
   weight; with no people at all the weighted value is null and the caller
   holds stability instead of dividing by zero. */
function summarizeColonyHappiness(sources) {
  const cfg = getEconomyConfig();
  const list = Array.isArray(sources) ? sources.filter(Boolean) : [];
  const contributions = [];
  let weightedTotal = 0;
  let population = 0;
  list.forEach(function (source) {
    const p = Math.max(0, Number(source.population) || 0);
    if (p <= 0) return;
    const happiness = clamp(Number(source.happiness) || 0, 0, cfg.happinessMax);
    weightedTotal += happiness * p;
    population += p;
    contributions.push({
      id: source.id || source.systemId || null,
      name: source.name || null,
      population: p,
      happiness: happiness,
      share: 0
    });
  });
  contributions.forEach(function (entry) {
    entry.share = population > 0 ? entry.population / population : 0;
  });
  return {
    happiness: population > 0 ? weightedTotal / population : null,
    population: population,
    colonies: contributions.length,
    contributions: contributions
  };
}

/* Extra energy above 100% does not raise happiness (that is capped at 100),
   but it accelerates growth. At maintenance maxPercent the multiplier reaches
   growthMultiplierMax. The percentage is based on what was actually spent, so
   a sector that cannot fund the request does not get the bonus. */
function getMaintenanceGrowthMultiplier(energySpent, population) {
  const cfg = getEconomyConfig();
  const p = Math.max(0, Number(population) || 0);
  const maxBonus = cfg.maxGrowthMultiplier - 1;
  const maxOver = Math.max(0, cfg.maxPercent / 100 - 1);
  if (p <= 0 || maxBonus <= 0 || maxOver <= 0) return 1;
  const energyRequired = getPopulationEnergyRequirement(p);
  const overEnergy = energyRequired > 0
    ? Math.max(0, Math.max(0, energySpent) / energyRequired - 1)
    : 0;
  return clamp(1 + (overEnergy / maxOver) * maxBonus, 1, cfg.maxGrowthMultiplier);
}

/* One row per completed population building: its housing share of X, the
   guaranteed whole people and the fractional chance that is rolled against its
   own bag. The Theater has zero housing, so it never grows anybody. */
function getPopulationBlockGrowthEntries(system, growthAmount) {
  const housingCapacity = getColonyHousingCapacity(system);
  const expected = Math.max(0, Number(growthAmount) || 0);
  const entries = [];
  getPopulationBlocks(system).forEach(function (block, index) {
    if (!block) return;
    const def = getPopulationBuildingDef(block.type);
    if (!def) return;
    const region = getPopulationBlockRegion(system, index);
    const housing = getPopulationBlockHousing(system, index);
    /* A construction site houses nobody and rolls nothing until it completes. */
    const share = !block.underConstruction && housingCapacity > 0 ? housing / housingCapacity : 0;
    const blockExpected = expected * share;
    const whole = Math.floor(blockExpected + 1e-9);
    const chance = clamp(blockExpected - whole, 0, 1);
    entries.push({
      index: index,
      type: block.type,
      name: def.name,
      emoji: def.emoji,
      housing: housing,
      baseHousing: getBuildingHousing(block.type),
      regionX: region ? region.x : null,
      regionY: region ? region.y : null,
      regionType: region ? region.type : null,
      regionMultiplier: region ? getPopulationRegionHousingMultiplier(region, block.type) : 1,
      specialization: def.specialization || "worker",
      underConstruction: !!block.underConstruction,
      share: share,
      expected: blockExpected,
      whole: whole,
      chance: chance,
      bagSize: block.underConstruction ? 0 : ensurePopulationBag(block).length
    });
  });
  return entries;
}

/* The bowl is per building and survives between turns. A draw removes the
   chosen unit; a success refills the bowl after the person arrives. */
function getPopulationGrowthRng() {
  if (state && typeof state.growthRng === "function") return state.growthRng;
  return Math.random;
}

function drawPopulationSample(block, chance, rng) {
  const bag = ensurePopulationBag(block);
  const size = getPopulationBagSize();
  const roll = clamp(Number(rng()) || 0, 0, 0.999999999);
  const index = Math.min(bag.length - 1, Math.floor(roll * bag.length));
  const unit = bag.splice(index, 1)[0];
  const success = unit < chance * size - 1e-9;
  if (!bag.length) block.bag = createPopulationBag();
  return { unit: unit, success: success, remaining: block.bag.length };
}

/* The projected report for one colony. When an allocation is supplied by
   getSectorColonyAllocations() the spent energy is the sector's final answer;
   without one the colony is measured against the sector's current stock on its
   own, which is useful for the colony screen and for tests. */
function getColonyEconomy(system, allocation) {
  const population = getColonyPopulation(system);
  const workforce = getWorkforcePlan(system);
  const request = getColonyMaintenanceRequest(system);
  const production = getColonyProduction(system, workforce);
  const stockEnergy = system && system.sectorId != null ? getSectorStock(system.sectorId, "energy") : 0;
  let energySpent = allocation && typeof allocation.energySpent === "number"
    ? allocation.energySpent
    : Math.min(request.energyRequested, Math.max(0, stockEnergy));
  energySpent = clamp(energySpent, 0, request.energyRequested);

  const housingCapacity = getColonyHousingCapacity(system);
  const happinessBonus = getColonyHappinessBonus(system);
  const happiness = getColonyHappiness(energySpent, population, housingCapacity, happinessBonus);
  const baseGrowthAmount = getPopulationGrowthForHappiness(population, happiness.happiness);
  const growthMultiplier = getMaintenanceGrowthMultiplier(energySpent, population);
  const growthAmount = baseGrowthAmount * growthMultiplier;
  const populationGroups = getColonySpecializations(system);
  const populationBlocks = getPopulationBlockGrowthEntries(system, growthAmount);
  /* A construction site cannot house or grow anybody yet. */
  const housingBlocks = populationBlocks.filter(function (entry) {
    return entry.housing > 0 && !entry.underConstruction;
  });
  const energyFunding = request.energyRequired > 0 ? (energySpent / request.energyRequired) * 100 : 0;

  let growthBlockedBy = null;
  if (population <= 0) {
    growthBlockedBy = "population";
  } else if (!housingBlocks.length) {
    growthBlockedBy = "blocks";
  } else if (growthAmount <= 0) {
    growthBlockedBy = happiness.energyFulfillment <= 0 && happiness.housingDeficit > 0
      ? "unfunded"
      : happiness.energyFulfillment <= 0
        ? "energy"
        : happiness.housingDeficit > 0
          ? "housing"
          : "happiness";
  }

  return {
    population: population,
    populationGroups: populationGroups,
    populationAfterGrowth: population,
    workforce: workforce,
    request: request,
    production: production,
    energySpent: energySpent,
    energyRequested: request.energyRequested,
    energyRequired: request.energyRequired,
    energyPercent: request.energyPercent,
    energyFulfillment: happiness.energyFulfillment,
    energyFunding: energyFunding,
    housingCapacity: housingCapacity,
    housingDeficit: happiness.housingDeficit,
    normalizedHousingDeficit: happiness.normalizedHousingDeficit,
    theaterBonus: happiness.theaterBonus,
    baseHappiness: happiness.baseHappiness,
    happiness: happiness.happiness,
    tier: happiness.tier,
    populationBlocks: populationBlocks,
    baseGrowthAmount: baseGrowthAmount,
    growthAmount: growthAmount,
    growthMultiplier: growthMultiplier,
    canGrow: population > 0 && housingBlocks.length > 0 && growthAmount > 0,
    growthBlockedBy: growthBlockedBy,
    netEnergy: production.energy - energySpent,
    netMinerals: production.minerals
  };
}

/* Pure production: every completed, staffed building contributes
   output * staffedRatio * specialistMultiplier. Base capital income is added
   separately because it belongs to the home world, not to a facility.

   Strategic minerals are reported beside the four standard resources: a Mine
   working a deposit moves its minerals line into 'minerals' under that
   mineral's id, and a Furnace lists the batches it would complete. Nothing is
   applied here; core/economy.js owns the ledgers. */
function getColonyProduction(system, plan) {
  const workforce = plan || getWorkforcePlan(system);
  const resources = { energy: 0, minerals: 0, research: 0, influence: 0 };
  const minerals = {};
  const buildings = [];
  if (!system || !system.colonized) {
    return { resources: resources, minerals: minerals, buildings: buildings };
  }
  (workforce.entries || []).forEach(function (entry) {
    if (entry.underConstruction || entry.staffedRatio <= 0) return;
    const slot = (system.slots || [])[entry.index];
    if (!slot) return;
    const output = getBuildingOutput(entry.type, entry.level);
    const multiplier = typeof entry.specialistMultiplier === "number" ? entry.specialistMultiplier : 1;
    const yieldReport = getBuildingTurnOutput(system, slot, entry.staffedRatio, multiplier);
    Object.keys(resources).forEach(function (key) {
      resources[key] += yieldReport.standard[key] || 0;
    });
    if (yieldReport.mineral && yieldReport.mineralAmount) {
      minerals[yieldReport.mineral] = (minerals[yieldReport.mineral] || 0) + yieldReport.mineralAmount;
    }
    buildings.push({
      index: entry.index,
      type: entry.type,
      level: entry.level,
      staffedRatio: entry.staffedRatio,
      specialistMultiplier: multiplier,
      specialistsAssigned: entry.specialistsAssigned || 0,
      specialistCounts: entry.specialistCounts || {},
      output: output,
      mineral: yieldReport.mineral,
      mineralAmount: yieldReport.mineralAmount,
      efficiency: yieldReport.efficiency,
      recipe: yieldReport.recipe,
      batches: yieldReport.batches
    });
  });
  if (system.home) {
    resources.energy += CONFIG.baseIncome.energy;
    resources.minerals += CONFIG.baseIncome.minerals;
    resources.research += CONFIG.baseIncome.research;
  }
  return { resources: resources, minerals: minerals, buildings: buildings };
}

/* Split one resource across colonies in proportion to what each asked for.
   When the stock covers every request the requests are paid exactly, which
   keeps a fully funded colony at 100% happiness. */
function allocateSectorResource(requests, available) {
  const total = requests.reduce(function (sum, value) {
    return sum + Math.max(0, value);
  }, 0);
  const stock = Math.max(0, Number(available) || 0);
  if (total <= 0) return requests.map(function () { return 0; });
  if (total <= stock + 1e-9) return requests.map(function (value) { return Math.max(0, value); });
  const scale = stock / total;
  return requests.map(function (value) { return Math.max(0, value) * scale; });
}

/* Every colony in one sector, measured against the same energy ledger. This
   is the authority the UI and the turn pipeline both read, so a preview shows
   the same energy a colony will actually receive. The minerals ledger is
   reported for continuity but population no longer draws from it. */
function getSectorColonyAllocations(sectorId) {
  const sector = typeof getSector === "function" ? getSector(sectorId) : null;
  const result = {
    sectorId: sector ? sector.id : sectorId,
    systems: [],
    byId: {},
    energy: { available: 0, requested: 0, spent: 0 },
    minerals: { available: 0, requested: 0, spent: 0 },
    happiness: 0,
    growth: 0
  };
  if (!sector) return result;
  const systems = (typeof getSectorSystems === "function" ? getSectorSystems(sector.id) : [])
    .filter(function (system) { return !!system && system.colonized; });
  result.minerals.available = Math.max(0, getSectorStock(sector.id, "minerals"));
  if (!systems.length) {
    result.energy.available = Math.max(0, getSectorStock(sector.id, "energy"));
    return result;
  }

  const drafts = systems.map(function (system) {
    const plan = getWorkforcePlan(system);
    return {
      system: system,
      workforce: plan,
      production: getColonyProduction(system, plan),
      request: getColonyMaintenanceRequest(system)
    };
  });
  const energyRequests = drafts.map(function (draft) { return draft.request.energyRequested; });
  const availableEnergy = Math.max(0, getSectorStock(sector.id, "energy"));
  const energySpent = allocateSectorResource(energyRequests, availableEnergy);

  result.energy.available = availableEnergy;
  result.energy.requested = energyRequests.reduce(function (sum, value) { return sum + value; }, 0);

  let happinessTotal = 0;
  drafts.forEach(function (draft, index) {
    const report = getColonyEconomy(draft.system, {
      energySpent: energySpent[index]
    });
    result.systems.push(report);
    result.byId[draft.system.id] = report;
    result.energy.spent += report.energySpent;
    result.happiness += report.happiness;
    result.growth += report.growthAmount;
  });
  result.happiness = systems.length ? result.happiness / systems.length : 0;
  return result;
}

/* Apply the allocations to the ledger and remember the resolved report on
   each colony. The report is the authoritative happiness/growth snapshot for
   this turn; growPopulations() reads it after the turn advances. */
function resolveSectorPopulationMaintenance(sectorId) {
  const allocations = getSectorColonyAllocations(sectorId);
  if (allocations.energy.spent > 0) {
    addSectorStock(allocations.sectorId, "energy", -allocations.energy.spent);
  }
  Object.keys(allocations.byId).forEach(function (systemId) {
    const system = getSystem(systemId);
    if (!system) return;
    const report = allocations.byId[systemId];
    report.resolvedTurn = state ? state.turn : null;
    system.economyReport = report;
  });
  return allocations;
}

function resolvePopulationMaintenance() {
  const sectors = [];
  const summary = {
    sectors: sectors,
    energySpent: 0,
    energyRequested: 0,
    mineralsSpent: 0,
    mineralsRequested: 0,
    colonies: 0,
    happiness: 0
  };
  if (!state || !state.galaxy) return summary;
  state.galaxy.sectors.forEach(function (sector) {
    const allocation = resolveSectorPopulationMaintenance(sector.id);
    sectors.push(allocation);
    summary.energySpent += allocation.energy.spent;
    summary.energyRequested += allocation.energy.requested;
    summary.mineralsSpent += allocation.minerals.spent;
    summary.mineralsRequested += allocation.minerals.requested;
    summary.colonies += allocation.systems.length;
    summary.happiness += allocation.happiness * allocation.systems.length;
  });
  summary.happiness = summary.colonies ? summary.happiness / summary.colonies : 0;
  return summary;
}

/* Roll every population block's housing share of X. A block can add its whole
   expected people guaranteed and then roll the fractional part against its
   own bag; a successful roll refills that bag and adds one person of the
   block's specialization. The old fractional growth bank is gone: growth is
   now a per-building draw, not a number banked until it crosses 1. */
function applyColonyGrowth(system) {
  const populationBefore = getColonyPopulation(system);
  if (!system || typeof system !== "object") {
    return { populationBefore: populationBefore, populationAfter: populationBefore, growth: 0, added: 0, rolls: [] };
  }
  const report = system.economyReport || getColonyEconomy(system);
  const expected = Math.max(0, Number(report.growthAmount) || 0);
  if (populationBefore <= 0 || expected <= 0 || !(report.housingCapacity > 0)) {
    system.economyReport = Object.assign({}, report, {
      populationAfterGrowth: populationBefore,
      growthApplied: 0,
      growthRolls: []
    });
    return { populationBefore: populationBefore, populationAfter: populationBefore, growth: expected, added: 0, rolls: [] };
  }

  const blocks = getPopulationBlocks(system);
  const entries = report.populationBlocks && report.populationBlocks.length
    ? report.populationBlocks
    : getPopulationBlockGrowthEntries(system, expected);
  const rng = getPopulationGrowthRng();
  const rolls = [];
  let added = 0;

  entries.forEach(function (entry) {
    if (!entry || entry.underConstruction || !(entry.housing > 0) || !(entry.share > 0)) return;
    const block = blocks[entry.index];
    if (!block || block.underConstruction) return;
    const blockExpected = expected * entry.share;
    const whole = Math.floor(blockExpected + 1e-9);
    const chance = clamp(blockExpected - whole, 0, 1);
    let gained = whole;
    let roll = null;
    if (chance > 1e-9) {
      ensurePopulationBag(block);
      roll = drawPopulationSample(block, chance, rng);
      if (roll.success) gained += 1;
    }
    if (gained > 0) {
      addColonyPopulation(system, entry.specialization || "worker", gained);
      added += gained;
      block.bag = createPopulationBag();
    }
    rolls.push({
      index: entry.index,
      type: entry.type,
      specialization: entry.specialization || "worker",
      expected: blockExpected,
      whole: whole,
      chance: chance,
      gained: gained,
      sample: roll
    });
  });

  const populationAfter = getColonyPopulation(system);
  system.economyReport = Object.assign({}, report, {
    populationAfterGrowth: populationAfter,
    growthApplied: added,
    growthRolls: rolls
  });
  return { populationBefore: populationBefore, populationAfter: populationAfter, growth: expected, added: added, rolls: rolls };
}

/* ---------- maintenance policy actions ---------- */

function getColonyMaintenanceChangeReason(system, axis, delta) {
  if (!system || !system.colonized) return "Only a colony manages maintenance.";
  if (axis !== "energy") return "Unknown maintenance axis.";
  const cfg = getEconomyConfig();
  const policy = getColonyMaintenancePolicy(system);
  const current = policy.energy;
  const next = clamp(current + (delta < 0 ? -cfg.stepPercent : cfg.stepPercent),
    cfg.minPercent, cfg.maxPercent);
  if (next === current) {
    return delta > 0
      ? "At the maximum " + cfg.maxPercent + "% maintenance."
      : "Already at " + cfg.minPercent + "% maintenance.";
  }
  return null;
}

function setColonyMaintenance(system, axis, value) {
  const cfg = getEconomyConfig();
  const policy = getColonyMaintenancePolicy(system);
  if (axis !== "energy") return false;
  policy.energy = clamp(Math.round(value), cfg.minPercent, cfg.maxPercent);
  return true;
}

function adjustColonyMaintenance(system, axis, delta) {
  const reason = getColonyMaintenanceChangeReason(system, axis, delta);
  if (reason) return { ok: false, reason: reason };
  const cfg = getEconomyConfig();
  const policy = getColonyMaintenancePolicy(system);
  policy.energy = clamp(policy.energy + (delta < 0 ? -cfg.stepPercent : cfg.stepPercent),
    cfg.minPercent, cfg.maxPercent);
  return { ok: true, reason: null, value: policy.energy };
}
