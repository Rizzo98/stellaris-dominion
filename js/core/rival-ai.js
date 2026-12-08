/* ============================================================
   RIVAL AI — a small state machine that simulates another empire
   Each rival owns one sector (its home) and runs one of five states:
   grow, patrol, fortify, raid or regroup. States are re-seeded with a
   weighted random roll every few turns. Actions spend a mineral reserve
   on corvettes, claims unowned systems in the home sector, raises one
   stronghold over the central approach, and sends raiders across lanes
   toward nearby player space. Rival fleets use the same per-hex path model
   as player ships but are allowed to use lane jumps without a gate; their
   logistics are abstracted. They cross at the same lane ports as the player.
   ============================================================ */

function getEmpireIncome(empire) {
  const archetype = getEmpireArchetype(empire);
  const base = 1 + Math.ceil(empire.ring / 2) + (archetype.incomeBonus || 0);
  return base + getEmpireColonyCount(empire);
}

function rivalEconomyTick(empire) {
  const upkeep = getEmpireStrongholds(empire).filter(function (entry) {
    return !entry.structure.underConstruction;
  }).length;
  empire.minerals = Math.max(0, empire.minerals + getEmpireIncome(empire) - upkeep);
}

/* ---------- lane routing ---------- */

function getSectorLaneDistances(fromId) {
  const distances = {};
  if (!getSector(fromId)) return distances;
  distances[fromId] = 0;
  const queue = [fromId];
  let head = 0;
  while (head < queue.length) {
    const id = queue[head];
    head += 1;
    const sector = getSector(id);
    if (!sector) continue;
    sector.neighbors.forEach(function (nextId) {
      if (Object.prototype.hasOwnProperty.call(distances, nextId)) return;
      distances[nextId] = distances[id] + 1;
      queue.push(nextId);
    });
  }
  return distances;
}

function getSectorLanePath(fromId, toId) {
  if (fromId === toId) return [fromId];
  if (!getSector(fromId) || !getSector(toId)) return null;
  const previous = {};
  previous[fromId] = null;
  const queue = [fromId];
  let head = 0;
  while (head < queue.length) {
    const id = queue[head];
    head += 1;
    const sector = getSector(id);
    if (!sector) continue;
    for (let i = 0; i < sector.neighbors.length; i += 1) {
      const nextId = sector.neighbors[i];
      if (Object.prototype.hasOwnProperty.call(previous, nextId)) continue;
      previous[nextId] = id;
      if (nextId === toId) {
        const path = [toId];
        let cursor = id;
        while (cursor != null) {
          path.unshift(cursor);
          cursor = previous[cursor];
        }
        return path;
      }
      queue.push(nextId);
    }
  }
  return null;
}

/* "Nearby" is a flat lane reach: an empire does not project force across the
   whole galaxy. Outer powers become dangerous as the player expands toward
   them, or when the player enters their own sector. */
function getRaidLaneRange() {
  const cfg = CONFIG.rivals || {};
  const range = cfg.raidLaneRange == null ? 2 : cfg.raidLaneRange;
  return Math.max(0, Math.floor(range));
}

/* Every colony this empire could attack: hostile-owned, within lane reach and
   not already its own. Each entry carries what an assault would face and how
   far the fleet must travel. The campaign's enemy comes first so a war has a
   front instead of a new target every turn; distance breaks the tie, and a
   weaker world wins between two worlds the same distance away. */
function getEmpireAttackTargets(empire) {
  const out = [];
  if (!empire || !state || !Array.isArray(state.systems)) return out;
  const range = getRaidLaneRange();
  const distances = getSectorLaneDistances(empire.sectorId);
  const campaign = getEmpireCampaign(empire);
  state.systems.forEach(function (system) {
    const ownerId = getColonyOwnerId(system);
    if (!ownerId || ownerId === empire.id) return;
    if (!areEmpiresHostile(empire.id, ownerId)) return;
    const distance = distances[system.sectorId];
    if (typeof distance !== "number" || distance > range) return;
    out.push({
      system: system,
      systemId: system.id,
      sectorId: system.sectorId,
      enemyId: ownerId,
      distance: distance,
      defence: getColonyDefense(system),
      campaign: !!campaign && campaign.enemyId === ownerId
    });
  });
  out.sort(function (a, b) {
    if (a.campaign !== b.campaign) return a.campaign ? -1 : 1;
    if (a.distance !== b.distance) return a.distance - b.distance;
    if (a.defence !== b.defence) return a.defence - b.defence;
    return a.systemId.localeCompare(b.systemId);
  });
  return out;
}

function pickEmpireAttackTarget(empire) {
  const targets = getEmpireAttackTargets(empire);
  return targets.length ? targets[0] : null;
}

/* Sectors worth sending a fleet into, one entry per sector. A sector holding
   a hostile colony is always worth a raid; a sector where the player has
   ships or stations but no colony still is, because a raider can fight the
   fleet. */
function getEmpireRaidTargets(empire) {
  if (!empire) return [];
  const range = getRaidLaneRange();
  const distances = getSectorLaneDistances(empire.sectorId);
  const bySector = {};
  getEmpireAttackTargets(empire).forEach(function (target) {
    const sector = getSector(target.sectorId);
    if (!bySector[target.sectorId]) {
      bySector[target.sectorId] = {
        sectorId: target.sectorId,
        distance: target.distance,
        name: sector ? sector.name : target.sectorId,
        enemyId: target.enemyId,
        colonies: 0
      };
    }
    bySector[target.sectorId].colonies += 1;
  });
  if (areEmpiresHostile(empire.id, "player")) {
    getPlayerPresenceSectors().forEach(function (sectorId) {
      if (bySector[sectorId]) return;
      if (!Object.prototype.hasOwnProperty.call(distances, sectorId)) return;
      const distance = distances[sectorId];
      if (distance === 0) return; // own sector is handled by the local focus
      if (distance > range) return;
      const sector = getSector(sectorId);
      bySector[sectorId] = {
        sectorId: sectorId,
        distance: distance,
        name: sector ? sector.name : sectorId,
        enemyId: "player",
        colonies: 0
      };
    });
  }
  const targets = Object.keys(bySector).map(function (id) { return bySector[id]; });
  targets.sort(function (a, b) {
    if (a.distance !== b.distance) return a.distance - b.distance;
    if (a.colonies !== b.colonies) return b.colonies - a.colonies;
    return a.sectorId.localeCompare(b.sectorId);
  });
  return targets;
}

/* Lane distance from an empire's home to the closest colony another power
   holds. Null when the other power holds nothing at all. */
