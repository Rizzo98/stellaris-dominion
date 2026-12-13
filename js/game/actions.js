/* ============================================================
   PLAYER ACTIONS — colonise, build, population upkeep, crew and specialist
   posts, auto substitution and research
   These functions validate a choice, mutate state and repaint.
   ============================================================ */

function colonizeSystem(systemId) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  if (!system) return;
  const reason = getColonizeBlockReason(system);
  if (reason) {
    toast(reason);
    return;
  }
  /* Colonisation is paid by the sector that gains the world, so a new
     frontier must be supplied by trade before it can be settled. */
  if (!spendSectorCost(system.sectorId, { minerals: CONFIG.colonizeCost.minerals })) {
    toast("Not enough minerals.");
    return;
  }
  state.resources.influence -= CONFIG.colonizeCost.influence;
  /* One colony record for both a settled world and a captured one: fresh
     slots, the shared maintenance policy, the starting Housing Block and an
     all-worker population mix. */
  initializeColonyState(system, getEconomyConfig().startingPopulation.colony);
  markHexExplored(system.row, system.col, system.sectorId);
  state.ui.selectedHex = hexKey(system.row, system.col);
  state.ui.selectedSystem = system.id;
  state.ui.selectedTab = "world";
  state.ui.shipSelection = [];
  renderAll();
  els.planetScroll.scrollTop = 0;
  els.planetScreen.classList.remove("hidden");
  toast("Colony founded on " + system.name + ".");
}

function buildInSlot(systemId, slotIndex, type) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  const def = BUILDINGS[type];
  if (!system || !def || !system.colonized) return;
  if (def.populationBuilding) {
    toast("Population buildings are raised from the population menu, not a production slot.");
    return;
  }
  if (!isSlotBuildable(system, slotIndex)) return;
  if (getSectorStock(system.sectorId, "minerals") < def.cost.minerals) {
    toast("Not enough minerals in " + (getSector(system.sectorId) || { name: "this sector" }).name + ".");
    return;
  }
  spendSectorCost(system.sectorId, { minerals: def.cost.minerals });
  /* New construction opens at the highest unlocked level this colony can
     already crew, not blindly at the tech cap: a facility below its level's
     population gate produces nothing, so a fresh order must never land dead on
     arrival. Higher levels stay unlocked and are reached by refit as the
     colony grows. A level above 1 also pays its extra construction time. */
  const unlockedLevel = getBuildingUnlockedLevel(type);
  const builtLevel = getBuildingBuildLevel(system, type);
  const buildTurns = getBuildingBuildTurns(type, builtLevel);
  system.slots[slotIndex] = startConstructionJob({
    type: type,
    level: builtLevel,
    underConstruction: true
  }, buildTurns);
  system.completedNow = false;
  const returnToBuildings = !!(state.ui.sheet && state.ui.sheet.kind === "build");
  closeSheet();
  renderAll();
  if (returnToBuildings && typeof openProductionBuildingsSheet === "function") {
    openProductionBuildingsSheet(system.id);
  }
  const workers = getBuildingWorkers(type, builtLevel);
  const minPopulation = getBuildingMinPopulation(type, builtLevel);
  const levelName = getBuildingLevelName(type, builtLevel);
  const capNote = builtLevel < unlockedLevel
    ? " This colony caps the order at LVL " + builtLevel + " of " + unlockedLevel +
      " unlocked; refit it as the colony grows."
    : "";
  toast(def.name + " under construction" +
    (builtLevel > 1 ? " at LVL " + builtLevel + (levelName ? " (" + levelName + ")" : "") : "") +
    ". Online " + formatConstructionTurnsAway(buildTurns) +
    (workers ? " — it needs " + workers + (workers === 1 ? " worker" : " workers") : "") +
    (minPopulation ? " and a colony of at least " + minPopulation + "." : ".") +
    capNote);
}

/* A population building lives in the population menu's block grid, not in a
   production slot. The order is paid from the colony's sector, runs for its own
   build time (a Housing Block 1 turn, the other four 2 turns) and immediately
   returns the player to the population menu so they can see the new block
   under construction. Validation, the spend and the timed order live in
   startPopulationBuildingOrder() (js/core/colony.js), shared with the colony
   edict governor. */
function buildPopulationBuilding(systemId, blockIndex, type) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  const def = getPopulationBuildingDef(type);
  if (!system || !def || !system.colonized) return false;
  const result = startPopulationBuildingOrder(system, blockIndex, type);
  if (!result.ok) {
    toast(result.reason);
    return false;
  }
  renderAll();
  if (typeof openPopulationSheet === "function") openPopulationSheet(system.id, "housing");
  const region = getPopulationBlockRegion(system, blockIndex);
  const housing = getPopulationBuildingHousingIn(system, region, type);
  const happiness = getPopulationBuildingHappinessIn(system, region, type);
  const trainingEffort = getTrainingEffortForBuilding(type);
  const specialization = def.specialization ? getSpecializationDef(def.specialization) : null;
  const effect = housing > 0
    ? " · +" + formatAmount(housing) + " housing" + (specialization ? " · grows " + specialization.plural : "")
    : trainingEffort > 0
      ? " · +" + formatAmount(trainingEffort) + " training effort per turn"
      : " · +" + formatAmount(happiness) + " happiness";
  toast(def.name + " under construction" + effect + ". Online " + formatConstructionTurnsAway(result.turns) + ".");
  return true;
}

