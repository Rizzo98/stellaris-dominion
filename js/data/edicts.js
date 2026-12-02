/* ============================================================
   EDICTS — standing orders for a colony's population buildings
   An edict is opt-in: a colony with system.edict = null is managed by the
   player exactly as before. Setting an edict hands the population block grid
   to a governor that orders at most one population building per end-turn (or
   opens one population region when the open blocks are full) and keeps the
   Training Center effort split in step with the policy.

   The three edicts differ only in what they want built and where the training
   effort goes:

     - balanced    homes match the population; Training Centers are raised
                   until every specialist job the planet's production
                   buildings ask for has a share, and the effort is split
                   evenly across those pools.
     - industrial  an Engineering School when the colony needs room (the
                   school also grows engineers), a Housing Block when the gap
                   is too large for a school, and one Training Center; every
                   point of training effort becomes an engineer.
     - scientific  the same sequence with an Academia and scientists.

   preferredBuilding: the population building the edict raises when it needs
   housing. null means "homes only" (balanced). A preferred school is only
   built when the pace says the colony needs room: raising one every turn
   stacked housing the population did not need.
   trainingPools: the pools its training effort is spent on. null means
   "follow the production demand" (balanced).

   EDICT_PACES is the shared buying pace: every non-manual policy uses the
   colony's system.edictPace to decide how far ahead the housing forecast
   looks. conservative waits until the homes are already short, standard one
   turn ahead and cautious three turns ahead.

   The policy definitions and the pace lead turns are content. The one numeric
   lever left in CONFIG is economy.edicts.housingBuffer (the spare-home
   cushion), editable in the debug console. The rules live in
   js/core/colony-edicts.js.
   ============================================================ */

const EDICTS = {
  balanced: {
    id: "balanced",
    name: "Balanced",
    label: "BALANCED",
    emoji: "⚖️",
    summary: "Homes match the population; training is shared by every job.",
    description: "Raises a Housing Block when the buying pace says the colony needs room, and Training Centers until every specialist job its production buildings ask for has an equal share of the training effort.",
    preferredBuilding: null,
    trainingPools: null
  },
  industrial: {
    id: "industrial",
    name: "Industrial",
    label: "INDUSTRIAL",
    emoji: "⚙️",
    summary: "Engineering Schools for room and engineers; every training point becomes an engineer.",
    description: "Raises an Engineering School when the buying pace says the colony needs room (the school also grows engineers), a Housing Block when the gap is too large for a school, and a Training Center to retrain workers. Every point of training effort goes to engineers.",
    preferredBuilding: "engineering",
    trainingPools: ["engineer"]
  },
  scientific: {
    id: "scientific",
    name: "Scientific",
    label: "SCIENTIFIC",
    emoji: "🔬",
    summary: "Academia for room and scientists; every training point becomes a scientist.",
    description: "Raises an Academia when the buying pace says the colony needs room (the Academia also grows scientists), a Housing Block when the gap is too large for a school, and a Training Center to retrain workers. Every point of training effort goes to scientists.",
    preferredBuilding: "academia",
    trainingPools: ["scientist"]
  }
};
const EDICT_ORDER = ["balanced", "industrial", "scientific"];

/* The shared buying pace. Every non-manual edict uses the colony's
   system.edictPace; the pace only decides how far ahead the housing forecast
   looks, not which policy is running. leadTurns is the number of population
   growth rolls the governor projects before deciding that a new housing
   building is needed. */
const EDICT_PACES = {
  conservative: {
    id: "conservative",
    name: "Conservative",
    label: "CONSERVATIVE",
    leadTurns: 0,
    summary: "Waits until the homes are already short.",
    description: "Orders a housing building only once the population is already above the homes it has, completed or under construction. The order is the smallest housing building that covers the gap."
  },
  standard: {
    id: "standard",
    name: "Standard",
    label: "STANDARD",
    leadTurns: 1,
    summary: "Buys one turn before the homes run out.",
    description: "Projects one turn of population growth and orders a housing building when that next turn would outgrow the homes. This is the balanced middle setting."
  },
  cautious: {
    id: "cautious",
    name: "Cautious",
    label: "CAUTIOUS",
    leadTurns: 3,
    summary: "Buys three turns before the homes run out.",
    description: "Projects three turns of population growth and orders a housing building well before the roofs are full, leaving time for the construction to finish."
  }
};
const EDICT_PACE_ORDER = ["conservative", "standard", "cautious"];
const EDICT_PACE_DEFAULT = "conservative";

/* The manual choice is not an edict: it is the absence of one. It lives here
   so both the population card and the edict picker describe it the same way. */
const EDICT_MANUAL = {
  id: null,
  name: "Manual",
  label: "MANUAL",
  emoji: "✋",
  summary: "You raise every population building and split the effort yourself.",
  description: "Population blocks stay under your control. The governor orders nothing, ignores the buying pace and leaves the Training Center effort split alone."
};
