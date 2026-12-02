/* ============================================================
   COLONY EDICTS — population-building automation
   A colony with an edict gets a governor that runs in the end-turn pipeline:
   it orders at most one population building (or opens one population region
   when the open blocks are full) and keeps the Training Center effort split
   in step with the policy.

   This module never renders and never toasts. It produces one pure plan that
   the population sheet previews and the turn pipeline executes, so what the
   player reads on the sheet is exactly the order the next end-turn places.
   The one UI mutation is selecting the region it just opened, so the player
   sees the purchase exactly like a manual unlock.

   Every policy shares the colony's buying pace (Conservative / Standard /
   Cautious): when the forecast needs room, it buys the smallest housing
   building the policy allows that covers the gap. Training Centers add no
   housing and are ordered independently.

   Policy in one line each:
     balanced    Housing Blocks against the pace forecast; Training Centers
                 until every specialist job on the planet has an equal share.
     industrial  Engineering School when the pace needs room (a Housing Block
                 if the gap is larger than the school); one Training Center;
                 all effort to engineers.
     scientific  the same with Academia and scientists.

   The plan reads the same helpers as the rest of the colony rules: the
   population block and region helpers, getColonyPopulation(), the building
   table through getBuildingWorkers(), getColonyTrainingEffort() and
   getColonySpecializations(). The order is paid through the shared helpers in
   js/core/colony.js (startPopulationBuildingOrder / startPopulationRegionOrder),
   so the manual build buttons and the governor enforce one price and one rule.
   ============================================================ */

function getColonyEdictConfig() {
  const cfg = CONFIG && CONFIG.economy && CONFIG.economy.edicts;
  return cfg && typeof cfg === "object" ? cfg : {};
}

/* Keep system.edict a known id or null and system.edictPace a known pace.
   A save, a hand-built fixture or a non-colony can never carry a policy or a
   pace the governors do not understand. An old save without the pace loads
   as Conservative, which is the pre-pace behaviour. */
function normalizeColonyEdictPace(value) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(EDICT_PACES, value)
    ? value
    : EDICT_PACE_DEFAULT;
}

function normalizeColonyEdict(system) {
  if (!system || typeof system !== "object") return null;
  if (!system.colonized) {
    system.edict = null;
    system.edictPace = EDICT_PACE_DEFAULT;
    return null;
  }
  const id = typeof system.edict === "string" ? system.edict : null;
  system.edict = id && EDICTS[id] ? id : null;
  system.edictPace = normalizeColonyEdictPace(system.edictPace);
  return system.edict;
}

function getColonyEdictId(system) {
  if (!system || !system.colonized) return null;
  const id = typeof system.edict === "string" ? system.edict : null;
  return id && EDICTS[id] ? id : null;
}

function getColonyEdictDef(system) {
  const id = getColonyEdictId(system);
  return id ? EDICTS[id] : null;
}

/* The colony's buying pace. Manual management keeps the stored pace so a
   later edict picks it up again, but the governor ignores it while the
   colony is manual. */
function getColonyEdictPaceId(system) {
  return system && system.colonized
    ? normalizeColonyEdictPace(system.edictPace)
    : EDICT_PACE_DEFAULT;
}

function getColonyEdictPaceDef(system) {
  return EDICT_PACES[getColonyEdictPaceId(system)] || EDICT_PACES[EDICT_PACE_DEFAULT];
}

/* Spare homes the governor keeps in front of the population. */
function getColonyEdictHousingBuffer() {
  const raw = Number(getColonyEdictConfig().housingBuffer);
  return isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
}

/* Housing the colony has, housing already ordered, and the gap the governor
   has to cover. Under-construction blocks count as incoming so the governor
   never stacks several homes for the same deficit. */
function getColonyEdictHousingReport(system) {
  let capacity = 0;
  let incoming = 0;
  getPopulationBlocks(system).forEach(function (block, index) {
    if (!block) return;
    const region = getPopulationBlockRegion(system, index);
    const housing = getPopulationBuildingHousingIn(system, region, block.type);
    if (block.underConstruction) incoming += housing;
    else capacity += housing;
  });
  const population = getColonyPopulation(system);
  const buffer = getColonyEdictHousingBuffer();
  const projected = capacity + incoming;
  return {
    population: population,
    capacity: capacity,
    incoming: incoming,
    projected: projected,
    buffer: buffer,
    need: Math.max(0, population + buffer - projected)
  };
}

