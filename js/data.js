// Embervale Online — game data. Everything tunable lives here.
export const LEVEL_CAP = 35;
export const STATS = ['str', 'end', 'dex', 'int', 'spr'];
export const STAT_NAMES = { str: 'Strength', end: 'Endurance', dex: 'Dexterity', int: 'Intelligence', spr: 'Spirit' };

// Grindy curve: ~12 kills for level 2, ~45 at level 10, ~110 at level 34 (field mobs of your level).
export const xpToNext = (lv) => Math.round(80 * Math.pow(lv, 2.2) + 100);
export const mobXp = (lv) => Math.round(10 * Math.pow(lv, 1.45) + 5);

export const CLASSES = {
  fighter: {
    name: 'Fighter', icon: '⚔️', color: 0xd02a2a, trim: 0xf2c040,
    blurb: 'Heavy armor, big swings. Takes the hits and dishes them back.',
    base: { str: 14, end: 13, dex: 6, int: 3, spr: 5 }, grow: { str: 3, end: 2.8, dex: 1, int: 0.3, spr: 0.8 },
    atkStat: 'str', skillStat: 'str', range: 3, speed: 1.1, atkMult: 1.0, hpMult: 1.15, armor: 'heavy',
    weapon: 'sword', head: 'helm',
  },
  cleric: {
    name: 'Cleric', icon: '✨', color: 0xf6f2e6, trim: 0x2f8cff,
    blurb: 'Holy mace and healing light. Hard to kill, steady damage.',
    base: { str: 10, end: 11, dex: 5, int: 9, spr: 10 }, grow: { str: 1.6, end: 2.0, dex: 0.8, int: 1.8, spr: 2.0 },
    atkStat: 'str', skillStat: 'int', range: 3, speed: 1.2, atkMult: 0.92, hpMult: 1.05, armor: 'mail',
    weapon: 'mace', head: 'coif',
  },
  archer: {
    name: 'Archer', icon: '🏹', color: 0x3fae4a, trim: 0xb07a3a,
    blurb: 'Fast, nimble, deadly from range. High critical hits.',
    base: { str: 7, end: 9, dex: 15, int: 4, spr: 6 }, grow: { str: 1.0, end: 1.6, dex: 3.2, int: 0.5, spr: 1.0 },
    atkStat: 'dex', skillStat: 'dex', range: 15, speed: 1.25, atkMult: 0.88, hpMult: 0.95, armor: 'leather',
    weapon: 'bow', head: 'hood',
  },
  mage: {
    name: 'Mage', icon: '🔮', color: 0x6a34d0, trim: 0xff6ad8,
    blurb: 'Fragile but devastating. Fire, frost and lightning.',
    base: { str: 4, end: 8, dex: 6, int: 16, spr: 11 }, grow: { str: 0.4, end: 1.3, dex: 1.0, int: 3.4, spr: 2.0 },
    atkStat: 'int', skillStat: 'int', range: 14, speed: 1.35, atkMult: 0.85, hpMult: 0.88, armor: 'cloth',
    weapon: 'staff', head: 'hat',
  },
};

// kind: cone | single | buff | aoeSelf | aoeTarget | line | heal | shield | dash | chain
export const SKILLS = {
  fighter: [
    { id: 'f_cleave', name: 'Cleave', icon: '🪓', lvl: 1, mp: 8, cd: 4, kind: 'cone', range: 3.6, mult: 1.6, desc: 'Sweep everything in front of you.' },
    { id: 'f_bash', name: 'Shield Bash', icon: '🛡️', lvl: 5, mp: 12, cd: 8, kind: 'single', range: 3.2, mult: 1.3, stun: 2, desc: 'Smash a foe and stun it for 2s.' },
    { id: 'f_cry', name: 'Battle Cry', icon: '📯', lvl: 12, mp: 20, cd: 30, kind: 'buff', buff: { dmg: 0.25 }, dur: 12, desc: '+25% damage for 12s.' },
    { id: 'f_whirl', name: 'Whirlwind', icon: '🌀', lvl: 20, mp: 30, cd: 12, kind: 'aoeSelf', radius: 4.5, mult: 0.85, ticks: 3, desc: 'Spin and hit everything around you 3 times.' },
  ],
  cleric: [
    { id: 'c_smite', name: 'Smite', icon: '☀️', lvl: 1, mp: 8, cd: 3, kind: 'single', range: 11, mult: 1.7, bolt: 0xffe28a, desc: 'Call down holy light on a foe.' },
    { id: 'c_heal', name: 'Mend', icon: '💚', lvl: 5, mp: 18, cd: 6, kind: 'heal', pct: 0.3, desc: 'Heal 30% of your max HP.' },
    { id: 'c_sanct', name: 'Sanctuary', icon: '⛪', lvl: 12, mp: 30, cd: 25, kind: 'buff', buff: { dr: 0.2, regen: 0.04, aura: 0.45 }, dur: 8, desc: '8s: regen 4% HP/s, take 20% less damage, burn nearby foes.' },
    { id: 'c_judge', name: 'Judgment', icon: '⚖️', lvl: 20, mp: 35, cd: 14, kind: 'aoeTarget', range: 11, radius: 5.5, mult: 2.6, stun: 1.5, desc: 'Holy blast at your target. Stuns.' },
  ],
  archer: [
    { id: 'a_power', name: 'Power Shot', icon: '🎯', lvl: 1, mp: 8, cd: 4, kind: 'single', range: 16, mult: 2.0, bolt: 0xf2e6c2, desc: 'A heavy, drawn-out shot.' },
    { id: 'a_multi', name: 'Volley', icon: '🪶', lvl: 5, mp: 14, cd: 7, kind: 'cone', range: 15, mult: 1.2, maxTargets: 5, desc: 'Fire at up to 5 foes in front of you.' },
    { id: 'a_roll', name: 'Tumble', icon: '💨', lvl: 12, mp: 10, cd: 10, kind: 'dash', dist: -7, buff: { dodge: 0.5, nextCrit: 1 }, dur: 3, desc: 'Roll back, +50% dodge, next hit crits.' },
    { id: 'a_rain', name: 'Arrow Rain', icon: '🌧️', lvl: 20, mp: 30, cd: 14, kind: 'aoeTarget', range: 16, radius: 5, mult: 0.65, ticks: 5, desc: 'Arrows pound an area 5 times.' },
  ],
  mage: [
    { id: 'm_bolt', name: 'Firebolt', icon: '🔥', lvl: 1, mp: 7, cd: 2.5, kind: 'single', range: 14, mult: 1.8, bolt: 0xff7a2a, desc: 'Hurl a bolt of fire.' },
    { id: 'm_nova', name: 'Frost Nova', icon: '❄️', lvl: 5, mp: 16, cd: 9, kind: 'aoeSelf', radius: 5, mult: 1.0, root: 3, desc: 'Freeze nearby foes in place for 3s.' },
    { id: 'm_shield', name: 'Mana Ward', icon: '🔷', lvl: 12, mp: 20, cd: 30, kind: 'buff', buff: { manaShield: 0.5 }, dur: 15, desc: 'Half of damage taken hits MP instead (15s).' },
    { id: 'm_meteor', name: 'Meteor', icon: '☄️', lvl: 20, mp: 38, cd: 15, kind: 'aoeTarget', range: 14, radius: 5.5, mult: 3.5, delay: 1.2, desc: 'A meteor crashes down after 1.2s.' },
  ],
};

