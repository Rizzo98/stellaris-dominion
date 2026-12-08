/* ============================================================
   EMPIRE VIEW — totals, metadata, military summary, rival powers and
   the dispatch log, followed by the colony ledger.
   ============================================================ */

function renderEmpireMilitary(econ, military) {
  if (!els.empireMilitary) return;
  const patrols = getPlayerPatrols().length;
  const strongholds = getPlayerStrongholds().length;
  const activeRaids = getActiveRaids().length;
  const sieges = getPlayerSieges();
  const cells = [
    { key: "patrols", label: "PATROLS", value: patrols, note: "R1 COVERAGE", tone: patrols ? "good" : "" },
    { key: "strongholds", label: "STRONGHOLDS", value: strongholds, note: "STATIC R2", tone: strongholds ? "good" : "" },
    { key: "kills", label: "HOSTILES", value: military.kills, note: "DESTROYED", tone: military.kills ? "good" : "" },
    { key: "losses", label: "LOSSES", value: military.losses, note: "SHIPS LOST", tone: military.losses ? "bad" : "" }
  ];
  els.empireMilitary.innerHTML =
    '<div class="military-cells">' +
      cells.map(function (cell) {
        return '<div class="military-cell ' + cell.tone + '">' +
          '<span class="military-label">' + cell.label + '</span>' +
          '<b class="military-value">' + cell.value + '</b>' +
          '<span class="military-note">' + cell.note + '</span>' +
        '</div>';
      }).join("") +
    '</div>' +
    '<div class="military-foot">' +
      '<span>⚔ ' + military.battles + (military.battles === 1 ? " ENGAGEMENT" : " ENGAGEMENTS") +
        ' · 🏴 ' + military.raids + (military.raids === 1 ? " RAID" : " RAIDS") + ' SUFFERED</span>' +
      (sieges.length
        ? '<span class="text-bad">🏴 ' + sieges.length + ' SIEGE' + (sieges.length === 1 ? "" : "S") + ' IN PROGRESS</span>'
        : activeRaids
          ? '<span class="text-gold">⚔ ' + activeRaids + ' RAID' + (activeRaids === 1 ? "" : "S") + ' ACTIVE</span>'
          : '<span class="text-muted">LANES QUIET</span>') +
    '</div>';
}

/* The diplomacy inbox. An offer a power has made is a decision the player
   owes an answer to, so it sits above the rival list until it is answered or
   lapses. The whole section hides when there is nothing to say: no offers and
   no allies means the empire tab stays exactly as quiet as it was. */
function renderEnvoyInbox() {
  if (!els.empireEnvoyInbox) return;
  const offers = getPlayerOffers();
  const allies = getPlayerAllies();
  if (els.empireEnvoyLabel) els.empireEnvoyLabel.hidden = !offers.length && !allies.length;
  if (!offers.length && !allies.length) {
    els.empireEnvoyInbox.innerHTML = "";
    return;
  }
  const parts = [];
  if (allies.length) {
    parts.push(
      '<div class="envoy-allies">' +
        '<span class="envoy-allies-label">🤝 ALLIED</span>' +
        allies.map(function (empire) {
          return '<button type="button" class="envoy-ally" data-rival-sheet="' + empire.id + '"' +
            ' style="--rival-color:' + empire.color + '">' +
            '<span aria-hidden="true">' + empire.emoji + '</span>' + empire.name +
          '</button>';
        }).join("") +
      '</div>'
    );
  }
  offers.forEach(function (offer) {
    const empire = getEmpire(offer.fromId);
    if (!empire) return;
    const left = Math.max(0, offer.expiresTurn - state.turn);
    const when = left === 0 ? "expires this turn" : "expires in " + left + (left === 1 ? " turn" : " turns");
    parts.push(
      '<div class="envoy-card" style="--rival-color:' + empire.color + '">' +
        '<span class="envoy-emoji" aria-hidden="true">' + empire.emoji + '</span>' +
        '<span class="envoy-main">' +
          '<span class="envoy-name">' + empire.name + '</span>' +
          '<span class="envoy-meta">proposes ' + getOfferKindPhrase(offer.kind) +
            (getOfferTermsLabel(offer) ? ' · ' + getOfferTermsLabel(offer) : "") + ' · ' + when + '</span>' +
        '</span>' +
        '<span class="envoy-actions">' +
          '<button type="button" class="envoy-btn accept" data-diplo-answer="' + offer.id + ':accept">ACCEPT</button>' +
          '<button type="button" class="envoy-btn decline" data-diplo-answer="' + offer.id + ':decline">DECLINE</button>' +
        '</span>' +
      '</div>'
    );
  });
  els.empireEnvoyInbox.innerHTML = parts.join("");
}

