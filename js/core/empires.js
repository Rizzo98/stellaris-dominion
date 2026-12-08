/* ============================================================
   EMPIRES — rival power spawning, lookups and presence
   Rival powers are created with the galaxy (see core/galaxy.js) so the
   same seed always places the same empires. Their tier is their galaxy
   ring: ring 1 is a small near-core neighbour, ring 4 is a rim power.
   Their ships live in sector.rivalFleets, separate from the player's
   sector.fleets. Their colonies are uncolonised systems flagged with
   system.owner, so the player's economy never counts them.
   ============================================================ */

function createRivalShip(empire, patrol) {
  empire.shipSerial += 1;
  return createShip("corvette", {
    id: "rival-" + empire.id + "-" + empire.shipSerial,
    name: empire.short + " Corvette " + empire.shipSerial,
    owner: empire.id,
    patrol: !!patrol
  });
}

function createRivalEmpires(seed, sectors, systems) {
  const cfg = CONFIG.rivals || {};
  if (cfg.enabled === false) return [];

  const rng = createRng((seed ^ 0x27d4eb2d) >>> 0);
  const pool = rngShuffle(rng, RIVAL_EMPIRE_POOL);
  const wanted = Math.max(0, rngInt(rng, cfg.minCount == null ? 5 : cfg.minCount,
    cfg.maxCount == null ? 7 : cfg.maxCount));
  if (!wanted) return [];

  const byRing = {};
  sectors.forEach(function (sector) {
    if (sector.home || sector.ring <= 0) return;
    if (!byRing[sector.ring]) byRing[sector.ring] = [];
    byRing[sector.ring].push(sector);
  });
  Object.keys(byRing).forEach(function (ring) {
    byRing[ring] = rngShuffle(rng, byRing[ring]);
  });

  const chosen = [];
  const taken = new Set();

  /* One empire per ring first: this guarantees that the player can meet a
     weaker power before the rim powers, no matter how the seed rolls. */
  if (cfg.onePerRing !== false) {
    Object.keys(byRing).map(Number).sort(function (a, b) { return a - b; }).forEach(function (ring) {
      if (chosen.length >= wanted) return;
      const sector = byRing[ring].shift();
      if (!sector) return;
      chosen.push(sector);
      taken.add(sector.id);
    });
  }

  const rest = [];
  sectors.forEach(function (sector) {
    if (sector.home || sector.ring <= 0 || taken.has(sector.id)) return;
    rest.push(sector);
  });
  rngShuffle(rng, rest).forEach(function (sector) {
    if (chosen.length >= wanted) return;
    chosen.push(sector);
    taken.add(sector.id);
  });

  const empires = [];
  chosen.forEach(function (sector) {
    if (empires.length >= wanted) return;
    const candidates = systems.filter(function (system) {
      return system.sectorId === sector.id && !system.owner;
    });
    if (!candidates.length) return;
    const capital = rngShuffle(rng, candidates)[0];
    const profile = pool[empires.length % pool.length];
    const archetype = RIVAL_ARCHETYPES[profile.archetype] || RIVAL_ARCHETYPES.opportunist;
    const ring = sector.ring;

    const empire = {
      id: "emp-" + (empires.length + 1),
      name: profile.name,
      short: profile.name.split(" ")[0],
      emoji: profile.emoji,
      color: profile.color,
      archetype: archetype.id,
      ring: ring,
      tier: ring,
      sectorId: sector.id,
      capitalSystemId: capital.id,
      capitalKey: hexKey(capital.row, capital.col),
      systems: [capital.id],
      minerals: 4 + ring * 2,
      fleetCap: 2 + ring + (archetype.fleetCapBonus || 0),
      colonyCap: 1 + Math.ceil(ring / 2) + (archetype.colonyCapBonus || 0),
      aggression: clamp((0.18 + ring * 0.09) * (archetype.aggressionMult || 1), 0.08, 0.95),
      stateId: "patrol",
      stateTurns: 2 + rngInt(rng, 0, 1),
      stateSinceTurn: 1,
      shipSerial: 0,
      active: true,
      met: false,
      discoveredTurn: null,
      contactTurn: null,
      raidStartedTurn: null,
      raidTargetSectorId: null,
      lastAction: "Established a foothold in " + sector.name,
      lastActionTurn: 1,
      /* Diplomacy starts with the player as the standing enemy, exactly as the
         game behaved before relations existed. Rivals stay neutral toward each
         other until one declares war. */
      relations: { player: { stance: "war", opinion: -20, sinceTurn: 1 } },
      memory: { lossesBy: {}, lastOutcome: null },
      lastDecision: null,
      /* The rival this power is currently campaigning against, and the turn it
         last declared war on anyone. Both are diplomacy state, not fleet
         state, and both travel with the save. */
      campaign: null,
      warDeclaredTurn: null,
      stats: {
        battles: 0,
        kills: 0,
        losses: 0,
        raids: 0,
        shipsBuilt: 0,
        coloniesFounded: 1,
        coloniesCaptured: 0,
        coloniesLost: 0
      }
    };

    capital.owner = empire.id;
    capital.rivalSinceTurn = 1;
    capital.rivalCapital = true;

    /* Every ring adds one opening corvette, so a rim power always starts
       with a larger fleet than an inner-ring neighbour. */
    const startingCorvettes = 1 + ring;
    for (let i = 0; i < startingCorvettes; i += 1) {
      const ship = createRivalShip(empire, true);
      sector.rivalFleets[empire.capitalKey] = (sector.rivalFleets[empire.capitalKey] || []).concat(ship);
    }

    /* Deeper rings open the game with a static defence over their entry
       lane. Near-core powers have to build one first. */
    if (ring >= 3) {
      const entryKey = hexKey(sector.entryRow, sector.entryCol);
      if (!sector.structures[entryKey]) {
        sector.structures[entryKey] = {
          type: "stronghold",
          owner: empire.id,
          underConstruction: false,
          startedTurn: 1,
          hull: STRUCTURE_TYPES.stronghold.hull
        };
      }
    }

    empires.push(empire);
  });

  return empires;
}

/* ---------- lookups ---------- */

function getEmpire(id) {
  if (!id || !state || !state.empires) return null;
  return state.empires.find(function (empire) { return empire.id === id; }) || null;
}

function getEmpireForSystem(system) {
  return system && system.owner ? getEmpire(system.owner) : null;
}

function getPlayerEmpire() {
  return PLAYER_EMPIRE;
}

/* A colony is a player-owned colonised system (no owner field) or a rival
   system carrying an empire id. Rivals never set system.colonized, so both
   checks are needed before a map or galaxy view may call a system a colony. */
function isColonySystem(system) {
  return !!system && (system.colonized === true || !!system.owner);
}

function getSystemColonyEmpire(system) {
  if (!isColonySystem(system)) return null;
  if (system.owner && system.owner !== "player") return getEmpire(system.owner);
  return getPlayerEmpire();
}

/* One entry per empire holding a colony in a sector, with its colony count.
   The player is a normal owner so the galaxy map can colour the home cluster
   the same way it colours a rival's. The list is ordered by colony count,
   then the player, then empire id, which keeps ring segments deterministic. */
function getSectorColonyOwners(sectorId) {
  const found = {};
  if (!state || !state.systems) return [];
  state.systems.forEach(function (system) {
    if (system.sectorId !== sectorId || !isColonySystem(system)) return;
    const empire = getSystemColonyEmpire(system);
    if (!empire) return;
    if (!found[empire.id]) found[empire.id] = { empire: empire, colonies: 0 };
    found[empire.id].colonies += 1;
  });
  return Object.keys(found).map(function (id) { return found[id]; }).sort(function (a, b) {
    if (a.colonies !== b.colonies) return b.colonies - a.colonies;
    if (a.empire.id === "player") return -1;
    if (b.empire.id === "player") return 1;
    return a.empire.id.localeCompare(b.empire.id);
  });
}

/* Every colony owner the player has actually charted. The galaxy legend uses
   this so an uncharted rival can never leak its name or colour through the
   legend. Player colonies are always charted by definition. */