// Skill unlocked only by wearing a full 3-piece blue set. Rank = set tier.
export const SET_SKILLS = {
  fighter: { id: 'f_set', name: 'Earthsplitter', icon: '⛰️', mp: 35, cd: 15, kind: 'line', length: 11, width: 2.6, mult: 3.0, stun: 1, desc: 'Split the ground in a line. Stuns.' },
  cleric: { id: 'c_set', name: 'Divine Aegis', icon: '🔆', mp: 30, cd: 30, kind: 'shield', pct: 0.25, heal: 0.15, dur: 10, desc: 'Holy shield absorbs damage and heals you.' },
  archer: { id: 'a_set', name: 'Piercing Gale', icon: '🌪️', mp: 32, cd: 14, kind: 'line', length: 18, width: 2.2, mult: 2.8, desc: 'A wind arrow pierces every foe in a line.' },
  mage: { id: 'm_set', name: 'Chain Lightning', icon: '⚡', mp: 34, cd: 12, kind: 'chain', range: 14, jumps: 4, mult: 2.4, desc: 'Lightning leaps between up to 5 foes.' },
};

// ---------- GEAR ----------
export const SLOTS = ['weapon', 'helmet', 'top', 'pants', 'boots', 'necklace', 'earring', 'ring1', 'ring2'];
export const SLOT_NAMES = { weapon: 'Weapon', helmet: 'Head', top: 'Top', pants: 'Pants', boots: 'Boots', necklace: 'Necklace', earring: 'Earring', ring1: 'Ring', ring2: 'Ring' };
export const SLOT_ICONS = { weapon: '🗡️', helmet: '⛑️', top: '🥋', pants: '👖', boots: '🥾', necklace: '📿', earring: '💎', ring1: '💍', ring2: '💍', ring: '💍' };
export const RARITY = {
  white: { name: 'Normal', color: '#e6e1d6' },
  green: { name: 'Fine', color: '#5fd068' },
  blue: { name: 'Set', color: '#4fa3ff' },
};
export const TIERS = [1, 8, 15, 22, 29]; // gear tiers by required level
export const tierOf = (lv) => { let t = 0; TIERS.forEach((l, i) => { if (lv >= l) t = i; }); return t; };

export const GEAR_NAMES = {
  fighter: { mat: ['Rusted', 'Iron', 'Steel', 'Darksteel', 'Emberforged'], weapon: ['Blade', 'Broadsword', 'Waraxe'], helmet: 'Helm', top: 'Cuirass', pants: 'Greaves', boots: 'Sabatons' },
  cleric: { mat: ["Acolyte's", 'Blessed', 'Hallowed', 'Radiant', 'Seraphic'], weapon: ['Mace', 'Flail', 'Warhammer'], helmet: 'Coif', top: 'Vestment', pants: 'Chausses', boots: 'Treads' },
  archer: { mat: ['Hide', "Ranger's", 'Thornweave', 'Wyrmhide', 'Galewing'], weapon: ['Shortbow', 'Longbow', 'Recurve'], helmet: 'Hood', top: 'Jerkin', pants: 'Leggings', boots: 'Boots' },
  mage: { mat: ["Novice's", "Apprentice's", 'Runed', 'Starwoven', 'Voidsilk'], weapon: ['Staff', 'Rod', 'Spire'], helmet: 'Hat', top: 'Robe', pants: 'Breeches', boots: 'Slippers' },
};
export const ACC_NAMES = {
  necklace: ['Copper Pendant', 'Silver Locket', 'Amber Choker', 'Moonstone Torc', 'Starfire Amulet'],
  earring: ['Bone Stud', 'Silver Hoop', 'Garnet Drop', 'Opal Earring', 'Sunshard Earring'],
  ring: ['Copper Band', 'Silver Ring', 'Jade Signet', 'Sapphire Loop', 'Emberheart Ring'],
};
// Green "of the X" suffixes: which stats roll
export const SUFFIXES = [
  { n: 'of the Ox', s: ['str', 'end'] }, { n: 'of the Fox', s: ['dex', 'str'] }, { n: 'of the Owl', s: ['int', 'spr'] },
  { n: 'of the Mountain', s: ['end'] }, { n: 'of the Hawk', s: ['dex'] }, { n: 'of the Sage', s: ['int'] },
  { n: 'of the Pilgrim', s: ['spr', 'end'] }, { n: 'of Fury', s: ['str'] }, { n: 'of the Lynx', s: ['dex', 'end'] },
  { n: 'of Embers', s: ['int', 'str'] }, { n: 'of the Tide', s: ['spr'] }, { n: 'of the Wolf', s: ['str', 'dex'] },
];
// Accessory buffs: key -> [label, per-ilvl min, max, unit]
export const BUFFS = {
  crit: ['Critical chance', 0.06, 0.14, '%'],
  critDmg: ['Critical damage', 0.25, 0.6, '%'],
  hpPct: ['Max HP', 0.08, 0.2, '%'],
  mpPct: ['Max MP', 0.1, 0.25, '%'],
  atkSpd: ['Attack speed', 0.05, 0.13, '%'],
  move: ['Move speed', 0.06, 0.12, '%'],
  dmgPct: ['Damage', 0.05, 0.12, '%'],
  dr: ['Damage reduction', 0.04, 0.09, '%'],
  hpRegen: ['HP regen /s', 0.25, 0.6, ''],
  mpRegen: ['MP regen /s', 0.12, 0.3, ''],
  xpPct: ['Experience gained', 0.08, 0.18, '%'],
  goldPct: ['Gold found', 0.15, 0.4, '%'],
};

