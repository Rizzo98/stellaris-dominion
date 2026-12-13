/* ============================================================
   EMPIRE VIEW — the chancellery
   The tab is split into three sections: MY EMPIRE (a cross-sector
   dashboard and the colony ledger), RIVAL POWERS (the contact registry,
   relation meters and the envoy inbox) and TRADE (ongoing agreements, the
   sector route editor, the barter desk and the treaties that make it
   possible). A rival card opens a dedicated dossier
   in place of the old bottom sheet, and the dossier footer opens the
   technical telemetry panel.

   The public functions kept for other call sites and harnesses are
   renderEmpireView(), renderRivalList(), renderEnvoyInbox(),
   renderMilitaryLog(), renderSectorLedgerList() and renderEmpireMilitary().
   ============================================================ */

const EMPIRE_TAB_ORDER = ["empire", "rivals", "trade"];
const EMPIRE_FILTER_ORDER = ["all", "hostile", "neutral", "friendly"];

function capitalizeFirstLetter(text) {
  const value = String(text == null ? "" : text);
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function setEmpireNodeHidden(node, hidden) {
  if (!node) return;
  if (node.classList && typeof node.classList.toggle === "function") {
    node.classList.toggle("hidden", !!hidden);
    return;
  }
  if (typeof node.hidden === "boolean") node.hidden = !!hidden;
}

function setEmpireNodeHTML(node, html) {
  if (node) node.innerHTML = html;
}

function setEmpireNodeText(node, text) {
  if (node) node.textContent = text;
}

function escapeEmpireHTML(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* The small circled i. Long explanations live behind it instead of on the
   face of a card, so a stat can stay one number and one word. */
function empireInfoHTML(title, body) {
  return '<details class="info-disclosure empire-info">' +
    '<summary class="info-btn" aria-label="Info: ' + escapeEmpireHTML(title) + '" title="' +
      escapeEmpireHTML(title) + '">i</summary>' +
    '<div class="info-panel"><b>' + escapeEmpireHTML(title) + '</b><span>' + body + '</span></div>' +
  '</details>';
}

function empireSectionHeadHTML(title, extra, infoTitle, infoBody) {
  return '<div class="trade-section-head">' +
    '<h3>' + title + (extra ? ' <span>' + extra + '</span>' : '') + '</h3>' +
    '<span class="trade-section-tools">' +
      (infoBody ? empireInfoHTML(infoTitle || title, infoBody) : "") +
    '</span>' +
  '</div>';
}

function scrollEmpireTop() {
  if (els.main) els.main.scrollTop = 0;
}

/* Repainting a stepper should not throw the player back to the top of the
   tab. Tab and dossier changes reset the scroll; in-place actions do not. */
function repaintEmpireTab(options) {
  const opts = options || {};
  const top = els.main ? els.main.scrollTop : 0;
  /* A trade moves a resource across the empire, so the topbar has to hear
     about it too. Steppers only repaint the tab. */
  if (opts.full && typeof renderAll === "function") renderAll();
  else renderEmpireView();
  if (!els.main) return;
  els.main.scrollTop = opts.resetScroll ? 0 : top;
}

/* ============================================================
   PLAYER EMPIRE SUMMARY
   ============================================================ */

/* One read of the whole empire for the dashboard: colonies, population,
   fleet power, orbitals and charting. getEconomy() already aggregates the
   colony and resource sides, so this only adds the map-wide pieces. */
function getPlayerEmpireSummary() {
  const econ = getEconomy();
  const colonies = (state.systems || []).filter(function (system) {
    return !!system && system.colonized;
  });
  const works = {
    total: 0,
    spaceports: 0,
    strongholds: 0,
    gates: 0,
    tradeCenters: 0,
    radars: 0,
    building: 0
  };
  let fleetPower = 0;
  let hulls = 0;
  let warships = 0;
  let patrols = 0;
  (state.galaxy && state.galaxy.sectors ? state.galaxy.sectors : []).forEach(function (sector) {
    if (!sector) return;
    fleetPower += getSectorPower(sector.id);
    Object.keys(sector.fleets || {}).forEach(function (key) {
      (sector.fleets[key] || []).forEach(function (ship) {
        if (!ship) return;
        hulls += 1;
        const type = SHIP_TYPES[ship.type];
        if (type && type.military) warships += 1;
        if (ship.patrol) patrols += 1;
      });
    });
    Object.keys(sector.structures || {}).forEach(function (key) {
      const structure = sector.structures[key];
      if (!structure || !isPlayerStructure(structure)) return;
      if (structure.underConstruction) {
        works.building += 1;
        return;
      }
      works.total += 1;
      if (structure.type === "spaceport") works.spaceports += 1;
      else if (structure.type === "stronghold") works.strongholds += 1;
      else if (structure.type === "gate") works.gates += 1;
      else if (structure.type === "tradingcenter") works.tradeCenters += 1;
      else if (structure.type === "radar") works.radars += 1;
    });
  });
  const held = {};
  colonies.forEach(function (system) {
    if (system.sectorId) held[system.sectorId] = true;
  });
  const sectors = (state.galaxy && state.galaxy.sectors) || [];
  const chartedSectors = sectors.filter(function (sector) {
    return !!sector && Object.keys(sector.explored || {}).length > 0;
  }).length;
  const activeTech = state.tech && state.tech.active && TECHS[state.tech.active]
    ? TECHS[state.tech.active]
    : null;
  const population = colonies.reduce(function (sum, system) {
    return sum + (system.population || 0);
  }, 0);
  return {
    econ: econ,
    colonies: colonies,
    population: population,
    works: works,
    fleetPower: fleetPower,
    hulls: hulls,
    warships: warships,
    patrols: patrols,
    heldSectors: Object.keys(held).length,
    chartedSectors: chartedSectors,
    totalSectors: sectors.length,
    techs: completedTechCount(),
    activeTech: activeTech
  };
}

function getPlayerEmpireHostileCount() {
  return getMetEmpires().filter(function (empire) {
    return getEmpireRelationMood(empire).id === "hostile";
  }).length;
}

/* ============================================================
   MY EMPIRE
   ============================================================ */

function renderEmpireHero(summary) {
  if (!els.empireHero) return;
  const colonies = summary.colonies.length;
  const stability = Math.round(clamp(Number(state.stability) || 0, 0, 100));
  const ethic = state.ethic && ETHICS[state.ethic] ? ETHICS[state.ethic] : null;
  const hostile = getPlayerEmpireHostileCount();
  const alignWord = colonies === 1 ? "COLONY" : "COLONIES";
  const population = summary.population;
  const meta = [colonies + " " + alignWord];
  meta.push(summary.heldSectors + (summary.heldSectors === 1 ? " SECTOR" : " SECTORS"));
  meta.push(population + " POPULATION");
  els.empireHero.innerHTML =
    '<div class="empire-hero-main">' +
      '<span class="empire-hero-emblem" aria-hidden="true">' + PLAYER_EMPIRE.emoji + '</span>' +
      '<span class="empire-hero-copy">' +
        '<span class="empire-hero-kicker">' +
          (ethic ? ethic.emoji + " " + ethic.name.toUpperCase() : "UNCOMMITTED") +
          " · TURN " + state.turn +
        '</span>' +
        '<h3>Your Empire</h3>' +
        '<span class="empire-hero-meta">' + meta.join(" · ") + '</span>' +
      '</span>' +
      '<span class="empire-hero-stability">' +
        '<span>STABILITY</span>' +
        '<b>' + stability + '<small>/100</small></b>' +
        '<span class="empire-mini-meter"><i style="width:' + stability + '%"></i></span>' +
      '</span>' +
    '</div>' +
    '<div class="empire-hero-foot">' +
      '<span><b>' + formatAmount(summary.fleetPower) + '</b>POWER</span>' +
      '<span class="gold"><b>' + summary.warships + '</b>WARSHIPS</span>' +
      '<span><b>' + summary.techs + '</b>TECHS</span>' +
      '<span class="' + (hostile ? "hostile" : "good") + '"><b>' + hostile + '</b>HOSTILE</span>' +
    '</div>';
}

function renderEmpireTotals(econ) {
  if (!els.empireTotals) return;
  let energy = 0;
  let minerals = 0;
  (econ.sectors || []).forEach(function (sectorEcon) {
    if (!sectorEcon || !sectorEcon.sectorId) return;
    energy += getSectorStock(sectorEcon.sectorId, "energy");
    minerals += getSectorStock(sectorEcon.sectorId, "minerals");
  });
  const totals = [
    { key: "energy", value: energy, delta: econ.netEnergy },
    { key: "minerals", value: minerals, delta: econ.netMinerals },
    { key: "research", value: getActiveResearchProgressPoints(), delta: econ.income.research },
    { key: "influence", value: state.resources.influence, delta: econ.income.influence }
  ];
  els.empireTotals.innerHTML = totals.map(function (item) {
    const meta = RESOURCE_META[item.key];
    const deltaClass = item.key === "research" && item.delta > 0 &&
      !(state.tech && state.tech.active)
      ? "text-bad"
      : signedClass(item.delta);
    return (
      '<div class="total-cell">' +
        '<span class="total-label">' + meta.name.toUpperCase() + '</span>' +
        '<span class="total-value"><span class="total-icon">' + meta.icon + '</span>' +
          formatAmount(item.value) + '</span>' +
        '<span class="total-label ' + deltaClass + '">' +
          formatSigned(item.delta) + " / TURN</span>" +
      '</div>'
    );
  }).join("");
}

function empireStatHTML(options) {
  const tone = options.tone ? " " + options.tone : "";
  return (
    '<div class="empire-stat' + tone + '">' +
      '<span class="empire-stat-glyph" aria-hidden="true">' + options.icon + '</span>' +
      '<span class="empire-stat-copy">' +
        '<span class="empire-stat-label">' + options.label + '</span>' +
        '<span class="empire-stat-value">' + options.value + '</span>' +
        '<span class="empire-stat-sub">' + options.sub + '</span>' +
      '</span>' +
    '</div>'
  );
}

function renderEmpireStats(summary) {
  if (!els.empireStats) return;
  const works = summary.works;
  const workSub = [];
  if (works.spaceports) workSub.push(works.spaceports + (works.spaceports === 1 ? " PORT" : " PORTS"));
  if (works.strongholds) workSub.push(works.strongholds + " STRONGHOLD" + (works.strongholds === 1 ? "" : "S"));
  if (works.gates) workSub.push(works.gates + (works.gates === 1 ? " GATE" : " GATES"));
  if (works.building) workSub.push(works.building + " BUILDING");
  const military = state.military || { kills: 0, losses: 0 };
  const unrest = typeof getUnrestChance === "function" ? Math.round(getUnrestChance(state.stability) * 100) : 0;
  const stats = [
    {
      icon: "👥",
      label: "POPULATION",
      value: formatAmount(summary.population),
      sub: summary.colonies.length + (summary.colonies.length === 1 ? " COLONY" : " COLONIES") +
        " · " + (summary.econ.idleJobs || 0) + " IDLE JOBS"
    },
    {
      icon: "⚔",
      label: "FLEET POWER",
      value: formatAmount(summary.fleetPower),
      sub: summary.hulls + " HULLS · " + summary.patrols + " PATROLS",
      tone: "good"
    },
    {
      icon: "◈",
      label: "SECTORS HELD",
      value: summary.heldSectors,
      sub: summary.chartedSectors + " / " + summary.totalSectors + " SECTORS CHARTED"
    },
    {
      icon: "🛰",
      label: "ORBITAL WORKS",
      value: works.total,
      sub: workSub.length ? workSub.join(" · ") : "NO WORKS ONLINE",
      tone: works.total ? "" : "alert"
    },
    {
      icon: "⌬",
      label: "TECHNOLOGIES",
      value: summary.techs,
      sub: summary.activeTech ? "RESEARCHING " + summary.activeTech.name.toUpperCase() : "NO ACTIVE PROJECT",
      tone: summary.activeTech ? "good" : "alert"
    },
    {
      icon: "◉",
      label: "MILITARY RECORD",
      value: military.kills,
      sub: military.losses + " LOSSES · " + (military.battles || 0) + " BATTLES",
      tone: military.losses > military.kills ? "bad" : military.kills ? "good" : ""
    }
  ];
  els.empireStats.innerHTML = stats.map(empireStatHTML).join("");
  if (els.empireMeta) {
    const ethic = state.ethic && ETHICS[state.ethic] ? ETHICS[state.ethic] : null;
    const activeName = summary.activeTech ? summary.activeTech.name : "None";
    els.empireMeta.innerHTML =
      '<span>' + (ethic ? ethic.emoji + " " + ethic.name.toUpperCase() : "NO ETHOS") +
        " · UNREST " + unrest + "%</span>" +
      '<span>' + summary.econ.builtCount + " BUILDINGS · " + summary.techs + " TECHS · " +
        activeName.toUpperCase() + "</span>";
  }
}

function getColonyAttentionPill(system, planet) {
  if (typeof getSystemSiege === "function" && getSystemSiege(system)) {
    const info = typeof getColonySiegeInfo === "function" ? getColonySiegeInfo(system) : null;
    const fading = !!(info && info.decaying);
    const turns = info ? info.turnsLeft : 0;
    const label = fading
      ? "SIEGE"
      : (turns > 0 ? "SIEGE " + turns + "T" : "SIEGE NOW");
    const title = fading
      ? "Siege fading: the besiegers have left"
      : (turns > 0
          ? "Siege: falls in " + turns + " turns unless answered"
          : "Siege: falls this turn unless answered");
    return '<span class="pill alert" title="' + title + '">🏴 ' + label + '</span>';
  }
  const hasConstruction = (system.slots || []).some(function (slot) {
    return slot && slot.underConstruction;
  });
  const workforce = planet.workforce || {};
  const attention = getSystemAttention(system);
  if (hasConstruction) return '<span class="pill alert">BUILDING</span>';
  if (workforce.blockedBuildings > 0) return '<span class="pill alert">NEEDS POP</span>';
  if (workforce.idleBuildings > 0) return '<span class="pill alert">NO WORKERS</span>';
  if (workforce.partialBuildings > 0) return '<span class="pill alert">UNDERSTAFFED</span>';
  if (attention) return '<span class="pill alert">' + (attention === "done" ? "COMPLETE" : "FREE SLOT") + "</span>";
  return "";
}

function colonyCardHTML(system) {
  const planet = getPlanetBreakdown(system);
  const localEnergy = planet.output.energy - planet.upkeep;
  const usedSlots = getMaxSlots(system) ? getUsedSlots(system) : 0;
  const unlockedSlots = typeof getMaxSlots === "function" ? getMaxSlots(system) : 0;
  const population = system.population || planet.population || 0;
  const happiness = Math.round(planet.happiness || 0);
  const attention = getColonyAttentionPill(system, planet);
  const slotPill = '<span class="pill quiet">' + usedSlots + "/" + unlockedSlots + " SLOTS</span>";
  const capitalChip = system.home ? '<span class="colony-capital-chip">CAPITAL</span>' : "";
  return (
    '<button class="colony-card" type="button" data-open-system="' + system.id + '"' +
      ' aria-label="Open ' + system.name + ' colony">' +
      '<span class="colony-emblem" aria-hidden="true">' + system.emoji +
        (system.home ? '<span class="colony-capital-star">✦</span>' : "") +
      '</span>' +
      '<span class="colony-main">' +
        '<span class="colony-name-line">' +
          '<span class="colony-name">' + system.name + '</span>' + capitalChip +
        '</span>' +
        '<span class="colony-meta">' + usedSlots + "/" + unlockedSlots + " SLOTS · " +
          population + " POP · " + happiness + "% HAPPY</span>" +
        '<span class="colony-flow">' +
          '<span class="' + signedClass(localEnergy) + '">⚡ <b>' + formatSigned(localEnergy) + '</b></span>' +
          '<span class="' + signedClass(planet.output.minerals) + '">⛏ <b>' + formatSigned(planet.output.minerals) + '</b></span>' +
          '<span class="' + signedClass(planet.output.research) + '">🔬 <b>' + formatSigned(planet.output.research) + '</b></span>' +
        '</span>' +
      '</span>' +
      '<span class="colony-side">' +
        '<span class="colony-pop">' + population + '<small>POP</small></span>' +
        (attention || slotPill) +
        '<span class="colony-arrow" aria-hidden="true">→</span>' +
      '</span>' +
    '</button>'
  );
}

function renderEmpireColonies() {
  if (!els.empireList) return;
  const colonies = (state.systems || []).filter(function (system) {
    return !!system && system.colonized;
  }).sort(function (a, b) {
    if (!!a.home !== !!b.home) return a.home ? -1 : 1;
    if ((b.population || 0) !== (a.population || 0)) return (b.population || 0) - (a.population || 0);
    return String(a.name).localeCompare(String(b.name));
  });
  els.empireList.innerHTML = colonies.length
    ? colonies.map(colonyCardHTML).join("")
    : '<div class="empty-state">No colonies. How did you get here?</div>';
  if (els.empireColonyCount) {
    const population = colonies.reduce(function (sum, system) {
      return sum + (system.population || 0);
    }, 0);
    els.empireColonyCount.textContent = colonies.length + " WORLDS · " + population + " POP";
  }
}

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
        ? (function () {
            const first = sieges[0];
            const info = first.info || {};
            const turns = info.turnsLeft || 0;
            const when = info.decaying ? "FADE" : (turns > 0 ? turns + "T" : "NOW");
            const title = info.decaying
              ? "Siege fading: the besiegers have left"
              : (turns > 0
                  ? "Siege: falls in " + turns + " turns unless answered"
                  : "Siege: falls this turn unless answered");
            return '<span class="text-bad" title="' + title + '">🏴 ' + first.system.name + ' ' + when +
              (sieges.length > 1 ? " +" + (sieges.length - 1) : "") + '</span>';
          })()
        : activeRaids
          ? '<span class="text-gold">⚔ ' + activeRaids + ' RAID' + (activeRaids === 1 ? "" : "S") + ' ACTIVE</span>'
          : '<span class="text-muted">LANES QUIET</span>') +
    '</div>';
  if (els.empireMilitaryCount) {
    els.empireMilitaryCount.textContent =
      patrols + " PATROLS · " + strongholds + " STRONGHOLDS · " +
      (military.kills || 0) + "K / " + (military.losses || 0) + "L";
  }
}

