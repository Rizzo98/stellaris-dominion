/* ============================================================
   RESOURCES — labels, icons and display order
   RESOURCE_META is used by the top bar, sheets and effect pills.
   ============================================================ */

const RESOURCE_META = {
  energy: { name: "Energy", icon: "⚡" },
  minerals: { name: "Minerals", icon: "⛏" },
  research: { name: "Research", icon: "🔬" },
  influence: { name: "Influence", icon: "🏛" },
  stability: { name: "Stability", icon: "⚖" },
  /* People are not a stockpile, but unrest cards can move them and effect
     pills/summaries need a label and an icon. */
  population: { name: "Population", icon: "👥" }
};
const RESOURCE_KEYS = ["energy", "minerals", "research", "influence"];

/* Strategic minerals are declared once in CONFIG.minerals.types. Mirroring
   their name and icon here lets the shared resource helpers (effect pills,
   generic chip labels) name Iridium or Lumite without a second table to
   maintain. They are deliberately NOT part of RESOURCE_KEYS: the top bar
   keeps its four standard stocks, and the strategic stock is read from the
   sector ledger where it belongs. */
((CONFIG && CONFIG.minerals && CONFIG.minerals.types) || []).forEach(function (type) {
  if (!type || typeof type.id !== "string" || !type.id) return;
  RESOURCE_META[type.id] = { name: type.name || type.id, icon: type.emoji || "◆" };
});