function getEmpireColonyLaneDistance(empire, other) {
  if (!empire || !other) return null;
  const distances = getSectorLaneDistances(empire.sectorId);
  let best = null;
  (other.systems || []).forEach(function (id) {
    const system = getSystem(id);
    if (!system || system.owner !== other.id) return;
    const distance = distances[system.sectorId];
    if (typeof distance !== "number") return;
    if (best == null || distance < best) best = distance;
  });
  return best;
}

function getRivalShipPosition(empire, ship) {
  if (!empire || !ship) return null;
  const positions = getEmpireShipsWithPositions(empire);
  for (let i = 0; i < positions.length; i += 1) {
    if (positions[i].ship === ship) return positions[i];
  }
  return null;
}

/* Where a raider should stand in the target sector: a hostile colony first (a
   siege is what a raid is for), then a hostile station, then a hostile fleet.
   A neutral power's property is not a target, so two neighbours can share a
   sector without the raid dragging one of them into the other's war. */
function getRaidFocusKey(empire, sectorId, fromRow, fromCol) {
  const sector = getSector(sectorId);
  if (!sector) return hexKey(0, 0);
  const ownerId = empire ? empire.id : null;
  const originRow = typeof fromRow === "number" ? fromRow : sector.entryRow;
  const originCol = typeof fromCol === "number" ? fromCol : sector.entryCol;

  const candidates = [];
  state.systems.forEach(function (system) {
    if (system.sectorId !== sectorId) return;
    const colonyOwner = getColonyOwnerId(system);
    if (!colonyOwner || !areEmpiresHostile(ownerId, colonyOwner)) return;
    candidates.push({ key: hexKey(system.row, system.col), row: system.row, col: system.col, priority: 0 });
  });
  Object.keys(sector.structures || {}).forEach(function (key) {
    const structure = sector.structures[key];
    if (!structure) return;
    const structureOwner = isPlayerStructure(structure) ? "player" : structure.owner;
    if (!structureOwner || structureOwner === ownerId) return;
    if (!areEmpiresHostile(ownerId, structureOwner)) return;
    const pos = parseHexKey(key);
    candidates.push({ key: key, row: pos.row, col: pos.col, priority: 1 });
  });
  function considerFleets(fleets, side) {
    Object.keys(fleets || {}).forEach(function (key) {
      const ships = fleets[key] || [];
      const hostile = ships.some(function (ship) {
        if (!ship) return false;
        return canSidesEngage(ownerId, ship.owner || side);
      });
      if (!hostile) return;
      const pos = parseHexKey(key);
      candidates.push({ key: key, row: pos.row, col: pos.col, priority: 2 });
    });
  }
  considerFleets(sector.fleets, "player");
  considerFleets(sector.rivalFleets, null);

  if (!candidates.length) return hexKey(sector.entryRow, sector.entryCol);
  candidates.sort(function (a, b) {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const da = hexDistance(originRow, originCol, a.row, a.col);
    const db = hexDistance(originRow, originCol, b.row, b.col);
    if (da !== db) return da - db;
    return a.key.localeCompare(b.key);
  });
  return candidates[0].key;
}

function orderRivalToHex(empire, ship, targetSectorId, targetKey, position) {
  const here = position || getRivalShipPosition(empire, ship);
  if (!here) return false;
  const targetSector = getSector(targetSectorId);
  if (!targetSector) return false;

  if (here.sectorId === targetSectorId) {
    /* The target is local: a queued lane jump would take the ship away. */
    delete ship.jumpSector;
    if (here.key === targetKey) {
      delete ship.path;
      delete ship.pathSectorId;
      return true;
    }
    if (ship.path && ship.pathSectorId === here.sectorId && ship.path.length) return true;
    const path = findHexPath(here.pos.row, here.pos.col, parseHexKey(targetKey).row, parseHexKey(targetKey).col);
    if (!path || !path.length) return false;
    ship.path = path;
    ship.pathSectorId = here.sectorId;
    delete ship.jumpSector;
    return true;
  }

  const lanePath = getSectorLanePath(here.sectorId, targetSectorId);
  if (!lanePath || lanePath.length < 2) return false;
  const nextSectorId = lanePath[1];
  const currentSector = getSector(here.sectorId);
  if (!currentSector) return false;
  /* A rival crosses at the local port facing the next lane, just like a
     player fleet. The reverse port is used on arrival. */
  const departureKey = getLandingHexFor(currentSector, nextSectorId);
  const departure = parseHexKey(departureKey);

  if (here.key === departureKey) {
    if (!ship.path || !ship.path.length) {
      ship.jumpSector = nextSectorId;
      delete ship.path;
      delete ship.pathSectorId;
      return true;
    }
  }
  if (ship.path && ship.pathSectorId === here.sectorId && ship.path.length) return true;
  if (ship.jumpSector) return true;

  const path = findHexPath(here.pos.row, here.pos.col, departure.row, departure.col);
  if (!path) return false;
  if (!path.length) {
    ship.jumpSector = nextSectorId;
    delete ship.path;
    delete ship.pathSectorId;
    return true;
  }
  ship.path = path;
  ship.pathSectorId = here.sectorId;
  return true;
}

/* ---------- AI actions ---------- */

function getColonizableSystems(empire) {
  if (!empire) return [];
  return state.systems.filter(function (system) {
    return system.sectorId === empire.sectorId && !system.owner && !system.colonized;
  });
}

function maybeRecruit(empire) {
  const cfg = CONFIG.rivals || {};
  const rng = state.military.rng;
  const ships = getEmpireShips(empire);
  if (ships.length >= empire.fleetCap) return false;
  /* A power that has lost every colony has nowhere to lay a hull down. */
  if (!empire.capitalKey) return false;
  const sector = getSector(empire.sectorId);
  if (!sector) return false;
  const cost = SHIP_TYPES.corvette.cost.minerals;
  if (empire.minerals < cost) return false;
  const archetype = getEmpireArchetype(empire);
  const chance = clamp(0.42 + empire.ring * 0.06 + (archetype.growthBias - 1) * 0.12, 0.2, 0.9);
  if (rng() > chance) return false;
  empire.minerals -= cost;
  const ship = createRivalShip(empire, empire.stateId !== "raid");
  sector.rivalFleets[empire.capitalKey] = (sector.rivalFleets[empire.capitalKey] || []).concat(ship);
  empire.stats.shipsBuilt += 1;
  empire.lastAction = "Laid down a corvette";
  empire.lastActionTurn = state.turn;
  return true;
}

