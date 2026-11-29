/* ============================================================
   COLONY RULES — planet size, workforce, slots and colonization
   Everything that answers 'what can this colony support right now?'.
   The economic formulas (maintenance, housing, happiness, growth) live in
   core/colony-economy.js; this file decides which facilities can operate,
   which workers are assigned to them and which specialists a building holds.
   ============================================================ */

/* A planet's size is rolled with the galaxy (25 / 50 / 25). Standard slots
   are open immediately after colonisation; bonus slots are locked and are
   opened in order by paying energy + minerals. */
function getPlanetSizeDef(id) {
  const sizes = (CONFIG.planetSlots && CONFIG.planetSlots.sizes) || [];
  return sizes.find(function (size) { return size.id === id; }) ||
    sizes.find(function (size) { return size.id === "medium"; }) ||
    { id: "medium", name: "Medium", slots: 4 };
}

function getStandardSlots(system) {
  return getPlanetSizeDef(system && system.planetSize).slots;
}

function getBonusSlots(system) {
  const max = (CONFIG.planetSlots && CONFIG.planetSlots.bonus && CONFIG.planetSlots.bonus.max) || 2;
  return clamp(Math.floor((system && system.bonusSlots) || 0), 0, max);
}

function getUnlockedBonusSlots(system) {
  return clamp(Math.floor((system && system.unlockedBonusSlots) || 0), 0, getBonusSlots(system));
}

/* Total places a building can occupy, including still-locked bonus slots. */
function getTotalSlots(system) {
  return getStandardSlots(system) + getBonusSlots(system);
}

/* Slots that can currently take a building: standard + opened bonus slots. */
function getMaxSlots(system) {
  return getStandardSlots(system) + getUnlockedBonusSlots(system);
}

function isSlotLocked(system, index) {
  return index >= getMaxSlots(system) && index < getTotalSlots(system);
}

function isSlotBuildable(system, index) {
  return index >= 0 && index < getMaxSlots(system) && !system.slots[index];
}

function createPlanetSlots(system) {
  const slots = [];
  const total = getTotalSlots(system);
  for (let i = 0; i < total; i += 1) slots.push(null);
  return slots;
}

function getSlotUnlockCost(system) {
  const cost = (CONFIG.planetSlots && CONFIG.planetSlots.unlockCost) || { energy: 0, minerals: 0 };
  return { energy: cost.energy || 0, minerals: cost.minerals || 0 };
}

function getSlotUnlockBlockReason(system, index) {
  if (!system || !system.colonized) return "Only a colony can open a slot";
  if (!isSlotLocked(system, index)) return "This slot is already open";
  if (index !== getMaxSlots(system)) return "Open the earlier bonus slot first";
  const cost = getSlotUnlockCost(system);
  const sector = getSector(system.sectorId);
  const sectorName = sector ? sector.name : "this sector";
  const energy = getSectorStock(system.sectorId, "energy");
  const minerals = getSectorStock(system.sectorId, "minerals");
  if (energy < cost.energy) {
    return "Need " + Math.ceil(cost.energy - energy) + " more energy in " + sectorName;
  }
  if (minerals < cost.minerals) {
    return "Need " + Math.ceil(cost.minerals - minerals) + " more minerals in " + sectorName;
  }
  return null;
}

/* ---------- population specializations ----------
   A colony's people are split into generic workers and three specialist
   pools. system.population stays the authoritative head count (tech gates,
   upkeep and stability all read it); system.specializations records the mix.
   Readers normalise the mix against the head count, so a hand-built fixture,
   an older save or an event that moves one person without naming a pool can
   never desynchronise the two. */

function getPopulationBagSize() {
  const cfg = CONFIG && CONFIG.economy && CONFIG.economy.population;
  const size = cfg && typeof cfg.samplingBagSize === "number" ? Math.floor(cfg.samplingBagSize) : 100;
  return Math.max(1, size);
}

function createPopulationBag() {
  const bag = [];
  const size = getPopulationBagSize();
  for (let i = 0; i < size; i += 1) bag.push(i);
  return bag;
}

/* A bag is drawn without replacement. Failed rolls remove the drawn unit;
   a success refills the bag, and an emptied bag refills itself so the block
   can never get stuck. Invalid values rebuild the bag. */
