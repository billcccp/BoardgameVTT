import { EUTHIA, choices } from "./config.mjs";

const f = foundry.data.fields;
const int = (initial = 0, opts = {}) => new f.NumberField({ required: true, nullable: false, integer: true, initial, ...opts });
const str = (initial = "", opts = {}) => new f.StringField({ required: true, blank: true, initial, ...opts });
const bool = (initial = false) => new f.BooleanField({ initial });
const html = () => new f.HTMLField({ required: true, blank: true, initial: "" });

/* -------------------------------------------- */
/*  Atores                                      */
/* -------------------------------------------- */

export class HeroData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      hero: str("ael", { choices: choices(EUTHIA.heroes) }),
      health: new f.SchemaField({
        value: int(6, { min: 0 }),
        base: int(6, { min: 1 })
      }),
      reputation: int(0),
      gold: int(0, { min: 0 }),
      gaar: int(4, { min: 0 }),
      dwurt: new f.SchemaField({
        value: int(5, { min: 0 }),
        die: int(0, { min: 0, max: 6 })
      }),
      actions: new f.SchemaField({
        mining: bool(true),
        trade: bool(true),
        combat: bool(true),
        fourth: str("", { choices: { "": "—", mining: "Mining", trade: "Trade", combat: "Combat" } })
      }),
      move: int(0, { min: 0 }),
      cards: new f.SchemaField({
        silver: int(0, { min: 0 }),
        gold: int(0, { min: 0 })
      }),
      hope: int(0, { min: 0 }),
      deaths: int(0, { min: 0 }),
      chaos: int(0, { min: 0 }),
      tokens: new f.SchemaField({
        hero: int(0, { min: 0 }),
        interaction: int(0, { min: 0 }),
        trade: int(0, { min: 0 }),
        opponents: int(0, { min: 0 })
      }),
      notes: html()
    };
  }

  get isSkoldur() {
    return this.hero === "skoldur";
  }

  prepareDerivedData() {
    const items = this.parent.items;
    const active = items.filter(i => i.system.isActiveOnBoard);
    // Max Health: base + equipped Health + socketed Rubies
    let bonus = 0;
    let sackMod = 0;
    for (const i of active) {
      bonus += Number(i.system.health ?? 0);
      sackMod += Number(i.system.sacks ?? 0);
    }
    for (const g of items.filter(i => i.type === "gem" && i.system.location === "socketed")) {
      if (g.system.gemType === "ruby") bonus += 1;
      if (g.system.gemType === "amethyst") sackMod += 1;
    }
    this.health.max = this.health.base + bonus;
    this.health.value = Math.min(this.health.value, this.health.max);
    this.health.pct = Math.round((this.health.value / Math.max(1, this.health.max)) * 100);

    this.sackMod = sackMod;
    this.sackCapacity = Math.max(0, 3 + Math.min(0, sackMod));
    this.sackUsed = items.filter(i => i.system.location === "sack").length;
    this.armorSet = this.computeArmorSet();
    this.necromancy = active.reduce((a, i) => a + Number(i.system.necro || 0), 0);
  }

  /** Largest equipped Armor Set (different parts sharing a set name). */
  computeArmorSet() {
    const byColor = {};
    for (const i of this.parent.items) {
      if (i.type !== "armor" || i.system.location !== "equipped" || !i.system.color) continue;
      const c = i.system.color.trim().toLowerCase();
      (byColor[c] ??= new Set()).add(i.system.part);
    }
    return Math.max(0, ...Object.values(byColor).map(s => s.size));
  }
}

export class MonsterData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      level: int(1, { min: 1, max: 3 }),
      elite: bool(false),
      immunity: bool(false),
      health: new f.SchemaField({
        max: int(3, { min: 1 }),
        damage: int(0, { min: 0 })
      }),
      ranges: str("4-7:1; 8-11:2; 12+:3"),
      penalty: int(0),
      minInjury: int(0, { min: 0 }),
      silver: int(0, { min: 0 }),
      gold: int(0, { min: 0 }),
      chaos: int(0, { min: 0 }),
      gaar: int(0, { min: 0 }),
      pool: new f.SchemaField({
        chaos: int(0, { min: 0 }),
        gaar: int(0, { min: 0 }),
        heroMod: int(0),
        damageMod: int(0, { min: 0 }),
        ongoingCV: int(0, { min: 0 }),
        regen: int(0, { min: 0 })
      }),
      reward: str(""),
      repReq: str(""),
      lair: str(""),
      special: html(),
      notes: html()
    };
  }

  prepareDerivedData() {
    this.health.value = Math.max(0, this.health.max - this.health.damage);
    this.health.pct = Math.round((this.health.value / Math.max(1, this.health.max)) * 100);
    this.defeated = this.health.damage >= this.health.max;
  }
}

/* -------------------------------------------- */
/*  Itens                                       */
/* -------------------------------------------- */

