// Embervale Online — Level 60 expansion content (Chapters 5-7). Installed into the base tables by data.js (installLv60).
// Original names and designs. Monsters reuse the procedural model archetypes with their own shapes/palettes (monsters.js).
// Plan: "Embervale Online — Level 60 expansion plan" doc. This file currently holds Chapter 5 (Lv36-47).

// ---------- Solspire, the Lv36-60 capital (same stall layout as Thornwick; themed by world.js buildTown(theme='solspire')) ----------
const ZONES60 = {
  solspire: {
    name: 'Solspire', kind: 'town', size: 130, safe: true, lvl: '36+', theme: 'solspire',
    sky: 0xb8dcff, fog: 0xffe8c8, ground: [0xd8c89a, 0xe8dcb0, 0xb8a070], seed: 41,
    spawn: [0, 8],
    portals: [{ to: 'frostveil', x: 0, z: -50, label: 'Frostveil Pass' }, { to: 'stormbreak', x: 50, z: 0, label: 'Stormbreak Coast', lvl: 36 }],
    npcs: [
      { id: 'hierarch', x: 0, z: -12 }, { id: 'warden_tal', x: 10, z: -4 }, { id: 'vessa', x: -16, z: 6 },
      { id: 'brom', x: 18, z: 10 }, { id: 'ilsa', x: 18, z: 20 }, { id: 'quill', x: -16, z: -10 }, { id: 'sorrel', x: -6, z: 22 },
      { id: 'tamsin', x: -8, z: -24 }, { id: 'merc_solspire', x: -24, z: -14 }, { id: 'varric', x: 24, z: -16 },
    ],
  },
  // ---------- Chapter 5 · The Shattered Coast ----------
  stormbreak: {
    name: 'Stormbreak Coast', kind: 'field', size: 300, lvl: '36–41', chapter: 5,
    sky: 0x9cc0dc, fog: 0xb4cad8, ground: [0xcbb98a, 0xdccfa2, 0x7c8a88], seed: 61,
    spawn: [-118, 0],
    portals: [{ to: 'solspire', x: -135, z: 0, label: 'Solspire' }, { to: 'thornwild', x: 135, z: 60, label: 'Thornwild Jungle', lvl: 41 }],
    npcs: [{ id: 'corin', x: -112, z: 14 }],
    spawns: [
      ['reefcrab', 36, 38, 11, -80, 30, 30], ['tidekin', 37, 39, 11, -40, -70, 32], ['stormgull', 37, 40, 9, 0, 40, 34],
      ['tidekin_seer', 38, 40, 6, 30, -95, 18], ['drowned', 39, 41, 11, 60, 70, 30], ['reefcrab', 39, 41, 8, 100, -30, 26],
      ['wrecker', 40, 41, 8, 105, 105, 22], ['drowned', 40, 41, 6, -10, 115, 18],
    ],
    elites: [['brinescar', 41, 95, -100, 300, 480], ['galematron', 39, -20, -120, 300, 480], ['shellback', 38, -95, 85, 300, 480]],
    champion: ['thalassa', 42, 20, 5],
  },
  thornwild: {
    name: 'Thornwild Jungle', kind: 'field', size: 300, lvl: '41–47', chapter: 5, dark: true,
    sky: 0x86b890, fog: 0x8ec49c, ground: [0x3a6e34, 0x548e44, 0x5e4e34], seed: 71,
    spawn: [-118, 50],
    portals: [{ to: 'stormbreak', x: -135, z: 60, label: 'Stormbreak Coast' }, { to: 'bastion', x: 120, z: -115, label: 'The Drowned Bastion (Dungeon)', lvl: 42 }],
    npcs: [{ id: 'nalu', x: -110, z: 64 }],
    spawns: [
      ['vinestalker', 41, 43, 11, -75, 5, 30], ['sporecap', 41, 43, 8, -60, 95, 24], ['jadepanther', 42, 44, 10, -15, -60, 32],
      ['maskcultist', 43, 45, 8, 30, 40, 22], ['jadeserpent', 43, 46, 9, 70, -40, 28], ['thornape', 44, 46, 10, 80, 80, 28],
      ['maskcultist', 45, 47, 6, 110, 20, 16], ['jadepanther', 45, 47, 7, 10, 120, 20],
    ],
    elites: [['kaaruk', 46, 75, -95, 300, 480], ['ombe', 45, 120, 40, 300, 480], ['thornmother', 44, -30, 115, 300, 480]],
    champion: ['colossus', 48, 0, 10],
  },
  bastion: {
    name: 'The Drowned Bastion', kind: 'dungeon', lvl: '42–46', chapter: 5, sky: 0x061a24, fog: 0x0a2a36, ground: [0x3a5a5a, 0x4a6a6a, 0x2a4a4a], seed: 81,
    spawn: [0, 0], exitTo: 'thornwild', exitAt: [84, 84], minLevel: 42, maxLevel: 47, reqQuest: 'c5_6',
    rooms: [[0, 0, 9], [-26, 26, 11], [-20, 62, 12], [14, 84, 11], [46, 64, 11], [50, 112, 17]],
    mobs: [['drowned', 42, 43, 1], ['tidekin', 42, 43, 2], ['bastionknight', 43, 44, 2], ['tidekin_seer', 44, 45, 3], ['bastionknight', 45, 46, 4], ['drowned', 45, 46, 4]],
    perRoom: 5, boss: { key: 'corvane', lvl: 47, room: 5 }, setTier: 3,
  },
};

