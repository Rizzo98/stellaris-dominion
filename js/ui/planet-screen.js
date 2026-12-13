/* ============================================================
   PLANET SCREEN — hex details, world management cards and the fleet tab
   Contains the biggest set of HTML builders: the compact population and
   production cards, the production slot tiles, the world actions, ship
   construction and the fleet manifest. The population and building sheets
   themselves are built in sheet-content.js.
   ============================================================ */

/* A small circled "i" that expands the explanation in place. Long copy and
   formulas live here instead of on the face of the card. Details/summary keeps
   the disclosure accessible without adding state to the sheet. */
function infoDisclosureHTML(title, body) {
  return '<details class="info-disclosure">' +
    '<summary class="info-btn" aria-label="Info: ' + title + '" title="' + title + '">i</summary>' +
    '<div class="info-panel"><b>' + title + '</b><span>' + body + '</span></div>' +
  '</details>';
}

/* The strategic minerals this colony's buildings actually pay per turn: the
   deposit a Mine works, or the recipe a Furnace runs. One chip per mineral,
   never one per building. */
function productionMineralChipsHTML(summary) {
  if (!summary || !summary.minerals) return "";
  return getMineralOrder().filter(function (id) {
    return Math.abs(summary.minerals[id] || 0) > 1e-9;
  }).map(function (id) {
    return '<span class="population-chip" title="' + getMineralName(id) + ' per turn">' +
      getMineralIcon(id) + " " + formatSigned(summary.minerals[id]) + "</span>";
  }).join("");
}

/* One-line summary of every production building on a colony. Output is the
   staffed, specialist-multiplied production of the production buildings only;
   population maintenance and colony overhead stay out of this card. */
function getProductionBuildingSummary(system, planet) {
  const workforce = planet.workforce;
  const summary = {
    online: 0,
    construction: 0,
    empty: 0,
    locked: 0,
    output: { energy: 0, minerals: 0, research: 0, influence: 0 },
    /* Raw extraction and crafted output per mineral, after efficiency. */
    minerals: {},
    upkeep: 0,
    staffed: 0,
    posts: 0,
    specialists: 0,
    warnings: 0,
    icons: [],
    doomed: null
  };
  const maxSlots = getMaxSlots(system);
  const totalSlots = getTotalSlots(system);
  (system.slots || []).forEach(function (slot, index) {
    if (index >= totalSlots) return;
    if (!slot) {
      if (index < maxSlots) {
        summary.empty += 1;
        summary.icons.push({ emoji: "＋", kind: "empty", index: index });
      } else {
        summary.locked += 1;
        summary.icons.push({ emoji: "🔒", kind: "locked", index: index });
      }
      return;
    }
    const def = BUILDINGS[slot.type];
    if (slot.underConstruction) {
      summary.construction += 1;
      summary.icons.push({ emoji: "🚧", kind: "construction", index: index });
      return;
    }
    summary.online += 1;
    summary.icons.push({ emoji: def ? def.emoji : "🏗", kind: "online", index: index });
    const entry = findWorkforceEntry(workforce, index);
    const ratio = entry ? entry.staffedRatio : 0;
    const multiplier = entry ? entry.specialistMultiplier || 1 : 1;
    /* The real yield: a Mine on a deposit and a Furnace running a recipe do
       not pay the standard lines, so the card must not count them twice. */
    const turn = getBuildingTurnOutput(system, slot, ratio, multiplier);
    ["energy", "minerals", "research", "influence"].forEach(function (key) {
      summary.output[key] += turn.standard[key] || 0;
    });
    if (turn.mineral && turn.mineralAmount) {
      summary.minerals[turn.mineral] = (summary.minerals[turn.mineral] || 0) + turn.mineralAmount;
    }
    if (turn.recipe && turn.crafted) {
      summary.minerals[turn.recipe] = (summary.minerals[turn.recipe] || 0) + turn.crafted;
    }
    summary.upkeep += getBuildingUpkeep(slot.type);
    summary.staffed += entry ? entry.workersAssigned : 0;
    summary.posts += entry ? entry.workersRequired : 0;
    summary.specialists += entry ? entry.specialistsAssigned || 0 : 0;
    if (entry && (!entry.eligible || (entry.workersRequired > 0 && entry.workersAssigned < entry.workersRequired))) {
      summary.warnings += 1;
    }
  });
  summary.slots = maxSlots;
  summary.totalSlots = totalSlots;
  summary.netEnergy = summary.output.energy - summary.upkeep;
  summary.staffedPercent = summary.posts ? clamp((summary.staffed / summary.posts) * 100, 0, 100) : 100;
  /* A live siege marks the last completed slot: the next attrition tick
     burns it. The summary keeps the target so the icon preview and the slot
     list agree without re-deriving the siege. */
  summary.doomed = typeof getSiegeDoomedBuilding === "function" ? getSiegeDoomedBuilding(system) : null;
  return summary;
}

/* The live specialist multiplier, so copy follows a debug-rule edit. */
function specialistBonusLabel(type) {
  return "+" + Math.round(getBuildingSpecialistBonus(type) * 100) + "%";
}

/* The copy behind the production card's info button. The formulas are kept
   here, not in the visible card. */
function productionBuildingsInfoText() {
  return "Production buildings occupy the planet's open building slots. Each one needs a crew and a minimum colony population; output scales with the fraction of its crew that is staffed. Completed buildings pay energy upkeep even while idle. " +
    "A matching specialist on a crew multiplies that building: a Lab gains " + specialistBonusLabel("lab") + " per scientist, a Mine or Power Plant " +
    specialistBonusLabel("mine") + " per engineer, an Embassy " + specialistBonusLabel("embassy") + " per bureaucrat. " +
    "Every production slot is listed in the production sheet; tap a completed building to place specialists, pin its posts, refit it or turn auto substitution on or off.";
}

function populationInfoText() {
  return "Population is split into generic workers, scientists, engineers and bureaucrats. Everyone can fill any post at the base output; a matching specialist adds its building bonus on top. " +
    "Population buildings in a colony's 2 x 2 regions grow each pool. The home region is always open and nearby regions are bought with minerals; each region's terrain boosts the housing (or happiness) of the buildings inside it. Energy maintenance buys happiness, and happiness decides the expected growth each completed population block rolls for.";
}

function buildingYieldText(type, level) {
  const lv = level == null ? 1 : level;
  const output = getBuildingOutput(type, lv);
  const parts = [];
  /* A Furnace has no standard resource line: it produces whole batches of
     the recipe the player pins on it. */
  const def = BUILDINGS[type];
  if (def && def.crafting) {
    const batches = getFurnaceBatchesPerLevel() * Math.max(1, lv);
    parts.push("crafts " + formatAmount(batches) + (batches === 1 ? " batch" : " batches") + " / turn");
  }
  ["energy", "minerals", "research", "influence"].forEach(function (key) {
    if (output[key]) parts.push("+" + formatAmount(output[key]) + " " + RESOURCE_META[key].icon);
  });
  const workers = getBuildingWorkers(type, lv);
  if (workers) parts.push(workers + (workers === 1 ? " worker" : " workers"));
  const specialization = getBuildingSpecialization(type);
  if (specialization) {
    const spec = getSpecializationDef(specialization);
    parts.push("+" + Math.round(getBuildingSpecialistBonus(type) * 100) + "% per " + spec.name.toLowerCase());
  }
  const minPopulation = getBuildingMinPopulation(type, lv);
  if (minPopulation) parts.push("needs " + minPopulation + " pop");
  const upkeep = getBuildingUpkeep(type);
  if (upkeep) parts.push("−" + upkeep + " " + RESOURCE_META.energy.icon + " upkeep");
  return parts.join(" · ");
}

/* Population buildings describe housing, the specialization they grow and
   the Theater's happiness instead of a resource yield and crew. */
function populationBuildingYieldText(type, system, index) {
  const def = getPopulationBuildingDef(type);
  if (!def) return "";
  const parts = [];
  const region = system && typeof index === "number" ? getPopulationBlockRegion(system, index) : null;
  const housing = region
    ? getPopulationBuildingHousingIn(system, region, type)
    : getBuildingHousing(type);
  if (housing) parts.push("+" + formatAmount(housing) + " housing");
  const trainingEffort = getTrainingEffortForBuilding(type);
  if (trainingEffort) parts.push("+" + formatAmount(trainingEffort) + " training effort");
  if (def.specialization) {
    const spec = getSpecializationDef(def.specialization);
    parts.push("grows " + spec.plural);
  } else if (housing) {
    parts.push("grows workers");
  }
  const happiness = region
    ? getPopulationBuildingHappinessIn(system, region, type)
    : getBuildingHappiness(type);
  if (happiness) parts.push("+" + formatAmount(happiness) + " happiness");
  parts.push("no workers");
  return parts.join(" · ");
}

/* The per-block growth readout: expected whole people plus the rolled
   fraction. A 15% block reads "15%"; a large colony can guarantee people. */
function populationBlockGrowthText(entry) {
  if (!entry || !(entry.housing > 0)) return "";
  if (entry.whole > 0 && entry.chance > 0.0001) {
    return entry.whole + " + " + Math.round(entry.chance * 100) + "% / TURN";
  }
  if (entry.whole > 0) return entry.whole + " / TURN";
  return Math.round(entry.chance * 100) + "% / TURN";
}

/* The growth readout groups individual blocks by building type, so two
   Academia blocks read "Academia ×2 · 6%" (3% each, one bag each) exactly like
   the housing-share example in the design note. */
function summarizePopulationBlockGrowth(entries) {
  const byType = {};
  (entries || []).forEach(function (entry) {
    if (!entry || entry.underConstruction || !(entry.housing > 0)) return;
    const row = byType[entry.type] || (byType[entry.type] = {
      type: entry.type,
      name: entry.name,
      emoji: entry.emoji,
      specialization: entry.specialization,
      blocks: 0,
      housing: 0,
      share: 0,
      expected: 0,
      bags: []
    });
    row.blocks += 1;
    row.housing += entry.housing;
    row.share += entry.share;
    row.expected += entry.expected;
    row.bags.push(entry.bagSize);
  });
  return Object.keys(byType).map(function (type) { return byType[type]; });
}

/* "⚙ 2 engineers · +20% output" for one facility's crew line. */
function crewSpecialistText(entry) {
  if (!entry || !entry.specialistsAssigned) return "";
  const ids = SPECIALIZATION_ORDER.filter(function (id) {
    return id !== "worker" && entry.specialistCounts && entry.specialistCounts[id] > 0;
  });
  if (!ids.length) return "";
  const names = ids.map(function (id) {
    const def = getSpecializationDef(id);
    const count = entry.specialistCounts[id];
    return count + " " + (count === 1 ? def.name : def.plural);
  }).join(" + ");
  const bonus = Math.round((entry.specialistMultiplier - 1) * 100);
  return names + (bonus > 0 ? " · +" + bonus + "% output" : "");
}

/* A partial crew produces a fraction of the building's full yield; matching
   specialists then multiply that fraction. */
function buildingScaledYieldText(type, ratio, level, multiplier) {
  const output = getBuildingOutput(type, level);
  const scale = ratio * (typeof multiplier === "number" ? multiplier : 1);
  const parts = [];
  ["energy", "minerals", "research", "influence"].forEach(function (key) {
    const value = (output[key] || 0) * scale;
    if (value) parts.push("+" + formatAmount(value) + " " + RESOURCE_META[key].icon);
  });
  const upkeep = getBuildingUpkeep(type);
  if (upkeep) parts.push("−" + upkeep + " " + RESOURCE_META.energy.icon + " upkeep");
  return parts.length ? parts.join(" · ") : "No output";
}

/* The yield line of a building that is already standing, including the two
   strategic selections: a Mine working a deposit reports that mineral at its
   efficiency, and a Furnace reports the recipe it runs. The standard lines are
   the same as before. */
function slotYieldText(system, slot, ratio, multiplier) {
  if (!slot) return "No output";
  const level = getBuildingLevel(slot);
  const output = getBuildingOutput(slot.type, level);
  const scale = Math.max(0, Number(ratio) || 0) *
    (typeof multiplier === "number" && multiplier > 0 ? multiplier : 1);
  const parts = [];
  const mineral = getMineSelection(system, slot);
  if (mineral) {
    const efficiency = getColonyMineralEfficiency(system, mineral);
    parts.push("+" + formatAmount((output.minerals || 0) * scale * efficiency) + " " + getMineralIcon(mineral));
  } else if (slot.type === "furnace") {
    const recipe = getFurnaceRecipeId(slot);
    if (recipe) {
      const units = getFurnaceBatchRate(slot, level, ratio, multiplier) * getMineralRecipeOutput(recipe);
      parts.push("+" + formatAmount(units) + " " + getMineralIcon(recipe));
      const inputs = getMineralRecipe(recipe);
      const cost = Object.keys(inputs).map(function (id) {
        return getMineralIcon(id) + " " + formatAmount(inputs[id] * (units / getMineralRecipeOutput(recipe)));
      }).join(" ");
      if (cost) parts.push("−" + cost);
    } else {
      parts.push("no recipe");
    }
  } else {
    ["energy", "minerals", "research", "influence"].forEach(function (key) {
      const value = (output[key] || 0) * scale;
      if (value) parts.push("+" + formatAmount(value) + " " + RESOURCE_META[key].icon);
    });
  }
  const upkeep = getBuildingUpkeep(slot.type);
  if (upkeep) parts.push("−" + upkeep + " " + RESOURCE_META.energy.icon + " upkeep");
  return parts.length ? parts.join(" · ") : "No output";
}

/* The status tag under a slot: the deposit percentage or the recipe name. */
function slotSelectionText(system, slot) {
  if (!slot) return "";
  const mineral = getMineSelection(system, slot);
  if (mineral) {
    const efficiency = getColonyMineralEfficiency(system, mineral);
    return getMineralIcon(mineral) + " " + getMineralName(mineral).toUpperCase() + " · " +
      Math.round(efficiency * 100) + "%";
  }
  if (slot.type === "furnace") {
    const recipe = getFurnaceRecipeId(slot);
    if (recipe) return getMineralIcon(recipe) + " " + getMineralName(recipe).toUpperCase() + " · RECIPE SET";
    return "NO RECIPE · TAP TO SET";
  }
  return "";
}

function buildingLevelChip(level, type) {
  if (!level || level <= 1) return "";
  const levelName = getBuildingLevelName(type, level);
  return ' <span class="slot-level">LVL ' + level + (levelName ? " · " + levelName.toUpperCase() : "") + "</span>";
}

/* Crew controls on a completed facility. The buttons are disabled with a
   title when the move is illegal (full crew, no free workers, population
   below the facility's minimum). */
