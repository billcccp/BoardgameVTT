/** Euthia game constants. */
export const EUTHIA = {
  heroes: {
    ael: { label: "Áel", color: "#cfc6a8", health: 4 },
    dral: { label: "Dral", color: "#3a6ea5", health: 7 },
    keleia: { label: "Keleia", color: "#d8a62a", health: 6 },
    maeldur: { label: "Maeldur", color: "#b03a2a", health: 6 },
    skoldur: { label: "Skoldur", color: "#3a3a3a", health: 6 },
    taesiri: { label: "Taesiri", color: "#7a4fa0", health: 5 },
    hoxir: { label: "Hoxir", color: "#4f8a5f", health: 5 }
  },

  /** Where an item sits relative to the Hero board. */
  locations: {
    hidden: "Face down (Hero tile stack)",
    supply: "Unveiled (supply)",
    equipped: "On board (equipped / trained)",
    sack: "In a Sack",
    slot: "Gem / Essence slot",
    socketed: "Placed on a tile"
  },

  abilityKinds: { ability: "Ability", firstStrike: "First Strike Ability" },
  weaponKinds: { weapon: "Weapon", shield: "Shield" },
  armorParts: { helmet: "Helmet", cuirass: "Cuirass", gauntlets: "Gauntlets", greaves: "Greaves", boots: "Boots" },
  jewelryKinds: { ring: "Ring", amulet: "Amulet" },
  consumableKinds: { potion: "Potion", scroll: "Scroll", flask: "Flask", chest: "Chest", artifact: "Artifact", other: "Other" },
  questKinds: { encounter: "Encounter Quest", bounty: "Bounty (Elite)", trophy: "Monster Trophy", legend: "Legend", other: "Other" },
  terrains: { mountain: "Mountain", lake: "Lake", cave: "Cave" },
  armorSets: { 0: "None", 3: "Armor Set 3+", 4: "Armor Set 4+", 5: "Armor Set 5" },

  timings: {
    permanent: "Permanent effect",
    anytime: "Anytime",
    outside: "Outside of Combat",
    setup: "Combat Setup",
    firstStrike: "First Strike",
    heroAttack: "Hero-Attack Roll",
    beforeMonster: "Before Monster-Attack Roll",
    beforeAfterMonster: "Before or After Monster-Attack Roll",
    afterMonster: "After Monster-Attack Roll",
    beforeHero: "Before Hero-Attack Roll",
    afterHero: "After Hero-Attack Roll",
    healing: "Outside of Combat / Hero Healing phase",
    trade: "During a Trade Action"
  },

  gems: {
    amethyst: { label: "Amethyst", effect: "+1 Sack (permanent)" },
    ruby: { label: "Ruby", effect: "+1 Maximum Health (permanent)" },
    onyx: { label: "Onyx", effect: "Mining Cart: draw 3 Natural Resources, keep 1" },
    emerald: { label: "Emerald", effect: "+1 to any Hero Roll (flip to inactive)" },
    sapphire: { label: "Sapphire", effect: "+1 Move point" },
    opal: { label: "Opal", effect: "Heal 1 (flip to inactive)" },
    demonstone: { label: "Demon Stone", effect: "Draw 1 Gold card" },
    diamond: { label: "Diamond", effect: "Heal 2 (flip to inactive)" }
  },

  essences: {
    air: { label: "Air", effect: "Before the Monster-Attack Roll: the Monster rolls only one die" },
    earth: { label: "Earth", effect: "+8 to a Hero Roll" },
    water: { label: "Water", effect: "Heal 4" },
    fire: { label: "Fire", effect: "Before the Hero-Attack Roll: +3 Damage" }
  },

  gameModes: {
    solo: "Solo",
    coop: "Cooperative",
    competitive: "Competitive (human Monster-player)"
  },

  /** Silver and Gold card effects, by number of matching cards played (box). */
  cards: {
    curse: { img: "systems/euthia/assets/cards/silver-card-curse.webp", label: "Curse", deck: "silver", boxes: ["Hero Rolls −3 until the next Monster Attack Phase", "Hero Rolls −4 and Damage −1 until the next Monster Attack Phase"] },
    mindControl: { img: "systems/euthia/assets/cards/silver-card-mind-control.webp", label: "Mind Control", deck: "silver", boxes: ["+5 to the Monster's Combat Value", "+3 to the Monster's Combat Value and the Monster steals 1 Gaar"] },
    enhancement: { img: "systems/euthia/assets/cards/silver-card-enhancement.webp", label: "Enhancement", deck: "silver", boxes: ["If the Monster's Final Combat Value is 6+, +1 Injury", "Hero Rolls −2; if the Monster's Final Combat Value is 8+, +2 Injuries"] },
    soulControl: { img: "systems/euthia/assets/cards/gold-card-soul-control.webp", label: "Soul Control", deck: "gold", boxes: ["Monster gains 1 Chaos, draws 1 Silver, +3 Combat Value", "Monster gains 2 Chaos, draws 1 Gold, +5 Combat Value", "Monster gains 2 Chaos, draws 2 Gold, +8 Combat Value"], ongoing: "Solo/Coop: +2 to the Monster's Combat Value for the rest of Combat" },
    healing: { img: "systems/euthia/assets/cards/gold-card-healing.webp", label: "Healing", deck: "gold", boxes: ["Monster heals 1, +2 Combat Value", "Monster heals 3", "Monster heals 5, +4 Combat Value"], ongoing: "From the next round, the Monster heals 1 at the start of each Monster Attack Phase" },
    powerStrike: { img: "systems/euthia/assets/cards/gold-card-power-strike.webp", label: "Power Strike", deck: "gold", boxes: ["+2 Injuries; Hero Rolls −2 until the next Monster Attack Phase", "Destroy 2 of the Hero's Gaar; if the Monster's Final Combat Value is 5+, +4 Injuries", "If the Monster's Final Combat Value is 3+, +8 Injuries"] }
  }
};

/** {key: {label}} or {key: "text"} -> {key: "text"} for selectOptions. */
export function choices(obj) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === "string" ? v : v.label]));
}
