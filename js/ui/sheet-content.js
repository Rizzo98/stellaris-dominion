/* ============================================================
   SHEET CONTENT — HTML bodies for the bottom sheet
   Resource details, stability, the build picker, the three population
   subtabs (pools/energy, housing/blocks, workforce), the production slot list
   and building detail, planet details, the event deck, the quick-move ship
   picker and the rival dossier.
   ============================================================ */

/* Quick-move picker: the ships stationed in the hex the player held. Each row
   is a one-tap action, so there is no selection state in here — the row hands
   its ship to the map, which then takes the final destination and any stops. */
function quickMoveSheetHTML(ships) {
  const fleet = ships || [];
  const rows = fleet.map(function (ship) {
    const type = SHIP_TYPES[ship.type];
    if (!type) return "";
    const hull = getShipHull(ship);
    const hullMax = getShipHullMax(ship);
    const damaged = hull < hullMax;
    const hasOrder = !!(ship.path && ship.path.length && ship.pathSectorId === state.ui.activeSector);
    const destination = hasOrder ? parseHexKey(ship.path[ship.path.length - 1]) : null;
    const remainingStops = getRemainingPathStops(ship).length;
    const orderChip = hasOrder
      ? '<span class="ship-order-chip">→ ' + (destination.row + 1) + ":" + (destination.col + 1) +
        " · " + ship.path.length + (ship.path.length === 1 ? " HEX" : " HEXES") +
        (remainingStops ? " · " + remainingStops + (remainingStops === 1 ? " STOP" : " STOPS") : "") +
        " · ETA " + getPathEta(ship.path.length, ship.type) + "T</span>"
      : "";
    const patrolChip = ship.patrol
      ? '<span class="ship-order-chip patrol-chip">🛡 PATROL R' + shipPatrolRadius(ship) + "</span>"
      : "";
    return (
      '<button class="ship-row quick-move-row" type="button" data-quick-move-ship="' + ship.id + '"' +
        ' aria-label="Move ' + ship.name + ' to a final destination hex">' +
        '<span class="ship-row-icon ship-icon-' + ship.type + '" aria-hidden="true">' + type.emoji + "</span>" +
        '<span class="ship-row-main">' +
          '<span class="ship-row-name">' + ship.name + "</span>" +
          '<span class="ship-row-meta">' + type.name + " · " + type.role + "</span>" +
          '<span class="ship-row-stats">' +
            '<span class="ship-stat' + (damaged ? " damaged" : "") + '">🛡 <b>' + hull + "</b>/" + hullMax + " HULL</span>" +
            '<span class="ship-stat speed">➜ <b>' + getShipSpeed(ship) + "</b> SPD</span>" +
          "</span>" +
          orderChip +
          patrolChip +
        "</span>" +
        '<span class="quick-move-arrow" aria-hidden="true">➜</span>' +
      "</button>"
    );
  }).join("");

  return (
    '<p class="sheet-scope"><b>' + fleet.length + "</b> " +
      (fleet.length === 1 ? "ship" : "ships") +
      " stationed here. Tap one to pick its final destination and stops on the map.</p>" +
    '<div class="ship-list quick-move-list">' + rows + "</div>" +
    '<p class="sheet-note">Hold hexes on the map to add ordered stops, then tap a final hex to order the journey. A ship that is already moving keeps its hex until the turn ends; a new route replaces the old one, and any patrol stance on the moving ship stands down.</p>'
  );
}

/* Encounter deck inspector. Read-only: it shows the live cadence, category
   multipliers and the weighted chance of every card in its bucket. */
function eventDeckSheetHTML() {
  const deck = getEventDeckSummary();
  const eligibleCards = deck.categories.reduce(function (total, category) {
    return total + category.events.filter(function (event) { return event.eligible; }).length;
  }, 0);
  const parts = [];

  parts.push(
    '<div class="sheet-summary">' +
      '<span class="big-icon" aria-hidden="true">📡</span>' +
      '<span class="big-value">' + eligibleCards + "</span>" +
      '<span class="big-delta">ELIGIBLE CARDS</span>' +
    "</div>"
  );

  parts.push('<div class="sheet-section"><h3>DECK PACE</h3>');
  parts.push(breakdownRow("Card cadence", "1 / " + deck.interval + (deck.interval === 1 ? " turn" : " turns"), {}));
  parts.push(breakdownRow("Eligible bucket weight", String(Math.round(deck.totalWeight)), {}));
  parts.push("</div>");

  deck.categories.forEach(function (category) {
    parts.push(
      '<div class="sheet-section deck-section">' +
        '<h3>' + category.emoji + " " + category.name.toUpperCase() +
          ' · <span class="deck-mult">×' + category.weightMult + "</span></h3>"
    );
    if (category.blurb) parts.push('<p class="deck-blurb">' + category.blurb + "</p>");
    category.events.forEach(function (event) {
      parts.push(
        '<div class="deck-row' + (event.eligible ? "" : " locked") + '">' +
          '<span class="deck-emoji" aria-hidden="true">' + event.emoji + "</span>" +
          '<span class="deck-main">' +
            '<span class="deck-name">' + event.title + "</span>" +
            '<span class="deck-meta">WEIGHT ' + Math.round(event.weight) +
              (event.reason ? " · " + event.reason.toUpperCase() : "") + "</span>" +
          "</span>" +
          '<span class="deck-chance">' + (event.eligible ? Math.round(event.chance * 100) + "%" : "—") + "</span>" +
        "</div>"
      );
    });
    parts.push("</div>");
  });

  parts.push(
    '<p class="sheet-note">The deck lives in js/data/events.js: each card has a weight, each category has a weight multiplier, and a bucket lists which cards the category can draw. ' +
    "Use setEventCategoryWeight, setEventWeight, addEventToBucket or removeEventFromBucket to retune it live.</p>"
  );
  parts.push(
    '<p class="sheet-note">Civil unrest is not part of this deck. UNREST_EVENTS holds the riots, strikes and protests, and the stability system rolls for one at the end of a turn when the bar is low; an unrest card never consumes a deck slot.</p>'
  );
  return parts.join("");
}

/* Run archive. Browser storage is the one-tap slot; a save file is the
   portable JSON copy of the same snapshot. */
function saveSheetHTML() {
  const browserSave = getBrowserSave();
  const meta = browserSave ? getSaveMetadata(browserSave) : null;
  const storageReady = browserStorageAvailable();
  const parts = [];

  parts.push(
    '<div class="sheet-summary save-summary">' +
      '<span class="big-icon" aria-hidden="true">💾</span>' +
      '<span class="big-value">TURN ' + state.turn + "</span>" +
      '<span class="big-delta">SEED ' + state.galaxy.seed + "</span>" +
    "</div>"
  );

  parts.push('<div class="sheet-section save-actions"><h3>BROWSER STORAGE</h3>');
  parts.push(
    '<p class="save-status">' + (meta
      ? "Saved run: <b>turn " + meta.turn + "</b> · " + meta.ethicName + " · " + formatSavedAt(meta.savedAt)
      : (storageReady
        ? "No saved run in this browser yet. A browser save is one tap away and opens from the start screen."
        : "Browser storage is unavailable here. Use a save file instead.")) +
    "</p>"
  );
  parts.push('<button class="primary-btn" type="button" data-save-action="browser-save">SAVE TO BROWSER</button>');
  parts.push(
    '<button class="secondary-btn" type="button" data-save-action="browser-load"' +
      (meta ? "" : " disabled") + ">LOAD SAVED RUN</button>"
  );
  parts.push(
    '<button class="secondary-btn danger" type="button" data-save-action="browser-delete"' +
      (storageReady ? "" : " disabled") + ">DELETE SAVED RUN</button>"
  );
  parts.push("</div>");

  parts.push('<div class="sheet-section save-actions"><h3>SAVE FILE</h3>');
  parts.push(
    '<p class="save-status">A save file is the whole run as readable JSON: the portable backup. ' +
    "Download it here and load it on any device with this build.</p>"
  );
  parts.push('<button class="secondary-btn" type="button" data-save-action="file-save">DOWNLOAD SAVE FILE</button>');
  parts.push('<button class="secondary-btn" type="button" data-save-action="file-load">LOAD SAVE FILE…</button>');
  parts.push("</div>");

  const ruleTweaks = countRuleOverrides();
  parts.push('<div class="sheet-section save-actions"><h3>DEBUG SETTINGS</h3>');
  parts.push(
    '<p class="save-status">Every balance table can be tuned per match: ' +
      (ruleTweaks ? "<b>" + ruleTweaks + "</b> rule" + (ruleTweaks === 1 ? "" : "s") + " differ from the defaults." : "This run is on the default rulebook.") +
    "</p>"
  );
  parts.push('<button class="secondary-btn" type="button" data-save-action="debug">OPEN DEBUG SETTINGS</button>');
  parts.push('<p class="sheet-note">Changes apply immediately and are written into the save file with the run, so this match can be resumed with its own economy, event odds and content.</p>');
  parts.push("</div>");

  parts.push(
    '<p class="sheet-note">Loading replaces the current run, so save first if you want to keep it. ' +
    "The snapshot stores the galaxy, every sector, fleet, colony, tech, event history and the " +
    "deck positions, so a loaded run continues on the same turn and draws the same next card. " +
    "Browser saves live in this browser only; the file is the copy you can move around.</p>"
  );
  return parts.join("");
}

/* ---------- rival dossier: treaties and the barter table ---------- */

/* Why the table and the chancery are shut, in one sentence. Trade rides on
   diplomacy, so there are two switches to name. */
function exchangeOffReason() {
  if (!isDiplomacyEnabled()) return "Diplomacy is switched off for this run.";
  return "CONFIG.exchange.enabled is false for this run.";
}

/* One resource of the barter table: the amount in hand (or the power's own
   price per unit) and the usual stepper, so a trade reads like every other
   quantity in the game. */
function exchangeRowHTML(empire, side, resource, amount) {
  const meta = RESOURCE_META[resource];
  const cap = getExchangeMaxAmount();
  let sub;
  if (side === "give") {
    sub = "you hold " + getPlayerStock(resource);
  } else {
    const unit = getExchangePrice(resource) * getEmpireAppetite(empire, resource) * getExchangeMargin(empire);
    sub = (resource === "energy" || resource === "minerals")
      ? "they hold " + getRivalTradeStock(empire, resource) + " · " + formatExchangeValue(unit) + " per unit"
      : formatExchangeValue(unit) + " per unit";
  }
  return (
    '<div class="upkeep-row exchange-row">' +
      '<span class="upkeep-icon" aria-hidden="true">' + meta.icon + "</span>" +
      '<span class="upkeep-label">' + meta.name.toUpperCase() + "<small>" + sub + "</small></span>" +
      '<span class="upkeep-stepper">' +
        '<button type="button" class="upkeep-step" data-exchange="' + side + ":" + resource + ':-1"' +
          (amount <= 0 ? " disabled" : "") + ' aria-label="Less ' + meta.name + '">−</button>' +
        '<b class="upkeep-step-value">' + amount + "</b>" +
        '<button type="button" class="upkeep-step" data-exchange="' + side + ":" + resource + ':1"' +
          (amount >= cap ? " disabled" : "") + ' aria-label="More ' + meta.name + '">+</button>' +
      "</span>" +
    "</div>"
  );
}

/* The quote in one line: what the bundle is worth to the power, what it asks
   for its own goods, and the margin it is asking at. A refused deal leads with
   what would close it. */
function exchangeQuoteLine(quote) {
  const bits = [];
  if (quote.credit > 0) bits.push("worth " + formatExchangeValue(quote.credit));
  if (quote.debt > 0) bits.push("it charges " + formatExchangeValue(quote.debt));
  if (quote.credit > 0 && quote.debt > 0) bits.push("margin ×" + quote.margin.toFixed(2));
  if (!quote.ok) {
    const reason = quote.reason ? quote.reason.charAt(0).toUpperCase() + quote.reason.slice(1) : "";
    return reason + (bits.length ? " · " + bits.join(" · ") : "");
  }
  return bits.join(" · ");
}

/* The barter table. The quote is the verdict, so the player sees whether the
   standing agreement closes — and by how much it misses — before signing it.
   The first shipment waits for the next end turn; the route is set in the
   EMPIRE tab. */
function exchangeSectionHTML(empire) {
  const parts = [];
  parts.push('<div class="sheet-section"><h3>EXCHANGE</h3>');
  if (!isExchangeEnabled()) {
    parts.push(breakdownRow("Trade", "SWITCHED OFF", { sub: exchangeOffReason() }));
    parts.push("</div>");
    return parts.join("");
  }
  const active = getActiveTradeAgreements(empire.id);
  active.forEach(function (trade) {
    parts.push(breakdownRow("Standing trade", "RUNNING", {
      amountClass: "text-good",
      sub: getTradeAgreementTermsLabel(trade) + " / turn · manage the route in EMPIRE → TRADE"
    }));
  });
  const blocker = getTradeBlocker(empire);
  if (blocker) {
    parts.push(breakdownRow("New agreement", "CLOSED", { sub: blocker.charAt(0).toUpperCase() + blocker.slice(1) + "." }));
    parts.push("</div>");
    return parts.join("");
  }
  const draft = getTradeDraft();
  parts.push('<span class="exchange-label">YOU GIVE · PER TURN</span>');
  EXCHANGE_GIVE.forEach(function (resource) {
    parts.push(exchangeRowHTML(empire, "give", resource, draft.give[resource] || 0));
  });
  parts.push('<span class="exchange-label">YOU RECEIVE · PER TURN</span>');
  EXCHANGE_WANT.forEach(function (resource) {
    parts.push(exchangeRowHTML(empire, "want", resource, draft.want[resource] || 0));
  });
  const quote = getExchangeQuote(empire, draft.give, draft.want);
  const quoteLabel = quote.ok ? "THEY ACCEPT" : quote.stockShort ? "STOCK SHORT" : "THEY REFUSE";
  parts.push(
    '<div class="exchange-quote' + (quote.ok ? " ok" : quote.stockShort ? " stock" : "") + '">' +
      "<b>" + quoteLabel + "</b>" +
      "<span>" + exchangeQuoteLine(quote) + "</span>" +
    "</div>"
  );
  parts.push(
    '<div class="sheet-action-row">' +
      '<button class="primary-btn" type="button" data-exchange-submit="1"' +
        (quote.ok ? "" : " disabled") + ">SIGN TRADE</button>" +
    "</div>" +
    '<p class="exchange-note">Runs every turn until either side cancels. The first shipment waits for the next end turn; set the sector route in EMPIRE → TRADE.</p>'
  );
  parts.push("</div>");
  return parts.join("");
}

/* The shared treaty block. The chancellery owns the markup and the chart
   preview hook, so the rival sheet and the trade desk read the same simple
   rows instead of growing two vocabularies. */
function treatiesSectionHTML(empire, relation) {
  if (typeof empireTreatiesHTML === "function") return empireTreatiesHTML(empire, relation);
  return "";
}

