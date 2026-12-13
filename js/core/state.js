/* ============================================================
   STATE — the single mutable game-state object
   createInitialState() is the only place a run is born. main.js assigns
   the result to the global 'state' binding during boot.
   ============================================================ */

let runCounter = 0;
let shipIdCounter = 0;

/* One factory for every hull, player or rival. 'hull' is the live health
   pool; combat writes to it. 'upgrades' holds the refit levels installed on
   this hull ({ power, hull, speed }); researching a tech does not touch it,
   the player orders the refit at a spaceport. Patrol is opt-in, so a freshly
   built corvette sits on station until the player orders it to patrol. */
function createShip(typeId, options) {
  const type = SHIP_TYPES[typeId];
  if (!type) return null;
  const opts = options || {};
  const ship = {
    id: opts.id || ("ship-" + (shipIdCounter += 1)),
    type: typeId,
    name: opts.name || type.name,
    owner: opts.owner || "player",
    hull: typeof opts.hull === "number" ? opts.hull : type.hull,
    patrol: !!opts.patrol,
    upgrades: Object.assign({ power: 0, hull: 0, speed: 0 }, opts.upgrades || {})
  };
  /* A hull ordered with refits already installed launches at the matching
     maximum hull, so it never arrives pre-damaged. */
  if (typeof opts.hull !== "number" && getShipInstalledTotalLevels(ship) > 0) {
    ship.hull = getShipHullMax(ship);
  }
  return ship;
}

/* Older ships (or hand-built test state) may not carry the upgrades map.
   Refits and stat readers call this before writing, so a plain ship object
   always upgrades cleanly. */
function ensureShipUpgrades(ship) {
  if (!ship) return null;
  if (!ship.upgrades || typeof ship.upgrades !== "object") {
    ship.upgrades = { power: 0, hull: 0, speed: 0 };
  }
  SHIP_UPGRADE_STATS.forEach(function (stat) {
    if (typeof ship.upgrades[stat] !== "number" || !isFinite(ship.upgrades[stat])) {
      ship.upgrades[stat] = 0;
    }
  });
  return ship.upgrades;
}

function createStartingFleet(runId) {
  return [
    createShip("corvette", { id: "ship-" + runId + "-corvette-a", name: "Corvette A" }),
    createShip("corvette", { id: "ship-" + runId + "-corvette-b", name: "Corvette B" }),
    createShip("science", { id: "ship-" + runId + "-science", name: "Science Ship" }),
    createShip("builder", { id: "ship-" + runId + "-builder", name: "Builder" })
  ];
}

