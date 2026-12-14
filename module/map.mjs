/**
 * The Map (Rulebook pp. 5, 11-13): a hex Scene, the face-down stack of Map tiles, revealing and
 * placing tiles, and drawing Monsters for hexes with a Monster icon.
 * State (the stack and the Monster decks) lives in a world setting changed only by the GM.
 */
import { HEX_TYPES, MAP_TILES, MAP_GROUPS, START_TILE } from "./map-data.mjs";
import { registerGMHandler, callGM } from "./socket.mjs";

const KEY = "mapState";
const HEX_PATH = "systems/euthia/assets/hexes";
const MONSTER_PACK = "euthia.monsters";

/** Default stack sizes per Chapter (Rulebook p. 5 example; adjust for your Scenario). */
const DEFAULT_COUNTS = {
  encounter: { 1: 1, 2: 1, 3: 2, 4: 0, 5: 0 },
  other: { 1: 6, 2: 4, 3: 3, 4: 0, 5: 0 }
};

const tileById = id => MAP_TILES.find(t => t.id === id);
const roman = n => ["", "I", "II", "III", "IV", "V"][n] ?? n;

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function getState() {
  const s = foundry.utils.deepClone(game.settings.get("euthia", KEY) ?? {});
  s.stack ??= [];
  s.revealed ??= [];
  s.monsterDecks ??= {};
  return s;
}

const saveState = s => game.settings.set("euthia", KEY, s);

function hexImg(type) {
  const imgs = HEX_TYPES[type]?.img;
  const name = Array.isArray(imgs) ? imgs[Math.floor(Math.random() * imgs.length)] : type;
  return `${HEX_PATH}/${name}.webp`;
}

/* -------------------------------------------- */
/*  Stack                                        */
/* -------------------------------------------- */

/** Tiles with the Church (the Starting tile and the Church with the Priest). */
const isChurchTile = t => t.center === "church" || t.hexes.some(h => h.type === "church");

/** Build the face-down stack: Chapter I on top, the highest Chapter at the bottom. */
function buildStack({ encounter, other, special = false, legend = false }) {
  const chapters = [...new Set(MAP_TILES.map(t => t.chapter))].sort();
  const stack = [];
  for (const ch of chapters) {
    const pool = MAP_TILES.filter(t => t.chapter === ch && t.id !== START_TILE);
    const pick = (group, n) => shuffle(pool.filter(t => t.group === group && !isChurchTile(t))).slice(0, n);
    const chosen = [
      ...pool.filter(t => t.group === "fixed"),
      // The Church with the Priest is not a standard Encounter tile (Rulebook p. 5).
      ...pick("encounter", encounter[ch] ?? 0),
      ...pick("other", other[ch] ?? 0),
      ...(special ? pool.filter(t => t.group === "special") : []),
      ...(legend ? pool.filter(t => t.group === "legend") : [])
    ];
    stack.push(...shuffle(chosen.map(t => t.id)));
  }
  return stack;
}

/** GM dialog to (re)build the stack of Map tiles. */
export async function setupMapStack() {
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can set up the Map.");
  const row = (group, ch) => {
    const max = MAP_TILES.filter(t => t.group === group && t.chapter === ch && t.id !== START_TILE && !isChurchTile(t)).length;
    return `<label>${roman(ch)} <input type="number" name="${group}.${ch}" value="${Math.min(DEFAULT_COUNTS[group][ch], max)}" min="0" max="${max}"> <small>/ ${max}</small></label>`;
  };
  const content = `<div class="euthia-dialog">
    <p class="hint">All Fixed Map tiles are used. Choose how many Encounter and Other tiles go into each Chapter (see the Map Setup table of your Scenario). Chapters IV and V are drafts transcribed from photos; their Fixed tiles are not identified yet, so set their counts here.</p>
    <div class="form-group"><b>Encounter</b> ${row("encounter", 1)} ${row("encounter", 2)} ${row("encounter", 3)} ${row("encounter", 4)} ${row("encounter", 5)}</div>
    <div class="form-group"><b>Other</b> ${row("other", 1)} ${row("other", 2)} ${row("other", 3)} ${row("other", 4)} ${row("other", 5)}</div>
    <div class="form-group"><label><input type="checkbox" name="special"> Add the Scenario tiles (Abyss, Ruins)</label></div>
    <div class="form-group"><label><input type="checkbox" name="legend"> Add the Legend tiles (Chapters IV and V)</label></div>
  </div>`;
  const data = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Set up the Map tile stack" },
    content,
    ok: {
      label: "Shuffle the stack",
      callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
    },
    rejectClose: false
  });
  if (!data) return;
  const counts = { encounter: {}, other: {} };
  for (const [k, v] of Object.entries(foundry.utils.expandObject(data))) {
    if (k in counts) for (const [ch, n] of Object.entries(v)) counts[k][ch] = Number(n) || 0;
  }
  const s = getState();
  s.stack = buildStack({ ...counts, special: !!data.special, legend: !!data.legend });
  s.revealed = [];
  await saveState(s);
  ui.notifications.info(`Map stack ready: ${s.stack.length} tiles face down.`);
  return s.stack;
}