/* Rival dossier. Opened from the empire tab or from a rival system. */
function rivalSheetHTML(empire) {
  if (!empire) return "";
  const def = getEmpireStateDef(empire);
  const archetype = getEmpireArchetype(empire);
  const colonies = getEmpireColonyCount(empire);
  const fleet = getEmpireShipCount(empire);
  const strongholdList = getEmpireStrongholds(empire);
  const strongholds = strongholdList.filter(function (entry) { return !entry.structure.underConstruction; }).length;
  const strongholdsBuilding = strongholdList.length - strongholds;
  const power = getEmpirePower(empire);
  const home = getSector(empire.sectorId);
  const battles = (state.military && state.military.log ? state.military.log : []).filter(function (entry) {
    return entry.empireId === empire.id;
  }).length;
  const relation = getEmpireRelation(empire, "player") || { stance: "neutral", opinion: 0, sinceTurn: 1 };
  const ceasefire = getPlayerCeasefire(empire);
  const breaking = isBreakingCeasefire(empire.id);
  const stanceLabel = ceasefire && !hasNonAggressionPact(empire)
    ? "CEASEFIRE"
    : getRelationStanceLabel(relation.stance);
  const sieges = getEmpireSieges(empire).filter(function (entry) {
    return entry.info && entry.info.ownerId === "player";
  });
  const decision = getEmpireDecisionLabel(empire);
  const parts = [];

  parts.push(
    '<div class="sheet-summary rival-summary" style="--rival-color:' + empire.color + '">' +
      '<span class="big-icon" aria-hidden="true">' + empire.emoji + '</span>' +
      '<span class="big-value">' + empire.name + '</span>' +
      '<span class="big-delta">RING ' + empire.ring + ' · ' + getRivalTierLabel(empire) + '</span>' +
    '</div>'
  );

  parts.push('<div class="sheet-section"><h3>THREAT PROFILE</h3>');
  parts.push(breakdownRow("Threat tier", getRivalThreatLabel(empire) + " · TIER " + empire.tier, {
    amountClass: empire.ring >= 3 ? "text-bad" : "text-gold"
  }));
  parts.push(breakdownRow("AI state", (def ? def.name : "Patrol") + " · " + (def ? def.label : "PATROL"), {
    sub: def ? def.desc : ""
  }));
  /* What its yards can build. A rival does not share the player's tech tree,
     so the dossier says the tier in its own language and what it unlocks:
     destroyers are the visible step, better refits are the quiet one. */
  const tech = getRivalTechSummary(empire);
  const techSub = [
    tech.level + " of " + RIVAL_TECH_MAX_LEVEL + " tiers",
    tech.next == null
      ? "fully modernised"
      : (tech.turns == null ? "no research flowing" : "next tier in " + (tech.turns === 1 ? "1 turn" : tech.turns + " turns")),
    tech.destroyers
      ? "destroyers fielded"
      : "destroyers at " + ((RIVAL_TECH_TIERS[tech.destroyerLevel] || {}).label || "the next tier")
  ];
  parts.push(breakdownRow("Hull tech", tech.label, {
    sub: techSub.join(" · ")
  }));
  /* The row splits the trace in two: what the fleet is doing is the value,
     and why it chose to is the sub, so neither has to carry the whole
     sentence. */
  const lastDecision = empire.lastDecision || {};
  const decisionTurn = lastDecision.turn || empire.lastActionTurn || 1;
  const activity = lastDecision.activity || getEmpireActionLabel(empire) || "No recent movement";
  const decisionReason = lastDecision.reason || "";
  parts.push(breakdownRow("Standing orders", activity, {
    sub: (decisionReason ? decisionReason + " · " : "AI decision · ") + "turn " + decisionTurn
  }));
  /* The odds behind the last roll. A posture is never a certainty: the
     softmax prints what the machine nearly did, which is the difference
     between a rival that reads as deliberate and one that reads as random. */
  const intents = getEmpireIntentRows(empire);
  if (intents.length) {
    const topIntent = intents[0];
    const nearMisses = intents.slice(1).map(function (row) {
      return row.label + " " + row.percent + "%";
    }).join(" · ");
    parts.push(breakdownRow("Intent odds", topIntent.label + " " + topIntent.percent + "%", {
      sub: (nearMisses ? "then " + nearMisses + " · " : "the only posture in play · ") +
        "turn " + ((empire.lastDecision && empire.lastDecision.turn) || state.turn)
    }));
  }
  /* What it can see at its own border: a power watching a fleet one lane out
     patrols and fortifies, which is why the odds above move the way they do. */
  const border = getEmpireThreat(empire);
  if (border.power > 0) {
    parts.push(breakdownRow("Border watch",
      Math.round(border.power) + " hostile power", {
        amountClass: border.ratio >= 0.7 ? "text-bad" : "",
        sub: (border.distance === 0 ? "Inside its home sector" : "One lane from its home") +
          " · counterweight " + Math.round(border.ratio * 100) + "%"
      }));
  }
  /* Who it blames for the hulls it has lost. This is the memory the raid and
     war rolls read, so the player can see why a power will not let go. */
  const grudgeLabel = getEmpireGrudgeLabel(empire);
  if (grudgeLabel) {
    parts.push(breakdownRow("Grudge", grudgeLabel, { amountClass: "text-bad" }));
  }
  parts.push(breakdownRow("Current action", "Turn " + (empire.lastActionTurn || 1), {
    sub: getEmpireActionLabel(empire)
  }));
  /* The standing with the player is not repeated here: the DIPLOMACY section
     below owns it, with the opinion that moves it and the actions it allows.
     Wars against other powers, and the campaign this one is running. Only
     met powers are named, so the dossier never publishes a first contact. */
  const foreignWars = getEmpireEnemies(empire).filter(function (other) {
    return other.id !== "player" && other.met;
  });
  if (foreignWars.length) {
    /* The oldest war, not the newest: the row should read like a state of
       affairs rather than a notification. */
    const since = foreignWars.reduce(function (oldest, other) {
      const relation = getEmpireRelation(empire, other.id);
      const turn = relation && typeof relation.sinceTurn === "number" ? relation.sinceTurn : 1;
      return oldest == null || turn < oldest ? turn : oldest;
    }, null);
    parts.push(breakdownRow("Foreign wars", foreignWars.map(function (other) {
      return other.name;
    }).join(", "), {
      amountClass: "text-bad",
      sub: "At war since turn " + (since == null ? 1 : since) + " · " +
        (foreignWars.length === 1 ? "one other power" : foreignWars.length + " other powers")
    }));
  }
  const campaign = getEmpireCampaign(empire);
  if (campaign) {
    const enemy = campaign.enemyId === "player" ? getPlayerEmpire() : getEmpire(campaign.enemyId);
    let enemyLabel = "an unknown power";
    if (enemy) enemyLabel = enemy.met === false ? "an uncharted power" : enemy.name;
    parts.push(breakdownRow("Campaign", "Pressing " + enemyLabel, {
      sub: "Since turn " + campaign.sinceTurn + " · " + campaign.taken +
        (campaign.taken === 1 ? " world taken" : " worlds taken") +
        (campaign.lost ? " · " + campaign.lost + " lost" : "")
    }));
  }
  if (sieges.length) {
    const firstSiege = sieges[0].info || {};
    const firstLoot = firstSiege.loot || {};
    const doomed = firstSiege.attrition && !firstSiege.attrition.done
      ? firstSiege.attrition.building
      : null;
    const sub = sieges.length === 1
      ? (firstSiege.decaying
          ? "Fading · the besiegers have left"
          : "Falls in " + (firstSiege.turnsLeft || 0) + "T" +
            (firstLoot.minerals ? " · −" + firstLoot.minerals + " ⛏/T" : "") +
            (firstLoot.stability ? " · −" + firstLoot.stability + " STAB/T" : "") +
            (doomed ? " · " + doomed + " burns" : ""))
      : "Several of your colonies are under siege";
    parts.push(breakdownRow("Pressing", sieges.map(function (entry) {
      return entry.system.name;
    }).join(", "), {
      amountClass: "text-bad",
      sub: sub
    }));
  }
  /* Meeting an empire does not chart its home sector. The dossier keeps the
     home sector's name and colony count behind the same fog as the map. */
  const homeCharted = !!home && sectorHasCharts(home);
  parts.push(breakdownRow("Home sector", home && isSectorNameKnown(home) ? home.name : "Unknown", {
    sub: home
      ? getSectorRingLabel(home) + (homeCharted ? " · " + getSectorColonyCount(home.id) + " player colonies" : "")
      : ""
  }));
  parts.push("</div>");

  /* Diplomacy: what the player can do about this power, and what it would take
     for the answer to be yes. The buttons are the only place a treaty is
     signed, and the reasons are the same clauses the AI logs. */
  parts.push('<div class="sheet-section"><h3>DIPLOMACY</h3>');
  parts.push(breakdownRow("Standing", stanceLabel, {
    amountClass: relation.stance === "war" ? "text-bad" : relation.stance === "ally" ? "text-good" : "",
    sub: "Since turn " + (ceasefire ? ceasefire.sinceTurn : relation.sinceTurn)
  }));
  const allThreshold = getAllianceOpinionThreshold(empire);
  parts.push(breakdownRow("Opinion", (relation.opinion > 0 ? "+" : "") + relation.opinion, {
    amountClass: relation.opinion >= allThreshold ? "text-good" : relation.opinion <= 0 ? "text-bad" : "",
    sub: getOpinionTrendLabel(empire)
  }));
  if (relation.stance === "neutral") {
    parts.push(breakdownRow("Alliance needs", allThreshold + " goodwill", {
      amountClass: relation.opinion >= allThreshold ? "text-good" : "",
      sub: relation.opinion >= allThreshold
        ? "This power would sign today."
        : "Short by " + (allThreshold - relation.opinion) + " · it grows with time and a shared enemy."
    }));
  }
  if (relation.stance === "war") {
    parts.push(breakdownRow("War weariness", Math.round(getEmpireWarWeariness(empire) * 100) + "%", {
      amountClass: getEmpireWarWeariness(empire) >= 0.5 ? "text-good" : "",
      sub: "Losses, and a campaign that is not going anywhere"
    }));
  }
  const pendingOffer = getPendingOfferBetween("player", empire.id);
  const lastAnswer = getLastOfferAnswer(empire.id);
  const lastAnswerReason = lastAnswer && lastAnswer.reason ? getOfferReasonLine(lastAnswer.reason) : "";
  if (!pendingOffer && lastAnswer) {
    parts.push(breakdownRow("Last answer",
      getOfferKindLabel(lastAnswer.kind).toUpperCase() + " · " +
        (lastAnswer.accepted ? "ACCEPTED" : lastAnswer.expired ? "EXPIRED" : "REFUSED"), {
        sub: "turn " + lastAnswer.turn +
          (lastAnswerReason ? " · " + lastAnswerReason : "")
      }));
  }
  const diploActions = [];
  if (!isDiplomacyEnabled()) {
    parts.push(breakdownRow("Diplomacy", "SWITCHED OFF", { sub: "CONFIG.diplomacy.enabled is false for this run." }));
  } else if (breaking) {
    parts.push('<div class="diplo-confirm">' +
      '<b>BREAK THE CEASEFIRE?</b>' +
      '<span>War resumes at once and its opinion of you falls.</span>' +
      '<button class="primary-btn danger" type="button" data-diplo-action="confirm-break-ceasefire:' +
        empire.id + '">YES, DECLARE WAR</button>' +
      '<button class="secondary-btn" type="button" data-diplo-action="cancel-break-ceasefire:' +
        empire.id + '">KEEP THE PEACE</button>' +
      '</div>');
  } else if (pendingOffer) {
    const outgoing = pendingOffer.fromId === "player";
    parts.push(breakdownRow(outgoing ? "Your offer" : "Their offer",
      getOfferKindLabel(pendingOffer.kind).toUpperCase(), {
        sub: (outgoing ? "Waiting for an answer · " : "") + "expires turn " + pendingOffer.expiresTurn +
          (getOfferTermsLabel(pendingOffer) ? " · " + getOfferTermsLabel(pendingOffer) : "")
      }));
    if (outgoing) {
      diploActions.push('<button class="secondary-btn" type="button" data-diplo-action="withdraw:' +
        pendingOffer.id + '">WITHDRAW OFFER</button>');
    } else {
      diploActions.push('<button class="primary-btn" type="button" data-diplo-answer="' +
        pendingOffer.id + ':accept">ACCEPT</button>');
      diploActions.push('<button class="secondary-btn" type="button" data-diplo-answer="' +
        pendingOffer.id + ':decline">DECLINE</button>');
    }
  } else if (relation.stance === "war") {
    diploActions.push('<button class="primary-btn" type="button" data-diplo-action="peace:' +
      empire.id + '">OFFER CEASEFIRE</button>');
  } else if (relation.stance === "neutral") {
    diploActions.push('<button class="primary-btn" type="button" data-diplo-action="alliance:' +
      empire.id + '"' + (relation.opinion >= allThreshold ? "" : " disabled") + '>OFFER ALLIANCE</button>');
    if (ceasefire && !hasNonAggressionPact(empire)) {
      diploActions.push('<button class="secondary-btn danger" type="button" data-diplo-action="break-ceasefire:' +
        empire.id + '">BREAK CEASEFIRE</button>');
    }
  } else if (relation.stance === "ally") {
    diploActions.push('<button class="secondary-btn danger" type="button" data-diplo-action="break:' +
      empire.id + '">BREAK ALLIANCE</button>');
  }
  if (diploActions.length) parts.push('<div class="sheet-action-row">' + diploActions.join("") + "</div>");
  parts.push("</div>");

  /* Treaties and the barter table sit right under the standing they depend
     on: paper needs goodwill, and a price needs a power that will talk. */
  parts.push(treatiesSectionHTML(empire, relation));
  parts.push(exchangeSectionHTML(empire));

  parts.push('<div class="sheet-section"><h3>FORCES</h3>');
  parts.push(breakdownRow("Fleet power", String(power), { amountClass: empire.ring >= 3 ? "text-bad" : "" }));
  parts.push(breakdownRow("Hulls", fleet + " / " + empire.fleetCap, {
    sub: getFleetCompositionText(getEmpireShips(empire)) || "No hulls in service"
  }));
  parts.push(breakdownRow("Strongholds",
    strongholds + (strongholds === 1 ? " online" : " online") +
      (strongholdsBuilding ? " · " + strongholdsBuilding + " building" : ""), {
    sub: strongholds === 1 ? "Static R2 platform" : "Static R2 platforms"
  }));
  /* Yards and gates are the works added with the industry pass: a yard is
     where its hulls are laid down and repaired, a gate is the corridor that
     extends its raid reach by one lane. Both are shown only once it has one,
     so a young power's dossier stays short. */
  const ports = getEmpireSpaceports(empire);
  const gates = getEmpireGates(empire);
  const onlinePorts = ports.filter(function (entry) { return !entry.structure.underConstruction; }).length;
  const onlineGates = gates.filter(function (entry) { return !entry.structure.underConstruction; }).length;
  if (ports.length || gates.length) {
    const worksBits = [];
    if (ports.length) worksBits.push(onlinePorts + " yard" + (onlinePorts === 1 ? "" : "s") +
      (ports.length > onlinePorts ? " · " + (ports.length - onlinePorts) + " building" : ""));
    if (gates.length) worksBits.push(onlineGates + " gate" + (onlineGates === 1 ? "" : "s") +
      (gates.length > onlineGates ? " · " + (gates.length - onlineGates) + " building" : ""));
    parts.push(breakdownRow("Orbital works", worksBits.join(" · "), {
      sub: gates.length ? "Its gate extends raid reach by one lane" : "Its yard repairs and launches hulls"
    }));
  }
  parts.push(breakdownRow("Colonies", colonies + " / " + empire.colonyCap, {}));
  parts.push(breakdownRow("Reserve", empire.minerals + " ⛏", { sub: "Abstracted AI stockpile" }));
  parts.push("</div>");

  parts.push('<div class="sheet-section"><h3>INTELLIGENCE</h3>');
  parts.push(breakdownRow("Contacted", "Turn " + (empire.discoveredTurn || state.turn), {}));
  parts.push(breakdownRow("Dispatches filed", String(battles), {}));
  parts.push(breakdownRow("Hulls destroyed", String(empire.stats ? (empire.stats.kills || 0) : 0), {}));
  parts.push(breakdownRow("Losses", String(empire.stats ? empire.stats.losses : 0), {}));
  parts.push(breakdownRow("Raids launched", String(empire.stats ? empire.stats.raids : 0), {}));
  parts.push(breakdownRow("Hulls laid down", String(empire.stats ? empire.stats.shipsBuilt : 0), {}));
  parts.push(breakdownRow("Colonies captured", String(empire.stats ? (empire.stats.coloniesCaptured || 0) : 0), {}));
  parts.push(breakdownRow("Colonies lost", String(empire.stats ? (empire.stats.coloniesLost || 0) : 0), {}));
  parts.push("</div>");

  parts.push('<div class="sheet-section"><h3>DOCTRINE</h3>');
  parts.push(breakdownRow(archetype.name, "×" + empire.aggression.toFixed(2) + " aggression", {
    sub: archetype.blurb
  }));
  parts.push(breakdownRow("Difficulty position", getRivalTierLabel(empire), {
    sub: "Rivals near the core field smaller fleets; rim powers are strongest."
  }));
  parts.push("</div>");

  parts.push(
    '<p class="sheet-note">Rival colonies are claimed systems and cannot be colonised, but they can be taken by siege: hold a colony hex with your fleet while no rival patrol or stronghold covers it and the world falls to you. A raid is the opening of a siege. The same rule runs against your own colonies, so a patrol or stronghold over a colony hex lifts an attack outright. Rival powers also fight each other: a declaration opens a campaign against a neighbouring world, and a war that takes nothing for long enough ends in peace. A power with no colonies left drops out of the war — its surviving hulls hold their ground and its wars lapse.</p>'
  );
  return parts.join("");
}

/* Energy and minerals are local ledgers; influence is the empire's shared
   stockpile. Research is a flow, so its sheet reports the points invested in
   the active project rather than a treasury. The sheet always says which
   scope it shows. */
function resourceSheetHTML(type) {
  const globalEcon = getEconomy();
  const meta = RESOURCE_META[type];
  const isEnergy = type === "energy";
  const isMinerals = type === "minerals";
  const isLocal = isEnergy || isMinerals;
  const isResearch = type === "research";
  const sector = isLocal ? getCurrentSector() : null;
  const econ = isLocal ? (sector ? getSectorEconomy(sector.id) : null) : globalEcon;
  const value = isLocal
    ? (sector ? getSectorStock(sector.id, type) : 0)
    : isResearch ? getActiveResearchProgressPoints() : state.resources[type];
  const delta = isLocal ? (econ ? econ.net[type] : 0) : globalEcon.income[type];
  const deltaClass = isResearch && delta > 0 && !state.tech.active
    ? "text-bad"
    : signedClass(delta);
  const parts = [];

  parts.push(
    '<div class="sheet-summary">' +
      '<span class="big-icon" aria-hidden="true">' + meta.icon + "</span>" +
      '<span class="big-value">' + formatAmount(value) + "</span>" +
      '<span class="big-delta ' + deltaClass + '">' + formatSigned(delta) + " / TURN</span>" +
    "</div>"
  );

  if (isLocal) {
    parts.push(
      '<p class="sheet-scope">SECTOR LEDGER · <b>' + (sector ? sector.name.toUpperCase() : "NO SECTOR") +
      "</b> · stored and spent locally</p>"
    );
  } else if (isResearch) {
    const active = state.tech.active ? TECHS[state.tech.active] : null;
    parts.push(
      '<p class="sheet-scope">' + (active
        ? "ACTIVE PROJECT · <b>" + active.name.toUpperCase() + "</b> · never banked"
        : "NO ACTIVE PROJECT · SCIENCE IS LOST · never banked") + "</p>"
    );
  } else {
    parts.push('<p class="sheet-scope">EMPIRE-WIDE STOCKPILE · every sector contributes</p>');
  }

  parts.push('<div class="sheet-section"><h3>INCOME SOURCES</h3>');
  const sourceList = (econ && econ.sources[type]) || [];
  if (sourceList.length) {
    sourceList.forEach(function (source) {
      parts.push(signedBreakdownRow(source.label, source.amount, source.sub));
    });
  } else {
    parts.push(breakdownRow("No active production", "0", {}));
  }
  parts.push("</div>");

  const mods = (econ && econ.mods[type]) || [];
  if (mods.length) {
    parts.push('<div class="sheet-section"><h3>EMPIRE MODIFIERS</h3>');
    mods.forEach(function (mod) {
      parts.push(
        breakdownRow(
          mod.label,
          formatMultiplier(mod.mult),
          { className: "multiplier" }
        )
      );
    });
    parts.push("</div>");
  }

  if (isLocal && econ) {
    parts.push('<div class="sheet-section"><h3>SECTOR UPKEEP</h3>');
    const upkeepItems = (isEnergy ? econ.upkeepItems : econ.mineralUpkeepItems) || [];
    if (upkeepItems.length) {
      upkeepItems.forEach(function (item) {
        parts.push(signedBreakdownRow((isEnergy ? "⚡ " : "⛏ ") + item.label, -item.amount, item.sub));
      });
    } else {
      parts.push(breakdownRow("No upkeep", "0", {}));
    }
    parts.push("</div>");
  }

  if (isLocal && econ) {
    const flow = econ.trade || { in: { energy: 0, minerals: 0 }, out: { energy: 0, minerals: 0 }, entries: [] };
    const blocked = getSectorTrades().filter(function (route) {
      return route.sourceSectorId === (sector ? sector.id : null) &&
        (route.status === "no-gate" || route.status === "out-of-reach");
    });
    parts.push('<div class="sheet-section"><h3>GATE TRADE</h3>');
    if (flow.entries.length) {
      flow.entries.forEach(function (route) {
        const outbound = route.sourceSectorId === (sector ? sector.id : null);
        const other = outbound ? route.targetSector : route.sourceSector;
        parts.push(
          breakdownRow(
            (outbound ? "Outbound → " : "Inbound ← ") + (other ? other.name : "unknown"),
            "⚡" + route.energy + " ⛏" + route.minerals,
            { sub: route.hops + (route.hops === 1 ? " hop" : " hops") + " · per turn" }
          )
        );
      });
    } else {
      parts.push(breakdownRow("No gate trade", "0", { sub: "Trading centers move resources between sectors." }));
    }
    blocked.forEach(function (route) {
      const other = route.targetSector ? route.targetSector.name : "no destination";
      parts.push(
        breakdownRow(
          "Blocked → " + other,
          getTradeStatusLabel(route),
          { amountClass: "text-bad", sub: route.reason || "" }
        )
      );
    });
    parts.push("</div>");
  }

  if (isMinerals && econ && econ.strategic) {
    parts.push('<div class="sheet-section"><h3>STRATEGIC MINERALS</h3>' +
      strategicMineralRowsHTML(econ.strategic) +
    "</div>");
  }

  if (isEnergy) {
    const net = econ ? econ.net.energy : 0;
    parts.push(
      breakdownRow(
        "NET ENERGY / TURN",
        formatSigned(net),
        { className: "total" + (net < 0 ? " negative" : ""), amountClass: signedClass(net) }
      )
    );
  } else if (isMinerals) {
    const net = econ ? econ.net.minerals : 0;
    parts.push(
      breakdownRow(
        "NET MINERALS / TURN",
        formatSigned(net),
        { className: "total" + (net < 0 ? " negative" : ""), amountClass: signedClass(net) }
      )
    );
  } else {
    parts.push(
      breakdownRow(
        "TOTAL / TURN",
        formatSigned(globalEcon.income[type]),
        { className: "total", amountClass: signedClass(globalEcon.income[type]) }
      )
    );
  }

  if (isEnergy) {
    parts.push('<p class="sheet-note">Energy is local to ' + (sector ? sector.name : "this sector") +
      '. Population maintenance is paid first and can never overdraw the ledger: the colony buys what the stock covers and loses fulfillment instead. Infrastructure upkeep (colony overhead, completed buildings, online orbitals, the research directorate) is paid from what remains; a sector that cannot cover that bill loses 2 stability that turn. Production happens at the start of each new turn.</p>');
  } else if (isMinerals) {
    parts.push('<p class="sheet-note">Minerals are local to ' + (sector ? sector.name : "this sector") +
      '. Population no longer draws a housing investment from this ledger: housing is built in the population menu and costs minerals only when a block is ordered. Building, ship, structure and colonisation costs are paid from the sector where the work happens. A frontier world must be supplied by a trading center. Raids loot and battles salvage in the sector they happen in.</p>');
  } else if (isResearch) {
    if (state.tech.active) {
      parts.push('<p class="sheet-note">Science is empire-wide and produced every turn. It is invested into ' + TECHS[state.tech.active].name + ' at once and never banked; the number above is the points already invested, not a treasury. Points left when the project completes flow into the next queued project. This project draws ' + getTechEnergyUpkeep(state.tech.active) + ' energy upkeep from the capital sector each turn.</p>');
    } else {
      parts.push('<p class="sheet-note">Science is empire-wide and produced every turn. It is not banked: a turn with no active project loses its science. Start a technology to spend it; an active project draws energy upkeep from the capital sector each turn.</p>');
    }
  } else {
    parts.push('<p class="sheet-note">Influence is empire-wide: every sector contributes to the same stockpile. It is the scarce expansion currency: colonizing costs 3. Base income is only +1 per turn; ethics, events, Embassies and the Diplomacy Network add more.</p>');
  }

  return parts.join("");
}