function maybeColonize(empire) {
  const rng = state.military.rng;
  if (getEmpireColonyCount(empire) >= empire.colonyCap) return false;
  const candidates = getColonizableSystems(empire);
  if (!candidates.length) return false;
  const cost = 10;
  if (empire.minerals < cost) return false;
  const archetype = getEmpireArchetype(empire);
  const chance = clamp(0.28 + empire.ring * 0.035 + (archetype.growthBias - 1) * 0.12, 0.12, 0.72);
  if (rng() > chance) return false;
  const system = rngPick(rng, candidates);
  empire.minerals -= cost;
  system.owner = empire.id;
  system.rivalSinceTurn = state.turn;
  empire.systems.push(system.id);
  empire.stats.coloniesFounded += 1;
  /* A beaten power that settles again gets its capital back. */
  if (!empire.capitalKey) reassignRivalCapital(empire);
  empire.lastAction = "Settled " + system.name;
  empire.lastActionTurn = state.turn;
  return true;
}

function maybeBuildStronghold(empire) {
  const rng = state.military.rng;
  if (getEmpireStrongholds(empire).length) return false;
  const def = STRUCTURE_TYPES.stronghold;
  if (empire.minerals < def.cost.minerals) return false;
  const sector = getSector(empire.sectorId);
  if (!sector) return false;
  const entryKey = hexKey(sector.entryRow, sector.entryCol);
  const targetKey = !sector.structures[entryKey] ? entryKey
    : (!sector.structures[empire.capitalKey] ? empire.capitalKey : null);
  if (!targetKey) return false;
  const chance = clamp(0.38 + empire.ring * 0.05, 0.3, 0.85);
  if (rng() > chance) return false;
  empire.minerals -= def.cost.minerals;
  /* A rival platform obeys the same build time as the player's builders. */
  sector.structures[targetKey] = startConstructionJob({
    type: "stronghold",
    owner: empire.id,
    underConstruction: true,
    hull: def.hull
  }, getStructureBuildTurns("stronghold"));
  empire.lastAction = "Raised a stronghold in " + sector.name;
  empire.lastActionTurn = state.turn;
  return true;
}

function setHomePatrols(empire) {
  const homeSectorId = empire.sectorId;
  /* No colonies left means no home station to recall to; the surviving hulls
     simply hold their ground until the power settles somewhere again. */
  const anchorKey = empire.capitalKey || null;
  getEmpireShipsWithPositions(empire).forEach(function (entry) {
    const ship = entry.ship;
    if (ship.raidTargetSectorId) return;
    if (entry.sectorId !== homeSectorId) {
      if (!ship.path && !ship.jumpSector && anchorKey) {
        ship.returnHome = true;
        orderRivalToHex(empire, ship, homeSectorId, anchorKey, entry);
      }
      return;
    }
    ship.returnHome = false;
    if (!ship.path && !ship.jumpSector) {
      ship.patrol = true;
      /* Rival stations work like the player's: the zone stays where the
         patrol was set, and a hull recalled after a raid anchors anew. */
      if (!ship.patrolHomeKey || ship.patrolHomeSectorId !== homeSectorId) {
        setShipPatrolStation(ship, homeSectorId, entry.key);
      }
    }
  });
}

function getEmpireRaiders(empire) {
  return getEmpireShipsWithPositions(empire).filter(function (entry) {
    return !!entry.ship.raidTargetSectorId;
  });
}

function getEmpireRaidGroupSize(empire) {
  return clamp(1 + Math.floor(empire.ring / 2), 1, 3);
}

function orderRaidShips(empire, targetSectorId) {
  /* Retarget any raider already in the field, then pick a new group only
     when the empire has no raiders left. */
  const existing = getEmpireRaiders(empire);
  existing.forEach(function (entry) {
    if (entry.ship.raidTargetSectorId === targetSectorId) return;
    entry.ship.raidTargetSectorId = targetSectorId;
    entry.ship.returnHome = false;
    entry.ship.patrol = false;
    clearShipPatrolStation(entry.ship);
    delete entry.ship.path;
    delete entry.ship.pathSectorId;
    delete entry.ship.jumpSector;
  });
  const raiders = existing.filter(function (entry) {
    return entry.ship.raidTargetSectorId === targetSectorId;
  });
  const group = raiders.length ? raiders : (function () {
    const available = getEmpireShipsWithPositions(empire).filter(function (entry) {
      return !entry.ship.raidTargetSectorId && entry.sectorId === empire.sectorId;
    });
    available.sort(function (a, b) {
      const hullA = getShipHull(a.ship);
      const hullB = getShipHull(b.ship);
      if (hullA !== hullB) return hullB - hullA;
      return a.ship.id.localeCompare(b.ship.id);
    });
    const picked = available.slice(0, getEmpireRaidGroupSize(empire));
    picked.forEach(function (entry) {
      entry.ship.raidTargetSectorId = targetSectorId;
      entry.ship.returnHome = false;
      entry.ship.patrol = false;
      clearShipPatrolStation(entry.ship);
      delete entry.ship.path;
      delete entry.ship.pathSectorId;
      delete entry.ship.jumpSector;
    });
    if (picked.length) {
      const sector = getSector(targetSectorId);
      /* Two different dispatches. A raid the player has to answer is named
         (anonymously until first contact), and a campaign against another
         power only appears once the player can see where it is going: an
         uncharted sector name would be intel the player never earned. */
      const againstPlayer = areEmpiresHostile(empire.id, "player") &&
        sectorHasPlayerPresence(sector);
      if (againstPlayer) {
        const raidName = empire.met ? empire.name : "Unidentified raiders";
        pushMilitaryLog({
          tone: "raid-start",
          empireId: empire.met ? empire.id : null,
          text: raidName + (empire.met ? " launches" : " launch") +
            " a raid toward " + getSectorLabel(sector)
        });
      } else if (empire.met && sectorHasCharts(sector)) {
        pushMilitaryLog({
          tone: "rival",
          empireId: empire.id,
          text: empire.name + " moves against " + sector.name
        });
      }
    }
    return picked;
  })();

  if (!group.length) return false;

  group.forEach(function (entry) {
    const targetKey = getRaidFocusKey(empire, targetSectorId, entry.pos.row, entry.pos.col);
    orderRivalToHex(empire, entry.ship, targetSectorId, targetKey, entry);
  });
  empire.raidStartedTurn = state.turn;
  /* A target sector the player has never named stays unnamed in the dispatch
     text too: the trace is read on a screen like every other label. */
  empire.lastAction = "Raiding " + getSectorLabel(getSector(targetSectorId));
  empire.lastActionTurn = state.turn;
  return true;
}

/* A raid heads for the best hostile colony in reach. Only when no colony of
   a hostile power is close does it settle for a sector where the player has
   hulls or stations, which is the old "raid player space" behaviour. */