// ---------- Monsters (model archetypes from monsters.js; champion = roaming world elite) ----------
const MONSTERS60 = {
  // Stormbreak Coast
  reefcrab: { name: 'Reefclaw Crab', model: 'spider', color: 0xc8583a, accent: 0xf2c8a0, scale: 1.0 },
  tidekin: { name: 'Tidekin Raider', model: 'biped', hood: true, color: 0x2a7a78, accent: 0x9ff0e0, scale: 1.1 },
  tidekin_seer: { name: 'Tidekin Seer', model: 'biped', kind: 'orc_shaman', color: 0x1e6a74, accent: 0x7ae8ff, scale: 1.05, ranged: true, glow: 0x7ae8ff },
  stormgull: { name: 'Storm Gull', model: 'flyer', wings: true, color: 0xe8eef4, accent: 0x3a8aff, scale: 1.0 },
  drowned: { name: 'Drowned Sailor', model: 'biped', bones: true, color: 0x5a8a86, accent: 0x9fe0d0, scale: 1.1, glow: 0x6affe0 },
  wrecker: { name: 'Wrecker Brute', model: 'biped', kind: 'orc_brute', color: 0x4a5a6a, accent: 0xc8d8e0, scale: 1.4 },
  brinescar: { name: 'Captain Brinescar', model: 'biped', kind: 'bandit_captain', color: 0x23506e, accent: 0xffd86a, scale: 1.7, elite: true },
  galematron: { name: 'The Gale Matron', model: 'flyer', wings: true, color: 0xcfe0ff, accent: 0x2a6aff, scale: 1.9, elite: true, glow: 0x8ac8ff },
  shellback: { name: 'Old Shellback', model: 'turtle', color: 0x4a6a5a, accent: 0xd8c8a0, scale: 2.1, elite: true },
  thalassa: { name: 'Thalassa the Storm-Caller', model: 'biped', kind: 'orc_shaman', color: 0x14405a, accent: 0x8af0ff, scale: 2.3, elite: true, champion: true, ranged: true, glow: 0x8af0ff },
  // Thornwild Jungle
  vinestalker: { name: 'Vine Stalker', model: 'treant', color: 0x3a7a2a, accent: 0x8ad84a, scale: 1.1 },
  sporecap: { name: 'Bloom Sporecap', model: 'shroom', color: 0x8a4ac8, accent: 0xf0d8ff, scale: 1.1 },
  jadepanther: { name: 'Jade Panther', model: 'quad', ears: true, color: 0x1e2a1e, accent: 0x4aff8a, scale: 1.1, glow: 0x4aff8a },
  maskcultist: { name: 'Mask Cultist', model: 'biped', hood: true, color: 0x7a3a5a, accent: 0xffd84a, scale: 1.05, ranged: true },
  jadeserpent: { name: 'Jade Serpent', model: 'drake', color: 0x2aa86a, accent: 0xe8ff9a, scale: 1.1 },
  thornape: { name: 'Thornback Ape', model: 'yeti', color: 0x4a3a2a, accent: 0x8ad84a, scale: 1.5 },
  kaaruk: { name: "Kaa'ruk the Strangler", model: 'drake', color: 0x1a6a3a, accent: 0xffd84a, scale: 2.1, elite: true, glow: 0xb8ff6a },
  ombe: { name: 'Idol-Keeper Ombe', model: 'biped', hood: true, color: 0x5a2a4a, accent: 0xffc83a, scale: 1.8, elite: true, ranged: true, glow: 0xffc83a },
  thornmother: { name: 'Mother Thornback', model: 'yeti', color: 0x3a2a1a, accent: 0x9ae05a, scale: 2.0, elite: true },
  colossus: { name: 'The Verdant Colossus', model: 'golem', color: 0x3e6a2e, accent: 0x9aff6a, scale: 2.7, elite: true, champion: true, glow: 0x9aff6a },
  // Drowned Bastion
  bastionknight: { name: 'Drowned Knight', model: 'biped', helm: true, blade: true, color: 0x2a5a6a, accent: 0x6affe0, scale: 1.25, glow: 0x6affe0 },
  corvane: { name: 'Admiral Corvane, the Tidebound', model: 'biped', boss: true, blade: true, helm: true, color: 0x1a4a5a, accent: 0x6affe0, scale: 2.3, glow: 0x6affe0 },
};

