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

export function installLv60(D) {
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
