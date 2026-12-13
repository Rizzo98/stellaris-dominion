/* ============================================================
   TURN — construction, movement, rival AI, combat, growth, animation,
   win/lose and new run
   endTurn() is the whole turn pipeline; startGame()/resetGame() own the
   run lifecycle.
   ============================================================ */

let resourceAnimationToken = 0;

/* Every colony slot, population block, orbital structure and building refit is
   a timed job. An order placed on turn T with N turns of build time carries
   readyTurn = T + N; this pass runs before the turn number advances, so it
   completes everything that will be due when the new turn begins. One-turn
   orders are therefore online next turn, a three-turn Mine in three
   end-turns, and a legacy job without a readyTurn completes at the next
   end-turn exactly as construction did before. A refit never takes the
   building offline: only its stored level changes here. */
function completeConstruction() {
  state.systems.forEach(function (system) {
    if (!system.colonized) return;
    (system.slots || []).forEach(function (slot) {
      if (!slot) return;
      if (slot.underConstruction && isConstructionDue(slot)) {
        slot.underConstruction = false;
        delete slot.startedTurn;
        delete slot.readyTurn;
        system.completedNow = true;
      }
      if (slot.refit && isConstructionDue(slot)) {
        slot.level = clamp(slot.refit.toLevel, 1, getBuildingMaxLevel(slot.type));
        delete slot.refit;
        system.completedNow = true;
      }
    });
    (system.populationBlocks || []).forEach(function (block) {
      if (block && block.underConstruction && isConstructionDue(block)) {
        block.underConstruction = false;
        delete block.startedTurn;
        delete block.readyTurn;
        block.bag = createPopulationBag();
        system.completedNow = true;
      }
    });
  });
  state.galaxy.sectors.forEach(function (sector) {
    Object.keys(sector.structures || {}).forEach(function (key) {
      const structure = sector.structures[key];
      if (structure && structure.underConstruction && isConstructionDue(structure)) {
        structure.underConstruction = false;
        delete structure.readyTurn;
        if (structure.type === "stronghold" && structure.hull == null) {
          structure.hull = STRUCTURE_TYPES.stronghold.hull;
        }
      }
    });
  });
}

/* Population growth is resolved after maintenance. applyColonyGrowth() reads
   the report banked by resolvePopulationMaintenance(); if no report exists
   (a hand-built fixture or a direct harness call) it projects one. Each
   completed population building rolls its housing share of the expected
   growth against its own sampling bag; a success adds one person of that
   building's specialization. Growth is never negative and has no hard housing
   cap: a crowded colony is simply less happy, so its expected growth falls. */
function growPopulations() {
  state.systems.forEach(function (system) {
    if (!system.colonized) return;
    applyColonyGrowth(system);
  });
}

/* Training runs after growth, so a worker who arrives on this end-turn can
   start training immediately. Every assigned training point advances its pool;
   a pool that reaches the promotion cost swaps one generic worker for one
   specialist without changing the head count. The summary is kept on the run
   for the population menu's last-turn line. */
function trainPopulations() {
  const colonies = [];
  state.systems.forEach(function (system) {
    if (!system.colonized) return;
    const report = applyColonyTraining(system);
    if (!report || !report.promotions.length) return;
    colonies.push({
      systemId: system.id,
      name: system.name,
      promotions: report.promotions
    });
  });
  state.lastTraining = { turn: state.turn, colonies: colonies };
  return state.lastTraining;
}

/* Infrastructure upkeep is paid by the sector that owns the colony, building,
   orbital structure or research project. Population maintenance is paid
   first, by resolvePopulationMaintenance(), so the sector's remaining stock is
   what this bill can draw from. Nothing is allowed to push a ledger below
   zero; a shortfall is reported and costs stability once that turn. */
