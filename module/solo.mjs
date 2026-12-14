/**
 * Solo / Cooperative game support (Rulebook pp. 31-33).
 *
 * The Monster is driven by Combat cards. Silver and Gold cards gained during the game also feed two
 * face-down piles, the Silver cache and the Gold cache; Chaos Actions reveal cards from those caches
 * and apply their effects. Cache state lives in a world setting and is only changed by the GM.
 */
import { EUTHIA } from "./config.mjs";
import { registerGMHandler, callGM } from "./socket.mjs";

const KEY = "solo";

export function isSoloLike() {
  return ["solo", "coop"].includes(game.settings.get("euthia", "gameMode"));
}

function freshDeck(type) {
  const kinds = Object.entries(EUTHIA.cards).filter(([, c]) => c.deck === type).map(([k]) => k);
  const deck = kinds.flatMap(k => Array(8).fill(k));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function getSoloState() {
  const s = foundry.utils.deepClone(game.settings.get("euthia", KEY) ?? {});
  s.silverDeck ??= [];
  s.goldDeck ??= [];
  s.silverCache ??= [];
  s.goldCache ??= [];
  return s;
}

async function saveSoloState(s) {
  await game.settings.set("euthia", KEY, s);
}

function draw(s, type) {
  const deck = type === "silver" ? s.silverDeck : s.goldDeck;
  if (!deck.length) deck.push(...freshDeck(type));
  return deck.shift();
}

/**
 * The 36 Combat cards of the Solo game: [left die, right die, Gaar symbols, Chaos symbols].
 * Transcribed from the owner's Solo Combat card table.
 */
export const COMBAT_DECK = [
  [1, 1, 2, 1], [2, 1, 2, 1], [2, 1, 2, 1], [3, 1, 2, 0], [3, 1, 2, 0], [2, 2, 2, 1], [4, 1, 2, 0], [4, 1, 2, 0],
  [2, 3, 2, 0], [2, 3, 2, 0], [2, 4, 2, 0], [2, 4, 2, 0], [3, 3, 0, 2], [5, 1, 1, 2], [5, 1, 1, 2], [6, 1, 1, 2],
  [6, 1, 1, 2], [2, 5, 1, 2], [2, 5, 1, 2], [4, 3, 0, 2], [4, 3, 0, 2], [4, 4, 0, 2], [5, 3, 0, 2], [5, 3, 0, 2],
  [2, 6, 1, 2], [2, 6, 1, 2], [5, 4, 0, 1], [5, 4, 0, 1], [6, 3, 0, 1], [6, 3, 0, 1], [6, 4, 0, 1], [6, 4, 0, 1],
  [5, 5, 0, 1], [6, 5, 0, 1], [6, 5, 0, 1], [6, 6, 0, 1]
];

/** Reveal the top Combat card (GM only). The deck is reshuffled when it runs out. */
export async function drawCombatCard() {
  const s = getSoloState();
  s.combatDeck ??= [];
  if (!s.combatDeck.length) {
    s.combatDeck = COMBAT_DECK.map((_, i) => i);
    for (let i = s.combatDeck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [s.combatDeck[i], s.combatDeck[j]] = [s.combatDeck[j], s.combatDeck[i]];
    }
  }
  const card = COMBAT_DECK[s.combatDeck.shift()];
  await saveSoloState(s);
  return card;
}

/** Add cards to the caches (GM only). Applies "4 Silver in the cache become 1 Gold". */
function addCards(s, silver = 0, gold = 0) {
  for (let i = 0; i < silver; i++) s.silverCache.push(draw(s, "silver"));
  for (let i = 0; i < gold; i++) s.goldCache.push(draw(s, "gold"));
  while (s.silverCache.length >= 4) {
    s.silverDeck.push(...s.silverCache.splice(0, 4));
    s.goldCache.push(draw(s, "gold"));
  }
  return s;
}

/** Public: add Silver/Gold cards to the caches (relayed to the GM). */
export async function addToCache(silver = 0, gold = 0) {
  if (!isSoloLike() || (!silver && !gold)) return;
  return callGM("soloAddCards", silver, gold);
}

/**
 * Reveal card stacks for a number of Chaos Actions (Rulebook p. 32).
 * Returns [{type, n}] and mutates the caches. Used cards go to the bottom of their deck.
 */
function revealStacks(s, count) {
  const stacks = [];
  let pending = null;
  for (let a = 0; a < count; a++) {
    const fromGold = pending ? pending.deck === "gold" : s.goldCache.length > 0;
    const cache = fromGold ? s.goldCache : s.silverCache;
    const size = fromGold ? 3 : 2;
    let first = pending?.type ?? cache.shift();
    pending = null;
    if (!first) break;
    // Only one stack may hold a Healing card.
    if (first === "healing" && stacks.some(st => st.type === "healing")) {
      cache.push(first);
      const idx = cache.findIndex(c => c !== "healing");
      if (idx < 0) break;
      first = cache.splice(idx, 1)[0];
    }
    const stack = [first];
    while (stack.length < size && cache.length) {
      const c = cache.shift();
      if (c === first) stack.push(c);
      else {
        if (a + 1 < count && !(c === "healing" && (first === "healing" || stacks.some(st => st.type === "healing")))) pending = { type: c, deck: fromGold ? "gold" : "silver" };
        else cache.push(c);
        break;
      }
    }
    stacks.push({ type: first, n: stack.length, deck: fromGold ? "gold" : "silver" });
    (fromGold ? s.goldDeck : s.silverDeck).push(...stack);
  }
  if (pending) (pending.deck === "gold" ? s.goldCache : s.silverCache).push(pending.type);
  return stacks;
}

/** GM-side: perform Chaos Actions and return the stacks revealed. */
export async function performChaosActions(count) {
  const s = getSoloState();
  const stacks = revealStacks(s, count);
  await saveSoloState(s);
  return stacks;
}

export function describeStack(st) {
  const c = EUTHIA.cards[st.type];
  const box = c.boxes[Math.min(st.n, c.boxes.length) - 1];
  const art = c.img ? `<img src="${c.img}" alt="${c.label}" style="height:64px;vertical-align:middle;border:none;margin-right:4px">` : "";
  return `${art}${st.n}× ${c.label}: ${box}${c.ongoing ? ` <i>(Ongoing: ${c.ongoing})</i>` : ""}`;
}

export function registerSolo() {
  game.settings.register("euthia", KEY, { scope: "world", config: false, type: Object, default: {} });
  registerGMHandler("soloAddCards", async (silver, gold) => {
    const s = addCards(getSoloState(), silver, gold);
    await saveSoloState(s);
  });
  registerGMHandler("soloReset", async () => saveSoloState({}));
}

export async function resetSolo() {
  return callGM("soloReset");
}

/** Counts for display (caches are face down). */
export function cacheCounts() {
  const s = getSoloState();
  return { silver: s.silverCache.length, gold: s.goldCache.length };
}
