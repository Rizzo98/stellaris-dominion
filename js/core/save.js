/* ============================================================
   SAVE — snapshot, validation and restore of a whole run
   The prototype stores a run as plain JSON. Almost everything the game
   needs already lives in the mutable 'state' object, so a snapshot is that
   object minus the two live RNG closures, plus their stream positions.
   A snapshot round-trips through localStorage or a downloaded file and
   rebuilds a run that continues where it stopped, with the same deck.

   Bump SAVE_VERSION whenever the state shape changes incompatibly.
   ============================================================ */

const SAVE_FORMAT = "stellar-dominion-save";
/* v2: population maintenance is a percentage policy and colonies carry
   explicit worker orders.
   v3: the snapshot also carries the run's whole rulebook (CONFIG, event deck
   and content tables), so every match can play with its own balance.
   v4: population is split into specializations and housed by population
   buildings. A colony stores its block grid and growth bags; the old minerals
   maintenance axis is retired, and an older save loads with a default Housing
   Block and an all-worker mix. v5 adds population regions: the flat block grid
   is migrated into plain 2 x 2 regions and a colony stores which regions were
   opened. v6 adds the Training Center and the colony training record (the
   per-specialist effort split and its progress); a v2-v5 save loads with an
   empty training record, so no center is assumed. v7 adds the colony edict
   (the opt-in population-building policy); a v2-v6 save loads as a manual
   colony. v8 adds the shared buying pace (system.edictPace); a v2-v7 save
   loads as a Conservative colony. v2-v7 files still load and are normalised
   into this shape. v1 is rejected. */
const SAVE_VERSION = 8;
const SAVE_READ_VERSION_MIN = 2;
const SAVE_STORAGE_KEY = "stellar-dominion-mvp3-save";

function isSaveablePhase(phase) {
  return phase === "actions" || phase === "event";
}

function canSaveState(source) {
  return !!source && isSaveablePhase(source.phase);
}

/* ---------- RNG positions ---------- */

function getRngPosition(rng) {
  if (typeof rng !== "function" || typeof rng.getState !== "function") return null;
  return rng.getState();
}

function setRngPosition(rng, position) {
  if (typeof rng !== "function") return rng;
  if (typeof position === "number" && isFinite(position) && typeof rng.setState === "function") {
    rng.setState(position);
  }
  return rng;
}

/* ---------- snapshot ---------- */

/* JSON drops the rng functions by itself. The UI writes are reset because a
   snapshot should open on a screen the restored DOM can actually build: no
   open sheet, no half-finished move order, no stale hex selection. Tab,
   sector and layer preferences are kept so the run reopens where it was. */
function cloneSaveState(source) {
  const game = JSON.parse(JSON.stringify(source));
  const ui = game.ui || (game.ui = {});
  ui.sheet = null;
  ui.move = null;
  ui.gateJump = null;
  ui.shipSelection = [];
  ui.eventResolving = false;
  ui.spaceportOpen = false;
  ui.selectedHex = null;
  ui.selectedSystem = null;
  ui.selectedTab = "world";
  /* The rival dossier and its barter draft are open-screen state: a restored
     run should not reopen on a power's telemetry with a half-built table. The
     open empire section and its filter are preferences and stay saved. */
  ui.empireDetail = null;
  ui.empireTrade = null;
  return game;
}

function createSaveSnapshot(source) {
  const game = source || state;
  if (!game) throw new Error("There is no run to save.");
  if (!canSaveState(game)) throw new Error("Saving is only available during a playable turn.");
  const military = game.military || {};
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    savedAt: new Date().toISOString(),
    /* The live rulebook, not a copy frozen at run start: the debug console
       edits the globals, so this is what the run is actually playing with. */
    rules: captureRunRules(),
    state: cloneSaveState(game),
    rngStreams: {
      events: getRngPosition(game.rng),
      military: getRngPosition(military.rng),
      growth: getRngPosition(game.growthRng)
    }
  };
}

/* ---------- validation ---------- */

function readSaveSnapshot(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("That file is not a Stellar Dominion save.");
  }
  if (raw.format !== SAVE_FORMAT) {
    throw new Error("That file is not a Stellar Dominion save.");
  }
  if (typeof raw.version !== "number" || raw.version < SAVE_READ_VERSION_MIN || raw.version > SAVE_VERSION) {
    throw new Error("That save uses format version " + raw.version +
      "; this build reads versions " + SAVE_READ_VERSION_MIN + " to " + SAVE_VERSION + ".");
  }
  const game = raw.state;
  if (!game || typeof game !== "object") throw new Error("The save has no game state.");
  if (!game.galaxy || !Array.isArray(game.galaxy.sectors) || !game.galaxy.sectors.length) {
    throw new Error("The save has no galaxy.");
  }
  if (!Array.isArray(game.systems) || !game.systems.length) {
    throw new Error("The save has no colonies or systems.");
  }
  if (game.systems.some(function (system) { return !system || typeof system !== "object"; })) {
    throw new Error("The save has unreadable systems.");
  }
  if (!isSaveablePhase(game.phase)) {
    throw new Error("That save is not from a playable turn.");
  }
  return raw;
}

function parseSaveText(text) {
  let raw;
  try {
    raw = JSON.parse(String(text || ""));
  } catch (error) {
    throw new Error("That save file is not valid JSON.");
  }
  return readSaveSnapshot(raw);
}

/* ---------- restore ---------- */

function normalizeSavedShips(list) {
  if (!Array.isArray(list)) return;
  list.forEach(ensureShipUpgrades);
}