// Blue armor sets (top, pants, boots). One per class per dungeon tier.
export const SETS = {
  fighter: [
    { key: 'f1', name: 'Ironbark Vanguard', lvl: 12, two: { hpPct: 8 }, three: { dmgPct: 5 }, color: 0x7a5a36 },
    { key: 'f2', name: 'Cinderguard Warplate', lvl: 22, two: { hpPct: 12 }, three: { dmgPct: 8, dr: 5 }, color: 0x8c2a1c },
    { key: 'f3', name: 'Frostbound Juggernaut', lvl: 32, two: { hpPct: 15, dr: 5 }, three: { dmgPct: 12 }, color: 0x7fb6d9 },
  ],
  cleric: [
    { key: 'c1', name: 'Vigil of Dawn', lvl: 12, two: { mpPct: 10 }, three: { hpRegen: 4, dmgPct: 4 }, color: 0xf2d27a },
    { key: 'c2', name: 'Emberlight Sanctum', lvl: 22, two: { hpPct: 10, mpPct: 10 }, three: { dmgPct: 8, mpRegen: 3 }, color: 0xe08a3c },
    { key: 'c3', name: 'Aurora Covenant', lvl: 32, two: { hpPct: 14, dr: 4 }, three: { dmgPct: 12, hpRegen: 10 }, color: 0xa6e3ff },
  ],
  archer: [
    { key: 'a1', name: "Windrunner's Garb", lvl: 12, two: { move: 8 }, three: { crit: 5, dmgPct: 4 }, color: 0x6aa84f },
    { key: 'a2', name: "Ashstalker's Harness", lvl: 22, two: { atkSpd: 8 }, three: { crit: 7, critDmg: 20 }, color: 0x5a3b2a },
    { key: 'a3', name: 'Frostfang Tracker', lvl: 32, two: { crit: 6, move: 8 }, three: { dmgPct: 12, critDmg: 30 }, color: 0xcfe8f5 },
  ],
  mage: [
    { key: 'm1', name: 'Mantle of Sparks', lvl: 12, two: { mpPct: 12 }, three: { dmgPct: 6 }, color: 0x5b4fd6 },
    { key: 'm2', name: "Pyreweaver's Regalia", lvl: 22, two: { mpRegen: 3, crit: 4 }, three: { dmgPct: 10 }, color: 0xc73a2a },
    { key: 'm3', name: 'Glacial Archon', lvl: 32, two: { mpPct: 15, dr: 4 }, three: { dmgPct: 14, crit: 5 }, color: 0x9fd8ff },
  ],
};

// Boss-only blue jewelry
export const BOSS_JEWELS = {
  grimmoss: [
    { slot: 'ring', name: "Barrowlord's Signet", lvl: 14, stats: { end: 10, str: 6 }, buffs: { dr: 4, hpPct: 6 } },
    { slot: 'earring', name: 'Mossgrave Tear', lvl: 14, stats: { int: 10, spr: 6 }, buffs: { mpRegen: 3, crit: 3 } },
  ],
  vulkra: [
    { slot: 'necklace', name: 'Heart of the Forgemother', lvl: 24, stats: { str: 14, int: 14 }, buffs: { dmgPct: 8, critDmg: 15 } },
    { slot: 'ring', name: 'Slagfire Band', lvl: 24, stats: { dex: 16 }, buffs: { atkSpd: 8, crit: 4 } },
  ],
  hollowfrost: [
    { slot: 'necklace', name: 'Crown-Shard of Hollowfrost', lvl: 34, stats: { end: 20, spr: 16 }, buffs: { hpPct: 12, dr: 6 } },
    { slot: 'earring', name: 'Undying Whisper', lvl: 34, stats: { int: 18, dex: 18 }, buffs: { dmgPct: 10, crit: 6 } },
  ],
};

// Enhancement +1..+10 at the Blacksmith
export const ENHANCE = {
  max: 10,
  chance: [1, 0.95, 0.9, 0.8, 0.7, 0.55, 0.45, 0.35, 0.25, 0.15], // to reach +1..+10
  perLevel: 0.07, // +7% weapon damage / armor / stats per +
  dropOnFailFrom: 7, // failing at +7 and up loses one level
  gold: (it) => Math.round((it.lvl * 14 + 30) * (it.plus + 1) * (it.rarity === 'blue' ? 1.6 : 1)),
  shards: (it) => it.plus + 1,
};

export const CONSUMABLES = {
  hp1: { name: 'Minor Healing Draught', icon: '🧪', hp: 60, price: 8, lvl: 1, color: '#ff5a5a' },
  hp2: { name: 'Healing Draught', icon: '🧪', hp: 220, price: 35, lvl: 10, color: '#ff5a5a' },
  hp3: { name: 'Greater Healing Draught', icon: '🧪', hp: 650, price: 110, lvl: 20, color: '#ff5a5a' },
  hp4: { name: 'Superior Healing Draught', icon: '🧪', hp: 1500, price: 280, lvl: 28, color: '#ff5a5a' },
  mp1: { name: 'Minor Mana Tonic', icon: '🫙', mp: 40, price: 8, lvl: 1, color: '#5a8cff' },
  mp2: { name: 'Mana Tonic', icon: '🫙', mp: 150, price: 35, lvl: 10, color: '#5a8cff' },
  mp3: { name: 'Greater Mana Tonic', icon: '🫙', mp: 420, price: 110, lvl: 20, color: '#5a8cff' },
  mp4: { name: 'Superior Mana Tonic', icon: '🫙', mp: 950, price: 280, lvl: 28, color: '#5a8cff' },
  shard: { name: 'Forge Shard', icon: '🔶', price: 0, sell: 6, mat: true, desc: 'Used by the Blacksmith to enhance gear.' },
  recall: { name: 'Hearthstone Scroll', icon: '📜', price: 25, lvl: 1, recall: true, desc: 'Return to Thornwick.' },
};

