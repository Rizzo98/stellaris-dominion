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

/* ---------- training centers ----------
   A completed Training Center is a population building that grows nobody.
   Instead its 'trainingEffort' field (1 by default) becomes per-turn training
   capacity for the colony. The player splits that capacity across the three
   specialist pools in the population menu's Distribution tab; each assigned
   point advances its pool by one every end-turn, and every
   CONFIG.economy.training.effortPerPromotion points retrain one generic worker
   into that specialist.

   Effort is capacity, not a stockpile: unused points are simply idle, progress
   never decays, and training pauses while the colony has no generic worker.
   The record lives on system.training as two flat maps
   ({ allocations: {...}, progress: {...} }), so a save, a hand-built fixture
   or an older run without the record all read the same shape. */

const TRAINING_SPECIALIZATIONS = ["scientist", "engineer", "bureaucrat"];

function getTrainingConfig() {
  const cfg = CONFIG && CONFIG.economy && CONFIG.economy.training;
  return cfg && typeof cfg === "object" ? cfg : {};
}

function getTrainingEffortPerPromotion() {
  const value = Math.floor(Number(getTrainingConfig().effortPerPromotion));
  return isFinite(value) && value > 0 ? value : 10;
}

/* Effort one completed population building contributes every turn. */
function getTrainingEffortForBuilding(type) {
  const def = getPopulationBuildingDef(type);
  const value = Math.floor(Number(def && def.trainingEffort));
  return isFinite(value) && value > 0 ? value : 0;
}

function ensureColonyTrainingState(system) {
  if (!system || typeof system !== "object") return null;
  let record = system.training;
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    record = {};
    system.training = record;
  }
  if (!record.allocations || typeof record.allocations !== "object" || Array.isArray(record.allocations)) {
    record.allocations = {};
  }
  if (!record.progress || typeof record.progress !== "object" || Array.isArray(record.progress)) {
    record.progress = {};
  }
  const required = getTrainingEffortPerPromotion();
  TRAINING_SPECIALIZATIONS.forEach(function (id) {
    const points = Math.floor(Number(record.allocations[id]));
    record.allocations[id] = isFinite(points) && points > 0 ? points : 0;
    const progress = Math.floor(Number(record.progress[id]));
    record.progress[id] = isFinite(progress) ? clamp(progress, 0, required) : 0;
  });
  /* Dropping an unknown pool also clears its saved progress. */
  Object.keys(record.allocations).forEach(function (id) {
    if (TRAINING_SPECIALIZATIONS.indexOf(id) === -1) delete record.allocations[id];
  });
  Object.keys(record.progress).forEach(function (id) {
    if (TRAINING_SPECIALIZATIONS.indexOf(id) === -1) delete record.progress[id];
  });
  return record;
}

/* Completed centers only: a site trains nobody until it opens. */
function getColonyTrainingCenters(system) {
  let centers = 0;
  getPopulationBlocks(system).forEach(function (block) {
    if (!block || block.underConstruction) return;
    if (getTrainingEffortForBuilding(block.type) > 0) centers += 1;
  });
  return centers;
}

function getColonyTrainingEffort(system) {
  let effort = 0;
  getPopulationBlocks(system).forEach(function (block) {
    if (!block || block.underConstruction) return;
    effort += getTrainingEffortForBuilding(block.type);
  });
  return effort;
}

/* The live allocation, always at most the colony's current effort. A save
   with more assignments than centers is trimmed from the last pool down, so
   removing capacity can never leave the colony over-budget. */
function getColonyTrainingAssignment(system) {
  const record = ensureColonyTrainingState(system);
  if (!record) return {};
  const effort = getColonyTrainingEffort(system);
  let used = 0;
  TRAINING_SPECIALIZATIONS.forEach(function (id) { used += record.allocations[id] || 0; });
  if (used > effort) {
    let excess = used - effort;
    TRAINING_SPECIALIZATIONS.slice().reverse().forEach(function (id) {
      if (excess <= 0) return;
      const cut = Math.min(record.allocations[id] || 0, excess);
      record.allocations[id] = (record.allocations[id] || 0) - cut;
      excess -= cut;
    });
  }
  return record.allocations;
}

function getColonyTrainingProgress(system) {
  const record = ensureColonyTrainingState(system);
  return record ? record.progress : {};
}

/* The report the population menu renders: per-pool allocation, progress and
   the end-turn ETA, plus the colony's free generic workers and the last
   training record. It is a pure read, so the sheet can call it freely. */
function getColonyTrainingPlan(system) {
  const effort = getColonyTrainingEffort(system);
  const allocation = getColonyTrainingAssignment(system);
  const progress = getColonyTrainingProgress(system);
  const required = getTrainingEffortPerPromotion();
  const groups = getColonySpecializations(system);
  const workers = groups.worker || 0;
  const slots = TRAINING_SPECIALIZATIONS.map(function (id) {
    const points = allocation[id] || 0;
    const done = progress[id] || 0;
    const remaining = Math.max(0, required - done);
    return {
      id: id,
      def: getSpecializationDef(id),
      count: groups[id] || 0,
      points: points,
      progress: done,
      required: required,
      remaining: remaining,
      /* Ceil because the last point lands at the end of that turn. */
      turns: points > 0 && workers > 0 ? Math.max(1, Math.ceil(remaining / points)) : null,
      active: points > 0 && workers > 0
    };
  });
  const used = slots.reduce(function (sum, slot) { return sum + slot.points; }, 0);
  const report = system && system.trainingReport && typeof system.trainingReport === "object"
    ? system.trainingReport
    : null;
  return {
    centers: getColonyTrainingCenters(system),
    effort: effort,
    required: required,
    used: used,
    unspent: Math.max(0, effort - used),
    workers: workers,
    active: effort > 0 && workers > 0,
    paused: effort > 0 && workers <= 0,
    slots: slots,
    report: report && report.turn === (typeof state !== "undefined" && state ? state.turn : -1)
      ? report
      : null
  };
}