function facilityCrewHTML(system, index, entry) {
  if (!entry || entry.underConstruction) return "";
  const minusReason = getFacilityWorkerChangeReason(system, index, -1);
  const plusReason = getFacilityWorkerChangeReason(system, index, 1);
  const specialistText = crewSpecialistText(entry);
  return (
    '<span class="slot-crew" role="group" aria-label="Assign workers to slot ' + (index + 1) + '"' +
      (specialistText ? ' title="' + specialistText + '"' : "") + ">" +
      '<button class="slot-crew-btn" type="button" data-facility-workers="' + index + ':-1"' +
        (minusReason ? ' disabled title="' + minusReason + '"' : "") +
        ' aria-label="Remove one worker from slot ' + (index + 1) + '">−</button>' +
      '<b class="slot-crew-value">' + entry.workersAssigned + "/" + entry.workersRequired + "</b>" +
      '<button class="slot-crew-btn" type="button" data-facility-workers="' + index + ':1"' +
        (plusReason ? ' disabled title="' + plusReason + '"' : "") +
        ' aria-label="Assign one worker to slot ' + (index + 1) + '">+</button>' +
    "</span>"
  );
}

/* While a refit runs the building stays online at its old level. The slot
   replaces the REFIT button with this progress pill and shows how many
   end-turns are left before the new level lands. */
function refitProgressHTML(slot) {
  if (!slot || !slot.refit) return "";
  const turns = getConstructionTurnsLeft(slot);
  const label = turns <= 1 ? "READY NEXT TURN" : turns + " TURNS LEFT";
  return '<span class="slot-refit progress" aria-label="Refit to level ' + slot.refit.toLevel +
    " — " + label.toLowerCase() + '">' +
      '<span class="slot-refit-label">REFIT L' + slot.refit.toLevel + '</span>' +
      '<span class="slot-refit-cost">' + label + "</span>" +
    "</span>";
}

/* A tech never upgrades a standing building by itself. When a completed
   Building tech has unlocked a higher level, the slot grows this refit
   button; it reaches the highest unlocked level the colony can already crew
   in one order, costs half the building's build cost per level gained, and
   waits the difference between the target level's build time and the current
   one. A supported intermediate level is never blocked by a higher gate: at
   20 population a two-tech Mine refits to level 2, and the level-3 order waits
   for 40. The button stays visible but disabled while the move is illegal: a
   short ledger, or a colony below the population gate of the next level it
   would reach. A facility under its gate produces nothing, so that refit
   would switch a working building off. */
function buildingRefitHTML(system, index, slot) {
  if (slot.refit) return refitProgressHTML(slot);
  const level = getBuildingLevel(slot);
  const unlocked = getBuildingUnlockedLevel(slot.type);
  if (level >= unlocked) {
    return '<span class="slot-plus text-good" aria-hidden="true">✓</span>';
  }
  const def = BUILDINGS[slot.type];
  const supported = getBuildingRefitTarget(system, slot.type, level);
  const blockedLevel = supported <= level ? getBuildingRefitBlockedLevel(system, slot.type, level) : null;
  const target = supported > level ? supported : (blockedLevel || unlocked);
  const gated = supported <= level;
  const cost = getBuildingRefitOrderCost(slot.type, level, target);
  const turns = getBuildingRefitTurns(slot.type, level, target);
  const sector = getSector(system.sectorId);
  const stock = getSectorStock(system.sectorId, "minerals");
  const affordable = stock >= cost.minerals;
  const populationReason = gated ? getBuildingRefitPopulationReason(system, slot.type, target) : null;
  const ledgerReason = affordable ? "" :
    "Need " + cost.minerals + " minerals in " + (sector ? sector.name : "this sector") +
    " for the refit (" + formatAmount(Math.max(0, stock)) + " held).";
  const reason = gated
    ? (populationReason || "This level needs a larger colony.")
    : ledgerReason;
  const costLabel = gated
    ? "L" + target + " · NEEDS " + getBuildingMinPopulation(slot.type, target) + " POP"
    : "L" + target + " · " + cost.minerals + " ⛏";
  const turnsLabel = formatConstructionTurns(turns);
  return (
    '<button class="slot-refit' + (gated ? " gated" : affordable ? "" : " short") + '" type="button"' +
      ' data-upgrade-building="' + index + '"' + (reason ? " disabled" : "") +
      (reason ? ' title="' + reason + '"' : ' title="Refit to level ' + target + " in " + turnsLabel + '"') +
      ' aria-label="Refit ' + def.name + ' to level ' + target + " for " + cost.minerals + " minerals in " +
      turnsLabel + (reason ? " — " + reason : "") + '">' +
      '<span class="slot-refit-label">REFIT</span>' +
      '<span class="slot-refit-cost">' + costLabel + "</span>" +
    "</button>"
  );
}

function shipPatrolRadius(ship) {
  const type = SHIP_TYPES[ship.type];
  if (!type || !type.military) return 0;
  if (typeof type.patrolRadius === "number") return type.patrolRadius;
  return (CONFIG.military && CONFIG.military.patrolRadius) || 1;
}

function strongholdStatsText(structure) {
  const def = STRUCTURE_TYPES.stronghold;
  return "⚔ " + getStructureAttack(structure) + " · 🛡 " + getStructureHull(structure) + "/" + def.hull +
    " · ✦ " + def.power + " PWR · R" + def.patrolRadius +
    " · −" + def.energyUpkeep + " ⚡";
}

/* What protects a hex, reduced to one power number on the fleet card and
   a single detail sheet. Ships in the hex count even without a patrol zone;
   strongholds add their printed power and keep their static radius. */
function getCoverageSourcePower(source) {
  if (!source) return 0;
  if (source.kind === "structure") {
    const def = source.structure ? STRUCTURE_TYPES[source.structure.type] : null;
    return def && typeof def.power === "number" ? def.power : 0;
  }
  return source.ship ? getShipPower(source.ship) : 0;
}

function getPatrolCoverage(sectorId, row, col) {
  const sources = (sectorId ? getPlayerDefenseCoverageAt(sectorId, row, col) : [])
    .filter(function (source) {
      /* A stronghold still under construction is not a defending source. */
      return source.kind !== "structure" || !source.structure.underConstruction;
    });
  const ships = sources.filter(function (source) { return source.kind === "ship"; });
  const structures = sources.filter(function (source) { return source.kind === "structure"; });
  const power = sources.reduce(function (total, source) {
    return total + getCoverageSourcePower(source);
  }, 0);
  return { sources: sources, ships: ships, structures: structures, power: power };
}

function patrolCoverageInfoHTML(sector, row, col) {
  const coverage = getPatrolCoverage(sector ? sector.id : null, row, col);
  const coord = (row + 1) + ":" + (col + 1);
  return (
    '<div class="fleet-coverage-row">' +
      '<span class="fleet-coverage-chip' + (coverage.power > 0 ? "" : " empty") + '">' +
        '<span aria-hidden="true">🛡</span> <b>' + coverage.power + '</b> PWR COVERAGE</span>' +
      '<button type="button" class="fleet-coverage-info" data-fleet-coverage="' + coord + '"' +
        ' aria-label="Show patrol coverage details for hex ' + coord + '"' +
        ' title="Show patrol coverage details"><span aria-hidden="true">i</span></button>' +
    '</div>'
  );
}

function coverageSourceMetaText(source) {
  if (source.kind === "structure") {
    const radius = getStructurePatrolRadius(source.structure);
    return "Stronghold" + (source.structure.underConstruction ? " · BUILDING" : "") +
      " · " + (radius > 0 ? "R" + radius + " STATIC" : "GARRISON") +
      " · 🛡 " + getStructureHull(source.structure) + "/" + getStructureHullMax(source.structure);
  }
  const type = source.ship ? SHIP_TYPES[source.ship.type] : null;
  const radius = source.radius > 0 ? "R" + source.radius : "IN HEX";
  let meta = (type ? type.name : "Ship") + " · " + radius +
    (source.ship ? " · 🛡 " + getShipHull(source.ship) + "/" + getShipHullMax(source.ship) : "");
  if (source.away) {
    const status = source.status === "engaging" ? "ENGAGED"
      : source.status === "intercepting" ? "INTERCEPTING" : "RETURNING";
    meta += " · " + status;
    if (typeof source.currentRow === "number" && typeof source.currentCol === "number") {
      meta += " AT " + (source.currentRow + 1) + ":" + (source.currentCol + 1);
    }
  }
  return meta;
}

function coverageSourceRowHTML(source) {
  const isStructure = source.kind === "structure";
  const type = !isStructure && source.ship ? SHIP_TYPES[source.ship.type] : null;
  const name = isStructure ? "Stronghold" : (source.ship ? source.ship.name : "Patrol ship");
  const glyph = isStructure ? "🏰" : (type ? type.emoji : "🛡");
  return (
    '<div class="patrol-row coverage-row">' +
      '<span class="patrol-row-icon" aria-hidden="true">' + glyph + '</span>' +
      '<span class="patrol-row-main">' +
        '<span class="patrol-row-name">' + name + '</span>' +
        '<span class="patrol-row-meta">' + coverageSourceMetaText(source) + '</span>' +
      '</span>' +
      '<span class="patrol-row-radius">+' + getCoverageSourcePower(source) + ' PWR</span>' +
    '</div>'
  );
}

/* The small i on the LOCAL FLEET card opens this sheet. It is deliberately
   just the coverage detail: no second copy of the full patrol rules. */
function patrolCoverageSheetHTML(sectorId, row, col) {
  const sector = getSector(sectorId);
  const coverage = getPatrolCoverage(sectorId, row, col);
  const coord = (row + 1) + ":" + (col + 1);
  const parts = [];
  parts.push(
    '<div class="coverage-hero">' +
      '<span class="coverage-hero-icon" aria-hidden="true">🛡</span>' +
      '<span class="coverage-hero-main">' +
        '<span class="coverage-hero-value">' + coverage.power + ' <small>PWR</small></span>' +
        '<span class="coverage-hero-label">COVERAGE IN HEX ' + coord + '</span>' +
      '</span>' +
      '<span class="coverage-hero-count">' + coverage.sources.length +
        (coverage.sources.length === 1 ? " SOURCE" : " SOURCES") + '</span>' +
    '</div>'
  );
  if (!coverage.sources.length) {
    parts.push('<div class="slot-lock-note"><span>🛡</span><span>No friendly ship or stronghold covers this hex. A ship stationed here still fights in place; set a warship to patrol or anchor a stronghold nearby.</span></div>');
    return parts.join("");
  }
  if (coverage.ships.length) {
    parts.push('<div class="sheet-section"><h3>SHIPS IN COVERAGE</h3><div class="patrol-list">' +
      coverage.ships.map(coverageSourceRowHTML).join("") + "</div></div>");
  }
  if (coverage.structures.length) {
    parts.push('<div class="sheet-section"><h3>STATIC DEFENCES</h3><div class="patrol-list">' +
      coverage.structures.map(coverageSourceRowHTML).join("") + "</div></div>");
  }
  parts.push('<p class="sheet-note">' + (sector ? sector.name.toUpperCase() + " · " : "") +
    'Coverage power is the sum of the ships and strongholds guarding this hex. Patrol ships can intercept a hostile inside their zone; a ship without a zone still defends the hex it occupies.</p>');
  return parts.join("");
}


function hostileStructureCardHTML(structure) {
  const def = STRUCTURE_TYPES[structure.type];
  if (!def) return "";
  const empire = getEmpire(structure.owner);
  const building = !!structure.underConstruction;
  return (
    '<div class="structure-card hostile' + (building ? " construction" : "") + '" style="--rival-color:' + (empire ? empire.color : "#ff7a7a") + '">' +
      '<span class="structure-card-icon" aria-hidden="true">' + (building ? "🚧" : def.emoji) + '</span>' +
      '<span class="structure-card-main">' +
        '<span class="structure-card-name">' + def.name + (empire ? " · " + empire.name : "") + '</span>' +
        '<span class="structure-card-desc">' + def.desc + '</span>' +
        '<span class="structure-card-state">' +
          (building ? "UNDER CONSTRUCTION · HOSTILE" : "HOSTILE INSTALLATION · " + strongholdStatsText(structure)) +
        '</span>' +
        (building ? '<span class="construction-stripes"><span></span></span>' : "") +
      '</span>' +
      '<span class="structure-card-tag hostile">HOSTILE</span>' +
    '</div>'
  );
}

/* The six numbers a colony is judged by. Each cell keeps a value, a short
   label and an icon; the full ledger stays in the Population and Production
   cards below. */
function colonyVitalsHTML(system, planet) {
  const happiness = Math.round(planet.happiness);
  const netEnergy = planet.localNetEnergy;
  const usedSlots = getUsedSlots(system);
  const openSlots = getMaxSlots(system);
  const lockedSlots = getTotalSlots(system) - openSlots;
  const cells = [
    {
      icon: "👥",
      value: String(planet.population),
      label: "PEOPLE",
      cls: planet.population ? "" : " bad",
      title: "Population on " + system.name + "."
    },
    {
      icon: "😊",
      value: happiness + "%",
      label: "HAPPY",
      cls: happiness >= 70 ? " good" : happiness >= 40 ? " warn" : " bad",
      title: "Happiness " + happiness + "%. It drives population growth."
    },
    {
      icon: "⚡",
      value: formatSigned(netEnergy),
      label: "ENERGY",
      cls: netEnergy >= 0 ? " good" : " bad",
      title: "Net energy per turn after building upkeep and population maintenance."
    },
    {
      icon: "⛏",
      value: formatSigned(planet.output.minerals),
      label: "MINERALS",
      title: "Minerals per turn from this colony's buildings and capital."
    },
    {
      icon: "🔬",
      value: formatSigned(planet.output.research),
      label: "RESEARCH",
      title: "Research per turn from this colony."
    },
    {
      icon: "▦",
      value: usedSlots + "/" + openSlots,
      label: "SLOTS",
      cls: usedSlots >= openSlots ? " warn" : "",
      title: usedSlots + " of " + openSlots + " open building slots used" +
        (lockedSlots
          ? " · " + lockedSlots + " bonus " + (lockedSlots === 1 ? "slot" : "slots") + " still locked."
          : ".")
    }
  ];
  return '<div class="colony-vitals">' +
    cells.map(function (cell) {
      return '<div class="colony-vital' + (cell.cls || "") + '" title="' + cell.title + '">' +
        '<span class="cv-icon" aria-hidden="true">' + cell.icon + '</span>' +
        '<span class="cv-copy"><b>' + cell.value + '</b><small>' + cell.label + '</small></span>' +
      '</div>';
    }).join("") +
  '</div>';
}

/* The geology block: one row per rolled deposit with its extraction
   efficiency, plus a marker on the deposits a Mine is already working. */
