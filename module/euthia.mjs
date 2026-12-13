/**
 * Euthia: Torment of Resurrection — unofficial game system for Foundry VTT (v13/v14).
 */
import { EUTHIA } from "./config.mjs";
import { ACTOR_MODELS, ITEM_MODELS } from "./data.mjs";
import { HeroSheet, MonsterSheet, PieceSheet, EuthiaItemSheet, newRoundFor } from "./sheets.mjs";
import { heroRoll, heroAttack, monsterAttack, onRenderChatMessage, parseRanges, registerRolls } from "./rolls.mjs";
import { registerSocket } from "./socket.mjs";
import { registerSolo, addToCache, resetSolo, cacheCounts } from "./solo.mjs";
import { setupTable, dealShops } from "./table.mjs";
import { registerMap, createMapScene, setupMapStack, revealMapTile, mapStackInfo, drawMonster, drawElite } from "./map.mjs";

const DEFAULT_IMG = {
  hero: "icons/svg/mystery-man.svg",
  monster: "icons/svg/skull.svg",
  piece: "icons/svg/coins.svg",
  ability: "icons/svg/book.svg",
  weapon: "icons/svg/sword.svg",
  armor: "icons/svg/shield.svg",
  jewelry: "icons/svg/ring.svg",
  consumable: "icons/svg/tankard.svg",
  gem: "icons/svg/sun.svg",
  essence: "icons/svg/fire.svg",
  resource: "icons/svg/mountain.svg",
  quest: "icons/svg/scroll.svg"
};

Hooks.once("init", () => {
  console.log("Euthia | Initializing system");
  CONFIG.EUTHIA = EUTHIA;

  Object.assign(CONFIG.Actor.dataModels, ACTOR_MODELS);
  Object.assign(CONFIG.Item.dataModels, ITEM_MODELS);

  CONFIG.Actor.trackableAttributes = {
    hero: { bar: ["health"], value: ["reputation", "gold", "gaar", "hope", "move"] },
    monster: { bar: [], value: ["health.damage", "health.max"] }
  };

  const Actors = foundry.documents.collections?.Actors ?? globalThis.Actors;
  const Items = foundry.documents.collections?.Items ?? globalThis.Items;
  Actors.registerSheet("euthia", HeroSheet, { types: ["hero"], makeDefault: true, label: "Euthia Hero Sheet" });
  Actors.registerSheet("euthia", MonsterSheet, { types: ["monster"], makeDefault: true, label: "Euthia Monster Sheet" });
  Actors.registerSheet("euthia", PieceSheet, { types: ["piece"], makeDefault: true, label: "Euthia Game Piece" });
  Items.registerSheet("euthia", EuthiaItemSheet, { makeDefault: true, label: "Euthia Item Sheet" });

  game.settings.register("euthia", "gameMode", {
    name: "Game mode",
    hint: "Solo and Cooperative use Combat cards and the Silver/Gold caches for the Monster. Competitive uses a human Monster-player.",
    scope: "world",
    config: true,
    type: String,
    choices: EUTHIA.gameModes,
    default: "solo",
    onChange: () => Object.values(ui.windows ?? {}).forEach(w => w.render?.())
  });
  game.settings.register("euthia", "players", {
    name: "Number of players",
    hint: "Used to decide which player-count Hero tiles are in play (e.g. Prospector, Soul Bound).",
    scope: "world",
    config: true,
    type: Number,
    choices: { 1: "1", 2: "2", 3: "3", 4: "4" },
    default: 1
  });
  registerSolo();
  registerMap();
  registerRolls();

  Handlebars.registerHelper("euthiaEq", (a, b) => a === b);
  const loadTemplates = foundry.applications.handlebars?.loadTemplates ?? globalThis.loadTemplates;
  loadTemplates({ euthiaItemRow: "systems/euthia/templates/item-row.hbs" });

  game.euthia = {
    heroRoll,
    heroAttack,
    monsterAttack,
    parseRanges,
    newRoundFor,
    addToCache,
    resetSolo,
    cacheCounts,
    createMapScene,
    setupTable,
    dealShops,
    setupMapStack,
    revealMapTile,
    mapStackInfo,
    drawMonster,
    drawElite,
    /** Start a new round for every Hero (GM). */
    async newRound() {
      for (const a of game.actors.filter(a => a.type === "hero")) await newRoundFor(a);
      ui.notifications.info("New round: Action tokens restored, tiles readied, Gems flipped active.");
    }
  };
});

Hooks.once("ready", () => registerSocket());

/* Default images and Hero token settings. */
Hooks.on("preCreateActor", (doc, data) => {
  if (!data.img && DEFAULT_IMG[doc.type]) doc.updateSource({ img: DEFAULT_IMG[doc.type] });
  if (doc.type === "hero" && !foundry.utils.hasProperty(data, "prototypeToken.actorLink")) {
    doc.updateSource({ "prototypeToken.actorLink": true, "prototypeToken.disposition": 1 });
  }
});
Hooks.on("preCreateItem", (doc, data) => {
  if (!data.img && DEFAULT_IMG[doc.type]) doc.updateSource({ img: DEFAULT_IMG[doc.type] });
});

/* Chat card buttons. */
Hooks.on("renderChatMessageHTML", onRenderChatMessage);

/* Re-render open sheets when the solo caches change. */
Hooks.on("updateSetting", setting => {
  if (setting.key === "euthia.solo") {
    for (const app of foundry.applications.instances?.values?.() ?? []) {
      if (app.document?.documentName === "Actor" && app.document.system?.constructor) app.render();
    }
  }
});

/* Equipping/unequipping items with Health changes current Health too (Rulebook p. 28). */
function healthBonus(item, location) {
  const s = item.system;
  if (item.type === "gem") return location === "socketed" && s.gemType === "ruby" ? 1 : 0;
  if (!["ability", "weapon", "armor", "jewelry"].includes(item.type)) return 0;
  return location === "equipped" ? Number(s.health || 0) : 0;
}

Hooks.on("preUpdateItem", (item, changes, options) => {
  if (item.parent?.type !== "hero") return;
  if (!foundry.utils.hasProperty(changes, "system.location") && !foundry.utils.hasProperty(changes, "system.health")) return;
  options.euthiaBefore = healthBonus(item, item.system.location);
});

Hooks.on("updateItem", async (item, changes, options, userId) => {
  if (userId !== game.user.id || options.euthiaBefore === undefined) return;
  const actor = item.parent;
  const delta = healthBonus(item, item.system.location) - options.euthiaBefore;
  if (!delta) return;
  const value = actor.system.health.value + delta;
  if (value <= 0) ui.notifications.warn("You may not unequip an Item that would reduce your Health to zero.");
  await actor.update({ "system.health.value": Math.max(1, value) });
});

Hooks.on("createItem", async (item, options, userId) => {
  if (userId !== game.user.id || item.parent?.type !== "hero") return;
  const delta = healthBonus(item, item.system.location);
  if (delta) await item.parent.update({ "system.health.value": item.parent.system.health.value + delta });
});
