# Euthia: Torment of Resurrection — Foundry VTT system

Version 0.4.17. Unofficial, for personal use. Built for Foundry VTT v13/v14.

## Installation

**By Manifest URL (recommended).** In Foundry, open **Game Systems → Install System**, paste this into **Manifest URL** and press **Install**:

```
https://raw.githubusercontent.com/billcccp/boardgamevtt/claude/project-thread-7k9ne4/system.json
```

Foundry then offers new versions under **Game Systems → Update**.

**By hand.** Copy the system files into Foundry's data folder under `Data/systems/euthia` (the folder name must match the `id` in system.json; on Windows usually `%LOCALAPPDATA%\FoundryVTT\Data\systems\euthia`) and restart Foundry.

Then:

1. Create a **new world** with the Euthia system. Your existing D&D 5e world is untouched.
2. In **Configure Settings → System Settings**, set **Game mode** (Solo is the default) and **Number of players**.

## Compendiums

- **Euthia Heroes**: the seven Heroes (Áel, Dral, Keleia, Maeldur, Skoldur, Taesiri, Hoxir) with base Health, starting Gaar/Dwurt and every Hero tile already on the sheet. Starting tiles are equipped; the rest are face down, ordered by the Reputation needed to unveil them. Drag a Hero into the Actors directory to play.
- **Euthia Hero Tiles**: all 165 tiles, one folder per Hero, with tile art, Reputation to unveil, training/purchase cost, damage ranges, Health, Sack modifiers, Gem slots, Necromancy and player count.
- **Euthia Gems, Essences & Potions**: 8 Gems, 4 Essences and the Healing Potion.
- **Euthia Monsters**: all 40 Level 1–3 Monster cards (two copies of each Monster, one per Reward) and the 20 Elite Monsters with their Bounty card, Reward, Immunity and range effects.
- **Euthia Tables**: the 40 roll tables from the original D&D-based world (Treasures, Encounters, Mining, Places of Trade, Silver/Gold cards, Monsters, Map tiles), in 8 folders. Their cover images point to the `Euthia/` folder in your Foundry Data, as before.
- **Euthia Game Pieces**: the game pieces from the original world as simple Actors (image, quantity and notes).
- **Euthia Macros**: one-click macros for the Map, Monster draws, Bounties and New round. Drag them to your hotbar.

## The Map

1. Run the **Create the Euthia Map** macro (GM). It creates a hex Scene, puts the Starting Map tile (Church) in the center and opens the stack setup.
2. In the setup, choose how many Encounter and Other tiles each Chapter gets (use the Map Setup table of your Scenario). All Fixed tiles are used. The stack is shuffled per Chapter, with Chapter I on top.
3. When a Hero reaches the edge of the Map, press **Reveal Map tile** (macro, or the map button in the Tiles toolbar) and click the hex where the **top hex** of the new tile goes; while you move the mouse, an outline shows where the tile will land (the top hex in yellow, the hexes below in white). The tile is placed and a chat card lists its hexes, Encounter setup and Elemental reminders.
4. Hexes with a Monster get a badge with the Monster level. The chat card has a **Draw Level N Monster** button: it draws the top card of that Monster deck, imports the Monster and puts its token on the hex.
5. Tiles are ordinary Foundry Tiles: select several and drag them if you want to adjust the layout.
6. Euthia uses pointy-topped hexes (Hexagonal Rows - Even): each Map tile is 1 hex on top and 2 hexes below it. New scenes get this grid by default. For a scene with another grid, press **Change this scene to a hex grid** in the Tiles toolbar, or open Configure Scene > Grid and pick Hexagonal Rows - Even. Scenes on any other grid, including Hexagonal Rows - Odd, are offered the same conversion. The Euthia Map uses a grid size of 260 px; every hex picture fills exactly one grid hex. If tiles look shifted after a grid change, press **Re-align Map tiles to the grid** in the Tiles toolbar (this also runs by itself when the grid is converted and before each reveal). The pieces of a Map tile (hex pictures, Monster icons and the central space) move together: drag any piece and the whole tile follows and snaps back onto the hex grid. Monster icons sit inside their hex.
7. Some tiles have a central space where their 3 hexes meet: the Church, Dragonslayer Tower, Abyss, Ruins, Lord and Mercenaries tiles (Chapters I–III), the Legend tiles and the Abyss of Chapter IV, and the Legend tiles, Dark Castle, Ancient Temple and Abyss of Chapter V. The system lists the central space on the chat card. The Heroes start on the Church's central space; any other central space can be entered only after all 3 hexes around it are cleared. These 19 tiles are drawn as one whole-tile picture instead of separate hex images: the two Church tiles use restored art, and the other 17 use pictures cleaned up from photos of the real tiles.