function colonyDepositsHTML(system, planet) {
  const deposits = getColonyMineralDeposits(system).filter(function (deposit) {
    return deposit.present;
  });
  const worked = {};
  const pinned = {};
  ((planet && planet.mineSlots) || []).forEach(function (mine) {
    if (!mine || !mine.mineral) return;
    pinned[mine.mineral] = (pinned[mine.mineral] || 0) + 1;
    if (mine.amount > 0) worked[mine.mineral] = (worked[mine.mineral] || 0) + 1;
  });
  const head =
    '<div class="colony-deposits-head">' +
      '<span class="colony-deposits-title">DEPOSITS</span>' +
      infoDisclosureHTML("Deposits",
        "Extraction efficiency. A level-" + getMineMineralMinLevel() +
        " Mine working a deposit yields its output × the percentage.") +
      '<span class="colony-deposits-count">' +
        (deposits.length ? deposits.length + " FOUND" : "NONE") +
      '</span>' +
    '</div>';
  if (!deposits.length) {
    return '<div class="colony-deposits">' + head +
      '<div class="colony-deposit-empty">No surveyed deposits on this world.</div>' +
    '</div>';
  }
  return '<div class="colony-deposits">' + head +
    '<div class="colony-deposit-list">' +
      deposits.map(function (deposit) {
        const pct = Math.round(deposit.efficiency * 100);
        const mines = worked[deposit.id] || 0;
        const assigned = pinned[deposit.id] || 0;
        const title = getMineralName(deposit.id) + " deposit · " + pct +
          "% extraction efficiency" +
          (mines
            ? " · worked by " + mines + (mines === 1 ? " Mine" : " Mines")
            : assigned
              ? " · pinned on " + assigned + (assigned === 1 ? " Mine" : " Mines") + ", no crew yet"
              : " · no Mine is working it");
        return '<div class="colony-deposit' + (mines ? " working" : assigned ? " pinned" : "") + '" title="' + title + '">' +
          '<span class="cd-icon" aria-hidden="true">' + getMineralIcon(deposit.id) + '</span>' +
          '<span class="cd-name">' + getMineralName(deposit.id).toUpperCase() + '</span>' +
          '<span class="cd-track" role="img" aria-label="' + pct + ' percent efficiency">' +
            '<span class="cd-fill" style="width:' + pct + '%"></span>' +
          '</span>' +
          '<b class="cd-pct">' + pct + '%</b>' +
          '<span class="cd-state" aria-hidden="true">' + (assigned ? "●" : "") + '</span>' +
        '</div>';
      }).join("") +
    '</div>' +
  '</div>';
}

/* The compact deposits row for an unclaimed world: percentages only, so the
   player can weigh a deposit before paying the colonisation cost. */
function depositChipsHTML(system) {
  return getColonyMineralDeposits(system).filter(function (deposit) {
    return deposit.present;
  }).map(function (deposit) {
    const pct = Math.round(deposit.efficiency * 100);
    return '<span class="yield-chip deposit-chip" title="' + getMineralName(deposit.id) +
      " deposit · " + pct + "% extraction efficiency · a level-" + getMineMineralMinLevel() +
      ' Mine can work it">' + getMineralIcon(deposit.id) + " " +
      getMineralName(deposit.id).toUpperCase() + " " + pct + "%</span>";
  }).join("");
}

/* The colony card at the top of the planet screen. The face carries identity,
   the six vitals and the deposits; the blurb and the deposit rule sit behind
   the two info buttons. */
function colonyHeroHTML(system, planet) {
  const size = getPlanetSizeDef(system.planetSize);
  const bonus = getBonusSlots(system);
  const locked = getTotalSlots(system) - getMaxSlots(system);
  const type = String(system.type || "planet")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toUpperCase();
  const meta = type + " · " + size.name.toUpperCase() + " · " +
    size.slots + (bonus ? "+" + bonus : "") + " SLOTS";
  const metaTitle = size.name + " planet · " + size.slots + " standard slots" +
    (bonus
      ? " · " + bonus + " bonus " + (bonus === 1 ? "slot" : "slots") +
        (locked ? " (" + locked + " locked)" : "")
      : "");
  return (
    '<div class="planet-hero colony-hero">' +
      '<div class="colony-hero-head">' +
        '<div class="planet-orb" aria-hidden="true">' + system.emoji + '</div>' +
        '<div class="planet-hero-main">' +
          '<span class="planet-status-tag">' + (system.home ? "CAPITAL COLONY" : "COLONY") + '</span>' +
          "<h2>" + system.name + "</h2>" +
          '<span class="colony-meta" title="' + metaTitle + '">' + meta + '</span>' +
        '</div>' +
        '<div class="colony-hero-side">' +
          infoDisclosureHTML(system.name, (system.blurb ? system.blurb + " " : "") +
            "Energy, minerals and research are per turn; energy is net of upkeep.") +
        '</div>' +
      '</div>' +
      colonyVitalsHTML(system, planet) +
      colonyDepositsHTML(system, planet) +
    '</div>'
  );
}

/* The population card is a compact door to the population menu. The detailed
   distribution, maintenance formula and growth math live behind the subtabs and
   info buttons; the card only carries the numbers a player scans for. */
function populationCardHTML(system, planet) {
  const wf = planet.workforce;
  const report = planet.populationMaintenance;
  const happiness = Math.round(report.happiness);
  const energyPercent = Math.round(report.energyFulfillment * 100);
  const housed = Math.min(report.housingCapacity, report.population);
  const happyClass = happiness >= 70 ? " good" : happiness >= 40 ? " warn" : " bad";
  const growthClass = report.canGrow ? " good" : " warn";
  const groups = report.populationGroups || getColonySpecializations(system);
  const groupChips = SPECIALIZATION_ORDER.filter(function (id) {
    return id !== "worker" && groups[id] > 0;
  }).map(function (id) {
    const def = getSpecializationDef(id);
    return '<span class="population-chip spec-' + id + '" title="' + groups[id] + " " +
      (groups[id] === 1 ? def.name.toLowerCase() : def.plural) +
      '">' + def.emoji + " " + groups[id] + "</span>";
  }).join("");
  const training = getColonyTrainingPlan(system);
  const trainingChip = training.effort > 0
    ? '<span class="population-chip" title="Training effort assigned per turn — open the population menu">🎓 ' +
      training.used + "/" + training.effort + "</span>"
    : "";
  const edict = typeof getColonyEdictDef === "function" ? getColonyEdictDef(system) : null;
  const edictChip = edict
    ? '<span class="population-chip edict" title="' + edict.description +
      ' The governor orders one population block per end-turn.">' + edict.emoji + " " + edict.label + "</span>"
    : "";
  const issueCount = wf.blockedBuildings + wf.idleBuildings + wf.partialBuildings;
  let growthText = "PAUSED";
  let growthTitle = "Happiness is zero, so no population block can roll growth.";

  if (report.population <= 0) {
    growthText = "EMPTY";
    growthTitle = "No population lives here.";
  } else if (report.canGrow) {
    growthText = formatGrowthChance(report.growthAmount);
    growthTitle = "Expected growth across every completed population block.";
  } else if (report.growthBlockedBy === "blocks") {
    growthText = "NO BLOCKS";
    growthTitle = "No completed population building supplies housing, so no block can roll.";
  } else if (report.growthBlockedBy === "unfunded") {
    growthText = "UNFUNDED";
    growthTitle = "No energy and too little housing, so happiness is zero.";
  } else if (report.growthBlockedBy === "energy") {
    growthText = "NO ENERGY";
    growthTitle = "The colony cannot fund the energy its people need.";
  } else if (report.growthBlockedBy === "housing") {
    growthText = "NO HOUSING";
    growthTitle = "Nobody is housed, so happiness is zero.";
  }

  return (
    '<button class="population-card" type="button" data-population-menu="' + system.id + '"' +
      ' aria-haspopup="dialog" aria-controls="sheet"' +
      ' aria-label="Manage population on ' + system.name + ': ' + report.population +
      ' people, happiness ' + happiness + ' percent, energy ' + energyPercent +
      ' percent' + (edict ? ', ' + edict.name + ' edict active' : '') + '">' +
      '<span class="population-head">' +
        '<span class="population-title"><span class="pop-glyph" aria-hidden="true">👥</span>POPULATION</span>' +
        '<span class="population-value">' + report.population + ' <small>PEOPLE</small></span>' +
      '</span>' +
      '<span class="population-track"><span class="population-fill" style="width:' + happiness.toFixed(1) + '%"></span></span>' +
      '<span class="population-meta">' +
        '<span class="population-chip" title="Posts staffed">👷 ' + wf.jobsStaffed + "/" + wf.jobsTotal + '</span>' +
        '<span class="population-chip" title="Energy maintenance supplied">⚡ ' + energyPercent + '%</span>' +
        '<span class="population-chip' + (report.housingDeficit > 0 ? " warn" : "") + '" title="People housed">🏠 ' +
          formatAmount(housed) + "/" + report.population + '</span>' +
        '<span class="population-chip' + happyClass + '" title="Happiness">😊 ' + happiness + '%</span>' +
        '<span class="population-chip' + growthClass + '" title="' + growthTitle + '">📈 ' + growthText + '</span>' +
        groupChips +
        trainingChip +
        edictChip +
        (issueCount > 0
          ? '<span class="population-chip warn" title="Buildings blocked, idle or understaffed">⚠ ' + issueCount + " CREW</span>"
          : "") +
      '</span>' +
      '<span class="population-open"><span>OPEN POPULATION</span><b aria-hidden="true">›</b></span>' +
    '</button>'
  );
}

/* A compact production card. Tapping it opens the slot list; the detailed
   controls, including specialist assignment and auto substitution, live one
   level deeper on the building sheet. */
function productionBuildingsCardHTML(system, planet) {
  const summary = getProductionBuildingSummary(system, planet);
  const doomed = summary.doomed;
  const icons = summary.icons.map(function (icon) {
    const doomedHere = !!doomed && doomed.index === icon.index;
    return '<span class="production-icon ' + icon.kind + (doomedHere ? " doomed" : "") + '"' +
      (doomedHere ? ' title="' + doomed.name + ' burns on the next siege tick"' : "") +
      ' aria-hidden="true">' + icon.emoji + "</span>";
  }).join("");
  const outputChips =
    '<span class="population-chip" title="Net energy from production buildings">⚡ ' + formatSigned(summary.netEnergy) + '</span>' +
    '<span class="population-chip" title="Minerals per turn">⛏ ' + formatSigned(summary.output.minerals) + '</span>' +
    productionMineralChipsHTML(summary) +
    '<span class="population-chip" title="Research per turn">🔬 ' + formatSigned(summary.output.research) + '</span>' +
    (summary.output.influence > 0
      ? '<span class="population-chip" title="Influence per turn">🏛 ' + formatSigned(summary.output.influence) + '</span>'
      : "");
  return (
    '<button class="production-card" type="button" data-production-menu="' + system.id + '"' +
      ' aria-haspopup="dialog" aria-controls="sheet"' +
      ' aria-label="Manage production buildings on ' + system.name + ': ' + summary.online +
      ' online, ' + summary.staffed + ' of ' + summary.posts + ' posts staffed' +
      (doomed ? ', ' + doomed.name + ' burns next tick' : '') + '">' +
      '<span class="production-head">' +
        '<span class="production-title"><span aria-hidden="true">🏭</span>PRODUCTION BUILDINGS</span>' +
        '<span class="production-value">' + summary.online + "<small> / " + summary.slots + " ONLINE</small></span>" +
      '</span>' +
      '<span class="production-icons" aria-hidden="true">' + icons + '</span>' +
      '<span class="production-track"><span class="production-fill" style="width:' + summary.staffedPercent.toFixed(1) + '%"></span></span>' +
      '<span class="population-meta">' +
        outputChips +
        '<span class="population-chip" title="Posts staffed">👷 ' + summary.staffed + "/" + summary.posts + '</span>' +
        (summary.specialists > 0
          ? '<span class="population-chip" title="Matching specialists on staff">⬆ ' + summary.specialists + '</span>'
          : "") +
        (summary.construction > 0
          ? '<span class="population-chip warn" title="Buildings under construction">🚧 ' + summary.construction + '</span>'
          : "") +
        (summary.warnings > 0
          ? '<span class="population-chip warn" title="Blocked, idle or understaffed buildings">⚠ ' + summary.warnings + '</span>'
          : "") +
        (summary.locked > 0
          ? '<span class="population-chip" title="Locked bonus slots">🔒 ' + summary.locked + '</span>'
          : "") +
      '</span>' +
      '<span class="production-open"><span>OPEN BUILDINGS</span><b aria-hidden="true">›</b></span>' +
    '</button>'
  );
}

function slotTileHTML(system, index, workforce) {
  const maxSlots = getMaxSlots(system);
  if (index >= maxSlots) {
    const cost = getSlotUnlockCost(system);
    const reason = getSlotUnlockBlockReason(system, index);
    const canUnlock = !reason;
    return (
      '<button class="slot-tile locked' + (canUnlock ? " unlockable" : "") + '" type="button" data-unlock-slot="' + index + '"' +
        (canUnlock ? "" : " disabled") + ' aria-label="Unlock bonus building slot ' + (index + 1) + '">' +
        '<span class="slot-emoji" aria-hidden="true">🔒</span>' +
        '<span class="slot-main">' +
          '<span class="slot-name">Bonus building slot</span>' +
          '<span class="slot-yield">Locked · ' + cost.energy + " ⚡ + " + cost.minerals + " ⛏ to open</span>" +
          '<span class="slot-state">' + (canUnlock ? "TAP TO UNLOCK" : reason.toUpperCase()) + "</span>" +
        "</span>" +
        '<span class="slot-plus" aria-hidden="true">' + (canUnlock ? "›" : "·") + "</span>" +
      "</button>"
    );
  }

  const building = system.slots[index];
  if (!building) {
    return (
      '<button class="slot-tile empty" data-build-slot="' + index + '" aria-label="Build in slot ' + (index + 1) + '">' +
        '<span class="slot-emoji" aria-hidden="true">＋</span>' +
        '<span class="slot-main">' +
          '<span class="slot-name">Empty building slot</span>' +
          '<span class="slot-yield">Tap to construct</span>' +
          '<span class="slot-state">AVAILABLE</span>' +
        "</span>" +
        '<span class="slot-plus" aria-hidden="true">›</span>' +
      "</button>"
    );
  }

  const def = BUILDINGS[building.type];
  const planEntry = workforce.entries.find(function (entry) { return entry.index === index; }) || {};
  const level = getBuildingLevel(building);
  const levelName = getBuildingLevelName(building.type, level);
  const levelChip = buildingLevelChip(level, building.type);
  const required = planEntry.workersRequired != null
    ? planEntry.workersRequired
    : getBuildingWorkers(building.type, level);
  const minPopulation = planEntry.minPopulation != null
    ? planEntry.minPopulation
    : getBuildingMinPopulation(building.type, level);
  const assigned = planEntry.workersAssigned || 0;
  const ratio = planEntry.staffedRatio || 0;
  const percent = Math.round(ratio * 100);
  const multiplier = planEntry.specialistMultiplier || 1;
  const specialistText = crewSpecialistText(planEntry);
  const eligible = planEntry.eligible !== false;

  if (building.underConstruction) {
    return (
      '<div class="slot-tile construction">' +
        '<span class="slot-emoji" aria-hidden="true">' + def.emoji + "</span>" +
        '<span class="slot-main">' +
          '<span class="slot-name">' + def.name + levelChip + "</span>" +
          '<span class="slot-yield">' + formatConstructionEtaLower(building) + " · needs " + required +
            (required === 1 ? " worker" : " workers") +
            (minPopulation ? " + " + minPopulation + " population" : "") + "</span>" +
          '<span class="slot-state">UNDER CONSTRUCTION</span>' +
          '<span class="construction-stripes"><span></span></span>' +
        "</span>" +
        '<span class="slot-plus" aria-hidden="true">◌</span>' +
      "</div>"
    );
  }

  /* A completed tech only raises the refit cap. Every finished building
     therefore shows its own level and, while a refit is waiting, a button
     priced per level gained and timed by the difference between its target
     level and the current one. A running refit shows its progress here. */
  const refit = buildingRefitHTML(system, index, building);
  const crewStepper = facilityCrewHTML(system, index, planEntry);
  const side = '<span class="slot-side">' + crewStepper + refit + "</span>";
  const levelLine = levelName ? " · " + levelName.toUpperCase() : "";

  if (required > 0 && !eligible) {
    return (
      '<div class="slot-tile idle blocked">' +
        '<span class="slot-emoji" aria-hidden="true">' + def.emoji + "</span>" +
        '<span class="slot-main">' +
          '<span class="slot-name">' + def.name + levelChip + "</span>" +
          '<span class="slot-yield">Needs a colony of ' + minPopulation + " population · would produce " +
            slotYieldText(system, building, 1, 1) + " with " + required + " workers</span>" +
          '<span class="slot-state">BLOCKED · NEEDS ' + minPopulation + " POPULATION</span>" +
          (slotSelectionText(system, building)
            ? '<span class="slot-mineral">' + slotSelectionText(system, building) + "</span>"
            : "") +
        "</span>" +
        side +
      "</div>"
    );
  }

  if (required > 0 && assigned === 0) {
    return (
      '<div class="slot-tile idle">' +
        '<span class="slot-emoji" aria-hidden="true">' + def.emoji + "</span>" +
        '<span class="slot-main">' +
          '<span class="slot-name">' + def.name + levelChip + "</span>" +
          '<span class="slot-yield">No workers assigned · no output until crewed</span>' +
          '<span class="slot-state">IDLE' + levelLine + " · 0/" + required + " WORKERS</span>" +
        "</span>" +
        side +
      "</div>"
    );
  }

  if (required > 0 && assigned < required) {
    return (
      '<div class="slot-tile partial">' +
        '<span class="slot-emoji" aria-hidden="true">' + def.emoji + "</span>" +
        '<span class="slot-main">' +
          '<span class="slot-name">' + def.name + levelChip + "</span>" +
          '<span class="slot-yield">' + slotYieldText(system, building, ratio, multiplier) + "</span>" +
          '<span class="slot-state">UNDERSTAFFED' + levelLine + " · " + assigned + "/" + required +
            " WORKERS · " + percent + "% OUTPUT" + (specialistText ? " · " + specialistText.toUpperCase() : "") + "</span>" +
          (slotSelectionText(system, building)
            ? '<span class="slot-mineral">' + slotSelectionText(system, building) + "</span>"
            : "") +
        "</span>" +
        side +
      "</div>"
    );
  }

  const crew = required > 0 ? assigned + "/" + required + " WORKERS" : "NO CREW NEEDED";
  const selection = slotSelectionText(system, building);
  return (
    '<div class="slot-tile">' +
      '<span class="slot-emoji" aria-hidden="true">' + def.emoji + "</span>" +
      '<span class="slot-main">' +
        '<span class="slot-name">' + def.name + levelChip + "</span>" +
        '<span class="slot-yield">' + slotYieldText(system, building, 1, multiplier) + "</span>" +
        '<span class="slot-state">ONLINE' + levelLine + " · " + crew +
          (specialistText ? " · " + specialistText.toUpperCase() : "") + "</span>" +
        (selection ? '<span class="slot-mineral">' + selection + "</span>" : "") +
      "</span>" +
      side +
    "</div>"
  );
}