function stabilitySheetHTML() {
  const cfg = getStabilityConfig();
  const deficitSectors = getSectorsInDeficit();
  const projection = getStabilityProjection(null, deficitSectors.length > 0);
  const current = projection.current;
  const low = current < cfg.lowThreshold;
  const change = projection.next - current;
  const trend = low ? "UNREST" : change > 0.05 ? "RISING" : change < -0.05 ? "FALLING" : "STABLE";
  const trendClass = low || change < -0.05 ? "text-bad" : "text-good";
  const targetText = projection.target === null ? null : formatAmount(projection.target);
  const parts = [];

  parts.push(
    '<div class="sheet-summary">' +
      '<span class="big-icon" aria-hidden="true">⚖</span>' +
      '<span class="big-value">' + formatStability(current) + "</span>" +
      '<span class="big-delta ' + trendClass + '">' + trend + "</span>" +
    "</div>"
  );

  const unrestChance = getUnrestChance(current);
  const unrestState = state.events || {};
  const lastUnrest = unrestState.lastUnrestId ? getUnrestEventById(unrestState.lastUnrestId) : null;
  parts.push('<div class="sheet-section"><h3>STABILITY EFFECTS</h3>');
  parts.push(breakdownRow("Unrest chance", formatAmount(unrestChance * 100) + "% / turn", {
    sub: "0% at 100 · rises as the bar falls",
    amountClass: unrestChance >= 0.3 ? "text-bad" : unrestChance >= 0.12 ? "text-gold" : ""
  }));
  parts.push(breakdownRow("Last unrest", lastUnrest ? "Turn " + unrestState.lastUnrestTurn : "None yet", {
    sub: lastUnrest
      ? lastUnrest.title + (unrestState.lastUnrestColony ? " · " + unrestState.lastUnrestColony : "")
      : "No civil disorder has broken out"
  }));
  parts.push(breakdownRow("At 0", "Rebellion — game over", {}));
  parts.push("</div>");

  parts.push('<div class="sheet-section"><h3>EMPIRE MOOD</h3>');
  parts.push(breakdownRow("Colony happiness H̄", targetText === null ? "—" : targetText + "%", {
    sub: targetText === null
      ? "No colony population, so the bar holds its value"
      : "Weighted over " + projection.targetPopulation + " " + (projection.targetPopulation === 1 ? "person" : "people") +
        " in " + projection.targetColonies + (projection.targetColonies === 1 ? " colony" : " colonies")
  }));
  parts.push(signedBreakdownRow(
    "Drag toward H̄",
    projection.blend - current,
    targetText === null
      ? "No colonies to pull the average"
      : cfg.drag.toFixed(1) + " × " + formatAmount(current) + " + " + cfg.weight.toFixed(1) + " × " + targetText + " = " + formatAmount(projection.blend)
  ));
  const deficitSub = deficitSectors.length
    ? "Short on infrastructure upkeep: " + deficitSectors.map(function (sector) { return sector.name; }).join(", ")
    : "Every sector covered its infrastructure upkeep";
  parts.push(signedBreakdownRow("Infrastructure shortfall", -projection.penalty, deficitSub));
  parts.push(breakdownRow("Next turn", formatAmount(projection.next), {
    className: "total",
    amountClass: change > 0.05 ? "text-good" : change < -0.05 ? "text-bad" : "",
    sub: projection.penalty > 0
      ? "After the " + projection.penalty + " point penalty · before raids and battles"
      : "Before this turn's raids and battles"
  }));
  parts.push("</div>");

  if (projection.contributions.length) {
    parts.push('<div class="sheet-section"><h3>COLONY PRESSURE</h3>');
    const sorted = projection.contributions.slice().sort(function (a, b) {
      return b.population - a.population;
    });
    sorted.forEach(function (entry) {
      parts.push(breakdownRow(entry.name || "Colony", formatStability(entry.happiness) + "%", {
        sub: entry.population + (entry.population === 1 ? " person" : " people") +
          " · " + Math.round(entry.share * 100) + "% of the weight"
      }));
    });
    parts.push("</div>");
  }

  parts.push('<p class="sheet-note">Stability is a moving average, not an independent clock. Each turn the bar keeps ' +
    Math.round(cfg.drag * 100) + '% of its value and takes ' + Math.round(cfg.weight * 100) +
    '% of H̄, the happiness of every colony weighted by its population: a 20-person world pulls four times as hard as a 5-person one. ' +
    'Event choices, raids and an unpaid infrastructure bill are applied on top, so a shock fades over the following turns. ' +
    'Low stability does not touch production: at the end of each turn it rolls for a civil-unrest card — a riot, strike or protest that asks for a response — with a chance of 0% at 100 and rising as the bar falls. At 0 the run ends in rebellion.</p>');
  return parts.join("");
}

function buildSheetHTML(system, slotIndex) {
  const currentMinerals = getSectorStock(system.sectorId, "minerals");
  const sector = getSector(system.sectorId);
  const workforce = getWorkforcePlan(system);
  const parts = [];
  parts.push(
    '<div class="sheet-section-head"><h3>CONSTRUCTION</h3>' +
      infoDisclosureHTML("Construction", infoConstructionText()) +
    "</div>" +
    '<div class="buildings-summary">' +
      '<span class="population-chip">⛏ ' + formatAmount(currentMinerals) + "</span>" +
      '<span class="population-chip">👥 ' + workforce.population + "</span>" +
      '<span class="population-chip">👷 ' + workforce.jobsStaffed + "/" + workforce.jobsTotal + "</span>" +
      '<span class="population-chip">👤 ' + workforce.availableWorkers + "</span>" +
    "</div>"
  );
  parts.push('<div class="build-list">');
  BUILDING_ORDER.forEach(function (type) {
    const def = BUILDINGS[type];
    const cost = def.cost.minerals;
    /* New construction opens at the highest unlocked level this colony can
       already crew. A building that predates the tech keeps its old level
       until it is refitted from its slot. */
    const unlockedLevel = getBuildingUnlockedLevel(type);
    const buildLevel = getBuildingBuildLevel(system, type);
    const buildTurns = getBuildingBuildTurns(type, buildLevel);
    const workers = getBuildingWorkers(type, buildLevel);
    const minPopulation = getBuildingMinPopulation(type, buildLevel);
    const canAfford = currentMinerals >= cost;
    const short = Math.max(0, cost - currentMinerals);
    const crewNow = workforce.availableWorkers;
    const workforceLine = workers > 0
      ? ("needs " + workers + (workers === 1 ? " worker" : " workers") +
         (minPopulation ? " · colony " + minPopulation + "+" : "") +
         (crewNow >= workers ? " · crew ready" : " · " + crewNow + " free now"))
      : "needs no workers";
    const levelName = getBuildingLevelName(type, buildLevel);
    const levelLine = " · builds at LVL " + buildLevel +
      (levelName ? " (" + levelName + ")" : "") +
      (buildLevel < unlockedLevel ? " · colony cap LVL " + buildLevel + " of " + unlockedLevel : "");
    parts.push(
      '<button class="build-option ' + (canAfford ? "" : "short") + '" data-build="' + type + '"' + (canAfford ? "" : " disabled") + ">" +
        '<span class="b-emoji" aria-hidden="true">' + def.emoji + "</span>" +
        '<span class="b-main">' +
          '<span class="b-name">' + def.name + "</span>" +
          '<span class="b-yield">' + buildingYieldText(type, buildLevel) + "</span>" +
          '<span class="b-yield">' + def.desc + " · " + workforceLine + " · " + formatConstructionTurns(buildTurns) + levelLine + "</span>" +
        "</span>" +
        '<span class="b-cost">' + cost + " ⛏" +
          "<small>" + (canAfford ? "CONSTRUCT" : "NEED " + short + " MORE") + "</small>" +
        "</span>" +
      "</button>"
    );
  });
  parts.push("</div>");
  parts.push(
    '<p class="sheet-note">A new production building opens at the highest unlocked level this colony can already crew, or level 1 when the colony is below every gate. ' +
    "A higher researched level stays unlocked and can be refitted from the slot once the colony grows.</p>"
  );
  parts.push(
    '<p class="sheet-note">Paid from ' + (sector ? sector.name : "this sector") +
    " and timed from the moment you order it. Minerals are local; move them with a trading center.</p>"
  );
  parts.push(
    '<div class="sheet-action-row">' +
      '<button class="secondary-btn" type="button" data-build-back>BACK TO BUILDINGS</button>' +
    "</div>"
  );
  return parts.join("");
}

/* ---------- population / maintenance menu ---------- */

/* The one standing policy stepper. The value is a percentage of the full
   energy requirement; the sub-line reports the actual energy that share buys
   at this colony's population. Housing is not a percentage any more. */
function maintenanceRow(system, axis, report) {
  const percent = report.request.energyPercent;
  const required = report.energyRequired;
  const spent = report.energySpent;
  const minusReason = getColonyMaintenanceChangeReason(system, axis, -1);
  const plusReason = getColonyMaintenanceChangeReason(system, axis, 1);
  const sub = percent + "% · " + formatEconomic(spent) + "/" + formatEconomic(required) + " ⚡ supplied";
  return (
    '<div class="upkeep-row">' +
      '<span class="upkeep-icon" aria-hidden="true">⚡</span>' +
      '<span class="upkeep-label">MAINTENANCE<small>' + sub + "</small></span>" +
      '<span class="upkeep-stepper">' +
        '<button type="button" class="upkeep-step" data-pop-upkeep="' + axis + ':-1"' +
          (minusReason ? ' disabled title="' + minusReason + '" aria-label="Decrease energy maintenance"' : ' aria-label="Decrease energy maintenance"') +
          ">−</button>" +
        '<b class="upkeep-step-value">' + percent + "%</b>" +
        '<button type="button" class="upkeep-step" data-pop-upkeep="' + axis + ':1"' +
          (plusReason ? ' disabled title="' + plusReason + '" aria-label="Increase energy maintenance"' : ' aria-label="Increase energy maintenance"') +
          ">+</button>" +
      "</span>" +
    "</div>"
  );
}

/* The automatic crew strategy selector: two config-driven buttons plus the
   active rule. The colony sheet owns the click; this helper only renders it. */
function workerStrategyHTML(workforce, cfg) {
  const strategies = cfg.workerStrategies || [];
  const active = workforce.strategy;
  const current = strategies.find(function (entry) { return entry.id === active; });
  const buttons = strategies.map(function (entry) {
    const selected = entry.id === active;
    return '<button type="button" class="strategy-btn' + (selected ? " active" : "") +
      '" data-worker-strategy="' + entry.id + '" aria-pressed="' + (selected ? "true" : "false") + '">' +
      entry.label + "</button>";
  }).join("");
  return '<div class="worker-strategy">' +
    '<div class="worker-strategy-head"><span class="worker-strategy-title">AUTO CREW ORDER</span>' +
      '<span class="worker-strategy-value">' + (current ? current.label : String(active || "")) + "</span></div>" +
    '<div class="worker-strategy-options">' + buttons + "</div>" +
    (workforce.hasOrders ? '<span class="strategy-note">CREW POSTS ARE PINNED</span>' : "") +
  "</div>";
}

/* ---------- population buildings in the menu ---------- */

/* The region viewer's position is UI state, not colony state: moving the
   window must not dirty a save. It is kept on the sheet's colony so a
   building order or an unlock repaints without jumping back to the origin. */
function getPopulationRegionView(system) {
  if (!state || !state.ui || !system) return { x: 0, y: 0 };
  let view = state.ui.populationRegionView;
  if (!view || typeof view !== "object" || view.systemId !== system.id) {
    view = { systemId: system.id, x: 0, y: 0 };
    state.ui.populationRegionView = view;
  }
  view.x = Math.round(Number(view.x) || 0);
  view.y = Math.round(Number(view.y) || 0);
  return view;
}

function setPopulationRegionView(system, x, y) {
  if (!state || !state.ui || !system) return null;
  const view = {
    systemId: system.id,
    x: Math.round(Number(x) || 0),
    y: Math.round(Number(y) || 0)
  };
  state.ui.populationRegionView = view;
  return view;
}

/* One tile in the population grid. An empty block opens the population build
   sheet, a completed block reports its region-modified housing and its own
   growth chance, and a site shows the construction stripe. */
function populationBlockTileHTML(system, block, index, growthEntry) {
  const region = getPopulationBlockRegion(system, index);
  const regionBonus = region ? getPopulationRegionTypeEffectText(region.type) : "";
  if (!block) {
    return (
      '<button class="housing-block empty" type="button" data-housing-slot="' + index + '"' +
        ' aria-label="Build in population block ' + (index + 1) + '"' +
        (regionBonus ? ' title="Region bonus: ' + regionBonus + '"' : "") + '>' +
        '<span class="hb-emoji" aria-hidden="true">＋</span>' +
        '<span class="hb-main">' +
          '<span class="hb-name">Empty block</span>' +
          '<span class="hb-meta">Housing or specialists</span>' +
          '<span class="hb-state">TAP TO BUILD</span>' +
        '</span>' +
        '<span class="hb-chevron" aria-hidden="true">›</span>' +
      '</button>'
    );
  }
  const def = getPopulationBuildingDef(block.type);
  if (!def) return "";
  const yieldText = populationBuildingYieldText(block.type, system, index);
  if (block.underConstruction) {
    return (
      '<div class="housing-block construction">' +
        '<span class="hb-emoji" aria-hidden="true">' + def.emoji + '</span>' +
        '<span class="hb-main">' +
          '<span class="hb-name">' + def.name + '</span>' +
          '<span class="hb-meta">' + yieldText + '</span>' +
          '<span class="hb-state">UNDER CONSTRUCTION · ' + formatConstructionEta(block) + '</span>' +
          '<span class="construction-stripes"><span></span></span>' +
        '</span>' +
        '<span class="hb-chevron" aria-hidden="true">◌</span>' +
      '</div>'
    );
  }
  const housing = getPopulationBlockHousing(system, index);
  const happiness = getPopulationBlockHappiness(system, index);
  const growthText = growthEntry && housing ? populationBlockGrowthText(growthEntry) : "";
  const stateParts = ["ONLINE"];
  const trainingEffort = getTrainingEffortForBuilding(block.type);
  if (trainingEffort) stateParts.push("+" + formatAmount(trainingEffort) + " TRAIN");
  if (happiness) stateParts.push("+" + formatAmount(happiness) + " HAPPY");
  if (growthText) stateParts.push(growthText);
  /* Only name a special terrain when it actually changes this block's output;
     plain is the baseline and is already named in the region header. */
  const terrainApplied = region && region.type !== "plain" && (
    getPopulationRegionHousingMultiplier(region, block.type) > 1 ||
    getPopulationRegionHappinessMultiplier(region, block.type) > 1
  );
  if (terrainApplied) stateParts.push(getPopulationRegionTypeDef(region.type).label.toUpperCase());
  return (
    '<div class="housing-block">' +
      '<span class="hb-emoji" aria-hidden="true">' + def.emoji + '</span>' +
      '<span class="hb-main">' +
        '<span class="hb-name">' + def.name + '</span>' +
        '<span class="hb-meta">' + yieldText + '</span>' +
        '<span class="hb-state">' + stateParts.join(" · ") + '</span>' +
      '</span>' +
      '<span class="hb-chevron" aria-hidden="true">·</span>' +
    '</div>'
  );
}