/* ---------- population regions ----------
   The population viewer is a window onto an endless 2 x 2 region grid. Moving
   the window is free and never touches the run; opening a region is the paid
   action. A region must share an edge or a corner with an already open one,
   and its price follows the exponential distance curve in CONFIG. */

function stepPopulationRegion(systemId, dx, dy) {
  if (state.phase !== "actions") return false;
  if (typeof getPopulationRegionView !== "function" || typeof setPopulationRegionView !== "function") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const view = getPopulationRegionView(system);
  const stepX = Math.round(Number(dx) || 0);
  const stepY = Math.round(Number(dy) || 0);
  setPopulationRegionView(system, view.x + stepX, view.y + stepY);
  if (state.ui.sheet && state.ui.sheet.kind === "population" && state.ui.sheet.systemId === system.id) {
    if (typeof refreshOpenSheet === "function") refreshOpenSheet();
    /* The repaint replaces the compass button that was clicked. Put focus back
       on the same arrow so repeated keyboard activation keeps moving. */
    if (typeof els !== "undefined" && els.sheetBody && typeof els.sheetBody.querySelector === "function") {
      const next = els.sheetBody.querySelector('[data-region-step="' + stepX + ":" + stepY + '"]');
      if (next && typeof next.focus === "function") {
        try {
          next.focus({ preventScroll: true });
        } catch (error) {
          next.focus();
        }
      }
    }
  }
  return true;
}

function unlockPopulationRegion(systemId, x, y) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const targetX = Math.round(Number(x) || 0);
  const targetY = Math.round(Number(y) || 0);
  /* Adjacency, price and block-grid growth live in startPopulationRegionOrder()
     (js/core/colony.js), shared with the colony edict governor. */
  const result = startPopulationRegionOrder(system, targetX, targetY);
  if (!result.ok) {
    toast(result.reason);
    return false;
  }
  if (typeof setPopulationRegionView === "function") setPopulationRegionView(system, targetX, targetY);
  renderAll();
  /* Repaint in place when the player is already in the population sheet: a
     full reopen would scroll back to the hero and hide the region they just
     bought. */
  if (state.ui.sheet && state.ui.sheet.kind === "population" && state.ui.sheet.systemId === system.id) {
    if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  } else if (typeof openPopulationSheet === "function") {
    openPopulationSheet(system.id, "housing");
  }
  const typeDef = result.typeDef;
  toast("Region " + targetX + "," + targetY + " opened · " + (typeDef ? typeDef.label : "Plain") +
    " · " + result.cost.minerals + " ⛏ spent.");
  return true;
}

/* Bonus slots are opened in order. The planet was generated with a fixed
   number of them; the player pays energy + minerals to make the next one
   buildable. */
function unlockPlanetSlot(systemId, slotIndex) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  if (!system) return;
  const reason = getSlotUnlockBlockReason(system, slotIndex);
  if (reason) {
    toast(reason);
    return;
  }
  const cost = getSlotUnlockCost(system);
  if (!spendSectorCost(system.sectorId, cost)) {
    toast("Not enough resources in this sector.");
    return;
  }
  const returnToBuildings = !!(state.ui.sheet && state.ui.sheet.kind === "buildings");
  system.unlockedBonusSlots = getUnlockedBonusSlots(system) + 1;
  system.completedNow = false;
  renderAll();
  if (returnToBuildings && typeof openProductionBuildingsSheet === "function") {
    openProductionBuildingsSheet(system.id);
  }
  toast("Bonus building slot opened on " + system.name + ".");
}

/* A completed tech only raises the level a building MAY be refitted to.
   This order is the only thing that changes a standing building. It targets
   the highest unlocked level the colony can already crew, is priced per level
   gained at half the build cost, and waits the difference between that target
   level's build time and the current level's. The building stays online at its
   current level while the refit runs and switches when the job completes.
   A supported intermediate level is never blocked by a higher gate: a
   20-person colony refits to level 2 even when level 3 is researched, and the
   level-3 order waits until the colony grows to 40 (js/core/colony.js
   getBuildingRefitTarget / getBuildingRefitPopulationReason). */