function getKnownColonyOwners() {
  const found = {};
  if (!state || !state.galaxy) return [];
  state.galaxy.sectors.forEach(function (sector) {
    if (!sectorHasCharts(sector)) return;
    getSectorColonyOwners(sector.id).forEach(function (owner) {
      if (!found[owner.empire.id]) {
        found[owner.empire.id] = { empire: owner.empire, colonies: 0, sectors: 0 };
      }
      found[owner.empire.id].colonies += owner.colonies;
      found[owner.empire.id].sectors += 1;
    });
  });
  return Object.keys(found).map(function (id) { return found[id]; }).sort(function (a, b) {
    if (a.empire.id === "player") return -1;
    if (b.empire.id === "player") return 1;
    if (a.empire.ring !== b.empire.ring) return a.empire.ring - b.empire.ring;
    return a.empire.id.localeCompare(b.empire.id);
  });
}

function getEmpireArchetype(empire) {
  if (!empire) return RIVAL_ARCHETYPES.opportunist;
  return RIVAL_ARCHETYPES[empire.archetype] || RIVAL_ARCHETYPES.opportunist;
}

function getEmpireStateDef(empire) {
  if (!empire) return RIVAL_AI_STATES.patrol;
  return RIVAL_AI_STATES[empire.stateId] || RIVAL_AI_STATES.patrol;
}

/* The decision trace as one line for the dossier: what the fleet is doing
   and why the state machine picked the posture it did. */
function getEmpireDecisionLabel(empire) {
  if (!empire || !empire.lastDecision || typeof empire.lastDecision !== "object") return "";
  const decision = empire.lastDecision;
  const parts = [];
  if (decision.activity) parts.push(decision.activity);
  if (decision.reason) parts.push(decision.reason);
  return parts.join(" · ");
}

function getRivalTierLabel(empireOrRing) {
  const ring = typeof empireOrRing === "number"
    ? empireOrRing
    : (empireOrRing && empireOrRing.ring ? empireOrRing.ring : 0);
  if (ring <= 1) return "NEAR-CORE";
  if (ring === 2) return "INNER RING";
  if (ring === 3) return "OUTER RING";
  return "RIM";
}

function getRivalThreatLabel(empire) {
  if (!empire) return "UNKNOWN";
  if (empire.ring >= 4) return "SEVERE";
  if (empire.ring === 3) return "HIGH";
  if (empire.ring === 2) return "MODERATE";
  return "LOW";
}

function getEmpireHomeSector(empire) {
  return empire ? getSector(empire.sectorId) : null;
}

function getEmpireColonyCount(empire) {
  if (!empire) return 0;
  return (empire.systems || []).filter(function (id) {
    const system = getSystem(id);
    return !!system && system.owner === empire.id;
  }).length;
}

function getEmpireShipsWithPositions(empire) {
  const out = [];
  if (!empire || !state.galaxy) return out;
  state.galaxy.sectors.forEach(function (sector) {
    Object.keys(sector.rivalFleets || {}).forEach(function (key) {
      (sector.rivalFleets[key] || []).forEach(function (ship) {
        if (ship.owner !== empire.id) return;
        out.push({ sectorId: sector.id, key: key, pos: parseHexKey(key), ship: ship });
      });
    });
  });
  return out;
}

function getEmpireShips(empire) {
  return getEmpireShipsWithPositions(empire).map(function (entry) { return entry.ship; });
}

function getEmpireShipCount(empire) {
  return getEmpireShips(empire).length;
}

function getEmpireStrongholds(empire) {
  const out = [];
  if (!empire || !state.galaxy) return out;
  state.galaxy.sectors.forEach(function (sector) {
    Object.keys(sector.structures || {}).forEach(function (key) {
      const structure = sector.structures[key];
      if (!structure || structure.type !== "stronghold") return;
      if (structure.owner !== empire.id) return;
      out.push({ sectorId: sector.id, key: key, structure: structure });
    });
  });
  return out;
}

function getEmpireFleetPower(empire) {
  return getEmpireShips(empire).reduce(function (total, ship) {
    return total + getShipPower(ship.type);
  }, 0);
}

function getEmpirePower(empire) {
  const fleet = getEmpireFleetPower(empire);
  return getEmpireStrongholds(empire).reduce(function (total, entry) {
    if (entry.structure.underConstruction) return total;
    const def = STRUCTURE_TYPES[entry.structure.type];
    return total + (def && def.power ? def.power : 0);
  }, fleet);
}

function getRivalFleetAt(row, col, sectorId) {
  const sector = getSector(sectorId || state.ui.activeSector);
  if (!sector || !sector.rivalFleets) return [];
  return sector.rivalFleets[hexKey(row, col)] || [];
}

function getSectorRivalPower(sectorId) {
  const sector = getSector(sectorId);
  if (!sector) return 0;
  let total = 0;
  Object.keys(sector.rivalFleets || {}).forEach(function (key) {
    (sector.rivalFleets[key] || []).forEach(function (ship) {
      total += getShipPower(ship.type);
    });
  });
  Object.keys(sector.structures || {}).forEach(function (key) {
    const structure = sector.structures[key];
    if (!structure || structure.underConstruction || structure.type !== "stronghold") return;
    if (isPlayerStructure(structure)) return;
    const def = STRUCTURE_TYPES[structure.type];
    total += def && def.power ? def.power : 0;
  });
  return total;
}

function getSectorRivalColonyCount(sectorId) {
  return state.systems.filter(function (system) {
    return system.sectorId === sectorId && !!system.owner;
  }).length;
}

function getSectorRivalEmpires(sectorId) {
  const found = {};
  state.systems.forEach(function (system) {
    if (system.sectorId !== sectorId || !system.owner) return;
    const empire = getEmpire(system.owner);
    if (empire) found[empire.id] = empire;
  });
  const sector = getSector(sectorId);
  if (sector) {
    Object.keys(sector.rivalFleets || {}).forEach(function (key) {
      (sector.rivalFleets[key] || []).forEach(function (ship) {
        const empire = getEmpire(ship.owner);
        if (empire) found[empire.id] = empire;
      });
    });
    Object.keys(sector.structures || {}).forEach(function (key) {
      const structure = sector.structures[key];
      if (!structure || isPlayerStructure(structure)) return;
      const empire = getEmpire(structure.owner);
      if (empire) found[empire.id] = empire;
    });
  }
  return Object.keys(found).map(function (id) { return found[id]; }).sort(function (a, b) {
    if (a.ring !== b.ring) return a.ring - b.ring;
    return a.id.localeCompare(b.id);
  });
}

function getDominantRivalEmpire(sectorId) {
  const empires = getSectorRivalEmpires(sectorId);
  return empires.length ? empires[0] : null;
}

/* ---------- contact and logs ---------- */

function pushMilitaryLog(entry) {
  if (!state || !state.military || !entry) return null;
  const row = Object.assign({ turn: state.turn }, entry);
  state.military.log.push(row);
  const limit = (CONFIG.military && CONFIG.military.logLimit) || 16;
  if (state.military.log.length > limit) state.military.log.shift();
  return row;
}

function markEmpireMet(empire, reason) {
  if (!empire || empire.met) return false;
  empire.met = true;
  empire.discoveredTurn = state.turn;
  empire.contactTurn = state.turn;
  pushMilitaryLog({
    tone: "contact",
    empireId: empire.id,
    text: "Contact with " + empire.name + " · " + getRivalTierLabel(empire) + " · " +
      getRivalThreatLabel(empire) + " threat"
  });
  if (typeof toast === "function") {
    toast("📡 Rival power detected · " + empire.name + " · " + getRivalThreatLabel(empire) + " threat");
  }
  return true;
}

function discoverEmpiresInSector(sectorId) {
  if (!state || !state.empires) return [];
  const empires = getSectorRivalEmpires(sectorId);
  empires.forEach(function (empire) { markEmpireMet(empire, "chart"); });
  return empires;
}

function getMetEmpires() {
  return (state.empires || []).filter(function (empire) { return empire.met; });
}