/* Construction is timed by readyTurn. A save made before the timer existed
   simply has underConstruction with no readyTurn, and the reader treats that
   as "ready at the next end-turn", so a loaded run never opens with a stuck
   site. Wrong-typed values are dropped back to that legacy path. */
function normalizeSavedConstruction(target) {
  if (!target || typeof target !== "object") return;
  if (typeof target.startedTurn !== "number" || !isFinite(target.startedTurn)) {
    delete target.startedTurn;
  } else {
    target.startedTurn = Math.floor(target.startedTurn);
  }
  if (typeof target.readyTurn !== "number" || !isFinite(target.readyTurn)) {
    delete target.readyTurn;
  } else {
    target.readyTurn = Math.floor(target.readyTurn);
  }
}

function normalizeSavedSlotRefit(slot) {
  const refit = slot.refit;
  if (!refit || typeof refit !== "object" || Array.isArray(refit)) {
    delete slot.refit;
    return;
  }
  const from = Math.floor(Number(refit.fromLevel));
  const to = Math.floor(Number(refit.toLevel));
  if (!isFinite(from) || !isFinite(to) || to <= from) {
    delete slot.refit;
    return;
  }
  refit.fromLevel = Math.max(1, from);
  refit.toLevel = to;
  normalizeSavedConstruction(refit);
}

/* A carry map holds fractional progress per mineral (or per furnace). Every
   value is a positive fraction; anything else is dropped. */
function normalizeSavedMineralMap(raw) {
  const map = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return map;
  Object.keys(raw).forEach(function (key) {
    const value = Number(raw[key]);
    if (!isFinite(value) || value <= 0) return;
    map[key] = Math.min(value, 1 - 1e-9);
  });
  return map;
}

function normalizeSavedSector(sector) {
  sector.explored = sector.explored || {};
  sector.fleets = sector.fleets || {};
  sector.rivalFleets = sector.rivalFleets || {};
  sector.structures = sector.structures || {};
  sector.anomalies = sector.anomalies || {};
  Object.keys(sector.structures).forEach(function (key) {
    const structure = sector.structures[key];
    if (!structure || typeof structure !== "object" || Array.isArray(structure)) {
      delete sector.structures[key];
      return;
    }
    structure.underConstruction = !!structure.underConstruction;
    normalizeSavedConstruction(structure);
  });
  sector.neighbors = Array.isArray(sector.neighbors) ? sector.neighbors : [];
  sector.landings = sector.landings || {};
  sector.economy = Object.assign({ energy: 0, minerals: 0 }, sector.economy || {});
  sector.carry = Object.assign({ energy: 0, minerals: 0 }, sector.carry || {});
  /* Strategic mineral stock is part of the same ledger, so an older save
     simply has no keys yet. The fractional carries are rebuilt as plain maps
     only when they exist, so a save that never mined a deposit is not
     rewritten with empty ones; junk values are dropped instead of trusted. */
  if (sector.mineralCarry !== undefined) {
    sector.mineralCarry = normalizeSavedMineralMap(sector.mineralCarry);
  }
  if (sector.furnaceCarry !== undefined) {
    sector.furnaceCarry = normalizeSavedMineralMap(sector.furnaceCarry);
  }
  Object.keys(sector.fleets).forEach(function (key) {
    normalizeSavedShips(sector.fleets[key]);
  });
  Object.keys(sector.rivalFleets).forEach(function (key) {
    normalizeSavedShips(sector.rivalFleets[key]);
  });
  Object.keys(sector.structures).forEach(function (key) {
    const structure = sector.structures[key];
    if (!structure || !Array.isArray(structure.queue)) return;
    structure.queue.forEach(function (order) {
      if (order && order.ship) normalizeSavedShips([order.ship]);
    });
  });
}