function upgradeBuilding(systemId, slotIndex) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const slot = (system.slots || [])[slotIndex];
  if (!slot || slot.underConstruction) return false;
  const def = BUILDINGS[slot.type];
  if (!def) return false;
  if (slot.refit) {
    toast("A refit is already in progress on this " + def.name + ".");
    renderAll();
    return false;
  }
  const level = getBuildingLevel(slot);
  const target = getBuildingRefitTarget(system, slot.type, level);
  if (target <= level) {
    const blockedLevel = getBuildingRefitBlockedLevel(system, slot.type, level);
    toast(blockedLevel
      ? getBuildingRefitPopulationReason(system, slot.type, blockedLevel)
      : "No researched refit is waiting for this " + def.name + ".");
    renderAll();
    return false;
  }
  const populationReason = getBuildingRefitPopulationReason(system, slot.type, target);
  if (populationReason) {
    toast(populationReason);
    renderAll();
    return false;
  }
  const cost = getBuildingRefitOrderCost(slot.type, level, target);
  const sector = getSector(system.sectorId);
  const stock = getSectorStock(system.sectorId, "minerals");
  if (stock < cost.minerals) {
    toast("Need " + cost.minerals + " minerals in " + (sector ? sector.name : "this sector") +
      " for the refit (" + formatAmount(Math.max(0, stock)) + " held).");
    renderAll();
    return false;
  }
  spendSectorCost(system.sectorId, cost);
  const turns = getBuildingRefitTurns(slot.type, level, target);
  slot.refit = startConstructionJob({ fromLevel: level, toLevel: target }, turns);
  system.completedNow = false;
  renderAll();
  if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  toast(def.name + " refit to level " + target + " ordered · " + formatConstructionTurns(turns) +
    " · −" + cost.minerals + " ⛏. It keeps working at level " + level + " until the refit lands.");
  return true;
}

/* Spaceport refits. A researched ship tech does not touch a standing hull;
   the player orders the refit while the ship sits in a sector that holds an
   operational spaceport. Every waiting level is installed in one order. */
function upgradeShip(shipId) {
  if (state.phase !== "actions") return false;
  const location = findShipLocation(shipId);
  if (!location) return false;
  const sectorId = location.sectorId;
  const ship = location.ship;
  const reason = getShipRefitBlockReason(ship, sectorId);
  if (reason) {
    toast(reason);
    if (state.ui.selectedHex) renderPlanet();
    return false;
  }
  const pending = getShipPendingUpgrades(ship);
  const cost = getShipRefitCost(ship);
  if (!spendSectorCost(sectorId, { minerals: cost.minerals })) {
    toast("Not enough minerals for the refit.");
    return false;
  }
  const hullBefore = getShipHull(ship);
  const maxBefore = getShipHullMax(ship);
  const upgrades = ensureShipUpgrades(ship);
  pending.forEach(function (entry) {
    upgrades[entry.stat] = entry.to;
  });
  /* New plating arrives fitted: a hull refit raises the health pool by the
     same amount it raises the maximum. */
  const maxAfter = getShipHullMax(ship);
  ship.hull = clamp(hullBefore + (maxAfter - maxBefore), 1, maxAfter);
  if (state.ui.selectedHex) {
    renderPlanet();
    renderMap();
    renderTopbar();
  } else {
    renderAll();
  }
  const stats = pending.map(function (entry) {
    return SHIP_UPGRADE_STAT_META[entry.stat].short + " L" + entry.to;
  }).join(" · ");
  toast(ship.name + " refitted · " + stats + " · −" + cost.minerals + " ⛏.");
  return true;
}

/* Emergency repair. The spaceport's free slow repair still ticks every
   turn; this order tops a hull up now for minerals. */
function repairShip(shipId) {
  if (state.phase !== "actions") return false;
  const location = findShipLocation(shipId);
  if (!location) return false;
  const sectorId = location.sectorId;
  const ship = location.ship;
  const reason = getShipRepairBlockReason(ship, sectorId);
  if (reason) {
    toast(reason);
    if (state.ui.selectedHex) renderPlanet();
    return false;
  }
  const cost = getShipRepairCost(ship);
  if (!spendSectorCost(sectorId, { minerals: cost.minerals })) {
    toast("Not enough minerals for the repair.");
    return false;
  }
  ship.hull = getShipHullMax(ship);
  if (state.ui.selectedHex) {
    renderPlanet();
    renderMap();
    renderTopbar();
  } else {
    renderAll();
  }
  toast(ship.name + " repaired · +" + cost.hull + " 🛡 · −" + cost.minerals + " ⛏.");
  return true;
}

/* The population menu's one stepper. Energy funds the population's power
   draw as a percentage of the full requirement, charged to the colony's
   sector every turn. "sustenance" stays an accepted alias for older callers;
   the retired "housing"/"minerals" axis now explains where housing moved. */
function normalizeMaintenanceAxis(axis) {
  if (axis === "sustenance") return "energy";
  return axis;
}

function adjustPopulationUpkeep(systemId, axis, delta) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const normalized = normalizeMaintenanceAxis(axis);
  if (normalized !== "energy") {
    toast("Housing investment was replaced by population buildings. Build housing blocks, Academia, schools or a Schola in the population menu.");
    return false;
  }
  const result = adjustColonyMaintenance(system, normalized, delta);
  if (!result.ok) {
    toast(result.reason);
    if (typeof refreshPopulationSheet === "function") refreshPopulationSheet();
    return false;
  }
  renderAll();
  if (typeof refreshPopulationSheet === "function") refreshPopulationSheet();
  return true;
}