function createInitialState(ethicId) {
  runCounter += 1;

  const generated = createGalaxy(CONFIG.galaxy.seed);
  const galaxy = generated.galaxy;
  const economy = getEconomyConfig();
  const systems = generated.systems.map(function (system) {
    const slots = createPlanetSlots(system);
    /* The capital opens with its starter facilities already built. They are
       ordinary level-1 buildings: the same worker and minimum-population
       rules apply, and the player can refit or replace them later. */
    if (system.home) {
      economy.startingFacilities.forEach(function (facility, index) {
        const def = BUILDINGS[facility.type];
        if (!def || slots[index] === undefined) return;
        const level = Math.min(Math.max(1, Math.floor(facility.level || 1)), def.maxLevel || 1);
        slots[index] = { type: facility.type, level: level, underConstruction: false };
      });
    }
    const next = Object.assign({}, system, {
      colonized: !!system.home,
      foundedTurn: system.home ? 1 : null,
      population: system.home ? economy.startingPopulation.home : 0,
      slots: slots,
      unlockedBonusSlots: 0,
      /* Maintenance is requested as a percentage of the full energy
         requirement. Housing comes from population buildings, so the only
         standing policy is energy. Explicit worker orders are empty by
         default, so the colony follows its automatic strategy. */
      maintenance: {
        energy: economy.defaultEnergyPercent
      },
      workerStrategy: economy.defaultWorkerStrategy,
      workerOrders: {},
      /* Explicit specialist posts per production building index. Absent means
         the building follows the automatic crew strategy. */
      facilityCrews: {},
      economyReport: null,
      /* Population blocks live in 2 x 2 regions. Region (0,0) always exists;
         the capital opens with its configured starting population buildings
         already standing, and a new colony gets them from colonizeSystem(). */
      populationBlocks: [],
      populationRegions: [],
      specializations: null,
      /* Training Center effort split and progress. Created lazily by
         ensureColonyTrainingState(); null means "all pools at zero". */
      training: null,
      trainingReport: null,
      /* An opt-in population-building policy (balanced / industrial /
         scientific). null is manual management, the default. edictPace is the
         shared buying pace used by every non-manual policy. */
      edict: null,
      edictPace: EDICT_PACE_DEFAULT,
      completedNow: false
    });
    if (next.colonized) createStartingPopulationBlocks(next);
    initializeColonySpecializations(next);
    return next;
  });

  const homeSector = galaxy.sectors.find(function (sector) { return sector.home; }) || galaxy.sectors[0];
  const homeKey = hexKey(homeSector.entryRow, homeSector.entryCol);
  const startingFleet = createStartingFleet(runCounter);
  homeSector.explored[homeKey] = true;
  homeSector.visited = true;
  homeSector.fleets[homeKey] = startingFleet;

  /* The capital hex starts with an orbital spaceport; its first ships are
     built there. Builders can add further spaceports, gates, radars, trading centers
     and strongholds in empty hexes. */
  homeSector.structures[homeKey] = {
    type: "spaceport",
    owner: "player",
    underConstruction: false,
    startedTurn: 1,
    key: homeKey,
    sectorId: homeSector.id,
    queue: []
  };

  /* Energy and minerals start in the home sector only. Research and
     influence are empire-wide, so they live in state.resources. */
  homeSector.economy = {
    energy: CONFIG.startingResources.energy,
    minerals: CONFIG.startingResources.minerals
  };
  homeSector.carry = { energy: 0, minerals: 0 };

  return {
    runId: runCounter,
    phase: ethicId ? "event" : "start",
    turn: 1,
    ethic: ethicId,
    /* Seeded stream for event draws, so the same galaxy seed deals the same
       deck given the same choices. Population growth has its own stream and
       its state is saved with the run, so a reload resumes the same bags. */
    rng: createRng(((galaxy.seed >>> 0) ^ 0x9e3779b9) >>> 0),
    growthRng: createRng(((galaxy.seed >>> 0) ^ 0xc2b2ae35) >>> 0),
    events: createEventState(),
    stats: {
      anomaliesFound: 0,
      anomaliesSurveyed: 0,
      surveysStarted: 0
    },
    /* Energy and minerals are held per sector in sector.economy; influence is
       the empire-wide stockpile. `research` is a legacy field kept for old
       saves: science is a per-turn flow now and is never banked there. */
    resources: {
      research: 0,
      influence: CONFIG.startingResources.influence
    },
    /* Set by a colony assault the moment the capital falls. The turn pipeline
       turns it into a defeat, so core combat never has to end a run. */
    capitalLost: false,
    /* Fractional income is carried between turns so 0.25 points per turn pays
       one whole point every four turns. Fractional research is still carried,
       but the whole point is spent as soon as it is produced. Energy and
       mineral carry lives on each sector in sector.carry. */
    resourceCarry: { research: 0, influence: 0 },
    stability: CONFIG.stability.start,
    galaxy: galaxy,
    systems: systems,
    /* Rival powers are generated with the galaxy; their ships live in
       per-sector rivalFleets. Military state owns combat/AI randomness,
       battle reports and the one-line military log. */
    empires: generated.empires || [],
    military: createMilitaryState(galaxy.seed),
    /* Offers on the table between the player and the rival powers, and the
       bookkeeping for them (a serial for the inbox, one cooldown per power).
       Opinion and stances live on empire.relations, not here: a relation is
       the record of how two powers stand, an offer is a question waiting for
       an answer. */
    diplomacy: {
      offers: [],
      offerSerial: 0,
      lastOfferTurn: {},
      /* The last answer to an offer the player made, keyed by empire. It is
         the persistent receipt a toast cannot be: refused, accepted or
         expired, with the clause the power gave. */
      answers: {}
    },
    /* Treaties the player holds with a rival power, keyed by empire id: a
       non-aggression pact, a research agreement, the turn its charts were
       bought and the last turn it traded. A pact is a dated promise, not a
       standing, so it lives beside the relation instead of inside it — the
       opinion record is rebuilt on every goodwill change. */
    pacts: {},
    /* Standing trade agreements. Each entry is a per-turn barter with its own
       source/destination sector routes, last settlement and status. The
       serial keeps ids stable across a cancel and a new signature. */
    trades: [],
    tradeSerial: 0,
    shipSerial: startingFleet.length,
    tech: {
      active: null,
      /* Projects waiting behind the active one. The first entry whose
         prerequisites are met starts on the same turn the previous project
         completes; locked entries wait in place instead of blocking the queue. */
      queue: [],
      progress: TECH_ORDER.reduce(function (map, id) {
        map[id] = 0;
        return map;
      }, {}),
      done: [],
      exclusiveChoice: null
    },
    currentEvent: null,
    endResult: null,
    ui: {
      activeTab: "map",
      mapMode: "galaxy",
      /* Tech tab: the selected category (building / military / trade). The
         final project is pinned below whichever category is open. */
      techCategory: "building",
      /* Empire tab: the open section (my empire / rival powers / trade), the
         rival filter chip and the dedicated dossier that replaced the old
         bottom sheet. The dossier is transient UI and never saved; the open
         section and the filter are preferences and travel with the run. */
      empireTab: "empire",
      empireFilter: "all",
      empireDetail: null,
      empireTrade: null,
      /* A two-tap confirmation for tearing up a ceasefire. Transient UI, never
         saved; the dossier and the rival sheet both read it. */
      diploConfirm: null,
      activeSector: homeSector.id,
      selectedHex: null,
      selectedSystem: null,
      selectedTab: "world",
      /* The population region the region viewer is showing. Kept in the UI
         state so a building order or unlock repaints without losing its place. */
      populationRegionView: { systemId: null, x: 0, y: 0 },
      /* The ship-construction list stays collapsed until the player
         opens the spaceport menu on a colony. */
      spaceportOpen: false,
      shipSelection: [],
      move: null,
      /* While the player is picking a gate-jump lane on the galaxy map, the
         origin hex and selected hull ids are snapshotted here. The sector
         screen is hidden, so the map cannot read the live selection. */
      gateJump: null,
      sheet: null,
      /* Sector map overlays. Patrol coverage and lane landings are on by
         default; charted space is an optional blue wash over every visited
         hex. The VIEW menu toggles all three. */
      mapLayers: {
        charted: false,
        patrol: true,
        landing: true
      },
      /* Galaxy overlays. The trade view draws every sector-to-sector trade
         route and the ledger panel under the ring graph. */
      galaxyLayers: {
        trade: false
      },
      eventResolving: false
    }
  };
}

let state = null; // Created in main.js once every script is loaded.