function normalizeSavedSystem(system) {
  const economy = getEconomyConfig();
  system.colonized = !!system.colonized;
  system.population = typeof system.population === "number" && isFinite(system.population)
    ? Math.max(0, Math.floor(system.population))
    : 0;
  /* Only the energy maintenance axis survives. Older saves carried a mineral
     percentage for housing investment; it is dropped rather than migrated
     because housing is now a building. */
  const rawEnergy = system.maintenance && typeof system.maintenance.energy === "number"
    ? system.maintenance.energy
    : economy.defaultEnergyPercent;
  system.maintenance = {
    energy: clamp(Math.round(rawEnergy), economy.minPercent, economy.maxPercent)
  };
  const strategyIds = (economy.workerStrategies || []).map(function (entry) { return entry.id; });
  system.workerStrategy = strategyIds.indexOf(system.workerStrategy) !== -1
    ? system.workerStrategy
    : economy.defaultWorkerStrategy;
  if (!system.workerOrders || typeof system.workerOrders !== "object" || Array.isArray(system.workerOrders)) {
    system.workerOrders = {};
  }
  Object.keys(system.workerOrders).forEach(function (key) {
    const value = Number(system.workerOrders[key]);
    if (!isFinite(value) || value < 0) {
      delete system.workerOrders[key];
    } else {
      system.workerOrders[key] = Math.floor(value);
    }
  });
  /* v4.1 adds explicit specialist posts and the per-building auto-substitution
     switch. Older saves simply carry no entries and keep the old automatic
     matching behaviour. */
  if (!system.facilityCrews || typeof system.facilityCrews !== "object" || Array.isArray(system.facilityCrews)) {
    system.facilityCrews = {};
  }
  Object.keys(system.facilityCrews).forEach(function (key) {
    const index = Number(key);
    const raw = system.facilityCrews[key];
    if (!isFinite(index) || index < 0 || !raw || typeof raw !== "object" || Array.isArray(raw)) {
      delete system.facilityCrews[key];
      return;
    }
    const counts = emptySpecializationCounts();
    const source = raw.counts && typeof raw.counts === "object" ? raw.counts : raw;
    SPECIALIZATION_ORDER.forEach(function (id) {
      const value = Math.floor(Number(source[id]));
      if (isFinite(value) && value > 0) counts[id] = value;
    });
    system.facilityCrews[index] = {
      counts: counts,
      auto: raw.auto !== false
    };
  });
  if (system.economyReport && typeof system.economyReport !== "object") system.economyReport = null;
  system.unlockedBonusSlots = typeof system.unlockedBonusSlots === "number" ? system.unlockedBonusSlots : 0;
  system.completedNow = !!system.completedNow;
  if (!Array.isArray(system.slots)) system.slots = createPlanetSlots(system);
  /* Timed construction and multi-level refits. A save made before the timer
     keeps its underConstruction flag and finishes on the next end-turn. */
  system.slots = system.slots.map(function (slot) {
    if (!slot || typeof slot !== "object" || Array.isArray(slot)) return null;
    if (typeof slot.type === "string" && slot.type && !BUILDINGS[slot.type]) return null;
    slot.underConstruction = !!slot.underConstruction;
    /* Strategic minerals. A Mine may pin a raw deposit and a Furnace may pin
       a crafted recipe; an unknown id is dropped so the building falls back to
       its standard line (Mine) or idles (Furnace). Both fields are optional,
       so a pre-mineral save keeps working without a format bump. */
    if (slot.mineral && !isRawMineral(slot.mineral)) delete slot.mineral;
    if (slot.recipe && !isCraftedMineral(slot.recipe)) delete slot.recipe;
    normalizeSavedConstruction(slot);
    normalizeSavedSlotRefit(slot);
    return slot;
  });

  /* A world from an older save has no mineralProfile yet; it is rolled from
     the planet id, which is stable across loads, so the same world always
     reports the same deposits. */
  normalizeColonyMineralProfile(system);

  /* v4 population grid. A pre-v4 save has no grid at all: give every colony
     its starting buildings and enough extra Housing Blocks to cover the
     people it already has, so a loaded run does not open in a housing crisis.
     A v4 save keeps its grid, and getPopulationBlocks() validates the types
     and bags. */
  if (!system.colonized) {
    system.populationBlocks = [];
    system.populationRegions = [];
  } else {
    const legacyBlocks = !Array.isArray(system.populationBlocks);
    if (legacyBlocks || !system.populationBlocks.length) {
      createStartingPopulationBlocks(system);
      if (legacyBlocks) {
        const blocks = getPopulationBlocks(system);
        let capacity = getColonyHousingCapacity(system);
        for (let i = 0; i < blocks.length && capacity < system.population; i += 1) {
          if (blocks[i]) continue;
          blocks[i] = { type: "housing", underConstruction: false, bag: createPopulationBag() };
          capacity += getPopulationBlockHousing(system, i);
        }
      }
    }
    /* v5: build the region records that own the blocks. A v4 save has only a
       flat grid, so ensurePopulationRegionState() lays it out in plain regions
       four blocks at a time; a v5 save keeps its stored terrain. */
    ensurePopulationRegionState(system);
    getPopulationBlocks(system);
    system.populationBlocks.forEach(normalizeSavedConstruction);
  }
  initializeColonySpecializations(system);
  /* v6 training centers. The record is optional: an older save simply has no
     training and starts with every pool at zero. The reader rebuilds the two
     maps, drops unknown pools and clamps the assignment to the effort the
     colony's completed centers actually provide. The last-turn report is
     disposable UI state, so a malformed one is dropped. A non-colony keeps
     nulls, exactly as a fresh run does. */
  if (system.colonized) {
    ensureColonyTrainingState(system);
    getColonyTrainingAssignment(system);
    if (!system.trainingReport || typeof system.trainingReport !== "object" || Array.isArray(system.trainingReport)) {
      system.trainingReport = null;
    }
  } else {
    system.training = null;
    system.trainingReport = null;
  }
  /* v7 population edict and v8 buying pace. A v2-v6 save has no edict and
     loads as a manual colony; a v2-v7 save has no pace and loads as
     Conservative. An unknown id or pace is dropped rather than trusted. */
  normalizeColonyEdict(system);
  delete system.growthProgress;
  delete system.populationUpkeep;
  /* v9 sieges. Progress is a positive integer, the besieger is a live empire
     id (or the player), and a record that names nobody is dropped rather than
     trusted: a hand-edited save must not invent a siege. */
  normalizeSavedSiege(system);
}

function normalizeSavedSiege(system) {
  const siege = system.siege;
  if (!siege || typeof siege !== "object" || Array.isArray(siege)) {
    delete system.siege;
    return;
  }
  const besiegerId = typeof siege.by === "string" && siege.by ? siege.by : null;
  if (!besiegerId) {
    delete system.siege;
    return;
  }
  const progress = Math.floor(Number(siege.progress) || 0);
  if (progress <= 0) {
    delete system.siege;
    return;
  }
  system.siege = {
    by: besiegerId,
    progress: progress,
    sinceTurn: typeof siege.sinceTurn === "number" ? Math.floor(siege.sinceTurn) : null,
    lastTickTurn: typeof siege.lastTickTurn === "number" ? Math.floor(siege.lastTickTurn) : null,
    attritionDone: !!siege.attritionDone
  };
}