/* Training allocation. Each press moves one point between a specialist pool
   and the colony's unassigned training effort; the spend itself happens in the
   end-turn pipeline, so this only changes the standing policy. */
function adjustColonyTraining(systemId, specializationId, delta) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const result = adjustColonyTrainingAllocation(system, specializationId, delta);
  if (!result.ok) {
    toast(result.reason);
    if (typeof refreshPopulationSheet === "function") refreshPopulationSheet();
    return false;
  }
  renderAll();
  if (typeof refreshPopulationSheet === "function") refreshPopulationSheet();
  return true;
}

/* Return every point to the unassigned pool. Progress already banked in each
   pool is kept, so clearing the assignment never wastes training. An active
   edict owns the split, so the reset is refused with the same reason as the
   steppers. */
function resetColonyTraining(systemId) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const edict = typeof getColonyEdictDef === "function" ? getColonyEdictDef(system) : null;
  if (edict) {
    toast("The " + edict.name + " edict manages this colony's training effort. Set the colony to manual to reset it.");
    return false;
  }
  const plan = getColonyTrainingPlan(system);
  if (!plan.effort) {
    toast("Build a Training Center to earn training effort.");
    return false;
  }
  if (!plan.used) return true;
  const record = ensureColonyTrainingState(system);
  TRAINING_SPECIALIZATIONS.forEach(function (id) { record.allocations[id] = 0; });
  renderAll();
  if (typeof refreshPopulationSheet === "function") refreshPopulationSheet();
  toast("Training effort returned to the unassigned pool.");
  return true;
}

/* Set or clear one colony's population edict. The governor only acts at the
   end of a turn, but the training split changes immediately so the sheet the
   player is reading matches the standing policy. */
function setColonyEdict(systemId, edictId) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const requested = edictId == null || edictId === "" || edictId === "manual"
    ? null
    : String(edictId);
  if (requested && !EDICTS[requested]) return false;
  if (getColonyEdictId(system) === requested) return true;
  system.edict = requested;
  system.edictPace = getColonyEdictPaceId(system);
  if (requested) applyColonyEdictTraining(system);
  renderAll();
  if (state.ui.sheet && state.ui.sheet.kind === "population" && state.ui.sheet.systemId === system.id) {
    if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  }
  const def = requested ? EDICTS[requested] : null;
  toast(def
    ? def.name + " edict set on " + system.name +
      ". The governor places one population order per end-turn."
    : "Manual population management restored on " + system.name + ".");
  return true;
}

/* Change one colony's buying pace. The pace is shared by every non-manual
   policy; a manual colony keeps the stored value so the next edict inherits
   it, but the governor ignores it while manual. */
function setColonyEdictPace(systemId, paceId) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const requested = normalizeColonyEdictPace(paceId);
  if (getColonyEdictPaceId(system) === requested) return true;
  system.edictPace = requested;
  renderAll();
  if (state.ui.sheet && state.ui.sheet.kind === "population" && state.ui.sheet.systemId === system.id) {
    if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  }
  const def = EDICT_PACES[requested];
  toast("Buying pace set to " + def.name + " on " + system.name +
    (getColonyEdictId(system) ? "." : ". It applies when an edict is active."));
  return true;
}

/* ---------- strategic mineral orders ----------
   A Mine works one deposit and a Furnace runs one recipe. Both are free
   orders on a completed building: the choice is saved on the slot and the
   turn pipeline picks it up. The picker closes back onto the building sheet
   it was opened from, exactly like the population build picker. */

function selectMineMineral(systemId, slotIndex, mineralId) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const result = setMineMineral(system, slotIndex, mineralId);
  if (!result.ok) {
    toast(result.reason);
    return false;
  }
  renderAll();
  const slot = (system.slots || [])[slotIndex];
  if (typeof openProductionBuildingSheet === "function") {
    openProductionBuildingSheet(system.id, slotIndex);
  }
  if (!result.mineral) {
    toast(system.name + " Mine back on the standard minerals line.");
    return true;
  }
  const efficiency = getColonyMineralEfficiency(system, result.mineral);
  const level = slot ? getBuildingLevel(slot) : 1;
  const rate = slot ? getMineDepositRate(system, slot, efficiency, 1, 1) : 0;
  toast("Mine working " + getMineralName(result.mineral) + " · " +
    Math.round(efficiency * 100) + "% efficiency · full crew pays " +
    formatAmount(rate) + " " + getMineralIcon(result.mineral) + " / turn.");
  return true;
}

function selectFurnaceRecipe(systemId, slotIndex, recipeId) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const wanted = recipeId === "none" ? null : recipeId;
  const result = setFurnaceRecipe(system, slotIndex, wanted);
  if (!result.ok) {
    toast(result.reason);
    return false;
  }
  renderAll();
  if (typeof openProductionBuildingSheet === "function") {
    openProductionBuildingSheet(system.id, slotIndex);
  }
  if (!result.recipe) {
    toast(system.name + " Furnace set to idle.");
    return true;
  }
  const inputs = getMineralRecipe(result.recipe);
  const cost = Object.keys(inputs).map(function (id) {
    return inputs[id] + " " + getMineralIcon(id);
  }).join(" · ");
  toast("Furnace running " + getMineralName(result.recipe) + " · eats " + cost +
    " per batch · pays " + getMineralRecipeOutput(result.recipe) + " " +
    getMineralIcon(result.recipe) + ".");
  return true;
}

