/* ============================================================
   RIVAL AI — a small state machine that simulates another empire
   Each rival owns one sector (its home) and runs one of five states:
   grow, patrol, fortify, raid or regroup. Every few turns it scores all
   five as 0..1 utilities from what it can actually see — its fleet, a
   hostile fleet at its border, a world worth taking, the hulls it has lost
   to each neighbour — and a softmax turns those scores into odds, so the
   best option is usually but not always the one it takes. Actions spend a
   mineral reserve on corvettes, claim systems outward from its capital,
   raise strongholds over the approaches, and send one raider group across
   lanes toward nearby enemy space; a group that is losing its fight comes
   home and remembers who beat it. Rival fleets use the same per-hex path
   model as player ships but are allowed to use lane jumps without a gate;
   their logistics are abstracted. They cross at the same lane ports as the
   player.
   ============================================================ */

function getRivalsConfig() {
  return CONFIG.rivals || {};
}

/* A weight from CONFIG.rivals.weights, with the shipped value as the
   fallback so a save made before a knob existed still runs. */
function getRivalWeight(group, key, fallback) {
  const weights = getRivalsConfig().weights || {};
  const table = weights[group];
  if (!table || typeof table !== "object") return fallback;
  const value = table[key];
  return typeof value === "number" && isFinite(value) ? value : fallback;
}

function getRivalTurnNumber() {
  return state && typeof state.turn === "number" ? state.turn : 1;
}

/* ---------- technology ---------- */

/* A rival does not run the player's research tree. It banks an abstract
   research income and buys tiers with it, because the interesting part of a
   rival's technology is what the player can see: better hulls, and at the
   destroyer tier the destroyer itself. A tier maps onto the same refit
   levels the player installs at a spaceport, so every ship screen, every
   combat roll and the dossier all read the buff without a second stat
   model. */
const RIVAL_TECH_TIERS = [
  { label: "Mk I", refits: { power: 0, hull: 0, speed: 0 } },
  { label: "Mk II", refits: { power: 0, hull: 1, speed: 0 } },
  { label: "Mk III", refits: { power: 1, hull: 1, speed: 0 } },
  { label: "Mk IV", refits: { power: 1, hull: 2, speed: 0 } },
  { label: "Mk V", refits: { power: 2, hull: 2, speed: 0 } },
  { label: "Mk VI", refits: { power: 2, hull: 2, speed: 1 } }
];
const RIVAL_TECH_MAX_LEVEL = RIVAL_TECH_TIERS.length - 1;

function getRivalTechConfig() {
  return (CONFIG.rivals && CONFIG.rivals.tech) || {};
}

/* The tier it has reached, as an integer a save or a debug field can hold. */
function getRivalTechLevel(empire) {
  if (!empire) return 0;
  const raw = empire.techLevel;
  const level = typeof raw === "number" && isFinite(raw) ? Math.floor(raw) : 0;
  return clamp(level, 0, RIVAL_TECH_MAX_LEVEL);
}

/* Research banked each turn: a base plus its settled worlds and its distance
   from the core. A larger power learns faster, which is what makes leaving
   one alone for thirty turns a mistake. */
function getRivalTechResearch(empire) {
  if (!empire) return 0;
  const cfg = getRivalTechConfig();
  const base = typeof cfg.researchBase === "number" ? cfg.researchBase : 0.8;
  const perColony = typeof cfg.researchPerColony === "number" ? cfg.researchPerColony : 0.5;
  const perRing = typeof cfg.researchPerRing === "number" ? cfg.researchPerRing : 0.2;
  return Math.max(0, base + perColony * getEmpireColonyCount(empire) + perRing * Math.max(0, empire.ring || 0));
}

/* Banked research needed to reach a tier, summed from the first tier up. */
function getRivalTechThreshold(level) {
  const cfg = getRivalTechConfig();
  const first = typeof cfg.firstCost === "number" && cfg.firstCost > 0 ? cfg.firstCost : 6;
  const growth = typeof cfg.costGrowth === "number" && cfg.costGrowth >= 1 ? cfg.costGrowth : 1.7;
  const target = Math.max(0, Math.floor(level || 0));
  let total = 0;
  for (let i = 1; i <= target; i += 1) total += first * Math.pow(growth, i - 1);
  return total;
}

/* The refit levels a new hull from this power launches with, and the levels
   every standing hull is brought up to when the tier lands. */
function getRivalShipUpgrades(empire) {
  const tier = RIVAL_TECH_TIERS[getRivalTechLevel(empire)] || RIVAL_TECH_TIERS[0];
  return Object.assign({ power: 0, hull: 0, speed: 0 }, tier.refits);
}

/* May this power lay down this hull? The destroyer gate is its own tech tier;
   the corvette is the hull every power can always build. */
function isRivalHullUnlocked(empire, typeId) {
  if (!empire || !SHIP_TYPES[typeId]) return false;
  if (typeId !== "destroyer") return true;
  const cfg = getRivalTechConfig();
  const unlock = Math.max(1, Math.floor(cfg.destroyerLevel == null ? 3 : cfg.destroyerLevel));
  return getRivalTechLevel(empire) >= unlock;
}

/* A tier is a fleet-wide refit, not only a rule for new hulls: the power
   has yards of its own. New plating arrives fitted, exactly as the
   player's UPGRADE order does. */
function applyRivalRefits(empire) {
  if (!empire) return 0;
  const upgrades = getRivalShipUpgrades(empire);
  let refitted = 0;
  getEmpireShips(empire).forEach(function (ship) {
    const beforeMax = getShipHullMax(ship);
    const levels = ensureShipUpgrades(ship);
    let changed = false;
    SHIP_UPGRADE_STATS.forEach(function (stat) {
      const cap = getShipUpgradeMaxLevel(ship.type, stat);
      const next = clamp(upgrades[stat] || 0, 0, cap);
      if (levels[stat] !== next) {
        levels[stat] = next;
        changed = true;
      }
    });
    if (!changed) return;
    refitted += 1;
    const afterMax = getShipHullMax(ship);
    if (afterMax > beforeMax) ship.hull = clamp(getShipHull(ship) + (afterMax - beforeMax), 1, afterMax);
  });
  return refitted;
}

/* The turn a power opens the destroyer tier its flagship is rebuilt on the
   new keel: one corvette is decommissioned at the yard and a destroyer takes
   its place, so the new hull class is on the map the turn the tech lands and
   not only in the next batch of recruits. The hull count is unchanged. */
function refitRivalFlagship(empire) {
  if (!empire) return false;
  const corvette = getEmpireShips(empire).find(function (ship) {
    return ship && ship.type === "corvette";
  });
  if (!corvette) return false;
  const position = getRivalShipPosition(empire, corvette);
  if (!position) return false;
  const sector = getSector(position.sectorId);
  if (!sector) return false;
  const fleet = (sector.rivalFleets[position.key] || []).filter(function (ship) {
    return ship !== corvette;
  });
  const destroyer = createRivalShip(empire, false, "destroyer");
  fleet.push(destroyer);
  sector.rivalFleets[position.key] = fleet;
  return true;
}