function ensurePopulationBag(block) {
  const size = getPopulationBagSize();
  if (!block) return [];
  if (!Array.isArray(block.bag)) {
    block.bag = createPopulationBag();
    return block.bag;
  }
  const seen = {};
  for (let i = 0; i < block.bag.length; i += 1) {
    const value = block.bag[i];
    if (typeof value !== "number" || !isFinite(value) || value < 0 || value >= size || seen[value]) {
      block.bag = createPopulationBag();
      return block.bag;
    }
    seen[value] = true;
  }
  if (!block.bag.length) block.bag = createPopulationBag();
  return block.bag;
}

function emptySpecializationCounts() {
  const counts = {};
  SPECIALIZATION_ORDER.forEach(function (id) { counts[id] = 0; });
  return counts;
}

/* The mix on the colony, always summing to getColonyPopulation(). A missing
   or short mix falls back to generic workers; an overfull one is trimmed from
   the specialists down, so a hand-edited save can never invent people. */
function getColonySpecializations(system) {
  if (!system || typeof system !== "object") return emptySpecializationCounts();
  const total = getColonyPopulation(system);
  const source = system.specializations && typeof system.specializations === "object"
    ? system.specializations
    : {};
  const counts = emptySpecializationCounts();
  let sum = 0;
  SPECIALIZATION_ORDER.forEach(function (id) {
    const raw = source[id];
    const value = typeof raw === "number" && isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
    counts[id] = value;
    sum += value;
  });
  if (sum < total) {
    counts.worker += total - sum;
  } else if (sum > total) {
    let excess = sum - total;
    ["bureaucrat", "engineer", "scientist", "worker"].forEach(function (id) {
      if (excess <= 0) return;
      const cut = Math.min(counts[id], excess);
      counts[id] -= cut;
      excess -= cut;
    });
  }
  system.specializations = counts;
  return counts;
}

function getColonySpecialistCount(system, specializationId) {
  const counts = getColonySpecializations(system);
  return counts[specializationId] || 0;
}

/* Used when a colony is founded or a save has no mix yet. */
function initializeColonySpecializations(system) {
  if (!system || typeof system !== "object") return emptySpecializationCounts();
  if (system.specializations && typeof system.specializations === "object") {
    return getColonySpecializations(system);
  }
  const counts = emptySpecializationCounts();
  counts.worker = getColonyPopulation(system);
  system.specializations = counts;
  return counts;
}

/* Add people of one specialization. A growth roll calls this with the
   building's specialization; an event that grants people uses the worker
   default. */
function addColonyPopulation(system, specializationId, amount) {
  if (!system || typeof system !== "object") return 0;
  const add = Math.max(0, Math.floor(Number(amount) || 0));
  if (!add) return 0;
  const id = SPECIALIZATIONS[specializationId] ? specializationId : "worker";
  const before = getColonyPopulation(system);
  const counts = getColonySpecializations(system);
  counts[id] += add;
  system.specializations = counts;
  system.population = before + add;
  return add;
}

/* Remove people, generic workers first. Specialists are the colony's trained
   core, so an emigration wave or an event loss sheds labour before expertise. */
function removeColonyPopulation(system, amount) {
  if (!system || typeof system !== "object") return 0;
  const before = getColonyPopulation(system);
  if (before <= 0) return 0;
  const wanted = Math.max(0, Math.floor(Number(amount) || 0));
  if (!wanted) return 0;
  const counts = getColonySpecializations(system);
  let left = Math.min(wanted, before);
  const removalOrder = ["worker", "bureaucrat", "engineer", "scientist"];
  removalOrder.forEach(function (id) {
    if (left <= 0) return;
    const cut = Math.min(counts[id], left);
    counts[id] -= cut;
    left -= cut;
  });
  const removed = Math.min(wanted, before) - left;
  system.specializations = counts;
  system.population = before - removed;
  return removed;
}

/* ---------- population blocks ----------
   The population menu shows one block per open production building slot, so
   the two grids always mirror each other. A block holds one population
   building and the sampling bag that decides when it grows a person. A
   starting colony is founded with the buildings in
   CONFIG.economy.startingPopulationBuildings already standing. */

function getPopulationBlockCount(system) {
  if (system && Array.isArray(system.populationBlocks) && system.populationBlocks.length) {
    return Math.max(system.populationBlocks.length, getMaxSlots(system));
  }
  return getMaxSlots(system);
}

function createPopulationBlocks(system) {
  const blocks = [];
  const count = Math.max(0, getMaxSlots(system));
  for (let i = 0; i < count; i += 1) blocks.push(null);
  return blocks;
}

/* The live block array: grown when a bonus slot opens, normalized so every
   stored building is a known population building with a valid bag. */