export function mapStackInfo() {
  const s = getState();
  const byChapter = {};
  for (const id of s.stack) {
    const ch = tileById(id)?.chapter;
    byChapter[ch] = (byChapter[ch] ?? 0) + 1;
  }
  return { remaining: s.stack.length, byChapter, next: tileById(s.stack[0])?.chapter };
}

/* -------------------------------------------- */
/*  Scene and placement                          */
/* -------------------------------------------- */

/** Create the Map Scene with the Starting Map tile in the center, then set up the stack. */
export async function createMapScene({ name = "Euthia Map", width = 7800, height = 6240, flags = {} } = {}) {
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can create the Map.");
  const size = 260;
  const scene = await Scene.implementation.create({
    name,
    width,
    height,
    padding: 0,
    backgroundColor: "#14110d",
    grid: { type: CONST.GRID_TYPES.HEXEVENR, size, distance: 1, units: "hex", color: "#000000", alpha: 0.15 },
    tokenVision: false,
    fog: { exploration: false },
    flags: { euthia: { map: true, ...flags } }
  });
  await scene.activate();
  await waitForCanvas(scene);
  const center = canvas.grid.getCenterPoint({ x: scene.width / 2, y: scene.height / 2 });
  const startCenters = await placeTile(tileById(START_TILE), center);
  const start = centerPoint(startCenters);
  await scene.setFlag("euthia", "start", { x: start.x, y: start.y });
  canvas.animatePan({ x: start.x, y: start.y, scale: 0.6 });
  await setupMapStack();
  return scene;
}

async function waitForCanvas(scene) {
  for (let i = 0; i < 50 && (canvas.scene?.id !== scene.id || !canvas.ready); i++) {
    await new Promise(r => setTimeout(r, 100));
  }
}

/** Centers of the hexes of a tile, starting from the first hex. Pointy-topped hexes:
 *  a Map tile has 1 hex on top and 2 hexes below it (a 4th hex, if any, goes under those two). */
function hexCenters(first, count) {
  const w = canvas.grid.sizeX;
  const h = canvas.grid.sizeY;
  const snap = p => canvas.grid.getCenterPoint(p);
  const pts = [
    first,
    { x: first.x - w / 2, y: first.y + 0.75 * h },
    { x: first.x + w / 2, y: first.y + 0.75 * h },
    { x: first.x, y: first.y + 1.5 * h }
  ];
  return pts.slice(0, count).map(snap);
}

/** Monster level of a hex: explicit number on the hex, else the tile's Chapter (max 3). */
function hexLevel(tile, hex) {
  return typeof hex.monster === "number" ? hex.monster : Math.min(tile.chapter, 3);
}

