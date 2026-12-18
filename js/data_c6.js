// Embervale Online — Chapter 6 "The Glass and the Stars" (Lv47-56). Installed into the base tables by data.js (installC6),
// after installLv60 (Chapter 5). Same structure as data60.js. Original names and designs.

// ---------- Zones ----------
const ZONESC6 = {
  glasswind: {
    name: 'Glasswind Wastes', kind: 'field', size: 300, lvl: '47–52', chapter: 6,
    sky: 0xf4d8a8, fog: 0xf0d4a0, ground: [0xe4c88a, 0xf0dcaa, 0xa8c8c8], seed: 91,
    spawn: [-118, 0],
    portals: [
      { to: 'thornwild', x: -135, z: 40, label: 'Thornwild Jungle' }, { to: 'solspire', x: -135, z: -40, label: 'Solspire' },
      { to: 'starfall', x: 135, z: -50, label: 'Starfall Highlands', lvl: 52 },
      { to: 'observatory', x: 115, z: 120, label: 'The Sunken Observatory (Dungeon)', lvl: 50 },
    ],
    npcs: [{ id: 'qadira', x: -112, z: 12 }],
    spawns: [
      ['glassscorp', 47, 49, 11, -75, 30, 30], ['sandnomad', 47, 49, 10, -40, -70, 30], ['mirage', 48, 50, 9, 0, 45, 30],
      ['shardcaller', 49, 51, 7, 35, -95, 18], ['glassgolem', 49, 51, 9, 60, 60, 28], ['sunwyrm', 50, 52, 9, 90, -15, 26],
      ['sandnomad', 50, 52, 7, 20, 115, 18], ['shardcaller', 51, 52, 6, 95, 80, 14],
    ],
    elites: [['khetsa', 52, 90, -105, 300, 480], ['sirocco', 50, -20, -125, 300, 480], ['prismhulk', 49, -95, 95, 300, 480]],
    champion: ['ozmar', 53, 10, 5],
  },
  starfall: {
    name: 'Starfall Highlands', kind: 'field', size: 300, lvl: '52–57', chapter: 6, dark: true,
    sky: 0x6a74b8, fog: 0x8a90c8, ground: [0x5a7a5a, 0x6e8a6a, 0x7a7488], seed: 101,
    spawn: [-118, -40],
    portals: [{ to: 'glasswind', x: -135, z: -50, label: 'Glasswind Wastes' }],
    npcs: [{ id: 'orsolya', x: -110, z: -26 }],
    spawns: [
      ['starmoth', 52, 54, 11, -75, 10, 30], ['skyram', 52, 54, 10, -55, 90, 28], ['shardling', 53, 55, 10, -15, -65, 30],
      ['comethound', 53, 55, 9, 30, 40, 28], ['starsworn', 54, 56, 8, 70, -40, 22], ['meteorgolem', 54, 56, 8, 80, 85, 26],
      ['starsworn', 55, 57, 6, 115, 10, 16], ['comethound', 55, 57, 7, 10, 120, 20],
    ],
    elites: [['nyxa', 56, 75, -100, 300, 480], ['gravelhorn', 55, 120, 45, 300, 480], ['selvren', 54, -30, 115, 300, 480]],
    champion: ['celestine', 58, 0, 10],
  },
  observatory: {
    name: 'The Sunken Observatory', kind: 'dungeon', lvl: '50–54', chapter: 6, sky: 0x0a0c24, fog: 0x14183a, ground: [0x4a4a6a, 0x5a5a7a, 0x3a3a58], seed: 111,
    spawn: [0, 0], exitTo: 'glasswind', exitAt: [100, 104], minLevel: 50, maxLevel: 56, reqQuest: 'c6_5',
    rooms: [[0, 0, 9], [28, 22, 11], [20, 60, 12], [-14, 82, 11], [-46, 62, 11], [-48, 110, 17]],
    mobs: [['lenswraith', 50, 51, 1], ['orrery', 50, 51, 2], ['starwarden', 51, 52, 2], ['lenswraith', 52, 53, 3], ['starwarden', 53, 54, 4], ['orrery', 53, 54, 4]],
    perRoom: 5, boss: { key: 'veylith', lvl: 55, room: 5 }, setTier: 4,
  },
};

