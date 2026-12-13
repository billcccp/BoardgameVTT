/**
 * Euthia rolls. Every roll is 2d6 and becomes a chat card whose state is stored in
 * flags.euthia.roll. Card buttons (Gaar, Dwurt, Die of Hope, Shields, apply) change that state and
 * re-render the card. Changes to documents the user does not own are relayed to the GM.
 */
import { gmUpdate, registerGMHandler, callGM } from "./socket.mjs";
import { isSoloLike, performChaosActions, describeStack, addToCache, drawCombatCard } from "./solo.mjs";

const SYSTEM = "euthia";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/* -------------------------------------------- */
/*  Helpers                                     */
/* -------------------------------------------- */

/**
 * "4-7:1; 8-11:2; 12+:3" -> [{min:4,max:7,value:1,effects:{}}, ...]
 * A range may carry Monster effects after the value: S / G (Monster draws a Silver / Gold card),
 * heal N (Monster heals N), curse N (Hero Rolls −N until the next Monster Attack Phase),
 * and "death" in place of the value (the Hero is killed). E.g. "3-5:3 heal2; 6-9:4 S; 12+:death".
 */
export function parseRanges(text) {
  if (!text) return [];
  return String(text)
    .split(/[;\n]/)
    .map(s => s.trim())
    .filter(Boolean)
    .map(part => {
      const m = part.match(/^(\d+)\s*(?:(?:-|–)\s*(\d+)|(\+))?\s*[:=]\s*(-?\d+|death)\s*(.*)$/i);
      if (!m) return null;
      const min = Number(m[1]);
      const max = m[3] ? Infinity : m[2] !== undefined ? Number(m[2]) : min;
      const death = /death/i.test(m[4]);
      const effects = { silver: 0, gold: 0, heal: 0, curse: 0, death };
      for (const t of (m[5] || "").toLowerCase().matchAll(/(heal|curse)\s*(\d+)|\b(s|g)\b/g)) {
        if (t[1]) effects[t[1]] += Number(t[2]);
        else effects[t[3] === "s" ? "silver" : "gold"] += 1;
      }
      return { min, max, value: death ? 0 : Number(m[4]), effects };
    })
    .filter(Boolean);
}

export function lookupEntry(text, total) {
  return parseRanges(text).find(r => total >= r.min && total <= r.max) ?? null;
}

export function lookupRange(text, total) {
  return lookupEntry(text, total)?.value ?? 0;
}

export function describeEffects(e) {
  if (!e) return "";
  const out = [];
  if (e.death) out.push("the Hero is killed");
  if (e.silver) out.push(`the Monster draws ${e.silver} Silver card${e.silver > 1 ? "s" : ""}`);
  if (e.gold) out.push(`the Monster draws ${e.gold} Gold card${e.gold > 1 ? "s" : ""}`);
  if (e.heal) out.push(`the Monster heals ${e.heal}`);
  if (e.curse) out.push(`Hero Rolls −${e.curse} until the next Monster Attack Phase`);
  return out.join(", ");
}

function effectTags(e) {
  if (!e) return "";
  return [
    e.death ? "☠" : "",
    e.silver ? `<i title="Silver card">S</i>`.repeat(e.silver) : "",
    e.gold ? `<i title="Gold card">G</i>`.repeat(e.gold) : "",
    e.heal ? `<i title="Monster heals">♥${e.heal}</i>` : "",
    e.curse ? `<i title="Hero Roll penalty">−${e.curse}☘</i>` : ""
  ].join("");
}

export function formatRanges(text) {
  return parseRanges(text)
    .map(r => `<span class="euthia-range">${r.min}${r.max === Infinity ? "+" : r.max !== r.min ? `–${r.max}` : ""}<b>${r.effects.death ? "☠" : r.value}</b>${r.effects.death ? "" : effectTags(r.effects)}</span>`)
    .join("");
}

async function d6(n = 1) {
  const roll = await new Roll(`${n}d6`).evaluate();
  if (game.dice3d) game.dice3d.showForRoll(roll, game.user, true);
  else foundry.audio.AudioHelper.play({ src: CONFIG.sounds.dice, volume: 0.8 }, true);
  return roll.dice[0].results.map(r => r.result);
}

function FormDataExt() {
  return foundry.applications.ux?.FormDataExtended ?? globalThis.FormDataExtended;
}