// ---------- NPCs ----------
const NPCS60 = {
  hierarch: { name: 'Hierarch Auren', title: 'Voice of the Sun-Crystal', look: { robe: 0xf4ecd8, hair: 0xd8d8e0, trim: 0xffd86a, beard: true }, services: ['quests'], greet: 'The crystal has dimmed three times this month. Embervale\'s fire is spreading somewhere it should not.' },
  warden_tal: { name: 'Warden Tal', title: 'Captain of the Sunguard', look: { robe: 0xd8b84a, armor: true, hair: 0x2a1a10 }, services: ['quests'], greet: 'The coast road is ours by day. By night it belongs to the tide.' },
  vessa: { name: 'Sister Vessa', title: 'Healer', look: { robe: 0xffffff, hair: 0xc8a060, trim: 0xffd86a }, services: ['quests', 'heal', 'potions'], greet: 'Sunlight mends most things. I mend the rest.' },
  brom: { name: 'Master Brom Anvilsong', title: 'Master Blacksmith', look: { robe: 0x6a4a2a, apron: true, hair: 0xd8d8d8, beard: true }, services: ['gear', 'sell', 'enhance'], greet: 'Stormforged steel, cooled in seawater. Ask nicely and I\'ll put it on the anvil.' },
  ilsa: { name: 'Ilsa Dawnfire', title: 'Jeweler', look: { robe: 0xa84a2a, hair: 0x1a1a1a, trim: 0xffd86a }, services: ['jewels', 'sell'], greet: 'Every stone here has seen the sun rise over the mesa. Wear one.' },
  quill: { name: 'Quill Ledgerbright', title: 'Storage Keeper', look: { robe: 0x8a7a4a, hair: 0x9a7a4a, short: true }, services: ['storage'], greet: 'Cousin Pim sends his regards. Your vault followed you up the mountain.' },
  sorrel: { name: 'Sorrel the Waykeeper', title: 'Waykeeper', look: { robe: 0x3a7a8a, hair: 0xbbbbbb, hat: true }, services: ['quests', 'travel'], greet: 'Every camp with a waystone is a door. I keep the keys.' },
  tamsin: { name: 'Tamsin of the Archive', title: 'Chronicler', look: { role: 'chronicler', robe: 0x3a4a7a, hair: 0xe8e0d0, trim: 0xffd86a }, services: ['xplock'], greet: 'Solspire remembers every hero who climbed the mesa. Shall I hold your page?' },
  varric: { name: 'Commander Varric', title: 'Honor Quartermaster', look: { role: 'honor', robe: 0x2a4a6a, armor: true, hair: 0x5a4a3a, trim: 0x8fe8ff }, services: ['honor'], greet: 'The Warfront\'s veterans trade honor here. Stormguard steel for the worthy.' },
  merc_solspire: { name: 'Captain Ysolde Brightspear', title: 'Mercenary Captain', look: { robe: 0xd8b84a, armor: true, hair: 0xe8c890, trim: 0xffffff }, services: ['mercs'], greet: 'Sunguard veterans, for hire by the hour. They don\'t run from the tide.' },
  corin: { name: 'Wavewarden Corin', title: 'Stormbreak Camp', look: { robe: 0x2a6a7a, hair: 0x3a2a1a, hood: true }, services: ['quests', 'potions'], greet: 'The tidekin raid at dusk. Stay off the wet sand after dark.' },
  nalu: { name: 'Pathfinder Nalu', title: 'Thornwild Camp', look: { robe: 0x3a6a2a, hair: 0x1a1a1a, hat: true }, services: ['quests', 'potions'], greet: 'The jungle grew over the old temple in a single night. Nothing natural does that.' },
};
// camp mercenary captains for the new field zones (same rules as the Lv1-35 camps)
const MERC_CAMPS60 = {
  stormbreak: ['merc_stormbreak', 'Sellsword Maribel Saltgrin', 0x2a5a6a, 'Salt in the wounds, steel in the hand. Fifty gold a head.'],
  thornwild: ['merc_thornwild', 'Jungle-Captain Oba', 0x3a5a2a, 'The vines bite back. Hire people who bite harder.'],
};

// boss uniques (per class) + boss jewel for the new dungeon boss (stats scale from the item level like the Lv1-35 bosses)
const UNIQUE_WEAPONS60 = { corvane: { fighter: 'Tidebreaker Cutlass', cleric: 'Anchor of the Drowned', archer: 'Gale-Rigging Longbow', mage: 'Trident of the Deep Bell', shield: 'Bastion Hull-Plate' } };
const BOSS_UNIQUES60 = { corvane: { slot: 'necklace', name: "Corvane's Tide-Bell", lvl: 47, stats: { end: 28, str: 24, dex: 24, spr: 22 }, buffs: { dmgPct: 13, dr: 7, hpPct: 11 } } };