/* Expected people the colony adds next turn, from the economy report that
   maintenance already resolved. The rate is compounded for the forecast, so
   a cautious governor sees three growth rolls rather than three flat copies
   of today's number. */
function getColonyEdictGrowthAmount(system) {
  const population = getColonyPopulation(system);
  if (population <= 0) return 0;
  let report = system && system.economyReport;
  if (!report || typeof report !== "object" || report.population !== population ||
      typeof report.growthAmount !== "number" || !isFinite(report.growthAmount)) {
    report = typeof getColonyEconomy === "function" ? getColonyEconomy(system) : null;
  }
  const amount = report && typeof report.growthAmount === "number" ? report.growthAmount : 0;
  return Math.max(0, isFinite(amount) ? amount : 0);
}

/* The housing forecast the buying pace uses. turns = 0 is the old
   Conservative rule (the homes are short now); turns = 1 is Standard and
   turns = 3 is Cautious. Incoming construction still counts as housing, so a
   home that is already being built is never ordered twice. */
function getColonyEdictHousingForecast(system, report, paceDef) {
  const pace = paceDef || getColonyEdictPaceDef(system);
  const turns = Math.max(0, Math.floor(Number(pace.leadTurns) || 0));
  const population = report.population;
  let projected = population;
  if (turns > 0 && population > 0) {
    const growthRate = getColonyEdictGrowthAmount(system) / population;
    for (let turn = 0; turn < turns; turn += 1) {
      projected += projected * growthRate;
    }
  }
  const growth = Math.max(0, projected - population);
  return {
    pace: pace.id,
    paceDef: pace,
    turns: turns,
    growth: growth,
    population: projected,
    need: Math.max(0, projected + report.buffer - report.capacity - report.incoming)
  };
}

/* The region the next housing order would use: the first free block, or the
   first block of the region the governor is about to buy. The terrain bonus
   changes how much housing a school adds, so the choice uses the real region
   rather than the base table. */
function getColonyEdictHousingRegion(system) {
  const blockIndex = getColonyEdictFreeBlockIndex(system);
  if (blockIndex !== -1) return getPopulationBlockRegion(system, blockIndex);
  const target = getColonyEdictRegionTarget(system);
  return target ? getPopulationRegion(system, target.x, target.y) : null;
}

/* The smallest housing building the policy allows that covers the forecast
   gap. Balanced offers only the Housing Block; Industrial and Scientific also
   offer their school (2.2 and 1.1 housing in a plain region). If even the
   largest cannot cover the gap, the largest is ordered and the next turn
   closes the rest. This is the "smallest one" rule: a one-person gap should
   not buy a five-person block when a school covers it. */
function getColonyEdictHousingBuilding(system, need, def) {
  const amount = Math.max(0, Number(need) || 0);
  if (amount <= 0) return null;
  const types = ["housing"];
  if (def && def.preferredBuilding && getBuildingHousing(def.preferredBuilding) > 0) {
    types.push(def.preferredBuilding);
  }
  const region = getColonyEdictHousingRegion(system);
  const choices = types.map(function (type) {
    const buildingDef = getPopulationBuildingDef(type);
    return {
      type: type,
      def: buildingDef,
      housing: region
        ? getPopulationBuildingHousingIn(system, region, type)
        : getBuildingHousing(type),
      cost: buildingDef && buildingDef.cost && typeof buildingDef.cost.minerals === "number"
        ? Math.max(0, buildingDef.cost.minerals)
        : 0
    };
  }).sort(function (a, b) {
    return a.housing - b.housing ||
      a.cost - b.cost ||
      POPULATION_BUILDING_ORDER.indexOf(a.type) - POPULATION_BUILDING_ORDER.indexOf(b.type);
  });
  if (!choices.length) return null;
  for (let i = 0; i < choices.length; i += 1) {
    if (choices[i].housing + 1e-9 >= amount) return choices[i];
  }
  return choices[choices.length - 1];
}