function renderRivalList() {
  if (!els.empireRivalList) return;
  const empires = getMetEmpires();
  if (!empires.length) {
    els.empireRivalList.innerHTML =
      '<div class="empty-state">No rival power charted yet. Jump into a neighbouring sector, or wait for a raider to find you.</div>';
    return;
  }
  els.empireRivalList.innerHTML = empires.map(function (empire) {
    const def = getEmpireStateDef(empire);
    const power = getEmpirePower(empire);
    const colonies = getEmpireColonyCount(empire);
    const pressing = getEmpireSieges(empire).length;
    /* Wars against other powers are the news on this card: a rival the player
       is not the only enemy of behaves very differently. */
    const atWarWith = getEmpireWarLabel(empire);
    /* A treaty changes what the power will do to the player, so it is worth a
       chip. At war is the standing default and prints nothing. */
    const treaty = getPlayerTreatyLabel(empire);
    /* A power that remembers losing hulls to the player is a different
       neighbour from one that does not, so the card says so. */
    const grudge = getEmpireGrudge(empire, "player");
    /* The hull tier is the card's one number that says how modern its fleet
       is; destroyers change the silhouette, so they get a chip. */
    const tech = getRivalTechSummary(empire);
    /* The decision trace says what the fleet is doing; the fallback keeps an
       older save readable. */
    const activity = getEmpireDecisionLabel(empire) || getEmpireActionLabel(empire);
    return (
      '<button class="rival-card" data-rival-sheet="' + empire.id + '" style="--rival-color:' + empire.color + '">' +
        '<span class="rival-emoji" aria-hidden="true">' + empire.emoji + '</span>' +
        '<span class="rival-main">' +
          '<span class="rival-name">' + empire.name + '</span>' +
          '<span class="rival-meta">RING ' + empire.ring + ' · ' + getRivalTierLabel(empire) +
            ' · ' + (def ? def.label : "PATROL") + ' · ' + tech.label + (pressing ? ' · 🏴 PRESSING' : '') +
            (atWarWith ? ' · VS ' + atWarWith : '') + '</span>' +
          '<span class="rival-last">' + activity + '</span>' +
        '</span>' +
        '<span class="rival-side">' +
          (treaty === "ALLIED" ? '<span class="pill allied">🤝 ALLY</span>' : "") +
          (treaty === "PACTED" ? '<span class="pill quiet">🛡 PACT</span>' : "") +
          (grudge >= 0.34 ? '<span class="pill alert">🩸 GRUDGE</span>' : "") +
          (tech.destroyers ? '<span class="pill quiet">🚢 DESTROYERS</span>' : "") +
          (treaty === "NEUTRAL" ? '<span class="pill quiet">⚖ ' + treaty + '</span>' : "") +
          '<span class="pill alert">⚔ ' + power + '</span>' +
          '<span class="rival-cols">⚑ ' + colonies + '</span>' +
        '</span>' +
      '</button>'
    );
  }).join("");
}