/* One tile in the production building list. Completed buildings are a single
   button that opens the building sheet: the crew steppers, refit and specialist
   controls all live there so this list stays readable. */
function productionSlotTileHTML(system, index, workforce, doomed) {
  const maxSlots = getMaxSlots(system);
  if (index >= maxSlots) {
    const cost = getSlotUnlockCost(system);
    const reason = getSlotUnlockBlockReason(system, index);
    const canUnlock = !reason;
    return (
      '<button class="production-slot locked' + (canUnlock ? " unlockable" : "") + '" type="button" data-unlock-slot="' + index + '"' +
        (canUnlock ? "" : " disabled") + ' aria-label="Unlock bonus building slot ' + (index + 1) + '">' +
        '<span class="ps-badge" aria-hidden="true">🔒</span>' +
        '<span class="ps-main">' +
          '<span class="ps-name">Locked slot</span>' +
          '<span class="ps-yield">' + cost.energy + " ⚡ + " + cost.minerals + " ⛏</span>" +
          '<span class="ps-state">' + (canUnlock ? "TAP TO OPEN" : "LOCKED") + "</span>" +
        "</span>" +
        '<span class="ps-chevron" aria-hidden="true">›</span>' +
      "</button>"
    );
  }

  const slot = system.slots[index];
  if (!slot) {
    return (
      '<button class="production-slot empty" type="button" data-build-slot="' + index + '"' +
        ' aria-label="Build in production slot ' + (index + 1) + '">' +
        '<span class="ps-badge" aria-hidden="true">＋</span>' +
        '<span class="ps-main">' +
          '<span class="ps-name">Empty slot</span>' +
          '<span class="ps-yield">Choose a production building</span>' +
          '<span class="ps-state">TAP TO BUILD</span>' +
        "</span>" +
        '<span class="ps-chevron" aria-hidden="true">›</span>' +
      "</button>"
    );
  }

  const def = BUILDINGS[slot.type];
  if (!def) return "";
  const level = getBuildingLevel(slot);
  const levelChip = buildingLevelChip(level, slot.type);
  if (slot.underConstruction) {
    return (
      '<div class="production-slot construction">' +
        '<span class="ps-badge" aria-hidden="true">' + def.emoji + "</span>" +
        '<span class="ps-main">' +
          '<span class="ps-name">' + def.name + levelChip + "</span>" +
          '<span class="ps-yield">' + formatConstructionEtaLower(slot) + "</span>" +
          '<span class="ps-state">UNDER CONSTRUCTION</span>' +
          '<span class="construction-stripes"><span></span></span>' +
        "</span>" +
        '<span class="ps-chevron" aria-hidden="true">◌</span>' +
      "</div>"
    );
  }

  const entry = findWorkforceEntry(workforce, index) || {
    workersAssigned: 0,
    workersRequired: getBuildingWorkers(slot.type, level),
    staffedRatio: 0,
    specialistMultiplier: 1,
    specialistsAssigned: 0,
    eligible: true,
    active: false
  };
  const assigned = entry.workersAssigned || 0;
  const required = entry.workersRequired || 0;
  const specialistText = crewSpecialistText(entry);
  let stateText = "ONLINE";
  let stateClass = " online";
  if (!entry.eligible) {
    stateText = "BLOCKED";
    stateClass = " blocked";
  } else if (required > 0 && assigned === 0) {
    stateText = "IDLE";
    stateClass = " idle";
  } else if (required > 0 && assigned < required) {
    stateText = "UNDERSTAFFED";
    stateClass = " partial";
  }
  const crewText = required > 0 ? assigned + "/" + required + " CREW" : "NO CREW";
  const refitLine = slot.refit
    ? '<span class="ps-refit">⬆ REFIT L' + slot.refit.toLevel + " · " + formatConstructionEta(slot) + "</span>"
    : "";
  const target = doomed === undefined
    ? (typeof getSiegeDoomedBuilding === "function" ? getSiegeDoomedBuilding(system) : null)
    : doomed;
  const doomedHere = !!target && target.index === index;
  return (
    '<button class="production-slot' + stateClass + (doomedHere ? " doomed" : "") + '" type="button" data-building-detail="' + index + '"' +
      ' aria-label="Manage ' + def.name + ' in slot ' + (index + 1) +
        (doomedHere ? ", burns on the next siege tick" : "") + '">' +
      '<span class="ps-badge" aria-hidden="true">' + def.emoji + "</span>" +
      '<span class="ps-main">' +
        '<span class="ps-name">' + def.name + levelChip + "</span>" +
        '<span class="ps-yield">' + slotYieldText(system, slot, entry.staffedRatio || 0, entry.specialistMultiplier || 1) + "</span>" +
        '<span class="ps-state">' + stateText + " · " + crewText +
          (entry.specialistsAssigned ? " · ⬆ " + entry.specialistsAssigned : "") + "</span>" +
        refitLine +
        (doomedHere ? '<span class="ps-doom">🔥 BURNS NEXT</span>' : "") +
        (slotSelectionText(system, slot)
          ? '<span class="ps-mineral">' + slotSelectionText(system, slot) + "</span>"
          : "") +
        (specialistText ? '<span class="ps-spec">' + specialistText + "</span>" : "") +
      "</span>" +
      '<span class="ps-chevron" aria-hidden="true">›</span>' +
    "</button>"
  );
}

function spaceportQueueText(structure) {
  const queue = structure && structure.queue ? structure.queue : [];
  if (!queue.length) return "";
  const nextReady = queue.reduce(function (earliest, order) {
    return Math.min(earliest, order.readyTurn);
  }, Infinity);
  const turns = Math.max(0, nextReady - state.turn);
  const ready = turns <= 0 ? "LAUNCHING" : turns === 1 ? "READY NEXT TURN" : "READY IN " + turns + " TURNS";
  return queue.length + (queue.length === 1 ? " KEEL · " : " KEELS · ") + ready;
}

/* The live route of one trading center, if it has one. */
function findTradeRouteFor(structure) {
  return getSectorTrades().find(function (route) { return route.structure === structure; }) || null;
}

function findTradeRoutesFor(structure) {
  return getSectorTrades().filter(function (route) { return route.structure === structure; });
}

/* The one-line status on the trading center card. A center can now run more
   than one route, so it reports how many slots are in use and the shipped
   totals instead of a single destination. */
function tradingStatusText(structure) {
  const summary = getTradingCenterRouteSummary(structure);
  const routes = findTradeRoutesFor(structure);
  const totals = routes.reduce(function (sum, route) {
    if (route.status === "active") {
      sum.energy += route.energy;
      sum.minerals += route.minerals;
      sum.active += 1;
    }
    return sum;
  }, { energy: 0, minerals: 0, active: 0 });

  if (totals.active) {
    return "ONLINE · " + totals.active + "/" + summary.cap +
      (summary.cap === 1 ? " ROUTE" : " ROUTES") + " SHIPPING · ⚡" + totals.energy +
      " ⛏" + totals.minerals + " / TURN";
  }
  if (!summary.used) {
    return "ONLINE · NO TRADE ROUTE · " + summary.cap +
      (summary.cap === 1 ? " SLOT" : " SLOTS") + " AVAILABLE";
  }
  const route = routes[0];
  if (!route) return "ONLINE · ROUTE SET";
  if (route.status === "empty") return "ONLINE · ROUTE SET · SET AN AMOUNT";
  if (route.status === "no-gate") return "ONLINE · NO GATE IN SECTOR";
  if (route.status === "out-of-reach") return "ONLINE · TARGET OUT OF REACH";
  return "ONLINE · " + (route.reason || "TRADE IDLE");
}

/* The online spaceport card itself is the ship-construction trigger.
   Other structures stay non-interactive cards. */
function structureCardHTML(structure) {
  const def = STRUCTURE_TYPES[structure.type];
  if (!def) return "";
  if (!isPlayerStructure(structure)) return hostileStructureCardHTML(structure);
  const building = !!structure.underConstruction;
  const isStronghold = structure.type === "stronghold";
  const isSpaceport = structure.type === "spaceport" && !building;
  const isRadar = structure.type === "radar";
  const isTrading = structure.type === "trading";
  const spaceportOpen = isSpaceport && !!state.ui.spaceportOpen;
  const queueText = isSpaceport ? spaceportQueueText(structure) : "";
  let stateText;
  if (building) {
    stateText = "UNDER CONSTRUCTION · " + formatConstructionEta(structure);
  } else if (isStronghold) {
    stateText = "ONLINE · STATIC DEFENCE · " + strongholdStatsText(structure);
  } else if (isSpaceport) {
    stateText = "ONLINE · " + (queueText || (spaceportOpen ? "SHIP CONSTRUCTION OPEN" : "TAP TO BUILD SHIPS"));
  } else if (isTrading) {
    stateText = tradingStatusText(structure);
  } else {
    stateText = "ONLINE · " + def.effect;
  }
  const tag = building ? "BUILDING" : isStronghold ? "DEFENCE" : isSpaceport ? "SHIPYARD"
    : isRadar ? "SENSOR" : isTrading ? "TRADE" : "ACTIVE";
  const cardClass = "structure-card" + (building ? " construction" : "") +
    (isStronghold ? " stronghold" : "") + (isSpaceport ? " spaceport" : "") +
    (isTrading ? " trading" : "");
  const start = isSpaceport
    ? '<button class="' + cardClass + '" type="button" data-spaceport-toggle aria-expanded="' +
        (spaceportOpen ? "true" : "false") + '" aria-controls="spaceport-menu">'
    : '<div class="' + cardClass + '">';
  const end = isSpaceport ? "</button>" : "</div>";
  return (
    start +
      '<span class="structure-card-icon" aria-hidden="true">' + (building ? "🚧" : def.emoji) + "</span>" +
      '<span class="structure-card-main">' +
        '<span class="structure-card-name">' + def.name + "</span>" +
        '<span class="structure-card-desc">' + def.desc + "</span>" +
        '<span class="structure-card-state">' + stateText + "</span>" +
        (building ? '<span class="construction-stripes"><span></span></span>' : "") +
      "</span>" +
      '<span class="structure-card-side">' +
        '<span class="structure-card-tag">' + tag + "</span>" +
        (isSpaceport ? '<span class="structure-card-chevron" aria-hidden="true">⌄</span>' : "") +
      "</span>" +
    end
  );
}

/* One yard row per hull in SHIP_ORDER. A hull whose technology is still open
   keeps its row so the player can see what to research, but it is disabled
   and priced in knowledge rather than minerals. */
function shipBuildOptionHTML(typeId) {
  const type = SHIP_TYPES[typeId];
  if (!type) return "";
  const sectorId = getEconomySectorId();
  const localMinerals = sectorId ? getSectorStock(sectorId, "minerals") : 0;
  const cost = type.cost ? type.cost.minerals : 0;
  const unlocked = isShipUnlocked(typeId);
  const canAfford = unlocked && localMinerals >= cost;
  const short = Math.max(0, cost - localMinerals);
  const buildTime = Math.max(1, type.buildTime || 1);
  const attack = type.military ? type.attack : 0;
  const details = type.role + " · ⚔ " + attack + " · 🛡 " + type.hull;
  const mobility = "➜ " + getShipSpeed(type.id) + " speed · ✦ " + getShipPower(type.id) + " power";
  const ability = type.ability || "Adds to the local fleet";
  const ready = buildTime === 1 ? "ready next turn" : "ready in " + buildTime + " turns";
  const requiredTech = type.requiresTech && TECHS[type.requiresTech] ? TECHS[type.requiresTech] : null;
  const lockLabel = requiredTech ? requiredTech.name.toUpperCase() : "RESEARCH REQUIRED";
  return (
    '<button class="build-option ship-build-option' + (unlocked ? (canAfford ? "" : " short") : " locked") +
      '" data-build-ship="' + typeId + '"' + (canAfford ? "" : " disabled") + ">" +
      '<span class="b-emoji" aria-hidden="true">' + type.emoji + "</span>" +
      '<span class="b-main">' +
        '<span class="b-name">' + type.name + "</span>" +
        '<span class="b-yield">' + details + "</span>" +
        '<span class="b-yield">' + mobility + "</span>" +
        '<span class="b-yield">' + (unlocked ? ability + " · " + ready : "Needs the " + type.name + " hull technology") + "</span>" +
      "</span>" +
      '<span class="b-cost">' + (unlocked ? cost + " ⛏" : "🔒") +
        "<small>" + (unlocked ? (canAfford ? "BUILD" : "NEED " + short + " MORE") : lockLabel) + "</small>" +
      "</span>" +
    "</button>"
  );
}