function renderSectorLedgerList(econ) {
  if (!els.empireSectorLedger) return;
  const rows = (econ.sectors || []).filter(function (sectorEcon) {
    if (!sectorEcon || !sectorEcon.sector) return false;
    return sectorEcon.colonyCount > 0 ||
      getSectorStock(sectorEcon.sectorId, "energy") !== 0 ||
      getSectorStock(sectorEcon.sectorId, "minerals") !== 0 ||
      (sectorEcon.trade && sectorEcon.trade.entries.length > 0) ||
      sectorEcon.tradeCenterCount > 0;
  });
  if (!rows.length) {
    els.empireSectorLedger.innerHTML =
      '<div class="empty-state">No sector ledger yet. Energy and minerals are stored where they are produced.</div>';
    return;
  }
  els.empireSectorLedger.innerHTML = rows.map(function (sectorEcon) {
    const sector = sectorEcon.sector;
    const flow = sectorEcon.trade || { in: { energy: 0, minerals: 0 }, out: { energy: 0, minerals: 0 }, entries: [] };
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
      '<button class="sector-ledger-row" type="button" data-open-sector="' + sector.id + '"' +
        ' aria-label="Open ' + sector.name + ' sector">' +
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

function renderEmpireHome() {
  const summary = getPlayerEmpireSummary();
  const military = state.military || { kills: 0, losses: 0, battles: 0, raids: 0 };
  renderEmpireHero(summary);
  renderEmpireTotals(summary.econ);
  renderEmpireStats(summary);
  renderEmpireColonies();
  renderSectorLedgerList(summary.econ);
  renderEmpireMilitary(summary.econ, military);
  renderMilitaryLog();
  if (els.empireColonyBadge) {
    const count = summary.colonies.length;
    els.empireColonyBadge.textContent = count + (count === 1 ? " COLONY" : " COLONIES");
  }
}

/* ============================================================
   RIVALS
   ============================================================ */

function getRivalRegistryCounts() {
  const met = getMetEmpires();
  const counts = { total: met.length, hostile: 0, neutral: 0, friendly: 0 };
  met.forEach(function (empire) {
    const mood = getEmpireRelationMood(empire);
    if (mood.id === "hostile") counts.hostile += 1;
    else if (mood.id === "friendly") counts.friendly += 1;
    else counts.neutral += 1;
  });
  return counts;
}

function getHostileEmpirePower() {
  return getMetEmpires().reduce(function (total, empire) {
    if (getEmpireRelationMood(empire).id !== "hostile") return total;
    return total + getEmpirePower(empire);
  }, 0);
}

function renderEmpireRivalsSummary() {
  if (!els.empireRivalsSummary) return;
  const counts = getRivalRegistryCounts();
  const playerPower = getPlayerEmpirePower();
  const hostilePower = getHostileEmpirePower();
  const ratio = playerPower > 0 ? hostilePower / playerPower : (hostilePower > 0 ? 99 : 0);
  const pressure = hostilePower > 0
    ? (ratio >= 10 ? "10×+" : ratio.toFixed(1) + "×") + " YOUR POWER"
    : "LANES QUIET";
  const fill = clamp(ratio / 3 * 100, 0, 100);
  els.empireRivalsSummary.innerHTML =
    '<div class="rival-summary-head">' +
      '<span class="kicker">CONTACT REGISTRY</span>' +
      '<span class="rival-summary-side">' +
        '<span class="rival-summary-count">' + counts.total + " / " + (state.empires || []).length + ' CONTACTED</span>' +
        empireInfoHTML("Reading a rival",
          "Power is the sum of a power's hulls and online strongholds. Threat compares that total with your own power. " +
          "The relation bar runs hostile → neutral → friendly; the number beside it is its opinion of you.") +
      '</span>' +
    '</div>' +
    '<div class="rival-summary-grid">' +
      '<div class="rival-summary-cell"><b>' + counts.total + '</b><span>KNOWN</span></div>' +
      '<div class="rival-summary-cell hostile"><b>' + counts.hostile + '</b><span>HOSTILE</span></div>' +
      '<div class="rival-summary-cell neutral"><b>' + counts.neutral + '</b><span>NEUTRAL</span></div>' +
      '<div class="rival-summary-cell friendly"><b>' + counts.friendly + '</b><span>FRIENDLY</span></div>' +
    '</div>' +
    '<div class="rival-pressure">' +
      '<div class="rival-pressure-line">' +
        '<span>YOUR POWER <b>' + formatAmount(playerPower) + '</b></span>' +
        '<span>HOSTILE <b>' + formatAmount(hostilePower) + '</b></span>' +
      '</div>' +
      '<div class="rival-pressure-track"><i style="width:' + fill + '%"></i></div>' +
      '<div class="rival-pressure-legend"><span>QUIET</span><span>' + pressure + '</span><span>OVERWHELMING</span></div>' +
    '</div>';
}

function renderRivalFilters() {
  if (!els.empireRivalFilters) return;
  const counts = getRivalRegistryCounts();
  const active = EMPIRE_FILTER_ORDER.indexOf(state.ui.empireFilter) === -1
    ? "all"
    : state.ui.empireFilter;
  const items = [
    { id: "all", label: "ALL", count: counts.total },
    { id: "hostile", label: "HOSTILE", count: counts.hostile },
    { id: "neutral", label: "NEUTRAL", count: counts.neutral },
    { id: "friendly", label: "FRIENDLY", count: counts.friendly }
  ];
  els.empireRivalFilters.innerHTML = items.map(function (item) {
    const cls = item.id === "all" ? "" : " " + item.id;
    return '<button type="button" class="rival-filter' + cls + (item.id === active ? " active" : "") + '"' +
      ' data-empire-filter="' + item.id + '" aria-pressed="' + (item.id === active) + '">' +
      item.label + ' <b>' + item.count + '</b></button>';
  }).join("");
}

/* A short, stable chip: the treaty, the grudge, a war the power is already
   fighting, or the dormant flag. Technical reads live in the dossier or the
   debug panel, never as a chip on the card. */
function rivalCardChips(empire, treaty, grudge, atWarWith) {
  const chips = [];
  if (treaty === "ALLIED") chips.push('<span class="pill allied">🤝 ALLY</span>');
  if (treaty === "PACTED") chips.push('<span class="pill quiet">🛡 PACT</span>');
  if (treaty === "CEASEFIRE") chips.push('<span class="pill quiet">🕊 CEASEFIRE</span>');
  if (grudge >= 0.34) chips.push('<span class="pill alert">🩸 GRUDGE</span>');
  if (atWarWith) chips.push('<span class="pill quiet">VS ' + atWarWith + '</span>');
  if (empire.active === false) chips.push('<span class="pill quiet">DORMANT</span>');
  return chips.join("");
}

function rivalCardHTML(empire) {
  const power = getEmpirePower(empire);
  const colonies = getEmpireColonyCount(empire);
  const atWarWith = getEmpireWarLabel(empire);
  const treaty = getPlayerTreatyLabel(empire);
  const grudge = getEmpireGrudge(empire, "player");
  const threat = getEmpireRelativeThreat(empire);
  const relation = getEmpireRelationMeter(empire);
  const mood = relation.mood;
  const ratioLabel = relation.opinion > 0 ? "+" + relation.opinion : String(relation.opinion);
  const threatValue = threat.label + " · " + (threat.ratio >= 10 ? "10×+" : threat.ratio.toFixed(1) + "×");
  const chips = rivalCardChips(empire, treaty, grudge, atWarWith);
  const cls = empire.active === false ? " dormant" : "";
  return (
    '<button class="rival-card' + cls + '" type="button" data-empire-dossier="' + empire.id + '"' +
      ' style="--rival-color:' + empire.color + '"' +
      ' aria-label="Open the ' + empire.name + ' dossier. Power ' + power + '. ' +
        capitalizeFirstLetter(threat.label.toLowerCase()) + ' threat. ' +
        capitalizeFirstLetter(mood.label.toLowerCase()) + '.">' +
      '<span class="rival-emoji" aria-hidden="true">' + empire.emoji + '</span>' +
      '<span class="rival-main">' +
        '<span class="rival-name-line">' +
          '<span class="rival-name">' + empire.name + '</span>' +
        '</span>' +
        '<span class="rival-threat ' + threat.id + '">' +
          '<span class="rival-threat-label">THREAT</span>' +
          '<span class="rival-threat-bar"><i style="width:' + threat.fill + '%"></i></span>' +
          '<span class="rival-threat-value">' + threatValue + '</span>' +
        '</span>' +
        '<span class="rival-relation ' + mood.id + '">' +
          '<span class="rival-relation-label">' + mood.label + '</span>' +
          '<span class="rival-relation-bar"><i style="width:' + relation.value + '%"></i></span>' +
          '<span class="rival-relation-value">' + ratioLabel + '</span>' +
        '</span>' +
        (chips ? '<span class="rival-chips">' + chips + '</span>' : "") +
      '</span>' +
      '<span class="rival-side">' +
        '<span class="rival-power"><b>' + power + '</b><span>PWR</span></span>' +
        '<span class="rival-cols" aria-label="' + colonies + ' colonies">⚑ ' + colonies + '</span>' +
      '</span>' +
    '</button>'
  );
}

function sortRivalsForRegistry(list) {
  const moodPriority = { hostile: 0, neutral: 1, friendly: 2 };
  return list.slice().sort(function (a, b) {
    const dormantA = a.active === false ? 1 : 0;
    const dormantB = b.active === false ? 1 : 0;
    if (dormantA !== dormantB) return dormantA - dormantB;
    const moodA = moodPriority[getEmpireRelationMood(a).id] == null ? 3 : moodPriority[getEmpireRelationMood(a).id];
    const moodB = moodPriority[getEmpireRelationMood(b).id] == null ? 3 : moodPriority[getEmpireRelationMood(b).id];
    if (moodA !== moodB) return moodA - moodB;
    const threatA = getEmpireThreatRatio(a);
    const threatB = getEmpireThreatRatio(b);
    if (threatA !== threatB) return threatB - threatA;
    return String(a.name).localeCompare(String(b.name));
  });
}

function renderRivalList() {
  if (!els.empireRivalList) return;
  const all = getMetEmpires();
  if (!all.length) {
    els.empireRivalList.innerHTML =
      '<div class="empty-state">No rival power charted yet. Jump into a neighbouring sector, or wait for a raider to find you.</div>';
    return;
  }
  const filter = EMPIRE_FILTER_ORDER.indexOf(state.ui.empireFilter) === -1
    ? "all"
    : state.ui.empireFilter;
  const visible = sortRivalsForRegistry(all.filter(function (empire) {
    return filter === "all" || getEmpireRelationMood(empire).id === filter;
  }));
  if (!visible.length) {
    els.empireRivalList.innerHTML =
      '<div class="empty-state">No contacted power matches this filter. Try ALL, or open a contact from another sector.</div>';
    return;
  }
  els.empireRivalList.innerHTML = visible.map(rivalCardHTML).join("");
}

/* The diplomacy inbox sits above the registry: an offer is a question the
   player owes an answer to, and an alliance is the one standing answer. The
   whole section hides when there is nothing to say. */
function renderEnvoyInbox() {
  if (!els.empireEnvoyInbox) return;
  const offers = getPlayerOffers();
  const outgoing = getOutgoingOffers();
  const ceasefires = getActiveCeasefires();
  const answers = getRecentOfferAnswers(3).filter(function (entry) {
    if (getPendingOfferBetween("player", entry.empire.id)) return false;
    /* The live truce card replaces its own acceptance receipt: one standing
       fact, one reason, not the same peace twice. */
    if (entry.answer.kind === "peace" && entry.answer.accepted &&
        ceasefires.some(function (row) { return row.empire.id === entry.empire.id; })) {
      return false;
    }
    return true;
  });
  const allies = getPlayerAllies();
  const hasContent = offers.length > 0 || outgoing.length > 0 || ceasefires.length > 0 ||
    answers.length > 0 || allies.length > 0;
  setEmpireNodeHidden(els.empireEnvoyLabel, !hasContent);
  setEmpireNodeHidden(els.empireEnvoySection, !hasContent);
  if (els.empireEnvoyCount) {
    if (!hasContent) {
      els.empireEnvoyCount.textContent = "";
    } else {
      const pending = offers.length + outgoing.length;
      const bits = [pending + (pending === 1 ? " OFFER" : " OFFERS")];
      if (ceasefires.length) {
        bits.push(ceasefires.length + (ceasefires.length === 1 ? " CEASEFIRE" : " CEASEFIRES"));
      }
      if (answers.length) {
        bits.push(answers.length + (answers.length === 1 ? " ANSWER" : " ANSWERS"));
      }
      bits.push(allies.length + (allies.length === 1 ? " ALLY" : " ALLIES"));
      els.empireEnvoyCount.textContent = bits.join(" · ");
    }
  }
  if (!hasContent) {
    els.empireEnvoyInbox.innerHTML = "";
    return;
  }
  const parts = [];
  if (allies.length) {
    parts.push(
      '<div class="envoy-allies">' +
        '<span class="envoy-allies-label">🤝 ALLIED</span>' +
        allies.map(function (empire) {
          return '<button type="button" class="envoy-ally" data-empire-dossier="' + empire.id + '"' +
            ' style="--rival-color:' + empire.color + '">' +
            '<span aria-hidden="true">' + empire.emoji + '</span>' + empire.name +
          '</button>';
        }).join("") +
      '</div>'
    );
  }
  ceasefires.forEach(function (entry) {
    const empire = entry.empire;
    const last = getLastOfferAnswer(empire.id);
    const reason = last && last.kind === "peace" && last.accepted && !last.expired
      ? last.reason
      : "";
    parts.push(
      '<div class="envoy-card ceasefire" style="--rival-color:' + empire.color + '">' +
        '<span class="envoy-emoji" aria-hidden="true">🕊</span>' +
        '<span class="envoy-main">' +
          '<span class="envoy-name">' + empire.name + '</span>' +
          '<span class="envoy-meta">CEASEFIRE IN FORCE · SINCE T' + entry.ceasefire.sinceTurn + '</span>' +
          (reason ? '<span class="envoy-reason">' + getOfferReasonLine(reason) + '</span>' : "") +
        '</span>' +
        '<span class="envoy-actions">' +
          '<button type="button" class="envoy-btn manage" data-empire-dossier="' + empire.id + '">MANAGE</button>' +
        '</span>' +
      '</div>'
    );
  });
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
  outgoing.forEach(function (offer) {
    const empire = getEmpire(offer.toId);
    if (!empire) return;
    const left = Math.max(0, offer.expiresTurn - state.turn);
    const when = left === 0 ? "expires this turn" : "expires in " + left + (left === 1 ? " turn" : " turns");
    parts.push(
      '<div class="envoy-card outgoing" style="--rival-color:' + empire.color + '">' +
        '<span class="envoy-emoji" aria-hidden="true">⚖</span>' +
        '<span class="envoy-main">' +
          '<span class="envoy-name">' + empire.name + '</span>' +
          '<span class="envoy-meta">YOUR ' + getOfferKindLabel(offer.kind).toUpperCase() +
            ' · waiting for an answer · ' + when + '</span>' +
        '</span>' +
        '<span class="envoy-actions">' +
          '<button type="button" class="envoy-btn decline" data-diplo-action="withdraw:' +
            offer.id + '">WITHDRAW</button>' +
        '</span>' +
      '</div>'
    );
  });
  answers.forEach(function (entry) {
    const empire = entry.empire;
    const answer = entry.answer;
    const label = getOfferKindLabel(answer.kind).toUpperCase();
    const status = answer.accepted ? "ACCEPTED" : answer.expired ? "EXPIRED" : "REFUSED";
    const reason = answer.reason ? getOfferReasonLine(answer.reason) : "";
    parts.push(
      '<div class="envoy-card answer ' +
        (answer.accepted ? "accepted" : answer.expired ? "expired" : "refused") +
        '" style="--rival-color:' + empire.color + '">' +
        '<span class="envoy-emoji" aria-hidden="true">' + (answer.accepted ? "✅" : "⚖") + '</span>' +
        '<span class="envoy-main">' +
          '<span class="envoy-name">' + empire.name + '</span>' +
          '<span class="envoy-meta">' + status + ' your ' + label + ' · T' + answer.turn + '</span>' +
          (reason ? '<span class="envoy-reason">' + reason + '</span>' : "") +
        '</span>' +
      '</div>'
    );
  });
  els.empireEnvoyInbox.innerHTML = parts.join("");
}

function renderEmpireRivals() {
  renderEmpireRivalsSummary();
  renderRivalFilters();
  renderEnvoyInbox();
  renderRivalList();
}

/* ============================================================
   TRADE
   ============================================================ */

function createEmpireTradeDraft() {
  return {
    give: { minerals: 0, energy: 0 },
    want: { energy: 0, minerals: 0 }
  };
}

/* The trade desk's draft lives in the UI state, not in a sheet. It is keyed
   by empire so opening a dossier for another power switches the table instead
   of carrying half a deal across. */
function getEmpireTabTradeDraft(empireId) {
  if (!state.ui.empireTrade || typeof state.ui.empireTrade !== "object" ||
      state.ui.empireTrade.empireId !== empireId) {
    const draft = createEmpireTradeDraft();
    state.ui.empireTrade = {
      empireId: empireId,
      give: draft.give,
      want: draft.want,
      manageId: null,
      confirmCancel: null,
      chartPreviewId: null,
      chartSelection: []
    };
  }
  const trade = state.ui.empireTrade;
  if (!trade.give || typeof trade.give !== "object") trade.give = { minerals: 0, energy: 0 };
  if (!trade.want || typeof trade.want !== "object") {
    trade.want = { energy: 0, minerals: 0 };
  }
  if (!Object.prototype.hasOwnProperty.call(trade, "manageId")) trade.manageId = null;
  if (!Object.prototype.hasOwnProperty.call(trade, "confirmCancel")) trade.confirmCancel = null;
  if (!Object.prototype.hasOwnProperty.call(trade, "chartPreviewId")) trade.chartPreviewId = null;
  if (!Array.isArray(trade.chartSelection)) trade.chartSelection = [];
  const cap = getExchangeMaxAmount();
  EXCHANGE_GIVE.forEach(function (resource) {
    trade.give[resource] = clamp(Math.floor(Number(trade.give[resource]) || 0), 0, cap);
  });
  EXCHANGE_WANT.forEach(function (resource) {
    trade.want[resource] = clamp(Math.floor(Number(trade.want[resource]) || 0), 0, cap);
  });
  return trade;
}

function adjustEmpireTabTradeDraft(side, resource, delta) {
  const allowed = side === "give" ? EXCHANGE_GIVE : side === "want" ? EXCHANGE_WANT : null;
  if (!allowed || allowed.indexOf(resource) === -1) return 0;
  const empireId = state.ui.empireTrade && state.ui.empireTrade.empireId;
  if (!empireId) return 0;
  const draft = getEmpireTabTradeDraft(empireId);
  const step = Math.floor(Number(delta));
  const amount = clamp((draft[side][resource] || 0) + (isFinite(step) ? step : 0), 0, getExchangeMaxAmount());
  draft[side][resource] = amount;
  return amount;
}

function resetEmpireTabTradeDraft(empireId) {
  if (!state.ui.empireTrade || state.ui.empireTrade.empireId !== empireId) {
    getEmpireTabTradeDraft(empireId);
  }
  const draft = createEmpireTradeDraft();
  state.ui.empireTrade.give = draft.give;
  state.ui.empireTrade.want = draft.want;
  return state.ui.empireTrade;
}

function getEmpireTradeStatus(empire) {
  if (!empire) {
    return { tone: "closed", label: "NO CONTACT", short: "NO", detail: "No power is selected." };
  }
  const blocker = getTradeBlocker(empire);
  if (blocker) {
    const onCooldown = /signed a trade on turn/i.test(blocker);
    return {
      tone: onCooldown ? "cooldown" : "closed",
      label: onCooldown ? "COOLDOWN" : "CLOSED",
      short: onCooldown ? "WAIT" : "CLOSED",
      detail: capitalizeFirstLetter(blocker) + "."
    };
  }
  const active = getActiveTradeAgreements(empire.id).length;
  return {
    tone: "ready",
    label: "READY TO SIGN",
    short: "READY",
    detail: active
      ? active + (active === 1 ? " standing agreement is running." : " standing agreements are running.")
      : "The table is open."
  };
}

function getEmpireTradePartners() {
  return getMetEmpires().slice().sort(function (a, b) {
    const aReady = getEmpireTradeStatus(a).tone === "ready" ? 0 : 1;
    const bReady = getEmpireTradeStatus(b).tone === "ready" ? 0 : 1;
    if (aReady !== bReady) return aReady - bReady;
    if (a.ring !== b.ring) return a.ring - b.ring;
    return String(a.name).localeCompare(String(b.name));
  });
}

function getSelectedTradePartner() {
  const partners = getEmpireTradePartners();
  if (!partners.length) return null;
  const wanted = state.ui.empireTrade && state.ui.empireTrade.empireId;
  return partners.find(function (empire) { return empire.id === wanted; }) || partners[0];
}

function empireTradeQuoteLine(quote) {
  if (!quote.ok) return capitalizeFirstLetter(quote.reason || "It refuses these terms.") + ".";
  return "The power accepts these terms.";
}

function empireTradeRowHTML(empire, side, resource, amount, blocked) {
  const meta = RESOURCE_META[resource];
  const cap = getExchangeMaxAmount();
  return (
    '<div class="upkeep-row exchange-row">' +
      '<span class="upkeep-icon" aria-hidden="true">' + meta.icon + '</span>' +
      '<span class="upkeep-label">' + meta.name.toUpperCase() + '</span>' +
      '<span class="upkeep-stepper">' +
        '<button type="button" class="upkeep-step" data-empire-trade-step="' + side + ':' + resource + ':-1"' +
          (blocked || amount <= 0 ? " disabled" : "") + ' aria-label="Less ' + meta.name + '">−</button>' +
        '<b class="upkeep-step-value">' + amount + '</b>' +
        '<button type="button" class="upkeep-step" data-empire-trade-step="' + side + ':' + resource + ':1"' +
          (blocked || amount >= cap ? " disabled" : "") + ' aria-label="More ' + meta.name + '">+</button>' +
      '</span>' +
    '</div>'
  );
}

function empireBarterTableHTML(empire) {
  if (!empire) return "";
  if (!isExchangeEnabled()) {
    return '<div class="trade-empty">Trade is switched off for this run.</div>';
  }
  const draft = getEmpireTabTradeDraft(empire.id);
  const quote = getExchangeQuote(empire, draft.give, draft.want);
  const blocked = !!getTradeBlocker(empire);
  const parts = [];
  parts.push('<div class="trade-subhead"><span>YOU GIVE</span></div>');
  EXCHANGE_GIVE.forEach(function (resource) {
    parts.push(empireTradeRowHTML(empire, "give", resource, draft.give[resource] || 0, blocked));
  });
  parts.push('<div class="trade-subhead"><span>YOU RECEIVE</span></div>');
  EXCHANGE_WANT.forEach(function (resource) {
    parts.push(empireTradeRowHTML(empire, "want", resource, draft.want[resource] || 0, blocked));
  });
  const line = empireTradeQuoteLine(quote);
  const awaitingTerms = !quote.ok && !blocked && /^set what/i.test(quote.reason || "");
  const quoteClass = quote.ok ? " ok" : quote.stockShort ? " stock" : awaitingTerms ? " pending" : "";
  const quoteLabel = quote.ok ? "THEY ACCEPT"
    : awaitingTerms ? "SET TERMS"
      : quote.stockShort ? "STOCK SHORT"
        : "THEY REFUSE";
  parts.push(
    '<div class="trade-quote' + quoteClass + '">' +
      '<b>' + quoteLabel + '</b>' +
      '<span>' + line + '</span>' +
    '</div>'
  );
  parts.push(
    '<div class="trade-actions">' +
      '<button class="primary-btn" type="button" data-empire-trade-submit="' + empire.id + '"' +
        (quote.ok && !blocked ? "" : " disabled") + '>SIGN TRADE</button>' +
    '</div>'
  );
  return parts.join("");
}

/* ---------- ongoing agreements and sector routes ---------- */

function getManagedTradeAgreement() {
  const ui = state && state.ui ? state.ui.empireTrade : null;
  if (!ui || !ui.manageId) return null;
  const trade = getTradeAgreement(ui.manageId);
  if (!trade || trade.status !== "active") {
    ui.manageId = null;
    ui.confirmCancel = null;
    return null;
  }
  return trade;
}

function getTradeSectorList(trade, side, direction, resource) {
  const routes = trade && trade.routes;
  const sideRoutes = routes && routes[side] ? routes[side][direction] : null;
  const list = sideRoutes && Array.isArray(sideRoutes[resource]) ? sideRoutes[resource] : [];
  return list.filter(function (id) { return !!getSector(id); });
}

function getTradeSectorLabelLine(sectorIds) {
  const labels = (sectorIds || []).map(function (id) {
    return getSector(id) ? getSectorLabel(id) : "";
  }).filter(Boolean);
  return labels.length ? labels.join(", ") : "not chosen";
}

function getTradeAgreementStatusMeta(trade) {
  if (!trade) return { tone: "closed", label: "NO AGREEMENT", short: "NO", detail: "No agreement is open." };
  if (trade.status === "ended") {
    return {
      tone: "closed",
      label: "ENDED",
      short: "ENDED",
      detail: trade.endReason || "This agreement has ended."
    };
  }
  if (trade.lastResult === "short") {
    return {
      tone: "short",
      label: "SHIPMENT HELD",
      short: "HELD",
      detail: (trade.lastSummary || "A route could not cover the shipment.") +
        " · " + (trade.shortTurns || 0) + "/" + getTradeGraceTurns() + " missed"
    };
  }
  if (trade.lastSettledTurn == null) {
    return {
      tone: "pending",
      label: "AWAITING FIRST SHIPMENT",
      short: "NEXT TURN",
      detail: "Signed on turn " + trade.sinceTurn + " · settles at the next end turn."
    };
  }
  return {
    tone: "running",
    label: "RUNNING",
    short: "ACTIVE",
    detail: "Last shipment on turn " + trade.lastSettledTurn + " · " +
      (trade.settlements || 0) + (trade.settlements === 1 ? " settlement" : " settlements")
  };
}

function getTradeAgreementRouteLine(trade) {
  if (!trade) return "";
  const parts = [];
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    const icon = EXCHANGE_ICONS[resource];
    if (trade.give && trade.give[resource]) {
      parts.push("YOU " + icon + " " +
        getTradeSectorLabelLine(getTradeSectorList(trade, "player", "from", resource)));
      parts.push("THEM " + icon + " " +
        getTradeSectorLabelLine(getTradeSectorList(trade, "rival", "to", resource)));
    }
    if (trade.want && trade.want[resource]) {
      parts.push("THEM " + icon + " " +
        getTradeSectorLabelLine(getTradeSectorList(trade, "rival", "from", resource)));
      parts.push("YOU " + icon + " " +
        getTradeSectorLabelLine(getTradeSectorList(trade, "player", "to", resource)));
    }
  });
  return parts.length ? parts.join(" · ") : "No sector-locked goods in this agreement";
}

function tradeAgreementCardHTML(trade) {
  const empire = getEmpire(trade.empireId);
  if (!empire) return "";
  normalizeTradeRoutes(trade, empire);
  const status = getTradeAgreementStatusMeta(trade);
  return (
    '<button class="trade-agreement ' + status.tone + '" type="button" data-empire-trade-manage="' +
      escapeEmpireHTML(trade.id) + '" style="--rival-color:' + empire.color + '"' +
      ' aria-label="Manage the trade agreement with ' + escapeEmpireHTML(empire.name) + ': ' +
        escapeEmpireHTML(getTradeAgreementTermsLabel(trade)) + ' per turn, ' + status.short + '">' +
      '<span class="trade-agreement-top">' +
        '<span class="trade-agreement-emoji" aria-hidden="true">' + empire.emoji + '</span>' +
        '<span class="trade-agreement-name">' + escapeEmpireHTML(empire.name) + '</span>' +
        '<span class="trade-agreement-status">' + status.short + '</span>' +
      '</span>' +
      '<span class="trade-agreement-terms">' + getTradeAgreementTermsLabel(trade) + '</span>' +
    '</button>'
  );
}

function ongoingTradesHTML() {
  const active = getActiveTradeAgreements().slice().sort(function (a, b) {
    const ea = getEmpire(a.empireId);
    const eb = getEmpire(b.empireId);
    if (ea && eb && ea.ring !== eb.ring) return ea.ring - eb.ring;
    return String(ea ? ea.name : "").localeCompare(String(eb ? eb.name : ""));
  });
  const rows = active.map(tradeAgreementCardHTML).filter(Boolean).join("");
  return (
    '<div class="trade-section trade-ongoing">' +
      empireSectionHeadHTML("ONGOING TRADES",
        active.length + (active.length === 1 ? " AGREEMENT" : " AGREEMENTS"),
        "Standing trade",
        "Each agreement ships after production every turn until either side cancels it. Open one to set the sectors that send and receive energy and minerals, or to cancel it.") +
      (rows || '<div class="trade-empty">No standing trade. Sign one below; it will run every turn until either side cancels it.</div>') +
    '</div>'
  );
}

function getTradePlayerSectorOptions(resource, mode) {
  return getPlayerTradeSectorIds().map(function (id) {
    return {
      id: id,
      label: getSectorLabel(id),
      stock: Math.max(0, Math.floor(getSectorStock(id, resource)))
    };
  }).sort(function (a, b) {
    if (a.stock !== b.stock) return mode === "from" ? b.stock - a.stock : a.stock - b.stock;
    return a.label.localeCompare(b.label);
  });
}

function tradeRouteSectorChipHTML(trade, side, resource, option, selected, projected) {
  const spec = trade.id + "|" + side + "|" + resource + "|" + option.id;
  const amount = projected == null ? 0 : projected;
  return (
    '<button class="trade-sector-chip' + (selected ? " selected" : "") + '" type="button"' +
      ' data-empire-trade-sector="' + escapeEmpireHTML(spec) + '"' +
      ' aria-pressed="' + (selected ? "true" : "false") + '"' +
      ' aria-label="' + (selected ? "Stop routing " : "Route ") + escapeEmpireHTML(resource) +
        ' through ' + escapeEmpireHTML(option.label) + '">' +
      '<span class="trade-sector-check" aria-hidden="true">' + (selected ? "✓" : "+") + '</span>' +
      '<span class="trade-sector-copy">' +
        '<span class="trade-sector-name">' + escapeEmpireHTML(option.label) + '</span>' +
        '<span class="trade-sector-stock">' + EXCHANGE_ICONS[resource] + " " + option.stock + '</span>' +
      '</span>' +
      (selected ? '<span class="trade-sector-amount">' +
        (amount > 0 ? (side === "give" ? "−" : "+") + amount : "—") + '</span>' : '') +
    '</button>'
  );
}

function tradeRoutePlayerGroupHTML(trade, side, resource, plan) {
  const amount = Math.max(0, Math.floor(Number(trade[side] && trade[side][resource]) || 0));
  if (!amount) return "";
  const direction = side === "give" ? "from" : "to";
  const selected = getTradeSectorList(trade, "player", direction, resource);
  const options = getTradePlayerSectorOptions(resource, direction);
  const allocations = direction === "from" ? (plan.playerFrom[resource] || []) : (plan.playerTo[resource] || []);
  const bySector = {};
  allocations.forEach(function (entry) { bySector[entry.sectorId] = entry.amount; });
  const covered = allocations.reduce(function (sum, entry) { return sum + entry.amount; }, 0);
  const short = direction === "from" ? (plan.playerShort[resource] || 0) : 0;
  const icon = EXCHANGE_ICONS[resource];
  const chips = options.map(function (option) {
    return tradeRouteSectorChipHTML(trade, side, resource, option,
      selected.indexOf(option.id) !== -1, bySector[option.id] || 0);
  }).join("");
  return (
    '<div class="trade-route-group">' +
      '<div class="trade-route-group-head">' +
        '<span class="trade-route-group-kicker">' + (side === "give" ? "YOU SEND" : "YOU RECEIVE") +
          ' <b>' + amount + " " + icon + '</b> / TURN</span>' +
        '<span class="trade-route-coverage' + (short ? " short" : "") + '">' +
          (side === "give" ? "ROUTE " + covered + "/" + amount : "INTO " + covered + "/" + amount) +
        '</span>' +
      '</div>' +
      '<div class="trade-sector-grid">' + chips + '</div>' +
      (short ? '<span class="trade-route-short">' + short + " " + icon +
        ' cannot be covered by this route. Add another sector.</span>' : '') +
    '</div>'
  );
}

function tradeRouteRivalHTML(trade) {
  const empire = getEmpire(trade.empireId);
  if (!empire) return "";
  const rows = [];
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    const icon = EXCHANGE_ICONS[resource];
    if (!trade.want || !trade.want[resource]) return;
    const amount = Math.floor(trade.want[resource]);
    const sectors = getTradeSectorList(trade, "rival", "from", resource);
    rows.push(
      '<div class="trade-route-rival-row">' +
        '<span class="trade-route-rival-label">THEY SEND <b>' + amount + " " + icon + '</b> / TURN</span>' +
        '<span class="trade-route-rival-sectors">FROM ' + escapeEmpireHTML(getTradeSectorLabelLine(sectors)) + '</span>' +
      '</div>'
    );
  });
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    const icon = EXCHANGE_ICONS[resource];
    if (!trade.give || !trade.give[resource]) return;
    const amount = Math.floor(trade.give[resource]);
    const sectors = getTradeSectorList(trade, "rival", "to", resource);
    rows.push(
      '<div class="trade-route-rival-row">' +
        '<span class="trade-route-rival-label">THEY RECEIVE <b>' + amount + " " + icon + '</b> / TURN</span>' +
        '<span class="trade-route-rival-sectors">INTO ' + escapeEmpireHTML(getTradeSectorLabelLine(sectors)) + '</span>' +
      '</div>'
    );
  });
  return rows.length ? rows.join("") :
    '<div class="trade-empty">No sector-locked goods in this agreement.</div>';
}