Range effects on Monster cards use this format: `3-5:3 heal2; 6-9:4 S; 10+:5 curse3; 12+:death`. S / G means the Monster draws a Silver / Gold card (in Solo it goes to the cache), heal N heals the Monster, curse N is a Hero Roll penalty until the next Monster Attack Phase, and death kills the Hero.

## The table

Run the **Set up the table** macro (or the castle button in the Tiles toolbar) as GM. Pick up to 4 Heroes and the system builds a new scene, "Euthia Table":

- the Map area in the middle, with the Church tile and the Hero tokens (the round portraits with the Hero's name) on its central space. Heroes imported from the compendium also use these portraits as their token;
- the rules summary (reference sheets) on the left;
- the Scenario / Trade Board at the top, with 4 Merchant, 4 Alchemist and 4 Dragonslayer tiles dealt from shuffled shop decks;
- the Shii Intervention card at the top right, with a Battle area beside it;
- the Hero Boards outside the main table, each with its 3 Action tokens and its Life markers (maximum and current).
- each Hero's Control Card beside its Hero Board, and the Elemental cards (Air, Earth, Fire, Water) under the Battle area.

In Solo combat, the chat card shows the art of each revealed Silver or Gold card. The Euthia Items compendium has Raw Demonium, Raw Diamond and Raw Euthium, and the Treasure 1, 2 and 3 tables show the restored tile art (except Torn Sling, Scroll of Teleportation (8) and 3 Gold Ring, which have no art yet). The Tables compendium also has Blacksmith Reward, Weaponsmith Reward and Witch Reward tables with the restored reward tiles. Gems and Essences use restored art (the effect side is kept as gem-*-effect.webp / essence-*-effect.webp).

Every piece is an ordinary Foundry Tile, so you can drag tokens and markers by hand. **Deal new shop tiles** (macro, or the coins button) replaces the 4 tiles of each shop with the next ones from the decks. The decks reshuffle when they run low. Reveal Map tiles on this scene the same way as on the Euthia Map.

## Playing solo

1. Import a Hero from the compendium and open the sheet. The header shows the Silver and Gold caches.
2. Create a Monster actor and fill in its card: Health, injury ranges (e.g. `3-7:3; 8+:4`), Hero Roll penalty, Silver/Gold/Chaos/Gaar, reward.
3. On the Monster sheet press **Start combat**. Its Silver and Gold cards go into the caches and its Chaos and Gaar come into play.
4. Hero turn: press the attack button on a Weapon or Ability. The chat card lets you spend Gaar (re-roll a die), use Air or Earth Essence, spend the Die of Hope, then **Apply** the damage.
5. Monster turn: press **Monster attack**. The top card of the 36-card Combat deck is drawn automatically (untick it to type a physical card instead). The system resolves the Monster's Gaar, the Chaos Actions (revealing stacks from the Gold and Silver caches), the card effects (Curse, Mind Control, Enhancement, Soul Control, Healing, Power Strike) and the Injuries.
6. **New round** restores Action tokens, readies exhausted tiles, flips Gems active and adds 1 Silver to the cache. Gaining cards with **+S / +G** also copies them into the caches, and 4 Silver in the cache become 1 Gold.
7. Death is automated: Gaar, a Gold card, a Chaos token, the death counter and 1 Gold to the cache.

Macros: `game.euthia.newRound()`, `game.euthia.resetSolo()`, `game.euthia.cacheCounts()`.

## Known limits

- Map Chapters I–III come from your own tables in the old world. Chapters IV and V were transcribed from photos of the tiles and the Scenario Book and are marked as drafts. The Mine hex is assumed to gather a Cave Natural Resource.
- The exact position of each hex inside a tile is approximate (always a triangle, or a rhombus for 4-hex tiles), except the Church, which is its own 3-hex tile.
- All shop tiles (Alchemist, Merchant, Dragonslayer Tower) use restored art, except the Merchant Rucksack, which is still cut from a photo. The Chapter setup panel of the old table is not built yet. Life markers do not follow the Hero's Health automatically yet.
- Hoxir's minion summoning is not automated. The sheet shows his total Necromancy.
- Tile values were read from the scans by eye. Check them against the physical tiles if something looks off. The Healing Potion's heal of 3 is a guess.

## Publishing a new version

`dist/euthia.zip` is the installable package. Raise `version` in `system.json`, rebuild the zip (the repo without `.git/` and `dist/`) and push: Foundry picks up the update from the manifest.