/* Every production building on the planet asks for its own specialist: a Lab
   for scientists, a Mine or Power Plant for engineers and an Embassy for
   bureaucrats. Each post of the building is a specialist job, so a level-1
   Mine and a level-1 Power Plant ask for four engineers each. Construction
   sites count too: their jobs are already planned. need is the gap between
   those jobs and the specialists the colony already has. */
function getColonyEdictDemand(system) {
  const posts = { scientist: 0, engineer: 0, bureaucrat: 0 };
  (system.slots || []).forEach(function (slot) {
    if (!slot) return;
    const specializationId = getBuildingSpecialization(slot.type);
    if (!specializationId || !Object.prototype.hasOwnProperty.call(posts, specializationId)) return;
    posts[specializationId] += getBuildingWorkers(slot.type, getBuildingLevel(slot));
  });
  const counts = getColonySpecializations(system);
  return TRAINING_SPECIALIZATIONS.map(function (id) {
    const specialists = counts[id] || 0;
    return {
      id: id,
      def: getSpecializationDef(id),
      posts: posts[id],
      specialists: specialists,
      need: Math.max(0, posts[id] - specialists)
    };
  });
}

/* Distribute the colony's effort evenly over the listed pools. The remainder
   goes to the earliest pool in the training order, so the split stays stable
   and predictable instead of rotating every turn. */
function getColonyEdictTrainingSplit(effort, pools) {
  const split = {};
  TRAINING_SPECIALIZATIONS.forEach(function (id) { split[id] = 0; });
  const points = Math.max(0, Math.floor(Number(effort) || 0));
  const active = TRAINING_SPECIALIZATIONS.filter(function (id) {
    return (pools || []).indexOf(id) !== -1;
  });
  if (!points || !active.length) return split;
  const base = Math.floor(points / active.length);
  let extra = points % active.length;
  active.forEach(function (id) {
    split[id] = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
  });
  return split;
}

/* The pools the edict's effort is spent on. A fixed policy (industrial,
   scientific) names its own pool; balanced follows the production demand. */
function getColonyEdictPools(def, demand) {
  if (!def) return [];
  if (Array.isArray(def.trainingPools)) {
    return def.trainingPools.filter(function (id) {
      return TRAINING_SPECIALIZATIONS.indexOf(id) !== -1;
    });
  }
  return (demand || []).filter(function (entry) { return entry.need > 0; })
    .map(function (entry) { return entry.id; });
}

/* Training report for the governor: the effort, the pools it should feed, how
   many centers are online or ordered, and the split it writes. A center is
   only worth ordering while the colony still has generic workers to retrain. */
function getColonyEdictTrainingPlan(system, demand) {
  const def = getColonyEdictDef(system);
  const effort = getColonyTrainingEffort(system);
  const centers = getColonyTrainingCenters(system);
  let pending = 0;
  getPopulationBlocks(system).forEach(function (block) {
    if (block && block.underConstruction && getTrainingEffortForBuilding(block.type) > 0) pending += 1;
  });
  const pools = getColonyEdictPools(def, demand);
  const genericWorkers = getColonySpecializations(system).worker || 0;
  /* Balanced wants one center per demanded pool so each pool receives one
     point a turn. The fixed policies need a single center; extra centers are
     the player's call and simply raise the points that feed the one pool. */
  const target = def && Array.isArray(def.trainingPools) ? 1 : pools.length;
  const total = centers + pending;
  return {
    centers: centers,
    pending: pending,
    total: total,
    effort: effort,
    target: target,
    pools: pools,
    genericWorkers: genericWorkers,
    needCenter: !!def && target > total && genericWorkers > 0,
    split: getColonyEdictTrainingSplit(effort, pools)
  };
}

/* What the governor wants next, most important first. The list is a fallback
   order: if the first choice is unaffordable, the next affordable one is
   ordered instead of stalling the colony.

   A housing building is ordered only when the buying pace's forecast says the
   colony needs room. The chosen building is the smallest the policy allows
   that covers the gap, with the plain Housing Block as the affordability
   fallback. Training Centers are the exception: they add no housing, so they
   are ordered whenever the training target still needs one, no matter what
   the pace says. */