function tradeRoutePreviewHTML(trade, plan) {
  const bits = [];
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    const icon = EXCHANGE_ICONS[resource];
    const give = Math.max(0, Math.floor(Number(trade.give && trade.give[resource]) || 0));
    const want = Math.max(0, Math.floor(Number(trade.want && trade.want[resource]) || 0));
    if (give > 0) {
      bits.push('<span class="' + (plan.playerShort[resource] ? "bad" : "good") + '">YOU ' + icon + " " +
        (give - (plan.playerShort[resource] || 0)) + "/" + give + '</span>');
    }
    if (want > 0 && (resource === "energy" || resource === "minerals")) {
      bits.push('<span class="' + (plan.rivalShort[resource] ? "bad" : "good") + '">THEM ' + icon + " " +
        (want - (plan.rivalShort[resource] || 0)) + "/" + want + '</span>');
    }
  });
  const blocked = !plan.ok;
  return (
    '<div class="trade-route-preview' + (blocked ? " blocked" : "") + '">' +
      '<b>' + (blocked ? "SHIPMENT WOULD BE HELD" : "NEXT SHIPMENT COVERED") + '</b>' +
      '<span>' + (bits.length ? bits.join(" · ") : "No sector-locked goods to route.") + '</span>' +
      (blocked ? '<span class="trade-route-preview-reason">' + escapeEmpireHTML(getTradeShortfallLabel(plan)) + '</span>' : '') +
    '</div>'
  );
}