function getPopulationBlocks(system) {
  if (!system || typeof system !== "object") return [];
  if (!system.colonized) return [];
  const count = Math.max(0, getMaxSlots(system));
  if (!Array.isArray(system.populationBlocks)) system.populationBlocks = createPopulationBlocks(system);
  const blocks = system.populationBlocks;
  while (blocks.length < count) blocks.push(null);
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (!block || typeof block !== "object") {
      blocks[i] = null;
      continue;
    }
    const def = getPopulationBuildingDef(block.type);
    if (!def) {
      blocks[i] = null;
      continue;
    }
    block.underConstruction = !!block.underConstruction;
    if (!block.underConstruction) ensurePopulationBag(block);
  }
  return blocks;
}

function getPopulationBlock(system, index) {
  const blocks = getPopulationBlocks(system);
  return index >= 0 && index < blocks.length ? blocks[index] : null;
}

function isPopulationBlockBuildable(system, index) {
  if (!system || !system.colonized) return false;
  const blocks = getPopulationBlocks(system);
  return index >= 0 && index < blocks.length && !blocks[index];
}

/* Place the configured starting buildings in the first blocks. */
function createStartingPopulationBlocks(system) {
  const blocks = createPopulationBlocks(system);
  const starting = CONFIG.economy && Array.isArray(CONFIG.economy.startingPopulationBuildings)
    ? CONFIG.economy.startingPopulationBuildings
    : ["housing"];
  starting.forEach(function (type, index) {
    if (index >= blocks.length) return;
    if (!getPopulationBuildingDef(type)) return;
    blocks[index] = { type: type, underConstruction: false, bag: createPopulationBag() };
  });
  system.populationBlocks = blocks;
  return blocks;
}

/* Housing and happiness are building outputs now. Only completed blocks
   count, so a construction site houses nobody until the turn resolves. */
function getColonyHousingCapacity(system) {
  let capacity = 0;
  getPopulationBlocks(system).forEach(function (block) {
    if (!block || block.underConstruction) return;
    capacity += getBuildingHousing(block.type);
  });
  return capacity;
}

function getColonyHappinessBonus(system) {
  let bonus = 0;
  getPopulationBlocks(system).forEach(function (block) {
    if (!block || block.underConstruction) return;
    bonus += getBuildingHappiness(block.type);
  });
  return bonus;
}

function getColonyPopulationBuildingCounts(system) {
  const counts = {};
  getPopulationBlocks(system).forEach(function (block) {
    if (!block) return;
    counts[block.type] = (counts[block.type] || 0) + 1;
  });
  return counts;
}

/* ---------- workforce allocation ---------- */

/* Explicit orders live on the colony as { slotIndex: workers }. An absent
   order means 'use this colony's automatic strategy', so a colony works
   without micro-management and a player can still pin a crew where it
   matters. */
function getWorkerOrders(system) {
  if (!system || typeof system !== "object") return {};
  if (!system.workerOrders || typeof system.workerOrders !== "object" || Array.isArray(system.workerOrders)) {
    system.workerOrders = {};
  }
  return system.workerOrders;
}

function hasWorkerOrders(system) {
  return Object.keys(getWorkerOrders(system)).length > 0;
}

function clearWorkerOrders(system) {
  if (!system) return false;
  system.workerOrders = {};
  return true;
}

/* Per-facility crew composition. A system.facilityCrews entry is
   { counts: { worker, scientist, engineer, bureaucrat }, auto: boolean }.
   The counts are the player's explicit posts; the plan honours them first and
   then fills any remaining posts with the automatic rule. 'auto' controls
   whether idle matching specialists may replace generic workers in this
   building. Absent entries mean "no explicit composition, auto substitution
   on", which is the pre-existing behaviour. */
function getFacilityCrewOrders(system) {
  if (!system || typeof system !== "object") return {};
  if (!system.facilityCrews || typeof system.facilityCrews !== "object" || Array.isArray(system.facilityCrews)) {
    system.facilityCrews = {};
  }
  return system.facilityCrews;
}

function normalizeFacilityCrewCounts(raw) {
  const counts = emptySpecializationCounts();
  if (!raw || typeof raw !== "object") return counts;
  SPECIALIZATION_ORDER.forEach(function (id) {
    const value = Math.floor(Number(raw[id]));
    if (isFinite(value) && value > 0) counts[id] = value;
  });
  return counts;
}

function getFacilityCrewOrder(system, index) {
  const orders = getFacilityCrewOrders(system);
  const raw = orders[index];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return {
    counts: normalizeFacilityCrewCounts(raw.counts || raw),
    auto: raw.auto !== false
  };
}