/* Rival powers gained relations, memory and a decision trace after the first
   saves were written. Every field is rebuilt with a default that keeps an
   older run behaving exactly as it did: the player stays the standing enemy
   and rivals stay neutral toward each other. */
function normalizeSavedEmpires(game) {
  if (!Array.isArray(game.empires)) game.empires = [];
  game.empires = game.empires.filter(function (empire) {
    return !!empire && typeof empire === "object" && typeof empire.id === "string";
  });
  game.empires.forEach(function (empire) {
    if (!empire.relations || typeof empire.relations !== "object" || Array.isArray(empire.relations)) {
      empire.relations = {};
    }
    Object.keys(empire.relations).forEach(function (id) {
      const relation = empire.relations[id];
      if (!relation || typeof relation !== "object" || Array.isArray(relation)) {
        delete empire.relations[id];
        return;
      }
      if (["war", "neutral", "ally"].indexOf(relation.stance) === -1) relation.stance = "neutral";
      const opinion = Number(relation.opinion);
      relation.opinion = isFinite(opinion) ? Math.round(opinion) : 0;
      const sinceTurn = Number(relation.sinceTurn);
      relation.sinceTurn = isFinite(sinceTurn) && sinceTurn > 0 ? Math.floor(sinceTurn) : 1;
      /* A ceasefire mark only means something on a neutral standing. A war or
         an alliance written over it leaves no truce behind to break. */
      if (relation.stance === "neutral" && relation.ceasefireTurn != null) {
        const ceasefireTurn = Number(relation.ceasefireTurn);
        if (isFinite(ceasefireTurn) && ceasefireTurn > 0) {
          relation.ceasefireTurn = Math.floor(ceasefireTurn);
        } else {
          delete relation.ceasefireTurn;
        }
      } else {
        delete relation.ceasefireTurn;
      }
    });
    if (!empire.memory || typeof empire.memory !== "object" || Array.isArray(empire.memory)) {
      empire.memory = { lossesBy: {}, lastOutcome: null };
    }
    if (!empire.memory.lossesBy || typeof empire.memory.lossesBy !== "object" ||
        Array.isArray(empire.memory.lossesBy)) {
      empire.memory.lossesBy = {};
    }
    /* A grudge is a record, not a bare number. A save written before the
       memory pass could only hold the placeholder table, but a hand-edited
       one might hold anything, so each entry is rebuilt or dropped. */
    Object.keys(empire.memory.lossesBy).forEach(function (id) {
      const record = empire.memory.lossesBy[id];
      const count = record && typeof record === "object" ? Number(record.n) : Number(record);
      if (!id || id === empire.id || !isFinite(count) || count <= 0) {
        delete empire.memory.lossesBy[id];
        return;
      }
      const since = record && typeof record === "object" ? Number(record.turn) : 1;
      empire.memory.lossesBy[id] = {
        n: count,
        turn: isFinite(since) && since > 0 ? Math.floor(since) : 1
      };
    });
    const outcome = empire.memory.lastOutcome;
    if (!outcome || typeof outcome !== "object" || Array.isArray(outcome) ||
        ["loss", "retreat"].indexOf(outcome.kind) === -1) {
      empire.memory.lastOutcome = null;
    }
    /* The raid budget travels with the save: a power in the middle of a raid
       or waiting out a cooldown resumes exactly where it was. */
    ["raidCooldownUntil", "raidBeganTurn", "raidEndedTurn"].forEach(function (key) {
      const raw = empire[key];
      if (raw == null) {
        empire[key] = null;
        return;
      }
      const value = Number(raw);
      /* Zero is a real value for the cooldown: it means "may raid now". */
      empire[key] = isFinite(value) && value >= 0 ? Math.floor(value) : null;
    });
    /* The research ledger added with the tech-tier pass. The cap mirrors the
       live tier table, so a hand-edited save cannot index past it. */
    const maxTech = typeof RIVAL_TECH_MAX_LEVEL === "number" ? RIVAL_TECH_MAX_LEVEL : 6;
    const techLevel = Number(empire.techLevel);
    empire.techLevel = isFinite(techLevel) && techLevel > 0
      ? clamp(Math.floor(techLevel), 0, maxTech)
      : 0;
    const techPoints = Number(empire.techPoints);
    empire.techPoints = isFinite(techPoints) && techPoints > 0 ? techPoints : 0;
    if (empire.lastDecision && typeof empire.lastDecision !== "object") empire.lastDecision = null;
    /* War state added with the diplomacy pass. The campaign is only a pointer
       at a war the relations table already holds, so a corrupted one is
       dropped instead of trusted; the war itself survives either way. */
    const campaign = empire.campaign;
    if (campaign && typeof campaign === "object" && !Array.isArray(campaign) &&
        typeof campaign.enemyId === "string" && campaign.enemyId && campaign.enemyId !== empire.id) {
      empire.campaign = {
        enemyId: campaign.enemyId,
        sinceTurn: typeof campaign.sinceTurn === "number" && campaign.sinceTurn > 0
          ? Math.floor(campaign.sinceTurn) : 1,
        taken: typeof campaign.taken === "number" && campaign.taken > 0 ? Math.floor(campaign.taken) : 0,
        lost: typeof campaign.lost === "number" && campaign.lost > 0 ? Math.floor(campaign.lost) : 0
      };
    } else {
      empire.campaign = null;
    }
    if (typeof empire.warDeclaredTurn !== "number" || !isFinite(empire.warDeclaredTurn)) {
      empire.warDeclaredTurn = null;
    }
    if (!Array.isArray(empire.systems)) empire.systems = [];
    if (!empire.stats || typeof empire.stats !== "object") empire.stats = {};
    ["battles", "kills", "losses", "raids", "trades", "shipsBuilt", "coloniesFounded",
      "coloniesCaptured", "coloniesLost"].forEach(function (key) {
      if (typeof empire.stats[key] !== "number" || !isFinite(empire.stats[key])) empire.stats[key] = 0;
    });
    const rivalEnergy = Number(empire.energy);
    empire.energy = isFinite(rivalEnergy) && rivalEnergy > 0 ? Math.floor(rivalEnergy) : 0;
    if (typeof empire.active !== "boolean") empire.active = true;
    if (typeof empire.shipSerial !== "number" || !isFinite(empire.shipSerial)) empire.shipSerial = 0;
    /* The colony list is reconciled with actual ownership, so a captured or
       razed world can never stay on the wrong empire's books. The stored order
       is kept (the capital stays first) and a colony the list missed, such as
       one taken before captures were saved, is appended. */
    if (Array.isArray(game.systems)) {
      const owned = {};
      game.systems.forEach(function (system) {
        if (system && system.owner === empire.id) owned[system.id] = true;
      });
      const reconciled = (Array.isArray(empire.systems) ? empire.systems : []).filter(function (id) {
        return !!owned[id];
      });
      Object.keys(owned).forEach(function (id) {
        if (reconciled.indexOf(id) === -1) reconciled.push(id);
      });
      empire.systems = reconciled;
    }
    /* A capital that a save names but no longer owns is moved to the first
       colony the empire still holds, so a loaded run never spawns a hull on a
       world it lost. */
    if (!empire.capitalKey || !empire.capitalSystemId) {
      reassignRivalCapital(empire, game.systems);
    }
  });
}


