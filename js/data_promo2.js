// Embervale Online — second class promotion (Lv 50 cap, promoted at Lv 51). Original names and designs.
// Each class picks one of two permanent paths at the end of its questline (s.promo = 2, s.promoPath2 = path key).
// Path skills (tier 9, promo: 2, path: key) are pushed into SKILL_TREES by data.js before SKILLS is built.
// The final quest is the Trial of the Mirror: a manual duel against a clone of the hero (objective {t:'mirror'}, game.js).

// ---------- the eight paths (bonus/buffs replace promotion 1's: a modest step above it) ----------
export const PROMO2 = {
  fighter: { trainer: 'dorn', questId: 'p2f4', paths: [
    { key: 'warlord', name: 'Warlord', icon: '⚔️', color: 0xff6a3a, bonus: { str: 18, end: 12, dex: 8 }, buffs: { hpPct: 5, dmgPct: 4 }, desc: 'A battlefield commander: wider cleaves, war cries that drive the blade deeper, roars that break armor.' },
    { key: 'bastion', name: 'Bastion', icon: '🏰', color: 0x6aa8ff, bonus: { str: 12, end: 20, dex: 6 }, buffs: { hpPct: 9, dr: 3 }, desc: 'A living fortress: great barriers, taunts that hold a whole pack, and armor that shrugs off the worst.' },
  ] },
  cleric: { trainer: 'seraphine', questId: 'p2c4', paths: [
    { key: 'templar', name: 'Templar', icon: '🗡️', color: 0xffc84a, bonus: { str: 16, end: 12, spr: 10 }, buffs: { hpPct: 5, dmgPct: 4 }, desc: 'Holy steel in the front line: radiant verdicts, burning brands and the zeal to keep swinging.' },
    { key: 'sanctifier', name: 'Sanctifier', icon: '🕯️', color: 0x9affc8, bonus: { str: 8, end: 12, spr: 18 }, buffs: { hpPct: 6, mpPct: 8, hpRegen: 6 }, desc: 'Keeper of the light: deep heals, hallowed wards and blessings that carry a whole party.' },
  ] },
  archer: { trainer: 'ysra', questId: 'p2a4', paths: [
    { key: 'windrunner', name: 'Windrunner', icon: '🌬️', color: 0x9affe0, bonus: { str: 10, dex: 18, end: 6 }, buffs: { crit: 3, move: 6 }, desc: 'Never where the enemy aims: multi-shot volleys, slipstream dodges and arrow cyclones.' },
    { key: 'deadeye', name: 'Deadeye Marshal', icon: '🎯', color: 0xffd27a, bonus: { str: 12, dex: 16, end: 6 }, buffs: { crit: 4, critDmg: 8 }, desc: 'One shot, one verdict: marks that never miss, executions of the wounded, a steadier hand.' },
  ] },
  mage: { trainer: 'quell', questId: 'p2m4', paths: [
    { key: 'archmage', name: 'Archmage', icon: '🌋', color: 0xff8a3a, bonus: { int: 20, spr: 10, end: 6 }, buffs: { mpPct: 8, dmgPct: 3 }, desc: 'The elements at full burst: cataclysms from the sky, frostfire bolts and rifts that tear the ground open.' },
    { key: 'voidcaller', name: 'Voidcaller', icon: '🕳️', color: 0xb06aff, bonus: { int: 16, spr: 12, end: 8 }, buffs: { mpPct: 8, mpRegen: 4 }, desc: 'Whispers from the dark between stars: void blights, withering hexes and a familiar of hungry shadow.' },
  ] },
};
export const promo2Path = (cls, key) => PROMO2[cls]?.paths.find((p) => p.key === key) || null;