function tradeRoutePanelHTML(trade) {
  const empire = getEmpire(trade.empireId);
  if (!empire) return "";
  const status = getTradeAgreementStatusMeta(trade);
  const plan = getTradeRoutePlan(trade, empire);
  const playerGroups = [];
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    const give = tradeRoutePlayerGroupHTML(trade, "give", resource, plan);
    if (give) playerGroups.push(give);
  });
  EXCHANGE_SECTOR_RESOURCES.forEach(function (resource) {
    const want = tradeRoutePlayerGroupHTML(trade, "want", resource, plan);
    if (want) playerGroups.push(want);
  });
  const confirm = state.ui.empireTrade && state.ui.empireTrade.confirmCancel === trade.id;
  return (
    '<div class="trade-route-panel" style="--rival-color:' + empire.color + '">' +
      '<div class="trade-route-bar">' +
        '<button class="dossier-back" type="button" data-empire-trade-route-close="1">← TRADE DESK</button>' +
        '<span class="trade-route-bar-title">AGREEMENT · <b>' + escapeEmpireHTML(trade.id.toUpperCase()) + '</b></span>' +
      '</div>' +
      '<div class="trade-route-hero">' +
        '<span class="trade-route-emoji" aria-hidden="true">' + empire.emoji + '</span>' +
        '<span class="trade-route-hero-copy">' +
          '<span class="trade-route-kicker">STANDING AGREEMENT</span>' +
          '<span class="trade-route-name">' + escapeEmpireHTML(empire.name) + '</span>' +
          '<span class="trade-route-terms">' + getTradeAgreementTermsLabel(trade) + '</span>' +
        '</span>' +
        '<span class="trade-route-status ' + status.tone + '">' + status.short + '</span>' +
      '</div>' +
      '<div class="trade-status ' + status.tone + '"><b>' + status.label + '</b><span>' +
        escapeEmpireHTML(status.detail) + '</span></div>' +
      '<div class="trade-section trade-route-section">' +
        empireSectionHeadHTML("YOUR ROUTES", "", "Your route",
          "Choose one or more sectors to send from or receive into. Multiple sectors split the shipment automatically; " +
          empire.short + " chooses its own side of the route.") +
        (playerGroups.length ? playerGroups.join("") :
          '<div class="trade-empty">No energy or minerals move on your side, so there is no sector route to set.</div>') +
        tradeRoutePreviewHTML(trade, plan) +
      '</div>' +
      '<div class="trade-section trade-route-section">' +
        empireSectionHeadHTML("THEIR ROUTES", "", "Their route",
          "The power picks its own source and destination sectors. A shipment is held if either side cannot cover its leg.") +
        tradeRouteRivalHTML(trade) +
      '</div>' +
      '<div class="trade-route-cancel">' +
        (confirm
          ? '<div class="trade-cancel-box">' +
              '<b>CANCEL THIS AGREEMENT?</b>' +
              '<span>Shipments stop immediately. You can sign a new agreement after the power\'s cooldown.</span>' +
              '<button class="primary-btn danger" type="button" data-empire-trade-cancel-confirm="' +
                escapeEmpireHTML(trade.id) + '">YES, CANCEL TRADE</button>' +
              '<button class="secondary-btn" type="button" data-empire-trade-cancel-abort="1">KEEP THE TRADE</button>' +
            '</div>'
          : '<button class="secondary-btn danger" type="button" data-empire-trade-cancel="' +
              escapeEmpireHTML(trade.id) + '">CANCEL TRADE</button>') +
      '</div>' +
    '</div>'
  );
}

function tradePartnerChipHTML(empire, selected) {
  const status = getEmpireTradeStatus(empire);
  return '<button type="button" class="trade-partner ' + status.tone + (selected ? " selected" : "") + '"' +
    ' data-empire-trade-select="' + empire.id + '" style="--rival-color:' + empire.color + '"' +
    ' aria-pressed="' + (selected ? "true" : "false") + '" aria-label="Trade with ' + empire.name +
      ' · ' + status.short + '">' +
    '<span class="trade-partner-dot" aria-hidden="true"></span>' +
    '<span class="trade-partner-emoji" aria-hidden="true">' + empire.emoji + '</span>' +
    '<span class="trade-partner-name">' + empire.short + '</span>' +
  '</button>';
}

function tradeDeskHTML(empire) {
  const status = getEmpireTradeStatus(empire);
  return (
    '<div class="trade-desk" style="--rival-color:' + empire.color + '">' +
      '<div class="trade-desk-head">' +
        '<span class="trade-desk-emoji" aria-hidden="true">' + empire.emoji + '</span>' +
        '<span class="trade-desk-copy">' +
          '<span class="trade-desk-name">' + escapeEmpireHTML(empire.name) + '</span>' +
        '</span>' +
        '<button type="button" class="trade-desk-dossier" data-empire-dossier="' + empire.id + '">DOSSIER</button>' +
      '</div>' +
      '<div class="trade-status ' + status.tone + '"><b>' + status.label + '</b><span>' + status.detail + '</span></div>' +
      empireSectionHeadHTML("BARTER TABLE", "", "Barter table",
        "Only energy and minerals can be exchanged, in either direction. The power prices what it gives up from its " +
        "archetype appetite and asks a margin that goodwill walks down. A deal needs something on each side and must clear that price. " +
        "Signing also moves the power's opinion of you, with a larger gain when it is the side that profits most.") +
      empireBarterTableHTML(empire) +
    '</div>'
  );
}

function tradeDispatchesHTML(empireId) {
  const log = ((state.military && state.military.log) || []).filter(function (entry) {
    return entry && entry.empireId === empireId && /trade/i.test(String(entry.text || ""));
  }).slice(-4).reverse();
  const rows = log.map(function (entry) {
    return '<div class="trade-dispatch">' +
      '<span class="log-turn">T' + entry.turn + '</span>' +
      '<span class="log-text">' + entry.text + '</span>' +
    '</div>';
  }).join("");
  return '<div class="trade-section"><h3>RECENT DISPATCHES</h3>' +
    (rows || '<div class="trade-note">No deals filed with this power yet.</div>') + '</div>';
}

/* ---------- star charts ---------- */