function getFacilityAutoSubstitute(system, index) {
  const order = getFacilityCrewOrder(system, index);
  return order ? order.auto : true;
}

function setFacilityCrewOrder(system, index, counts, auto) {
  const orders = getFacilityCrewOrders(system);
  orders[index] = {
    counts: normalizeFacilityCrewCounts(counts),
    auto: auto !== false
  };
  return orders[index];
}

function clearFacilityCrewOrders(system) {
  if (!system) return false;
  system.facilityCrews = {};
  return true;
}

/* Automatic crew strategies. Round robin hands out one worker at a time to
   every eligible facility (3 people across two 4-worker facilities = 2/1);
   greedy fills the earliest facilities first (3/0). Explicit orders always
   win because the player pinned them. */
function getWorkerStrategy(system) {
  const cfg = getEconomyConfig();
  const ids = (cfg.workerStrategies || []).map(function (entry) { return entry.id; });
  const fallback = cfg.defaultWorkerStrategy || "roundRobin";
  const raw = system && system.workerStrategy;
  return ids.indexOf(raw) !== -1 ? raw : fallback;
}

function getWorkerStrategyLabel(strategy) {
  const cfg = getEconomyConfig();
  const found = (cfg.workerStrategies || []).find(function (entry) { return entry.id === strategy; });
  return found ? found.label : String(strategy || "").toUpperCase();
}

/* The plan resolves every completed building to a crew. Production facilities
   are locked below their minimum colony population; support buildings are
   always available. Automatic workers follow the colony's strategy and can
   never exceed the population; explicit orders are applied first and are
   always capped by the remaining people.

   Quotas are decided first, exactly as before. The population mix is then
   poured into those quotas: matching specialists fill their own building
   type first (a scientist in a Lab, an engineer in a Mine or Power Plant, a
   bureaucrat in an Embassy), generic workers fill the rest, and any leftover
   specialists take the remaining posts without a bonus. This keeps the crew
   stepper deterministic while making specialization visibly worthwhile. */