// ---------- path skills (tier 9: Lv 51 / 53 / 55). Only existing skill kinds and r-fields. ----------
const P2 = (o) => ({ tier: 9, promo: 2, ...o });
export const SKILLS_P2 = {
  fighter: [
    P2({ id: 'f_wl_warcry', path: 'warlord', name: 'Warcry of the Host', icon: '📯', branch: 'wl', reqLvl: 51, req: ['f_glad_frenzy'], kind: 'buff', cd: 50, r: { 'buff.dmg': [0.15, 0.03], 'buff.crit': [5, 1.5], dur: [12, 1], mp: [48, 5] }, desc: 'A war cry that shakes the field: +{buff.dmg%} damage and +{buff.crit}% critical chance for {dur}s.' }),
    P2({ id: 'f_wl_ravage', path: 'warlord', name: 'Ravaging Arc', icon: '🌀', branch: 'wl', reqLvl: 53, req: ['f_wl_warcry'], kind: 'aoeSelf', radius: 7, ticks: 2, spin: true, cd: 16, dotType: 'bleed', dotDur: 6, r: { mult: [2.0, 0.22], dot: [0.3, 0.05], mp: [52, 6] }, desc: 'Two great sweeps: {mult%} each to foes within {radius}m; they bleed {dot%}/s for {dotDur}s.' }),
    P2({ id: 'f_wl_sunder', path: 'warlord', name: 'Sundering Roar', icon: '🦁', branch: 'wm', reqLvl: 55, req: ['f_wl_ravage'], kind: 'cone', range: 9, maxTargets: 10, cd: 20, brkDur: 10, r: { mult: [2.6, 0.28], brk: [0.18, 0.03], stun: [0.8, 0.1], mp: [56, 6] }, desc: 'A roar with steel behind it: {mult%} to foes in front, stun {stun}s, and they take {brk%} more damage for {brkDur}s.' }),
    P2({ id: 'f_bs_aegis', path: 'bastion', name: 'Bastion Aegis', icon: '🛡️', branch: 'gd', reqLvl: 51, req: ['f_glad_frenzy'], kind: 'shield', dur: 12, cd: 40, r: { pct: [0.28, 0.04], heal: [0.05, 0.01], mp: [44, 5] }, desc: 'Raise the walls: a barrier absorbs damage equal to {pct%} of max HP for {dur}s and heals {heal%}.' }),
    P2({ id: 'f_bs_provoke', path: 'bastion', name: 'Iron Provocation', icon: '📣', branch: 'gd', reqLvl: 53, req: ['f_bs_aegis'], kind: 'taunt', radius: 10, cd: 14, weakDur: 10, r: { weaken: [0.2, 0.03], mp: [30, 4] }, desc: 'Every foe within {radius}m must face you, and deals {weaken%} less damage for {weakDur}s.' }),
    P2({ id: 'f_bs_unbroken', path: 'bastion', name: 'Unbroken Line', icon: '🧱', branch: 'gd', reqLvl: 55, req: ['f_bs_provoke'], kind: 'passive', r: { 'pas.dr': [3, 1], 'pas.hpPct': [5, 2], 'pas.defPct': [4, 2] }, desc: 'Passive: {pas.dr}% damage reduction, +{pas.hpPct}% max HP, +{pas.defPct}% defense.' }),
  ],
  cleric: [
    P2({ id: 'c_tp_verdict', path: 'templar', name: 'Sunsteel Verdict', icon: '⚖️', branch: 'holy', reqLvl: 51, req: ['c_pal_hammer'], kind: 'single', range: 4, cd: 12, r: { mult: [3.8, 0.4], stun: [1.0, 0.1], mp: [40, 5] }, desc: 'Pass judgement with the blade: {mult%} and stun {stun}s.' }),
    P2({ id: 'c_tp_zeal', path: 'templar', name: "Crusader's Zeal", icon: '🔥', branch: 'holy', reqLvl: 53, req: ['c_tp_verdict'], kind: 'buff', cd: 45, r: { 'buff.dmg': [0.14, 0.03], 'buff.dr': [0.08, 0.02], dur: [12, 1], mp: [44, 5] }, desc: 'Burning faith: +{buff.dmg%} damage and {buff.dr%} less damage taken for {dur}s.' }),
    P2({ id: 'c_tp_brand', path: 'templar', name: 'Searing Brand', icon: '✴️', branch: 'judge', reqLvl: 55, req: ['c_tp_zeal'], kind: 'aoeSelf', radius: 5.5, ticks: 2, cd: 18, dotType: 'burn', dotDur: 6, r: { mult: [1.6, 0.18], dot: [0.3, 0.05], mp: [50, 6] }, desc: 'Brand the ground in light: 2 bursts of {mult%} within {radius}m; foes burn {dot%}/s.' }),
    P2({ id: 'c_sn_grace', path: 'sanctifier', name: 'Wellspring of Grace', icon: '⛲', branch: 'mercy', reqLvl: 51, req: ['c_pal_hammer'], kind: 'heal', cd: 20, hotDur: 10, r: { pct: [0.3, 0.05], hot: [0.03, 0.006], mp: [40, 5] }, desc: 'Heal {pct%} of max HP now, then {hot%} per second for {hotDur}s.' }),
    P2({ id: 'c_sn_ward', path: 'sanctifier', name: 'Hallowed Ward', icon: '🔆', branch: 'mercy', reqLvl: 53, req: ['c_sn_grace'], kind: 'shield', dur: 12, cd: 40, r: { pct: [0.3, 0.05], heal: [0.12, 0.02], mp: [46, 5] }, desc: 'A ward of light absorbs damage equal to {pct%} of max HP for {dur}s and heals {heal%}.' }),
    P2({ id: 'c_sn_litany', path: 'sanctifier', name: 'Litany of Light', icon: '📜', branch: 'mercy', reqLvl: 55, req: ['c_sn_ward'], kind: 'passive', r: { 'pas.healPct': [8, 3], 'pas.hpRegen': [6, 3], 'pas.mpRegen': [3, 2] }, desc: 'Passive: +{pas.healPct}% healing, +{pas.hpRegen} HP/s and +{pas.mpRegen} MP/s.' }),
  ],
  archer: [
    P2({ id: 'a_wr_gale', path: 'windrunner', name: 'Gale Volley', icon: '🌬️', branch: 'volley', reqLvl: 51, req: ['a_hawk_mark'], kind: 'cone', range: 14, maxTargets: 6, ticks: 2, cd: 12, r: { mult: [1.6, 0.18], mp: [40, 5] }, desc: 'Two volleys on the wind: {mult%} each to up to 6 foes in front.' }),
    P2({ id: 'a_wr_slip', path: 'windrunner', name: 'Slipstream', icon: '💨', branch: 'mark', reqLvl: 53, req: ['a_wr_gale'], kind: 'dash', dist: -8, dur: 5, cd: 16, r: { 'buff.dodge': [0.4, 0.05], 'buff.dmg': [0.1, 0.02], mp: [24, 3] }, desc: 'Ride the wind back: +{buff.dodge%} dodge and +{buff.dmg%} damage for {dur}s.' }),
    P2({ id: 'a_wr_cyclone', path: 'windrunner', name: 'Arrow Cyclone', icon: '🌪️', branch: 'volley', reqLvl: 55, req: ['a_wr_slip'], kind: 'aoeTarget', range: 18, radius: 6, ticks: 5, cd: 22, r: { mult: [0.9, 0.1], mp: [56, 6] }, desc: 'A whirlwind of arrows: 5 hits of {mult%} within {radius}m.' }),
    P2({ id: 'a_de_writ', path: 'deadeye', name: "Marshal's Writ", icon: '📜', branch: 'mark', reqLvl: 51, req: ['a_hawk_mark'], kind: 'single', range: 24, cd: 14, sure: true, brkDur: 12, bolt: 0xffd27a, r: { mult: [3.0, 0.32], brk: [0.22, 0.03], mp: [36, 4] }, desc: 'A sworn shot that never misses: {mult%}; the foe takes {brk%} more damage for {brkDur}s.' }),
    P2({ id: 'a_de_verdict', path: 'deadeye', name: 'Final Verdict', icon: '⚰️', branch: 'mark', reqLvl: 53, req: ['a_de_writ'], kind: 'single', range: 24, cd: 18, execute: 1.2, bolt: 0xff5a3a, r: { mult: [4.4, 0.5], mp: [48, 5] }, desc: 'An execution shot: {mult%}; +120% damage to foes below 30% HP.' }),
    P2({ id: 'a_de_steady', path: 'deadeye', name: 'Steady Hand', icon: '✋', branch: 'trap', reqLvl: 55, req: ['a_de_verdict'], kind: 'passive', r: { 'pas.crit': [2, 1], 'pas.critDmg': [8, 4], 'pas.aim': [20, 10] }, desc: 'Passive: +{pas.crit}% critical chance, +{pas.critDmg}% critical damage, +{pas.aim} aim.' }),
  ],
  mage: [
    P2({ id: 'm_am_cataclysm', path: 'archmage', name: 'Cataclysm', icon: '☄️', branch: 'fire', reqLvl: 51, req: ['m_wiz_pyro'], kind: 'aoeTarget', range: 16, radius: 6, delay: 1.0, cd: 16, dotType: 'burn', dotDur: 5, r: { mult: [3.4, 0.38], dot: [0.25, 0.04], mp: [56, 6] }, desc: 'Drop a burning star: {mult%} within {radius}m; foes burn {dot%}/s.' }),
    P2({ id: 'm_am_frostfire', path: 'archmage', name: 'Frostfire Bolt', icon: '❄️', branch: 'frost', reqLvl: 53, req: ['m_am_cataclysm'], kind: 'single', range: 16, cd: 10, bolt: 0x9ad8ff, dotType: 'burn', dotDur: 5, slowDur: 5, r: { mult: [3.6, 0.4], dot: [0.25, 0.04], slow: [0.35, 0.04], mp: [46, 5] }, desc: 'Fire wrapped in ice: {mult%}, burns {dot%}/s and slows {slow%}.' }),
    P2({ id: 'm_am_rift', path: 'archmage', name: 'Elemental Rift', icon: '🌋', branch: 'arcane', reqLvl: 55, req: ['m_am_frostfire'], kind: 'aoeSelf', radius: 7, ticks: 3, cd: 22, r: { mult: [1.8, 0.2], mp: [62, 6] }, desc: 'Tear the ground open: 3 eruptions of {mult%} within {radius}m.' }),
    P2({ id: 'm_vc_blight', path: 'voidcaller', name: 'Void Blight', icon: '🟣', branch: 'arcane', reqLvl: 51, req: ['m_wiz_pyro'], kind: 'single', range: 16, cd: 8, bolt: 0xb06aff, dotType: 'poison', dotDur: 10, r: { mult: [1.8, 0.2], dot: [0.55, 0.08], mp: [38, 4] }, desc: 'A seed of the void: {mult%}, then {dot%}/s for {dotDur}s.' }),
    P2({ id: 'm_vc_hex', path: 'voidcaller', name: 'Withering Hex', icon: '🕸️', branch: 'frost', reqLvl: 53, req: ['m_vc_blight'], kind: 'aoeTarget', range: 15, radius: 5, cd: 18, weakDur: 10, slowDur: 6, dotType: 'poison', dotDur: 8, r: { mult: [1.2, 0.14], weaken: [0.2, 0.03], slow: [0.3, 0.04], dot: [0.3, 0.05], mp: [46, 5] }, desc: 'Curse every foe within {radius}m: {mult%}, they deal {weaken%} less damage, are slowed {slow%} and wither {dot%}/s.' }),
    P2({ id: 'm_vc_familiar', path: 'voidcaller', name: 'Void Familiar', icon: '👁️', branch: 'arcane', reqLvl: 55, req: ['m_vc_hex'], kind: 'aoeTarget', range: 16, radius: 4.5, ticks: 6, pull: true, cd: 26, r: { mult: [0.8, 0.09], mp: [58, 6] }, desc: 'Call a hungry shade onto your target: it drags nearby foes in and lashes them 6 times for {mult%}.' }),
  ],
};