async function promptForm(title, content, label = "Roll") {
  return foundry.applications.api.DialogV2.prompt({
    window: { title },
    content: `<div class="euthia-dialog">${content}</div>`,
    rejectClose: false,
    ok: {
      label,
      icon: "fa-solid fa-dice",
      callback: (event, button) => new (FormDataExt())(button.form).object
    }
  });
}

function sumMods(state) {
  return state.mods.reduce((a, m) => a + Number(m.value || 0), 0);
}

export function rollTotal(state) {
  return state.dice.reduce((a, b) => a + b, 0) + sumMods(state);
}

/* -------------------------------------------- */
/*  Targets                                     */
/* -------------------------------------------- */

function candidateActors(type) {
  const seen = new Map();
  for (const t of game.user.targets) if (t.actor?.type === type) seen.set(t.actor.uuid, t.actor);
  if (seen.size) return [...seen.values()];
  for (const t of canvas?.tokens?.placeables ?? []) if (t.actor?.type === type) seen.set(t.actor.uuid, t.actor);
  for (const a of game.actors.filter(a => a.type === type)) {
    if (![...seen.values()].some(s => s.id === a.id)) seen.set(a.uuid, a);
  }
  return [...seen.values()];
}

function actorSelect(type, name = "target") {
  const list = candidateActors(type);
  const opts = list.map(a => `<option value="${a.uuid}">${esc(a.name)}${a.isToken ? " (token)" : ""}</option>`).join("");
  return `<div class="form-group"><label>${type === "monster" ? "Monster" : "Hero"}</label><select name="${name}">${opts}</select></div>`;
}

const ELEMENT_FIELDS = `
  <div class="form-group"><label>Air Power (flip the higher die)</label><input type="checkbox" name="air"></div>
  <div class="form-group"><label>Earth Power (+2)</label><input type="checkbox" name="earth"></div>`;

/* -------------------------------------------- */
/*  Starting rolls                              */
/* -------------------------------------------- */

/** Air Power: if the dice differ, turn the higher one to its opposite side (7 − value). */
function applyAir(dice) {
  if (dice.length < 2 || dice[0] === dice[1]) return dice;
  const i = dice[0] > dice[1] ? 0 : 1;
  const out = [...dice];
  out[i] = 7 - out[i];
  return out;
}

async function startRoll(state, { air = false, earth = false, dice = null } = {}) {
  let rolled = dice ?? (await d6(2));
  state.initial = [...rolled];
  if (air) rolled = applyAir(rolled);
  state.dice = rolled;
  state.air = !!air && rolled.join() !== state.initial.join();
  if (earth) state.mods.push({ label: "Earth Power", value: 2 });
  return state;
}

function newState(data) {
  return { mods: [], plus: 0, minus: 0, bonus: 0, cond: [], shields: [], log: [], applied: false, ...data };
}

/** Plain Hero Roll (Elementals, Treatment, Guardian...). */
export async function heroRoll(actor, { label = "Hero Roll", ranges = "", item = null } = {}) {
  const data = await promptForm(`${label} — ${actor.name}`, `
    <div class="form-group"><label>Modifier (Clovers, Gems)</label><input type="number" name="mod" value="0"></div>
    ${ELEMENT_FIELDS}
    <div class="form-group"><label>During Combat (counts for the Die of Hope)</label><input type="checkbox" name="combat"></div>`);
  if (!data) return;
  const state = newState({ kind: "hero", label, actorUuid: actor.uuid, itemUuid: item?.uuid ?? null, ranges, combat: !!data.combat });
  if (Number(data.mod)) state.mods.push({ label: "Modifier", value: Number(data.mod) });
  await startRoll(state, data);
  if (state.combat && state.initial[0] + state.initial[1] <= 5) await addHope(actor, 1, state);
  if (item && ["ability", "weapon", "armor", "jewelry"].includes(item.type) && item.system.timing !== "permanent") {
    await item.update({ "system.exhausted": true });
  }
  return postCard(state, actor);
}