/* Explicit crew orders. Pressing + or − on a facility pins every completed
   building's current crew and then moves one worker, so the player's
   allocation is deterministic and the rest of the colony does not silently
   reshuffle. */
function adjustFacilityWorkers(systemId, slotIndex, delta) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const result = adjustFacilityWorkersOrder(system, slotIndex, delta);
  if (!result.ok) {
    toast(result.reason);
    renderAll();
    return false;
  }
  renderAll();
  if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  toast("Crew reassigned on " + system.name + ": " + result.workers + " workers.");
  return true;
}

/* Place one specialist on a production building. A full crew swaps out a
   generic worker; an understaffed one opens a post. The explicit composition is
   saved on the colony and the open sheet repaints in place. */
function assignFacilitySpecialist(systemId, slotIndex, specializationId) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const result = changeFacilitySpecialistOrder(system, slotIndex, specializationId, 1);
  if (!result.ok) {
    toast(result.reason);
    renderAll();
    if (typeof refreshOpenSheet === "function") refreshOpenSheet();
    return false;
  }
  renderAll();
  if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  const slot = (system.slots || [])[slotIndex];
  const building = slot && BUILDINGS[slot.type] ? BUILDINGS[slot.type].name : "the building";
  toast(result.specialization.name + " assigned to " + building +
    (result.swapped ? "; one common worker moved to the pool." : "; one more post is now filled."));
  return true;
}

function removeFacilitySpecialist(systemId, slotIndex, specializationId) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const result = changeFacilitySpecialistOrder(system, slotIndex, specializationId, -1);
  if (!result.ok) {
    toast(result.reason);
    renderAll();
    if (typeof refreshOpenSheet === "function") refreshOpenSheet();
    return false;
  }
  renderAll();
  if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  const slot = (system.slots || [])[slotIndex];
  const building = slot && BUILDINGS[slot.type] ? BUILDINGS[slot.type].name : "the building";
  toast(result.specialization.name + " removed from " + building + " and returned to the colony pool.");
  return true;
}

/* The per-building auto-substitution switch. While it is on, an idle matching
   specialist replaces a generic worker in this building automatically. */
function setFacilityAutoSubstitution(systemId, slotIndex, enabled) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const result = setFacilityAutoSubstituteOrder(system, slotIndex, enabled);
  if (!result.ok) {
    toast(result.reason);
    renderAll();
    if (typeof refreshOpenSheet === "function") refreshOpenSheet();
    return false;
  }
  renderAll();
  if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  toast(result.enabled
    ? "Auto substitution on: matching specialists will replace common workers here."
    : "Auto substitution off: this crew only changes when you assign it.");
  return true;
}

function resetFacilityCrew(systemId, slotIndex) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const result = resetFacilityCrewOrder(system, slotIndex);
  if (!result.ok) {
    toast(result.reason);
    return false;
  }
  renderAll();
  if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  toast("This building is back on automatic crews.");
  return true;
}

function setWorkerStrategy(systemId, strategyId) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  const cfg = getEconomyConfig();
  const strategy = (cfg.workerStrategies || []).find(function (entry) { return entry.id === strategyId; });
  if (!strategy) return false;
  if (system.workerStrategy === strategyId) return true;
  system.workerStrategy = strategyId;
  renderAll();
  if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  toast(hasWorkerOrders(system)
    ? strategy.label + " selected. Reset crews to auto to apply it."
    : "Automatic crews: " + strategy.label + ".");
  return true;
}

function resetFacilityWorkers(systemId) {
  if (state.phase !== "actions") return false;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return false;
  clearWorkerOrders(system);
  clearFacilityCrewOrders(system);
  renderAll();
  if (typeof refreshOpenSheet === "function") refreshOpenSheet();
  toast("Workforce back on automatic " + getWorkerStrategyLabel(getWorkerStrategy(system)).toLowerCase() + ".");
  return true;
}

/* Space structures are built by a builder in an empty hex. Each type carries
   its own buildTime (a gate 5 turns, a stronghold 4, the rest 3); only one
   structure fits in a hex. */
