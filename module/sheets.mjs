import { EUTHIA, choices } from "./config.mjs";
import { heroRoll, heroAttack, monsterAttack, parseRanges, formatRanges } from "./rolls.mjs";
import { isSoloLike, addToCache, cacheCounts } from "./solo.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2, ItemSheetV2 } = foundry.applications.sheets;
const TextEditorImpl = () => foundry.applications.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
const FilePickerImpl = () => foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
const confirm = (title, content) => foundry.applications.api.DialogV2.confirm({ window: { title }, content });

export const TYPE_LABELS = {
  ability: "Ability", weapon: "Weapon / Shield", armor: "Armor", jewelry: "Jewelry", consumable: "Consumable",
  gem: "Gem", essence: "Essence", resource: "Natural Resource", quest: "Quest / Trophy"
};

/** Locations allowed for each item type. */
function allowedLocations(item) {
  const tile = item.system.heroTile ? ["hidden", "supply"] : [];
  switch (item.type) {
    case "ability": return ["hidden", "supply", "equipped"];
    case "weapon":
    case "armor":
    case "jewelry": return [...tile, "equipped", "sack"];
    case "gem":
    case "essence": return ["slot", "sack", "socketed"];
    case "quest": return ["supply", "sack"];
    default: return [...tile, "sack"];
  }
}

/** Does a Hero tile's player-count tag match the current game? */
export function tileInPlay(item) {
  const tag = (item.system.players || "").toLowerCase();
  if (!tag) return true;
  const mode = game.settings.get("euthia", "gameMode");
  const n = game.settings.get("euthia", "players");
  if (mode !== "competitive") return tag.includes("solo");
  if (tag.includes("2-4")) return n >= 2;
  if (tag.includes("3-4")) return n >= 3;
  return tag.split(",").map(t => t.trim()).includes(String(n));
}

async function enrich(text, doc) {
  return TextEditorImpl().enrichHTML(text ?? "", { relativeTo: doc, secrets: doc.isOwner });
}

async function editImage(doc, current) {
  const fp = new (FilePickerImpl())({ type: "image", current, callback: path => doc.update({ img: path }) });
  return fp.browse();
}

function dragData(event) {
  try {
    return TextEditorImpl().getDragEventData(event);
  } catch {
    return null;
  }
}

/* -------------------------------------------- */
/*  Hero sheet                                  */
/* -------------------------------------------- */