function getColonyEdictDesiredBuildings(system, plan) {
  const def = plan.def;
  if (!def) return [];
  const queue = [];
  const push = function (type) {
    if (!type || queue.indexOf(type) !== -1) return;
    if (POPULATION_BUILDING_ORDER.indexOf(type) === -1) return;
    queue.push(type);
  };
  if (plan.housing.orderNeed > 0 && plan.housing.solution) {
    push(plan.housing.solution.type);
    /* If the chosen school costs more than the sector holds, the basic home
       is a cheaper way to cover the same gap. */
    if (plan.housing.solution.type !== "housing") push("housing");
  }
  if (plan.training.needCenter) push("training");
  return queue;
}

/* First free block in region order. An empty home region fills before a new
   region is bought, so the grid grows only when it is genuinely full. */
function getColonyEdictFreeBlockIndex(system) {
  const count = getPopulationBlockCount(system);
  for (let index = 0; index < count; index += 1) {
    if (isPopulationBlockBuildable(system, index)) return index;
  }
  return -1;
}

/* Cheapest region that touches an open one. Distance is the price, so the
   governor fills the current ring before stepping out; ties prefer the
   candidate touching the most open regions (keeping the grid compact), then
   the lower row and column so the choice is deterministic. */
function getColonyEdictRegionTarget(system) {
  const regions = getPopulationRegions(system);
  if (!regions.length) return null;
  const seen = {};
  regions.forEach(function (region) { seen[region.x + "," + region.y] = true; });
  const candidates = [];
  regions.forEach(function (region) {
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        if (!dx && !dy) continue;
        const x = region.x + dx;
        const y = region.y + dy;
        const key = x + "," + y;
        if (seen[key]) continue;
        seen[key] = true;
        const cost = getPopulationRegionUnlockCost(system, x, y);
        const neighbours = regions.filter(function (other) {
          return Math.abs(other.x - x) <= 1 && Math.abs(other.y - y) <= 1;
        }).length;
        candidates.push({
          x: x,
          y: y,
          cost: cost.minerals,
          distance: cost.distance,
          neighbours: neighbours,
          terrain: getPopulationRegion(system, x, y).type
        });
      }
    }
  });
  candidates.sort(function (a, b) {
    return a.cost - b.cost || b.neighbours - a.neighbours || a.y - b.y || a.x - b.x;
  });
  return candidates[0] || null;
}

function getPopulationBuildingMinerals(type) {
  const def = getPopulationBuildingDef(type);
  const cost = def && def.cost && typeof def.cost.minerals === "number" ? def.cost.minerals : 0;
  return Math.max(0, cost);
}

function getPopulationBuildingArticle(name) {
  return /^[aeiou]/i.test(String(name || "")) ? "an " : "a ";
}

/* One short line for the picker and the plan card. */
function getPopulationBuildingEffectText(system, blockIndex, type) {
  const def = getPopulationBuildingDef(type);
  if (!def) return "";
  const region = getPopulationBlockRegion(system, blockIndex);
  const housing = getPopulationBuildingHousingIn(system, region, type);
  const happiness = getPopulationBuildingHappinessIn(system, region, type);
  const effort = getTrainingEffortForBuilding(type);
  const parts = [];
  if (housing > 0) parts.push("+" + formatAmount(housing) + " housing");
  if (def.specialization) parts.push("grows " + getSpecializationDef(def.specialization).plural);
  if (effort > 0) parts.push("+" + formatAmount(effort) + " training effort / turn");
  if (happiness > 0) parts.push("+" + formatAmount(happiness) + " happiness");
  return parts.length ? parts.join(" · ") : def.desc || "";
}

/* Pick the single order the next end-turn should place. A building is bought
   only when a block is free; when the grid is full the governor buys the
   cheapest neighbouring region and builds there on the following turn. */