function getChartPreviewEmpire() {
  const ui = state && state.ui ? state.ui.empireTrade : null;
  if (!ui || !ui.chartPreviewId) return null;
  const empire = getEmpire(ui.chartPreviewId);
  if (!empire) {
    ui.chartPreviewId = null;
    ui.chartSelection = [];
    return null;
  }
  return empire;
}

function getChartPreviewSelection(empire) {
  const ui = state && state.ui ? state.ui.empireTrade : null;
  if (!empire || !ui || ui.chartPreviewId !== empire.id) return [];
  if (!Array.isArray(ui.chartSelection)) ui.chartSelection = [];
  return sanitizeChartSelection(empire, ui.chartSelection);
}

function setChartPreviewSelection(empire, sectorIds) {
  const ui = state && state.ui ? state.ui.empireTrade : null;
  if (!empire || !ui || ui.chartPreviewId !== empire.id) return [];
  ui.chartSelection = sanitizeChartSelection(empire, Array.isArray(sectorIds) ? sectorIds : []);
  return ui.chartSelection;
}

function empireChartShortName(name, max) {
  const text = String(name == null ? "" : name);
  const limit = max || 15;
  return text.length > limit ? text.slice(0, limit - 1) + "…" : text;
}

/* The chart office opens the whole galaxy, not only the product. Sectors for
   sale are gold and selectable; sectors the player already holds in full are
   green and fixed; everything else is dim violet, the gate-jump colour, and
   never pretends to be on the table. */
function empireChartMapHTML(empire, availability, selectedIds) {
  const allSectors = ((state && state.galaxy && state.galaxy.sectors) || []).slice();
  if (!allSectors.length || typeof galaxyNodePosition !== "function") {
    return '<div class="chart-map-empty">No galaxy sectors to show.</div>';
  }
  const stock = availability || getEmpireChartAvailability(empire);
  const selected = selectedIds || getChartPreviewSelection(empire);
  const bundleById = {};
  const availableById = {};
  const ownedById = {};
  const selectedById = {};
  stock.bundle.forEach(function (sector) { bundleById[sector.id] = true; });
  stock.available.forEach(function (sector) { availableById[sector.id] = true; });
  stock.owned.forEach(function (sector) { ownedById[sector.id] = true; });
  selected.forEach(function (id) { selectedById[id] = true; });
  const points = allSectors.map(function (sector) {
    const pos = galaxyNodePosition(sector);
    return { sector: sector, x: pos.x, y: pos.y };
  });
  const minX = points.reduce(function (min, entry) { return Math.min(min, entry.x); }, Infinity);
  const maxX = points.reduce(function (max, entry) { return Math.max(max, entry.x); }, -Infinity);
  const minY = points.reduce(function (min, entry) { return Math.min(min, entry.y); }, Infinity);
  const maxY = points.reduce(function (max, entry) { return Math.max(max, entry.y); }, -Infinity);
  const x = minX - 82;
  const y = minY - 58;
  const width = Math.max(560, maxX - minX + 164);
  const height = Math.max(560, maxY - minY + 138);
  const byId = {};
  points.forEach(function (entry) { byId[entry.sector.id] = entry; });
  const links = [];
  points.forEach(function (entry) {
    (entry.sector.neighbors || []).forEach(function (id) {
      const other = byId[id];
      if (!other || entry.sector.id >= other.sector.id) return;
      const bothSelected = selectedById[entry.sector.id] && selectedById[other.sector.id];
      const bothAvailable = availableById[entry.sector.id] && availableById[other.sector.id];
      const tone = bothSelected ? " selected" : bothAvailable ? " available" : "";
      links.push('<line class="chart-link' + tone + '" x1="' + entry.x.toFixed(1) + '" y1="' + entry.y.toFixed(1) +
        '" x2="' + other.x.toFixed(1) + '" y2="' + other.y.toFixed(1) + '"></line>');
    });
  });
  const orbits = [];
  if (typeof galaxyOrbit === "function" && CONFIG.galaxy && CONFIG.galaxy.layout) {
    const outer = Math.max(1, CONFIG.galaxy.outerRings || 1);
    for (let ring = 1; ring <= outer; ring += 1) {
      const orbit = galaxyOrbit(ring);
      orbits.push('<circle class="chart-orbit" cx="' + CONFIG.galaxy.layout.centerX + '" cy="' +
        CONFIG.galaxy.layout.centerY + '" r="' + orbit.radius.toFixed(1) + '"></circle>');
    }
  }
  const price = getChartsCostPerSector();
  const nodes = points.map(function (entry) {
    const sector = entry.sector;
    const home = sector.id === empire.sectorId;
    const isSelected = !!selectedById[sector.id];
    const isAvailable = !!availableById[sector.id];
    const isOwned = !!ownedById[sector.id] || isSectorFullyCharted(sector.id);
    const stateClass = isSelected ? " selected" : isAvailable ? " available" : isOwned ? " mapped" : " unavailable";
    const named = !!bundleById[sector.id] || isSectorNameKnown(sector);
    const rawName = named ? sector.name : "Unknown sector";
    const label = escapeEmpireHTML(empireChartShortName(rawName, 13).toUpperCase());
    const icon = home ? "★" : isSelected ? "◆" : isAvailable ? "◇" : isOwned ? "◈" : "?";
    const meta = isSelected ? "SELECTED" : isAvailable ? price + " ⛏" : isOwned ? "ON MAP" : "NO CHARTS";
    let aria = (named ? sector.name : "Unknown sector") + ", " +
      (isSelected ? "selected for purchase" : isAvailable ? "available for " + price + " minerals" :
        isOwned ? "already on your map" : "not in its charts");
    if (home) aria = "Its home sector, " + aria;
    const labelWidth = Math.max(58, Math.min(116, label.length * 10.5 + 10));
    const nodeAttrs = isAvailable
      ? ' data-chart-sector="' + sector.id + '" tabindex="0" role="button" aria-pressed="' +
        (isSelected ? "true" : "false") + '" aria-label="' + escapeEmpireHTML(aria) + '"'
      : ' aria-disabled="true" aria-label="' + escapeEmpireHTML(aria) + '"';
    /* An unnamed sector is a dot on the chart, not a row of "UNKNOWN SECT…"
       labels; only sectors the player knows (or the power is selling) get a
       caption. This keeps a 29-sector galaxy readable at phone width. */
    const caption = named
      ? '<rect class="chart-node-label-bg" x="' + (entry.x - labelWidth / 2).toFixed(1) + '" y="' +
          (entry.y + 26).toFixed(1) + '" width="' + labelWidth.toFixed(1) + '" height="26" rx="4"></rect>' +
        '<text class="chart-node-name" x="' + entry.x.toFixed(1) + '" y="' + (entry.y + 36).toFixed(1) + '">' + label + '</text>' +
        '<text class="chart-node-meta" x="' + entry.x.toFixed(1) + '" y="' + (entry.y + 46).toFixed(1) + '">' + meta + '</text>'
      : "";
    return '<g class="chart-node' + stateClass + (home ? " home" : "") + '"' + nodeAttrs + '>' +
      (isAvailable ? '<circle class="chart-node-hit" cx="' + entry.x.toFixed(1) + '" cy="' + entry.y.toFixed(1) + '" r="42"></circle>' : "") +
      '<circle class="chart-node-halo" cx="' + entry.x.toFixed(1) + '" cy="' + entry.y.toFixed(1) + '" r="24"></circle>' +
      '<circle class="chart-node-core" cx="' + entry.x.toFixed(1) + '" cy="' + entry.y.toFixed(1) + '" r="16"></circle>' +
      '<text class="chart-node-icon" x="' + entry.x.toFixed(1) + '" y="' + (entry.y + 0.5).toFixed(1) + '">' + icon + '</text>' +
      caption +
    '</g>';
  });
  return '<svg class="chart-map-svg" viewBox="' + x.toFixed(1) + " " + y.toFixed(1) + " " +
    width.toFixed(1) + " " + height.toFixed(1) + '" role="group" aria-label="' +
    escapeEmpireHTML("Galaxy chart office for " + empire.name + ": " + allSectors.length + " sectors, " +
      stock.available.length + " for sale, " + selected.length + " selected") + '">' +
    (orbits.length ? '<g class="chart-orbits">' + orbits.join("") + '</g>' : "") +
    (links.length ? '<g class="chart-links">' + links.join("") + '</g>' : "") +
    nodes.join("") +
  '</svg>';
}

function chartPreviewHTML(empire) {
  if (!empire) return "";
  const availability = getEmpireChartAvailability(empire);
  const selected = getChartPreviewSelection(empire);
  const selectedSet = {};
  selected.forEach(function (id) { selectedSet[id] = true; });
  const selectedSectors = availability.available.filter(function (sector) {
    return !!selectedSet[sector.id];
  });
  const costPerSector = getChartsCostPerSector();
  const total = getChartsCost(selectedSectors.length);
  const baseBlocker = getChartsBlocker(empire);
  const blocker = selectedSectors.length
    ? getChartPurchaseBlocker(empire, selectedSectors.map(function (sector) { return sector.id; }))
    : baseBlocker || "select at least one sector";
  const hasAvailable = availability.available.length > 0;
  const allSelected = hasAvailable && selectedSectors.length === availability.available.length;
  const noneSelected = selectedSectors.length === 0;
  const heldLabel = hasAvailable ? "CHART OFFICE" : "ALL CHARTS HELD";
  return (
    '<div class="chart-preview" style="--rival-color:' + empire.color + '">' +
      '<div class="trade-route-bar">' +
        '<button class="dossier-back" type="button" data-empire-charts-close="1">← TRADE DESK</button>' +
        '<span class="trade-route-bar-title">STAR CHARTS · <b>' + escapeEmpireHTML(empire.short.toUpperCase()) + '</b></span>' +
      '</div>' +
      '<div class="chart-preview-hero">' +
        '<span class="chart-preview-emoji" aria-hidden="true">' + empire.emoji + '</span>' +
        '<span class="chart-preview-copy">' +
          '<span class="trade-route-kicker">' + heldLabel + '</span>' +
          '<span class="chart-preview-name">' + escapeEmpireHTML(empire.name) + '</span>' +
          '<span class="chart-preview-meta">' + availability.available.length + " FOR SALE · " +
            availability.owned.length + ' ON MAP</span>' +
        '</span>' +
        '<span class="chart-preview-price"><b>' + (hasAvailable ? costPerSector + " ⛏" : "HELD") + '</b><span>' +
          (hasAvailable ? "PER SECTOR" : "ON MAP") + '</span></span>' +
      '</div>' +
      '<div class="chart-map">' +
        '<div class="chart-map-head">' +
          '<span class="chart-map-title">GALAXY CHART OFFICE</span>' +
          '<span class="chart-map-legend">' +
            '<span><i class="chart-key selected"></i>SELECTED</span>' +
            '<span><i class="chart-key available"></i>FOR SALE</span>' +
            '<span><i class="chart-key mapped"></i>ON MAP</span>' +
            '<span><i class="chart-key unavailable"></i>NO CHARTS</span>' +
          '</span>' +
        '</div>' +
        empireChartMapHTML(empire, availability, selected) +
      '</div>' +
      '<div class="chart-select-bar">' +
        '<span class="chart-select-count"><b>' + selectedSectors.length + '</b> SELECTED · <b>' +
          total + ' ⛏</b></span>' +
        '<span class="chart-select-actions">' +
          '<button class="secondary-btn" type="button" data-chart-select-all="1"' +
            (allSelected || !hasAvailable ? " disabled" : "") + '>SELECT ALL</button>' +
          '<button class="secondary-btn" type="button" data-chart-clear="1"' +
            (noneSelected ? " disabled" : "") + '>CLEAR</button>' +
        '</span>' +
      '</div>' +
      '<div class="chart-preview-read">' +
        empireInfoHTML("How chart purchases work",
          "The galaxy map shows every sector. Gold sectors are for sale at " + costPerSector +
          " minerals each: tap one to add it or drop it. Green sectors are already fully on your map and cannot " +
          "be bought again. Violet sectors are not in this power's charts. Only selected sectors are revealed, " +
          "and the charts are permanent.") +
        '<span>' + (hasAvailable
          ? "Tap a gold sector to choose exactly what you buy."
          : "Every sector this power has charted is already on your map.") + '</span>' +
      '</div>' +
      '<div class="chart-preview-foot">' +
        '<div class="chart-price-note"><span>SELECTED TOTAL</span><b>' + total + ' ⛏</b></div>' +
        '<div class="chart-preview-actions">' +
          (hasAvailable
            ? '<button class="primary-btn" type="button" data-empire-charts-buy="1"' +
                (blocker ? " disabled" : "") + '>' +
                (selectedSectors.length
                  ? "BUY " + selectedSectors.length + " · " + total + " ⛏"
                  : "SELECT SECTORS") +
              '</button>'
            : '<button class="secondary-btn" type="button" disabled>ALL CHARTS HELD</button>') +
        '</div>' +
      '</div>' +
      (blocker ? '<div class="chart-blocker">' + escapeEmpireHTML(capitalizeFirstLetter(blocker)) + '.</div>' : "") +
    '</div>'
  );
}

/* ---------- treaties ---------- */

function empireTreatyStatusLabel(blocker) {
  if (!blocker) return "READY";
  if (/at war/i.test(blocker)) return "AT WAR";
  if (/goodwill/i.test(blocker)) return "NEEDS GOODWILL";
  if (/switched off/i.test(blocker)) return "CLOSED";
  if (/offer/i.test(blocker)) return "OFFER PENDING";
  return "UNAVAILABLE";
}

function empireTreatyRowHTML(name, status, tone, actionHTML) {
  return '<div class="trade-treaty">' +
    '<span class="trade-treaty-copy">' +
      '<span class="trade-treaty-name">' + name + '</span>' +
      '<span class="trade-treaty-status ' + (tone || "") + '">' + status + '</span>' +
    '</span>' +
    '<span class="trade-treaty-action">' + actionHTML + '</span>' +
  '</div>';
}

function empireTreatiesHTML(empire, relation) {
  if (!empire) return "";
  const rel = relation || getEmpireRelation(empire, "player") || { stance: "neutral", opinion: 0 };
  const pending = getPendingOfferBetween("player", empire.id);
  const rows = [];
  ["nap", "research"].forEach(function (kind) {
    const label = getPactLabel(kind).toUpperCase();
    const pact = getEmpirePact(empire, kind);
    if (pact) {
      const turns = getPactTurnsLeft(empire, kind);
      rows.push(empireTreatyRowHTML(label, "SIGNED · " + turns + (turns === 1 ? " TURN" : " TURNS"), "good",
        '<button class="secondary-btn danger" type="button" data-pact="' + kind + ':' + empire.id + '">BREAK</button>'));
      return;
    }
    const blocker = getPactBlocker(empire, kind);
    const status = pending ? "OFFER PENDING" : empireTreatyStatusLabel(blocker);
    const disabled = !!blocker || !!pending;
    rows.push(empireTreatyRowHTML(label, status, disabled ? "muted" : "good",
      '<button class="secondary-btn" type="button" data-pact="' + kind + ':' + empire.id + '"' +
        (disabled ? " disabled" : "") + '>PROPOSE</button>'));
  });
  const availability = getEmpireChartAvailability(empire);
  const chartBlocker = getChartsBlocker(empire);
  if (!availability.available.length) {
    rows.push(empireTreatyRowHTML("STAR CHARTS", "ON YOUR MAP", "good",
      '<button class="secondary-btn" type="button" disabled>ON MAP</button>'));
  } else {
    rows.push(empireTreatyRowHTML("STAR CHARTS",
      chartBlocker ? empireTreatyStatusLabel(chartBlocker) : getChartsCostPerSector() + " ⛏ / SECTOR",
      chartBlocker ? "muted" : "gold",
      '<button class="secondary-btn" type="button" data-charts="' + empire.id + '">VIEW MAP</button>'));
  }
  return '<div class="trade-section trade-treaties">' +
    empireSectionHeadHTML("TREATIES", "", "Treaties",
      "Pacts need enough goodwill and are answered on the power's next turn. Star charts are sold sector by sector: " +
      "the map shows which sectors the power has charted, which are already yours and what each one costs.") +
    '<div class="trade-treaty-list">' + rows.join("") + '</div>' +
  '</div>';
}

