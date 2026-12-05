/* ============================================================
   NAV — tab switching and view visibility
   ============================================================ */

/* The TECH tab warns while science is produced but nothing is researching.
   The active project clears it immediately; an idle directorate with no
   science income stays quiet because the stockpile is not growing. */
function hasIdleResearchWarning() {
  if (!state || !state.tech) return false;
  if (state.phase === "start" || state.phase === "ended") return false;
  if (state.tech.active) return false;
  return getEconomy().income.research > 0;
}

function renderNav() {
  const idleResearch = hasIdleResearchWarning();
  document.querySelectorAll(".nav-tab[data-tab]").forEach(function (button) {
    const tab = button.getAttribute("data-tab");
    button.classList.toggle("active", tab === state.ui.activeTab);
    button.setAttribute("aria-current", tab === state.ui.activeTab ? "page" : "false");
    if (tab === "tech") {
      button.classList.toggle("research-alert", idleResearch);
      button.setAttribute("aria-label", idleResearch
        ? "Tech — no research running, science is accumulating"
        : "Tech");
      if (idleResearch) {
        button.setAttribute("title", "No research is running and science is accumulating. Open TECH to start or queue a project.");
      } else {
        button.removeAttribute("title");
      }
    }
  });

  ["map", "tech", "empire"].forEach(function (tab) {
    const view = byId("view-" + tab);
    if (view) view.classList.toggle("hidden", state.ui.activeTab !== tab);
  });

  const canEnd = state.phase === "actions";
  els.endTurn.disabled = !canEnd;
  if (state.phase === "actions") {
    els.endTurnLabel.textContent = "END TURN";
  } else if (state.phase === "event") {
    els.endTurnLabel.textContent = "EVENT";
  } else if (state.phase === "transition") {
    els.endTurnLabel.textContent = "WAIT";
  } else {
    els.endTurnLabel.textContent = "ENDED";
  }
}

function changeTab(tab) {
  if (state.phase !== "actions") return;
  if (["map", "tech", "empire"].indexOf(tab) === -1) return;
  if (state.ui.move && tab !== "map") {
    state.ui.move = null;
    renderMap();
  }
  /* A gate-jump pick is a map-only mode; leaving the map abandons it and
     repaints the hidden galaxy so the banner and target classes are gone when
     the player comes back. */
  if (state.ui.gateJump && tab !== "map") {
    clearGateJumpMode();
    renderGalaxy();
  }
  state.ui.activeTab = tab;
  els.main.scrollTop = 0;
  renderNav();
  if (tab === "map" && state.ui.mapMode === "galaxy") scrollGalaxyToCurrentSector();
}