function getPlayerPresenceSectors() {
  const found = {};
  state.systems.forEach(function (system) {
    if (system.colonized) found[system.sectorId] = true;
  });
  state.galaxy.sectors.forEach(function (sector) {
    const fleetKeys = Object.keys(sector.fleets || {});
    for (let i = 0; i < fleetKeys.length; i += 1) {
      if (sector.fleets[fleetKeys[i]] && sector.fleets[fleetKeys[i]].length) {
        found[sector.id] = true;
        break;
      }
    }
    const structureKeys = Object.keys(sector.structures || {});
    for (let i = 0; i < structureKeys.length; i += 1) {
      const structure = sector.structures[structureKeys[i]];
      if (isPlayerStructure(structure)) {
        found[sector.id] = true;
        break;
      }
    }
  });
  return Object.keys(found);
}

/* ---------- relations ---------- */

/* Who holds a colony. A player colony has no owner field, a rival colony
   always carries an empire id, and a captured player world keeps its colony
   data but gains an owner. This is the single answer to "whose world is it". */
function getColonyOwnerId(system) {
  if (!system) return null;
  if (system.owner) return system.owner;
  return system.colonized ? "player" : null;
}

function getColonyOwnerLabel(system) {
  const id = getColonyOwnerId(system);
  if (!id) return "Unclaimed";
  if (id === "player") return getPlayerEmpire().name;
  const empire = getEmpire(id);
  return empire ? empire.name : "A rival power";
}

/* A colony name a screen may publish. The fleet tab and the dossier reach
   this through the AI activity text, which can mention a world the player has
   never charted once rivals fight each other. */
function getColonyFogLabel(system) {
  if (!system) return "A colony";
  if (typeof isSystemVisible === "function" && isSystemVisible(system)) return system.name;
  return "an uncharted colony";
}

/* The stance used when a pair has never met a diplomacy roll. Rivals are the
   player's standing enemy (the rule the game shipped with) and neutral toward
   each other until a war is declared, so an older save behaves as it always
   did. */
function createDefaultRelation(targetId, empire) {
  if (targetId === "player") {
    return { stance: "war", opinion: -20, sinceTurn: (empire && empire.contactTurn) || 1 };
  }
  return { stance: "neutral", opinion: 0, sinceTurn: 1 };
}

function getEmpireRelation(empire, otherId) {
  if (!empire || !otherId || otherId === empire.id) return null;
  const stored = empire.relations ? empire.relations[otherId] : null;
  if (stored && typeof stored.stance === "string") return stored;
  return createDefaultRelation(otherId, empire);
}

/* Writes a stance in place. Omitted options keep the stored opinion and the
   current turn becomes the relation's birthday. */
function setEmpireRelation(empire, otherId, stance, options) {
  if (!empire || !otherId || otherId === empire.id) return null;
  const opts = options || {};
  if (!empire.relations || typeof empire.relations !== "object") empire.relations = {};
  const current = getEmpireRelation(empire, otherId) || { stance: "neutral", opinion: 0 };
  const relation = {
    stance: ["war", "neutral", "ally"].indexOf(stance) === -1 ? current.stance : stance,
    opinion: typeof opts.opinion === "number" ? opts.opinion : current.opinion,
    sinceTurn: typeof opts.sinceTurn === "number" ? opts.sinceTurn : (state ? state.turn : 1)
  };
  empire.relations[otherId] = relation;
  return relation;
}

/* Hostility is symmetric for combat, sieges and coverage. Two owners are
   hostile when the empire's relation to the other side is war. */
function areEmpiresHostile(ownerA, ownerB) {
  if (!ownerA || !ownerB || ownerA === ownerB) return false;
  const aIsPlayer = ownerA === "player";
  /* The relation lives on the empire object and names the other side, so the
     empire is whichever owner is not the player and the target is the rest. */
  const empire = aIsPlayer ? getEmpire(ownerB) : getEmpire(ownerA);
  if (!empire) return false;
  const otherId = aIsPlayer ? ownerA : ownerB;
  const relation = getEmpireRelation(empire, otherId);
  return !!relation && relation.stance === "war";
}

/* The same question asked by combat: may these two hulls shoot at each other?
   A side with no empire record (a hand-edited save, a stub in a harness)
   keeps the pre-relations rule and counts as hostile, so combat never
   silently stops; a known power at neutral or allied is left alone. */
function canSidesEngage(ownerA, ownerB) {
  if (!ownerA || !ownerB || ownerA === ownerB) return false;
  if (areEmpiresHostile(ownerA, ownerB)) return true;
  const aKnown = ownerA === "player" || !!getEmpire(ownerA);
  const bKnown = ownerB === "player" || !!getEmpire(ownerB);
  return !aKnown || !bKnown;
}

function getRelationStanceLabel(stance) {
  if (stance === "war") return "AT WAR";
  if (stance === "ally") return "ALLIED";
  return "NEUTRAL";
}

/* Every power this empire is at war with, the player included. */
function getEmpireEnemies(empire) {
  const out = [];
  if (!empire || !empire.id) return out;
  if (getEmpireRelation(empire, "player").stance === "war") out.push(getPlayerEmpire());
  (state.empires || []).forEach(function (other) {
    if (!other || other.id === empire.id || other.active === false) return;
    if (getEmpireRelation(empire, other.id).stance !== "war") return;
    out.push(other);
  });
  return out;
}

/* One stance written on both sides of a pair. The player has no empire
   record, so a pair involving the player writes only the empire's side.
   Returns false when either side is missing, which keeps a hand-edited save
   from inventing a relation to a power that no longer exists. */
function setEmpirePairRelation(idA, idB, stance, options) {
  if (!idA || !idB || idA === idB) return false;
  const a = idA === "player" ? null : getEmpire(idA);
  const b = idB === "player" ? null : getEmpire(idB);
  if (idA !== "player" && !a) return false;
  if (idB !== "player" && !b) return false;
  if (a) setEmpireRelation(a, idB, stance, options);
  if (b) setEmpireRelation(b, idA, stance, options);
  return true;
}

function getWarConfig() {
  return CONFIG.war || {};
}

/* The aggressor's campaign remembers the enemy it picked, so the fleet keeps
   pressing the same power instead of re-rolling its front every turn. */
function startCampaign(empire, enemyId) {
  if (!empire || !enemyId || enemyId === empire.id) return null;
  if (empire.campaign && empire.campaign.enemyId === enemyId) return empire.campaign;
  empire.campaign = {
    enemyId: enemyId,
    sinceTurn: state ? state.turn : 1,
    taken: 0,
    lost: 0
  };
  return empire.campaign;
}

function clearCampaign(empire) {
  if (empire) delete empire.campaign;
}

/* A campaign only stands while its war does. A peace, a dead enemy or a
   hand-edited save drops it, so no screen shows a war that already ended. */
function getEmpireCampaign(empire) {
  const campaign = empire && empire.campaign;
  if (!campaign || typeof campaign !== "object" || typeof campaign.enemyId !== "string") return null;
  const enemyId = campaign.enemyId;
  if (enemyId === "player") {
    return getEmpireRelation(empire, "player").stance === "war" ? campaign : null;
  }
  const enemy = getEmpire(enemyId);
  if (!enemy || enemy.active === false) return null;
  return getEmpireRelation(empire, enemyId).stance === "war" ? campaign : null;
}

/* A world changing hands is a campaign statistic for both sides. */
function trackWarCapture(winnerId, loserId) {
  const winner = winnerId === "player" ? null : getEmpire(winnerId);
  if (winner && winner.campaign && winner.campaign.enemyId === loserId) {
    winner.campaign.taken = (winner.campaign.taken || 0) + 1;
  }
  const loser = loserId === "player" ? null : getEmpire(loserId);
  if (loser && loser.campaign && loser.campaign.enemyId === winnerId) {
    loser.campaign.lost = (loser.campaign.lost || 0) + 1;
  }
}

function declareWar(idA, idB, options) {
  const opts = options || {};
  const cfg = getWarConfig();
  /* An alliance and a war can never share a pair: whoever wants the war has to
     dissolve the pact first, so no screen can show both at once. */
  const declared = idA === "player" ? getEmpire(idB) : getEmpire(idA);
  if (declared && getEmpireRelation(declared, idA === "player" ? "player" : idB).stance === "ally") {
    return false;
  }
  const opinion = typeof opts.opinion === "number"
    ? opts.opinion
    : (typeof cfg.opinionDeclare === "number" ? cfg.opinionDeclare : -45);
  if (!setEmpirePairRelation(idA, idB, "war", { opinion: opinion })) return false;
  const attacker = idA === "player" ? null : getEmpire(idA);
  if (attacker) startCampaign(attacker, idB);
  return true;
}