/* A short reason the next allocation step is refused, for the disabled
   stepper tooltip. Null means the step is legal. */
function getColonyTrainingChangeReason(system, specializationId, delta) {
  if (!system || !system.colonized) return "Only a colony trains specialists.";
  if (TRAINING_SPECIALIZATIONS.indexOf(specializationId) === -1) return "Choose a specialist pool.";
  /* A colony edict owns the split while it is active, so a manual stepper
     would be overwritten on the next end-turn. The reason is shared by the
     disabled button and the action guard. */
  const edict = typeof getColonyEdictDef === "function" ? getColonyEdictDef(system) : null;
  if (edict) {
    return "The " + edict.name + " edict manages this colony's training effort. Set the colony to manual to split it yourself.";
  }
  const plan = getColonyTrainingPlan(system);
  if (plan.effort <= 0) return "Build a Training Center to earn training effort.";
  if (delta < 0) {
    return (plan.slots.find(function (slot) { return slot.id === specializationId; }).points || 0) > 0
      ? null
      : "No effort is assigned to " + getSpecializationDef(specializationId).plural + ".";
  }
  return plan.used >= plan.effort
    ? "All " + plan.effort + " training effort is already assigned."
    : null;
}

/* Move one point between a specialist pool and the colony's unassigned
   effort. The total assigned can never exceed the colony's current effort. */
function adjustColonyTrainingAllocation(system, specializationId, delta) {
  const reason = getColonyTrainingChangeReason(system, specializationId, delta);
  if (reason) return { ok: false, reason: reason };
  const assignment = getColonyTrainingAssignment(system);
  const step = delta < 0 ? -1 : 1;
  assignment[specializationId] = Math.max(0, (assignment[specializationId] || 0) + step);
  const plan = getColonyTrainingPlan(system);
  return {
    ok: true,
    id: specializationId,
    points: assignment[specializationId],
    used: plan.used,
    effort: plan.effort,
    plan: plan
  };
}

/* Swap one generic worker for one specialist without changing the head count.
   Returns false when the colony has no generic worker left. */
function promoteColonyWorker(system, specializationId) {
  if (!system || !SPECIALIZATIONS[specializationId] || specializationId === "worker") return false;
  const counts = getColonySpecializations(system);
  if (!(counts.worker > 0)) return false;
  counts.worker -= 1;
  counts[specializationId] += 1;
  system.specializations = counts;
  return true;
}

/* Spend every assigned point for one end-turn. A pool that reaches the
   promotion cost retrains a worker immediately; more than one promotion in a
   turn is possible when the colony has the effort and the workers. Progress is
   held at one full promotion while no worker is free, so a long pause cannot
   bank a chain of instant conversions. */
function applyColonyTraining(system) {
  const plan = getColonyTrainingPlan(system);
  const report = {
    turn: typeof state !== "undefined" && state ? state.turn : null,
    effort: plan.effort,
    used: plan.used,
    required: plan.required,
    promotions: [],
    progress: {},
    idle: !plan.active
  };
  if (!plan.effort || plan.workers <= 0) {
    system.trainingReport = report;
    return report;
  }
  const record = ensureColonyTrainingState(system);
  const assignment = getColonyTrainingAssignment(system);
  let available = plan.workers;
  TRAINING_SPECIALIZATIONS.forEach(function (id) {
    const points = assignment[id] || 0;
    let value = record.progress[id] || 0;
    if (points > 0 && available > 0) {
      value += points;
      let promoted = 0;
      while (value >= plan.required && available > 0 && promoteColonyWorker(system, id)) {
        value -= plan.required;
        available -= 1;
        promoted += 1;
      }
      if (promoted > 0) report.promotions.push({ id: id, count: promoted });
      if (value >= plan.required) value = plan.required;
    }
    record.progress[id] = value;
    report.progress[id] = value;
  });
  system.trainingReport = report;
  return report;
}

/* ---------- population regions ----------
   Population blocks live on an endless two-dimensional grid cut into 2 x 2
   regions. Region (0,0) is open at founding; every other region is opened
   with minerals, and its price grows exponentially with the Chebyshev
   distance from the origin. Each region has a terrain type that multiplies
   the housing of the population buildings inside it (and Theater happiness
   for the archipelago). The flat populationBlocks array stays the storage:
   regionIndex * 4 + localSlot. Region records sit in the parallel
   populationRegions array in the same order, so a block never changes index
   when the compass moves the view: only appending a region grows the grid.
   Older saves stored one flat block per production slot. They are migrated
   into plain regions, four blocks at a time, which keeps their block indices
   stable; the plain terrain then applies its normal +10% housing. */

const POPULATION_REGION_BLOCKS = 4;

function getPopulationRegionConfig() {
  const cfg = CONFIG && CONFIG.economy && CONFIG.economy.populationRegions;
  return cfg && typeof cfg === "object" ? cfg : {};
}

function getPopulationRegionTypes() {
  const configured = getPopulationRegionConfig().types;
  if (Array.isArray(configured) && configured.length) {
    const valid = configured.filter(function (type) {
      return type && typeof type === "object" && typeof type.id === "string" && type.id;
    });
    if (valid.length) return valid;
  }
  return [{
    id: "plain",
    label: "Plain",
    emoji: "🌾",
    weight: 1,
    description: "Open farmland.",
    housingBonus: 0.10,
    housingBuildings: ["*"],
    happinessBonus: 0,
    happinessBuildings: []
  }];
}