/* Offers added with the diplomacy pass. An offer is a question, so a corrupted
   one is dropped rather than repaired into a choice that does nothing; the
   serial is lifted past every id already in the inbox so a new offer can never
   overwrite an old one. Nothing here looks a power up: while a save is being
   restored the live state is still the previous run's. */
function normalizeSavedDiplomacy(game) {
  const turn = typeof game.turn === "number" && game.turn > 0 ? Math.floor(game.turn) : 1;
  const raw = game.diplomacy && typeof game.diplomacy === "object" && !Array.isArray(game.diplomacy)
    ? game.diplomacy
    : null;
  const dip = { offers: [], offerSerial: 0, lastOfferTurn: {}, answers: {} };
  if (raw) {
    if (typeof raw.offerSerial === "number" && isFinite(raw.offerSerial) && raw.offerSerial > 0) {
      dip.offerSerial = Math.floor(raw.offerSerial);
    }
    if (raw.lastOfferTurn && typeof raw.lastOfferTurn === "object" && !Array.isArray(raw.lastOfferTurn)) {
      Object.keys(raw.lastOfferTurn).forEach(function (id) {
        const offered = Number(raw.lastOfferTurn[id]);
        if (typeof id === "string" && isFinite(offered) && offered > 0) {
          dip.lastOfferTurn[id] = Math.floor(offered);
        }
      });
    }
    if (raw.answers && typeof raw.answers === "object" && !Array.isArray(raw.answers)) {
      Object.keys(raw.answers).forEach(function (id) {
        const answer = raw.answers[id];
        if (typeof id !== "string" || !id) return;
        if (!answer || typeof answer !== "object" || Array.isArray(answer)) return;
        if (DIPLOMACY_OFFER_KINDS.indexOf(answer.kind) === -1) return;
        const answered = Number(answer.turn);
        if (!isFinite(answered) || answered <= 0) return;
        dip.answers[id] = {
          kind: answer.kind,
          accepted: answer.accepted === true,
          expired: answer.expired === true,
          reason: typeof answer.reason === "string" ? answer.reason : "",
          turn: Math.floor(answered)
        };
      });
    }
    if (Array.isArray(raw.offers)) {
      raw.offers.forEach(function (offer) {
        if (!offer || typeof offer !== "object" || Array.isArray(offer)) return;
        if (typeof offer.id !== "string" || !offer.id) return;
        if (typeof offer.fromId !== "string" || !offer.fromId) return;
        if (typeof offer.toId !== "string" || !offer.toId) return;
        if (offer.fromId === offer.toId) return;
        if (DIPLOMACY_OFFER_KINDS.indexOf(offer.kind) === -1) return;
        /* A trade with no readable terms is a question with no answer, so it
           is dropped instead of repaired into a button that moves nothing. */
        let terms = null;
        if (offer.kind === "trade") {
          terms = sanitizeOfferTerms(offer.terms);
          if (!terms) return;
        }
        /* An offer with no expiry of its own gets the shipped lifespan from
           the turn it was made, not from the turn the save was taken. */
        const made = isFinite(Number(offer.turn)) && Number(offer.turn) > 0
          ? Math.floor(Number(offer.turn))
          : turn;
        const expires = Number(offer.expiresTurn);
        const rebuilt = {
          id: offer.id,
          fromId: offer.fromId,
          toId: offer.toId,
          kind: offer.kind,
          turn: made,
          expiresTurn: isFinite(expires) && expires > 0 ? Math.floor(expires) : made + 3
        };
        if (terms) rebuilt.terms = terms;
        dip.offers.push(rebuilt);
      });
    }
  }
  dip.offers.forEach(function (offer) {
    const serial = parseInt(String(offer.id).replace(/[^0-9]/g, ""), 10);
    if (isFinite(serial) && serial > dip.offerSerial) dip.offerSerial = serial;
  });
  game.diplomacy = dip;
}