function makePeace(idA, idB, options) {
  const opts = options || {};
  const cfg = getWarConfig();
  const opinion = typeof opts.opinion === "number"
    ? opts.opinion
    : (typeof cfg.opinionPeace === "number" ? cfg.opinionPeace : -10);
  if (!setEmpirePairRelation(idA, idB, "neutral", { opinion: opinion })) return false;
  [idA, idB].forEach(function (id) {
    const empire = id === "player" ? null : getEmpire(id);
    if (empire && empire.campaign && empire.campaign.enemyId === (id === idA ? idB : idA)) {
      clearCampaign(empire);
    }
  });
  return true;
}

/* A power that has lost every colony stops being a belligerent: its surviving
   hulls hold their ground and its wars lapse, so no dead empire keeps a siege
   on a living one. */
function endEmpireWars(empire, options) {
  if (!empire || !empire.id) return 0;
  const opts = options || {};
  let ended = 0;
  if (opts.keepPlayer !== true && getEmpireRelation(empire, "player").stance === "war") {
    if (makePeace(empire.id, "player", opts)) ended += 1;
  }
  (state.empires || []).forEach(function (other) {
    if (!other || other.id === empire.id) return;
    if (getEmpireRelation(empire, other.id).stance !== "war") return;
    if (makePeace(empire.id, other.id, opts)) ended += 1;
  });
  return ended;
}

/* The powers this empire is fighting that are not the player, for the empire
   tab. Only met powers are named: an unnamed war must not leak a contact. */
function getEmpireWarLabel(empire) {
  if (!empire || !empire.id) return "";
  return getEmpireEnemies(empire).filter(function (other) {
    return other.id !== "player" && other.met;
  }).map(function (other) {
    return other.short || other.name;
  }).join(", ");
}


/* ---------- diplomacy: offers, opinion and alliances ---------- */

/* Opinion is one number on each relation, clamped to a hundred points either
   way. It is the whole gate for an alliance and a nudge for a ceasefire; the
   war itself is decided by how badly it is going (getEmpireWarWeariness), so
   a power you have beaten will talk even while it dislikes you. */
const DIPLOMACY_OPINION_MIN = -100;
const DIPLOMACY_OPINION_MAX = 100;
const DIPLOMACY_OFFER_KINDS = ["peace", "alliance"];

function getDiplomacyConfig() {
  return CONFIG.diplomacy || {};
}

function isDiplomacyEnabled() {
  return getDiplomacyConfig().enabled !== false;
}

function getOfferKindLabel(kind) {
  if (kind === "peace") return "ceasefire";
  if (kind === "alliance") return "alliance";
  return "proposal";
}

/* "a ceasefire", "an alliance": the phrase a sentence can take as it stands. */
function getOfferKindPhrase(kind) {
  return (kind === "alliance" ? "an " : "a ") + getOfferKindLabel(kind);
}

/* A name a dispatch may print. An uncharted power stays anonymous, exactly as
   the fog requires everywhere else. */
function getEmpireFogName(empire) {
  if (!empire) return "a power";
  return empire.met ? empire.name : "an uncharted power";
}

function logDiplomacy(empire, tone, text) {
  if (!empire || !text) return false;
  pushMilitaryLog({ tone: tone, empireId: empire.id, text: text });
  return true;
}

/* ---------- opinion ---------- */

function getEmpireOpinion(empire, otherId) {
  const relation = getEmpireRelation(empire, otherId);
  return relation ? relation.opinion : 0;
}

/* Writes opinion in place. getEmpireRelation may hand back the default object
   for a pair that was never written, so every change goes through
   setEmpireRelation and lands on the real record. */
function adjustEmpireOpinion(empire, otherId, delta) {
  if (!empire || !otherId || !delta) return 0;
  const relation = getEmpireRelation(empire, otherId);
  if (!relation) return 0;
  const next = clamp(Math.round(relation.opinion + delta), DIPLOMACY_OPINION_MIN, DIPLOMACY_OPINION_MAX);
  setEmpireRelation(empire, otherId, relation.stance, { opinion: next, sinceTurn: relation.sinceTurn });
  return next;
}

/* The opinion two owners share, read from whichever side has a record. The
   player has no empire object, so a pair with the player only stores one. */
function getPairOpinion(idA, idB) {
  const a = idA === "player" ? null : getEmpire(idA);
  if (a) return getEmpireOpinion(a, idB);
  const b = idB === "player" ? null : getEmpire(idB);
  if (b) return getEmpireOpinion(b, idA);
  return 0;
}

/* Powers both sides are at war with: the enemy of my enemy. Works for the
   player or for another empire as the second owner, because every relation is
   stored on the empire naming the other side. */
function getSharedEnemies(empire, otherId) {
  const out = [];
  if (!empire || !otherId || otherId === empire.id || !state || !state.empires) return out;
  state.empires.forEach(function (candidate) {
    if (!candidate || !candidate.id || candidate.active === false) return;
    if (candidate.id === empire.id || candidate.id === otherId) return;
    if (getEmpireRelation(empire, candidate.id).stance !== "war") return;
    if (getEmpireRelation(candidate, otherId).stance !== "war") return;
    out.push(candidate);
  });
  return out;
}

/* One opinion step per empire per turn: drift toward the baseline, a shared
   enemy pulls up, and an alliance keeps the two warming to each other. The
   trend is derived, never stored, so the dossier can show the arithmetic
   without a save field that can go stale. */
function empireOpinionTick(empire) {
  if (!empire || !isDiplomacyEnabled()) return false;
  const cfg = getDiplomacyConfig();
  const relation = getEmpireRelation(empire, "player");
  if (!relation) return false;
  const before = relation.opinion;
  const baseline = cfg.opinionBaseline == null ? 0 : cfg.opinionBaseline;
  const drift = Math.max(0, cfg.opinionDrift == null ? 1 : cfg.opinionDrift);
  let delta = 0;
  if (relation.opinion > baseline) delta -= drift;
  else if (relation.opinion < baseline) delta += drift;
  /* The enemy of my enemy is a bridge only once the shooting stops: a power
     at war with the player does not warm to them because of a third party. */
  if (relation.stance !== "war" && getSharedEnemies(empire, "player").length) {
    delta += Math.max(0, cfg.opinionCommonEnemy == null ? 4 : cfg.opinionCommonEnemy);
  }
  if (relation.stance === "ally") {
    delta += Math.max(0, cfg.opinionAlly == null ? 2 : cfg.opinionAlly);
  }
  /* Goodwill stops climbing at the ceiling: a long alliance plateaus instead
     of running to the maximum, which keeps a refusal or a broken promise
     meaningful. */
  const ceiling = cfg.opinionCeiling == null ? 60 : cfg.opinionCeiling;
  if (delta > 0 && relation.opinion >= ceiling) delta = 0;
  if (!delta) return false;
  adjustEmpireOpinion(empire, "player", delta);
  return relation.opinion !== before;
}

/* What moves an opinion, in the dossier's own words. */
function getOpinionTrendLabel(empire) {
  if (!empire || !isDiplomacyEnabled()) return "steady";
  const cfg = getDiplomacyConfig();
  const relation = getEmpireRelation(empire, "player");
  if (!relation) return "steady";
  const baseline = cfg.opinionBaseline == null ? 0 : cfg.opinionBaseline;
  const drift = Math.max(0, cfg.opinionDrift == null ? 1 : cfg.opinionDrift);
  const parts = [];
  if (relation.opinion > baseline) parts.push("−" + drift);
  else if (relation.opinion < baseline) parts.push("+" + drift);
  const shared = getSharedEnemies(empire, "player").length;
  if (shared && relation.stance !== "war") {
    parts.push("+" + Math.max(0, cfg.opinionCommonEnemy == null ? 4 : cfg.opinionCommonEnemy) + " shared enemy");
  }
  if (relation.stance === "ally") parts.push("+" + Math.max(0, cfg.opinionAlly == null ? 2 : cfg.opinionAlly) + " allied");
  if (!parts.length) return "steady";
  return parts.join(" · ") + " / turn";
}

