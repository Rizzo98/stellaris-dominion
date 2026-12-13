/* ============================================================
   BOTTOM SHEET — open/close state, drag-to-dismiss, the population menu,
   the production slot list and the building detail sheet
   ============================================================ */

let sheetDrag = null;

function showSheet(options) {
  hideToast();
  state.ui.sheet = {
    kind: options.kind,
    systemId: options.systemId || null,
    /* The rival dossier is keyed by empire, so a diplomacy action can repaint
       the sheet in place without reopening it. */
    empireId: options.empireId || null,
    slotIndex: typeof options.slotIndex === "number" ? options.slotIndex : null,
    resource: options.resource || null,
    /* The quick-move picker remembers which hex it was opened for, so a row
       can hand its ship to the map without reading the current selection. */
    hexKey: options.hexKey || null,
    sectorId: options.sectorId || null,
    /* Which subtab a multi-section sheet (the population menu) is showing. */
    subtab: options.subtab || null,
    /* The population menu's training panel opens from the WORKERS card and
       stays open across stepper repaints. */
    trainingOpen: !!options.trainingOpen
  };
  els.sheet.dataset.kind = options.kind || "default";
  els.sheetKicker.textContent = options.kicker || "DETAILS";
  els.sheetTitle.textContent = options.title || "Details";
  els.sheetBody.innerHTML = options.body || "";
  els.sheetBody.scrollTop = 0;
  els.sheet.style.transform = "";
  els.sheet.style.opacity = "1";
  els.sheet.classList.remove("dragging");
  els.sheetLayer.classList.remove("hidden");
  els.sheetLayer.setAttribute("aria-hidden", "false");
}

function closeSheet() {
  if (!state.ui.sheet) {
    els.sheetLayer.classList.add("hidden");
    els.sheetLayer.setAttribute("aria-hidden", "true");
    return;
  }
  state.ui.sheet = null;
  dragSheetCleanup();
  els.sheetLayer.classList.add("hidden");
  els.sheetLayer.setAttribute("aria-hidden", "true");
  els.sheetBody.innerHTML = "";
  delete els.sheet.dataset.kind;
  els.sheet.style.transform = "";
  els.sheet.style.opacity = "1";
  els.sheet.classList.remove("dragging");
}

function openResourceSheet(type) {
  if (state.phase !== "actions") return;
  if (type === "stability") {
    showSheet({
      kind: "resource",
      resource: "stability",
      kicker: "STABILITY TELEMETRY",
      title: "Stability",
      body: stabilitySheetHTML()
    });
    return;
  }
  if (RESOURCE_KEYS.indexOf(type) === -1) return;
  const meta = RESOURCE_META[type];
  showSheet({
    kind: "resource",
    resource: type,
    kicker: "RESOURCE FLOW",
    title: meta.name,
    body: resourceSheetHTML(type)
  });
}

function openBuildSheet(systemId, slotIndex) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return;
  if (!isSlotBuildable(system, slotIndex)) return;
  showSheet({
    kind: "build",
    systemId: system.id,
    slotIndex: slotIndex,
    kicker: system.name.toUpperCase() + " · SLOT " + (slotIndex + 1),
    title: "Construct",
    body: buildSheetHTML(system, slotIndex)
  });
}

/* Long press on a sector hex with several ships: pick which one moves. The
   sheet is a launcher, not a selection screen — a row starts the normal route
   order and closes the sheet, and the map then takes the final destination or
   the ordered stops. */
function openQuickMoveSheet(ships, hexKeyValue, sectorId) {
  if (state.phase !== "actions") return;
  if (!ships || !ships.length || !hexKeyValue) return;
  const pos = parseHexKey(hexKeyValue);
  const sectorLabel = getSectorLabel(sectorId || state.ui.activeSector);
  showSheet({
    kind: "quick-move",
    hexKey: hexKeyValue,
    sectorId: sectorId || state.ui.activeSector,
    kicker: sectorLabel.toUpperCase() + " · HEX " + (pos.row + 1) + ":" + (pos.col + 1),
    title: "Move ship",
    body: quickMoveSheetHTML(ships)
  });
}

/* The small i on LOCAL FLEET opens this read-only breakdown. */
function openPatrolCoverageSheet(sectorId, row, col) {
  if (state.phase !== "actions") return;
  const sector = getSector(sectorId);
  if (!sector || typeof row !== "number" || typeof col !== "number") return;
  showSheet({
    kind: "patrol-coverage",
    sectorId: sector.id,
    kicker: "LOCAL FLEET · HEX " + (row + 1) + ":" + (col + 1),
    title: "Patrol coverage",
    body: patrolCoverageSheetHTML(sector.id, row, col)
  });
}

function openEventDeckSheet() {
  if (state.phase === "start" || state.phase === "ended") return;
  showSheet({
    kind: "deck",
    kicker: "EVENT DECK · PACED",
    title: "Encounter buckets",
    body: eventDeckSheetHTML()
  });
}

