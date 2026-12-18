// Embervale Online — Level 60 expansion, Chapter 7 "The Throne of Ash" (Lv56-60). Installed into the base tables by data.js (installC7).
// Original names and designs. Monsters reuse the procedural model archetypes (monsters.js) with their own shapes/palettes.
// Reached from Solspire (Lv56 portal) and, once Chapter 6 is merged, from Starfall Highlands. Story continues from c6_10.

// ---------- Zones ----------
const ZONESC7 = {
  voidscar: {
    name: 'Voidscar Rift', kind: 'field', size: 300, lvl: '56–60', chapter: 7, dark: true,
    sky: 0x2a1a3e, fog: 0x3a2448, ground: [0x3a3240, 0x4a4050, 0x2a2228], seed: 97,
    spawn: [-118, 0],
    portals: [{ to: 'solspire', x: -135, z: 0, label: 'Solspire' }, { to: 'ashthrone', x: 120, z: -115, label: 'The Throne of Ash (Dungeon)', lvl: 58 }],
    npcs: [{ id: 'kesh', x: -112, z: 14 }],
    spawns: [
      ['voidwisp', 56, 57, 11, -80, 30, 30], ['ashhound', 56, 58, 11, -40, -70, 32], ['voidcrawler', 57, 58, 10, 0, 40, 32],
      ['ashcantor', 57, 59, 7, 30, -95, 18], ['unmadethrall', 58, 59, 11, 60, 70, 30], ['riftgolem', 58, 60, 8, 100, -30, 26],
      ['smolderdrake', 59, 60, 9, 105, 100, 24], ['riftravager', 59, 60, 7, -10, 115, 20], ['voidwisp', 58, 60, 8, -100, -40, 20],
    ],
    elites: [['grathmaw', 58, -95, 85, 300, 480], ['seraphine', 59, -20, -125, 300, 480], ['shardheart', 60, 75, -95, 300, 480]],
    champion: ['nyxar', 61, 20, 5],
  },
  ashthrone: {
    name: 'The Throne of Ash', kind: 'dungeon', lvl: '58–60', chapter: 7, lava: true,
    sky: 0x1a0608, fog: 0x2a0c10, ground: [0x3a2a2a, 0x4a3030, 0x241818], seed: 107,
    spawn: [0, 0], exitTo: 'voidscar', exitAt: [110, -104], minLevel: 58, maxLevel: 60, reqQuest: 'c7_7',
    rooms: [[0, 0, 9], [-26, 26, 11], [-20, 62, 12], [14, 84, 11], [46, 64, 11], [72, 94, 11], [66, 132, 17]],
    mobs: [['ashguard', 58, 59, 1], ['livingcinder', 58, 59, 2], ['cinderpriest', 59, 60, 2], ['ashguard', 59, 60, 3],
      ['livingcinder', 59, 60, 4], ['cinderpriest', 60, 60, 5], ['ashguard', 60, 60, 5]],
    perRoom: 5, boss: { key: 'malzor', lvl: 62, room: 6 }, setTier: 5,
  },
};

// ---------- Monsters ----------
const MONSTERSC7 = {
  // Voidscar Rift
  voidwisp: { name: 'Rift Wisp', model: 'flyer', kind: 'pixie_sprite', color: 0x6a3aa8, accent: 0xd8a8ff, scale: 1.1, glow: 0xb86aff, ranged: true },
  ashhound: { name: 'Cinder Hound', model: 'quad', ears: true, color: 0x2a2626, accent: 0xff7a2a, scale: 1.15, glow: 0xff7a2a },
  voidcrawler: { name: 'Voidscar Crawler', model: 'spider', color: 0x3a1a4a, accent: 0xc86aff, scale: 1.1, glow: 0xa84aff },
  ashcantor: { name: 'Ashbound Cantor', model: 'biped', kind: 'orc_shaman', hood: true, color: 0x4a2a2a, accent: 0xffa84a, scale: 1.05, ranged: true, glow: 0xff8a3a },
  unmadethrall: { name: 'Unmade Thrall', model: 'biped', bones: true, color: 0x4a3a5a, accent: 0xc8a8ff, scale: 1.15, glow: 0x9a6aff },
  riftgolem: { name: 'Riftstone Golem', model: 'golem', color: 0x3a3448, accent: 0xb86aff, scale: 1.4, glow: 0xb86aff },
  smolderdrake: { name: 'Smolder Drake', model: 'drake', color: 0x3a2420, accent: 0xff6a2a, scale: 1.2, glow: 0xff6a2a },
  riftravager: { name: 'Rift Ravager', model: 'biped', kind: 'orc_brute', color: 0x2a2236, accent: 0xd88aff, scale: 1.45 },
  grathmaw: { name: 'Grathmaw the Rift-Gorger', model: 'yeti', color: 0x2a2030, accent: 0xc86aff, scale: 2.1, elite: true, glow: 0xc86aff },
  seraphine: { name: 'Seraphine of the Ashen Veil', model: 'biped', hood: true, color: 0x3a2228, accent: 0xffb86a, scale: 1.8, elite: true, ranged: true, glow: 0xffb86a },
  shardheart: { name: 'The Shardheart', model: 'golem', color: 0x2a2438, accent: 0xffe08a, scale: 2.3, elite: true, glow: 0xffd86a },
  nyxar: { name: 'Nyxar the Unmade', model: 'biped', bones: true, helm: true, blade: true, color: 0x1e1428, accent: 0xd8a8ff, scale: 2.5, elite: true, champion: true, glow: 0xb86aff },
  // Throne of Ash
  ashguard: { name: 'Ashen Throneguard', model: 'biped', helm: true, blade: true, color: 0x3a2a26, accent: 0xff8a3a, scale: 1.25, glow: 0xff8a3a },
  cinderpriest: { name: 'Cinder Hierophant', model: 'biped', kind: 'orc_shaman', hood: true, color: 0x5a1a14, accent: 0xffc84a, scale: 1.1, ranged: true, glow: 0xffa83a },
  livingcinder: { name: 'Living Cinder', model: 'blob', color: 0x3a1a10, accent: 0xff7a1a, scale: 1.2, glow: 0xff5a1a },
  malzor: { name: 'Emberking Malzor', model: 'biped', boss: true, blade: true, helm: true, color: 0x2a1410, accent: 0xffa83a, scale: 2.5, glow: 0xff6a1a },
};

