/**
 * Euthia table setup: builds a full play table around the hex Map.
 *  - the Map (Starting tile in the middle of a framed main area),
 *  - the rules summary (reference table) and the Shii Intervention card with a Battle area,
 *  - the Scenario / Trade board with 4 shop tiles dealt to each shop column,
 *  - a Hero Board per chosen Hero outside the main area, with its Action tokens and life markers,
 *  - the Hero tokens on the Church.
 */
import { createMapScene } from "./map.mjs";
import { SHOP_DECKS } from "./shop-data.mjs";
import { EUTHIA } from "./config.mjs";

const T = "systems/euthia/assets/table";
const B = "systems/euthia/assets/boards";
const SH = "systems/euthia/assets/shop";

// Scene layout, in pixels (grid size 260).
const SCENE = { width: 14560, height: 10400 };
const FRAME = { x: 3640, y: 2340, w: 7280, h: 5720 };          // main table: the Map
const REFERENCE = { x: 200, y: 200, w: 3200, h: 2311 };        // rules summary: Gems, Essences, Church
const REFERENCE2 = { x: 200, y: 2700, w: 3200, h: 2305 };      // rules summary: Symbols, Hero tiles, Actions
const SHII = { x: 11100, y: 300, w: 760, h: 1147 };            // Shii Intervention card
const BATTLE = { x: 11980, y: 300, w: 2380, h: 1600 };         // Battle area beside it
const SCENARIO = { x: 5980, y: 120, w: 2600, h: 1994 };        // Scenario / Trade board
const BOARD = { w: 2600, h: 1462 };                            // Hero Boards
const BOARD_SLOTS = [{ x: 4200, y: 8260 }, { x: 7760, y: 8260 }, { x: 520, y: 5600 }, { x: 11440, y: 5600 }];

// Control Cards: one beside each Hero Board (same order as BOARD_SLOTS).
const CONTROL_SLOTS = [{ x: 6960, y: 8260 }, { x: 10520, y: 8260 }, { x: 520, y: 7160 }, { x: 11440, y: 7160 }];
const CONTROL = { w: 600, h: 890 };
const CONTROL_ART = { hoxir: "necromancer" };
// Elemental cards: the reference card and the four Elementals, under the Battle area.
const ELEMENTALS = { x: 11120, y: 2150, h: 950, gap: 20, cards: [["back", 506], ["air", 571], ["earth", 596], ["fire", 586], ["water", 595]] };
const C = "systems/euthia/assets/cards";

// Shop slots on the Scenario / Trade board, as fractions of the board picture.
const SHOP_COLS = { merchant: 0.572, alchemist: 0.737, dragonslayer: 0.900 };
const SHOP_ROWS = [0.228, 0.411, 0.593, 0.776];
const SHOP_SIZE = 0.105;
const SHOP_LABELS = { merchant: "Merchant", alchemist: "Alchemist", dragonslayer: "Dragonslayer Tower" };

// Hero Board spots, as fractions of the board picture.
const ACTION_SPOTS = { mining: [0.310, 0.876], trade: [0.360, 0.770], combat: [0.415, 0.885] };
const ACTION_SIZE = 0.075;
const LIFE_SIZE = 0.045;
/** Centre of a life-track value (0–29) on a Hero Board. */
function lifeSpot(v) {
  v = Math.max(0, Math.min(29, Math.round(v)));
  return v <= 14 ? [0.522, (520 - v * 34.4) / 565] : [0.557, (520 - (v - 15) * 34.4) / 565];
}

const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* -------------------------------------------- */
/*  Heroes                                       */
/* -------------------------------------------- */