/** Hero attack with a Weapon or Combat Ability. */
export async function heroAttack(actor, item) {
  const ranges = item.system.ranges;
  if (!parseRanges(ranges).length) return ui.notifications.warn(`${item.name} has no Damage table. Fill in its ranges (e.g. 4-7:1; 8-11:2; 12+:3).`);
  if (item.type === "ability" && item.system.exhausted) return ui.notifications.warn(`${item.name} is exhausted.`);
  const monsters = candidateActors("monster");
  const isFirst = item.system.firstStrike || item.system.kind === "firstStrike";
  const data = await promptForm(`Attack: ${item.name}`, `
    ${monsters.length ? actorSelect("monster") : "<p>No Monster found: Damage will not be applied automatically.</p>"}
    <div class="form-group"><label>Modifier (Clovers, Gems, Shield penalty)</label><input type="number" name="mod" value="0"></div>
    ${ELEMENT_FIELDS}
    <div class="form-group"><label>First Strike</label><input type="checkbox" name="first" ${isFirst ? "checked" : ""}></div>`, "Attack");
  if (!data) return;
  const monster = data.target ? await fromUuid(data.target) : null;
  const state = newState({
    kind: "attack", label: item.name, actorUuid: actor.uuid, itemUuid: item.uuid, targetUuid: monster?.uuid ?? null,
    targetName: monster?.name ?? "", ranges, combat: true, first: !!data.first
  });
  if (Number(data.mod)) state.mods.push({ label: "Modifier", value: Number(data.mod) });
  if (monster) {
    const sys = monster.system;
    if (sys.penalty) state.mods.push({ label: `Hero Roll Penalty (${monster.name})`, value: Number(sys.penalty) });
    if (sys.pool.heroMod) state.mods.push({ label: "Silver/Gold cards", value: Number(sys.pool.heroMod) });
    if (sys.pool.damageMod) {
      state.minus += sys.pool.damageMod;
      state.log.push(`Curse: −${sys.pool.damageMod} Damage.`);
    }
    if (sys.immunity) state.note = "Immunity: only Damage affects this Monster.";
  }
  await startRoll(state, { air: data.air, earth: data.earth });
  if (state.initial[0] + state.initial[1] <= 5) await addHope(actor, 1, state);
  if (item.type === "ability") await item.update({ "system.exhausted": true });
  return postCard(state, actor);
}

/** Clear "until the next Monster Attack Phase" effects and apply Healing regeneration (step A). */
async function monsterPhaseStart(monster, state) {
  const pool = monster.system.pool;
  const upd = { "system.pool.heroMod": 0, "system.pool.damageMod": 0 };
  if (pool.regen && monster.system.health.damage > 0) {
    upd["system.health.damage"] = Math.max(0, monster.system.health.damage - pool.regen);
    state.log.push(`Healing (ongoing): ${monster.name} heals ${pool.regen}.`);
  }
  await gmUpdate([{ uuid: monster.uuid, data: upd }]);
  if (pool.ongoingCV) state.mods.push({ label: "Soul Control (ongoing)", value: pool.ongoingCV });
}

/** Monster attack. In Solo/Coop it is driven by a Combat card; otherwise the Monster-player rolls. */
export async function monsterAttack(monster) {
  const heroes = candidateActors("hero");
  if (!heroes.length) return ui.notifications.warn("No Hero found.");
  const immune = monster.system.immunity;
  const solo = isSoloLike();
  const soloFields = `
    <div class="form-group"><label>Draw the top Combat card</label><input type="checkbox" name="drawCard" checked></div>
    <p class="hint">Or untick it and copy a physical Combat card here.</p>
    <div class="form-group"><label>Left die</label><input type="number" name="d1" min="1" max="6" value="1"></div>
    <div class="form-group"><label>Right die</label><input type="number" name="d2" min="1" max="6" value="1"></div>
    <div class="form-group"><label>Gaar symbols</label><input type="number" name="gaarSym" min="0" max="2" value="0"></div>
    <div class="form-group"><label>Chaos symbols</label><input type="number" name="chaosSym" min="0" max="2" value="0"></div>
    <div class="form-group"><label>Roll 2d6 instead of the card dice</label><input type="checkbox" name="rollDice"></div>
    <div class="form-group"><label>Hero used an Air Essence (remove the left die)</label><input type="checkbox" name="airEssence"></div>`;
  const data = await promptForm(`${monster.name} attacks`, `
    ${actorSelect("hero")}
    ${solo ? soloFields : `<div class="form-group"><label>Hero used an Air Essence (roll only one die)</label><input type="checkbox" name="airEssence"></div>`}
    <div class="form-group"><label>Modifier (cards)</label><input type="number" name="mod" value="0"></div>
    ${immune ? "<p>Immunity: Air and Earth Powers do not affect this Monster.</p>" : ELEMENT_FIELDS}`, solo ? "Resolve" : "Roll");
  if (!data) return;
  if (immune) data.air = data.earth = false;
  if (solo) return callGM("soloMonsterAttack", monster.uuid, data);
  const hero = await fromUuid(data.target);
  const state = newState({
    kind: "monster", label: `${monster.name} attacks`, actorUuid: monster.uuid, targetUuid: hero?.uuid ?? null,
    targetName: hero?.name ?? "", ranges: monster.system.ranges, combat: true
  });
  await monsterPhaseStart(monster, state);
  if (Number(data.mod)) state.mods.push({ label: "Cards", value: Number(data.mod) });
  let dice = await d6(data.airEssence ? 1 : 2);
  await startRoll(state, { air: data.air, earth: data.earth, dice });
  if (hero && state.initial.reduce((a, b) => a + b, 0) >= 10) await addHope(hero, 1, state);
  return postCard(state, monster);
}