function getPopulationRegionTypeDef(typeId) {
  const types = getPopulationRegionTypes();
  return types.find(function (type) { return type.id === typeId; }) || types[0];
}

/* Chebyshev distance: region (0,1), (1,0) and (1,1) are all one step from
   the home region and cost the same. */
function getPopulationRegionDistance(x, y) {
  return Math.max(Math.abs(Math.round(Number(x) || 0)), Math.abs(Math.round(Number(y) || 0)));
}

/* The terrain must survive a save reload and must not depend on an RNG that
   has already advanced. A stable hash of the colony id and the coordinates is
   enough, and the same map is generated every time. */
function hashPopulationRegion(system, x, y) {
  const text = String(system && system.id ? system.id : "colony") + "|" + x + "|" + y;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0x5bd1e995);
  hash ^= hash >>> 15;
  return hash >>> 0;
}

function pickPopulationRegionType(system, x, y) {
  const types = getPopulationRegionTypes();
  if (!types.length) return "plain";
  if (x === 0 && y === 0) {
    const plain = types.find(function (type) { return type.id === "plain"; });
    return plain ? plain.id : types[0].id;
  }
  const total = types.reduce(function (sum, type) {
    return sum + Math.max(0, Number(type.weight) || 0);
  }, 0);
  if (total <= 0) return types[0].id;
  const roll = (hashPopulationRegion(system, x, y) / 4294967296) * total;
  let acc = 0;
  for (let i = 0; i < types.length; i += 1) {
    acc += Math.max(0, Number(types[i].weight) || 0);
    if (roll < acc) return types[i].id;
  }
  return types[types.length - 1].id;
}

function createPopulationRegionRecord(system, x, y, options) {
  const opts = options || {};
  const requested = typeof opts.type === "string" && opts.type
    ? getPopulationRegionTypeDef(opts.type)
    : null;
  return {
    x: Math.round(Number(x) || 0),
    y: Math.round(Number(y) || 0),
    type: requested ? requested.id : pickPopulationRegionType(system, x, y),
    unlocked: opts.unlocked !== false
  };
}

/* A square spiral used only to migrate the old flat block arrays and to fill
   regions when a hand-built save carries more blocks than region records. */
function getLegacyPopulationRegionCoords(index) {
  const target = Math.max(0, Math.floor(index));
  const coords = [{ x: 0, y: 0 }];
  let ring = 1;
  while (coords.length <= target) {
    for (let x = -ring; x <= ring; x += 1) coords.push({ x: x, y: -ring });
    for (let y = -ring + 1; y <= ring; y += 1) coords.push({ x: ring, y: y });
    for (let x = ring - 1; x >= -ring; x -= 1) coords.push({ x: x, y: ring });
    for (let y = ring - 1; y >= -ring + 1; y -= 1) coords.push({ x: -ring, y: y });
    ring += 1;
  }
  return coords[target];
}

function normalizePopulationRegionRecord(system, record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return null;
  const x = Math.round(Number(record.x));
  const y = Math.round(Number(record.y));
  if (!isFinite(x) || !isFinite(y)) return null;
  record.x = x;
  record.y = y;
  const type = getPopulationRegionTypeDef(record.type);
  record.type = type ? type.id : pickPopulationRegionType(system, x, y);
  /* Stored regions are unlocked by definition; locked regions are projected
     on demand by getPopulationRegion() and never written to this array. */
  record.unlocked = true;
  return record;
}

/* The authoritative region list. It is built lazily so old saves, test
   fixtures and hand-built colonies all get a valid region 0. */
function ensurePopulationRegionState(system) {
  if (!system || typeof system !== "object" || !system.colonized) return [];
  let blocks = Array.isArray(system.populationBlocks) ? system.populationBlocks : null;
  let regions = Array.isArray(system.populationRegions) ? system.populationRegions : [];
  if (!regions.length) {
    const needed = Math.max(1, blocks ? Math.ceil(blocks.length / POPULATION_REGION_BLOCKS) : 1);
    for (let i = 0; i < needed; i += 1) {
      const pos = getLegacyPopulationRegionCoords(i);
      /* Migrated blocks keep the old, unmodified economy: plain everywhere. */
      regions.push(createPopulationRegionRecord(system, pos.x, pos.y, { type: "plain" }));
    }
  }
  const normalised = [];
  const seen = {};
  regions.forEach(function (record) {
    const next = normalizePopulationRegionRecord(system, record);
    if (!next) return;
    const key = next.x + "," + next.y;
    if (seen[key]) return;
    seen[key] = true;
    normalised.push(next);
  });
  if (!normalised.length) {
    normalised.push(createPopulationRegionRecord(system, 0, 0, { type: "plain" }));
    seen["0,0"] = true;
  }
  if (!seen["0,0"]) {
    normalised.unshift(createPopulationRegionRecord(system, 0, 0, { type: "plain" }));
    seen["0,0"] = true;
    if (blocks) blocks.unshift(null, null, null, null);
  }
  if (blocks) {
    let legacyIndex = normalised.length;
    let guard = 0;
    while (normalised.length * POPULATION_REGION_BLOCKS < blocks.length && guard < 10000) {
      let pos = getLegacyPopulationRegionCoords(legacyIndex);
      let safety = 0;
      while (seen[pos.x + "," + pos.y] && safety < 10000) {
        legacyIndex += 1;
        pos = getLegacyPopulationRegionCoords(legacyIndex);
        safety += 1;
      }
      if (safety >= 10000) break;
      const record = createPopulationRegionRecord(system, pos.x, pos.y, { type: "plain" });
      seen[pos.x + "," + pos.y] = true;
      normalised.push(record);
      legacyIndex += 1;
      guard += 1;
    }
  }
  system.populationRegions = normalised;
  if (!Array.isArray(system.populationBlocks)) system.populationBlocks = [];
  if (!system.populationBlocks.length) system.populationBlocks = createPopulationBlocks(system);
  return normalised;
}