/** Create Tile documents for a Map tile, with Monster badges. Returns the hex centers. */
async function placeTile(tile, first) {
  const w = canvas.grid.sizeX;
  const h = canvas.grid.sizeY;
  const centers = hexCenters(canvas.grid.getCenterPoint(first), tile.hexes.length);
  const docs = [];
  const group = foundry.utils.randomID();
  // Tiles with one picture for the whole tile (the 3-hex Church tile): draw it once over the hexes.
  if (tile.art) {
    const c0 = centers[0];
    docs.push({
      texture: { src: `${HEX_PATH}/${tile.art}.webp` },
      x: c0.x - w, y: c0.y - h / 2, width: 2 * w, height: 1.75 * h,
      sort: 0,
      flags: { euthia: { mapTile: tile.id, tileArt: true } }
    });
  }
  tile.hexes.forEach((hex, i) => {
    const level = hexLevel(tile, hex);
    const c = centers[i];
    docs.push({
      texture: { src: hex.img ? `${HEX_PATH}/${hex.img}.webp` : hexImg(hex.type) },
      x: c.x - w / 2, y: c.y - h / 2, width: w, height: h,
      alpha: tile.art ? 0 : 1, hidden: !!tile.art,
      sort: 0,
      flags: { euthia: { hex: hex.type, mapTile: tile.id, monster: hex.monster ? level : 0 } }
    });
    if (hex.monster) {
      // Badge inside the hex, low and centred, so it never hangs over the hex edge.
      const b = Math.round(w * 0.32);
      docs.push({
        texture: { src: `${HEX_PATH}/monster-${level}.webp` },
        x: c.x - b / 2, y: c.y + h * 0.2 - b / 2, width: b, height: b,
        sort: 1,
        flags: { euthia: { monsterBadge: level, mapTile: tile.id } }
      });
    }
  });
  // Central space: where the 3 hexes meet. Only reachable after the 3 hexes around it are cleared
  // (the Church of the Starting tile is where the Heroes begin).
  if (tile.center && centers.length >= 3) {
    const cp = centerPoint(centers);
    if (!tile.art) {
      const d = Math.round(w * 0.62);
      docs.push({
        texture: { src: hexImg(tile.center) },
        x: cp.x - d / 2, y: cp.y - (d * 2 / Math.sqrt(3)) / 2, width: d, height: Math.round(d * 2 / Math.sqrt(3)),
        sort: 2,
        flags: { euthia: { center: tile.center, mapTile: tile.id } }
      });
    }
  }
  // Every piece of the tile shares a group id and knows its offset from the top hex centre,
  // so moving any piece moves the whole tile and snaps it back onto the hex grid.
  const top = centers[0];
  for (const d of docs) {
    d.flags.euthia.mapGroup = group;
    d.flags.euthia.off = { x: d.x - top.x, y: d.y - top.y };
  }
  await canvas.scene.createEmbeddedDocuments("Tile", docs);
  return centers;
}

/** Keep the pieces of a Map tile together: when one piece is dragged, snap the tile's top hex
 *  to the nearest grid centre and move every other piece with it. */
function onPreUpdateTile(doc, change, options) {
  const f = doc.flags?.euthia;
  if (!f?.mapGroup || !f.off || options.euthiaSync) return;
  if (!("x" in change) && !("y" in change)) return;
  const nx = change.x ?? doc.x, ny = change.y ?? doc.y;
  let top = { x: nx - f.off.x, y: ny - f.off.y };
  if (isHexScene(doc.parent)) top = canvas.grid.getCenterPoint(top);
  change.x = top.x + f.off.x;
  change.y = top.y + f.off.y;
  options.euthiaTop = top;
}

function onUpdateTile(doc, change, options, userId) {
  if (userId !== game.user.id || !options.euthiaTop) return;
  const top = options.euthiaTop;
  const g = doc.flags.euthia.mapGroup;
  const updates = doc.parent.tiles
    .filter(t => t.id !== doc.id && t.flags?.euthia?.mapGroup === g && t.flags.euthia.off)
    .map(t => ({ _id: t.id, x: top.x + t.flags.euthia.off.x, y: top.y + t.flags.euthia.off.y }))
    .filter(u => { const t = doc.parent.tiles.get(u._id); return Math.abs(t.x - u.x) > 0.5 || Math.abs(t.y - u.y) > 0.5; });
  if (updates.length) doc.parent.updateEmbeddedDocuments("Tile", updates, { euthiaSync: true });
}