/** Solo/Coop Monster Attack (runs on the GM). Rulebook p. 32. */
async function soloMonsterAttack(monsterUuid, data) {
  const monster = await fromUuid(monsterUuid);
  const hero = await fromUuid(data.target);
  if (!monster || !hero) return;
  const state = newState({
    kind: "monster", label: `${monster.name} attacks`, actorUuid: monster.uuid, targetUuid: hero.uuid,
    targetName: hero.name, ranges: monster.system.ranges, combat: true, solo: true
  });
  await monsterPhaseStart(monster, state);
  if (Number(data.mod)) state.mods.push({ label: "Modifier", value: Number(data.mod) });

  // 1. Air Essence removes the left die. 2-4. Shii, Air, Earth.
  if (data.drawCard && !data.rollDice) {
    const card = await drawCombatCard();
    Object.assign(data, { d1: card[0], d2: card[1], gaarSym: card[2], chaosSym: card[3] });
  }
  let dice = data.rollDice ? await d6(2) : [Number(data.d1) || 1, Number(data.d2) || 1];
  if (!data.rollDice) state.log.push(`Combat card: ${dice.join(" and ")}, ${data.gaarSym || 0} Gaar, ${data.chaosSym || 0} Chaos.`);
  if (data.airEssence) dice = [dice[1]];
  await startRoll(state, { air: data.air, earth: data.earth, dice });
  if (state.initial.reduce((a, b) => a + b, 0) >= 10) await addHope(hero, 1, state);

  // C1. Monster Gaar: re-roll the lowest die when it shows 1-3.
  let gaar = monster.system.pool.gaar;
  for (let g = 0; g < (Number(data.gaarSym) || 0); g++) {
    const low = Math.min(...state.dice);
    if (gaar < 1 || low > 3) break;
    const idx = state.dice.indexOf(low);
    const [nv] = await d6(1);
    state.log.push(`Monster Gaar: die ${low} → ${nv}, +2.`);
    state.dice[idx] = nv;
    state.mods.push({ label: "Monster Gaar", value: 2 });
    gaar -= 1;
  }

  // C2. Chaos Actions.
  let chaos = monster.system.pool.chaos;
  const wanted = Math.min(Number(data.chaosSym) || 0, chaos);
  const upd = { "system.pool.gaar": gaar };
  const heroUpd = {};
  let cacheSilver = 0, cacheGold = 0;
  if (wanted > 0) {
    const stacks = await performChaosActions(wanted);
    if (!stacks.length) state.log.push("Chaos Action: the caches are empty.");
    let damage = monster.system.health.damage;
    for (const st of stacks) {
      chaos -= 1;
      state.log.push(`Chaos Action — ${describeStack(st)}`);
      const n = st.n;
      switch (st.type) {
        case "soulControl":
          chaos += n === 1 ? 1 : 2;
          if (n === 1) cacheSilver += 1; else cacheGold += n === 2 ? 1 : 2;
          state.mods.push({ label: "Soul Control", value: [3, 5, 8][n - 1] });
          upd["system.pool.ongoingCV"] = 2;
          break;
        case "healing":
          damage = Math.max(0, damage - [1, 3, 5][n - 1]);
          if (n !== 2) state.mods.push({ label: "Healing", value: n === 1 ? 2 : 4 });
          upd["system.pool.regen"] = 1;
          break;
        case "powerStrike":
          if (n === 1) {
            state.plus += 2;
            upd["system.pool.heroMod"] = (upd["system.pool.heroMod"] ?? 0) - 2;
          } else if (n === 2) {
            destroyHeroGaar(hero, 2, heroUpd, state);
            state.cond.push({ min: 5, value: 4, label: "Power Strike" });
          } else state.cond.push({ min: 3, value: 8, label: "Power Strike" });
          break;
        case "mindControl":
          state.mods.push({ label: "Mind Control", value: n === 1 ? 5 : 3 });
          if (n === 2 && destroyHeroGaar(hero, 1, heroUpd, state, true)) upd["system.pool.gaar"] = (upd["system.pool.gaar"] ?? gaar) + 1;
          break;
        case "enhancement":
          if (n === 1) state.cond.push({ min: 6, value: 1, label: "Enhancement" });
          else {
            upd["system.pool.heroMod"] = (upd["system.pool.heroMod"] ?? 0) - 2;
            state.cond.push({ min: 8, value: 2, label: "Enhancement" });
          }
          break;
        case "curse":
          upd["system.pool.heroMod"] = (upd["system.pool.heroMod"] ?? 0) - (n === 1 ? 3 : 4);
          if (n === 2) upd["system.pool.damageMod"] = 1;
          break;
      }
    }
    upd["system.health.damage"] = damage;
  }
  upd["system.pool.chaos"] = chaos;
  await monster.update(upd);
  if (Object.keys(heroUpd).length) await hero.update(heroUpd);
  if (cacheSilver || cacheGold) await addToCache(cacheSilver, cacheGold);
  if (upd["system.pool.heroMod"]) state.log.push(`Hero Rolls ${upd["system.pool.heroMod"]} until the next Monster Attack Phase.`);
  return postCard(state, monster);
}