function getWorkforcePlan(system) {
  const strategy = getWorkerStrategy(system);
  const specializations = getColonySpecializations(system);
  const plan = {
    population: getColonyPopulation(system),
    strategy: strategy,
    specializations: specializations,
    specializationAssigned: emptySpecializationCounts(),
    idleSpecializations: emptySpecializationCounts(),
    specialistBonus: 0,
    jobsTotal: 0,
    jobsStaffed: 0,
    idleJobs: 0,
    assignedWorkers: 0,
    availableWorkers: 0,
    freeWorkers: 0,
    idleBuildings: 0,
    partialBuildings: 0,
    blockedBuildings: 0,
    blockedJobs: 0,
    hasOrders: false,
    entries: []
  };
  if (!system || !system.colonized) return plan;

  const orders = getWorkerOrders(system);
  const crewOrders = getFacilityCrewOrders(system);
  plan.hasOrders = Object.keys(orders).length > 0 || Object.keys(crewOrders).length > 0;
  let available = plan.population;
  const entries = [];

  (system.slots || []).forEach(function (slot, index) {
    if (!slot) return;
    const level = getBuildingLevel(slot);
    const required = getBuildingWorkers(slot.type, level);
    const minPopulation = getBuildingMinPopulation(slot.type, level);
    const storedCrew = getFacilityCrewOrder(system, index);
    const entry = {
      index: index,
      type: slot.type,
      level: level,
      levelName: getBuildingLevelName(slot.type, level),
      underConstruction: !!slot.underConstruction,
      active: false,
      eligible: false,
      minPopulation: minPopulation,
      workersRequired: required,
      workersAssigned: 0,
      quota: 0,
      specialistsAssigned: 0,
      generalAssigned: 0,
      specialistCounts: emptySpecializationCounts(),
      specialistMultiplier: 1,
      staffedRatio: 0,
      explicit: Object.prototype.hasOwnProperty.call(orders, index),
      crewOrder: storedCrew,
      autoSubstitute: storedCrew ? storedCrew.auto : true
    };

    if (slot.underConstruction) {
      entries.push(entry);
      return;
    }

    entry.eligible = plan.population >= minPopulation;
    if (entry.explicit) {
      const raw = Number(orders[index]);
      const clamped = clamp(Math.floor(isFinite(raw) ? raw : 0), 0, required);
      if (clamped !== raw) orders[index] = clamped;
      const desired = entry.eligible ? clamped : 0;
      const assigned = Math.min(desired, Math.max(0, available));
      available -= assigned;
      entry.quota = assigned;
    }
    entries.push(entry);
  });

  /* Automatic workers go only to completed, eligible facilities without a
     pinned order. Greedy respects slot order; round robin shares the pool. */
  const automatic = entries.filter(function (entry) {
    return !entry.underConstruction && entry.eligible && !entry.explicit;
  });
  if (strategy === "greedy") {
    automatic.forEach(function (entry) {
      const assigned = Math.min(entry.workersRequired, Math.max(0, available));
      entry.quota = assigned;
      available -= assigned;
    });
  } else {
    let progress = true;
    while (available > 0 && progress) {
      progress = false;
      automatic.forEach(function (entry) {
        if (available <= 0) return;
        if (entry.quota >= entry.workersRequired) return;
        entry.quota += 1;
        available -= 1;
        progress = true;
      });
    }
  }

  /* Pour the population mix into the quotas. Explicit posts come first, then
     automatic matching specialists, then generic workers. A facility with
     auto substitution off only receives its explicit posts and generic
     workers; specialists must be placed on it by hand. */
  const pool = Object.assign({}, specializations);
  const fillPost = function (entry, specializationId, take) {
    entry.workersAssigned += take;
    entry.specialistCounts[specializationId] += take;
    pool[specializationId] -= take;
    if (specializationId === getBuildingSpecialization(entry.type)) {
      entry.specialistsAssigned += take;
    }
  };

  /* 1. The player's explicit specialist posts, then explicit generic posts
     when auto substitution is off. With auto substitution on, generic posts
     are not reserved: they are exactly what the matching specialist is allowed
     to replace. */
  entries.forEach(function (entry) {
    if (entry.underConstruction || !entry.crewOrder) return;
    const counts = entry.crewOrder.counts;
    SPECIALIZATION_ORDER.forEach(function (id) {
      if (id === "worker") return;
      const wanted = counts[id] || 0;
      if (wanted <= 0) return;
      const remaining = entry.quota - entry.workersAssigned;
      if (remaining <= 0 || pool[id] <= 0) return;
      fillPost(entry, id, Math.min(wanted, remaining, pool[id]));
    });
    if (!entry.autoSubstitute) {
      const wanted = counts.worker || 0;
      const remaining = entry.quota - entry.workersAssigned;
      if (wanted > 0 && remaining > 0 && pool.worker > 0) {
        const take = Math.min(wanted, remaining, pool.worker);
        entry.workersAssigned += take;
        entry.generalAssigned += take;
        entry.specialistCounts.worker += take;
        pool.worker -= take;
      }
    }
  });

  /* 2. Automatic matching specialists. This is the "substitution" half of the
     auto flag: an idle scientist replaces a generic post in a Lab. */
  entries.forEach(function (entry) {
    if (entry.underConstruction || !entry.autoSubstitute) return;
    const specializationId = getBuildingSpecialization(entry.type);
    if (!specializationId || specializationId === "worker") return;
    const remaining = entry.quota - entry.workersAssigned;
    if (remaining <= 0 || pool[specializationId] <= 0) return;
    fillPost(entry, specializationId, Math.min(remaining, pool[specializationId]));
  });

  /* 3. Generic workers take every remaining post. */
  entries.forEach(function (entry) {
    if (entry.underConstruction) return;
    const remaining = entry.quota - entry.workersAssigned;
    if (remaining <= 0 || pool.worker <= 0) return;
    const take = Math.min(remaining, pool.worker);
    entry.workersAssigned += take;
    entry.generalAssigned += take;
    entry.specialistCounts.worker += take;
    pool.worker -= take;
  });

  /* 4. Specialists left over after their own buildings are full still work
     on auto-substitution facilities; they simply earn no bonus there. */
  entries.forEach(function (entry) {
    if (entry.underConstruction || !entry.autoSubstitute) return;
    SPECIALIZATION_ORDER.forEach(function (id) {
      if (id === "worker") return;
      const remaining = entry.quota - entry.workersAssigned;
      if (remaining <= 0 || pool[id] <= 0) return;
      fillPost(entry, id, Math.min(remaining, pool[id]));
    });
  });

  entries.forEach(function (entry) {
    if (entry.underConstruction) return;
    const assigned = entry.workersAssigned;
    entry.specialistMultiplier = 1 + getBuildingSpecialistBonus(entry.type) * entry.specialistsAssigned;
    entry.staffedRatio = entry.workersRequired > 0 ? assigned / entry.workersRequired : 1;
    entry.active = entry.eligible && (entry.workersRequired === 0 || assigned > 0);

    plan.jobsTotal += entry.workersRequired;
    plan.jobsStaffed += assigned;
    plan.assignedWorkers += assigned;
    plan.specialistBonus += entry.specialistMultiplier - 1;
    SPECIALIZATION_ORDER.forEach(function (id) {
      plan.specializationAssigned[id] += entry.specialistCounts[id] || 0;
    });
    if (!entry.eligible) {
      plan.blockedBuildings += 1;
      plan.blockedJobs += entry.workersRequired;
    } else if (entry.workersRequired > 0 && assigned === 0) {
      plan.idleBuildings += 1;
    } else if (entry.workersRequired > 0 && assigned < entry.workersRequired) {
      plan.partialBuildings += 1;
    }
  });

  SPECIALIZATION_ORDER.forEach(function (id) {
    plan.idleSpecializations[id] = Math.max(0, specializations[id] - plan.specializationAssigned[id]);
  });
  plan.entries = entries;
  plan.availableWorkers = Math.max(0, plan.population - plan.assignedWorkers);
  plan.freeWorkers = plan.availableWorkers;
  plan.idleJobs = Math.max(0, plan.jobsTotal - plan.jobsStaffed);
  return plan;
}