function paySectorUpkeep() {
  const paid = {};
  let deficit = false;
  state.galaxy.sectors.forEach(function (sector) {
    const sectorEcon = getSectorEconomy(sector.id);
    const dueEnergy = Math.max(0, sectorEcon.infrastructureUpkeep || 0);
    const dueMinerals = 0;
    const stockEnergy = Math.max(0, getSectorStock(sector.id, "energy"));
    const stockMinerals = Math.max(0, getSectorStock(sector.id, "minerals"));
    const energyPaid = Math.min(dueEnergy, stockEnergy);
    const mineralsPaid = Math.min(dueMinerals, stockMinerals);
    if (energyPaid > 0) addSectorStock(sector.id, "energy", -energyPaid);
    if (mineralsPaid > 0) addSectorStock(sector.id, "minerals", -mineralsPaid);
    paid[sector.id] = {
      energy: dueEnergy,
      minerals: dueMinerals,
      energyPaid: energyPaid,
      mineralsPaid: mineralsPaid,
      shortfallEnergy: Math.max(0, dueEnergy - energyPaid),
      shortfallMinerals: Math.max(0, dueMinerals - mineralsPaid)
    };
    if (energyPaid + 1e-9 < dueEnergy || mineralsPaid + 1e-9 < dueMinerals) {
      deficit = true;
    }
  });
  return { paid: paid, deficit: deficit };
}

/* Queued ships launch when the new turn starts. One turn means the next
   turn, so a ship ordered on turn 1 joins the fleet on turn 2. */
function completeShipConstruction() {
  state.galaxy.sectors.forEach(function (sector) {
    Object.keys(sector.structures || {}).forEach(function (key) {
      const structure = sector.structures[key];
      if (!structure || structure.type !== "spaceport" || !structure.queue || !structure.queue.length) return;
      const remaining = [];
      structure.queue.forEach(function (order) {
        if (!order || !order.ship) return;
        if (order.readyTurn > state.turn) {
          remaining.push(order);
          return;
        }
        sector.fleets[key] = (sector.fleets[key] || []).concat(order.ship);
      });
      if (remaining.length) {
        structure.queue = remaining;
      } else {
        delete structure.queue;
      }
    });
  });
}

/* Every ship follows its queued route at its own speed. Ships with different
   speeds separate naturally: a science ship can pull ahead of a corvette. */
function advanceShipOrders() {
  const arrivals = [];
  state.galaxy.sectors.forEach(function (sector) {
    Object.keys(sector.fleets || {}).forEach(function (fromKey) {
      const fleet = sector.fleets[fromKey];
      if (!fleet || !fleet.length) return;
      const staying = [];
      let movedFromHere = false;

      fleet.forEach(function (ship) {
        if (!ship.path || ship.pathSectorId !== sector.id || !ship.path.length) {
          staying.push(ship);
          return;
        }
        movedFromHere = true;
        const origin = parseHexKey(fromKey);
        let row = origin.row;
        let col = origin.col;
        /* A refitted hull uses its own speed, not the bare hull's. */
        const steps = Math.min(getShipSpeed(ship), ship.path.length);
        for (let i = 0; i < steps; i += 1) {
          const next = parseHexKey(ship.path[i]);
          row = next.row;
          col = next.col;
          markHexExplored(row, col, sector.id);
        }
        ship.path = ship.path.slice(steps);
        if (!ship.path.length) {
          delete ship.path;
          delete ship.pathSectorId;
          delete ship.pathStops;
        }
        arrivals.push({ sectorId: sector.id, key: hexKey(row, col), ship: ship });
      });

      if (movedFromHere) {
        if (staying.length) {
          sector.fleets[fromKey] = staying;
        } else {
          delete sector.fleets[fromKey];
        }
      }
    });
  });

  arrivals.forEach(function (arrival) {
    const sector = getSector(arrival.sectorId);
    if (!sector) return;
    sector.fleets[arrival.key] = (sector.fleets[arrival.key] || []).concat(arrival.ship);
  });
}

function animateResourceNumbers(from, to, runId, done) {
  resourceAnimationToken += 1;
  const token = resourceAnimationToken;
  const start = performance.now();
  const duration = CONFIG.turnTickMs;
  function frame(now) {
    if (token !== resourceAnimationToken || state.runId !== runId || state.phase === "ended") return;
    const t = clamp((now - start) / duration, 0, 1);
    const eased = 1 - Math.pow(1 - t, 3);
    const values = {};
    RESOURCE_KEYS.forEach(function (key) {
      values[key] = Math.round(from[key] + (to[key] - from[key]) * eased);
    });
    setResourceTexts(values);
    if (t < 1) {
      requestAnimationFrame(frame);
    } else {
      setResourceTexts(to);
      if (done) done();
    }
  }
  requestAnimationFrame(frame);
}