/** Destroy (or steal) Gaar from the Hero; Skoldur loses Dwurt first. */
function destroyHeroGaar(hero, n, heroUpd, state, steal = false) {
  const sys = hero.system;
  let done = 0;
  if (sys.hero === "skoldur" && sys.dwurt.value > 0) {
    const k = Math.min(n, sys.dwurt.value);
    heroUpd["system.dwurt.value"] = sys.dwurt.value - k;
    state.log.push(`${hero.name} loses ${k} Dwurt.`);
    return false;
  }
  const k = Math.min(n, sys.gaar);
  if (k > 0) {
    heroUpd["system.gaar"] = sys.gaar - k;
    done = k;
    state.log.push(`${hero.name} ${steal ? "has 1 Gaar stolen" : `loses ${k} Gaar`}.`);
  }
  return done > 0;
}

async function addHope(actor, n, state) {
  await gmUpdate([{ uuid: actor.uuid, data: { "system.hope": Math.max(0, actor.system.hope + n) } }]);
  state.hopeGain = (state.hopeGain ?? 0) + n;
}

/* -------------------------------------------- */
/*  Chat card                                   */
/* -------------------------------------------- */

function computeResult(state) {
  const total = rollTotal(state);
  const base = state.ranges ? lookupRange(state.ranges, total) : null;
  let final = null;
  let condPlus = 0;
  if (base !== null) {
    for (const c of state.cond ?? []) if (total >= c.min) condPlus += c.value;
    final = base > 0 ? Math.max(0, base + state.plus + condPlus - state.minus) : 0;
    final += state.bonus ?? 0;
  }
  return { total, base, final, condPlus };
}

