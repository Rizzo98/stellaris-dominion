/* ============================================================
   DOM CACHE — nodes resolved once at boot
   Shared render helpers used by every view builder.
   ============================================================ */

function $(selector) {
  return document.querySelector(selector);
}

function byId(id) {
  return document.getElementById(id);
}

const els = {
  topbar: byId("topbar"),
  main: byId("main"),
  turnLabel: byId("turn-label"),
  eventChip: byId("event-chip"),
  eventChipText: byId("event-chip-text"),
  valEnergy: byId("val-energy"),
  valMinerals: byId("val-minerals"),
  valResearch: byId("val-research"),
  valInfluence: byId("val-influence"),
  deltaEnergy: byId("delta-energy"),
  deltaMinerals: byId("delta-minerals"),
  deltaResearch: byId("delta-research"),
  deltaInfluence: byId("delta-influence"),
  stabilityBtn: byId("stability-btn"),
  stabilityValue: byId("stability-value"),
  stabilityFill: byId("stability-fill"),
  stabilityMode: byId("stability-mode"),
  ledgerSector: byId("ledger-sector"),
  ledgerGlobal: byId("ledger-global"),
  threatChip: byId("threat-chip"),
  threatText: byId("threat-text"),
  coloniesCount: byId("colonies-count"),
  coloniesLabel: byId("colonies-label"),
  galaxyPanel: byId("galaxy-panel"),
  gateMapBanner: byId("gate-map-banner"),
  gateMapKicker: byId("gate-map-kicker"),
  gateMapText: byId("gate-map-text"),
  gateMapSub: byId("gate-map-sub"),
  gateMapOps: byId("gate-map-ops"),
  gateMapCancel: byId("gate-map-cancel"),
  galaxyJumpLegend: byId("galaxy-jump-legend"),
  galaxyColonyLegend: byId("galaxy-colony-legend"),
  galaxyStage: byId("galaxy-stage"),
  galaxySpace: byId("galaxy-space"),
  galaxyGraph: byId("galaxy-graph"),
  galaxySectorCount: byId("galaxy-sector-count"),
  galaxySeed: byId("galaxy-seed"),
  galaxyLedger: byId("galaxy-ledger"),
  galaxyViewBtn: byId("galaxy-view-btn"),
  galaxyLayerMenu: byId("galaxy-layer-menu"),
  galaxyLayerTrade: byId("galaxy-layer-trade"),
  galaxyLayerTradeSub: byId("galaxy-layer-trade-sub"),
  galaxyLayerScope: byId("galaxy-layer-scope"),
  galaxyTradePanel: byId("galaxy-trade-panel"),
  galaxyTradeLegend: byId("galaxy-trade-legend"),
  sectorPanel: byId("sector-panel"),
  sectorBack: byId("sector-back"),
  sectorViewBtn: byId("sector-view-btn"),
  sectorLayerMenu: byId("sector-layer-menu"),
  mapLayerCharted: byId("map-layer-charted"),
  mapLayerChartedSub: byId("map-layer-charted-sub"),
  mapLayerLanding: byId("map-layer-landing"),
  mapLayerLandingSub: byId("map-layer-landing-sub"),
  mapLayerPatrol: byId("map-layer-patrol"),
  mapLayerPatrolSub: byId("map-layer-patrol-sub"),
  mapLayerScope: byId("map-layer-scope"),
  sectorBreadcrumb: byId("sector-breadcrumb"),
  sectorTitle: byId("sector-title"),
  sectorKicker: byId("sector-kicker"),
  sectorBadge: byId("sector-badge"),
  sectorIntel: byId("sector-intel"),
  sectorCharted: byId("sector-charted"),
  sectorMap: byId("sector-map"),
  sectorStatCharted: byId("sector-stat-charted"),
  sectorStatColonies: byId("sector-stat-colonies"),
  sectorStatSites: byId("sector-stat-sites"),
  sectorStatFleets: byId("sector-stat-fleets"),
  sectorStatPower: byId("sector-stat-power"),
  sectorStatThreat: byId("sector-stat-threat"),
  sectorStatEnergy: byId("sector-stat-energy"),
  sectorStatEnergyNet: byId("sector-stat-energy-net"),
  sectorStatMinerals: byId("sector-stat-minerals"),
  sectorStatMineralsNet: byId("sector-stat-minerals-net"),
  moveBanner: byId("move-banner"),
  moveBannerText: byId("move-banner-text"),
  moveBannerSub: byId("move-banner-sub"),
  moveUndo: byId("move-undo"),
  moveCancel: byId("move-cancel"),
  researchBanner: byId("research-banner"),
  techList: byId("tech-list"),
  empireView: byId("view-empire"),
  empireTabs: byId("empire-tabs"),
  empireTabMetaHome: byId("empire-tab-meta-home"),
  empireTabMetaRivals: byId("empire-tab-meta-rivals"),
  empireTabMetaTrade: byId("empire-tab-meta-trade"),
  empireTabAlert: byId("empire-tab-alert"),
  empirePanelHome: byId("empire-panel-home"),
  empirePanelRivals: byId("empire-panel-rivals"),
  empirePanelTrade: byId("empire-panel-trade"),
  empireHero: byId("empire-hero"),
  empireTotals: byId("empire-totals"),
  empireStats: byId("empire-stat-grid"),
  empireMeta: byId("empire-meta"),
  empireMilitary: byId("empire-military"),
  empireMilitaryCount: byId("empire-military-count"),
  empireEnvoySection: byId("empire-envoy-section"),
  empireEnvoyLabel: byId("empire-envoy-label"),
  empireEnvoyCount: byId("empire-envoy-count"),
  empireEnvoyInbox: byId("empire-envoy-inbox"),
  empireRivalsSummary: byId("empire-rivals-summary"),
  empireRivalFilters: byId("empire-rival-filters"),
  empireRivalList: byId("empire-rival-list"),
  empireSectorLedger: byId("empire-sector-ledger"),
  empireMilitaryLog: byId("empire-military-log"),
  empireList: byId("empire-list"),
  empireColonyBadge: byId("empire-colony-badge"),
  empireColonyCount: byId("empire-colony-count"),
  empireTradeSummary: byId("empire-trade-summary"),
  empireTradeBody: byId("empire-trade-body"),
  empireDossier: byId("empire-dossier"),
  empireDebug: byId("empire-debug"),
  endTurn: byId("end-turn"),
  endTurnLabel: byId("end-turn-label"),
  planetScreen: byId("planet-screen"),
  planetKicker: byId("planet-kicker"),
  planetHeaderName: byId("planet-header-name"),
  planetDetails: byId("planet-details"),
  planetScroll: byId("planet-scroll"),
  planetContent: byId("planet-content"),
  fleetActionDock: byId("fleet-action-dock"),
  sectorTabs: byId("sector-tabs"),
  fleetTabCount: byId("fleet-tab-count"),
  sheetLayer: byId("sheet-layer"),
  sheet: byId("sheet"),
  sheetKicker: byId("sheet-kicker"),
  sheetTitle: byId("sheet-title"),
  sheetBody: byId("sheet-body"),
  sheetClose: byId("sheet-close"),
  sheetBackdrop: byId("sheet-backdrop"),
  sheetGrab: byId("sheet-grab"),
  eventLayer: byId("event-layer"),
  eventTurn: byId("event-turn"),
  eventCard: byId("event-card"),
  eventEmoji: byId("event-emoji"),
  eventCategory: byId("event-category"),
  eventKicker: byId("event-kicker"),
  eventTitle: byId("event-title"),
  eventCopy: byId("event-copy"),
  swipeChoices: byId("swipe-choices"),
  swipeInstruction: byId("swipe-instruction"),
  previewLeft: byId("preview-left"),
  previewRight: byId("preview-right"),
  eventButtons: byId("event-buttons"),
  eventInstruction: byId("event-instruction"),
  startScreen: byId("start-screen"),
  homePage: byId("home-page"),
  setupPage: byId("setup-page"),
  newGameStart: byId("new-game-start"),
  setupBack: byId("setup-back"),
  ethicsList: byId("ethics-list"),
  seedInput: byId("seed-input"),
  seedReroll: byId("seed-reroll"),
  openDebugSetup: byId("open-debug-from-setup"),
  debugScreen: byId("debug-screen"),
  debugBack: byId("debug-back"),
  debugDone: byId("debug-done"),
  debugReset: byId("debug-reset"),
  debugKicker: byId("debug-kicker"),
  debugContext: byId("debug-context"),
  debugTabs: byId("debug-tabs"),
  debugBlurb: byId("debug-blurb"),
  debugScroll: byId("debug-scroll"),
  debugBody: byId("debug-body"),
  debugPush: byId("debug-push"),
  debugStandard: byId("debug-standard"),
  endScreen: byId("end-screen"),
  endGlyph: byId("end-glyph"),
  endKicker: byId("end-kicker"),
  endTitle: byId("end-title"),
  endCopy: byId("end-copy"),
  endTurns: byId("end-turns"),
  endColonies: byId("end-colonies"),
  endTechs: byId("end-techs"),
  endStability: byId("end-stability"),
  endBattles: byId("end-battles"),
  endKills: byId("end-kills"),
  playAgain: byId("play-again"),
  saveChip: byId("save-chip"),
  reportChip: byId("report-chip"),
  githubLayer: byId("github-layer"),
  githubBackdrop: byId("github-backdrop"),
  githubWindow: byId("github-window"),
  githubClose: byId("github-close"),
  githubKicker: byId("github-kicker"),
  githubTitle: byId("github-title"),
  githubBody: byId("github-body"),
  githubFoot: byId("github-foot"),
  saveResume: byId("save-resume"),
  saveResumeMeta: byId("save-resume-meta"),
  saveResumeSub: byId("save-resume-sub"),
  continueSave: byId("continue-save"),
  loadSaveStart: byId("load-save-file-start"),
  saveFileInput: byId("save-file-input"),
  scenarioToggle: byId("scenario-toggle"),
  scenarioPanel: byId("scenario-panel"),
  scenarioList: byId("scenario-list"),
  scenarioCount: byId("scenario-count"),
  scenarioPanelMeta: byId("scenario-panel-meta"),
  toast: byId("toast")
};