/* The grid is always exactly one region: four blocks in two columns. */
function populationBlockGridHTML(system, report, regionBlocks, baseIndex) {
  const blocks = regionBlocks || getPopulationRegionBlocks(system, 0, 0);
  const start = typeof baseIndex === "number" ? baseIndex : 0;
  const byIndex = {};
  (report.populationBlocks || []).forEach(function (entry) { byIndex[entry.index] = entry; });
  return '<div class="housing-grid">' +
    blocks.map(function (block, local) {
      const index = start + local;
      return populationBlockTileHTML(system, block, index, byIndex[index]);
    }).join("") +
  '</div>';
}

function populationRegionLockedTileHTML() {
  return '<div class="housing-block locked">' +
    '<span class="hb-emoji" aria-hidden="true">🔒</span>' +
    '<span class="hb-main">' +
      '<span class="hb-name">Locked block</span>' +
      '<span class="hb-meta">Open this region to use it</span>' +
      '<span class="hb-state">REGION LOCKED</span>' +
    '</span>' +
    '<span class="hb-chevron" aria-hidden="true">·</span>' +
  '</div>';
}

function populationRegionNavButtonHTML(system, view, dx, dy, arrow) {
  const x = view.x + dx;
  const y = view.y + dy;
  const region = getPopulationRegion(system, x, y);
  const def = getPopulationRegionTypeDef(region.type);
  const cost = getPopulationRegionUnlockCost(system, x, y);
  const status = region.unlocked ? "open" : cost.minerals + " minerals to unlock";
  return '<button type="button" class="region-nav-btn' + (region.unlocked ? " open" : "") + '"' +
    ' data-region-step="' + dx + ':' + dy + '"' +
    ' aria-label="View region ' + x + "," + y + " (" + def.label + ", " + status + ')"' +
    ' title="Region ' + x + "," + y + " · " + def.label + " · " + status + '">' +
    '<span class="rn-arrow" aria-hidden="true">' + arrow + '</span>' +
    '<span class="rn-type" aria-hidden="true">' + def.emoji + '</span>' +
    '<span class="rn-label">' + (region.unlocked ? "OPEN" : cost.minerals + " ⛏") + '</span>' +
  '</button>';
}

/* A 3 x 3 compass: the four arrows are the four scroll directions and the
   centre is the region currently on screen. */
function populationRegionCompassHTML(system, view) {
  const current = getPopulationRegion(system, view.x, view.y);
  const def = getPopulationRegionTypeDef(current.type);
  return '<div class="region-compass" role="group" aria-label="Move between population regions">' +
    '<span class="region-compass-spacer" aria-hidden="true"></span>' +
    populationRegionNavButtonHTML(system, view, 0, -1, "↑") +
    '<span class="region-compass-spacer" aria-hidden="true"></span>' +
    populationRegionNavButtonHTML(system, view, -1, 0, "←") +
    '<span class="region-compass-core" aria-hidden="true" title="Current region">' + def.emoji + '</span>' +
    populationRegionNavButtonHTML(system, view, 1, 0, "→") +
    '<span class="region-compass-spacer" aria-hidden="true"></span>' +
    populationRegionNavButtonHTML(system, view, 0, 1, "↓") +
    '<span class="region-compass-spacer" aria-hidden="true"></span>' +
  '</div>';
}

/* The whole region window: header, terrain effect, the 2 x 2 block grid (or a
   locked preview), the unlock price and the four-direction compass. */
function populationRegionPanelHTML(system, report) {
  const view = getPopulationRegionView(system);
  const region = getPopulationRegion(system, view.x, view.y);
  const unlocked = isPopulationRegionUnlocked(system, view.x, view.y);
  const typeDef = getPopulationRegionTypeDef(region.type);
  const distance = getPopulationRegionUnlockCost(system, view.x, view.y).distance;
  const effectText = getPopulationRegionTypeEffectText(region.type);
  let regionHint = "FOUR BLOCKS PER REGION";
  const parts = [];

  parts.push('<div class="region-panel" data-region-viewport role="group"' +
    ' aria-label="Population region ' + view.x + "," + view.y + " " + typeDef.label +
    (unlocked ? ", open" : ", locked") + '">');
  parts.push(
    '<div class="region-head">' +
      '<div class="region-heading">' +
        '<span class="region-coord">REGION ' + view.x + ',' + view.y + '</span>' +
        '<span class="region-type-chip region-type-' + typeDef.id + '"' +
          (typeDef.description ? ' title="' + typeDef.description + '"' : "") + '>' +
          '<span aria-hidden="true">' + typeDef.emoji + '</span>' + typeDef.label.toUpperCase() +
        '</span>' +
      '</div>' +
      '<span class="region-distance">' + (distance === 0 ? "HOME" : "DIST " + distance) + '</span>' +
    '</div>' +
    '<div class="region-effect"><b>TERRAIN</b> ' + effectText + '</div>'
  );

  if (unlocked) {
    const regionIndex = findPopulationRegionIndex(system, view.x, view.y);
    const baseIndex = regionIndex * POPULATION_REGION_BLOCKS;
    const blocks = getPopulationRegionBlocks(system, view.x, view.y);
    const used = blocks.filter(Boolean).length;
    const regionHousing = blocks.reduce(function (sum, block, local) {
      if (!block || block.underConstruction) return sum;
      return sum + getPopulationBlockHousing(system, baseIndex + local);
    }, 0);
    parts.push(populationBlockGridHTML(system, report, blocks, baseIndex));
    parts.push(
      '<div class="region-meta">' +
        '<span>' + used + ' / ' + POPULATION_REGION_BLOCKS + ' BLOCKS USED</span>' +
        '<span>' + formatAmount(regionHousing) + ' HOUSING IN THIS REGION</span>' +
      '</div>'
    );
  } else {
    const cost = getPopulationRegionUnlockCost(system, view.x, view.y);
    const reason = getPopulationRegionUnlockBlockReason(system, view.x, view.y);
    regionHint = reason && reason.indexOf("next to") !== -1
      ? "MOVE NEXT TO AN OPEN REGION"
      : "UNLOCK TO USE ITS FOUR BLOCKS";
    parts.push(
      '<div class="housing-grid region-locked-grid">' +
        populationRegionLockedTileHTML() +
        populationRegionLockedTileHTML() +
        populationRegionLockedTileHTML() +
        populationRegionLockedTileHTML() +
      '</div>' +
      '<div class="region-unlock">' +
        '<div class="region-unlock-copy">' +
          '<b>🔒 LOCKED REGION</b>' +
          '<small>' + (reason || "Open this region to use its four blocks.") + '</small>' +
        '</div>' +
        '<button type="button" class="region-unlock-btn" data-region-unlock="' + view.x + ':' + view.y + '"' +
          (reason ? ' disabled title="' + reason + '"' : "") +
        '>UNLOCK · ' + cost.minerals + ' ⛏</button>' +
      '</div>'
    );
  }

  parts.push(populationRegionCompassHTML(system, view));
  parts.push(
    '<div class="region-hint"><span>USE THE COMPASS ARROWS</span><b>' + regionHint + '</b></div>'
  );
  parts.push('</div>');
  return parts.join("");
}

/* The reason a colony cannot grow, in one short phrase. */
function populationGrowthBlockedText(report) {
  if (report.population <= 0) return "No population lives here.";
  if (report.growthBlockedBy === "blocks") return "No completed population building supplies housing, so no block can roll.";
  if (report.growthBlockedBy === "unfunded") return "No energy and too little housing: happiness is zero.";
  if (report.growthBlockedBy === "energy") return "The energy requirement is unfunded, so happiness is zero.";
  if (report.growthBlockedBy === "housing") return "Nobody is housed, so happiness is zero.";
  if (report.growthBlockedBy === "happiness") return "Happiness is zero, so growth is zero.";
  return "No expected growth this turn.";
}

/* ---------- population sheet: compact subtabs ---------- */

/* A section heading with the small info button on the right. The copy and the
   formulas live inside the disclosure, never as a paragraph on the sheet. */
function sheetSectionHeadingHTML(title, infoTitle, infoBody, extra) {
  return '<div class="sheet-section-head"><h3>' + title +
    (extra ? " " + extra : "") + "</h3>" +
    (infoTitle ? infoDisclosureHTML(infoTitle, infoBody) : "") +
  "</div>";
}

function infoDistributionText() {
  return "Every person can fill any post at the base output. A matching specialist adds its building bonus on top: Lab " +
    specialistBonusLabel("lab") + " per scientist, Mine or Power Plant " + specialistBonusLabel("mine") +
    " per engineer, Embassy " + specialistBonusLabel("embassy") + " per bureaucrat. " +
    "Population buildings grow each pool, and a specialist working outside its matching building fills the post without the bonus. " +
    "A completed Training Center adds training effort: tap WORKERS to split it across the specialist pools and retrain generic workers.";
}

function infoTrainingText() {
  const required = getTrainingEffortPerPromotion();
  const twoPointTurns = Math.max(1, Math.ceil(required / 2));
  return "Every completed Training Center adds +" + getTrainingEffortForBuilding("training") +
    " training effort each turn (the building's own trainingEffort field). " +
    "Split that effort across scientists, engineers and bureaucrats; one assigned point advances its pool once per end-turn. " +
    "At " + required + " points one generic worker becomes a specialist, so 2 points take " + twoPointTurns +
    (twoPointTurns === 1 ? " turn" : " turns") + " and 1 point takes " + required + " turns. " +
    "Effort is capacity, not a stockpile: unassigned points idle, progress never decays, and training pauses while the colony has no generic worker.";
}

function infoEdictsText() {
  const buffer = getColonyEdictHousingBuffer();
  return "An edict is a standing policy for this colony's population grid. At the end of every turn the governor orders at most one population building from this sector's minerals, or opens one neighbouring region when every open block is full. " +
    "The buying pace is shared by every policy: Conservative waits until the homes are already short, Standard projects one turn of growth and Cautious projects three. When the forecast says the colony needs room, the governor buys the smallest housing building the policy allows that covers the gap — Balanced offers the Housing Block, Industrial its Engineering School and Scientific its Academia, with the Housing Block as the fallback when a school cannot cover the gap or cannot be afforded. A school is no longer raised every turn: it waits for the pace to ask for room, so housing never stacks ahead of the population. Training Centers add no housing and are ordered whenever the training target still needs one. " +
    "Housing need = max(0, forecast population + buffer − completed housing − housing under construction). Housing buffer: " + buffer + " spare home" + (buffer === 1 ? "" : "s") + " (CONFIG.economy.edicts.housingBuffer). Manual management orders nothing, ignores the pace and leaves the training split alone. " +
    "A region opened by the governor is selected in the region viewer and confirmed at the end of the turn, exactly like a manual unlock. The governor never builds production buildings or changes crews and energy maintenance.";
}

function infoEnergyMaintenanceText() {
  const cfg = getEconomyConfig();
  return "The maintenance percentage is charged against the colony's full energy requirement, E = P^" + cfg.energyExponent +
    ". 100% satisfies happiness; energy above 100% adds a growth multiplier up to ×" + cfg.maxGrowthMultiplier +
    " at " + cfg.maxPercent + "%. The sector ledger caps the actual spend: an underfunded colony loses fulfillment and bonus instead of running a negative balance. " +
    "Housing no longer draws minerals.";
}

function infoHousingText() {
  return "Housing capacity is the sum of completed population buildings, after their region's terrain bonus. The unhoused fraction is h = max(0, population − housing) / population, and the housing happiness factor is max(0, 1 − h). " +
    "Overall happiness is F = F_max × min(1, G) × max(0, 1 − h) + theaterBonus, capped at F_max. A Theater adds flat happiness after the energy and housing factors.";
}

function infoBlocksText() {
  const cfg = getPopulationRegionConfig();
  const terrains = getPopulationRegionTypes().map(function (type) {
    return type.label + " — " + getPopulationRegionTypeEffectText(type.id);
  }).join("; ");
  return "Population blocks live on an endless grid of 2 x 2 regions. Region 0,0 is open at founding; every other region costs minerals, and the price grows exponentially with its distance from the origin: " +
    "cost = " + formatAmount(cfg.unlockBaseMinerals) + " × " + formatAmount(cfg.unlockGrowth) + " ^ (distance − 1). A new region must share an edge or a corner with an open one. " +
    "Terrain: " + terrains + ". " +
    "Housing Block +5, Academia +1 and scientists, Engineering School +2 and engineers, Schola Iuris +1 and bureaucrats, Training Center +1 training effort and no housing, Theater +10 happiness and no housing. Construction takes the building's own build time and is paid in the sector's minerals.";
}

function infoGrowthText() {
  const cfg = getEconomyConfig();
  return "Expected growth is X = P × " + (cfg.growthRate * 100).toFixed(0) + "% × happiness × energy multiplier. " +
    "Each completed population building rolls its housing share of X against its own bag of " + getPopulationBagSize() +
    " units, drawn without replacement and refilled when it adds a person. Whole expected people above 1 are guaranteed before the bag roll.";
}

function infoWorkforceText() {
  return "AUTO CREW ORDER. Round robin: share workers across every eligible facility, one at a time. Greedy: fill the earliest facility slots first. " +
    "A pinned crew (the − / + stepper on a building) always wins. Reset crews to auto to return the colony to its selected strategy. " +
    "Specialists are placed per building from the production sheet; automatic matching specialists replace common workers when auto substitution is on.";
}

function infoSpecialistsText() {
  return "A matching specialist fills its own building type first. Place a specialist on a full crew to swap out one common worker; on an understaffed crew it opens one more post. " +
    "A specialist left without a matching post can still work, but earns no bonus.";
}

function infoAutoSubstituteText() {
  return "While this building's auto substitution is on, an idle matching specialist replaces a common worker automatically. Turn it off to freeze the current crew and place specialists only by hand.";
}

function infoOutputText() {
  return "Output scales with the fraction of the crew that is staffed, then the matching-specialist multiplier applies. " +
    "A Mine working a deposit pays that mineral at the deposit's efficiency instead of its minerals line, and a Furnace pays whole recipe batches and eats their inputs. " +
    "Completed buildings pay their energy upkeep even when they have no workers or are understaffed.";
}

function infoDepositText() {
  const gate = getMineMineralMinLevel();
  return "A Mine of level " + gate + " or higher may work one planetary deposit instead of the standard minerals line. " +
    "Extraction is the Mine's output × the deposit's efficiency, so a 30% deposit pays 0.3 × output each turn. " +
    "Every colony carries only one or two deposits; a mineral with no deposit on this world cannot be selected here. " +
    "Standard minerals stay available at every level.";
}

function infoRecipeText() {
  const batches = getFurnaceBatchesPerLevel();
  return "A Furnace runs one recipe at a time. Every batch eats the recipe's raw minerals and returns the crafted mineral. " +
    "Batches per turn = " + formatAmount(batches) + " × level × crew ratio × specialist multiplier. " +
    "Whole batches are banked in the sector: a partially staffed Furnace pays every few turns. A Furnace that cannot afford a batch stalls and consumes nothing.";
}

function infoConstructionText() {
  return "Construction is paid from the sector ledger and runs for the building's own build time: production buildings 3 turns, the standard Housing Block 1 and the other population buildings 2. A building laid down at a higher level also pays the extra time for that level. A building can be laid down without free workers; it produces nothing until staffed. " +
    "New construction starts at the highest level your colony can already crew, up to what your Building techs have unlocked. A researched level above the colony's population gate stays unlocked and can be refitted later. A standing building keeps its old level and keeps producing until you refit it: the refit reaches the highest unlocked level the colony can already crew in one order, costs half the build cost per level gained, and waits the difference between the target level's build time and the current one. A higher level whose population gate is not met is deferred instead of blocking a supported intermediate level. " +
    "Minerals are local; move them with a trading center.";
}

/* Four compact pool cards. The count is the whole pool, not the assigned part;
   the workforce subtab shows the assigned/idle split. Once at least one
   Training Center is online the WORKERS card becomes the door to the training
   panel, which is where the player splits the colony's training effort. */
function specializationCardsHTML(groups, idle, training) {
  const bonus = {
    worker: "ANY POST",
    scientist: specialistBonusLabel("lab") + " LAB",
    engineer: specialistBonusLabel("mine") + " MINE",
    bureaucrat: specialistBonusLabel("embassy") + " EMBASSY"
  };
  const effort = training && training.effort ? training.effort : 0;
  const used = training && training.used ? training.used : 0;
  return '<div class="spec-grid">' +
    SPECIALIZATION_ORDER.map(function (id) {
      const def = getSpecializationDef(id);
      const count = groups[id] || 0;
      const idleCount = (idle && idle[id]) || 0;
      const trainable = id === "worker" && effort > 0;
      const bonusText = trainable ? "🎓 " + used + "/" + effort + " EFFORT · TRAIN" : bonus[id];
      const inner =
        '<span class="spec-icon" aria-hidden="true">' + def.emoji + "</span>" +
        '<span class="spec-count">' + count + "</span>" +
        '<span class="spec-name">' + def.label + "</span>" +
        '<span class="spec-bonus">' + bonusText + "</span>" +
        (idleCount > 0 ? '<span class="spec-idle">⚠ ' + idleCount + " IDLE</span>" : "");
      if (!trainable) {
        return '<div class="spec-card spec-' + id + '" title="' + def.description + '">' + inner + "</div>";
      }
      return '<button class="spec-card spec-' + id + ' trainable" type="button" data-training-toggle="1"' +
        ' aria-controls="training-panel" aria-expanded="' + (training.open ? "true" : "false") + '"' +
        ' title="' + def.description + ' Open training to split the colony training effort.">' +
        inner +
        '<span class="spec-open" aria-hidden="true">' + (training.open ? "▾" : "▸") + "</span>" +
      "</button>";
    }).join("") +
  "</div>";
}

/* ---------- training panel ---------- */

/* The panel lives in the Distribution tab, below the pool cards. The WORKERS
   card toggles it; the sheet keeps the open flag so a stepper repaint does not
   close it. */
function isTrainingPanelOpen(system) {
  const sheet = state && state.ui ? state.ui.sheet : null;
  return !!(sheet && sheet.kind === "population" && sheet.systemId === system.id && sheet.trainingOpen);
}

function trainingEtaText(slot) {
  if (slot.turns != null) return slot.turns === 1 ? "1 TURN" : slot.turns + " TURNS";
  if (slot.points > 0) return "PAUSED";
  return "IDLE";
}