function findWorkforceEntry(plan, index) {
  return (plan.entries || []).find(function (entry) { return entry.index === index; }) || null;
}

/* A stepper press on one facility. It becomes an explicit order for every
   eligible completed building (so the rest of the crew stays where the
   player can see it), then moves one worker. The plan's capacity guard is
   the same one the renderer reads. */
function getFacilityWorkerChangeReason(system, index, delta) {
  if (!system || !system.colonized) return "Only a colony assigns workers.";
  const plan = getWorkforcePlan(system);
  const entry = findWorkforceEntry(plan, index);
  if (!entry || entry.underConstruction) return "This facility is not online yet.";
  if (!entry.eligible) {
    return "Needs " + entry.minPopulation + " population to operate.";
  }
  const next = clamp(entry.workersAssigned + (delta < 0 ? -1 : 1), 0, entry.workersRequired);
  if (next === entry.workersAssigned) {
    return delta > 0
      ? "This facility already has its full crew."
      : "No workers are assigned here.";
  }
  if (delta > 0 && plan.availableWorkers <= 0) {
    return "No free workers. Reassign a facility first.";
  }
  return null;
}

/* Pin the crews the player can see. A blocked or unfinished facility stays on
   automatic staffing so it can fill itself once the colony reaches its
   population gate. If any order already exists the rest of the colony is
   deliberately left alone: the player's earlier choices win. */
function pinVisibleFacilityCrews(system, plan) {
  const orders = getWorkerOrders(system);
  if (Object.keys(orders).length > 0) return orders;
  plan.entries.forEach(function (other) {
    if (!other.underConstruction && other.eligible) orders[other.index] = other.workersAssigned;
  });
  return orders;
}

function adjustFacilityWorkersOrder(system, index, delta) {
  const reason = getFacilityWorkerChangeReason(system, index, delta);
  if (reason) return { ok: false, reason: reason };
  const plan = getWorkforcePlan(system);
  const entry = findWorkforceEntry(plan, index);
  const orders = pinVisibleFacilityCrews(system, plan);
  const next = clamp(entry.workersAssigned + (delta < 0 ? -1 : 1), 0, entry.workersRequired);
  orders[index] = next;
  return { ok: true, reason: null, workers: next, plan: getWorkforcePlan(system) };
}

/* ---------- specialist assignment on one production building ---------- */

function isSpecialistId(specializationId) {
  return specializationId !== "worker" && SPECIALIZATION_ORDER.indexOf(specializationId) !== -1;
}

/* Why the + or − specialist button on a building is unavailable. Kept next to
   the plan so the renderer and the action enforce exactly the same rule. */
function getFacilitySpecialistChangeReason(system, index, specializationId, delta) {
  if (!system || !system.colonized) return "Only a colony assigns specialists.";
  if (!isSpecialistId(specializationId)) return "Only scientists, engineers and bureaucrats can be assigned.";
  const plan = getWorkforcePlan(system);
  const entry = findWorkforceEntry(plan, index);
  if (!entry || entry.underConstruction) return "This facility is not online yet.";
  if (!entry.eligible) return "Needs " + entry.minPopulation + " population to operate.";
  if (entry.workersRequired <= 0) return "This building needs no crew.";
  const specialization = getSpecializationDef(specializationId);

  if (delta > 0) {
    if ((plan.idleSpecializations[specializationId] || 0) <= 0) {
      return "No idle " + specialization.plural + ". Free one from another building first.";
    }
    if (entry.workersAssigned >= entry.workersRequired && entry.specialistCounts.worker <= 0) {
      return "No common worker here to swap. Remove a specialist first.";
    }
    return null;
  }

  if ((entry.specialistCounts[specializationId] || 0) <= 0) {
    return "No " + specialization.plural + " assigned here.";
  }
  if (entry.autoSubstitute && getBuildingSpecialization(entry.type) === specializationId) {
    return "Auto substitution is on. Turn it off before removing matching specialists.";
  }
  return null;
}