function empireTradeSummaryHTML() {
  const met = getMetEmpires();
  const active = getActiveTradeAgreements();
  const ready = met.filter(function (empire) { return getEmpireTradeStatus(empire).tone === "ready"; }).length;
  return (
    '<div class="trade-hero-head">' +
      '<span class="kicker">EXCHANGE LEDGER</span>' +
      '<span class="trade-hero-side">' +
        '<span class="trade-hero-count">' + active.length + " ACTIVE</span>" +
        empireInfoHTML("Standing trade",
          "Every agreement ships after production each turn until either side cancels it. The first shipment waits one turn. " +
          "Only energy and minerals can be exchanged, in either direction.") +
      '</span>' +
    '</div>' +
    '<div class="trade-stat-grid three">' +
      '<div class="trade-stat"><b>' + active.length + '</b><span>ACTIVE</span></div>' +
      '<div class="trade-stat"><b>' + met.length + '</b><span>PARTNERS</span></div>' +
      '<div class="trade-stat"><b>' + ready + '</b><span>READY</span></div>' +
    '</div>'
  );
}

function empireTradeBodyHTML() {
  if (!isExchangeEnabled()) {
    return '<div class="trade-empty">Trade is switched off for this run. Enable diplomacy and the exchange in the rulebook to open the desk.</div>';
  }
  const chartEmpire = getChartPreviewEmpire();
  if (chartEmpire) return chartPreviewHTML(chartEmpire);
  const managed = getManagedTradeAgreement();
  if (managed) return tradeRoutePanelHTML(managed);
  const partners = getEmpireTradePartners();
  const ongoing = ongoingTradesHTML();
  if (!partners.length) {
    return ongoing + '<div class="trade-empty">No rival power charted yet. The desk opens when you make contact.</div>';
  }
  const selected = getSelectedTradePartner();
  if (!selected) return ongoing;
  getEmpireTabTradeDraft(selected.id);
  const chips = partners.map(function (empire) {
    return tradePartnerChipHTML(empire, empire.id === selected.id);
  }).join("");
  const relation = getEmpireRelation(selected, "player") || { stance: "neutral", opinion: 0, sinceTurn: 1 };
  return (
    ongoing +
    '<div class="trade-section trade-new-agreement">' +
      empireSectionHeadHTML("NEW AGREEMENT", "SELECT A PARTNER", "New agreement",
        "Pick a power, set what each side sends, and sign. A standing agreement begins shipping on the next end turn.") +
      '<div class="trade-partners" role="list" aria-label="Trade partners">' + chips + '</div>' +
    '</div>' +
    tradeDeskHTML(selected) +
    empireTreatiesHTML(selected, relation) +
    tradeDispatchesHTML(selected.id)
  );
}

function renderEmpireTrade() {
  /* The chart preview is a map screen: give it the whole panel instead of
     stacking it under the exchange ledger. */
  const chartPreview = getChartPreviewEmpire();
  setEmpireNodeHidden(els.empireTradeSummary, !!chartPreview);
  setEmpireNodeHTML(els.empireTradeSummary, chartPreview ? "" : empireTradeSummaryHTML());
  setEmpireNodeHTML(els.empireTradeBody, empireTradeBodyHTML());
}

/* ============================================================
   RIVAL DOSSIER
   ============================================================ */

function empireDossierTag(label, tone) {
  return '<span class="pill ' + (tone || "quiet") + '">' + label + '</span>';
}

function empireDossierStat(label, value, sub, tone) {
  return '<div class="dossier-stat' + (tone ? " " + tone : "") + '">' +
    '<b>' + value + '</b><span>' + label + '</span>' +
    (sub ? '<span>' + sub + '</span>' : "") +
  '</div>';
}

function empireDossierHTML(empire) {
  if (!empire) return "";
  const relation = getEmpireRelation(empire, "player") || { stance: "neutral", opinion: 0, sinceTurn: 1 };
  const meter = getEmpireRelationMeter(empire);
  const mood = meter.mood;
  const threat = getEmpireRelativeThreat(empire);
  const power = getEmpirePower(empire);
  const sieges = getEmpireSieges(empire).filter(function (entry) {
    return entry.info && entry.info.ownerId === "player";
  });
  const pending = getPendingOfferBetween("player", empire.id);
  const lastAnswer = getLastOfferAnswer(empire.id);
  const ceasefire = getPlayerCeasefire(empire);
  const breaking = isBreakingCeasefire(empire.id);
  const answerReason = lastAnswer && lastAnswer.reason
    ? getOfferReasonLine(lastAnswer.reason)
    : "no reason given";
  const allianceNeed = getAllianceOpinionThreshold(empire);
  const opinion = relation.opinion;
  const gap = Math.max(0, allianceNeed - opinion);
  const standingLabel = ceasefire && !hasNonAggressionPact(empire)
    ? "CEASEFIRE"
    : getRelationStanceLabel(relation.stance);
  const detail = state.ui.empireDetail || {};
  const returnTab = detail.returnTab || "rivals";
  const backLabel = returnTab === "trade" ? "← TRADE" : returnTab === "empire" ? "← EMPIRE" : "← RIVALS";
  const grudge = getEmpireGrudge(empire, "player");
  const treaty = getPlayerTreatyLabel(empire);
  const treatyChip = treaty === "ALLIED"
    ? empireDossierTag("🤝 ALLIED", "allied")
    : treaty === "PACTED"
      ? empireDossierTag("🛡 PACTED", "quiet")
      : treaty === "CEASEFIRE"
        ? empireDossierTag("🕊 CEASEFIRE", "quiet")
        : "";
  const grudgeChip = grudge >= 0.34 ? empireDossierTag("🩸 GRUDGE", "alert") : "";
  const siegeChip = sieges.length ? empireDossierTag("🏴 PRESSING", "alert") : "";
  const dormantChip = empire.active === false ? empireDossierTag("DORMANT", "quiet") : "";
  const parts = [];

  parts.push(
    '<div class="dossier-bar">' +
      '<button class="dossier-back" type="button" data-empire-back="1">' + backLabel + '</button>' +
      '<span class="dossier-bar-title">RIVAL DOSSIER · <b>' + empire.short.toUpperCase() + '</b></span>' +
    '</div>'
  );

  parts.push(
    '<div class="dossier-hero" style="--rival-color:' + empire.color + '">' +
      '<span class="dossier-emoji" aria-hidden="true">' + empire.emoji + '</span>' +
      '<span class="dossier-hero-copy">' +
        '<span class="dossier-kicker">RIVAL POWER</span>' +
        '<h2>' + escapeEmpireHTML(empire.name) + '</h2>' +
        '<span class="dossier-sub">' + getEmpireArchetype(empire).name.toUpperCase() + " · " +
          standingLabel + '</span>' +
        '<span class="dossier-hero-tags">' +
          (empire.active === false ? dormantChip : "") + treatyChip + grudgeChip + siegeChip +
        '</span>' +
      '</span>' +
    '</div>'
  );

  parts.push(
    '<div class="dossier-relation ' + mood.id + '">' +
      '<div class="dossier-relation-top">' +
        '<span class="dossier-relation-badge ' + mood.id + '">' + mood.label + '</span>' +
        '<span class="dossier-relation-opinion">OPINION <b>' + (opinion > 0 ? "+" : "") + opinion + '</b></span>' +
      '</div>' +
      '<div class="dossier-relation-track"><i style="width:' + meter.value + '%"></i></div>' +
      '<div class="dossier-relation-legend"><span>HOSTILE</span><span>NEUTRAL</span><span>FRIENDLY</span></div>' +
    '</div>'
  );

  parts.push(
    '<div class="dossier-section">' +
      '<div class="dossier-section-head">' +
        '<h3>POWER &amp; THREAT</h3>' +
        empireInfoHTML("Power and threat",
          "Power is the sum of this power's hulls and online strongholds. Threat compares that total with your own " +
          "power: MINOR, LESSER, MATCHED, MAJOR or SEVERE.") +
      '</div>' +
      '<div class="dossier-stat-grid two">' +
        empireDossierStat("POWER", formatAmount(power), "", "") +
        empireDossierStat("THREAT", threat.label, "", threat.tone === "bad" ? "bad" : "") +
      '</div>' +
    '</div>'
  );

  parts.push(
    '<div class="dossier-section">' +
      '<div class="dossier-section-head">' +
        '<h3>DIPLOMACY <span>' + standingLabel + '</span></h3>' +
        empireInfoHTML("Diplomacy",
          "The bar runs hostile → neutral → friendly. Opinion is the slow number behind it. " +
          "An alliance needs " + allianceNeed + " goodwill; this power has " + (opinion > 0 ? "+" : "") + opinion + ". " +
          "At war, a ceasefire is an offer the power may refuse." +
          (ceasefire ? " A ceasefire is in force; breaking it resumes the war." : "")) +
      '</div>' +
      '<div class="dossier-rows">' +
        breakdownRow("Standing", standingLabel, {
          amountClass: relation.stance === "war" ? "text-bad" : relation.stance === "ally" ? "text-good" : "",
          sub: ceasefire ? "since turn " + ceasefire.sinceTurn : ""
        }) +
        breakdownRow("Opinion", (opinion > 0 ? "+" : "") + opinion, {
          amountClass: opinion >= allianceNeed ? "text-good" : opinion <= 0 ? "text-bad" : ""
        }) +
      '</div>' +
      (pending
        ? '<div class="dossier-pending">' +
            '<b>' + (pending.fromId === "player" ? "YOUR OFFER" : "THEIR OFFER") + " · " +
              getOfferKindLabel(pending.kind).toUpperCase() + '</b>' +
            '<span>Expires turn ' + pending.expiresTurn +
              (getOfferTermsLabel(pending) ? " · " + getOfferTermsLabel(pending) : "") + '</span>' +
          '</div>'
        : lastAnswer
          ? '<div class="dossier-answer ' +
              (lastAnswer.accepted ? "accepted" : lastAnswer.expired ? "expired" : "refused") + '">' +
              '<b>' + getOfferKindLabel(lastAnswer.kind).toUpperCase() + " · " +
                (lastAnswer.accepted ? "ACCEPTED" : lastAnswer.expired ? "EXPIRED" : "REFUSED") +
                " · T" + lastAnswer.turn + '</b>' +
              '<span>' + answerReason + '</span>' +
            '</div>'
          : "") +
      (function () {
        const actions = [];
        if (!isDiplomacyEnabled()) {
          return '<div class="dossier-note">Diplomacy is switched off for this run.</div>';
        }
        if (breaking) {
          return '<div class="diplo-confirm">' +
            '<b>BREAK THE CEASEFIRE?</b>' +
            '<span>War resumes at once and its opinion of you falls.</span>' +
            '<button class="primary-btn danger" type="button" data-diplo-action="confirm-break-ceasefire:' +
              empire.id + '">YES, DECLARE WAR</button>' +
            '<button class="secondary-btn" type="button" data-diplo-action="cancel-break-ceasefire:' +
              empire.id + '">KEEP THE PEACE</button>' +
            '</div>';
        }
        if (pending) {
          if (pending.fromId === "player") {
            actions.push('<button class="secondary-btn" type="button" data-diplo-action="withdraw:' +
              pending.id + '">WITHDRAW OFFER</button>');
          } else {
            actions.push('<button class="primary-btn" type="button" data-diplo-answer="' + pending.id +
              ':accept">ACCEPT</button>');
            actions.push('<button class="secondary-btn" type="button" data-diplo-answer="' + pending.id +
              ':decline">DECLINE</button>');
          }
        } else if (relation.stance === "war") {
          actions.push('<button class="primary-btn" type="button" data-diplo-action="peace:' +
            empire.id + '">OFFER CEASEFIRE</button>');
        } else if (relation.stance === "neutral") {
          actions.push('<button class="primary-btn" type="button" data-diplo-action="alliance:' + empire.id + '"' +
            (gap === 0 ? "" : " disabled") + '>OFFER ALLIANCE</button>');
          if (ceasefire && !hasNonAggressionPact(empire)) {
            actions.push('<button class="secondary-btn danger" type="button" data-diplo-action="break-ceasefire:' +
              empire.id + '">BREAK CEASEFIRE</button>');
          }
        } else if (relation.stance === "ally") {
          actions.push('<button class="secondary-btn danger" type="button" data-diplo-action="break:' +
            empire.id + '">BREAK ALLIANCE</button>');
        }
        return actions.length ? '<div class="dossier-actions">' + actions.join("") + '</div>' : "";
      })() +
    '</div>'
  );

  /* The debug button is deliberately the last element: the technical panel is
     always one tap away at the bottom of the selected power. */
  parts.push('<div class="dossier-debug-foot">' +
    '<button class="empire-debug-btn" type="button" data-empire-debug="' + empire.id + '">' +
      '<span>⌬ DEBUG · OPEN EMPIRE TELEMETRY</span>' +
      '<small>Raw state · intent odds · pact checks</small>' +
    '</button>' +
  '</div>');

  return parts.join("");
}

/* ============================================================
   DEBUG TELEMETRY
   ============================================================ */

function empireDebugRow(label, value, options) {
  const opts = options || {};
  return '<div class="dbg-row">' +
    '<span class="dbg-label"><b>' + label + '</b>' + (opts.sub ? '<span class="dbg-sub">' + opts.sub + '</span>' : "") + '</span>' +
    '<span class="dbg-value' + (opts.tone ? " " + opts.tone : "") + '">' + value + '</span>' +
  '</div>';
}

function empireDebugCard(title, subtitle, body) {
  return '<div class="debug-card">' +
    '<h3>' + title + (subtitle ? '<span>' + subtitle + '</span>' : "") + '</h3>' +
    body +
  '</div>';
}

function empireDebugFlag(label, on) {
  return '<span class="dbg-flag ' + (on ? "on" : "off") + '">' + label + ' ' + (on ? "ON" : "OFF") + '</span>';
}