function signedClass(value) {
  if (value > 0) return "text-good";
  if (value < 0) return "text-bad";
  return "";
}

function deltaClass(value) {
  if (value > 0) return "good";
  if (value < 0) return "bad";
  return "";
}

function renderEffectPills(effects) {
  const order = ["energy", "minerals", "research", "influence", "stability", "population"];
  const parts = [];
  order.forEach(function (key) {
    const value = effects[key];
    if (typeof value !== "number" || value === 0) return;
    const meta = RESOURCE_META[key];
    const cls = value > 0 ? "good" : "bad";
    parts.push(
      '<span class="effect-pill ' + cls + '" aria-label="' + meta.name + " " + formatSigned(value) + '">' +
        '<span aria-hidden="true">' + meta.icon + "</span>" + formatSigned(value) +
      "</span>"
    );
  });
  return parts.join("");
}

function breakdownRow(label, amount, options) {
  const opts = options || {};
  const sub = opts.sub ? '<span class="breakdown-sub">' + opts.sub + "</span>" : "";
  const extraClass = opts.className ? " " + opts.className : "";
  return (
    '<div class="breakdown-row' + extraClass + '">' +
      '<span class="breakdown-label">' + label + sub + "</span>" +
      '<span class="breakdown-amount ' + (opts.amountClass || "") + '">' + amount + "</span>" +
    "</div>"
  );
}

function signedBreakdownRow(label, amount, sub) {
  return breakdownRow(
    label,
    formatSigned(amount),
    { sub: sub || "", amountClass: amount > 0 ? "text-good" : amount < 0 ? "text-bad" : "" }
  );
}