/* Place or remove one specialist. Placing a specialist on a full crew swaps out
   one generic worker in that building; on an understaffed crew it opens one
   more post. Removing one frees the post for the automatic pool. The facility
   becomes explicitly pinned so the change does not wash out on the next plan. */
function changeFacilitySpecialistOrder(system, index, specializationId, delta) {
  const reason = getFacilitySpecialistChangeReason(system, index, specializationId, delta);
  if (reason) return { ok: false, reason: reason };
  const plan = getWorkforcePlan(system);
  const entry = findWorkforceEntry(plan, index);
  const orders = pinVisibleFacilityCrews(system, plan);
  if (!Object.prototype.hasOwnProperty.call(orders, index)) {
    orders[index] = entry.workersAssigned;
  }
  const counts = Object.assign(emptySpecializationCounts(), entry.specialistCounts);
  const auto = entry.autoSubstitute;
  const swapped = delta > 0 && entry.workersAssigned >= entry.workersRequired;

  if (delta > 0) {
    if (swapped) {
      counts.worker -= 1;
    } else {
      orders[index] = clamp(entry.workersAssigned + 1, 0, entry.workersRequired);
    }
    counts[specializationId] += 1;
  } else {
    counts[specializationId] = Math.max(0, counts[specializationId] - 1);
  }

  setFacilityCrewOrder(system, index, counts, auto);
  const nextPlan = getWorkforcePlan(system);
  return {
    ok: true,
    reason: null,
    plan: nextPlan,
    entry: findWorkforceEntry(nextPlan, index),
    specialization: getSpecializationDef(specializationId),
    swapped: swapped
  };
}

/* The per-building auto-substitution switch. Toggling it snapshots the crew
   the player sees, so turning it off freezes the current specialists instead
   of letting the next plan pull them out. */
function setFacilityAutoSubstituteOrder(system, index, enabled) {
  if (!system || !system.colonized) return { ok: false, reason: "Only a colony assigns specialists." };
  const plan = getWorkforcePlan(system);
  const entry = findWorkforceEntry(plan, index);
  if (!entry || entry.underConstruction) return { ok: false, reason: "This facility is not online yet." };
  if (!entry.eligible) return { ok: false, reason: "Needs " + entry.minPopulation + " population to operate." };
  const orders = pinVisibleFacilityCrews(system, plan);
  if (!Object.prototype.hasOwnProperty.call(orders, index)) {
    orders[index] = entry.workersAssigned;
  }
  setFacilityCrewOrder(system, index, entry.specialistCounts, !!enabled);
  return { ok: true, reason: null, plan: getWorkforcePlan(system), enabled: !!enabled };
}

/* Hand this building back to the automatic strategy: forget both its pinned
   posts and its explicit specialist mix. Other buildings keep their orders. */
function resetFacilityCrewOrder(system, index) {
  if (!system || !system.colonized) return { ok: false, reason: "Only a colony assigns specialists." };
  const orders = getWorkerOrders(system);
  delete orders[index];
  const crewOrders = getFacilityCrewOrders(system);
  delete crewOrders[index];
  return { ok: true, reason: null };
}

/* ---------- building refits ---------- */

/* A refit promotes a standing building to the highest researched level the
   colony can already crew; it runs for the difference between that level's
   build time and the current one (game/actions.js upgradeBuilding). Every
   level has its own minimum colony population and a facility below that gate
   produces nothing at all, so promoting a working Level 1 Mine onto a Level 2
   gate the colony cannot meet would trade a producing building for a dead one.
   A higher gate is deferred: the supported intermediate level can still be
   ordered and the old level stays online while the refit runs. Support
   buildings (Lab, Embassy) have no gate and always pass. */