function trainingRowHTML(system, slot) {
  const minusReason = getColonyTrainingChangeReason(system, slot.id, -1);
  const plusReason = getColonyTrainingChangeReason(system, slot.id, 1);
  const def = getSpecializationDef(slot.id);
  const name = def.name;
  const percent = clamp((slot.progress / Math.max(1, slot.required)) * 100, 0, 100);
  return '<div class="training-row' + (slot.points > 0 ? " active" : "") + '">' +
    '<span class="training-icon" aria-hidden="true">' + def.emoji + "</span>" +
    '<span class="training-main">' +
      '<span class="training-name">' + def.label +
        "<small>" + slot.progress + "/" + slot.required + " · " + trainingEtaText(slot) + "</small>" +
      "</span>" +
      '<span class="training-meter" role="img" aria-label="' + name + " training " +
        slot.progress + " of " + slot.required + '">' +
        '<span class="training-fill" style="width:' + percent.toFixed(1) + '%"></span>' +
      "</span>" +
      '<span class="training-meta">' + slot.points + " ASSIGNED · " + slot.count + " IN COLONY</span>" +
    "</span>" +
    '<span class="upkeep-stepper training-stepper">' +
      '<button type="button" class="upkeep-step" data-training-assign="' + slot.id + ':-1"' +
        (minusReason ? ' disabled title="' + minusReason + '"' : "") +
        ' aria-label="Remove one training point from ' + name.toLowerCase() + '">−</button>' +
      '<b class="upkeep-step-value">' + slot.points + "</b>" +
      '<button type="button" class="upkeep-step" data-training-assign="' + slot.id + ':1"' +
        (plusReason ? ' disabled title="' + plusReason + '"' : "") +
        ' aria-label="Assign one training point to ' + name.toLowerCase() + '">+</button>' +
    "</span>" +
  "</div>";
}

function trainingPanelHTML(system, plan) {
  const promotions = plan.report && Array.isArray(plan.report.promotions)
    ? plan.report.promotions
    : [];
  const edict = typeof getColonyEdictDef === "function" ? getColonyEdictDef(system) : null;
  const last = promotions.map(function (entry) {
    const def = getSpecializationDef(entry.id);
    return "+" + entry.count + " " + (entry.count === 1 ? def.name : def.plural).toUpperCase();
  }).join(" · ");
  return '<div class="training-panel" id="training-panel" data-training-panel>' +
    '<div class="training-head">' +
      '<span class="training-title">🎓 TRAINING CENTERS</span>' +
      '<b class="training-effort">+' + plan.effort + " EFFORT / TURN</b>" +
    "</div>" +
    '<p class="training-note">' +
      (plan.paused
        ? "No generic worker left to train. Every pool holds its progress until one is free."
        : "Each assigned point advances its pool once per end-turn. " + plan.required +
          " points retrain one generic worker · " + plan.workers +
          (plan.workers === 1 ? " worker" : " workers") + " available.") +
    "</p>" +
    (edict
      ? '<p class="training-note edict-managed">' + edict.emoji + " " + edict.label +
        " edict manages this split. Set the colony to manual to edit it." +
        ' <button type="button" class="edict-link" data-pop-subtab="edict">OPEN EDICT</button></p>'
      : "") +
    '<div class="training-list">' +
      plan.slots.map(function (slot) { return trainingRowHTML(system, slot); }).join("") +
    "</div>" +
    '<div class="training-foot">' +
      '<span class="population-chip">🎓 ' + plan.used + "/" + plan.effort + " ASSIGNED</span>" +
      (plan.unspent > 0 ? '<span class="population-chip warn">⏸ ' + plan.unspent + " IDLE</span>" : "") +
      (last ? '<span class="population-chip good">⬆ ' + last + "</span>" : "") +
      (plan.used > 0 && !edict
        ? '<button type="button" class="training-reset" data-training-reset>RESET EFFORT</button>'
        : "") +
    "</div>" +
  "</div>";
}

/* Assigned and idle per pool for the workforce subtab. */
function specializationAssignmentHTML(groups, workforce) {
  return '<div class="crew-assignment-list">' +
    SPECIALIZATION_ORDER.map(function (id) {
      const def = getSpecializationDef(id);
      const assigned = workforce.specializationAssigned[id] || 0;
      const total = groups[id] || 0;
      const idle = workforce.idleSpecializations[id] || 0;
      return '<div class="crew-assignment-row">' +
        '<span class="cc-icon" aria-hidden="true">' + def.emoji + "</span>" +
        '<span class="cc-main">' +
          '<span class="cc-name">' + def.label + "</span>" +
          '<span class="cc-meta">' + assigned + " assigned · " + idle + " idle</span>" +
        "</span>" +
        '<span class="cc-count">' + assigned + "/" + total + "</span>" +
      "</div>";
    }).join("") +
  "</div>";
}

function workforceStatGridHTML(workforce) {
  const cells = [
    { icon: "👷", value: workforce.jobsStaffed + "/" + workforce.jobsTotal, label: "POSTS", cls: workforce.idleJobs ? " warn" : "" },
    { icon: "👤", value: String(workforce.availableWorkers), label: "FREE", cls: workforce.availableWorkers ? " good" : "" },
    { icon: "⚠", value: String(workforce.idleBuildings), label: "IDLE", cls: workforce.idleBuildings ? " bad" : "" },
    { icon: "⛔", value: String(workforce.blockedBuildings), label: "BLOCKED", cls: workforce.blockedBuildings ? " bad" : "" },
    { icon: "◐", value: String(workforce.partialBuildings), label: "PARTIAL", cls: workforce.partialBuildings ? " warn" : "" },
    { icon: "📌", value: workforce.hasOrders ? "PINNED" : "AUTO", label: "ORDERS", cls: workforce.hasOrders ? " warn" : " good" }
  ];
  return '<div class="stat-grid">' +
    cells.map(function (cell) {
      return '<div class="stat-cell' + cell.cls + '">' +
        '<span class="stat-icon" aria-hidden="true">' + cell.icon + "</span>" +
        '<b class="stat-value">' + cell.value + "</b>" +
        '<span class="stat-label">' + cell.label + "</span>" +
      "</div>";
    }).join("") +
  "</div>";
}

function populationHeroHTML(report) {
  const happiness = Math.round(report.happiness);
  const housed = Math.min(report.housingCapacity, report.population);
  const happyClass = happiness >= 70 ? " good" : happiness >= 40 ? " warn" : " bad";
  const growthText = report.population <= 0
    ? "EMPTY"
    : report.canGrow
      ? formatGrowthChance(report.growthAmount)
      : "PAUSED";
  const growthClass = report.canGrow ? " good" : " warn";
  return '<div class="population-hero">' +
    '<div class="ph-main">' +
      '<span class="ph-icon" aria-hidden="true">👥</span>' +
      '<span class="ph-count">' + report.population + "</span>" +
      '<span class="ph-label">PEOPLE</span>' +
    "</div>" +
    '<div class="ph-chips">' +
      '<span class="population-chip' + happyClass + '">😊 ' + happiness + "%</span>" +
      '<span class="population-chip' + growthClass + '">📈 ' + growthText + "</span>" +
      '<span class="population-chip' + (report.housingDeficit > 0 ? " warn" : "") + '">🏠 ' +
        formatAmount(housed) + "/" + report.population + "</span>" +
    "</div>" +
    infoDisclosureHTML("Population", populationInfoText()) +
  "</div>";
}

function populationTabsHTML(active) {
  const tabs = [
    { id: "population", label: "Distribution" },
    { id: "housing", label: "Regions" },
    { id: "workforce", label: "Workforce" },
    { id: "edict", label: "Edict" }
  ];
  return '<div class="sheet-tabs" role="tablist" aria-label="Population sections">' +
    tabs.map(function (tab) {
      const selected = tab.id === active;
      return '<button class="sheet-tab' + (selected ? " active" : "") + '" type="button" role="tab"' +
        ' data-pop-subtab="' + tab.id + '" aria-selected="' + (selected ? "true" : "false") + '">' +
        tab.label + "</button>";
    }).join("") +
  "</div>";
}

function populationTabHTML(system, planet) {
  const report = planet.populationMaintenance;
  const workforce = planet.workforce;
  const groups = report.populationGroups || getColonySpecializations(system);
  const happiness = Math.round(report.happiness);
  const growthClass = report.canGrow ? "text-good" : "text-bad";
  const trainingPlan = getColonyTrainingPlan(system);
  const training = Object.assign({}, trainingPlan, { open: isTrainingPanelOpen(system) });
  const parts = [];

  parts.push(
    '<div class="sheet-section">' +
      sheetSectionHeadingHTML("DISTRIBUTION", "Distribution", infoDistributionText()) +
      specializationCardsHTML(groups, workforce.idleSpecializations, training) +
    "</div>"
  );

  /* Training sits under the distribution because it edits the same pools. It
     appears only once a Training Center is online and the WORKERS card is
     open; an empty colony keeps the short sheet it always had. */
  if (training.effort > 0 && training.open) {
    parts.push(
      '<div class="sheet-section">' +
        sheetSectionHeadingHTML("TRAINING EFFORT", "Training centers", infoTrainingText(),
          '<span class="slot-count">' + training.centers + (training.centers === 1 ? " CENTER" : " CENTERS") + "</span>") +
        trainingPanelHTML(system, training) +
      "</div>"
    );
  }

  parts.push(
    '<div class="sheet-section">' +
      sheetSectionHeadingHTML("ENERGY MAINTENANCE", "Energy maintenance", infoEnergyMaintenanceText()) +
      maintenanceRow(system, "energy", report) +
      '<div class="colony-meter" role="img" aria-label="Energy ' + Math.round(report.energyFulfillment * 100) + ' percent">' +
        '<span class="colony-fill energy" style="width:' + Math.round(report.energyFulfillment * 100) + '%"></span>' +
      "</div>" +
    "</div>"
  );

  parts.push(
    '<div class="sheet-section">' +
      sheetSectionHeadingHTML("GROWTH", "Growth", infoGrowthText()) +
      breakdownRow("Expected", report.canGrow ? formatGrowthChance(report.growthAmount) : "PAUSED", {
        amountClass: growthClass
      }) +
      (report.growthMultiplier > 1.001
        ? breakdownRow("Energy bonus", "×" + report.growthMultiplier.toFixed(2), {
            sub: "Extra maintenance above 100%",
            amountClass: "text-good"
          })
        : "") +
      (!report.canGrow
        ? breakdownRow("Status", "PAUSED", {
            sub: populationGrowthBlockedText(report),
            amountClass: "text-bad"
          })
        : "") +
    "</div>"
  );

  /* Happiness is shown once, in the hero chip; the tier name is kept in the
     tooltip of that chip instead of being a long label. */
  return parts.join("");
}

function populationHousingTabHTML(system, planet) {
  const report = planet.populationMaintenance;
  const blocks = getPopulationBlocks(system);
  const regions = getPopulationRegions(system);
  const totalBlockSlots = regions.length * POPULATION_REGION_BLOCKS;
  const usedBlocks = blocks.filter(Boolean).length;
  const housingPercent = report.population > 0
    ? clamp((report.housingCapacity / report.population) * 100, 0, 100)
    : 100;
  const growthRows = summarizePopulationBlockGrowth(report.populationBlocks);
  const parts = [];

  parts.push(
    '<div class="sheet-section">' +
      sheetSectionHeadingHTML("HOUSING", "Housing", infoHousingText(),
        '<span class="slot-count">' + Math.round(housingPercent) + "% HOUSED</span>") +
      '<div class="colony-meter" role="img" aria-label="Housing ' + Math.round(housingPercent) + ' percent">' +
        '<span class="colony-fill housing" style="width:' + housingPercent.toFixed(1) + '%"></span>' +
      "</div>" +
      breakdownRow("Capacity", formatEconomic(report.housingCapacity) + " / " + report.population, {
        amountClass: report.housingDeficit > 0 ? "text-bad" : "text-good"
      }) +
      (report.housingDeficit > 0
        ? breakdownRow("Unhoused", formatEconomic(report.housingDeficit), { amountClass: "text-bad" })
        : "") +
      (report.theaterBonus > 0
        ? breakdownRow("Theater", "+" + formatAmount(report.theaterBonus) + " happiness", { amountClass: "text-good" })
        : "") +
    "</div>"
  );

  parts.push(
    '<div class="sheet-section">' +
      sheetSectionHeadingHTML("GROWTH BY BLOCK", "Growth by block", infoGrowthText())
  );
  if (growthRows.length) {
    growthRows.forEach(function (row) {
      const perBlock = row.blocks > 1
        ? " · " + formatGrowthChance(row.expected / row.blocks).replace(" / TURN", "") + " per block"
        : "";
      parts.push(breakdownRow(row.emoji + " " + row.name + (row.blocks > 1 ? " ×" + row.blocks : ""),
        formatGrowthChance(row.expected), {
          sub: Math.round(row.share * 100) + "% of growth · " + row.blocks +
            (row.blocks === 1 ? " bag" : " bags") + perBlock,
          amountClass: row.expected > 0 ? "text-good" : ""
        }));
    });
  } else {
    parts.push(breakdownRow("Housing blocks", "0", {
      sub: "Raise a Housing Block, Academia, Engineering School or Schola Iuris.",
      amountClass: "text-bad"
    }));
  }
  parts.push("</div>");

  parts.push(
    '<div class="sheet-section">' +
      sheetSectionHeadingHTML("POPULATION REGIONS", "Population regions", infoBlocksText(),
        '<span class="slot-count">' + regions.length + (regions.length === 1 ? " REGION · " : " REGIONS · ") +
          usedBlocks + " / " + totalBlockSlots + " BLOCKS</span>") +
      populationRegionPanelHTML(system, report) +
    "</div>"
  );
  return parts.join("");
}

function populationWorkforceTabHTML(system, planet) {
  const workforce = planet.workforce;
  const cfg = getEconomyConfig();
  const groups = planet.populationMaintenance.populationGroups || getColonySpecializations(system);
  const parts = [];

  parts.push(
    '<div class="sheet-section">' +
      sheetSectionHeadingHTML("CREW STRATEGY", "Auto crew order", infoWorkforceText()) +
      workerStrategyHTML(workforce, cfg) +
    "</div>"
  );

  parts.push(
    '<div class="sheet-section">' +
      sheetSectionHeadingHTML("CREWS", "Crews", infoWorkforceText()) +
      workforceStatGridHTML(workforce) +
    "</div>"
  );

  parts.push(
    '<div class="sheet-section">' +
      sheetSectionHeadingHTML("SPECIALISTS", "Specialists", infoSpecialistsText()) +
      specializationAssignmentHTML(groups, workforce) +
    "</div>"
  );

  if (workforce.hasOrders) {
    parts.push(
      '<div class="sheet-action-row">' +
        '<button class="secondary-btn" type="button" data-worker-auto="' + system.id + '">RESET CREWS TO AUTO</button>' +
      "</div>"
    );
  }
  return parts.join("");
}

/* ---------- colony edicts ----------
   The fourth population subtab. It is a picker plus the live plan: the sheet
   previews the exact order the next end-turn will place, so the player never
   has to guess what a policy is about to spend. */

function edictChoiceHTML(currentId, def) {
  const target = def ? def.id : "manual";
  const active = (currentId || null) === (def ? def.id : null);
  return '<button class="edict-card' + (active ? " active" : "") + '" type="button"' +
    ' data-colony-edict="' + target + '" aria-pressed="' + (active ? "true" : "false") + '">' +
    '<span class="edict-icon" aria-hidden="true">' + (def ? def.emoji : EDICT_MANUAL.emoji) + "</span>" +
    '<span class="edict-main">' +
      '<span class="edict-name">' + (def ? def.name : EDICT_MANUAL.name) +
        '<small>' + (active ? "ACTIVE" : "SELECT") + "</small>" +
      "</span>" +
      '<span class="edict-desc">' + (def ? def.summary : EDICT_MANUAL.summary) + "</span>" +
    "</span>" +
    (active ? '<span class="edict-check" aria-hidden="true">✓</span>' : "") +
  "</button>";
}

function edictDemandRowHTML(entry, split) {
  const points = split[entry.id] || 0;
  const needed = entry.need > 0 || points > 0;
  if (!needed) return "";
  return '<div class="edict-demand-row' + (entry.need > 0 ? " wanted" : "") + '">' +
    '<span class="edict-demand-icon" aria-hidden="true">' + entry.def.emoji + "</span>" +
    '<span class="edict-demand-main">' +
      '<span class="edict-demand-name">' + entry.def.label + "</span>" +
      '<span class="edict-demand-meta">' + entry.specialists + " / " + entry.posts + " JOBS" +
        (entry.need > 0 ? " · " + entry.need + " WANTED" : " · COVERED") + "</span>" +
    "</span>" +
    '<span class="edict-demand-split">' + points + " PT" + (points === 1 ? "" : "S") + "</span>" +
  "</div>";
}

/* The live governor report. `order.kind` is building, region, blocked or idle;
   a blocked order still names what it is waiting for and why. The forecast
   chips make the buying pace visible: the order is triggered by the pace, not
   by a hidden rule. */