// ---------- trainers in Solspire (positions clear of the stalls, pillars and the other NPCs) ----------
const NPCS_P2 = {
  dorn: { name: 'Castellan Dorn', title: 'Fighter Master', look: { robe: 0x8a3a2a, armor: true, hair: 0x6a6a6a, beard: true, trim: 0xe8b840 }, services: ['quests'], greet: 'Fifty years of swinging steel teaches you one thing: the hardest foe looks back at you from the mirror.' },
  seraphine: { name: 'Mother Seraphine', title: 'Cleric Master', look: { robe: 0xfff4e0, hair: 0xe8e8f0, trim: 0xffd86a, hood: true }, services: ['quests'], greet: 'The light asks one more thing of you. It always does.' },
  ysra: { name: 'Windwarden Ysra', title: 'Archer Master', look: { robe: 0x3a6a4a, hair: 0x2a1a10, hat: true, trim: 0x9affe0 }, services: ['quests'], greet: 'The wind told me you were coming. It tells me a lot of things.' },
  quell: { name: 'Magister Quell', title: 'Mage Master', look: { robe: 0x2a2a6a, hair: 0xd8d8e8, beard: true, trim: 0xb06aff, hat: true }, services: ['quests'], greet: 'Power is a door. Most people stop at the threshold. Not you, I think.' },
};
const NPC_POS_P2 = [{ id: 'dorn', x: -24, z: 16 }, { id: 'seraphine', x: 8, z: 28 }, { id: 'ysra', x: 28, z: -2 }, { id: 'quell', x: 6, z: -26 }];
const QUEST_ITEMS_P2 = {
  echoglass: { name: 'Echoing Glass', icon: '🪞' },
  siroccoplume: { name: 'Sirocco Plume', icon: '🪶' },
};
// the Shrine of Reflections: a quiet corner of the Glasswind Wastes, far from every camp and spawn
export const MIRROR_SPOT = { zone: 'glasswind', x: -110, z: -112, r: 10, label: 'the Shrine of Reflections' };