/** The point where the first 3 hexes of a tile meet (the tile's central space). */
function centerPoint(centers) {
  const [a, b, c] = centers;
  return { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
}

/** True when the scene uses the Euthia grid (Hexagonal Rows - Even). Euthia is played on pointy-topped hexes. */
function isHexScene(scene = canvas.scene) {
  const t = scene?.grid?.type;
  return t === CONST.GRID_TYPES.HEXEVENR;
}

/** Switch a scene to the Euthia hex grid (pointy-topped rows). */
export async function makeSceneHex(scene = canvas.scene) {
  if (!scene) return ui.notifications.warn("Open a scene first.");
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can change the grid.");
  const size = Math.max(scene.grid.size ?? 100, 100);
  await scene.update({ grid: { type: CONST.GRID_TYPES.HEXEVENR, size, distance: 1, units: "hex" } });
  ui.notifications.info(`${scene.name}: grid changed to Hexagonal Rows - Even.`);
  if (scene.id === canvas.scene?.id) {
    await waitForCanvas(scene);
    await realignMapTiles(scene, { quiet: true });
  }
  return true;
}

/** Move every Map tile already on the scene so its hexes sit exactly on the current grid.
 *  Needed after the grid type changes (each row shifts), e.g. Rows - Odd to Rows - Even. */
export async function realignMapTiles(scene = canvas.scene, { quiet = false } = {}) {
  if (!scene || scene.id !== canvas.scene?.id) return ui.notifications.warn("Open the Map scene first.");
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can move Map tiles.");
  const groups = new Map();
  for (const t of scene.tiles) {
    const id = t.flags?.euthia?.mapTile;
    if (!id) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(t);
  }
  const updates = [];
  for (const docs of groups.values()) {
    // Anchor: the centre of the tile's top hex.
    const art = docs.find(d => d.flags.euthia.tileArt);
    let anchor;
    if (art) anchor = { x: art.x + art.width / 2, y: art.y + art.height / 3.5 };
    else {
      const hexes = docs.filter(d => d.flags.euthia.hex).sort((a, b) => a.y - b.y || a.x - b.x);
      if (!hexes.length) continue;
      anchor = { x: hexes[0].x + hexes[0].width / 2, y: hexes[0].y + hexes[0].height / 2 };
    }
    const snapped = canvas.grid.getCenterPoint(anchor);
    const dx = snapped.x - anchor.x, dy = snapped.y - anchor.y;
    const group = docs.find(d => d.flags.euthia.mapGroup)?.flags.euthia.mapGroup ?? foundry.utils.randomID();
    const needsFlags = docs.some(d => !d.flags.euthia.off || d.flags.euthia.mapGroup !== group);
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && !needsFlags) continue;
    for (const d of docs) {
      const x = d.x + dx, y = d.y + dy;
      updates.push({ _id: d.id, x, y, "flags.euthia.mapGroup": group, "flags.euthia.off": { x: x - snapped.x, y: y - snapped.y } });
    }
  }
  if (updates.length) await scene.updateEmbeddedDocuments("Tile", updates, { euthiaSync: true });
  if (!quiet || updates.length) ui.notifications.info(`Euthia: ${groups.size} Map tile(s) checked, ${new Set(updates.map(u => u._id)).size ? "moved onto the grid" : "already aligned"}.`);
  return updates.length;
}

/** If the open scene has no hex grid, ask the GM to convert it. Returns false if it stays square. */
async function ensureHexScene() {
  if (!canvas.scene || isHexScene()) return true;
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: "Euthia: hex grid" },
    content: `<p>The scene <strong>${canvas.scene.name}</strong> does not use the Euthia grid (Hexagonal Rows - Even).</p><p>Change this scene to that grid now?</p>`
  });
  if (!ok) return false;
  await makeSceneHex();
  await waitForCanvas(canvas.scene);
  return true;
}