function buildStructure(type) {
  if (state.phase !== "actions" || !state.ui.selectedHex) return;
  const def = STRUCTURE_TYPES[type];
  if (!def) return;
  const sector = getCurrentSector();
  if (!sector) return;
  const pos = parseHexKey(state.ui.selectedHex);
  if (!isInsideSector(pos.row, pos.col)) return;

  const system = getSystemAtHex(pos.row, pos.col, sector.id);
  if (system) {
    toast("Builders can only build in hexes without a planet.");
    return;
  }
  if (!hasBuilderAt(pos.row, pos.col, sector.id)) {
    toast("A builder must be in this hex.");
    return;
  }
  if (getStructureAt(pos.row, pos.col, sector.id)) {
    toast("This hex already has a structure.");
    return;
  }
  const cost = def.cost.minerals || 0;
  if (getSectorStock(sector.id, "minerals") < cost) {
    toast("Not enough minerals in " + sector.name + ".");
    return;
  }

  spendSectorCost(sector.id, { minerals: cost });
  const key = hexKey(pos.row, pos.col);
  const buildTurns = getStructureBuildTurns(type);
  sector.structures[key] = startConstructionJob({
    type: type,
    owner: "player",
    underConstruction: true,
    key: key,
    sectorId: sector.id,
    /* A new stronghold launches at the full player maximum, so stronghold
       hull techs never leave a fresh platform looking damaged. */
    hull: type === "stronghold"
      ? getStructureHullMax({ type: "stronghold", owner: "player" })
      : undefined
  }, buildTurns);
  if (def.trade) {
    sector.structures[key].trade = { targetSectorId: null, energy: 0, minerals: 0 };
  }
  markHexExplored(pos.row, pos.col, sector.id);
  renderAll();
  toast(def.name + " under construction. Online " + formatConstructionTurnsAway(buildTurns) + ".");
}

/* Trading center controls. The route is saved immediately; it ships at the
   end of the turn only while the gate link is valid. */
function setTradingCenterTargetAt(sectorId, key, targetSectorId, routeIndex) {
  if (state.phase !== "actions") return false;
  const result = setTradingCenterTarget(sectorId, key, targetSectorId, routeIndex);
  if (!result.ok) {
    toast(result.reason);
    renderPlanet();
    return false;
  }
  renderAll();
  if (result.cleared) {
    toast("Trade route cleared.");
  } else {
    toast("Trade route set to " + result.target.name + ".");
  }
  return true;
}

function adjustTradingCenterAmountAt(sectorId, key, resource, delta, routeIndex) {
  if (state.phase !== "actions") return false;
  const result = adjustTradingCenterAmount(sectorId, key, resource, delta, routeIndex);
  if (!result.ok) {
    toast(result.reason);
    return false;
  }
  renderAll();
  return true;
}

function clearTradingCenterRouteAt(sectorId, key, routeIndex) {
  if (state.phase !== "actions") return false;
  const result = clearTradingCenterRoute(sectorId, key, routeIndex);
  if (!result.ok) {
    toast(result.reason);
    return false;
  }
  renderAll();
  toast("Trade route cleared.");
  return true;
}

/* Spaceports are the only shipyards. A ship is laid down now and launches
   into the spaceport hex after its build time (one turn for every ship). */
function buildShipAtSpaceport(typeId) {
  if (state.phase !== "actions" || !state.ui.selectedHex) return;
  const sector = getCurrentSector();
  if (!sector) return;
  const pos = parseHexKey(state.ui.selectedHex);
  if (!isInsideSector(pos.row, pos.col)) return;

  const structure = getStructureAt(pos.row, pos.col, sector.id);
  if (!structure || !isPlayerStructure(structure) ||
      structure.type !== "spaceport" || structure.underConstruction) {
    toast("An operational spaceport is required to build ships.");
    return;
  }
  const type = SHIP_TYPES[typeId];
  if (!type) return;
  if (!isShipUnlocked(typeId)) {
    const required = type.requiresTech && TECHS[type.requiresTech] ? TECHS[type.requiresTech] : null;
    toast("The " + type.name + " hull is not researched yet" +
      (required ? " · finish " + required.name + " first." : "."));
    return;
  }
  const cost = type.cost ? type.cost.minerals : 0;
  if (getSectorStock(sector.id, "minerals") < cost) {
    toast("Not enough minerals in " + sector.name + ".");
    return;
  }

  const buildTime = Math.max(1, type.buildTime || 1);
  spendSectorCost(sector.id, { minerals: cost });
  state.shipSerial = (state.shipSerial || 0) + 1;
  /* A hull laid down now launches with every researched refit already
     installed; older hulls catch up through the UPGRADE button on their fleet row. */
  const ship = createShip(typeId, {
    id: "ship-" + state.runId + "-built-" + state.shipSerial,
    name: type.name + " " + state.shipSerial,
    owner: "player",
    upgrades: getShipResearchedLevels(typeId)
  });
  structure.queue = structure.queue || [];
  structure.queue.push({
    ship: ship,
    orderedTurn: state.turn,
    readyTurn: state.turn + buildTime
  });
  markHexExplored(pos.row, pos.col, sector.id);
  renderAll();
  toast(type.name + " laid down. " + (buildTime === 1 ? "Ready next turn." : "Ready in " + buildTime + " turns."));
}

/* ---------- research queue ---------- */

/* The queue is the list of projects waiting behind the active one, kept in
   dependency order: a technology may join only if every direct prerequisite
   is already researched, currently running, or queued before it. Promotions
   still scan for the first ready entry, so a transiently locked row never
   blocks a ready one from an older save. */