/* Treaties added with the trade pass. A pact is a pair of dates, so a record
   that does not hold two turns is dropped rather than trusted; a chart
   purchase or a trade cooldown that is not a turn is forgotten. The per-sector
   chart list is filtered against the map in this save, so a renamed or removed
   sector never becomes a phantom purchase. Nothing here looks a power up: while
   a save is being restored the live state is still the previous run's. */
function normalizeSavedPacts(game) {
  const pacts = {};
  const sectorIds = {};
  (game.galaxy && game.galaxy.sectors ? game.galaxy.sectors : []).forEach(function (sector) {
    if (sector && typeof sector.id === "string") sectorIds[sector.id] = true;
  });
  const raw = game.pacts && typeof game.pacts === "object" && !Array.isArray(game.pacts) ? game.pacts : {};
  Object.keys(raw).forEach(function (id) {
    if (typeof id !== "string" || !id) return;
    const record = raw[id];
    if (!record || typeof record !== "object" || Array.isArray(record)) return;
    const clean = {};
    ["nap", "research"].forEach(function (kind) {
      const pact = record[kind];
      if (!pact || typeof pact !== "object" || Array.isArray(pact)) return;
      const until = Number(pact.untilTurn);
      if (!isFinite(until) || until <= 0) return;
      const since = Number(pact.sinceTurn);
      clean[kind] = {
        sinceTurn: isFinite(since) && since > 0 ? Math.floor(since) : 1,
        untilTurn: Math.floor(until)
      };
    });
    const charts = Number(record.chartsTurn);
    if (isFinite(charts) && charts > 0) clean.chartsTurn = Math.floor(charts);
    if (Array.isArray(record.chartsSectors)) {
      const sectors = [];
      record.chartsSectors.forEach(function (sectorId) {
        if (typeof sectorId !== "string" || !sectorIds[sectorId]) return;
        if (sectors.indexOf(sectorId) === -1) sectors.push(sectorId);
      });
      if (sectors.length) clean.chartsSectors = sectors;
    }
    const lastTrade = Number(record.lastTradeTurn);
    if (isFinite(lastTrade) && lastTrade > 0) clean.lastTradeTurn = Math.floor(lastTrade);
    if (Object.keys(clean).length) pacts[id] = clean;
  });
  game.pacts = pacts;
}

/* Standing trade agreements added with the sector-routing pass. Terms are
   re-sanitised because a save can hold a fraction, an unknown good or a
   route into a sector that no longer exists. An active agreement with no
   readable terms is dropped rather than shipped into nowhere; ended records
   stay only as a short history. */
function normalizeSavedTradeRoutes(raw, sectorIds) {
  const routes = { player: { from: {}, to: {} }, rival: { from: {}, to: {} } };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return routes;
  ["player", "rival"].forEach(function (side) {
    const sourceSide = raw[side];
    if (!sourceSide || typeof sourceSide !== "object" || Array.isArray(sourceSide)) return;
    ["from", "to"].forEach(function (direction) {
      const sourceMap = sourceSide[direction];
      if (!sourceMap || typeof sourceMap !== "object" || Array.isArray(sourceMap)) return;
      EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
        const list = sourceMap[resource];
        if (!Array.isArray(list)) return;
        const clean = [];
        list.forEach(function (id) {
          if (typeof id !== "string" || !sectorIds[id]) return;
          if (clean.indexOf(id) === -1) clean.push(id);
        });
        routes[side][direction][resource] = clean;
      });
    });
  });
  return routes;
}

function normalizeSavedTrades(game) {
  const empireIds = {};
  (game.empires || []).forEach(function (empire) {
    if (empire && typeof empire.id === "string") empireIds[empire.id] = true;
  });
  const sectorIds = {};
  (game.galaxy.sectors || []).forEach(function (sector) {
    if (sector && typeof sector.id === "string") sectorIds[sector.id] = true;
  });
  const source = Array.isArray(game.trades) ? game.trades : [];
  const trades = [];
  const ids = {};
  source.forEach(function (raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    if (typeof raw.id !== "string" || !raw.id || ids[raw.id]) return;
    if (typeof raw.empireId !== "string" || !empireIds[raw.empireId]) return;
    const terms = sanitizeTradeTerms(raw.give, raw.want);
    if (!terms) return;
    ids[raw.id] = true;
    const status = raw.status === "ended" ? "ended" : "active";
    const since = Number(raw.sinceTurn);
    const ended = Number(raw.endedTurn);
    const last = Number(raw.lastSettledTurn);
    const short = Number(raw.shortTurns);
    const settlements = Number(raw.settlements);
    const trade = {
      id: raw.id,
      empireId: raw.empireId,
      give: terms.give,
      want: terms.want,
      status: status,
      sinceTurn: isFinite(since) && since > 0 ? Math.floor(since) : 1,
      lastSettledTurn: isFinite(last) && last > 0 ? Math.floor(last) : null,
      lastResult: ["pending", "paid", "short", "ended"].indexOf(raw.lastResult) === -1
        ? (status === "ended" ? "ended" : "pending")
        : raw.lastResult,
      lastSummary: typeof raw.lastSummary === "string" ? raw.lastSummary.slice(0, 160) : "",
      shortTurns: isFinite(short) && short > 0 ? Math.floor(short) : 0,
      settlements: isFinite(settlements) && settlements > 0 ? Math.floor(settlements) : 0,
      endedTurn: status === "ended" && isFinite(ended) && ended > 0 ? Math.floor(ended) : null,
      endReason: typeof raw.endReason === "string" ? raw.endReason.slice(0, 160) : "",
      routes: normalizeSavedTradeRoutes(raw.routes, sectorIds)
    };
    trades.push(trade);
  });
  /* Keep the live agreements and only the newest slice of ended history. */
  const active = trades.filter(function (trade) { return trade.status === "active"; });
  const ended = trades.filter(function (trade) { return trade.status === "ended"; });
  const keptEnded = ended.slice(Math.max(0, ended.length - TRADE_HISTORY_LIMIT));
  game.trades = active.concat(keptEnded);
  let serial = 0;
  game.trades.forEach(function (trade) {
    const match = /^trade-(\d+)$/.exec(trade.id);
    if (match) serial = Math.max(serial, Number(match[1]));
  });
  game.tradeSerial = serial;
}

