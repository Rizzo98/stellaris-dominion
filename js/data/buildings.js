/* ============================================================
   BUILDINGS — structures that occupy a colony slot
   Output, upkeep, worker demand, build cost and build time per type.

   Two families live here:
     - production buildings (BUILDING_ORDER) occupy the planet's building
       slots: Power Plants, Mines, Labs, Embassies and Furnaces.
     - population buildings (POPULATION_BUILDING_ORDER) occupy the parallel
       population blocks opened from the population menu: Housing Blocks,
       Academia, Engineering Schools, Schola Iuris and Theaters, plus the
       Training Center that turns generic workers into specialists. They do not
       consume a production slot.

   Power Plants, Mines and Furnaces are the production facilities. Their four
   levels are shared and live in CONFIG.economy.facilities.levels: a level
   grants one resource output for one worker requirement and needs a minimum
   colony population before it can operate at all. The same table is attached
   to every definition so refits, tooltips and the tech tree read identical
   numbers.

   Strategic minerals (CONFIG.minerals): a level-2 Mine may work one planetary
   deposit instead of the standard minerals line, and a Furnace turns raw
   minerals into a crafted alloy one recipe at a time. Neither one changes the
   standard buildings: a Mine keeps producing minerals until the player picks
   a deposit, and the four existing production buildings are untouched.

   Labs and Embassies are support buildings: they still use the older
   output/perLevel table, need one worker and pay energy upkeep, but they are
   not part of the facility level gate.

   Specializations: every production building declares the specialist it
   wants. An engineer works a Power Plant or Mine (+10% output each), a
   scientist works a Lab (+20% each) and a bureaucrat works an Embassy (+20%
   each). A matching specialist fills a normal crew post and multiplies that
   facility's output; anyone else can still fill the post at the base rate.
   Population buildings decide which specializations the colony grows; the
   Training Center instead supplies training effort the population menu spends
   to retrain generic workers into specialists.

   Levels: every building starts at level 1. A completed Building category
   tech raises the level the building MAY be refitted to (2, 3 and 4). The
   refit is a manual order paid on the colony screen: a tech never upgrades a
   standing building by itself. A facility level also carries a minimum colony
   population: a new building is laid down at the highest unlocked level the
   colony can already crew, and the refit lands on the highest unlocked level
   the colony can already crew. A working building is therefore never promoted
   into a blocked (zero-output) level, a new order never creates one, and a
   supported intermediate level is never held back by a higher gate. The rules
   live in core/colony.js (getBuildingBuildLevel / getBuildingRefitTarget /
   getBuildingRefitPopulationReason).

   Build time: buildTime is the number of turns a level-1 building takes to
   come online. Production buildings take 3, the standard Housing Block 1 and
   every other population building 2. Each extra level adds
   CONFIG.construction.turnsPerLevel (2 by default), and a refit waits the
   difference between its target and current level. A new building laid down
   at an unlocked level already pays for that level's time. The debug console
   edits these values live.
   ============================================================ */

const FACILITY_LEVELS = CONFIG.economy.facilities.levels;

/* Population specializations. 'worker' is the generic pool every colony
   starts with; the other three are grown by their population building. The
   production bonus lives on the building that hires them (specialistBonus),
   so 'for each scientist in a lab' is one data field away from being retuned. */
const SPECIALIZATIONS = {
  worker: {
    id: "worker",
    label: "WORKERS",
    name: "Worker",
    plural: "workers",
    emoji: "👷",
    description: "Generic labour. Fills any post at the base output."
  },
  scientist: {
    id: "scientist",
    label: "SCIENTISTS",
    name: "Scientist",
    plural: "scientists",
    emoji: "🔬",
    description: "Grown by Academia. A Lab gains +20% output for each scientist on its crew."
  },
  engineer: {
    id: "engineer",
    label: "ENGINEERS",
    name: "Engineer",
    plural: "engineers",
    emoji: "⚙️",
    description: "Grown by Engineering Schools. A Power Plant or Mine gains +10% output for each engineer on its crew."
  },
  bureaucrat: {
    id: "bureaucrat",
    label: "BUREAUCRATS",
    name: "Bureaucrat",
    plural: "bureaucrats",
    emoji: "🏛️",
    description: "Grown by Schola Iuris. An Embassy gains +20% output for each bureaucrat on its crew."
  }
};
const SPECIALIZATION_ORDER = ["worker", "scientist", "engineer", "bureaucrat"];