/* Ships under construction are visible in the spaceport dossier until their
   launch turn. A one-turn ship shows READY NEXT TURN. */
function shipQueueHTML(structure) {
  const queue = structure && structure.queue ? structure.queue : [];
  if (!queue.length) return "";
  const rows = queue.map(function (order) {
    if (!order || !order.ship) return "";
    const type = SHIP_TYPES[order.ship.type];
    if (!type) return "";
    const turns = Math.max(0, order.readyTurn - state.turn);
    const readyText = turns <= 0 ? "LAUNCHING" : turns === 1 ? "READY NEXT TURN" : "READY IN " + turns + " TURNS";
    return (
      '<div class="ship-queue-row">' +
        '<span class="queue-emoji" aria-hidden="true">' + type.emoji + "</span>" +
        '<span class="queue-main">' +
          '<span class="queue-name">' + order.ship.name + "</span>" +
          '<span class="queue-meta">' + type.name + " · laid down turn " + order.orderedTurn + "</span>" +
        "</span>" +
        '<span class="queue-ready">' + readyText + "</span>" +
      "</div>"
    );
  }).join("");
  return (
    '<div class="planet-section queue-section">' +
      '<div class="planet-section-head"><h3>SHIPWAY QUEUE</h3><span class="slot-count">' +
        queue.length + (queue.length === 1 ? " KEEL" : " KEELS") + " LAID DOWN</span></div>" +
      '<div class="ship-queue-list">' + rows + "</div>" +
      '<p class="planet-footnote">Queued ships launch into this hex when the next turn begins. They can receive a route on the turn they arrive.</p>' +
    "</div>"
  );
}

function spaceportShipBuildHTML(structure) {
  const sectorId = getEconomySectorId();
  const sector = getSector(sectorId);
  const localMinerals = getSectorStock(sectorId, "minerals");
  return (
    '<div class="planet-section spaceport-section">' +
      '<div class="planet-section-head"><h3>SHIP CONSTRUCTION</h3><span class="slot-count">' +
        formatAmount(localMinerals) + " ⛏ IN " + (sector ? sector.name.toUpperCase() : "SECTOR") + "</span></div>" +
      '<div class="build-list">' + SHIP_ORDER.map(shipBuildOptionHTML).join("") + "</div>" +
      '<p class="planet-footnote">Ships are laid down now and launch when the next turn begins. A one-turn hull is available on your next turn and joins the fleet in this hex. Only a spaceport can build ships. A new hull launches with every refit level your Military category techs have unlocked; a hull built before the tech keeps its old stats until the UPGRADE button under that ship in the FLEET tab installs the refit for minerals, which needs an operational spaceport in the sector the ship sits in. Corvettes and destroyers can be set to patrol from the FLEET tab; the destroyer row stays locked until its hull technology is complete.</p>' +
    "</div>" + shipQueueHTML(structure)
  );
}

/* ---------- trading center configuration ---------- */

function tradeAmountRow(key, icon, label, value, routeIndex) {
  const max = getTradeMaxAmount();
  const index = routeIndex || 0;
  return (
    '<div class="trade-amount-row">' +
      '<span class="trade-amount-icon" aria-hidden="true">' + icon + "</span>" +
      '<span class="trade-amount-label">' + label.toUpperCase() + "<small>PER TURN</small></span>" +
      '<span class="trade-stepper">' +
        '<button type="button" class="trade-step" data-trade-amount="' + index + ":" + key + ':-1"' +
          (value <= 0 ? " disabled" : "") + ' aria-label="Decrease ' + label + ' on route ' + (index + 1) + '">−</button>' +
        '<b class="trade-step-value">' + value + "</b>" +
        '<button type="button" class="trade-step" data-trade-amount="' + index + ":" + key + ':1"' +
          (value >= max ? " disabled" : "") + ' aria-label="Increase ' + label + ' on route ' + (index + 1) + '">+</button>' +
      "</span>" +
    "</div>"
  );
}

function tradeReachLabel(target) {
  /* The destination's name is published (see isSectorNameKnown), but its
     colony count is contents and waits for a chart. */
  const colonies = sectorHasCharts(target.sectorId) ? getSectorColonyCount(target.sectorId) : 0;
  return getSectorLabel(target.sector) + " · " + formatRingLabel(target.sector.ring) +
    " · " + target.hops + (target.hops === 1 ? " hop" : " hops") +
    (colonies ? " · " + colonies + " col" : "");
}

/* One route slot of the editor. Every trading center offers as many slots as
   its Trade Network techs allow (1 by default, up to 4), and an unused slot
   still shows the destination picker so the player can open another route. */
function tradingRouteSlotHTML(structure, sector, reach, index) {
  const config = getTradeConfig(structure, index);
  const target = config.targetSectorId ? getSector(config.targetSectorId) : null;
  const reachable = reach.targets.find(function (candidate) {
    return candidate.sectorId === config.targetSectorId;
  });
  const configured = !!config.targetSectorId;
  let statusLabel = "IDLE";
  let statusClass = "idle";
  if (!reach.allowed) {
    statusLabel = configured ? "NO GATE" : "IDLE";
    statusClass = configured ? "bad" : "idle";
  } else if (!configured) {
    statusLabel = "OPEN SLOT";
    statusClass = "idle";
  } else if (!reachable) {
    statusLabel = "OUT OF REACH";
    statusClass = "bad";
  } else if (!config.energy && !config.minerals) {
    statusLabel = "SET AN AMOUNT";
    statusClass = "idle";
  } else {
    statusLabel = "SHIPPING";
    statusClass = "good";
  }

  const options = ['<option value="">— no destination —</option>'];
  if (configured && !reachable && target) {
    options.push('<option value="' + target.id + '" selected>' + target.name + " · OUT OF REACH</option>");
  }
  reach.targets.forEach(function (candidate) {
    options.push(
      '<option value="' + candidate.sectorId + '"' +
        (candidate.sectorId === config.targetSectorId ? " selected" : "") + ">" +
        tradeReachLabel(candidate) + "</option>"
    );
  });

  const parts = [];
  parts.push(
    '<div class="trade-route-card' + (configured ? " configured" : " open") + '">' +
      '<div class="trade-route-head">' +
        '<span class="trade-route-name">ROUTE ' + (index + 1) + "</span>" +
        '<span class="trade-route-status ' + statusClass + '">' + statusLabel + "</span>" +
      "</div>"
  );
  parts.push(
    '<label class="trade-field">' +
      '<span class="trade-field-label">DESTINATION</span>' +
      '<select class="trade-select" data-trade-target="' + index + '" aria-label="Route ' + (index + 1) + ' destination sector">' +
        options.join("") +
      "</select>" +
    "</label>"
  );
  parts.push(
    '<div class="trade-amounts">' +
      tradeAmountRow("energy", "⚡", "Energy", config.energy, index) +
      tradeAmountRow("minerals", "⛏", "Minerals", config.minerals, index) +
    "</div>"
  );

  if (!configured) {
    parts.push('<p class="trade-summary idle">No destination selected on this slot. Trade stays offline.</p>');
  } else if (!reach.allowed) {
    parts.push('<p class="trade-summary bad">Route saved for ' + (target ? target.name : "a sector") +
      ", but this sector has no operational gate.</p>");
  } else if (!reachable) {
    parts.push('<p class="trade-summary bad">' + (target ? target.name : "That sector") +
      " is outside this gate's reach. Build a relay gate in a sector along the lane to extend it.</p>");
  } else if (!config.energy && !config.minerals) {
    parts.push('<p class="trade-summary idle">Destination ready — set an energy or mineral amount to start shipping.</p>');
  } else {
    parts.push(
      '<p class="trade-summary good">Ships ⚡' + config.energy + " ⛏" + config.minerals +
        " per turn to " + target.name + " · " + reachable.hops +
        (reachable.hops === 1 ? " hop" : " hops") + " from this gate.</p>"
    );
  }

  const last = config.lastTrade || (index === 0 ? structure.lastTrade : null);
  if (last) {
    const lastTarget = last.targetSectorId ? getSector(last.targetSectorId) : null;
    let text;
    if (last.status === "shipped") {
      text = "Last turn T" + last.turn + ": ⚡" + last.energy + " ⛏" + last.minerals +
        " delivered to " + (lastTarget ? lastTarget.name : "the target") +
        (last.short ? " · limited by local stock" : "");
    } else if (last.status === "short") {
      text = "Last turn T" + last.turn + ": nothing shipped — this sector was empty.";
    } else {
      text = "Last turn T" + last.turn + ": no shipment.";
    }
    parts.push('<p class="trade-last">' + text + "</p>");
  }

  parts.push(
    '<div class="trade-actions">' +
      '<button class="secondary-btn trade-clear" type="button" data-trade-clear="' + index + '"' +
        (!config.targetSectorId && !config.energy && !config.minerals ? " disabled" : "") +
        ">CLEAR ROUTE</button>" +
    "</div>" +
    "</div>"
  );
  return parts.join("");
}

/* The route editor under an online trading center. It explains the gate
   requirement, lists only the sectors this gate can reach and lets the player
   set how much energy and minerals leave the sector on each route. */
function tradingCenterHTML(structure, sectorId, key) {
  const sector = getSector(sectorId) || getCurrentSector();
  if (!sector) return "";
  const reach = getTradeReach(sector.id);
  const summary = getTradingCenterRouteSummary(structure);
  const parts = [];

  parts.push(
    '<div class="planet-section trade-section">' +
      '<div class="planet-section-head"><h3>TRADE ROUTES</h3><span class="slot-count">' +
        summary.used + " / " + summary.cap + " IN USE</span></div>"
  );

  if (reach.allowed) {
    const gatePos = parseHexKey(reach.gateKey);
    parts.push(
      '<div class="trade-gate online"><span aria-hidden="true">🌀</span><span>Gate online at hex ' +
        (gatePos.row + 1) + ":" + (gatePos.col + 1) + " · " + reach.targets.length +
        (reach.targets.length === 1 ? " sector" : " sectors") + " in trade reach.</span></div>"
    );
  } else {
    parts.push(
      '<div class="trade-gate offline"><span aria-hidden="true">🌀</span><span>' + reach.reason +
        " Build an operational gate in this sector with a builder; the center stays offline until then.</span></div>"
    );
  }

  if (summary.cap === 1) {
    parts.push(
      '<p class="trade-cap-note">This center runs <b>1 route</b>. The Trade Network techs in the Trade &amp; Exploration category raise every center to 2, 3 and 4 routes.</p>'
    );
  } else {
    parts.push(
      '<p class="trade-cap-note">Trade Network techs let this center run <b>' + summary.cap +
      " routes</b> at once. Each route has its own destination and amounts; they ship in slot order after production.</p>"
    );
  }

  for (let index = 0; index < summary.cap; index += 1) {
    parts.push(tradingRouteSlotHTML(structure, sector, reach, index));
  }

  parts.push(
    '<p class="planet-footnote">The center draws ' + STRUCTURE_TYPES.trading.energyUpkeep +
      " ⚡ upkeep from this sector each turn. Shipments leave after production, take no more than this sector holds and arrive in the target sector's own ledger. Research and influence are never traded: they are empire-wide.</p>" +
    "</div>"
  );
  return parts.join("");
}

function structureSectionHTML(structure, sectorId, key) {
  const parts = [];
  const rivalOwned = !isPlayerStructure(structure);
  parts.push(
    '<div class="planet-section structure-section' + (rivalOwned ? " hostile-section" : "") + '">' +
      '<div class="planet-section-head"><h3>' + (rivalOwned ? "HOSTILE INSTALLATION" : "ORBITAL STRUCTURE") + '</h3><span class="slot-count">' +
        (structure.underConstruction ? "CONSTRUCTION" : rivalOwned ? "HOSTILE" : "ONLINE") + "</span></div>" +
      structureCardHTML(structure) +
    "</div>"
  );
  if (rivalOwned) {
    parts.push('<div class="slot-lock-note"><span>⚔</span><span>This stronghold is hostile. It fires on one of your ships within 2 hexes each turn and can be destroyed by a strong patrol or a concentrated fleet.</span></div>');
    return parts.join("");
  }
  if (structure.underConstruction) {
    const structureDef = STRUCTURE_TYPES[structure.type];
    parts.push('<div class="slot-lock-note"><span>🏗️</span><span>' +
      (structureDef ? structureDef.name : "This structure") + " is under construction — " +
      formatConstructionEtaLower(structure) + ". It cannot be used until it is online.</span></div>");
  } else if (structure.type === "spaceport") {
    const open = !!state.ui.spaceportOpen;
    parts.push('<div id="spaceport-menu"' + (open ? "" : ' class="hidden"') + ">" +
      (open ? spaceportShipBuildHTML(structure) : "") + "</div>");
  } else if (structure.type === "gate") {
    parts.push('<div class="slot-lock-note"><span>🌀</span><span>Gate online. Select ships in the Fleet tab to jump to an adjacent sector. A trading center in this sector also uses this gate for its trade reach.</span></div>');
  } else if (structure.type === "radar") {
    const intel = getSectorIntelligence(sectorId);
    parts.push('<div class="slot-lock-note"><span>📡</span><span>Radar online. This sector has INTEL ' + intel +
      ', so the map forecasts raider entry up to ' + intel +
      (intel === 1 ? ' turn' : ' turns') + ' ahead. It draws ' +
      STRUCTURE_TYPES.radar.energyUpkeep + ' ⚡ upkeep per turn.</span></div>');
  } else if (structure.type === "trading") {
    parts.push(tradingCenterHTML(structure, sectorId, key));
  } else if (structure.type === "stronghold") {
    parts.push('<div class="slot-lock-note"><span>🏰</span><span>Stronghold online. It fires on a hostile ship within 2 hexes each turn and prevents raids in its coverage. It draws ' + STRUCTURE_TYPES.stronghold.energyUpkeep + ' ⚡ upkeep per turn.</span></div>');
  }
  return parts.join("");
}