function launchRaid(empire) {
  const attack = pickEmpireAttackTarget(empire);
  if (attack) return orderRaidShips(empire, attack.sectorId);
  const targets = getEmpireRaidTargets(empire);
  if (targets.length) return orderRaidShips(empire, targets[0].sectorId);
  /* The player may be sitting in the empire's own sector; raid locally. */
  if (areEmpiresHostile(empire.id, "player") &&
      getPlayerPresenceSectors().indexOf(empire.sectorId) !== -1) {
    return orderRaidShips(empire, empire.sectorId);
  }
  return false;
}

function recallRaiders(empire) {
  getEmpireShipsWithPositions(empire).forEach(function (entry) {
    const ship = entry.ship;
    if (ship.raidTargetSectorId) {
      ship.raidTargetSectorId = null;
      ship.returnHome = true;
      delete ship.path;
      delete ship.pathSectorId;
      delete ship.jumpSector;
    }
    if (empire.capitalKey && entry.sectorId === empire.sectorId && entry.key === empire.capitalKey) {
      ship.returnHome = false;
      ship.patrol = true;
      setShipPatrolStation(ship, entry.sectorId, entry.key);
      return;
    }
    if (ship.returnHome && empire.capitalKey) {
      orderRivalToHex(empire, ship, empire.sectorId, empire.capitalKey, entry);
    }
  });
}

/* ---------- diplomacy ---------- */

/* Wars one empire fights against other powers. The player's standing war is
   not counted here: it is the default the game shipped with, not a decision
   the AI made, so it does not use up the empire's appetite for a fight. */
function getRivalWars(empire) {
  const out = [];
  if (!empire) return out;
  (state.empires || []).forEach(function (other) {
    if (!other || other.id === empire.id || other.active === false) return;
    if (getEmpireRelation(empire, other.id).stance !== "war") return;
    out.push(other);
  });
  return out;
}

/* Neighbouring powers this empire could attack: alive, still neutral toward
   it, and holding a colony inside raid reach. Weakest of the closest comes
   first, which is what an opportunist would do. */
function getRivalWarCandidates(empire) {
  const out = [];
  if (!empire) return out;
  const reach = getRaidLaneRange();
  (state.empires || []).forEach(function (other) {
    if (!other || other.id === empire.id || other.active === false) return;
    if (getEmpireRelation(empire, other.id).stance !== "neutral") return;
    const distance = getEmpireColonyLaneDistance(empire, other);
    if (distance == null || distance > reach) return;
    out.push({ empire: other, distance: distance, power: getEmpirePower(other) });
  });
  out.sort(function (a, b) {
    if (a.distance !== b.distance) return a.distance - b.distance;
    if (a.power !== b.power) return a.power - b.power;
    return a.empire.id.localeCompare(b.empire.id);
  });
  return out;
}

/* A declaration or a peace reaches the dispatch log only when both powers are
   known. A name the player has never charted would be a contact they did not
   earn, and the fog is a rule for the AI too. */
function logRivalWar(empire, other, kind) {
  if (!empire || !other || !empire.met || !other.met) return false;
  pushMilitaryLog({
    tone: kind === "peace" ? "hold" : "war",
    empireId: empire.id,
    text: kind === "peace"
      ? empire.name + " and " + other.name + " make peace"
      : empire.name + " declares war on " + other.name
  });
  return true;
}

/* A player colony the empire could actually reach with its raiders: within raid
   lane range of its own sector. A truce with a power that cannot reach the
   player is safe for reasons of geography, not of goodwill. */
function getPlayerColonyInReach(empire) {
  if (!empire || !state || !Array.isArray(state.systems)) return null;
  const range = getRaidLaneRange();
  const distances = getSectorLaneDistances(empire.sectorId);
  for (let i = 0; i < state.systems.length; i += 1) {
    const system = state.systems[i];
    if (!system || getColonyOwnerId(system) !== "player") continue;
    const distance = distances[system.sectorId];
    if (typeof distance !== "number" || distance > range) continue;
    return system;
  }
  return null;
}

/* One roll per empire per turn, made only once every cheap check has passed:
   a declaration is rare, and the military RNG stream stays untouched on the
   turns where nothing could have happened. */
function maybeDeclareRivalWar(empire) {
  const cfg = getWarConfig();
  if (cfg.enabled === false || !empire) return false;
  if (!empire.capitalKey || !getEmpireColonyCount(empire)) return false;
  const turn = state.turn;
  if (turn < (cfg.minTurn == null ? 7 : cfg.minTurn)) return false;
  const cooldown = Math.max(0, cfg.declareCooldown == null ? 8 : cfg.declareCooldown);
  if (typeof empire.warDeclaredTurn === "number" && turn - empire.warDeclaredTurn < cooldown) return false;
  const maxWars = Math.max(0, cfg.maxConcurrent == null ? 1 : cfg.maxConcurrent);
  if (getRivalWars(empire).length >= maxWars) return false;

  const candidates = getRivalWarCandidates(empire);
  if (!candidates.length) return false;
  const minRatio = cfg.minFleetRatio == null ? 0.85 : cfg.minFleetRatio;
  const power = getEmpirePower(empire);
  const target = candidates.find(function (entry) {
    return power >= entry.power * minRatio;
  });
  if (!target) return false;

  const base = cfg.declareChance == null ? 0.14 : cfg.declareChance;
  const archetype = getEmpireArchetype(empire);
  const chance = clamp(base * (0.5 + empire.aggression) * (archetype.raidBias || 1), 0.01, 0.95);
  if (state.military.rng() > chance) return false;
  if (!declareWar(empire.id, target.empire.id)) return false;

  empire.warDeclaredTurn = turn;
  empire.lastAction = target.empire.met
    ? "Declared war on " + target.empire.name
    : "Declared war on a neighbouring power";
  empire.lastActionTurn = turn;
  logRivalWar(empire, target.empire, "war");
  return true;
}

/* A power that made peace with the player — a ceasefire, and then the quiet
   that follows one — takes the war up again once the goodwill has run out,
   unless a non-aggression pact or an alliance binds it. Without this a truce
   would be a permanent off-switch and no treaty would be worth the ink. */
