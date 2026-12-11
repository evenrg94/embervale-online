# Embervale Online — Change log

Newest first. Each entry lists what changed for players; technical notes are indented.

## Unreleased (in development)
- Real accounts: register, log in, password reset.
- Admin portal for the owner: players, support tools, drop and combat tracking, bug reports.
- Stat points and skill points on level-up, expanded skill trees for every class.
- Stats reworked: Strength (physical damage), Endurance (HP and defense), Dexterity (aim and evasion), Spirit (MP and crit), Intelligence (magic damage).
- Aggro by level range and distance; monsters give up the chase once you get far enough from where they spotted you.
- Easier target switching on PC and phones; auto-attack on/off setting; auto-walk to quest objectives.
- Gear stats tuned per class.

## 2026-12-10 — Hero transfer
- Added "Transfer heroes" (export/import code) on the hero screens and in the menu, to move heroes between devices or from the claude.ai preview to the live site.
  - Cloud saves now debounce per hero, so importing several heroes saves all of them.

## 2026-12-10 — Live on GitHub Pages + Supabase
- The game is live at https://evenrg94.github.io/embervale-online/ with automatic cloud saves (Supabase, anonymous sign-in).
- Gear now looks different at every level: hide → studded leather → chainmail/scale → plate → ornate blue sets, styled per piece.
- Smoother, sculpted characters (no more blocky boxes) and a realistic walk/run cycle with knees, rolling feet, hip sway and arm swing.

## 2026-12-10 — Living world
- Mounts: Emberhorse (Lv 5), Fluffbird (Lv 15), Frostwolf (Lv 25), each with 3 armor tiers. Press R or tap the mount button.
- Day/night cycle (one day = 24 real minutes) with sunsets, stars, moon and lit windows at night.
- Weather: rain, snowstorms and ash fall.
- Animated water: town pond, fountain and a stream with a bridge in Greenmoor.
- Every monster has its own idle, attack, hit and death animations; bosses wind up big attacks.
- NPC dialogs with portraits, parchment quest cards, painted loading screen, styled damage numbers and level-up banner.

## 2026-12-10 — Art overhaul
- New anime-style heroes with faces, expressions, 7 hairstyles, gender and appearance options in character creation.
- All monsters and bosses remodeled; monster rendering made ~10× cheaper for phones.
- New landscapes: timber-frame village, lush meadows, lava fields, frozen lake, twilight forest, brick dungeons.
- Painted item and skill icons, gilded HUD, character paperdoll, model gallery page.

## 2026-12-09 — First playable version
- 4 classes, 5 stats, white/green/blue gear with sets, enhancing +1 to +10, level cap 35.
- Thornwick Village, 4 hunting zones, the Warfront PvP zone and 3 dungeons with bosses that respawn every 15–20 minutes.
- Main story and side quests, healer, blacksmith, jeweler, storage, wayfinder.