export class HeroSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["euthia", "sheet", "actor", "hero"],
    position: { width: 880, height: 920 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      heroRoll: HeroSheet.#onHeroRoll,
      attack: HeroSheet.#onAttack,
      useItem: HeroSheet.#onUseItem,
      editItem: HeroSheet.#onEditItem,
      deleteItem: HeroSheet.#onDeleteItem,
      createItem: HeroSheet.#onCreateItem,
      adjust: HeroSheet.#onAdjust,
      toggleAction: HeroSheet.#onToggleAction,
      unveil: HeroSheet.#onUnveil,
      train: HeroSheet.#onTrain,
      newRound: HeroSheet.#onNewRound,
      newCombat: HeroSheet.#onNewCombat,
      hopeToGaar: HeroSheet.#onHopeToGaar,
      gainCard: HeroSheet.#onGainCard,
      convertSilver: HeroSheet.#onConvertSilver,
      sellGold: HeroSheet.#onSellGold,
      editImg: HeroSheet.#onEditImg,
      setTab: HeroSheet.#onSetTab
    }
  };

  static PARTS = {
    sheet: { template: "systems/euthia/templates/hero-sheet.hbs", scrollable: [".euthia-scroll"] }
  };

  tabGroups = { primary: "board" };

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const actor = this.document;
    const sys = actor.system;
    const rows = actor.items.contents.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)).map(i => this.#row(i));
    const by = pred => rows.filter(pred);
    const heroCfg = EUTHIA.heroes[sys.hero] ?? {};
    const hidden = by(r => r.location === "hidden").sort((a, b) => a.reputation - b.reputation);
    Object.assign(ctx, {
      actor,
      system: sys,
      editable: this.isEditable,
      heroChoices: choices(EUTHIA.heroes),
      fourthChoices: { "": "—", mining: "Mining", trade: "Trade", combat: "Combat" },
      heroColor: heroCfg.color ?? "#888",
      isSkoldur: sys.hero === "skoldur",
      isHoxir: sys.hero === "hoxir",
      solo: isSoloLike(),
      mode: EUTHIA.gameModes[game.settings.get("euthia", "gameMode")],
      cache: cacheCounts(),
      heroSlots: by(r => r.location === "equipped" && ["weapon", "ability"].includes(r.type)),
      equipment: by(r => r.location === "equipped" && !["weapon", "ability"].includes(r.type)),
      sack: by(r => r.location === "sack"),
      slots: by(r => r.location === "slot"),
      supply: by(r => r.location === "supply" && r.type !== "quest"),
      hidden,
      quests: by(r => r.type === "quest"),
      sackOver: sys.sackUsed > sys.sackCapacity,
      healthTrack: Array.from({ length: sys.health.max }, (_, i) => ({ n: i + 1, filled: i < sys.health.value })),
      gaarTrack: Array.from({ length: Math.max(4, sys.gaar) }, (_, i) => ({ filled: i < sys.gaar })),
      tab: this.tabGroups.primary
    });
    ctx.tabBoard = ctx.tab === "board";
    ctx.tabTiles = ctx.tab === "tiles";
    ctx.tabScore = ctx.tab === "score";
    ctx.canUnveil = hidden.filter(r => r.inPlay && r.reputation <= sys.reputation).length;
    ctx.nextUnveil = hidden.find(r => r.inPlay && r.reputation > sys.reputation)?.reputation ?? null;
    return ctx;
  }

  #row(item) {
    const s = item.system;
    const hosts = this.document.items.filter(h =>
      h.system.location === "equipped" &&
      ((item.type === "gem" && (h.system.gemSlots ?? 0) > 0) || (item.type === "essence" && h.type === "ability")));
    const locOptions = allowedLocations(item).flatMap(loc => {
      if (loc !== "socketed") return [{ value: loc, label: EUTHIA.locations[loc], selected: s.location === loc }];
      return hosts.map(h => ({ value: `socketed:${h.id}`, label: `On: ${h.name}`, selected: s.location === "socketed" && s.host === h.id }));
    });
    const sockets = this.document.items.filter(g => g.system.location === "socketed" && g.system.host === item.id)
      .map(g => ({ id: g.id, name: g.name, img: g.img, active: g.system.active ?? true }));
    const isTileForSale = s.location === "supply" && item.type !== "quest";
    return {
      id: item.id,
      name: item.name,
      img: item.img,
      type: item.type,
      typeLabel: TYPE_LABELS[item.type],
      location: s.location,
      exhausted: s.exhausted,
      inactive: item.type === "gem" && !s.active,
      reputation: s.reputation ?? 0,
      inPlay: tileInPlay(item),
      players: s.players,
      cost: item.type === "ability" ? s.cost : s.price?.buy ?? 0,
      timing: s.timing ? EUTHIA.timings[s.timing] : "",
      canAttack: ["weapon", "ability"].includes(item.type) && parseRanges(s.ranges).length > 0 && ["heroAttack", "firstStrike", ""].includes(s.timing),
      ranges: formatRanges(s.ranges),
      health: s.health || 0,
      sacks: s.sacks || 0,
      necro: s.necro || 0,
      condition: s.condition || 0,
      train: isTileForSale,
      locOptions,
      sockets
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const el = this.element;
    el.querySelectorAll("select.euthia-loc").forEach(sel => sel.addEventListener("change", ev => this.#onChangeLocation(ev)));
    el.querySelectorAll(".euthia-item[data-item-id]").forEach(li => {
      li.setAttribute("draggable", "true");
      li.addEventListener("dragstart", ev => {
        const item = this.document.items.get(li.dataset.itemId);
        if (item) ev.dataTransfer.setData("text/plain", JSON.stringify(item.toDragData()));
      });
    });
    if (!this._euthiaDrop) {
      this._euthiaDrop = true;
      el.addEventListener("dragover", ev => ev.preventDefault());
      el.addEventListener("drop", ev => this.#onDropEuthia(ev));
    }
  }

  /** Replace the default drop so the panel an item lands on decides its location. */
  async _onDrop(event) {
    return this.#onDropEuthia(event);
  }

  async #onDropEuthia(event) {
    if (event._euthiaHandled) return;
    event._euthiaHandled = true;
    event.preventDefault();
    if (!this.isEditable) return;
    const data = dragData(event);
    if (data?.type !== "Item") return;
    const item = await fromUuid(data.uuid);
    if (!item) return;
    const zone = event.target.closest("[data-drop-location]")?.dataset.dropLocation;
    if (item.parent === this.document) {
      if (zone && allowedLocations(item).includes(zone)) await item.update({ "system.location": zone });
      return;
    }
    const itemData = item.toObject();
    delete itemData._id;
    const loc = zone && allowedLocations(item).includes(zone) ? zone : defaultLocation(item);
    foundry.utils.setProperty(itemData, "system.location", loc);
    return this.document.createEmbeddedDocuments("Item", [itemData]);
  }

  async #onChangeLocation(ev) {
    const item = this.document.items.get(ev.currentTarget.dataset.itemId);
    if (!item) return;
    const [loc, host] = ev.currentTarget.value.split(":");
    await item.update({ "system.location": loc, "system.host": host ?? "" });
  }

  static #item(target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    return this.document.items.get(id);
  }

  static #onSetTab(event, target) {
    this.tabGroups.primary = target.dataset.tab;
    this.render();
  }

  static async #onHeroRoll() {
    return heroRoll(this.document);
  }

  static async #onAttack(event, target) {
    const item = HeroSheet.#item.call(this, target);
    if (item) return heroAttack(this.document, item);
  }

  static async #onUseItem(event, target) {
    const item = HeroSheet.#item.call(this, target);
    if (!item) return;
    const actor = this.document;
    const s = item.system;
    switch (item.type) {
      case "gem":
        return item.update({ "system.active": !s.active });
      case "consumable": {
        const ok = await confirm(`Use ${item.name}?`, `<p>The item will be discarded.${s.heal ? ` Heal ${s.heal}.` : ""}${s.move ? ` +${s.move} Move.` : ""}${s.teleport ? ` Teleport ${s.teleport}.` : ""}</p>`);
        if (!ok) return;
        const upd = {};
        if (s.heal) upd["system.health.value"] = Math.min(actor.system.health.max, actor.system.health.value + s.heal);
        if (s.move) upd["system.move"] = actor.system.move + s.move;
        if (Object.keys(upd).length) await actor.update(upd);
        await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="euthia-card"><h3>${actor.name} uses ${item.name}</h3>${await enrich(s.description, item)}</div>` });
        return item.delete();
      }
      case "essence": {
        const eff = EUTHIA.essences[s.element]?.effect ?? "";
        const ok = await confirm(`Use ${item.name}?`, `<p>${eff}. The Essence will be discarded.</p>`);
        if (!ok) return;
        if (s.element === "water") await actor.update({ "system.health.value": Math.min(actor.system.health.max, actor.system.health.value + 4) });
        await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="euthia-card"><h3>${actor.name} uses ${item.name}</h3><p>${eff}</p></div>` });
        return item.delete();
      }
      default:
        if (parseRanges(s.ranges).length && !["heroAttack", "firstStrike"].includes(s.timing) && !s.exhausted) {
          return heroRoll(actor, { label: item.name, ranges: s.ranges, item });
        }
        return item.update({ "system.exhausted": !s.exhausted });
    }
  }

  static #onEditItem(event, target) {
    HeroSheet.#item.call(this, target)?.sheet.render(true);
  }

  static async #onDeleteItem(event, target) {
    const item = HeroSheet.#item.call(this, target);
    if (!item) return;
    if (await confirm("Remove item", `<p>Remove <b>${item.name}</b> from this Hero?</p>`)) return item.delete();
  }

  static async #onCreateItem(event, target) {
    const type = target.dataset.type ?? "consumable";
    const location = target.dataset.location ?? "sack";
    const [item] = await this.document.createEmbeddedDocuments("Item", [{ name: `New ${TYPE_LABELS[type]}`, type, system: { location } }]);
    item?.sheet.render(true);
  }

  static async #onAdjust(event, target) {
    const path = target.dataset.path;
    const delta = Number(target.dataset.delta);
    const cur = foundry.utils.getProperty(this.document, path) ?? 0;
    let value = cur + delta;
    if (path === "system.health.value") value = Math.clamp(value, 0, this.document.system.health.max);
    else if (path !== "system.reputation") value = Math.max(0, value);
    return this.document.update({ [path]: value });
  }

  static #onToggleAction(event, target) {
    const path = `system.actions.${target.dataset.key}`;
    return this.document.update({ [path]: !foundry.utils.getProperty(this.document, path) });
  }

  static async #onUnveil() {
    const actor = this.document;
    const rep = actor.system.reputation;
    const tiles = actor.items.filter(i => i.system.location === "hidden" && (i.system.reputation ?? 0) <= rep && tileInPlay(i));
    if (!tiles.length) return ui.notifications.info("No Hero tiles available at your Reputation.");
    if (actor.system.gold < 1) return ui.notifications.warn("Unveiling costs 1 Gold (during a Trade Action).");
    await actor.update({ "system.gold": actor.system.gold - 1 });
    await actor.updateEmbeddedDocuments("Item", tiles.map(t => ({ _id: t.id, "system.location": "supply" })));
    const groups = {};
    for (const t of tiles) (groups[t.system.reputation] ??= []).push(t.name);
    const dupes = Object.values(groups).filter(g => g.length > 1);
    const note = dupes.length ? `<p>Tiles with the same Reputation (${dupes.map(g => g.join(" / ")).join("; ")}): keep one and remove the other.</p>` : "";
    return ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="euthia-card"><h3>${actor.name} unveils Hero tiles (1 Gold)</h3><ul>${tiles.map(t => `<li>${t.name}</li>`).join("")}</ul>${note}</div>`
    });
  }

  static async #onTrain(event, target) {
    const item = HeroSheet.#item.call(this, target);
    if (!item) return;
    const actor = this.document;
    const cost = item.type === "ability" ? item.system.cost : item.system.price?.buy ?? 0;
    const verb = item.type === "ability" ? "Train" : "Buy";
    const ok = await confirm(`${verb} ${item.name}`, `<p>${verb} <b>${item.name}</b> for <b>${cost}</b> Gold (you have ${actor.system.gold})? Only during a Trade Action.</p>`);
    if (!ok) return;
    if (actor.system.gold < cost) return ui.notifications.warn("Not enough Gold.");
    await actor.update({ "system.gold": actor.system.gold - cost });
    return item.update({ "system.location": "equipped", "system.exhausted": false });
  }

  static async #onNewRound() {
    await newRoundFor(this.document);
    ui.notifications.info(`${this.document.name}: new round.`);
  }

  static async #onNewCombat() {
    return this.document.update({ "system.hope": 0 });
  }

  static async #onHopeToGaar() {
    const a = this.document;
    if (a.system.hope < 2) return ui.notifications.warn("You need 2 points on the Die of Hope.");
    return a.update({ "system.hope": a.system.hope - 2, "system.gaar": a.system.gaar + 1 });
  }

  /** Gain Silver/Gold cards; in Solo/Coop the same cards also go to the caches. */
  static async #onGainCard(event, target) {
    const type = target.dataset.type;
    const a = this.document;
    await a.update({ [`system.cards.${type}`]: a.system.cards[type] + 1 });
    if (type === "silver") await addToCache(1, 0);
    else await addToCache(0, 1);
  }

  static async #onConvertSilver() {
    const a = this.document;
    if (a.system.cards.silver < 4) return ui.notifications.warn("You need 4 Silver cards.");
    return a.update({ "system.cards.silver": a.system.cards.silver - 4, "system.cards.gold": a.system.cards.gold + 1 });
  }

  static async #onSellGold() {
    const a = this.document;
    if (a.system.cards.gold < 1) return ui.notifications.warn("No Gold cards.");
    return a.update({ "system.cards.gold": a.system.cards.gold - 1, "system.gold": a.system.gold + 1 });
  }

  static #onEditImg() {
    return editImage(this.document, this.document.img);
  }
}

function defaultLocation(item) {
  if (item.system.heroTile) return item.system.starting ? "equipped" : "hidden";
  switch (item.type) {
    case "ability": return "hidden";
    case "gem":
    case "essence": return "slot";
    case "quest": return "supply";
    default: return "sack";
  }
}

/** Start of round: restore the 3 Action tokens, ready exhausted tiles, flip Gems active. Solo/Coop: +1 Silver to the cache. */
export async function newRoundFor(actor) {
  await actor.update({ "system.actions.mining": true, "system.actions.trade": true, "system.actions.combat": true, "system.move": 0 });
  const upd = actor.items.filter(i => i.system.exhausted || (i.type === "gem" && !i.system.active))
    .map(i => ({ _id: i.id, "system.exhausted": false, ...(i.type === "gem" ? { "system.active": true } : {}) }));
  if (upd.length) await actor.updateEmbeddedDocuments("Item", upd);
  await addToCache(1, 0);
}

/* -------------------------------------------- */
/*  Monster sheet                               */
/* -------------------------------------------- */

export class MonsterSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["euthia", "sheet", "actor", "monster"],
    position: { width: 640, height: 800 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      attack: MonsterSheet.#onAttack,
      prepare: MonsterSheet.#onPrepare,
      adjust: MonsterSheet.#onAdjust,
      editImg: MonsterSheet.#onEditImg
    }
  };

  static PARTS = {
    sheet: { template: "systems/euthia/templates/monster-sheet.hbs", scrollable: [".euthia-scroll"] }
  };

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const actor = this.document;
    Object.assign(ctx, {
      actor,
      system: actor.system,
      editable: this.isEditable,
      levelChoices: { 1: "I", 2: "II", 3: "III" },
      rangesHTML: formatRanges(actor.system.ranges),
      swords: "⚔".repeat(actor.system.level),
      solo: isSoloLike(),
      cache: cacheCounts()
    });
    return ctx;
  }

  static #onAttack() {
    return monsterAttack(this.document);
  }

  static async #onPrepare() {
    const s = this.document.system;
    await this.document.update({
      "system.health.damage": 0,
      "system.pool": { chaos: s.chaos, gaar: s.gaar, heroMod: 0, damageMod: 0, ongoingCV: 0, regen: 0 }
    });
    const solo = isSoloLike();
    if (solo) await addToCache(s.silver, s.gold);
    return ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.document }),
      content: `<div class="euthia-card"><h3>Combat: ${this.document.name}</h3>
        <p>Health ${s.health.max}. The Monster gets ${s.chaos} Chaos and ${s.gaar} Gaar.
        ${solo ? `${s.silver} Silver and ${s.gold} Gold cards were added to the caches.` : `The Monster-player draws ${s.silver} Silver and ${s.gold} Gold cards.`}</p>
        ${s.penalty ? `<p>Hero Roll Penalty: ${s.penalty}</p>` : ""}
        <p>Reset the Hero's Die of Hope. First Strike, then Combat Rounds: Healing → Monster Attack → Healing → Hero Attack.</p></div>`
    });
  }

  static #onAdjust(event, target) {
    const path = target.dataset.path;
    const cur = foundry.utils.getProperty(this.document, path) ?? 0;
    return this.document.update({ [path]: Math.max(0, cur + Number(target.dataset.delta)) });
  }

  static #onEditImg() {
    return editImage(this.document, this.document.img);
  }
}