function maybeDeclareWarOnPlayer(empire) {
  const cfg = getWarConfig();
  if (cfg.enabled === false || cfg.redeclare === false) return false;
  if (!empire || !empire.met || !empire.capitalKey || !getEmpireColonyCount(empire)) return false;
  const relation = getEmpireRelation(empire, "player");
  if (!relation || relation.stance !== "neutral") return false;
  if (hasNonAggressionPact(empire)) return false;
  const turn = state.turn;
  if (turn < (cfg.minTurn == null ? 7 : cfg.minTurn)) return false;
  const cooldown = Math.max(0, cfg.declareCooldown == null ? 8 : cfg.declareCooldown);
  if (typeof empire.warDeclaredTurn === "number" && turn - empire.warDeclaredTurn < cooldown) return false;
  const floor = cfg.redeclareOpinion == null ? 0 : cfg.redeclareOpinion;
  if (relation.opinion > floor) return false;
  if (!getPlayerColonyInReach(empire)) return false;
  const base = cfg.declareChance == null ? 0.14 : cfg.declareChance;
  const share = cfg.redeclareChance == null ? 0.5 : cfg.redeclareChance;
  const archetype = getEmpireArchetype(empire);
  const chance = clamp(base * share * (0.5 + empire.aggression) * (archetype.raidBias || 1), 0.01, 0.95);
  if (state.military.rng() > chance) return false;
  if (!declareWar(empire.id, "player")) return false;
  empire.warDeclaredTurn = turn;
  empire.lastAction = "Declared war on you again";
  empire.lastActionTurn = turn;
  pushMilitaryLog({
    tone: "war",
    empireId: empire.id,
    text: empire.name + " declares war on you · the truce is over"
  });
  if (typeof toast === "function") toast("⚔ " + empire.name + " declares war");
  return true;
}

/* A war ends when the enemy has nothing left to defend, or when the campaign
   has stalled long enough for either side to sue for peace. A power that is
   winning keeps going: the roll only happens while it has taken no world. */
function maybeEndRivalWars(empire) {
  const cfg = getWarConfig();
  const wars = getRivalWars(empire);
  if (!wars.length) return 0;
  const peaceAfter = Math.max(1, cfg.peaceAfterTurns == null ? 18 : cfg.peaceAfterTurns);
  const peaceChance = cfg.peaceChance == null ? 0.3 : cfg.peaceChance;
  const campaign = getEmpireCampaign(empire);
  const stalled = !campaign || !campaign.taken;
  let ended = 0;
  wars.forEach(function (other) {
    const beaten = !other.capitalKey || !getEmpireColonyCount(other);
    if (!beaten) {
      if (!stalled) return;
      const relation = getEmpireRelation(empire, other.id);
      const age = typeof relation.sinceTurn === "number" ? state.turn - relation.sinceTurn : 0;
      if (age < peaceAfter) return;
      if (state.military.rng() > peaceChance) return;
    }
    if (!makePeace(empire.id, other.id)) return;
    ended += 1;
    logRivalWar(empire, other, "peace");
  });
  return ended;
}

/* ---------- diplomacy between the player and a rival ---------- */

/* A power answers whatever the player has put on the table. The decision is
   the same evaluateOffer the dossier reads, so the clause written to the log
   is the clause the player can find on the card. */
function answerPlayerOffers(empire) {
  if (!empire || !isDiplomacyEnabled()) return false;
  const offers = getDiplomacyOffers().filter(function (offer) {
    return offer.toId === empire.id && offer.fromId === "player";
  });
  let answered = false;
  offers.forEach(function (offer) {
    const decision = evaluateOffer(empire, offer.kind, offer.terms);
    if (!removeOffer(offer.id)) return;
    answered = true;
    if (!decision.accept) {
      logDiplomacy(empire, "diplo",
        empire.name + " refuses your " + getOfferKindLabel(offer.kind) + " offer · " + decision.reason);
      return;
    }
    if (offer.kind === "peace") {
      const cfg = getDiplomacyConfig();
      makePeace(empire.id, "player", {
        opinion: clamp(
          getEmpireOpinion(empire, "player") + (cfg.opinionCeasefire == null ? 15 : cfg.opinionCeasefire),
          DIPLOMACY_OPINION_MIN,
          DIPLOMACY_OPINION_MAX
        )
      });
      empire.lastAction = "Agreed to a ceasefire with you";
      empire.lastActionTurn = state.turn;
      logDiplomacy(empire, "hold", empire.name + " agrees to a ceasefire · " + decision.reason);
    } else if (offer.kind === "alliance") {
      empire.lastAction = "Signed an alliance with you";
      empire.lastActionTurn = state.turn;
      formAlliance(empire.id, "player");
    } else if (offer.kind === "nap" || offer.kind === "research") {
      signEmpirePact(empire, offer.kind);
      logDiplomacy(empire, "hold",
        empire.name + " agrees to " + getOfferKindPhrase(offer.kind) + " · " + decision.reason);
    } else if (offer.kind === "trade") {
      const result = executeTrade(empire, offer.terms.give, offer.terms.want);
      if (!result.ok) {
        logDiplomacy(empire, "diplo", empire.name + " lets the trade lapse · " + result.reason);
      }
    }
  });
  return answered;
}

/* A power short of war material asks the player for some and pays in the good
   it is least attached to. The terms are built to clear its own margin, so a
   threat the player can only take or leave: it is not a negotiation, it is an
   offer at the asking price. */
function buildRivalTradeOffer(empire) {
  if (!isExchangeEnabled() || !empire) return null;
  if (getTradeBlocker(empire)) return null;
  if (getEmpireOpinion(empire, "player") < 5) return null;
  const cfg = getExchangeConfig();
  const reserve = Math.max(0, Math.floor(empire.minerals || 0));
  const income = getEmpireIncome(empire);
  /* Only a power that is actually short asks: a full reserve is a power that
     is busy building, not one looking for a supplier. */
  if (reserve >= income * 3) return null;
  const cap = Math.max(1, Math.floor(cfg.maxAmount == null ? 30 : cfg.maxAmount));
  const margin = getExchangeMargin(empire);
  const oreUnit = getExchangePrice("minerals") * getEmpireAppetite(empire, "minerals");
  if (!(oreUnit > 0)) return null;
  /* It pays in the cheapest good it can: the one whose price per unit is
     lowest after its own appetite. A power never offers the dearer one. */
  const researchUnit = getExchangePrice("research") * getEmpireAppetite(empire, "research") * margin;
  const influenceUnit = getExchangePrice("influence") * getEmpireAppetite(empire, "influence") * margin;
  const want = researchUnit <= influenceUnit ? "research" : "influence";
  const unit = Math.min(researchUnit, influenceUnit);
  if (!(unit > 0)) return null;
  /* Two units at the least: a single crate is not worth an envoy. The ask grows
     to cover them, up to the per-deal cap. */
  const ask = clamp(Math.max(Math.ceil(income * 2), Math.ceil((2 * unit) / oreUnit)), 1, cap);
  if (getPlayerStock("minerals") < ask) return null;
  const pay = Math.min(cap, Math.floor((oreUnit * ask) / unit + 1e-9));
  if (pay < 2) return null;
  const terms = { give: { minerals: ask }, want: {} };
  terms.want[want] = pay;
  return terms;
}

