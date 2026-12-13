/* ============================================================
   CONFIG — balance knobs for the whole run
   Starting stockpiles, base yields, colonisation/build costs, the colony
   economy (maintenance formulas, facility levels and population growth),
   stability bands, the galaxy/sector layout, military rules and rival
   empire spawn/raid settings.
   ============================================================ */

const CONFIG = {
  /* Energy and minerals are stockpiled per sector; influence is empire-wide.
     Research is a per-turn flow and is never banked. startingResources seeds
     the home sector's energy and minerals plus the empire's influence; the
     starting research value is kept for save compatibility only. The capital
     also keeps a small baseline yield, and its two starter facilities are
     already online, so a brand-new run can pay its first maintenance bill. */
  startingResources: { energy: 15, minerals: 15, research: 0, influence: 5 },
  baseIncome: { energy: 4, minerals: 4, research: 0, influence: 1 },
  /* Stability is an empire-wide moving average of how its people live. Each
     turn the value keeps a share of what it had and takes the rest from the
     population-weighted happiness of every colony:

       H̄ = Σ(F_i · P_i) / Σ(P_i)
       S' = clamp(drag · S + (1 − drag) · H̄, 0, 100)

     Population is the weight, so a 20-person world pulls four times as hard
     as a 5-person one. With no colony population the value simply holds.
     Event choices, raids and the infrastructure deficit are shocks applied
     on top of the blend, so they fade over the following turns instead of
     resetting the stat. */
  stability: {
    start: 70,
    /* 0.7 keeps most of the value; the remaining 0.3 is the new mood. */
    drag: 0.7,
    /* Presentation threshold: the topbar calls the bar low below this. Low
       stability no longer touches production. */
    lowThreshold: 30,
    energyDeficitPenalty: 2,
    /* Instead, a low bar raises the chance of a civil-unrest card at the end
       of the turn: p = maxChance × ((100 − S) / 100) ^ exponent. It is 0 at
       100 and grows as the bar falls. */
    unrest: {
      maxChance: 0.75,
      exponent: 2
    }
  },
  colonizeCost: { minerals: 10, influence: 3 },
  colonyEnergyUpkeep: 1,
  /* An active research project draws power from the capital sector's grid
     until it completes. Every other upkeep is paid by the sector it sits in. */
  research: { energyUpkeep: 1 },

  /* Long press on the sector map: holding a hex opens the quick-move picker
     for the ships stationed there. delayMs is how long the press must last
     before it counts; slop is how far the finger or mouse may drift before
     the press is read as a scroll instead. */
  hold: { delayMs: 420, slop: 10 },

  /* Trading centers move energy and minerals between sectors. A center only
     works while its sector holds an operational gate; its reach follows the
     galaxy lanes, and a hop that leaves a sector other than the center's own
     needs another operational gate there, so gates relay trade outward.
     baseRoutes is the number of routes a center can run before any tech:
     Trade & Exploration techs raise it to 2, 3 and 4. */
  trade: {
    maxHops: 4,
    maxAmount: 20,
    baseRoutes: 1
  },

  /* Gates spend jump operations. Every operational gate in a sector allows
     baseOps fleet jumps per turn; Gate Throughput techs raise that to
     2, 3 and 4 ops per gate. The counter resets when a new turn begins. */
  gates: {
    baseOps: 1
  },

  /* Tech unlocks never touch an existing asset on their own. A completed
     building tech raises the level a building MAY be refitted to; a
     completed ship tech raises the level a hull MAY be refitted to. Both
     refits are manual orders paid from the sector ledger:
       - a building refit costs buildingCostShare of the building's own
         build cost (a 5 mineral Mine refits for 3),
       - a ship refit costs shipMineralsPerLevel per stat level installed
         and needs an operational spaceport in the ship's sector,
       - an emergency repair costs repairMineralsPerHull per hull point
         restored (minimum 1) and needs the same spaceport. */
  upgrades: {
    buildingCostShare: 0.5,
    shipMineralsPerLevel: 1,
    repairMineralsPerHull: 0.5
  },
  /* Construction is a timed order, not an instant purchase that appears on
     the next end-turn. Every building and orbital structure declares its own
     base build time in its data file (BUILDINGS.<type>.buildTime and
     STRUCTURE_TYPES.<type>.buildTime). A building's level 2 and above add
     turnsPerLevel to that base, and a refit waits the difference between the
     level it reaches and the level it leaves: with the default 2, a level-1
     Mine promoted straight to level 3 takes 2 × 2 = 4 turns. The debug
     console edits this value and every per-item base time live.
     An order stores the turn it becomes online in readyTurn; core/turn.js
     completes it when that turn begins. The building keeps working at its old
     level while a refit is in progress. */
  construction: {
    turnsPerLevel: 2
  },
  /* Planet size is rolled when the galaxy is generated. The standard slots
     are open from the moment the planet is colonised. A planet also has a
     10% chance of one locked bonus slot and a 5% chance of two; bonus slots
     are opened in order by paying energy and minerals. */
  planetSlots: {
    sizes: [
      { id: "small", name: "Small", slots: 3, weight: 25 },
      { id: "medium", name: "Medium", slots: 4, weight: 50 },
      { id: "large", name: "Large", slots: 6, weight: 25 }
    ],
    bonus: {
      oneChance: 0.10,
      twoChance: 0.05,
      max: 2
    },
    unlockCost: { energy: 5, minerals: 8 }
  },
  /* ---------- colony economy ----------
     Population (P) is split into four specializations and housed by the
     population buildings the player raises inside the population menu. The
     formulas below are intentionally the only place the balance lives;
     core/colony-economy.js reads them.

       E_required = P ^ energyExponent
       housing    = Σ housing of every completed population building
       H_deficit  = max(0, P - housing)
       h          = H_deficit / P
       G          = E_spent / E_required
       F          = clamp(F_max × min(1, G) × max(0, 1 − h) + theaterBonus,
                         0, F_max)
       overE      = max(0, E_spent / E_required − 1)
       M          = 1 + (overE / (maxPercent/100 − 1)) × (growthMultiplierMax − 1)
       X          = P × baseGrowthRate × (F / F_max) × M

     X is the EXPECTED number of new people next turn. Each completed
     population building rolls its own share of X: its housing divided by the
     colony's total housing. The roll is a bag of samplingBagSize units drawn
     without replacement, one bag per building, refilled when that building
     adds a person. A building that rolls a success adds one person of its own
     specialization (Housing Block → generic workers, Academia → scientists,
     Engineering School → engineers, Schola Iuris → bureaucrats). Whole
     expected people above 1 are guaranteed, with the remainder rolled.

     Energy maintenance is the only standing percentage: 100% satisfies
     happiness, extra energy up to maxPercent adds the growth multiplier. The
     sector ledger caps the actual spend, so an under-funded colony loses
     fulfillment and growth bonus instead of running a negative balance.
     Housing investment no longer exists; minerals pay for population
     buildings, and the buildings decide housing and specialization.

     Training is separate from growth. A completed Training Center adds its
     own trainingEffort (1) to the colony every turn; the player splits that
     effort across the three specialist pools in the Distribution tab. Each
     assigned point advances its pool by one per end-turn, and every
     effortPerPromotion points retrain one generic worker into that specialist.
     Effort is capacity, not a stockpile: unassigned points idle, progress
     never decays and training pauses while the colony has no worker left.

     A new colony starts at startingPopulation.colony and opens with the
     population buildings in startingPopulationBuildings already standing. The
     capital starts at startingPopulation.home and opens with
     startingFacilities already built, in slot order. Those are ordinary
     level-1 buildings: they still need a crew and the level-1 population
     gate. All of it is part of the same central balance block. */
  economy: {
    startingPopulation: { home: 3, colony: 5 },
    /* Built on the capital before the first turn, in slot order. With the
       default round-robin auto strategy the opening 3 workers split 2/1
       across the Power Plant and Mine. */
    startingFacilities: [
      { type: "power", level: 1 },
      { type: "mine", level: 1 }
    ],
    /* Population buildings placed in the first population blocks of every new
       colony (capital included). One Housing Block houses the opening 3–5
       people, so a fresh world starts at full housing and can grow. */
    startingPopulationBuildings: ["housing"],
    /* Population blocks live on an endless grid of 2 x 2 regions. Region
       (0,0) is always open; every other region is opened by paying minerals.
       The price grows exponentially with the region's Chebyshev distance from
       the origin:

         cost = unlockBaseMinerals × unlockGrowth ^ (distance − 1)

       A region's terrain multiplies the housing of the listed population
       buildings (["*"] means every building). The Theater has no housing, so
       an archipelago boosts its happiness instead. New regions draw a type
       from these weights; the home region and regions migrated from an older
       save are plain. */
    populationRegions: {
      unlockBaseMinerals: 10,
      unlockGrowth: 1.6,
      types: [
        {
          id: "plain",
          label: "Plain",
          emoji: "🌾",
          weight: 50,
          description: "Open farmland. Every population building houses 10% more people.",
          housingBonus: 0.10,
          housingBuildings: ["*"],
          happinessBonus: 0,
          happinessBuildings: []
        },
        {
          id: "mountains",
          label: "Mountains",
          emoji: "⛰️",
          weight: 25,
          description: "High valleys. Engineering Schools and Academia house 10% more people.",
          housingBonus: 0.10,
          housingBuildings: ["engineering", "academia"],
          happinessBonus: 0,
          happinessBuildings: []
        },
        {
          id: "archipelago",
          label: "Archipelago",
          emoji: "🏝️",
          weight: 25,
          description: "Island chains. Schola Iuris houses 10% more people and Theaters add 10% more happiness.",
          housingBonus: 0.10,
          housingBuildings: ["schola"],
          happinessBonus: 0.10,
          happinessBuildings: ["theater"]
        }
      ]
    },
    population: {
      baseGrowthRate: 0.05,
      energyExponent: 1.1,
      happinessMax: 100,
      /* One bag per population building, drawn without replacement. */
      samplingBagSize: 100
    },
    /* Training effort needed to retrain one generic worker into a specialist.
       The effort itself comes from each completed Training Center's
       trainingEffort field (1 by default). */
    training: {
      effortPerPromotion: 10
    },
    /* Colony edicts automate population buildings. The governor runs at the
       end of every turn for a colony whose edict is set; see
       js/data/edicts.js for the three policies and js/core/colony-edicts.js
       for the rules. housingBuffer is how many spare homes it keeps in front
       of the population: 0 builds only when the population is already above
       the capacity, 1 keeps one place open for the next growth roll. */
    edicts: {
      housingBuffer: 0
    },
    /* UI copy only: the formula produces the number, the tier names it. */
    happinessTiers: [
      { id: "flourishing", label: "FLOURISHING", min: 90 },
      { id: "content", label: "CONTENT", min: 70 },
      { id: "strained", label: "STRAINED", min: 40 },
      { id: "unhappy", label: "UNHAPPY", min: 10 },
      { id: "miserable", label: "MISERABLE", min: 0 }
    ],
    maintenance: {
      minPercent: 0,
      maxPercent: 200,
      stepPercent: 10,
      growthMultiplierMax: 2,
      defaultEnergyPercent: 100
    },
    /* Automatic workforce distribution. Round robin hands one worker to
       each eligible facility in turn, so 3 people across two 4-worker
       facilities split 2/1. Greedy fills the earliest facility slots first,
       giving 3/0 in the same colony. Explicit orders still win; clearing
       them returns the colony to the selected strategy. */
    workforce: {
      defaultStrategy: "roundRobin",
      strategies: [
        { id: "roundRobin", label: "ROUND ROBIN", description: "Share workers across every eligible facility, one at a time." },
        { id: "greedy", label: "GREEDY", description: "Fill the earliest facility slots first." }
      ]
    },
    /* Shared by Power Plants and Mines. Level 1 output 8 for 4 workers and a
       minimum colony population of 3, which is the capital's opening size.
       A facility cannot operate below its minimum population; partial
       crews still scale output. */
    facilities: {
      levels: [
        { level: 1, name: "Primitive", minPopulation: 3, workers: 4, output: 8 },
        { level: 2, name: "Industrial", minPopulation: 15, workers: 6, output: 16 },
        { level: 3, name: "Advanced", minPopulation: 40, workers: 9, output: 32 },
        { level: 4, name: "Megastructural", minPopulation: 100, workers: 14, output: 64 }
      ]
    }
  },
  swipeThreshold: 88,
  turnTickMs: 620,

  /* Military rules shared by player patrols, strongholds and the AI.
     A patrolling corvette keeps a station: when a hostile ship enters its
     radius it flies onto that hex, fights there like any in-hex unit and
     returns when the fight ends. A stronghold is a static defender that
     genuinely fires across radius 2. Ships trade fire in their own hex even
     when not patrolling. Patrol coverage also blocks colony raids in its
     hexes; the zone stays on the station while the hull is away. */
  military: {
    patrolRadius: 1,
    repairPerTurn: 2,
    strongholdRepairPerTurn: 1,
    salvagePerShip: 2,
    salvagePerStronghold: 6,
    logLimit: 16
  },

  /* Colony sieges. A colony is not a combat unit: it is a target a hostile
     fleet presses once it holds the colony hex and no friendly patrol or
     stronghold covers it. Every besieging hull adds one progress point a turn,
     progress decays when the fleet leaves, and the colony changes hands when
     progress reaches its defence. Defence is flat for a rival world and grows
     with population for a player colony, so a crowded capital is the hardest
     target on the map. A covering patrol or stronghold lifts the siege
     outright, which is the same rule raids have always used. */
  siege: {
    enabled: true,
    baseDefense: 6,
    populationDefensePer: 8,
    maxPopulationDefense: 6,
    rivalRingDefense: 1,
    maxHullsCounted: 3,
    lootPerTurn: 3,
    stabilityPerTurn: 1,
    attritionShare: 0.5,
    populationLossPerAttrition: 1,
    capturedPopulationShare: 0.5,
    minCapturedPopulation: 2,
    retreatDecay: 1,
    /* Turn false to make every resolution raze the colony instead of
       changing hands. Razing leaves an unclaimed system behind. */
    captureEnabled: true
  },

  /* Rival empires are seeded with the galaxy. Each ring gets at least one
     spawn while the map is large enough; deeper rings produce stronger
     powers so the player meets a difficulty curve outward from the core.
     Rivals grow through a small state machine (see js/core/rival-ai.js).
     Only an empire's own sector is colonised, but its raiders can cross
     lanes toward nearby player space. */
  rivals: {
    enabled: true,
    minCount: 5,
    maxCount: 7,
    onePerRing: true,
    raidMinTurn: 4,
    raidLaneRange: 2,
    maxConcurrentRaids: 2,
    stateMinTurns: 2,
    stateMaxTurns: 4,
    /* How a power picks its posture. Every posture is scored as a 0..1
       utility (see getRivalStateUtilities) and the softmax below turns those
       scores into odds, so a better option is likelier but never certain.
       Lower temperature = it commits to its best option; higher = it spreads
       itself across the options. */
    softmax: 0.22,
    /* A posting decision of its own: how far a hostile fleet must be from the
       home sector before the empire counts it as a threat. */
    threatLaneRange: 1,
    /* The weights behind each utility. They are the whole tuning surface of
       the state machine: raise a row and that posture wins more often. */
    weights: {
      grow: { base: 0.30, ships: 0.35, colonize: 0.30, bias: 0.10 },
      patrol: { base: 0.25, threat: 0.50, fleet: 0.15 },
      fortify: { base: 0.20, need: 0.35, threat: 0.30, ring: 0.15 },
      raid: { base: 0.55, target: 0.45, near: 1.35, campaign: 1.2, threatDamp: 0.6, grudge: 0.35 },
      regroup: { base: 0.20, damage: 0.50, wear: 0.15 }
    },
    /* Raids are a per-empire budget, not a global one: a power keeps one
       group in the field, must wait out the cooldown after it comes home, and
       cannot stay out raiding past raidMaxTurns unless a siege is under way. */
    raidCooldown: 3,
    raidMaxTurns: 10,
    /* A raid that is losing its fight withdraws: a group below this share of
       its hulls facing more firepower than it can answer, or a single hull
       below the second number. */
    retreatHull: 0.5,
    retreatSolo: 0.25,
    retreatRatio: 0.7,
    /* Memory: every hull lost to a power is remembered, and the grudge fades
       by this share each turn. Four remembered hulls are a full grudge. */
    grudgeDecay: 0.94,
    grudgeSpan: 4,
    grudgeRaid: 0.8,
    grudgeWar: 0.5,
    /* One stronghold is the opening posture; an outer power holds more of the
       approaches as it grows. */
    strongholdCap: 1,
    strongholdPerRing: 0.5,
    /* Colonists move outward one hex ring at a time from a world the power
       already holds, so its territory grows as a shape rather than as dots. */
    colonyReach: 4,
    /* A rival runs no research tree: it banks an abstract research income and
       buys tiers with it. A tier raises the refits on every hull the power
       owns, and at destroyerLevel it fields destroyers. Ring-3 powers start
       one tier ahead, so the outward difficulty curve survives the new ships:
       a power left alone for thirty turns arrives with a modern fleet instead
       of the corvettes it opened with. */
    tech: {
      enabled: true,
      /* Research a power banks each turn: base + per colony + per ring. */
      researchBase: 0.8,
      researchPerColony: 0.5,
      researchPerRing: 0.2,
      /* The first tier costs this much banked research; every later tier costs
         costGrowth times the one before. */
      firstCost: 6,
      costGrowth: 1.7,
      /* A power at or beyond this ring opens the game one tier ahead. */
      startRing: 3,
      /* The tier at which the destroyer joins its fleet. */
      destroyerLevel: 3
    },
    /* Orbital works beyond the stronghold line. A spaceport lets a power lay
       hulls down and repair at the front instead of only at its capital; a
       gate is a corridor, extending its raid reach by one lane. A power builds
       a yard first, then a gate once it holds enough ground. */
    works: {
      enabled: true,
      /* Chance per turn that a power under its quota raises the next work. */
      chance: 0.5,
      /* No yard before this turn, and no gate before this one. */
      spaceportTurn: 6,
      gateTurn: 12,
      /* Colonies a power needs before a gate is worth laying. */
      gateColonies: 2
    }
  },

  /* War between powers, not only between a power and the player. A rival
     looks one raid reach away for a neighbour it thinks it can beat, declares
     war when its mood and the odds agree, presses a neighbouring colony, and
     makes peace once the campaign has stalled. Raise declareChance for a
     bloodier galaxy or turn enabled off to return to player-only raids. */
  war: {
    enabled: true,
    /* No power attacks another before this turn: the opening is about
       settling, not about a war the player cannot influence yet. */
    minTurn: 7,
    /* Chance per empire per turn that a good opportunity becomes a war. */
    declareChance: 0.14,
    /* Turns one empire waits after declaring before it looks again. */
    declareCooldown: 8,
    /* Wars one empire fights against other rivals at the same time. Wars
       against the player are not counted: they are the standing default. */
    maxConcurrent: 1,
    /* Fleet power the aggressor needs, as a share of the defender's, before
       the roll is worth making. Below 1 it will attack a stronger neighbour. */
    minFleetRatio: 0.85,
    /* Opinion a declaration writes on both sides. */
    opinionDeclare: -45,
    /* A war older than this may end in peace when the roll lands. */
    peaceAfterTurns: 18,
    peaceChance: 0.3,
    opinionPeace: -10,
    /* A power that has made peace with the player — a ceasefire, or the quiet
       that follows one — takes the war up again once goodwill has run out,
       unless a non-aggression pact binds it. Without this a ceasefire would be
       a permanent off-switch, and no treaty would be worth signing. */
    redeclare: true,
    redeclareOpinion: 0,
    redeclareChance: 0.5
  },

  /* Diplomacy between the player and the rival powers: offers, opinion and
     alliances. A power's opinion of the player drifts toward the baseline
     each turn, rises while the two share an enemy, and falls when the player
     ignores an offer. A ceasefire is decided by how badly the war is going
     (getEmpireWarWeariness), not by opinion: beat a power and it will talk.
     An alliance is a plain opinion bar, so it is earned over time and it
     carries obligations — the ally answers whoever is pressing the player,
     and the player enters the ally's wars the moment the pact is signed. */
  diplomacy: {
    enabled: true,
    /* Turns an offer stays in the inbox before it lapses unanswered. */
    offerTurns: 3,
    /* Offers the player may hold in the inbox at once. */
    maxOffers: 4,
    /* Turns a power waits before it offers the player anything again. */
    offerCooldown: 6,
    /* Chance per power per turn that a willing rival sends an offer. */
    offerChance: 0.16,
    /* Opinion is pulled this many points a turn toward the baseline. */
    opinionBaseline: 0,
    opinionDrift: 1,
    /* Opinion per turn while both sides are at war with the same power. */
    opinionCommonEnemy: 4,
    /* Opinion per turn while the two are allied. */
    opinionAlly: 2,
    /* Goodwill stops climbing here, so an old friendship cannot outrun a
       fresh insult and a long alliance is not permanently unbreakable. */
    opinionCeiling: 60,
    /* A ceasefire starts at this chance and rises with war weariness. */
    peaceChance: 0.15,
    peaceWeariness: 0.75,
    /* Hulls lost, per point of weariness. */
    wearinessPerLoss: 0.1,
    /* Player power divided by the power's own. At or above the first ratio,
       with its capital under a player siege, the power sees no path to
       victory and accepts a ceasefire outright. The second ratio is enough
       on its own: a fleet this much larger cannot be beaten. */
    peaceHopelessRatio: 1.5,
    peaceOverwhelmingRatio: 2.5,
    /* Opinion an alliance needs, before the archetype's own bias. */
    allyMinOpinion: 25,
    /* Below this opinion a rival dissolves the alliance on its own. */
    allyBreakOpinion: 5,
    /* An ally joins a war against whoever is pressing the player above this. */
    allyJoinWarOpinion: 15,
    /* Turns a raid counts as "still pressing" for mutual defence. */
    pressWindowTurns: 10,
    /* Opinion written when a ceasefire is signed: the relief is mutual. */
    opinionCeasefire: 15,
    /* Opinion a power loses when the player tears up a ceasefire. */
    opinionCeasefireBroken: -30,
    /* Opinion written when an alliance is signed, broken, refused or ignored. */
    opinionAlliance: 10,
    opinionAllianceBroken: -20,
    opinionRefused: -8,
    opinionIgnored: -5,
    /* Shared vision: an ally's holdings are charted for the player. */
    sharedVision: true,
    /* Allied patrols and strongholds cover each other's colonies. */
    allyDefense: true
  },

  /* Commerce and treaties. A trade is a standing agreement: energy and
     minerals are the only goods on the table, in either direction, and the
     quote on the sheet is the answer at signing. The first shipment waits for
     the next end turn, then repeats until either side cancels. Both goods are
     sector-locked, so each leg has a source and destination route on both
     sides; the player edits theirs and the AI chooses its own. The power
     prices its goods from a base price and an archetype appetite, then asks a
     margin that goodwill walks down. Treaties are offers, like a ceasefire: a
     non-aggression pact keeps the war from coming back for napTurns, a research
     agreement adds researchBonus to the empire's research for researchTurns,
     and a power's star charts are sold sector by sector for a high price in ore. */
  exchange: {
    enabled: true,
    /* Value points per unit. War material is cheap; science and diplomatic
       backing are not. */
    price: { minerals: 1, energy: 1, research: 3, influence: 6 },
    /* How much a power wants each good relative to the base price. It reads
       in both directions: a builder's appetite for ore is why it pays well
       for minerals and why it demands more for its own science. */
    appetite: {
      marauder: { minerals: 1, energy: 1.4, research: 0.85, influence: 0.9 },
      builder: { minerals: 1.4, energy: 0.9, research: 1.25, influence: 1.1 },
      opportunist: { minerals: 1.15, energy: 1.1, research: 1, influence: 1 }
    },
    /* The premium a power asks on top of the value it gives up. Goodwill
       walks it down to marginFloor and no further. */
    margin: 1.4,
    marginFloor: 1.05,
    marginOpinion: 40,
    /* Units of one resource in a single deal, and the turns a power waits
       before it will trade with the player again. */
    maxAmount: 30,
    cooldown: 8,
    /* Consecutive missed shipments a standing agreement tolerates before the
       power cancels it. One missed turn is a route problem; three is a dead
       contract. */
    graceTurns: 3,
    /* Opinion below which a power will not trade at all. */
    minOpinion: -20,
    /* A power's charts: one sector at a time, paid in minerals. Deliberately
       high: a charted sector is a whole pocket of the galaxy, not one world. */
    chartsCostPerSector: 100,
    chartsMinOpinion: 0,
    /* A non-aggression pact binds both sides for this many turns. */
    napTurns: 20,
    napMinOpinion: 10,
    /* A research agreement runs this long and adds this share of the
       empire's own research output. */
    researchTurns: 20,
    researchMinOpinion: 20,
    researchBonus: 0.25,
    /* Opinion written by each act. */
    opinionTrade: 3,
    opinionCharts: 5,
    opinionNap: 8,
    opinionNapBroken: -25,
    opinionResearch: 6,
    opinionResearchBroken: -12
  },

  /* Encounter cards are paced, not drawn every turn. The opening card lands
     on openingTurn; after that one card is due every 'interval' turns.
     intervalRamp can accelerate the deck later, for example
     [{ fromTurn: 20, interval: 2 }]. minInterval/maxInterval clamp the result. */
  events: {
    openingTurn: 1,
    interval: 3,
    minInterval: 1,
    maxInterval: 12,
    intervalRamp: []
  },

  /* Survey sites are seeded onto empty sector hexes at generation time and
     stay hidden under fog until a ship charts the hex. Outer rings are a
     little richer: chance = chancePerSector + ring * ringChanceBonus. */
  anomalies: {
    enabled: true,
    homeSites: 1,
    chancePerSector: 0.5,
    ringChanceBonus: 0.05,
    maxChance: 0.85,
    maxPerSector: 2
  },

  /* One sector is a 4 x 6 hex rectangle: 24 cells, matching the original
     single-sector map. The home capital and the fallback entry hex sit at
     entryRow/entryCol; lane landings are derived per neighbour. */
  sector: {
    rows: 4,
    cols: 6,
    entryRow: 2,
    entryCol: 3,
    hexSize: 34.5,
    hexRowGap: 54,
    mapWidth: 392,
    mapPaddingTop: 24,
    mapPaddingBottom: 24
  },

  /* The galaxy is a sequence of rings around the home core. The core links
     to 4-6 ring-one sectors; every ring grows by ringGrowth sectors, and
     each sector connects inward, outward and around its own ring. Parent
     links and short ring shortcuts are seeded; each sector map gets its own
     derived seed. Every run starts from this seed (or the start-screen one). */
  galaxy: {
    seed: 20261112,
    /* A gate jump burns this much energy per fleet, before the fleet leaves. */
    jumpEnergyCost: 2,
    outerRings: 4,
    ringOneMin: 4,
    ringOneMax: 6,
    ringGrowth: 2,
    parentWindow: 2,
    ringShortcutsMin: 0,
    ringShortcutsMax: 1,
    minSystems: 4,
    maxSystems: 6,
    /* Circular rings on a map larger than the mobile viewport. The radius
       curve spreads the inner rings out and packs the rim: gaps shrink as
       you move outward, so the core and first rings read as "zoomed in".
       The stage scrolls both axes to reach the rest. */
    layout: {
      width: 700,
      height: 720,
      centerX: 350,
      centerY: 350,
      innerRadius: 104,
      outerRadius: 308,
      radiusCurve: 0.6
    }
  },

  /* Strategic minerals. The standard minerals yield stays exactly as it is:
     a Mine only leaves it when the player picks a deposit by hand.

     Raw minerals — Iridium, Niobium, Voidite and Exonite, in order of rarity —
     are geology, not a building output. Every planet rolls its own deposit
     list: between depositsMin and depositsMax types are chosen by 'weight',
     and each chosen type carries an efficiency between its own minEfficiency
     and maxEfficiency (rounded to efficiencyStep), so a rich world yields
     more of it per turn. A Mine can only work a deposit from mineMinLevel
     upward, and it then produces that mineral instead of the standard line:

         output = level output × crew ratio × specialist multiplier × efficiency

     Crafted minerals — Lumite, Voidium and Xenite — are made by a Furnace,
     which runs one 'recipe' at a time. Every batch consumes the recipe's
     inputs and returns 'output' units of the mineral, at
     furnaceBatchesPerLevel × building level × crew ratio × specialist
     multiplier batches per turn. Whole batches are banked in the sector, so
     a partially staffed Furnace pays a batch every few turns instead of
     losing the fraction.

     Both kinds live in the sector ledger beside energy and minerals, so a
     frontier world needs a trading center just like the standard stock. */
  minerals: {
    /* The first level of a Mine that may work a deposit instead of the
       standard minerals line. Lower levels keep producing minerals. */
    mineMinLevel: 2,
    /* Deposits per planet. One is guaranteed so no world is barren, and the
       two rare slots keep a colony to one or two lucrative minerals. */
    depositsMin: 1,
    depositsMax: 2,
    /* Crafted units per Furnace level per turn at a full crew. */
    furnaceBatchesPerLevel: 1,
    /* Efficiency is rolled in clean steps, so 30% stays 30% wherever the
       number is printed. */
    efficiencyStep: 0.05,
    types: [
      {
        id: "iridium",
        name: "Iridium",
        emoji: "💠",
        kind: "raw",
        weight: 40,
        minEfficiency: 0.4,
        maxEfficiency: 0.75,
        description: "A dense catalytic metal, the most common deposit in charted space."
      },
      {
        id: "niobium",
        name: "Niobium",
        emoji: "🔩",
        kind: "raw",
        weight: 30,
        minEfficiency: 0.3,
        maxEfficiency: 0.6,
        description: "A tough alloying metal. Common, but rarely generous."
      },
      {
        id: "voidite",
        name: "Voidite",
        emoji: "🌑",
        kind: "raw",
        weight: 20,
        minEfficiency: 0.2,
        maxEfficiency: 0.45,
        description: "Dark ore that drinks light. Thin lodes are the norm."
      },
      {
        id: "exonite",
        name: "Exonite",
        emoji: "☄️",
        kind: "raw",
        weight: 10,
        minEfficiency: 0.15,
        maxEfficiency: 0.35,
        description: "Comet-forged crystal. The rarest deposit on any world."
      },
      {
        id: "lumite",
        name: "Lumite",
        emoji: "✨",
        kind: "crafted",
        recipe: { iridium: 2, niobium: 1 },
        output: 1,
        description: "A radiant alloy. One batch takes 2 Iridium and 1 Niobium."
      },
      {
        id: "voidium",
        name: "Voidium",
        emoji: "🌌",
        kind: "crafted",
        recipe: { niobium: 1, voidite: 1 },
        output: 1,
        description: "Metal folded around a pocket of nothing. 1 Niobium and 1 Voidite."
      },
      {
        id: "xenite",
        name: "Xenite",
        emoji: "🔮",
        kind: "crafted",
        recipe: { exonite: 1, voidite: 1, niobium: 1 },
        output: 1,
        description: "An alien lattice: 1 Exonite, 1 Voidite and 1 Niobium."
      }
    ]
  }
};