/* -------------------------------------------- */
/*  Item sheet                                  */
/* -------------------------------------------- */

export class EuthiaItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["euthia", "sheet", "item"],
    position: { width: 580, height: 720 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      editImg: EuthiaItemSheet.#onEditImg
    }
  };

  static PARTS = {
    sheet: { template: "systems/euthia/templates/item-sheet.hbs", scrollable: [".euthia-scroll"] }
  };

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const item = this.document;
    const t = item.type;
    Object.assign(ctx, {
      item,
      system: item.system,
      editable: this.isEditable,
      typeLabel: TYPE_LABELS[t],
      is: Object.fromEntries(Object.keys(TYPE_LABELS).map(k => [k, k === t])),
      hasPrice: ["weapon", "armor", "jewelry", "consumable"].includes(t),
      hasRanges: ["weapon", "ability"].includes(t),
      hasHealth: ["ability", "weapon", "armor", "jewelry"].includes(t),
      hasGemSlots: ["weapon", "armor", "jewelry"].includes(t),
      hasCondition: ["ability", "weapon", "armor", "jewelry"].includes(t),
      canBeTile: ["weapon", "armor", "jewelry", "consumable"].includes(t),
      isHeroTile: t === "ability" || item.system.heroTile,
      rangesHTML: formatRanges(item.system.ranges),
      descriptionHTML: await enrich(item.system.description, item),
      c: {
        locations: Object.fromEntries(allowedLocations(item).map(l => [l, EUTHIA.locations[l]])),
        timings: { "": "—", ...EUTHIA.timings },
        heroes: { "": "—", ...choices(EUTHIA.heroes) },
        abilityKinds: EUTHIA.abilityKinds,
        weaponKinds: EUTHIA.weaponKinds,
        armorParts: EUTHIA.armorParts,
        jewelryKinds: EUTHIA.jewelryKinds,
        consumableKinds: EUTHIA.consumableKinds,
        questKinds: EUTHIA.questKinds,
        terrains: EUTHIA.terrains,
        armorSets: EUTHIA.armorSets,
        gems: choices(EUTHIA.gems),
        essences: choices(EUTHIA.essences)
      }
    });
    return ctx;
  }

  static #onEditImg() {
    return editImage(this.document, this.document.img);
  }
}

/** Simple sheet for game pieces: the image, a quantity and notes. */
export class PieceSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["euthia", "sheet", "actor", "piece"],
    position: { width: 420, height: 560 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: { editImg: PieceSheet.#onEditImg, adjust: PieceSheet.#onAdjust }
  };

  static PARTS = { sheet: { template: "systems/euthia/templates/piece-sheet.hbs", scrollable: [".euthia-scroll"] } };

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    return Object.assign(ctx, { actor: this.document, system: this.document.system, editable: this.isEditable });
  }

  static async #onEditImg() {
    const FP = foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
    new FP({ type: "image", current: this.document.img, callback: path => this.document.update({ img: path }) }).render(true);
  }

  static async #onAdjust(event, target) {
    const q = Math.max(0, this.document.system.quantity + Number(target.dataset.delta));
    await this.document.update({ "system.quantity": q });
  }
}