function empireDebugPactRow(empire, kind, label) {
  const pact = getEmpirePact(empire, kind);
  if (pact) {
    return empireDebugRow(label, "HOLDS · " + getPactTurnsLeft(empire, kind) + " TURNS", {
      tone: "good",
      sub: "Signed turn " + pact.sinceTurn + " · lapses after turn " + pact.untilTurn
    });
  }
  const need = getPactOpinionThreshold(empire, kind);
  const blocker = getPactBlocker(empire, kind);
  const relation = getEmpireRelation(empire, "player") || { opinion: 0 };
  return empireDebugRow(label, "NOT SIGNED", {
    tone: "muted",
    sub: "needs " + need + " opinion (has " + relation.opinion + ") · " +
      (blocker ? capitalizeFirstLetter(blocker) + "." : "would sign today.")
  });
}

function empireIntentBarsHTML(empire) {
  const decision = empire.lastDecision || {};
  const odds = decision.odds && typeof decision.odds === "object" ? decision.odds : {};
  const utilities = decision.utilities && typeof decision.utilities === "object" ? decision.utilities : {};
  const rows = RIVAL_AI_STATE_ORDER.map(function (id) {
    const oddsValue = typeof odds[id] === "number" ? odds[id] : 0;
    const utility = typeof utilities[id] === "number" ? utilities[id] : 0;
    return {
      id: id,
      label: RIVAL_AI_STATES[id] ? RIVAL_AI_STATES[id].label : id,
      percent: Math.round(oddsValue * 100),
      utility: utility
    };
  });
  const anyOdds = rows.some(function (row) { return row.percent > 0; });
  if (!anyOdds) {
    return '<div class="dbg-intents-empty">No posture roll recorded yet. The odds appear after the power’s next AI tick.</div>';
  }
  const sorted = rows.slice().sort(function (a, b) {
    if (b.percent !== a.percent) return b.percent - a.percent;
    return RIVAL_AI_STATE_ORDER.indexOf(a.id) - RIVAL_AI_STATE_ORDER.indexOf(b.id);
  });
  const bars = sorted.map(function (row) {
    return '<div class="dbg-intent" title="utility ' + row.utility.toFixed(2) + '">' +
      '<span class="dbg-intent-label">' + row.label + '</span>' +
      '<span class="dbg-intent-bar"><i style="width:' + clamp(row.percent, 0, 100) + '%"></i></span>' +
      '<span class="dbg-intent-pct">' + row.percent + '%</span>' +
    '</div>';
  }).join("");
  const utilityLine = RIVAL_AI_STATE_ORDER.map(function (id) {
    const def = RIVAL_AI_STATES[id];
    const value = typeof utilities[id] === "number" ? utilities[id] : 0;
    return (def ? def.label.toLowerCase() : id) + " " + value.toFixed(2);
  }).join(" · ");
  return '<div class="dbg-intents">' + bars + '</div>' +
    '<div class="dbg-intents-empty">utilities · ' + utilityLine + '</div>';
}

function empireDebugHTML(empire) {
  if (!empire) return "";
  const relation = getEmpireRelation(empire, "player") || { stance: "neutral", opinion: 0, sinceTurn: 1 };
  const def = getEmpireStateDef(empire);
  const tech = getRivalTechSummary(empire);
  const decision = empire.lastDecision || {};
  const border = getEmpireThreat(empire);
  const pending = getPendingOfferBetween("player", empire.id);
  const allianceNeed = getAllianceOpinionThreshold(empire);
  const gap = Math.max(0, allianceNeed - relation.opinion);
  const campaign = getEmpireCampaign(empire);
  const foreignWars = getEmpireEnemies(empire).filter(function (other) {
    return other.id !== "player" && other.met;
  });
  const sieges = getEmpireSieges(empire).filter(function (entry) {
    return entry.info && entry.info.ownerId === "player";
  });
  const ports = typeof getEmpireSpaceports === "function" ? getEmpireSpaceports(empire) : [];
  const gates = typeof getEmpireGates === "function" ? getEmpireGates(empire) : [];
  const onlinePorts = ports.filter(function (entry) { return !entry.structure.underConstruction; }).length;
  const onlineGates = gates.filter(function (entry) { return !entry.structure.underConstruction; }).length;
  const reserve = typeof getRivalBuildReserve === "function" ? getRivalBuildReserve(empire) : null;
  const income = typeof getEmpireIncome === "function" ? getEmpireIncome(empire) : 0;
  const stats = empire.stats || {};
  const raw = escapeEmpireHTML(JSON.stringify(empire, null, 2));
  const parts = [];

  parts.push(
    '<div class="debug-bar">' +
      '<button class="dossier-back" type="button" data-empire-debug-back="1">← DOSSIER</button>' +
      '<span class="debug-bar-title">TELEMETRY · <b>' + escapeEmpireHTML(empire.id) + '</b></span>' +
    '</div>'
  );

  parts.push(
    '<div class="debug-hero">' +
      '<span class="debug-glyph" aria-hidden="true">⌬</span>' +
      '<span class="debug-hero-copy">' +
        '<h2>' + empire.name + '</h2>' +
        '<span>RAW EMPIRE TELEMETRY · TURN ' + state.turn + ' · ' + getRivalTierLabel(empire) + '</span>' +
      '</span>' +
      '<span class="debug-live">LIVE</span>' +
    '</div>'
  );

  parts.push('<div class="debug-sections">');

  parts.push(empireDebugCard("IDENTITY & FLAGS", "empire record",
    empireDebugRow("Empire id", escapeEmpireHTML(empire.id), { tone: "violet" }) +
    empireDebugRow("Archetype", getEmpireArchetype(empire).name, {
      sub: "aggression " + empire.aggression.toFixed(2) + " · ring " + empire.ring + " · tier " + empire.tier
    }) +
    empireDebugRow("Contact", "turn " + (empire.discoveredTurn || state.turn), {
      sub: "contact turn " + (empire.contactTurn == null ? "—" : empire.contactTurn)
    }) +
    '<div class="dbg-flags">' +
      empireDebugFlag("ACTIVE", empire.active !== false) +
      empireDebugFlag("MET", !!empire.met) +
      empireDebugFlag("CAPITAL", !!empire.capitalSystemId) +
      empireDebugFlag("RAIDING", !!empire.raidStartedTurn) +
    '</div>'
  ));

  parts.push(empireDebugCard("AI STATE", def.label,
    empireDebugRow("State id", empire.stateId || "patrol", { tone: "violet" }) +
    empireDebugRow("State name", def.name, { sub: def.desc }) +
    empireDebugRow("State turns", String(empire.stateTurns == null ? "—" : empire.stateTurns), {
      sub: "since turn " + (empire.stateSinceTurn || 1)
    }) +
    empireDebugRow("Standing orders", decision.activity || "No activity trace", {
      sub: (decision.reason || "No reason recorded") + " · turn " + (decision.turn || empire.stateSinceTurn || 1)
    }) +
    empireDebugRow("Current action", getEmpireActionLabel(empire), {
      sub: "last action turn " + (empire.lastActionTurn || 1)
    })
  ));

  parts.push(empireDebugCard("INTENT ODDS", "softmax of the last roll",
    empireIntentBarsHTML(empire) +
    empireDebugRow("Border watch", border && border.power > 0 ? Math.round(border.power) + " POWER" : "CLEAR", {
      tone: border && border.ratio >= 0.7 ? "bad" : "muted",
      sub: border && border.power > 0
        ? "distance " + border.distance + " · counterweight " + Math.round(border.ratio * 100) + "%"
        : "no hostile firepower inside the watch range"
    }) +
    empireDebugRow("Grudge", getEmpireGrudgeLabel(empire) || "NONE", {
      tone: getEmpireGrudge(empire, "player") > 0 ? "bad" : "muted",
      sub: "raw player grudge " + (typeof getEmpireGrudgeRaw === "function"
        ? Math.max(0, Math.round(getEmpireGrudgeRaw(empire, "player"))) : 0) + " hulls"
    })
  ));

  parts.push(empireDebugCard("HULL TECH & INDUSTRY", "banked research",
    empireDebugRow("Hull tech", tech.label, {
      tone: "violet",
      sub: "Mk " + tech.level + " of " + RIVAL_TECH_MAX_LEVEL + " · " +
        (tech.next == null ? "fully modernised" : tech.points + " / " + tech.next + " points")
    }) +
    empireDebugRow("Research income", formatAmount(tech.income) + " / turn", {
      sub: tech.next == null ? "no further tiers"
        : (tech.turns == null ? "no ETA" : "next tier in " + tech.turns + (tech.turns === 1 ? " turn" : " turns"))
    }) +
    empireDebugRow("Destroyers", tech.destroyers ? "UNLOCKED" : "LOCKED (" + tech.destroyerLevel + ")", {
      tone: tech.destroyers ? "good" : "muted",
      sub: "yards " + onlinePorts + "/" + ports.length + " · gates " + onlineGates + "/" + gates.length
    }) +
    empireDebugRow("Fleet cap", getEmpireShipCount(empire) + " / " + empire.fleetCap + " hulls", {
      sub: "power " + formatAmount(getEmpirePower(empire)) + " · composition " +
        (getFleetCompositionText(getEmpireShips(empire)) || "none")
    }) +
    empireDebugRow("Reserve", formatAmount(empire.minerals) + " ⛏ · " + formatAmount(empire.energy || 0) + " ⚡", {
      tone: "gold",
      sub: "ore income " + income + " / turn" + (reserve == null ? "" : " · build reserve " + reserve) +
        " · energy trades only"
    })
  ));

  parts.push(empireDebugCard("DIPLOMACY & PACT CONDITIONS", getRelationStanceLabel(relation.stance),
    empireDebugRow("Opinion", (relation.opinion > 0 ? "+" : "") + relation.opinion, {
      tone: relation.opinion > 0 ? "good" : relation.opinion < 0 ? "bad" : "",
      sub: "at " + relation.stance + " since turn " + relation.sinceTurn + " · " + getOpinionTrendLabel(empire)
    }) +
    empireDebugRow("Alliance needs", allianceNeed + " GOODWILL", {
      tone: gap === 0 ? "good" : "muted",
      sub: relation.stance === "ally"
        ? "already allied · standing since turn " + relation.sinceTurn
        : gap === 0
          ? "would sign today"
          : "short by " + gap + " · archetype bias ×" +
            (getEmpireArchetype(empire).allyBias || 1).toFixed(2)
    }) +
    empireDebugPactRow(empire, "nap", "Non-aggression pact") +
    empireDebugPactRow(empire, "research", "Research agreement") +
    empireDebugRow("Star charts",
      typeof hasEmpireCharts === "function" && hasEmpireCharts(empire)
        ? getChartsPurchasedSectorIds(empire).length + " ON MAP"
        : "NOT BOUGHT", {
      tone: typeof hasEmpireCharts === "function" && hasEmpireCharts(empire) ? "good" : "muted",
      sub: "cost " + getChartsCostPerSector() + " ⛏ / sector · " +
        getEmpireChartAvailability(empire).available.length + " for sale · " +
        (getChartsBlocker(empire) || "would sell today")
    }) +
    (pending
      ? empireDebugRow("Pending offer", getOfferKindLabel(pending.kind).toUpperCase(), {
        tone: "gold",
        sub: (pending.fromId === "player" ? "outgoing" : "incoming") + " · expires turn " + pending.expiresTurn +
          (getOfferTermsLabel(pending) ? " · " + getOfferTermsLabel(pending) : "")
      })
      : empireDebugRow("Pending offer", "NONE", { tone: "muted" }))
  ));

  const activeTrades = getActiveTradeAgreements(empire.id);
  const tradeRows = activeTrades.length
    ? activeTrades.map(function (trade) {
        const status = getTradeAgreementStatusMeta(trade);
        return empireDebugRow("Agreement " + trade.id, getTradeAgreementTermsLabel(trade), {
          tone: trade.lastResult === "short" ? "bad" : "good",
          sub: status.detail + " · " + getTradeAgreementRouteLine(trade)
        });
      }).join("")
    : empireDebugRow("Agreements", "NONE", {
        tone: "muted",
        sub: "no standing trade with this power"
      });
  parts.push(empireDebugCard("TRADE & SECTOR ROUTES", activeTrades.length + " ACTIVE", tradeRows));

  parts.push(empireDebugCard("WARS, CAMPAIGNS & PRESSURE", "state of the border",
    empireDebugRow("War weariness", Math.round(getEmpireWarWeariness(empire) * 100) + "%", {
      tone: getEmpireWarWeariness(empire) >= 0.5 ? "good" : "muted"
    }) +
    empireDebugRow("Campaign", campaign
      ? "PRESSING " + (campaign.enemyId === "player" ? "YOU" : (getEmpire(campaign.enemyId) || {}).short || campaign.enemyId)
      : "NONE", {
      tone: campaign ? "bad" : "muted",
      sub: campaign
        ? "since turn " + campaign.sinceTurn + " · taken " + campaign.taken + " · lost " + campaign.lost
        : "no offensive campaign"
    }) +
    empireDebugRow("Foreign wars", foreignWars.length ? foreignWars.map(function (other) {
      return other.short || other.name;
    }).join(", ") : "NONE", {
      tone: foreignWars.length ? "bad" : "muted"
    }) +
    empireDebugRow("Your sieges", sieges.length ? sieges.map(function (entry) {
      return entry.system.name;
    }).join(", ") : "NONE", {
      tone: sieges.length ? "bad" : "muted",
      sub: sieges.length ? "worlds under this power’s guns" : "no player colony pressed"
    })
  ));

  parts.push(empireDebugCard("TERRITORY & RECORD", "abstract AI economy",
    empireDebugRow("Colonies", getEmpireColonyCount(empire) + " / " + empire.colonyCap, {
      sub: "home " + getSectorLabel(getSector(empire.sectorId)) + " · capital " + empire.capitalKey
    }) +
    empireDebugRow("Strongholds", getEmpireStrongholds(empire).length + " total", {
      sub: "online " + getEmpireStrongholds(empire).filter(function (entry) {
        return !entry.structure.underConstruction;
      }).length
    }) +
    empireDebugRow("Yards / gates", onlinePorts + " / " + onlineGates + " online", {
      sub: "built " + ports.length + " yards · " + gates.length + " gates"
    }) +
    empireDebugRow("Battles", String(stats.battles || 0), {
      sub: "kills " + (stats.kills || 0) + " · losses " + (stats.losses || 0) +
        " · raids " + (stats.raids || 0) + " · trades " + (stats.trades || 0)
    }) +
    empireDebugRow("Raid budget", empire.raidCooldownUntil == null ? "READY" : "COOLDOWN → T" + empire.raidCooldownUntil, {
      tone: empire.raidCooldownUntil == null ? "good" : "gold",
      sub: "began " + (empire.raidBeganTurn == null ? "—" : empire.raidBeganTurn) +
        " · ended " + (empire.raidEndedTurn == null ? "—" : empire.raidEndedTurn)
    }) +
    '<div class="dbg-flags">' +
      empireDebugFlag("ACTIVE", empire.active !== false) +
      empireDebugFlag("MET", !!empire.met) +
      empireDebugFlag("CAMPAIGN", !!empire.campaign) +
      empireDebugFlag("PACT NAP", hasNonAggressionPact(empire)) +
      empireDebugFlag("PACT RESEARCH", !!getEmpirePact(empire, "research")) +
      empireDebugFlag("CHARTS", typeof hasEmpireCharts === "function" && hasEmpireCharts(empire)) +
    '</div>' +
    '<details class="dbg-raw-wrap"><summary>RAW EMPIRE RECORD</summary><pre class="dbg-raw">' + raw + '</pre></details>'
  ));

  parts.push('</div>');
  parts.push('<p class="debug-note">This panel is a read-only lens on the empire record. The same numbers ' +
    'drive every AI roll: utilities are scored 0..1, the softmax turns them into odds, a zero is a veto. ' +
    'Pacts are dated promises and their gates are shown here before any button is offered.</p>');

  return parts.join("");
}