export async function renderCard(state) {
  const actor = await fromUuid(state.actorUuid);
  const target = state.targetUuid ? await fromUuid(state.targetUuid) : null;
  const { total, base, final, condPlus } = computeResult(state);
  const entry = state.ranges ? lookupEntry(state.ranges, total) : null;
  const hero = state.kind === "monster" ? target : actor;
  const isSkoldur = hero?.system?.hero === "skoldur";
  const mods = state.mods.map(m => `<li>${esc(m.label)} <b>${m.value > 0 ? "+" : ""}${m.value}</b></li>`).join("");
  const resultLabel = state.kind === "attack" ? "Damage" : state.kind === "monster" ? "Injuries" : "Result";

  const b = (action, label, extra = "") => `<button type="button" data-euthia-action="${action}" ${extra}>${label}</button>`;
  const buttons = [];
  if (state.kind === "monster") {
    if (!state.solo) buttons.push(b("gaar-monster", `Monster Gaar +2 (${actor?.system.pool?.gaar ?? 0})`));
    if (isSkoldur) buttons.push(b("dwurt", `Dwurt −3 (${hero?.system.dwurt.value ?? 0})`));
    else buttons.push(b("gaar-hero", `Hero Gaar −2 (${hero?.system.gaar ?? 0})`));
    for (const s of hero?.items.filter(i => i.type === "weapon" && i.system.kind === "shield" && i.system.location === "equipped") ?? []) {
      if (!state.shields.includes(s.id)) buttons.push(b("shield", `Shield: ${esc(s.name)}`, `data-item-id="${s.id}"`));
    }
  } else {
    if (isSkoldur) buttons.push(b("dwurt", `Dwurt +3 (${hero?.system.dwurt.value ?? 0})`));
    else buttons.push(b("gaar-hero", `Gaar +2 (${hero?.system.gaar ?? 0})`));
    buttons.push(b("hope1", `Hope +1 (${hero?.system.hope ?? 0})`));
    if (state.kind === "attack") buttons.push(b("hope3", "Hope: +1 and 1 Damage (3)"));
  }
  buttons.push(b("mod", "+1", 'data-value="1"'), b("mod", "−1", 'data-value="-1"'));
  if (base !== null) {
    const sym = state.kind === "attack" ? "Damage" : state.kind === "monster" ? "Injury" : "";
    if (sym) buttons.push(b("plus", `+1 ${sym} (+)`), b("minus", `−1 ${sym} (−)`));
  }
  if (state.targetUuid && base !== null) {
    buttons.push(b("apply", state.kind === "attack" ? `Apply ${final} Damage` : `Apply ${final} Injuries`, 'class="euthia-apply"'));
  }

  const extras = [];
  if (state.plus) extras.push(`+${state.plus}`);
  if (condPlus) extras.push(`+${condPlus} (conditions)`);
  if (state.minus) extras.push(`−${state.minus}`);
  if (state.bonus) extras.push(`${state.bonus} direct`);
  const conds = (state.cond ?? []).map(c => `${esc(c.label)}: +${c.value} if ${c.min}+`).join("; ");

  return `
  <div class="euthia-card euthia-${state.kind}">
    <header>
      <h3>${esc(state.label)}${state.first ? " <small>(First Strike)</small>" : ""}</h3>
      ${state.targetName ? `<div class="euthia-target">vs <b>${esc(state.targetName)}</b></div>` : ""}
    </header>
    <div class="euthia-dice">${state.dice.map(v => `<span class="euthia-die">${v}</span>`).join("")}
      ${state.air ? `<span class="euthia-tag">Air Power (rolled ${state.initial.join(" and ")})</span>` : ""}
    </div>
    ${mods ? `<ul class="euthia-mods">${mods}</ul>` : ""}
    <div class="euthia-total">Final Value <b>${total}</b></div>
    ${state.ranges ? `<div class="euthia-ranges">${formatRanges(state.ranges)}</div>` : ""}
    ${conds ? `<div class="euthia-note">${conds}</div>` : ""}
    ${state.kind === "monster" && entry && describeEffects(entry.effects) ? `<div class="euthia-note"><b>Effect:</b> ${describeEffects(entry.effects)}.</div>` : ""}
    ${base !== null ? `<div class="euthia-result">${resultLabel}: <b>${final}</b>${extras.length ? ` <small>(table ${base}; ${extras.join(", ")})</small>` : ""}</div>` : ""}
    ${state.hopeGain ? `<div class="euthia-hope">Die of Hope +${state.hopeGain}</div>` : ""}
    ${state.note ? `<div class="euthia-note">${state.note}</div>` : ""}
    ${state.log?.length ? `<ol class="euthia-log">${state.log.map(l => `<li>${l}</li>`).join("")}</ol>` : ""}
    ${state.applied ? `<div class="euthia-applied">${state.appliedText ?? "Applied."}</div>` : `<div class="euthia-buttons">${buttons.join("")}</div>`}
  </div>`;
}