/* ---------- alliances ---------- */

function isEmpireAlliedWithPlayer(empire) {
  if (!empire || !empire.id) return false;
  return getEmpireRelation(empire, "player").stance === "ally";
}

function getPlayerAllies() {
  if (!state || !Array.isArray(state.empires)) return [];
  return state.empires.filter(function (empire) {
    return !!empire && empire.active !== false && isEmpireAlliedWithPlayer(empire);
  });
}

/* Allied coverage of colonies is a switch of its own: a run may want the
   treaties without the shared defence. */
function isAllyDefenseEnabled() {
  if (!isDiplomacyEnabled()) return false;
  return getDiplomacyConfig().allyDefense !== false;
}

/* Are two owners allied? Colony defence asks this to let an ally's patrol or
   stronghold cover a world it does not own. */
function areOwnersAllied(a, b) {
  if (!a || !b || a === b) return false;
  if (!isDiplomacyEnabled()) return false;
  if (a === "player") return isEmpireAlliedWithPlayer(getEmpire(b));
  if (b === "player") return isEmpireAlliedWithPlayer(getEmpire(a));
  const empire = getEmpire(a);
  if (!empire) return false;
  return getEmpireRelation(empire, b).stance === "ally";
}

/* The one-word treaty label for a rival card. At war is the standing default,
   so it prints nothing: only a change is worth a chip. */
function getPlayerTreatyLabel(empire) {
  if (!empire) return "";
  const stance = getEmpireRelation(empire, "player").stance;
  if (stance === "ally") return "ALLIED";
  if (stance === "neutral") return "NEUTRAL";
  return "";
}

/* Opinion an alliance needs. A marauder wants more goodwill than a builder
   before it will sign, which is the archetype's allyBias. */
function getAllianceOpinionThreshold(empire) {
  const cfg = getDiplomacyConfig();
  const base = cfg.allyMinOpinion == null ? 25 : cfg.allyMinOpinion;
  const archetype = getEmpireArchetype(empire);
  const bias = archetype && typeof archetype.allyBias === "number" ? archetype.allyBias : 1;
  return Math.round(base * bias);
}

function getAllianceOpinionOnSign() {
  const cfg = getDiplomacyConfig();
  return cfg.opinionAlliance == null ? 10 : cfg.opinionAlliance;
}

/* ---------- offers ---------- */

/* The inbox. Old runs and hand-edited saves may predate it, so every reader
   goes through here and the shape is repaired in place. */
function getDiplomacyState() {
  if (!state) return null;
  if (!state.diplomacy || typeof state.diplomacy !== "object" || Array.isArray(state.diplomacy)) {
    state.diplomacy = { offers: [], offerSerial: 0, lastOfferTurn: {} };
  }
  const dip = state.diplomacy;
  if (!Array.isArray(dip.offers)) dip.offers = [];
  if (!dip.lastOfferTurn || typeof dip.lastOfferTurn !== "object" || Array.isArray(dip.lastOfferTurn)) {
    dip.lastOfferTurn = {};
  }
  if (typeof dip.offerSerial !== "number" || !isFinite(dip.offerSerial)) dip.offerSerial = 0;
  return dip;
}

/* Live offers, with a shape and a lifespan. An offer naming a power that no
   longer exists is dropped: nobody can answer it, and a screen must not offer
   a choice that does nothing. */
function getDiplomacyOffers() {
  const dip = getDiplomacyState();
  if (!dip) return [];
  const cfg = getDiplomacyConfig();
  const turns = Math.max(1, Math.floor(cfg.offerTurns == null ? 3 : cfg.offerTurns));
  dip.offers = dip.offers.filter(function (offer) {
    if (!offer || typeof offer !== "object" || Array.isArray(offer)) return false;
    if (typeof offer.id !== "string" || !offer.id) return false;
    if (DIPLOMACY_OFFER_KINDS.indexOf(offer.kind) === -1) return false;
    if (typeof offer.fromId !== "string" || !offer.fromId) return false;
    if (typeof offer.toId !== "string" || !offer.toId) return false;
    if (offer.fromId === offer.toId) return false;
    if (offer.fromId !== "player" && !getEmpire(offer.fromId)) return false;
    if (offer.toId !== "player" && !getEmpire(offer.toId)) return false;
    if (typeof offer.turn !== "number" || !isFinite(offer.turn)) offer.turn = state.turn;
    if (typeof offer.expiresTurn !== "number" || !isFinite(offer.expiresTurn)) {
      offer.expiresTurn = offer.turn + turns;
    }
    return true;
  });
  return dip.offers;
}

/* Offers the player has to answer, oldest first. */
function getPlayerOffers() {
  return getDiplomacyOffers().filter(function (offer) { return offer.toId === "player"; });
}

/* Offers the player has made and nobody has answered yet. */
function getOutgoingOffers() {
  return getDiplomacyOffers().filter(function (offer) { return offer.fromId === "player"; });
}

function getEmpireOffers(empire) {
  if (!empire || !empire.id) return [];
  return getDiplomacyOffers().filter(function (offer) {
    return offer.fromId === empire.id || offer.toId === empire.id;
  });
}

/* At most one question per pair at a time, whichever way it points. */
function getPendingOfferBetween(idA, idB) {
  const offers = getDiplomacyOffers();
  for (let i = 0; i < offers.length; i += 1) {
    const offer = offers[i];
    if ((offer.fromId === idA && offer.toId === idB) || (offer.fromId === idB && offer.toId === idA)) {
      return offer;
    }
  }
  return null;
}

function createOffer(fromId, toId, kind) {
  if (!isDiplomacyEnabled() || !state) return null;
  if (!fromId || !toId || fromId === toId) return null;
  if (DIPLOMACY_OFFER_KINDS.indexOf(kind) === -1) return null;
  const empire = fromId === "player" ? getEmpire(toId) : getEmpire(fromId);
  if (!empire || !empire.met) return null;
  if (getPendingOfferBetween(fromId, toId)) return null;
  const cfg = getDiplomacyConfig();
  if (toId === "player") {
    const max = Math.max(1, Math.floor(cfg.maxOffers == null ? 4 : cfg.maxOffers));
    if (getPlayerOffers().length >= max) return null;
  }
  const turns = Math.max(1, Math.floor(cfg.offerTurns == null ? 3 : cfg.offerTurns));
  const dip = getDiplomacyState();
  dip.offerSerial += 1;
  const offer = {
    id: "offer-" + dip.offerSerial,
    fromId: fromId,
    toId: toId,
    kind: kind,
    turn: state.turn,
    expiresTurn: state.turn + turns
  };
  dip.offers.push(offer);
  return offer;
}

function removeOffer(offerId) {
  const dip = getDiplomacyState();
  if (!dip || !offerId) return false;
  const before = dip.offers.length;
  dip.offers = dip.offers.filter(function (offer) { return offer.id !== offerId; });
  return dip.offers.length !== before;
}

function removeOffersBetween(idA, idB) {
  const offers = getDiplomacyOffers().slice();
  let removed = 0;
  offers.forEach(function (offer) {
    if ((offer.fromId === idA && offer.toId === idB) || (offer.fromId === idB && offer.toId === idA)) {
      if (removeOffer(offer.id)) removed += 1;
    }
  });
  return removed;
}

/* An unanswered offer lapses after its lifespan. An offer the player ignored
   costs goodwill; one the player made that nobody answered costs nothing. */
function expireDiplomacyOffers() {
  if (!state || !isDiplomacyEnabled()) return 0;
  const cfg = getDiplomacyConfig();
  const penalty = cfg.opinionIgnored == null ? -5 : cfg.opinionIgnored;
  const offers = getDiplomacyOffers().slice();
  let expired = 0;
  offers.forEach(function (offer) {
    if (offer.expiresTurn > state.turn) return;
    if (!removeOffer(offer.id)) return;
    expired += 1;
    if (offer.toId !== "player") return;
    const empire = getEmpire(offer.fromId);
    if (!empire) return;
    adjustEmpireOpinion(empire, "player", penalty);
    logDiplomacy(empire, "diplo",
      empire.name + " withdraws its " + getOfferKindLabel(offer.kind) + " offer · unanswered");
  });
  return expired;
}

