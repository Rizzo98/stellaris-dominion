/* ============================================================
   SCENARIO ACTIONS — load a curated fixture from the home page
   The scenario save is a classic script, so the home menu works from file://
   as well as from a static HTTP server. The script only publishes the save on
   window.SCENARIO_SAVES; this file fetches it by appending one <script>, then
   replaces the run with the normal save restore path and opens the colony the
   fixture is about.
   ============================================================ */

const SCENARIO_LOAD_TIMEOUT = 12000;

function loadScenario(id) {
  if (typeof scenarioLoadingId !== "undefined" && scenarioLoadingId) return false;
  const entry = getScenarioEntry(id);
  if (!entry) {
    toast("That scenario is not in the index.");
    return false;
  }
  setScenarioLoading(id);
  let request;
  try {
    request = loadScenarioFile(entry);
  } catch (error) {
    setScenarioLoading(null);
    toast(error && error.message ? error.message : "That scenario could not be loaded.");
    return false;
  }
  request.then(function (raw) {
    setScenarioLoading(null);
    try {
      applyScenarioSave(raw, entry);
    } catch (error) {
      toast(error && error.message ? error.message : "That scenario could not be loaded.");
    }
  }).catch(function (error) {
    setScenarioLoading(null);
    toast(error && error.message ? error.message : "That scenario could not be loaded.");
  });
  return true;
}

/* One script per save. Keeping them out of index.html means the home page
   stays light and a new fixture costs one manifest row plus one file. */
function loadScenarioFile(entry) {
  const cached = getLoadedScenarioSave(entry.id);
  if (cached) return Promise.resolve(cached);
  if (typeof document === "undefined" || !document.head || typeof document.createElement !== "function") {
    return Promise.reject(new Error("Scenario files are unavailable in this browser."));
  }
  return new Promise(function (resolve, reject) {
    const script = document.createElement("script");
    let settled = false;
    const timer = setTimeout(function () {
      finish(new Error("That scenario file timed out."));
    }, SCENARIO_LOAD_TIMEOUT);

    function finish(error, save) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (script.parentNode) script.parentNode.removeChild(script);
      if (error) reject(error);
      else resolve(save);
    }

    script.async = true;
    script.src = "scenarios/" + entry.file + "?v=" + encodeURIComponent(getScenarioIndexVersion());
    script.onload = function () {
      const save = getLoadedScenarioSave(entry.id);
      if (!save) finish(new Error("That scenario file did not register a save."));
      else finish(null, save);
    };
    script.onerror = function () {
      finish(new Error("Could not load " + entry.file + "."));
    };
    document.head.appendChild(script);
  });
}

function applyScenarioSave(raw, entry) {
  const meta = raw && raw.scenario && typeof raw.scenario === "object" ? raw.scenario : {};
  if (typeof meta.id === "string" && meta.id && meta.id !== entry.id) {
    throw new Error("That scenario file does not match its entry.");
  }
  const id = typeof meta.id === "string" && meta.id ? meta.id : entry.id;
  const save = readScenarioSnapshot(id, raw);
  const focusId = save.scenario.focusSystemId || entry.focus;
  const focus = (save.state.systems || []).find(function (system) {
    return !!system && system.id === focusId;
  });
  if (!focus) throw new Error("That scenario's focus colony is missing from its save.");
  if (!applySaveState(save, "scenario")) return false;

  /* A loaded save always opens on the map; a scenario is a shortcut to one
     colony, so open that hex's planet screen immediately. */
  state.ui.activeTab = "map";
  state.ui.mapMode = "sector";
  state.ui.activeSector = focus.sectorId;
  openPlanet(focus.id);
  closeScenarioMenu();
  toast("SCENARIO · END TURN to advance");
  return true;
}