/* The end-turn confirmation for a governor order. A region should read like
   the manual unlock it replaces; a building names its price and ETA. Multiple
   colonies in one turn collapse into one short summary so the toast does not
   flicker through several messages. */
function announceColonyEdicts() {
  const report = state && Array.isArray(state.pendingEdictReport) ? state.pendingEdictReport : null;
  if (!report || !report.length) return null;
  state.pendingEdictReport = null;
  if (report.length === 1) {
    const order = report[0];
    let message;
    if (order.kind === "region") {
      const typeDef = getPopulationRegionTypeDef(order.terrain);
      message = "Region " + order.region.x + "," + order.region.y + " opened · " +
        (typeDef ? typeDef.label : "Plain") + " · " + order.cost + " ⛏ spent.";
    } else {
      message = order.label + " under construction · " + (order.effect ? order.effect + " · " : "") +
        order.cost + " ⛏ · online " + formatConstructionTurnsAway(order.turns) + ".";
    }
    toast(message);
    return message;
  }
  const buildings = report.filter(function (order) { return order.kind === "building"; }).length;
  const regions = report.filter(function (order) { return order.kind === "region"; }).length;
  const parts = [];
  if (buildings) parts.push(buildings + " building" + (buildings === 1 ? "" : "s") + " ordered");
  if (regions) parts.push(regions + " region" + (regions === 1 ? "" : "s") + " opened");
  const message = "Governor: " + parts.join(" · ") + ".";
  toast(message);
  return message;
}