/* ---------- answering an offer ---------- */

function getEmpireWarWeariness(empire) {
  if (!empire) return 0;
  const cfg = getDiplomacyConfig();
  const perLoss = cfg.wearinessPerLoss == null ? 0.1 : cfg.wearinessPerLoss;
  const losses = Math.max(0, (empire.stats && empire.stats.losses) || 0);
  let weariness = Math.min(0.7, losses * perLoss);
  const campaign = getEmpireCampaign(empire);
  if (campaign && campaign.enemyId === "player") {
    const age = Math.max(0, state.turn - (campaign.sinceTurn || state.turn));
    if (!campaign.taken) weariness += Math.min(0.3, age / 60);
    else weariness = Math.max(0, weariness - 0.2);
  }
  return clamp(weariness, 0, 1);
}

/* A power that is actively making war on the player: it holds a siege on one
   of the player's colonies, or it has sent raiders into player space lately.
   Mutual defence answers this, not a stale declaration. */
function isEmpirePressingPlayer(empire) {
  if (!empire || !empire.id || !state) return false;
  const sieges = getEmpireSieges(empire);
  for (let i = 0; i < sieges.length; i += 1) {
    const info = sieges[i].info;
    if (info && info.ownerId === "player") return true;
  }
  const cfg = getDiplomacyConfig();
  const window = Math.max(0, cfg.pressWindowTurns == null ? 10 : cfg.pressWindowTurns);
  if (typeof empire.raidStartedTurn === "number" && state.turn - empire.raidStartedTurn <= window) {
    return true;
  }
  return false;
}

/* The odds a power stops fighting: its own losses, a war it is not winning,
   and a little goodwill. */
function getPeaceChance(empire) {
  if (!empire) return 0;
  const cfg = getDiplomacyConfig();
  const base = cfg.peaceChance == null ? 0.15 : cfg.peaceChance;
  const weight = cfg.peaceWeariness == null ? 0.75 : cfg.peaceWeariness;
  const opinion = getEmpireOpinion(empire, "player");
  return clamp(base + getEmpireWarWeariness(empire) * weight + opinion / 200, 0.02, 0.95);
}

/* Would this power say yes right now? Deterministic except for the ceasefire
   roll, which is the one place a war's ending is a gamble; a power with no
   worlds left always says yes, and an alliance is a plain opinion bar. */
function evaluateOffer(empire, kind) {
  const decision = {
    kind: kind,
    accept: false,
    chance: 0,
    opinion: empire ? getEmpireOpinion(empire, "player") : 0,
    stance: empire ? getEmpireRelation(empire, "player").stance : null,
    reason: ""
  };
  if (!empire) {
    decision.reason = "that power is gone";
    return decision;
  }
  if (!isDiplomacyEnabled()) {
    decision.reason = "diplomacy is switched off";
    return decision;
  }

  if (kind === "peace") {
    if (decision.stance !== "war") {
      decision.reason = "it is not at war with you";
      return decision;
    }
    if (!getEmpireColonyCount(empire)) {
      decision.accept = true;
      decision.chance = 1;
      decision.reason = "it holds no worlds left to defend";
      return decision;
    }
    decision.chance = getPeaceChance(empire);
    decision.accept = state.military.rng() < decision.chance;
    decision.reason = decision.accept
      ? "it has had enough of this war"
      : "it still believes it can win";
    return decision;
  }

  if (kind === "alliance") {
    if (decision.stance === "war") {
      decision.reason = "it will not ally with an enemy";
      return decision;
    }
    if (decision.stance === "ally") {
      decision.reason = "you are already allied";
      return decision;
    }
    const need = getAllianceOpinionThreshold(empire);
    if (decision.opinion < need) {
      decision.reason = "it wants more goodwill (" + decision.opinion + " of " + need + ")";
      return decision;
    }
    const conflicting = getPlayerAllies().filter(function (ally) {
      return ally.id !== empire.id && getEmpireRelation(empire, ally.id).stance === "war";
    });
    if (conflicting.length) {
      decision.reason = "it is at war with your ally " + conflicting[0].name;
      return decision;
    }
    decision.accept = true;
    decision.chance = 1;
    decision.reason = "it welcomes the alliance";
    return decision;
  }

  decision.reason = "unknown proposal";
  return decision;
}

/* ---------- signing and breaking pacts ---------- */

function clearCampaignBetween(idA, idB) {
  [idA, idB].forEach(function (id) {
    if (id === "player") return;
    const empire = getEmpire(id);
    if (empire && empire.campaign && empire.campaign.enemyId === (id === idA ? idB : idA)) {
      clearCampaign(empire);
    }
  });
}

/* An alliance is a side, not a handshake: the player enters the ally's wars
   the moment the pact is signed. Each of them is a real declaration, so the
   relation table and the campaign machinery both see it. */
function bringPlayerIntoAllyWars(ally) {
  if (!ally || !state || !Array.isArray(state.empires)) return 0;
  let joined = 0;
  state.empires.forEach(function (other) {
    if (!other || other.id === ally.id || other.active === false) return;
    if (getEmpireRelation(ally, other.id).stance !== "war") return;
    if (isEmpireAlliedWithPlayer(other)) return;
    if (getEmpireRelation(other, "player").stance !== "neutral") return;
    if (!declareWar("player", other.id)) return;
    joined += 1;
    pushMilitaryLog({
      tone: "war",
      empireId: other.id,
      text: "Your alliance with " + ally.name + " brings you into its war with " + getEmpireFogName(other)
    });
  });
  return joined;
}

function formAlliance(idA, idB) {
  if (!idA || !idB || idA === idB) return false;
  if (!isDiplomacyEnabled()) return false;
  const a = idA === "player" ? null : getEmpire(idA);
  const b = idB === "player" ? null : getEmpire(idB);
  if (!a && !b) return false;
  const opinion = clamp(getPairOpinion(idA, idB) + getAllianceOpinionOnSign(),
    DIPLOMACY_OPINION_MIN, DIPLOMACY_OPINION_MAX);
  if (!setEmpirePairRelation(idA, idB, "ally", { opinion: opinion })) return false;
  clearCampaignBetween(idA, idB);
  removeOffersBetween(idA, idB);
  const named = a || b;
  if (!named) return true;
  pushMilitaryLog({ tone: "alliance", empireId: named.id, text: "Alliance signed with " + named.name });
  if (idA === "player" || idB === "player") {
    if (typeof toast === "function") toast("🤝 Alliance with " + named.name);
    bringPlayerIntoAllyWars(named);
  }
  return true;
}

function breakAlliance(idA, idB, reason) {
  if (!idA || !idB || idA === idB) return false;
  const a = idA === "player" ? null : getEmpire(idA);
  const b = idB === "player" ? null : getEmpire(idB);
  const named = a || b;
  if (!named) return false;
  /* The relation lives on the empire and names the other side. */
  const otherId = named === a ? idB : idA;
  if (getEmpireRelation(named, otherId).stance !== "ally") return false;
  const cfg = getDiplomacyConfig();
  const penalty = cfg.opinionAllianceBroken == null ? -20 : cfg.opinionAllianceBroken;
  const opinion = clamp(getPairOpinion(idA, idB) + penalty, DIPLOMACY_OPINION_MIN, DIPLOMACY_OPINION_MAX);
  if (!setEmpirePairRelation(idA, idB, "neutral", { opinion: opinion })) return false;
  clearCampaignBetween(idA, idB);
  removeOffersBetween(idA, idB);
  pushMilitaryLog({
    tone: "diplo",
    empireId: named.id,
    text: "Alliance with " + named.name + " dissolved" + (reason ? " · " + reason : "")
  });
  if (idA === "player" || idB === "player") {
    if (typeof toast === "function") toast("⚖ Alliance with " + named.name + " dissolved");
  }
  return true;
}