/* The research queue is its own menu: the active project's progress, the
   ordered waiting list and a one-tap add list. The banner button and every
   queued card action repaint it in place through refreshOpenSheet(). */
function openResearchQueueSheet() {
  if (state.phase !== "actions") return;
  showSheet({
    kind: "research-queue",
    kicker: "RESEARCH DIRECTORATE · TURN " + state.turn,
    title: "Research queue",
    body: researchQueueSheetHTML()
  });
}

/* The run archive: browser quick-save plus portable JSON save files. The
   same sheet is the only load entry once a run is already open. */
function openSaveSheet() {
  if (state.phase !== "actions") {
    toast("Saving is available between actions.");
    return;
  }
  showSheet({
    kind: "save",
    kicker: "RUN ARCHIVE · TURN " + state.turn,
    title: "Save & load",
    body: saveSheetHTML()
  });
}

function openRivalSheet(empireId) {
  if (state.phase === "start" || state.phase === "ended") return;
  const empire = getEmpire(empireId);
  if (!empire) return;
  state.ui.diploConfirm = null;
  showSheet({
    kind: "rival",
    empireId: empire.id,
    kicker: "RIVAL POWER · RING " + empire.ring,
    title: empire.name,
    body: rivalSheetHTML(empire)
  });
}

function openPlanetDetails(systemId) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return;
  showSheet({
    kind: "details",
    systemId: system.id,
    kicker: "COLONY TELEMETRY",
    title: system.name + " details",
    body: planetDetailsHTML(system)
  });
}

/* The population menu. Opened by the population card on a colony; it carries
   the population, population-box and workforce subtabs. The active subtab is
   part of the sheet state so a stepper or crew action can repaint in place. */
function openPopulationSheet(systemId, subtab) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return;
  const active = subtab === "housing" || subtab === "workforce" || subtab === "edict"
    ? subtab
    : "population";
  showSheet({
    kind: "population",
    systemId: system.id,
    subtab: active,
    kicker: "COLONY POPULATION · " + system.name.toUpperCase(),
    title: "Population",
    body: populationSheetHTML(system, active)
  });
}

/* The production box opens the full slot list. A completed slot then opens the
   building sheet, where crews, specialists and auto substitution live. */
function openProductionBuildingsSheet(systemId) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return;
  showSheet({
    kind: "buildings",
    systemId: system.id,
    kicker: "COLONY INDUSTRY · " + system.name.toUpperCase(),
    title: "Production buildings",
    body: productionBuildingsSheetHTML(system)
  });
}

function openProductionBuildingSheet(systemId, slotIndex) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return;
  const slot = (system.slots || [])[slotIndex];
  if (!slot || slot.underConstruction) return;
  const def = BUILDINGS[slot.type];
  if (!def) return;
  showSheet({
    kind: "building",
    systemId: system.id,
    slotIndex: slotIndex,
    kicker: "PRODUCTION BUILDING · SLOT " + (slotIndex + 1),
    title: def.name,
    body: buildingDetailSheetHTML(system, slotIndex)
  });
}

/* A Mine's deposit picker. It is a second sheet, so the building sheet is one
   BACK press away after the choice. Opening it on a level-1 Mine is refused:
   the deposit gate lives in core/colony.js and the sheet only reports it. */
function openMineMineralSheet(systemId, slotIndex) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return;
  const slot = (system.slots || [])[slotIndex];
  if (!slot || slot.type !== "mine" || slot.underConstruction) return;
  if (getBuildingLevel(slot) < getMineMineralMinLevel()) return;
  showSheet({
    kind: "mine-mineral",
    systemId: system.id,
    slotIndex: slotIndex,
    kicker: system.name.toUpperCase() + " · SLOT " + (slotIndex + 1),
    title: "Deposit",
    body: mineMineralSheetHTML(system, slotIndex)
  });
}

/* A Furnace's recipe picker, the same second-sheet pattern. */
function openFurnaceRecipeSheet(systemId, slotIndex) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return;
  const slot = (system.slots || [])[slotIndex];
  if (!slot || slot.type !== "furnace" || slot.underConstruction) return;
  showSheet({
    kind: "furnace-recipe",
    systemId: system.id,
    slotIndex: slotIndex,
    kicker: system.name.toUpperCase() + " · SLOT " + (slotIndex + 1),
    title: "Recipe",
    body: furnaceRecipeSheetHTML(system, slotIndex)
  });
}

/* An empty population block opens this picker. It is a second sheet, so the
   population menu is one BACK press away after the order. */
function openHousingBuildSheet(systemId, blockIndex) {
  if (state.phase !== "actions") return;
  const system = getSystem(systemId);
  if (!system || !system.colonized) return;
  if (!isPopulationBlockBuildable(system, blockIndex)) return;
  const region = getPopulationBlockRegion(system, blockIndex);
  const local = getPopulationBlockRegionSlot(system, blockIndex);
  showSheet({
    kind: "housing-build",
    systemId: system.id,
    slotIndex: blockIndex,
    kicker: system.name.toUpperCase() + " · REGION " + (region ? region.x + "," + region.y : "?") +
      " · BLOCK " + (local + 1),
    title: "Raise a building",
    body: housingBuildSheetHTML(system, blockIndex)
  });
}