function getPopulationRegions(system) {
  return ensurePopulationRegionState(system);
}

function findPopulationRegionIndex(system, x, y) {
  const regions = getPopulationRegions(system);
  const targetX = Math.round(Number(x) || 0);
  const targetY = Math.round(Number(y) || 0);
  return regions.findIndex(function (region) {
    return region.x === targetX && region.y === targetY;
  });
}

/* The region on screen. A locked region is a projection: its terrain is
   deterministic, so navigation can preview what the player would buy without
   adding it to the colony. */
function getPopulationRegion(system, x, y) {
  const regions = getPopulationRegions(system);
  const index = regions.findIndex(function (region) {
    return region.x === Math.round(Number(x) || 0) && region.y === Math.round(Number(y) || 0);
  });
  if (index !== -1) return regions[index];
  const cx = Math.round(Number(x) || 0);
  const cy = Math.round(Number(y) || 0);
  return {
    x: cx,
    y: cy,
    type: pickPopulationRegionType(system, cx, cy),
    unlocked: false
  };
}

function isPopulationRegionUnlocked(system, x, y) {
  return findPopulationRegionIndex(system, x, y) !== -1;
}

function getPopulationRegionBlockIndex(system, x, y, localIndex) {
  const regionIndex = findPopulationRegionIndex(system, x, y);
  if (regionIndex === -1) return -1;
  const local = Math.floor(Number(localIndex) || 0);
  if (local < 0 || local >= POPULATION_REGION_BLOCKS) return -1;
  return regionIndex * POPULATION_REGION_BLOCKS + local;
}

function getPopulationRegionBlocks(system, x, y) {
  const regionIndex = findPopulationRegionIndex(system, x, y);
  const blocks = [];
  for (let local = 0; local < POPULATION_REGION_BLOCKS; local += 1) {
    blocks.push(regionIndex === -1 ? null : getPopulationBlock(system, regionIndex * POPULATION_REGION_BLOCKS + local));
  }
  return blocks;
}

function getPopulationBlockCount(system) {
  const regions = getPopulationRegions(system);
  return Math.max(getPopulationBlocks(system).length, regions.length * POPULATION_REGION_BLOCKS);
}

/* The first region is a 2 x 2 grid. New colonies start with exactly these
   four blocks; a production slot no longer creates or removes a block. */
function createPopulationBlocks(system) {
  const blocks = [];
  for (let i = 0; i < POPULATION_REGION_BLOCKS; i += 1) blocks.push(null);
  return blocks;
}

/* The live block array, normalised so every stored building is a known
   population building with a valid bag. Regions are kept in step lazily. */