/* Advance one power's research by a turn. A power can buy more than one tier
   at once after a long quiet spell, so the loop runs to the new level. The
   first destroyer tier is the only one worth a dispatch: the rest show on
   the dossier. */
function maybeAdvanceRivalTech(empire) {
  const cfg = getRivalTechConfig();
  if (!empire || cfg.enabled === false) return 0;
  if (typeof empire.techPoints !== "number" || !isFinite(empire.techPoints)) empire.techPoints = 0;
  empire.techPoints += getRivalTechResearch(empire);
  const before = getRivalTechLevel(empire);
  let level = before;
  while (level < RIVAL_TECH_MAX_LEVEL && empire.techPoints >= getRivalTechThreshold(level + 1)) {
    level += 1;
  }
  if (level === before) return 0;
  empire.techLevel = level;
  applyRivalRefits(empire);
  const unlock = Math.max(1, Math.floor(cfg.destroyerLevel == null ? 3 : cfg.destroyerLevel));
  if (before < unlock && level >= unlock) {
    const rebuilt = refitRivalFlagship(empire);
    if (empire.met) {
      pushMilitaryLog({
        tone: "rival",
        empireId: empire.id,
        text: empire.name + (rebuilt
          ? " rebuilds its flagship as a destroyer"
          : " fields destroyer-class hulls")
      });
    }
  }
  return level - before;
}

/* A dossier line: the tier it holds, where the next one is, and whether its
   yards have opened the destroyer. */
function getRivalTechSummary(empire) {
  const level = getRivalTechLevel(empire);
  const tier = RIVAL_TECH_TIERS[level] || RIVAL_TECH_TIERS[0];
  const points = empire && typeof empire.techPoints === "number" && isFinite(empire.techPoints)
    ? Math.max(0, empire.techPoints) : 0;
  const next = level < RIVAL_TECH_MAX_LEVEL ? getRivalTechThreshold(level + 1) : null;
  const income = getRivalTechResearch(empire);
  const turns = next == null ? null : (income > 0 ? Math.max(1, Math.ceil((next - points) / income)) : null);
  const cfg = getRivalTechConfig();
  const unlock = Math.max(1, Math.floor(cfg.destroyerLevel == null ? 3 : cfg.destroyerLevel));
  return {
    level: level,
    label: tier.label,
    points: points,
    next: next,
    turns: turns,
    income: income,
    destroyers: level >= unlock,
    destroyerLevel: unlock
  };
}

function getEmpireIncome(empire) {
  const archetype = getEmpireArchetype(empire);
  const base = 1 + Math.ceil(empire.ring / 2) + (archetype.incomeBonus || 0);
  return base + getEmpireColonyCount(empire);
}