/* Repaint whichever multi-section sheet is open after an action. The scroll
   position and the pressed stepper's focus are preserved; a stepper that
   reaches its bound hands focus to its partner. */
function refreshOpenSheet(options) {
  const sheet = state.ui.sheet;
  if (!sheet) return;
  const system = getSystem(sheet.systemId);
  if (sheet.systemId && (!system || !system.colonized)) {
    closeSheet();
    return;
  }
  let body = null;
  if (sheet.kind === "population") {
    body = populationSheetHTML(system, sheet.subtab);
  } else if (sheet.kind === "housing-build") {
    body = housingBuildSheetHTML(system, sheet.slotIndex);
  } else if (sheet.kind === "buildings") {
    body = productionBuildingsSheetHTML(system);
  } else if (sheet.kind === "building") {
    body = buildingDetailSheetHTML(system, sheet.slotIndex);
  } else if (sheet.kind === "mine-mineral") {
    body = mineMineralSheetHTML(system, sheet.slotIndex);
  } else if (sheet.kind === "furnace-recipe") {
    body = furnaceRecipeSheetHTML(system, sheet.slotIndex);
  } else if (sheet.kind === "research-queue") {
    body = researchQueueSheetHTML();
  } else if (sheet.kind === "rival") {
    const empire = getEmpire(sheet.empireId);
    if (!empire) {
      closeSheet();
      return;
    }
    body = rivalSheetHTML(empire);
  } else {
    return;
  }
  if (body == null) return;
  const focus = readSheetFocusKey(typeof document !== "undefined" ? document.activeElement : null);
  const scrollTop = els.sheetBody.scrollTop;
  els.sheetBody.innerHTML = body;
  els.sheetBody.scrollTop = options && options.resetScroll ? 0 : scrollTop;
  if (sheet.kind !== "population" || !focus || typeof els.sheetBody.querySelector !== "function") return;
  let next = els.sheetBody.querySelector("[" + focus.attribute + '="' + focus.value + '"]');
  /* A stepper at its bound hands focus to its partner, exactly as before. */
  if (!next || next.disabled) {
    next = els.sheetBody.querySelector("[" + focus.attribute + '="' + focus.fallback + '"]');
  }
  if (next && !next.disabled && typeof next.focus === "function") {
    try {
      next.focus({ preventScroll: true });
    } catch (error) {
      next.focus();
    }
  }
}

/* Which control the sheet should refocus after a repaint. The maintenance
   stepper and the training steppers share the pattern; the WORKERS toggle is
   refocused too so a keyboard activation can close the panel again. */
function readSheetFocusKey(element) {
  if (!element || typeof element.getAttribute !== "function") return null;
  const upkeep = element.getAttribute("data-pop-upkeep");
  if (upkeep) {
    return { attribute: "data-pop-upkeep", value: upkeep, fallback: upkeep.split(":")[0] + ":-1" };
  }
  const training = element.getAttribute("data-training-assign");
  if (training) {
    return { attribute: "data-training-assign", value: training, fallback: training.split(":")[0] + ":-1" };
  }
  const toggle = element.getAttribute("data-training-toggle");
  if (toggle) return { attribute: "data-training-toggle", value: toggle, fallback: toggle };
  return null;
}

function refreshPopulationSheet() {
  refreshOpenSheet();
}

function dragSheetCleanup() {
  sheetDrag = null;
  if (els.sheet) {
    els.sheet.classList.remove("dragging");
  }
}

function beginSheetDrag(event) {
  if (!state.ui.sheet) return;
  if (event.target.closest && event.target.closest("#sheet-close")) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  sheetDrag = {
    pointerId: event.pointerId,
    startY: event.clientY,
    dy: 0
  };
  els.sheet.classList.add("dragging");
  try {
    event.currentTarget.setPointerCapture(event.pointerId);
  } catch (err) {
    // Pointer capture is a convenience, not a requirement.
  }
}

function moveSheetDrag(event) {
  if (!sheetDrag || event.pointerId !== sheetDrag.pointerId) return;
  const dy = Math.max(0, event.clientY - sheetDrag.startY);
  sheetDrag.dy = dy;
  els.sheet.style.transform = "translateY(" + dy + "px)";
  els.sheet.style.opacity = String(clamp(1 - dy / 520, 0.45, 1));
}

function endSheetDrag(event) {
  if (!sheetDrag || event.pointerId !== sheetDrag.pointerId) return;
  const dy = sheetDrag.dy;
  sheetDrag = null;
  els.sheet.classList.remove("dragging");
  if (dy > 78) {
    closeSheet();
  } else {
    els.sheet.style.transform = "";
    els.sheet.style.opacity = "1";
  }
}