function getPopulationBlocks(system) {
  if (!system || typeof system !== "object") return [];
  if (!system.colonized) return [];
  ensurePopulationRegionState(system);
  const blocks = system.populationBlocks;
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

function getPopulationBlockRegion(system, index) {
  if (!isFinite(index) || index < 0) return null;
  const regions = getPopulationRegions(system);
  return regions[Math.floor(index / POPULATION_REGION_BLOCKS)] || null;
}

function getPopulationBlockRegionSlot(system, index) {
  return ((Math.floor(Number(index) || 0) % POPULATION_REGION_BLOCKS) + POPULATION_REGION_BLOCKS) % POPULATION_REGION_BLOCKS;
}

function isPopulationBlockBuildable(system, index) {
  if (!system || !system.colonized) return false;
  const regions = getPopulationRegions(system);
  const regionIndex = Math.floor(Number(index) / POPULATION_REGION_BLOCKS);
  if (!isFinite(regionIndex) || regionIndex < 0 || regionIndex >= regions.length) return false;
  /* A migrated legacy grid can be shorter than its regions: the missing tail
     slots are still valid places to build. */
  return !getPopulationBlock(system, index);
}

/* Place the configured starting buildings in the first blocks of the home
   region. Called on colonisation and on a legacy save migration. */
function createStartingPopulationBlocks(system) {
  system.populationRegions = [createPopulationRegionRecord(system, 0, 0, { type: "plain" })];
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

/* The colony record a fresh or captured world starts with. colonizeSystem()
   and a capture both go through here, so a world taken by force lands in
   exactly the same shape as a settled one: same slots, same maintenance
   policy, same starting population buildings and the same operator defaults.
   The caller owns ownership (system.owner) and the map selection. */
function initializeColonyState(system, population) {
  if (!system) return null;
  const economy = getEconomyConfig();
  system.colonized = true;
  system.foundedTurn = state ? state.turn : 1;
  system.population = Math.max(0, Math.floor(Number(population) || 0));
  system.slots = createPlanetSlots(system);
  system.unlockedBonusSlots = 0;
  system.maintenance = { energy: economy.defaultEnergyPercent };
  system.workerStrategy = economy.defaultWorkerStrategy;
  system.workerOrders = {};
  system.facilityCrews = {};
  system.economyReport = null;
  system.training = null;
  system.trainingReport = null;
  system.edict = null;
  system.edictPace = EDICT_PACE_DEFAULT;
  system.completedNow = false;
  /* Geology survives colonisation and capture. A world built outside the
     galaxy generator (a fixture or a hand-made system) gets its hashed
     deposits on the spot. */
  normalizeColonyMineralProfile(system);
  /* A settled world is no longer a ruin, whatever happened to it before. */
  delete system.razedTurn;
  createStartingPopulationBlocks(system);
  system.specializations = null;
  initializeColonySpecializations(system);
  return system;
}

/* A world taken by force. The planet keeps a share of whoever survived the
   siege and loses every production building: conquest gives the player the
   ground back, not the infrastructure. A rival world carries no population
   count of its own, so it falls back to a fresh colony's head count before
   the share is taken. */
function initializeCapturedColony(system) {
  if (!system) return null;
  const cfg = CONFIG.siege || {};
  const economy = getEconomyConfig();
  const share = typeof cfg.capturedPopulationShare === "number" ? cfg.capturedPopulationShare : 0.5;
  const floor = Math.max(1, cfg.minCapturedPopulation == null ? 2 : cfg.minCapturedPopulation);
  const previous = typeof system.population === "number" && isFinite(system.population)
    ? Math.max(0, Math.floor(system.population))
    : 0;
  const base = previous > 0 ? previous : economy.startingPopulation.colony;
  const population = Math.max(floor, Math.floor(base * share));
  initializeColonyState(system, population);
  system.ruinedTurn = state ? state.turn : null;
  return system;
}

/* ---------- strategic mineral deposits ----------
   Every planet owns a geology record in system.mineralProfile: one or two raw
   minerals, each with the efficiency a Mine works it at (0.3 = 30% of the
   Mine's output). The map is generated from the planet id with a stable hash,
   so the same world always offers the same deposits whether it was rolled at
   galaxy generation, restored from an old save or rebuilt by a scenario
   fixture. The debug console can then overwrite a single colony's percentages.

   A Mine leaves the standard minerals line only when the player pins a
   deposit on it (slot.mineral). Below CONFIG.minerals.mineMinLevel the
   selection is ignored, so a level-1 Mine always mines minerals. A Furnace
   runs one crafted recipe (slot.recipe); without one it idles and consumes
   nothing. Both selections are plain fields on the slot, so they travel with
   the save without a migration. */

function getColonyMineralRng(system) {
  const text = "minerals|" + (system && system.id ? system.id : "planet");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0x5bd1e995);
  hash ^= hash >>> 15;
  let seed = hash >>> 0;
  return function () {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function roundMineralEfficiency(value) {
  const step = Number(getMineralConfig().efficiencyStep);
  const stepValue = isFinite(step) && step > 0 ? step : 0.05;
  const rounded = Math.round((Number(value) || 0) / stepValue) * stepValue;
  return clamp(Math.round(rounded * 10000) / 10000, 0, 1);
}

/* Roll a fresh geology from the planet id: depositsMin..depositsMax raw
   minerals chosen by weight, each with its own efficiency band. */
function rollColonyMineralProfile(system) {
  const cfg = getMineralConfig();
  const rawTypes = getMineralTypes().filter(function (type) { return type.kind === "raw"; });
  const profile = {};
  if (!rawTypes.length) return profile;
  const floor = function (value, fallback) {
    const number = Math.floor(Number(value));
    return isFinite(number) ? number : fallback;
  };
  let minDeposits = clamp(floor(cfg.depositsMin, 1), 0, rawTypes.length);
  let maxDeposits = clamp(floor(cfg.depositsMax, 2), minDeposits, rawTypes.length);
  const rng = getColonyMineralRng(system);
  const count = minDeposits + Math.floor(rng() * (maxDeposits - minDeposits + 1));
  const pool = rawTypes.map(function (type) {
    return { id: type.id, def: type, weight: Math.max(0, Number(type.weight) || 0) };
  });
  for (let picked = 0; picked < count && pool.length; picked += 1) {
    const total = pool.reduce(function (sum, entry) { return sum + entry.weight; }, 0);
    let roll = rng() * (total > 0 ? total : pool.length);
    let chosen = pool.length - 1;
    for (let i = 0; i < pool.length; i += 1) {
      roll -= total > 0 ? pool[i].weight : 1;
      if (roll < 0) {
        chosen = i;
        break;
      }
    }
    const entry = pool.splice(chosen, 1)[0];
    const def = entry.def;
    const low = Math.max(0, Number(def.minEfficiency) || 0);
    const high = Math.max(low, Number(def.maxEfficiency) || low);
    const efficiency = roundMineralEfficiency(low + rng() * (high - low));
    if (efficiency > 0) profile[entry.id] = efficiency;
  }
  return profile;
}

/* A stored geology is validated against the live catalogue: unknown minerals
   are dropped, an efficiency is coerced into 0..1 and rounded to the configured
   step. A missing record is rolled from the planet id; an explicitly empty one
   is respected (the debug console may want a barren test world). */
function normalizeColonyMineralProfile(system) {
  if (!system || typeof system !== "object") return {};
  const source = system.mineralProfile;
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    system.mineralProfile = rollColonyMineralProfile(system);
    return system.mineralProfile;
  }
  const profile = {};
  Object.keys(source).forEach(function (id) {
    if (!isRawMineral(id)) return;
    const efficiency = roundMineralEfficiency(source[id]);
    if (efficiency > 0) profile[id] = efficiency;
  });
  system.mineralProfile = profile;
  return profile;
}

function getColonyMineralProfile(system) {
  return normalizeColonyMineralProfile(system);
}

/* Every raw mineral, present or not, in catalogue order. The picker renders
   this so a zero deposit reads as NO DEPOSIT instead of vanishing. */
function getColonyMineralDeposits(system) {
  const profile = getColonyMineralProfile(system);
  return getMineralOrder("raw").map(function (id) {
    return {
      id: id,
      def: getMineralDef(id),
      efficiency: profile[id] || 0,
      present: (profile[id] || 0) > 0
    };
  });
}

function getColonyMineralEfficiency(system, mineralId) {
  if (!isRawMineral(mineralId)) return 0;
  const profile = getColonyMineralProfile(system);
  return profile[mineralId] || 0;
}

/* Debug-console write path. Clamped and rounded like a generated deposit. */
function setColonyMineralEfficiency(system, mineralId, value) {
  if (!system || !isRawMineral(mineralId)) return null;
  const profile = getColonyMineralProfile(system);
  const efficiency = roundMineralEfficiency(value);
  if (efficiency > 0) profile[mineralId] = efficiency;
  else delete profile[mineralId];
  system.mineralProfile = profile;
  return efficiency;
}

/* The deposit a completed Mine works, or null for the standard minerals line.
   A selection that the level gate no longer allows is ignored rather than
   deleted, so a debug edit of mineMinLevel does not destroy the order. */
function getMineSelection(system, slot) {
  if (!slot || slot.type !== "mine") return null;
  const mineralId = slot.mineral;
  if (!mineralId || !isRawMineral(mineralId)) return null;
  if (getBuildingLevel(slot) < getMineMineralMinLevel()) return null;
  return mineralId;
}

/* One Mine's extraction of one deposit this turn: level output × crew ratio ×
   specialist multiplier × deposit efficiency. efficiency 1 is the standard
   minerals line. */
function getMineDepositRate(system, slot, efficiency, staffedRatio, multiplier) {
  const base = getBuildingOutput("mine", getBuildingLevel(slot)).minerals || 0;
  return base * Math.max(0, Number(staffedRatio) || 0) *
    (typeof multiplier === "number" && multiplier > 0 ? multiplier : 1) *
    Math.max(0, Number(efficiency) || 0);
}

function getMineMineralChangeReason(system, slotIndex, mineralId) {
  if (!system || !system.colonized) return "Only a colony works a mine.";
  const slot = (system.slots || [])[slotIndex];
  if (!slot || slot.type !== "mine") return "That slot is not a Mine.";
  if (slot.underConstruction) return "This Mine is still under construction.";
  const wanted = mineralId && mineralId !== "minerals" ? mineralId : null;
  if (!wanted) return null;
  if (!isRawMineral(wanted)) return "That is not a raw mineral.";
  const gate = getMineMineralMinLevel();
  if (getBuildingLevel(slot) < gate) {
    return "A Mine works deposits from level " + gate + ".";
  }
  if (getColonyMineralEfficiency(system, wanted) <= 0) {
    return "No " + getMineralName(wanted) + " deposit on " + system.name + ".";
  }
  return null;
}

/* Pin a deposit on one Mine, or "minerals" to go back to the standard line. */
function setMineMineral(system, slotIndex, mineralId) {
  const wanted = mineralId && mineralId !== "minerals" ? mineralId : null;
  const reason = getMineMineralChangeReason(system, slotIndex, wanted);
  if (reason) return { ok: false, reason: reason };
  const slot = system.slots[slotIndex];
  if (wanted) slot.mineral = wanted;
  else delete slot.mineral;
  return { ok: true, mineral: wanted, slot: slot };
}

/* The crafted recipe a completed Furnace runs, or null while it idles. */
function getFurnaceRecipeId(slot) {
  if (!slot || slot.type !== "furnace") return null;
  return isCraftedMineral(slot.recipe) ? slot.recipe : null;
}

function getFurnaceRecipeChangeReason(system, slotIndex, recipeId) {
  if (!system || !system.colonized) return "Only a colony runs a furnace.";
  const slot = (system.slots || [])[slotIndex];
  if (!slot || slot.type !== "furnace") return "That slot is not a Furnace.";
  if (slot.underConstruction) return "This Furnace is still under construction.";
  const wanted = recipeId || null;
  if (!wanted) return null;
  if (!isCraftedMineral(wanted)) return "That is not a crafted mineral.";
  if (!Object.keys(getMineralRecipe(wanted)).length) {
    return getMineralName(wanted) + " has no valid recipe.";
  }
  return null;
}

function setFurnaceRecipe(system, slotIndex, recipeId) {
  const wanted = recipeId || null;
  const reason = getFurnaceRecipeChangeReason(system, slotIndex, wanted);
  if (reason) return { ok: false, reason: reason };
  const slot = system.slots[slotIndex];
  if (wanted) slot.recipe = wanted;
  else delete slot.recipe;
  return { ok: true, recipe: wanted, slot: slot };
}

/* Batches one Furnace completes per turn. Fractional: the sector banks the
   remainder (resolveSectorMinerals in core/economy.js). */
function getFurnaceBatchRate(slot, level, staffedRatio, multiplier) {
  const lv = Math.max(1, Math.floor(typeof level === "number" ? level : getBuildingLevel(slot)));
  const scale = Math.max(0, Number(staffedRatio) || 0) *
    (typeof multiplier === "number" && multiplier > 0 ? multiplier : 1);
  return getFurnaceBatchesPerLevel() * lv * scale;
}

/* One completed building's actual yield this turn. The standard resource map
   is scaled by crew and specialists exactly as before; a Mine working a
   deposit replaces its minerals line with that mineral, and a Furnace reports
   its recipe, batch rate and the inputs those batches eat. This is the one
   place the turn pipeline, the ledgers and the cards read a slot's output. */
function getBuildingTurnOutput(system, slot, staffedRatio, multiplier) {
  const level = getBuildingLevel(slot);
  const base = getBuildingOutput(slot.type, level);
  const scale = Math.max(0, Number(staffedRatio) || 0) *
    (typeof multiplier === "number" && multiplier > 0 ? multiplier : 1);
  const standard = {};
  Object.keys(base).forEach(function (key) {
    const value = (Number(base[key]) || 0) * scale;
    if (value) standard[key] = value;
  });
  const result = {
    type: slot.type,
    level: level,
    scale: scale,
    standard: standard,
    mineral: null,
    mineralAmount: 0,
    efficiency: null,
    recipe: null,
    batches: 0,
    crafted: 0,
    consumption: {}
  };
  if (slot.type === "mine") {
    const mineralId = getMineSelection(system, slot);
    if (mineralId) {
      result.mineral = mineralId;
      result.efficiency = getColonyMineralEfficiency(system, mineralId);
      result.mineralAmount = (Number(base.minerals) || 0) * scale * result.efficiency;
      delete standard.minerals;
    }
  } else if (slot.type === "furnace") {
    const recipeId = getFurnaceRecipeId(slot);
    if (recipeId) {
      const inputs = getMineralRecipe(recipeId);
      result.recipe = recipeId;
      result.batches = getFurnaceBatchRate(slot, level, staffedRatio, multiplier);
      result.crafted = result.batches * getMineralRecipeOutput(recipeId);
      Object.keys(inputs).forEach(function (id) {
        result.consumption[id] = inputs[id] * result.batches;
      });
    }
  }
  return result;
}

/* ---------- region terrain and unlock price ---------- */

function getPopulationRegionHousingMultiplier(region, buildingType) {
  const def = getPopulationRegionTypeDef(region && region.type);
  const bonus = def ? Math.max(0, Number(def.housingBonus) || 0) : 0;
  if (!bonus) return 1;
  const targets = Array.isArray(def.housingBuildings) ? def.housingBuildings : ["*"];
  if (!targets.length || targets.indexOf("*") !== -1 || targets.indexOf(buildingType) !== -1) {
    return 1 + bonus;
  }
  return 1;
}

function getPopulationRegionHappinessMultiplier(region, buildingType) {
  const def = getPopulationRegionTypeDef(region && region.type);
  const bonus = def ? Math.max(0, Number(def.happinessBonus) || 0) : 0;
  if (!bonus) return 1;
  const targets = Array.isArray(def.happinessBuildings) ? def.happinessBuildings : [];
  if (!targets.length || targets.indexOf("*") !== -1 || targets.indexOf(buildingType) !== -1) {
    return 1 + bonus;
  }
  return 1;
}

/* Actual housing/happiness of one block, after its region's terrain. */
function getPopulationBlockHousing(system, index) {
  const block = getPopulationBlock(system, index);
  if (!block) return 0;
  const region = getPopulationBlockRegion(system, index);
  return getBuildingHousing(block.type) * getPopulationRegionHousingMultiplier(region, block.type);
}

function getPopulationBlockHappiness(system, index) {
  const block = getPopulationBlock(system, index);
  if (!block) return 0;
  const region = getPopulationBlockRegion(system, index);
  return getBuildingHappiness(block.type) * getPopulationRegionHappinessMultiplier(region, block.type);
}

/* Housing a type would have if built in a given region, for the build picker
   and the construction toast. */
function getPopulationBuildingHousingIn(system, region, type) {
  return getBuildingHousing(type) * getPopulationRegionHousingMultiplier(region, type);
}

function getPopulationBuildingHappinessIn(system, region, type) {
  return getBuildingHappiness(type) * getPopulationRegionHappinessMultiplier(region, type);
}

function getPopulationRegionUnlockCost(system, x, y) {
  const cfg = getPopulationRegionConfig();
  const base = Math.max(0, Number(cfg.unlockBaseMinerals) || 0);
  const growth = Math.max(1, Number(cfg.unlockGrowth) || 1);
  const distance = getPopulationRegionDistance(x, y);
  const raw = distance <= 0 ? 0 : base * Math.pow(growth, distance - 1);
  return {
    distance: distance,
    minerals: Math.max(0, Math.ceil(Math.min(raw, 1e12) - 1e-9))
  };
}

function getPopulationRegionUnlockBlockReason(system, x, y) {
  if (!system || !system.colonized) return "Only a colony opens population regions.";
  if (isPopulationRegionUnlocked(system, x, y)) return "This region is already open.";
  const regions = getPopulationRegions(system);
  const targetX = Math.round(Number(x) || 0);
  const targetY = Math.round(Number(y) || 0);
  const adjacent = regions.some(function (region) {
    return Math.abs(region.x - targetX) <= 1 && Math.abs(region.y - targetY) <= 1;
  });
  if (!adjacent) return "Open a region next to this one first.";
  const cost = getPopulationRegionUnlockCost(system, targetX, targetY);
  const sector = typeof getSector === "function" ? getSector(system.sectorId) : null;
  const sectorName = sector ? sector.name : "this sector";
  const stock = typeof getSectorStock === "function" ? getSectorStock(system.sectorId, "minerals") : 0;
  if (stock < cost.minerals) {
    return "Need " + Math.ceil(cost.minerals - stock) + " more minerals in " + sectorName + ".";
  }
  return null;
}

/* ---------- population purchase orders ----------
   The population menu (js/game/actions.js) and the colony edict governor
   (js/core/colony-edicts.js) both buy population buildings and regions, so
   the validation, the ledger spend and the state mutation live here once.
   These helpers never render or toast: the caller owns the screen and the
   player-facing message. */

function getPopulationBuildingOrderReason(system, blockIndex, type) {
  if (!system || !system.colonized) return "Only a colony raises population buildings.";
  const def = getPopulationBuildingDef(type);
  if (!def) return "That is not a population building.";
  if (!isPopulationBlockBuildable(system, blockIndex)) {
    return "That population block is already occupied.";
  }
  const cost = def.cost && def.cost.minerals ? def.cost.minerals : 0;
  const stock = typeof getSectorStock === "function" ? getSectorStock(system.sectorId, "minerals") : 0;
  if (stock < cost) {
    const sector = typeof getSector === "function" ? getSector(system.sectorId) : null;
    return "Need " + cost + " minerals in " + (sector ? sector.name : "this sector") +
      " (" + formatAmount(Math.max(0, stock)) + " held).";
  }
  return null;
}

/* Pay for one population block and start its timed order. A legacy grid can
   be shorter than its regions, so a trailing slot grows the storage first. */
function startPopulationBuildingOrder(system, blockIndex, type) {
  const reason = getPopulationBuildingOrderReason(system, blockIndex, type);
  if (reason) return { ok: false, reason: reason };
  const def = getPopulationBuildingDef(type);
  const cost = def.cost && def.cost.minerals ? def.cost.minerals : 0;
  if (!spendSectorCost(system.sectorId, { minerals: cost })) {
    return { ok: false, reason: "Not enough minerals in this sector." };
  }
  const blocks = getPopulationBlocks(system);
  while (blocks.length <= blockIndex) blocks.push(null);
  const turns = getBuildingBuildTurns(type, 1);
  blocks[blockIndex] = startConstructionJob({
    type: type,
    underConstruction: true,
    bag: createPopulationBag()
  }, turns);
  system.completedNow = false;
  return {
    ok: true,
    type: type,
    def: def,
    blockIndex: blockIndex,
    cost: { minerals: cost },
    turns: turns,
    block: blocks[blockIndex]
  };
}

/* Open one adjacent population region. The caller selected the coordinates;
   this helper owns the adjacency, the price and the block-grid growth. */
function startPopulationRegionOrder(system, x, y) {
  const targetX = Math.round(Number(x) || 0);
  const targetY = Math.round(Number(y) || 0);
  const reason = getPopulationRegionUnlockBlockReason(system, targetX, targetY);
  if (reason) return { ok: false, reason: reason };
  const cost = getPopulationRegionUnlockCost(system, targetX, targetY);
  if (!spendSectorCost(system.sectorId, { minerals: cost.minerals })) {
    return { ok: false, reason: "Not enough minerals in this sector." };
  }
  const regions = getPopulationRegions(system);
  regions.push(createPopulationRegionRecord(system, targetX, targetY));
  const blocks = getPopulationBlocks(system);
  /* Fill every earlier region to four slots before appending the new one, so
     regionIndex * 4 + local stays true even for a migrated legacy grid. */
  while (blocks.length < regions.length * POPULATION_REGION_BLOCKS) blocks.push(null);
  system.completedNow = false;
  return {
    ok: true,
    x: targetX,
    y: targetY,
    cost: cost,
    region: regions[regions.length - 1],
    typeDef: getPopulationRegionTypeDef(getPopulationRegion(system, targetX, targetY).type)
  };
}

/* A short, value-driven line for the region header. Editing a bonus in the
   debug console changes this text because it is built from the numbers. */
function getPopulationRegionTypeEffectText(typeId) {
  const def = getPopulationRegionTypeDef(typeId);
  if (!def) return "No terrain bonus";
  const percent = function (value) {
    const pct = Math.round(Math.max(0, Number(value) || 0) * 1000) / 10;
    return "+" + pct + "%";
  };
  const names = function (list) {
    const targets = Array.isArray(list) ? list : [];
    if (!targets.length || targets.indexOf("*") !== -1) return "all population buildings";
    return targets.map(function (type) {
      return BUILDINGS[type] ? BUILDINGS[type].name : type;
    }).join(", ");
  };
  const parts = [];
  if (Number(def.housingBonus) > 0) {
    parts.push(percent(def.housingBonus) + " housing · " + names(def.housingBuildings));
  }
  if (Number(def.happinessBonus) > 0) {
    parts.push(percent(def.happinessBonus) + " happiness · " + names(def.happinessBuildings));
  }
  return parts.length ? parts.join(" · ") : "No terrain bonus";
}

/* Housing and happiness are building outputs now. Only completed blocks
   count, so a construction site houses nobody until the turn resolves. */
function getColonyHousingCapacity(system) {
  let capacity = 0;
  getPopulationBlocks(system).forEach(function (block, index) {
    if (!block || block.underConstruction) return;
    /* Region terrain multiplies the building's base housing. */
    capacity += getPopulationBlockHousing(system, index);
  });
  return capacity;
}

function getColonyHappinessBonus(system) {
  let bonus = 0;
  getPopulationBlocks(system).forEach(function (block, index) {
    if (!block || block.underConstruction) return;
    bonus += getPopulationBlockHappiness(system, index);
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

/* ---------- building levels and refits ---------- */

/* A brand-new building is laid down at the highest unlocked level the colony
   can already crew, so a build order can never create a facility that is dead
   on arrival. The tech tree still raises the cap: with level 3 researched and
   only 5 people, a new Mine opens at level 1 and is refitted to level 2 once
   the colony reaches 15 and to level 3 at 40. Support buildings (Lab, Embassy)
   have no population gate, so they still open at the unlocked cap. Level 1 is
   the floor: a colony below even that gate can raise the building, but the
   finished facility stays blocked until the colony grows enough to crew it. */
function getBuildingBuildLevel(system, type) {
  const unlocked = getBuildingUnlockedLevel(type);
  const population = getColonyPopulation(system);
  let level = 1;
  for (let next = 1; next <= unlocked; next += 1) {
    if (population >= getBuildingMinPopulation(type, next)) level = next;
  }
  return level;
}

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
function isTechExclusiveLocked(id) {
  const tech = TECHS[id];
  return !!(tech && tech.exclusive && state.tech.exclusiveChoice &&
    state.tech.exclusiveChoice !== id);
}

function techLockReason(id) {
  const tech = TECHS[id];
  if (!tech || hasTech(id)) return null;
  if (isTechExclusiveLocked(id)) {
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
