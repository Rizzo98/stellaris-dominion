/* ============================================================
   MAIN — event wiring and boot
   Classic scripts share one global scope. This file loads last, so every
   render and action function above is available when bindEvents() runs.
   ============================================================ */

function bindEvents() {
  // Start: one tap chooses an ethic.
  els.ethicsList.addEventListener("click", function (event) {
    const button = event.target.closest("[data-ethic]");
    if (!button) return;
    startGame(button.getAttribute("data-ethic"));
  });
  els.seedReroll.addEventListener("click", randomizeSeed);
  if (els.eventChip) els.eventChip.addEventListener("click", openEventDeckSheet);

  // Menu → new-game setup → optional debug sandbox.
  if (els.newGameStart) els.newGameStart.addEventListener("click", showStartSetup);
  if (els.setupBack) els.setupBack.addEventListener("click", showStartHome);
  if (els.openDebugSetup) els.openDebugSetup.addEventListener("click", openDebugScreen);
  if (els.debugBack) els.debugBack.addEventListener("click", closeDebugScreen);
  if (els.debugDone) els.debugDone.addEventListener("click", closeDebugScreen);
  if (els.debugReset) els.debugReset.addEventListener("click", handleDebugReset);
  if (els.debugScreen) {
    els.debugScreen.addEventListener("click", handleDebugScreenClick);
    els.debugScreen.addEventListener("input", handleDebugScreenInput);
    els.debugScreen.addEventListener("change", handleDebugScreenChange);
  }

  // Save / load: topbar chip, start-screen continue and the shared file picker.
  if (els.saveChip) els.saveChip.addEventListener("click", openSaveSheet);
  if (els.reportChip) els.reportChip.addEventListener("click", openGithubReportModal);
  if (els.continueSave) els.continueSave.addEventListener("click", continueSavedGame);
  if (els.loadSaveStart) els.loadSaveStart.addEventListener("click", requestSaveFileLoad);
  if (els.saveFileInput) els.saveFileInput.addEventListener("change", handleSaveFileSelection);

  // Home page → curated scenarios. The list is a static fixture index; a
  // chosen file replaces the run through the normal save restore path.
  if (els.scenarioToggle) els.scenarioToggle.addEventListener("click", toggleScenarioMenu);
  if (els.scenarioList) {
    els.scenarioList.addEventListener("click", function (event) {
      const button = event.target.closest("[data-scenario]");
      if (!button || button.disabled) return;
      loadScenario(button.getAttribute("data-scenario"));
    });
  }

  // GitHub window: push/sign-in form, report form and the delegated controls.
  if (els.githubLayer) {
    els.githubLayer.addEventListener("click", handleGithubModalClick);
    els.githubLayer.addEventListener("keydown", trapGithubModalFocus);
    if (els.githubBody) {
      els.githubBody.addEventListener("submit", handleGithubModalSubmit);
      els.githubBody.addEventListener("input", handleGithubModalInput);
      els.githubBody.addEventListener("change", handleGithubModalChange);
    }
  }

  // Bottom tabs + end turn.
  document.querySelectorAll(".nav-tab[data-tab]").forEach(function (button) {
    button.addEventListener("click", function () {
      changeTab(button.getAttribute("data-tab"));
    });
  });
  els.endTurn.addEventListener("click", endTurn);

  // Resource / stability sheets.
  els.topbar.addEventListener("click", function (event) {
    const button = event.target.closest("[data-resource]");
    if (!button) return;
    openResourceSheet(button.getAttribute("data-resource"));
  });
  if (els.threatChip) {
    els.threatChip.addEventListener("click", function () {
      changeTab("empire");
    });
  }

  // Galaxy graph: every node is a sector, except in gate-jump mode where only
  // the highlighted lanes accept a click and start the jump at once.
  function activateGalaxyNode(node) {
    if (!node) return;
    if (state.ui.gateJump) {
      const targetId = node.getAttribute("data-jump-sector");
      if (targetId) performGateJumpFromMap(targetId);
      return;
    }
    openSectorView(node.getAttribute("data-sector"));
  }
  els.galaxyGraph.addEventListener("click", function (event) {
    activateGalaxyNode(event.target.closest("[data-sector]"));
  });
  els.galaxyGraph.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    const node = event.target.closest("[data-sector]");
    if (!node) return;
    if (state.ui.gateJump && !node.getAttribute("data-jump-sector")) return;
    event.preventDefault();
    activateGalaxyNode(node);
  });
  if (els.gateMapCancel) {
    els.gateMapCancel.addEventListener("click", function () { cancelGateJumpMap(); });
  }
  els.sectorBack.addEventListener("click", openGalaxyView);

  // Sector map layers: VIEW opens an anchored layer menu.
  if (els.sectorViewBtn) {
    els.sectorViewBtn.addEventListener("click", toggleSectorLayerMenu);
  }
  if (els.sectorLayerMenu) {
    els.sectorLayerMenu.addEventListener("click", function (event) {
      const item = event.target.closest("[data-map-layer]");
      if (!item) return;
      toggleMapLayer(item.getAttribute("data-map-layer"));
    });
  }

  // Galaxy layers: the same VIEW control opens the trade view switch.
  if (els.galaxyViewBtn) {
    els.galaxyViewBtn.addEventListener("click", toggleGalaxyLayerMenu);
  }
  if (els.galaxyLayerMenu) {
    els.galaxyLayerMenu.addEventListener("click", function (event) {
      const item = event.target.closest("[data-galaxy-layer]");
      if (!item) return;
      toggleGalaxyLayer(item.getAttribute("data-galaxy-layer"));
    });
  }
  document.addEventListener("click", function (event) {
    if (els.sectorLayerMenu && !els.sectorLayerMenu.classList.contains("hidden")) {
      if (!event.target.closest("#sector-view-wrap")) closeSectorLayerMenu();
    }
    if (els.galaxyLayerMenu && !els.galaxyLayerMenu.classList.contains("hidden")) {
      if (!event.target.closest("#galaxy-view-wrap")) closeGalaxyLayerMenu();
    }
  });

  // Ledger rows on the galaxy trade panel and the empire tab open a sector.
  function handleSectorRowClick(event) {
    if (state.ui.gateJump) return;
    const button = event.target.closest("[data-open-sector]");
    if (!button) return;
    openSectorView(button.getAttribute("data-open-sector"));
  }
  if (els.galaxyTradePanel) els.galaxyTradePanel.addEventListener("click", handleSectorRowClick);
  if (els.empireSectorLedger) els.empireSectorLedger.addEventListener("click", handleSectorRowClick);

  // Sector hex map: delegated to the SVG.
  els.sectorMap.addEventListener("click", function (event) {
    const battle = event.target.closest("[data-battle]");
    if (battle) {
      const battlePos = parseHexKey(battle.getAttribute("data-battle"));
      openBattleSheet(battlePos.row, battlePos.col);
      return;
    }
    const group = event.target.closest("[data-hex]");
    if (!group) return;
    const pos = parseHexKey(group.getAttribute("data-hex"));
    handleHexTap(pos.row, pos.col);
  });
  els.sectorMap.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    const battle = event.target.closest("[data-battle]");
    if (battle) {
      event.preventDefault();
      const battlePos = parseHexKey(battle.getAttribute("data-battle"));
      openBattleSheet(battlePos.row, battlePos.col);
      return;
    }
    const group = event.target.closest("[data-hex]");
    if (!group) return;
    event.preventDefault();
    const pos = parseHexKey(group.getAttribute("data-hex"));
    handleHexTap(pos.row, pos.col);
  });
  /* Long press a hex to send one of its ships: a single ship starts the route
     order at once, several open the picker, and the map then takes the final
     destination from a tap. While a route is being planned the same hold adds
     that hex as an ordered stop and swallows its release click. */
  bindLongPress(els.sectorMap, "[data-hex]", function (group) {
    const pos = parseHexKey(group.getAttribute("data-hex"));
    return handleHexLongPress(pos.row, pos.col);
  });

  els.moveCancel.addEventListener("click", function () { cancelFleetMove(true); });
  els.moveUndo.addEventListener("click", undoFleetMoveStop);

  // Tech cards and the category switch above them.
  els.techList.addEventListener("click", function (event) {
    const categoryButton = event.target.closest("[data-tech-category]");
    if (categoryButton) {
      setActiveTechCategory(categoryButton.getAttribute("data-tech-category"));
      return;
    }
    const button = event.target.closest("[data-tech]");
    if (!button) return;
    startResearch(button.getAttribute("data-tech"));
  });

  // The research banner button opens the dedicated queue menu.
  els.researchBanner.addEventListener("click", function (event) {
    if (!event.target.closest("[data-tech-queue-open]")) return;
    openResearchQueueSheet();
  });

  // Empire tab: sections, the rival dossier, the trade desk and diplomacy.
  function handleEmpireClick(event) {
    const tabButton = event.target.closest("[data-empire-tab]");
    if (tabButton) {
      changeEmpireTab(tabButton.getAttribute("data-empire-tab"));
      return;
    }
    const filterButton = event.target.closest("[data-empire-filter]");
    if (filterButton) {
      setEmpireRivalFilter(filterButton.getAttribute("data-empire-filter"));
      return;
    }
    const backButton = event.target.closest("[data-empire-back]");
    if (backButton) {
      closeEmpireDossier();
      return;
    }
    const debugButton = event.target.closest("[data-empire-debug]");
    if (debugButton) {
      openEmpireTelemetry();
      return;
    }
    const debugBackButton = event.target.closest("[data-empire-debug-back]");
    if (debugBackButton) {
      closeEmpireTelemetry();
      return;
    }
    const tradeOpenButton = event.target.closest("[data-empire-trade-open]");
    if (tradeOpenButton) {
      openEmpireTradeDesk(tradeOpenButton.getAttribute("data-empire-trade-open"));
      return;
    }
    const tradeManageButton = event.target.closest("[data-empire-trade-manage]");
    if (tradeManageButton) {
      openEmpireTradeRoute(tradeManageButton.getAttribute("data-empire-trade-manage"));
      return;
    }
    const tradeRouteClose = event.target.closest("[data-empire-trade-route-close]");
    if (tradeRouteClose) {
      closeEmpireTradeRoute();
      return;
    }
    const tradeSectorButton = event.target.closest("[data-empire-trade-sector]");
    if (tradeSectorButton) {
      toggleEmpireTradeRouteSector(tradeSectorButton.getAttribute("data-empire-trade-sector"));
      return;
    }
    const tradeCancelAbort = event.target.closest("[data-empire-trade-cancel-abort]");
    if (tradeCancelAbort) {
      abortEmpireTradeCancel();
      return;
    }
    const tradeCancelConfirm = event.target.closest("[data-empire-trade-cancel-confirm]");
    if (tradeCancelConfirm) {
      confirmEmpireTradeCancel(tradeCancelConfirm.getAttribute("data-empire-trade-cancel-confirm"));
      return;
    }
    const tradeCancelButton = event.target.closest("[data-empire-trade-cancel]");
    if (tradeCancelButton) {
      requestEmpireTradeCancel(tradeCancelButton.getAttribute("data-empire-trade-cancel"));
      return;
    }
    const tradeSelectButton = event.target.closest("[data-empire-trade-select]");
    if (tradeSelectButton) {
      selectEmpireTradePartner(tradeSelectButton.getAttribute("data-empire-trade-select"));
      return;
    }
    const tradeStepButton = event.target.closest("[data-empire-trade-step]");
    if (tradeStepButton) {
      const spec = String(tradeStepButton.getAttribute("data-empire-trade-step") || "");
      const bits = spec.split(":");
      if (bits.length === 3) {
        adjustEmpireTabTradeDraft(bits[0], bits[1], Number(bits[2]));
        repaintEmpireTab();
        const scope = state.ui.empireDetail ? els.empireDossier : els.empirePanelTrade;
        const next = scope && scope.querySelector
          ? scope.querySelector('[data-empire-trade-step="' + spec + '"]')
          : null;
        if (next && !next.disabled && typeof next.focus === "function") {
          try {
            next.focus({ preventScroll: true });
          } catch (error) {
            next.focus();
          }
        }
      }
      return;
    }
    const tradeSubmitButton = event.target.closest("[data-empire-trade-submit]");
    if (tradeSubmitButton) {
      submitEmpireTrade(tradeSubmitButton.getAttribute("data-empire-trade-submit"));
      return;
    }
    const dossierButton = event.target.closest("[data-empire-dossier]");
    if (dossierButton) {
      const returnTab = state.ui.empireDetail
        ? state.ui.empireDetail.returnTab
        : state.ui.empireTab;
      openEmpireDossier(dossierButton.getAttribute("data-empire-dossier"), { returnTab: returnTab });
      return;
    }
    const rivalButton = event.target.closest("[data-rival-sheet]");
    if (rivalButton) {
      openRivalSheet(rivalButton.getAttribute("data-rival-sheet"));
      return;
    }
    const answerButton = event.target.closest("[data-diplo-answer]");
    if (answerButton) {
      const bits = answerButton.getAttribute("data-diplo-answer").split(":");
      playerAnswerOffer(bits[0], bits[1] === "accept");
      return;
    }
    const diploAction = event.target.closest("[data-diplo-action]");
    if (diploAction) {
      const bits = diploAction.getAttribute("data-diplo-action").split(":");
      const target = bits.slice(1).join(":");
      if (bits[0] === "peace") playerOfferDiplomacy(target, "peace");
      else if (bits[0] === "alliance") playerOfferDiplomacy(target, "alliance");
      else if (bits[0] === "break") playerBreakAlliance(target);
      else if (bits[0] === "break-ceasefire") requestBreakCeasefire(target);
      else if (bits[0] === "confirm-break-ceasefire") confirmBreakCeasefire(target);
      else if (bits[0] === "cancel-break-ceasefire") cancelBreakCeasefire();
      else if (bits[0] === "withdraw") playerWithdrawOffer(target);
      return;
    }
    const pactButton = event.target.closest("[data-pact]");
    if (pactButton) {
      const bits = String(pactButton.getAttribute("data-pact")).split(":");
      playerPactAction(bits[1], bits[0]);
      return;
    }
    const chartsButton = event.target.closest("[data-charts]");
    if (chartsButton) {
      openEmpireChartPreview(chartsButton.getAttribute("data-charts"));
      return;
    }
    const chartSector = event.target.closest("[data-chart-sector]");
    if (chartSector) {
      toggleEmpireChartSector(chartSector.getAttribute("data-chart-sector"));
      return;
    }
    const chartSelectAll = event.target.closest("[data-chart-select-all]");
    if (chartSelectAll) {
      selectAllEmpireChartSectors();
      return;
    }
    const chartClear = event.target.closest("[data-chart-clear]");
    if (chartClear) {
      clearEmpireChartSectors();
      return;
    }
    const chartsBuy = event.target.closest("[data-empire-charts-buy]");
    if (chartsBuy) {
      confirmEmpireChartPurchase();
      return;
    }
    const chartsClose = event.target.closest("[data-empire-charts-close]");
    if (chartsClose) {
      closeEmpireChartPreview();
      return;
    }
    const button = event.target.closest("[data-open-system]");
    if (!button) return;
    openPlanet(button.getAttribute("data-open-system"));
  }
  if (els.empireView) {
    els.empireView.addEventListener("click", handleEmpireClick);
    els.empireView.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== " ") return;
      const node = event.target.closest("[data-chart-sector]");
      if (!node) return;
      event.preventDefault();
      toggleEmpireChartSector(node.getAttribute("data-chart-sector"));
    });
  }

  // Hex tabs and planet/fleet actions.
  byId("planet-back").addEventListener("click", closePlanet);
  els.sectorTabs.addEventListener("click", function (event) {
    const button = event.target.closest("[data-sector-tab]");
    if (!button) return;
    setSectorTab(button.getAttribute("data-sector-tab"));
  });
  els.planetDetails.addEventListener("click", function () {
    if (state.ui.selectedSystem) openPlanetDetails(state.ui.selectedSystem);
  });
  els.planetContent.addEventListener("click", function (event) {
    const rivalButton = event.target.closest("[data-rival-sheet]");
    if (rivalButton) {
      openRivalSheet(rivalButton.getAttribute("data-rival-sheet"));
      return;
    }
    const populationCard = event.target.closest("[data-population-menu]");
    if (populationCard) {
      openPopulationSheet(populationCard.getAttribute("data-population-menu"));
      return;
    }
    const productionCard = event.target.closest("[data-production-menu]");
    if (productionCard) {
      openProductionBuildingsSheet(productionCard.getAttribute("data-production-menu"));
      return;
    }
    if (event.target.closest("[data-study-site]")) {
      startStudyAtSelectedHex();
      return;
    }
    if (event.target.closest("[data-cancel-study]")) {
      cancelStudyAtSelectedHex();
      return;
    }
    if (event.target.closest("[data-spaceport-toggle]")) {
      toggleSpaceportMenu();
      return;
    }
    const battleButton = event.target.closest("[data-open-battle]");
    if (battleButton) {
      const battlePos = parseHexKey(battleButton.getAttribute("data-open-battle"));
      openBattleSheet(battlePos.row, battlePos.col);
      return;
    }
    const coverageButton = event.target.closest("[data-fleet-coverage]");
    if (coverageButton) {
      const sector = getCurrentSector();
      if (sector && state.ui.selectedHex) {
        const pos = parseHexKey(state.ui.selectedHex);
        openPatrolCoverageSheet(sector.id, pos.row, pos.col);
      }
      return;
    }
    const shipButton = event.target.closest("[data-ship-id]");
    if (shipButton) {
      toggleShipSelection(shipButton.getAttribute("data-ship-id"));
      return;
    }
    if (event.target.closest("[data-fleet-select-all]")) {
      toggleAllShips();
      return;
    }
    if (event.target.closest("[data-fleet-move]")) {
      beginFleetMove();
      return;
    }
    if (event.target.closest("[data-fleet-patrol]")) {
      setSelectedShipsPatrol(true);
      return;
    }
    if (event.target.closest("[data-fleet-stand-down]")) {
      setSelectedShipsPatrol(false);
      return;
    }
    const jumpButton = event.target.closest("[data-jump-sector]");
    if (jumpButton) {
      if (!jumpButton.disabled) jumpFleetToSector(jumpButton.getAttribute("data-jump-sector"));
      return;
    }
    const structureButton = event.target.closest("[data-build-structure]");
    if (structureButton) {
      if (!structureButton.disabled) buildStructure(structureButton.getAttribute("data-build-structure"));
      return;
    }
    const buildShipButton = event.target.closest("[data-build-ship]");
    if (buildShipButton) {
      if (!buildShipButton.disabled) buildShipAtSpaceport(buildShipButton.getAttribute("data-build-ship"));
      return;
    }
    const tradeAmount = event.target.closest("[data-trade-amount]");
    if (tradeAmount) {
      if (tradeAmount.disabled) return;
      const spec = String(tradeAmount.getAttribute("data-trade-amount") || "").split(":");
      const sector = getCurrentSector();
      if (sector && state.ui.selectedHex && spec.length === 3) {
        adjustTradingCenterAmountAt(sector.id, state.ui.selectedHex, spec[1], Number(spec[2]), Number(spec[0]));
      }
      return;
    }
    const tradeClear = event.target.closest("[data-trade-clear]");
    if (tradeClear) {
      const sector = getCurrentSector();
      if (sector && state.ui.selectedHex) {
        clearTradingCenterRouteAt(sector.id, state.ui.selectedHex, Number(tradeClear.getAttribute("data-trade-clear") || 0));
      }
      return;
    }
    const crewButton = event.target.closest("[data-facility-workers]");
    if (crewButton) {
      if (crewButton.disabled || !state.ui.selectedSystem) return;
      const crewSpec = String(crewButton.getAttribute("data-facility-workers") || "").split(":");
      if (crewSpec.length === 2) {
        adjustFacilityWorkers(state.ui.selectedSystem, Number(crewSpec[0]), Number(crewSpec[1]));
      }
      return;
    }
    const refitButton = event.target.closest("[data-upgrade-building]");
    if (refitButton) {
      if (refitButton.disabled || !state.ui.selectedSystem) return;
      upgradeBuilding(state.ui.selectedSystem, Number(refitButton.getAttribute("data-upgrade-building")));
      return;
    }
    const shipRefit = event.target.closest("[data-ship-upgrade]");
    if (shipRefit) {
      if (shipRefit.disabled) return;
      upgradeShip(shipRefit.getAttribute("data-ship-upgrade"));
      return;
    }
    const shipRepair = event.target.closest("[data-ship-repair]");
    if (shipRepair) {
      if (shipRepair.disabled) return;
      repairShip(shipRepair.getAttribute("data-ship-repair"));
      return;
    }
    const unlockSlot = event.target.closest("[data-unlock-slot]");
    if (unlockSlot) {
      if (!unlockSlot.disabled && state.ui.selectedSystem) {
        unlockPlanetSlot(state.ui.selectedSystem, Number(unlockSlot.getAttribute("data-unlock-slot")));
      }
      return;
    }
    const buildSlot = event.target.closest("[data-build-slot]");
    if (buildSlot && state.ui.selectedSystem) {
      openBuildSheet(state.ui.selectedSystem, Number(buildSlot.getAttribute("data-build-slot")));
      return;
    }
    const colonizeButton = event.target.closest("[data-colonize]");
    if (colonizeButton) {
      colonizeSystem(colonizeButton.getAttribute("data-colonize"));
    }
  });

  /* The fleet dock lives outside the scrolling content so its four actions
     stay anchored. It has its own delegate because it is not inside
     #planet-content. */
  if (els.fleetActionDock) {
    els.fleetActionDock.addEventListener("click", function (event) {
      if (event.target.closest("[data-fleet-move]")) {
        beginFleetMove();
        return;
      }
      if (event.target.closest("[data-fleet-jump-menu]")) {
        openGateJumpMap();
        return;
      }
      if (event.target.closest("[data-fleet-patrol]")) {
        setSelectedShipsPatrol(true);
        return;
      }
      if (event.target.closest("[data-fleet-stand-down]")) {
        setSelectedShipsPatrol(false);
      }
    });
  }

  // Trading center destination selector.
  els.planetContent.addEventListener("change", function (event) {
    const select = event.target.closest("[data-trade-target]");
    if (!select) return;
    const sector = getCurrentSector();
    if (!sector || !state.ui.selectedHex) return;
    const routeIndex = Number(select.getAttribute("data-trade-target") || 0);
    setTradingCenterTargetAt(sector.id, state.ui.selectedHex, select.value || null, routeIndex);
  });

  // Build sheet actions.
  els.sheetBody.addEventListener("click", function (event) {
    const queueAdd = event.target.closest("[data-tech-queue-add]");
    if (queueAdd && state.ui.sheet && state.ui.sheet.kind === "research-queue") {
      startResearch(queueAdd.getAttribute("data-tech-queue-add"));
      return;
    }
    const queueRemove = event.target.closest("[data-tech-queue-remove]");
    if (queueRemove && state.ui.sheet && state.ui.sheet.kind === "research-queue") {
      removeResearchFromQueue(queueRemove.getAttribute("data-tech-queue-remove"));
      return;
    }
    const queueUp = event.target.closest("[data-tech-queue-up]");
    if (queueUp && state.ui.sheet && state.ui.sheet.kind === "research-queue") {
      moveResearchInQueue(queueUp.getAttribute("data-tech-queue-up"), -1);
      return;
    }
    const queueDown = event.target.closest("[data-tech-queue-down]");
    if (queueDown && state.ui.sheet && state.ui.sheet.kind === "research-queue") {
      moveResearchInQueue(queueDown.getAttribute("data-tech-queue-down"), 1);
      return;
    }
    const quickMoveShip = event.target.closest("[data-quick-move-ship]");
    if (quickMoveShip && state.ui.sheet && state.ui.sheet.kind === "quick-move") {
      selectQuickMoveShip(quickMoveShip.getAttribute("data-quick-move-ship"));
      return;
    }
    const saveButton = event.target.closest("[data-save-action]");
    if (saveButton) {
      handleSaveAction(saveButton.getAttribute("data-save-action"));
      return;
    }
    /* Diplomacy answers share one attribute in the dossier and in the empire
       tab's inbox, so both entry points run the same action. */
    const diploAnswer = event.target.closest("[data-diplo-answer]");
    if (diploAnswer) {
      const bits = diploAnswer.getAttribute("data-diplo-answer").split(":");
      playerAnswerOffer(bits[0], bits[1] === "accept");
      return;
    }
    const diploAction = event.target.closest("[data-diplo-action]");
    if (diploAction) {
      const bits = diploAction.getAttribute("data-diplo-action").split(":");
      const target = bits.slice(1).join(":");
      if (bits[0] === "peace") playerOfferDiplomacy(target, "peace");
      else if (bits[0] === "alliance") playerOfferDiplomacy(target, "alliance");
      else if (bits[0] === "break") playerBreakAlliance(target);
      else if (bits[0] === "break-ceasefire") requestBreakCeasefire(target);
      else if (bits[0] === "confirm-break-ceasefire") confirmBreakCeasefire(target);
      else if (bits[0] === "cancel-break-ceasefire") cancelBreakCeasefire();
      else if (bits[0] === "withdraw") playerWithdrawOffer(target);
      return;
    }
    /* Treaties: one button signs while there is no pact and tears it up while
       there is. The charts are a purchase, not a pact. */
    const pactButton = event.target.closest("[data-pact]");
    if (pactButton) {
      const bits = String(pactButton.getAttribute("data-pact")).split(":");
      playerPactAction(bits[1], bits[0]);
      return;
    }
    const chartsButton = event.target.closest("[data-charts]");
    if (chartsButton) {
      openEmpireChartPreview(chartsButton.getAttribute("data-charts"));
      return;
    }
    /* The barter table: a stepper repaints the quote in place, and EXCHANGE
       resolves against the quote the player just read. */
    const exchangeStep = event.target.closest("[data-exchange]");
    if (exchangeStep) {
      const bits = String(exchangeStep.getAttribute("data-exchange")).split(":");
      adjustTradeDraft(bits[0], bits[1], Number(bits[2]));
      refreshOpenSheet();
      return;
    }
    const exchangeSubmit = event.target.closest("[data-exchange-submit]");
    if (exchangeSubmit && state.ui.sheet && state.ui.sheet.kind === "rival") {
      const draft = getTradeDraft();
      playerTradeWith(state.ui.sheet.empireId, draft.give, draft.want);
      return;
    }
    const battleButton = event.target.closest("[data-battle-open]");
    if (battleButton) {
      const pos = parseHexKey(battleButton.getAttribute("data-battle-open"));
      closeSheet();
      openHex(pos.row, pos.col, "fleet");
      return;
    }
    const popSubtab = event.target.closest("[data-pop-subtab]");
    if (popSubtab && state.ui.sheet && state.ui.sheet.kind === "population") {
      const nextTab = popSubtab.getAttribute("data-pop-subtab");
      if (state.ui.sheet.subtab === nextTab) return;
      state.ui.sheet.subtab = nextTab;
      refreshOpenSheet({ resetScroll: true });
      return;
    }
    const edictButton = event.target.closest("[data-colony-edict]");
    if (edictButton && state.ui.sheet && state.ui.sheet.kind === "population") {
      if (edictButton.disabled) return;
      setColonyEdict(state.ui.sheet.systemId, edictButton.getAttribute("data-colony-edict"));
      return;
    }
    const edictPaceButton = event.target.closest("[data-colony-edict-pace]");
    if (edictPaceButton && state.ui.sheet && state.ui.sheet.kind === "population") {
      if (edictPaceButton.disabled) return;
      setColonyEdictPace(state.ui.sheet.systemId, edictPaceButton.getAttribute("data-colony-edict-pace"));
      return;
    }
    const regionStep = event.target.closest("[data-region-step]");
    if (regionStep && state.ui.sheet && state.ui.sheet.kind === "population") {
      const step = String(regionStep.getAttribute("data-region-step") || "").split(":");
      if (step.length === 2) {
        stepPopulationRegion(state.ui.sheet.systemId, Number(step[0]), Number(step[1]));
      }
      return;
    }
    const regionUnlock = event.target.closest("[data-region-unlock]");
    if (regionUnlock && state.ui.sheet && state.ui.sheet.kind === "population") {
      if (regionUnlock.disabled) return;
      const target = String(regionUnlock.getAttribute("data-region-unlock") || "").split(":");
      if (target.length === 2) {
        unlockPopulationRegion(state.ui.sheet.systemId, Number(target[0]), Number(target[1]));
      }
      return;
    }
    const housingSlot = event.target.closest("[data-housing-slot]");
    if (housingSlot && state.ui.sheet && state.ui.sheet.kind === "population") {
      if (housingSlot.disabled) return;
      openHousingBuildSheet(state.ui.sheet.systemId, Number(housingSlot.getAttribute("data-housing-slot")));
      return;
    }
    const housingBack = event.target.closest("[data-housing-back]");
    if (housingBack && state.ui.sheet && state.ui.sheet.kind === "housing-build") {
      openPopulationSheet(state.ui.sheet.systemId, "housing");
      return;
    }
    const housingBuild = event.target.closest("[data-build-housing]");
    if (housingBuild && state.ui.sheet && state.ui.sheet.kind === "housing-build") {
      if (housingBuild.disabled) return;
      buildPopulationBuilding(state.ui.sheet.systemId, state.ui.sheet.slotIndex,
        housingBuild.getAttribute("data-build-housing"));
      return;
    }
    const buildingsClose = event.target.closest("[data-buildings-close]");
    if (buildingsClose && state.ui.sheet && state.ui.sheet.kind === "buildings") {
      closeSheet();
      return;
    }
    const buildingsBack = event.target.closest("[data-buildings-back]");
    if (buildingsBack && state.ui.sheet && state.ui.sheet.kind === "building") {
      openProductionBuildingsSheet(state.ui.sheet.systemId);
      return;
    }
    const mineMineralOpen = event.target.closest("[data-mine-mineral-open]");
    if (mineMineralOpen && state.ui.sheet && state.ui.sheet.kind === "building") {
      if (mineMineralOpen.disabled) return;
      openMineMineralSheet(state.ui.sheet.systemId, Number(mineMineralOpen.getAttribute("data-mine-mineral-open")));
      return;
    }
    const mineMineralPick = event.target.closest("[data-mine-mineral]");
    if (mineMineralPick && state.ui.sheet && state.ui.sheet.kind === "mine-mineral") {
      if (mineMineralPick.disabled) return;
      selectMineMineral(state.ui.sheet.systemId, state.ui.sheet.slotIndex,
        mineMineralPick.getAttribute("data-mine-mineral"));
      return;
    }
    const mineMineralBack = event.target.closest("[data-mine-mineral-back]");
    if (mineMineralBack && state.ui.sheet && state.ui.sheet.kind === "mine-mineral") {
      openProductionBuildingSheet(state.ui.sheet.systemId, state.ui.sheet.slotIndex);
      return;
    }
    const furnaceRecipeOpen = event.target.closest("[data-furnace-recipe-open]");
    if (furnaceRecipeOpen && state.ui.sheet && state.ui.sheet.kind === "building") {
      if (furnaceRecipeOpen.disabled) return;
      openFurnaceRecipeSheet(state.ui.sheet.systemId, Number(furnaceRecipeOpen.getAttribute("data-furnace-recipe-open")));
      return;
    }
    const furnaceRecipePick = event.target.closest("[data-furnace-recipe]");
    if (furnaceRecipePick && state.ui.sheet && state.ui.sheet.kind === "furnace-recipe") {
      if (furnaceRecipePick.disabled) return;
      selectFurnaceRecipe(state.ui.sheet.systemId, state.ui.sheet.slotIndex,
        furnaceRecipePick.getAttribute("data-furnace-recipe"));
      return;
    }
    const furnaceRecipeBack = event.target.closest("[data-furnace-recipe-back]");
    if (furnaceRecipeBack && state.ui.sheet && state.ui.sheet.kind === "furnace-recipe") {
      openProductionBuildingSheet(state.ui.sheet.systemId, state.ui.sheet.slotIndex);
      return;
    }
    const buildingDetail = event.target.closest("[data-building-detail]");
    if (buildingDetail && state.ui.sheet && state.ui.sheet.kind === "buildings") {
      openProductionBuildingSheet(state.ui.sheet.systemId, Number(buildingDetail.getAttribute("data-building-detail")));
      return;
    }
    const buildBack = event.target.closest("[data-build-back]");
    if (buildBack && state.ui.sheet && state.ui.sheet.kind === "build") {
      openProductionBuildingsSheet(state.ui.sheet.systemId);
      return;
    }
    const specialistButton = event.target.closest("[data-building-specialist]");
    if (specialistButton && state.ui.sheet && state.ui.sheet.kind === "building") {
      if (specialistButton.disabled) return;
      const spec = String(specialistButton.getAttribute("data-building-specialist") || "").split(":");
      if (spec.length === 3) {
        const slotIndex = Number(spec[0]);
        const specializationId = spec[1];
        if (Number(spec[2]) > 0) {
          assignFacilitySpecialist(state.ui.sheet.systemId, slotIndex, specializationId);
        } else {
          removeFacilitySpecialist(state.ui.sheet.systemId, slotIndex, specializationId);
        }
      }
      return;
    }
    const autoButton = event.target.closest("[data-building-auto]");
    if (autoButton && state.ui.sheet && state.ui.sheet.kind === "building") {
      const spec = String(autoButton.getAttribute("data-building-auto") || "").split(":");
      if (spec.length === 2) {
        setFacilityAutoSubstitution(state.ui.sheet.systemId, Number(spec[0]), Number(spec[1]) === 1);
      }
      return;
    }
    const crewReset = event.target.closest("[data-building-reset]");
    if (crewReset && state.ui.sheet && state.ui.sheet.kind === "building") {
      resetFacilityCrew(state.ui.sheet.systemId, state.ui.sheet.slotIndex);
      return;
    }
    const sheetCrew = event.target.closest("[data-facility-workers]");
    if (sheetCrew && state.ui.sheet &&
        (state.ui.sheet.kind === "building" || state.ui.sheet.kind === "buildings")) {
      if (sheetCrew.disabled) return;
      const crewSpec = String(sheetCrew.getAttribute("data-facility-workers") || "").split(":");
      if (crewSpec.length === 2) {
        adjustFacilityWorkers(state.ui.sheet.systemId, Number(crewSpec[0]), Number(crewSpec[1]));
      }
      return;
    }
    const sheetRefit = event.target.closest("[data-upgrade-building]");
    if (sheetRefit && state.ui.sheet && state.ui.sheet.kind === "building") {
      if (sheetRefit.disabled) return;
      upgradeBuilding(state.ui.sheet.systemId, Number(sheetRefit.getAttribute("data-upgrade-building")));
      return;
    }
    const sheetBuildSlot = event.target.closest("[data-build-slot]");
    if (sheetBuildSlot && state.ui.sheet && state.ui.sheet.kind === "buildings") {
      openBuildSheet(state.ui.sheet.systemId, Number(sheetBuildSlot.getAttribute("data-build-slot")));
      return;
    }
    const sheetUnlockSlot = event.target.closest("[data-unlock-slot]");
    if (sheetUnlockSlot && state.ui.sheet && state.ui.sheet.kind === "buildings") {
      if (sheetUnlockSlot.disabled) return;
      unlockPlanetSlot(state.ui.sheet.systemId, Number(sheetUnlockSlot.getAttribute("data-unlock-slot")));
      return;
    }
    const trainingToggle = event.target.closest("[data-training-toggle]");
    if (trainingToggle && state.ui.sheet && state.ui.sheet.kind === "population") {
      state.ui.sheet.trainingOpen = !state.ui.sheet.trainingOpen;
      refreshOpenSheet();
      return;
    }
    const trainingAssign = event.target.closest("[data-training-assign]");
    if (trainingAssign && state.ui.sheet && state.ui.sheet.kind === "population") {
      if (trainingAssign.disabled) return;
      const spec = String(trainingAssign.getAttribute("data-training-assign") || "").split(":");
      if (spec.length === 2) {
        adjustColonyTraining(state.ui.sheet.systemId, spec[0], Number(spec[1]));
      }
      return;
    }
    const trainingReset = event.target.closest("[data-training-reset]");
    if (trainingReset && state.ui.sheet && state.ui.sheet.kind === "population") {
      resetColonyTraining(state.ui.sheet.systemId);
      return;
    }
    const upkeepButton = event.target.closest("[data-pop-upkeep]");
    if (upkeepButton && state.ui.sheet && state.ui.sheet.kind === "population") {
      if (upkeepButton.disabled) return;
      const spec = String(upkeepButton.getAttribute("data-pop-upkeep") || "").split(":");
      if (spec.length === 2) {
        adjustPopulationUpkeep(state.ui.sheet.systemId, spec[0], Number(spec[1]));
      }
      return;
    }
    const strategyButton = event.target.closest("[data-worker-strategy]");
    if (strategyButton && state.ui.sheet && state.ui.sheet.kind === "population") {
      setWorkerStrategy(state.ui.sheet.systemId, strategyButton.getAttribute("data-worker-strategy"));
      return;
    }
    const workerAuto = event.target.closest("[data-worker-auto]");
    if (workerAuto && state.ui.sheet && state.ui.sheet.kind === "population") {
      resetFacilityWorkers(state.ui.sheet.systemId);
      return;
    }
    const button = event.target.closest("[data-build]");
    if (!button || !state.ui.sheet || state.ui.sheet.kind !== "build") return;
    buildInSlot(state.ui.sheet.systemId, state.ui.sheet.slotIndex, button.getAttribute("data-build"));
  });
  els.sheetClose.addEventListener("click", closeSheet);
  els.sheetBackdrop.addEventListener("click", closeSheet);
  els.sheetGrab.addEventListener("pointerdown", beginSheetDrag);
  const sheetHead = document.querySelector(".sheet-head");
  if (sheetHead) sheetHead.addEventListener("pointerdown", beginSheetDrag);
  document.addEventListener("pointermove", moveSheetDrag);
  document.addEventListener("pointerup", endSheetDrag);
  document.addEventListener("pointercancel", endSheetDrag);

  /* Only one info disclosure stays open at a time, and a click outside closes
     it. The summary's own toggle still runs after this listener. */
  document.addEventListener("click", function (event) {
    const summary = event.target.closest ? event.target.closest("summary.info-btn") : null;
    const openPanels = document.querySelectorAll("details.info-disclosure[open]");
    if (summary) {
      const clicked = summary.parentElement;
      openPanels.forEach(function (details) {
        if (details !== clicked) details.open = false;
      });
      /* The summary's native toggle runs after this listener, so measure the
         panel on the next task, once it has opened. */
      setTimeout(function () { placeInfoPanel(clicked); }, 0);
      return;
    }
    if (!openPanels.length) return;
    if (event.target.closest && event.target.closest("details.info-disclosure")) return;
    openPanels.forEach(function (details) { details.open = false; });
  });

  /* A panel near the bottom of the viewport opens upward instead of being
     clipped by the fold. */
  function placeInfoPanel(details) {
    if (!details || !details.open || !document.body.contains(details)) return;
    const panel = details.querySelector(".info-panel");
    if (!panel) return;
    const rect = details.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    details.classList.toggle("up", spaceBelow < panel.offsetHeight + 12 && spaceAbove > spaceBelow);
  }

  window.addEventListener("resize", function () {
    document.querySelectorAll("details.info-disclosure[open]").forEach(placeInfoPanel);
  });

  // Event buttons + swipe gestures.
  els.eventButtons.addEventListener("click", function (event) {
    const button = event.target.closest("[data-choice]");
    if (!button || button.disabled) return;
    resolveEvent(Number(button.getAttribute("data-choice")));
  });
  els.eventCard.addEventListener("pointerdown", beginCardDrag);
  els.eventCard.addEventListener("pointermove", moveCardDrag);
  els.eventCard.addEventListener("pointerup", finishCardDrag);
  els.eventCard.addEventListener("pointercancel", cancelCardDrag);

  // End screen.
  els.playAgain.addEventListener("click", resetGame);

  // Escape closes the layer menu first, then the debug sandbox, then sheets.
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    const openInfo = document.querySelectorAll("details.info-disclosure[open]");
    if (openInfo.length) {
      openInfo.forEach(function (details) { details.open = false; });
      return;
    }
    if (typeof isGithubModalOpen === "function" && isGithubModalOpen()) {
      if (!isGithubModalPending()) closeGithubModal();
      return;
    }
    if (typeof scenarioMenuOpen !== "undefined" && scenarioMenuOpen &&
        els.startScreen && !els.startScreen.classList.contains("hidden")) {
      closeScenarioMenu();
      if (els.scenarioToggle) els.scenarioToggle.focus();
      return;
    }
    if (els.debugScreen && !els.debugScreen.classList.contains("hidden")) {
      closeDebugScreen();
      return;
    }
    if (els.sectorLayerMenu && !els.sectorLayerMenu.classList.contains("hidden")) {
      closeSectorLayerMenu();
      if (els.sectorViewBtn) els.sectorViewBtn.focus();
      return;
    }
    if (els.galaxyLayerMenu && !els.galaxyLayerMenu.classList.contains("hidden")) {
      closeGalaxyLayerMenu();
      if (els.galaxyViewBtn) els.galaxyViewBtn.focus();
      return;
    }
    if (state.ui.gateJump) {
      cancelGateJumpMap();
      return;
    }
    if (state.ui.activeTab === "empire" && state.ui.empireDetail) {
      if (state.ui.empireDetail.page === "debug") closeEmpireTelemetry();
      else closeEmpireDossier();
      return;
    }
    if (state.ui.activeTab === "empire" && state.ui.empireTrade && state.ui.empireTrade.chartPreviewId) {
      closeEmpireChartPreview();
      return;
    }
    if (state.ui.activeTab === "empire" && state.ui.empireTrade && state.ui.empireTrade.confirmCancel) {
      abortEmpireTradeCancel();
      return;
    }
    if (state.ui.activeTab === "empire" && state.ui.empireTrade && state.ui.empireTrade.manageId) {
      closeEmpireTradeRoute();
      return;
    }
    if (state.ui.sheet) closeSheet();
  });
}

/* ============================================================
   BOOT
   ============================================================ */

validateEventDeck();
state = createInitialState(null);
bindEvents();
renderEthics();
renderContinueSave();
renderScenarioMenu();
showStartPage("home");
renderAll();
scrollGalaxyToCurrentSector();
