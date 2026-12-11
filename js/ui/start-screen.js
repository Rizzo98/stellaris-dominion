/* ============================================================
   START SCREEN — the menu, the new-game setup and the seed control
   The home page offers START A NEW GAME, CONTINUE and the curated SCENARIOS
   drawer. The setup page keeps the older one-tap ethics picker, the seed field
   and the debug console entry.
   ============================================================ */

let startScreenPage = "home";
let scenarioMenuOpen = false;
let scenarioLoadingId = null;

function showStartPage(page) {
  startScreenPage = page === "setup" ? "setup" : "home";
  if (els.homePage) els.homePage.classList.toggle("hidden", startScreenPage !== "home");
  if (els.setupPage) els.setupPage.classList.toggle("hidden", startScreenPage !== "setup");
  if (els.startScreen) els.startScreen.scrollTop = 0;
  if (startScreenPage === "home") {
    if (typeof renderContinueSave === "function") renderContinueSave();
    renderScenarioMenu();
  } else {
    scenarioMenuOpen = false;
    renderEthics();
  }
}

function showStartHome() {
  showStartPage("home");
}

function showStartSetup() {
  showStartPage("setup");
}

function normalizeSeedValue(value) {
  const text = String(value || "").trim();
  if (!text) return CONFIG.galaxy.seed;
  if (/^\d+$/.test(text)) return Number(text) >>> 0;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

function renderSeedInput() {
  if (!els.seedInput) return;
  els.seedInput.value = String(CONFIG.galaxy.seed);
}

function readSeedInput() {
  if (!els.seedInput) return CONFIG.galaxy.seed;
  const next = normalizeSeedValue(els.seedInput.value);
  CONFIG.galaxy.seed = next;
  els.seedInput.value = String(next);
  return next;
}

function randomizeSeed() {
  CONFIG.galaxy.seed = Math.floor(Math.random() * 0xffffffff) >>> 0;
  renderSeedInput();
}

function renderEthics() {
  const parts = [];
  ETHIC_ORDER.forEach(function (id) {
    const ethic = ETHICS[id];
    const mods = ethic.modifiers.map(function (mod) {
      return '<span class="ethic-mod">' + mod + "</span>";
    }).join("");
    parts.push(
      '<button class="ethic-card" data-ethic="' + ethic.id + '" style="--ethic-color:' + ethic.color + '" aria-label="Choose ' + ethic.name + ' ethic">' +
        '<span class="ethic-emoji" aria-hidden="true">' + ethic.emoji + "</span>" +
        '<span class="ethic-main">' +
          '<span class="ethic-name">' + ethic.name + "</span>" +
          '<span class="ethic-blurb">' + ethic.blurb + "</span>" +
          '<span class="ethic-mods">' + mods + "</span>" +
        "</span>" +
        '<span class="ethic-chevron" aria-hidden="true">›</span>' +
      "</button>"
    );
  });
  els.ethicsList.innerHTML = parts.join("");
  renderSeedInput();
}

/* ---------- curated scenarios ---------- */

function escapeScenarioHTML(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function scenarioCardHTML(entry, loadingId) {
  const loading = !!loadingId && loadingId === entry.id;
  const disabled = loadingId ? " disabled" : "";
  const tag = escapeScenarioHTML(entry.tag) +
    (entry.turn ? " · T" + entry.turn : "");
  return (
    '<button class="scenario-card" type="button" data-scenario="' + escapeScenarioHTML(entry.id) + '"' +
      disabled + ' aria-label="Load scenario: ' + escapeScenarioHTML(entry.name) + '">' +
      '<span class="scenario-emoji" aria-hidden="true">' + escapeScenarioHTML(entry.emoji) + '</span>' +
      '<span class="scenario-main">' +
        '<span class="scenario-tag">' + tag + '</span>' +
        '<span class="scenario-name">' + escapeScenarioHTML(entry.name) + '</span>' +
        (entry.summary ? '<span class="scenario-summary">' + escapeScenarioHTML(entry.summary) + '</span>' : "") +
      '</span>' +
      '<span class="scenario-action" aria-hidden="true">' + (loading ? "…" : "LOAD") + '</span>' +
    '</button>'
  );
}

function scenarioListHTML(entries, loadingId) {
  if (!entries.length) {
    return '<div class="scenario-empty">' +
      '<span>NO SCENARIO FILES FOUND</span>' +
      '<small>Run node tests/generate-scenarios.js to build the index.</small>' +
    '</div>';
  }
  return entries.map(function (entry) {
    return scenarioCardHTML(entry, loadingId);
  }).join("");
}

function renderScenarioMenu() {
  if (!els.scenarioToggle) return;
  const entries = typeof getScenarioEntries === "function" ? getScenarioEntries() : [];
  if (els.scenarioList) els.scenarioList.innerHTML = scenarioListHTML(entries, scenarioLoadingId);
  if (els.scenarioCount) els.scenarioCount.textContent = String(entries.length);
  if (els.scenarioPanelMeta) {
    els.scenarioPanelMeta.textContent = entries.length
      ? entries.length + (entries.length === 1 ? " FILE · FIXED SAVE" : " FILES · FIXED SAVES")
      : "NO INDEX";
  }
  if (els.scenarioPanel) {
    els.scenarioPanel.classList.toggle("hidden", !scenarioMenuOpen);
    els.scenarioPanel.setAttribute("aria-hidden", scenarioMenuOpen ? "false" : "true");
  }
  els.scenarioToggle.setAttribute("aria-expanded", scenarioMenuOpen ? "true" : "false");
  els.scenarioToggle.classList.toggle("open", scenarioMenuOpen);
  if (els.scenarioList) els.scenarioList.setAttribute("aria-busy", scenarioLoadingId ? "true" : "false");
}

function toggleScenarioMenu() {
  scenarioMenuOpen = !scenarioMenuOpen;
  renderScenarioMenu();
}

function closeScenarioMenu() {
  scenarioMenuOpen = false;
  renderScenarioMenu();
}

function setScenarioLoading(id) {
  scenarioLoadingId = id || null;
  renderScenarioMenu();
}