// ---------- Monsters ----------
const MONSTERSC6 = {
  // Glasswind Wastes
  glassscorp: { name: 'Glassback Scorpion', model: 'spider', color: 0xb8dce4, accent: 0xfff4d8, scale: 1.1, glow: 0xc8f4ff },
  sandnomad: { name: 'Duneveil Raider', model: 'biped', hood: true, color: 0xc89a5a, accent: 0x2a6a8a, scale: 1.1 },
  mirage: { name: 'Shimmer Wisp', model: 'flyer', color: 0xffe8b8, accent: 0x8af0ff, scale: 1.0, glow: 0xfff0b0 },
  shardcaller: { name: 'Shardcaller Adept', model: 'biped', kind: 'orc_shaman', color: 0x8a6a4a, accent: 0x9af4ff, scale: 1.05, ranged: true, glow: 0x9af4ff },
  glassgolem: { name: 'Fused Glass Golem', model: 'golem', color: 0x9ac8d0, accent: 0xe8fcff, scale: 1.3, glow: 0xb8f0ff },
  sunwyrm: { name: 'Sunscale Wyrm', model: 'drake', color: 0xd8a040, accent: 0xfff0a0, scale: 1.15 },
  khetsa: { name: 'Khetsa the Dune-Lord', model: 'biped', kind: 'bandit_captain', color: 0xa87a3a, accent: 0x5ae0ff, scale: 1.75, elite: true },
  sirocco: { name: 'The Sirocco Matriarch', model: 'flyer', wings: true, color: 0xe8c890, accent: 0xff9a3a, scale: 1.9, elite: true, glow: 0xffc87a },
  prismhulk: { name: 'The Prism Hulk', model: 'golem', color: 0xc8e8f0, accent: 0xff8af0, scale: 2.1, elite: true, glow: 0xffb8f8 },
  ozmar: { name: 'Ozmar the Glass-Tyrant', model: 'biped', kind: 'orc_brute', color: 0x6a8a98, accent: 0xd8faff, scale: 2.4, elite: true, champion: true, glow: 0xb8f4ff },
  // Starfall Highlands
  starmoth: { name: 'Starlit Moth', model: 'flyer', wings: true, color: 0x3a3a7a, accent: 0xd8e0ff, scale: 1.0, glow: 0xb8c8ff },
  skyram: { name: 'Highland Skyram', model: 'quad', tusks: true, color: 0xe8e0d0, accent: 0x6a5a8a, scale: 1.2 },
  shardling: { name: 'Fallen Shardling', model: 'blob', color: 0x6a5ab8, accent: 0xfff4ff, scale: 1.1, glow: 0xd8c8ff },
  comethound: { name: 'Comet Hound', model: 'quad', ears: true, color: 0x1a1a3a, accent: 0x7ac8ff, scale: 1.15, glow: 0x7ac8ff },
  starsworn: { name: 'Starsworn Acolyte', model: 'biped', hood: true, color: 0x2a2a6a, accent: 0xf4e08a, scale: 1.05, ranged: true, glow: 0xf4e08a },
  meteorgolem: { name: 'Meteorite Golem', model: 'golem', color: 0x3a2e2e, accent: 0xff8a3a, scale: 1.4, glow: 0xff9a4a },
  nyxa: { name: 'Nyxa, the Moon-Moth', model: 'flyer', wings: true, color: 0x2a2a5a, accent: 0xe8f0ff, scale: 2.0, elite: true, glow: 0xe8f0ff },
  gravelhorn: { name: 'Old Gravelhorn', model: 'quad', tusks: true, color: 0xb8b0a0, accent: 0x5a4a7a, scale: 2.0, elite: true },
  selvren: { name: 'Archon Selvren', model: 'biped', kind: 'orc_shaman', color: 0x1e2a5a, accent: 0xffe07a, scale: 1.8, elite: true, ranged: true, glow: 0xffe07a },
  celestine: { name: 'Celestine, the Falling Star', model: 'biped', hood: true, color: 0xe8ecff, accent: 0xffd86a, scale: 2.3, elite: true, champion: true, ranged: true, glow: 0xfff0b0 },
  // Sunken Observatory
  lenswraith: { name: 'Lens Wraith', model: 'biped', bones: true, color: 0x6a7aa8, accent: 0xc8e8ff, scale: 1.1, glow: 0xa8d8ff },
  orrery: { name: 'Orrery Construct', model: 'golem', color: 0xa8884a, accent: 0x8ab8ff, scale: 1.2, glow: 0x8ab8ff },
  starwarden: { name: 'Sunken Star-Warden', model: 'biped', helm: true, blade: true, color: 0x2a2e5a, accent: 0xf4e08a, scale: 1.25, glow: 0xf4e08a },
  veylith: { name: 'Astrarch Veylith', model: 'biped', boss: true, hood: true, color: 0x1a1e4a, accent: 0xfff0b0, scale: 2.3, glow: 0xb8c8ff, ranged: true },
};