function endTurn() {
  if (state.phase !== "actions" || state.currentEvent) return;
  hideToast();
  state.ui.move = null;
  state.ui.gateJump = null;
  state.ui.shipSelection = [];
  closeSheet();
  const runId = state.runId;
  const before = getDisplayResources();
  state.phase = "transition";
  renderNav();
  renderMap();

  // 1. Population maintenance is paid first, from the sector ledgers that
  //    exist at the moment the turn closes. Each colony's energy supply is
  //    resolved against the same stock allocation, so the preview the player
  //    saw is the bill that is paid. Housing is a building output and costs
  //    no minerals here.
  const maintenanceReport = resolvePopulationMaintenance();
  state.lastMaintenance = maintenanceReport;

  // 2. Infrastructure upkeep (colony overhead, buildings, orbitals and the
  //    research directorate) draws on what population maintenance left. A
  //    sector that cannot cover it is in deficit; the penalty is charged once
  //    per turn however many sectors are short.
  const upkeepReport = paySectorUpkeep();

  // 3. Stability follows the empire's mood: it keeps a share of its current
  //    value and takes the rest from the population-weighted happiness of
  //    every colony (see getStabilityProjection). An infrastructure shortfall
  //    is charged once on top, however many sectors are short.
  advanceStability(maintenanceReport, { deficit: upkeepReport.deficit });
  if (state.stability <= 0) {
    endGame("stability");
    return;
  }

  // 3b. Colony edicts place their one population order for this turn before
  //     construction completes, so a 1-turn Housing Block ordered now comes
  //     online next turn exactly like an order placed by hand. They spend the
  //     minerals left after population maintenance and infrastructure upkeep.
  state.lastEdicts = runColonyEdicts();

  // 4. Timed construction and refits complete when the turn about to begin
  //    reaches their readyTurn.
  completeConstruction();

  // 4b. A colony edict owns its training split. Assign it after construction
  //     (so a Training Center that just came online is already included) and
  //     before trainPopulations() spends the effort.
  syncColonyEdictTraining();

  // 5. New turn begins. Shipyards launch queued ships and every fleet
  //    advances along its route. Rival powers then take their turn and both
  //    sides resolve patrols, battles, raids and repairs before survey work.
  state.turn += 1;
  completeShipConstruction();
  advanceShipOrders();
  runRivalTurn();
  resolveMilitaryTurn();
  if (state.phase === "ended") return;
  /* A siege that takes the capital ends the run. Core combat only raises the
     flag; the turn pipeline owns the defeat screen. */
  if (state.capitalLost) {
    endGame("capital");
    return;
  }
  if (state.stability <= 0) {
    endGame("stability");
    return;
  }
  /* Survey studies tick after movement, so a science ship that arrives this
     turn is already in place. A study with no science ship in its hex pauses. */
  advanceAnomalyStudies();
  if (state.phase === "ended") return;

  // 6. Population growth rolls each population block's share of the report's
  //    expected people. Training centers then spend the assigned training
  //    effort and swap generic workers for specialists. Both happen before
  //    production, so the new mix staffs facilities for the new turn.
  growPopulations();
  trainPopulations();

  // 7. Produce resources. Energy and minerals are paid into each sector's
  //    own ledger; influence flows into the empire stockpile. Research is a
  //    flow: it is invested into the active project at once, and a turn with
  //    no active project loses its science instead of banking it.
  const sectorEconomies = {};
  state.galaxy.sectors.forEach(function (sector) {
    const sectorEcon = getSectorEconomy(sector.id);
    sectorEconomies[sector.id] = sectorEcon;
    applySectorIncome(sector.id, "energy", sectorEcon.income.energy);
    applySectorIncome(sector.id, "minerals", sectorEcon.income.minerals);
  });

  // 7b. Strategic minerals. Every working Mine pays its extraction into the
  //     sector ledger first, then every Furnace spends whole batches of the
  //     recipe from that same ledger. Mining therefore feeds crafting on the
  //     same turn, and a starved Furnace stalls instead of going negative.
  //     The sector reports the loop above already built are reused so the
  //     heaviest calculation in the pipeline runs once.
  state.lastMinerals = resolveSectorMineralProduction(sectorEconomies);

  const economy = getEconomy();
  applyResourceIncome("research", economy.income.research);
  if (state.phase === "ended") return;
  applyResourceIncome("influence", economy.income.influence);

  // 8. Standing trade agreements settle first, from the production that just
  //    landed. Their sector routes are specific, so an obligation draws only
  //    on the sectors the player chose and pays into the ones the player
  //    chose. A short route holds the whole shipment instead of half-paying it.
  resolveTradeAgreements();

  // 8b. Trading centers ship after production. Transfers never take more than
  //     the source holds; the recipient sees them on the next turn's bill.
  resolveTradeTransfers();

  // 9. Encounter cards are paced, but civil unrest is not: low stability can
  //    force an unrest card this turn. The roll reads the stability the player
  //    is about to see, and unrest preempts a due encounter card.
  const after = getDisplayResources();
  const unrest = rollUnrestEvent();
  state.currentEvent = unrest || (isEventDue(state.turn) ? drawEvent() : null);
  if (state.currentEvent) {
    state.phase = "event";
    renderAll();
    setResourceTexts(before);
    animateResourceNumbers(before, after, runId, function () {
      if (state.runId !== runId || state.phase !== "event" || !state.currentEvent) return;
      showEventLayer();
    });
  } else {
    state.phase = "transition";
    renderAll();
    setResourceTexts(before);
    animateResourceNumbers(before, after, runId, function () {
      if (state.runId !== runId || state.phase !== "transition") return;
      state.phase = "actions";
      renderAll();
      announceColonyEdicts();
    });
  }
}