function builderOperationsHTML(row, col) {
  const ready = hasBuilderAt(row, col);
  const parts = [];
  parts.push(
    '<div class="planet-section builder-section">' +
      '<div class="planet-section-head"><h3>BUILDER OPERATIONS</h3><span class="slot-count">' +
        (ready ? "BUILDER PRESENT" : "NO BUILDER") + "</span></div>"
  );
  if (!ready) {
    parts.push('<div class="slot-lock-note"><span>🏗️</span><span>Builders are the only ships that can construct spaceports, gates, radars, trading centers and strongholds in empty space. Move a builder into this hex.</span></div>');
  } else {
    parts.push('<div class="slot-lock-note"><span>🏗️</span><span>A builder is here. Construct one orbital structure; it comes online after its own build time (a gate 5 turns, a stronghold 4, the rest 3). A radar adds +1 intelligence to this sector and widens its raid forecast. A stronghold is a static defender with 6 power and a 2-hex patrol radius; a trading center ships energy and minerals to another sector but needs a gate in this sector.</span></div>');
    parts.push('<div class="build-list structure-build-list">');
    STRUCTURE_ORDER.forEach(function (type) {
      const def = STRUCTURE_TYPES[type];
      const cost = def.cost.minerals;
      const localMinerals = getSectorStock(getEconomySectorId(), "minerals");
      const canAfford = localMinerals >= cost;
      const short = Math.max(0, cost - localMinerals);
      parts.push(
        '<button class="build-option structure-build-option' + (canAfford ? "" : " short") + '" data-build-structure="' + type + '"' + (canAfford ? "" : " disabled") + ">" +
          '<span class="b-emoji" aria-hidden="true">' + def.emoji + "</span>" +
          '<span class="b-main">' +
            '<span class="b-name">' + def.name + "</span>" +
            '<span class="b-yield">' + def.effect + "</span>" +
            '<span class="b-yield">' + def.desc + " · " + formatConstructionTurns(getStructureBuildTurns(type)) + "</span>" +
          "</span>" +
          '<span class="b-cost">' + cost + " ⛏" +
            "<small>" + (canAfford ? "CONSTRUCT" : "NEED " + short + " MORE") + "</small>" +
          "</span>" +
        "</button>"
      );
    });
    parts.push('</div>');
    parts.push('<p class="planet-footnote">Builders can only build in empty space hexes. A hex can hold one structure. Radars cost 5 ⛏, draw 1 ⚡ upkeep and add +1 sector intelligence each. Strongholds cost 10 ⛏ and draw 2 ⚡ upkeep, but they hold a 2-hex zone without a crew. Trading centers cost 8 ⛏, draw 1 ⚡ upkeep and need an operational gate in their sector. Planet building slots remain separate.</p>');
  }
  parts.push("</div>");
  return parts.join("");
}

function builderPlanetNoteHTML(row, col) {
  if (!hasBuilderAt(row, col)) return "";
  if (getStructureAt(row, col)) {
    return '<div class="slot-lock-note"><span>🏗️</span><span>This planet hex already has a fixed orbital structure; builders can only add structures in empty space.</span></div>';
  }
  return '<div class="slot-lock-note"><span>🏗️</span><span>This hex contains a planet, so the builder cannot start an orbital structure here. Builders can only build in empty space.</span></div>';
}

function anomalyRewardPills(anomaly) {
  const type = getAnomalyType(anomaly);
  const reward = anomaly.lastReward || (type ? type.reward : null);
  return renderEffectPills(reward || {});
}

function anomalyStatusText(anomaly) {
  const stateId = getAnomalyState(anomaly);
  const progress = getAnomalyProgress(anomaly);
  if (stateId === "resolved") {
    return "SURVEYED · TURN " + (anomaly.resolvedTurn || state.turn);
  }
  if (stateId === "studying" && progress) {
    return "SURVEY IN PROGRESS · " + progress.turnsLeft + (progress.turnsLeft === 1 ? " TURN" : " TURNS") + " REMAIN";
  }
  if (stateId === "paused" && progress) {
    return "PAUSED · SCIENCE SHIP LEFT THE HEX · " + progress.turnsLeft + (progress.turnsLeft === 1 ? " TURN" : " TURNS") + " REMAIN";
  }
  if (getScienceShipsAt(anomaly.row, anomaly.col, anomaly.sectorId).length) {
    return "READY · SCIENCE SHIP PRESENT · " + anomaly.studyTurns + (anomaly.studyTurns === 1 ? " TURN" : " TURNS") + " TO SURVEY";
  }
  return "NEEDS A SCIENCE SHIP IN THIS HEX · " + anomaly.studyTurns + (anomaly.studyTurns === 1 ? " TURN" : " TURNS") + " TO SURVEY";
}

/* The survey dossier. Shown in the WORLD tab of an empty hex and at the top
   of the FLEET tab, so a science ship can start a study without leaving the
   fleet view. */
function anomalySectionHTML(anomaly) {
  const type = getAnomalyType(anomaly);
  const kind = getAnomalyKind(anomaly);
  const stateId = getAnomalyState(anomaly);
  const progress = getAnomalyProgress(anomaly);
  const parts = [];

  parts.push(
    '<div class="planet-section anomaly-section">' +
      '<div class="planet-section-head"><h3>SURVEY SITE</h3><span class="slot-count">' +
        kind.label.toUpperCase() + " · " + anomaly.studyTurns + (anomaly.studyTurns === 1 ? " TURN" : " TURNS") +
      "</span></div>" +
      '<div class="anomaly-card ' + stateId + '">' +
        '<div class="anomaly-symbol" aria-hidden="true">' + (type ? type.emoji : "🔭") + "</div>" +
        '<div class="anomaly-main">' +
          '<span class="anomaly-kicker">' + (type ? type.kicker : "SURVEY SITE") + "</span>" +
          '<span class="anomaly-name">' + getAnomalyName(anomaly) + "</span>" +
          '<p class="anomaly-desc">' + (type ? type.text : "") + "</p>" +
          '<div class="anomaly-reward"><span class="anomaly-reward-label">REWARD</span>' +
            '<span class="anomaly-reward-pills">' + anomalyRewardPills(anomaly) + "</span>" +
          "</div>" +
          (progress
            ? '<div class="anomaly-progress">' +
                '<div class="anomaly-progress-head"><span>SURVEY PROGRESS</span><b>' +
                  progress.done + " / " + progress.total + "</b></div>" +
                '<div class="progress-track"><div class="progress-fill" style="width:' +
                  progress.percent.toFixed(1) + '%"></div></div>' +
              "</div>"
            : "") +
          '<span class="anomaly-status">' + anomalyStatusText(anomaly) + "</span>" +
        "</div>" +
      "</div>"
  );

  if (stateId === "resolved") {
    parts.push(
      '<p class="planet-footnote">Site surveyed on turn ' + (anomaly.resolvedTurn || state.turn) +
      ". The reward has already been added to the empire stockpile.</p>"
    );
  } else if (stateId === "studying" || stateId === "paused") {
    parts.push(
      '<div class="planet-actions">' +
        '<button class="secondary-btn" data-cancel-study>ABANDON SURVEY</button>' +
      "</div>"
    );
    parts.push(
      '<p class="planet-footnote">The study ticks down when you end the turn while a science ship is in this hex. ' +
      "If the ship leaves, the survey pauses; progress is kept.</p>"
    );
  } else {
    const reason = getSurveyBlockReason(anomaly);
    parts.push(
      '<div class="planet-actions">' +
        '<button class="primary-btn" data-study-site' + (reason ? " disabled" : "") + ">" +
          (reason ? "SCIENCE SHIP REQUIRED" : "BEGIN SURVEY") +
        "</button>" +
      "</div>"
    );
    if (reason) {
      parts.push('<div class="slot-lock-note"><span>🛰️</span><span>' + reason + "</span></div>");
    }
    parts.push(
      '<p class="planet-footnote">A science ship must be in this hex when the survey starts and on each turn it ' +
      "progresses. The reward is paid on completion.</p>"
    );
  }

  parts.push("</div>");
  return parts.join("");
}

/* A colony under siege, from either side. The map marks the hex; this card
   is the receipt: the world, who presses it, the next tick's ledger and what
   happens if the bar fills. The labels stay short because the card sits on a
   phone above the colony itself. */
function siegeSectionHTML(system) {
  if (!system) return "";
  const info = getColonySiegeInfo(system);
  if (!info) return "";
  const isMine = info.ownerId === "player";
  /* A rival world only shows a card while the player's own fleet presses it. */
  if (isMine && !info.active) return "";
  if (!isMine && (!info.active || info.besiegerId !== "player")) return "";

  const built = (system.slots || []).filter(function (slot) {
    return !!slot && !slot.underConstruction;
  }).length;
  const population = typeof getColonyPopulation === "function" ? getColonyPopulation(system) : 0;
  const ownerKind = isMine
    ? (info.capture.capital ? "YOUR CAPITAL" : "YOUR COLONY")
    : (info.capture.capital ? "RIVAL CAPITAL" : "RIVAL COLONY");
  const targetEmpire = !isMine ? getEmpire(info.ownerId) : null;
  const ring = targetEmpire ? targetEmpire.ring : null;
  const meta = isMine
    ? ownerKind + " · " + population + " POP · " + built + " BLD"
    : ownerKind + (ring == null ? "" : " · RING " + ring);

  const attacker = isMine
    ? (info.besieger ? info.besieger.name : "HOSTILES")
    : "YOUR FLEET";
  const hullLabel = info.hulls === 1 ? "1 HULL" : info.hulls + " HULLS";
  const turnsShort = info.decaying
    ? "DECAY"
    : (info.turnsLeft <= 0 ? "NOW" : info.turnsLeft + "T LEFT");
  const leftTitle = info.decaying
    ? "Fading."
    : (info.turnsLeft <= 0 ? "Falls this turn." : info.turnsLeft + " turns left.");
  const readoutTitle = "Siege of " + system.name + ": " + info.percent + "%. " + leftTitle;
  const barLabel = "Siege of " + system.name + " " + info.percent + " percent" +
    (info.decaying ? ", fading" : (info.turnsLeft <= 0 ? ", falls this turn" : ", " + info.turnsLeft + " turns left"));

  let lootLabel;
  let lootText;
  if (info.decaying) {
    lootLabel = "DECAYING";
    lootText = "−" + info.decayPerTurn + " / TURN";
  } else {
    lootLabel = isMine ? "THEY TAKE / TURN" : "YOU TAKE / TURN";
    const minerals = info.loot ? info.loot.minerals : 0;
    const stability = info.loot ? info.loot.stability : 0;
    const bits = [minerals > 0
      ? (isMine ? "−" : "+") + minerals + " ⛏"
      : "0 ⛏"];
    if (stability > 0) bits.push("−" + stability + " STAB");
    lootText = bits.join(" · ");
  }

  let secondLabel;
  let secondText;
  if (info.decaying) {
    secondLabel = "LIFTS IN";
    secondText = info.turnsLeft + "T";
  } else if (isMine) {
    secondLabel = info.attrition.done ? "BURNED" : "BURNS AT " + info.attrition.percent + "%";
    if (info.attrition.done) {
      secondText = "DONE";
    } else {
      const bits = [];
      /* Name the building the tick will clear, not just the count. The
         preview and the resolver share getSiegeAttritionTarget(). */
      if (info.attrition.building) bits.push(info.attrition.building.toUpperCase() + " BURNS");
      else if (info.attrition.buildings) bits.push("−" + info.attrition.buildings + " BLD");
      if (info.attrition.people) bits.push("−" + info.attrition.people + " POP");
      secondText = bits.length ? bits.join(" · ") : "—";
    }
  } else {
    secondLabel = info.capture.enabled ? "ON CAPTURE" : "IF FALLS";
    if (!info.capture.enabled) {
      secondText = "RAZED";
    } else {
      const bits = [];
      if (info.capture.population) bits.push("+" + info.capture.population + " POP");
      bits.push("NO PROD");
      secondText = bits.join(" · ");
    }
  }

  const stake = !isMine
    ? ""
    : (info.capture.capital ? "IF FALLS · RUN ENDS" : "IF FALLS · WORLD LOST");
  const rule = isMine
    ? "🛡 PATROL / STRONGHOLD LIFTS"
    : "🛡 RIVAL COVERAGE LIFTS";

  return (
    '<div class="planet-section siege-section ' + (isMine ? "defending" : "pressing") + '">' +
      '<div class="planet-section-head"><h3>SIEGE</h3><span class="slot-count">' +
        (isMine ? "UNDER SIEGE" : "ASSAULT") + '</span></div>' +
      '<div class="siege-card">' +
        '<div class="siege-head">' +
          '<span class="siege-glyph" aria-hidden="true">🏴</span>' +
          '<span class="siege-main">' +
            '<span class="siege-title">' + system.name + '</span>' +
            '<span class="siege-meta">' + meta + '</span>' +
          '</span>' +
          '<span class="siege-readout" title="' + readoutTitle + '">' +
            '<b>' + info.percent + '%</b>' +
            '<small>' + turnsShort + '</small>' +
          '</span>' +
        '</div>' +
        '<div class="siege-bar" role="img" aria-label="' + barLabel + '">' +
          '<span style="width:' + info.percent + '%"></span>' +
        '</div>' +
        '<div class="siege-ledger">' +
          '<div class="siege-row ' + (isMine ? "loss" : "gain") + '">' +
            '<span class="siege-label">' + lootLabel + '</span>' +
            '<span class="siege-value">' + lootText + '</span>' +
          '</div>' +
          '<div class="siege-row ' + (isMine && !info.decaying ? "loss" : "gain") + '">' +
            '<span class="siege-label">' + secondLabel + '</span>' +
            '<span class="siege-value">' + secondText + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="siege-foot">' +
          '<span class="siege-attacker">⚑ ' + attacker + ' · ' + hullLabel + '</span>' +
          (stake ? '<span class="siege-stake">' + stake + '</span>' : "") +
        '</div>' +
        '<div class="siege-rule">' + rule + '</div>' +
      '</div>' +
    '</div>'
  );
}

/* A captured world keeps a short receipt for two turns: the people kept and
   the production buildings that did not survive. The head count is stamped at
   capture, so later growth does not rewrite the receipt. */
function capturedNoteHTML(system) {
  if (!system || !system.capturedTurn || system.owner || !system.colonized) return "";
  if (!state || typeof state.turn !== "number") return "";
  const age = state.turn - system.capturedTurn;
  if (age < 0 || age > 2) return "";
  const population = typeof system.capturedPopulation === "number" && isFinite(system.capturedPopulation)
    ? Math.max(0, Math.floor(system.capturedPopulation))
    : (typeof getColonyPopulation === "function" ? getColonyPopulation(system) : 0);
  return (
    '<div class="planet-capture-note" title="Captured on turn ' + system.capturedTurn +
      '. The world kept ' + population + ' people and no production buildings.">' +
      '<span class="capture-mark" aria-hidden="true">⚑</span>' +
      '<span class="capture-title">TAKEN T' + system.capturedTurn + '</span>' +
      '<span class="capture-spoils">KEPT ' + population + ' POP · NO PROD</span>' +
    '</div>'
  );
}