// ---------- Chapter 5 quests (Lv36-47). ids: c5_* main story, sc* Solspire, sb* Stormbreak, tw* Thornwild, db* Drowned Bastion ----------
const QUEST_ITEMS60 = {
  brinepearl: { name: 'Brine Pearl', icon: '🦪' }, stormglass: { name: 'Stormglass Shard', icon: '🔹' }, tideglyph: { name: 'Tide Glyph', icon: '🌀' },
  gullfeather: { name: 'Storm Gull Feather', icon: '🪶' }, drownedbell: { name: 'Drowned Bell', icon: '🔔' }, wreckiron: { name: 'Wreck Iron', icon: '⚓' },
  jadescale: { name: 'Jade Scale', icon: '🟩' }, sporebloom: { name: 'Bloom Spore', icon: '🌸' }, cultmask: { name: 'Cultist Mask', icon: '🎭' },
  apefang: { name: 'Thornback Fang', icon: '🦷' }, pantherpelt: { name: 'Jade Panther Pelt', icon: '🐆' }, vineheart: { name: 'Vineheart', icon: '💚' },
  bastionseal: { name: 'Bastion Seal', icon: '🔱' }, sunshard: { name: 'Sun-Crystal Splinter', icon: '☀️' },
};
function quests60(qx) {
  const R = (lv, w, gold, more) => ({ xp: qx(lv, w), gold, ...more });
  return {
    // ===== Main story — Chapter 5 "The Shattered Coast" =====
    c5_1: { main: true, name: 'Beyond the Pass', giver: 'maren', lvl: 35, pre: 'm9', obj: [{ t: 'talk', npc: 'hierarch' }], text: 'Four shards remain, and the trail leads north over Frostveil Pass to Solspire, the city on the sun-mesa. Hierarch Auren is expecting you.', done: 'So you are the one who carried three shards home. Sit. The crystal has been restless since the day you woke it.', reward: R(35, 0.3, 2400) },
    c5_2: { main: true, name: 'A Dimming Light', giver: 'hierarch', lvl: 36, pre: 'c5_1', obj: [{ t: 'collect', i: 'stormglass', n: 5, from: ['tidekin'], chance: 0.4 }], text: 'Each time the Sun-Crystal dims, the tidekin on Stormbreak Coast grow bolder. They carry stormglass, glass made from lightning. Bring me some.', done: 'Stormglass, warm to the touch. Someone is drawing the crystal\'s fire into the sea.', reward: R(36, 0.4, 2600, { item: { slot: 'gloves', rarity: 'green' } }) },
    c5_3: { main: true, name: 'Wavewarden\'s Watch', giver: 'hierarch', lvl: 37, pre: 'c5_2', obj: [{ t: 'talk', npc: 'corin' }, { t: 'goto', zone: 'stormbreak', x: 30, z: -95, r: 14, label: 'the seer circle' }], text: 'Wavewarden Corin keeps the coast camp. She has seen the tidekin seers chanting in a ring of stones. Find her, then find the ring.', done: 'The stones hum. The seers were calling something up from the deep.', reward: R(37, 0.4, 2700) },
    c5_4: { main: true, name: 'Glyphs of the Deep', giver: 'corin', lvl: 38, pre: 'c5_3', obj: [{ t: 'kill', m: 'tidekin_seer', n: 10 }, { t: 'collect', i: 'tideglyph', n: 4, from: ['tidekin_seer'], chance: 0.45 }], text: 'Break the seers\' circle and bring me their glyphs. I want to read what they were writing.', done: 'A name, over and over. Corvane. The admiral who drowned with his fortress a hundred years ago.', reward: R(38, 0.45, 2900, { item: { slot: 'helmet', rarity: 'green' } }) },
    c5_5: { main: true, name: 'The Storm-Caller', giver: 'corin', lvl: 40, pre: 'c5_4', obj: [{ t: 'boss', m: 'thalassa' }], text: 'Thalassa the Storm-Caller leads the seers. She walks the coast when the sky turns black. When she appears, gather every blade you can and bring her down.', done: 'The storm broke the moment she fell. And in her hand, a splinter of the Sun-Crystal.', reward: R(41, 0.7, 3600, { item: { slot: 'necklace', rarity: 'green' } }) },
    c5_6: { main: true, name: 'Roots of the Bastion', giver: 'corin', lvl: 41, pre: 'c5_5', obj: [{ t: 'talk', npc: 'nalu' }, { t: 'goto', zone: 'thornwild', x: 115, z: -105, r: 14, label: 'the sunken gate' }], text: 'The Drowned Bastion rose out of the sea and into the Thornwild overnight. Pathfinder Nalu knows the way to its gate.', done: 'The gate is open. Seawater pours from it into the jungle. Nothing about this is right.', reward: R(42, 0.45, 3200) },
    c5_7: { main: true, name: 'Masks in the Canopy', giver: 'nalu', lvl: 43, pre: 'c5_6', obj: [{ t: 'kill', m: 'maskcultist', n: 14 }, { t: 'collect', i: 'cultmask', n: 5, from: ['maskcultist'], chance: 0.4 }], text: 'The mask cultists are feeding the Bastion. They drag captives to its gate. Stop them, and bring me their masks.', done: 'The masks are carved with a ship. Corvane\'s ship. They worship him.', reward: R(43, 0.45, 3500, { item: { slot: 'pants', rarity: 'green' } }) },
    c5_8: { main: true, name: 'The Tidebound Admiral', giver: 'nalu', lvl: 44, pre: 'c5_7', obj: [{ t: 'boss', m: 'corvane' }], text: 'Admiral Corvane holds the fourth shard in the heart of the Drowned Bastion. Bring friends. Bring potions. Bring him down.', done: 'The tide went out of the Bastion the moment he fell. The fourth shard is yours.', reward: R(46, 0.8, 5000, { item: { slot: 'ring', rarity: 'green' } }) },
    c5_9: { main: true, name: 'The Colossus Wakes', giver: 'nalu', lvl: 45, pre: 'c5_8', obj: [{ t: 'boss', m: 'colossus' }], text: 'With Corvane gone, the jungle itself rose up. The Verdant Colossus walks the Thornwild. Stop it before it reaches the coast.', done: 'It crumbled into seeds. Thousands of them. The jungle will remember this.', reward: R(46, 0.7, 4500) },
    c5_10: { main: true, name: 'Four of Seven', giver: 'nalu', lvl: 46, pre: 'c5_9', obj: [{ t: 'talk', npc: 'hierarch' }], text: 'Take the fourth shard to Hierarch Auren in Solspire.', done: 'Four of seven. The crystal burns brighter already. Rest, hero. The Glasswind Wastes call next. (Chapter 6 coming soon!)', reward: R(47, 0.4, 4000) },
    // ===== Solspire =====
    sc1: { name: 'Sunguard Muster', giver: 'warden_tal', lvl: 36, obj: [{ t: 'kill', m: 'reefcrab', n: 14 }], text: 'Reefclaw crabs keep cutting our supply nets. Fourteen of them should teach the rest.', done: 'Crab dinner for the whole garrison. Well done.', reward: R(36, 0.3, 2200) },
    sc2: { name: 'Pearls for the Crystal', giver: 'hierarch', lvl: 37, obj: [{ t: 'collect', i: 'brinepearl', n: 8, from: ['reefcrab'], chance: 0.4 }], text: 'Brine pearls focus light. Eight of them will steady the crystal for a while.', done: 'Look how it glows. Thank you.', reward: R(37, 0.3, 2400, { item: { slot: 'earring', rarity: 'green' } }) },
    sc3: { name: 'Salt in the Wounds', giver: 'vessa', lvl: 38, obj: [{ t: 'collect', i: 'gullfeather', n: 8, from: ['stormgull'], chance: 0.45 }], text: 'Storm gull feathers make the finest quills for healing scrolls. Eight, please. Mind the lightning.', done: 'Still crackling. Perfect.', reward: R(38, 0.3, 2500, { pots: { hp4: 10, mp4: 10 } }) },
    sc4: { name: 'Iron from the Wrecks', giver: 'brom', lvl: 40, obj: [{ t: 'collect', i: 'wreckiron', n: 8, from: ['wrecker'], chance: 0.4 }], text: 'The wrecker brutes strip iron off sunken ships. Old ship iron is the best steel I know. Get me eight bars.', done: 'Hundred-year-old iron. You can hear the sea in it.', reward: R(40, 0.35, 2800, { item: { slot: 'weapon', rarity: 'green' } }) },
    sc5: { name: 'Jade for the Jeweler', giver: 'ilsa', lvl: 43, obj: [{ t: 'collect', i: 'jadescale', n: 8, from: ['jadeserpent'], chance: 0.4 }], text: 'Jade serpent scales polish into the finest settings. Eight scales and I\'ll make you something.', done: 'Oh, these are beautiful. Here, as promised.', reward: R(43, 0.35, 3300, { item: { slot: 'ring', rarity: 'green' } }) },
    sc6: { name: 'The Waykeeper\'s Errand', giver: 'sorrel', lvl: 41, obj: [{ t: 'talk', npc: 'nalu' }], text: 'Pathfinder Nalu has been out of contact for a week. Take her this waystone and make sure she is alive.', done: 'Sorrel sent you? Good. I lost my last waystone to a panther.', reward: R(41, 0.2, 2600) },
    sc7: { name: 'Panther Pelts', giver: 'warden_tal', lvl: 44, obj: [{ t: 'collect', i: 'pantherpelt', n: 8, from: ['jadepanther'], chance: 0.4 }], text: 'My Sunguard need warm cloaks for night watch. Jade panther pelts are light and tough.', done: 'They glow faintly in the dark. The men will love that. Or hate it.', reward: R(44, 0.35, 3500, { item: { slot: 'top', rarity: 'green' } }) },
    sc8: { name: 'Splinters of Light', giver: 'hierarch', lvl: 46, obj: [{ t: 'collect', i: 'sunshard', n: 6, from: ['maskcultist', 'thornape'], chance: 0.3 }], text: 'The cultists and their apes have been chipping splinters off something bright. I fear it is ours. Bring them home.', done: 'Six splinters. The crystal drinks them up.', reward: R(46, 0.4, 4000, { item: { slot: 'necklace', rarity: 'green' } }) },
    sc9: { name: 'The Stormstrider', giver: 'sorrel', lvl: 40, obj: [{ t: 'collect', i: 'gullfeather', n: 10, from: ['stormgull'], chance: 0.5 }, { t: 'boss', m: 'galematron' }], text: 'Stormstriders are wolves born in lightning. One has been circling the Gale Matron\'s nest, waiting for someone brave enough. Bring feathers to calm it, and drive off the Matron.', done: 'It chose you. Press R to ride your Stormstrider. It runs faster than any mount you have known.', reward: R(40, 0.4, 3000) },
    // ===== Stormbreak Coast =====
    sb1: { name: 'Tide Raiders', giver: 'corin', lvl: 37, obj: [{ t: 'kill', m: 'tidekin', n: 15 }], text: 'The tidekin raid the camp every dusk. Thin them out.', done: 'Quiet tonight, for once.', reward: R(37, 0.3, 2400) },
    sb2: { name: 'Gulls of the Storm', giver: 'corin', lvl: 38, obj: [{ t: 'kill', m: 'stormgull', n: 14 }], text: 'Storm gulls dive at anyone on the cliffs. One knocked my scout into the sea.', done: 'The cliffs are walkable again.', reward: R(38, 0.3, 2500, { item: { slot: 'boots', rarity: 'green' } }) },
    sb3: { name: 'Bells Beneath the Waves', giver: 'corin', lvl: 39, obj: [{ t: 'collect', i: 'drownedbell', n: 6, from: ['drowned'], chance: 0.4 }], text: 'The drowned sailors ring ship bells when they walk. Every bell wakes more of them. Take the bells.', done: 'Silence on the beach. Thank you.', reward: R(39, 0.35, 2700) },
    sb4: { name: 'Lay Them to Rest', giver: 'corin', lvl: 40, obj: [{ t: 'kill', m: 'drowned', n: 16 }], text: 'Those sailors were someone\'s family once. Give them rest.', done: 'May the tide take them gently this time.', reward: R(40, 0.3, 2800) },
    sb5: { name: 'Wreckers\' Cove', giver: 'corin', lvl: 41, obj: [{ t: 'kill', m: 'wrecker', n: 12 }, { t: 'goto', zone: 'stormbreak', x: 105, z: 105, r: 14, label: 'Wreckers\' Cove' }], text: 'The wrecker brutes light false beacons to sink ships. Find their cove and put the fires out.', done: 'No more false lights. The ships will come home.', reward: R(41, 0.35, 3000, { item: { slot: 'pants', rarity: 'green' } }) },
    sb6: { name: 'Captain Brinescar', giver: 'corin', lvl: 41, obj: [{ t: 'boss', m: 'brinescar' }], text: 'Brinescar leads the wreckers from the east cliffs. Take him down and his crew will scatter.', done: 'His hat makes a fine trophy.', reward: R(41, 0.45, 3200) },
    sb7: { name: 'The Gale Matron', giver: 'corin', lvl: 39, obj: [{ t: 'boss', m: 'galematron' }], text: 'The gulls answer to a mother bird the size of a boat. She nests in the north.', done: 'The sky is ours again.', reward: R(39, 0.45, 2900) },
    sb8: { name: 'Old Shellback', giver: 'corin', lvl: 38, obj: [{ t: 'boss', m: 'shellback' }], text: 'An ancient turtle sleeps on the south shore. Something woke it, and it is not happy.', done: 'Rest, old one.', reward: R(38, 0.45, 2700) },
    sb9: { name: 'Survey the Coast', giver: 'corin', lvl: 36, obj: [{ t: 'goto', zone: 'stormbreak', x: -40, z: -70, r: 14, label: 'the tidekin shallows' }, { t: 'goto', zone: 'stormbreak', x: 60, z: 70, r: 14, label: 'the shipwreck beach' }], text: 'Walk the coast for me. The shallows and the shipwreck beach. Tell me what you see.', done: 'Worse than I thought. Thank you for looking.', reward: R(36, 0.3, 2200) },
    sbb: { name: 'Stormbreak Bounty', giver: 'corin', lvl: 37, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Thirty kills along the coast. The tide always brings more.', done: 'Come back tomorrow.', reward: R(39, 0.12, 1600) },
    // ===== Thornwild Jungle =====
    tw1: { name: 'Stalkers in the Green', giver: 'nalu', lvl: 41, obj: [{ t: 'kill', m: 'vinestalker', n: 15 }], text: 'Vine stalkers ambush anyone who leaves the path. Clear the path.', done: 'The path is a path again.', reward: R(41, 0.3, 2900) },
    tw2: { name: 'Spores on the Wind', giver: 'nalu', lvl: 42, obj: [{ t: 'collect', i: 'sporebloom', n: 8, from: ['sporecap'], chance: 0.45 }], text: 'Bloom sporecaps put my scouts to sleep for days. I need their spores for an antidote.', done: 'With these, nobody sleeps on watch. Well. Nobody sleeps by accident.', reward: R(42, 0.3, 3000, { pots: { hp4: 10, mp4: 10 } }) },
    tw3: { name: 'The Green Hunters', giver: 'nalu', lvl: 43, obj: [{ t: 'kill', m: 'jadepanther', n: 15 }], text: 'The jade panthers hunt in pairs now. They are learning.', done: 'Let them learn fear.', reward: R(43, 0.3, 3200, { item: { slot: 'gloves', rarity: 'green' } }) },
    tw4: { name: 'Serpent Coils', giver: 'nalu', lvl: 44, obj: [{ t: 'kill', m: 'jadeserpent', n: 14 }], text: 'The jade serpents coil around the old temple pillars. I need those pillars clear.', done: 'The temple carvings show a crystal. A sun crystal.', reward: R(44, 0.3, 3400) },
    tw5: { name: 'Fangs of the Thornback', giver: 'nalu', lvl: 45, obj: [{ t: 'collect', i: 'apefang', n: 8, from: ['thornape'], chance: 0.4 }], text: 'The thornback apes smash our camp at night. Bring me their fangs and the rest will stay away.', done: 'Hung over the fire. They will smell it.', reward: R(45, 0.35, 3600, { item: { slot: 'helmet', rarity: 'green' } }) },
    tw6: { name: 'The Strangler', giver: 'nalu', lvl: 46, obj: [{ t: 'boss', m: 'kaaruk' }], text: 'Kaa\'ruk is the oldest serpent in the Thornwild. It has swallowed three of my scouts. End it.', done: 'Three scouts. I\'ll carve their names here.', reward: R(46, 0.45, 3900) },
    tw7: { name: 'The Idol-Keeper', giver: 'nalu', lvl: 45, obj: [{ t: 'boss', m: 'ombe' }], text: 'Ombe keeps the cult\'s idol in the eastern clearing. Break the idol, break the keeper.', done: 'The cultists are leaderless now.', reward: R(45, 0.45, 3700) },
    tw8: { name: 'Mother Thornback', giver: 'nalu', lvl: 44, obj: [{ t: 'boss', m: 'thornmother' }], text: 'The thornback apes follow a great mother ape in the south. She is the reason they are so bold.', done: 'The apes are quiet. Too quiet, but quiet.', reward: R(44, 0.45, 3500) },
    tw9: { name: 'Hearts of the Vine', giver: 'nalu', lvl: 42, obj: [{ t: 'collect', i: 'vineheart', n: 6, from: ['vinestalker'], chance: 0.4 }], text: 'Vine stalker hearts keep growing after they fall. I want to know why.', done: 'They grow toward Solspire. Toward the light.', reward: R(42, 0.35, 3100) },
    tw10: { name: 'Map the Thornwild', giver: 'nalu', lvl: 41, obj: [{ t: 'goto', zone: 'thornwild', x: -15, z: -60, r: 14, label: 'the panther ridge' }, { t: 'goto', zone: 'thornwild', x: 80, z: 80, r: 14, label: 'the ape hollows' }], text: 'My maps are a week old and already wrong. Walk the panther ridge and the ape hollows.', done: 'Everything has moved. Again.', reward: R(41, 0.3, 2900) },
    twb: { name: 'Thornwild Bounty', giver: 'nalu', lvl: 42, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Thirty kills in the Thornwild. The jungle grows back faster than we can cut it.', done: 'Same time tomorrow.', reward: R(44, 0.12, 1900) },
    // ===== Drowned Bastion =====
    db1: { name: 'Knights of the Deep', giver: 'nalu', lvl: 43, pre: 'c5_6', obj: [{ t: 'kill', m: 'bastionknight', n: 12 }], text: 'Corvane\'s knights hold the Bastion halls. Cut a path through them.', done: 'Their armor rusts as soon as they fall.', reward: R(44, 0.35, 3400, { item: { slot: 'top', rarity: 'green' } }) },
    db2: { name: 'Seals of the Admiral', giver: 'nalu', lvl: 44, pre: 'c5_6', obj: [{ t: 'collect', i: 'bastionseal', n: 5, from: ['bastionknight'], chance: 0.35 }], text: 'Every knight carries the admiral\'s seal. Bring me five, and I\'ll find out who sealed this place.', done: 'Signed by Corvane himself. A hundred years old, and the wax is still wet.', reward: R(45, 0.35, 3600) },
  };
}

// Drowned Bastion blue sets (tier 3, Lv44): drop from Corvane / Bastion trash like the Lv12-32 dungeon sets
const SETS60 = {
  fighter: { key: 'f4', name: 'Tidebound Dreadplate', lvl: 44, two: { hpPct: 17, dr: 6 }, three: { dmgPct: 15, critDmg: 12 }, color: 0x2a7a8a },
  cleric: { key: 'c4', name: 'Vestments of the Deep Bell', lvl: 44, two: { hpPct: 15, mpPct: 12 }, three: { dmgPct: 14, hpRegen: 14 }, color: 0x4ab8c8 },
  archer: { key: 'a4', name: 'Saltwind Corsair', lvl: 44, two: { crit: 7, move: 10 }, three: { dmgPct: 15, critDmg: 36 }, color: 0x3a9a9a },
  mage: { key: 'm4', name: 'Abyssal Tidecaller', lvl: 44, two: { mpPct: 18, dr: 5 }, three: { dmgPct: 17, crit: 6 }, color: 0x2a5aa8 },
};
const CHAPTERS60 = [{ n: 5, name: 'The Shattered Coast', cap: 47, finale: 'c5_10', zones: ['solspire', 'stormbreak', 'thornwild', 'bastion'] }];

// ---------- Lv38-54 class skills (tiers 7-8), pushed into SKILL_TREES by data.js before SKILLS is built ----------
export const SKILLS60 = {
  fighter: [
    { id: 'f_tempest', name: 'Tempest Edge', icon: '🌪️', branch: 'wm', tier: 7, reqLvl: 38, req: ['f_titan'], kind: 'aoeSelf', radius: 6, ticks: 2, cd: 16, spin: true, r: { mult: [1.5, 0.16], mp: [46, 5] }, desc: 'A storm of steel: 2 hits of {mult%} to everything within {radius}m.' },
    { id: 'f_banner', name: 'Banner of the Vanguard', icon: '🚩', branch: 'wl', tier: 7, reqLvl: 42, req: ['f_whirl'], kind: 'buff', cd: 50, r: { 'buff.dmg': [0.12, 0.03], 'buff.dr': [0.08, 0.02], dur: [12, 1], mp: [40, 5] }, desc: 'Plant your banner: +{buff.dmg%} damage and {buff.dr%} less damage taken for {dur}s.' },
    { id: 'f_aegis', name: 'Stoneheart', icon: '🗿', branch: 'gd', tier: 8, reqLvl: 48, req: ['f_bulwark'], kind: 'passive', r: { 'pas.hpPct': [4, 2], 'pas.dr': [2, 1] }, desc: 'Passive: +{pas.hpPct}% max HP and {pas.dr}% damage reduction.' },
    { id: 'f_skyfall', name: 'Skyfall Strike', icon: '☄️', branch: 'wm', tier: 8, reqLvl: 54, req: ['f_tempest'], kind: 'single', range: 3.6, cd: 22, r: { mult: [5.2, 0.6], stun: [1.4, 0.15], mp: [56, 6] }, desc: 'Leap and bring the sky down: {mult%} and stun {stun}s.' },
  ],
  cleric: [
    { id: 'c_dawn', name: 'Dawnbreak', icon: '🌄', branch: 'holy', tier: 7, reqLvl: 38, req: ['c_wrath'], kind: 'aoeTarget', range: 12, radius: 6.5, delay: 1.0, cd: 16, r: { mult: [3.0, 0.35], mp: [46, 5] }, desc: 'The sun rises on your foes: {mult%} within {radius}m after 1s.' },
    { id: 'c_sanctum', name: 'Radiant Sanctum', icon: '⛪', branch: 'mercy', tier: 7, reqLvl: 42, req: ['c_light'], kind: 'shield', dur: 12, cd: 40, r: { pct: [0.25, 0.04], heal: [0.1, 0.02], mp: [44, 5] }, desc: 'Absorb damage equal to {pct%} of max HP for {dur}s and heal {heal%}.' },
    { id: 'c_zealot', name: 'Unyielding Faith', icon: '📿', branch: 'mercy', tier: 8, reqLvl: 48, req: ['c_sanctum'], kind: 'passive', r: { 'pas.hpPct': [3, 2], 'pas.healPct': [5, 3] }, desc: 'Passive: +{pas.hpPct}% max HP and +{pas.healPct}% healing.' },
    { id: 'c_sunfall', name: 'Sunfall', icon: '🌞', branch: 'judge', tier: 8, reqLvl: 54, req: ['c_doom'], kind: 'aoeTarget', range: 12, radius: 6, ticks: 5, cd: 26, r: { mult: [1.1, 0.13], mp: [58, 6] }, desc: 'Call down the sun: 5 strikes of {mult%} within {radius}m.' },
  ],
  archer: [
    { id: 'a_gale', name: 'Galeshot', icon: '💨', branch: 'mark', tier: 7, reqLvl: 38, req: ['a_kill'], kind: 'single', range: 22, cd: 14, bolt: 0x9ae8ff, r: { mult: [3.6, 0.4], mp: [42, 5] }, desc: 'An arrow riding the wind for {mult%}.' },
    { id: 'a_tempest', name: 'Thousand Arrows', icon: '🎯', branch: 'volley', tier: 7, reqLvl: 42, req: ['a_storm'], kind: 'aoeTarget', range: 18, radius: 6, ticks: 6, cd: 22, r: { mult: [0.75, 0.08], mp: [50, 6] }, desc: 'Arrows blot out the sky: 6 hits of {mult%} within {radius}m.' },
    { id: 'a_hunter', name: 'Apex Hunter', icon: '🐺', branch: 'trap', tier: 8, reqLvl: 48, req: ['a_net'], kind: 'passive', r: { 'pas.crit': [1, 1], 'pas.dmgPct': [3, 2] }, desc: 'Passive: +{pas.crit}% critical chance and +{pas.dmgPct}% damage.' },
    { id: 'a_starfall', name: 'Starpiercer', icon: '🌠', branch: 'mark', tier: 8, reqLvl: 54, req: ['a_gale'], kind: 'single', range: 24, cd: 22, execute: 0.9, bolt: 0xfff0a0, r: { mult: [5.0, 0.55], mp: [56, 6] }, desc: 'A shot that falls like a star: {mult%}; +90% damage to foes below 30% HP.' },
  ],
  mage: [
    { id: 'm_comet', name: 'Comet Storm', icon: '🌠', branch: 'fire', tier: 7, reqLvl: 38, req: ['m_inferno'], kind: 'aoeTarget', range: 15, radius: 6, ticks: 4, cd: 18, r: { mult: [1.0, 0.12], mp: [50, 6] }, desc: 'Comets rain down 4 times for {mult%} within {radius}m.' },
    { id: 'm_glacier', name: 'Glacial Tomb', icon: '🧊', branch: 'frost', tier: 7, reqLvl: 42, req: ['m_freeze'], kind: 'single', range: 14, cd: 20, r: { mult: [3.2, 0.35], stun: [2.0, 0.2], mp: [48, 5] }, desc: 'Encase a foe in ice: {mult%} and frozen for {stun}s.' },
    { id: 'm_ley', name: 'Leyline Mastery', icon: '✴️', branch: 'arcane', tier: 8, reqLvl: 48, req: ['m_singular'], kind: 'passive', r: { 'pas.dmgPct': [3, 2], 'pas.mpPct': [4, 3] }, desc: 'Passive: +{pas.dmgPct}% damage and +{pas.mpPct}% max MP.' },
    { id: 'm_starfire', name: 'Starfire Nova', icon: '💥', branch: 'arcane', tier: 8, reqLvl: 54, req: ['m_ley'], kind: 'aoeSelf', radius: 7, ticks: 3, cd: 24, r: { mult: [1.6, 0.18], mp: [60, 6] }, desc: 'Erupt with starfire: 3 hits of {mult%} within {radius}m.' },
  ],
};

export function installLv60(D) {
  for (const [c, S] of Object.entries(SETS60)) if (D.SETS[c] && !D.SETS[c][3]) D.SETS[c][3] = S;
  Object.assign(D.QUEST_ITEMS, QUEST_ITEMS60); Object.assign(D.QUESTS, quests60(D.qx)); D.CHAPTERS.push(...CHAPTERS60);
  // champions: roaming world elites on a long timer (45-60 min), announced on spawn (game.js spawnElite reads def.champion)
  for (const Z of Object.values(ZONES60)) if (Z.champion) { const [k, lv, x, z] = Z.champion; (Z.elites ||= []).push([k, lv, x, z, 2700, 3600]); }
  Object.assign(D.ZONES, ZONES60);
  Object.assign(D.MONSTERS, MONSTERS60);
  Object.assign(D.NPCS, NPCS60);
  for (const [z, [id, name, robe, greet]] of Object.entries(MERC_CAMPS60)) {
    D.NPCS[id] = { name, title: 'Mercenary Captain', look: { robe, armor: true, hair: 0x3a2a1a, trim: 0xc8a040 }, services: ['mercs'], greet };
    const n = D.ZONES[z].npcs[0]; D.ZONES[z].mercs = [{ id, x: n.x + 5, z: n.z + 5 }];
  }
  Object.assign(D.UNIQUE_WEAPONS, UNIQUE_WEAPONS60); Object.assign(D.BOSS_UNIQUES, BOSS_UNIQUES60);
  // Frostveil Pass: the Lv36 road from Frostveil to Solspire
  D.ZONES.frostveil.portals.push({ to: 'solspire', x: 100, z: -95, label: 'Frostveil Pass → Solspire', lvl: 36 });
  // world map: Chapter 5 sits on the second map page (TODO map page 2 "The Sunward Reaches"); temporary positions east of Frostveil
  Object.assign(D.ZONE_MAP_POS, { solspire: [0.97, 0.45], stormbreak: [0.97, 0.62], thornwild: [0.97, 0.78], bastion: [0.97, 0.92] });
}