const BUILDINGS = {
  mine: {
    id: "mine",
    name: "Mine",
    emoji: "⛏️",
    desc: "Cuts ore from the crust. Higher levels automate the seams but need a bigger colony to crew them.",
    cost: { minerals: 5 },
    buildTime: 3,
    resource: "minerals",
    facility: true,
    levels: FACILITY_LEVELS,
    maxLevel: 4,
    energyUpkeep: 0,
    workers: FACILITY_LEVELS[0].workers,
    specialization: "engineer",
    specialistBonus: 0.1
  },
  power: {
    id: "power",
    name: "Power Plant",
    emoji: "🏭",
    desc: "Feeds the colony grid. Higher levels are far more efficient per worker.",
    cost: { minerals: 5 },
    buildTime: 3,
    resource: "energy",
    facility: true,
    levels: FACILITY_LEVELS,
    maxLevel: 4,
    energyUpkeep: 0,
    workers: FACILITY_LEVELS[0].workers,
    specialization: "engineer",
    specialistBonus: 0.1
  },
  furnace: {
    id: "furnace",
    name: "Furnace",
    emoji: "🔥",
    desc: "Refines the colony's minerals into crafted alloys. Pick one recipe; every batch eats its inputs.",
    cost: { minerals: 10 },
    buildTime: 3,
    /* A facility so it shares the Mine/Power Plant level table, crew size,
       minimum population and refit curve. It has no standard resource line:
       the crafted batches come from the recipe the player selects
       (getFurnaceBatchRate in core/colony.js). */
    facility: true,
    levels: FACILITY_LEVELS,
    maxLevel: 4,
    energyUpkeep: 2,
    workers: FACILITY_LEVELS[0].workers,
    crafting: true
  },
  lab: {
    id: "lab",
    name: "Lab",
    emoji: "🔬",
    desc: "Turns curious minds into research. Scientists on the crew sharpen every result.",
    cost: { minerals: 8 },
    buildTime: 3,
    output: { research: 2 },
    perLevel: { research: 1 },
    maxLevel: 4,
    energyUpkeep: 1,
    workers: 1,
    specialization: "scientist",
    specialistBonus: 0.2
  },
  embassy: {
    id: "embassy",
    name: "Embassy",
    emoji: "🏛️",
    desc: "A permanent mission to alien powers. Bureaucrats make the paperwork bite.",
    cost: { minerals: 8 },
    buildTime: 3,
    output: { influence: 2 },
    perLevel: { influence: 1 },
    maxLevel: 4,
    energyUpkeep: 2,
    workers: 1,
    specialization: "bureaucrat",
    specialistBonus: 0.2
  },

  /* ---------- population buildings ----------
     Built inside the population menu, in a grid that mirrors the planet's
     open building slots. Housing is now a building output, not a mineral
     investment: each completed block contributes its 'housing' to the colony
     and its growth roll adds one person of its specialization. The Theater is
     the exception: no housing and no population, only happiness. The Training
     Center is the other exception: no housing and no growth roll, but
     'trainingEffort' per turn is spent in the population menu to retrain
     generic workers into scientists, engineers or bureaucrats. */
  housing: {
    id: "housing",
    name: "Housing Block",
    emoji: "🏠",
    desc: "Bunks, kitchens and a roof. The workhorse of colony growth.",
    cost: { minerals: 4 },
    buildTime: 1,
    populationBuilding: true,
    housing: 5,
    specialization: null,
    happiness: 0,
    maxLevel: 1,
    energyUpkeep: 0,
    workers: 0
  },
  academia: {
    id: "academia",
    name: "Academia",
    emoji: "🎓",
    desc: "Lecture halls and laboratories. Grows scientists for the colony's labs.",
    cost: { minerals: 8 },
    buildTime: 2,
    populationBuilding: true,
    housing: 1,
    specialization: "scientist",
    happiness: 0,
    maxLevel: 1,
    energyUpkeep: 0,
    workers: 0
  },
  engineering: {
    id: "engineering",
    name: "Engineering School",
    emoji: "⚙️",
    desc: "Workshops and drafting rooms. Grows engineers for the mines and power plants.",
    cost: { minerals: 8 },
    buildTime: 2,
    populationBuilding: true,
    housing: 2,
    specialization: "engineer",
    happiness: 0,
    maxLevel: 1,
    energyUpkeep: 0,
    workers: 0
  },
  schola: {
    id: "schola",
    name: "Schola Iuris",
    emoji: "⚖️",
    desc: "Law, protocol and ledgers. Grows bureaucrats for the embassies.",
    cost: { minerals: 10 },
    buildTime: 2,
    populationBuilding: true,
    housing: 1,
    specialization: "bureaucrat",
    happiness: 0,
    maxLevel: 1,
    energyUpkeep: 0,
    workers: 0
  },
  training: {
    id: "training",
    name: "Training Center",
    emoji: "🎓",
    desc: "Drill halls for the colony's workforce. Every completed center adds training effort the population menu spends to retrain workers into specialists.",
    cost: { minerals: 8 },
    buildTime: 2,
    populationBuilding: true,
    /* No housing and no growth roll: the effort is the whole output. The
       player splits the colony's total effort across the specialist pools. */
    housing: 0,
    specialization: null,
    happiness: 0,
    trainingEffort: 1,
    maxLevel: 1,
    energyUpkeep: 0,
    workers: 0
  },
  theater: {
    id: "theater",
    name: "Theater",
    emoji: "🎭",
    desc: "A stage, a crowd and a few hours of forgetting. Raises colony happiness.",
    cost: { minerals: 6 },
    buildTime: 2,
    populationBuilding: true,
    housing: 0,
    specialization: null,
    happiness: 10,
    maxLevel: 1,
    energyUpkeep: 0,
    workers: 0
  }
};
const BUILDING_ORDER = ["mine", "power", "lab", "embassy", "furnace"];
const POPULATION_BUILDING_ORDER = ["housing", "academia", "engineering", "schola", "training", "theater"];