// ---------- NPCs ----------
const NPCSC6 = {
  qadira: { name: 'Seeker Qadira', title: 'Glasswind Camp', look: { robe: 0xd8b87a, hair: 0x2a1a10, hood: true, trim: 0x5ae0ff }, services: ['quests', 'potions'], greet: 'Mind your step. The dunes here are glass, and glass remembers every footprint.' },
  orsolya: { name: 'Stargazer Orsolya', title: 'Starfall Camp', look: { robe: 0x3a3a7a, hair: 0xe8e0f0, hat: true, trim: 0xffd86a }, services: ['quests', 'potions'], greet: 'Every night another star comes down on the plateau. Every night they walk a little further.' },
};
const MERC_CAMPSC6 = {
  glasswind: ['merc_glasswind', 'Dunerunner Kesh', 0xc89a5a, 'Sand in your boots, glass in your lungs. My blades are used to both.'],
  starfall: ['merc_starfall', 'Skywatch-Captain Ardel', 0x3a4a8a, 'My people fight under starlight. Up here, that is all the light there is.'],
};

// ---------- Boss uniques ----------
const UNIQUE_WEAPONSC6 = { veylith: { fighter: 'Meridian Greatblade', cleric: 'Orrery-Heart Scepter', archer: 'Bow of the Ninth Constellation', mage: 'Astrarch\'s Sightstaff', shield: 'Eclipse-Lens Aegis' } };
const BOSS_UNIQUESC6 = { veylith: { slot: 'earring', name: "Veylith's Star-Lens", lvl: 55, stats: { end: 32, str: 28, dex: 28, spr: 26 }, buffs: { dmgPct: 14, dr: 7, hpPct: 12 } } };

// ---------- Quest items ----------
const QUEST_ITEMSC6 = {
  singingglass: { name: 'Singing Glass', icon: '🔮' }, starchart: { name: 'Shardcaller Star Chart', icon: '🗺️' }, sunsand: { name: 'Sun-Fused Sand', icon: '⏳' },
  miragedew: { name: 'Mirage Dew', icon: '💧' }, fusedore: { name: 'Fused Glass Ore', icon: '🪨' }, scorpstinger: { name: 'Glassback Stinger', icon: '🦂' },
  wyrmscale: { name: 'Sunscale', icon: '🟨' }, mothdust: { name: 'Starlit Moth Dust', icon: '✨' }, ramhorn: { name: 'Skyram Horn', icon: '🐏' },
  starsapphire: { name: 'Star Sapphire', icon: '💎' }, cometcore: { name: 'Comet Core', icon: '☄️' }, stardust: { name: 'Fallen Stardust', icon: '🌟' },
  lenscore: { name: 'Orrery Lens', icon: '🔭' }, nomadcharm: { name: 'Duneveil Charm', icon: '🧿' },
};