function renderMilitaryLog() {
  if (!els.empireMilitaryLog) return;
  const log = (state.military && state.military.log) ? state.military.log : [];
  if (!log.length) {
    els.empireMilitaryLog.innerHTML =
      '<div class="empty-state">No military dispatches. Patrols, battles and raids are reported here.</div>';
    return;
  }
  const rows = log.slice(-7).reverse().map(function (entry) {
    const tone = entry.tone || "info";
    return '<div class="military-log-row tone-' + tone + '">' +
      '<span class="log-turn">T' + entry.turn + '</span>' +
      '<span class="log-text">' + entry.text + '</span>' +
    '</div>';
  }).join("");
  els.empireMilitaryLog.innerHTML = rows;
}

/* Every sector's own ledger, so local shortages and trade routes are visible
   from one place. Clicking a row opens that sector's map. */
function renderSectorLedgerList(econ) {
  if (!els.empireSectorLedger) return;
  const rows = econ.sectors.filter(function (sectorEcon) {
    if (!sectorEcon.sector) return false;
    return sectorEcon.colonyCount > 0 ||
      getSectorStock(sectorEcon.sectorId, "energy") !== 0 ||
      getSectorStock(sectorEcon.sectorId, "minerals") !== 0 ||
      sectorEcon.trade.entries.length > 0 ||
      sectorEcon.tradeCenterCount > 0;
  });
  if (!rows.length) {
    els.empireSectorLedger.innerHTML =
      '<div class="empty-state">No sector ledger yet. Energy and minerals are stored where they are produced.</div>';
    return;
  }
  els.empireSectorLedger.innerHTML = rows.map(function (sectorEcon) {
    const sector = sectorEcon.sector;
    const flow = sectorEcon.trade;
    const tradeBits = [];
    if (flow.in.energy || flow.in.minerals) tradeBits.push("in ⚡" + flow.in.energy + " ⛏" + flow.in.minerals);
    if (flow.out.energy || flow.out.minerals) tradeBits.push("out ⚡" + flow.out.energy + " ⛏" + flow.out.minerals);
    const metaBits = [
      getSectorRingLabel(sector),
      sectorEcon.colonyCount + (sectorEcon.colonyCount === 1 ? " COL" : " COLS")
    ];
    if (sectorEcon.tradeCenterCount) metaBits.push("🏪 " + sectorEcon.tradeCenterCount);
    if (tradeBits.length) metaBits.push(tradeBits.join(" · "));
    const energy = getSectorStock(sectorEcon.sectorId, "energy");
    const minerals = getSectorStock(sectorEcon.sectorId, "minerals");
    return (
      '<button class="sector-ledger-row" data-open-sector="' + sector.id + '" aria-label="Open ' + sector.name + ' sector">' +
        '<span class="sl-main">' +
          '<span class="sl-name">' + sector.name + (sector.home ? " · CAPITAL" : "") + "</span>" +
          '<span class="sl-meta">' + metaBits.join(" · ") + "</span>" +
        "</span>" +
        '<span class="sl-side">' +
          '<span class="sl-value">⚡ ' + formatAmount(energy) +
            ' <small class="' + signedClass(sectorEcon.net.energy) + '">' + formatSigned(sectorEcon.net.energy) + "</small></span>" +
          '<span class="sl-value">⛏ ' + formatAmount(minerals) +
            ' <small class="' + signedClass(sectorEcon.net.minerals) + '">' + formatSigned(sectorEcon.net.minerals) + "</small></span>" +
        "</span>" +
      "</button>"
    );
  }).join("");
}