// Quest items (go in bag, no value)
export const QUEST_ITEMS = {
  twig: { name: 'Charred Twig', icon: '🪵' },
  spore: { name: 'Puffcap Spore', icon: '🍄' },
  ichor: { name: 'Rotgrub Ichor', icon: '🟢' },
  crate: { name: 'Stolen Supply Crate', icon: '📦' },
  feather: { name: 'Harpy Plume', icon: '🪶' },
  scale: { name: 'Ember Scale', icon: '🔥' },
  essence: { name: 'Rime Essence', icon: '💠' },
  pelt: { name: 'Snowmaul Pelt', icon: '🧥' },
  tusk: { name: "Old Tusk's Tusk", icon: '🦷' },
};

// ---------- MONSTERS ----------
// model: blob | quad | biped | shroom | golem | flyer | treant | turtle | drake | spider | yeti
export const MONSTERS = {
  mossback: { name: 'Mossback Snapper', model: 'turtle', color: 0x6b8f3c, accent: 0x9ccc65, scale: 0.9, passive: true },
  puffcap: { name: 'Puffcap', model: 'shroom', color: 0xd9534f, accent: 0xfff3e0, scale: 0.8, passive: true },
  imp: { name: 'Bramble Imp', model: 'biped', color: 0x8d5a2b, accent: 0x4caf50, scale: 0.75, horns: true },
  boar: { name: 'Bristleback Boar', model: 'quad', color: 0x6d4c41, accent: 0xefebe9, scale: 1.0, tusks: true },
  oldtusk: { name: 'Old Tusk', model: 'quad', color: 0x4e342e, accent: 0xfff8e1, scale: 1.7, tusks: true, elite: true },
  wolf: { name: 'Gloamwolf', model: 'quad', color: 0x3c3f58, accent: 0x9fa8da, scale: 1.0, ears: true, glow: 0x80d8ff },
  grub: { name: 'Rotgrub', model: 'blob', color: 0x8bc34a, accent: 0x33691e, scale: 0.9, segments: true },
  sapling: { name: 'Hollow Sapling', model: 'treant', color: 0x5d4037, accent: 0x2e7d32, scale: 1.1 },
  bandit: { name: 'Duskblade Bandit', model: 'biped', color: 0x37474f, accent: 0x8e24aa, scale: 1.0, hood: true, blade: true },
  skeleton: { name: 'Barrow Revenant', model: 'biped', color: 0xd7ccc8, accent: 0x76ff03, scale: 1.0, bones: true, blade: true },
  crawler: { name: 'Grave Crawler', model: 'spider', color: 0x424242, accent: 0x76ff03, scale: 1.0 },
  wisp: { name: 'Barrow Wisp', model: 'flyer', color: 0x69f0ae, accent: 0xb9f6ca, scale: 0.8, ranged: true, glow: 0x69f0ae },
  grimmoss: { name: 'Grimmoss the Barrowlord', model: 'treant', color: 0x33402a, accent: 0x76ff03, scale: 1.8, boss: true, glow: 0x76ff03 },
  cgolem: { name: 'Cinder Golem', model: 'golem', color: 0x4e342e, accent: 0xff6d00, scale: 1.2, glow: 0xff6d00 },
  harpy: { name: 'Crag Harpy', model: 'flyer', color: 0x8d6e63, accent: 0xffcc80, scale: 1.0, wings: true },
  gnoll: { name: 'Ashfang Gnoll', model: 'biped', color: 0x795548, accent: 0xff7043, scale: 1.15, ears: true, blade: true },
  whelp: { name: 'Ember Whelp', model: 'drake', color: 0xbf360c, accent: 0xffab40, scale: 0.9, ranged: true },
  thrall: { name: 'Forge Thrall', model: 'biped', color: 0x3e2723, accent: 0xff9100, scale: 1.1, blade: true, glow: 0xff9100 },
  hound: { name: 'Magma Hound', model: 'quad', color: 0x212121, accent: 0xff3d00, scale: 1.1, glow: 0xff3d00, ears: true },
  slag: { name: 'Slag Golem', model: 'golem', color: 0x37302b, accent: 0xffab00, scale: 1.5, glow: 0xffab00 },
  vulkra: { name: 'Vulkra the Forgemother', model: 'golem', color: 0x2b1d17, accent: 0xff3d00, scale: 2.0, boss: true, glow: 0xff3d00 },
  gspider: { name: 'Glacier Spider', model: 'spider', color: 0xb3e5fc, accent: 0x01579b, scale: 1.2 },
  wraith: { name: 'Rime Wraith', model: 'flyer', color: 0x90caf9, accent: 0xe3f2fd, scale: 1.1, ranged: true, glow: 0x80d8ff },
  troll: { name: 'Frost Troll', model: 'yeti', color: 0x5c8a9e, accent: 0xe0f7fa, scale: 1.4, tusks: true },
  yeti: { name: 'Snowmaul', model: 'yeti', color: 0xeceff1, accent: 0x546e7a, scale: 1.6 },
  fknight: { name: 'Frostbound Knight', model: 'biped', color: 0x546e7a, accent: 0x80d8ff, scale: 1.2, blade: true, helm: true, glow: 0x80d8ff },
  wyrm: { name: 'Ice Wyrmling', model: 'drake', color: 0x4fc3f7, accent: 0xe1f5fe, scale: 1.1, ranged: true },
  shade: { name: 'Sepulcher Shade', model: 'flyer', color: 0x263238, accent: 0x80d8ff, scale: 1.1, glow: 0x80d8ff },
  hollowfrost: { name: 'Hollowfrost the Undying', model: 'biped', color: 0x37474f, accent: 0x84ffff, scale: 2.2, boss: true, blade: true, helm: true, glow: 0x84ffff },
};