function getResearchQueue() {
  if (!state || !state.tech) return [];
  if (!Array.isArray(state.tech.queue)) state.tech.queue = [];
  return state.tech.queue;
}

function getQueuedResearchIndex(id) {
  return getResearchQueue().indexOf(id);
}

function isTechQueued(id) {
  return getQueuedResearchIndex(id) !== -1;
}

/* The missing direct prerequisites for an append, in tech names, for the
   disabled card's tooltip. */
function getMissingQueuePrerequisiteNames(id) {
  if (!state || !state.tech) return [];
  return getMissingTechQueuePrerequisites(
    id,
    state.tech.done,
    state.tech.active,
    getResearchQueue()
  ).map(function (requiredId) {
    return TECHS[requiredId] ? TECHS[requiredId].name : requiredId;
  });
}

/* A technology can join at the back of the queue when it is still unbuilt, is
   not running or already waiting, is not permanently exclusive-locked, and
   every prerequisite is done, active or already queued. The proposed queue is
   validated as a whole so a hand-edited or legacy order cannot be extended
   with an entry that would put a dependent before its prerequisite. */
function canAddResearchToQueue(id) {
  if (!state || !state.tech || !TECHS[id]) return false;
  if (hasTech(id) || state.tech.active === id || isTechQueued(id)) return false;
  if (isTechExclusiveLocked(id)) return false;
  const queue = getResearchQueue();
  if (!areTechQueuePrerequisitesMet(id, state.tech.done, state.tech.active, queue)) return false;
  const proposed = queue.concat([id]);
  return isResearchQueueOrderValid(proposed, state.tech.done, state.tech.active);
}

function getAddableResearchIds() {
  return TECH_ORDER.filter(canAddResearchToQueue);
}

/* A neighbouring swap is allowed only when the resulting queue still has
   every prerequisite before its dependents. This is what disables the up
   arrow on Deep Core Drilling III while II sits directly above it. */
function canMoveResearchInQueue(id, direction) {
  if (!state || !state.tech) return false;
  const step = direction < 0 ? -1 : 1;
  const queue = getResearchQueue();
  const index = queue.indexOf(id);
  const target = index + step;
  if (index === -1 || target < 0 || target >= queue.length) return false;
  const proposed = queue.slice();
  proposed[index] = proposed[target];
  proposed[target] = id;
  return isResearchQueueOrderValid(proposed, state.tech.done, state.tech.active);
}

/* Promote the first ready queue entry into the active slot. Returns the id it
   started, or null when nothing can run yet. Completed or vanished entries
   are discarded as they are encountered. */
function startNextQueuedResearch() {
  if (!state || !state.tech) return null;
  if (state.tech.active) return state.tech.active;
  const queue = getResearchQueue();
  let chosen = -1;
  for (let index = 0; index < queue.length; index += 1) {
    const id = queue[index];
    if (!TECHS[id] || hasTech(id)) {
      queue.splice(index, 1);
      index -= 1;
      continue;
    }
    if (techLockReason(id)) continue;
    chosen = index;
    break;
  }
  if (chosen === -1) return null;
  const id = queue.splice(chosen, 1)[0];
  const tech = TECHS[id];
  if (tech.exclusive && !state.tech.exclusiveChoice) {
    state.tech.exclusiveChoice = id;
  }
  state.tech.active = id;
  return id;
}

function refreshResearchQueueSheet() {
  if (typeof refreshOpenSheet !== "function") return;
  if (state.ui.sheet && state.ui.sheet.kind === "research-queue") refreshOpenSheet();
}

/* Removing a project also removes the later queue entries that depended on
   it. The queue therefore stays valid: a dependent can never remain queued
   after the prerequisite it needs has been taken out. */
function removeResearchFromQueue(id) {
  if (state.phase !== "actions") return false;
  const queue = getResearchQueue();
  const index = queue.indexOf(id);
  if (index === -1) return false;
  const removed = queue.splice(index, 1);
  let guard = 0;
  let changed = true;
  while (changed && guard < 256) {
    guard += 1;
    changed = false;
    for (let row = queue.length - 1; row >= 0; row -= 1) {
      if (areTechQueuePrerequisitesMet(queue[row], state.tech.done, state.tech.active, queue.slice(0, row))) {
        continue;
      }
      removed.push(queue.splice(row, 1)[0]);
      changed = true;
    }
  }
  renderAll();
  refreshResearchQueueSheet();
  const name = TECHS[id] ? TECHS[id].name : "the project";
  if (removed.length > 1) {
    toast("Removed " + name + " and " + (removed.length - 1) + " dependent " +
      (removed.length === 2 ? "project" : "projects") + " from the research queue.");
  } else {
    toast("Removed " + name + " from the research queue.");
  }
  return true;
}

/* Swap one queue entry with its neighbour. A swap that would place a
   technology above its prerequisite is refused, as are the boundary moves. */