function renderEmpireView() {
  const econ = getEconomy();
  const totals = [
    {
      key: "energy",
      value: econ.sectors.reduce(function (sum, sectorEcon) {
        return sum + getSectorStock(sectorEcon.sectorId, "energy");
      }, 0),
      delta: econ.netEnergy
    },
    {
      key: "minerals",
      value: econ.sectors.reduce(function (sum, sectorEcon) {
        return sum + getSectorStock(sectorEcon.sectorId, "minerals");
      }, 0),
      delta: econ.netMinerals
    },
    { key: "research", value: state.resources.research, delta: econ.income.research },
    { key: "influence", value: state.resources.influence, delta: econ.income.influence }
  ];
  els.empireTotals.innerHTML = totals.map(function (item) {
    const meta = RESOURCE_META[item.key];
    return (
      '<div class="total-cell">' +
        '<span class="total-label">' + meta.name.toUpperCase() + "</span>" +
        '<span class="total-value"><span class="total-icon">' + meta.icon + "</span>" + formatAmount(item.value) + "</span>" +
        '<span class="total-label ' + signedClass(item.delta) + '">' + formatSigned(item.delta) + " / TURN</span>" +
      "</div>"
    );
  }).join("");

  const completedBuildings = econ.builtCount;
  const activeName = state.tech.active ? TECHS[state.tech.active].name : "None";
  const military = state.military || { kills: 0, losses: 0, battles: 0, raids: 0 };
  els.empireMeta.innerHTML =
    "<span>STABILITY " + formatStability(state.stability) + "/100 · " + completedBuildings + " BUILDINGS</span>" +
    "<span>TECHS " + completedTechCount() + " · " + activeName.toUpperCase() +
      " · ⚔ " + military.kills + "K / " + military.losses + "L</span>";

  renderEmpireMilitary(econ, military);
  renderSectorLedgerList(econ);
  renderEnvoyInbox();
  renderRivalList();
  renderMilitaryLog();

  const colonyCount = state.systems.filter(function (system) { return system.colonized; }).length;
  els.empireColonyBadge.textContent = colonyCount + (colonyCount === 1 ? " COLONY" : " COLONIES");

  const cards = [];
  state.systems.forEach(function (system) {
    if (!system.colonized) return;
    const planet = getPlanetBreakdown(system);
    const localEnergy = planet.output.energy - planet.upkeep;
    const attention = getSystemAttention(system);
    const unlockedSlots = getMaxSlots(system);
    const usedSlots = getUsedSlots(system);
    const hasConstruction = system.slots.some(function (slot) {
      return slot && slot.underConstruction;
    });
    let pill;
    if (getSystemSiege(system)) {
      pill = '<span class="pill alert">🏴 SIEGE</span>';
    } else if (hasConstruction) {
      pill = '<span class="pill alert">BUILDING</span>';
    } else if (planet.workforce.blockedBuildings > 0) {
      pill = '<span class="pill alert">NEEDS POP</span>';
    } else if (planet.workforce.idleBuildings > 0) {
      pill = '<span class="pill alert">NO WORKERS</span>';
    } else if (planet.workforce.partialBuildings > 0) {
      pill = '<span class="pill alert">UNDERSTAFFED</span>';
    } else if (attention) {
      pill = '<span class="pill alert">' + (attention === "done" ? "COMPLETE" : "FREE SLOT") + "</span>";
    } else {
      pill = '<span class="pill quiet">' + usedSlots + "/" + unlockedSlots + " SLOTS</span>";
    }

    cards.push(
      '<button class="planet-card" data-open-system="' + system.id + '" aria-label="Open ' + system.name + '">' +
        '<span class="p-emoji" aria-hidden="true">' + system.emoji + "</span>" +
        '<span class="p-main">' +
          '<span class="p-name">' + system.name + (system.home ? " · CAPITAL" : "") + "</span>" +
          '<span class="p-yield">⚡ ' + formatSigned(localEnergy) + " · ⛏ " + formatSigned(planet.output.minerals) +
          " · 🔬 " + formatSigned(planet.output.research) + " · 👥 " + planet.population +
          " · 😊 " + Math.round(planet.happiness) + "%</span>" +
        "</span>" +
        '<span class="p-side">' + pill + "</span>" +
      "</button>"
    );
  });
  els.empireList.innerHTML = cards.length ? cards.join("") : '<div class="empty-state">No colonies. How did you get here?</div>';
}