// ---------- ZONES ----------
// spawns: [monsterKey, minLv, maxLv, count, cx, cz, radius]
export const ZONES = {
  town: {
    name: 'Thornwick Village', kind: 'town', size: 130, safe: true, lvl: '1+',
    sky: 0x9fd3ff, fog: 0xbfe3ff, ground: [0x6fae4c, 0x8cc063, 0xb59a6a], seed: 3,
    spawn: [0, 8],
    portals: [{ to: 'greenmoor', x: 50, z: 0, label: 'Greenmoor Fields' }, { to: 'warfront', x: 0, z: -50, label: 'The Warfront (PvP)' }],
    npcs: [
      { id: 'maren', x: 0, z: -12 }, { id: 'roderic', x: 10, z: -4 }, { id: 'lissa', x: -16, z: 6 },
      { id: 'torvald', x: 18, z: 10 }, { id: 'senna', x: 18, z: 20 }, { id: 'pim', x: -16, z: -10 }, { id: 'odo', x: -6, z: 22 },
    ],
  },
  greenmoor: {
    name: 'Greenmoor Fields', kind: 'field', size: 240, lvl: '1–9',
    sky: 0xa7d8ff, fog: 0xc8e8ff, ground: [0x5f9e3f, 0x7dbb4f, 0x9c8a52], seed: 11,
    spawn: [-90, 0],
    portals: [{ to: 'town', x: -102, z: 0, label: 'Thornwick Village' }, { to: 'duskwood', x: 102, z: 40, label: 'Duskwood Hollow', lvl: 8 }],
    npcs: [{ id: 'hale', x: -80, z: 10 }],
    spawns: [
      ['mossback', 1, 3, 9, -60, -20, 26], ['puffcap', 2, 4, 9, -55, 45, 24], ['imp', 4, 7, 10, 10, -50, 30],
      ['boar', 5, 8, 10, 40, 40, 32], ['puffcap', 3, 5, 5, 5, 20, 18], ['imp', 6, 8, 7, 70, -40, 22],
    ],
    elites: [['oldtusk', 10, 85, 70, 300]], // key, lvl, x, z, respawn s
  },
  duskwood: {
    name: 'Duskwood Hollow', kind: 'field', size: 240, lvl: '8–17',
    sky: 0x4a5a7a, fog: 0x3b4a5e, ground: [0x2f4a2c, 0x3e5e34, 0x4a3f32], seed: 23, dark: true,
    spawn: [-90, -30],
    portals: [{ to: 'greenmoor', x: -102, z: -40, label: 'Greenmoor Fields' }, { to: 'barrow', x: 60, z: -92, label: 'Mossgrave Barrow (Dungeon)', lvl: 11 }, { to: 'ashen', x: 102, z: 50, label: 'Ashen Crags', lvl: 17 }],
    npcs: [{ id: 'sylwen', x: -80, z: -22 }],
    spawns: [
      ['wolf', 8, 11, 10, -50, 30, 28], ['grub', 9, 12, 10, -30, -60, 26], ['sapling', 11, 14, 10, 30, 10, 30],
      ['bandit', 13, 16, 12, 60, 60, 30], ['wolf', 12, 15, 6, 80, -20, 20],
    ],
  },
  barrow: {
    name: 'Mossgrave Barrow', kind: 'dungeon', lvl: '11–15', sky: 0x0d1410, fog: 0x13201a, ground: [0x2a3326, 0x39412f, 0x232a1f], seed: 5,
    spawn: [0, 0], exitTo: 'duskwood', exitAt: [60, -84],
    rooms: [[0, 0, 9], [0, 34, 11], [-28, 60, 11], [6, 90, 12], [40, 70, 10], [44, 112, 16]],
    mobs: [['skeleton', 12, 13, 1], ['crawler', 12, 13, 2], ['skeleton', 13, 14, 3], ['wisp', 13, 14, 3], ['crawler', 13, 14, 4], ['skeleton', 14, 15, 4]],
    perRoom: 5, boss: { key: 'grimmoss', lvl: 16, room: 5 }, setTier: 0,
  },
  ashen: {
    name: 'Ashen Crags', kind: 'field', size: 240, lvl: '17–26',
    sky: 0x8a5a4a, fog: 0x6e4a40, ground: [0x4a3a34, 0x5e4a3e, 0x2e2622], seed: 37, lava: true,
    spawn: [-90, 40],
    portals: [{ to: 'duskwood', x: -102, z: 50, label: 'Duskwood Hollow' }, { to: 'forge', x: 20, z: 94, label: 'Cinderdeep Forge (Dungeon)', lvl: 21 }, { to: 'frostveil', x: 102, z: -60, label: 'Frostveil Reach', lvl: 26 }],
    npcs: [{ id: 'brann', x: -80, z: 48 }],
    spawns: [
      ['cgolem', 17, 20, 10, -50, -10, 28], ['harpy', 18, 22, 10, -20, -70, 28], ['gnoll', 20, 24, 12, 40, -10, 30],
      ['whelp', 22, 26, 10, 60, 60, 26], ['gnoll', 23, 26, 6, 90, -60, 18],
    ],
  },
  forge: {
    name: 'Cinderdeep Forge', kind: 'dungeon', lvl: '21–25', sky: 0x1a0a06, fog: 0x2a120a, ground: [0x3a2620, 0x4a2e22, 0x2a1a14], seed: 9, lava: true,
    spawn: [0, 0], exitTo: 'ashen', exitAt: [20, 86],
    rooms: [[0, 0, 9], [30, 20, 11], [30, 56, 12], [-4, 80, 11], [-36, 60, 11], [-30, 108, 17]],
    mobs: [['thrall', 22, 23, 1], ['hound', 22, 23, 2], ['slag', 23, 24, 2], ['thrall', 23, 24, 3], ['hound', 24, 25, 4], ['slag', 24, 25, 4]],
    perRoom: 5, boss: { key: 'vulkra', lvl: 26, room: 5 }, setTier: 1,
  },
  frostveil: {
    name: 'Frostveil Reach', kind: 'field', size: 240, lvl: '26–35',
    sky: 0xcfe6f5, fog: 0xe3f0f8, ground: [0xc9d8e2, 0xe6eef4, 0x8fa6b6], seed: 51, snow: true,
    spawn: [-90, -50],
    portals: [{ to: 'ashen', x: -102, z: -60, label: 'Ashen Crags' }, { to: 'sepulcher', x: 90, z: 90, label: 'The Frozen Sepulcher (Dungeon)', lvl: 31 }],
    npcs: [{ id: 'ylva', x: -80, z: -42 }],
    spawns: [
      ['gspider', 26, 29, 10, -50, 20, 28], ['wraith', 27, 31, 10, -10, -60, 28], ['troll', 29, 33, 10, 40, 0, 30],
      ['yeti', 31, 35, 10, 60, 60, 26], ['wraith', 32, 35, 6, 90, -50, 20],
    ],
  },
  sepulcher: {
    name: 'The Frozen Sepulcher', kind: 'dungeon', lvl: '31–35', sky: 0x0a1420, fog: 0x10223a, ground: [0x6a8aa0, 0x8aa8bc, 0x4a6a80], seed: 13,
    spawn: [0, 0], exitTo: 'frostveil', exitAt: [84, 84],
    rooms: [[0, 0, 9], [-26, 26, 11], [-20, 62, 12], [14, 84, 11], [46, 64, 11], [50, 112, 17]],
    mobs: [['fknight', 32, 33, 1], ['shade', 32, 33, 2], ['wyrm', 33, 34, 2], ['fknight', 33, 34, 3], ['shade', 34, 35, 4], ['wyrm', 34, 35, 4]],
    perRoom: 5, boss: { key: 'hollowfrost', lvl: 37, room: 5 }, setTier: 2,
  },
  warfront: {
    name: 'The Warfront', kind: 'pvp', size: 200, lvl: '10+', pvp: true,
    sky: 0xb08a6a, fog: 0x9a7a62, ground: [0x7a6a4a, 0x8e7a52, 0x5e4e3a], seed: 77,
    spawn: [0, 76],
    portals: [{ to: 'town', x: 0, z: 86, label: 'Thornwick Village' }],
    npcs: [{ id: 'kade', x: 10, z: 72 }],
    rivals: 8,
  },
};
export const BOSS_RESPAWN = [15 * 60, 20 * 60]; // seconds (random in range)