function endGame(reason) {
  if (state.phase === "ended") return;
  hideToast();
  state.phase = "ended";
  state.endResult = reason;
  state.currentEvent = null;
  state.ui.eventResolving = false;
  swipeConfirming = false;
  eventDrag = null;
  if (eventResolveTimer) {
    clearTimeout(eventResolveTimer);
    eventResolveTimer = null;
  }
  resourceAnimationToken += 1;
  hideEventLayer();
  closeSheet();
  state.ui.selectedHex = null;
  state.ui.selectedSystem = null;
  state.ui.selectedTab = "world";
  state.ui.spaceportOpen = false;
  state.ui.shipSelection = [];
  state.ui.move = null;
  els.planetScreen.classList.add("hidden");
  renderAll();

  let win = false;
  let glyph = "💀";
  let kicker = "EMPIRE LOST";
  let title = "COLLAPSE";
  let copy = "Your worlds fell into chaos.";

  if (reason === "ascension") {
    win = true;
    glyph = "🌌";
    kicker = "ASCENSION ACHIEVED";
    title = "ASCENDED";
    copy = "The Ascension project is complete. Your empire steps beyond the veil and leaves its cradle behind.";
  } else if (reason === "stability") {
    glyph = "🔥";
    kicker = "REBELLION";
    title = "REBELLION";
    copy = "Stability hit zero. Your colonies have turned against you and the empire is gone.";
  } else if (reason === "capital") {
    glyph = "🏴";
    kicker = "CAPITAL LOST";
    title = "CONQUERED";
    copy = "A hostile fleet broke the siege of your capital before a patrol could answer. Without its seat, the empire is gone.";
  }

  const colonies = state.systems.filter(function (system) { return system.colonized; }).length;
  els.endScreen.classList.toggle("lose", !win);
  els.endGlyph.textContent = glyph;
  els.endKicker.textContent = kicker;
  els.endTitle.textContent = title;
  els.endCopy.textContent = copy;
  els.endTurns.textContent = state.turn;
  els.endColonies.textContent = colonies;
  els.endTechs.textContent = completedTechCount();
  els.endStability.textContent = formatStability(state.stability);
  if (els.endBattles) els.endBattles.textContent = state.military ? state.military.battles : 0;
  if (els.endKills) els.endKills.textContent = state.military ? state.military.kills : 0;
  els.endScreen.classList.remove("hidden");
}

function startGame(ethicId) {
  if (state.phase !== "start") return;
  if (!ETHICS[ethicId]) return;
  hideToast();
  readSeedInput();
  if (typeof closeGalaxyLayerMenu === "function") closeGalaxyLayerMenu();
  if (typeof closeSectorLayerMenu === "function") closeSectorLayerMenu();
  state = createInitialState(ethicId);
  state.ui.activeTab = "map";
  /* Charted space is already surveyed ground: discover anything already
     visible before the opening card is drawn. */
  revealKnownAnomalies();
  state.currentEvent = isEventDue(state.turn) ? drawEvent() : null;
  state.phase = state.currentEvent ? "event" : "actions";
  els.startScreen.classList.add("hidden");
  if (els.debugScreen) {
    els.debugScreen.classList.add("hidden");
    els.debugScreen.setAttribute("aria-hidden", "true");
  }
  els.endScreen.classList.add("hidden");
  els.planetScreen.classList.add("hidden");
  els.sheetLayer.classList.add("hidden");
  els.sheetLayer.setAttribute("aria-hidden", "true");
  delete els.sheet.dataset.kind;
  els.startScreen.scrollTop = 0;
  state.ui.sheet = null;
  state.ui.selectedHex = null;
  state.ui.selectedSystem = null;
  state.ui.selectedTab = "world";
  state.ui.shipSelection = [];
  state.ui.move = null;
  renderAll();
  scrollGalaxyToCurrentSector();
  if (state.currentEvent) showEventLayer();
}

function resetGame() {
  if (eventResolveTimer) {
    clearTimeout(eventResolveTimer);
    eventResolveTimer = null;
  }
  hideToast();
  resourceAnimationToken += 1;
  swipeConfirming = false;
  eventDrag = null;
  hideEventLayer();
  if (typeof closeGalaxyLayerMenu === "function") closeGalaxyLayerMenu();
  if (typeof closeSectorLayerMenu === "function") closeSectorLayerMenu();
  if (els.debugScreen) {
    els.debugScreen.classList.add("hidden");
    els.debugScreen.setAttribute("aria-hidden", "true");
  }
  els.endScreen.classList.add("hidden");
  els.endScreen.classList.remove("lose");
  els.planetScreen.classList.add("hidden");
  els.sheetLayer.classList.add("hidden");
  els.sheetLayer.setAttribute("aria-hidden", "true");
  els.sheetBody.innerHTML = "";
  delete els.sheet.dataset.kind;
  /* A finished match does not leak its debug tweaks into the next one. The
     seed survives so PLAY AGAIN can retry the same galaxy. */
  const nextSeed = CONFIG.galaxy.seed;
  resetRunRules();
  CONFIG.galaxy.seed = nextSeed;
  els.startScreen.classList.remove("hidden");
  els.startScreen.scrollTop = 0;
  state = createInitialState(null);
  state.ui.activeTab = "map";
  els.main.scrollTop = 0;
  renderEthics();
  renderSeedInput();
  renderContinueSave();
  showStartPage("setup");
  renderAll();
}