// ---------- NPCs ----------
const NPCSC7 = {
  kesh: { name: 'Riftwarden Kesh', title: 'Voidscar Camp', look: { robe: 0x4a2a6a, hair: 0xe8e8e8, hood: true, trim: 0xffd86a }, services: ['quests', 'potions'], greet: 'The ground here is torn open, and what bleeds out of it is fire. Our fire. Solspire\'s fire.' },
};
const MERC_CAMPSC7 = {
  voidscar: ['merc_voidscar', 'Riftblade Corwen Ashby', 0x3a2a4a, 'The rift eats the careless. My blades are anything but. Sixty gold a head.'],
};

const UNIQUE_WEAPONSC7 = { malzor: { fighter: 'Ashcrown Greatblade', cleric: 'Scepter of the Last Ember', archer: 'Kingsflame Recurve', mage: 'Staff of the Stolen Sun', shield: 'Bulwark of the Ember Throne' } };
// the strongest boss jewel in the game: a modest step over Corvane's Tide-Bell (Lv47)
const BOSS_UNIQUESC7 = { malzor: { slot: 'earring', name: 'Heart of the Emberking', lvl: 60, stats: { end: 32, str: 28, dex: 28, int: 26, spr: 26 }, buffs: { dmgPct: 15, dr: 8, hpPct: 12, crit: 3 } } };