/** Ask which Heroes play (up to 4). Returns a list of Actors (imported from the compendium when needed). */
async function chooseHeroes() {
  const world = game.actors.filter(a => a.type === "hero");
  const pack = game.packs.get("euthia.heroes");
  const index = pack ? await pack.getIndex() : [];
  const options = world.map(a => ({ value: `actor:${a.id}`, label: a.name, checked: true }));
  for (const e of index) {
    if (world.some(a => a.name === e.name)) continue;
    options.push({ value: `pack:${e._id}`, label: `${e.name} (compendium)`, checked: false });
  }
  if (!options.some(o => o.checked) && options.length) options[0].checked = true;
  const players = Number(game.settings.get("euthia", "players") ?? 1);
  const content = `<p>Choose up to 4 Heroes. Each one gets a Hero Board around the table and a token on the Church.</p>
    <p class="hint">Players setting: ${players}. Heroes already in this world are ticked.</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px">
    ${options.map(o => `<label><input type="checkbox" name="hero" value="${o.value}" ${o.checked ? "checked" : ""}> ${o.label}</label>`).join("")}
    </div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Euthia: set up the table" },
    content,
    ok: {
      label: "Set up the table",
      callback: (event, button) => [...button.form.querySelectorAll("input[name=hero]:checked")].map(i => i.value)
    },
    rejectClose: false
  });
  if (!picked) return null;
  if (picked.length > 4) ui.notifications.warn("Only the first 4 Heroes get a Hero Board.");
  const actors = [];
  for (const v of picked.slice(0, 4)) {
    const [kind, id] = v.split(":");
    if (kind === "actor") actors.push(game.actors.get(id));
    else actors.push(await game.actors.importFromCompendium(pack, id, {}, { renderSheet: false }));
  }
  return actors.filter(Boolean);
}

/** Tile documents for one Hero Board and its pieces. */
function heroBoardTiles(actor, slot) {
  const key = actor.system.hero ?? "ael";
  const x0 = slot.x, y0 = slot.y, w = BOARD.w, h = BOARD.h;
  const at = (fx, fy, size) => ({ x: Math.round(x0 + fx * w - size / 2), y: Math.round(y0 + fy * h - size / 2) });
  const docs = [{
    texture: { src: `${B}/board-${key}.webp` }, x: x0, y: y0, width: w, height: h, sort: 10,
    flags: { euthia: { table: "heroBoard", actor: actor.id } }
  }];
  const a = Math.round(ACTION_SIZE * w);
  for (const [k, [fx, fy]] of Object.entries(ACTION_SPOTS)) {
    docs.push({ texture: { src: `${T}/action-${k}.webp`, fit: "contain" }, ...at(fx, fy, a), width: a, height: a, sort: 20,
      flags: { euthia: { table: "action", action: k, actor: actor.id } } });
  }
  const l = Math.round(LIFE_SIZE * w);
  const max = actor.system.health?.max ?? EUTHIA.heroes[key]?.health ?? 5;
  const cur = actor.system.health?.value ?? max;
  const [mx, my] = lifeSpot(max);
  docs.push({ texture: { src: `${T}/max-life.webp`, fit: "contain" }, ...at(mx - 0.002, my, l), width: l, height: l, sort: 21,
    flags: { euthia: { table: "maxLife", actor: actor.id } } });
  const [cx, cy] = lifeSpot(cur);
  docs.push({ texture: { src: `${T}/life-${key}.webp`, fit: "contain" }, ...at(cx - 0.042, cy, l), width: l, height: l, sort: 22,
    flags: { euthia: { table: "life", actor: actor.id } } });
  return docs;
}

/** The Hero's Control Card, beside its Hero Board. */
function controlCardTile(actor, i) {
  const key = actor.system.hero ?? "ael";
  const slot = CONTROL_SLOTS[i];
  return { texture: { src: `${C}/control-${CONTROL_ART[key] ?? key}.webp`, fit: "contain" }, x: slot.x, y: slot.y,
    width: CONTROL.w, height: CONTROL.h, sort: 10, flags: { euthia: { table: "controlCard", actor: actor.id } } };
}

/** The Elemental cards in a row under the Battle area. */
function elementalTiles() {
  let x = ELEMENTALS.x;
  return ELEMENTALS.cards.map(([k, w900]) => {
    const w = Math.round(w900 * ELEMENTALS.h / 900);
    const doc = { texture: { src: `${C}/elemental-${k}.webp`, fit: "contain" }, x, y: ELEMENTALS.y, width: w, height: ELEMENTALS.h,
      sort: 10, flags: { euthia: { table: "elemental", elemental: k } } };
    x += w + ELEMENTALS.gap;
    return doc;
  });
}

/* -------------------------------------------- */
/*  Shops                                        */
/* -------------------------------------------- */

/** Deal 4 shop tiles to each shop column of the Scenario / Trade board, replacing the ones there. */
export async function dealShops(scene = canvas.scene) {
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can deal shop tiles.");
  if (!scene?.getFlag("euthia", "table")) return ui.notifications.warn("Open the Euthia table scene first (Set up the table).");
  const board = scene.tiles.find(t => t.flags?.euthia?.table === "scenarioBoard");
  if (!board) return ui.notifications.warn("The Scenario / Trade board is not on this scene.");
  const state = foundry.utils.deepClone(scene.getFlag("euthia", "shop") ?? { decks: {} });
  const old = scene.tiles.filter(t => t.flags?.euthia?.table === "shopItem").map(t => t.id);
  if (old.length) await scene.deleteEmbeddedDocuments("Tile", old);
  const s = Math.round(SHOP_SIZE * board.width);
  const docs = [];
  const dealt = {};
  for (const [shop, fx] of Object.entries(SHOP_COLS)) {
    let deck = state.decks[shop] ?? [];
    if (deck.length < SHOP_ROWS.length) deck = shuffle(SHOP_DECKS[shop] ?? []);
    dealt[shop] = deck.slice(0, SHOP_ROWS.length);
    state.decks[shop] = deck.slice(SHOP_ROWS.length);
    dealt[shop].forEach((name, i) => docs.push({
      texture: { src: `${SH}/${name}.webp`, fit: "contain" },
      x: Math.round(board.x + fx * board.width - s / 2), y: Math.round(board.y + SHOP_ROWS[i] * board.height - s / 2),
      width: s, height: s, sort: 30,
      flags: { euthia: { table: "shopItem", shop, slot: i, item: name } }
    }));
  }
  await scene.createEmbeddedDocuments("Tile", docs);
  await scene.setFlag("euthia", "shop", state);
  const left = Object.entries(state.decks).map(([k, v]) => `${SHOP_LABELS[k]}: ${v.length}`).join(", ");
  ui.notifications.info(`Euthia: 4 new tiles in each shop (left in the stacks: ${left}).`);
}

/* -------------------------------------------- */
/*  Table                                        */
/* -------------------------------------------- */

const frameDrawing = (r, extra = {}) => ({
  x: r.x, y: r.y, shape: { type: "r", width: r.w, height: r.h },
  strokeWidth: 8, strokeColor: "#c9a227", strokeAlpha: 0.8,
  fillType: CONST.DRAWING_FILL_TYPES.NONE, ...extra
});

/** Build the whole table: Map, rules summary, Battle area, Scenario / Trade board with shops, Hero Boards. */
export async function setupTable() {
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can set up the table.");
  const heroes = await chooseHeroes();
  if (!heroes) return;
  const scene = await createMapScene({ name: "Euthia Table", width: SCENE.width, height: SCENE.height, flags: { table: true } });
  if (!scene) return;

  const tiles = [
    { texture: { src: `${T}/reference-table.webp` }, x: REFERENCE.x, y: REFERENCE.y, width: REFERENCE.w, height: REFERENCE.h, sort: 10,
      flags: { euthia: { table: "reference" } } },
    { texture: { src: `${T}/reference-table-2.webp` }, x: REFERENCE2.x, y: REFERENCE2.y, width: REFERENCE2.w, height: REFERENCE2.h, sort: 10,
      flags: { euthia: { table: "reference" } } },
    { texture: { src: `${T}/shii-intervention.webp` }, x: SHII.x, y: SHII.y, width: SHII.w, height: SHII.h, sort: 10,
      flags: { euthia: { table: "shii" } } },
    { texture: { src: `${B}/board-scenario.webp` }, x: SCENARIO.x, y: SCENARIO.y, width: SCENARIO.w, height: SCENARIO.h, sort: 10,
      flags: { euthia: { table: "scenarioBoard" } } }
  ];
  heroes.forEach((actor, i) => tiles.push(...heroBoardTiles(actor, BOARD_SLOTS[i]), controlCardTile(actor, i)));
  tiles.push(...elementalTiles());
  await scene.createEmbeddedDocuments("Tile", tiles);

  await scene.createEmbeddedDocuments("Drawing", [
    frameDrawing(FRAME),
    frameDrawing(BATTLE, {
      fillType: CONST.DRAWING_FILL_TYPES.SOLID, fillColor: "#000000", fillAlpha: 0.3,
      text: "Battle", fontSize: 120, textColor: "#e8d9b0"
    })
  ]);

  // Hero tokens on the Church (the Starting tile's central space).
  const start = scene.getFlag("euthia", "start");
  if (start) {
    const g = canvas.grid.sizeX;
    const offsets = [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]];
    const S = 0.5; // four Heroes share the Church's central space
    const tokens = [];
    for (const [i, actor] of heroes.entries()) {
      const [ox, oy] = offsets[i] ?? [0, 0];
      const data = { x: start.x + (ox - S / 2) * g, y: start.y + (oy - S / 2) * g, width: S, height: S };
      // The round portrait token with the Hero's name, from the old table.
      const key = actor.system?.hero;
      if (key) data["texture.src"] = `systems/euthia/assets/heroes/token-${key}.webp`;
      const td = await actor.getTokenDocument(foundry.utils.expandObject(data));
      tokens.push(td.toObject());
    }
    if (tokens.length) await scene.createEmbeddedDocuments("Token", tokens);
  }

  await dealShops(scene);
  canvas.animatePan({ x: SCENE.width / 2, y: SCENE.height / 2, scale: 0.12 });
  ui.notifications.info(`Euthia: table ready with ${heroes.length} Hero(es).`);
  return scene;
}