function edictPlanHTML(system, plan) {
  const order = plan.order;
  const housing = plan.housing;
  const training = plan.training;
  const split = training.split;
  const forecast = housing.forecast || {
    turns: 0,
    need: housing.need,
    population: housing.population,
    growth: 0
  };
  const pace = plan.paceDef || getColonyEdictPaceDef(system);
  const orderClass = order.kind === "blocked" ? " blocked" : order.kind === "idle" ? " idle" : " ready";
  const demandRows = plan.demand.filter(function (entry) {
    return entry.posts > 0 || (split[entry.id] || 0) > 0;
  }).map(function (entry) {
    return edictDemandRowHTML(entry, split);
  }).join("");
  const paceValue = forecast.turns > 0
    ? "+" + forecast.turns + " TURN" + (forecast.turns === 1 ? "" : "S")
    : "NOW";
  const forecastNeed = forecast.need > 0
    ? '<span class="population-chip warn" title="Homes the pace forecast still needs">📈 +' +
      formatAmount(forecast.need) + " ROOM</span>"
    : '<span class="population-chip good" title="Homes are ahead of the pace forecast">📈 ROOM OK</span>';
  const forecastText = forecast.turns > 0
    ? "The " + pace.name + " pace projects " + forecast.turns + " turn" + (forecast.turns === 1 ? "" : "s") +
      " of growth: about +" + formatAmount(forecast.growth) + " people, so the colony " +
      (forecast.need > 0
        ? "needs " + formatAmount(forecast.need) + " more homes."
        : "still has enough homes inside that window.")
    : "The " + pace.name + " pace looks at the homes the colony has right now: " +
      (forecast.need > 0
        ? "it is short by " + formatAmount(forecast.need) + "."
        : "it is not short.");
  const solutionText = housing.solution
    ? "Next housing choice: " + housing.solution.def.name + " (+" +
      formatAmount(housing.solution.housing) + " housing in the target region)."
    : "";
  const parts = [];
  parts.push('<div class="edict-plan">');
  parts.push('<div class="edict-plan-chips">' +
    '<span class="population-chip' + (housing.need > 0 ? " warn" : "") + '" title="Housing capacity / population">🏠 ' +
      formatAmount(housing.capacity) + "/" + housing.population + "</span>" +
    (housing.incoming > 0
      ? '<span class="population-chip good" title="Housing already under construction">🚧 +' +
        formatAmount(housing.incoming) + "</span>"
      : "") +
    '<span class="population-chip edict-pace-chip" title="' + pace.description + '">⏱ ' +
      pace.label + " · " + paceValue + "</span>" +
    forecastNeed +
    (training.target > 0
      ? '<span class="population-chip' + (training.needCenter ? " warn" : "") + '" title="Training Centers online plus ordered">🎓 ' +
        training.total + "/" + training.target + "</span>"
      : "") +
    '<span class="population-chip" title="Generic workers available to retrain">👷 ' +
      training.genericWorkers + " FREE</span>" +
  "</div>");
  parts.push('<p class="sheet-note edict-pace-note">' + forecastText +
    (solutionText ? " " + solutionText : "") + "</p>");
  parts.push('<div class="edict-order' + orderClass + '">' +
    '<span class="edict-order-kicker">NEXT END-TURN</span>' +
    '<b class="edict-order-title">' + order.text + "</b>" +
    '<span class="edict-order-detail">' + order.detail + "</span>" +
  "</div>");
  if (demandRows) {
    parts.push('<div class="edict-demand-list">' + demandRows + "</div>");
  }
  const splitRows = TRAINING_SPECIALIZATIONS.filter(function (id) { return (split[id] || 0) > 0; });
  const splitText = splitRows.length
    ? plan.def.name.toUpperCase() + " spends the " + training.effort + " training effort as " +
      splitRows.map(function (id) {
        return split[id] + " to " + getSpecializationDef(id).plural;
      }).join(" · ") + "."
    : training.effort > 0
      ? "Every online Training Center is idle: no production building is asking for a specialist."
      : "No Training Center is online yet.";
  parts.push('<p class="sheet-note">' + splitText + "</p>");
  parts.push("</div>");
  return parts.join("");
}

function edictPaceChoiceHTML(currentId, def) {
  const active = currentId === def.id;
  const lead = def.leadTurns > 0
    ? "+" + def.leadTurns + " TURN" + (def.leadTurns === 1 ? "" : "S")
    : "WHEN SHORT";
  return '<button class="edict-pace' + (active ? " active" : "") + '" type="button"' +
    ' data-colony-edict-pace="' + def.id + '" aria-pressed="' + (active ? "true" : "false") + '">' +
    '<span class="edict-pace-top"><b>' + def.label + '</b><small>' + lead + '</small></span>' +
    '<span class="edict-pace-copy">' + def.summary + "</span>" +
  "</button>";
}

function populationEdictTabHTML(system) {
  const plan = getColonyEdictPlan(system);
  const parts = [];
  parts.push(
    '<div class="sheet-section">' +
      sheetSectionHeadingHTML("COLONY EDICT", "Colony edict", infoEdictsText(),
        '<span class="slot-count">' + (plan.active ? plan.def.label : "MANUAL") + "</span>") +
      '<div class="edict-list">' +
        EDICT_ORDER.map(function (id) { return edictChoiceHTML(plan.id, EDICTS[id]); }).join("") +
        edictChoiceHTML(plan.id, null) +
      "</div>" +
      '<p class="sheet-note">The governor acts at the end of the turn. It spends this sector\'s minerals and never touches production buildings, crews or energy maintenance.</p>' +
    "</div>"
  );
  if (plan.active) {
    parts.push(
      '<div class="sheet-section">' +
        sheetSectionHeadingHTML("BUYING PACE", "Buying pace", infoEdictsText(),
          '<span class="slot-count">' + plan.paceDef.label + "</span>") +
        '<div class="edict-pace-list">' +
          EDICT_PACE_ORDER.map(function (id) {
            return edictPaceChoiceHTML(plan.pace, EDICT_PACES[id]);
          }).join("") +
        "</div>" +
        '<p class="sheet-note">Every policy uses the same pace. It only decides when a housing building is ordered; Training Centers are still raised whenever the training target needs one.</p>' +
      "</div>"
    );
    parts.push(
      '<div class="sheet-section">' +
        sheetSectionHeadingHTML("AUTOMATION PLAN", "Automation plan", infoEdictsText()) +
        edictPlanHTML(system, plan) +
      "</div>"
    );
  } else {
    parts.push(
      '<div class="sheet-section">' +
        sheetSectionHeadingHTML("MANUAL MANAGEMENT", "Manual management", infoEdictsText()) +
        '<p class="sheet-note">No edict is set. Raise every population block and split the Training Center effort yourself. Choose a policy above to hand the grid to a governor; the buying pace is used only while an edict is active.</p>' +
      "</div>"
    );
  }
  return parts.join("");
}

/* The population menu, split into four short subtabs. The header keeps the
   headline numbers; formulas and long explanations are one tap away. */
function populationSheetHTML(system, subtab) {
  const planet = getPlanetBreakdown(system);
  const report = planet.populationMaintenance;
  const active = subtab === "housing" || subtab === "workforce" || subtab === "edict"
    ? subtab
    : "population";
  const parts = [];
  parts.push(populationHeroHTML(report));
  parts.push(populationTabsHTML(active));
  if (active === "housing") {
    parts.push(populationHousingTabHTML(system, planet));
  } else if (active === "workforce") {
    parts.push(populationWorkforceTabHTML(system, planet));
  } else if (active === "edict") {
    parts.push(populationEdictTabHTML(system));
  } else {
    parts.push(populationTabHTML(system, planet));
  }
  return parts.join("");
}

/* ---------- production building sheet ---------- */

function productionSummaryHTML(summary) {
  return '<div class="buildings-summary">' +
    '<span class="population-chip">🏭 ' + summary.online + "/" + summary.slots + " ONLINE</span>" +
    '<span class="population-chip">👷 ' + summary.staffed + "/" + summary.posts + " CREW</span>" +
    '<span class="population-chip">⚡ ' + formatSigned(summary.netEnergy) + "</span>" +
    '<span class="population-chip">⛏ ' + formatSigned(summary.output.minerals) + "</span>" +
    productionMineralChipsHTML(summary) +
    '<span class="population-chip">🔬 ' + formatSigned(summary.output.research) + "</span>" +
    (summary.output.influence > 0
      ? '<span class="population-chip">🏛 ' + formatSigned(summary.output.influence) + "</span>"
      : "") +
    (summary.specialists > 0
      ? '<span class="population-chip">⬆ ' + summary.specialists + " SPECIALISTS</span>"
      : "") +
    (summary.construction > 0
      ? '<span class="population-chip warn">🚧 ' + summary.construction + "</span>"
      : "") +
    (summary.warnings > 0
      ? '<span class="population-chip warn">⚠ ' + summary.warnings + "</span>"
      : "") +
  "</div>";
}

/* ---------- strategic minerals in the sheets ---------- */

function infoStrategicMineralsText() {
  return "Strategic minerals live in this sector's ledger beside energy and minerals, so they are spent and moved locally. " +
    "A Mine of level " + getMineMineralMinLevel() + " or higher works at most one planetary deposit, and a Furnace runs one recipe at a time. " +
    "Extraction is banked fractionally and crafting happens in whole batches, both at the end of the turn.";
}

/* One row per catalogued mineral: the stock the sector holds, then what the
   mines and furnaces are doing with it per turn. */
function strategicMineralRowsHTML(ledger) {
  if (!ledger) return "";
  return getMineralOrder().map(function (id) {
    const stock = ledger.stock[id] || 0;
    const income = ledger.income[id] || 0;
    const made = ledger.crafted[id] || 0;
    const used = ledger.consumption[id] || 0;
    const net = ledger.net[id] || 0;
    const bits = [];
    if (income) bits.push("+" + formatAmount(income) + " mined");
    if (made) bits.push("+" + formatAmount(made) + " crafted");
    if (used) bits.push("−" + formatAmount(used) + " consumed");
    if (!bits.length) {
      return breakdownRow(getMineralIcon(id) + " " + getMineralName(id), formatAmount(stock), {
        sub: isCraftedMineral(id) ? "idle · no recipe running" : "no deposit worked"
      });
    }
    bits.push(formatSigned(net) + " / turn");
    return breakdownRow(getMineralIcon(id) + " " + getMineralName(id), formatAmount(stock), {
      sub: bits.join(" · ")
    });
  }).join("");
}

/* The list of every production slot. Locked slots can be opened here, empty
   slots open the normal build picker, and completed buildings open their own
   detail sheet. */
function productionBuildingsSheetHTML(system) {
  const planet = getPlanetBreakdown(system);
  const summary = getProductionBuildingSummary(system, planet);
  const totalSlots = getTotalSlots(system);
  const doomed = summary.doomed;
  const parts = [];
  parts.push(productionSummaryHTML(summary));
  parts.push('<div class="sheet-section">' +
    sheetSectionHeadingHTML("SLOTS", "Production buildings", productionBuildingsInfoText()) +
    '<div class="production-slot-grid">');
  for (let index = 0; index < totalSlots; index += 1) {
    parts.push(productionSlotTileHTML(system, index, planet.workforce, doomed));
  }
  parts.push("</div></div>");
  const mineralLedger = getSectorMineralLedger(system.sectorId);
  if (mineralLedger) {
    parts.push('<div class="sheet-section">' +
      sheetSectionHeadingHTML("MINERALS", "Strategic minerals", infoStrategicMineralsText()) +
      strategicMineralRowsHTML(mineralLedger) +
      '<p class="sheet-note">Tap a Mine or Furnace above to change the deposit or recipe it works.</p>' +
    "</div>");
  }
  if (summary.locked > 0) {
    const cost = getSlotUnlockCost(system);
    parts.push('<p class="sheet-note">Locked bonus slots open in order for ' + cost.energy +
      " ⚡ + " + cost.minerals + " ⛏ each.</p>");
  }
  parts.push(
    '<p class="sheet-note">Tap a completed building to pin its posts, swap in specialists, refit it or change its auto-substitution flag.</p>' +
    '<div class="sheet-action-row">' +
      '<button class="secondary-btn" type="button" data-buildings-close>BACK TO PLANET</button>' +
    "</div>"
  );
  return parts.join("");
}

function crewStepperRowHTML(system, index, entry) {
  if (!entry || entry.workersRequired <= 0) return "";
  return '<div class="upkeep-row crew-stepper-row">' +
    '<span class="upkeep-icon" aria-hidden="true">👷</span>' +
    '<span class="upkeep-label">POSTS<small>' + entry.workersAssigned + "/" + entry.workersRequired + " STAFFED</small></span>" +
    facilityCrewHTML(system, index, entry) +
  "</div>";
}

/* Crew mix on one building. Worker posts are read-only; specialists get a
   place/remove pair. Placing on a full crew swaps out a common worker, which
   is exactly the move the sheet's copy promises. */
function crewCompositionHTML(system, index, entry, plan) {
  const matching = getBuildingSpecialization(entry.type);
  const bonus = Math.round(getBuildingSpecialistBonus(entry.type) * 100);
  const parts = [];
  const worker = getSpecializationDef("worker");
  const workerCount = entry.specialistCounts.worker || 0;
  parts.push(
    '<div class="crew-comp-row worker">' +
      '<span class="cc-icon" aria-hidden="true">' + worker.emoji + "</span>" +
      '<span class="cc-main">' +
        '<span class="cc-name">' + worker.label + "</span>" +
        '<span class="cc-meta">Common posts · filled automatically</span>' +
      "</span>" +
      '<span class="cc-count">' + workerCount + "</span>" +
    "</div>"
  );
  SPECIALIZATION_ORDER.forEach(function (id) {
    if (id === "worker") return;
    const def = getSpecializationDef(id);
    const assigned = entry.specialistCounts[id] || 0;
    const idle = plan.idleSpecializations[id] || 0;
    const isMatching = matching === id;
    const addReason = getFacilitySpecialistChangeReason(system, index, id, 1);
    const removeReason = getFacilitySpecialistChangeReason(system, index, id, -1);
    const addTitle = addReason || "Place a " + def.name + " here";
    const removeTitle = removeReason || "Remove a " + def.name + " from here";
    const bonusText = isMatching ? " · +" + bonus + "% each" : " · no bonus here";
    parts.push(
      '<div class="crew-comp-row' + (isMatching ? " matching" : "") + '">' +
        '<span class="cc-icon" aria-hidden="true">' + def.emoji + "</span>" +
        '<span class="cc-main">' +
          '<span class="cc-name">' + def.label + "</span>" +
          '<span class="cc-meta">' + assigned + " here · " + idle + " idle" + bonusText + "</span>" +
        "</span>" +
        '<span class="cc-actions">' +
          '<button class="cc-btn add" type="button" data-building-specialist="' + index + ":" + id + ':1"' +
            (addReason ? " disabled" : "") + ' title="' + addTitle + '" aria-label="' + addTitle + '">+</button>' +
          '<button class="cc-btn remove" type="button" data-building-specialist="' + index + ":" + id + ':-1"' +
            (removeReason ? " disabled" : "") + ' title="' + removeTitle + '" aria-label="' + removeTitle + '">−</button>' +
        "</span>" +
      "</div>"
    );
  });
  return '<div class="crew-comp-list">' + parts.join("") + "</div>";
}

function autoToggleHTML(system, index, entry) {
  const enabled = entry.autoSubstitute !== false;
  const next = enabled ? 0 : 1;
  return '<button class="auto-toggle ' + (enabled ? "on" : "off") + '" type="button"' +
    ' data-building-auto="' + index + ":" + next + '" aria-pressed="' + (enabled ? "true" : "false") + '">' +
    '<span class="auto-switch" aria-hidden="true"><span></span></span>' +
    '<span class="auto-copy">' +
      '<b>AUTO SUBSTITUTION</b>' +
      '<small>' + (enabled ? "Matching specialists replace common workers" : "Crew changes only when you assign it") + "</small>" +
    "</span>" +
    '<span class="auto-state">' + (enabled ? "ON" : "OFF") + "</span>" +
  "</button>";
}

/* One production building: current output, crew mix, auto-substitution flag
   and the refit control. This is the sheet reached by tapping a slot. */
function buildingDetailSheetHTML(system, index) {
  const slot = system.slots[index];
  if (!slot || slot.underConstruction) return "";
  const def = BUILDINGS[slot.type];
  if (!def) return "";
  const planet = getPlanetBreakdown(system);
  const entry = findWorkforceEntry(planet.workforce, index);
  if (!entry) return "";
  const level = getBuildingLevel(slot);
  const levelName = getBuildingLevelName(slot.type, level);
  const ratio = entry.staffedRatio || 0;
  const multiplier = entry.specialistMultiplier || 1;
  const output = getBuildingOutput(slot.type, level);
  const status = !entry.eligible
    ? "BLOCKED"
    : entry.workersRequired > 0 && entry.workersAssigned === 0
      ? "IDLE"
      : entry.workersRequired > 0 && entry.workersAssigned < entry.workersRequired
        ? "UNDERSTAFFED"
        : "ONLINE";
  const statusClass = status === "ONLINE" ? " online" : status === "BLOCKED" ? " blocked" : " warn";
  const doomed = typeof getSiegeDoomedBuilding === "function" ? getSiegeDoomedBuilding(system) : null;
  const doomedHere = !!doomed && doomed.index === index;
  const parts = [];

  parts.push(
    '<div class="building-hero">' +
      '<span class="bh-emoji" aria-hidden="true">' + def.emoji + "</span>" +
      '<div class="bh-main">' +
        '<span class="kicker">SLOT ' + (index + 1) + " · LVL " + level +
          (levelName ? " · " + levelName.toUpperCase() : "") + "</span>" +
        "<h2>" + def.name + "</h2>" +
        '<span class="bh-meta">' + def.desc + "</span>" +
      "</div>" +
      '<span class="bh-status' + statusClass + '">' + status + "</span>" +
    "</div>"
  );

  if (doomedHere) {
    parts.push(
      '<div class="building-doom" role="note">' +
        '<span class="bd-glyph" aria-hidden="true">🔥</span>' +
        '<b>BURNS NEXT</b>' +
        '<small>SIEGE · ' + (doomed.percent ? "AT " + doomed.percent + "%" : "ATTRITION") + '</small>' +
      "</div>"
    );
  }

  parts.push('<div class="sheet-section">' +
    sheetSectionHeadingHTML("OUTPUT", "Output", infoOutputText()));
  parts.push('<div class="output-chips">' +
    '<span class="population-chip">👷 ' + Math.round(ratio * 100) + "% CREW</span>" +
    (multiplier > 1.0001
      ? '<span class="population-chip good">⬆ +' + Math.round((multiplier - 1) * 100) + "% SPECIALISTS</span>"
      : "") +
  "</div>");
  /* The real yield after the strategic selection: a Mine on a deposit swaps
     its minerals line for that mineral, a Furnace reports batches. */
  const yieldReport = getBuildingTurnOutput(system, slot, ratio, multiplier);
  ["energy", "minerals", "research", "influence"].forEach(function (key) {
    const value = yieldReport.standard[key] || 0;
    if (!value) return;
    const meta = RESOURCE_META[key];
    parts.push(breakdownRow(meta.icon + " " + meta.name, "+" + formatAmount(value), {
      amountClass: "text-good"
    }));
  });
  if (yieldReport.mineral) {
    parts.push(breakdownRow(
      getMineralIcon(yieldReport.mineral) + " " + getMineralName(yieldReport.mineral),
      "+" + formatAmount(yieldReport.mineralAmount),
      {
        amountClass: "text-good",
        sub: Math.round(yieldReport.efficiency * 100) + "% deposit efficiency"
      }
    ));
  }
  if (yieldReport.recipe) {
    parts.push(breakdownRow(
      getMineralIcon(yieldReport.recipe) + " " + getMineralName(yieldReport.recipe),
      "+" + formatAmount(yieldReport.crafted),
      {
        amountClass: "text-good",
        sub: formatAmount(yieldReport.batches) + " batch" + (Math.abs(yieldReport.batches - 1) < 1e-9 ? "" : "es") + " / turn"
      }
    ));
    Object.keys(yieldReport.consumption).forEach(function (id) {
      parts.push(breakdownRow(
        "− " + getMineralIcon(id) + " " + getMineralName(id),
        "−" + formatAmount(yieldReport.consumption[id]),
        { amountClass: "text-bad" }
      ));
    });
  }
  const upkeep = getBuildingUpkeep(slot.type);
  if (upkeep) {
    parts.push(breakdownRow("⚡ Upkeep", "−" + formatAmount(upkeep), { amountClass: "text-bad" }));
  }
  if (!entry.eligible) {
    parts.push(breakdownRow("Population gate", String(entry.minPopulation), { amountClass: "text-bad" }));
  }
  parts.push("</div>");

  /* Strategic selection: the deposit a Mine works or the recipe a Furnace
     runs. The picker is a second sheet with a Back to this building. */
  const selectionSection = strategicSelectionSectionHTML(system, index, slot, entry);
  if (selectionSection) parts.push(selectionSection);

  parts.push('<div class="sheet-section">' +
    sheetSectionHeadingHTML("CREW", "Crew", infoWorkforceText(),
      '<span class="slot-count">' + entry.workersAssigned + "/" + entry.workersRequired + " POSTS</span>") +
    crewStepperRowHTML(system, index, entry) +
    crewCompositionHTML(system, index, entry, planet.workforce) +
  "</div>");

  parts.push('<div class="sheet-section">' +
    sheetSectionHeadingHTML("AUTO SUBSTITUTION", "Auto substitution", infoAutoSubstituteText()) +
    autoToggleHTML(system, index, entry) +
  "</div>");

  const refitInfo = "A completed Building tech raises the level this building may be refitted to. One order reaches the highest unlocked level the colony can already crew: it costs half the build cost per level gained, waits the difference between the target level's build time and the current one, and is refused while the colony is below the next level's population gate. A supported intermediate level is never blocked by a higher gate, and the building keeps working at its old level while the refit runs.";
  if (slot.refit) {
    const left = getConstructionTurnsLeft(slot);
    parts.push('<div class="sheet-section">' +
      sheetSectionHeadingHTML("REFIT", "Refit", refitInfo) +
      refitProgressHTML(slot) +
      '<p class="sheet-note">Level ' + level + ' keeps producing. Level ' + slot.refit.toLevel +
        ' arrives ' + (left <= 1 ? "next turn" : "in " + left + " turns") + '.</p>' +
    "</div>");
  } else if (level < getBuildingUnlockedLevel(slot.type)) {
    const supported = getBuildingRefitTarget(system, slot.type, level);
    const blockedLevel = supported <= level ? getBuildingRefitBlockedLevel(system, slot.type, level) : null;
    const target = supported > level ? supported : (blockedLevel || getBuildingUnlockedLevel(slot.type));
    const gated = supported <= level;
    let note;
    if (gated) {
      note = "Level " + target + " needs a colony of " +
        getBuildingMinPopulation(slot.type, target) +
        " population. The colony must grow before this refit can be ordered.";
    } else {
      const turns = getBuildingRefitTurns(slot.type, level, target);
      const cost = getBuildingRefitOrderCost(slot.type, level, target);
      note = "Level " + target + " in " + formatConstructionTurns(turns) +
        " · −" + cost.minerals + " ⛏. The building keeps working at level " + level +
        " until the refit lands.";
    }
    parts.push('<div class="sheet-section">' +
      sheetSectionHeadingHTML("REFIT", "Refit", refitInfo) +
      buildingRefitHTML(system, index, slot) +
      '<p class="sheet-note">' + note + '</p>' +
    "</div>");
  }

  parts.push(
    '<div class="sheet-action-row">' +
      '<button class="secondary-btn" type="button" data-building-reset>RESET CREW TO AUTO</button>' +
      '<button class="secondary-btn" type="button" data-buildings-back>BACK TO BUILDINGS</button>' +
    "</div>"
  );
  return parts.join("");
}