function resolveColonyEdictOrder(system, plan) {
  const stock = getSectorStock(system.sectorId, "minerals");
  const sector = getSector(system.sectorId);
  const sectorName = sector ? sector.name : "this sector";
  if (!plan.desired.length) {
    return {
      kind: "idle",
      affordable: true,
      cost: 0,
      text: "No population order needed",
      detail: "The " + plan.paceDef.name + " forecast has enough homes and every training pool is covered."
    };
  }
  const blockIndex = getColonyEdictFreeBlockIndex(system);
  if (blockIndex === -1) {
    const target = getColonyEdictRegionTarget(system);
    if (!target) {
      return {
        kind: "blocked",
        affordable: false,
        cost: 0,
        text: "No population region can be opened",
        detail: "Every neighbouring region is already open."
      };
    }
    const typeDef = getPopulationRegionTypeDef(target.terrain);
    const detail = typeDef
      ? typeDef.label + " · " + getPopulationRegionTypeEffectText(typeDef.id)
      : "A new population region.";
    if (stock + 1e-9 < target.cost) {
      return {
        kind: "blocked",
        affordable: false,
        region: target,
        cost: target.cost,
        text: "Wait for region " + target.x + "," + target.y,
        detail: "Need " + Math.ceil(target.cost - stock) + " more minerals in " + sectorName + ". " + detail
      };
    }
    return {
      kind: "region",
      affordable: true,
      region: target,
      cost: target.cost,
      text: "Open region " + target.x + "," + target.y,
      detail: detail + " · " + target.cost + " ⛏"
    };
  }

  const targetRegion = getPopulationBlockRegion(system, blockIndex);
  const targetSlot = getPopulationBlockRegionSlot(system, blockIndex);
  const targetText = targetRegion
    ? "Region " + targetRegion.x + "," + targetRegion.y + " · block " + (targetSlot + 1)
    : "Free population block";
  let firstBlocked = null;
  for (let i = 0; i < plan.desired.length; i += 1) {
    const type = plan.desired[i];
    const cost = getPopulationBuildingMinerals(type);
    if (stock + 1e-9 >= cost) {
      const buildingName = BUILDINGS[type] ? BUILDINGS[type].name : type;
      return {
        kind: "building",
        affordable: true,
        type: type,
        blockIndex: blockIndex,
        cost: cost,
        text: "Raise " + getPopulationBuildingArticle(buildingName) + buildingName,
        detail: targetText + " · " + getPopulationBuildingEffectText(system, blockIndex, type) +
          " · " + cost + " ⛏"
      };
    }
    if (!firstBlocked) firstBlocked = { type: type, cost: cost };
  }
  return {
    kind: "blocked",
    affordable: false,
    type: firstBlocked.type,
    blockIndex: blockIndex,
    cost: firstBlocked.cost,
    text: "Wait for " + BUILDINGS[firstBlocked.type].name,
    detail: targetText + " · need " + Math.ceil(firstBlocked.cost - stock) + " more minerals in " +
      sectorName + ". " + getPopulationBuildingEffectText(system, blockIndex, firstBlocked.type)
  };
}

/* The whole preview the population sheet reads. Order for a manual colony is
   an idle placeholder so the picker can still describe the manual choice. */
function getColonyEdictPlan(system) {
  const def = getColonyEdictDef(system);
  const paceDef = getColonyEdictPaceDef(system);
  const housing = getColonyEdictHousingReport(system);
  const forecast = getColonyEdictHousingForecast(system, housing, paceDef);
  housing.pace = paceDef.id;
  housing.paceDef = paceDef;
  housing.forecast = forecast;
  /* The current gap is what the sheet's housing chips describe. The order uses
     the pace-adjusted gap, so a Standard or Cautious colony buys earlier
     without pretending it is already unhoused. */
  housing.orderNeed = forecast.need;
  housing.solution = null;
  const demand = getColonyEdictDemand(system);
  const training = getColonyEdictTrainingPlan(system, demand);
  const plan = {
    id: def ? def.id : null,
    def: def,
    active: !!def,
    pace: paceDef.id,
    paceDef: paceDef,
    housing: housing,
    demand: demand,
    training: training,
    desired: [],
    order: {
      kind: "idle",
      affordable: true,
      cost: 0,
      text: "Manual management",
      detail: EDICT_MANUAL.description
    }
  };
  if (!def) return plan;
  /* Growth needs people, so an empty colony has nothing to house or train.
     This also stops an Industrial or Scientific policy from pouring minerals
     into a world an emigration wave has emptied. */
  if (housing.population <= 0) {
    plan.order = {
      kind: "idle",
      affordable: true,
      cost: 0,
      text: "No population to manage",
      detail: "The colony is empty. The governor resumes when people live here again."
    };
    return plan;
  }
  housing.solution = getColonyEdictHousingBuilding(system, housing.orderNeed, def);
  plan.desired = getColonyEdictDesiredBuildings(system, plan);
  plan.order = resolveColonyEdictOrder(system, plan);
  return plan;
}