// ---------- NPCs ----------
// services: quests, potions, gear, sell, enhance, storage, travel, heal, jewels, honor
export const NPCS = {
  maren: { name: 'Elder Maren', title: 'Village Elder', look: { robe: 0x5d4a8a, hair: 0xdddddd, beard: true }, services: ['quests'], greet: 'The ember beneath Embervale stirs again, child. I fear what wakes with it.' },
  roderic: { name: 'Captain Roderic', title: 'Guard Captain', look: { robe: 0x3a5a8a, armor: true, hair: 0x5a3a20 }, services: ['quests'], greet: 'Keep your blade sharp. The roads are not what they were.' },
  lissa: { name: 'Healer Lissa', title: 'Healer', look: { robe: 0xf5f5f5, hair: 0xe0b060, trim: 0x4caf50 }, services: ['heal', 'potions'], greet: 'Hurt? Sit. Drink. Then go get hurt somewhere else.' },
  torvald: { name: 'Torvald Ironhand', title: 'Blacksmith', look: { robe: 0x5a3a2a, apron: true, hair: 0x8a2a1a, beard: true }, services: ['gear', 'sell', 'enhance'], greet: 'Buy, sell, or put it on the anvil. I don\'t do small talk.' },
  senna: { name: 'Senna Glimmerwright', title: 'Jeweler', look: { robe: 0x7a2a6a, hair: 0x1a1a1a, trim: 0xffd54f }, services: ['jewels', 'sell'], greet: 'Rings, earrings, necklaces. Pretty things that keep you alive.' },
  pim: { name: 'Pim Ledgerbottom', title: 'Storage Keeper', look: { robe: 0x6a5a3a, hair: 0x9a7a4a, short: true }, services: ['storage'], greet: 'Your vault is safe with me. Mostly. Definitely.' },
  odo: { name: 'Odo the Wayfinder', title: 'Wayfinder', look: { robe: 0x2a6a6a, hair: 0xbbbbbb, hat: true }, services: ['travel'], greet: 'Been somewhere once? I can send you back in a blink. For a fee.' },
  hale: { name: 'Farmer Hale', title: 'Greenmoor Farmer', look: { robe: 0x8a6a3a, hair: 0x6a4a2a, hat: true }, services: ['quests', 'potions'], greet: 'Them critters have gone mad, I tell you. Mad!' },
  sylwen: { name: 'Ranger Sylwen', title: 'Duskwood Warden', look: { robe: 0x2e5a2e, hair: 0xd0d0a0, hood: true }, services: ['quests', 'potions'], greet: 'Quiet. The wood is listening.' },
  brann: { name: 'Quartermaster Brann', title: 'Crags Outpost', look: { robe: 0x6a3a1a, armor: true, hair: 0x2a2a2a, beard: true }, services: ['quests', 'potions'], greet: 'Supplies are thin and the gnolls are thick. Help out.' },
  ylva: { name: 'Seer Ylva', title: 'Frostveil Seer', look: { robe: 0xbfe0f0, hair: 0xffffff, hood: true }, services: ['quests', 'potions'], greet: 'I saw you coming. I always do. It is very tiring.' },
  kade: { name: 'Marshal Kade', title: 'Warfront Marshal', look: { robe: 0x8a1a1a, armor: true, hair: 0x1a1a1a }, services: ['quests', 'honor', 'potions'], greet: 'Out here, nobody is your friend. Earn Honor, spend it with me.' },
};

// Warfront honor shop: blue accessories
export const HONOR_SHOP = [
  { slot: 'ring', name: "Gladiator's Band", lvl: 10, cost: 60, stats: { str: 6, dex: 6 }, buffs: { dmgPct: 4 } },
  { slot: 'earring', name: "Duelist's Stud", lvl: 10, cost: 60, stats: { int: 6, spr: 6 }, buffs: { crit: 3 } },
  { slot: 'necklace', name: "Warlord's Torc", lvl: 20, cost: 160, stats: { end: 12, str: 8, int: 8 }, buffs: { dr: 4, hpPct: 5 } },
  { slot: 'ring', name: "Conqueror's Seal", lvl: 30, cost: 320, stats: { str: 12, dex: 12, int: 12 }, buffs: { dmgPct: 7, critDmg: 15 } },
];

export const RIVAL_NAMES = ['Kaelthorn', 'Vexa', 'Brightsteel', 'Mordrake', 'Lyssandra', 'Grimjaw', 'Fennick', 'Ashvane', 'Tovric', 'Sable', 'Drevin', 'Nyx', 'Quillon', 'Rhoswen', 'Jorund', 'Elowen'];