/* A power that has lost every colony keeps no pacts either. */
function endEmpirePacts(empire) {
  if (!empire || !empire.id || !state) return 0;
  let ended = 0;
  if (isEmpireAlliedWithPlayer(empire)) {
    if (breakAlliance(empire.id, "player", "it lost its last colony")) ended += 1;
  }
  (state.empires || []).forEach(function (other) {
    if (!other || !other.id || other.id === empire.id) return;
    if (getEmpireRelation(empire, other.id).stance !== "ally") return;
    if (setEmpirePairRelation(empire.id, other.id, "neutral")) ended += 1;
  });
  return ended;
}

/* ---------- player actions ---------- */

function canPlayDiplomacy() {
  if (!state || state.phase !== "actions") {
    if (typeof toast === "function") toast("Diplomacy happens between actions.");
    return false;
  }
  if (!isDiplomacyEnabled()) {
    if (typeof toast === "function") toast("Diplomacy is switched off for this run.");
    return false;
  }
  return true;
}

/* The empire tab and an open dossier both have to show the new standing: a
   treaty changes the card, the inbox and the log at once. */
function refreshDiplomacyView(empireId) {
  if (typeof renderAll === "function") renderAll();
  if (typeof refreshOpenSheet === "function" && state && state.ui && state.ui.sheet) {
    refreshOpenSheet();
  } else if (typeof openRivalSheet === "function" && empireId) {
    openRivalSheet(empireId);
  }
}

/* The player proposes. The power answers on its own tick, so a turn must end
   before the reply arrives; the offer sits in the dossier until then. */
function playerOfferDiplomacy(empireId, kind) {
  const empire = getEmpire(empireId);
  if (!empire || !canPlayDiplomacy()) return false;
  const stance = getEmpireRelation(empire, "player").stance;
  if (kind === "peace" && stance !== "war") return false;
  if (kind === "alliance" && stance !== "neutral") return false;
  if (getPendingOfferBetween("player", empire.id)) {
    if (typeof toast === "function") toast("An offer is already on the table.");
    return false;
  }
  const offer = createOffer("player", empire.id, kind);
  if (!offer) {
    if (typeof toast === "function") toast("No offer would be heard.");
    return false;
  }
  pushMilitaryLog({
    tone: "diplo",
    empireId: empire.id,
    text: "You propose " + getOfferKindPhrase(kind) + " to " + empire.name
  });
  if (typeof toast === "function") toast("⚖ " + getOfferKindLabel(kind) + " offered to " + empire.short);
  refreshDiplomacyView(empire.id);
  return true;
}

function playerWithdrawOffer(offerId) {
  if (!canPlayDiplomacy()) return false;
  const offer = getDiplomacyOffers().find(function (entry) { return entry.id === offerId; });
  if (!offer) return false;
  if (offer.fromId !== "player") return false;
  if (!removeOffer(offer.id)) return false;
  const empire = getEmpire(offer.toId);
  if (empire) {
    pushMilitaryLog({
      tone: "diplo",
      empireId: empire.id,
      text: "You withdraw your " + getOfferKindLabel(offer.kind) + " offer to " + empire.name
    });
  }
  refreshDiplomacyView(empire ? empire.id : null);
  return true;
}

/* The player answers an offer a power made. Saying no costs goodwill; the
   power made itself vulnerable by asking. */
function playerAnswerOffer(offerId, accept) {
  if (!canPlayDiplomacy()) return false;
  const offer = getDiplomacyOffers().find(function (entry) { return entry.id === offerId; });
  if (!offer || offer.toId !== "player") return false;
  const empire = getEmpire(offer.fromId);
  if (!empire) return false;
  if (!removeOffer(offer.id)) return false;
  if (!accept) {
    const cfg = getDiplomacyConfig();
    adjustEmpireOpinion(empire, "player", cfg.opinionRefused == null ? -8 : cfg.opinionRefused);
    logDiplomacy(empire, "diplo", "You decline " + empire.name + "'s " + getOfferKindLabel(offer.kind) + " offer");
    refreshDiplomacyView(empire.id);
    return false;
  }
  if (offer.kind === "peace") {
    if (getEmpireRelation(empire, "player").stance === "war") {
      const cfg = getDiplomacyConfig();
      makePeace(empire.id, "player", {
        opinion: clamp(getEmpireOpinion(empire, "player") + (cfg.opinionCeasefire == null ? 15 : cfg.opinionCeasefire),
          DIPLOMACY_OPINION_MIN, DIPLOMACY_OPINION_MAX)
      });
      logDiplomacy(empire, "hold", "Ceasefire with " + empire.name + " · the war is over");
      if (typeof toast === "function") toast("⚖ Ceasefire with " + empire.name);
    }
  } else if (offer.kind === "alliance") {
    formAlliance(empire.id, "player");
  }
  refreshDiplomacyView(empire.id);
  return true;
}

function playerBreakAlliance(empireId) {
  const empire = getEmpire(empireId);
  if (!empire || !canPlayDiplomacy()) return false;
  if (!isEmpireAlliedWithPlayer(empire)) return false;
  if (!breakAlliance(empire.id, "player", "you dissolved it")) return false;
  refreshDiplomacyView(empire.id);
  return true;
}

/* ---------- shared vision ---------- */

/* Every hex an ally holds: its colonies, its hulls and its orbital works. The
   player sees those hexes as charted while the alliance stands, and the fog
   closes again when it ends because nothing is written into the atlas. */
function getAllyVisionHexes(sectorId) {
  const out = [];
  if (!state || !sectorId || !isDiplomacyEnabled()) return out;
  const cfg = getDiplomacyConfig();
  if (cfg.sharedVision === false) return out;
  const allies = getPlayerAllies();
  if (!allies.length) return out;
  const ids = {};
  allies.forEach(function (empire) { ids[empire.id] = true; });
  (state.systems || []).forEach(function (system) {
    if (!system || system.sectorId !== sectorId) return;
    if (!system.owner || !ids[system.owner]) return;
    out.push(hexKey(system.row, system.col));
  });
  const sector = getSector(sectorId);
  if (sector) {
    Object.keys(sector.rivalFleets || {}).forEach(function (key) {
      const fleet = sector.rivalFleets[key] || [];
      if (fleet.some(function (ship) { return !!ship && !!ids[ship.owner]; })) out.push(key);
    });
    Object.keys(sector.structures || {}).forEach(function (key) {
      const structure = sector.structures[key];
      if (structure && ids[structure.owner]) out.push(key);
    });
  }
  return out;
}

/* ---------- colony defence and sieges ---------- */

function getSiegeConfig() {
  return CONFIG.siege || {};
}

/* Defence is the number of siege progress points a colony survives. A rival
   world is a flat platform scaled by its ring; a player colony is a real
   population centre, so it resists harder the more people it holds. */
function getColonyDefense(system) {
  const cfg = getSiegeConfig();
  if (!system || !getColonyOwnerId(system)) return 0;
  const base = typeof cfg.baseDefense === "number" ? cfg.baseDefense : 6;
  const ownerId = getColonyOwnerId(system);
  if (ownerId === "player") {
    const per = Math.max(1, Math.floor(cfg.populationDefensePer || 8));
    const cap = Math.max(0, cfg.maxPopulationDefense == null ? 6 : cfg.maxPopulationDefense);
    return base + Math.min(cap, Math.floor(getColonyPopulation(system) / per));
  }
  const empire = getEmpire(ownerId);
  const ring = empire ? Math.max(0, empire.ring) : 0;
  const ringDefense = Math.max(0, cfg.rivalRingDefense == null ? 1 : cfg.rivalRingDefense);
  return base + ring * ringDefense;
}

/* The live siege record, or null when nobody is pressing the colony. */
function getSystemSiege(system) {
  if (!system || !system.siege || typeof system.siege !== "object") return null;
  const progress = Math.floor(Number(system.siege.progress) || 0);
  if (progress <= 0) return null;
  return system.siege;
}

function clearSystemSiege(system) {
  if (!system) return false;
  if (!system.siege) return false;
  delete system.siege;
  delete system.raidIntercepted;
  return true;
}

/* Everything a screen needs to describe a siege without re-deriving it:
   who presses, how far it has come and how much longer it can hold. */