function rivalEconomyTick(empire) {
  const upkeep = getEmpireStrongholds(empire).filter(function (entry) {
    return !entry.structure.underConstruction;
  }).length;
  const income = getEmpireIncome(empire);
  empire.minerals = Math.max(0, empire.minerals + income - upkeep);
  /* Energy is a tradeable reserve, not a second construction budget. A power
     earns a fraction of its mineral income and never spends it on hulls. */
  empire.energy = Math.max(0, Math.floor(Number(empire.energy) || 0) + Math.max(1, Math.floor(income / 2)));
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

/* ---------- memory: who hurt this empire ---------- */

/* Every power keeps a small ledger of the hulls it has lost, keyed by the
   power that killed them. It is the only long-lived grudge in the game: a
   raid that ends badly makes the next one likelier to go after the same
   enemy, which is what makes a machine feel like it remembers you. */
function getEmpireMemory(empire) {
  if (!empire) return { lossesBy: {}, lastOutcome: null };
  if (!empire.memory || typeof empire.memory !== "object" || Array.isArray(empire.memory)) {
    empire.memory = { lossesBy: {}, lastOutcome: null };
  }
  if (!empire.memory.lossesBy || typeof empire.memory.lossesBy !== "object" ||
      Array.isArray(empire.memory.lossesBy)) {
    empire.memory.lossesBy = {};
  }
  return empire.memory;
}

/* A loss is stored as { n, turn }: the count is what the grudge is worth and
   the turn is when it was last refreshed. Keeping the turn lets the value
   fade without walking the table every tick. A colony is worth more than a
   corvette, which is why the weight is a parameter. */
function recordEmpireLoss(empire, byOwnerId, weight) {
  if (!empire || !byOwnerId || byOwnerId === empire.id) return false;
  const memory = getEmpireMemory(empire);
  const amount = typeof weight === "number" && weight > 0 ? weight : 1;
  const existing = memory.lossesBy[byOwnerId];
  const previous = existing && typeof existing.n === "number" && isFinite(existing.n) ? existing.n : 0;
  memory.lossesBy[byOwnerId] = { n: previous + amount, turn: getRivalTurnNumber() };
  memory.lastOutcome = { kind: "loss", by: byOwnerId, turn: getRivalTurnNumber() };
  return true;
}

/* A withdrawal is remembered as an outcome rather than as a grudge: it is
   the empire's own failure, and the regroup posture reads it. */
function recordEmpireRetreat(empire, sectorId, hulls) {
  if (!empire) return false;
  const memory = getEmpireMemory(empire);
  memory.lastOutcome = {
    kind: "retreat",
    sectorId: sectorId || null,
    hulls: Math.max(0, Math.floor(hulls || 0)),
    turn: getRivalTurnNumber()
  };
  return true;
}

/* How much this empire still resents a power, unclamped. The count decays by
   grudgeDecay every turn since the last loss, so an old war is forgiven and
   a fresh one is not. */
function getEmpireGrudgeRaw(empire, ownerId) {
  if (!empire || !ownerId || ownerId === empire.id) return 0;
  const memory = getEmpireMemory(empire);
  const record = memory.lossesBy[ownerId];
  if (!record || typeof record !== "object") return 0;
  const n = typeof record.n === "number" && isFinite(record.n) ? record.n : 0;
  if (n <= 0) return 0;
  const cfg = getRivalsConfig();
  const decay = cfg.grudgeDecay == null ? 0.94 : clamp(cfg.grudgeDecay, 0, 1);
  const last = typeof record.turn === "number" ? record.turn : 1;
  const age = Math.max(0, getRivalTurnNumber() - last);
  return n * Math.pow(decay, age);
}

/* The grudge as a 0..1 multiplier: grudgeSpan remembered hulls is a full
   grudge, and anything older than a few wars has faded to nothing. */
function getEmpireGrudge(empire, ownerId) {
  const cfg = getRivalsConfig();
  const span = Math.max(1, cfg.grudgeSpan == null ? 4 : cfg.grudgeSpan);
  return clamp(getEmpireGrudgeRaw(empire, ownerId) / span, 0, 1);
}

/* The power this empire resents most, or null when it holds no grudge at
   all. Ties break on the id so the pick is stable across turns. */
function getEmpireTopGrudge(empire) {
  if (!empire) return null;
  const memory = getEmpireMemory(empire);
  let best = null;
  Object.keys(memory.lossesBy).forEach(function (id) {
    if (!id || id === empire.id) return;
    const raw = getEmpireGrudgeRaw(empire, id);
    if (raw <= 0.01) return;
    if (!best || raw > best.value || (raw === best.value && id < best.id)) {
      best = { id: id, value: raw, grudge: getEmpireGrudge(empire, id) };
    }
  });
  return best;
}

/* ---------- perception: what is at the border ---------- */

/* Firepower of everyone this empire is at war with inside one sector. The
   player's ships count as the player's, rivals' as their owner's, so a
   power can read its own border without reading the whole galaxy. */
function getSectorHostilePower(empire, sectorId) {
  const out = { power: 0, byId: {}, ships: 0 };
  const sector = getSector(sectorId);
  if (!sector || !empire) return out;
  function add(ownerId, power) {
    if (!ownerId || !power || ownerId === empire.id) return;
    if (!areEmpiresHostile(empire.id, ownerId)) return;
    out.power += power;
    out.ships += 1;
    out.byId[ownerId] = (out.byId[ownerId] || 0) + power;
  }
  Object.keys(sector.rivalFleets || {}).forEach(function (key) {
    (sector.rivalFleets[key] || []).forEach(function (ship) {
      if (!ship) return;
      add(ship.owner, getShipPower(ship));
    });
  });
  Object.keys(sector.fleets || {}).forEach(function (key) {
    (sector.fleets[key] || []).forEach(function (ship) {
      if (!ship) return;
      add("player", getShipPower(ship));
    });
  });
  Object.keys(sector.structures || {}).forEach(function (key) {
    const structure = sector.structures[key];
    if (!structure || structure.underConstruction) return;
    if (!isStrongholdStructure(structure)) return;
    const def = STRUCTURE_TYPES[structure.type];
    if (!def || !def.power) return;
    add(isPlayerStructure(structure) ? "player" : structure.owner, def.power);
  });
  return out;
}

/* The hostile firepower closest to this empire's home sector, inside
   threatLaneRange lanes, weighed against its own fleet: a power with ten
   hulls is not frightened of one corvette, and a power with one corvette
   is frightened of ten. */
function getEmpireThreat(empire) {
  const out = { power: 0, fleet: 0, ratio: 0, distance: null, byId: {}, sectors: 0 };
  if (!empire) return out;
  const cfg = getRivalsConfig();
  const range = Math.max(0, Math.floor(cfg.threatLaneRange == null ? 1 : cfg.threatLaneRange));
  out.fleet = getEmpireFleetPower(empire);
  const distances = getSectorLaneDistances(empire.sectorId);
  Object.keys(distances).forEach(function (sectorId) {
    const distance = distances[sectorId];
    if (distance > range) return;
    const found = getSectorHostilePower(empire, sectorId);
    if (found.power <= 0) return;
    /* Only firepower inside the empire's own sector counts in full: a fleet
       parked at a neighbour's capital one lane out is a neighbour's problem
       until it moves. The border is watched, not panicked over. */
    const weight = distance === 0 ? 1 : 0.25;
    out.power += found.power * weight;
    out.sectors += 1;
    if (out.distance == null || distance < out.distance) out.distance = distance;
    Object.keys(found.byId).forEach(function (id) {
      out.byId[id] = (out.byId[id] || 0) + found.byId[id];
    });
  });
  out.ratio = out.power > 0 ? clamp(out.power / (out.fleet + 1), 0, 1) : 0;
  return out;
}

/* Every colony this empire could attack: hostile-owned, within lane reach and
   not already its own. Each entry carries what an assault would face, how
   far the fleet must travel and what the world is worth. The campaign's
   enemy comes first so a war has a front instead of a new target every
   turn; among those (and among everything else) the best quality wins —
   a rich, soft, near world beats a poor, fortified, distant one — and
   distance is the tie-break. */
/* What a world is worth to whoever takes it. A player colony is a
   population centre, so its people are its value; a rival world is a tier,
   so its ring is. */
function getColonyTargetValue(system) {
  const ownerId = getColonyOwnerId(system);
  if (!ownerId) return 0;
  if (ownerId === "player") {
    const people = typeof getColonyPopulation === "function" ? getColonyPopulation(system) : 0;
    return 10 + Math.min(20, Math.max(0, Math.floor(people || 0)));
  }
  const empire = getEmpire(ownerId);
  return 8 + (empire ? Math.max(0, empire.ring) * 3 : 0);
}

/* How good a target is, as a number the target list sorts on: worth divided
   by what defends it and by how far away it is, multiplied by the grudge the
   empire holds against that owner. A world already under siege is worth
   pressing, because the work is half done. */
function getEmpireTargetQuality(empire, target) {
  if (!empire || !target) return 0;
  const cfg = getRivalsConfig();
  const value = Math.max(1, getColonyTargetValue(target.system));
  const defence = Math.max(1, target.defence || 1);
  const distance = Math.max(0, target.distance || 0);
  let quality = (value / defence) / (1 + distance);
  const bonus = cfg.grudgeRaid == null ? 0 : cfg.grudgeRaid;
  if (bonus > 0) quality *= 1 + getEmpireGrudge(empire, target.enemyId) * bonus;
  if (target.siege) quality *= 1.4;
  return quality;
}

function getEmpireAttackTargets(empire) {
  const out = [];
  if (!empire || !state || !Array.isArray(state.systems)) return out;
  /* A gate is a corridor: a gated power reaches one lane further than the
     galaxy default, and every reach check below uses the same number. */
  const range = getEmpireRaidReach(empire);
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
      value: getColonyTargetValue(system),
      siege: !!getSystemSiege(system),
      campaign: !!campaign && campaign.enemyId === ownerId
    });
  });
  out.forEach(function (target) {
    target.quality = getEmpireTargetQuality(empire, target);
  });
  out.sort(function (a, b) {
    if (a.campaign !== b.campaign) return a.campaign ? -1 : 1;
    if (b.quality !== a.quality) return b.quality - a.quality;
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
  const range = getEmpireRaidReach(empire);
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

/* Every system this empire could still settle, ordered by how close it is to
   ground the empire already holds: colonists move outward one hex ring at a
   time, so a territory grows as a shape instead of as scattered dots. A power
   with nothing inside that reach may still take the nearest system, so a
   crowded sector never freezes its growth. */
function getColonizableSystems(empire) {
  if (!empire || !state || !Array.isArray(state.systems)) return [];
  const candidates = state.systems.filter(function (system) {
    return system.sectorId === empire.sectorId && !system.owner && !system.colonized;
  });
  if (!candidates.length) return [];
  const owned = (empire.systems || []).map(function (id) {
    return getSystem(id);
  }).filter(function (system) {
    return !!system && system.owner === empire.id;
  });
  if (!owned.length) {
    candidates.sort(function (a, b) { return a.id.localeCompare(b.id); });
    return candidates;
  }
  const cfg = getRivalsConfig();
  const reach = Math.max(1, cfg.colonyReach == null ? 4 : cfg.colonyReach);
  const scored = candidates.map(function (system) {
    let best = Infinity;
    owned.forEach(function (home) {
      const distance = hexDistance(home.row, home.col, system.row, system.col);
      if (distance < best) best = distance;
    });
    return { system: system, reach: best };
  });
  const near = scored.filter(function (entry) { return entry.reach <= reach; });
  const pool = near.length ? near : scored;
  pool.sort(function (a, b) {
    if (a.reach !== b.reach) return a.reach - b.reach;
    return a.system.id.localeCompare(b.system.id);
  });
  return pool.map(function (entry) { return entry.system; });
}

/* How many strongholds this power is willing to hold: one at its core plus
   one for every two rings, so an outer power covers more approaches. */
function getStrongholdCap(empire) {
  if (!empire) return 0;
  const cfg = getRivalsConfig();
  const base = cfg.strongholdCap == null ? 1 : cfg.strongholdCap;
  const perRing = cfg.strongholdPerRing == null ? 0.5 : cfg.strongholdPerRing;
  return Math.max(1, Math.floor(base + Math.max(0, empire.ring || 0) * perRing));
}

/* Where the next platform could stand, best first: the capital, then the lane
   port a hostile fleet would arrive at, then any colony the power holds. A
   hex already built on is skipped, so a second stronghold never overwrites
   the first. */
function getStrongholdSpots(empire) {
  const out = [];
  const sector = empire ? getSector(empire.sectorId) : null;
  if (!sector) return out;
  function consider(key) {
    if (!key) return;
    if (sector.structures[key]) return;
    if (out.indexOf(key) !== -1) return;
    out.push(key);
  }
  consider(empire.capitalKey);
  consider(hexKey(sector.entryRow, sector.entryCol));
  (empire.systems || []).forEach(function (id) {
    const system = getSystem(id);
    if (!system || system.owner !== empire.id) return;
    consider(hexKey(system.row, system.col));
  });
  return out;
}

/* A power sets the price of its next work aside before it buys another hull.
   Without the reserve a yard and a destroyer habit eat the treasury and a rim
   power can finish a run with an uncovered border, which is exactly what the
   old one-hull AI never did. The reserve is the dearest work it still owes:
   a planned yard or gate, or the next stronghold up to its cap. */
function getRivalBuildReserve(empire) {
  if (!empire) return 0;
  let reserve = 0;
  const plan = getRivalWorkPlan(empire);
  if (plan && STRUCTURE_TYPES[plan]) reserve = Math.max(reserve, STRUCTURE_TYPES[plan].cost.minerals);
  if (getEmpireStrongholds(empire).length < getStrongholdCap(empire)) {
    reserve = Math.max(reserve, STRUCTURE_TYPES.stronghold.cost.minerals);
  }
  return reserve;
}

/* The hull a power is willing to pay for. The heavier hull is only rolled for
   once its technology has opened and the purse can cover it, so an early
   power spends the same single draw it always did; the destroyer starts to
   replace corvettes rather than adding to them. */
function pickRivalHullType(empire) {
  const destroyer = SHIP_TYPES.destroyer;
  if (!isRivalHullUnlocked(empire, "destroyer")) return "corvette";
  if (!destroyer || empire.minerals < destroyer.cost.minerals) return "corvette";
  return state.military.rng() < 0.55 ? "destroyer" : "corvette";
}

function maybeRecruit(empire) {
  const rng = state.military.rng;
  const ships = getEmpireShips(empire);
  if (ships.length >= empire.fleetCap) return false;
  /* A power that has lost every colony has nowhere to lay a hull down. */
  if (!empire.capitalKey) return false;
  const yard = getRivalShipyard(empire);
  if (!yard) return false;
  const sector = getSector(yard.sectorId);
  if (!sector) return false;
  const typeId = pickRivalHullType(empire);
  const type = SHIP_TYPES[typeId];
  const cost = type.cost.minerals;
  if (empire.minerals < cost) return false;
  /* Keep the next work funded: a hull is bought out of the surplus. */
  if (empire.minerals - cost < getRivalBuildReserve(empire)) return false;
  const archetype = getEmpireArchetype(empire);
  const chance = clamp(0.42 + empire.ring * 0.06 + (archetype.growthBias - 1) * 0.12, 0.2, 0.9);
  if (rng() > chance) return false;
  empire.minerals -= cost;
  const ship = createRivalShip(empire, empire.stateId !== "raid", typeId);
  sector.rivalFleets[yard.key] = (sector.rivalFleets[yard.key] || []).concat(ship);
  empire.stats.shipsBuilt += 1;
  empire.lastAction = "Laid down a " + type.name.toLowerCase();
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
  /* The list is already sorted outward from the empire's own worlds, so the
     nearest footing is the one it takes: growth is a shape, not a scatter. */
  const system = candidates[0];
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
  /* A power keeps one platform per two rings, not one for ever: a rim empire
     holds three approaches while a near-core neighbour still holds one. */
  if (getEmpireStrongholds(empire).length >= getStrongholdCap(empire)) return false;
  const def = STRUCTURE_TYPES.stronghold;
  if (empire.minerals < def.cost.minerals) return false;
  const sector = getSector(empire.sectorId);
  if (!sector) return false;
  const spots = getStrongholdSpots(empire);
  if (!spots.length) return false;
  const targetKey = spots[0];
  /* A threatened border is the best reason to raise a platform, so the roll
     is better while a hostile fleet is one lane out. */
  const chance = clamp(0.38 + empire.ring * 0.05 + getEmpireThreat(empire).ratio * 0.2, 0.3, 0.9);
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

/* ---------- orbital works: yards and gates ---------- */

/* Every orbital work this power owns of one type. The structure table is the
   single source; a rival never uses the player's builder ships. */
function getEmpireStructuresByType(empire, type) {
  const out = [];
  if (!empire || !state || !state.galaxy) return out;
  state.galaxy.sectors.forEach(function (sector) {
    Object.keys(sector.structures || {}).forEach(function (key) {
      const structure = sector.structures[key];
      if (!structure || structure.type !== type) return;
      if (structure.owner !== empire.id) return;
      out.push({ sectorId: sector.id, key: key, structure: structure });
    });
  });
  return out;
}

function getEmpireSpaceports(empire) {
  return getEmpireStructuresByType(empire, "spaceport");
}

function getEmpireGates(empire) {
  return getEmpireStructuresByType(empire, "gate");
}

function hasEmpireGate(empire) {
  return getEmpireGates(empire).some(function (entry) {
    return !entry.structure.underConstruction;
  });
}

/* A gate is a corridor, not a decoration: a power that holds one reaches one
   lane further with its raiders, exactly as the player's fleets jump a lane
   from an operational gate. Every reach check in this file goes through
   here, so the connection cannot be forgotten in one of them. */
function getEmpireRaidReach(empire) {
  return getRaidLaneRange() + (empire && hasEmpireGate(empire) ? 1 : 0);
}

/* Where a new hull is laid down: the capital until the power has a yard, then
   the yard itself, so reinforcement happens at the front instead of at the
   core. Null only for a power with no capital and no yard at all. */
function getRivalShipyard(empire) {
  if (!empire) return null;
  const ports = getEmpireSpaceports(empire).filter(function (entry) {
    return !entry.structure.underConstruction;
  });
  if (ports.length) {
    ports.sort(function (a, b) {
      const aHome = a.sectorId === empire.sectorId ? 0 : 1;
      const bHome = b.sectorId === empire.sectorId ? 0 : 1;
      if (aHome !== bHome) return aHome - bHome;
      if (a.key === empire.capitalKey) return -1;
      if (b.key === empire.capitalKey) return 1;
      return a.key.localeCompare(b.key);
    });
    return { sectorId: ports[0].sectorId, key: ports[0].key };
  }
  if (!empire.capitalKey) return null;
  return { sectorId: empire.sectorId, key: empire.capitalKey };
}

/* A free hex for the next work. A gate goes on the lane port a hostile fleet
   would arrive at; a yard goes at the capital, then any colony. A hex already
   built on is skipped, so works never overwrite each other. */
function getRivalWorkSpot(empire, type) {
  const sector = empire ? getSector(empire.sectorId) : null;
  if (!sector) return null;
  function free(key) {
    return !!key && !sector.structures[key];
  }
  const entryKey = hexKey(sector.entryRow, sector.entryCol);
  if (type === "gate" && free(entryKey)) return entryKey;
  if (free(empire.capitalKey)) return empire.capitalKey;
  const colonies = (empire.systems || []).map(function (id) {
    return getSystem(id);
  }).filter(function (system) {
    return !!system && system.owner === empire.id;
  });
  for (let i = 0; i < colonies.length; i += 1) {
    const key = hexKey(colonies[i].row, colonies[i].col);
    if (free(key)) return key;
  }
  if (free(entryKey)) return entryKey;
  return null;
}

/* The yard and the gate quota. A power wants a yard before anything else (it
   is how it reinforces), then a gate once it holds enough ground to have a
   front. Strongholds keep their own builder and their own cap; this function
   only owns the two new works. */
function getRivalWorkPlan(empire) {
  const cfg = (CONFIG.rivals && CONFIG.rivals.works) || {};
  if (!empire || cfg.enabled === false) return null;
  const turn = getRivalTurnNumber();
  const yardTurn = cfg.spaceportTurn == null ? 6 : cfg.spaceportTurn;
  const gateTurn = cfg.gateTurn == null ? 12 : cfg.gateTurn;
  const gateColonies = cfg.gateColonies == null ? 2 : cfg.gateColonies;
  if (!getEmpireSpaceports(empire).length && turn >= yardTurn) return "spaceport";
  if (!getEmpireGates(empire).length && turn >= gateTurn &&
      getEmpireColonyCount(empire) >= gateColonies) {
    return "gate";
  }
  return null;
}

function maybeBuildWorks(empire) {
  const cfg = (CONFIG.rivals && CONFIG.rivals.works) || {};
  if (!empire || cfg.enabled === false) return false;
  const type = getRivalWorkPlan(empire);
  if (!type) return false;
  const def = STRUCTURE_TYPES[type];
  if (!def) return false;
  if (empire.minerals < def.cost.minerals) return false;
  const sector = getSector(empire.sectorId);
  if (!sector) return false;
  const spot = getRivalWorkSpot(empire, type);
  if (!spot) return false;
  const chance = clamp(cfg.chance == null ? 0.5 : cfg.chance, 0, 1);
  if (state.military.rng() > chance) return false;
  empire.minerals -= def.cost.minerals;
  sector.structures[spot] = startConstructionJob({
    type: type,
    owner: empire.id,
    underConstruction: true
  }, getStructureBuildTurns(type));
  empire.lastAction = (type === "gate" ? "Opened a gate in " : "Raised a spaceport in ") + sector.name;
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
  /* A new group starts the raid's clock and clears the cooldown it was
     waiting on; a retarget of an existing group does not restart it. */
  if (raiders.length === 0) {
    empire.raidBeganTurn = state.turn;
    empire.raidCooldownUntil = 0;
  }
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

/* ---------- the raid budget ---------- */

/* A raid that ends starts a cooldown: the power has to rebuild and re-plan
   before it can mount another. This is the per-empire cap on raiding — the
   galaxy-wide maxConcurrentRaids decides how many powers are in the field at
   once, this decides how often any one of them can go. */
function markRaidEnded(empire) {
  if (!empire) return false;
  const cfg = getRivalsConfig();
  const cooldown = Math.max(0, cfg.raidCooldown == null ? 3 : cfg.raidCooldown);
  empire.raidCooldownUntil = getRivalTurnNumber() + cooldown;
  empire.raidEndedTurn = getRivalTurnNumber();
  return true;
}

/* May this empire open a new raid this turn? Every gate is a cheap read, so
   the state machine can ask without touching the military RNG. */
function isEmpireRaidReady(empire) {
  if (!empire) return false;
  const cfg = getRivalsConfig();
  const minTurn = cfg.raidMinTurn == null ? 4 : cfg.raidMinTurn;
  if (getRivalTurnNumber() < minTurn) return false;
  if (typeof empire.raidCooldownUntil === "number" &&
      getRivalTurnNumber() < empire.raidCooldownUntil) return false;
  const max = cfg.maxConcurrentRaids == null ? 2 : cfg.maxConcurrentRaids;
  if (countActiveRaids() >= max) return false;
  return true;
}

/* Pull one hull out of the field: it stops raiding, comes home, and stops
   pretending to hold a station where it was. */
function withdrawRaider(empire, entry) {
  if (!empire || !entry || !entry.ship) return false;
  const ship = entry.ship;
  ship.raidTargetSectorId = null;
  ship.returnHome = true;
  ship.patrol = false;
  clearShipPatrolStation(ship);
  delete ship.path;
  delete ship.pathSectorId;
  delete ship.jumpSector;
  if (empire.capitalKey) orderRivalToHex(empire, ship, empire.sectorId, empire.capitalKey, entry);
  return true;
}

/* A raid that is losing its fight comes home. Two triggers: the group is
   down to retreatHull of its hulls while facing more firepower than it can
   answer, or a single hull is down to retreatSolo and no longer worth
   losing. The withdrawal stamps the cooldown and is remembered as an
   outcome, so the next raid is planned by a power that has learned
   something. */
function maybeRetreatRaiders(empire) {
  const raiders = getEmpireRaiders(empire);
  if (!raiders.length) return 0;
  const cfg = getRivalsConfig();
  const hullFloor = clamp(cfg.retreatHull == null ? 0.5 : cfg.retreatHull, 0, 1);
  const soloFloor = clamp(cfg.retreatSolo == null ? 0.25 : cfg.retreatSolo, 0, 1);
  const ratio = Math.max(0, cfg.retreatRatio == null ? 0.7 : cfg.retreatRatio);
  const groups = {};
  raiders.forEach(function (entry) {
    const id = entry.ship.raidTargetSectorId;
    if (!groups[id]) groups[id] = [];
    groups[id].push(entry);
  });
  let withdrawn = 0;
  Object.keys(groups).forEach(function (sectorId) {
    const group = groups[sectorId];
    let hull = 0;
    let hullMax = 0;
    let power = 0;
    group.forEach(function (entry) {
      const max = Math.max(1, getShipHullMax(entry.ship));
      const current = Math.max(0, getShipHull(entry.ship));
      hull += current;
      hullMax += max;
      power += getShipPower(entry.ship.type) * (current / max);
    });
    const share = hullMax ? hull / hullMax : 1;
    const foe = getSectorHostilePower(empire, sectorId);
    const outgunned = foe.power > 0 && power * ratio < foe.power;
    const crippled = share <= soloFloor;
    const losing = share <= hullFloor && outgunned;
    if (!crippled && !losing) return;
    group.forEach(function (entry) { withdrawRaider(empire, entry); });
    withdrawn += group.length;
    recordEmpireRetreat(empire, sectorId, group.length);
    const sector = getSector(sectorId);
    /* The same fog rule as every other dispatch: a withdrawal the player
       could not have seen is not printed. */
    if (empire.met && sector && (sectorHasCharts(sector) || sectorHasPlayerPresence(sector))) {
      pushMilitaryLog({
        tone: "hold",
        empireId: empire.id,
        text: empire.name + " withdraws from " + getSectorLabel(sector)
      });
    }
  });
  if (!withdrawn) return 0;
  markRaidEnded(empire);
  return withdrawn;
}

/* A raid that has run its course comes home even when nothing is shooting at
   it: one group and a limited campaign, not a permanent occupation. A siege
   is the exception, because the world is about to fall. */
function retireLongRaids(empire) {
  if (!empire || typeof empire.raidBeganTurn !== "number") return false;
  const cfg = getRivalsConfig();
  const max = Math.max(1, cfg.raidMaxTurns == null ? 10 : cfg.raidMaxTurns);
  if (getRivalTurnNumber() - empire.raidBeganTurn < max) return false;
  if (!getEmpireRaiders(empire).length) return false;
  if (getEmpireSieges(empire).length) return false;
  recallRaiders(empire);
  return true;
}

function recallRaiders(empire) {
  const before = getEmpireRaiders(empire).length;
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
  /* Only a recall that actually brought a raid home spends the budget; a
     power that never raided is not on cooldown for nothing. */
  if (before > 0) markRaidEnded(empire);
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
  const reach = getEmpireRaidReach(empire);
  (state.empires || []).forEach(function (other) {
    if (!other || other.id === empire.id || other.active === false) return;
    if (getEmpireRelation(empire, other.id).stance !== "neutral") return;
    const distance = getEmpireColonyLaneDistance(empire, other);
    if (distance == null || distance > reach) return;
    out.push({
      empire: other,
      distance: distance,
      power: getEmpirePower(other),
      grudge: getEmpireGrudge(empire, other.id)
    });
  });
  /* A remembered grudge outranks a weaker neighbour: a power settles the
     score before it goes looking for a fresh one. Distance and strength only
     break ties between neighbours it holds nothing against. */
  out.sort(function (a, b) {
    if (b.grudge !== a.grudge) return b.grudge - a.grudge;
    if (a.distance !== b.distance) return a.distance - b.distance;
    if (a.power !== b.power) return a.power - b.power;
    return a.empire.id.localeCompare(b.empire.id);
  });
  return out;
}

/* A declaration or a peace reaches the dispatch log once a power the player
   knows is in it. A name the player has never charted is never printed: the
   unknown side is "a neighbouring power" or "an uncharted power" instead. A
   war between two powers neither of which the player has met is not news at
   all. */
function logRivalWar(empire, other, kind) {
  if (!empire || !other) return false;
  const attackerKnown = !!empire.met;
  const defenderKnown = !!other.met;
  if (!attackerKnown && !defenderKnown) return false;
  let text = null;
  if (kind === "peace") {
    /* A peace needs both names to say who stopped fighting whom. One known
       name is not enough, and guessing would publish a contact. */
    if (!attackerKnown || !defenderKnown) return false;
    text = empire.name + " and " + other.name + " make peace";
  } else if (attackerKnown) {
    text = empire.name + " declares war on " +
      (defenderKnown ? other.name : "a neighbouring power");
  } else {
    text = other.name + " is attacked by an uncharted power";
  }
  pushMilitaryLog({
    tone: kind === "peace" ? "hold" : "war",
    empireId: attackerKnown ? empire.id : other.id,
    text: text
  });
  return true;
}

/* A player colony the empire could actually reach with its raiders: within raid
   lane range of its own sector. A truce with a power that cannot reach the
   player is safe for reasons of geography, not of goodwill. */
function getPlayerColonyInReach(empire) {
  if (!empire || !state || !Array.isArray(state.systems)) return null;
  const range = getEmpireRaidReach(empire);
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
  /* A grudge is a reason to go to war, not only a reason to raid. */
  const grudge = 1 + (cfg.grudgeWar == null ? 0.5 : cfg.grudgeWar) * (target.grudge || 0);
  const chance = clamp(base * (0.5 + empire.aggression) * (archetype.raidBias || 1) * grudge, 0.01, 0.95);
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
  /* A power that remembers losing hulls to the player is likelier to renew
     the war than one that simply drifted to zero goodwill. */
  const grudge = 1 + (cfg.grudgeWar == null ? 0.5 : cfg.grudgeWar) * getEmpireGrudge(empire, "player");
  const chance = clamp(base * share * (0.5 + empire.aggression) * (archetype.raidBias || 1) * grudge, 0.01, 0.95);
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
  const replies = [];
  offers.forEach(function (offer) {
    const decision = evaluateOffer(empire, offer.kind, offer.terms);
    if (!removeOffer(offer.id)) return;
    answered = true;
    recordOfferAnswer(empire, offer, decision, false);
    const label = getOfferKindLabel(offer.kind);
    if (!decision.accept) {
      logDiplomacy(empire, "diplo",
        empire.name + " refuses your " + label + " offer · " + getOfferReasonLine(decision.reason));
      replies.push("⚖ " + empire.short + " refuses your " + label + " · " + getOfferReasonLine(decision.reason));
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
      logDiplomacy(empire, "hold",
        empire.name + " agrees to a ceasefire · " + getOfferReasonLine(decision.reason));
      replies.push("⚖ Ceasefire with " + empire.name + " · " + getOfferReasonLine(decision.reason));
    } else if (offer.kind === "alliance") {
      empire.lastAction = "Signed an alliance with you";
      empire.lastActionTurn = state.turn;
      formAlliance(empire.id, "player");
    } else if (offer.kind === "nap" || offer.kind === "research") {
      signEmpirePact(empire, offer.kind);
      logDiplomacy(empire, "hold",
        empire.name + " agrees to " + getOfferKindPhrase(offer.kind) + " · " +
          getOfferReasonLine(decision.reason));
    } else if (offer.kind === "trade") {
      const result = executeTrade(empire, offer.terms.give, offer.terms.want);
      if (!result.ok) {
        recordOfferAnswer(empire, offer, { accept: false, reason: result.reason }, false);
        logDiplomacy(empire, "diplo", empire.name + " lets the trade lapse · " + result.reason);
      }
    }
  });
  if (replies.length && typeof toast === "function") toast(replies.join(" · "));
  return answered;
}

/* A power short of ore asks the player for some and pays in energy from its
   own reserve. The terms are built to clear its margin, so it is an offer at
   the asking price, not a negotiation. Only energy or minerals may move: the
   power never pays in research or influence. */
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
  const energyUnit = getExchangePrice("energy") * getEmpireAppetite(empire, "energy") * margin;
  if (!(oreUnit > 0) || !(energyUnit > 0)) return null;
  /* Two energy at the least: a single crate is not worth an envoy. The ask
     grows to cover them, up to the per-deal cap. */
  const ask = clamp(Math.max(Math.ceil(income * 2), Math.ceil((2 * energyUnit) / oreUnit)), 1, cap);
  if (getPlayerStock("minerals") < ask) return null;
  const pay = Math.min(cap, Math.floor((oreUnit * ask) / energyUnit + 1e-9));
  if (pay < 2) return null;
  if (getRivalTradeStock(empire, "energy") < pay) return null;
  return { give: { minerals: ask }, want: { energy: pay } };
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
    /* A power that cannot see a path to victory sues at once. One that is
       merely tired still needs a few turns of fighting to know it. */
    const outlook = getPeaceOutlook(empire);
    if (outlook && outlook.hopeless) kind = "peace";
    else if (state.turn >= 6 && getEmpireWarWeariness(empire) >= 0.2) kind = "peace";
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
    /* No paper left to offer: a power short of ore buys some and pays in
       energy from its own reserve. */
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
  const range = getEmpireRaidReach(empire);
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
  const threat = ctx.threat || {};
  const strongholds = ctx.strongholds && typeof ctx.strongholds.length === "number"
    ? ctx.strongholds.length
    : 0;
  switch (nextId) {
    case "grow":
      return ctx.canColonize
        ? "room to settle next to its own worlds"
        : "a fleet below its cap";
    case "patrol":
      return threat.power > 0 ? "a hostile fleet at its border" : "quiet borders";
    case "fortify":
      if (strongholds < (ctx.strongholdCap || 1)) return "an approach it has not covered yet";
      return threat.power > 0 ? "a border it means to hold" : "an outer-ring posture";
    case "raid":
      if (ctx.sieging) return "a siege already under way";
      if (ctx.campaign) return "a war it is already fighting";
      if (ctx.grudge) return "a grudge it means to settle";
      return ctx.best ? "the best world it can reach" : "a hostile fleet to hunt";
    case "regroup":
      if (ctx.hullShare != null && ctx.hullShare < 0.9) return "hulls to repair";
      return "the end of a raid";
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

/* ---------- intent: scoring the five postures ---------- */

/* Everything the utility functions read, gathered once per decision. Passing
   one context object around means the scores, the reason and the odds printed
   on the dossier all describe the same turn. */
function getRivalStateContext(empire) {
  const cfg = getRivalsConfig();
  const archetype = getEmpireArchetype(empire);
  const ships = getEmpireShips(empire);
  const targets = getEmpireRaidTargets(empire);
  const raiders = getEmpireRaiders(empire);
  const strongholds = getEmpireStrongholds(empire);
  const threat = getEmpireThreat(empire);
  const fleetCap = Math.max(1, empire.fleetCap || 1);
  let hull = 0;
  let hullMax = 0;
  ships.forEach(function (ship) {
    hull += Math.max(0, getShipHull(ship));
    hullMax += Math.max(1, getShipHullMax(ship));
  });
  return {
    cfg: cfg,
    archetype: archetype,
    fleet: ships,
    fleetCount: ships.length,
    fleetCap: fleetCap,
    fleetGap: clamp(1 - ships.length / fleetCap, 0, 1),
    hullShare: hullMax ? clamp(hull / hullMax, 0, 1) : 1,
    strongholds: strongholds,
    strongholdCap: getStrongholdCap(empire),
    targets: targets,
    best: pickEmpireAttackTarget(empire),
    raiders: raiders,
    threat: threat,
    campaign: getEmpireCampaign(empire),
    grudge: getEmpireTopGrudge(empire),
    sieging: getEmpireSieges(empire).length > 0,
    enemyNear: targets.some(function (target) { return target.distance <= 1; }),
    canColonize: getEmpireColonyCount(empire) < empire.colonyCap &&
      getColonizableSystems(empire).length > 0,
    /* A group already in the field keeps its budget: the galaxy-wide cap is
       about opening new raids, not about abandoning the one it is running. */
    raidReady: raiders.length > 0 || isEmpireRaidReady(empire)
  };
}

/* The five postures as 0..1 utilities. Every term is something the empire
   can see about itself: its fleet against its cap, the firepower at its
   border against its own, the quality of the best world it can reach, the
   hulls it remembers losing. Nothing here rolls dice; the roll is the
   softmax below, which is the only random step in the decision. */
function getRivalStateUtilities(empire, ctx) {
  const c = ctx;
  const threat = clamp(c.threat.ratio, 0, 1);
  const ring = clamp(Math.max(0, empire.ring || 0) / 4, 0, 1);

  const grow = getRivalWeight("grow", "base", 0.30) +
    getRivalWeight("grow", "ships", 0.35) * c.fleetGap +
    getRivalWeight("grow", "colonize", 0.30) * (c.canColonize ? 1 : 0) +
    getRivalWeight("grow", "bias", 0.10) * ((c.archetype.growthBias || 1) - 1) * 2;

  const patrol = getRivalWeight("patrol", "base", 0.25) +
    getRivalWeight("patrol", "threat", 0.50) * threat +
    getRivalWeight("patrol", "fleet", 0.15) * (c.fleetCount > 0 ? 1 : 0);

  const room = c.strongholds.length < c.strongholdCap ? 1 : 0;
  const fortify = getRivalWeight("fortify", "base", 0.20) +
    getRivalWeight("fortify", "need", 0.35) * room +
    getRivalWeight("fortify", "threat", 0.30) * threat +
    getRivalWeight("fortify", "ring", 0.15) * ring;

  let raid = 0;
  /* A siege is the end of a raid: never abandon one that is about to land,
     whatever the budget or the border says. */
  if (c.sieging) {
    raid = 1;
  } else if (c.raidReady && c.fleetCount > 0 && c.targets.length) {
    const quality = c.best ? c.best.quality : 0;
    const opportunity = clamp(quality / 0.6, 0, 1);
    /* Zeal scales a power against the middling aggression of the galaxy, so
       a rim empire is not simply twice as likely to raid because its ring is
       bigger: it is, but through this ratio rather than a raw weight. */
    const zeal = clamp((empire.aggression || 0.3) / 0.45, 0.35, 1.5);
    const bias = clamp((c.archetype.raidBias || 1) / 1.6, 0.3, 1);
    raid = zeal * bias *
      (getRivalWeight("raid", "base", 0.55) + getRivalWeight("raid", "target", 0.45) * opportunity);
    if (c.enemyNear) raid *= getRivalWeight("raid", "near", 1.35);
    if (c.campaign) raid *= getRivalWeight("raid", "campaign", 1.2);
    /* A power whose own border is on fire does not go adventuring, and a
       remembered enemy is a reason to go. */
    raid *= 1 - getRivalWeight("raid", "threatDamp", 0.6) * threat;
    if (c.grudge) raid *= 1 + getRivalWeight("raid", "grudge", 0.35) * c.grudge.grudge;
  }

  const regroup = getRivalWeight("regroup", "base", 0.20) +
    getRivalWeight("regroup", "damage", 0.50) * (1 - c.hullShare) +
    getRivalWeight("regroup", "wear", 0.15) * getEmpireWarWeariness(empire);

  return {
    grow: clamp(grow, 0, 1),
    patrol: clamp(patrol, 0, 1),
    fortify: clamp(fortify, 0, 1),
    raid: clamp(raid, 0, 1),
    regroup: clamp(regroup, 0, 1)
  };
}

/* Softmax over the utilities: p_i = e^(u_i / T) / sum e^(u_j / T). The peak
   is subtracted first so no score can overflow the exponent, and the shares
   always sum to one. A low temperature makes the best option near-certain; a
   high one flattens the five into a lottery.

   A utility of exactly zero is a veto, not merely a long shot: the gates
   (no target, no fleet, a raid on cooldown) are promises, so a posture that
   scores nothing gets no odds at all. If every posture were vetoed the
   fallback is a flat table, because a power always does something. */
function getRivalStateOdds(utilities, temperature) {
  const ids = RIVAL_AI_STATE_ORDER;
  const t = Math.max(0.05, typeof temperature === "number" ? temperature : 0.22);
  let peak = -Infinity;
  ids.forEach(function (id) {
    const value = utilities && typeof utilities[id] === "number" ? utilities[id] : 0;
    if (value > peak) peak = value;
  });
  if (!isFinite(peak)) peak = 0;
  const odds = {};
  let total = 0;
  ids.forEach(function (id) {
    const value = utilities && typeof utilities[id] === "number" ? utilities[id] : 0;
    const weight = value > 0 ? Math.exp((value - peak) / t) : 0;
    odds[id] = weight;
    total += weight;
  });
  if (!(total > 0) || !isFinite(total)) {
    ids.forEach(function (id) { odds[id] = 1 / ids.length; });
    return odds;
  }
  ids.forEach(function (id) { odds[id] = odds[id] / total; });
  return odds;
}

/* One draw against the odds, in the fixed state order. */
function pickRivalStateFromOdds(rng, odds) {
  const ids = RIVAL_AI_STATE_ORDER;
  let roll = rng();
  for (let i = 0; i < ids.length; i += 1) {
    roll -= odds[ids[i]] || 0;
    if (roll < 0) return ids[i];
  }
  return ids[ids.length - 1];
}

/* ---------- state machine ---------- */

function chooseRivalState(empire) {
  const rng = state.military.rng;
  const cfg = getRivalsConfig();
  const ctx = getRivalStateContext(empire);
  const utilities = getRivalStateUtilities(empire, ctx);
  const odds = getRivalStateOdds(utilities, cfg.softmax);
  const nextId = pickRivalStateFromOdds(rng, odds);

  const previous = empire.stateId;
  empire.stateId = nextId;
  empire.stateSinceTurn = state.turn;
  empire.lastDecision = {
    turn: state.turn,
    stateId: nextId,
    reason: describeStateChoice(nextId, ctx),
    utilities: utilities,
    odds: odds,
    threat: { power: ctx.threat.power, distance: ctx.threat.distance },
    grudge: ctx.grudge ? { id: ctx.grudge.id, value: ctx.grudge.grudge } : null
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

/* The odds behind the last roll, best first: what the machine did and what
   it nearly did instead. A posture with no odds at all is left out, so the
   list is the support of the distribution rather than five fixed rows. */
function getEmpireIntentRows(empire) {
  const decision = empire && empire.lastDecision;
  const odds = decision && decision.odds;
  if (!odds || typeof odds !== "object") return [];
  return RIVAL_AI_STATE_ORDER.map(function (id) {
    return { id: id, value: typeof odds[id] === "number" ? odds[id] : 0 };
  }).filter(function (row) {
    return row.value > 0.005;
  }).sort(function (a, b) {
    if (b.value !== a.value) return b.value - a.value;
    return RIVAL_AI_STATE_ORDER.indexOf(a.id) - RIVAL_AI_STATE_ORDER.indexOf(b.id);
  }).map(function (row) {
    const def = RIVAL_AI_STATES[row.id];
    return {
      id: row.id,
      label: def ? def.label : row.id,
      percent: Math.round(row.value * 100)
    };
  });
}

/* The one-line read of them, used where the space is short. */
function getEmpireIntentLabel(empire, limit) {
  const max = Math.max(1, Math.floor(limit || 3));
  return getEmpireIntentRows(empire).slice(0, max).map(function (row) {
    return row.label + " " + row.percent + "%";
  }).join(" · ");
}

/* Who this empire blames, in the dossier's language. Only a power the player
   has met is named, because the fog applies to grudges too. */
function getEmpireGrudgeLabel(empire) {
  const top = getEmpireTopGrudge(empire);
  if (!top) return "";
  const raw = Math.max(1, Math.round(getEmpireGrudgeRaw(empire, top.id)));
  let name = "an unknown power";
  if (top.id === "player") {
    name = "You";
  } else {
    const other = getEmpire(top.id);
    if (other && other.met) name = other.short || other.name;
  }
  return name + " · " + raw + (raw === 1 ? " hull" : " hulls") + " remembered";
}

function rivalTurnForEmpire(empire) {
  if (!empire || !empire.active) return;
  rivalEconomyTick(empire);
  /* Research is banked before the posture is chosen, so a tier that lands this
     turn is already on the hulls the state machine is about to use. */
  maybeAdvanceRivalTech(empire);
  /* A declaration of war, or a peace, re-rolls the posture the same turn: the
     fleet should answer the news, not finish its current mood first. */
  if (rivalDiplomacyTick(empire)) empire.stateTurns = 0;
  /* A raid that is losing its fight, or that has run its course, comes home
     before the posture is reconsidered, so the same tick already answers
     the news. */
  if (maybeRetreatRaiders(empire)) empire.stateTurns = 0;
  if (retireLongRaids(empire)) empire.stateTurns = 0;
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
      maybeBuildWorks(empire);
      setHomePatrols(empire);
      break;
    case "fortify":
      maybeBuildStronghold(empire);
      maybeBuildWorks(empire);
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
      maybeBuildWorks(empire);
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
  state.empires.forEach(function (empire) {
    if (!empire) return;
    /* A scenario freezes a power's economy and fleet, not its mail. Letting a
       dormant power answer an offer keeps diplomacy honest in a fixed save
       without letting the AI move a hull or spend a mineral. */
    if (empire.active) rivalTurnForEmpire(empire);
    else answerPlayerOffers(empire);
  });
  advanceRivalFleets();
}