/* ============================================================
   NAVIGATION AND ACTIONS
   ============================================================ */

function renderEmpireTabs() {
  const counts = getRivalRegistryCounts();
  const partners = getMetEmpires();
  const ready = partners.filter(function (empire) {
    return getEmpireTradeStatus(empire).tone === "ready";
  }).length;
  const activeTrades = getActiveTradeAgreements().length;
  const colonies = (state.systems || []).filter(function (system) { return system && system.colonized; }).length;
  const offers = getPlayerOffers().length;
  setEmpireNodeText(els.empireTabMetaHome,
    colonies + (colonies === 1 ? " COLONY" : " COLONIES"));
  setEmpireNodeText(els.empireTabMetaRivals,
    counts.total + " / " + (state.empires || []).length + " MET");
  setEmpireNodeText(els.empireTabMetaTrade,
    activeTrades ? activeTrades + " ACTIVE" :
      ready ? ready + " READY" : (partners.length ? "NO READY DEAL" : "NO CONTACTS"));
  if (els.empireTabAlert) {
    if (offers > 0) {
      els.empireTabAlert.textContent = String(offers);
      setEmpireNodeHidden(els.empireTabAlert, false);
    } else {
      setEmpireNodeHidden(els.empireTabAlert, true);
    }
  }
  if (els.empireTabs && typeof els.empireTabs.querySelectorAll === "function") {
    const active = EMPIRE_TAB_ORDER.indexOf(state.ui.empireTab) === -1 ? "empire" : state.ui.empireTab;
    els.empireTabs.querySelectorAll("[data-empire-tab]").forEach(function (button) {
      const on = button.getAttribute("data-empire-tab") === active;
      button.classList.toggle("active", on);
      button.setAttribute("aria-selected", on ? "true" : "false");
    });
  }
}

function renderEmpireDossier(empireId) {
  if (!els.empireDossier) return;
  const empire = getEmpire(empireId);
  els.empireDossier.innerHTML = empire ? empireDossierHTML(empire) : "";
}

function renderEmpireDebug(empireId) {
  if (!els.empireDebug) return;
  const empire = getEmpire(empireId);
  els.empireDebug.innerHTML = empire ? empireDebugHTML(empire) : "";
}

function renderEmpireView() {
  if (!state || !state.ui) return;
  if (EMPIRE_TAB_ORDER.indexOf(state.ui.empireTab) === -1) state.ui.empireTab = "empire";
  if (EMPIRE_FILTER_ORDER.indexOf(state.ui.empireFilter) === -1) state.ui.empireFilter = "all";
  const detail = state.ui.empireDetail && getEmpire(state.ui.empireDetail.id)
    ? state.ui.empireDetail
    : null;
  if (!detail) state.ui.empireDetail = null;

  if (els.empireView && els.empireView.classList) {
    els.empireView.classList.toggle("empire-detail-open", !!detail);
  }

  renderEmpireTabs();
  renderEmpireHome();
  renderEmpireRivals();
  renderEmpireTrade();

  const tab = state.ui.empireTab;
  setEmpireNodeHidden(els.empirePanelHome, !!detail || tab !== "empire");
  setEmpireNodeHidden(els.empirePanelRivals, !!detail || tab !== "rivals");
  setEmpireNodeHidden(els.empirePanelTrade, !!detail || tab !== "trade");
  setEmpireNodeHidden(els.empireDossier, !detail || detail.page === "debug");
  setEmpireNodeHidden(els.empireDebug, !detail || detail.page !== "debug");
  if (detail && detail.page === "debug") {
    if (els.empireDossier) els.empireDossier.innerHTML = "";
    renderEmpireDebug(detail.id);
  } else if (detail) {
    if (els.empireDebug) els.empireDebug.innerHTML = "";
    renderEmpireDossier(detail.id);
  } else {
    if (els.empireDossier) els.empireDossier.innerHTML = "";
    if (els.empireDebug) els.empireDebug.innerHTML = "";
  }
}

function changeEmpireTab(tab) {
  if (EMPIRE_TAB_ORDER.indexOf(tab) === -1) return;
  const fromDetail = !!state.ui.empireDetail;
  /* Opening the trade desk should not strand the player on the hostile power
     whose dossier they were just reading: if the stored partner cannot trade
     today, the first ready partner takes the chair. An explicit chip click
     inside the trade tab is never overridden. */
  if (tab === "trade" && (state.ui.empireTab !== "trade" || fromDetail)) {
    const current = state.ui.empireTrade ? getEmpire(state.ui.empireTrade.empireId) : null;
    const currentReady = current && getEmpireTradeStatus(current).tone === "ready";
    if (!currentReady) {
      const ready = getEmpireTradePartners().find(function (empire) {
        return getEmpireTradeStatus(empire).tone === "ready";
      });
      if (ready) getEmpireTabTradeDraft(ready.id);
    }
  }
  state.ui.empireTab = tab;
  state.ui.empireDetail = null;
  state.ui.diploConfirm = null;
  if (state.ui.empireTrade) {
    state.ui.empireTrade.manageId = null;
    state.ui.empireTrade.confirmCancel = null;
    state.ui.empireTrade.chartPreviewId = null;
    state.ui.empireTrade.chartSelection = [];
  }
  renderEmpireView();
  scrollEmpireTop();
}

function setEmpireRivalFilter(filter) {
  if (EMPIRE_FILTER_ORDER.indexOf(filter) === -1) return;
  state.ui.empireFilter = filter;
  renderEmpireView();
}

function openEmpireDossier(empireId, options) {
  const empire = getEmpire(empireId);
  if (!empire) return false;
  const opts = options || {};
  state.ui.diploConfirm = null;
  state.ui.empireDetail = {
    id: empire.id,
    page: opts.page === "debug" ? "debug" : "actions",
    returnTab: opts.returnTab || state.ui.empireTab || "rivals"
  };
  renderEmpireView();
  scrollEmpireTop();
  return true;
}

function closeEmpireDossier() {
  const detail = state.ui.empireDetail;
  state.ui.empireDetail = null;
  state.ui.diploConfirm = null;
  if (detail && EMPIRE_TAB_ORDER.indexOf(detail.returnTab) !== -1) {
    state.ui.empireTab = detail.returnTab;
  }
  renderEmpireView();
  scrollEmpireTop();
}

function openEmpireTelemetry() {
  if (!state.ui.empireDetail) return;
  state.ui.empireDetail.page = "debug";
  renderEmpireView();
  scrollEmpireTop();
}

function closeEmpireTelemetry() {
  if (!state.ui.empireDetail) return;
  state.ui.empireDetail.page = "actions";
  renderEmpireView();
  scrollEmpireTop();
}

function openEmpireTradeDesk(empireId) {
  const empire = getEmpire(empireId);
  if (!empire) return;
  state.ui.empireTab = "trade";
  state.ui.empireDetail = null;
  getEmpireTabTradeDraft(empire.id);
  state.ui.empireTrade.manageId = null;
  state.ui.empireTrade.confirmCancel = null;
  state.ui.empireTrade.chartPreviewId = null;
  state.ui.empireTrade.chartSelection = [];
  renderEmpireView();
  scrollEmpireTop();
}

function selectEmpireTradePartner(empireId) {
  if (!getEmpire(empireId)) return;
  getEmpireTabTradeDraft(empireId);
  state.ui.empireTrade.manageId = null;
  state.ui.empireTrade.confirmCancel = null;
  state.ui.empireTrade.chartPreviewId = null;
  state.ui.empireTrade.chartSelection = [];
  repaintEmpireTab();
}

/* The map office is a preview first, a purchase second. The player sees the
   whole galaxy, the exact sectors the power is selling and the price before
   anything is spent. Nothing is selected until the player taps a sector, so a
   cheap single-sector purchase never starts with an unaffordable bundle. */
function openEmpireChartPreview(empireId) {
  const empire = getEmpire(empireId);
  if (!empire || !empire.met) return false;
  if (state.ui.sheet && typeof closeSheet === "function") closeSheet();
  state.ui.activeTab = "empire";
  state.ui.empireTab = "trade";
  state.ui.empireDetail = null;
  getEmpireTabTradeDraft(empire.id);
  state.ui.empireTrade.manageId = null;
  state.ui.empireTrade.confirmCancel = null;
  state.ui.empireTrade.chartPreviewId = empire.id;
  state.ui.empireTrade.chartSelection = [];
  if (typeof renderAll === "function") renderAll();
  else renderEmpireView();
  scrollEmpireTop();
  return true;
}

function closeEmpireChartPreview() {
  if (!state.ui.empireTrade) return false;
  state.ui.empireTrade.chartPreviewId = null;
  state.ui.empireTrade.chartSelection = [];
  repaintEmpireTab({ resetScroll: true });
  return true;
}

function toggleEmpireChartSector(sectorId) {
  const ui = state.ui.empireTrade;
  if (!ui || !ui.chartPreviewId) return false;
  const empire = getEmpire(ui.chartPreviewId);
  if (!empire) return false;
  const selected = getChartPreviewSelection(empire);
  const index = selected.indexOf(sectorId);
  if (index === -1) selected.push(sectorId);
  else selected.splice(index, 1);
  setChartPreviewSelection(empire, selected);
  repaintEmpireTab();
  return true;
}

function selectAllEmpireChartSectors() {
  const ui = state.ui.empireTrade;
  if (!ui || !ui.chartPreviewId) return false;
  const empire = getEmpire(ui.chartPreviewId);
  if (!empire) return false;
  setChartPreviewSelection(empire, getEmpireChartAvailability(empire).available.map(function (sector) {
    return sector.id;
  }));
  repaintEmpireTab();
  return true;
}

function clearEmpireChartSectors() {
  const ui = state.ui.empireTrade;
  if (!ui || !ui.chartPreviewId) return false;
  const empire = getEmpire(ui.chartPreviewId);
  if (!empire) return false;
  setChartPreviewSelection(empire, []);
  repaintEmpireTab();
  return true;
}

function confirmEmpireChartPurchase() {
  const ui = state.ui.empireTrade;
  if (!ui || !ui.chartPreviewId) return false;
  const empire = getEmpire(ui.chartPreviewId);
  if (!empire) return false;
  const selected = getChartPreviewSelection(empire);
  const bought = playerBuyCharts(empire.id, selected);
  if (bought) {
    /* Keep the map open: a chart treaty can be signed again for another
       sector. Only the sectors just bought disappear from the sale. */
    ui.chartSelection = [];
    repaintEmpireTab({ full: true });
  } else {
    repaintEmpireTab({ full: true });
  }
  return bought;
}

function openEmpireTradeRoute(tradeId) {
  const trade = getTradeAgreement(tradeId);
  if (!trade || trade.status !== "active") return false;
  const empire = getEmpire(trade.empireId);
  if (!empire) return false;
  state.ui.empireTab = "trade";
  state.ui.empireDetail = null;
  getEmpireTabTradeDraft(empire.id);
  state.ui.empireTrade.manageId = trade.id;
  state.ui.empireTrade.confirmCancel = null;
  state.ui.empireTrade.chartPreviewId = null;
  state.ui.empireTrade.chartSelection = [];
  renderEmpireView();
  scrollEmpireTop();
  return true;
}

function closeEmpireTradeRoute() {
  if (!state.ui.empireTrade) return;
  state.ui.empireTrade.manageId = null;
  state.ui.empireTrade.confirmCancel = null;
  repaintEmpireTab({ resetScroll: true });
}

function toggleEmpireTradeRouteSector(spec) {
  const bits = String(spec || "").split("|");
  if (bits.length !== 4) return false;
  const trade = getTradeAgreement(bits[0]);
  const side = bits[1];
  const resource = bits[2];
  const sectorId = bits[3];
  if (!trade || trade.status !== "active") return false;
  if (side !== "give" && side !== "want") return false;
  if (EXCHANGE_SECTOR_RESOURCES.indexOf(resource) === -1) return false;
  if (!trade[side] || !trade[side][resource]) return false;
  if (getPlayerTradeSectorIds().indexOf(sectorId) === -1) return false;
  const direction = side === "give" ? "from" : "to";
  const list = getTradeSectorList(trade, "player", direction, resource).slice();
  const index = list.indexOf(sectorId);
  if (index === -1) {
    list.push(sectorId);
  } else {
    if (list.length <= 1) {
      if (typeof toast === "function") toast("Keep at least one sector on the route.");
      return false;
    }
    list.splice(index, 1);
  }
  if (!setTradeAgreementRoute(trade.id, side, resource, list)) {
    if (typeof toast === "function") toast("Keep at least one sector on the route.");
    return false;
  }
  repaintEmpireTab();
  return true;
}

function requestEmpireTradeCancel(tradeId) {
  const trade = getTradeAgreement(tradeId);
  if (!trade || trade.status !== "active" || !state.ui.empireTrade) return false;
  state.ui.empireTrade.confirmCancel = trade.id;
  repaintEmpireTab();
  return true;
}

function abortEmpireTradeCancel() {
  if (!state.ui.empireTrade) return;
  state.ui.empireTrade.confirmCancel = null;
  repaintEmpireTab();
}

function confirmEmpireTradeCancel(tradeId) {
  const trade = getTradeAgreement(tradeId);
  if (!trade || trade.status !== "active") return false;
  const canceled = playerCancelTradeAgreement(trade.id);
  if (canceled) {
    if (state.ui.empireTrade) {
      state.ui.empireTrade.manageId = null;
      state.ui.empireTrade.confirmCancel = null;
    }
    repaintEmpireTab({ full: true });
    scrollEmpireTop();
  }
  return canceled;
}

function submitEmpireTrade(empireId) {
  if (state.phase !== "actions") {
    if (typeof toast === "function") toast("Trade happens between actions.");
    return false;
  }
  const empire = getEmpire(empireId);
  if (!empire) return false;
  const draft = getEmpireTabTradeDraft(empire.id);
  const result = executeTrade(empire, draft.give, draft.want);
  if (!result.ok) {
    if (typeof toast === "function") toast(result.reason || "It refuses the deal.");
  } else {
    resetEmpireTabTradeDraft(empire.id);
    if (result.trade && state.ui.empireTrade) {
      /* The agreement is signed, not paid. Put the route editor in front of the
         player immediately; the first shipment waits for the next end turn. */
      state.ui.empireTrade.manageId = result.trade.id;
      state.ui.empireTrade.confirmCancel = null;
    }
  }
  repaintEmpireTab({ full: true });
  scrollEmpireTop();
  return !!result.ok;
}