/* ---------- strategic selection and its pickers ----------
   A Mine and a Furnace each pin one selection. The building sheet shows that
   selection as a single row; tapping it opens a second sheet with Back, so the
   choice never grows the building sheet's scroll. */

function strategicSelectionSectionHTML(system, index, slot, entry) {
  if (!slot) return "";
  const ratio = entry ? entry.staffedRatio || 0 : 0;
  const multiplier = entry ? entry.specialistMultiplier || 1 : 1;
  if (slot.type === "mine") {
    const gate = getMineMineralMinLevel();
    const level = getBuildingLevel(slot);
    if (level < gate) {
      return '<div class="sheet-section">' +
        sheetSectionHeadingHTML("DEPOSIT", "Deposit", infoDepositText()) +
        '<div class="build-list">' +
          '<div class="build-option">' +
            '<span class="b-emoji" aria-hidden="true">⛏</span>' +
            '<span class="b-main">' +
              '<span class="b-name">Standard minerals</span>' +
              '<span class="b-yield">Deposits unlock at level ' + gate + ' · this Mine is level ' + level + '</span>' +
            '</span>' +
            '<span class="b-cost">LOCKED<small>LVL ' + gate + '</small></span>' +
          '</div>' +
        '</div>' +
      '</div>';
    }
    const mineral = getMineSelection(system, slot);
    const efficiency = mineral ? getColonyMineralEfficiency(system, mineral) : 0;
    const icon = mineral ? getMineralIcon(mineral) : "⛏";
    const name = mineral ? getMineralName(mineral) : "Standard minerals";
    const detail = mineral
      ? Math.round(efficiency * 100) + "% efficiency · +" + formatAmount(getMineDepositRate(system, slot, efficiency, ratio, multiplier)) + " / turn"
      : "+" + formatAmount(getMineDepositRate(system, slot, 1, ratio, multiplier)) + " ⛏ / turn";
    return '<div class="sheet-section">' +
      sheetSectionHeadingHTML("DEPOSIT", "Deposit", infoDepositText()) +
      '<div class="build-list">' +
        '<button class="build-option" type="button" data-mine-mineral-open="' + index + '"' +
          ' aria-haspopup="dialog" aria-label="Change the deposit this Mine works">' +
          '<span class="b-emoji" aria-hidden="true">' + icon + '</span>' +
          '<span class="b-main">' +
            '<span class="b-name">' + name + '</span>' +
            '<span class="b-yield">' + detail + '</span>' +
          '</span>' +
          '<span class="b-cost">CHANGE</span>' +
        '</button>' +
      '</div>' +
    '</div>';
  }
  if (slot.type === "furnace") {
    const recipe = getFurnaceRecipeId(slot);
    const level = getBuildingLevel(slot);
    let detail = "This Furnace idles until a recipe is set";
    let icon = "🔥";
    let name = "No recipe";
    if (recipe) {
      const units = getFurnaceBatchRate(slot, level, ratio, multiplier) * getMineralRecipeOutput(recipe);
      const inputs = getMineralRecipe(recipe);
      const per = units / Math.max(1, getMineralRecipeOutput(recipe));
      const cost = Object.keys(inputs).map(function (id) {
        return "−" + formatAmount(inputs[id] * per) + " " + getMineralIcon(id);
      }).join(" · ");
      icon = getMineralIcon(recipe);
      name = getMineralName(recipe);
      detail = "+" + formatAmount(units) + " " + icon + " / turn" + (cost ? " · " + cost : "");
    }
    return '<div class="sheet-section">' +
      sheetSectionHeadingHTML("RECIPE", "Recipe", infoRecipeText()) +
      '<div class="build-list">' +
        '<button class="build-option' + (recipe ? "" : " short") + '" type="button" data-furnace-recipe-open="' + index + '"' +
          ' aria-haspopup="dialog" aria-label="Choose the recipe this Furnace runs">' +
          '<span class="b-emoji" aria-hidden="true">' + icon + '</span>' +
          '<span class="b-main">' +
            '<span class="b-name">' + name + '</span>' +
            '<span class="b-yield">' + detail + '</span>' +
          '</span>' +
          '<span class="b-cost">' + (recipe ? "CHANGE" : "SET") + '</span>' +
        '</button>' +
      '</div>' +
    '</div>';
  }
  return "";
}

/* One row per choice: the standard line plus every raw deposit on this world.
   A zero deposit is shown, disabled, so the player can see the planet is dry. */
function mineMineralSheetHTML(system, slotIndex) {
  const slot = (system.slots || [])[slotIndex];
  if (!slot || slot.type !== "mine") return "";
  const level = getBuildingLevel(slot);
  const gate = getMineMineralMinLevel();
  const plan = getWorkforcePlan(system);
  const entry = findWorkforceEntry(plan, slotIndex) || {};
  const ratio = entry.staffedRatio || 0;
  const multiplier = entry.specialistMultiplier || 1;
  const selected = getMineSelection(system, slot);
  const parts = [];
  parts.push(
    '<div class="sheet-section-head"><h3>' + system.name.toUpperCase() + ' · DEPOSITS</h3>' +
      infoDisclosureHTML("Deposit", infoDepositText()) +
    "</div>"
  );
  if (level < gate) {
    parts.push('<p class="sheet-note">This Mine is level ' + level + '. Deposits unlock at level ' + gate +
      '; the standard minerals line keeps running until then.</p>');
  }
  parts.push('<div class="build-list">');
  const standardRate = getMineDepositRate(system, slot, 1, ratio, multiplier);
  parts.push(
    '<button class="build-option' + (selected ? "" : " active") + '" type="button" data-mine-mineral="minerals"' +
      ' aria-pressed="' + (selected ? "false" : "true") + '">' +
      '<span class="b-emoji" aria-hidden="true">⛏</span>' +
      '<span class="b-main">' +
        '<span class="b-name">Standard minerals</span>' +
        '<span class="b-yield">+' + formatAmount(standardRate) + ' ⛏ / turn · every level</span>' +
      '</span>' +
      '<span class="b-cost">' + (selected ? "SWITCH" : "ACTIVE") + '</span>' +
    '</button>'
  );
  getColonyMineralDeposits(system).forEach(function (deposit) {
    const efficiency = deposit.efficiency;
    const gated = level < gate;
    const blocked = gated || efficiency <= 0;
    const active = selected === deposit.id;
    const stock = getSectorStock(system.sectorId, deposit.id);
    const rate = getMineDepositRate(system, slot, efficiency, ratio, multiplier);
    const detail = efficiency > 0
      ? Math.round(efficiency * 100) + "% · +" + formatAmount(rate) + " / turn · " + formatAmount(stock) + " held"
      : "No deposit on this world";
    parts.push(
      '<button class="build-option' + (blocked ? " short" : active ? " active" : "") + '" type="button"' +
        ' data-mine-mineral="' + deposit.id + '"' + (blocked ? " disabled" : "") +
        ' aria-pressed="' + (active ? "true" : "false") + '"' +
        ' aria-label="Work ' + (deposit.def ? deposit.def.name : deposit.id) +
          (efficiency > 0 ? " at " + Math.round(efficiency * 100) + " percent efficiency" : " — no deposit") + '">' +
        '<span class="b-emoji" aria-hidden="true">' + getMineralIcon(deposit.id) + '</span>' +
        '<span class="b-main">' +
          '<span class="b-name">' + getMineralName(deposit.id) + '</span>' +
          '<span class="b-yield">' + detail + '</span>' +
        '</span>' +
        '<span class="b-cost">' + (active ? "ACTIVE" : blocked ? "—" : "SELECT") + '</span>' +
      '</button>'
    );
  });
  parts.push("</div>");
  parts.push(
    '<p class="sheet-note">Extraction replaces the standard minerals line while a deposit is pinned. ' +
    'A colony usually carries one or two deposits.</p>'
  );
  parts.push(
    '<div class="sheet-action-row">' +
      '<button class="secondary-btn" type="button" data-mine-mineral-back>BACK TO MINE</button>' +
    "</div>"
  );
  return parts.join("");
}

/* One row per crafted mineral plus an idle row. Each row prices its own
   recipe and reports the current sector stock of every input. */
function furnaceRecipeSheetHTML(system, slotIndex) {
  const slot = (system.slots || [])[slotIndex];
  if (!slot || slot.type !== "furnace") return "";
  const plan = getWorkforcePlan(system);
  const entry = findWorkforceEntry(plan, slotIndex) || {};
  const ratio = entry.staffedRatio || 0;
  const multiplier = entry.specialistMultiplier || 1;
  const level = getBuildingLevel(slot);
  const selected = getFurnaceRecipeId(slot);
  const parts = [];
  parts.push(
    '<div class="sheet-section-head"><h3>' + system.name.toUpperCase() + ' · FURNACE</h3>' +
      infoDisclosureHTML("Recipe", infoRecipeText()) +
    "</div>"
  );
  parts.push(
    '<div class="buildings-summary">' + getMineralOrder("raw").map(function (id) {
      return '<span class="population-chip">' + getMineralIcon(id) + " " +
        formatAmount(getSectorStock(system.sectorId, id)) + "</span>";
    }).join("") + "</div>"
  );
  parts.push('<div class="build-list">');
  parts.push(
    '<button class="build-option' + (selected ? "" : " active") + '" type="button" data-furnace-recipe="none"' +
      ' aria-pressed="' + (selected ? "false" : "true") + '">' +
      '<span class="b-emoji" aria-hidden="true">💤</span>' +
      '<span class="b-main">' +
        '<span class="b-name">Idle</span>' +
        '<span class="b-yield">Consume nothing, craft nothing</span>' +
      '</span>' +
      '<span class="b-cost">' + (selected ? "STOP" : "ACTIVE") + '</span>' +
    '</button>'
  );
  getMineralOrder("crafted").forEach(function (id) {
    const def = getMineralDef(id);
    const inputs = getMineralRecipe(id);
    const output = getMineralRecipeOutput(id);
    const batches = getFurnaceBatchRate(slot, level, ratio, multiplier);
    const units = batches * output;
    const recipeText = Object.keys(inputs).map(function (inputId) {
      return formatAmount(inputs[inputId] * batches) + " " + getMineralIcon(inputId);
    }).join(" · ");
    const stockText = Object.keys(inputs).map(function (inputId) {
      return getMineralIcon(inputId) + " " + formatAmount(getSectorStock(system.sectorId, inputId));
    }).join(" ");
    const short = Object.keys(inputs).some(function (inputId) {
      return getSectorStock(system.sectorId, inputId) < inputs[inputId];
    });
    const active = selected === id;
    const invalid = !Object.keys(inputs).length;
    parts.push(
      '<button class="build-option' + (short ? " short" : active ? " active" : "") + '" type="button"' +
        ' data-furnace-recipe="' + id + '"' + (invalid ? " disabled" : "") +
        ' aria-pressed="' + (active ? "true" : "false") + '"' +
        ' aria-label="Run the ' + (def ? def.name : id) + ' recipe">' +
        '<span class="b-emoji" aria-hidden="true">' + getMineralIcon(id) + '</span>' +
        '<span class="b-main">' +
          '<span class="b-name">' + getMineralName(id) + '</span>' +
          '<span class="b-yield">+' + formatAmount(units) + ' / turn · eats ' + (recipeText || "nothing") + '</span>' +
          '<span class="b-yield">have ' + (stockText || "—") + '</span>' +
        '</span>' +
        '<span class="b-cost">' + (active ? "ACTIVE" : short ? "SHORT" : "SELECT") + '</span>' +
      '</button>'
    );
  });
  parts.push("</div>");
  parts.push(
    '<p class="sheet-note">Whole batches are banked in this sector. A recipe with missing inputs stalls that Furnace instead of going negative.</p>'
  );
  parts.push(
    '<div class="sheet-action-row">' +
      '<button class="secondary-btn" type="button" data-furnace-recipe-back>BACK TO FURNACE</button>' +
    "</div>"
  );
  return parts.join("");
}

/* The five population building choices for one empty block. */
function housingBuildSheetHTML(system, blockIndex) {
  const currentMinerals = getSectorStock(system.sectorId, "minerals");
  const sector = getSector(system.sectorId);
  const region = getPopulationBlockRegion(system, blockIndex);
  const typeDef = region ? getPopulationRegionTypeDef(region.type) : null;
  const local = getPopulationBlockRegionSlot(system, blockIndex);
  const parts = [];
  parts.push(
    '<div class="sheet-section-head"><h3>REGION ' + (region ? region.x + "," + region.y : "?") +
      " · BLOCK " + (local + 1) + " / " + POPULATION_REGION_BLOCKS + "</h3>" +
      infoDisclosureHTML("Population building", infoBlocksText()) +
    "</div>" +
    '<div class="buildings-summary">' +
      '<span class="population-chip">👥 ' + getColonyPopulation(system) + "</span>" +
      '<span class="population-chip">🏠 ' + formatAmount(getColonyHousingCapacity(system)) + "</span>" +
      '<span class="population-chip">⛏ ' + formatAmount(currentMinerals) + "</span>" +
    "</div>"
  );
  if (typeDef) {
    parts.push(
      '<p class="sheet-note region-build-note"><b>' + typeDef.emoji + " " + typeDef.label.toUpperCase() +
        '</b> · ' + getPopulationRegionTypeEffectText(typeDef.id) + "</p>"
    );
  }
  parts.push(
    '<p class="sheet-note">Paid from ' + (sector ? sector.name : "this sector") +
    "; each building shows how many turns it takes, starting when you order it.</p>"
  );
  parts.push('<div class="build-list">');
  POPULATION_BUILDING_ORDER.forEach(function (type) {
    const def = getPopulationBuildingDef(type);
    const cost = def.cost.minerals || 0;
    const canAfford = currentMinerals >= cost;
    const short = Math.max(0, cost - currentMinerals);
    parts.push(
      '<button class="build-option population-build-option' + (canAfford ? "" : " short") + '" data-build-housing="' + type + '"' +
        (canAfford ? "" : " disabled") + ">" +
        '<span class="b-emoji" aria-hidden="true">' + def.emoji + "</span>" +
        '<span class="b-main">' +
          '<span class="b-name">' + def.name + "</span>" +
          '<span class="b-yield">' + populationBuildingYieldText(type, system, blockIndex) + "</span>" +
          '<span class="b-yield">' + def.desc + " · " + formatConstructionTurns(getBuildingBuildTurns(type, 1)) + "</span>" +
        "</span>" +
        '<span class="b-cost">' + cost + " ⛏" +
          "<small>" + (canAfford ? "CONSTRUCT" : "NEED " + short + " MORE") + "</small>" +
        "</span>" +
      "</button>"
    );
  });
  parts.push("</div>");
  parts.push(
    '<div class="sheet-action-row">' +
      '<button class="secondary-btn" type="button" data-housing-back>BACK TO POPULATION</button>' +
    "</div>"
  );
  return parts.join("");
}