/* A power with something to propose sends an envoy. The offer is a question
   for the player, so it waits in the inbox for offerTurns instead of being
   answered by the sender. */
function maybeOfferPlayer(empire) {
  const cfg = getDiplomacyConfig();
  if (!isDiplomacyEnabled() || !empire || !empire.met) return false;
  if (!getEmpireColonyCount(empire)) return false;
  const relation = getEmpireRelation(empire, "player");
  if (!relation) return false;
  const dip = getDiplomacyState();
  if (!dip) return false;
  const cooldown = Math.max(0, Math.floor(cfg.offerCooldown == null ? 6 : cfg.offerCooldown));
  const last = dip.lastOfferTurn[empire.id];
  if (typeof last === "number" && state.turn - last < cooldown) return false;
  if (getPendingOfferBetween("player", empire.id)) return false;
  const max = Math.max(1, Math.floor(cfg.maxOffers == null ? 4 : cfg.maxOffers));
  if (getPlayerOffers().length >= max) return false;

  let kind = null;
  let terms = null;
  if (relation.stance === "war") {
    /* Only a power that is losing the war sues for peace, and it needs a few
       turns of fighting before it knows that is what is happening. */
    if (state.turn >= 6 && getEmpireWarWeariness(empire) >= 0.2) kind = "peace";
  } else {
    /* A power with an empty reserve wants material more than paper, so it asks
       for ore before it offers any. */
    const trade = buildRivalTradeOffer(empire);
    if (trade && Math.max(0, Math.floor(empire.minerals || 0)) <= 0) {
      kind = "trade";
      terms = trade;
    }
    /* Paper: an alliance is the strongest thing a neutral power can offer, then
       the two pacts, cheapest first. A power already allied with the player
       does not ask for a lesser pact. */
    if (!kind && relation.stance === "neutral") {
      if (relation.opinion >= getAllianceOpinionThreshold(empire)) {
        kind = "alliance";
      } else if (!getPactBlocker(empire, "nap")) {
        kind = "nap";
      } else if (!getPactBlocker(empire, "research")) {
        kind = "research";
      }
    }
    /* No paper left to offer: a power short of material buys some and pays in
       the good it is least attached to. */
    if (!kind && trade) {
      kind = "trade";
      terms = trade;
    }
  }
  if (!kind) return false;
  const chance = clamp(cfg.offerChance == null ? 0.16 : cfg.offerChance, 0, 1);
  if (state.military.rng() > chance) return false;
  const offer = createOffer(empire.id, "player", kind, terms);
  if (!offer) return false;
  dip.lastOfferTurn[empire.id] = state.turn;
  empire.lastAction = "Sent an envoy to you";
  empire.lastActionTurn = state.turn;
  const termsLabel = getOfferTermsLabel(offer);
  logDiplomacy(empire, "diplo",
    empire.name + " proposes " + getOfferKindPhrase(kind) + (termsLabel ? " · " + termsLabel : ""));
  if (typeof toast === "function") {
    toast((kind === "peace" ? "⚖ " : "🤝 ") + empire.name + " proposes " + getOfferKindLabel(kind) +
      (termsLabel ? " · " + termsLabel : ""));
  }
  return true;
}

/* Mutual defence: an ally answers a power that is actually hurting the player
   — a siege on a player colony, or raiders in player space — rather than a
   stale declaration. One new war per turn, inside raid reach. */
function joinAllianceWars(empire) {
  const cfg = getDiplomacyConfig();
  if (!isDiplomacyEnabled() || !empire) return false;
  if (!isEmpireAlliedWithPlayer(empire)) return false;
  if (!empire.capitalKey || !getEmpireColonyCount(empire)) return false;
  const minOpinion = cfg.allyJoinWarOpinion == null ? 15 : cfg.allyJoinWarOpinion;
  if (getEmpireOpinion(empire, "player") < minOpinion) return false;
  const range = getRaidLaneRange();
  const candidates = [];
  (state.empires || []).forEach(function (other) {
    if (!other || other.id === empire.id || other.active === false) return;
    if (isEmpireAlliedWithPlayer(other)) return;
    if (getEmpireRelation(empire, other.id).stance !== "neutral") return;
    if (getEmpireRelation(other, "player").stance !== "war") return;
    if (!isEmpirePressingPlayer(other)) return;
    const distance = getEmpireColonyLaneDistance(empire, other);
    if (distance == null || distance > range) return;
    candidates.push({ empire: other, distance: distance, power: getEmpirePower(other) });
  });
  if (!candidates.length) return false;
  candidates.sort(function (a, b) {
    if (a.distance !== b.distance) return a.distance - b.distance;
    if (a.power !== b.power) return a.power - b.power;
    return a.empire.id.localeCompare(b.empire.id);
  });
  const target = candidates[0];
  if (!declareWar(empire.id, target.empire.id)) return false;
  pushMilitaryLog({
    tone: "alliance",
    empireId: empire.id,
    text: empire.name + " enters the war against " + getEmpireFogName(target.empire)
  });
  return true;
}

/* An alliance ends on its own when the goodwill that signed it is gone, when
   the ally has nothing left to hold, or when the player's two allies go to
   war and this one is the one the player can spare. */
function checkAllianceBreaks(empire) {
  const cfg = getDiplomacyConfig();
  if (!isDiplomacyEnabled() || !empire) return false;
  if (!isEmpireAlliedWithPlayer(empire)) return false;
  if (!getEmpireColonyCount(empire)) {
    return breakAlliance(empire.id, "player", "it lost its last colony");
  }
  const opinion = getEmpireOpinion(empire, "player");
  const floor = cfg.allyBreakOpinion == null ? 5 : cfg.allyBreakOpinion;
  if (opinion <= floor) {
    return breakAlliance(empire.id, "player", "goodwill fell to " + opinion);
  }
  const rivals = getPlayerAllies().filter(function (ally) {
    return ally.id !== empire.id && getEmpireRelation(empire, ally.id).stance === "war";
  });
  if (!rivals.length) return false;
  const other = rivals[0];
  const otherOpinion = getEmpireOpinion(other, "player");
  /* Only the less liked side lets go, and the id breaks a tie, so the pair
     never dissolves twice. */
  if (opinion < otherOpinion || (opinion === otherOpinion && empire.id < other.id)) {
    return breakAlliance(empire.id, "player", "it is at war with your ally " + other.name);
  }
  return false;
}