function worldTabHTML(system, charted, row, col) {
  const parts = [];
  const sector = getCurrentSector();
  const structureKey = hexKey(row, col);

  if (!charted) {
    parts.push(
      '<div class="planet-hero unclaimed">' +
        '<div class="planet-orb unclaimed" aria-hidden="true">?</div>' +
        '<div class="planet-hero-main">' +
          '<span class="planet-status-tag unclaimed">NO SURVEY DATA</span>' +
          '<h2>Uncharted Hex</h2>' +
          '<p class="planet-desc">No ship has entered hex ' + (row + 1) + ":" + (col + 1) + '. Its planet, colony or fleet remains hidden.</p>' +
        '</div>' +
      '</div>'
    );
    parts.push(
      '<div class="planet-section">' +
        '<div class="planet-section-head"><h3>FOG OF WAR</h3><span class="slot-count">SHIP REQUIRED</span></div>' +
        '<div class="slot-lock-note"><span>🌫</span><span>Move any ship into this hex to chart it. Once charted, its contents remain known.</span></div>' +
      '</div>'
    );
    return parts.join("");
  }

  const structure = getStructureAt(row, col);

  if (system && system.owner) {
    const empire = getEmpire(system.owner);
    const color = empire ? empire.color : "#ff7a7a";
    const stateDef = getEmpireStateDef(empire);
    parts.push(
      '<div class="planet-hero rival-hero" style="--rival-color:' + color + '">' +
        '<div class="planet-orb rival" aria-hidden="true">' + (empire ? empire.emoji : "⚑") + '</div>' +
        '<div class="planet-hero-main">' +
          '<span class="planet-status-tag rival">RIVAL SYSTEM</span>' +
          '<h2>' + system.name + '</h2>' +
          '<p class="planet-desc">' + system.blurb + '</p>' +
          '<div class="planet-yield">' +
            '<span class="yield-chip rival-chip">⚑ ' + (empire ? empire.name : "Rival power") + '</span>' +
            '<span class="yield-chip rival-chip">RING ' + (empire ? empire.ring : "?") + ' · ' +
              getRivalTierLabel(empire ? empire.ring : 0) + '</span>' +
            (empire ? '<span class="yield-chip rival-chip">⚔ ' + getEmpirePower(empire) + ' PWR</span>' : "") +
          '</div>' +
        '</div>' +
      '</div>'
    );
    parts.push(siegeSectionHTML(system));
    parts.push(
      '<div class="planet-section rival-hold-section">' +
        '<div class="planet-section-head"><h3>RIVAL CONTROL</h3><span class="slot-count text-bad">' +
          (empire ? getRivalThreatLabel(empire) + ' THREAT' : 'HOSTILE') + '</span></div>' +
        '<div class="rival-hold-card" style="--rival-color:' + color + '">' +
          '<span class="rival-hold-emoji" aria-hidden="true">' + (empire ? empire.emoji : "⚑") + '</span>' +
          '<span class="rival-hold-main">' +
            '<span class="rival-hold-name">' + (empire ? empire.name : "Rival power") + '</span>' +
            '<span class="rival-hold-meta">' + (stateDef ? stateDef.name + ' · ' + stateDef.label : "Holding") +
              ' · RING ' + (empire ? empire.ring : "?") + '</span>' +
            '<span class="rival-hold-last">' + getEmpireActionLabel(empire) + '</span>' +
          '</span>' +
          '<span class="rival-hold-stats">' +
            '<span>⚑ ' + (empire ? getEmpireColonyCount(empire) : 0) + ' COL</span>' +
            '<span>⚔ ' + (empire ? getEmpireShipCount(empire) : 0) + ' SHIPS</span>' +
            '<span>🏰 ' + (function(){ const n = empire ? getEmpireStrongholds(empire).filter(function (entry) { return !entry.structure.underConstruction; }).length : 0; return n + (n === 1 ? " STRONGHOLD" : " STRONGHOLDS"); })() + '</span>' +
          '</span>' +
        '</div>' +
        (empire
          ? '<div class="planet-actions"><button class="secondary-btn" data-rival-sheet="' + empire.id + '">OPEN RIVAL DOSSIER</button></div>'
          : "") +
        '<p class="planet-footnote">A rival world cannot be colonised. Hold this hex to press it; planet hexes cannot be built on.</p>' +
      '</div>'
    );
    if (structure) parts.push(structureSectionHTML(structure, sector ? sector.id : null, structureKey));
    parts.push(builderPlanetNoteHTML(row, col));
    return parts.join("");
  }

  if (!system) {
    const anomaly = getAnomalyAt(row, col);
    const siteVisible = anomaly && isAnomalyVisible(anomaly);
    parts.push(
      '<div class="planet-hero unclaimed">' +
        '<div class="planet-orb unclaimed" aria-hidden="true">' + (siteVisible ? getAnomalyEmoji(anomaly) : "✦") + '</div>' +
        '<div class="planet-hero-main">' +
          '<span class="planet-status-tag unclaimed">' +
            (siteVisible ? "SURVEY SITE · CHARTED DEEP SPACE" : "CHARTED DEEP SPACE") +
          '</span>' +
          '<h2>' + (siteVisible ? getAnomalyName(anomaly) : "Empty Hex") + '</h2>' +
          '<p class="planet-desc">' + (siteVisible
            ? "A discovered survey site in charted deep space. A science ship stationed in this hex can study it."
            : "No planet or colony here. Fleets can stage in this hex; builders can raise orbital structures.") + '</p>' +
        '</div>' +
      '</div>'
    );
    if (siteVisible) {
      parts.push(anomalySectionHTML(anomaly));
    }
    if (structure) {
      parts.push(structureSectionHTML(structure, sector ? sector.id : null, structureKey));
    } else {
      parts.push(builderOperationsHTML(row, col));
    }
    return parts.join("");
  }

  if (!system.colonized) {
    const reason = getColonizeBlockReason(system);
    const localMinerals = getSectorStock(system.sectorId, "minerals");
    const shortMineral = localMinerals < CONFIG.colonizeCost.minerals;
    const shortInfluence = state.resources.influence < CONFIG.colonizeCost.influence;
    const size = getPlanetSizeDef(system.planetSize);
    const bonus = getBonusSlots(system);
    parts.push(
      '<div class="planet-hero unclaimed">' +
        '<div class="planet-orb unclaimed" aria-hidden="true">' + system.emoji + "</div>" +
        '<div class="planet-hero-main">' +
          '<span class="planet-status-tag unclaimed">UNCLAIMED SYSTEM</span>' +
          "<h2>" + system.name + "</h2>" +
          '<p class="planet-desc">' + system.blurb + "</p>" +
          '<div class="planet-yield">' +
            '<span class="yield-chip">' + size.name.toUpperCase() + " · " + size.slots + " SLOTS</span>" +
            (bonus ? '<span class="yield-chip">🔒 ' + bonus + " BONUS " + (bonus === 1 ? "SLOT" : "SLOTS") + "</span>" : "") +
            depositChipsHTML(system) +
          "</div>" +
        "</div>" +
      "</div>"
    );
    parts.push(
      '<div class="planet-section">' +
        '<div class="planet-section-head"><h3>COLONIZATION</h3><span class="slot-count">' + size.name.toUpperCase() + " PLANET · " + size.slots + " SLOTS</span></div>" +
        '<div class="slot-lock-note"><span>🪐</span><span>This ' + size.name.toLowerCase() + " planet opens with " + size.slots + " building slots and " +
          getEconomyConfig().startingPopulation.colony + " population." +
          (bonus
            ? " It also has " + bonus + " locked bonus " + (bonus === 1 ? "slot" : "slots") + " that can be opened later with energy and minerals."
            : " It has no bonus slots.") + "</span></div>" +
        '<div class="planet-actions">' +
          '<button class="primary-btn" data-colonize="' + system.id + '"' + (reason ? " disabled" : "") + ">COLONIZE SYSTEM</button>" +
          '<div class="cost-line">' +
            '<span class="cost-item ' + (shortMineral ? "short" : "") + '">10 ⛏ minerals in ' +
              (sector ? sector.name : "this sector") + ' (' + formatAmount(localMinerals) + ' held)</span>' +
            '<span class="cost-item ' + (shortInfluence ? "short" : "") + '">3 🏛 influence</span>' +
          "</div>" +
          (reason ? '<div class="cost-line text-bad">' + reason + "</div>" : "") +
        "</div>" +
        '<p class="planet-footnote">Each colonized system adds +1 energy overhead per turn. A new colony starts with ' +
          getEconomyConfig().startingPopulation.colony +
          ' people and a starting Housing Block. They need energy every turn; housing, scientists, engineers and bureaucrats come from population buildings opened in the population menu. A level-1 facility needs ' +
          getBuildingMinPopulation("power", 1) + ' population and ' + getBuildingWorkers("power", 1) +
          ' workers. A frontier world will likely need energy and minerals shipped in by a trading center.</p>' +
      "</div>"
    );
    parts.push(builderPlanetNoteHTML(row, col));
    return parts.join("");
  }

  const planet = getPlanetBreakdown(system);

  parts.push(siegeSectionHTML(system));

  parts.push(colonyHeroHTML(system, planet));
  parts.push(capturedNoteHTML(system));

  if (structure) parts.push(structureSectionHTML(structure, sector ? sector.id : null, structureKey));

  parts.push(
    '<div class="planet-section">' +
      '<div class="planet-section-head">' +
        '<h3>POPULATION</h3>' +
        '<div class="section-head-side">' +
          infoDisclosureHTML("Population", populationInfoText()) +
        "</div>" +
      "</div>" +
      populationCardHTML(system, planet) +
    "</div>"
  );

  parts.push(
    '<div class="planet-section">' +
      '<div class="planet-section-head">' +
        '<h3>PRODUCTION BUILDINGS</h3>' +
        '<div class="section-head-side">' +
          infoDisclosureHTML("Production buildings", productionBuildingsInfoText()) +
        "</div>" +
      "</div>" +
      productionBuildingsCardHTML(system, planet) +
    "</div>"
  );

  parts.push(builderPlanetNoteHTML(row, col));
  return parts.join("");
}

function gateLockMessage(sector) {
  if (!sector) return "No sector is selected.";
  const gates = Object.keys(sector.structures || {}).map(function (key) {
    return sector.structures[key];
  }).filter(function (structure) {
    return structure && structure.type === "gate";
  });
  if (!gates.length) {
    return "No gate in this sector. Builders can construct one in an empty space hex.";
  }
  const playerGates = gates.filter(isPlayerStructure);
  if (!playerGates.length) {
    return "The gate in this sector is hostile. Destroy it or build your own to open a jump lane.";
  }
  if (playerGates.every(function (structure) { return !!structure.underConstruction; })) {
    const soonest = playerGates.reduce(function (best, structure) {
      return Math.min(best, getConstructionTurnsLeft(structure));
    }, Infinity);
    return "Gate under construction — it comes online " +
      (soonest <= 1 ? "next turn." : "in " + soonest + " turns.");
  }
  return "No operational gate in this sector.";
}

/* ---------- ship yard actions, fleet summary, gate-jump context and action dock ---------- */

/* A hull in the roster gets its two yard orders inline when the sector has an
   operational spaceport. The selection button stays separate so these small
   actions are not nested inside another button. */
function shipYardActionsHTML(ship, sectorId) {
  const pending = getShipPendingUpgrades(ship);
  const refitCost = getShipRefitCost(ship);
  const repairCost = getShipRepairCost(ship);
  const refitReason = getShipRefitBlockReason(ship, sectorId);
  const repairReason = getShipRepairBlockReason(ship, sectorId);
  const pendingText = pending.length
    ? pending.map(function (entry) {
        const meta = SHIP_UPGRADE_STAT_META[entry.stat];
        return meta.short + " " + entry.from + "→" + entry.to;
      }).join(" · ")
    : "No researched refit is waiting for this hull.";
  const refitMeta = pending.length
    ? "+" + refitCost.steps + " · " + refitCost.minerals + "⛏"
    : "FULL";
  const repairMeta = repairCost.minerals
    ? "+" + repairCost.hull + " · " + repairCost.minerals + "⛏"
    : "FULL";
  const repairTitle = repairReason || ("Restore " + repairCost.hull + " hull for " + repairCost.minerals + " minerals.");
  return (
    '<div class="ship-yard-actions">' +
      '<button type="button" class="ship-yard-btn repair" data-ship-repair="' + ship.id + '"' +
        (repairReason ? " disabled" : "") + ' title="' + repairTitle + '">' +
        '<span>REPAIR</span><small>' + repairMeta + '</small>' +
      '</button>' +
      '<button type="button" class="ship-yard-btn refit" data-ship-upgrade="' + ship.id + '"' +
        (refitReason ? " disabled" : "") + ' title="' + (refitReason || pendingText) + '">' +
        '<span>UPGRADE</span><small>' + refitMeta + '</small>' +
      '</button>' +
    '</div>'
  );
}

function fleetSummaryHTML(fleet, sector, row, col) {
  const stats = getFleetStats(fleet);
  const iconKey = getFleetIconKey(fleet);
  const patrolCount = fleet.filter(function (ship) {
    const type = SHIP_TYPES[ship.type];
    return !!type && !!type.military && ship.patrol;
  }).length;
  const composition = SHIP_ORDER.map(function (typeId) {
    const count = fleet.filter(function (ship) { return ship.type === typeId; }).length;
    if (!count) return "";
    const type = SHIP_TYPES[typeId];
    return count + " " + type.name + (count === 1 ? "" : "s");
  }).filter(Boolean).join(" · ");
  const compositionText = composition
    ? composition + (patrolCount ? " · " + patrolCount + " on patrol" : "")
    : "NO HULLS IN THIS HEX";
  return (
    '<div class="fleet-summary-card">' +
      '<div class="fleet-emblem fleet-emblem-' + iconKey + '" aria-hidden="true">' + getFleetIconEmoji(fleet) + '</div>' +
      '<div class="fleet-summary-main">' +
        '<span class="kicker">LOCAL FLEET</span>' +
        '<h2>' + fleet.length + (fleet.length === 1 ? " SHIP" : " SHIPS") + '</h2>' +
        '<span class="fleet-composition">' + compositionText + '</span>' +
      '</div>' +
      '<div class="fleet-stat-stack">' +
        '<span class="fleet-stat">⚔ <b>' + stats.attack + '</b> ATK</span>' +
        '<span class="fleet-stat hull">🛡 <b>' + stats.hull + '</b>/' + stats.hullMax + '</span>' +
        '<span class="fleet-stat power">✦ <b>' + stats.power + '</b> PWR</span>' +
      '</div>' +
      patrolCoverageInfoHTML(sector, row, col) +
    '</div>'
  );
}

/* The gate-jump map and the fleet tab read the same context so the dock
   button, the banner and every highlighted destination agree. Gates are a
   sector-wide service: a fleet can open the jump map from any hex once one
   operational gate exists anywhere in its sector. */