/* ---------- population menu ---------- */

function planetDetailsHTML(system) {
  const planet = getPlanetBreakdown(system);
  const econ = getEconomy();
  const size = getPlanetSizeDef(system.planetSize);
  const totalSlots = getTotalSlots(system);
  const unlockedSlots = getMaxSlots(system);
  const lockedSlots = totalSlots - unlockedSlots;
  const used = getUsedSlots(system);
  const age = system.home ? null : Math.max(0, state.turn - system.foundedTurn);
  const workforce = planet.workforce;
  const report = planet.populationMaintenance;
  const idleNames = workforce.entries.filter(function (entry) {
    return !entry.underConstruction && entry.eligible && entry.workersRequired > 0 && entry.workersAssigned === 0;
  }).map(function (entry) { return BUILDINGS[entry.type].name; });
  const partialNames = workforce.entries.filter(function (entry) {
    return !entry.underConstruction && entry.eligible && entry.workersRequired > 0 &&
      entry.workersAssigned > 0 && entry.workersAssigned < entry.workersRequired;
  }).map(function (entry) { return BUILDINGS[entry.type].name; });
  const blockedNames = workforce.entries.filter(function (entry) {
    return !entry.underConstruction && !entry.eligible;
  }).map(function (entry) { return BUILDINGS[entry.type].name + " (" + entry.minPopulation + "+)"; });
  const happiness = Math.round(report.happiness);
  const groups = report.populationGroups || getColonySpecializations(system);
  const growthLabel = report.canGrow ? formatGrowthChance(report.growthAmount) : "PAUSED";
  const growthSub = report.canGrow
    ? "Each population block rolls its housing share"
    : populationGrowthBlockedText(report);
  const parts = [];

  parts.push(
    '<div class="sheet-summary">' +
      '<span class="big-icon" aria-hidden="true">👥</span>' +
      '<span class="big-value">' + report.population + "</span>" +
      '<span class="big-delta ' + (happiness >= 70 ? "text-good" : happiness >= 40 ? "text-gold" : "text-bad") + '">' +
        happiness + "% HAPPY</span>" +
    "</div>"
  );

  parts.push('<div class="sheet-section"><h3>POPULATION &amp; WORKFORCE</h3>');
  parts.push(breakdownRow("Population", String(report.population), {}));
  parts.push(breakdownRow("Happiness", happiness + "% · " + report.tier.label, {
    amountClass: happiness >= 70 ? "text-good" : happiness >= 40 ? "text-gold" : "text-bad"
  }));
  parts.push(breakdownRow("Energy supplied", Math.round(report.energyFulfillment * 100) + "%", {
    sub: formatEconomic(report.energySpent) + " of " + formatEconomic(report.energyRequired) + " ⚡",
    amountClass: report.energyFulfillment >= 1 ? "text-good" : report.energyFulfillment > 0 ? "text-gold" : "text-bad"
  }));
  parts.push(breakdownRow("Housing", formatEconomic(report.housingCapacity) + " / " + report.population, {
    sub: report.housingDeficit > 0
      ? formatEconomic(report.housingDeficit) + " people without a roof · " +
        (report.theaterBonus > 0 ? "+" + formatAmount(report.theaterBonus) + " theater happiness" : "population buildings supply housing")
      : "Everyone is housed" + (report.theaterBonus > 0 ? " · +" + formatAmount(report.theaterBonus) + " theater happiness" : ""),
    amountClass: report.housingDeficit > 0 ? "text-bad" : "text-good"
  }));
  SPECIALIZATION_ORDER.forEach(function (id) {
    const def = getSpecializationDef(id);
    const count = groups[id] || 0;
    parts.push(breakdownRow(def.emoji + " " + (count === 1 ? def.name.toUpperCase() : def.label), String(count), {
      sub: id === "worker"
        ? "Generic pool"
        : "Matching bonus in " + (id === "scientist" ? "Labs" : id === "engineer" ? "Mines and Power Plants" : "Embassies"),
      amountClass: id !== "worker" && groups[id] > 0 ? "text-good" : ""
    }));
  });
  parts.push(breakdownRow("Jobs staffed", workforce.jobsStaffed + " / " + workforce.jobsTotal, {
    sub: workforce.jobsTotal
      ? workforce.availableWorkers + " free workers · " + (workforce.hasOrders ? "explicit orders" : "auto " + getWorkerStrategyLabel(workforce.strategy))
      : "No worker posts yet",
    amountClass: workforce.idleJobs ? "text-bad" : "text-good"
  }));
  parts.push(breakdownRow("Blocked by population", String(workforce.blockedBuildings), {
    sub: blockedNames.length ? blockedNames.join(", ") : "Every facility meets its population gate",
    amountClass: workforce.blockedBuildings ? "text-bad" : "text-good"
  }));
  parts.push(breakdownRow("Idle buildings", String(workforce.idleBuildings), {
    sub: idleNames.length ? idleNames.join(", ") + " — no workers, no output" : "Every eligible building has a crew",
    amountClass: workforce.idleBuildings ? "text-bad" : "text-good"
  }));
  parts.push(breakdownRow("Understaffed", String(workforce.partialBuildings), {
    sub: partialNames.length ? partialNames.join(", ") + " — reduced output" : "Every crew is full",
    amountClass: workforce.partialBuildings ? "text-gold" : "text-good"
  }));
  parts.push(breakdownRow("Growth", growthLabel, {
    sub: growthSub,
    amountClass: report.canGrow ? "text-good" : "text-bad"
  }));
  parts.push("</div>");

  parts.push('<div class="sheet-section"><h3>LOCAL PRODUCTION (BASE)</h3>');
  ["energy", "minerals", "research"].forEach(function (key) {
    const meta = RESOURCE_META[key];
    const list = planet.sources[key] || [];
    if (!list.length) {
      parts.push(breakdownRow(meta.icon + " " + meta.name, "0", {}));
      return;
    }
    list.forEach(function (source) {
      parts.push(signedBreakdownRow(meta.icon + " " + source.label, source.amount, source.sub));
    });
  });
  if (planet.sources.influence.length) {
    planet.sources.influence.forEach(function (source) {
      parts.push(signedBreakdownRow("🏛 " + source.label, source.amount, source.sub));
    });
  }
  parts.push("</div>");

  parts.push('<div class="sheet-section"><h3>LOCAL UPKEEP</h3>');
  if (planet.upkeepItems.length) {
    planet.upkeepItems.forEach(function (item) {
      parts.push(signedBreakdownRow("⚡ " + item.label, -item.amount, item.sub));
    });
  } else {
    parts.push(breakdownRow("⚡ Energy upkeep", "0", {}));
  }
  (planet.mineralUpkeepItems || []).forEach(function (item) {
    parts.push(signedBreakdownRow("⛏ " + item.label, -item.amount, item.sub));
  });
  parts.push(
    breakdownRow("Net local energy", formatSigned(planet.localNetEnergy), {
      className: "total",
      amountClass: signedClass(planet.localNetEnergy)
    })
  );
  parts.push(
    breakdownRow("Net local minerals", formatSigned(planet.localNetMinerals), {
      className: "total",
      amountClass: signedClass(planet.localNetMinerals)
    })
  );
  parts.push("</div>");

  parts.push('<div class="sheet-section"><h3>MINERAL DEPOSITS</h3>');
  const deposits = typeof getColonyMineralDeposits === "function"
    ? getColonyMineralDeposits(system).filter(function (deposit) { return deposit.present; })
    : [];
  const workedDeposits = {};
  const assignedDeposits = {};
  (planet.mineSlots || []).forEach(function (mine) {
    if (!mine || !mine.mineral) return;
    assignedDeposits[mine.mineral] = (assignedDeposits[mine.mineral] || 0) + 1;
    if (mine.amount > 0) {
      workedDeposits[mine.mineral] = (workedDeposits[mine.mineral] || 0) + 1;
    }
  });
  if (!deposits.length) {
    parts.push(breakdownRow("Deposits", "NONE", { sub: "No raw mineral geology surveyed" }));
  } else {
    deposits.forEach(function (deposit) {
      const mines = workedDeposits[deposit.id] || 0;
      const assigned = assignedDeposits[deposit.id] || 0;
      parts.push(breakdownRow(getMineralIcon(deposit.id) + " " + getMineralName(deposit.id),
        Math.round(deposit.efficiency * 100) + "%", {
          sub: mines
            ? "Worked by " + mines + (mines === 1 ? " Mine" : " Mines") +
              " · only a level-" + getMineMineralMinLevel() + " Mine can take it"
            : assigned
              ? "Pinned on " + assigned + (assigned === 1 ? " Mine" : " Mines") +
                " · no crew yet · only a level-" + getMineMineralMinLevel() + " Mine can take it"
              : "No Mine working it · only a level-" + getMineMineralMinLevel() + " Mine can take it",
          amountClass: mines ? "text-good" : ""
        }));
    });
  }
  parts.push("</div>");

  parts.push('<div class="sheet-section"><h3>EMPIRE MODIFIERS</h3>');
  parts.push(breakdownRow("Empire stability", formatStability(state.stability) + " / 100", {
    sub: "Unrest: " + formatAmount(getUnrestChance(state.stability) * 100) + "% chance per turn"
  }));
  const ethic = getEthic();
  if (ethic) {
    if (ethic.mineralMult) parts.push(breakdownRow(ethic.name + " doctrine", "+10% minerals", {}));
    if (ethic.researchMult) parts.push(breakdownRow(ethic.name + " doctrine", "+10% research", {}));
  }
  parts.push("</div>");

  parts.push('<div class="sheet-section"><h3>COLONY RECORD</h3>');
  parts.push(breakdownRow("Founded", system.home ? "Turn 1 · capital" : "Turn " + system.foundedTurn, {}));
  if (age !== null) parts.push(breakdownRow("Colony age", age + (age === 1 ? " turn" : " turns"), {}));
  parts.push(breakdownRow("Planet size", size.name + " · " + size.slots + " slots", {
    sub: getBonusSlots(system) ? getBonusSlots(system) + " bonus " + (getBonusSlots(system) === 1 ? "slot" : "slots") + " rolled" : "No bonus slots"
  }));
  parts.push(breakdownRow("Building slots", used + " / " + unlockedSlots + " open", {
    sub: lockedSlots ? lockedSlots + " locked · " + totalSlots + " total" : totalSlots + " total"
  }));
  if (lockedSlots > 0) {
    const cost = getSlotUnlockCost(system);
    parts.push(breakdownRow("Next bonus slot", cost.energy + " ⚡ + " + cost.minerals + " ⛏", {
      sub: "Unlocked in slot order"
    }));
  }
  parts.push("</div>");

  parts.push('<p class="sheet-note">Local production above is before empire modifiers and only includes staffed work. Completed buildings pay their energy upkeep even without workers, and that upkeep is charged to this sector. Population maintenance is resolved first: the colony buys the energy its percentage share covers from this ledger, while housing comes from completed population buildings. Infrastructure upkeep is paid from what is left. Energy and minerals stay local; research flows straight into the active project and influence goes to the empire stockpile. Open the population card on the colony screen to change energy maintenance and build population blocks; open the production card to pin crews, place specialists and change auto substitution.</p>');
  return parts.join("");
}

/* ---------- research queue ---------- */

/* The queue sheet owns everything the TECH tab only summarises: the active
   project with its progress, the ordered waiting list and a one-tap add list
   of every currently unlocked technology. */
function researchQueueSheetHTML() {
  const queue = getResearchQueue();
  const activeId = state.tech.active;
  const activeTech = activeId ? TECHS[activeId] : null;
  const activeInfo = activeTech ? getResearchProgressInfo(activeTech.id) : null;
  const econ = getEconomy();
  const income = econ.income.research;
  const addable = getAddableResearchIds();
  const parts = [];

  parts.push(
    '<div class="sheet-summary research-queue-summary">' +
      '<span class="big-icon" aria-hidden="true">🧪</span>' +
      '<span class="big-value">' + queue.length + "</span>" +
      '<span class="big-delta">' + (activeTech
        ? "ACTIVE · 🔬 " + activeInfo.progress + "/" + activeTech.cost
        : "IDLE") + " · " + formatSigned(income) + "/TURN</span>" +
    "</div>"
  );

  parts.push('<div class="sheet-section"><h3>ACTIVE PROJECT</h3>');
  if (activeTech) {
    const info = activeInfo;
    parts.push(
      '<div class="research-active-card">' +
        '<div class="research-active-head">' +
          '<span class="research-active-emoji" aria-hidden="true">' + activeTech.emoji + "</span>" +
          '<span class="research-active-name">' + activeTech.name + "</span>" +
          '<span class="tech-state active">ACTIVE</span>' +
        "</div>" +
        '<div class="tech-progress">' +
          '<div class="tech-progress-head">' +
            '<span>PROGRESS · <b>' + Math.round(info.percent) + "%</b></span>" +
            '<span><b>' + info.progress + "</b> / " + activeTech.cost + " 🔬</span>" +
          "</div>" +
          '<div class="progress-track research-progress-track">' +
            '<div class="progress-fill" style="width:' + info.percent.toFixed(1) + '%"></div>' +
          "</div>" +
        "</div>" +
        '<div class="research-active-meta">' +
          "<span>" + getResearchEtaText(activeTech.id, income) + "</span>" +
          "<span>⚡ " + getTechEnergyUpkeep(activeTech.id) + " / TURN</span>" +
        "</div>" +
      "</div>"
    );
  } else {
    parts.push(
      '<p class="queue-empty">No project is running. ' +
        (queue.length
          ? "The queue is waiting for a prerequisite to unlock."
          : "Pick a technology below or on the TECH tab to begin.") +
      "</p>"
    );
  }
  parts.push("</div>");

  parts.push('<div class="sheet-section"><h3>WAITING QUEUE · ' + queue.length + "</h3>");
  if (!queue.length) {
    parts.push('<p class="queue-empty">Nothing is waiting. A finished project leaves the directorate idle until you choose another; the TECH tab icon turns orange when science is being lost with no project running.</p>');
  } else {
    parts.push('<div class="research-queue-list">' +
      queue.map(function (id, index) { return researchQueueRowHTML(id, index, queue.length); }).join("") +
    "</div>");
    parts.push('<p class="queue-note">Use ↑ and ↓ to swap a project with its neighbour. A row cannot move above a prerequisite it still needs, and removing a prerequisite also removes the queued projects that depend on it. The first ready entry starts on the turn the active project completes.</p>');
  }
  parts.push("</div>");

  parts.push('<div class="sheet-section"><h3>ADD RESEARCH</h3>');
  if (!addable.length) {
    parts.push('<p class="queue-empty">No other technology is ready. Finish or queue a prerequisite and the next level appears here.</p>');
  } else {
    TECH_CATEGORIES.forEach(function (category) {
      const ids = addable.filter(function (id) { return TECHS[id].category === category.id; });
      if (!ids.length) return;
      parts.push(
        '<div class="research-add-group">' +
          '<div class="research-add-group-head">' + category.emoji + " " + category.label + "</div>" +
          ids.map(researchQueueAddRowHTML).join("") +
        "</div>"
      );
    });
    parts.push('<p class="queue-note">The list offers a technology only when its prerequisites are complete or already active/queued before it. A waiting entry starts automatically when its prerequisite completes.</p>');
  }
  parts.push("</div>");

  parts.push('<p class="sheet-note">Clicking a ready technology card on the TECH tab also adds it here; with no project running it starts at once. A card whose prerequisite is active or queued can be queued too, but a card missing its prerequisite keeps QUEUE disabled. The active project draws its energy upkeep from the capital sector every turn, and every point of science produced goes into it before the next queue entry is touched.</p>');
  return parts.join("");
}

function researchQueueRowHTML(id, index, total) {
  const tech = TECHS[id];
  if (!tech) return "";
  const info = getResearchProgressInfo(id);
  const lockReason = techLockReason(id);
  const category = TECH_CATEGORIES.find(function (entry) { return entry.id === tech.category; });
  const categoryLabel = category ? category.label : (tech.category || "").toUpperCase();
  return (
    '<div class="research-queue-row' + (lockReason ? " locked" : "") + '">' +
      '<span class="research-queue-index" aria-hidden="true">' + (index + 1) + "</span>" +
      '<span class="research-queue-main">' +
        '<span class="research-queue-name">' + tech.emoji + " " + tech.name + "</span>" +
        '<span class="research-queue-meta">' + tech.cost + " 🔬 · " + categoryLabel +
          (lockReason ? " · WAITING" : "") + "</span>" +
        (info.progress > 0
          ? '<span class="research-queue-track"><span style="width:' + info.percent.toFixed(1) + '%"></span></span>'
          : "") +
        (lockReason ? '<span class="research-queue-lock">🔒 ' + lockReason + "</span>" : "") +
      "</span>" +
      '<span class="research-queue-actions">' +
        '<button class="research-queue-btn" type="button" data-tech-queue-up="' + id + '"' +
          ' aria-label="Move ' + tech.name + ' up" title="Move up"' +
          (canMoveResearchInQueue(id, -1) ? "" : " disabled") + ">↑</button>" +
        '<button class="research-queue-btn" type="button" data-tech-queue-down="' + id + '"' +
          ' aria-label="Move ' + tech.name + ' down" title="Move down"' +
          (canMoveResearchInQueue(id, 1) ? "" : " disabled") + ">↓</button>" +
        '<button class="research-queue-btn remove" type="button" data-tech-queue-remove="' + id + '"' +
          ' aria-label="Remove ' + tech.name + ' from the queue" title="Remove">×</button>' +
      "</span>" +
    "</div>"
  );
}

function researchQueueAddRowHTML(id) {
  const tech = TECHS[id];
  if (!tech) return "";
  const category = TECH_CATEGORIES.find(function (entry) { return entry.id === tech.category; });
  const lockReason = techLockReason(id);
  return (
    '<button class="research-add-row' + (lockReason ? " waiting" : "") + '" type="button" data-tech-queue-add="' + id + '"' +
      ' aria-label="Add ' + tech.name + ' to the research queue">' +
      '<span class="research-add-emoji" aria-hidden="true">' + tech.emoji + "</span>" +
      '<span class="research-add-main">' +
        '<span class="research-add-name">' + tech.name + "</span>" +
        '<span class="research-add-meta">' + tech.cost + " 🔬 · " +
          (category ? category.label : "TECHNOLOGY") + (lockReason ? " · LOCKED UNTIL PREREQUISITE" : "") + "</span>" +
      "</span>" +
      '<span class="research-add-action' + (lockReason ? " waiting" : "") + '">' +
        (lockReason ? "+ WAIT" : "+ ADD") + "</span>" +
    "</button>"
  );
}