async function postCard(state, actor) {
  const content = await renderCard(state);
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content,
    flags: { [SYSTEM]: { roll: state } }
  });
}

/* -------------------------------------------- */
/*  Card buttons                                */
/* -------------------------------------------- */

export function onRenderChatMessage(message, html) {
  const el = html instanceof HTMLElement ? html : html[0];
  if (!message.getFlag(SYSTEM, "roll")) return;
  el.querySelectorAll("[data-euthia-action]").forEach(btn => {
    btn.addEventListener("click", ev => {
      ev.preventDefault();
      btn.disabled = true;
      onCardAction(message, btn.dataset)
        .catch(err => {
          console.error(err);
          ui.notifications.error(err.message);
        })
        .finally(() => (btn.disabled = false));
    });
  });
}

async function onCardAction(message, data) {
  const state = foundry.utils.deepClone(message.getFlag(SYSTEM, "roll"));
  if (state.applied) return;
  const actor = await fromUuid(state.actorUuid);
  const target = state.targetUuid ? await fromUuid(state.targetUuid) : null;
  const hero = state.kind === "monster" ? target : actor;
  const updates = [];
  state.log ??= [];
  state.cond ??= [];

  switch (data.euthiaAction) {
    case "gaar-hero": {
      if (!hero || hero.system.gaar < 1) return ui.notifications.warn("No Gaar tokens left.");
      const idx = await pickDie(state);
      if (idx === null) return;
      const [nv] = await d6(1);
      state.log.push(`Hero Gaar: die ${state.dice[idx]} → ${nv}`);
      state.dice[idx] = nv;
      state.mods.push({ label: "Hero Gaar", value: state.kind === "monster" ? -2 : 2 });
      updates.push({ uuid: hero.uuid, data: { "system.gaar": hero.system.gaar - 1 } });
      break;
    }
    case "gaar-monster": {
      if (!actor || actor.system.pool.gaar < 1) return ui.notifications.warn("The Monster has no Gaar.");
      const idx = await pickDie(state);
      if (idx === null) return;
      const [nv] = await d6(1);
      state.log.push(`Monster Gaar: die ${state.dice[idx]} → ${nv}`);
      state.dice[idx] = nv;
      state.mods.push({ label: "Monster Gaar", value: 2 });
      updates.push({ uuid: actor.uuid, data: { "system.pool.gaar": actor.system.pool.gaar - 1 } });
      break;
    }
    case "dwurt": {
      if (!hero || hero.system.dwurt.value < 1) return ui.notifications.warn("No Dwurt tokens left.");
      state.mods.push({ label: "Dwurt", value: state.kind === "monster" ? -3 : 3 });
      updates.push({ uuid: hero.uuid, data: { "system.dwurt.value": hero.system.dwurt.value - 1, "system.dwurt.die": Math.min(6, hero.system.dwurt.die + 1) } });
      break;
    }
    case "hope1":
    case "hope3": {
      const cost = data.euthiaAction === "hope1" ? 1 : 3;
      if (!hero || hero.system.hope < cost) return ui.notifications.warn("Not enough points on the Die of Hope.");
      state.mods.push({ label: "Die of Hope", value: 1 });
      if (cost === 3) state.bonus = (state.bonus ?? 0) + 1;
      updates.push({ uuid: hero.uuid, data: { "system.hope": hero.system.hope - cost } });
      break;
    }
    case "mod":
      state.mods.push({ label: "Adjustment", value: Number(data.value) });
      break;
    case "plus":
      state.plus += 1;
      break;
    case "minus":
      state.minus += 1;
      break;
    case "shield": {
      const shield = hero?.items.get(data.itemId);
      if (!shield) return;
      state.shields.push(shield.id);
      if (shield.system.shield.combat) state.mods.push({ label: shield.name, value: -shield.system.shield.combat });
      if (shield.system.shield.injury) state.minus += shield.system.shield.injury;
      if (shield.system.shield.next) state.log.push(`${shield.name}: −${shield.system.shield.next} to the Hero's next Combat Value.`);
      break;
    }
    case "apply":
      await applyResult(state, actor, target, updates);
      break;
  }

  if (updates.length) await gmUpdate(updates);
  const content = await renderCard(state);
  await gmUpdate([], { id: message.id, data: { content, [`flags.${SYSTEM}.roll`]: state } });
}