function getColonySiegeInfo(system) {
  const ownerId = getColonyOwnerId(system);
  if (!ownerId) return null;
  const siege = getSystemSiege(system);
  const needed = Math.max(1, getColonyDefense(system));
  if (!siege) {
    return {
      active: false,
      ownerId: ownerId,
      needed: needed,
      progress: 0,
      remaining: needed,
      percent: 0,
      perTurn: 1,
      turnsLeft: needed,
      besiegerId: null,
      besieger: null
    };
  }
  const progress = Math.min(needed, Math.max(0, Math.floor(Number(siege.progress) || 0)));
  const besiegerId = siege.by || null;
  const besieger = besiegerId === "player" ? getPlayerEmpire() : getEmpire(besiegerId);
  const cap = Math.max(1, Math.floor(getSiegeConfig().maxHullsCounted || 3));
  const perTurn = Math.max(1, Math.min(cap, getColonyBesiegers(system).length));
  const remaining = Math.max(0, needed - progress);
  return {
    active: true,
    ownerId: ownerId,
    needed: needed,
    progress: progress,
    remaining: remaining,
    percent: Math.round((progress / needed) * 100),
    perTurn: perTurn,
    turnsLeft: remaining === 0 ? 0 : Math.ceil(remaining / perTurn),
    besiegerId: besiegerId,
    besieger: besieger,
    sinceTurn: siege.sinceTurn || null
  };
}

/* Every player colony under siege right now, for the empire tab. */
function getPlayerSieges() {
  const out = [];
  if (!state || !Array.isArray(state.systems)) return out;
  state.systems.forEach(function (system) {
    if (getColonyOwnerId(system) !== "player") return;
    if (!getSystemSiege(system)) return;
    out.push({ system: system, info: getColonySiegeInfo(system) });
  });
  return out;
}

/* Every colony currently being pressed by one empire. The AI uses this to
   keep a raid alive, and the empire tab uses it to warn the player. */
function getEmpireSieges(empire) {
  const out = [];
  if (!empire || !empire.id || !state || !Array.isArray(state.systems)) return out;
  state.systems.forEach(function (system) {
    const siege = getSystemSiege(system);
    if (!siege || siege.by !== empire.id) return;
    out.push({ system: system, siege: siege, info: getColonySiegeInfo(system) });
  });
  return out;
}

/* Enemy fleets pressing one colony, from the point of view of its owner.
   Only live military hulls in the colony hex count; a civilian hull is a
   bystander. Hostility comes from the relation table, so an ally parked in
   orbit never presses the world. */
function getColonyBesiegers(system) {
  const sector = system ? getSector(system.sectorId) : null;
  const ownerId = getColonyOwnerId(system);
  if (!sector || !ownerId) return [];
  const key = hexKey(system.row, system.col);
  const out = [];
  function consider(ships, side) {
    (ships || []).forEach(function (ship) {
      if (!ship) return;
      const type = SHIP_TYPES[ship.type];
      if (!type || !type.military || getShipHull(ship) <= 0) return;
      const shipOwner = ship.owner || "player";
      if (shipOwner === ownerId) return;
      if (!areEmpiresHostile(shipOwner, ownerId)) return;
      out.push({ ship: ship, owner: shipOwner, side: side });
    });
  }
  consider((sector.rivalFleets || {})[key], "rival");
  consider((sector.fleets || {})[key], "player");
  return out;
}

/* ---------- capture ---------- */

/* The seat of power moves to another owned world when a capital is taken. An
   empire that loses every colony keeps its surviving fleets but cannot lay
   down new hulls until it settles somewhere again. */
function reassignRivalCapital(empire, systems) {
  if (!empire) return null;
  const list = Array.isArray(systems) ? systems : ((state && state.systems) || []);
  const owned = (empire.systems || []).map(function (id) {
    return list.find(function (system) { return system && system.id === id; }) || null;
  }).filter(function (system) {
    return !!system && system.owner === empire.id;
  });
  owned.sort(function (a, b) {
    if (a.row !== b.row) return a.row - b.row;
    return a.col - b.col;
  });
  if (!owned.length) {
    empire.capitalSystemId = null;
    empire.capitalKey = null;
    return null;
  }
  const next = owned[0];
  empire.capitalSystemId = next.id;
  empire.capitalKey = hexKey(next.row, next.col);
  return next;
}

function detachColonyFromEmpire(empire, systemId) {
  if (!empire || !systemId) return false;
  if (!Array.isArray(empire.systems)) return false;
  const before = empire.systems.length;
  empire.systems = empire.systems.filter(function (id) { return id !== systemId; });
  if (empire.systems.length === before) return false;
  if (!empire.stats) empire.stats = {};
  empire.stats.coloniesLost = (empire.stats.coloniesLost || 0) + 1;
  if (empire.capitalSystemId === systemId) reassignRivalCapital(empire);
  return true;
}

/* The one ownership transfer. newOwnerId is "player" or an empire id. A world
   taken by force is a ruin of its former self: the player gets the planet
   back with a fraction of its people and no buildings, and a rival that
   captures a world counts it as a colony but cannot develop it. */
function captureColony(system, newOwnerId) {
  if (!system || !state) return null;
  const previousOwnerId = getColonyOwnerId(system);
  if (!previousOwnerId || previousOwnerId === newOwnerId) return null;
  if (newOwnerId !== "player" && !getEmpire(newOwnerId)) return null;

  const wasCapital = !!system.home;
  clearSystemSiege(system);
  if (previousOwnerId !== "player") {
    const previous = getEmpire(previousOwnerId);
    if (previous) detachColonyFromEmpire(previous, system.id);
  }
  delete system.rivalCapital;
  system.capturedTurn = state.turn;

  if (newOwnerId === "player") {
    delete system.owner;
    initializeCapturedColony(system);
    return {
      systemId: system.id,
      name: system.name,
      sectorId: system.sectorId,
      previousOwnerId: previousOwnerId,
      ownerId: "player",
      capital: wasCapital
    };
  }

  const empire = getEmpire(newOwnerId);
  if (!empire) return null;
  system.owner = empire.id;
  system.colonized = false;
  system.rivalSinceTurn = state.turn;
  if (!Array.isArray(empire.systems)) empire.systems = [];
  if (empire.systems.indexOf(system.id) === -1) empire.systems.push(system.id);
  trackWarCapture(empire.id, previousOwnerId);
  if (!empire.stats) empire.stats = {};
  empire.stats.coloniesCaptured = (empire.stats.coloniesCaptured || 0) + 1;
  if (!empire.capitalSystemId || !empire.capitalKey) reassignRivalCapital(empire);
  return {
    systemId: system.id,
    name: system.name,
    sectorId: system.sectorId,
    previousOwnerId: previousOwnerId,
    ownerId: empire.id,
    capital: wasCapital
  };
}

/* The raze variant: the world is emptied and left unclaimed. Used when
   CONFIG.siege.captureEnabled is false, and by any caller that wants a
   destroyed rather than a conquered colony. */
function razeColony(system) {
  if (!system) return null;
  const previousOwnerId = getColonyOwnerId(system);
  if (!previousOwnerId) return null;
  const wasCapital = !!system.home;
  clearSystemSiege(system);
  if (previousOwnerId !== "player") {
    const previous = getEmpire(previousOwnerId);
    if (previous) detachColonyFromEmpire(previous, system.id);
  }
  delete system.owner;
  delete system.rivalCapital;
  system.colonized = false;
  system.razedTurn = state.turn;
  /* A razed world still counts as a loss for the power that held it. */
  if (previousOwnerId !== "player") {
    const previous = getEmpire(previousOwnerId);
    if (previous && previous.campaign) previous.campaign.lost = (previous.campaign.lost || 0) + 1;
  }
  return {
    systemId: system.id,
    name: system.name,
    sectorId: system.sectorId,
    previousOwnerId: previousOwnerId,
    ownerId: null,
    capital: wasCapital
  };
}

function getActiveRaids() {
  const groups = {};
  (state.empires || []).forEach(function (empire) {
    getEmpireShipsWithPositions(empire).forEach(function (entry) {
      if (!entry.ship.raidTargetSectorId) return;
      if (!groups[empire.id]) groups[empire.id] = { empire: empire, ships: [] };
      groups[empire.id].ships.push(entry);
    });
  });
  return Object.keys(groups).map(function (id) { return groups[id]; });
}

function countActiveRaids() {
  return getActiveRaids().length;
}