function moveResearchInQueue(id, direction) {
  if (state.phase !== "actions") return false;
  if (!canMoveResearchInQueue(id, direction)) return false;
  const step = direction < 0 ? -1 : 1;
  const queue = getResearchQueue();
  const index = queue.indexOf(id);
  const target = index + step;
  queue[index] = queue[target];
  queue[target] = id;
  renderAll();
  refreshResearchQueueSheet();
  return true;
}

/* Science is a flow, not a stock. Every point is invested into the active
   project as it is produced; a turn with no active project loses its science.
   When a project completes, points left over in the same gain start the next
   ready queue entry, and any remainder after that is lost. The loop is
   bounded because each pass either spends points, starts a project or
   completes one. */
function gainResearch(amount) {
  /* Old saves and tests may still carry a research stock. It is never a bank
     under the flow rule, so drop it before investing the new points. */
  state.resources.research = 0;
  let points = Math.max(0, Math.floor(amount || 0));
  let invested = 0;
  let guard = 0;
  while (guard < 256) {
    guard += 1;
    if (state.phase === "ended") break;
    if (!state.tech.active) {
      if (!startNextQueuedResearch()) break;
    }
    const id = state.tech.active;
    const tech = TECHS[id];
    if (!tech || hasTech(id)) {
      state.tech.active = null;
      continue;
    }
    const current = state.tech.progress[id] || 0;
    const need = Math.max(0, tech.cost - current);
    if (need <= 0) {
      completeTech(id);
      continue;
    }
    /* A project promoted just now still becomes active even when this gain
       has no points left; it simply waits for the next turn's science. */
    if (points <= 0) break;
    const spend = Math.min(need, points);
    points -= spend;
    invested += spend;
    state.tech.progress[id] = current + spend;
    if (state.tech.progress[id] >= tech.cost) {
      completeTech(id);
      continue;
    }
    break;
  }
  return invested;
}

/* Legacy entry point: a stock that an older save left behind is spent once
   and then dropped. It cannot be used to finish a project from nowhere. */
function investResearchStock() {
  const available = Math.max(0, Math.floor(state.resources.research || 0));
  return gainResearch(available);
}

function completeTech(id) {
  if (hasTech(id)) return;
  const tech = TECHS[id];
  if (!tech) return;
  state.tech.progress[id] = tech.cost;
  state.tech.done.push(id);
  if (state.tech.active === id) state.tech.active = null;
  const queue = getResearchQueue();
  const queuedIndex = queue.indexOf(id);
  if (queuedIndex !== -1) queue.splice(queuedIndex, 1);
  if (tech.exclusive && !state.tech.exclusiveChoice) state.tech.exclusiveChoice = id;
  /* Strongholds are static platforms, so a hull tech bolts its new plating on
     immediately instead of leaving every standing platform looking damaged.
     Ship and building refits stay manual orders. */
  if (typeof tech.strongholdHull === "number" && tech.strongholdHull > 0) {
    getPlayerStrongholds().forEach(function (entry) {
      const structure = entry.structure;
      if (!structure || structure.underConstruction) return;
      structure.hull = clamp(getStructureHull(structure) + tech.strongholdHull, 0, getStructureHullMax(structure));
    });
  }
  if (id === "ascension") {
    endGame("ascension");
    return;
  }
  toast("Researched: " + tech.name + ".");
}

/* The card action. With no project running the technology starts at once;
   otherwise it joins the queue. Starting costs no stored science because
   there is no research bank: this turn's science is already spent or lost. A
   click therefore always means "work on this next", whether the directorate
   is idle or busy. */
function startResearch(id) {
  if (state.phase !== "actions") return;
  const tech = TECHS[id];
  if (!tech || hasTech(id)) return;
  /* A research stock from an older save is not spendable. */
  state.resources.research = 0;
  if (state.tech.active === id) {
    toast("Already researching " + tech.name + ".");
    return;
  }
  if (isTechQueued(id)) {
    toast(tech.name + " is already queued.");
    return;
  }
  const lockReason = techLockReason(id);
  /* A prerequisite lock is temporary and can be queued in advance; the
     exclusive A/B choice is permanent, so that partner is refused outright. */
  if (isTechExclusiveLocked(id)) {
    toast(lockReason);
    return;
  }
  if (!canAddResearchToQueue(id)) {
    const missing = getMissingQueuePrerequisiteNames(id);
    if (missing.length) {
      toast(missing.join(", ") + " must be completed or queued before " + tech.name + ".");
    } else {
      toast(techLockReason(id) || "That research cannot join the queue yet.");
    }
    renderAll();
    refreshResearchQueueSheet();
    return;
  }
  getResearchQueue().push(id);
  if (!state.tech.active) startNextQueuedResearch();
  if (state.phase === "ended") return;
  renderAll();
  refreshResearchQueueSheet();
  if (hasTech(id)) return;
  if (state.tech.active === id) {
    toast("Research focus: " + tech.name + ".");
  } else if (lockReason) {
    toast(tech.name + " queued — " + lockReason + ".");
  } else {
    toast(tech.name + " queued at #" + (getQueuedResearchIndex(id) + 1) + ".");
  }
  return true;
}