/** Wait for a click on the canvas. Resolves to the point, or null if cancelled. */
function pickPoint(tile = null) {
  return new Promise(resolve => {
    ui.notifications.info("Click the hex where the TOP hex of the new tile goes (the tile hangs below it). Right-click or Esc cancels.");
    // Preview: outline of the tile's hexes under the mouse, snapped to the grid.
    const w = canvas.grid.sizeX, h = canvas.grid.sizeY;
    const ghost = new PIXI.Graphics();
    canvas.controls?.addChild(ghost);
    const hexPoly = c => [c.x, c.y - h / 2, c.x + w / 2, c.y - h / 4, c.x + w / 2, c.y + h / 4, c.x, c.y + h / 2, c.x - w / 2, c.y + h / 4, c.x - w / 2, c.y - h / 4];
    const drawGhost = () => {
      const top = canvas.grid.getCenterPoint(canvas.mousePosition);
      const centers = hexCenters(top, tile?.hexes?.length ?? 3);
      ghost.clear();
      centers.forEach((c, i) => {
        ghost.lineStyle(6, i === 0 ? 0xffd34d : 0xffffff, 0.95).beginFill(i === 0 ? 0xffd34d : 0xffffff, 0.18).drawPolygon(hexPoly(c)).endFill();
      });
    };
    const onMove = () => drawGhost();
    drawGhost();
    const done = value => {
      canvas.stage.off("pointerdown", onDown);
      canvas.stage.off("pointermove", onMove);
      document.removeEventListener("keydown", onKey, true);
      ghost.destroy();
      resolve(value);
    };
    canvas.stage.on("pointermove", onMove);
    const onDown = ev => done(ev.button === 2 ? null : { ...canvas.mousePosition });
    const onKey = ev => { if (ev.key === "Escape") done(null); };
    canvas.stage.on("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
  });
}

/** Reveal the top Map tile, post it to chat and let the GM click where it goes. */
export async function revealMapTile() {
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can reveal Map tiles.");
  const s = getState();
  if (!s.stack.length) return ui.notifications.warn("The stack of Map tiles is empty.");
  if (!canvas.scene?.getFlag("euthia", "map")) ui.notifications.warn("Open the Euthia Map scene first.");
  if (!(await ensureHexScene())) return;
  await realignMapTiles(canvas.scene, { quiet: true });
  const id = s.stack.shift();
  s.revealed.push(id);
  await saveState(s);
  const tile = tileById(id);
  const point = await pickPoint(tile);
  let centers = [];
  if (point) centers = await placeTile(tile, point);
  else ui.notifications.info("Tile not placed. Use the chat card to place it later.");
  await postTileCard(tile, centers, s.stack.length);
}

/** Place an already revealed tile again (button on its chat card). */
async function placeAgain(id, messageId) {
  if (!(await ensureHexScene())) return;
  const tile = tileById(id);
  const point = await pickPoint(tile);
  if (!point) return;
  const centers = await placeTile(tile, point);
  const msg = game.messages.get(messageId);
  if (msg) await msg.update({ content: tileCardHTML(tile, centers, msg.getFlag("euthia", "remaining")) });
}

function encounterText(type) {
  const t = HEX_TYPES[type];
  const solo = ["solo", "coop"].includes(game.settings.get("euthia", "gameMode"));
  const players = Number(game.settings.get("euthia", "players")) || 1;
  let text;
  if (solo && t.witch) text = "Use the Solo Witch cards: shuffle, remove 2 at random, reveal the top 2.";
  else if (solo) text = `Take all ${t.label} cards, shuffle, remove 4 at random, reveal the top 2.`;
  else text = `Take ${players + 2} random ${t.label} cards as the Encounter deck and reveal the top 2.`;
  if (t.rewards && !(solo && t.witch)) text += " Shuffle its Reward tiles face down nearby.";
  return text;
}

function tileCardHTML(tile, centers, remaining) {
  let rows = tile.hexes.map((hex, i) => {
    const level = hexLevel(tile, hex);
    const t = HEX_TYPES[hex.type] ?? { label: hex.type };
    const c = centers[i];
    const note = t.encounter ? encounterText(hex.type) : (t.note ?? "");
    const draw = hex.monster
      ? `<button type="button" data-map-action="drawMonster" data-level="${level}" ${c ? `data-x="${Math.round(c.x)}" data-y="${Math.round(c.y)}"` : ""}><i class="fa-solid fa-skull"></i> Draw Level ${level} Monster</button>`
      : "";
    return `<li><img src="${HEX_PATH}/${HEX_TYPES[hex.type]?.img ? "empty-1" : hex.type}.webp">
      <div><b>${t.encounter ? "Encounter: " : ""}${t.label}</b>${hex.monster ? ` <span class="euthia-tag">Monster ${level}</span>` : ""}
      ${hex.loot ? `<div class="euthia-note">Loot: ${hex.loot}</div>` : ""}${note ? `<div class="euthia-note">${note}</div>` : ""}${draw}</div></li>`;
  }).join("");
  if (tile.center) {
    const t = HEX_TYPES[tile.center] ?? { label: tile.center };
    const note = tile.id === START_TILE
      ? "Central space: the Heroes start here."
      : "Central space: a Hero can enter it only after all 3 hexes around it are cleared.";
    rows = `<li><img src="${HEX_PATH}/${tile.center}.webp"><div><b>${t.encounter ? "Encounter: " : ""}${t.label}</b> <span class="euthia-tag">Center</span>
      <div class="euthia-note">${note}</div>${t.encounter ? `<div class="euthia-note">${encounterText(tile.center)}</div>` : (t.note && tile.center !== "church" ? `<div class="euthia-note">${t.note}</div>` : "")}</div></li>` + rows;
  }
  const place = centers.length ? "" : `<button type="button" data-map-action="place" data-tile="${tile.id}"><i class="fa-solid fa-map-pin"></i> Place on the Map</button>`;
  return `<div class="euthia-card euthia-map-card">
    <h3>Map tile revealed</h3>
    <div class="euthia-target">Chapter ${roman(tile.chapter)} · ${MAP_GROUPS[tile.group]} tile · ${remaining} left in the stack</div>
    <ul class="euthia-hexes">${rows}</ul>${place}</div>`;
}

async function postTileCard(tile, centers, remaining) {
  return ChatMessage.create({
    content: tileCardHTML(tile, centers, remaining),
    speaker: { alias: "Euthia" },
    flags: { euthia: { mapTile: tile.id, remaining } }
  });
}

/* -------------------------------------------- */
/*  Monsters                                     */
/* -------------------------------------------- */

/** Draw the top card of the Monster deck of a level; optionally put its token on the Map. */
export async function drawMonster(level, point = null) {
  if (!game.user.isGM) return callGM("drawMonster", level, point);
  const pack = game.packs.get(MONSTER_PACK);
  if (!pack) return ui.notifications.warn("The Euthia Monsters compendium is missing.");
  const s = getState();
  let deck = s.monsterDecks[level] ?? [];
  if (!deck.length) {
    const index = await pack.getIndex({ fields: ["system.level", "system.elite"] });
    deck = shuffle(index.filter(e => e.type === "monster" && Number(e.system?.level) === Number(level) && !e.system?.elite).map(e => e._id));
    if (!deck.length) return ui.notifications.warn(`No Level ${level} Monsters in the compendium.`);
  }
  const id = deck.shift();
  s.monsterDecks[level] = deck;
  await saveState(s);
  const actor = await game.actors.importFromCompendium(pack, id, {}, { renderSheet: false });
  if (point && canvas.scene) {
    const td = await actor.getTokenDocument({ x: point.x - canvas.grid.sizeX / 2, y: point.y - canvas.grid.sizeY / 2 });
    await canvas.scene.createEmbeddedDocuments("Token", [td.toObject()]);
  }
  await ChatMessage.create({
    speaker: { alias: "Euthia" },
    content: `<div class="euthia-card euthia-map-card"><h3>Level ${level} Monster: ${actor.name}</h3>
      <img class="euthia-card-art" src="${actor.img}"><div class="euthia-note">${actor.system.reward ? `Reward: ${actor.system.reward}` : ""}</div>
      <button type="button" data-map-action="openActor" data-uuid="${actor.uuid}"><i class="fa-solid fa-book-open"></i> Open the Monster sheet</button></div>`
  });
  return actor;
}

/** Reveal the top Bounty (Elite Monster) of a level. */
export async function drawElite(level) {
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can reveal Bounties.");
  const pack = game.packs.get(MONSTER_PACK);
  if (!pack) return;
  const index = await pack.getIndex({ fields: ["system.level", "system.elite"] });
  const s = getState();
  const key = `elite${level}`;
  let deck = s.monsterDecks[key] ?? [];
  if (!deck.length) deck = shuffle(index.filter(e => e.system?.elite && Number(e.system?.level) === Number(level)).map(e => e._id));
  if (!deck.length) return ui.notifications.warn(`No Level ${level} Elite Monsters in the compendium.`);
  const id = deck.shift();
  s.monsterDecks[key] = deck;
  await saveState(s);
  const actor = await game.actors.importFromCompendium(pack, id, {}, { renderSheet: true });
  await ChatMessage.create({
    speaker: { alias: "Euthia" },
    content: `<div class="euthia-card euthia-map-card"><h3>Bounty revealed: ${actor.name}</h3><img class="euthia-card-art" src="${actor.img}">
      <div class="euthia-note">${actor.system.lair ? `Lair: ${actor.system.lair}. ` : ""}${actor.system.reward ? `Reward: ${actor.system.reward}` : ""}</div></div>`
  });
  return actor;
}

/* -------------------------------------------- */
/*  Hooks                                        */
/* -------------------------------------------- */

function onRenderMessage(message, html) {
  const root = html instanceof HTMLElement ? html : html[0];
  root?.querySelectorAll(".euthia-map-card [data-map-action]").forEach(btn => {
    btn.addEventListener("click", async ev => {
      ev.preventDefault();
      const d = btn.dataset;
      if (d.mapAction === "openActor") return (await fromUuid(d.uuid))?.sheet.render(true);
      if (!game.user.isGM) return ui.notifications.warn("Only the GM can do this.");
      if (d.mapAction === "place") return placeAgain(d.tile, message.id);
      if (d.mapAction === "drawMonster") {
        btn.disabled = true;
        const point = d.x ? { x: Number(d.x), y: Number(d.y) } : null;
        return drawMonster(Number(d.level), point);
      }
    });
  });
}

function addControls(controls) {
  try {
    const tiles = controls.tiles ?? (Array.isArray(controls) ? controls.find(c => c.name === "tiles") : null);
    if (!tiles || !game.user.isGM) return;
    const tools = {
      euthiaReveal: { name: "euthiaReveal", title: "Reveal the next Map tile", icon: "fa-solid fa-map", button: true, order: 90, onChange: () => revealMapTile() },
      euthiaHex: { name: "euthiaHex", title: "Change this scene to a hex grid", icon: "fa-solid fa-border-all", button: true, order: 92, onChange: () => makeSceneHex() },
      euthiaTable: { name: "euthiaTable", title: "Set up the table (Map, boards, shops)", icon: "fa-solid fa-chess-board", button: true, order: 88, onChange: () => game.euthia.setupTable() },
      euthiaShops: { name: "euthiaShops", title: "Deal new shop tiles", icon: "fa-solid fa-store", button: true, order: 89, onChange: () => game.euthia.dealShops() },
      euthiaAlign: { name: "euthiaAlign", title: "Re-align Map tiles to the grid", icon: "fa-solid fa-crosshairs", button: true, order: 93, onChange: () => realignMapTiles() },
      euthiaStack: { name: "euthiaStack", title: "Set up the Map tile stack", icon: "fa-solid fa-layer-group", button: true, order: 91, onChange: () => setupMapStack() }
    };
    if (Array.isArray(tiles.tools)) tiles.tools.push(...Object.values(tools));
    else Object.assign(tiles.tools, tools);
  } catch (err) {
    console.warn("Euthia | Could not add Map controls", err);
  }
}

export function registerMap() {
  game.settings.register("euthia", KEY, { scope: "world", config: false, type: Object, default: {} });
  registerGMHandler("drawMonster", drawMonster);
  Hooks.on("renderChatMessageHTML", onRenderMessage);
  Hooks.on("getSceneControlButtons", addControls);
  Hooks.on("preUpdateTile", onPreUpdateTile);
  Hooks.on("updateTile", onUpdateTile);
  // New scenes default to the Euthia hex grid unless a grid type was chosen.
  Hooks.on("preCreateScene", (doc, data) => {
    if (foundry.utils.hasProperty(data, "grid.type")) return;
    doc.updateSource({ "grid.type": CONST.GRID_TYPES.HEXEVENR, "grid.distance": 1, "grid.units": "hex" });
  });
}