/* Runs before the state machine: a declaration changes which targets exist,
   so the same turn's RAID decision already sees the new war. */
function rivalDiplomacyTick(empire) {
  if (!empire) return false;
  const diplomacyOn = isDiplomacyEnabled();
  let changed = false;
  /* Opinion first, so a power answers the player with the standing it holds
     this turn rather than last turn's. */
  if (diplomacyOn) {
    if (empireOpinionTick(empire)) changed = true;
    if (answerPlayerOffers(empire)) changed = true;
    if (checkAllianceBreaks(empire)) changed = true;
  }

  const cfg = getWarConfig();
  if (cfg.enabled !== false) {
    /* A power with no colony left is out of the game as a belligerent. Its
       surviving hulls hold their ground and its wars against other powers
       lapse; the player's war stands, because the player never signed peace. */
    if (!getEmpireColonyCount(empire)) {
      let ended = endEmpireWars(empire, { keepPlayer: true });
      if (diplomacyOn) ended += endEmpirePacts(empire);
      if (ended) {
        if (empire.met) {
          pushMilitaryLog({
            tone: "rival",
            empireId: empire.id,
            text: empire.name + " holds no worlds · its wars lapse"
          });
        }
        empire.lastAction = "Lost its last colony";
        empire.lastActionTurn = state.turn;
        return true;
      }
      return changed;
    }
    /* Peace first: a war that just ended must not be replaced by a new one in
       the same tick. */
    const ended = maybeEndRivalWars(empire);
    const declared = maybeDeclareRivalWar(empire);
    /* A truce is not a peace: a power with no goodwill left renews the war,
       unless a pact stops it. A fresh declaration stamps warDeclaredTurn, so
       this cannot fire in the same tick as a rival war. */
    const renewed = maybeDeclareWarOnPlayer(empire);
    if (declared || ended > 0 || renewed) changed = true;
  }

  if (diplomacyOn) {
    if (joinAllianceWars(empire)) changed = true;
    if (maybeOfferPlayer(empire)) changed = true;
  }
  return changed;
}

/* ---------- decision trace ---------- */

/* Why the roll landed where it did, in the dossier's language. The state
   labels say what an empire is doing; this says why, which is the difference
   between a machine the player can read and one that looks random. */
function describeStateChoice(nextId, context) {
  const ctx = context || {};
  switch (nextId) {
    case "grow":
      return ctx.canColonize ? "a free system in its home sector" : "a fleet below its cap";
    case "patrol":
      return ctx.enemyNear ? "a hostile border one lane out" : "quiet borders";
    case "fortify":
      return ctx.strongholds < 1 ? "no stronghold yet" : "an outer-ring posture";
    case "raid":
      if (ctx.sieging) return "a siege already under way";
      if (ctx.campaign) return "a war it is already fighting";
      return ctx.targets ? "an enemy colony in reach" : "a hostile fleet to hunt";
    case "regroup":
      return ctx.raiders ? "raiders already in the field" : "rebuilding after a raid";
    default:
      return "";
  }
}

/* What the empire's fleet is actually doing right now. A siege is the most
   specific state a rival can be in, so it wins the description. */
function describeRivalActivity(empire) {
  const sieges = getEmpireSieges(empire);
  if (sieges.length) {
    const first = sieges[0];
    const info = first.info;
    return "Pressing " + getColonyFogLabel(first.system) + " · " + info.progress + "/" + info.needed;
  }
  const raiders = getEmpireRaiders(empire);
  if (raiders.length) {
    const campaign = getEmpireCampaign(empire);
    const enemy = campaign && campaign.enemyId !== "player" ? getEmpire(campaign.enemyId) : null;
    const target = enemy && enemy.met ? " against " + (enemy.short || enemy.name) : "";
    return "Raiders in the field" + target + " · " +
      raiders.length + (raiders.length === 1 ? " hull" : " hulls");
  }
  const patrols = getEmpireShips(empire).filter(function (ship) { return ship.patrol; }).length;
  if (patrols) return "Holding " + patrols + (patrols === 1 ? " station" : " stations");
  return "No fleet activity";
}

/* ---------- state machine ---------- */

function chooseRivalState(empire) {
  const rng = state.military.rng;
  const cfg = CONFIG.rivals || {};
  const archetype = getEmpireArchetype(empire);
  const ships = getEmpireShips(empire);
  const fleetCount = ships.length;
  const strongholds = getEmpireStrongholds(empire);
  const targets = getEmpireRaidTargets(empire);
  const campaign = getEmpireCampaign(empire);
  const canColonize = getEmpireColonyCount(empire) < empire.colonyCap &&
    getColonizableSystems(empire).length > 0;
  /* "Near" now means any hostile border, not only the player's: a rival at war
     with its neighbour keeps its fleet at home just as it does when the
     player is one lane out. */
  const enemyNear = targets.length > 0 && targets[0].distance <= 1;
  const activeRaids = countActiveRaids();

  const weights = {
    grow: 2.2 + (fleetCount < empire.fleetCap ? 1.1 : 0) +
      (canColonize ? 1.4 : 0) + archetype.growthBias,
    patrol: 1.1 + (enemyNear ? 1.8 : 0) + (fleetCount > 0 ? 0.5 : 0),
    fortify: 1.0 + (empire.ring >= 2 ? 0.7 : 0) + (strongholds.length < 1 ? 1.4 : 0),
    raid: 0,
    regroup: 0.4 + (getEmpireRaiders(empire).length ? 1.6 : 0)
  };
  if (state.turn >= (cfg.raidMinTurn == null ? 4 : cfg.raidMinTurn) &&
      fleetCount > 0 &&
      activeRaids < (cfg.maxConcurrentRaids == null ? 2 : cfg.maxConcurrentRaids)) {
    if (targets.length) {
      weights.raid = empire.aggression * 9 * (archetype.raidBias || 1) *
        (enemyNear ? 1.35 : 1) * (campaign ? 1.2 : 1);
    }
  }
  if (!fleetCount) {
    weights.raid = 0;
    weights.grow += 3;
    weights.patrol = 0.4;
    weights.regroup = 0.2;
  }

  const ids = RIVAL_AI_STATE_ORDER;
  let total = 0;
  ids.forEach(function (id) { total += Math.max(0, weights[id] || 0); });
  let nextId = "grow";
  if (total <= 0) {
    nextId = "grow";
  } else {
    let roll = rng() * total;
    for (let i = 0; i < ids.length; i += 1) {
      roll -= Math.max(0, weights[ids[i]] || 0);
      if (roll < 0) { nextId = ids[i]; break; }
    }
  }

  const previous = empire.stateId;
  empire.stateId = nextId;
  empire.stateSinceTurn = state.turn;
  empire.lastDecision = {
    turn: state.turn,
    stateId: nextId,
    reason: describeStateChoice(nextId, {
      canColonize: canColonize,
      enemyNear: enemyNear,
      strongholds: strongholds.length,
      raiders: getEmpireRaiders(empire).length,
      sieging: getEmpireSieges(empire).length > 0,
      campaign: !!campaign,
      targets: targets.length
    })
  };
  const minTurns = cfg.stateMinTurns == null ? 2 : cfg.stateMinTurns;
  const maxTurns = cfg.stateMaxTurns == null ? 4 : cfg.stateMaxTurns;
  /* Raids must survive the trip: a rim power can spend several turns
     reaching a departure port and jumping a lane before it makes contact. */
  empire.stateTurns = nextId === "raid"
    ? 8 + rngInt(rng, 0, 4)
    : rngInt(rng, minTurns, maxTurns);

  if (previous !== nextId && empire.met) {
    const def = RIVAL_AI_STATES[nextId];
    pushMilitaryLog({
      tone: "rival",
      empireId: empire.id,
      text: empire.name + " shifts to " + (def ? def.label : nextId)
    });
  }
  return nextId;
}