async function pickDie(state) {
  if (state.dice.length === 1) return 0;
  const res = await foundry.applications.api.DialogV2.wait({
    window: { title: "Re-roll which die?" },
    content: "<p>Choose the die to re-roll (the ±2 applies either way).</p>",
    rejectClose: false,
    buttons: state.dice.map((v, i) => ({ action: String(i), label: `Die ${i + 1}: ${v}`, default: i === 0 }))
  });
  return res === null || res === undefined ? null : Number(res);
}

async function applyResult(state, actor, target, updates) {
  const { final } = computeResult(state);
  if (!target) return;
  if (state.kind === "attack") {
    const dmg = target.system.health.damage + final;
    updates.push({ uuid: target.uuid, data: { "system.health.damage": dmg } });
    state.applied = true;
    state.appliedText = dmg >= target.system.health.max
      ? `${final} Damage. <b>${esc(target.name)} is defeated!</b> Reward: ${esc(target.system.reward || "—")}${target.system.repReq ? ` (Reputation ${esc(target.system.repReq)})` : ""}. Take 1 Gaar for every 2 points left on the Die of Hope.`
      : `${final} Damage. ${esc(target.name)}: ${Math.max(0, target.system.health.max - dmg)}/${target.system.health.max} Health.`;
  } else if (state.kind === "monster") {
    const effects = lookupEntry(state.ranges, rollTotal(state))?.effects;
    const hp = effects?.death ? 0 : target.system.health.value - final;
    state.applied = true;
    if (effects && actor) await applyMonsterEffects(effects, actor, updates, state);
    if (hp <= 0) {
      const mode = game.settings.get(SYSTEM, "gameMode");
      const data = {
        "system.health.value": target.system.health.max,
        "system.gaar": target.system.gaar + 3 + Math.floor(target.system.hope / 2),
        "system.cards.gold": target.system.cards.gold + 1,
        "system.deaths": target.system.deaths + 1,
        "system.move": 0,
        "system.hope": 0
      };
      if (mode === "solo") data["system.chaos"] = target.system.chaos + 1;
      if (mode === "coop") data["system.reputation"] = target.system.reputation - 1;
      updates.push({ uuid: target.uuid, data });
      if (mode !== "competitive") await addToCache(0, 1);
      const extra = mode === "competitive"
        ? "The Monster-player takes 1 of the Hero's tokens. "
        : mode === "solo" ? "Place 1 Chaos token on the Hero board (−2 Reputation at the end). 1 Gold card was added to the Gold cache. " : "−1 Reputation. 1 Gold card was added to the Gold cache. ";
      state.appliedText = `${final} Injuries. <b>${esc(target.name)} was killed!</b> Resurrect at the Church with full Health, +3 Gaar and 1 Gold card (Die of Hope points convert to Gaar, 2 per token, before resetting). ${extra}Put the Monster card face down on top of its deck.`;
    } else {
      updates.push({ uuid: target.uuid, data: { "system.health.value": hp } });
      state.appliedText = `${final} Injuries. ${esc(target.name)}: ${hp}/${target.system.health.max} Health.`;
    }
  }
}

/** Range effects of a Monster card: draw cards, heal, curse. */
async function applyMonsterEffects(e, monster, updates, state) {
  const data = {};
  if (e.heal) data["system.health.damage"] = Math.max(0, monster.system.health.damage - e.heal);
  if (e.curse) data["system.pool.heroMod"] = (monster.system.pool.heroMod ?? 0) - e.curse;
  if (e.silver || e.gold) {
    if (isSoloLike()) await addToCache(e.silver, e.gold);
    else {
      data["system.silver"] = monster.system.silver + e.silver;
      data["system.gold"] = monster.system.gold + e.gold;
    }
  }
  if (Object.keys(data).length) updates.push({ uuid: monster.uuid, data });
  const text = describeEffects(e);
  if (text) state.log.push(`Effect: ${text}.`);
}

export function registerRolls() {
  registerGMHandler("soloMonsterAttack", soloMonsterAttack);
}