function getBuildingRefitPopulationReason(system, type, nextLevel) {
  if (!system || !type) return null;
  const required = getBuildingMinPopulation(type, nextLevel);
  if (required <= 0) return null;
  const population = getColonyPopulation(system);
  if (population >= required) return null;
  const def = BUILDINGS[type];
  return (def ? def.name : "This building") + " level " + nextLevel +
    " needs a colony of " + required + " population (this colony has " + population +
    "). Grow the colony before refitting.";
}

/* A refit lands on the highest unlocked level the colony can already crew, not
   blindly on the cap. With levels 2 and 3 researched, a 20-person colony refits
   a level-1 Mine to level 2 (the 15 gate is met, the 40 gate is not); once it
   grows to 40, a second order reaches level 3. A supported intermediate level
   is therefore never blocked by a higher gate. */
function getBuildingRefitTarget(system, type, currentLevel) {
  const level = Math.max(1, Math.floor(typeof currentLevel === "number" ? currentLevel : 1));
  const unlocked = getBuildingUnlockedLevel(type);
  if (level >= unlocked) return level;
  const population = getColonyPopulation(system);
  let target = level;
  for (let next = level + 1; next <= unlocked; next += 1) {
    if (population >= getBuildingMinPopulation(type, next)) target = next;
  }
  return target;
}

/* The first unlocked level above the current one that the colony cannot crew
   yet. The slot shows it as the gold "NEEDS N POP" refit gate. */
function getBuildingRefitBlockedLevel(system, type, currentLevel) {
  const level = Math.max(1, Math.floor(typeof currentLevel === "number" ? currentLevel : 1));
  const unlocked = getBuildingUnlockedLevel(type);
  if (level >= unlocked) return null;
  const population = getColonyPopulation(system);
  for (let next = level + 1; next <= unlocked; next += 1) {
    if (population < getBuildingMinPopulation(type, next)) return next;
  }
  return null;
}

/* ---------- slots, attention and colonization ---------- */

function getEmptyUnlockedSlots(system) {
  if (!system.colonized) return 0;
  const max = getMaxSlots(system);
  let count = 0;
  for (let i = 0; i < max; i += 1) {
    if (!system.slots[i]) count += 1;
  }
  return count;
}

function getUsedSlots(system) {
  return (system.slots || []).filter(Boolean).length;
}

function getSystemAttention(system) {
  if (!system.colonized) return null;
  if (system.completedNow) return "done";
  if (getEmptyUnlockedSlots(system) > 0) return "slot";
  return null;
}

/* A tech is blocked by the exclusive A/B choice, by an unfinished
   prerequisite in its own line, or by a global tech count (the final
   project). */
function techLockReason(id) {
  const tech = TECHS[id];
  if (!tech || hasTech(id)) return null;
  if (tech.exclusive && state.tech.exclusiveChoice && state.tech.exclusiveChoice !== id) {
    return "Locked — " + TECHS[state.tech.exclusiveChoice].name + " selected";
  }
  const required = Array.isArray(tech.requiresTech) ? tech.requiresTech : [];
  for (let i = 0; i < required.length; i += 1) {
    const dependency = TECHS[required[i]];
    if (!hasTech(required[i])) {
      return "Requires " + (dependency ? dependency.name : required[i]);
    }
  }
  if (tech.requiresTechs && completedTechCount() < tech.requiresTechs) {
    return "Requires " + tech.requiresTechs + " other completed techs";
  }
  return null;
}

function getChoiceLockReason(choice) {
  const ethic = getEthic();
  if (choice.requiresEthic && state.ethic !== choice.requiresEthic) {
    return "Requires " + ETHICS[choice.requiresEthic].name + " ethic";
  }
  if (choice.requiresTech && !hasTech(choice.requiresTech)) {
    return "Requires " + TECHS[choice.requiresTech].name;
  }
  if (ethic && ethic.blocksMilitary && (choice.tag || "").toLowerCase() === "military") {
    return "Pacifist — military options unavailable";
  }
  return null;
}

function getColonizeBlockReason(system) {
  if (!system || system.colonized) return "Already colonized";
  if (system.owner) {
    const empire = getEmpire(system.owner);
    return "Controlled by " + (empire ? empire.name : "a rival power");
  }
  if (!isSystemVisible(system)) return "Send a ship to chart this system first";
  const sector = getSector(system.sectorId);
  const minerals = getSectorStock(system.sectorId, "minerals");
  if (minerals < CONFIG.colonizeCost.minerals) {
    return "Need " + CONFIG.colonizeCost.minerals + " minerals in " + (sector ? sector.name : "this sector");
  }
  if (state.resources.influence < CONFIG.colonizeCost.influence) return "Need " + CONFIG.colonizeCost.influence + " influence";
  return null;
}