function questsC6(qx) {
  const R = (lv, w, gold, more) => ({ xp: qx(lv, w), gold, ...more });
  return {
    // ===== Main story — Chapter 6 "The Glass and the Stars" =====
    c6_1: { main: true, name: 'The Fifth Light', giver: 'hierarch', lvl: 47, pre: 'c5_10', obj: [{ t: 'talk', npc: 'qadira' }], text: 'With four shards home, the crystal has turned its light south-east, toward the Glasswind Wastes, where the sand melted into glass in a single night. Seeker Qadira keeps a camp at the edge of the dunes. Find her.', done: 'Auren sent you? Then the crystal is pointing here too. Good. I was starting to think I was the only one who heard the dunes singing.', reward: R(47, 0.3, 4500) },
    c6_2: { main: true, name: 'Glass That Sings', giver: 'qadira', lvl: 47, pre: 'c6_1', obj: [{ t: 'collect', i: 'singingglass', n: 6, from: ['glassscorp', 'glassgolem'], chance: 0.4 }], text: 'The scorpions and golems out here are grown from the glass itself, and some of that glass hums. Bring me six pieces that sing.', done: 'Listen. They all hum the same note. Something under the sand is calling them, and it sounds like the Sun-Crystal.', reward: R(47, 0.4, 4600, { item: { slot: 'gloves', rarity: 'green' } }) },
    c6_3: { main: true, name: 'The Shardcallers', giver: 'qadira', lvl: 48, pre: 'c6_2', obj: [{ t: 'kill', m: 'shardcaller', n: 12 }, { t: 'collect', i: 'starchart', n: 4, from: ['shardcaller'], chance: 0.4 }], text: 'The shardcallers dig in the south dunes by night and read the sky by day. They carry star charts. Take them.', done: 'These are not maps of the sky. They are maps of where things fall from it. And each one is signed: Veylith, Astrarch.', reward: R(48, 0.45, 4800, { item: { slot: 'helmet', rarity: 'green' } }) },
    c6_4: { main: true, name: 'The Buried Dome', giver: 'qadira', lvl: 49, pre: 'c6_3', obj: [{ t: 'goto', zone: 'glasswind', x: 110, z: 112, r: 14, label: 'the buried dome' }], text: 'The charts all point to the same place in the eastern dunes: a dome of glass the sand has never been able to cover. Go and look at it.', done: 'An observatory. Sunk into the desert a thousand years ago, and still turning its lens toward the stars. The door is sealed with a tyrant\'s mark.', reward: R(49, 0.4, 4900) },
    c6_5: { main: true, name: 'Ozmar the Glass-Tyrant', giver: 'qadira', lvl: 50, pre: 'c6_4', obj: [{ t: 'boss', m: 'ozmar' }], text: 'Ozmar was a warlord before the glass took him. Now he is the glass, and he carries the seal of the observatory in his chest. He walks the heart of the Wastes when the wind dies. Break him.', done: 'The seal. It is warm, like the shards. The observatory is open to you now.', reward: R(51, 0.7, 5600, { item: { slot: 'necklace', rarity: 'green' } }) },
    c6_6: { main: true, name: 'The Orrery Halls', giver: 'qadira', lvl: 51, pre: 'c6_5', obj: [{ t: 'kill', m: 'orrery', n: 10 }], text: 'The Sunken Observatory is guarded by brass orreries that still march in their old orbits. Clear a way to the lens chamber.', done: 'The orreries all point at one star now. Veylith is turning the whole observatory toward something.', reward: R(51, 0.45, 5200, { item: { slot: 'pants', rarity: 'green' } }) },
    c6_7: { main: true, name: 'The Astrarch', giver: 'qadira', lvl: 53, pre: 'c6_6', obj: [{ t: 'boss', m: 'veylith' }], text: 'Astrarch Veylith reads the stars to find the crystal\'s shards, and the stars answer her. Stop her in the lens chamber before she reads the last of them.', done: 'She was not hiding the fifth shard. She was hunting it. Her last chart shows it fell from the sky onto the Starfall Highlands, inside a star of its own.', reward: R(54, 0.8, 6500, { item: { slot: 'ring', rarity: 'green' } }) },
    c6_8: { main: true, name: 'Where the Star Fell', giver: 'qadira', lvl: 54, pre: 'c6_7', obj: [{ t: 'talk', npc: 'orsolya' }, { t: 'goto', zone: 'starfall', x: 0, z: 10, r: 16, label: 'the great crater' }], text: 'Stargazer Orsolya watches the highlands from her camp. Find her, then find the crater where Veylith\'s star came down.', done: 'The crater is empty. Whatever fell here got up and walked away, and it left footprints of light.', reward: R(54, 0.45, 5800) },
    c6_9: { main: true, name: 'Celestine, the Falling Star', giver: 'orsolya', lvl: 55, pre: 'c6_8', obj: [{ t: 'boss', m: 'celestine' }], text: 'The fallen star took a shape. The acolytes call her Celestine, and the fifth shard burns in her heart. She walks the plateau when the sky is clear. Gather your allies and bring the star down a second time.', done: 'She went out like a candle, and the shard was left lying in the grass, still warm.', reward: R(55, 0.8, 7000, { item: { slot: 'earring', rarity: 'green' } }) },
    c6_10: { main: true, name: 'Five of Seven', giver: 'orsolya', lvl: 55, pre: 'c6_9', obj: [{ t: 'talk', npc: 'hierarch' }], text: 'Take the fifth shard home to Hierarch Auren in Solspire.', done: 'Five of seven. The crystal is so bright now that Solspire has no night. Two remain, and they lie further than any map we own. (Chapter 7 coming soon!)', reward: R(56, 0.4, 6000) },
    // ===== Solspire =====
    c6s1: { name: 'Scorpions on the Trade Road', giver: 'warden_tal', lvl: 47, obj: [{ t: 'kill', m: 'glassscorp', n: 14 }], text: 'The glassback scorpions have moved onto the desert trade road. Fourteen of them, and the caravans can move again.', done: 'The caravans are rolling. Good work.', reward: R(47, 0.3, 4500) },
    c6s2: { name: 'Sand for the Crystal', giver: 'hierarch', lvl: 48, obj: [{ t: 'collect', i: 'sunsand', n: 8, from: ['glassgolem'], chance: 0.4 }], text: 'The glass golems are full of sun-fused sand. Packed around the crystal, it holds the light in. Bring me eight handfuls.', done: 'The crystal has stopped flickering. For now.', reward: R(48, 0.3, 4600, { item: { slot: 'earring', rarity: 'green' } }) },
    c6s3: { name: 'Dew of the Mirage', giver: 'vessa', lvl: 48, obj: [{ t: 'collect', i: 'miragedew', n: 8, from: ['mirage'], chance: 0.45 }], text: 'Shimmer wisps leave a cool dew where they pass. It cures sunburn and heatstroke both. Eight vials, please.', done: 'Cool as morning. The caravan drivers will bless you.', reward: R(48, 0.3, 4600, { pots: { hp4: 12, mp4: 12 } }) },
    c6s4: { name: 'Glass Ore', giver: 'brom', lvl: 49, obj: [{ t: 'collect', i: 'fusedore', n: 8, from: ['glassgolem', 'prismhulk'], chance: 0.4 }], text: 'Iron that lay in the desert when the glass came is fused right through with it. Hardest steel I have ever worked. Bring me eight lumps.', done: 'Look how it rings. You will want something made of this.', reward: R(49, 0.35, 4800, { item: { slot: 'weapon', rarity: 'green' } }) },
    c6s5: { name: 'Star Sapphires', giver: 'ilsa', lvl: 53, obj: [{ t: 'collect', i: 'starsapphire', n: 8, from: ['shardling'], chance: 0.4 }], text: 'The shardlings on the highlands are made of fallen stone, and some of that stone is sapphire. Eight, please.', done: 'They glow at night. I may never sell these.', reward: R(53, 0.35, 5400, { item: { slot: 'ring', rarity: 'green' } }) },
    c6s6: { name: 'A Waystone for the Stargazer', giver: 'sorrel', lvl: 52, obj: [{ t: 'talk', npc: 'orsolya' }], text: 'Stargazer Orsolya asked for a waystone a month ago, and nobody has been brave enough to carry it up to Starfall. Will you?', done: 'Finally. Now I can come down for supplies without walking past the comet hounds.', reward: R(52, 0.2, 4800) },
    c6s7: { name: 'Horns of the Highlands', giver: 'warden_tal', lvl: 53, obj: [{ t: 'collect', i: 'ramhorn', n: 8, from: ['skyram'], chance: 0.4 }], text: 'Skyram horn makes the best signal horns in the world. My Sunguard need eight.', done: 'You can hear them from the coast. Perfect.', reward: R(53, 0.35, 5400, { item: { slot: 'top', rarity: 'green' } }) },
    c6s8: { name: 'Stardust', giver: 'hierarch', lvl: 55, obj: [{ t: 'collect', i: 'stardust', n: 6, from: ['starsworn', 'meteorgolem'], chance: 0.3 }], text: 'The acolytes and the meteor golems carry dust from the fallen stars. The crystal hungers for it. Bring six pouches.', done: 'The crystal drinks starlight as easily as sunlight. Interesting.', reward: R(55, 0.4, 6200, { item: { slot: 'necklace', rarity: 'green' } }) },
    // ===== Glasswind Wastes =====
    gw1: { name: 'The Duneveil Raiders', giver: 'qadira', lvl: 47, obj: [{ t: 'kill', m: 'sandnomad', n: 15 }], text: 'The Duneveil raiders hit my camp every other night. Fifteen of them should make them think twice.', done: 'They will be back. But not tonight.', reward: R(47, 0.3, 4500) },
    gw2: { name: 'Stingers of Glass', giver: 'qadira', lvl: 48, obj: [{ t: 'collect', i: 'scorpstinger', n: 8, from: ['glassscorp'], chance: 0.45 }], text: 'A glassback stinger, ground fine, makes an antivenom for its own sting. Eight should last the camp a season.', done: 'Careful, they are still dripping.', reward: R(48, 0.3, 4600, { pots: { hp4: 10, mp4: 10 } }) },
    gw3: { name: 'Chasing Mirages', giver: 'qadira', lvl: 48, obj: [{ t: 'kill', m: 'mirage', n: 14 }], text: 'The shimmer wisps lure travelers off the path with false oases. Put them out.', done: 'No more water where there is no water. Thank you.', reward: R(48, 0.3, 4600, { item: { slot: 'boots', rarity: 'green' } }) },
    gw4: { name: 'Golems of the Glass Sea', giver: 'qadira', lvl: 49, obj: [{ t: 'kill', m: 'glassgolem', n: 14 }], text: 'The glass golems rise wherever lightning hits the dunes. Break fourteen before they block the eastern road.', done: 'The road is open. Watch the sky for more lightning.', reward: R(49, 0.3, 4800) },
    gw5: { name: 'Sunscale', giver: 'qadira', lvl: 50, obj: [{ t: 'collect', i: 'wyrmscale', n: 8, from: ['sunwyrm'], chance: 0.4 }], text: 'Sunscale wyrm scales reflect the desert heat. My tents need eight to stay cool.', done: 'The tents are almost cold now. Wonderful.', reward: R(50, 0.35, 5000, { item: { slot: 'helmet', rarity: 'green' } }) },
    gw6: { name: 'The Dune-Lord', giver: 'qadira', lvl: 52, obj: [{ t: 'boss', m: 'khetsa' }], text: 'Khetsa calls himself lord of the dunes and taxes every caravan with blood. He rules from the southeast. Depose him.', done: 'The raiders are already arguing over who leads now. Good.', reward: R(52, 0.45, 5400) },
    gw7: { name: 'The Sirocco Matriarch', giver: 'qadira', lvl: 50, obj: [{ t: 'boss', m: 'sirocco' }], text: 'A great bird rides the hot winds in the north and drops sandstorms on anything that moves. Ground her.', done: 'The air is still. I had forgotten what that sounds like.', reward: R(50, 0.45, 5000) },
    gw8: { name: 'The Prism Hulk', giver: 'qadira', lvl: 49, obj: [{ t: 'boss', m: 'prismhulk' }], text: 'In the southwest there is a golem so large it splits the sun into colors. Scouts go blind looking at it. Go anyway.', done: 'Shattered into rainbows. Beautiful and terrible.', reward: R(49, 0.45, 4900) },
    gw9: { name: 'Survey the Wastes', giver: 'qadira', lvl: 47, obj: [{ t: 'goto', zone: 'glasswind', x: -40, z: -70, r: 14, label: 'the raider dunes' }, { t: 'goto', zone: 'glasswind', x: 60, z: 60, r: 14, label: 'the golem flats' }], text: 'The wind moves the dunes every night. Walk the raider dunes and the golem flats and tell me what has changed.', done: 'Everything moved. Again. I will redraw the map.', reward: R(47, 0.3, 4500) },
    gw10: { name: 'Charms of the Duneveil', giver: 'qadira', lvl: 51, obj: [{ t: 'collect', i: 'nomadcharm', n: 6, from: ['sandnomad'], chance: 0.4 }], text: 'The raiders wear blue charms against the glass-sickness. I want to know if they work.', done: 'They do. A little. Enough to keep my camp alive.', reward: R(51, 0.35, 5200, { item: { slot: 'gloves', rarity: 'green' } }) },
    gw11: { name: 'Wyrms in the Sand', giver: 'qadira', lvl: 51, obj: [{ t: 'kill', m: 'sunwyrm', n: 14 }], text: 'The sunscale wyrms burrow under the camp and come up beneath the tents. Hunt them in the east dunes.', done: 'I may actually sleep tonight.', reward: R(51, 0.3, 5200) },
    gwb: { name: 'Glasswind Bounty', giver: 'qadira', lvl: 48, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Thirty kills in the Wastes. The glass grows new monsters as fast as we break them.', done: 'Come back tomorrow.', reward: R(50, 0.12, 2200) },
    // ===== Starfall Highlands =====
    sh1: { name: 'Moths of the Night', giver: 'orsolya', lvl: 52, obj: [{ t: 'kill', m: 'starmoth', n: 15 }], text: 'The starlit moths swarm my telescope every night. I cannot see a thing. Clear them.', done: 'The sky! I can see it again.', reward: R(52, 0.3, 4800) },
    sh2: { name: 'Moth Dust', giver: 'orsolya', lvl: 52, obj: [{ t: 'collect', i: 'mothdust', n: 8, from: ['starmoth'], chance: 0.45 }], text: 'The dust on a starlit moth\'s wings glows for days. I use it to mark my charts in the dark.', done: 'My charts will glow like the sky itself.', reward: R(52, 0.3, 4800, { pots: { hp4: 12, mp4: 12 } }) },
    sh3: { name: 'Rams on the Ridge', giver: 'orsolya', lvl: 53, obj: [{ t: 'kill', m: 'skyram', n: 14 }], text: 'The skyrams have gone mad since the stars started falling. They charge anything on the ridge.', done: 'The ridge is safe for climbing again.', reward: R(53, 0.3, 5000) },
    sh4: { name: 'Shardlings', giver: 'orsolya', lvl: 53, obj: [{ t: 'kill', m: 'shardling', n: 15 }], text: 'Little pieces of fallen star roll around the craters, and they grow when they eat. Stop them before they grow.', done: 'Just in time. One was the size of a cart.', reward: R(53, 0.3, 5000, { item: { slot: 'boots', rarity: 'green' } }) },
    sh5: { name: 'Hounds of the Comet', giver: 'orsolya', lvl: 54, obj: [{ t: 'kill', m: 'comethound', n: 14 }], text: 'The comet hounds hunt by starlight. They have taken two of my apprentices\' mules. Hunt them.', done: 'The mules thank you. So do I.', reward: R(54, 0.3, 5200) },
    sh6: { name: 'Comet Cores', giver: 'orsolya', lvl: 54, obj: [{ t: 'collect', i: 'cometcore', n: 6, from: ['comethound'], chance: 0.4 }], text: 'Every comet hound has a burning core instead of a heart. I want to study one. Or six.', done: 'Still burning. Do not touch them with bare hands.', reward: R(54, 0.35, 5400, { item: { slot: 'gloves', rarity: 'green' } }) },
    sh7: { name: 'The Starsworn', giver: 'orsolya', lvl: 55, obj: [{ t: 'kill', m: 'starsworn', n: 15 }], text: 'The Starsworn acolytes believe the falling stars are gods. They sacrifice travelers to them. End it.', done: 'Their chants have stopped. The plateau is quiet.', reward: R(55, 0.3, 5600, { item: { slot: 'pants', rarity: 'green' } }) },
    sh8: { name: 'Meteor Golems', giver: 'orsolya', lvl: 55, obj: [{ t: 'kill', m: 'meteorgolem', n: 12 }], text: 'Where the biggest stones landed, the ground stood up and started walking. Knock them down.', done: 'Back to rubble. For now.', reward: R(55, 0.3, 5600) },
    sh9: { name: 'Nyxa, the Moon-Moth', giver: 'orsolya', lvl: 56, obj: [{ t: 'boss', m: 'nyxa' }], text: 'The moths follow a queen as wide as a house, whose wings block out the moon. She nests in the north. Ground her.', done: 'The moths are scattering. Thank you.', reward: R(56, 0.45, 6000) },
    sh10: { name: 'Old Gravelhorn', giver: 'orsolya', lvl: 55, obj: [{ t: 'boss', m: 'gravelhorn' }], text: 'The oldest skyram on the plateau leads the herd. A falling star hit him, and he did not fall. Now he charges everything.', done: 'He fought to the end. The herd will calm down now.', reward: R(55, 0.45, 5800) },
    sh11: { name: 'Archon Selvren', giver: 'orsolya', lvl: 54, obj: [{ t: 'boss', m: 'selvren' }], text: 'Archon Selvren leads the Starsworn from the southern ridge. Without him the acolytes are just frightened people.', done: 'His acolytes threw down their robes and ran. Good.', reward: R(54, 0.45, 5600) },
    sh12: { name: 'Map the Highlands', giver: 'orsolya', lvl: 52, obj: [{ t: 'goto', zone: 'starfall', x: -15, z: -65, r: 14, label: 'the shardling craters' }, { t: 'goto', zone: 'starfall', x: 80, z: 85, r: 14, label: 'the meteor field' }], text: 'New craters every night. Walk the shardling craters and the meteor field so I can update my maps.', done: 'Seven new craters. Seven!', reward: R(52, 0.3, 4800) },
    shb: { name: 'Starfall Bounty', giver: 'orsolya', lvl: 53, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Thirty kills on the highlands. The sky keeps sending more.', done: 'Same time tomorrow.', reward: R(55, 0.12, 2500) },
    // ===== Sunken Observatory =====
    so1: { name: 'Wraiths in the Lens', giver: 'qadira', lvl: 51, pre: 'c6_5', obj: [{ t: 'kill', m: 'lenswraith', n: 12 }], text: 'The astronomers who built the observatory never left. Their wraiths still polish the lenses. Set them free.', done: 'May they finally see the sky they spent their lives looking at.', reward: R(52, 0.35, 5200, { item: { slot: 'top', rarity: 'green' } }) },
    so2: { name: 'Orrery Lenses', giver: 'qadira', lvl: 52, pre: 'c6_5', obj: [{ t: 'collect', i: 'lenscore', n: 5, from: ['orrery'], chance: 0.35 }], text: 'Each orrery construct carries a small lens in its chest. Bring me five; I want to see what Veylith was looking at.', done: 'Through all five at once you can see the shards. All seven. Two are very, very far away.', reward: R(53, 0.35, 5400) },
    so3: { name: 'The Star-Wardens', giver: 'qadira', lvl: 53, pre: 'c6_5', obj: [{ t: 'kill', m: 'starwarden', n: 10 }], text: 'Veylith\'s star-wardens guard the lens chamber. Break their ranks.', done: 'Their armor is full of sand. They have been standing guard for a very long time.', reward: R(53, 0.35, 5400, { item: { slot: 'helmet', rarity: 'green' } }) },
  };
}

// Sunken Observatory blue sets (tier 4, Lv52)
const SETSC6 = {
  fighter: { key: 'f5', name: 'Glassforged Bulwark', lvl: 52, two: { hpPct: 19, dr: 7 }, three: { dmgPct: 17, critDmg: 14 }, color: 0x8ad8e8 },
  cleric: { key: 'c5', name: 'Starwoven Vestments', lvl: 52, two: { hpPct: 17, mpPct: 14 }, three: { dmgPct: 16, hpRegen: 16 }, color: 0xf4e8b0 },
  archer: { key: 'a5', name: 'Duneglass Ranger', lvl: 52, two: { crit: 8, move: 11 }, three: { dmgPct: 17, critDmg: 40 }, color: 0xd8b060 },
  mage: { key: 'm5', name: 'Astral Orrery Regalia', lvl: 52, two: { mpPct: 20, dr: 6 }, three: { dmgPct: 19, crit: 7 }, color: 0x4a4aa8 },
};
const CHAPTERSC6 = [{ n: 6, name: 'The Glass and the Stars', cap: 56, finale: 'c6_10', zones: ['glasswind', 'starfall', 'observatory'] }];

export function installC6(D) {
  for (const [c, S] of Object.entries(SETSC6)) if (D.SETS[c] && !D.SETS[c][4]) D.SETS[c][4] = S;
  Object.assign(D.QUEST_ITEMS, QUEST_ITEMSC6); Object.assign(D.QUESTS, questsC6(D.qx)); D.CHAPTERS.push(...CHAPTERSC6);
  // champions: roaming world elites on a long timer (same rule as data60.js)
  for (const Z of Object.values(ZONESC6)) if (Z.champion) { const [k, lv, x, z] = Z.champion; (Z.elites ||= []).push([k, lv, x, z, 2700, 3600]); }
  Object.assign(D.ZONES, ZONESC6);
  Object.assign(D.MONSTERS, MONSTERSC6);
  Object.assign(D.NPCS, NPCSC6);
  for (const [z, [id, name, robe, greet]] of Object.entries(MERC_CAMPSC6)) {
    D.NPCS[id] = { name, title: 'Mercenary Captain', look: { robe, armor: true, hair: 0x3a2a1a, trim: 0xc8a040 }, services: ['mercs'], greet };
    const n = D.ZONES[z].npcs[0]; D.ZONES[z].mercs = [{ id, x: n.x + 5, z: n.z + 5 }];
  }
  Object.assign(D.UNIQUE_WEAPONS, UNIQUE_WEAPONSC6); Object.assign(D.BOSS_UNIQUES, BOSS_UNIQUESC6);
  // roads in: Thornwild (east edge) and Solspire (west gate) both lead to the Glasswind Wastes
  D.ZONES.thornwild.portals.push({ to: 'glasswind', x: 135, z: 55, label: 'Glasswind Wastes', lvl: 47 });
  D.ZONES.solspire.portals.push({ to: 'glasswind', x: -50, z: 0, label: 'Glasswind Wastes', lvl: 47 });
  // world map: temporary positions on the second map page next to Chapter 5
  Object.assign(D.ZONE_MAP_POS, { glasswind: [0.88, 0.70], starfall: [0.88, 0.52], observatory: [0.88, 0.86] });
}