/* Write the standing training split. The action steppers are locked while an
   edict owns the colony (see getColonyTrainingChangeReason in colony.js), so
   this is the only writer on an automated colony. */
function applyColonyEdictTraining(system) {
  if (!getColonyEdictId(system)) return false;
  const record = ensureColonyTrainingState(system);
  if (!record) return false;
  const plan = getColonyEdictPlan(system);
  let changed = false;
  TRAINING_SPECIALIZATIONS.forEach(function (id) {
    const next = plan.training.split[id] || 0;
    if ((record.allocations[id] || 0) !== next) {
      record.allocations[id] = next;
      changed = true;
    }
  });
  return changed;
}

/* End-turn step, run after construction has completed: assign the effort the
   governor wants before trainPopulations() spends it. */
function syncColonyEdictTraining() {
  let changed = 0;
  if (!state || !Array.isArray(state.systems)) return changed;
  state.systems.forEach(function (system) {
    if (!system || !system.colonized || !getColonyEdictId(system)) return;
    if (applyColonyEdictTraining(system)) changed += 1;
  });
  return changed;
}

/* Point the population region viewer at a region the governor opened. The
   manual unlock already does this; an edict purchase should feel the same and
   show the new region as bought when the player next opens the sheet. The UI
   helper is guarded so the core can run in a headless harness too. */
function focusColonyEdictRegion(system, x, y) {
  if (!system || !state || !state.ui) return false;
  const targetX = Math.round(Number(x) || 0);
  const targetY = Math.round(Number(y) || 0);
  if (typeof setPopulationRegionView === "function") {
    setPopulationRegionView(system, targetX, targetY);
    return true;
  }
  state.ui.populationRegionView = { systemId: system.id, x: targetX, y: targetY };
  return true;
}

/* End-turn step: place at most one order per governed colony before
   completeConstruction() runs, so the order carries the same turn stamp and
   build time as one the player placed by hand. Returns a small report for the
   harness and the end-turn confirmation. */
function runColonyEdicts() {
  const results = [];
  if (!state || !Array.isArray(state.systems)) return results;
  state.systems.forEach(function (system) {
    if (!system || !system.colonized || !getColonyEdictId(system)) return;
    const plan = getColonyEdictPlan(system);
    const order = plan.order;
    if (!order || !order.affordable) return;
    if (order.kind === "building") {
      const result = startPopulationBuildingOrder(system, order.blockIndex, order.type);
      if (!result.ok) return;
      results.push({
        systemId: system.id,
        kind: "building",
        type: order.type,
        label: result.def.name,
        blockIndex: result.blockIndex,
        turns: result.turns,
        cost: result.cost.minerals,
        effect: getPopulationBuildingEffectText(system, result.blockIndex, order.type)
      });
    } else if (order.kind === "region") {
      const result = startPopulationRegionOrder(system, order.region.x, order.region.y);
      if (!result.ok) return;
      /* Manual unlock moves the viewer to the region it just bought. The
         governor does the same so the new region is visibly open, not just a
         line in a report. */
      focusColonyEdictRegion(system, result.x, result.y);
      results.push({
        systemId: system.id,
        kind: "region",
        region: { x: result.x, y: result.y },
        terrain: result.typeDef ? result.typeDef.id : null,
        cost: result.cost.minerals
      });
    }
  });
  if (results.length && state) state.pendingEdictReport = results;
  return results;
}