/* Defaults cover a save made before a field existed. The values are chosen
   to match a run's opening state; current saves already carry every field. */
function normalizeRestoredState(game) {
  game.galaxy.sectors = game.galaxy.sectors.filter(function (sector) {
    return !!sector && typeof sector.id === "string";
  });
  if (!game.galaxy.sectors.length) throw new Error("The save has no readable sectors.");
  const sectors = game.galaxy.sectors;
  const home = sectors.find(function (sector) { return sector.home; }) || sectors[0];
  const sectorIds = {};

  game.galaxy.seed = typeof game.galaxy.seed === "number" && isFinite(game.galaxy.seed)
    ? game.galaxy.seed >>> 0
    : CONFIG.galaxy.seed >>> 0;
  sectors.forEach(function (sector) {
    sectorIds[sector.id] = true;
    normalizeSavedSector(sector);
  });
  game.systems = game.systems.filter(Boolean);
  game.systems.forEach(normalizeSavedSystem);
  normalizeSavedEmpires(game);
  game.capitalLost = !!game.capitalLost;

  game.turn = typeof game.turn === "number" && game.turn > 0 ? game.turn : 1;
  game.runId = typeof game.runId === "number" ? game.runId : 1;
  normalizeSavedDiplomacy(game);
  normalizeSavedPacts(game);
  normalizeSavedTrades(game);
  game.ethic = ETHICS[game.ethic] ? game.ethic : null;
  game.stability = typeof game.stability === "number" ? game.stability : CONFIG.stability.start;
  game.stats = Object.assign({ anomaliesFound: 0, anomaliesSurveyed: 0, surveysStarted: 0 }, game.stats || {});
  game.resources = Object.assign({ research: 0, influence: 0 }, game.resources || {});
  game.resourceCarry = Object.assign({ research: 0, influence: 0 }, game.resourceCarry || {});
  game.events = Object.assign(createEventState(), game.events || {});
  game.tech = Object.assign({
    active: null,
    queue: [],
    progress: {},
    done: [],
    exclusiveChoice: null
  }, game.tech || {});
  if (!game.tech.progress || typeof game.tech.progress !== "object") game.tech.progress = {};
  TECH_ORDER.forEach(function (id) {
    if (typeof game.tech.progress[id] !== "number") game.tech.progress[id] = 0;
  });
  if (!Array.isArray(game.tech.done)) game.tech.done = [];
  if (game.tech.active && !TECHS[game.tech.active]) game.tech.active = null;
  /* A queue is optional in older saves. Rebuild it in dependency order and
     drop unknown, duplicate, completed, active or unsatisfiable entries. */
  game.tech.queue = normalizeResearchQueueOrder(
    game.tech.queue,
    game.tech.done,
    game.tech.active
  );
  game.military = Object.assign(createMilitaryState(game.galaxy.seed), game.military || {});
  delete game.military.rng;
  if (!Array.isArray(game.military.log)) game.military.log = [];
  game.shipSerial = typeof game.shipSerial === "number" ? game.shipSerial : 0;
  game.endResult = game.endResult || null;

  if (game.currentEvent && !Array.isArray(game.currentEvent.choices)) game.currentEvent = null;
  if (game.phase === "event" && !game.currentEvent) game.phase = "actions";
  if (game.phase === "actions") game.currentEvent = null;

  const ui = Object.assign({
    activeTab: "map",
    mapMode: "galaxy",
    techCategory: "building",
    empireTab: "empire",
    empireFilter: "all",
    empireDetail: null,
    empireTrade: null,
    activeSector: home ? home.id : null,
    selectedHex: null,
    selectedSystem: null,
    selectedTab: "world",
    populationRegionView: { systemId: null, x: 0, y: 0 },
    spaceportOpen: false,
    shipSelection: [],
    move: null,
    gateJump: null,
    sheet: null,
    mapLayers: { charted: false, patrol: true, landing: true },
    galaxyLayers: { trade: false },
    eventResolving: false
  }, game.ui || {});
  if (["map", "tech", "empire"].indexOf(ui.activeTab) === -1) ui.activeTab = "map";
  if (ui.mapMode !== "sector") ui.mapMode = "galaxy";
  if (!sectorIds[ui.activeSector]) ui.activeSector = home ? home.id : null;
  if (!TECH_CATEGORIES.some(function (category) { return category.id === ui.techCategory; })) {
    ui.techCategory = TECH_CATEGORIES[0].id;
  }
  if (["empire", "rivals", "trade"].indexOf(ui.empireTab) === -1) ui.empireTab = "empire";
  if (["all", "hostile", "neutral", "friendly"].indexOf(ui.empireFilter) === -1) ui.empireFilter = "all";
  ui.empireDetail = null;
  ui.empireTrade = null;
  ui.mapLayers = Object.assign({ charted: false, patrol: true, landing: true }, ui.mapLayers || {});
  ui.galaxyLayers = Object.assign({ trade: false }, ui.galaxyLayers || {});
  const regionView = ui.populationRegionView && typeof ui.populationRegionView === "object"
    ? ui.populationRegionView
    : {};
  ui.populationRegionView = {
    systemId: typeof regionView.systemId === "string" ? regionView.systemId : null,
    x: isFinite(Number(regionView.x)) ? Math.round(Number(regionView.x)) : 0,
    y: isFinite(Number(regionView.y)) ? Math.round(Number(regionView.y)) : 0
  };
  ui.sheet = null;
  ui.move = null;
  ui.gateJump = null;
  ui.shipSelection = [];
  ui.eventResolving = false;
  ui.spaceportOpen = false;
  ui.selectedHex = null;
  ui.selectedSystem = null;
  ui.selectedTab = "world";
  ui.empireDetail = null;
  ui.empireTrade = null;
  game.ui = ui;

  return game;
}

