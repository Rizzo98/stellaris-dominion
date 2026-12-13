/* ============================================================
   EMPIRES — rival power spawning, lookups and presence
   Rival powers are created with the galaxy (see core/galaxy.js) so the
   same seed always places the same empires. Their tier is their galaxy
   ring: ring 1 is a small near-core neighbour, ring 4 is a rim power.
   Their ships live in sector.rivalFleets, separate from the player's
   sector.fleets. Their colonies are uncolonised systems flagged with
   system.owner, so the player's economy never counts them.
   ============================================================ */

/* A hull leaves a rival's yard with every refit its technology tier has
   unlocked, exactly like a player hull built after a research project. The
   type is chosen by the AI (see maybeRecruit in core/rival-ai.js); the
   corvette is the fallback so an older save or a hand-built fixture still
   produces a valid ship. */
function createRivalShip(empire, patrol, typeId) {
  empire.shipSerial += 1;
  const type = typeId && SHIP_TYPES[typeId] ? typeId : "corvette";
  const name = SHIP_TYPES[type].name;
  const upgrades = typeof getRivalShipUpgrades === "function" ? getRivalShipUpgrades(empire) : null;
  return createShip(type, {
    id: "rival-" + empire.id + "-" + empire.shipSerial,
    name: empire.short + " " + name + " " + empire.shipSerial,
    owner: empire.id,
    patrol: !!patrol,
    upgrades: upgrades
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
    /* Technology is positional: an outer-ring power has been at this longer and
       opens one tier ahead, so the ring curve survives the new hulls. */
    const techCfg = cfg.tech || {};
    const startTech = ring >= (techCfg.startRing == null ? 3 : techCfg.startRing) ? 1 : 0;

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
      /* Energy is the second sector-locked good a power can put on the
         exchange table. It has no military sink of its own, so it accrues
         slowly and is spent only on trade. */
      energy: 2 + ring,
      fleetCap: 2 + ring + (archetype.fleetCapBonus || 0),
      colonyCap: 1 + Math.ceil(ring / 2) + (archetype.colonyCapBonus || 0),
      aggression: clamp((0.18 + ring * 0.09) * (archetype.aggressionMult || 1), 0.08, 0.95),
      stateId: "patrol",
      stateTurns: 2 + rngInt(rng, 0, 1),
      stateSinceTurn: 1,
      shipSerial: 0,
      /* The abstract research ledger: banked points and the tier they bought.
         See maybeAdvanceRivalTech in core/rival-ai.js. */
      techPoints: 0,
      techLevel: startTech,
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
      /* The raid budget: when the group went out, when the last one came
         home, and the turn it may go out again. */
      raidBeganTurn: null,
      raidEndedTurn: null,
      raidCooldownUntil: null,
      stats: {
        battles: 0,
        kills: 0,
        losses: 0,
        raids: 0,
        trades: 0,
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

/* Live hulls, not bare type ids: a refitted or tech-tiered ship is worth more
   than the base stat, and every threat and war decision reads this. */
function getEmpireFleetPower(empire) {
  return getEmpireShips(empire).reduce(function (total, ship) {
    return total + getShipPower(ship);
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

/* The player's own power is the sum of every sector's player power: live
   hulls plus online player strongholds. It is the denominator of the relative
   threat the rival cards print, so it reads the same number the topbar does. */
function getPlayerEmpirePower() {
  if (!state || !state.galaxy || !Array.isArray(state.galaxy.sectors)) return 0;
  return state.galaxy.sectors.reduce(function (total, sector) {
    return total + (sector ? getSectorPower(sector.id) : 0);
  }, 0);
}

/* Rival power over the player's, as one number. If the player has no hulls
   left the ratio is capped instead of dividing by zero: a rival with a fleet
   is overwhelming. */
function getEmpireThreatRatio(empire) {
  const theirs = getEmpirePower(empire);
  const mine = getPlayerEmpirePower();
  if (mine <= 0) return theirs > 0 ? 99 : 0;
  return theirs / mine;
}

/* The relative threat tier on a rival card. The positional ring tier stays
   available through getRivalThreatLabel; this one answers "how does its power
   compare with mine today?", which is what the card should lead with. */
function getEmpireRelativeThreat(empire) {
  const power = getEmpirePower(empire);
  const playerPower = getPlayerEmpirePower();
  const ratio = playerPower > 0 ? power / playerPower : (power > 0 ? 99 : 0);
  let id = "minor";
  let label = "MINOR";
  let tone = "quiet";
  if (ratio >= 2.5) {
    id = "severe";
    label = "SEVERE";
    tone = "bad";
  } else if (ratio >= 1.6) {
    id = "major";
    label = "MAJOR";
    tone = "bad";
  } else if (ratio >= 1.05) {
    id = "matched";
    label = "MATCHED";
    tone = "alert";
  } else if (ratio >= 0.55) {
    id = "lesser";
    label = "LESSER";
    tone = "warn";
  }
  return {
    id: id,
    label: label,
    tone: tone,
    ratio: ratio,
    fill: clamp(ratio / 3 * 100, 3, 100),
    power: power,
    playerPower: playerPower
  };
}

/* The three standing moods the new empire tab prints. They are deliberately
   coarse: a war is hostile whatever the goodwill says, an alliance is
   friendly, and everything else sits on neutral. The bar underneath uses the
   opinion for a finer read. */
function getEmpireRelationMood(empire) {
  const relation = empire ? getEmpireRelation(empire, "player") : null;
  if (!relation) return { id: "neutral", label: "NEUTRAL", tone: "neutral" };
  if (relation.stance === "war") return { id: "hostile", label: "HOSTILE", tone: "hostile" };
  if (relation.stance === "ally") return { id: "friendly", label: "FRIENDLY", tone: "friendly" };
  return { id: "neutral", label: "NEUTRAL", tone: "neutral" };
}

/* One 0..100 number for the relation bar. Each standing owns a band so a
   neutral power never reads friendlier than an ally and a war never reads
   warmer than a ceasefire: war 4-30, neutral 30-70, ally 70-98. */
function getEmpireRelationMeter(empire) {
  const relation = empire ? getEmpireRelation(empire, "player") : null;
  const stance = relation && relation.stance ? relation.stance : "neutral";
  const opinion = relation && typeof relation.opinion === "number" ? relation.opinion : 0;
  let value = clamp(50 + opinion * 0.5, 0, 100);
  if (stance === "war") value = clamp(value, 4, 30);
  else if (stance === "ally") value = clamp(value, 70, 98);
  else value = clamp(value, 30, 70);
  const mood = getEmpireRelationMood(empire);
  return {
    value: Math.round(value),
    opinion: opinion,
    stance: stance,
    mood: mood,
    sinceTurn: relation && typeof relation.sinceTurn === "number" ? relation.sinceTurn : 1
  };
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
      total += getShipPower(ship);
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
  const nextStance = ["war", "neutral", "ally"].indexOf(stance) === -1 ? current.stance : stance;
  const relation = {
    stance: nextStance,
    opinion: typeof opts.opinion === "number" ? opts.opinion : current.opinion,
    sinceTurn: typeof opts.sinceTurn === "number" ? opts.sinceTurn : (state ? state.turn : 1)
  };
  /* A ceasefire is a neutral standing that remembers it came from a peace.
     The mark is what lets the dossier name the truce and offer to break it;
     an opinion nudge keeps it, while a declaration or an alliance writes a
     fresh relation without it. */
  if (nextStance === "neutral") {
    if (typeof opts.ceasefireTurn === "number" && opts.ceasefireTurn > 0) {
      relation.ceasefireTurn = Math.floor(opts.ceasefireTurn);
    } else if (current.stance === "neutral" &&
        typeof current.ceasefireTurn === "number" && current.ceasefireTurn > 0) {
      relation.ceasefireTurn = Math.floor(current.ceasefireTurn);
    }
  }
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
  /* Losing a world is the heaviest entry in an empire's memory: it outlives
     the campaign and follows the power that took it. */
  if (loser && typeof recordEmpireLoss === "function") {
    recordEmpireLoss(loser, winnerId, 3);
  }
}

function declareWar(idA, idB, options) {
  const opts = options || {};
  const cfg = getWarConfig();
  /* An alliance and a war can never share a pair: whoever wants the war has to
     dissolve the pact first, so no screen can show both at once. The same
     holds for a non-aggression pact, which is a promise not to declare: the
     player tears it up through playerBreakPact, and a power honours it until
     it lapses. */
  const declared = idA === "player" ? getEmpire(idB) : getEmpire(idA);
  if (declared && getEmpireRelation(declared, idA === "player" ? "player" : idB).stance === "ally") {
    return false;
  }
  if (declared && hasNonAggressionPact(declared)) return false;
  const opinion = typeof opts.opinion === "number"
    ? opts.opinion
    : (typeof cfg.opinionDeclare === "number" ? cfg.opinionDeclare : -45);
  if (!setEmpirePairRelation(idA, idB, "war", { opinion: opinion })) return false;
  const attacker = idA === "player" ? null : getEmpire(idA);
  if (attacker) startCampaign(attacker, idB);
  /* Commerce does not survive a declaration: an agreement with the player is
     closed on the same tick, before the next shipment can be planned. */
  if (idA === "player" || idB === "player") {
    cancelTradeAgreementsForEmpire(idA === "player" ? idB : idA, "the war ended it");
  }
  return true;
}

/* A war that ends cannot leave a live siege behind. Clearing the pair's
   siege records is stronger than letting them decay: the blockade belongs to
   the war, not to the hex. */
function clearSiegesBetween(idA, idB) {
  if (!state || !Array.isArray(state.systems)) return 0;
  let cleared = 0;
  state.systems.forEach(function (system) {
    const siege = getSystemSiege(system);
    if (!siege) return;
    const ownerId = getColonyOwnerId(system);
    if (!ownerId) return;
    const pair = (ownerId === idA && siege.by === idB) ||
      (ownerId === idB && siege.by === idA);
    if (!pair) return;
    clearSystemSiege(system);
    cleared += 1;
  });
  return cleared;
}

function makePeace(idA, idB, options) {
  const opts = options || {};
  const cfg = getWarConfig();
  const opinion = typeof opts.opinion === "number"
    ? opts.opinion
    : (typeof cfg.opinionPeace === "number" ? cfg.opinionPeace : -10);
  /* The mark outlives the answer: it is how the empire tab knows the pair is
     under a ceasefire rather than merely neutral, and how BREAK CEASEFIRE
     finds the truce it is allowed to tear up. */
  if (!setEmpirePairRelation(idA, idB, "neutral", {
    opinion: opinion,
    ceasefireTurn: state ? state.turn : 1
  })) return false;
  [idA, idB].forEach(function (id) {
    const empire = id === "player" ? null : getEmpire(id);
    if (empire && empire.campaign && empire.campaign.enemyId === (id === idA ? idB : idA)) {
      clearCampaign(empire);
    }
  });
  clearSiegesBetween(idA, idB);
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
/* Every question one power can put to another: end the war, join forces, stop
   shooting, share a laboratory, or swap goods. A trade is the only one that
   carries terms. */
const DIPLOMACY_OFFER_KINDS = ["peace", "alliance", "nap", "research", "trade"];

function getDiplomacyConfig() {
  return CONFIG.diplomacy || {};
}

function isDiplomacyEnabled() {
  return getDiplomacyConfig().enabled !== false;
}

function getOfferKindLabel(kind) {
  if (kind === "peace") return "ceasefire";
  if (kind === "alliance") return "alliance";
  if (kind === "nap") return "non-aggression pact";
  if (kind === "research") return "research agreement";
  if (kind === "trade") return "trade";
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

/* Goodwill written by an act — a trade, a signature, a map — climbs only to
   the ceiling, exactly like the per-turn drift. A deal is a courtesy, not a way
   to buy a friendship past the point where all goodwill plateaus; without this
   a player who trades every eight turns reaches 100 with every power and the
   war game switches itself off. */
function rewardEmpireOpinion(empire, delta) {
  if (!empire || !delta) return 0;
  const cfg = getDiplomacyConfig();
  const ceiling = cfg.opinionCeiling == null ? 60 : cfg.opinionCeiling;
  const current = getEmpireOpinion(empire, "player");
  if (delta > 0 && current >= ceiling) return current;
  const allowed = delta > 0 ? Math.min(delta, ceiling - current) : delta;
  return adjustEmpireOpinion(empire, "player", allowed);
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

/* An accepted answer is stored as a clause, not a sentence: every surface
   that prints it can lead with "because" and keep the receipt readable. */
function getOfferReasonLine(reason) {
  if (!reason) return "";
  return "because " + reason;
}

/* A neutral pair is not always a ceasefire: it can be two powers that never
   fought, or an alliance that was dissolved. The mark written by makePeace()
   is the difference. Older saves written before the mark can still prove the
   truce with the accepted peace receipt. */
function getPlayerCeasefire(empire) {
  if (!empire || !empire.id) return null;
  const relation = getEmpireRelation(empire, "player");
  if (!relation || relation.stance !== "neutral") return null;
  let sinceTurn = Number(relation.ceasefireTurn);
  if (!isFinite(sinceTurn) || sinceTurn <= 0) {
    const answer = getLastOfferAnswer(empire.id);
    if (answer && answer.kind === "peace" && answer.accepted && !answer.expired) {
      sinceTurn = Number(answer.turn);
    }
  }
  if (!isFinite(sinceTurn) || sinceTurn <= 0) return null;
  const turn = Math.floor(sinceTurn);
  return {
    sinceTurn: turn,
    age: state ? Math.max(0, state.turn - turn) : 0
  };
}

/* Every met power under a live ceasefire, for the envoy inbox. A pact is a
   stronger promise and gets its own treaty row, so a pacted pair is left to
   the treaty desk instead of appearing twice. */
function getActiveCeasefires() {
  if (!state || !Array.isArray(state.empires)) return [];
  const out = [];
  state.empires.forEach(function (empire) {
    /* A dormant scenario power still holds a standing. The inbox names the
       truce even when the power takes no economic or fleet turn. */
    if (!empire || !empire.met) return;
    if (hasNonAggressionPact(empire)) return;
    const ceasefire = getPlayerCeasefire(empire);
    if (!ceasefire) return;
    out.push({ empire: empire, ceasefire: ceasefire });
  });
  return out;
}

/* The one-word treaty label for a rival card. At war is the standing default,
   so it prints nothing: only a change is worth a chip. A pact is a narrower
   promise than an alliance, so it gets its own word; a truce is a ceasefire
   until somebody breaks it. */
function getPlayerTreatyLabel(empire) {
  if (!empire) return "";
  const stance = getEmpireRelation(empire, "player").stance;
  if (stance === "ally") return "ALLIED";
  if (stance === "neutral") {
    if (hasNonAggressionPact(empire)) return "PACTED";
    return getPlayerCeasefire(empire) ? "CEASEFIRE" : "NEUTRAL";
  }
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
    state.diplomacy = { offers: [], offerSerial: 0, lastOfferTurn: {}, answers: {} };
  }
  const dip = state.diplomacy;
  if (!Array.isArray(dip.offers)) dip.offers = [];
  if (!dip.lastOfferTurn || typeof dip.lastOfferTurn !== "object" || Array.isArray(dip.lastOfferTurn)) {
    dip.lastOfferTurn = {};
  }
  if (!dip.answers || typeof dip.answers !== "object" || Array.isArray(dip.answers)) {
    dip.answers = {};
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
    /* A trade nobody can price is not a question. Repair the terms in place
       or drop the offer: an accept button that moves nothing is worse than
       no button at all. */
    if (offer.kind === "trade") {
      const terms = sanitizeOfferTerms(offer.terms);
      if (!terms) return false;
      offer.terms = terms;
    }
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

/* The receipt for the last question the player put to a power. It lives on
   the diplomacy state rather than only in the military log so the dossier,
   the inbox and the debug panel can all report the same answer after the
   toast has gone. */
function recordOfferAnswer(empire, offer, decision, expired) {
  if (!empire || !offer) return null;
  const dip = getDiplomacyState();
  if (!dip) return null;
  const entry = {
    kind: offer.kind,
    accepted: !expired && !!(decision && decision.accept),
    expired: !!expired,
    reason: expired
      ? "the offer expired unanswered"
      : ((decision && decision.reason) || ""),
    turn: state ? state.turn : 1
  };
  dip.answers[empire.id] = entry;
  return entry;
}

function getLastOfferAnswer(empireId) {
  const dip = getDiplomacyState();
  if (!dip || !empireId) return null;
  const answer = dip.answers[empireId];
  return answer && typeof answer === "object" ? answer : null;
}

/* Answers recent enough to belong in the envoy inbox. The dossier keeps the
   latest answer until the next question, so this is only the notification
   window, not the record itself. */
function getRecentOfferAnswers(maxTurns) {
  const dip = getDiplomacyState();
  if (!dip || !state) return [];
  const limit = Math.max(1, Math.floor(maxTurns == null ? 3 : maxTurns));
  const out = [];
  Object.keys(dip.answers).forEach(function (id) {
    const answer = dip.answers[id];
    const empire = getEmpire(id);
    if (!empire || !answer || typeof answer !== "object") return;
    const age = state.turn - answer.turn;
    if (!isFinite(age) || age < 0 || age > limit) return;
    out.push({ empire: empire, answer: answer });
  });
  out.sort(function (a, b) { return b.answer.turn - a.answer.turn; });
  return out;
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

/* A trade offer carries its terms: what the player sends and what comes
   back, always read from the player's side. Anything that is not a whole
   amount of a tradable resource is not terms, so a hand-edited save cannot
   smuggle a fraction or an unknown good into the inbox. */
function sanitizeOfferTerms(terms) {
  if (!terms || typeof terms !== "object" || Array.isArray(terms)) return null;
  const cap = Math.max(1, Math.floor(getExchangeConfig().maxAmount == null ? 30 : getExchangeConfig().maxAmount));
  const given = sanitizeBundle(terms.give, EXCHANGE_GIVE, cap);
  const wanted = sanitizeBundle(terms.want, EXCHANGE_WANT, cap);
  if (!given.total || !wanted.total) return null;
  return { give: given.bundle, want: wanted.bundle };
}

function createOffer(fromId, toId, kind, terms) {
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
  let clean = null;
  if (kind === "trade") {
    clean = sanitizeOfferTerms(terms);
    if (!clean) return null;
  }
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
  if (clean) offer.terms = clean;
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
    if (offer.fromId === "player") {
      const target = getEmpire(offer.toId);
      if (target) {
        const label = getOfferKindLabel(offer.kind);
        recordOfferAnswer(target, offer, {
          accept: false,
          reason: "it went unanswered"
        }, true);
        logDiplomacy(target, "diplo",
          target.name + " never answered your " + label + " · it lapses");
        if (typeof toast === "function") {
          toast("⚖ " + target.short + " never answered your " + label);
        }
      }
      return;
    }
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

/* A power does not need to believe it can win when the arithmetic says it
   cannot. Two facts decide that: the player's power compared with its own,
   and whether its capital is actually under a player siege. A capital siege
   at a modest disadvantage is hopeless; an overwhelming fleet is hopeless
   even without one. The result is a deterministic acceptance, not a roll. */
function getPeaceOutlook(empire) {
  if (!empire) return null;
  const playerPower = getPlayerEmpirePower();
  const empirePower = getEmpirePower(empire);
  const ratio = empirePower > 0
    ? playerPower / empirePower
    : (playerPower > 0 ? 99 : 1);
  const sieges = getEmpireColoniesUnderSiege(empire, "player");
  const capitalSiege = sieges.find(function (entry) {
    return entry.system.id === empire.capitalSystemId;
  }) || null;
  const cfg = getDiplomacyConfig();
  const siegeRatioRaw = Number(cfg.peaceHopelessRatio);
  const overwhelmingRaw = Number(cfg.peaceOverwhelmingRatio);
  const siegeRatio = isFinite(siegeRatioRaw) ? Math.max(1, siegeRatioRaw) : 1.5;
  const overwhelmingRatio = isFinite(overwhelmingRaw) ? Math.max(1, overwhelmingRaw) : 2.5;
  let hopeless = false;
  let reason = "";
  if (capitalSiege && ratio >= siegeRatio) {
    hopeless = true;
    reason = "your fleet held its capital and it could not break the siege";
  } else if (ratio >= overwhelmingRatio) {
    hopeless = true;
    reason = "it could not match your fleet";
  }
  return {
    playerPower: playerPower,
    empirePower: empirePower,
    ratio: ratio,
    capitalSiege: !!capitalSiege,
    sieges: sieges.length,
    hopeless: hopeless,
    reason: reason
  };
}

/* Would this power say yes right now? Deterministic except for the ceasefire
   roll, which is the one place a war's ending is a gamble; a power with no
   worlds left always says yes, and an alliance is a plain opinion bar. */
function evaluateOffer(empire, kind, termsInput) {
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
      decision.reason = "it had no worlds left to defend";
      return decision;
    }
    const outlook = getPeaceOutlook(empire);
    decision.outlook = outlook;
    if (outlook && outlook.hopeless) {
      decision.accept = true;
      decision.chance = 1;
      decision.reason = outlook.reason;
      return decision;
    }
    decision.chance = getPeaceChance(empire);
    decision.accept = state.military.rng() < decision.chance;
    decision.reason = decision.accept
      ? "the war had worn it down"
      : "it still believed it could win";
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

  if (kind === "nap" || kind === "research") {
    const blocker = getPactBlocker(empire, kind);
    if (blocker) {
      decision.reason = blocker;
      return decision;
    }
    decision.accept = true;
    decision.chance = 1;
    decision.reason = kind === "nap"
      ? "it would rather not fight you again"
      : "it will share its laboratories";
    return decision;
  }

  if (kind === "trade") {
    const terms = sanitizeOfferTerms(termsInput);
    if (!terms) {
      decision.reason = "the terms do not add up";
      return decision;
    }
    const quote = getExchangeQuote(empire, terms.give, terms.want);
    decision.accept = quote.ok;
    decision.chance = quote.ok ? 1 : 0;
    decision.reason = quote.ok ? "the terms are fair" : quote.reason;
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
  /* An alliance supersedes paper: a pact with the same power would only block
     the wars the alliance is for. */
  if (a) clearEmpirePact(a, "nap");
  if (b) clearEmpirePact(b, "nap");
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
   treaty changes the card, the inbox and the log at once. The dedicated
   dossier repaints through renderAll, so it must not fall through to the old
   bottom sheet; the sheet stays the right surface on the map and the colony
   screen. */
function refreshDiplomacyView(empireId) {
  if (typeof renderAll === "function") renderAll();
  if (typeof refreshOpenSheet === "function" && state && state.ui && state.ui.sheet) {
    refreshOpenSheet();
    return;
  }
  const inEmpireTab = state && state.ui && state.ui.activeTab === "empire";
  const inDossier = state && state.ui && state.ui.empireDetail;
  if (!inEmpireTab && !inDossier && typeof openRivalSheet === "function" && empireId) {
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
  } else if (offer.kind === "nap" || offer.kind === "research") {
    signEmpirePact(empire, offer.kind);
  } else if (offer.kind === "trade") {
    const result = executeTrade(empire, offer.terms.give, offer.terms.want);
    if (!result.ok) {
      if (typeof toast === "function") toast(result.reason);
      refreshDiplomacyView(empire.id);
      return false;
    }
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

/* A ceasefire is a promise the player can tear up. It is a declaration of war
   in all but name: the relation flips, the truce mark dies with it, standing
   trade is cancelled and the power remembers the broken word. A non-aggression
   pact is stronger paper and has its own break in the treaty desk. */
function playerBreakCeasefire(empireId) {
  const empire = getEmpire(empireId);
  if (!empire || !canPlayDiplomacy()) return false;
  if (!getPlayerCeasefire(empire)) return false;
  if (hasNonAggressionPact(empire)) {
    if (typeof toast === "function") toast("A non-aggression pact still binds the peace.");
    return false;
  }
  const cfg = getDiplomacyConfig();
  const penalty = cfg.opinionCeasefireBroken == null ? -30 : cfg.opinionCeasefireBroken;
  const opinion = clamp(getEmpireOpinion(empire, "player") + penalty,
    DIPLOMACY_OPINION_MIN, DIPLOMACY_OPINION_MAX);
  if (!declareWar("player", empire.id, { opinion: opinion })) {
    if (typeof toast === "function") toast("War could not be declared.");
    return false;
  }
  /* The question dies with the peace: an alliance or research offer addressed
     to a power you just attacked is no longer on the table. */
  removeOffersBetween("player", empire.id);
  empire.lastAction = "You broke the ceasefire";
  empire.lastActionTurn = state.turn;
  pushMilitaryLog({
    tone: "war",
    empireId: empire.id,
    text: "You break the ceasefire with " + empire.name + " · war resumes"
  });
  if (typeof toast === "function") toast("⚔ Ceasefire broken · war with " + empire.short);
  if (state.ui) state.ui.diploConfirm = null;
  refreshDiplomacyView(empire.id);
  return true;
}

/* Breaking a truce is a two-tap action so a stray thumb cannot restart a war.
   The pending question lives in the UI state and the dossier/sheet render the
   confirmation in place of the ordinary diplomacy buttons. */
function isBreakingCeasefire(empireId) {
  const confirm = state && state.ui ? state.ui.diploConfirm : null;
  return !!confirm && confirm.kind === "break-ceasefire" && confirm.empireId === empireId;
}

function requestBreakCeasefire(empireId) {
  const empire = getEmpire(empireId);
  if (!empire || !canPlayDiplomacy()) return false;
  if (!getPlayerCeasefire(empire)) return false;
  if (hasNonAggressionPact(empire)) {
    if (typeof toast === "function") toast("A non-aggression pact still binds the peace.");
    return false;
  }
  if (!state.ui) return false;
  state.ui.diploConfirm = { kind: "break-ceasefire", empireId: empire.id };
  refreshDiplomacyView(empire.id);
  return true;
}

function cancelBreakCeasefire() {
  if (!state || !state.ui) return false;
  if (!state.ui.diploConfirm) return false;
  state.ui.diploConfirm = null;
  refreshDiplomacyView();
  return true;
}

function confirmBreakCeasefire(empireId) {
  const empire = getEmpire(empireId);
  if (!empire || !isBreakingCeasefire(empire.id)) return false;
  return playerBreakCeasefire(empire.id);
}

/* ---------- commerce: the exchange table ---------- */

/* The barter table is physical on both sides. The player and the power can
   send or receive only energy and minerals; research and influence are paper,
   not cargo. Both goods are sector-locked, so every leg of a deal needs a
   source and a destination route. */
const EXCHANGE_GIVE = ["minerals", "energy"];
const EXCHANGE_WANT = ["energy", "minerals"];
const EXCHANGE_ICONS = { energy: "⚡", minerals: "⛏", research: "🔬", influence: "🏛" };
const EXCHANGE_SECTOR_RESOURCES = ["energy", "minerals"];
/* Consecutive missed shipments a power tolerates before it tears up the
   agreement. A one-turn shortage is a route problem; a permanent one is a
   dead contract. */
const TRADE_GRACE_TURNS = 3;
const TRADE_HISTORY_LIMIT = 24;

function getTradeGraceTurns() {
  const value = Number(getExchangeConfig().graceTurns);
  const numeric = isFinite(value) ? value : TRADE_GRACE_TURNS;
  return Math.max(1, Math.floor(numeric));
}

function getExchangeConfig() {
  return CONFIG.exchange || {};
}

/* The table and the chancery are one system: with diplomacy switched off there
   is nobody to trade with, so the two switches compose rather than compete. */
function isExchangeEnabled() {
  return isDiplomacyEnabled() && getExchangeConfig().enabled !== false;
}

function getExchangeMaxAmount() {
  const value = getExchangeConfig().maxAmount;
  return Math.max(1, Math.floor(value == null ? 30 : value));
}

/* Value points per unit before an appetite touches it. */
function getExchangePrice(resource) {
  const price = getExchangeConfig().price || {};
  const value = price[resource];
  return typeof value === "number" && value > 0 ? value : 1;
}

/* How much a power wants a good, over the base price. A builder's 1.4 for
   minerals is why it pays over the odds for ore and why it charges more for
   its own laboratories: one appetite, read in both directions. */
function getEmpireAppetite(empire, resource) {
  const table = getExchangeConfig().appetite || {};
  const archetype = getEmpireArchetype(empire);
  const key = archetype && archetype.id ? archetype.id : "opportunist";
  const row = table[key] || table.opportunist || {};
  const value = row[resource];
  return typeof value === "number" && value > 0 ? value : 1;
}

/* The premium a power asks for whatever it hands over. It starts at margin and
   walks down to marginFloor as goodwill grows, so a friend trades near cost
   and a stranger never quite does. */
function getExchangeMargin(empire) {
  const cfg = getExchangeConfig();
  const top = cfg.margin == null ? 1.4 : cfg.margin;
  const floor = cfg.marginFloor == null ? 1.05 : cfg.marginFloor;
  const span = Math.max(1, cfg.marginOpinion == null ? 40 : cfg.marginOpinion);
  const opinion = empire ? getEmpireOpinion(empire, "player") : 0;
  const share = clamp(opinion / span, 0, 1);
  return top - (top - floor) * share;
}

/* A bundle is one side of the table: whole amounts of the resources that side
   may move. Anything else is clamped or dropped, so a form can never send a
   fraction, a negative or a resource the other side is not allowed to give. */
function sanitizeBundle(source, allowed, cap) {
  const bundle = {};
  let total = 0;
  const limit = Math.max(1, Math.floor(cap || 1));
  allowed.forEach(function (resource) {
    const raw = source && typeof source === "object" ? source[resource] : 0;
    const amount = Math.floor(Number(raw));
    if (!isFinite(amount) || amount <= 0) return;
    const capped = Math.min(limit, amount);
    bundle[resource] = capped;
    total += capped;
  });
  return { bundle: bundle, total: total };
}

/* What a power thinks a bundle is worth to it. */
function getExchangeValue(empire, bundle) {
  let total = 0;
  Object.keys(bundle || {}).forEach(function (resource) {
    const amount = bundle[resource];
    if (!amount) return;
    total += amount * getExchangePrice(resource) * getEmpireAppetite(empire, resource);
  });
  return total;
}

function formatExchangeValue(value) {
  const number = typeof value === "number" && isFinite(value) ? value : 0;
  return String(Math.round(number * 10) / 10);
}

/* ---------- the player's stockpile ---------- */

/* Energy and minerals are per-sector ledgers; influence is the empire
   stockpile. Research is a per-turn flow and cannot be paid or held, so it
   reads as zero here. A standing agreement pays from the specific sectors its
   route names, so these helpers are for pricing, offers and the legacy purse,
   not for settlement. getPlayerStock() still totals the empire for a
   readiness check at signing. */
function getPlayerStock(resource) {
  if (!state) return 0;
  if (resource === "research") return 0;
  if (resource === "influence") {
    return Math.max(0, Math.floor(state.resources ? (state.resources[resource] || 0) : 0));
  }
  if (resource !== "energy" && resource !== "minerals") return 0;
  let total = 0;
  ((state.galaxy && state.galaxy.sectors) || []).forEach(function (sector) {
    if (!sector) return;
    total += Math.max(0, Math.floor(getSectorStock(sector.id, resource)));
  });
  return total;
}

/* The order a payment is drawn in: the sector the player is looking at, then
   the capital, then the rest by id. Deterministic, so a test and the interface
   agree about which ledger moved. */
function getSectorDrawOrder() {
  const order = [];
  function push(id) {
    if (id && order.indexOf(id) === -1) order.push(id);
  }
  if (typeof getEconomySectorId === "function") push(getEconomySectorId());
  const home = ((state && state.systems) || []).find(function (system) { return system && system.home; });
  if (home) push(home.sectorId);
  ((state && state.galaxy && state.galaxy.sectors) || []).forEach(function (sector) {
    if (sector) push(sector.id);
  });
  return order;
}

/* Takes what it can and returns what it took, so no caller has to guess
   whether a ledger could pay. */
function spendPlayerStock(resource, amount) {
  const want = Math.max(0, Math.floor(amount || 0));
  if (!want || !state) return 0;
  /* Research has no stock to spend; influence does. */
  if (resource === "research") return 0;
  if (resource === "influence") {
    const have = Math.max(0, Math.floor(state.resources[resource] || 0));
    const paid = Math.min(want, have);
    state.resources[resource] = have - paid;
    return paid;
  }
  if (resource !== "energy" && resource !== "minerals") return 0;
  let left = want;
  getSectorDrawOrder().forEach(function (sectorId) {
    if (left <= 0) return;
    const have = Math.max(0, Math.floor(getSectorStock(sectorId, resource)));
    const paid = Math.min(left, have);
    if (!paid) return;
    addSectorStock(sectorId, resource, -paid);
    left -= paid;
  });
  return want - left;
}

/* What comes back lands in the sector the player is looking at, which is where
   the topbar reads energy and minerals. */
function grantPlayerStock(resource, amount) {
  const gain = Math.max(0, Math.floor(amount || 0));
  if (!gain || !state) return 0;
  if (resource === "research") {
    /* A receipt is still science: it is invested at once or lost. */
    gainResearch(gain);
    return gain;
  }
  if (resource === "influence") {
    state.resources[resource] = Math.max(0, Math.floor(state.resources[resource] || 0) + gain);
    return gain;
  }
  if (resource !== "energy" && resource !== "minerals") return 0;
  const sectorId = typeof getEconomySectorId === "function" ? getEconomySectorId() : null;
  if (!sectorId) return 0;
  addSectorStock(sectorId, resource, gain);
  return gain;
}

/* ---------- the quote ---------- */

/* Why a deal cannot be struck today, in the dossier's own words. A clause, not
   a sentence: the sheet prints it under a heading. */
function getTradeBlocker(empire) {
  if (!empire || !empire.id) return "that power is gone";
  if (!isExchangeEnabled()) return "trade is switched off for this run";
  if (empire.active === false) return "that power is gone";
  if (!empire.met) return "you have not met it";
  const relation = getEmpireRelation(empire, "player");
  if (!relation) return "it keeps no dealings with you";
  if (relation.stance === "war") return "you are at war with it";
  const cfg = getExchangeConfig();
  const min = cfg.minOpinion == null ? -20 : cfg.minOpinion;
  if (relation.opinion < min) return "it will not deal at " + relation.opinion + " goodwill";
  const record = getEmpirePacts(empire);
  const last = record && typeof record.lastTradeTurn === "number" ? record.lastTradeTurn : null;
  const cooldown = Math.max(0, Math.floor(cfg.cooldown == null ? 8 : cfg.cooldown));
  if (last != null && isFinite(last) && state.turn - last < cooldown) {
    return "it signed a trade on turn " + last + " · ready again on turn " + (last + cooldown);
  }
  return null;
}

/* What a power would say to a bundle: what it thinks it receives, what it asks
   for what it hands over, and the gap between them. A quote is a fact about
   the standing, so the dossier prints the answer before the player signs; the
   shipment itself is a standing agreement, not a single purchase. */
function getExchangeQuote(empire, give, want) {
  const cap = getExchangeMaxAmount();
  const quote = {
    ok: false,
    reason: "",
    blocker: null,
    credit: 0,
    debt: 0,
    margin: 1,
    gap: 0,
    give: {},
    want: {},
    shortfall: {},
    shortfallLabel: "",
    /* Set when the price clears but one purse cannot cover its side. A green
       THEY ACCEPT must mean both the price and the goods are there. */
    stockShort: null,
    stockResource: null
  };
  if (!empire || !state) {
    quote.reason = "that power is gone";
    return quote;
  }
  if (!isExchangeEnabled()) {
    quote.reason = "trade is switched off for this run";
    return quote;
  }
  const given = sanitizeBundle(give, EXCHANGE_GIVE, cap);
  const wanted = sanitizeBundle(want, EXCHANGE_WANT, cap);
  quote.give = given.bundle;
  quote.want = wanted.bundle;
  quote.margin = getExchangeMargin(empire);
  quote.credit = getExchangeValue(empire, given.bundle);
  quote.debt = getExchangeValue(empire, wanted.bundle) * quote.margin;
  quote.gap = quote.credit - quote.debt;
  quote.blocker = getTradeBlocker(empire);
  if (quote.blocker) {
    quote.reason = quote.blocker;
    return quote;
  }
  if (!given.total) {
    quote.reason = "set what you would give";
    return quote;
  }
  if (!wanted.total) {
    quote.reason = "set what you would receive";
    return quote;
  }
  quote.ok = quote.gap >= -1e-9;
  if (quote.ok) {
    /* The price is only half the answer. executeTrade() will not sign a deal
       whose cargo is not in the purse, so the quote has to say the same thing:
       a stray reserve check after the green verdict is the bug where a trade
       is accepted and then bounced with "it cannot spare that much". */
    const playerShort = EXCHANGE_GIVE.find(function (resource) {
      return given.bundle[resource] && getPlayerStock(resource) < given.bundle[resource];
    });
    if (playerShort) {
      quote.ok = false;
      quote.stockShort = "player";
      quote.stockResource = playerShort;
      quote.reason = "you cannot cover that much " + playerShort;
      return quote;
    }
    const rivalShort = EXCHANGE_SECTOR_RESOURCES.find(function (resource) {
      return wanted.bundle[resource] &&
        getRivalTradeStock(empire, resource) < wanted.bundle[resource];
    });
    if (rivalShort) {
      quote.ok = false;
      quote.stockShort = "rival";
      quote.stockResource = rivalShort;
      quote.reason = "it cannot spare that much " + rivalShort;
      return quote;
    }
    return quote;
  }
  /* What the player would have to add, per resource, to close the gap: the
     sheet puts the cheapest one on the quote line. */
  let label = "";
  EXCHANGE_GIVE.forEach(function (resource) {
    const unit = getExchangePrice(resource) * getEmpireAppetite(empire, resource);
    if (unit <= 0) return;
    const extra = Math.ceil((-quote.gap) / unit - 1e-9);
    if (extra <= 0) return;
    quote.shortfall[resource] = extra;
    if (!label) label = extra + " more " + EXCHANGE_ICONS[resource];
  });
  quote.shortfallLabel = label;
  quote.reason = label ? "it wants " + label : "the terms are not enough";
  return quote;
}

/* ---------- who gains from the deal ---------- */

/* The player's side of the table is priced at the base exchange values: the
   player has no archetype appetite, so a crate of ore is worth one crate of
   ore. The power's side uses its own appetite and current margin, exactly as
   the quote does. */
function getExchangeBaseValue(bundle) {
  let total = 0;
  Object.keys(bundle || {}).forEach(function (resource) {
    const amount = Math.max(0, Math.floor(Number(bundle[resource]) || 0));
    if (!amount) return;
    total += amount * getExchangePrice(resource);
  });
  return total;
}

/* What each side gets from a trade, in value points. The share is measured
   against the value that side puts into the deal, so a small lopsided trade
   reads the same way as a large one. The leader is the side that gains the
   larger share; ties stay even. */
function getTradeBenefit(empire, give, want) {
  const rivalCredit = getExchangeValue(empire, give);
  const rivalDebt = getExchangeValue(empire, want) * getExchangeMargin(empire);
  const rivalGain = rivalCredit - rivalDebt;
  const playerCredit = getExchangeBaseValue(want);
  const playerDebt = getExchangeBaseValue(give);
  const playerGain = playerCredit - playerDebt;
  const rivalGross = Math.max(1, rivalCredit + rivalDebt);
  const playerGross = Math.max(1, playerCredit + playerDebt);
  const rivalShare = rivalGain / rivalGross;
  const playerShare = playerGain / playerGross;
  let leader = "even";
  if (rivalShare > playerShare + 0.01) leader = "rival";
  else if (playerShare > rivalShare + 0.01) leader = "player";
  return {
    rivalGain: rivalGain,
    playerGain: playerGain,
    rivalShare: rivalShare,
    playerShare: playerShare,
    leader: leader
  };
}

/* A signed trade is a courtesy, so the power's opinion of the player always
   moves by the base amount. The power that gains the larger share of the deal
   warms further: the extra is the base amount scaled by the advantage, never
   more than one extra base step. */
function getTradeOpinionReward(empire, give, want) {
  const cfg = getExchangeConfig();
  const base = Math.max(0, Math.round(cfg.opinionTrade == null ? 3 : cfg.opinionTrade));
  if (!base) return 0;
  const benefit = getTradeBenefit(empire, give, want);
  if (benefit.rivalGain < 0) return 0;
  let delta = base;
  if (benefit.leader === "rival") {
    const edge = clamp((benefit.rivalShare - benefit.playerShare) * 3, 0, 1);
    delta += Math.round(base * edge);
  }
  return delta;
}

/* ---------- recurring trade agreements ---------- */

/* A trade is an agreement, not a purchase: it ships its terms every turn
   until one side cancels it. The agreement holds the per-turn bundles, the
   sector route each side chose, and the last settlement, so the trade desk can
   show a running contract instead of a receipt. */
function getTradesState() {
  if (!state) return [];
  if (!Array.isArray(state.trades)) state.trades = [];
  if (typeof state.tradeSerial !== "number" || !isFinite(state.tradeSerial) || state.tradeSerial < 0) {
    state.tradeSerial = 0;
  }
  state.trades.forEach(function (trade) {
    if (!trade || typeof trade !== "object") return;
    const match = /^trade-(\d+)$/.exec(String(trade.id || ""));
    if (match) state.tradeSerial = Math.max(state.tradeSerial, Number(match[1]));
  });
  return state.trades;
}

function getTradeAgreement(tradeId) {
  if (!tradeId) return null;
  return getTradesState().find(function (trade) {
    return trade && trade.id === tradeId;
  }) || null;
}

function getTradeAgreements(empireId) {
  return getTradesState().filter(function (trade) {
    return !!trade && (!empireId || trade.empireId === empireId);
  });
}

/* The desk's live contracts. An ended agreement stays in the record for the
   history cap, but it never settles and never appears as ongoing. */
function getActiveTradeAgreements(empireId) {
  return getTradesState().filter(function (trade) {
    return !!trade && trade.status === "active" && (!empireId || trade.empireId === empireId);
  });
}

function formatTradeBundle(bundle) {
  const parts = [];
  ["energy", "minerals", "research", "influence"].forEach(function (resource) {
    const amount = bundle && Math.max(0, Math.floor(Number(bundle[resource]) || 0));
    if (!amount) return;
    parts.push(amount + " " + EXCHANGE_ICONS[resource]);
  });
  return parts.join(" ") || "nothing";
}

function getTradeAgreementTermsLabel(trade) {
  if (!trade) return "";
  return formatTradeBundle(trade.give) + " ⇄ " + formatTradeBundle(trade.want);
}

function getRivalTradeStock(empire, resource) {
  if (!empire) return 0;
  if (resource === "minerals") return Math.max(0, Math.floor(Number(empire.minerals) || 0));
  if (resource === "energy") return Math.max(0, Math.floor(Number(empire.energy) || 0));
  return 0;
}

/* Every sector the player can route through. Presence is the same rule the
   map uses: a colony, a surface building or an orbital works. A sector that
   merely holds a passing fleet is not an economy. */
function getPlayerTradeSectorIds() {
  const ids = [];
  function push(id) {
    if (id && ids.indexOf(id) === -1) ids.push(id);
  }
  if (!state || !state.galaxy) return ids;
  (state.galaxy.sectors || []).forEach(function (sector) {
    if (!sector) return;
    if (typeof sectorHasPlayerPresence === "function" && sectorHasPlayerPresence(sector)) {
      push(sector.id);
      return;
    }
    /* Stock can outlive the world that produced it. A sector with a player
       ledger is still routable even when its last colony has been taken. */
    if (getSectorStock(sector.id, "energy") > 0 || getSectorStock(sector.id, "minerals") > 0) {
      push(sector.id);
    }
  });
  const home = (state.systems || []).find(function (system) { return system && system.home; });
  if (home && getColonyOwnerId(home) === "player") push(home.sectorId);
  if (!ids.length) {
    const active = state.ui ? state.ui.activeSector : null;
    if (active) push(active);
  }
  return ids;
}

/* A power's own sectors, read from the worlds it actually owns. The AI has no
   per-sector ledger, so its route is a choice of where the goods come from and
   go to rather than a stock transfer; the player's side is real. */
function getRivalTradeSectorIds(empire) {
  const ids = [];
  if (!empire || !state) return ids;
  function push(id) {
    if (id && ids.indexOf(id) === -1) ids.push(id);
  }
  (empire.systems || []).forEach(function (systemId) {
    const system = typeof getSystem === "function" ? getSystem(systemId) : null;
    if (system && system.owner === empire.id) push(system.sectorId);
  });
  if (!ids.length && empire.sectorId) push(empire.sectorId);
  return ids;
}

/* How rich a sector is for the default route. The player's answer is its
   ledger; a power's answer is how many of its worlds sit there. */
function getTradeSectorWeight(sectorId, resource, empire) {
  if (empire) {
    return (empire.systems || []).filter(function (systemId) {
      const system = typeof getSystem === "function" ? getSystem(systemId) : null;
      return !!system && system.sectorId === sectorId && system.owner === empire.id;
    }).length;
  }
  return Math.max(0, Math.floor(getSectorStock(sectorId, resource)));
}

function compareTradeSectors(a, b, resource, mode, empire) {
  const wa = getTradeSectorWeight(a, resource, empire);
  const wb = getTradeSectorWeight(b, resource, empire);
  if (wa !== wb) return mode === "from" ? wb - wa : wa - wb;
  const la = getSectorLabel(a);
  const lb = getSectorLabel(b);
  return la.localeCompare(lb);
}

/* The logical default: the richest sector supplies, the poorest receives.
   When the richest cannot cover the shipment alone, the next richest joins
   it, which is how a default route can already be a multi-sector route. */
function chooseDefaultTradeSectors(resource, amount, sectorIds, mode, empire) {
  const ids = (sectorIds || []).filter(function (id, index, list) {
    return !!id && list.indexOf(id) === index;
  });
  if (!ids.length || !(amount > 0)) return [];
  const ordered = ids.slice().sort(function (a, b) {
    return compareTradeSectors(a, b, resource, mode, empire);
  });
  if (mode === "to") return [ordered[0]];
  const out = [];
  let left = Math.max(0, Math.floor(amount));
  ordered.forEach(function (id) {
    if (left <= 0) return;
    out.push(id);
    left -= empire ? 1 : Math.max(0, Math.floor(getSectorStock(id, resource)));
  });
  return out.length ? out : [ordered[0]];
}

function createTradeRoutes(empire, terms) {
  const routes = {
    player: { from: {}, to: {} },
    rival: { from: {}, to: {} }
  };
  const playerIds = getPlayerTradeSectorIds();
  const rivalIds = getRivalTradeSectorIds(empire);
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    if (terms.give[resource]) {
      routes.player.from[resource] = chooseDefaultTradeSectors(resource, terms.give[resource], playerIds, "from", null);
      routes.rival.to[resource] = chooseDefaultTradeSectors(resource, terms.give[resource], rivalIds, "to", empire);
    }
    if (terms.want[resource]) {
      routes.rival.from[resource] = chooseDefaultTradeSectors(resource, terms.want[resource], rivalIds, "from", empire);
      routes.player.to[resource] = chooseDefaultTradeSectors(resource, terms.want[resource], playerIds, "to", null);
    }
  });
  return routes;
}

function ensureTradeRouteMap(routes, side, direction) {
  if (!routes[side] || typeof routes[side] !== "object" || Array.isArray(routes[side])) routes[side] = {};
  if (!routes[side][direction] || typeof routes[side][direction] !== "object" ||
      Array.isArray(routes[side][direction])) {
    routes[side][direction] = {};
  }
  return routes[side][direction];
}

/* Route lists are always valid for the current map. A captured sector is
   dropped; if that leaves a shipment without a route, the logical default is
   chosen again so a contract never silently ships into nowhere. */
function normalizeTradeRoutes(trade, empire) {
  if (!trade) return null;
  if (!trade.routes || typeof trade.routes !== "object" || Array.isArray(trade.routes)) {
    trade.routes = { player: { from: {}, to: {} }, rival: { from: {}, to: {} } };
  }
  const playerIds = getPlayerTradeSectorIds();
  const rivalIds = getRivalTradeSectorIds(empire);
  const playerFrom = ensureTradeRouteMap(trade.routes, "player", "from");
  const playerTo = ensureTradeRouteMap(trade.routes, "player", "to");
  const rivalFrom = ensureTradeRouteMap(trade.routes, "rival", "from");
  const rivalTo = ensureTradeRouteMap(trade.routes, "rival", "to");
  function clean(map, resource, amount, validIds, mode, owner) {
    const stored = Array.isArray(map[resource]) ? map[resource] : [];
    const list = stored.filter(function (id, index) {
      return validIds.indexOf(id) !== -1 && stored.indexOf(id) === index;
    });
    const next = !list.length && amount > 0
      ? chooseDefaultTradeSectors(resource, amount, validIds, mode, owner)
      : list;
    map[resource] = next;
    return next;
  }
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    const give = Math.max(0, Math.floor(Number(trade.give && trade.give[resource]) || 0));
    const want = Math.max(0, Math.floor(Number(trade.want && trade.want[resource]) || 0));
    if (give > 0) clean(playerFrom, resource, give, playerIds, "from", null);
    else delete playerFrom[resource];
    if (want > 0) clean(playerTo, resource, want, playerIds, "to", null);
    else delete playerTo[resource];
    if (want > 0) clean(rivalFrom, resource, want, rivalIds, "from", empire);
    else delete rivalFrom[resource];
    if (give > 0) clean(rivalTo, resource, give, rivalIds, "to", empire);
    else delete rivalTo[resource];
  });
  return trade.routes;
}

/* The route editor's write path. Only the player's side is writable here;
   the power's route is chosen by the AI and refreshed by normalizeTradeRoutes.
   An empty list is refused: a shipment with no source or no destination is not
   a route, it is a cancellation waiting to happen. */
function setTradeAgreementRoute(tradeId, side, resource, sectorIds) {
  const trade = getTradeAgreement(tradeId);
  if (!trade || trade.status !== "active") return false;
  if (side !== "give" && side !== "want") return false;
  if (EXCHANGE_SECTOR_RESOURCES.indexOf(resource) === -1) return false;
  if (!trade[side] || !trade[side][resource]) return false;
  const valid = getPlayerTradeSectorIds();
  const list = (Array.isArray(sectorIds) ? sectorIds : []).filter(function (id, index, all) {
    return typeof id === "string" && valid.indexOf(id) !== -1 && all.indexOf(id) === index;
  });
  if (!list.length) return false;
  const direction = side === "give" ? "from" : "to";
  if (!trade.routes) trade.routes = { player: { from: {}, to: {} }, rival: { from: {}, to: {} } };
  if (!trade.routes.player) trade.routes.player = { from: {}, to: {} };
  if (!trade.routes.player[direction]) trade.routes.player[direction] = {};
  trade.routes.player[direction][resource] = list;
  normalizeTradeRoutes(trade, getEmpire(trade.empireId));
  return true;
}

function getTradeSourceAllocation(sectorIds, resource, amount) {
  const wanted = Math.max(0, Math.floor(Number(amount) || 0));
  const ordered = (sectorIds || []).slice().sort(function (a, b) {
    return getSectorStock(b, resource) - getSectorStock(a, resource) || getSectorLabel(a).localeCompare(getSectorLabel(b));
  });
  const rows = ordered.map(function (id) {
    return { sectorId: id, stock: Math.max(0, Math.floor(getSectorStock(id, resource))), amount: 0, remainder: 0 };
  });
  const totalStock = rows.reduce(function (sum, row) { return sum + row.stock; }, 0);
  if (!wanted || !totalStock) {
    return { entries: [], covered: 0, short: wanted, wanted: wanted };
  }
  if (wanted >= totalStock) {
    rows.forEach(function (row) { row.amount = row.stock; });
    return {
      entries: rows.filter(function (row) { return row.amount > 0; }).map(function (row) {
        return { sectorId: row.sectorId, amount: row.amount, stock: row.stock };
      }),
      covered: totalStock,
      short: wanted - totalStock,
      wanted: wanted
    };
  }
  /* Several selected sectors split the shipment in proportion to what each
     holds, so choosing a second sector is a route decision, not a no-op that
     the richest ledger quietly swallows. */
  let allocated = 0;
  rows.forEach(function (row) {
    const raw = (wanted * row.stock) / totalStock;
    row.amount = Math.min(row.stock, Math.floor(raw));
    row.remainder = raw - row.amount;
    allocated += row.amount;
  });
  let left = wanted - allocated;
  while (left > 0) {
    let best = null;
    rows.forEach(function (row) {
      if (row.amount >= row.stock) return;
      if (!best || row.remainder > best.remainder) best = row;
    });
    if (!best) break;
    best.amount += 1;
    best.remainder = 0;
    left -= 1;
    allocated += 1;
  }
  return {
    entries: rows.filter(function (row) { return row.amount > 0; }).map(function (row) {
      return { sectorId: row.sectorId, amount: row.amount, stock: row.stock };
    }),
    covered: allocated,
    short: wanted - allocated,
    wanted: wanted
  };
}

function getTradeDestinationAllocation(sectorIds, resource, amount) {
  const ids = (sectorIds || []).filter(function (id, index, list) {
    return !!id && list.indexOf(id) === index;
  });
  const wanted = Math.max(0, Math.floor(Number(amount) || 0));
  if (!ids.length || !wanted) return [];
  const ordered = ids.slice().sort(function (a, b) {
    return getSectorStock(a, resource) - getSectorStock(b, resource) ||
      getSectorLabel(a).localeCompare(getSectorLabel(b));
  });
  const base = Math.floor(wanted / ordered.length);
  const remainder = wanted % ordered.length;
  return ordered.map(function (id, index) {
    return { sectorId: id, amount: base + (index < remainder ? 1 : 0) };
  }).filter(function (entry) { return entry.amount > 0; });
}

/* Everything one turn of the agreement would move, computed before anything
   moves so a short route or an empty rival reserve refuses the whole
   shipment instead of half-paying it. */
function getTradeRoutePlan(trade, empire) {
  const owner = empire || (trade ? getEmpire(trade.empireId) : null);
  if (!trade) {
    return {
      ok: false, playerFrom: {}, playerTo: {}, rivalFrom: {}, rivalTo: {},
      playerShort: {}, rivalShort: {}, playerRequired: 0, playerCovered: 0,
      rivalRequired: 0, rivalCovered: 0
    };
  }
  normalizeTradeRoutes(trade, owner);
  const plan = {
    ok: true,
    playerFrom: {},
    playerTo: {},
    rivalFrom: {},
    rivalTo: {},
    playerShort: {},
    rivalShort: {},
    playerRequired: 0,
    playerCovered: 0,
    rivalRequired: 0,
    rivalCovered: 0
  };
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    const give = Math.max(0, Math.floor(Number(trade.give && trade.give[resource]) || 0));
    const want = Math.max(0, Math.floor(Number(trade.want && trade.want[resource]) || 0));
    if (give > 0) {
      const source = getTradeSourceAllocation(trade.routes.player.from[resource], resource, give);
      plan.playerFrom[resource] = source.entries;
      plan.playerRequired += give;
      plan.playerCovered += source.covered;
      if (source.short > 0) {
        plan.playerShort[resource] = source.short;
        plan.ok = false;
      }
      plan.rivalTo[resource] = getTradeDestinationAllocation(trade.routes.rival.to[resource], resource, give);
    }
    if (want > 0) {
      const have = getRivalTradeStock(owner, resource);
      plan.rivalFrom[resource] = getTradeDestinationAllocation(trade.routes.rival.from[resource], resource, want);
      if (have < want) {
        plan.rivalShort[resource] = want - have;
        plan.ok = false;
      }
      plan.rivalRequired += want;
      plan.rivalCovered += Math.min(have, want);
      plan.playerTo[resource] = getTradeDestinationAllocation(trade.routes.player.to[resource], resource, want);
    }
  });
  return plan;
}

function getTradeShortfallLabel(plan) {
  if (!plan) return "no route";
  const parts = [];
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    const player = plan.playerShort[resource] || 0;
    const rival = plan.rivalShort[resource] || 0;
    if (player > 0) parts.push("short " + player + " " + EXCHANGE_ICONS[resource] + " on your route");
    if (rival > 0) parts.push("they cannot spare " + rival + " " + EXCHANGE_ICONS[resource]);
  });
  return parts.join(" · ") || "no sector route";
}

function sanitizeTradeTerms(give, want) {
  const cap = getExchangeMaxAmount();
  const given = sanitizeBundle(give, EXCHANGE_GIVE, cap);
  const wanted = sanitizeBundle(want, EXCHANGE_WANT, cap);
  if (!given.total || !wanted.total) return null;
  return { give: given.bundle, want: wanted.bundle };
}

function createTradeAgreement(empire, give, want) {
  if (!empire || !empire.id) return null;
  const terms = sanitizeTradeTerms(give, want);
  if (!terms) return null;
  const serial = Math.max(0, Math.floor(Number(state.tradeSerial) || 0)) + 1;
  state.tradeSerial = serial;
  const trade = {
    id: "trade-" + serial,
    empireId: empire.id,
    give: terms.give,
    want: terms.want,
    status: "active",
    sinceTurn: state.turn,
    lastSettledTurn: null,
    lastResult: "pending",
    lastSummary: "Awaiting first shipment",
    shortTurns: 0,
    settlements: 0,
    endedTurn: null,
    endReason: "",
    routes: createTradeRoutes(empire, terms)
  };
  getTradesState().push(trade);
  return trade;
}

function pruneTradeHistory() {
  const trades = getTradesState();
  const ended = trades.filter(function (trade) { return trade && trade.status === "ended"; });
  while (ended.length > TRADE_HISTORY_LIMIT) {
    const victim = ended.shift();
    const index = trades.indexOf(victim);
    if (index !== -1) trades.splice(index, 1);
  }
}

function cancelTradeAgreement(trade, reason, options) {
  if (!trade || trade.status !== "active") return false;
  const opts = options || {};
  const why = reason || "cancelled";
  trade.status = "ended";
  trade.endedTurn = state ? state.turn : null;
  trade.endReason = why;
  trade.lastResult = "ended";
  trade.lastSummary = why;
  const empire = getEmpire(trade.empireId);
  if (typeof pushMilitaryLog === "function") {
    pushMilitaryLog({
      tone: "diplo",
      empireId: empire ? empire.id : null,
      text: empire
        ? "Trade with " + empire.name + " ended · " + why
        : "A trade agreement ended · " + why
    });
  }
  if (opts.toast && typeof toast === "function") {
    toast("⚖ Trade ended · " + (empire ? empire.short : "a power") + " · " + why);
  }
  if (state && state.ui && state.ui.empireTrade) {
    if (state.ui.empireTrade.manageId === trade.id) state.ui.empireTrade.manageId = null;
    if (state.ui.empireTrade.confirmCancel === trade.id) state.ui.empireTrade.confirmCancel = null;
  }
  pruneTradeHistory();
  return true;
}

function playerCancelTradeAgreement(tradeId) {
  const trade = getTradeAgreement(tradeId);
  if (!trade || trade.status !== "active") return false;
  return cancelTradeAgreement(trade, "cancelled by you", { toast: true });
}

function cancelTradeAgreementsForEmpire(empireId, reason, options) {
  if (!empireId) return 0;
  let count = 0;
  getActiveTradeAgreements(empireId).forEach(function (trade) {
    if (cancelTradeAgreement(trade, reason, options)) count += 1;
  });
  return count;
}

function applyTradeRoutePlan(trade, empire, plan) {
  if (!trade || !empire || !plan) return;
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    const give = Math.max(0, Math.floor(Number(trade.give && trade.give[resource]) || 0));
    if (give > 0) {
      (plan.playerFrom[resource] || []).forEach(function (entry) {
        addSectorStock(entry.sectorId, resource, -entry.amount);
      });
      empire[resource] = Math.max(0, Math.floor(Number(empire[resource]) || 0) + give);
    }
    const want = Math.max(0, Math.floor(Number(trade.want && trade.want[resource]) || 0));
    if (want > 0) {
      empire[resource] = Math.max(0, Math.floor(Number(empire[resource]) || 0) - want);
      (plan.playerTo[resource] || []).forEach(function (entry) {
        addSectorStock(entry.sectorId, resource, entry.amount);
      });
    }
  });
  ["research", "influence"].forEach(function (resource) {
    const want = Math.max(0, Math.floor(Number(trade.want && trade.want[resource]) || 0));
    if (want > 0) grantPlayerStock(resource, want);
  });
}

function settleTradeAgreement(trade, empire) {
  if (!trade || trade.status !== "active") return { ok: false, reason: "not active" };
  if (trade.lastSettledTurn === state.turn) {
    return { ok: false, reason: "already settled this turn" };
  }
  const plan = getTradeRoutePlan(trade, empire);
  if (!plan.ok) {
    const label = getTradeShortfallLabel(plan);
    trade.shortTurns = Math.max(0, Math.floor(Number(trade.shortTurns) || 0)) + 1;
    trade.lastResult = "short";
    trade.lastSummary = label;
    if (trade.shortTurns === 1 && empire) {
      pushMilitaryLog({
        tone: "diplo",
        empireId: empire.id,
        text: "Trade with " + empire.name + " held back · " + label
      });
    }
    if (trade.shortTurns >= getTradeGraceTurns()) {
      cancelTradeAgreement(trade, "shipments kept falling short", { toast: true });
      return { ok: false, reason: label, canceled: true, plan: plan };
    }
    return { ok: false, reason: label, plan: plan };
  }
  applyTradeRoutePlan(trade, empire, plan);
  trade.lastSettledTurn = state.turn;
  trade.shortTurns = 0;
  trade.settlements = Math.max(0, Math.floor(Number(trade.settlements) || 0)) + 1;
  trade.lastResult = "paid";
  trade.lastSummary = getTradeAgreementTermsLabel(trade);
  if (empire) {
    empire.lastAction = "Traded with you";
    empire.lastActionTurn = state.turn;
    if (trade.settlements === 1 || trade.settlements % 10 === 0) {
      pushMilitaryLog({
        tone: "diplo",
        empireId: empire.id,
        text: "Trade with " + empire.name + " ships · sent " + formatTradeBundle(trade.give) +
          ", received " + formatTradeBundle(trade.want)
      });
    }
  }
  return { ok: true, plan: plan };
}

/* The turn hook. It runs after production, before the player's own trading
   centres, so an obligation is paid from the new turn's output. */
function resolveTradeAgreements() {
  if (!state || !isExchangeEnabled()) return { settled: 0, canceled: 0 };
  let settled = 0;
  let canceled = 0;
  getActiveTradeAgreements().slice().forEach(function (trade) {
    const empire = getEmpire(trade.empireId);
    if (!empire || empire.active === false) {
      if (cancelTradeAgreement(trade, "that power is gone")) canceled += 1;
      return;
    }
    if (getEmpireColonyCount(empire) <= 0) {
      if (cancelTradeAgreement(trade, "it has no worlds left")) canceled += 1;
      return;
    }
    if (!empire.met) {
      if (cancelTradeAgreement(trade, "contact was lost")) canceled += 1;
      return;
    }
    const relation = getEmpireRelation(empire, "player");
    if (!relation) {
      if (cancelTradeAgreement(trade, "it keeps no dealings with you")) canceled += 1;
      return;
    }
    if (relation.stance === "war") {
      if (cancelTradeAgreement(trade, "the war ended it")) canceled += 1;
      return;
    }
    const min = getExchangeConfig().minOpinion == null ? -20 : getExchangeConfig().minOpinion;
    if (relation.opinion < min) {
      if (cancelTradeAgreement(trade, "goodwill fell below the table")) canceled += 1;
      return;
    }
    /* A trade signed during this turn's action phase waits for the next end
       turn. This guard also keeps a direct caller from paying twice in the
       turn the agreement was written. */
    if (trade.lastSettledTurn == null && state.turn <= trade.sinceTurn) return;
    const result = settleTradeAgreement(trade, empire);
    if (result.canceled) canceled += 1;
    else if (result.ok) settled += 1;
  });
  return { settled: settled, canceled: canceled };
}

/* ---------- the trade ---------- */

/* The one place a trade is signed. The barter table and an answered trade
   offer both come through here. Signing writes the agreement, its default
   sector routes and the cooldown; the first shipment is paid by the next
   end-turn, so the player can adjust the route before anything moves. */
function executeTrade(empire, give, want) {
  if (!empire || !state) return { ok: false, reason: "That power is gone." };
  const blocker = getTradeBlocker(empire);
  if (blocker) return { ok: false, reason: blocker.charAt(0).toUpperCase() + blocker.slice(1) + "." };
  const cap = getExchangeMaxAmount();
  const given = sanitizeBundle(give, EXCHANGE_GIVE, cap);
  const wanted = sanitizeBundle(want, EXCHANGE_WANT, cap);
  if (!given.total || !wanted.total) {
    return { ok: false, reason: "A trade needs something on each side." };
  }
  const quote = getExchangeQuote(empire, given.bundle, wanted.bundle);
  if (!quote.ok) {
    return { ok: false, reason: "It refuses: " + quote.reason + ".", quote: quote };
  }
  /* A recurring deal may not start with an empty purse, but it does not pay
     at signing. The per-turn bundle only has to be coverable today; future
     shortages are the route editor's problem. */
  const short = EXCHANGE_GIVE.find(function (resource) {
    return given.bundle[resource] && getPlayerStock(resource) < given.bundle[resource];
  });
  if (short) {
    return { ok: false, reason: "Not enough " + short + ".", quote: quote };
  }
  const emptyReserve = EXCHANGE_SECTOR_RESOURCES.find(function (resource) {
    return wanted.bundle[resource] && getRivalTradeStock(empire, resource) < wanted.bundle[resource];
  });
  if (emptyReserve) {
    return { ok: false, reason: "It cannot spare that much " + emptyReserve + ".", quote: quote };
  }
  const trade = createTradeAgreement(empire, given.bundle, wanted.bundle);
  if (!trade) return { ok: false, reason: "The terms could not be written.", quote: quote };
  const record = ensureEmpirePacts(empire);
  if (record) record.lastTradeTurn = state.turn;
  const opinionDelta = getTradeOpinionReward(empire, given.bundle, wanted.bundle);
  if (opinionDelta > 0) rewardEmpireOpinion(empire, opinionDelta);
  if (!empire.stats) empire.stats = {};
  empire.stats.trades = (empire.stats.trades || 0) + 1;
  empire.lastAction = "Signed a trade with you";
  empire.lastActionTurn = state.turn;
  pushMilitaryLog({
    tone: "diplo",
    empireId: empire.id,
    text: "Trade with " + empire.name + " signed · " + formatTradeBundle(trade.give) +
      " for " + formatTradeBundle(trade.want) + " per turn · first shipment next turn" +
      (opinionDelta > 0 ? " · goodwill +" + opinionDelta : "")
  });
  if (typeof toast === "function") {
    toast("⚖ Trade signed · " + empire.short + " · route it in EMPIRE → TRADE");
  }
  return { ok: true, reason: "", give: given.bundle, want: wanted.bundle, quote: quote, trade: trade };
}

/* The barter table's button. The quote is the answer, so a refused deal says
   why instead of sending a question into the inbox and waiting a turn. */
function playerTradeWith(empireId, give, want) {
  const empire = getEmpire(empireId);
  if (!empire || !canPlayDiplomacy()) return false;
  const result = executeTrade(empire, give, want);
  if (!result.ok) {
    if (typeof toast === "function") toast(result.reason || "It refuses the deal.");
    return false;
  }
  clearTradeDraft();
  refreshDiplomacyView(empire.id);
  return true;
}

/* The draft is a form, not a decision: it lives on the open dossier and is
   dropped with the sheet, so it never reaches a save file. */
function createTradeDraft() {
  return {
    give: { minerals: 0, energy: 0 },
    want: { energy: 0, minerals: 0 }
  };
}

function getTradeDraft() {
  const sheet = state && state.ui ? state.ui.sheet : null;
  if (!sheet || sheet.kind !== "rival") return createTradeDraft();
  if (!sheet.trade || typeof sheet.trade !== "object" || Array.isArray(sheet.trade)) {
    sheet.trade = createTradeDraft();
  }
  const draft = sheet.trade;
  const cap = getExchangeMaxAmount();
  if (!draft.give || typeof draft.give !== "object") draft.give = { minerals: 0, energy: 0 };
  if (!draft.want || typeof draft.want !== "object") draft.want = { energy: 0, minerals: 0 };
  EXCHANGE_GIVE.forEach(function (resource) {
    draft.give[resource] = clamp(Math.floor(Number(draft.give[resource]) || 0), 0, cap);
  });
  EXCHANGE_WANT.forEach(function (resource) {
    draft.want[resource] = clamp(Math.floor(Number(draft.want[resource]) || 0), 0, cap);
  });
  return draft;
}

function adjustTradeDraft(side, resource, delta) {
  const allowed = side === "give" ? EXCHANGE_GIVE : side === "want" ? EXCHANGE_WANT : null;
  if (!allowed || allowed.indexOf(resource) === -1) return 0;
  const draft = getTradeDraft();
  const step = Math.floor(Number(delta));
  const value = clamp((draft[side][resource] || 0) + (isFinite(step) ? step : 0), 0, getExchangeMaxAmount());
  draft[side][resource] = value;
  return value;
}

function clearTradeDraft() {
  const sheet = state && state.ui ? state.ui.sheet : null;
  if (sheet && sheet.kind === "rival") sheet.trade = createTradeDraft();
}

/* ---------- treaties ---------- */

/* A power's pacts with the player live in state.pacts, keyed by empire id.
   They are read, never created, by every reader: a run that never signs one
   keeps an empty object instead of a record per power. */
function getPactsState() {
  if (!state) return null;
  if (!state.pacts || typeof state.pacts !== "object" || Array.isArray(state.pacts)) state.pacts = {};
  return state.pacts;
}

function getEmpirePacts(empire) {
  const all = getPactsState();
  if (!all || !empire || !empire.id) return null;
  const record = all[empire.id];
  if (!record || typeof record !== "object" || Array.isArray(record)) return null;
  return record;
}

function ensureEmpirePacts(empire) {
  const all = getPactsState();
  if (!all || !empire || !empire.id) return null;
  let record = all[empire.id];
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    record = {};
    all[empire.id] = record;
  }
  return record;
}

/* One dated promise: it exists and its last turn has not passed. */
function readPactRecord(record, kind) {
  const pact = record ? record[kind] : null;
  if (!pact || typeof pact !== "object" || Array.isArray(pact)) return null;
  const until = Number(pact.untilTurn);
  if (!isFinite(until) || until <= 0) return null;
  const since = Number(pact.sinceTurn);
  return {
    sinceTurn: isFinite(since) && since > 0 ? Math.floor(since) : 1,
    untilTurn: Math.floor(until)
  };
}

function getEmpirePact(empire, kind) {
  const pact = readPactRecord(getEmpirePacts(empire), kind);
  if (!pact || !state) return null;
  return pact.untilTurn >= state.turn ? pact : null;
}

function getPactTurnsLeft(empire, kind) {
  const pact = getEmpirePact(empire, kind);
  if (!pact) return 0;
  return Math.max(0, pact.untilTurn - state.turn + 1);
}

function writeEmpirePact(empire, kind, turns) {
  const record = ensureEmpirePacts(empire);
  if (!record || !state) return null;
  const length = Math.max(1, Math.floor(turns));
  const pact = { sinceTurn: state.turn, untilTurn: state.turn + length - 1 };
  record[kind] = pact;
  return pact;
}

function clearEmpirePact(empire, kind) {
  const record = getEmpirePacts(empire);
  if (!record || !record[kind]) return false;
  delete record[kind];
  return true;
}

function hasNonAggressionPact(empire) {
  return !!getEmpirePact(empire, "nap");
}

function getResearchTreaty(empire) {
  return getEmpirePact(empire, "research");
}

/* Every live research agreement and the share of output each one adds. The
   economy reads this once per getEconomy(), so the ledger, the topbar and the
   income line all report the same number. */
function getResearchTreatyBonus() {
  const out = { share: 0, empires: [] };
  if (!state || !Array.isArray(state.empires) || !isExchangeEnabled()) return out;
  const cfg = getExchangeConfig();
  const share = cfg.researchBonus == null ? 0.25 : cfg.researchBonus;
  state.empires.forEach(function (empire) {
    if (!empire || empire.active === false) return;
    if (!getEmpirePact(empire, "research")) return;
    out.empires.push(empire);
  });
  out.share = out.empires.length && share > 0 ? share : 0;
  return out;
}

function getPactLabel(kind) {
  return kind === "nap" ? "Non-aggression pact" : kind === "research" ? "Research agreement" : "Pact";
}

function getPactTurns(kind) {
  const cfg = getExchangeConfig();
  if (kind === "nap") return Math.max(1, Math.floor(cfg.napTurns == null ? 20 : cfg.napTurns));
  return Math.max(1, Math.floor(cfg.researchTurns == null ? 20 : cfg.researchTurns));
}

/* Opinion a treaty needs. A marauder wants more goodwill than a builder for
   the same paper, exactly as with an alliance. */
function getPactOpinionThreshold(empire, kind) {
  const cfg = getExchangeConfig();
  const base = kind === "nap"
    ? (cfg.napMinOpinion == null ? 10 : cfg.napMinOpinion)
    : (cfg.researchMinOpinion == null ? 20 : cfg.researchMinOpinion);
  const archetype = getEmpireArchetype(empire);
  const bias = archetype && typeof archetype.allyBias === "number" ? archetype.allyBias : 1;
  return Math.round(base * bias);
}

/* Why a treaty cannot be signed today, as a clause. */
function getPactBlocker(empire, kind) {
  if (!empire || !empire.id) return "that power is gone";
  if (!isExchangeEnabled()) return "treaties are switched off for this run";
  if (empire.active === false) return "that power is gone";
  if (!empire.met) return "you have not met it";
  const relation = getEmpireRelation(empire, "player");
  if (!relation) return "it keeps no dealings with you";
  if (relation.stance === "war") return "it is at war with you";
  if (getEmpirePact(empire, kind)) return "the pact already holds";
  const need = getPactOpinionThreshold(empire, kind);
  if (relation.opinion < need) return "it wants more goodwill (" + relation.opinion + " of " + need + ")";
  return null;
}

/* The one place a pact is written. */
function signEmpirePact(empire, kind) {
  if (!empire || !isExchangeEnabled()) return false;
  if (kind !== "nap" && kind !== "research") return false;
  const pact = writeEmpirePact(empire, kind, getPactTurns(kind));
  if (!pact) return false;
  const cfg = getExchangeConfig();
  const bonus = kind === "nap"
    ? (cfg.opinionNap == null ? 8 : cfg.opinionNap)
    : (cfg.opinionResearch == null ? 6 : cfg.opinionResearch);
  rewardEmpireOpinion(empire, bonus);
  removeOffersBetween("player", empire.id);
  empire.lastAction = kind === "nap" ? "Signed a pact with you" : "Shared its laboratories";
  empire.lastActionTurn = state.turn;
  pushMilitaryLog({
    tone: "alliance",
    empireId: empire.id,
    text: getPactLabel(kind) + " signed with " + empire.name + " · until turn " + pact.untilTurn
  });
  if (typeof toast === "function") {
    toast(kind === "nap" ? "🛡 Pact with " + empire.short : "🔬 Research agreement · " + empire.short);
  }
  return true;
}

function breakEmpirePact(empire, kind) {
  if (!empire || (kind !== "nap" && kind !== "research")) return false;
  if (!clearEmpirePact(empire, kind)) return false;
  const cfg = getExchangeConfig();
  const penalty = kind === "nap"
    ? (cfg.opinionNapBroken == null ? -25 : cfg.opinionNapBroken)
    : (cfg.opinionResearchBroken == null ? -12 : cfg.opinionResearchBroken);
  adjustEmpireOpinion(empire, "player", penalty);
  return { opinion: getEmpireOpinion(empire, "player"), penalty: penalty };
}

/* A treaty lapses on the morning it has no turns left. The tick runs before the
   turn is played, so a pact past its last turn is already gone from the sheet
   and from declareWar's eyes. */
function expireDiplomacyPacts() {
  const all = getPactsState();
  if (!all || !state || !isExchangeEnabled()) return 0;
  let expired = 0;
  Object.keys(all).forEach(function (id) {
    const record = all[id];
    if (!record || typeof record !== "object") return;
    ["nap", "research"].forEach(function (kind) {
      const pact = readPactRecord(record, kind);
      if (!pact || pact.untilTurn >= state.turn) return;
      delete record[kind];
      expired += 1;
      const empire = getEmpire(id);
      if (!empire) return;
      pushMilitaryLog({
        tone: "diplo",
        empireId: empire.id,
        text: getPactLabel(kind) + " with " + empire.name + " lapses"
      });
    });
  });
  return expired;
}

/* ---------- charts ---------- */

/* Charts are sold by the sector, not as one bundle. The price is deliberately
   high: one sector is a whole neighbourhood of the galaxy. */
function getChartsCostPerSector() {
  const value = getExchangeConfig().chartsCostPerSector;
  return Math.max(0, Math.floor(value == null ? 100 : value));
}

/* The price of a purchase. A chart row quotes one sector; the preview passes
   the number the player has selected. */
function getChartsCost(sectorCount) {
  const count = sectorCount == null ? 1 : Math.max(0, Math.floor(Number(sectorCount) || 0));
  return getChartsCostPerSector() * count;
}

function getChartsPurchasedSectorIds(empire) {
  const record = getEmpirePacts(empire);
  if (!record || !Array.isArray(record.chartsSectors)) return [];
  const ids = [];
  record.chartsSectors.forEach(function (id) {
    if (typeof id === "string" && getSector(id) && ids.indexOf(id) === -1) ids.push(id);
  });
  return ids;
}

/* A legacy save bought the whole bundle in one go and carries only
   chartsTurn. It still counts as a purchase for the telemetry, even though
   the per-sector list is empty. */
function hasEmpireCharts(empire) {
  const record = getEmpirePacts(empire);
  if (!record) return false;
  if (Array.isArray(record.chartsSectors) && record.chartsSectors.length) return true;
  return typeof record.chartsTurn === "number" && isFinite(record.chartsTurn);
}

/* The sectors a power has charted: its home, every sector holding one of its
   worlds, hulls or works, and the sectors one lane out from those. This is the
   pool the map office may sell from; availability below narrows it to the
   sectors the player does not already hold in full. */
function getEmpireChartSectors(empire) {
  if (!empire || !state || !state.galaxy) return [];
  const ids = [];
  function add(id) {
    if (id && getSector(id) && ids.indexOf(id) === -1) ids.push(id);
  }
  add(empire.sectorId);
  (empire.systems || []).forEach(function (systemId) {
    const system = typeof getSystem === "function" ? getSystem(systemId) : null;
    if (system && getColonyOwnerId(system) === empire.id) add(system.sectorId);
  });
  (state.galaxy.sectors || []).forEach(function (sector) {
    if (!sector) return;
    const holdsFleet = Object.keys(sector.rivalFleets || {}).some(function (key) {
      return (sector.rivalFleets[key] || []).some(function (ship) {
        return !!ship && ship.owner === empire.id;
      });
    });
    const holdsWorks = Object.keys(sector.structures || {}).some(function (key) {
      const structure = sector.structures[key];
      return !!structure && structure.owner === empire.id;
    });
    if (holdsFleet || holdsWorks) add(sector.id);
  });
  ids.slice().forEach(function (id) {
    const sector = getSector(id);
    (sector && sector.neighbors ? sector.neighbors : []).forEach(add);
  });
  return ids.map(getSector).filter(Boolean).sort(function (a, b) {
    if (a.ring !== b.ring) return a.ring - b.ring;
    return String(a.name).localeCompare(String(b.name));
  });
}

/* A sector is off the table once every hex is already in the player's atlas.
   The old code counted missing hexes; a per-sector purchase needs the sector
   verdict, because a half-charted sector is still a valid product. */
function isSectorFullyCharted(sectorOrId) {
  const sector = typeof sectorOrId === "string" ? getSector(sectorOrId) : sectorOrId;
  if (!sector || !sector.id) return false;
  for (let row = 0; row < CONFIG.sector.rows; row += 1) {
    for (let col = 0; col < CONFIG.sector.cols; col += 1) {
      if (!isInsideSector(row, col)) continue;
      if (!isHexExplored(row, col, sector.id)) return false;
    }
  }
  return true;
}

/* One read of the map office's stock: the whole charted bundle, the sectors
   still for sale and the sectors already on the player's map. A sector bought
   earlier stays owned even if a hand-edited save loses its explored hexes. */
function getEmpireChartAvailability(empire) {
  const bundle = getEmpireChartSectors(empire);
  const purchased = getChartsPurchasedSectorIds(empire);
  const available = [];
  const owned = [];
  bundle.forEach(function (sector) {
    if (purchased.indexOf(sector.id) !== -1 || isSectorFullyCharted(sector.id)) {
      owned.push(sector);
    } else {
      available.push(sector);
    }
  });
  return { bundle: bundle, available: available, owned: owned, purchased: purchased };
}

function sanitizeChartSelection(empire, sectorIds) {
  const availability = getEmpireChartAvailability(empire);
  const pending = Array.isArray(sectorIds)
    ? sectorIds
    : availability.available.map(function (sector) { return sector.id; });
  const allowed = availability.available.map(function (sector) { return sector.id; });
  const out = [];
  pending.forEach(function (id) {
    if (typeof id !== "string") return;
    if (allowed.indexOf(id) === -1 || out.indexOf(id) !== -1) return;
    out.push(id);
  });
  return out;
}

/* The purchase blocker adds the two things a map screen knows and a treaty
   row does not: what is selected and whether the purse covers it. */
function getChartPurchaseBlocker(empire, sectorIds) {
  const blocker = getChartsBlocker(empire);
  if (blocker) return blocker;
  const selected = sanitizeChartSelection(empire, sectorIds);
  if (!selected.length) return "select at least one sector";
  const cost = getChartsCost(selected.length);
  if (getPlayerStock("minerals") < cost) {
    return "not enough minerals (need " + cost + " ⛏)";
  }
  return null;
}

/* Why a sector cannot be bought today, in the map office's own words. The
   per-sector availability check is the important part: a fully charted
   sector is not for sale, whatever the player has selected. */
function getChartsBlocker(empire) {
  if (!empire || !empire.id) return "that power is gone";
  if (!isExchangeEnabled()) return "trade is switched off for this run";
  if (empire.active === false) return "that power is gone";
  if (!empire.met) return "you have not met it";
  const relation = getEmpireRelation(empire, "player");
  if (!relation) return "it keeps no dealings with you";
  if (relation.stance === "war") return "it will not sell charts to an enemy";
  const cfg = getExchangeConfig();
  const min = cfg.chartsMinOpinion == null ? 0 : cfg.chartsMinOpinion;
  if (relation.opinion < min) return "it will not share charts at " + relation.opinion + " goodwill";
  if (!getEmpireChartAvailability(empire).available.length) {
    return "its charted sectors are already on your map";
  }
  return null;
}

/* How many hexes the sectors still for sale would actually add. */
function getChartsMissingCount(empire) {
  let missing = 0;
  getEmpireChartAvailability(empire).available.forEach(function (sector) {
    for (let row = 0; row < CONFIG.sector.rows; row += 1) {
      for (let col = 0; col < CONFIG.sector.cols; col += 1) {
        if (!isInsideSector(row, col)) continue;
        if (!isHexExplored(row, col, sector.id)) missing += 1;
      }
    }
  });
  return missing;
}

/* Charts are data, not vision: they are written into the atlas, so the fog
   stays open after the purchase. That is the difference between buying a map
   and standing next to an ally. Only the selected sectors are revealed. */
function revealEmpireCharts(empire, sectorIds) {
  if (!empire || !state) return 0;
  const selected = sanitizeChartSelection(empire, sectorIds);
  let charted = 0;
  selected.map(getSector).filter(Boolean).forEach(function (sector) {
    for (let row = 0; row < CONFIG.sector.rows; row += 1) {
      for (let col = 0; col < CONFIG.sector.cols; col += 1) {
        if (!isInsideSector(row, col)) continue;
        if (isHexExplored(row, col, sector.id)) continue;
        markHexExplored(row, col, sector.id);
        charted += 1;
      }
    }
  });
  return charted;
}


/* ---------- player actions ---------- */

function playerProposePact(empireId, kind) {
  const empire = getEmpire(empireId);
  if (!empire || !canPlayDiplomacy()) return false;
  if (kind !== "nap" && kind !== "research") return false;
  const blocker = getPactBlocker(empire, kind);
  if (blocker) {
    if (typeof toast === "function") toast("No pact: " + blocker + ".");
    return false;
  }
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
  if (typeof toast === "function") toast("⚖ " + getPactLabel(kind) + " offered to " + empire.short);
  refreshDiplomacyView(empire.id);
  return true;
}

function playerBreakPact(empireId, kind) {
  const empire = getEmpire(empireId);
  if (!empire || !canPlayDiplomacy()) return false;
  if (kind !== "nap" && kind !== "research") return false;
  if (!getEmpirePact(empire, kind)) return false;
  const broken = breakEmpirePact(empire, kind);
  if (!broken) return false;
  if (kind === "nap") {
    /* Tearing up a pact is a war footing: the pair returns to the standing the
       game shipped with, so a siege is possible again on the same turn. */
    if (!declareWar("player", empire.id, { opinion: broken.opinion })) return false;
    pushMilitaryLog({
      tone: "war",
      empireId: empire.id,
      text: "You tear up the pact with " + empire.name + " · war resumes"
    });
    if (typeof toast === "function") toast("⚔ Pact broken · war with " + empire.short);
  } else {
    pushMilitaryLog({
      tone: "diplo",
      empireId: empire.id,
      text: "Research agreement with " + empire.name + " renounced"
    });
    if (typeof toast === "function") toast("🔬 Agreement renounced · " + empire.short);
  }
  refreshDiplomacyView(empire.id);
  return true;
}

/* One button for the paper: sign while there is none, tear it up while there
   is. The label on the sheet says which one it will do. */
function playerPactAction(empireId, kind) {
  const empire = getEmpire(empireId);
  if (!empire) return false;
  if (kind !== "nap" && kind !== "research") return false;
  return getEmpirePact(empire, kind) ? playerBreakPact(empire.id, kind) : playerProposePact(empire.id, kind);
}

function playerBuyCharts(empireId, sectorIds) {
  const empire = getEmpire(empireId);
  if (!empire || !canPlayDiplomacy()) return false;
  const selected = sanitizeChartSelection(empire, sectorIds);
  const blocker = getChartPurchaseBlocker(empire, selected);
  if (blocker) {
    if (typeof toast === "function") toast("No charts: " + blocker + ".");
    return false;
  }
  const cost = getChartsCost(selected.length);
  const paid = spendPlayerStock("minerals", cost);
  if (paid < cost) {
    /* The blocker checked the purse first; this guard keeps a direct caller
       from half-paying for a map. put the ore back and refuse cleanly. */
    if (paid > 0) grantPlayerStock("minerals", paid);
    if (typeof toast === "function") toast("No charts: not enough minerals.");
    return false;
  }
  const charted = revealEmpireCharts(empire, selected);
  const record = ensureEmpirePacts(empire);
  if (record) {
    if (!Array.isArray(record.chartsSectors)) record.chartsSectors = [];
    selected.forEach(function (id) {
      if (record.chartsSectors.indexOf(id) === -1) record.chartsSectors.push(id);
    });
    record.chartsTurn = state.turn;
  }
  const cfg = getExchangeConfig();
  rewardEmpireOpinion(empire, cfg.opinionCharts == null ? 5 : cfg.opinionCharts);
  const count = selected.length;
  empire.lastAction = "Sold you " + count + (count === 1 ? " sector of charts" : " sectors of charts");
  empire.lastActionTurn = state.turn;
  pushMilitaryLog({
    tone: "diplo",
    empireId: empire.id,
    text: "Charts of " + empire.name + " bought · " + count +
      (count === 1 ? " sector" : " sectors") + " for " + cost + " ⛏ · " + charted + " hexes charted"
  });
  if (typeof toast === "function") {
    toast("🗺 " + count + (count === 1 ? " sector" : " sectors") + " charted · " + empire.short);
  }
  refreshDiplomacyView(empire.id);
  return true;
}

/* The terms of a trade in the inbox's own words: what the player sends, then
   what comes back. Empty for any other kind of offer. */
function getOfferTermsLabel(offer) {
  if (!offer || offer.kind !== "trade" || !offer.terms) return "";
  const sent = [];
  const got = [];
  EXCHANGE_GIVE.forEach(function (resource) {
    const amount = offer.terms.give ? offer.terms.give[resource] : 0;
    if (amount) sent.push(amount + " " + EXCHANGE_ICONS[resource]);
  });
  EXCHANGE_WANT.forEach(function (resource) {
    const amount = offer.terms.want ? offer.terms.want[resource] : 0;
    if (amount) got.push(amount + " " + EXCHANGE_ICONS[resource]);
  });
  if (!sent.length || !got.length) return "";
  return sent.join(" ") + " for " + got.join(" ") + " / turn";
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

/* The production building a siege's attrition burns: the last completed slot,
   exactly the one applySiegeAttrition() clears when the tick resolves. The
   preview and the tick both read this helper, so the card cannot promise one
   building and the resolution destroy another. */
function getSiegeAttritionTarget(system) {
  const slots = system && Array.isArray(system.slots) ? system.slots : [];
  for (let i = slots.length - 1; i >= 0; i -= 1) {
    const slot = slots[i];
    if (!slot || slot.underConstruction) continue;
    const def = BUILDINGS[slot.type];
    return {
      index: i,
      type: slot.type,
      name: def ? def.name : slot.type,
      emoji: def ? def.emoji : "🏗"
    };
  }
  return null;
}

/* The next tick's ledger, from the point of view of the colony's owner.
   Loot is bounded by what the paying ledger actually holds, so the card does
   not promise minerals the sector or the rival reserve cannot cover. */
function getColonySiegePreview(system, ownerId, hulls, needed) {
  const cfg = getSiegeConfig();
  const lootMax = Math.max(0, Math.floor(cfg.lootPerTurn == null ? 3 : cfg.lootPerTurn));
  const stabilityMax = ownerId === "player"
    ? Math.max(0, Math.floor(cfg.stabilityPerTurn == null ? 1 : cfg.stabilityPerTurn))
    : 0;
  let available = 0;
  if (ownerId === "player") {
    available = getSectorStock(system.sectorId, "minerals");
  } else {
    const owner = getEmpire(ownerId);
    available = owner ? owner.minerals : 0;
  }
  const live = hulls > 0 && lootMax > 0;
  const minerals = live ? Math.min(lootMax, Math.max(0, Math.floor(available))) : 0;
  const stability = live ? stabilityMax : 0;

  const share = Math.max(0, Math.min(1, Number(cfg.attritionShare) || 0.5));
  const attritionAt = Math.max(1, Math.ceil(needed * share));
  const done = !!(system.siege && system.siege.attritionDone);
  const target = !done && ownerId === "player" ? getSiegeAttritionTarget(system) : null;
  const people = ownerId === "player"
    ? Math.min(getColonyPopulation(system),
        Math.max(0, Math.floor(cfg.populationLossPerAttrition == null ? 1 : cfg.populationLossPerAttrition)))
    : 0;
  const attrition = {
    at: attritionAt,
    percent: Math.round((attritionAt / needed) * 100),
    buildings: target ? 1 : 0,
    building: target ? target.name : null,
    buildingIndex: target ? target.index : null,
    buildingType: target ? target.type : null,
    buildingEmoji: target ? target.emoji : null,
    people: people,
    done: done
  };

  const captureEnabled = cfg.captureEnabled !== false;
  const captureShare = typeof cfg.capturedPopulationShare === "number"
    ? Math.max(0, Math.min(1, cfg.capturedPopulationShare))
    : 0.5;
  const minCaptured = Math.max(1, cfg.minCapturedPopulation == null
    ? 2
    : Math.floor(cfg.minCapturedPopulation));
  const previous = getColonyPopulation(system);
  const starting = (getEconomyConfig().startingPopulation || {}).colony || 1;
  const base = previous > 0 ? previous : starting;
  const owner = ownerId === "player" ? null : getEmpire(ownerId);
  const capital = ownerId === "player"
    ? !!system.home
    : !!(owner && owner.capitalSystemId === system.id);
  const capture = {
    enabled: captureEnabled,
    population: ownerId === "player" || !captureEnabled
      ? 0
      : Math.max(minCaptured, Math.floor(base * captureShare)),
    buildings: 0,
    capital: capital
  };

  return {
    loot: { minerals: minerals, max: lootMax, stability: stability },
    attrition: attrition,
    capture: capture
  };
}

/* Everything a screen needs to describe a siege without re-deriving it:
   who presses, how far it has come, how much longer it can hold and what the
   next tick takes. */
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
      besieger: null,
      hulls: 0,
      decaying: false
    };
  }
  const progress = Math.min(needed, Math.max(0, Math.floor(Number(siege.progress) || 0)));
  const besiegerId = siege.by || null;
  const besieger = besiegerId === "player" ? getPlayerEmpire() : getEmpire(besiegerId);
  const cfg = getSiegeConfig();
  const cap = Math.max(1, Math.floor(cfg.maxHullsCounted || 3));
  const hulls = getColonyBesiegers(system).length;
  const decaying = hulls === 0;
  const decay = Math.max(1, Math.floor(cfg.retreatDecay == null ? 1 : cfg.retreatDecay));
  const perTurn = decaying ? decay : Math.max(1, Math.min(cap, hulls));
  const remaining = Math.max(0, needed - progress);
  const preview = getColonySiegePreview(system, ownerId, hulls, needed);
  return {
    active: true,
    ownerId: ownerId,
    needed: needed,
    progress: progress,
    remaining: remaining,
    percent: Math.round((progress / needed) * 100),
    perTurn: perTurn,
    turnsLeft: decaying
      ? Math.ceil(progress / decay)
      : (remaining === 0 ? 0 : Math.ceil(remaining / perTurn)),
    besiegerId: besiegerId,
    besieger: besieger,
    sinceTurn: siege.sinceTurn || null,
    hulls: hulls,
    decaying: decaying,
    decayPerTurn: decay,
    loot: preview.loot,
    attrition: preview.attrition,
    capture: preview.capture
  };
}

/* The building a live siege is about to burn, or null when no attrition is
   pending. Screens use this to mark the slot red before the tick lands. */
function getSiegeDoomedBuilding(system) {
  const info = getColonySiegeInfo(system);
  if (!info || !info.active || info.decaying) return null;
  if (!info.attrition || info.attrition.done || info.attrition.buildingIndex == null) return null;
  return {
    index: info.attrition.buildingIndex,
    type: info.attrition.buildingType,
    name: info.attrition.building,
    emoji: info.attrition.buildingEmoji,
    percent: info.attrition.percent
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

/* The other side of getEmpireSieges: colonies this power owns that somebody
   is actually pressing right now. A siege record with no live besiegers is
   decaying, not a threat, so it is left out. */
function getEmpireColoniesUnderSiege(empire, besiegerId) {
  const out = [];
  if (!empire || !empire.id || !state || !Array.isArray(state.systems)) return out;
  state.systems.forEach(function (system) {
    if (getColonyOwnerId(system) !== empire.id) return;
    const siege = getSystemSiege(system);
    if (!siege) return;
    const info = getColonySiegeInfo(system);
    if (!info || !info.active || info.hulls <= 0) return;
    if (besiegerId && info.besiegerId !== besiegerId) return;
    out.push({ system: system, siege: siege, info: info });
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

  const previousEmpire = previousOwnerId === "player" ? null : getEmpire(previousOwnerId);
  const wasCapital = previousOwnerId === "player"
    ? !!system.home
    : !!(previousEmpire && previousEmpire.capitalSystemId === system.id);
  clearSystemSiege(system);
  if (previousOwnerId !== "player") {
    const previous = getEmpire(previousOwnerId);
    if (previous) detachColonyFromEmpire(previous, system.id);
  }
  delete system.rivalCapital;
  system.capturedTurn = state.turn;

  if (newOwnerId === "player") {
    delete system.owner;
    const colony = initializeCapturedColony(system);
    system.capturedPopulation = colony ? getColonyPopulation(colony) : 0;
    return {
      systemId: system.id,
      name: system.name,
      sectorId: system.sectorId,
      previousOwnerId: previousOwnerId,
      ownerId: "player",
      capital: wasCapital,
      population: colony ? getColonyPopulation(colony) : 0,
      buildings: 0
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
    capital: wasCapital,
    population: 0,
    buildings: 0
  };
}

/* The raze variant: the world is emptied and left unclaimed. Used when
   CONFIG.siege.captureEnabled is false, and by any caller that wants a
   destroyed rather than a conquered colony. */
function razeColony(system) {
  if (!system) return null;
  const previousOwnerId = getColonyOwnerId(system);
  if (!previousOwnerId) return null;
  const previousEmpire = previousOwnerId === "player" ? null : getEmpire(previousOwnerId);
  const wasCapital = previousOwnerId === "player"
    ? !!system.home
    : !!(previousEmpire && previousEmpire.capitalSystemId === system.id);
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
    capital: wasCapital,
    population: 0,
    buildings: 0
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