function promo2Quests(qx) {
  const out = {};
  const cls = { f: 'fighter', c: 'cleric', a: 'archer', m: 'mage' }, title = { f: 'Fighter', c: 'Cleric', a: 'Archer', m: 'Mage' };
  for (const k of ['f', 'c', 'a', 'm']) {
    const C = cls[k], T = PROMO2[C].trainer, [A, B] = PROMO2[C].paths.map((p) => p.name), base = { cls: C, promo: 2, promo2: true };
    out[`p2${k}1`] = { ...base, name: 'Echoes in the Glass', giver: T, lvl: 47, obj: [{ t: 'collect', i: 'echoglass', n: 6, from: ['glassscorp', 'glassgolem'], chance: 0.4 }], text: `You have gone as far as a first promotion can take a ${title[k]}. The next step is ${A} or ${B}, and both begin in the Glasswind Wastes. The glass there remembers whoever touches it. Bring me six echoing shards.`, done: 'Listen to them. Every shard is repeating your footsteps. The glass already knows you.', reward: { xp: qx(47, 0.3), gold: 4000 } };
    out[`p2${k}2`] = { ...base, name: 'The Shardcallers\' Lore', giver: T, lvl: 48, pre: `p2${k}1`, obj: [{ t: 'kill', m: 'shardcaller', n: 10 }], text: 'The shardcallers teach that a hero is only half of a pair. They guard the shrine where the other half waits. Break ten of them.', done: 'They spoke of a shrine in the south-west of the Wastes. The Shrine of Reflections. I hoped it was a story.', reward: { xp: qx(48, 0.35), gold: 4200 } };
    out[`p2${k}3`] = { ...base, name: 'Wind and Prism', giver: T, lvl: 49, pre: `p2${k}2`, obj: [{ t: 'boss', m: 'prismhulk' }, { t: 'boss', m: 'sirocco' }, { t: 'collect', i: 'siroccoplume', n: 1, from: ['sirocco'], chance: 1 }], text: 'The shrine opens only for someone who has split the light and stilled the wind. Shatter the Prism Hulk, ground the Sirocco Matriarch, and bring me one of her plumes.', done: 'The plume points south-west, always. Toward the shrine.', reward: { xp: qx(49, 0.4), gold: 4600 } };
    out[`p2${k}4`] = { ...base, name: 'Trial of the Mirror', giver: T, lvl: 50, pre: `p2${k}3`, obj: [{ t: 'mirror', ...MIRROR_SPOT }], text: `Go to the Shrine of Reflections in the Glasswind Wastes. Your reflection will step out of the glass with your skills, your steel and a little more besides. No companions, no help, no tricks of automation: you must face it with your own hands. Win, and come back to choose: ${A} or ${B}.`, done: 'You beat the one foe who knew every move you had. Now choose who you will become. Choose carefully: the glass does not let you choose twice.', reward: { xp: 0, gold: 6000, promote: 2 } };
  }
  return out;
}

export function installPromo2(D) {
  Object.assign(D.NPCS, NPCS_P2);
  D.ZONES.solspire.npcs.push(...NPC_POS_P2);
  Object.assign(D.QUEST_ITEMS, QUEST_ITEMS_P2);
  Object.assign(D.QUESTS, promo2Quests(D.qx));
}