// ---------- Quests. ids: c7_* main story, vrs* Solspire, vr* Voidscar Rift, ta* Throne of Ash ----------
const QUEST_ITEMSC7 = {
  voidshard: { name: 'Void Shard', icon: '🟣' }, wispcore: { name: 'Wisp Core', icon: '🔮' }, houndfang: { name: 'Cinder Hound Fang', icon: '🦷' },
  crawlerchitin: { name: 'Voidscar Chitin', icon: '🪲' }, cantorscroll: { name: 'Ashbound Hymnal', icon: '📜' }, thrallchain: { name: 'Thrall Chain', icon: '⛓️' },
  riftstone: { name: 'Riftstone Chunk', icon: '🪨' }, drakeember: { name: 'Smolder Ember', icon: '🔥' }, ravagerhorn: { name: 'Ravager Horn', icon: '📯' },
  stolenflame: { name: 'Stolen Sunflame', icon: '🌞' }, ashsigil: { name: 'Ash Sigil', icon: '♨️' }, cinderheart: { name: 'Cinder Heart', icon: '❤️‍🔥' },
};
function questsC7(qx) {
  const R = (lv, w, gold, more) => ({ xp: qx(lv, w), gold, ...more });
  return {
    // ===== Main story — Chapter 7 "The Throne of Ash" =====
    c7_1: { main: true, name: 'The Fire That Leaks', giver: 'hierarch', lvl: 56, pre: 'c6_10', obj: [{ t: 'talk', npc: 'kesh' }], text: 'The crystal dims again, worse than ever. Beyond the mesa the land has torn open into a rift, and the light pouring out of it is ours. Riftwarden Kesh holds a camp at its edge. Go to her.', done: 'Auren sent you? Good. Look at the cracks. That violet fire is the Sun-Crystal\'s, bent into something else.', reward: R(56, 0.3, 7000) },
    c7_2: { main: true, name: 'Cracks in the World', giver: 'kesh', lvl: 56, pre: 'c7_1', obj: [{ t: 'collect', i: 'voidshard', n: 6, from: ['voidwisp', 'voidcrawler'], chance: 0.4 }], text: 'The wisps and crawlers feed on the leaking fire and harden it into void shards. Bring me six and I can trace where the fire is flowing.', done: 'Every shard points the same way: east, toward the black spire at the heart of the rift.', reward: R(56, 0.4, 7200, { item: { slot: 'gloves', rarity: 'green' } }) },
    c7_3: { main: true, name: 'The Ashbound Choir', giver: 'kesh', lvl: 57, pre: 'c7_2', obj: [{ t: 'kill', m: 'ashcantor', n: 12 }, { t: 'collect', i: 'cantorscroll', n: 4, from: ['ashcantor'], chance: 0.45 }], text: 'Robed cantors sing at the edge of the cracks, and every hymn widens them. Silence the choir and bring me their hymnals.', done: 'The hymns praise a king of ash who "drinks the sun and keeps its crown." A king. Not a beast.', reward: R(57, 0.45, 7600, { item: { slot: 'helmet', rarity: 'green' } }) },
    c7_4: { main: true, name: 'The Unmade', giver: 'kesh', lvl: 58, pre: 'c7_3', obj: [{ t: 'boss', m: 'nyxar' }], text: 'Nyxar the Unmade walks the rift when the cracks flare: a knight burned hollow and stitched back together with void. The cantors say it guards a piece of the sun. Rally every blade in the rift and cut it down.', done: 'It fell apart into ash and violet smoke, and in the ash, a shard of the Sun-Crystal. The fifth.', reward: R(59, 0.7, 9000, { item: { slot: 'necklace', rarity: 'green' } }) },
    c7_5: { main: true, name: 'Heart of Riftstone', giver: 'kesh', lvl: 58, pre: 'c7_4', obj: [{ t: 'boss', m: 'shardheart' }], text: 'A golem of floating riftstone drifts through the eastern cracks, and at its core something burns gold. Break it open.', done: 'The sixth shard, wrapped in stone that was never meant to hold it. Two pieces, both stolen the same way.', reward: R(59, 0.55, 8200, { item: { slot: 'ring', rarity: 'green' } }) },
    c7_6: { main: true, name: 'The Thief\'s Road', giver: 'kesh', lvl: 59, pre: 'c7_5', obj: [{ t: 'collect', i: 'stolenflame', n: 5, from: ['ashhound', 'unmadethrall', 'smolderdrake'], chance: 0.35 }, { t: 'goto', zone: 'voidscar', x: 112, z: -104, r: 14, label: 'the ashen gate' }], text: 'The beasts of the rift carry live sunflame in their bellies like coals. Take it back from them, then follow the trail of embers to the gate of the black spire.', done: 'A throne room, carved into the spire. And on the gate, a sigil I have seen before, in Solspire\'s own archive. Take this to the Hierarch.', reward: R(59, 0.5, 8400, { item: { slot: 'pants', rarity: 'green' } }) },
    c7_7: { main: true, name: 'The Face Behind the Fire', giver: 'kesh', lvl: 59, pre: 'c7_6', obj: [{ t: 'talk', npc: 'hierarch' }], text: 'Show the sigil to Hierarch Auren. Whoever sits on that throne knows Solspire far too well.', done: 'This is the crest of Malzor, the first Emberwarden, sworn to tend the crystal\'s fire. The archive says he died three hundred years ago. He did not die. He has been drinking the sun all along: every dimming, every shard torn loose. It was him.', reward: R(59, 0.4, 8000) },
    c7_8: { main: true, name: 'Storm the Throne', giver: 'hierarch', lvl: 59, pre: 'c7_7', obj: [{ t: 'kill', m: 'ashguard', n: 12 }], text: 'Malzor\'s throneguard were Sunguard once, his own oath-sworn. They burn now. Break through them inside the Throne of Ash.', done: 'His guard is broken. Only the Emberking himself remains.', reward: R(60, 0.5, 8800, { item: { slot: 'top', rarity: 'green' } }) },
    c7_9: { main: true, name: 'The Emberking', giver: 'hierarch', lvl: 60, pre: 'c7_8', obj: [{ t: 'boss', m: 'malzor' }], text: 'Emberking Malzor holds the seventh shard and three centuries of stolen fire. Bring your strongest friends. Bring every potion you own. End him, hero.', done: 'The crown of ash shattered, and the fire he stole poured back out of him like sunrise. The seventh shard is yours.', reward: R(60, 0.9, 10000, { item: { slot: 'earring', rarity: 'green' } }) },
    c7_10: { main: true, name: 'Seven of Seven', giver: 'kesh', lvl: 60, pre: 'c7_9', obj: [{ t: 'talk', npc: 'hierarch' }], text: 'Carry the seven shards home to Solspire and return them to the Sun-Crystal.', done: 'Seven of seven. Watch, hero: the crystal takes them back, one by one, and the light runs down the mesa into every valley of Embervale. Thornwick, the Greenmoor, the coast, the rift itself. The stolen fire is home. You woke a dead crystal, chased its shards across the world and dethroned the king who stole the sun. Every hearth in Embervale burns tonight because of you. Thank you, hero. (Congratulations! You have completed the Embervale Online story.)', reward: R(60, 0.6, 10000, { item: { slot: 'weapon', rarity: 'green' } }) },
    // ===== Solspire =====
    vrs1: { name: 'Sunguard to the Rift', giver: 'warden_tal', lvl: 56, obj: [{ t: 'kill', m: 'ashhound', n: 14 }], text: 'My scouts never came back from the rift road. The cinder hounds run it in packs. Fourteen should open it again.', done: 'The road is ours. I\'ll send the next patrol at dawn.', reward: R(56, 0.3, 7000) },
    vrs2: { name: 'Light from the Dark', giver: 'hierarch', lvl: 57, obj: [{ t: 'collect', i: 'wispcore', n: 8, from: ['voidwisp'], chance: 0.4 }], text: 'Rift wisps are made of our fire, twisted. Their cores can be untwisted. Bring me eight.', done: 'Look: gold again, at the center. There is hope for the rest.', reward: R(57, 0.3, 7200, { item: { slot: 'earring', rarity: 'green' } }) },
    vrs3: { name: 'Ash Fever', giver: 'vessa', lvl: 57, obj: [{ t: 'collect', i: 'crawlerchitin', n: 8, from: ['voidcrawler'], chance: 0.4 }], text: 'Patients from the rift camp come back coughing ash. Voidscar chitin, ground fine, draws it out. Eight pieces, please.', done: 'Already brewing. They will breathe easier tonight.', reward: R(57, 0.3, 7200, { pots: { hp4: 12, mp4: 12 } }) },
    vrs4: { name: 'Riftstone for the Anvil', giver: 'brom', lvl: 58, obj: [{ t: 'collect', i: 'riftstone', n: 8, from: ['riftgolem'], chance: 0.4 }], text: 'Riftstone floats. Steel tempered over floating stone comes out lighter than a feather and harder than a grudge. Get me eight chunks.', done: 'Ha! It won\'t sit on the anvil. Hold it down while I swing.', reward: R(58, 0.35, 7800, { item: { slot: 'weapon', rarity: 'green' } }) },
    vrs5: { name: 'Embers for a Setting', giver: 'ilsa', lvl: 59, obj: [{ t: 'collect', i: 'drakeember', n: 8, from: ['smolderdrake'], chance: 0.4 }], text: 'Smolder drakes keep embers under their scales that never go out. Set in gold, they glow for a lifetime. Eight, and I\'ll make you one.', done: 'Still warm. As promised.', reward: R(59, 0.35, 8200, { item: { slot: 'ring', rarity: 'green' } }) },
    vrs6: { name: 'The Waykeeper\'s Stone', giver: 'sorrel', lvl: 56, obj: [{ t: 'talk', npc: 'kesh' }], text: 'Riftwarden Kesh asked for a waystone for her camp. The rift swallows messengers. You will not be swallowed, I think.', done: 'A waystone! Now the wounded can go home in a blink.', reward: R(56, 0.2, 7000) },
    vrs7: { name: 'Thralls in Chains', giver: 'warden_tal', lvl: 58, obj: [{ t: 'kill', m: 'unmadethrall', n: 15 }], text: 'The unmade thralls wear Sunguard tabards under the ash. Some of them were mine. Put them to rest.', done: 'I\'ll read their names at the next muster.', reward: R(58, 0.3, 7600, { item: { slot: 'boots', rarity: 'green' } }) },
    vrs8: { name: 'Chains for the Archive', giver: 'hierarch', lvl: 58, obj: [{ t: 'collect', i: 'thrallchain', n: 6, from: ['unmadethrall'], chance: 0.4 }], text: 'The thralls are bound in chains stamped with an old Solspire mark. I need to know whose. Bring me six links.', done: 'The mark of the Emberwardens. That order was disbanded three hundred years ago.', reward: R(58, 0.35, 7800) },
    vrs9: { name: 'Hymns of the Ash', giver: 'vessa', lvl: 58, obj: [{ t: 'kill', m: 'ashcantor', n: 12 }], text: 'The cantors\' singing reaches the city on the wind at night. My patients cannot sleep. Make them stop.', done: 'Quiet. Blessed quiet.', reward: R(58, 0.3, 7600, { pots: { hp4: 12, mp4: 12 } }) },
    vrs10: { name: 'Horns of the Ravager', giver: 'brom', lvl: 60, obj: [{ t: 'collect', i: 'ravagerhorn', n: 6, from: ['riftravager'], chance: 0.4 }], text: 'Rift ravager horn makes the best grip wrap in the world. Doesn\'t slip, doesn\'t burn. Six horns.', done: 'Your next weapon will thank you.', reward: R(60, 0.35, 8600, { item: { slot: 'gloves', rarity: 'green' } }) },
    vrs11: { name: 'Sunflame Recovered', giver: 'hierarch', lvl: 60, obj: [{ t: 'collect', i: 'stolenflame', n: 6, from: ['ashhound', 'unmadethrall', 'smolderdrake'], chance: 0.3 }], text: 'Every flame you take back from the rift is a little more light for Embervale. Bring me six more.', done: 'The crystal drinks them gladly.', reward: R(60, 0.4, 9000, { item: { slot: 'necklace', rarity: 'green' } }) },
    vrs12: { name: 'Mapping the Scar', giver: 'sorrel', lvl: 57, obj: [{ t: 'goto', zone: 'voidscar', x: 0, z: 40, r: 14, label: 'the crawler pits' }, { t: 'goto', zone: 'voidscar', x: 100, z: -30, r: 14, label: 'the floating stones' }], text: 'A waykeeper needs maps. Walk the crawler pits and the floating stones for me, and mind your feet.', done: 'Two more doors in my book. Thank you.', reward: R(57, 0.3, 7200) },
    // ===== Voidscar Rift (Riftwarden Kesh) =====
    vr1: { name: 'Wisps at the Edge', giver: 'kesh', lvl: 56, obj: [{ t: 'kill', m: 'voidwisp', n: 15 }], text: 'Rift wisps drift into the camp every night and burn the tents. Thin them out.', done: 'Fewer lights in the dark. The good kind of darkness.', reward: R(56, 0.3, 7000) },
    vr2: { name: 'The Hound Packs', giver: 'kesh', lvl: 57, obj: [{ t: 'kill', m: 'ashhound', n: 15 }], text: 'Cinder hounds track anything warm. That includes us.', done: 'The howling stopped. For now.', reward: R(57, 0.3, 7200, { item: { slot: 'boots', rarity: 'green' } }) },
    vr3: { name: 'Fangs of Cinder', giver: 'kesh', lvl: 57, obj: [{ t: 'collect', i: 'houndfang', n: 8, from: ['ashhound'], chance: 0.4 }], text: 'A cinder hound fang stays hot for a week. My people need them to keep warm on watch.', done: 'Warm hands, sharp eyes. Thank you.', reward: R(57, 0.35, 7300) },
    vr4: { name: 'Crawler Nests', giver: 'kesh', lvl: 57, obj: [{ t: 'kill', m: 'voidcrawler', n: 15 }, { t: 'goto', zone: 'voidscar', x: 0, z: 40, r: 14, label: 'the crawler pits' }], text: 'Voidscar crawlers nest in the pits north of camp. Clear them, then make sure the pits are empty.', done: 'Empty pits. I never thought I\'d be glad to hear that.', reward: R(57, 0.35, 7400, { item: { slot: 'pants', rarity: 'green' } }) },
    vr5: { name: 'Silence the Cantors', giver: 'kesh', lvl: 58, obj: [{ t: 'collect', i: 'ashsigil', n: 6, from: ['ashcantor', 'cinderpriest'], chance: 0.35 }], text: 'Cantors and the hierophants of the spire wear ash sigils. Each one keeps a crack open. Bring them to me to be broken.', done: 'Crack. Crack. Crack. That felt good.', reward: R(58, 0.35, 7700) },
    vr6: { name: 'Lay the Thralls Down', giver: 'kesh', lvl: 58, obj: [{ t: 'kill', m: 'unmadethrall', n: 16 }], text: 'The unmade thralls shamble along the south ridge in lines. Break the lines.', done: 'May they finally stay down.', reward: R(58, 0.3, 7600) },
    vr7: { name: 'Stones That Walk', giver: 'kesh', lvl: 59, obj: [{ t: 'kill', m: 'riftgolem', n: 12 }], text: 'Riftstone golems knock our scouts off the floating stones. A long fall, even for a hero.', done: 'The stones float in peace again.', reward: R(59, 0.35, 8100, { item: { slot: 'helmet', rarity: 'green' } }) },
    vr8: { name: 'Drakes of the Smolder', giver: 'kesh', lvl: 59, obj: [{ t: 'kill', m: 'smolderdrake', n: 14 }], text: 'Smolder drakes nest in the southeast ash fields. Every one of them breathes stolen fire.', done: 'The ash fields stopped smoking.', reward: R(59, 0.35, 8200) },
    vr9: { name: 'The Ravager Line', giver: 'kesh', lvl: 60, obj: [{ t: 'kill', m: 'riftravager', n: 12 }], text: 'Rift ravagers guard the southern rim. They are the only things that keep us from reaching the deep cracks.', done: 'The rim is open. Mind the edge.', reward: R(60, 0.35, 8500, { item: { slot: 'top', rarity: 'green' } }) },
    vr10: { name: 'Grathmaw', giver: 'kesh', lvl: 58, obj: [{ t: 'boss', m: 'grathmaw' }], text: 'Something the size of a house eats the void shards in the northwest. Grathmaw, the scouts call it. It grows each time a crack widens.', done: 'It coughed up a hundred void shards when it fell.', reward: R(58, 0.45, 8000) },
    vr11: { name: 'The Ashen Veil', giver: 'kesh', lvl: 59, obj: [{ t: 'boss', m: 'seraphine' }], text: 'Seraphine leads the cantors from the southern hollow. She sings the loudest. Make her stop.', done: 'Her veil burned away. Under it was a Solspire priest\'s robe.', reward: R(59, 0.45, 8400) },
    vr12: { name: 'Hearts in the Stone', giver: 'kesh', lvl: 59, obj: [{ t: 'collect', i: 'riftstone', n: 6, from: ['riftgolem'], chance: 0.4 }], text: 'I want to build a ward around the camp from riftstone. Six chunks should do it.', done: 'The ward hums. Wisps keep away.', reward: R(59, 0.35, 8000) },
    vr13: { name: 'Map the Rift', giver: 'kesh', lvl: 56, obj: [{ t: 'goto', zone: 'voidscar', x: -40, z: -70, r: 14, label: 'the hound runs' }, { t: 'goto', zone: 'voidscar', x: 60, z: 70, r: 14, label: 'the thrall march' }], text: 'Walk the hound runs and the thrall march for me. I need to know how far the rift has spread.', done: 'Farther than yesterday. Always farther.', reward: R(56, 0.3, 7000) },
    vr14: { name: 'Wisp Cores', giver: 'kesh', lvl: 56, obj: [{ t: 'collect', i: 'wispcore', n: 6, from: ['voidwisp'], chance: 0.45 }], text: 'Wisp cores burn without fuel. Six of them and my camp has light all winter.', done: 'Violet light. I\'ll get used to it.', reward: R(56, 0.3, 7100, { pots: { hp4: 10, mp4: 10 } }) },
    vr15: { name: 'Chitin Barricade', giver: 'kesh', lvl: 57, obj: [{ t: 'collect', i: 'crawlerchitin', n: 8, from: ['voidcrawler'], chance: 0.4 }], text: 'Voidscar chitin doesn\'t burn. Bring me eight plates for the barricade.', done: 'Let the hounds chew on that.', reward: R(57, 0.35, 7300) },
    vr16: { name: 'Embers in the Belly', giver: 'kesh', lvl: 59, obj: [{ t: 'collect', i: 'drakeember', n: 6, from: ['smolderdrake'], chance: 0.4 }], text: 'A smolder drake\'s ember can relight a dead fire. We have many dead fires here.', done: 'The camp is warm again.', reward: R(59, 0.35, 8200, { pots: { hp4: 12, mp4: 12 } }) },
    vr17: { name: 'Horn Call', giver: 'kesh', lvl: 60, obj: [{ t: 'collect', i: 'ravagerhorn', n: 6, from: ['riftravager'], chance: 0.4 }], text: 'Ravagers rally to their own horns. With six, I can call them into an ambush.', done: 'Their own trick. They\'ll hate that.', reward: R(60, 0.35, 8600) },
    vr18: { name: 'The Gorger\'s Path', giver: 'kesh', lvl: 58, obj: [{ t: 'goto', zone: 'voidscar', x: -95, z: 85, r: 16, label: 'the gorger\'s den' }, { t: 'kill', m: 'voidwisp', n: 10 }], text: 'Scout Grathmaw\'s den in the northwest and thin the wisps that feed it.', done: 'The den reeks. But now we know where it sleeps.', reward: R(58, 0.35, 7800) },
    vr19: { name: 'Shards in the Dust', giver: 'kesh', lvl: 59, obj: [{ t: 'collect', i: 'voidshard', n: 8, from: ['voidwisp', 'voidcrawler', 'riftgolem'], chance: 0.35 }], text: 'Void shards keep the cracks open. Every shard we gather is a crack that closes.', done: 'Eight fewer cracks. The ground feels steadier.', reward: R(59, 0.4, 8300, { item: { slot: 'ring', rarity: 'green' } }) },
    vr20: { name: 'The Southern Rim', giver: 'kesh', lvl: 60, obj: [{ t: 'goto', zone: 'voidscar', x: -10, z: 115, r: 14, label: 'the southern rim' }, { t: 'goto', zone: 'voidscar', x: 105, z: 100, r: 14, label: 'the ash fields' }], text: 'Survey the southern rim and the ash fields. If the rift reaches the mesa road, Solspire must know.', done: 'Not yet. But close.', reward: R(60, 0.3, 8400) },
    vr21: { name: 'A Pack Leader', giver: 'kesh', lvl: 58, obj: [{ t: 'kill', m: 'ashhound', n: 10 }, { t: 'kill', m: 'unmadethrall', n: 10 }], text: 'The hounds herd the thralls like sheep. Break both and the herd scatters.', done: 'Scattered. Good.', reward: R(58, 0.4, 7900, { item: { slot: 'gloves', rarity: 'green' } }) },
    vr22: { name: 'The Rift\'s Reach', giver: 'kesh', lvl: 60, obj: [{ t: 'kill', m: 'riftgolem', n: 8 }, { t: 'kill', m: 'riftravager', n: 8 }, { t: 'kill', m: 'smolderdrake', n: 8 }], text: 'The deep rift sends its worst out every night. One last sweep before the assault on the spire.', done: 'You fight like the sun itself. The spire should be afraid.', reward: R(60, 0.5, 9200, { item: { slot: 'helmet', rarity: 'green' } }) },
    vrb: { name: 'Voidscar Bounty', giver: 'kesh', lvl: 57, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Thirty kills in the rift. It keeps spilling out more.', done: 'Come back tomorrow. It will still be here. Sadly.', reward: R(59, 0.12, 2400) },
    vrc: { name: 'Unmake the Unmade', giver: 'kesh', lvl: 60, repeat: true, pre: 'c7_4', obj: [{ t: 'boss', m: 'nyxar' }], text: 'Nyxar pulls itself back together from the ash, again and again. Every time it walks, someone must put it down.', done: 'Down again. I\'ll keep the bounty warm for next time.', reward: R(60, 0.4, 5000) },
    // ===== Throne of Ash =====
    ta1: { name: 'Oathbreakers', giver: 'kesh', lvl: 58, pre: 'c7_7', obj: [{ t: 'kill', m: 'ashguard', n: 14 }], text: 'The throneguard hold the halls of the spire. Cut a path through them.', done: 'Their armor still bears the sunburst. Under all that ash.', reward: R(59, 0.35, 8200, { item: { slot: 'top', rarity: 'green' } }) },
    ta2: { name: 'The Hierophants', giver: 'kesh', lvl: 59, pre: 'c7_7', obj: [{ t: 'kill', m: 'cinderpriest', n: 12 }], text: 'The hierophants feed the throne\'s fires with their chanting. Stop the chanting.', done: 'The fires inside burn lower now.', reward: R(59, 0.35, 8300) },
    ta3: { name: 'Hearts of Cinder', giver: 'kesh', lvl: 59, pre: 'c7_7', obj: [{ t: 'collect', i: 'cinderheart', n: 6, from: ['livingcinder'], chance: 0.4 }], text: 'Living cinders crawl out of the throne\'s braziers. Their hearts are pure stolen sunflame. Bring them out.', done: 'Six hearts of light. The crystal will want these.', reward: R(59, 0.35, 8400, { pots: { hp4: 12, mp4: 12 } }) },
    ta4: { name: 'Put Out the Cinders', giver: 'kesh', lvl: 59, pre: 'c7_7', obj: [{ t: 'kill', m: 'livingcinder', n: 15 }], text: 'The cinders keep spreading the fire through the spire halls. Stamp them out.', done: 'The halls are dark. Darkness, for once, is good news.', reward: R(59, 0.35, 8300) },
    ta5: { name: 'Seals of the Emberwarden', giver: 'hierarch', lvl: 59, pre: 'c7_7', obj: [{ t: 'collect', i: 'ashsigil', n: 6, from: ['cinderpriest', 'ashguard'], chance: 0.35 }], text: 'Malzor\'s servants carry his sigil. Bring me six: I will burn them on the crystal and weaken his hold on its fire.', done: 'Each one I burn, the crystal brightens a little.', reward: R(60, 0.4, 8800, { item: { slot: 'earring', rarity: 'green' } }) },
    ta6: { name: 'Fallen Sunguard', giver: 'warden_tal', lvl: 59, pre: 'c7_7', obj: [{ t: 'kill', m: 'ashguard', n: 10 }, { t: 'kill', m: 'cinderpriest', n: 8 }], text: 'The throneguard and hierophants were Sunguard once, three hundred years ago. Give them the death they were robbed of.', done: 'Three centuries late. But we honored them.', reward: R(60, 0.4, 8800, { item: { slot: 'pants', rarity: 'green' } }) },
    ta7: { name: 'The Throne Room', giver: 'kesh', lvl: 60, pre: 'c7_7', obj: [{ t: 'goto', zone: 'ashthrone', x: 66, z: 132, r: 12, label: 'the throne room' }], text: 'Find the throne room at the top of the spire. Look, but don\'t touch. Not yet.', done: 'A throne of black glass, and fire pouring into it from every crack in the world.', reward: R(60, 0.35, 8400) },
    ta8: { name: 'Sunflame Hoard', giver: 'vessa', lvl: 60, pre: 'c7_7', obj: [{ t: 'collect', i: 'stolenflame', n: 6, from: ['ashguard', 'cinderpriest', 'livingcinder'], chance: 0.3 }], text: 'The spire is full of stolen sunflame. Bring some home and I can make healing light the likes of which Solspire has never seen.', done: 'Such warmth. Thank you, truly.', reward: R(60, 0.4, 9000, { pots: { hp4: 15, mp4: 15 } }) },
    ta9: { name: 'Dethroned', giver: 'hierarch', lvl: 60, pre: 'c7_9', repeat: true, obj: [{ t: 'boss', m: 'malzor' }], text: 'Malzor\'s fire clings to the throne. It reforms him, weaker each time, but it reforms him. Keep him down.', done: 'Down again. One day he will stay there.', reward: R(60, 0.45, 6000) },
  };
}

// Throne of Ash blue sets (tier 5, Lv58): drop from Malzor / Throne trash; world drops for Lv56+ (game.js)
const SETSC7 = {
  fighter: { key: 'f6', name: 'Ashcrown Warplate', lvl: 58, two: { hpPct: 21, dr: 8 }, three: { dmgPct: 19, critDmg: 16 }, color: 0x8a3a1a },
  cleric: { key: 'c6', name: 'Vestments of the Last Ember', lvl: 58, two: { hpPct: 19, mpPct: 15 }, three: { dmgPct: 18, hpRegen: 18 }, color: 0xe8a84a },
  archer: { key: 'a6', name: 'Riftstep Stalker', lvl: 58, two: { crit: 9, move: 12 }, three: { dmgPct: 19, critDmg: 44 }, color: 0x6a3a8a },
  mage: { key: 'm6', name: 'Voidflame Regalia', lvl: 58, two: { mpPct: 22, dr: 7 }, three: { dmgPct: 21, crit: 8 }, color: 0x8a2aa8 },
};
const CHAPTERSC7 = [{ n: 7, name: 'The Throne of Ash', cap: 60, finale: 'c7_10', zones: ['voidscar', 'ashthrone'] }];

export function installC7(D) {
  for (const [c, S] of Object.entries(SETSC7)) if (D.SETS[c] && !D.SETS[c][5]) D.SETS[c][5] = S;
  Object.assign(D.QUEST_ITEMS, QUEST_ITEMSC7); Object.assign(D.QUESTS, questsC7(D.qx)); D.CHAPTERS.push(...CHAPTERSC7);
  for (const Z of Object.values(ZONESC7)) if (Z.champion) { const [k, lv, x, z] = Z.champion; (Z.elites ||= []).push([k, lv, x, z, 2700, 3600]); }
  Object.assign(D.ZONES, ZONESC7);
  Object.assign(D.MONSTERS, MONSTERSC7);
  Object.assign(D.NPCS, NPCSC7);
  for (const [z, [id, name, robe, greet]] of Object.entries(MERC_CAMPSC7)) {
    D.NPCS[id] = { name, title: 'Mercenary Captain', look: { robe, armor: true, hair: 0x3a2a1a, trim: 0xc8a040 }, services: ['mercs'], greet };
    const n = D.ZONES[z].npcs[0]; D.ZONES[z].mercs = [{ id, x: n.x + 5, z: n.z + 5 }];
  }
  Object.assign(D.UNIQUE_WEAPONS, UNIQUE_WEAPONSC7); Object.assign(D.BOSS_UNIQUES, BOSS_UNIQUESC7);
  // entrances: Solspire (Lv56) now; Starfall Highlands (Chapter 6) once it exists
  if (!D.ZONES.solspire.portals.some((p) => p.to === 'voidscar')) D.ZONES.solspire.portals.push({ to: 'voidscar', x: -46, z: 30, label: 'Voidscar Rift', lvl: 56 });
  if (D.ZONES.starfall && !D.ZONES.starfall.portals.some((p) => p.to === 'voidscar')) {
    D.ZONES.starfall.portals.push({ to: 'voidscar', x: 135, z: -60, label: 'Voidscar Rift', lvl: 56 });
    D.ZONES.voidscar.portals.push({ to: 'starfall', x: -135, z: 60, label: 'Starfall Highlands' });
  }
  Object.assign(D.ZONE_MAP_POS, { voidscar: [0.84, 0.9], ashthrone: [0.72, 0.95] });
}