// ---------- QUESTS ----------
// obj: {t:'kill', m:key, n} | {t:'collect', i:itemKey, n, from:[keys], chance} | {t:'talk', npc} | {t:'boss', m:key} | {t:'rival', n}
// reward: {xp, gold, item:{slot, rarity}} (item level = quest level) | {pots:{hp1:5}}
export const QUESTS = {
  // Main story — "The Ember Wakes"
  m1: { main: true, name: 'A Stranger in Thornwick', giver: 'maren', lvl: 1, obj: [{ t: 'talk', npc: 'roderic' }], text: 'Captain Roderic needs every sword he can get. Go and introduce yourself.', done: 'You came. Good. Maren says you have a spark about you.', reward: { xp: 120, gold: 20, pots: { hp1: 5, mp1: 5 } } },
  m2: { main: true, name: 'Ashes on the Wind', giver: 'roderic', lvl: 3, pre: 'm1', obj: [{ t: 'kill', m: 'imp', n: 8 }, { t: 'collect', i: 'twig', n: 4, from: ['imp'], chance: 0.45 }], text: 'Bramble Imps in Greenmoor are carrying burnt twigs. Nothing burns in Greenmoor. Find out why.', done: 'Charred... and warm still. Take these to the Elder. No, wait, I\'ll tell her. You keep fighting.', reward: { xp: 900, gold: 80, item: { slot: 'weapon', rarity: 'green' } } },
  m3: { main: true, name: 'Whispers in Duskwood', giver: 'maren', lvl: 8, pre: 'm2', obj: [{ t: 'talk', npc: 'sylwen' }], text: 'The trees of Duskwood have gone hollow. Find Ranger Sylwen at her camp.', done: 'Maren sent you? Then she is more worried than she lets on.', reward: { xp: 1500, gold: 60 } },
  m4: { main: true, name: 'The Barrow Stirs', giver: 'sylwen', lvl: 12, pre: 'm3', obj: [{ t: 'boss', m: 'grimmoss' }], text: 'Something old wears the Barrowlord\'s crown in Mossgrave Barrow. Put it back in the ground.', done: 'It held an ember shard in its chest. Take it to Maren. Quickly.', reward: { xp: 9000, gold: 400, item: { slot: 'helmet', rarity: 'green' } } },
  m5: { main: true, name: 'The Ember Shard', giver: 'sylwen', lvl: 14, pre: 'm4', obj: [{ t: 'talk', npc: 'maren' }], text: 'Bring the ember shard back to Elder Maren in Thornwick.', done: 'One of seven. If the others wake... Go to the Crags. Brann will know more.', reward: { xp: 4000, gold: 150 } },
  m6: { main: true, name: 'Mother of the Forge', giver: 'brann', lvl: 22, pre: 'm5', obj: [{ t: 'boss', m: 'vulkra' }], text: 'The old dwarven forge is burning again, and it\'s not dwarves stoking it. Put out Vulkra.', done: 'Another shard. Burning hot. The cold north is next, Seer Ylva has seen it.', reward: { xp: 40000, gold: 1200, item: { slot: 'necklace', rarity: 'green' } } },
  m7: { main: true, name: 'A Cold Heart', giver: 'ylva', lvl: 27, pre: 'm6', obj: [{ t: 'collect', i: 'essence', n: 8, from: ['wraith'], chance: 0.4 }], text: 'The wraiths carry pieces of a frozen heart. Bring me their essence and I will see where it leads.', done: 'The Sepulcher. Of course. He never stayed dead.', reward: { xp: 60000, gold: 1500 } },
  m8: { main: true, name: 'The Undying', giver: 'ylva', lvl: 32, pre: 'm7', obj: [{ t: 'boss', m: 'hollowfrost' }], text: 'Hollowfrost guards the third shard in the Frozen Sepulcher. End him. Again.', done: 'Three shards. Return to Maren. Embervale owes you more than it can pay.', reward: { xp: 150000, gold: 4000, item: { slot: 'earring', rarity: 'green' } } },
  m9: { main: true, name: 'Embers Endure', giver: 'ylva', lvl: 33, pre: 'm8', obj: [{ t: 'talk', npc: 'maren' }], text: 'Bring the three shards home to Elder Maren.', done: 'Three of seven. Rest, hero. The rest of the story waits for us beyond the mountains. (Chapter 2 coming soon!)', reward: { xp: 50000, gold: 2500 } },

  // Thornwick
  r1: { name: 'Pest Control', giver: 'roderic', lvl: 1, obj: [{ t: 'kill', m: 'puffcap', n: 8 }], text: 'Puffcaps keep creeping toward the village. Stomp eight of them in Greenmoor.', done: 'Smells like mushrooms out there now. Better than smelling like Puffcap.', reward: { xp: 220, gold: 25, item: { slot: 'boots', rarity: 'white' } } },
  r2: { name: 'Blood on the Warfront', giver: 'roderic', lvl: 10, obj: [{ t: 'rival', n: 5 }], text: 'Rival adventurers are holding the Warfront. Defeat five of them and show them Thornwick bites back.', done: 'Ha! Marshal Kade will be pleased. So am I.', reward: { xp: 4000, gold: 300 } },
  // Greenmoor
  g1: { name: 'Snapped Fences', giver: 'hale', lvl: 1, obj: [{ t: 'kill', m: 'mossback', n: 10 }], text: 'Mossbacks are chewing through my fences. Ten of \'em, that should send a message.', done: 'Fences\'ll hold now. Here, for your trouble.', reward: { xp: 260, gold: 30, item: { slot: 'pants', rarity: 'white' } } },
  g2: { name: 'Spore Season', giver: 'hale', lvl: 2, obj: [{ t: 'collect', i: 'spore', n: 6, from: ['puffcap'], chance: 0.5 }], text: 'My wife makes a tonic from Puffcap spores. Fetch me six.', done: 'She\'ll be thrilled. I\'ll be... drinking it, I suppose.', reward: { xp: 380, gold: 30, pots: { hp1: 5 } } },
  g3: { name: 'Bristle Trouble', giver: 'hale', lvl: 5, obj: [{ t: 'kill', m: 'boar', n: 12 }], text: 'Boars trampled the east field. Twelve should do.', done: 'Bacon for a month! You\'ve earned this.', reward: { xp: 1100, gold: 70, item: { slot: 'top', rarity: 'green' } } },
  g4: { name: 'The Old Tusk', giver: 'hale', lvl: 8, obj: [{ t: 'collect', i: 'tusk', n: 1, from: ['oldtusk'], chance: 1 }], text: 'There\'s a monster boar in the far east. Old Tusk. Bring me his tusk.', done: 'By the soil... that\'s HIM. Take my old ring. It\'s lucky. Mostly.', reward: { xp: 2200, gold: 150, item: { slot: 'ring', rarity: 'green' } } },
  gb: { name: 'Greenmoor Bounty', giver: 'hale', lvl: 4, repeat: true, obj: [{ t: 'kill', m: '*', n: 25 }], text: 'Thin out anything in Greenmoor. Twenty-five, any kind. I\'ll pay every time.', done: 'Same time tomorrow? Or now. Now\'s fine.', reward: { xp: 900, gold: 60 } },
  // Duskwood
  d1: { name: 'Eyes in the Dark', giver: 'sylwen', lvl: 8, obj: [{ t: 'kill', m: 'wolf', n: 12 }], text: 'Gloamwolves hunt in packs here. Thin them out.', done: 'The howling has softened. Thank you.', reward: { xp: 3000, gold: 120, item: { slot: 'boots', rarity: 'green' } } },
  d2: { name: 'Rotten to the Core', giver: 'sylwen', lvl: 9, obj: [{ t: 'collect', i: 'ichor', n: 8, from: ['grub'], chance: 0.45 }], text: 'Rotgrub ichor tells me how sick the soil is. Bring me eight vials.', done: 'Worse than I feared. The rot comes from the Barrow.', reward: { xp: 3600, gold: 130, pots: { hp2: 4, mp2: 4 } } },
  d3: { name: 'Hollow Hearts', giver: 'sylwen', lvl: 11, obj: [{ t: 'kill', m: 'sapling', n: 12 }], text: 'The saplings walk now. They should not. Lay them to rest.', done: 'Thank you. They are only trees again.', reward: { xp: 5200, gold: 180, item: { slot: 'pants', rarity: 'green' } } },
  d4: { name: 'Highway Robbery', giver: 'sylwen', lvl: 13, obj: [{ t: 'kill', m: 'bandit', n: 12 }, { t: 'collect', i: 'crate', n: 5, from: ['bandit'], chance: 0.4 }], text: 'Duskblade bandits raid our supply carts. Take back the crates.', done: 'Supplies! You\'re a better ranger than half my rangers.', reward: { xp: 7800, gold: 260, item: { slot: 'top', rarity: 'green' } } },
  db: { name: 'Duskwood Bounty', giver: 'sylwen', lvl: 10, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Keep the wood safe. Thirty kills, any creature.', done: 'The wood thanks you, in its quiet way.', reward: { xp: 4500, gold: 160 } },
  // Ashen Crags
  a1: { name: 'Cooling Off', giver: 'brann', lvl: 17, obj: [{ t: 'kill', m: 'cgolem', n: 12 }], text: 'Cinder Golems keep rolling into camp. Break twelve.', done: 'Good. My tent was on fire. It is less on fire now.', reward: { xp: 14000, gold: 400, item: { slot: 'helmet', rarity: 'green' } } },
  a2: { name: 'Feathers and Fury', giver: 'brann', lvl: 18, obj: [{ t: 'collect', i: 'feather', n: 8, from: ['harpy'], chance: 0.45 }], text: 'Harpy plumes make fine fletching. Bring eight.', done: 'Lovely. The archers will stop whining for a day.', reward: { xp: 15000, gold: 420, pots: { hp3: 4, mp3: 4 } } },
  a3: { name: 'The Ashfang Pack', giver: 'brann', lvl: 20, obj: [{ t: 'kill', m: 'gnoll', n: 15 }], text: 'The gnolls are massing. Break the pack before it breaks us.', done: 'That\'ll make them think twice. Gnolls rarely think once.', reward: { xp: 22000, gold: 560, item: { slot: 'weapon', rarity: 'green' } } },
  a4: { name: 'Scales of Flame', giver: 'brann', lvl: 22, obj: [{ t: 'collect', i: 'scale', n: 8, from: ['whelp'], chance: 0.4 }], text: 'Ember Whelp scales stay hot for years. The smiths want them.', done: 'Careful, they\'re... yes, they\'re hot. Told you.', reward: { xp: 26000, gold: 620, item: { slot: 'earring', rarity: 'green' } } },
  ab: { name: 'Crags Bounty', giver: 'brann', lvl: 18, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Thirty kills in the Crags. Standing order.', done: 'Paid in full. Go again.', reward: { xp: 16000, gold: 400 } },
  // Frostveil
  f1: { name: 'Webs of Ice', giver: 'ylva', lvl: 26, obj: [{ t: 'kill', m: 'gspider', n: 14 }], text: 'The glacier spiders spin traps across the pass. Clear them.', done: 'The pass is open. I saw that it would be.', reward: { xp: 50000, gold: 1100, item: { slot: 'boots', rarity: 'green' } } },
  f2: { name: 'Troll Toll', giver: 'ylva', lvl: 29, obj: [{ t: 'kill', m: 'troll', n: 12 }], text: 'Frost trolls demand a toll from travellers. Pay them in steel.', done: 'They will not charge anyone again.', reward: { xp: 62000, gold: 1300, item: { slot: 'ring', rarity: 'green' } } },
  f3: { name: 'Pelts for the Cold', giver: 'ylva', lvl: 31, obj: [{ t: 'collect', i: 'pelt', n: 8, from: ['yeti'], chance: 0.4 }], text: 'Bring me Snowmaul pelts. The village children are cold.', done: 'Warm children, happy seer. Thank you.', reward: { xp: 70000, gold: 1500, item: { slot: 'top', rarity: 'green' } } },
  fb: { name: 'Frostveil Bounty', giver: 'ylva', lvl: 27, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Thirty kills in Frostveil. The cold never ends, neither does this job.', done: 'Again tomorrow. And the day after.', reward: { xp: 45000, gold: 900 } },
  // Warfront
  w1: { name: 'Honor Bound', giver: 'kade', lvl: 10, repeat: true, obj: [{ t: 'rival', n: 3 }], text: 'Defeat three rivals on the Warfront.', done: 'Not bad. Here\'s your Honor.', reward: { xp: 2500, gold: 120, honor: 25 } },
};