class BaseItemData extends foundry.abstract.TypeDataModel {
  static commonSchema() {
    return {
      description: html(),
      location: str("sack", { choices: EUTHIA.locations }),
      exhausted: bool(false),
      timing: str("", { choices: { "": "—", ...EUTHIA.timings } }),
      heroTile: bool(false),
      hero: str("", { choices: { "": "—", ...choices(EUTHIA.heroes) } }),
      reputation: int(0),
      starting: bool(false),
      players: str(""),
      necro: int(0),
      necroMod: int(0)
    };
  }

  static priceSchema() {
    return {
      price: new f.SchemaField({
        buy: int(0, { min: 0 }),
        sell: int(0, { min: 0 })
      })
    };
  }

  /** Items count for permanent effects (Health, Sacks) while on the board. */
  get isActiveOnBoard() {
    return this.location === "equipped";
  }
}

export class AbilityData extends BaseItemData {
  static defineSchema() {
    return {
      ...this.commonSchema(),
      location: str("hidden", { choices: EUTHIA.locations }),
      heroTile: bool(true),
      kind: str("ability", { choices: EUTHIA.abilityKinds }),
      cost: int(0, { min: 0 }),
      ranges: str(""),
      condition: int(0, { choices: EUTHIA.armorSets }),
      sacks: int(0),
      health: int(0)
    };
  }
}

export class WeaponData extends BaseItemData {
  static defineSchema() {
    return {
      ...this.commonSchema(),
      ...this.priceSchema(),
      kind: str("weapon", { choices: EUTHIA.weaponKinds }),
      firstStrike: bool(false),
      ranges: str(""),
      shield: new f.SchemaField({
        combat: int(0, { min: 0 }),
        injury: int(0, { min: 0 }),
        next: int(0, { min: 0 })
      }),
      gemSlots: int(0, { min: 0, max: 3 }),
      condition: int(0, { choices: EUTHIA.armorSets }),
      sacks: int(0),
      health: int(0)
    };
  }
}

export class ArmorData extends BaseItemData {
  static defineSchema() {
    return {
      ...this.commonSchema(),
      ...this.priceSchema(),
      part: str("helmet", { choices: EUTHIA.armorParts }),
      color: str(""),
      health: int(0),
      sacks: int(0),
      gemSlots: int(0, { min: 0, max: 3 }),
      condition: int(0, { choices: EUTHIA.armorSets })
    };
  }
}

export class JewelryData extends BaseItemData {
  static defineSchema() {
    return {
      ...this.commonSchema(),
      ...this.priceSchema(),
      kind: str("ring", { choices: EUTHIA.jewelryKinds }),
      health: int(0),
      sacks: int(0),
      gemSlots: int(0, { min: 0, max: 3 }),
      condition: int(0, { choices: EUTHIA.armorSets })
    };
  }
}

export class ConsumableData extends BaseItemData {
  static defineSchema() {
    return {
      ...this.commonSchema(),
      ...this.priceSchema(),
      kind: str("potion", { choices: EUTHIA.consumableKinds }),
      heal: int(0, { min: 0 }),
      move: int(0, { min: 0 }),
      teleport: int(0, { min: 0 }),
      clover: int(0),
      sacks: int(0),
      health: int(0)
    };
  }

  get isActiveOnBoard() {
    return false;
  }
}

export class GemData extends BaseItemData {
  static defineSchema() {
    return {
      ...this.commonSchema(),
      location: str("slot", { choices: EUTHIA.locations }),
      gemType: str("emerald", { choices: choices(EUTHIA.gems) }),
      active: bool(true),
      host: str("")
    };
  }

  get isActiveOnBoard() {
    return false;
  }
}

export class EssenceData extends BaseItemData {
  static defineSchema() {
    return {
      ...this.commonSchema(),
      location: str("slot", { choices: EUTHIA.locations }),
      element: str("fire", { choices: choices(EUTHIA.essences) })
    };
  }

  get isActiveOnBoard() {
    return false;
  }
}

export class ResourceData extends BaseItemData {
  static defineSchema() {
    return {
      ...this.commonSchema(),
      terrain: str("mountain", { choices: EUTHIA.terrains }),
      sell: str(""),
      scoreGold: int(0, { min: 0 }),
      scoreRep: int(0, { min: 0 })
    };
  }

  get isActiveOnBoard() {
    return false;
  }
}

export class QuestData extends BaseItemData {
  static defineSchema() {
    return {
      ...this.commonSchema(),
      location: str("supply", { choices: EUTHIA.locations }),
      kind: str("encounter", { choices: EUTHIA.questKinds }),
      level: int(0, { min: 0, max: 3 }),
      requirement: str(""),
      reward: str("")
    };
  }

  get isActiveOnBoard() {
    return false;
  }
}

/** A game piece: token, coin, card, hex, resource... shown on the Map as an image token. */
export class PieceData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      category: str(""),
      quantity: int(1, { min: 0 }),
      notes: html()
    };
  }
}

export const ACTOR_MODELS = { hero: HeroData, monster: MonsterData, piece: PieceData };
export const ITEM_MODELS = {
  ability: AbilityData,
  weapon: WeaponData,
  armor: ArmorData,
  jewelry: JewelryData,
  consumable: ConsumableData,
  gem: GemData,
  essence: EssenceData,
  resource: ResourceData,
  quest: QuestData
};