/* A loaded run keeps its ids. Later content in this page may create more
   ships, so the unnamed-ship counter has to move past what the save holds. */
function syncSaveCounters(game) {
  if (typeof game.runId === "number" && game.runId > runCounter) runCounter = game.runId;
  let highest = shipIdCounter;
  function scanShips(list) {
    (list || []).forEach(function (ship) {
      const match = ship && typeof ship.id === "string" ? /^ship-(\d+)$/.exec(ship.id) : null;
      if (match) highest = Math.max(highest, Number(match[1]));
    });
  }
  game.galaxy.sectors.forEach(function (sector) {
    Object.keys(sector.fleets || {}).forEach(function (key) { scanShips(sector.fleets[key]); });
    Object.keys(sector.rivalFleets || {}).forEach(function (key) { scanShips(sector.rivalFleets[key]); });
    Object.keys(sector.structures || {}).forEach(function (key) {
      const structure = sector.structures[key];
      ((structure && structure.queue) || []).forEach(function (order) {
        if (order) scanShips([order.ship]);
      });
    });
  });
  shipIdCounter = highest;
}

function restoreSaveSnapshot(raw) {
  const save = readSaveSnapshot(raw);
  /* Applying a rulebook rewrites the live CONFIG and content tables. Keep the
     current one so a malformed save cannot leave the open run on half-applied
     rules when normalisation throws below. */
  const previousRules = captureRunRules();
  let game;
  try {
    applyRunRules(save.rules);
    /* A fresh copy keeps the caller's object (often parsed storage) untouched. */
    game = normalizeRestoredState(JSON.parse(JSON.stringify(save.state)));
  } catch (error) {
    applyRunRules(previousRules);
    throw error;
  }
  const seed = game.galaxy.seed >>> 0;
  /* The galaxy seed is part of both the state and the rulebook. The run's own
     seed wins, so the start-screen field and a later snapshot agree. */
  CONFIG.galaxy.seed = seed;
  const streams = save.rngStreams || {};
  game.rng = createRng(((seed ^ 0x9e3779b9) >>> 0));
  setRngPosition(game.rng, streams.events);
  game.military.rng = createRng(((seed ^ 0xa53c9e21) >>> 0));
  setRngPosition(game.military.rng, streams.military);
  game.growthRng = createRng(((seed ^ 0xc2b2ae35) >>> 0));
  setRngPosition(game.growthRng, streams.growth);
  syncSaveCounters(game);
  return game;
}

/* ---------- metadata ---------- */

function getSaveMetadata(raw) {
  const save = readSaveSnapshot(raw);
  const game = save.state;
  const ethic = game.ethic && ETHICS[game.ethic] ? ETHICS[game.ethic] : null;
  return {
    format: save.format,
    version: save.version,
    savedAt: save.savedAt || null,
    turn: game.turn,
    seed: typeof game.galaxy.seed === "number" ? game.galaxy.seed : null,
    ethic: game.ethic || null,
    ethicName: ethic ? ethic.name : "No ethic",
    colonies: game.systems.filter(function (system) { return system && system.colonized; }).length,
    sectors: game.galaxy.sectors.length,
    phase: game.phase,
    rulesOverrides: save.rules ? countRuleOverrides(save.rules) : 0
  };
}

function formatSavedAt(value) {
  if (!value) return "unknown time";
  const when = new Date(value);
  if (isNaN(when.getTime())) return "unknown time";
  const delta = Date.now() - when.getTime();
  if (delta < 0) return "just now";
  const minute = 60000;
  const hour = minute * 60;
  const day = hour * 24;
  if (delta < minute) return "just now";
  if (delta < hour) return Math.floor(delta / minute) + " min ago";
  if (delta < day) return Math.floor(delta / hour) + " h ago";
  if (delta < day * 7) return Math.floor(delta / day) + " d ago";
  return when.toLocaleDateString();
}

function getSaveFileName(raw) {
  const meta = getSaveMetadata(raw);
  const stamp = (meta.savedAt || new Date().toISOString()).slice(0, 10);
  return "stellar-dominion-" + stamp + "-turn-" + meta.turn + "-seed-" + meta.seed + ".json";
}

function stringifySave(raw) {
  return JSON.stringify(raw, null, 2);
}