function fleetGateJumpContext(sectorOrId, row, col, shipIds) {
  const sector = typeof sectorOrId === "string" ? getSector(sectorOrId) : sectorOrId;
  const gates = sector ? getOperationalGates(sector.id) : [];
  const gateReady = gates.length > 0;
  const jumpCost = CONFIG.galaxy.jumpEnergyCost || 0;
  const localJumpEnergy = sector ? getSectorStock(sector.id, "energy") : 0;
  const canAffordJump = localJumpEnergy >= jumpCost;
  const gateOps = sector ? getSectorGateOps(sector.id) : { gates: 0, perGate: 1, cap: 0, used: 0, left: 0 };
  const canJumpOps = gateOps.left > 0;
  const fleet = sector ? getFleetAt(row, col, sector.id) : [];
  const selection = Array.isArray(shipIds) ? shipIds : state.ui.shipSelection;
  const selectedShips = fleet.filter(function (ship) {
    return selection.indexOf(ship.id) !== -1;
  });
  const selectedCount = selectedShips.length;
  let disabledReason = "";
  if (!selectedCount) disabledReason = "Select at least one ship first.";
  else if (!canJumpOps) disabledReason = "No jump ops left this turn.";
  else if (!canAffordJump) {
    disabledReason = "Need " + jumpCost + " energy in " + (sector ? sector.name : "this sector") + " (" + formatAmount(localJumpEnergy) + " held).";
  }
  const gateCoords = gates.map(function (gate) {
    const gatePos = parseHexKey(gate.key);
    return (gatePos.row + 1) + ":" + (gatePos.col + 1);
  });
  const gateLabel = gateCoords.length
    ? gateCoords[0] + (gateCoords.length > 1 ? " +" + (gateCoords.length - 1) : "")
    : "NONE";
  const neighbors = gateReady && sector ? getAdjacentSectors(sector) : [];
  /* Everything the galaxy map needs to mark a jump lane. A destination only
     publishes what its node already publishes: chart counts and visible rival
     power obey the same fog gates as the rest of the map. */
  const jumpTargets = neighbors.map(function (target) {
    const known = sectorHasCharts(target);
    const charted = known ? getSectorChartedCount(target.id) : 0;
    const targetColonies = known ? getSectorColonyCount(target.id) : 0;
    const rivalPower = isSectorPowerVisible(target) ? getSectorRivalPower(target.id) : 0;
    const landingKey = getLandingHexFor(target, sector.id);
    const landingPos = parseHexKey(landingKey);
    const landingCoord = (landingPos.row + 1) + ":" + (landingPos.col + 1);
    return {
      sectorId: target.id,
      sector: target,
      name: getSectorLabel(target),
      known: known,
      charted: charted,
      colonies: targetColonies,
      rivalPower: rivalPower,
      landingKey: landingKey,
      landingCoord: landingCoord,
      meta: getSectorRingLabel(target) + " · LANDS " + landingCoord + " · " +
        (known ? charted + "/" + getTotalHexes() + " CHARTED" : "UNCHARTED") +
        (targetColonies ? " · " + targetColonies + " COL" : "") +
        (rivalPower ? " · ⚔ " + rivalPower : "")
    };
  });
  return {
    sector: sector,
    gates: gates,
    gateReady: gateReady,
    gateLabel: gateLabel,
    jumpCost: jumpCost,
    localJumpEnergy: localJumpEnergy,
    canAffordJump: canAffordJump,
    gateOps: gateOps,
    canJumpOps: canJumpOps,
    fleet: fleet,
    selectedIds: selectedShips.map(function (ship) { return ship.id; }),
    selectedCount: selectedCount,
    disabledReason: disabledReason,
    neighbors: neighbors,
    jumpTargets: jumpTargets
  };
}

/* The live map context. The gate-jump snapshot is validated against the
   current galaxy on every repaint, so a stale mode simply stops offering
   destinations instead of jumping with a bad origin. */
function getGateJumpPreview() {
  if (!state || !state.ui || !state.ui.gateJump) return null;
  const jump = state.ui.gateJump;
  const sector = getSector(jump.sectorId);
  if (!sector || !jump.hexKey) return null;
  const pos = parseHexKey(jump.hexKey);
  if (!isFinite(pos.row) || !isFinite(pos.col)) return null;
  const info = fleetGateJumpContext(sector, pos.row, pos.col, jump.shipIds);
  let blockedReason = "";
  if (!info.gateReady) blockedReason = gateLockMessage(sector);
  else if (!info.fleet.length) blockedReason = "No ships are stationed in this hex.";
  else blockedReason = info.disabledReason;
  info.sectorId = sector.id;
  info.originKey = jump.hexKey;
  info.originCoord = (pos.row + 1) + ":" + (pos.col + 1);
  info.blockedReason = blockedReason;
  info.canChoose = !blockedReason && info.jumpTargets.length > 0;
  info.targetsById = {};
  info.jumpTargets.forEach(function (target) {
    info.targetsById[target.sectorId] = target;
  });
  return info;
}

/* The four actions share one grid and one height. SELECT ALL lives in the
   roster header so every button in the dock is a true fleet action. */
function fleetActionDockHTML(row, col) {
  const sector = getCurrentSector();
  const fleet = getFleetAt(row, col);
  const selectedIds = state.ui.shipSelection.filter(function (id) {
    return fleet.some(function (ship) { return ship.id === id; });
  });
  const selectedCorvettes = fleet.filter(function (ship) {
    return selectedIds.indexOf(ship.id) !== -1 && SHIP_TYPES[ship.type] && SHIP_TYPES[ship.type].military;
  });
  const canSetPatrol = selectedCorvettes.some(function (ship) { return !ship.patrol; });
  const canStandDown = selectedCorvettes.some(function (ship) { return !!ship.patrol; });
  const canMove = selectedIds.length > 0;
  const canOpenJump = fleet.length > 0 && !!sector;
  const moveTitle = canMove
    ? "Choose a destination on the sector map"
    : "Select at least one ship first.";
  const patrolTitle = canSetPatrol
    ? "Set the selected warships on patrol"
    : "Select a warship that is not already patrolling.";
  const standDownTitle = canStandDown
    ? "Stand the selected patrol down"
    : "Select a warship that is patrolling.";
  return (
    '<div class="fleet-dock-grid">' +
      '<button type="button" class="fleet-action-btn primary move" data-fleet-move' +
        (canMove ? "" : " disabled") + ' title="' + moveTitle + '">MOVE</button>' +
      '<button type="button" class="fleet-action-btn gate" data-fleet-jump-menu' +
        (canOpenJump ? "" : " disabled") + ' title="Open the galaxy map and choose a jump lane">GATE JUMP</button>' +
      '<button type="button" class="fleet-action-btn patrol" data-fleet-patrol' +
        (canSetPatrol ? "" : " disabled") + ' title="' + patrolTitle + '">PATROL</button>' +
      '<button type="button" class="fleet-action-btn stand-down" data-fleet-stand-down' +
        (canStandDown ? "" : " disabled") + ' title="' + standDownTitle + '">STAND DOWN</button>' +
    '</div>'
  );
}

function fleetTabHTML(row, col) {
  const sector = getCurrentSector();
  const fleet = getFleetAt(row, col);
  const anomaly = getAnomalyAt(row, col);
  const anomalySection = anomaly && isAnomalyVisible(anomaly) ? anomalySectionHTML(anomaly) : "";
  /* The fleet tab of a defended hex has no local readout when its patrol is
     firing into a neighbouring hostile hex; use the engagement lookup so the
     forecast callout appears on both sides of a ranged fight. */
  const battle = sector ? getBattleInvolvingHex(sector.id, row, col) : null;
  const battleSection = battle ? battleCalloutHTML(battle, { row: row, col: col }) : "";
  const summary = fleetSummaryHTML(fleet, sector, row, col);
  if (!fleet.length) {
    return summary + battleSection + anomalySection +
      '<div class="fleet-empty">No ships are stationed in this hex.</div>';
  }

  const selectedIds = state.ui.shipSelection.filter(function (id) {
    return fleet.some(function (ship) { return ship.id === id; });
  });
  const selectedCount = selectedIds.length;
  const allSelected = selectedCount === fleet.length;
  const yardOpen = !!sector && getSectorSpaceports(sector.id).length > 0;
  const rows = fleet.map(function (ship) {
    const type = SHIP_TYPES[ship.type];
    if (!type) return "";
    const selected = selectedIds.indexOf(ship.id) !== -1;
    const hull = getShipHull(ship);
    const hullMax = getShipHullMax(ship);
    const damaged = hull < hullMax;
    const radius = shipPatrolRadius(ship);
    let roleChip = '<span class="ship-stat">⚔ <b>' + type.attack + '</b> ATK</span>';
    if (ship.type === "builder") {
      roleChip = '<span class="ship-stat builder-stat">🏗️ BUILD</span>';
    } else if (ship.type === "science") {
      roleChip = '<span class="ship-stat survey-stat">🔭 SURVEY</span>';
    }
    const hasOrder = !!(ship.path && ship.path.length && ship.pathSectorId === (sector ? sector.id : null));
    let orderChip = "";
    if (hasOrder) {
      const destination = parseHexKey(ship.path[ship.path.length - 1]);
      const remainingStops = getRemainingPathStops(ship).length;
      orderChip = '<span class="ship-order-chip">→ ' + (destination.row + 1) + ":" + (destination.col + 1) +
        " · " + ship.path.length + (ship.path.length === 1 ? " HEX" : " HEXES") +
        (remainingStops ? " · " + remainingStops + (remainingStops === 1 ? " STOP" : " STOPS") : "") +
        " · ETA " + getPathEta(ship.path.length, ship.type) + "T</span>";
    }
    let patrolChip = "";
    if (ship.patrol) {
      const station = sector ? getShipPatrolStation(ship, sector.id) : null;
      const away = !!station && (station.row !== row || station.col !== col);
      if (!away) {
        patrolChip = '<span class="ship-order-chip patrol-chip">🛡 PATROL R' + radius + '</span>';
      } else {
        const status = sector ? getShipPatrolStatus(ship, sector.id, row, col) : "";
        const label = status === "engaging" ? "ENGAGED"
          : status === "intercepting" ? "INTERCEPT" : "RETURN";
        patrolChip = '<span class="ship-order-chip patrol-chip patrol-away-chip">🛡 ' + label +
          ' · HOME ' + (station.row + 1) + ":" + (station.col + 1) + '</span>';
      }
    }
    return (
      '<div class="ship-card' + (selected ? " selected" : "") + (ship.patrol ? " patrolling" : "") + '">' +
        '<button type="button" class="ship-row" data-ship-id="' + ship.id + '" aria-pressed="' + (selected ? "true" : "false") + '">' +
          '<span class="ship-row-icon ship-icon-' + ship.type + '" aria-hidden="true">' + type.emoji + "</span>" +
          '<span class="ship-row-main">' +
            '<span class="ship-row-name">' + ship.name + "</span>" +
            '<span class="ship-row-meta">' + type.name + " · " + type.role + "</span>" +
            '<span class="ship-row-stats">' +
              roleChip +
              '<span class="ship-stat' + (damaged ? " damaged" : "") + '">🛡 <b>' + hull + '</b>/' + hullMax + ' HULL</span>' +
              '<span class="ship-stat speed">➜ <b>' + getShipSpeed(ship) + '</b> SPD</span>' +
              '<span class="ship-stat power">✦ <b>' + getShipPower(ship) + '</b> PWR</span>' +
              (getShipInstalledTotalLevels(ship)
                ? '<span class="ship-stat refit">⬆ <b>' + getShipInstalledTotalLevels(ship) + '</b>/' +
                  getShipUpgradeTotalLevels(ship.type) + ' REFITS</span>'
                : "") +
            "</span>" +
            orderChip +
            patrolChip +
          "</span>" +
          '<span class="ship-check" aria-hidden="true">✓</span>' +
        "</button>" +
        (yardOpen ? shipYardActionsHTML(ship, sector.id) : "") +
      "</div>"
    );
  }).join("");

  return (
    summary +
    battleSection +
    anomalySection +
    '<div class="fleet-section">' +
      '<div class="fleet-section-head fleet-roster-head">' +
        '<h3>SHIP ROSTER</h3>' +
        '<div class="fleet-roster-side">' +
          '<span class="fleet-selected-count">' +
            (selectedCount ? selectedCount + " OF " + fleet.length + " SELECTED" : "TAP SHIPS TO SELECT") +
          '</span>' +
          '<button type="button" class="fleet-select-all" data-fleet-select-all>' +
            (allSelected ? "CLEAR" : "SELECT ALL") + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="ship-list">' + rows + '</div>' +
    '</div>'
  );
}

function hideFleetActionDock() {
  if (!els.fleetActionDock) return;
  els.fleetActionDock.innerHTML = "";
  els.fleetActionDock.classList.add("hidden");
  els.fleetActionDock.setAttribute("aria-hidden", "true");
}

function renderPlanet() {
  const selectedKey = state.ui.selectedHex;
  if (!selectedKey) {
    hideFleetActionDock();
    return;
  }
  const pos = parseHexKey(selectedKey);
  if (!isInsideSector(pos.row, pos.col)) {
    hideFleetActionDock();
    return;
  }
  const charted = isHexExplored(pos.row, pos.col);
  const system = charted ? getSystemAtHex(pos.row, pos.col) : null;
  const anomaly = charted ? getAnomalyAt(pos.row, pos.col) : null;
  const visibleAnomaly = anomaly && isAnomalyVisible(anomaly) ? anomaly : null;
  const fleet = getFleetAt(pos.row, pos.col);
  const tab = state.ui.selectedTab === "fleet" ? "fleet" : "world";
  state.ui.selectedTab = tab;
  state.ui.selectedSystem = system ? system.id : null;
  state.ui.shipSelection = state.ui.shipSelection.filter(function (id) {
    return fleet.some(function (ship) { return ship.id === id; });
  });

  const sector = getCurrentSector();
  const sectorTag = sector ? " · " + getSectorLabel(sector).toUpperCase() : "";
  const hexLabel = "HEX " + (pos.row + 1) + ":" + (pos.col + 1);
  let headerName = "Uncharted Hex";
  let kicker = "UNEXPLORED " + hexLabel + sectorTag;
  if (charted && system) {
    headerName = system.name;
    if (system.owner) {
      const empire = getEmpire(system.owner);
      kicker = "RIVAL SYSTEM" + (empire ? " · " + empire.name.toUpperCase() : "") + " · " + hexLabel + sectorTag;
    } else {
      kicker = system.colonized
        ? (system.home ? "CAPITAL COLONY DOSSIER" : "COLONY DOSSIER") + " · " + hexLabel + sectorTag
        : "CHARTED SYSTEM · " + hexLabel + sectorTag;
    }
  } else if (charted) {
    headerName = visibleAnomaly ? getAnomalyName(visibleAnomaly) : "Empty Hex";
    kicker = visibleAnomaly
      ? "SURVEY SITE · " + hexLabel + sectorTag
      : "CHARTED HEX · " + hexLabel + sectorTag;
  }
  if (tab === "fleet") kicker = "FLEET OPERATIONS · " + hexLabel + sectorTag;

  els.planetHeaderName.textContent = headerName;
  els.planetKicker.textContent = kicker;
  els.planetDetails.classList.toggle("hidden", !(tab === "world" && system && system.colonized));
  els.fleetTabCount.textContent = String(fleet.length);
  els.sectorTabs.querySelectorAll("[data-sector-tab]").forEach(function (button) {
    const active = button.getAttribute("data-sector-tab") === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });

  els.planetContent.innerHTML = tab === "fleet"
    ? fleetTabHTML(pos.row, pos.col)
    : worldTabHTML(system, charted, pos.row, pos.col);

  if (tab === "fleet") {
    els.fleetActionDock.innerHTML = fleetActionDockHTML(pos.row, pos.col);
    els.fleetActionDock.classList.remove("hidden");
    els.fleetActionDock.setAttribute("aria-hidden", "false");
  } else {
    hideFleetActionDock();
  }
}