function rivalTurnForEmpire(empire) {
  if (!empire || !empire.active) return;
  rivalEconomyTick(empire);
  /* A declaration of war, or a peace, re-rolls the posture the same turn: the
     fleet should answer the news, not finish its current mood first. */
  if (rivalDiplomacyTick(empire)) empire.stateTurns = 0;
  if (empire.stateTurns != null) empire.stateTurns -= 1;

  const wasRaiding = empire.stateId === "raid";
  const raiders = getEmpireRaiders(empire);
  if (empire.stateId === "raid" && !raiders.length) empire.stateTurns = 0;
  if (empire.stateId === "raid" && !getEmpireRaidTargets(empire).length &&
      getPlayerPresenceSectors().indexOf(empire.sectorId) === -1) {
    empire.stateTurns = 0;
  }
  /* A raid that has a colony under siege does not time out. Recalling the
     fleet the turn before the world falls would make every siege a coin
     flip against the timer instead of against the defender. */
  if (empire.stateId === "raid" && getEmpireSieges(empire).length) {
    empire.stateTurns = Math.max(empire.stateTurns, 2);
  }
  if (empire.stateTurns <= 0) chooseRivalState(empire);
  /* Leaving the raid state recalls any hulls still in the field, so the
     displayed state never lies about what the fleet is doing. */
  if (wasRaiding && empire.stateId !== "raid") recallRaiders(empire);

  switch (empire.stateId) {
    case "grow":
      maybeRecruit(empire);
      maybeColonize(empire);
      setHomePatrols(empire);
      break;
    case "fortify":
      maybeBuildStronghold(empire);
      maybeRecruit(empire);
      setHomePatrols(empire);
      break;
    case "raid":
      launchRaid(empire);
      break;
    case "regroup":
      recallRaiders(empire);
      maybeRecruit(empire);
      break;
    case "patrol":
    default:
      maybeRecruit(empire);
      setHomePatrols(empire);
      break;
  }

  /* The trace is written last so it describes the fleet as it stands after
     the state acted: a raise, a settlement or a siege all show up here. */
  empire.lastDecision = Object.assign({}, empire.lastDecision || {}, {
    turn: state.turn,
    stateId: empire.stateId,
    activity: describeRivalActivity(empire)
  });
}

/* Rival ships advance one hex along their path, then finish any lane jump
   they had queued at a departure port. A jump always takes one turn. */
function advanceRivalFleets() {
  const moves = [];
  const jumps = [];

  state.galaxy.sectors.forEach(function (sector) {
    Object.keys(sector.rivalFleets || {}).forEach(function (key) {
      const fleet = sector.rivalFleets[key];
      if (!fleet || !fleet.length) return;
      const staying = [];
      let changed = false;
      const pos = parseHexKey(key);

      fleet.forEach(function (ship) {
        /* A hostile sharing a hex with a patrol it is at war with is engaged:
           it holds the hex instead of walking out of the fight. A neutral
           neighbour's patrol does not pin anything. */
        if (getEngagedPatrolAt(sector.id, pos.row, pos.col, ship.owner)) {
          staying.push(ship);
          return;
        }
        if (ship.jumpSector) {
          const departureKey = getLandingHexFor(sector, ship.jumpSector);
          if (key === departureKey && (!ship.path || !ship.path.length)) {
            jumps.push({ fromSectorId: sector.id, toSectorId: ship.jumpSector, ship: ship });
            changed = true;
            return;
          }
        }
        if (ship.path && ship.pathSectorId === sector.id && ship.path.length) {
          const next = parseHexKey(ship.path[0]);
          ship.path = ship.path.slice(1);
          if (!ship.path.length) {
            delete ship.path;
            delete ship.pathSectorId;
          }
          moves.push({ sectorId: sector.id, key: hexKey(next.row, next.col), ship: ship });
          changed = true;
          return;
        }
        staying.push(ship);
      });

      if (changed) {
        if (staying.length) sector.rivalFleets[key] = staying;
        else delete sector.rivalFleets[key];
      }
    });
  });

  moves.forEach(function (move) {
    const sector = getSector(move.sectorId);
    if (!sector) return;
    sector.rivalFleets[move.key] = (sector.rivalFleets[move.key] || []).concat(move.ship);
  });

  jumps.forEach(function (jump) {
    const target = getSector(jump.toSectorId);
    const ship = jump.ship;
    delete ship.jumpSector;
    if (!target) return;
    const targetKey = getLandingHexFor(target, jump.fromSectorId);
    target.rivalFleets[targetKey] = (target.rivalFleets[targetKey] || []).concat(ship);
    /* The arrival turn is logged on the hull itself. Defensive patrols read it
       and wait one turn before flying at the new contact. */
    ship.arrivedSectorTurn = state.turn;
    ship.arrivedSectorId = target.id;
  });
}

function runRivalTurn() {
  /* An offer lapses at the turn boundary, before any power answers anything,
     so the countdown a screen shows is the countdown the model keeps. A pact
     lapses the same way, which is why a treaty's last turn is the last turn it
     binds. */
  expireDiplomacyOffers();
  expireDiplomacyPacts();
  if (!state || !state.empires || !state.empires.length) return;
  state.empires.forEach(rivalTurnForEmpire);
  advanceRivalFleets();
}