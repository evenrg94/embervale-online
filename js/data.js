import { installLv60, SKILLS60 } from './data60.js';
import { installC7 } from './data_c7.js';
import { installC6 } from './data_c6.js';
import { installEnc } from './data_enc.js';
import { installPromo2, SKILLS_P2, PROMO2, promo2Path } from './data_promo2.js';
export { PROMO2, promo2Path, MIRROR_SPOT } from './data_promo2.js';
// Embervale Online — game data. Everything tunable lives here.
// Level 60 expansion: the cap is a live setting (admin knob levelCap, 35-60). Content and tables run to CONTENT_MAX_LVL.
// Released in steps (45 -> 52 -> 60); this default is the next release's cap.
export const CONTENT_MAX_LVL = 60;
export const LEVEL_CAP_DEFAULT = 45;
export let LEVEL_CAP = LEVEL_CAP_DEFAULT;
export function setLevelCap(n) { LEVEL_CAP = Math.max(35, Math.min(CONTENT_MAX_LVL, Math.round(+n || LEVEL_CAP_DEFAULT))); return LEVEL_CAP; }
export const STATS = ['str', 'end', 'dex', 'int', 'spr'];
export const STAT_NAMES = { str: 'Strength', end: 'Endurance', dex: 'Dexterity', int: 'Intelligence', spr: 'Spirit' };

// PACING (see tools/pacing.md): Lv 1-35 takes ~50-60 h. Each level is sized so that killing same-level
// field mobs (TTK + approach, +40% travel/rest overhead) supplies ~67% of its XP; quests/bounties the other ~33%.
export const mobXp = (lv) => Math.round(10 * Math.pow(lv, 1.45) + 5);
export const PACE = {
  minutes: (lv) => 3 + 0.12 * Math.pow(lv, 2.2), // target minutes spent on each level
  killSec: (lv) => (5.8 - 2.6 * Math.exp(-lv / 6) + 5) * 1.4, // seconds per kill incl. overhead
  mobShare: 0.67,
};
const sig3 = (v) => { const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(v)) - 2)); return Math.round(v / p) * p; };
// Lv35+ pacing (expansion plan): the old curve would make Lv35->60 ~247 h. From Lv35 the time per level instead stays near
// the Lv34 time and decays by xpPace35 per level (knob, default 0.994) -> ~110 h for 35->60, and XP needed still rises every level.
export const XP_PACE35_DEFAULT = 0.994;
let XP_TABLE = [0];
export const paceMinutes = (lv, pace35 = XP_PACE35_DEFAULT) => (lv >= 35 ? PACE.minutes(34) * Math.pow(pace35, lv - 34) : PACE.minutes(lv));
export function buildXpTable(pace35 = XP_PACE35_DEFAULT) {
  const T = [0]; for (let lv = 1; lv <= 60; lv++) T.push(sig3(paceMinutes(lv, pace35) * 60 / PACE.killSec(lv) * mobXp(lv) / PACE.mobShare));
  XP_TABLE = T; return T;
}
buildXpTable();
export const xpToNext = (lv) => XP_TABLE[Math.max(1, Math.min(60, lv))];
// quest XP = weight x the XP needed for that level
export const questXp = (lv, w) => sig3(xpToNext(lv) * w);

// The owner's stat definitions (shown in the UI).
export const STAT_DESC = {
  str: 'Strength: increases physical attack damage (Fighters, Clerics, Archers). Mage: +defense.',
  end: 'Endurance: increases HP and defense/armor (all classes).',
  dex: 'Dexterity: increases aim (hit chance) and evasion (all classes).',
  // v0.15: off-class stats are never wasted (items.js OFF_STAT)
  spr: 'Spirit: increases MP and critical hit rate (all classes).',
  int: 'Intelligence: increases magic damage (Mage). Other classes: +Resist and +MP.',
};
export const STAT_POINTS_PER_LEVEL = 5;
// Skill points: +1 per level from level 2, +1 extra at levels 10/20/30.
export const SKILL_BONUS_LEVELS = [10, 20, 30];
export const skillPointsFor = (lv) => Math.max(0, lv - 1) + SKILL_BONUS_LEVELS.filter((l) => lv >= l).length;
export const statPointsFor = (lv) => Math.max(0, lv - 1) * STAT_POINTS_PER_LEVEL;
export const resetStatsCost = (lv) => (lv <= 5 ? 0 : Math.round(10 * lv * lv));

// base: level-1 stats. grow: automatic growth per level (small: most growth comes from the 5 free points).
// suggest: the class's recommended split of the 5 free points (used by "Auto" allocation and by rivals).
// atkStat: basic attack stat. skillStat: skill power stat. Clerics heal from SPR + level.
export const CLASSES = {
  fighter: {
    name: 'Fighter', icon: '⚔️', color: 0xd02a2a, trim: 0xf2c040,
    blurb: 'Heavy armor, big swings. Takes the hits and dishes them back.',
    base: { str: 14, end: 13, dex: 6, int: 3, spr: 5 }, grow: { str: 1.2, end: 1.1, dex: 0.4, int: 0.1, spr: 0.3 },
    suggest: { str: 2, end: 2, dex: 1 },
    atkStat: 'str', skillStat: 'str', range: 3, speed: 1.1, atkMult: 1.0, spellMult: 1.0, hpMult: 1.15, mpMult: 0.9, critBonus: 0, armor: 'heavy',
    weapon: 'sword', head: 'helm',
  },
  cleric: {
    name: 'Cleric', icon: '✨', color: 0xf6f2e6, trim: 0x2f8cff,
    blurb: 'Holy mace and healing light. Hard to kill, steady damage.',
    base: { str: 11, end: 11, dex: 5, int: 4, spr: 12 }, grow: { str: 0.9, end: 0.9, dex: 0.3, int: 0.1, spr: 0.9 },
    suggest: { str: 2, end: 1, spr: 2 },
    atkStat: 'str', skillStat: 'str', range: 3, speed: 1.2, atkMult: 0.82, spellMult: 0.8, hpMult: 1.2, defMult: 1.15, mpMult: 0.8, critBonus: 0, armor: 'mail',
    weapon: 'mace', head: 'coif',
  },
  archer: {
    name: 'Archer', icon: '🏹', color: 0x3fae4a, trim: 0xb07a3a,
    blurb: 'Fast, nimble, deadly from range. High critical hits.',
    base: { str: 11, end: 9, dex: 15, int: 4, spr: 6 }, grow: { str: 1.0, end: 0.7, dex: 1.1, int: 0.1, spr: 0.4 },
    suggest: { str: 2, dex: 2, end: 1 },
    atkStat: 'str', skillStat: 'str', range: 15, speed: 1.25, atkMult: 1.0, spellMult: 1.12, hpMult: 1.05, mpMult: 1.0, critBonus: 7, armor: 'leather',
    weapon: 'bow', head: 'hood',
  },
  mage: {
    name: 'Mage', icon: '🔮', color: 0x6a34d0, trim: 0xff6ad8,
    blurb: 'Fragile but devastating. Fire, frost and arcane power.',
    base: { str: 4, end: 8, dex: 6, int: 16, spr: 11 }, grow: { str: 0.1, end: 0.6, dex: 0.4, int: 1.4, spr: 0.8 },
    suggest: { int: 3, spr: 1, end: 1 },
    atkStat: 'int', skillStat: 'int', range: 14, speed: 1.35, atkMult: 0.76, spellMult: 0.8, hpMult: 1.0, mpMult: 1.35, critBonus: 0, armor: 'cloth',
    weapon: 'staff', head: 'hat',
  },
};

// ---------- SKILL TREES ----------
// Each skill: {id, name, icon, branch, tier, reqLvl, req:[ids], maxRank, kind, cd, range, radius, desc, r:{field:[rank1, perRank]}}
// `r` holds rank-scaled values (dotted keys go into sub-objects, e.g. 'buff.dmg', 'pas.crit').
// kinds: single | cone | aoeSelf | aoeTarget | line | chain | buff | heal | shield | dash | taunt | mana | passive
// on-hit effect fields: stun, root (s) · slow (0-1), slowDur · dot (x power per second), dotDur, dotType (poison|bleed|burn)
//   weaken (enemy deals -x), weakDur · brk (armor break: enemy takes +x), brkDur · silence (s) · knock (units) · execute (+x vs <30% HP)
// passive `pas` keys: crit, critDmg (pts), hpPct, mpPct, dmgPct, dr, defPct, aim, eva, atkSpd, move, hpRegen, mpRegen, healPct, dotPct
// desc placeholders: {key} value, {key%} value*100 as percent; computed: {mp} {cd}
export const SKILL_BRANCHES = {
  fighter: [{ key: 'wm', name: 'Weapon Master', color: '#ff6a4a' }, { key: 'wl', name: 'Warlord', color: '#ffb04a' }, { key: 'gd', name: 'Guardian', color: '#6aa8ff' }],
  cleric: [{ key: 'holy', name: 'Holy', color: '#ffd84a' }, { key: 'mercy', name: 'Mercy', color: '#6fd86a' }, { key: 'judge', name: 'Judgement', color: '#b48aff' }],
  archer: [{ key: 'mark', name: 'Marksman', color: '#ffd27a' }, { key: 'volley', name: 'Volley', color: '#9aff8a' }, { key: 'trap', name: 'Trapper', color: '#c08aff' }],
  mage: [{ key: 'fire', name: 'Fire', color: '#ff7a2a' }, { key: 'frost', name: 'Frost', color: '#7fd8ff' }, { key: 'arcane', name: 'Arcane', color: '#c08aff' }],
};
const K = (o) => ({ maxRank: 5, req: [], tier: 1, ...o });
export const SKILL_TREES = {
  fighter: [
    K({ id: 'f_cleave', name: 'Cleave', icon: '🪓', branch: 'wl', reqLvl: 1, kind: 'cone', range: 3.6, cd: 4, maxTargets: 5, r: { mult: [1.5, 0.15], mp: [8, 2] }, desc: 'Sweep up to 5 foes in front of you for {mult%} skill power.' }),
    K({ id: 'f_strike', name: 'Crushing Strike', icon: '🔨', branch: 'wm', reqLvl: 2, kind: 'single', range: 3.2, cd: 5, r: { mult: [2.0, 0.25], mp: [7, 2] }, desc: 'A heavy two-handed blow for {mult%} skill power.' }),
    K({ id: 'f_bash', name: 'Shield Bash', icon: '🛡️', branch: 'gd', reqLvl: 5, kind: 'single', range: 3.2, cd: 10, r: { mult: [1.2, 0.15], stun: [1.6, 0.2], mp: [12, 2] }, desc: 'Smash a foe for {mult%} and stun it for {stun}s.' }),
    K({ id: 'f_taunt', name: 'Challenging Shout', icon: '📢', branch: 'gd', tier: 2, reqLvl: 6, req: ['f_bash'], kind: 'taunt', radius: 8, cd: 15, weakDur: 8, r: { weaken: [0.15, 0.03], mp: [10, 2] }, desc: 'Force every foe within {radius}m to attack you. They deal {weaken%} less damage for {weakDur}s.' }),
    K({ id: 'f_rend', name: 'Rend', icon: '🩸', branch: 'wm', tier: 2, reqLvl: 7, req: ['f_strike'], kind: 'single', range: 3.2, cd: 8, dotType: 'bleed', dotDur: 8, r: { mult: [1.0, 0.1], dot: [0.35, 0.06], mp: [10, 2] }, desc: 'Hit for {mult%} and make the target bleed for {dot%} skill power per second for {dotDur}s.' }),
    K({ id: 'f_charge', name: 'Charge', icon: '🐂', branch: 'wl', tier: 2, reqLvl: 8, req: ['f_cleave'], kind: 'dash', toTarget: true, dist: 10, range: 12, radius: 3, cd: 14, r: { mult: [1.2, 0.15], stun: [0.8, 0.1], mp: [12, 2] }, desc: 'Rush at your target, hitting foes within {radius}m for {mult%} and stunning them for {stun}s.' }),
    K({ id: 'f_mastery', name: 'Blade Mastery', icon: '⚔️', branch: 'wm', tier: 2, reqLvl: 9, req: ['f_strike'], kind: 'passive', r: { 'pas.crit': [2, 1], 'pas.critDmg': [8, 4] }, desc: 'Passive: +{pas.crit}% critical chance and +{pas.critDmg}% critical damage.' }),
    K({ id: 'f_quake', name: 'Groundbreaker', icon: '💥', branch: 'wl', tier: 3, reqLvl: 10, req: ['f_charge'], kind: 'aoeSelf', radius: 5, cd: 10, slowDur: 4, r: { mult: [1.1, 0.12], slow: [0.3, 0.04], mp: [16, 3] }, desc: 'Slam the ground: {mult%} to foes within {radius}m and slow them by {slow%} for {slowDur}s.' }),
    K({ id: 'f_iron', name: 'Iron Skin', icon: '🪨', branch: 'gd', tier: 2, reqLvl: 11, req: ['f_bash'], kind: 'passive', r: { 'pas.hpPct': [3, 2], 'pas.defPct': [4, 3] }, desc: 'Passive: +{pas.hpPct}% max HP and +{pas.defPct}% defense.' }),
    K({ id: 'f_cry', name: 'Battle Cry', icon: '📯', branch: 'wl', tier: 3, reqLvl: 12, req: ['f_cleave'], kind: 'buff', r: { 'buff.dmg': [0.15, 0.04], dur: [10, 1], mp: [20, 3] }, cd: 30, desc: '+{buff.dmg%} damage for {dur}s.' }),
    K({ id: 'f_sunder', name: 'Sunder Armor', icon: '🪚', branch: 'wm', tier: 3, reqLvl: 13, req: ['f_rend'], kind: 'single', range: 3.2, cd: 9, brkDur: 8, r: { mult: [1.4, 0.15], brk: [0.15, 0.03], mp: [14, 2] }, desc: 'Hit for {mult%} and crack the armor: the target takes {brk%} more damage for {brkDur}s.' }),
    K({ id: 'f_wall', name: 'Shield Wall', icon: '🧱', branch: 'gd', tier: 3, reqLvl: 15, req: ['f_taunt'], wreq: 'sword_shield', kind: 'buff', cd: 35, r: { 'buff.dr': [0.2, 0.04], dur: [6, 1], mp: [18, 3] }, desc: 'Needs a shield. Take {buff.dr%} less damage for {dur}s.' }),
    K({ id: 'f_execute', name: 'Execute', icon: '🗡️', branch: 'wm', tier: 4, reqLvl: 17, req: ['f_sunder'], kind: 'single', range: 3.2, cd: 12, execute: 1.0, r: { mult: [2.4, 0.3], mp: [18, 3] }, desc: 'Strike for {mult%}. Deals double damage to foes below 30% HP.' }),
    K({ id: 'f_second', name: 'Second Wind', icon: '🌬️', branch: 'gd', tier: 4, reqLvl: 19, req: ['f_iron'], kind: 'heal', cd: 40, r: { pct: [0.18, 0.03], mp: [20, 3] }, desc: 'Catch your breath: heal {pct%} of your max HP.' }),
    K({ id: 'f_whirl', name: 'Whirlwind', icon: '🌀', branch: 'wl', tier: 4, reqLvl: 20, req: ['f_quake'], kind: 'aoeSelf', radius: 4.5, ticks: 3, cd: 12, spin: true, r: { mult: [0.8, 0.08], mp: [28, 4] }, desc: 'Spin and hit everything within {radius}m 3 times for {mult%} each.' }),
    K({ id: 'f_warstomp', name: 'War Stomp', icon: '🦶', branch: 'wl', tier: 5, reqLvl: 27, req: ['f_whirl'], kind: 'aoeSelf', radius: 6, cd: 20, r: { mult: [1.6, 0.2], stun: [1.5, 0.2], mp: [32, 4] }, desc: 'Stomp: {mult%} to foes within {radius}m and stun them for {stun}s.' }),
    K({ id: 'f_bulwark', name: 'Unbreakable', icon: '🏰', branch: 'gd', tier: 5, reqLvl: 29, req: ['f_wall'], wreq: 'sword_shield', kind: 'shield', dur: 10, cd: 45, r: { pct: [0.2, 0.04], heal: [0, 0.02], mp: [30, 4] }, desc: 'Needs a shield. A barrier absorbs damage equal to {pct%} of your max HP for {dur}s.' }),
    K({ id: 'f_titan', name: "Titan's Edge", icon: '⚡', branch: 'wm', tier: 5, reqLvl: 33, req: ['f_execute'], kind: 'single', range: 3.4, cd: 20, r: { mult: [4.2, 0.5], stun: [1.2, 0.15], mp: [40, 5] }, desc: 'A legendary blow for {mult%} that stuns for {stun}s.' }),
    // --- Gladiator (promotion 1) ---
    K({ id: 'f_glad_frenzy', name: "Gladiator's Frenzy", icon: '😤', branch: 'wm', tier: 6, promo: 1, reqLvl: 26, req: ['f_execute'], kind: 'buff', dur: 12, cd: 45, r: { 'buff.dmg': [0.12, 0.03], 'buff.crit': [6, 2], mp: [30, 4] }, desc: 'Arena fury: +{buff.dmg%} damage and +{buff.crit}% critical chance for {dur}s.' }),
    K({ id: 'f_glad_sweep', name: 'Arena Sweep', icon: '🌪️', branch: 'wl', tier: 6, promo: 1, reqLvl: 28, req: ['f_whirl'], kind: 'aoeSelf', radius: 5.5, cd: 14, dotType: 'bleed', dotDur: 6, r: { mult: [1.8, 0.2], dot: [0.2, 0.04], mp: [34, 4] }, desc: 'A wide sweep: {mult%} to foes within {radius}m; they bleed {dot%}/s for {dotDur}s.' }),
    K({ id: 'f_glad_riposte', name: 'Shield Riposte', icon: '🛡️', branch: 'gd', tier: 6, promo: 1, reqLvl: 30, req: ['f_wall'], wreq: 'sword_shield', kind: 'single', range: 3.2, cd: 12, weakDur: 8, r: { mult: [2.6, 0.3], stun: [1.2, 0.15], weaken: [0.15, 0.03], mp: [26, 4] }, desc: 'Needs a shield. Turn a blow aside and strike back: {mult%}, stun {stun}s, the foe deals {weaken%} less damage.' }),
  ],
  cleric: [
    K({ id: 'c_smite', name: 'Smite', icon: '☀️', branch: 'holy', reqLvl: 1, kind: 'single', range: 11, cd: 3, bolt: 0xffe28a, r: { mult: [1.6, 0.2], mp: [8, 2] }, desc: 'Call down holy light on a foe for {mult%} skill power.' }),
    K({ id: 'c_chast', name: 'Chastise', icon: '👊', branch: 'judge', reqLvl: 2, kind: 'single', range: 10, cd: 6, weakDur: 8, bolt: 0xd8b0ff, r: { mult: [1.3, 0.15], weaken: [0.12, 0.03], mp: [8, 2] }, desc: 'Strike for {mult%}. The target deals {weaken%} less damage for {weakDur}s.' }),
    K({ id: 'c_renew', name: 'Renew', icon: '🌿', branch: 'mercy', reqLvl: 3, kind: 'heal', cd: 12, hotDur: 10, r: { pct: [0.05, 0.01], hot: [0.025, 0.005], mp: [12, 2] }, desc: 'Heal {pct%} of max HP now, then {hot%} per second for {hotDur}s.' }),
    K({ id: 'c_heal', name: 'Mend', icon: '💚', branch: 'mercy', tier: 2, reqLvl: 5, req: ['c_renew'], kind: 'heal', cd: 6, r: { pct: [0.22, 0.04], mp: [18, 3] }, desc: 'Heal {pct%} of your max HP (+ heal power).' }),
    K({ id: 'c_flare', name: 'Holy Flare', icon: '🌟', branch: 'holy', tier: 2, reqLvl: 7, req: ['c_smite'], kind: 'aoeTarget', range: 11, radius: 4, cd: 9, r: { mult: [1.2, 0.15], mp: [16, 3] }, desc: 'Burst of light at your target: {mult%} to foes within {radius}m.' }),
    K({ id: 'c_silence', name: 'Seal of Silence', icon: '🤐', branch: 'judge', tier: 2, reqLvl: 8, req: ['c_chast'], kind: 'single', range: 11, cd: 14, bolt: 0xd8b0ff, r: { mult: [1.0, 0.1], silence: [3, 0.5], mp: [12, 2] }, desc: 'Hit for {mult%} and silence the target for {silence}s (no skills or special attacks).' }),
    K({ id: 'c_zeal', name: 'Zeal', icon: '🔥', branch: 'holy', tier: 2, reqLvl: 9, req: ['c_smite'], kind: 'passive', r: { 'pas.dmgPct': [2, 1.5], 'pas.crit': [1, 0.5] }, desc: 'Passive: +{pas.dmgPct}% damage and +{pas.crit}% critical chance.' }),
    K({ id: 'c_grace', name: 'Grace', icon: '🕊️', branch: 'mercy', tier: 2, reqLvl: 10, req: ['c_renew'], kind: 'passive', r: { 'pas.hpPct': [3, 1.5], 'pas.mpRegen': [0.5, 0.4], 'pas.healPct': [4, 3] }, desc: 'Passive: +{pas.hpPct}% max HP, +{pas.mpRegen} MP/s and +{pas.healPct}% healing.' }),
    K({ id: 'c_sanct', name: 'Sanctuary', icon: '⛪', branch: 'mercy', tier: 3, reqLvl: 12, req: ['c_heal'], kind: 'buff', dur: 8, cd: 25, r: { 'buff.dr': [0.15, 0.03], 'buff.regen': [0.03, 0.005], 'buff.aura': [0.35, 0.06], mp: [28, 4] }, desc: '{dur}s: regenerate {buff.regen%} HP/s, take {buff.dr%} less damage and burn nearby foes.' }),
    K({ id: 'c_condemn', name: 'Condemn', icon: '🕯️', branch: 'judge', tier: 3, reqLvl: 13, req: ['c_silence'], kind: 'single', range: 11, cd: 8, dotType: 'burn', dotDur: 8, bolt: 0xffb05a, r: { mult: [0.9, 0.1], dot: [0.4, 0.07], mp: [14, 2] }, desc: 'Hit for {mult%} and set the target ablaze with holy fire: {dot%} per second for {dotDur}s.' }),
    K({ id: 'c_lance', name: 'Radiant Lance', icon: '🔱', branch: 'holy', tier: 3, reqLvl: 14, req: ['c_flare'], kind: 'line', length: 12, width: 2.4, cd: 10, r: { mult: [1.8, 0.2], mp: [20, 3] }, desc: 'A lance of light pierces every foe in a line for {mult%}.' }),
    K({ id: 'c_barrier', name: 'Blessed Barrier', icon: '🛡️', branch: 'mercy', tier: 3, reqLvl: 16, req: ['c_heal'], kind: 'shield', dur: 10, cd: 30, r: { pct: [0.15, 0.03], heal: [0.05, 0.01], mp: [24, 3] }, desc: 'Absorb damage equal to {pct%} of max HP for {dur}s and heal {heal%}.' }),
    K({ id: 'c_brand', name: 'Brand of Frailty', icon: '⛓️', branch: 'judge', tier: 3, reqLvl: 18, req: ['c_condemn'], kind: 'aoeTarget', range: 11, radius: 5, cd: 16, brkDur: 10, r: { mult: [0.8, 0.1], brk: [0.15, 0.03], mp: [22, 3] }, desc: 'Brand foes within {radius}m of your target: {mult%} damage and they take {brk%} more damage for {brkDur}s.' }),
    K({ id: 'c_judge', name: 'Judgment', icon: '⚖️', branch: 'holy', tier: 4, reqLvl: 20, req: ['c_lance'], kind: 'aoeTarget', range: 11, radius: 5.5, cd: 14, r: { mult: [2.2, 0.25], stun: [1.2, 0.15], mp: [32, 4] }, desc: 'Holy blast at your target: {mult%} and stun for {stun}s.' }),
    K({ id: 'c_rebuke', name: 'Rebuke', icon: '✋', branch: 'judge', tier: 4, reqLvl: 23, req: ['c_brand'], kind: 'aoeSelf', radius: 5, knock: 4, cd: 20, r: { mult: [1.2, 0.15], stun: [1.5, 0.2], mp: [26, 4] }, desc: 'Hurl back foes within {radius}m: {mult%} damage, stun {stun}s.' }),
    // Blessings (v0.17.6, inspired by MMO cleric party blessings): 15-minute party buffs on you and every hired mercenary. Strongest copy wins.
    K({ id: 'c_bl_valor', name: 'Blessing of Valor', icon: '🗡️', branch: 'mercy', tier: 2, reqLvl: 6, kind: 'bless', bless: 'valor', cd: 4, dur: 900, r: { pct: [0.04, 0.02], mp: [24, 4] }, desc: 'Bless your party for 15 minutes: +{pct%} attack and skill power.' }),
    K({ id: 'c_bl_aegis', name: 'Blessing of the Aegis', icon: '🛡️', branch: 'mercy', tier: 3, reqLvl: 11, kind: 'bless', bless: 'aegis', cd: 4, dur: 900, r: { pct: [0.06, 0.03], mp: [26, 4] }, desc: 'Bless your party for 15 minutes: +{pct%} defense.' }),
    K({ id: 'c_bl_vigor', name: 'Blessing of Vigor', icon: '❤️', branch: 'mercy', tier: 3, reqLvl: 15, kind: 'bless', bless: 'vigor', cd: 4, dur: 900, r: { pct: [0.05, 0.025], mp: [28, 4] }, desc: 'Bless your party for 15 minutes: +{pct%} max HP.' }),
    K({ id: 'c_bl_clarity', name: 'Blessing of Clarity', icon: '💧', branch: 'mercy', tier: 4, reqLvl: 19, kind: 'bless', bless: 'clarity', cd: 4, dur: 900, r: { pct: [0.06, 0.03], mp: [20, 3] }, desc: 'Bless your party for 15 minutes: +{pct%} max MP.' }),
    K({ id: 'c_light', name: 'Divine Light', icon: '🌅', branch: 'mercy', tier: 5, reqLvl: 28, req: ['c_barrier'], kind: 'heal', cd: 45, dur: 6, r: { pct: [0.4, 0.06], 'buff.dr': [0.1, 0.03], mp: [36, 5] }, desc: 'Heal {pct%} of max HP and take {buff.dr%} less damage for {dur}s.' }),
    K({ id: 'c_wrath', name: 'Wrath of Heaven', icon: '🌩️', branch: 'holy', tier: 5, reqLvl: 31, req: ['c_judge'], kind: 'aoeTarget', range: 12, radius: 6, ticks: 4, cd: 22, r: { mult: [1.0, 0.12], mp: [42, 5] }, desc: 'Pillars of light strike 4 times for {mult%} each within {radius}m.' }),
    K({ id: 'c_doom', name: 'Final Verdict', icon: '⚜️', branch: 'judge', tier: 5, reqLvl: 34, req: ['c_rebuke'], kind: 'single', range: 11, cd: 24, bolt: 0xffffff, r: { mult: [3.8, 0.45], stun: [2, 0.2], mp: [40, 5] }, desc: 'Pass judgement: {mult%} and stun {stun}s.' }),
    // --- Paladin (promotion 1) ---
    K({ id: 'c_pal_hammer', name: 'Hammer of Light', icon: '🔨', branch: 'holy', tier: 6, promo: 1, reqLvl: 26, req: ['c_judge'], kind: 'single', range: 4, cd: 12, r: { mult: [3.0, 0.35], stun: [1.5, 0.2], mp: [30, 4] }, desc: 'A radiant hammer blow: {mult%} and stun {stun}s.' }),
    K({ id: 'c_pal_devotion', name: 'Aura of Devotion', icon: '🕊️', branch: 'mercy', tier: 6, promo: 1, reqLvl: 28, req: ['c_barrier'], kind: 'passive', r: { 'pas.dr': [2, 1], 'pas.hpRegen': [3, 2], 'pas.healPct': [5, 3] }, desc: 'Passive: {pas.dr}% damage reduction, +{pas.hpRegen} HP/s, +{pas.healPct}% healing.' }),
    K({ id: 'c_pal_consecrate', name: 'Consecration', icon: '✴️', branch: 'judge', tier: 6, promo: 1, reqLvl: 30, req: ['c_rebuke'], kind: 'aoeSelf', radius: 6, ticks: 3, cd: 18, dotType: 'burn', dotDur: 6, r: { mult: [0.8, 0.09], dot: [0.25, 0.05], mp: [36, 4] }, desc: 'Hallow the ground: 3 pulses of {mult%} within {radius}m; foes burn {dot%}/s.' }),
  ],
  archer: [
    K({ id: 'a_power', name: 'Power Shot', icon: '🎯', branch: 'mark', reqLvl: 1, kind: 'single', range: 16, cd: 4, bolt: 0xf2e6c2, r: { mult: [1.9, 0.22], mp: [8, 2] }, desc: 'A heavy, drawn-out shot for {mult%} skill power.' }),
    K({ id: 'a_crip', name: 'Crippling Shot', icon: '🦵', branch: 'trap', reqLvl: 2, kind: 'single', range: 16, cd: 7, slowDur: 5, bolt: 0xc08aff, r: { mult: [1.1, 0.12], slow: [0.35, 0.04], mp: [8, 2] }, desc: 'Shoot for {mult%} and slow the target by {slow%} for {slowDur}s.' }),
    K({ id: 'a_split', name: 'Split Arrow', icon: '🔀', branch: 'volley', reqLvl: 3, kind: 'chain', range: 16, jumps: 2, cd: 6, r: { mult: [1.2, 0.12], mp: [10, 2] }, desc: 'An arrow that splits to hit up to 3 foes for {mult%}.' }),
    K({ id: 'a_multi', name: 'Volley', icon: '🪶', branch: 'volley', tier: 2, reqLvl: 5, req: ['a_split'], kind: 'cone', range: 15, maxTargets: 5, cd: 7, r: { mult: [1.0, 0.12], mp: [14, 2] }, desc: 'Fire at up to 5 foes in front of you for {mult%}.' }),
    K({ id: 'a_aimed', name: 'Aimed Shot', icon: '🏹', branch: 'mark', tier: 2, reqLvl: 7, req: ['a_power'], kind: 'single', range: 18, cd: 9, sure: true, bolt: 0xfff0a0, r: { mult: [2.6, 0.3], mp: [12, 2] }, desc: 'A careful shot that never misses: {mult%}.' }),
    K({ id: 'a_poison', name: 'Venom Arrow', icon: '🐍', branch: 'trap', tier: 2, reqLvl: 8, req: ['a_crip'], kind: 'single', range: 16, cd: 9, dotType: 'poison', dotDur: 10, bolt: 0x7aff5a, r: { mult: [0.8, 0.08], dot: [0.45, 0.07], mp: [12, 2] }, desc: 'Hit for {mult%} and poison for {dot%} per second for {dotDur}s.' }),
    K({ id: 'a_eagle', name: 'Eagle Eye', icon: '🦅', branch: 'mark', tier: 2, reqLvl: 9, req: ['a_power'], kind: 'passive', r: { 'pas.crit': [2, 1], 'pas.aim': [6, 4] }, desc: 'Passive: +{pas.crit}% critical chance and +{pas.aim} aim.' }),
    K({ id: 'a_barrage', name: 'Barrage', icon: '🎇', branch: 'volley', tier: 3, reqLvl: 10, req: ['a_multi'], kind: 'cone', range: 14, maxTargets: 6, ticks: 3, cd: 11, r: { mult: [0.55, 0.06], mp: [18, 3] }, desc: 'Three rapid volleys at up to 6 foes in front, {mult%} each.' }),
    K({ id: 'a_roll', name: 'Tumble', icon: '💨', branch: 'mark', tier: 3, reqLvl: 12, req: ['a_aimed'], kind: 'dash', dist: -7, dur: 3, r: { 'buff.dodge': [0.4, 0.05], 'buff.nextCrit': [1, 0], cd: [12, -0.5], mp: [10, 1] }, desc: 'Roll back: +{buff.dodge%} dodge for {dur}s and your next hit crits.' }),
    K({ id: 'a_snare', name: 'Snare Trap', icon: '🪤', branch: 'trap', tier: 3, reqLvl: 13, req: ['a_poison'], kind: 'aoeTarget', range: 16, radius: 3.5, cd: 15, r: { mult: [0.6, 0.06], root: [2, 0.3], mp: [16, 2] }, desc: 'Spring a trap at your target: {mult%} and root foes within {radius}m for {root}s.' }),
    K({ id: 'a_snipe', name: 'Heartseeker', icon: '💘', branch: 'mark', tier: 3, reqLvl: 15, req: ['a_aimed'], kind: 'single', range: 20, cd: 12, brkDur: 8, bolt: 0xff8a8a, r: { mult: [2.2, 0.25], brk: [0.12, 0.03], mp: [18, 3] }, desc: 'Pierce a weak spot: {mult%}, and the target takes {brk%} more damage for {brkDur}s.' }),
    K({ id: 'a_tar', name: 'Tar Pit', icon: '🛢️', branch: 'trap', tier: 4, reqLvl: 18, req: ['a_snare'], kind: 'aoeTarget', range: 16, radius: 5, cd: 18, slowDur: 6, weakDur: 6, r: { mult: [0.5, 0.05], slow: [0.45, 0.04], weaken: [0.1, 0.03], mp: [20, 3] }, desc: 'Tar foes within {radius}m: {mult%}, slowed {slow%} and weakened {weaken%} for {slowDur}s.' }),
    K({ id: 'a_rain', name: 'Arrow Rain', icon: '🌧️', branch: 'volley', tier: 4, reqLvl: 20, req: ['a_barrage'], kind: 'aoeTarget', range: 16, radius: 5, ticks: 5, cd: 14, r: { mult: [0.55, 0.06], mp: [28, 4] }, desc: 'Arrows pound an area 5 times for {mult%} each.' }),
    K({ id: 'a_viper', name: "Viper's Kiss", icon: '🧪', branch: 'trap', tier: 4, reqLvl: 22, req: ['a_poison'], kind: 'passive', r: { 'pas.dotPct': [8, 5], 'pas.eva': [6, 4] }, desc: 'Passive: poisons and bleeds deal +{pas.dotPct}% damage; +{pas.eva} evasion.' }),
    K({ id: 'a_deadeye', name: 'Deadeye', icon: '👁️', branch: 'mark', tier: 4, reqLvl: 24, req: ['a_snipe'], kind: 'buff', dur: 10, cd: 40, r: { 'buff.crit': [12, 3], 'buff.critDmg': [20, 6], mp: [24, 3] }, desc: '+{buff.crit}% critical chance and +{buff.critDmg}% critical damage for {dur}s.' }),
    K({ id: 'a_net', name: 'Pinning Volley', icon: '🕸️', branch: 'trap', tier: 5, reqLvl: 27, req: ['a_tar'], kind: 'cone', range: 12, maxTargets: 6, cd: 22, r: { mult: [0.9, 0.1], root: [2.2, 0.3], mp: [26, 3] }, desc: 'Pin up to 6 foes in front: {mult%} and root {root}s.' }),
    K({ id: 'a_storm', name: 'Arrow Storm', icon: '🌪️', branch: 'volley', tier: 5, reqLvl: 30, req: ['a_rain'], kind: 'aoeSelf', radius: 7, ticks: 5, cd: 24, r: { mult: [0.7, 0.08], mp: [38, 5] }, desc: 'A storm of arrows around you: 5 hits of {mult%} within {radius}m.' }),
    K({ id: 'a_kill', name: 'Killshot', icon: '☠️', branch: 'mark', tier: 5, reqLvl: 33, req: ['a_deadeye'], kind: 'single', range: 20, cd: 20, execute: 0.8, bolt: 0xffd84a, r: { mult: [4.2, 0.5], mp: [38, 5] }, desc: 'A lethal shot for {mult%}; +80% damage to foes below 30% HP.' }),
    // --- Hawkeye (promotion 1) ---
    K({ id: 'a_hawk_mark', name: "Hawk's Mark", icon: '🦅', branch: 'mark', tier: 6, promo: 1, reqLvl: 26, req: ['a_snipe'], kind: 'single', range: 22, cd: 15, sure: true, brkDur: 12, bolt: 0xffe08a, r: { mult: [1.8, 0.2], brk: [0.2, 0.04], mp: [24, 3] }, desc: 'Mark a foe: {mult%} (never misses) and it takes {brk%} more damage for {brkDur}s.' }),
    K({ id: 'a_hawk_scatter', name: 'Scatter Shot', icon: '🎆', branch: 'volley', tier: 6, promo: 1, reqLvl: 28, req: ['a_rain'], kind: 'cone', range: 10, maxTargets: 8, knock: 4, cd: 14, slowDur: 4, r: { mult: [1.6, 0.18], slow: [0.3, 0.04], mp: [30, 4] }, desc: 'Blast up to 8 foes in front: {mult%}, knocked back and slowed {slow%}.' }),
    K({ id: 'a_hawk_bear', name: 'Bear Trap', icon: '🪤', branch: 'trap', tier: 6, promo: 1, reqLvl: 30, req: ['a_net'], kind: 'aoeTarget', range: 16, radius: 3, cd: 20, dotType: 'bleed', dotDur: 8, r: { mult: [1.2, 0.14], root: [3, 0.3], dot: [0.35, 0.06], mp: [30, 4] }, desc: 'Steel jaws: {mult%}, root {root}s and bleed {dot%}/s.' }),
  ],
  mage: [
    K({ id: 'm_bolt', name: 'Firebolt', icon: '🔥', branch: 'fire', reqLvl: 1, kind: 'single', range: 14, cd: 2.5, dotType: 'burn', dotDur: 4, bolt: 0xff7a2a, r: { mult: [1.6, 0.2], dot: [0.12, 0.03], mp: [7, 2] }, desc: 'Hurl a bolt of fire for {mult%}; burns for {dot%} per second for {dotDur}s.' }),
    K({ id: 'm_shard', name: 'Ice Shard', icon: '🧊', branch: 'frost', reqLvl: 2, kind: 'single', range: 14, cd: 4, slowDur: 4, bolt: 0x9fe0ff, r: { mult: [1.3, 0.15], slow: [0.3, 0.04], mp: [8, 2] }, desc: 'A shard of ice for {mult%} that slows by {slow%} for {slowDur}s.' }),
    K({ id: 'm_missile', name: 'Arcane Missiles', icon: '✴️', branch: 'arcane', reqLvl: 3, kind: 'single', range: 14, cd: 5, ticks: 3, bolt: 0xd08aff, r: { mult: [0.55, 0.06], mp: [9, 2] }, desc: 'Three missiles, {mult%} each.' }),
    K({ id: 'm_nova', name: 'Frost Nova', icon: '❄️', branch: 'frost', tier: 2, reqLvl: 5, req: ['m_shard'], kind: 'aoeSelf', radius: 5, cd: 10, r: { mult: [0.9, 0.1], root: [2.5, 0.3], mp: [16, 3] }, desc: 'Freeze foes within {radius}m in place for {root}s ({mult%} damage).' }),
    K({ id: 'm_fireball', name: 'Fireball', icon: '☄️', branch: 'fire', tier: 2, reqLvl: 7, req: ['m_bolt'], kind: 'aoeTarget', range: 14, radius: 3.5, cd: 7, dotType: 'burn', dotDur: 5, r: { mult: [1.5, 0.18], dot: [0.15, 0.03], mp: [16, 3] }, desc: 'Explodes on your target: {mult%} within {radius}m and burns {dot%}/s for {dotDur}s.' }),
    K({ id: 'm_counter', name: 'Counterspell', icon: '🚫', branch: 'arcane', tier: 2, reqLvl: 8, req: ['m_missile'], kind: 'single', range: 14, cd: 14, bolt: 0xd08aff, r: { mult: [1.0, 0.1], silence: [3, 0.5], mp: [12, 2] }, desc: 'Hit for {mult%} and silence the target for {silence}s.' }),
    K({ id: 'm_farmor', name: 'Frost Armor', icon: '🧥', branch: 'frost', tier: 2, reqLvl: 9, req: ['m_shard'], kind: 'shield', dur: 12, cd: 30, r: { pct: [0.12, 0.03], heal: [0, 0], mp: [18, 3] }, desc: 'Ice absorbs damage equal to {pct%} of max HP for {dur}s.' }),
    K({ id: 'm_focus', name: 'Arcane Focus', icon: '🔮', branch: 'arcane', tier: 2, reqLvl: 10, req: ['m_missile'], kind: 'passive', r: { 'pas.mpPct': [5, 3], 'pas.mpRegen': [0.6, 0.4], 'pas.crit': [1, 0.5] }, desc: 'Passive: +{pas.mpPct}% max MP, +{pas.mpRegen} MP/s, +{pas.crit}% critical chance.' }),
    K({ id: 'm_ignite', name: 'Pyromania', icon: '🌋', branch: 'fire', tier: 3, reqLvl: 11, req: ['m_fireball'], kind: 'passive', r: { 'pas.dotPct': [8, 5], 'pas.dmgPct': [1, 1] }, desc: 'Passive: burns deal +{pas.dotPct}% damage; +{pas.dmgPct}% damage.' }),
    K({ id: 'm_shield', name: 'Mana Ward', icon: '🔷', branch: 'arcane', tier: 3, reqLvl: 12, req: ['m_focus'], kind: 'buff', dur: 15, cd: 30, r: { 'buff.manaShield': [0.35, 0.05], mp: [20, 2] }, desc: '{buff.manaShield%} of damage taken hits MP instead ({dur}s).' }),
    K({ id: 'm_flame', name: 'Flame Wave', icon: '🌊', branch: 'fire', tier: 3, reqLvl: 14, req: ['m_fireball'], kind: 'cone', range: 9, cd: 10, dotType: 'burn', dotDur: 5, r: { mult: [1.4, 0.16], dot: [0.15, 0.03], mp: [22, 3] }, desc: 'A wave of fire in front of you: {mult%} and burning.' }),
    K({ id: 'm_surge', name: 'Mana Surge', icon: '💠', branch: 'arcane', tier: 3, reqLvl: 16, req: ['m_focus'], kind: 'mana', dur: 8, cd: 60, r: { mpPct: [0.2, 0.04], 'buff.dmg': [0.08, 0.02], mp: [0, 0] }, desc: 'Restore {mpPct%} of max MP and gain {buff.dmg%} damage for {dur}s.' }),
    K({ id: 'm_blizzard', name: 'Blizzard', icon: '🌨️', branch: 'frost', tier: 3, reqLvl: 18, req: ['m_nova'], kind: 'aoeTarget', range: 14, radius: 6, ticks: 5, cd: 16, slowDur: 3, r: { mult: [0.45, 0.05], slow: [0.4, 0.04], mp: [30, 4] }, desc: 'Ice storm: 5 hits of {mult%} within {radius}m, slowing by {slow%}.' }),
    K({ id: 'm_meteor', name: 'Meteor', icon: '☄️', branch: 'fire', tier: 4, reqLvl: 20, req: ['m_flame'], kind: 'aoeTarget', range: 14, radius: 5.5, delay: 1.2, cd: 15, r: { mult: [2.8, 0.35], mp: [36, 4] }, desc: 'A meteor crashes down after 1.2s for {mult%} within {radius}m.' }),
    K({ id: 'm_blast', name: 'Arcane Blast', icon: '💫', branch: 'arcane', tier: 4, reqLvl: 22, req: ['m_counter'], kind: 'single', range: 14, cd: 8, bolt: 0xe0a0ff, r: { mult: [3.0, 0.35], mp: [30, 4] }, desc: 'Raw arcane power: {mult%}. Expensive.' }),
    K({ id: 'm_inferno', name: 'Inferno', icon: '🔥', branch: 'fire', tier: 5, reqLvl: 26, req: ['m_meteor'], kind: 'aoeSelf', radius: 6, ticks: 4, cd: 24, dotType: 'burn', dotDur: 6, r: { mult: [0.6, 0.07], dot: [0.2, 0.04], mp: [40, 5] }, desc: 'Erupt in flames: 4 hits of {mult%} within {radius}m, plus burning.' }),
    K({ id: 'm_freeze', name: 'Deep Freeze', icon: '🥶', branch: 'frost', tier: 5, reqLvl: 30, req: ['m_blizzard'], kind: 'single', range: 14, cd: 20, bolt: 0xbff0ff, r: { mult: [3.2, 0.4], stun: [2.5, 0.3], mp: [34, 4] }, desc: 'Encase a foe in ice: {mult%} and frozen for {stun}s.' }),
    K({ id: 'm_singular', name: 'Singularity', icon: '🌀', branch: 'arcane', tier: 5, reqLvl: 34, req: ['m_blast'], kind: 'aoeTarget', range: 14, radius: 6, pull: true, cd: 28, r: { mult: [2.5, 0.3], stun: [1.5, 0.15], mp: [44, 5] }, desc: 'Collapse space at your target: pull foes within {radius}m in, {mult%} damage, stun {stun}s.' }),
    // --- Wizard (promotion 1) ---
    K({ id: 'm_wiz_pyro', name: 'Pyroblast', icon: '🔥', branch: 'fire', tier: 6, promo: 1, reqLvl: 26, req: ['m_meteor'], kind: 'single', range: 15, cd: 12, dotType: 'burn', dotDur: 6, bolt: 0xff5a1a, r: { mult: [3.6, 0.4], dot: [0.3, 0.05], mp: [40, 5] }, desc: 'A massive fireball: {mult%} plus {dot%}/s burning.' }),
    K({ id: 'm_wiz_prison', name: 'Glacial Prison', icon: '🧊', branch: 'frost', tier: 6, promo: 1, reqLvl: 28, req: ['m_blizzard'], kind: 'aoeTarget', range: 14, radius: 5, cd: 20, slowDur: 6, r: { mult: [1.4, 0.16], root: [3, 0.3], slow: [0.4, 0.05], mp: [36, 4] }, desc: 'Entomb foes within {radius}m: {mult%}, root {root}s, then slowed {slow%}.' }),
    K({ id: 'm_wiz_overflow', name: 'Arcane Overflow', icon: '🌌', branch: 'arcane', tier: 6, promo: 1, reqLvl: 30, req: ['m_blast'], kind: 'passive', r: { 'pas.dmgPct': [3, 2], 'pas.mpPct': [5, 3], 'pas.crit': [1, 1] }, desc: 'Passive: +{pas.dmgPct}% damage, +{pas.mpPct}% max MP, +{pas.crit}% critical chance.' }),
  ],
};
// Compatibility alias (older code): rank-1 views with `lvl`.
for (const [c, L] of Object.entries(SKILLS60)) SKILL_TREES[c].push(...L.map(K));
for (const [c, L] of Object.entries(SKILLS_P2)) SKILL_TREES[c].push(...L.map(K)); // second promotion (tier 9, path skills)
export const SKILLS = Object.fromEntries(Object.entries(SKILL_TREES).map(([c, L]) => [c, L.map((k) => ({ ...k, lvl: k.reqLvl, mp: k.r.mp ? k.r.mp[0] : 0, mult: k.r.mult ? k.r.mult[0] : undefined }))]));
// Skills that existed before skill trees (kept as rank 1 when migrating old saves).
export const LEGACY_SKILLS = { fighter: ['f_cleave', 'f_bash', 'f_cry', 'f_whirl'], cleric: ['c_smite', 'c_heal', 'c_sanct', 'c_judge'], archer: ['a_power', 'a_multi', 'a_roll', 'a_rain'], mage: ['m_bolt', 'm_nova', 'm_shield', 'm_meteor'] };
export const LEGACY_SKILL_LVL = { f_cleave: 1, f_bash: 5, f_cry: 12, f_whirl: 20, c_smite: 1, c_heal: 5, c_sanct: 12, c_judge: 20, a_power: 1, a_multi: 5, a_roll: 12, a_rain: 20, m_bolt: 1, m_nova: 5, m_shield: 12, m_meteor: 20 };

// Skill unlocked only by wearing a full 3-piece blue set. Rank = set tier.
export const SET_SKILLS = {
  fighter: { id: 'f_set', name: 'Earthsplitter', icon: '⛰️', mp: 35, cd: 15, kind: 'line', length: 11, width: 2.6, mult: 3.0, stun: 1, desc: 'Split the ground in a line. Stuns.' },
  cleric: { id: 'c_set', name: 'Divine Aegis', icon: '🔆', mp: 30, cd: 30, kind: 'shield', pct: 0.25, heal: 0.15, dur: 10, desc: 'Holy shield absorbs damage and heals you.' },
  archer: { id: 'a_set', name: 'Piercing Gale', icon: '🌪️', mp: 32, cd: 14, kind: 'line', length: 18, width: 2.2, mult: 2.8, desc: 'A wind arrow pierces every foe in a line.' },
  mage: { id: 'm_set', name: 'Chain Lightning', icon: '⚡', mp: 34, cd: 12, kind: 'chain', range: 14, jumps: 4, mult: 2.4, desc: 'Lightning leaps between up to 5 foes.' },
};

// ---------- GEAR ----------
export const BAG_SIZE = 160; // five pages of 32
export const SLOTS = ['weapon', 'offhand', 'helmet', 'top', 'pants', 'boots', 'necklace', 'earring', 'ring1', 'ring2'];
export const SLOT_NAMES = { weapon: 'Weapon', offhand: 'Off-hand', helmet: 'Head', top: 'Top', pants: 'Pants', boots: 'Boots', necklace: 'Necklace', earring: 'Earring', ring1: 'Ring', ring2: 'Ring' };
export const SLOT_ICONS = { weapon: '🗡️', offhand: '🛡️', helmet: '⛑️', top: '🥋', pants: '👖', boots: '🥾', necklace: '📿', earring: '💎', ring1: '💍', ring2: '💍', ring: '💍' };
export const RARITY = {
  white: { name: 'Normal', color: '#e6e1d6' },
  green: { name: 'Fine', color: '#5fd068' },
  blue: { name: 'Rare', color: '#4fa3ff' }, // set armor, PvP/raid sets, ultra-rare weapons
  orange: { name: 'Raid', color: '#ff8a2a' }, // raid signature weapons/shields (Vyrnax, item level 35)
};
// ---------- LOOT v2 (tools/DESIGN-loot-v2.md) ----------
// weapon/shield rarity tiers: dmg = base damage vs green, st = stat base multiplier, n = [min,max] bonus stats.
// 'unique' = green named items from dungeon bosses (item.rarity 'green' + item.unique).
export const WEAPON_RARITY = {
  white: { dmg: 0.9, st: 1, n: [0, 0], arm: 1, block: 12 },
  green: { dmg: 1.0, st: 1, n: [2, 3], arm: 1.1, block: 13 },
  unique: { dmg: 1.15, st: 1.2, n: [2, 3], arm: 1.2, block: 14 },
  blue: { dmg: 1.3, st: 1.45, n: [3, 4], arm: 1.35, block: 15 },
  orange: { dmg: 1.5, st: 1.75, n: [3, 4], arm: 1.5, block: 16 },
};
export const ROLL_LEVELS = 5; // cap = value at item level + 5 (max floor x2; floor+2 for single-digit values)
export const OFFHAND_CLASSES = ['fighter', 'cleric'];
export const TWO_HANDED = ['greatsword', 'greataxe']; // two-handers that block a shield (archer/mage weapons never use one; the cleric hammer takes a shield since 12-19)
export const ULTRA_LVL = 25, ULTRA_CHANCE = 0.0005; // ultra-rare blue weapons: per kill from Lv18+ monsters (x5 elites), knob ultraMult
// named green weapons/shields from dungeon bosses (one per class + a shield per boss)
export const UNIQUE_WEAPONS = {
  grimmoss: { fighter: 'Barrowlord\'s Cleaver', cleric: 'Mossgrave Censer-Mace', archer: 'Gravewind Longbow', mage: 'Staff of the Restless Dead', shield: 'Barrow-Lid Aegis' },
  vulkra: { fighter: 'Forgemother\'s Brand', cleric: 'Slagheart Maul', archer: 'Emberstring Recurve', mage: 'Crucible Spire', shield: 'Anvilwall Bulwark' },
  hollowfrost: { fighter: 'Rimefang Executioner', cleric: 'Hollowfrost Sceptre', archer: 'Wintersigh Warbow', mage: 'Undying Icewand', shield: 'Sepulcher Gate' },
};
// ultra-rare blue weapons (item level 25): 2 per class, own names + model keys (item.model) for a distinct look
export const ULTRA_WEAPONS = {
  fighter: [{ name: 'Dawnbreaker', model: 'ultra_dawnbreaker', wtype: 'greatsword' }, { name: 'Oathkeeper', model: 'ultra_oathkeeper', wtype: 'sword_shield' }],
  cleric: [{ name: 'Hammer of the First Light', model: 'ultra_firstlight', wtype: 'mace' }, { name: 'Lantern-Mace of Saint Ione', model: 'ultra_lanternmace', wtype: 'mace' }, { name: 'Dawnpeal Greathammer', model: 'ultra_dawnpeal', wtype: 'hammer' }],
  archer: [{ name: 'Skysplitter', model: 'ultra_skysplitter', wtype: 'bow' }, { name: 'Whisperwind', model: 'ultra_whisperwind', wtype: 'bow' }, { name: 'Stormlatch Arbalest', model: 'ultra_stormlatch', wtype: 'crossbow' }],
  mage: [{ name: 'Starfall Spire', model: 'ultra_starfall', wtype: 'staff' }, { name: 'Eye of the Maelstrom', model: 'ultra_maelstrom', wtype: 'staff' }, { name: 'Wand of the Ninth Ember', model: 'ultra_ninthember', wtype: 'wand' }],
};
// weapon types 2026-12-18: a boss unique rolls between the class's weapon types; the original name stays on the class's
// default type (mace / bow / staff), these names go on the other type (fighters keep one name for all three).
export const UNIQUE_ALT = {
  grimmoss: { hammer: 'Barrowmaul of the Moss King', crossbow: 'Gravewind Arbalest', wand: 'Wand of the Restless Dead' },
  vulkra: { hammer: 'Slagheart Greathammer', crossbow: 'Emberlatch Crossbow', wand: 'Crucible Wand' },
  hollowfrost: { hammer: 'Hollowfrost Warmaul', crossbow: 'Wintersigh Arbalest', wand: 'Rimecore Wand' },
  corvane: { hammer: 'Anchor-Maul of the Drowned', crossbow: 'Gale-Rigging Arbalest', wand: 'Deep Bell Wand' },
  veylith: { hammer: 'Orrery-Heart Greathammer', crossbow: 'Crossbow of the Ninth Constellation', wand: 'Astrarch\'s Sightwand' },
  malzor: { hammer: 'Maul of the Last Ember', crossbow: 'Kingsflame Arbalest', wand: 'Wand of the Stolen Sun' },
};
// blue ultra-rare shields (boss-only) and orange raid shields — names/model keys match tools/WEAPON-ART.md
export const ULTRA_SHIELDS = [{ name: 'Moonward Aegis', model: 'ultra_moonward' }, { name: 'Bastion of Dawn', model: 'ultra_bastion' }];
export const RAID_SHIELDS = { fighter: { name: 'Scaleguard of Vyrnax', model: 'raid_scaleguard' }, cleric: { name: 'Ember-Warden Aegis', model: 'raid_emberwarden' } };
// ---------- GEAR TUNING (admin portal "Gear" tab) ----------
// Every number here can be overridden live from the admin portal: it writes game_knobs rows
// (gt_<field>, wr_<rarity>_<field>, wt_<weapon type>[_<field>], am_<class>, nw_<named key>_<dmg|st>) and
// applyGearKnobs() (called by net.js after knobs load) writes them over these defaults.
// Only newly generated items use the new numbers; items players already own keep their rolls.
export const CLASS_ARMOR_MULT = { fighter: 1.4, cleric: 1.15, archer: 1.0, mage: 0.75 }; // v0.15: archer 0.9->1.0, mage 0.62->0.75 (ranged were dying ~5x faster than fighters)
export const GEAR_TUNE = {
  rollLevels: 5, rollSkew: 1.5, rollCapX: 2, // cap = value at item level + rollLevels (at most floor x rollCapX); skew 1 = even rolls
  wDmgBase: 6, wDmgLvl: 3.4, // weapon damage (green) = (base + lvl x perLvl) x 1.12 x rarity x weapon type
  aBase: 4, aLvl: 2.4, // armor = (base + lvl x perLvl) x slot x class mult
  coef1: 0.6, coef2: 0.45, coef3: 0.35, coef4: 0.3, // weapon/shield bonus stat n = lvl x coef(n) x rarity stat base
  ultraChance: 0.0005, // blue ultra-rare per kill from Lv18+ monsters (x5 elites)
  // accessories: base Resist = (resBase + lvl x resLvl) x slot x rarity res; Resist reduces magic damage by res / (res + resK x attacker lvl), max resCap
  resBase: 3, resLvl: 1.2, resNeck: 1, resEar: 0.6, resRing: 0.5, resK: 14, resCap: 0.6, aimLv: 4, aimDex: 1.2, hitBase: 0.84, hitUp: 0.35, hitDown: 0.6, hitMax: 0.95, hitMin: 0.3, mobEvaLv: 4, mobEvaBase: 8, intRes: 0.5, intMp: 3, strDef: 1, // v0.15 balance: resK 8->14 (cap reached later), aim per DEX 2->1.2, off-class stat conversions
  magicArmor: 0.5, // share of the armor reduction that still applies to magic hits
  accCoef: 0.32, // accessory primary-stat budget per item level for a green (x rarity 'st')
  // v0.20 gear rebalance (tools/t_gear_curve.py): gear curve + source multipliers. Existing items are rescaled once on load (items.js migrateGear).
  curveFrom: 35, curveLvl: 0.03, // every level-scaled gear value grows an extra curveLvl per level above curveFrom (Lv44 x1.27, Lv52 x1.51, Lv60 x1.75)
  setMult: 1.1, // dungeon blue set pieces (top/pants/boots): stats + armor x (was 1; owner: blues a bit better)
  raidMult: 1.2, // Vyrnax Wyrmforged raid armor vs bracket armor (stats + armor)
  pvpMult: 1.15, // PvP honor armor vs bracket armor (was 1.05; 1.15 keeps it level with the dungeon set of the same level)
  enhPerLevel: 0.07, // enhancement: weapon damage / armor / block / Resist per + (ENHANCE.perLevel)
  wtSwitch: 0.1, // auto-equip: a weapon of another type must score this much better (10%) than the equipped one (no flip-flopping)
};
// Accessory rarity ladder (necklace / earring / ring): res = base Resist x, st = primary-stat + buff budget vs green,
// nMin/nMax = number of primary stats (STR/END/DEX/INT/SPR), nb = number of slot-theme buffs. Admin keys ar_<rarity>_<field>.
export const ACC_RARITY = {
  white: { res: 1.0, st: 0.5, nMin: 1, nMax: 1, nb: 0 },
  green: { res: 1.1, st: 1.0, nMin: 2, nMax: 2, nb: 1 },
  unique: { res: 1.25, st: 1.3, nMin: 2, nMax: 2, nb: 2 },
  blue: { res: 1.6, st: 2.0, nMin: 3, nMax: 3, nb: 2 },
  orange: { res: 2.0, st: 2.4, nMin: 4, nMax: 4, nb: 3 },
};
// slot themes for accessory buffs
export const ACC_THEMES = { necklace: ['hpPct', 'mpPct', 'hpRegen'], earring: ['crit', 'critDmg', 'atkSpd'], ring: ['dmgPct', 'dr', 'mpRegen'] };

// ---------- BUILD FOCUS (tools/DESIGN-builds.md) ----------
// Item score = sum(value x weight). BUILD_BASE = balanced weight per unit for each class (primary stats per point, dmg/armor/res per point,
// block/buffs per %/point); BUILD_FOCUS multiplies weight categories for PvE / PvP. BUILD_WEIGHTS[cls][focus] is derived (rebuildBuildWeights).
// Knobs: bw_<cls>_<key> (base weight), bf_<focus>_<category> (multiplier), bp_<cls>_<focus>_<stat> (point split %).
export const FOCUSES = { pve: { name: 'PvE', desc: 'Kill speed and sustain: main stat, damage, attack speed, regen.' },
  pvp: { name: 'PvP', desc: 'Burst and survival: crit, HP, damage reduction, Resist vs skills, block.' },
  balanced: { name: 'Balanced', desc: 'A middle weighting of both.' } };
export const BUILD_BASE = {
  fighter: { str: 2.6, end: 1.7, dex: 0.8, spr: 0.3, int: 0.4, dmg: 1.6, armor: 0.7, res: 0.5, block: 0.8, crit: 1.0, critDmg: 0.4, atkSpd: 1.8, dmgPct: 1.9, dr: 1.5, hpPct: 1.3, mpPct: 0.2, hpRegen: 0.5, mpRegen: 0.4 },
  cleric: { str: 2.0, spr: 2.0, end: 1.6, dex: 0.5, int: 0.4, dmg: 1.3, armor: 0.6, res: 0.6, block: 0.8, crit: 0.9, critDmg: 0.3, atkSpd: 1.4, dmgPct: 1.5, dr: 1.5, hpPct: 1.3, mpPct: 0.6, hpRegen: 0.7, mpRegen: 1.0 },
  archer: { str: 2.4, dex: 2.0, end: 1.1, spr: 0.4, int: 0.4, dmg: 1.5, armor: 0.5, res: 0.5, block: 0, crit: 1.4, critDmg: 0.7, atkSpd: 1.8, dmgPct: 1.9, dr: 1.3, hpPct: 1.1, mpPct: 0.3, hpRegen: 0.4, mpRegen: 0.5 },
  mage: { int: 2.8, spr: 1.4, end: 1.2, dex: 0.4, str: 0.4, dmg: 1.6, armor: 0.4, res: 0.7, block: 0, crit: 1.0, critDmg: 0.4, atkSpd: 1.2, dmgPct: 2.0, dr: 1.4, hpPct: 1.2, mpPct: 0.8, hpRegen: 0.4, mpRegen: 1.2 },
};
export const BUILD_MISC = { move: 0.5, xpPct: 0.5, goldPct: 0.2 }; // same for every class/focus
// weight categories (main = the class attack stat)
export const BUILD_CAT = { main: 'offense', dmg: 'offense', dmgPct: 'offense', atkSpd: 'offense', crit: 'burst', critDmg: 'burst', end: 'defense', armor: 'defense', hpPct: 'defense', dr: 'defense', block: 'defense',
  res: 'resist', hpRegen: 'sustain', mpRegen: 'sustain', mpPct: 'sustain', dex: 'dex', spr: 'support', str: 'offense', int: 'offense' };
export const BUILD_FOCUS = {
  pve: { offense: 1.2, burst: 1.0, defense: 0.8, resist: 0.6, sustain: 1.3, dex: 1.0, support: 1.1 },
  pvp: { offense: 1.0, burst: 1.3, defense: 1.3, resist: 1.6, sustain: 0.6, dex: 1.2, support: 1.0 },
  balanced: { offense: 1.1, burst: 1.15, defense: 1.05, resist: 1.1, sustain: 0.95, dex: 1.1, support: 1.05 },
};
// recommended stat-point split (% of free points) per class x focus
export const BUILD_POINTS = {
  fighter: { pve: { str: 60, end: 25, dex: 15 }, pvp: { str: 45, end: 40, dex: 15 }, balanced: { str: 50, end: 35, dex: 15 } },
  cleric: { pve: { str: 35, spr: 45, end: 20 }, pvp: { str: 30, spr: 35, end: 35 }, balanced: { str: 35, spr: 40, end: 25 } },
  archer: { pve: { str: 45, dex: 45, end: 10 }, pvp: { str: 40, dex: 35, end: 25 }, balanced: { str: 40, dex: 40, end: 20 } },
  mage: { pve: { int: 65, spr: 25, end: 10 }, pvp: { int: 50, spr: 20, end: 30 }, balanced: { int: 55, spr: 25, end: 20 } },
};
export const BUILD_WEIGHTS = {};
export function rebuildBuildWeights() {
  for (const [cls, B] of Object.entries(BUILD_BASE)) {
    BUILD_WEIGHTS[cls] = {};
    for (const [f, M] of Object.entries(BUILD_FOCUS)) {
      const W = { ...BUILD_MISC };
      for (const [k, v] of Object.entries(B)) {
        const cat = k === CLASSES[cls].atkStat ? 'offense' : k === 'spr' && cls === 'cleric' ? 'support' : k === 'int' && cls !== 'mage' ? 'resist' : k === 'str' && cls === 'mage' ? 'defense' : BUILD_CAT[k] || 'offense';
        W[k] = Math.round(v * (M[cat] ?? 1) * 100) / 100;
      }
      BUILD_WEIGHTS[cls][f] = W;
    }
  }
}
rebuildBuildWeights();
export const NAMED_TUNE = {}; // named key -> { dmg, st } multipliers (uniques, ultra-rares, raid)
export const GEAR_KNOB_RE = /^(gt|wr|wt|am|nw|ar|bw|bf|bp|eg)_/;
export const ACC_FIELDS = ['res', 'st', 'nMin', 'nMax', 'nb'];
export const RARITY_FIELDS = ['dmg', 'st', 'nMin', 'nMax', 'arm', 'block'];
// keys for named weapons/shields: u_<boss>_<class|shield>, ultra/raid shields = their model key, raid weapons = raid_<class>
export function namedList() {
  const L = [];
  for (const [b, U] of Object.entries(UNIQUE_WEAPONS)) for (const [c, n] of Object.entries(U)) { const alt = c !== 'shield' && c !== 'fighter' ? UNIQUE_ALT[b]?.[CLASS_WTYPES[c]?.[1]] : null; L.push({ key: `u_${b}_${c}`, name: alt ? `${n} / ${alt}` : n, cls: c === 'shield' ? 'shield' : c, rar: 'unique', lvl: null, boss: b }); }
  for (const [c, A] of Object.entries(ULTRA_WEAPONS)) for (const u of A) L.push({ key: u.model, name: u.name, cls: c, rar: 'blue', lvl: ULTRA_LVL, wtype: u.wtype });
  for (const u of ULTRA_SHIELDS) L.push({ key: u.model, name: u.name, cls: 'shield', rar: 'blue', lvl: ULTRA_LVL });
  for (const c of ['fighter', 'cleric', 'archer', 'mage']) L.push({ key: 'raid_' + c, name: 'Vyrnax raid weapon (' + c + ')', cls: c, rar: 'orange', lvl: 35 });
  for (const u of Object.values(RAID_SHIELDS)) L.push({ key: u.model, name: u.name, cls: 'shield', rar: 'orange', lvl: 35 });
  return L;
}
let GEAR_DEF = null;
const snapGear = () => JSON.parse(JSON.stringify({ EG: ENHANCE.statGain, BB: BUILD_BASE, BF: BUILD_FOCUS, BP: BUILD_POINTS, AR: ACC_RARITY, T: GEAR_TUNE, R: WEAPON_RARITY, W: Object.fromEntries(Object.entries(WEAPON_TYPES).map(([a, b]) => [a, b.dmg])), WF: Object.fromEntries(Object.keys(WEAPON_TYPES).map((a) => [a, Object.fromEntries(WT_FIELDS.map((f) => [f, wtypeVal(a, f)]))])), A: CLASS_ARMOR_MULT }));
// default value for a gear knob key (null if the key is not a gear knob)
export function gearDefault(key) {
  GEAR_DEF ||= snapGear();
  const m = String(key).match(/^(gt|wr|wt|am|nw|ar|bw|bf|bp|eg)_(.+)$/); if (!m) return null;
  const [, p, rest] = m;
  if (p === 'eg') { const [r, mm] = rest.split('_'); const g = GEAR_DEF.EG[r]; return g ? g[mm === 'max' ? 1 : 0] : null; }
  if (p === 'bw') { const [c, ...k] = rest.split('_'); return GEAR_DEF.BB[c]?.[k.join('_')] ?? null; }
  if (p === 'bf') { const [f, c] = rest.split('_'); return GEAR_DEF.BF[f]?.[c] ?? null; }
  if (p === 'bp') { const [c, f, k] = rest.split('_'); return GEAR_DEF.BP[c]?.[f]?.[k] ?? null; }
  if (p === 'gt') return GEAR_DEF.T[rest] ?? null;
  if (p === 'ar') { const i = rest.lastIndexOf('_'), A = GEAR_DEF.AR[rest.slice(0, i)]; return A ? A[rest.slice(i + 1)] ?? null : null; }
  if (p === 'wt') { if (rest in GEAR_DEF.W) return GEAR_DEF.W[rest]; const i = rest.lastIndexOf('_'); return GEAR_DEF.WF[rest.slice(0, i)]?.[rest.slice(i + 1)] ?? null; } // wt_<type> = damage, wt_<type>_<field>
  if (p === 'am') return GEAR_DEF.A[rest] ?? null;
  if (p === 'nw') return /_(dmg|st)$/.test(rest) ? 1 : null;
  const i = rest.lastIndexOf('_'), r = rest.slice(0, i), f = rest.slice(i + 1), R = GEAR_DEF.R[r]; if (!R) return null;
  return f === 'nMin' ? R.n[0] : f === 'nMax' ? R.n[1] : R[f] ?? null;
}
// reset gear tables to defaults, then apply any gear knobs in k ({key: number})
export function applyGearKnobs(k) {
  setLevelCap(k?.levelCap ?? LEVEL_CAP_DEFAULT); buildXpTable(k?.xpPace35 ?? XP_PACE35_DEFAULT); // expansion knobs
  GEAR_DEF ||= snapGear();
  Object.assign(GEAR_TUNE, GEAR_DEF.T);
  for (const r in WEAPON_RARITY) Object.assign(WEAPON_RARITY[r], GEAR_DEF.R[r], { n: GEAR_DEF.R[r].n.slice() });
  for (const t in WEAPON_TYPES) Object.assign(WEAPON_TYPES[t], GEAR_DEF.WF[t]);
  Object.assign(CLASS_ARMOR_MULT, GEAR_DEF.A);
  for (const x of Object.keys(NAMED_TUNE)) delete NAMED_TUNE[x];
  for (const r in ACC_RARITY) Object.assign(ACC_RARITY[r], GEAR_DEF.AR[r]);
  for (const c in BUILD_BASE) Object.assign(BUILD_BASE[c], GEAR_DEF.BB[c]);
  for (const r in ENHANCE.statGain) ENHANCE.statGain[r] = GEAR_DEF.EG[r].slice();
  for (const f in BUILD_FOCUS) Object.assign(BUILD_FOCUS[f], GEAR_DEF.BF[f]);
  for (const c in BUILD_POINTS) for (const f in BUILD_POINTS[c]) BUILD_POINTS[c][f] = { ...GEAR_DEF.BP[c][f] };
  for (const [key, raw] of Object.entries(k || {})) {
    const v = +raw; if (!Number.isFinite(v) || v < 0) continue;
    const m = key.match(/^(gt|wr|wt|am|nw|ar|bw|bf|bp|eg)_(.+)$/); if (!m) continue;
    const [, p, rest] = m;
    if (p === 'eg') { const [r, mm] = rest.split('_'), g = ENHANCE.statGain[r]; if (g) { g[mm === 'max' ? 1 : 0] = Math.round(v); if (g[1] < g[0]) g[1] = g[0]; } continue; }
    if (p === 'bw') { const [c, ...kk] = rest.split('_'), k2 = kk.join('_'); if (BUILD_BASE[c] && k2 in BUILD_BASE[c]) BUILD_BASE[c][k2] = v; continue; }
    if (p === 'bf') { const [f, c] = rest.split('_'); if (BUILD_FOCUS[f] && c in BUILD_FOCUS[f]) BUILD_FOCUS[f][c] = v; continue; }
    if (p === 'bp') { const [c, f, k2] = rest.split('_'); if (BUILD_POINTS[c]?.[f]) BUILD_POINTS[c][f][k2] = v; continue; }
    if (p === 'ar') { const i = rest.lastIndexOf('_'), A = ACC_RARITY[rest.slice(0, i)], f = rest.slice(i + 1); if (A && f in A) A[f] = /^n/.test(f) ? Math.min(5, Math.round(v)) : v; continue; }
    if (p === 'gt') { if (rest in GEAR_TUNE) GEAR_TUNE[rest] = v; }
    else if (p === 'wt') { if (WEAPON_TYPES[rest]) WEAPON_TYPES[rest].dmg = v; else { const i = rest.lastIndexOf('_'), T = WEAPON_TYPES[rest.slice(0, i)], f = rest.slice(i + 1); if (T && WT_FIELDS.includes(f)) T[f] = v; } }
    else if (p === 'am') { if (rest in CLASS_ARMOR_MULT) CLASS_ARMOR_MULT[rest] = v; }
    else if (p === 'nw') { const mm = rest.match(/^(.+)_(dmg|st)$/); if (mm) (NAMED_TUNE[mm[1]] ||= {})[mm[2]] = v; }
    else { const i = rest.lastIndexOf('_'), R = WEAPON_RARITY[rest.slice(0, i)], f = rest.slice(i + 1); if (!R) continue;
      if (f === 'nMin') R.n[0] = Math.min(5, Math.round(v)); else if (f === 'nMax') R.n[1] = Math.min(5, Math.round(v)); else if (f in R) R[f] = v; }
  }
  for (const r in WEAPON_RARITY) { const n = WEAPON_RARITY[r].n; if (n[1] < n[0]) n[1] = n[0]; }
  for (const r in ACC_RARITY) { const A = ACC_RARITY[r]; if (A.nMax < A.nMin) A.nMax = A.nMin; A.nb = Math.min(3, Math.round(A.nb)); }
  GEAR_TUNE.resCap = Math.min(0.9, GEAR_TUNE.resCap);
  rebuildBuildWeights();
  ENHANCE.perLevel = GEAR_TUNE.enhPerLevel; GEAR_TUNE.curveFrom = Math.round(GEAR_TUNE.curveFrom);
  GEAR_TUNE.rollLevels = Math.max(0, Math.round(GEAR_TUNE.rollLevels)); GEAR_TUNE.rollCapX = Math.max(1, GEAR_TUNE.rollCapX); GEAR_TUNE.rollSkew = Math.max(0.1, GEAR_TUNE.rollSkew);
}
export const SHIELD_NAMES = ['Buckler', 'Kite Shield', 'Heater Shield', 'Tower Shield', 'Aegis']; // by gear tier
export const TIERS = [1, 8, 15, 22, 29, 36, 43, 50, 57]; // Lv60 expansion: tiers 36 / 43 / 50 / 57 // gear tiers by required level
export const tierOf = (lv) => { let t = 0; TIERS.forEach((l, i) => { if (lv >= l) t = i; }); return t; };

export const GEAR_NAMES = {
  fighter: { mat: ['Rusted', 'Iron', 'Steel', 'Darksteel', 'Emberforged', 'Stormforged', 'Abyssal', 'Starsteel', 'Sunforged'], weapon: ['Blade', 'Broadsword', 'Waraxe'], helmet: 'Helm', top: 'Cuirass', pants: 'Greaves', boots: 'Sabatons' },
  cleric: { mat: ["Acolyte's", 'Blessed', 'Hallowed', 'Radiant', 'Seraphic', 'Tidebound', 'Sanctified', 'Astral', 'Dawnlit'], weapon: ['Mace', 'Flail', 'Warhammer'], helmet: 'Coif', top: 'Vestment', pants: 'Chausses', boots: 'Treads' },
  archer: { mat: ['Hide', "Ranger's", 'Thornweave', 'Wyrmhide', 'Galewing', 'Stormhide', 'Junglestalker', 'Skyweave', 'Sunfeather'], weapon: ['Shortbow', 'Longbow', 'Recurve'], helmet: 'Hood', top: 'Jerkin', pants: 'Leggings', boots: 'Boots' },
  mage: { mat: ["Novice's", "Apprentice's", 'Runed', 'Starwoven', 'Voidsilk', 'Tidewoven', 'Jadecloth', 'Astralweave', 'Ashenweave'], weapon: ['Staff', 'Rod', 'Spire'], helmet: 'Hat', top: 'Robe', pants: 'Breeches', boots: 'Slippers' },
};
export const ACC_NAMES = {
  necklace: ['Copper Pendant', 'Silver Locket', 'Amber Choker', 'Moonstone Torc', 'Starfire Amulet', 'Stormglass Pendant', 'Jade Serpent Torc', 'Astral Locket', 'Sunspire Amulet'],
  earring: ['Bone Stud', 'Silver Hoop', 'Garnet Drop', 'Opal Earring', 'Sunshard Earring', 'Tidepearl Drop', 'Jungle Fang Earring', 'Starmote Earring', 'Dawnfire Earring'],
  ring: ['Copper Band', 'Silver Ring', 'Jade Signet', 'Sapphire Loop', 'Emberheart Ring', 'Stormcoil Ring', 'Vinegold Band', 'Comet Signet', 'Crown of Dawn Ring'],
};
// Green "of the X" suffixes: which stats roll
export const SUFFIXES = [
  { n: 'of the Ox', s: ['str', 'end'] }, { n: 'of the Fox', s: ['dex', 'str'] }, { n: 'of the Owl', s: ['int', 'spr'] },
  { n: 'of the Mountain', s: ['end'] }, { n: 'of the Hawk', s: ['dex'] }, { n: 'of the Sage', s: ['int'] },
  { n: 'of the Pilgrim', s: ['spr', 'end'] }, { n: 'of Fury', s: ['str'] }, { n: 'of the Lynx', s: ['dex', 'end'] },
  { n: 'of Embers', s: ['int', 'spr'] }, { n: 'of the Tide', s: ['spr'] }, { n: 'of the Wolf', s: ['str', 'dex'] }, { n: 'of the Saint', s: ['str', 'spr'] },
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
    { slot: 'necklace', name: 'Gravewind Locket', lvl: 14, stats: { dex: 10, str: 6 }, buffs: { atkSpd: 5, crit: 2 } },
  ],
  vulkra: [
    { slot: 'necklace', name: 'Heart of the Forgemother', lvl: 24, stats: { str: 14, end: 10 }, buffs: { dmgPct: 8, critDmg: 15 } },
    { slot: 'ring', name: 'Slagfire Band', lvl: 24, stats: { dex: 12, str: 8 }, buffs: { atkSpd: 8, crit: 4 } },
    { slot: 'earring', name: "Forgemother's Eye", lvl: 24, stats: { int: 14, spr: 10 }, buffs: { dmgPct: 8, mpPct: 8 } },
  ],
  hollowfrost: [
    { slot: 'necklace', name: 'Crown-Shard of Hollowfrost', lvl: 34, stats: { end: 20, spr: 16 }, buffs: { hpPct: 12, dr: 6 } },
    { slot: 'earring', name: 'Undying Whisper', lvl: 34, stats: { int: 20, spr: 12 }, buffs: { dmgPct: 10, crit: 6 } },
    { slot: 'ring', name: 'Frostfang Loop', lvl: 34, stats: { str: 16, dex: 16 }, buffs: { dmgPct: 10, critDmg: 20 } },
  ],
};

// Enhancement +1..+10 at the Blacksmith
export const ENHANCE = {
  max: 10,
  chance: [1, 0.95, 0.9, 0.8, 0.7, 0.55, 0.45, 0.35, 0.25, 0.15], // to reach +1..+10
  perLevel: 0.07, // +7% weapon damage / armor / block / Resist per +
  // each + also adds a flat rolled amount to EVERY primary stat on the item (stored per level in item.enhGains), by rarity [min, max]. Knobs eg_<rarity>_<min|max>.
  statGain: { white: [0, 1], green: [1, 1], unique: [1, 2], blue: [1, 2], orange: [2, 3] }, // v0.15 balance (was 1/2/2-3/3-4/5-6): +10 roughly doubles an item's stats instead of tripling them
  dropOnFailFrom: 7, // failing at +7 and up loses one level
  gold: (it) => Math.round((it.lvl * 14 + 30) * (it.plus + 1) * (it.rarity === 'blue' ? 1.6 : 1)),
  shards: (it) => it.plus + 1,
  // Protection (owner request): pay extra gold so a failed strike at +7 and up doesn't drop a level. Cost = strike gold x protectMult (knob enhProtectMult).
  protectMult: 3,
  protectGold: (it, mult = 3) => Math.round(ENHANCE.gold(it) * mult),
};

// Re-roll Stones: cost per re-roll by rarity (knobs rerollCost<Rarity>), drop chances (knobs rerollElite / rerollBoss / rerollRaid = 2nd stone).
export const REROLL = { cost: { white: 1, green: 1, unique: 2, blue: 3, orange: 5 }, elite: 0.02, boss: 0.25, raid2: 0.5, max: 10 }; // max: re-rolls per item (owner 12-18; knob rerollMax)
// Salvage (bag): gear -> Forge Shards. shards = round((1 + lvl/8) x rarity x salvageMult) + 25% of the shards spent enhancing it.
// white 0.25 (0 below ~Lv 9), green 0.5, unique 1.5, blue 3, orange 6. Lv20: white 1, green 2, unique 5, blue 11; Lv35 orange 32.
export const SALVAGE = { rar: { white: 0.25, green: 0.5, unique: 1.5, blue: 3, orange: 6 }, perLvl: 1 / 8, plusRefund: 0.25 };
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
  reroll: { name: 'Re-roll Stone', icon: '🔷', price: 0, sell: 0, mat: true, desc: 'Re-rolls the primary stats of a piece of gear (new stats, same count). Each item can be re-rolled up to 10 times. From elites, dungeon bosses and Vyrnax.' },
  recall: { name: 'Hearthstone Scroll', icon: '📜', price: 25, lvl: 1, recall: true, desc: 'Return to Thornwick.' },
  recall2: { name: 'Solspire Return Scroll', icon: '📜', price: 60, lvl: 36, recall: 'solspire', color: '#ffd86a', desc: 'Return to Solspire, the expansion town. Works once you have reached Solspire.' },
};

// Pouch (owner 12-18): potions, Forge Shards, Re-roll Stones and return scrolls live in the pouch (hero.pouch = {key: qty}) and take no bag space.
export const POUCH_KEYS = ['hp1', 'hp2', 'hp3', 'hp4', 'mp1', 'mp2', 'mp3', 'mp4', 'shard', 'reroll', 'recall', 'recall2']; // + return scrolls (owner 12-19)
export const inPouch = (key) => POUCH_KEYS.includes(key);
export const POTION_CAP = 999; // owner (12-19): max of each potion in the pouch (shards/re-roll stones uncapped)
export const isPotion = (key) => /^(hp|mp)\d$/.test(key);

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
  shell: { name: 'Mossback Shell', icon: '🐢' },
  pelt2: { name: 'Gloamwolf Pelt', icon: '🐺' },
  wispglow: { name: 'Grave-light Mote', icon: '✨' },
  core: { name: 'Cinder Core', icon: '🔴' },
  magma: { name: 'Molten Heart', icon: '❤️‍🔥' },
  rimekey: { name: 'Rime Key Fragment', icon: '🗝️' },
  shadeash: { name: 'Shadow Ash', icon: '🌫️' },
  sigil: { name: 'Ashfang War-Sigil', icon: '🔰' },
  fember: { name: "Forgemother's Ember", icon: '🔥' },
  pixiedust: { name: 'Pixie Dust', icon: '✨' },
  ledger: { name: "Rask's Ledger", icon: '📒' },
  warbanner: { name: 'Orc War-Banner', icon: '🚩' },
  vexmap: { name: "Vex's Map", icon: '🗺️' },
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
  wisp: { magic: true, name: 'Barrow Wisp', model: 'flyer', color: 0x69f0ae, accent: 0xb9f6ca, scale: 0.8, ranged: true, glow: 0x69f0ae },
  grimmoss: { name: 'Grimmoss the Barrowlord', model: 'treant', color: 0x33402a, accent: 0x76ff03, scale: 1.8, boss: true, glow: 0x76ff03 },
  cgolem: { name: 'Cinder Golem', model: 'golem', color: 0x4e342e, accent: 0xff6d00, scale: 1.2, glow: 0xff6d00 },
  harpy: { name: 'Crag Harpy', model: 'flyer', color: 0x8d6e63, accent: 0xffcc80, scale: 1.0, wings: true },
  // --- new families (kind = monsters.js builder id; see tools/CONTRACT-monsters.md). model/flags give a fallback look until the kind ships.
  orc_grunt: { name: 'Orc Grunt', kind: 'orc_grunt', model: 'biped', color: 0x5a7a3a, accent: 0x8a5a2a, scale: 1.15, blade: true },
  orc_shaman: { magic: true, name: 'Orc Shaman', kind: 'orc_shaman', model: 'biped', color: 0x4a6a3a, accent: 0xb04aff, scale: 1.05, ranged: true, glow: 0xb04aff },
  orc_brute: { name: 'Orc Brute', kind: 'orc_brute', model: 'biped', color: 0x4e6a30, accent: 0x6a3a1a, scale: 1.45 },
  pixie_sprite: { magic: true, name: 'Glade Sprite', kind: 'pixie_sprite', model: 'flyer', color: 0x9affc8, accent: 0xffffff, scale: 0.6, ranged: true, glow: 0x9affc8 },
  pixie_thorn: { name: 'Thornpixie', kind: 'pixie_thorn', model: 'flyer', color: 0x7ab84a, accent: 0xff6aa8, scale: 0.65, glow: 0xff6aa8 },
  bandit_cutthroat: { name: 'Roadside Cutthroat', kind: 'bandit_cutthroat', model: 'biped', color: 0x5a4a3a, accent: 0xb03a2a, scale: 0.95, hood: true, blade: true },
  bandit_archer: { name: 'Bandit Archer', kind: 'bandit_archer', model: 'biped', color: 0x4a5a3a, accent: 0xc0a060, scale: 0.95, hood: true, ranged: true },
  // --- field elites (2-4 per field zone; 8x HP, 2x damage, enrage at 40% HP, special slam) ---
  rask: { name: 'Bandit Chief Rask', kind: 'bandit_captain', model: 'biped', color: 0x3a2a2a, accent: 0xffc040, scale: 1.3, hood: true, blade: true, elite: true },
  bramblewing: { name: 'Queen Bramblewing', kind: 'pixie_thorn', model: 'flyer', color: 0x5a9a3a, accent: 0xff4a9a, scale: 1.0, elite: true, glow: 0xff4a9a },
  vex: { name: 'Captain Vex', kind: 'bandit_captain', model: 'biped', color: 0x2a2a3a, accent: 0xb03aff, scale: 1.35, hood: true, blade: true, elite: true },
  alphawolf: { name: 'Gloamfang the Alpha', model: 'quad', color: 0x2a2c48, accent: 0xc0c8ff, scale: 1.6, ears: true, glow: 0x80d8ff, elite: true },
  grukk: { name: 'Warchief Grukk', kind: 'orc_brute', model: 'biped', color: 0x3e5a28, accent: 0xff4a2a, scale: 1.75, elite: true, glow: 0xff4a2a },
  harpyqueen: { name: 'Skyrender Matriarch', model: 'flyer', color: 0x6d4e43, accent: 0xffb060, scale: 1.5, wings: true, elite: true },
  throk: { name: 'Throk the Frostbreaker', kind: 'orc_brute', model: 'biped', color: 0x4a6a7a, accent: 0x9fe0ff, scale: 1.8, elite: true, glow: 0x9fe0ff },
  ancientmaul: { name: 'Ancient Snowmaul', model: 'yeti', color: 0xf4f8fa, accent: 0x4a5e6e, scale: 2.1, elite: true },
  rimewidow: { name: 'Rime Widow', model: 'spider', color: 0xd8f0ff, accent: 0x2a6ab0, scale: 1.7, elite: true },
  champion: { name: 'Kragg the Ashen Champion', model: 'biped', color: 0x5d3a24, accent: 0xff5722, scale: 1.6, ears: true, blade: true, elite: true, glow: 0xff5722 },
  gnoll: { name: 'Ashfang Gnoll', model: 'biped', color: 0x795548, accent: 0xff7043, scale: 1.15, ears: true, blade: true },
  whelp: { magic: true, name: 'Ember Whelp', model: 'drake', color: 0xbf360c, accent: 0xffab40, scale: 0.9, ranged: true },
  thrall: { name: 'Forge Thrall', model: 'biped', color: 0x3e2723, accent: 0xff9100, scale: 1.1, blade: true, glow: 0xff9100 },
  hound: { name: 'Magma Hound', model: 'quad', color: 0x212121, accent: 0xff3d00, scale: 1.1, glow: 0xff3d00, ears: true },
  slag: { name: 'Slag Golem', model: 'golem', color: 0x37302b, accent: 0xffab00, scale: 1.5, glow: 0xffab00 },
  vulkra: { name: 'Vulkra the Forgemother', model: 'golem', color: 0x2b1d17, accent: 0xff3d00, scale: 2.0, boss: true, glow: 0xff3d00 },
  gspider: { name: 'Glacier Spider', model: 'spider', color: 0xb3e5fc, accent: 0x01579b, scale: 1.2 },
  wraith: { magic: true, name: 'Rime Wraith', model: 'flyer', color: 0x90caf9, accent: 0xe3f2fd, scale: 1.1, ranged: true, glow: 0x80d8ff },
  troll: { name: 'Frost Troll', model: 'yeti', color: 0x5c8a9e, accent: 0xe0f7fa, scale: 1.4, tusks: true },
  yeti: { name: 'Snowmaul', model: 'yeti', color: 0xeceff1, accent: 0x546e7a, scale: 1.6 },
  fknight: { name: 'Frostbound Knight', model: 'biped', color: 0x546e7a, accent: 0x80d8ff, scale: 1.2, blade: true, helm: true, glow: 0x80d8ff },
  wyrm: { magic: true, name: 'Ice Wyrmling', model: 'drake', color: 0x4fc3f7, accent: 0xe1f5fe, scale: 1.1, ranged: true },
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
      { id: 'chronicler', x: -8, z: -24 },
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
      ['pixie_sprite', 3, 5, 7, -80, 75, 16], ['pixie_thorn', 4, 6, 6, -65, 88, 14], // pixie grove
      ['bandit_cutthroat', 5, 7, 7, -60, -78, 15], ['bandit_archer', 6, 8, 5, -48, -88, 12], // bandit camp
    ],
    elites: [['oldtusk', 10, 85, 70, 300, 480], ['rask', 9, -55, -85, 300, 480], ['bramblewing', 8, -75, 85, 300, 480]], // key, lvl, x, z, respawn s (min[, max])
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
      ['bandit_cutthroat', 12, 14, 8, -70, 80, 16], ['bandit_archer', 13, 15, 6, -55, 90, 12], // bandit hideout
    ],
    elites: [['vex', 16, -62, 88, 300, 480], ['alphawolf', 15, 85, -25, 300, 480]],
  },
  barrow: {
    name: 'Mossgrave Barrow', kind: 'dungeon', lvl: '11–15', sky: 0x0d1410, fog: 0x13201a, ground: [0x2a3326, 0x39412f, 0x232a1f], seed: 5,
    spawn: [0, 0], exitTo: 'duskwood', exitAt: [60, -84], minLevel: 11, maxLevel: 15, reqQuest: 'm3b',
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
      ['orc_grunt', 21, 23, 8, -60, 75, 18], ['orc_shaman', 22, 24, 5, -72, 85, 12], ['orc_brute', 23, 25, 4, -50, 88, 12], // orc warband
    ],
    elites: [['champion', 25, -10, 50, 300, 480], ['grukk', 25, -62, 90, 300, 480], ['harpyqueen', 21, -25, -78, 300, 480]],
  },
  forge: {
    name: 'Cinderdeep Forge', kind: 'dungeon', lvl: '21–25', sky: 0x1a0a06, fog: 0x2a120a, ground: [0x3a2620, 0x4a2e22, 0x2a1a14], seed: 9, lava: true,
    spawn: [0, 0], exitTo: 'ashen', exitAt: [20, 86], minLevel: 21, maxLevel: 25, reqQuest: 'm5c',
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
      ['orc_brute', 30, 33, 6, -60, 80, 16], ['orc_shaman', 30, 32, 5, -45, 90, 12], // frost orc camp
    ],
    elites: [['throk', 34, -55, 88, 300, 480], ['ancientmaul', 35, 70, 75, 300, 480], ['rimewidow', 29, -55, 25, 300, 480]],
  },
  sepulcher: {
    name: 'The Frozen Sepulcher', kind: 'dungeon', lvl: '31–35', sky: 0x0a1420, fog: 0x10223a, ground: [0x6a8aa0, 0x8aa8bc, 0x4a6a80], seed: 13,
    spawn: [0, 0], exitTo: 'frostveil', exitAt: [84, 84], minLevel: 31, maxLevel: 35, reqQuest: 'm7b',
    rooms: [[0, 0, 9], [-26, 26, 11], [-20, 62, 12], [14, 84, 11], [46, 64, 11], [50, 112, 17]],
    mobs: [['fknight', 32, 33, 1], ['shade', 32, 33, 2], ['wyrm', 33, 34, 2], ['fknight', 33, 34, 3], ['shade', 34, 35, 4], ['wyrm', 34, 35, 4]],
    perRoom: 5, boss: { key: 'hollowfrost', lvl: 37, room: 5 }, setTier: 2,
  },
  warfront: {
    name: 'The Warfront', kind: 'pvp', size: 200, lvl: '1–60 (brackets)', pvp: true,
    sky: 0xb08a6a, fog: 0x9a7a62, ground: [0x7a6a4a, 0x8e7a52, 0x5e4e3a], seed: 77,
    spawn: [0, 76],
    portals: [{ to: 'town', x: 0, z: 86, label: 'Thornwick Village' }],
    npcs: [{ id: 'kade', x: 10, z: 72 }, { id: 'quartermaster', x: -10, z: 72 }],
    rivals: 8,
  },
};
// world-map layout (0..1 normalized) for the tap-to-travel map
export const ZONE_MAP_POS = { warfront: [0.14, 0.22], town: [0.14, 0.52], greenmoor: [0.32, 0.52], duskwood: [0.5, 0.58], barrow: [0.56, 0.82], ashen: [0.68, 0.46], forge: [0.74, 0.72], frostveil: [0.86, 0.3], sepulcher: [0.93, 0.1] };
export const BOSS_RESPAWN = [15 * 60, 20 * 60]; // seconds (random in range)

// ---------- NPCs ----------
// services: quests, potions, gear, sell, enhance, storage, travel, heal, jewels, honor
export const NPCS = {
  maren: { name: 'Elder Maren', title: 'Village Elder', look: { robe: 0x5d4a8a, hair: 0xdddddd, beard: true }, services: ['quests'], greet: 'The ember beneath Embervale stirs again, child. I fear what wakes with it.' },
  roderic: { name: 'Captain Roderic', title: 'Guard Captain', look: { robe: 0x3a5a8a, armor: true, hair: 0x5a3a20 }, services: ['quests'], greet: 'Keep your blade sharp. The roads are not what they were.' },
  lissa: { name: 'Healer Lissa', title: 'Healer', look: { robe: 0xf5f5f5, hair: 0xe0b060, trim: 0x4caf50 }, services: ['quests', 'heal', 'potions'], greet: 'Hurt? Sit. Drink. Then go get hurt somewhere else.' },
  torvald: { name: 'Torvald Ironhand', title: 'Blacksmith', look: { robe: 0x5a3a2a, apron: true, hair: 0x8a2a1a, beard: true }, services: ['gear', 'sell', 'enhance'], greet: 'Buy, sell, or put it on the anvil. I don\'t do small talk.' },
  senna: { name: 'Senna Glimmerwright', title: 'Jeweler', look: { robe: 0x7a2a6a, hair: 0x1a1a1a, trim: 0xffd54f }, services: ['jewels', 'sell'], greet: 'Rings, earrings, necklaces. Pretty things that keep you alive.' },
  pim: { name: 'Pim Ledgerbottom', title: 'Storage Keeper', look: { robe: 0x6a5a3a, hair: 0x9a7a4a, short: true }, services: ['storage'], greet: 'Your vault is safe with me. Mostly. Definitely.' },
  odo: { name: 'Odo the Wayfinder', title: 'Wayfinder', look: { robe: 0x2a6a6a, hair: 0xbbbbbb, hat: true }, services: ['quests', 'travel'], greet: 'Been somewhere once? I can send you back in a blink. For a fee.' },
  hale: { name: 'Farmer Hale', title: 'Greenmoor Farmer', look: { robe: 0x8a6a3a, hair: 0x6a4a2a, hat: true }, services: ['quests', 'potions'], greet: 'Them critters have gone mad, I tell you. Mad!' },
  sylwen: { name: 'Ranger Sylwen', title: 'Duskwood Warden', look: { robe: 0x2e5a2e, hair: 0xd0d0a0, hood: true }, services: ['quests', 'potions'], greet: 'Quiet. The wood is listening.' },
  brann: { name: 'Quartermaster Brann', title: 'Crags Outpost', look: { robe: 0x6a3a1a, armor: true, hair: 0x2a2a2a, beard: true }, services: ['quests', 'potions'], greet: 'Supplies are thin and the gnolls are thick. Help out.' },
  ylva: { name: 'Seer Ylva', title: 'Frostveil Seer', look: { robe: 0xbfe0f0, hair: 0xffffff, hood: true }, services: ['quests', 'potions'], greet: 'I saw you coming. I always do. It is very tiring.' },
  chronicler: { name: 'Aldous the Chronicler', title: 'Chronicler', look: { role: 'chronicler', robe: 0x2a3a6a, hair: 0xd8d8e0, trim: 0xc8a040 }, services: ['xplock'], greet: 'Every hero\'s tale has a page they wish to linger on. For a small fee, I can hold yours still.' },
  quartermaster: { name: 'Quartermaster Hilde', title: 'Honor Quartermaster', look: { role: 'honor', robe: 0xa8242c, armor: true, hair: 0x5a4a3a, beard: true, trim: 0xf2c040 }, services: ['honor'], greet: 'Honor buys steel here, not gold. Earn your rank, then pick your kit.' },
  kade: { name: 'Marshal Kade', title: 'Warfront Marshal', look: { robe: 0x8a1a1a, armor: true, hair: 0x1a1a1a }, services: ['quests', 'potions'], greet: 'Out here, nobody is your friend. Earn Honor, spend it with me.' },
};

// Warfront honor shop: blue accessories
export const HONOR_SHOP = [
  { slot: 'ring', name: "Gladiator's Band", lvl: 10, cost: 60, stats: { str: 6, dex: 6 }, buffs: { dmgPct: 4 } },
  { slot: 'earring', name: "Duelist's Stud", lvl: 10, cost: 60, stats: { int: 6, spr: 6 }, buffs: { crit: 3 } },
  { slot: 'necklace', name: "Warlord's Torc", lvl: 20, cost: 160, stats: { end: 12, str: 8, spr: 8 }, buffs: { dr: 4, hpPct: 5 } },
  { slot: 'ring', name: "Conqueror's Seal", lvl: 30, cost: 320, stats: { str: 12, dex: 12, int: 12 }, buffs: { dmgPct: 7, critDmg: 15 } },
];

export const RIVAL_NAMES = ['Kaelthorn', 'Vexa', 'Brightsteel', 'Mordrake', 'Lyssandra', 'Grimjaw', 'Fennick', 'Ashvane', 'Tovric', 'Sable', 'Drevin', 'Nyx', 'Quillon', 'Rhoswen', 'Jorund', 'Elowen'];

// ---------- STORY CHAPTERS / SOFT LEVEL CAPS ----------
// While level >= cap and the chapter's finale main quest isn't turned in, monster XP is x SOFTCAP_KILL_XP (quest XP stays 100%).
export const SOFTCAP_KILL_XP = 0.2;
export const CHAPTERS = [
  { n: 1, name: 'Ashes over Greenmoor', cap: 10, finale: 'm2a', zones: ['town', 'greenmoor'] },
  { n: 2, name: 'The Barrow Stirs', cap: 17, finale: 'm5', zones: ['duskwood', 'barrow'] },
  { n: 3, name: 'Mother of the Forge', cap: 25, finale: 'm6', zones: ['ashen', 'forge'] },
  { n: 4, name: 'The Undying', cap: 35, finale: 'm9', zones: ['frostveil', 'sepulcher'] },
];

// ---------- DUNGEON GATES (v0.10) ----------
// Z.minLevel / Z.reqQuest (story quest turned in) gate entry; heroes >= Z.maxLevel + DUNGEON_OVERLVL get grey XP and no blue drops.
export const DUNGEON_OVERLVL = 6;

// ---------- XP LOCK (Chronicler in Thornwick) ----------
export const XPLOCK_NPC = 'chronicler';
export const xpLockFee = (lv) => 50 + lv * lv * 4; // gold to lock (unlock is free)
export const XPLOCK_FEE = 50; // Lv1 fee (UI fallback; use G.xpLockCost())

// ---------- WARFRONT BRACKETS (thresholds/titles live in net.js: Net.BRACKETS / HONOR_RANKS / rankTitle) ----------
export const PVP_BRACKETS = [{ id: 1, min: 1, max: 9 }, { id: 2, min: 10, max: 17 }, { id: 3, min: 18, max: 25 }, { id: 4, min: 26, max: 35 }, { id: 5, min: 36, max: 47 }, { id: 6, min: 48, max: 60 }]; // fallback copy
export const HONOR_MATCH = { maxSecs: 600, maxHonor: 150 }; // a Warfront "match" ends on leaving, death, 10 min or 150 honor

// ---------- BRACKET GEAR (v0.10): PvP sets (honor), dungeon/elite sets (drops), jewelry sets. NO gems/sockets. ----------
// Armor pieces carry {set:'pvpN', pvp:N, jset:'pvpN'}; jewelry {set:'pvpjN', jset:'pvpjN'}. Bonuses in JEWEL_SETS[key].bonus (by pieces worn).
// rank = index into Net.HONOR_RANKS (0 Recruit, 1 Skirmisher, 2 Vanguard, 3 Warden, 4 Champion, 5 Warlord) required in that bracket.
export const PVP_GEAR = [
  { n: 1, lvl: 5, name: 'Recruit\'s Warband', jname: 'Militia Tokens', cost: 40, color: 0xb07a3a },
  { n: 2, lvl: 13, name: 'Skirmisher\'s Heraldry', jname: 'Duelist\'s Regalia', cost: 90, color: 0x3a8aff },
  { n: 3, lvl: 21, name: 'Vanguard Warplate', jname: 'Bloodsworn Jewels', cost: 180, color: 0xe8203a },
  { n: 4, lvl: 30, name: 'Warlord\'s Conquest', jname: 'Conqueror\'s Insignia', cost: 320, color: 0xf2c040 },
  // Lv60 expansion brackets
  { n: 5, lvl: 40, name: 'Stormguard Panoply', jname: 'Tideglass Charms', cost: 520, color: 0x3ac0ff },
  { n: 6, lvl: 52, name: 'Sunspire Regalia', jname: 'Crown of Valor', cost: 800, color: 0xfff0a8 },
];
// piece -> [cost factor, rank index]
export const PVP_PIECES = { boots: [0.9, 0], ring: [0.8, 0], helmet: [1, 1], earring: [1, 1], pants: [1.2, 2], necklace: [1.3, 2], top: [1.5, 3] };
const pvpB = (n) => ({ two: { dr: 2 + n, hpPct: 2 + n }, four: { dmgPct: 3 + n * 2, crit: 1 + n } });
const pvpJ = (n) => ({ two: { crit: 1 + n, critDmg: 4 * n }, four: { dmgPct: 2 + n * 2, dr: 1 + n } });
const djB = (n) => ({ two: { hpPct: 2 + n * 2 }, four: { dmgPct: 2 + n * 2, atkSpd: 1 + n } });
// dungeon / elite jewelry per bracket (necklace, earring, 2 rings) and the bracket-1 elite armor set (top, pants, boots)
export const DROP_SETS = [
  { n: 1, key: 'dj1', name: 'Wildstone Charms', lvl: 7, src: ['greenmoor'] },
  { n: 2, key: 'dj2', name: 'Barrowstone Relics', lvl: 14, src: ['duskwood', 'barrow'] },
  { n: 3, key: 'dj3', name: 'Cinderstone Trinkets', lvl: 23, src: ['ashen', 'forge'] },
  { n: 4, key: 'dj4', name: 'Rimestone Heirlooms', lvl: 33, src: ['frostveil', 'sepulcher'] },
  { n: 5, key: 'dj5', name: 'Abyssal Heirlooms', lvl: 42, src: ['stormbreak', 'thornwild', 'bastion'] },
  { n: 6, key: 'dj6', name: 'Astral Relics', lvl: 51, src: ['glasswind', 'starfall', 'observatory'] },
  { n: 7, key: 'dj7', name: 'Crowned Regalia', lvl: 58, src: ['voidscar', 'throne'] },
];
export const ELITE_ARMOR_B1 = { key: 'de1', name: 'Greenmoor Warden', lvl: 8, color: 0x6a8a3a };
export const JEWEL_SETS = {};
PVP_GEAR.forEach((P) => {
  JEWEL_SETS['pvp' + P.n] = { name: P.name, pieces: ['helmet', 'top', 'pants', 'boots'], size: 4, bonus: { 2: pvpB(P.n).two, 4: pvpB(P.n).four }, pvp: P.n };
  JEWEL_SETS['pvpj' + P.n] = { name: P.jname, pieces: ['necklace', 'earring', 'ring', 'ring'], size: 4, bonus: { 2: pvpJ(P.n).two, 4: pvpJ(P.n).four }, pvp: P.n };
});
DROP_SETS.forEach((S) => { JEWEL_SETS[S.key] = { name: S.name, pieces: ['necklace', 'earring', 'ring', 'ring'], size: 4, bonus: { 2: djB(S.n).two, 4: djB(S.n).four }, bracket: S.n }; });
JEWEL_SETS.de1 = { name: ELITE_ARMOR_B1.name, pieces: ['top', 'pants', 'boots'], size: 3, bonus: { 2: { hpPct: 5 }, 3: { dmgPct: 4, dr: 2 } }, bracket: 1 };
export const BONUS_SETS = JEWEL_SETS; // alias: every set with piece-count bonuses (item.jset)
// rare boss uniques (item.unique = true, item.boss = key), ~4% per boss kill on top of BOSS_JEWELS
export const BOSS_UNIQUES = {
  grimmoss: { slot: 'necklace', name: 'Crown of the Barrowlord', lvl: 15, stats: { str: 12, end: 12, dex: 8, int: 8 }, buffs: { dmgPct: 6, hpPct: 8, xpPct: 5 } },
  vulkra: { slot: 'ring', name: 'Ember of the Forgemother', lvl: 25, stats: { str: 16, dex: 12, int: 16 }, buffs: { dmgPct: 9, crit: 5, critDmg: 15 } },
  hollowfrost: { slot: 'earring', name: 'Eye of the Undying', lvl: 35, stats: { end: 22, spr: 18, int: 18, str: 18 }, buffs: { dmgPct: 12, dr: 6, hpPct: 10 } },
};

// ---------- CLASS PROMOTIONS ----------
// promo 1 at Lv 26 (questline Lv 22-25; XP is capped at the end of Lv 25 until promoted).
// promo 2 at Lv 51 (questline Lv 47-50 ending in the Trial of the Mirror; XP is capped at the end of Lv 50 until promoted);
// the hero picks one of two paths (s.promoPath2). Path data, skills and quests: data_promo2.js.
export const PROMO_CAP_LVLS = [25, 50]; // promotion n+1 is required to level past PROMO_CAP_LVLS[n]
export const PROMO_CAP_LVL = PROMO_CAP_LVLS[0]; // (compat) first promotion cap
// promotion count a hero/companion of this level would normally have (for NPC-built stats)
export const promoForLevel = (lvl) => PROMO_CAP_LVLS.filter((c) => lvl > c).length;
const P2 = (cls) => ({ key: 'ascended', name: PROMO2[cls].paths.map((p) => p.name).join(' / '), lvl: 51, questId: PROMO2[cls].questId, trainer: PROMO2[cls].trainer, paths: PROMO2[cls].paths, desc: 'The second promotion: choose one of two paths. The choice is permanent.' });
export const PROMOTIONS = {
  fighter: [
    { key: 'gladiator', name: 'Gladiator', lvl: 26, questId: 'pf4', trainer: 'roderic', bonus: { str: 10, end: 10, dex: 4 }, buffs: { hpPct: 5 }, desc: 'Arena-hardened warrior. Choose a weapon style: sword & shield, greatsword or greataxe.' },
    P2('fighter'),
  ],
  cleric: [
    { key: 'paladin', name: 'Paladin', lvl: 26, questId: 'pc4', trainer: 'lissa', bonus: { str: 8, end: 8, spr: 8 }, buffs: { hpPct: 4, mpPct: 4 }, desc: 'Holy warrior: heavier blows and stronger light.' },
    P2('cleric'),
  ],
  archer: [
    { key: 'hawkeye', name: 'Hawkeye', lvl: 26, questId: 'pa4', trainer: 'sylwen', bonus: { str: 8, dex: 12, end: 4 }, buffs: { crit: 2 }, desc: 'Keen-eyed hunter: deadlier shots, traps that bite.' },
    P2('archer'),
  ],
  mage: [
    { key: 'wizard', name: 'Wizard', lvl: 26, questId: 'pm4', trainer: 'odo', bonus: { int: 12, spr: 8, end: 4 }, buffs: { mpPct: 6 }, desc: 'Master of the elements: bigger spells, deeper mana.' },
    P2('mage'),
  ],
};
// the active promotion of a hero (path-resolved for promo 2: {key, name, bonus, buffs, desc}); null if not promoted
export function promoDef(s) {
  const n = s?.promo || 0; if (!n) return null;
  const P = PROMOTIONS[s.cls]?.[n - 1]; if (!P) return null;
  if (!P.paths) return P;
  return P.paths.find((p) => p.key === s.promoPath2) || P.paths[0];
}
export const classTitle = (s) => promoDef(s)?.name || CLASSES[s?.cls]?.name || '';
// Weapon types (item.wtype on every class weapon; the Gladiator promotion lets a fighter pick one). Owner's roster 2026-12-18.
// Fields (all tunable from the admin Gear tab: wt_<type> = dmg, wt_<type>_<field> for the rest):
//   dmg   x item weapon damage (baked into newly generated items)        spd  x seconds between auto attacks (>1 slower)
//   crit  + crit chance (%)                                               range x class attack range
//   pierce % of the target's defense ignored (PvE and PvP)                sp   x attack + spell power (computeStats)
//   cast  x global cooldown after a skill (<1 faster casts)
// hands: 1 | 2 (two-handers unequip a shield); shield: a shield works in the off-hand (fighter + cleric one-handers).
export const WEAPON_TYPES = {
  sword_shield: { cls: 'fighter', hands: 1, shield: true, name: 'Sword & Shield', dmg: 0.75, desc: 'One-handed sword: equip a shield in the off-hand for armor and block chance.', trade: 'Lower damage, but a shield adds armor and block' },
  greatsword: { cls: 'fighter', hands: 2, name: 'Greatsword', dmg: 1.05, crit: 7, desc: 'Balanced two-hander: +7% critical chance.', trade: '+7% critical chance, no shield' },
  greataxe: { cls: 'fighter', hands: 2, name: 'Greataxe', dmg: 1.4, spd: 1.12, desc: 'Highest damage, 12% slower swings.', trade: 'Highest damage, 12% slower swings, no shield' },
  // owner (12-19): both cleric weapons take a shield. Mace = lighter hits, faster swings; Hammer = heavy hits, slow swings (about +7% damage per second)
  mace: { cls: 'cleric', hands: 1, shield: true, name: 'Mace', dmg: 1.0, desc: 'One-handed mace with a shield: lighter hits, quick swings.', trade: 'Lighter hits, 35% faster swings than the hammer, shield allowed' },
  hammer: { cls: 'cleric', hands: 1, shield: true, name: 'Warhammer', dmg: 1.45, spd: 1.35, desc: 'One-handed warhammer with a shield: +45% weapon damage per hit, 35% slower swings.', trade: '+45% damage per hit, 35% slower swings, shield allowed' },
  bow: { cls: 'archer', hands: 2, name: 'Composite Bow', dmg: 1.0, desc: 'Composite bow: the longest range and a quick draw.', trade: 'Longest range, quick draw' },
  crossbow: { cls: 'archer', hands: 2, name: 'Crossbow', dmg: 1.25, spd: 1.15, pierce: 15, range: 0.85, desc: 'Crossbow: +25% weapon damage, bolts ignore 15% of armor; 15% slower, 85% of the bow\'s range.', trade: '+25% weapon damage, ignores 15% armor, 15% slower, shorter range' },
  staff: { cls: 'mage', hands: 2, name: 'Staff', dmg: 1.0, desc: 'Two-handed staff: full spell power.', trade: 'Full spell power' },
  wand: { cls: 'mage', hands: 1, name: 'Wand', dmg: 1.0, sp: 0.85, spd: 0.88, cast: 0.88, crit: 5, desc: 'One-handed wand: 15% less spell power, 12% faster attacks and casts, +5% critical chance.', trade: '15% less spell power, 12% faster attacks and casts, +5% crit' },
};
export const WT_FIELDS = ['dmg', 'spd', 'crit', 'range', 'pierce', 'sp', 'cast']; // tunable per type (neutral: 1 / 0)
export const WT_NEUTRAL = { dmg: 1, spd: 1, crit: 0, range: 1, pierce: 0, sp: 1, cast: 1 };
// each class's weapon types; the first is the default (old saves, items without a wtype, Lv1 starter weapon)
export const CLASS_WTYPES = { fighter: ['sword_shield', 'greatsword', 'greataxe'], cleric: ['mace', 'hammer'], archer: ['bow', 'crossbow'], mage: ['staff', 'wand'] };
// generated item names per type (tier % 3)
export const WTYPE_NAMES = { sword_shield: ['Longsword', 'Longsword', 'Longsword'], greatsword: ['Greatsword', 'Greatsword', 'Greatsword'], greataxe: ['Greataxe', 'Greataxe', 'Greataxe'],
  mace: ['Mace', 'Flail', 'Morningstar'], hammer: ['Warhammer', 'Maul', 'Greathammer'], bow: ['Shortbow', 'Longbow', 'Recurve'], crossbow: ['Crossbow', 'Arbalest', 'Heavy Crossbow'],
  staff: ['Staff', 'Rod', 'Spire'], wand: ['Wand', 'Spellwand', 'Scepter-Wand'] };
export const wtypeVal = (t, f) => WEAPON_TYPES[t]?.[f] ?? WT_NEUTRAL[f];
// QUEST_XP_SCALE tunes the quest share of total XP to ~33% (see tools/pacing.md)
export const QUEST_XP_SCALE = 0.46;
const qx = (lv, w) => questXp(lv, w * QUEST_XP_SCALE);
function promoQuests() {
  const out = {};
  const promoName = { f: 'Gladiator', c: 'Paladin', a: 'Hawkeye', m: 'Wizard' }, trainer = { f: 'roderic', c: 'lissa', a: 'sylwen', m: 'odo' }, cls = { f: 'fighter', c: 'cleric', a: 'archer', m: 'mage' };
  for (const k of ['f', 'c', 'a', 'm']) {
    const P = promoName[k], T = trainer[k], base = { cls: cls[k], promo: true };
    out[`p${k}1`] = { ...base, name: `The ${P}'s Calling`, giver: T, lvl: 22, obj: [{ t: 'collect', i: 'sigil', n: 5, from: ['gnoll'], chance: 0.35 }], text: `You are close to your limit as a ${CLASSES[cls[k]].name}. To become a ${P}, first take five Ashfang war-sigils from the gnolls of the Ashen Crags.`, done: 'Good. The first step. Now the trial.', reward: { xp: qx(22, 0.3), gold: 600 } };
    out[`p${k}2`] = { ...base, name: 'Trial of the Proving Ring', giver: T, lvl: 23, pre: `p${k}1`, obj: [{ t: 'goto', zone: 'ashen', x: -10, z: 50, r: 10, label: 'the Proving Ring' }, { t: 'kill', m: 'champion', n: 1 }], text: 'Kragg the Ashen Champion holds the Proving Ring in the Crags. Face him. Alone, if you can.', done: 'You stood in the Ring and walked out. Few do.', reward: { xp: qx(23, 0.35), gold: 700 } };
    out[`p${k}3`] = { ...base, name: 'Fire of the Forge', giver: T, lvl: 24, pre: `p${k}2`, obj: [{ t: 'boss', m: 'vulkra' }, { t: 'collect', i: 'fember', n: 1, from: ['vulkra'], chance: 1 }], text: 'A promotion must be forged. Take the living ember from Vulkra\'s heart in Cinderdeep Forge.', done: 'The ember still burns. It will burn in you now.', reward: { xp: qx(24, 0.4), gold: 900 } };
    out[`p${k}4`] = { ...base, name: `The ${P}'s Oath`, giver: T, lvl: 25, pre: `p${k}3`, obj: [{ t: 'talk', npc: 'maren' }], text: `Take the ember to Elder Maren and swear the ${P}'s oath.`, done: `Rise, ${P}. Embervale needs you more than ever.`, reward: { xp: 0, gold: 1000, promote: 1 } };
  }
  return out;
}

// ---------- QUESTS ----------
// obj: {t:'kill', m:key, n} | {t:'collect', i:itemKey, n, from:[keys], chance} | {t:'talk', npc} | {t:'boss', m:key} | {t:'rival', n}
//      | {t:'goto', zone, x, z, r, label}   (explore / "go to X")
// quest flags: main, repeat, pre, cls (class-only), promo (promotion questline: true = 1st, 2 = 2nd; promo2 flag on the 2nd); reward: {xp, gold, item, pots, honor, promote}
export const QUESTS = {
  // ===== Main story — Chapter I "The Ember Wakes" =====
  m1: { main: true, name: 'A Stranger in Thornwick', giver: 'maren', lvl: 1, obj: [{ t: 'talk', npc: 'roderic' }], text: 'Captain Roderic needs every sword he can get. Go and introduce yourself.', done: 'You came. Good. Maren says you have a spark about you.', reward: { xp: qx(1, 0.35), gold: 20, pots: { hp1: 5, mp1: 5 } } },
  m2: { main: true, name: 'Ashes on the Wind', giver: 'roderic', lvl: 3, pre: 'm1', obj: [{ t: 'kill', m: 'imp', n: 8 }, { t: 'collect', i: 'twig', n: 4, from: ['imp'], chance: 0.45 }], text: 'Bramble Imps in Greenmoor are carrying burnt twigs. Nothing burns in Greenmoor. Find out why.', done: 'Charred... and warm still. Take these to the Elder. No, wait, I\'ll tell her. You keep fighting.', reward: { xp: qx(3, 0.5), gold: 80, item: { slot: 'weapon', rarity: 'green' } } },
  m2a: { main: true, name: 'The Burnt Grove', giver: 'roderic', lvl: 6, pre: 'm2', obj: [{ t: 'goto', zone: 'greenmoor', x: 70, z: -40, r: 12, label: 'the scorched grove' }, { t: 'kill', m: 'imp', n: 10 }], text: 'Scouts saw smoke over the eastern grove. Go and look, and deal with whatever is lighting fires.', done: 'An ember, buried in the roots. Maren must see this. And the wood beyond... Duskwood.', reward: { xp: qx(6, 0.4), gold: 110 } },
  m3: { main: true, name: 'Whispers in Duskwood', giver: 'maren', lvl: 8, pre: 'm2a', obj: [{ t: 'talk', npc: 'sylwen' }], text: 'The trees of Duskwood have gone hollow. Find Ranger Sylwen at her camp.', done: 'Maren sent you? Then she is more worried than she lets on.', reward: { xp: qx(8, 0.2), gold: 60 } },
  m3a: { main: true, name: 'Rot Beneath the Roots', giver: 'sylwen', lvl: 10, pre: 'm3', obj: [{ t: 'kill', m: 'grub', n: 12 }, { t: 'goto', zone: 'duskwood', x: -30, z: -60, r: 10, label: 'the rotting hollow' }], text: 'The grubs feed on something under the hollow. Thin them and see what lies beneath.', done: 'Black sap, flowing toward the Barrow. As I feared.', reward: { xp: qx(10, 0.4), gold: 160 } },
  m3b: { main: true, name: 'The Barrow Gate', giver: 'sylwen', lvl: 11, pre: 'm3a', obj: [{ t: 'kill', m: 'sapling', n: 8 }, { t: 'goto', zone: 'duskwood', x: 60, z: -80, r: 9, label: 'the gate of Mossgrave Barrow' }], text: 'Clear the walking saplings and scout the gate of Mossgrave Barrow.', done: 'The seal is broken from the inside. Something walked out. Or wants to.', reward: { xp: qx(11, 0.4), gold: 180 } },
  m4: { main: true, name: 'The Barrow Stirs', giver: 'sylwen', lvl: 12, pre: 'm3b', obj: [{ t: 'boss', m: 'grimmoss' }], text: 'Something old wears the Barrowlord\'s crown in Mossgrave Barrow. Put it back in the ground.', done: 'It held an ember shard in its chest. Take it to Maren. Quickly.', reward: { xp: qx(14, 0.8), gold: 400, item: { slot: 'helmet', rarity: 'green' } } },
  m5: { main: true, name: 'The Ember Shard', giver: 'sylwen', lvl: 14, pre: 'm4', obj: [{ t: 'talk', npc: 'maren' }], text: 'Bring the ember shard back to Elder Maren in Thornwick.', done: 'One of seven. If the others wake... Go to the Crags. Brann will know more.', reward: { xp: qx(14, 0.2), gold: 150 } },
  m5a: { main: true, name: 'Road to the Crags', giver: 'maren', lvl: 16, pre: 'm5', obj: [{ t: 'talk', npc: 'brann' }], text: 'Quartermaster Brann holds the outpost in the Ashen Crags. Find him.', done: 'Maren\'s hero? Good. I need one.', reward: { xp: qx(16, 0.2), gold: 180 } },
  m5b: { main: true, name: 'Cinders and Ash', giver: 'brann', lvl: 18, pre: 'm5a', obj: [{ t: 'kill', m: 'cgolem', n: 10 }, { t: 'collect', i: 'core', n: 5, from: ['cgolem'], chance: 0.4 }], text: 'The golems carry burning cores. Bring me five, I want to know what fuels them.', done: 'Ember-fire. Same as your shard. The Forge is waking.', reward: { xp: qx(18, 0.45), gold: 420 } },
  m5c: { main: true, name: 'The Gnoll Warband', giver: 'brann', lvl: 21, pre: 'm5b', obj: [{ t: 'kill', m: 'gnoll', n: 15 }, { t: 'goto', zone: 'ashen', x: 20, z: 80, r: 10, label: 'the gate of Cinderdeep Forge' }], text: 'The gnolls guard the road to the Forge. Break them and scout the gate.', done: 'Heat pours out of that gate like breath. Vulkra is awake.', reward: { xp: qx(21, 0.45), gold: 560 } },
  m6: { main: true, name: 'Mother of the Forge', giver: 'brann', lvl: 22, pre: 'm5c', obj: [{ t: 'boss', m: 'vulkra' }], text: 'The old dwarven forge is burning again, and it\'s not dwarves stoking it. Put out Vulkra.', done: 'Another shard. Burning hot. The cold north is next, Seer Ylva has seen it.', reward: { xp: qx(24, 0.8), gold: 1200, item: { slot: 'necklace', rarity: 'green' } } },
  m6a: { main: true, name: 'The North Wind', giver: 'brann', lvl: 26, pre: 'm6', obj: [{ t: 'talk', npc: 'ylva' }], text: 'Seer Ylva waits in Frostveil Reach. She sent word before you even killed Vulkra.', done: 'You took the long road. I saw that too.', reward: { xp: qx(26, 0.2), gold: 900 } },
  m7: { main: true, name: 'A Cold Heart', giver: 'ylva', lvl: 27, pre: 'm6a', obj: [{ t: 'collect', i: 'essence', n: 8, from: ['wraith'], chance: 0.4 }], text: 'The wraiths carry pieces of a frozen heart. Bring me their essence and I will see where it leads.', done: 'The Sepulcher. Of course. He never stayed dead.', reward: { xp: qx(27, 0.45), gold: 1500 } },
  m7a: { main: true, name: 'Trolls at the Pass', giver: 'ylva', lvl: 29, pre: 'm7', obj: [{ t: 'kill', m: 'troll', n: 12 }, { t: 'goto', zone: 'frostveil', x: 60, z: 40, r: 12, label: 'the high pass' }], text: 'The trolls hold the pass to the Sepulcher. Clear it and stand on the high pass.', done: 'From there you saw the Sepulcher. It saw you too.', reward: { xp: qx(29, 0.45), gold: 1700 } },
  m7b: { main: true, name: 'The Rime Key', giver: 'ylva', lvl: 31, pre: 'm7a', obj: [{ t: 'collect', i: 'rimekey', n: 3, from: ['yeti'], chance: 0.3 }], text: 'The Snowmauls swallowed the pieces of the Sepulcher key. Get them back. However you must.', done: 'Sticky. But whole. Now the door will open for you.', reward: { xp: qx(31, 0.45), gold: 2000 } },
  m8: { main: true, name: 'The Undying', giver: 'ylva', lvl: 32, pre: 'm7b', obj: [{ t: 'boss', m: 'hollowfrost' }], text: 'Hollowfrost guards the third shard in the Frozen Sepulcher. End him. Again.', done: 'Three shards. Return to Maren. Embervale owes you more than it can pay.', reward: { xp: qx(33, 0.8), gold: 4000, item: { slot: 'earring', rarity: 'green' } } },
  m9: { main: true, name: 'Embers Endure', giver: 'ylva', lvl: 33, pre: 'm8', obj: [{ t: 'talk', npc: 'maren' }], text: 'Bring the three shards home to Elder Maren.', done: 'Three of seven. Rest, hero. Then go north over Frostveil Pass. The Hierarch of Solspire has been waiting for you.', reward: { xp: qx(34, 0.3), gold: 2500 } },

  // ===== Thornwick =====
  r1: { name: 'Pest Control', giver: 'roderic', lvl: 1, obj: [{ t: 'kill', m: 'puffcap', n: 8 }], text: 'Puffcaps keep creeping toward the village. Stomp eight of them in Greenmoor.', done: 'Smells like mushrooms out there now. Better than smelling like Puffcap.', reward: { xp: qx(2, 0.3), gold: 25, item: { slot: 'boots', rarity: 'white' } } },
  r3: { name: 'Supply Run', giver: 'roderic', lvl: 3, obj: [{ t: 'talk', npc: 'hale' }], text: 'Farmer Hale is waiting on word from the garrison. Run out to his farm in Greenmoor.', done: 'Oh! The Captain sent you? Finally. Sit, sit. No, don\'t sit, I have work for you.', reward: { xp: qx(3, 0.15), gold: 20 } },
  r4: { name: 'Herbs for the Healer', giver: 'lissa', lvl: 9, obj: [{ t: 'collect', i: 'pelt2', n: 6, from: ['wolf'], chance: 0.45 }], text: 'Gloamwolf fur keeps my poultices warm. Bring me six pelts from Duskwood.', done: 'Soft. Warm. Slightly bitey still. Thank you.', reward: { xp: qx(9, 0.25), gold: 110, pots: { hp2: 3 } } },
  r2: { name: 'Blood on the Warfront', giver: 'roderic', lvl: 10, obj: [{ t: 'rival', n: 5 }], text: 'Rival adventurers are holding the Warfront. Defeat five of them and show them Thornwick bites back.', done: 'Ha! Marshal Kade will be pleased. So am I.', reward: { xp: qx(10, 0.3), gold: 300 } },
  // ===== Greenmoor =====
  g1: { name: 'Snapped Fences', giver: 'hale', lvl: 1, obj: [{ t: 'kill', m: 'mossback', n: 10 }], text: 'Mossbacks are chewing through my fences. Ten of \'em, that should send a message.', done: 'Fences\'ll hold now. Here, for your trouble.', reward: { xp: qx(1, 0.4), gold: 30, item: { slot: 'pants', rarity: 'white' } } },
  g2: { name: 'Spore Season', giver: 'hale', lvl: 2, obj: [{ t: 'collect', i: 'spore', n: 6, from: ['puffcap'], chance: 0.5 }], text: 'My wife makes a tonic from Puffcap spores. Fetch me six.', done: 'She\'ll be thrilled. I\'ll be... drinking it, I suppose.', reward: { xp: qx(2, 0.35), gold: 30, pots: { hp1: 5 } } },
  g7: { name: 'Shell Game', giver: 'hale', lvl: 3, obj: [{ t: 'collect', i: 'shell', n: 6, from: ['mossback'], chance: 0.5 }], text: 'Mossback shells make fine roof tiles. Six should patch the barn.', done: 'Look at that shine! The cows will be so dry.', reward: { xp: qx(3, 0.3), gold: 40 } },
  g6: { name: 'The Lost Cart', giver: 'hale', lvl: 4, obj: [{ t: 'goto', zone: 'greenmoor', x: -55, z: 45, r: 9, label: 'the overturned cart' }, { t: 'kill', m: 'puffcap', n: 6 }], text: 'My cart tipped over near the Puffcap patch. Go see what\'s left and clear the shrooms off it.', done: 'Mostly turnips. Mostly intact. Mostly.', reward: { xp: qx(4, 0.3), gold: 50 } },
  g3: { name: 'Bristle Trouble', giver: 'hale', lvl: 5, obj: [{ t: 'kill', m: 'boar', n: 12 }], text: 'Boars trampled the east field. Twelve should do.', done: 'Bacon for a month! You\'ve earned this.', reward: { xp: qx(5, 0.35), gold: 70, item: { slot: 'top', rarity: 'green' } } },
  g5: { name: 'Imp Mischief', giver: 'hale', lvl: 6, obj: [{ t: 'kill', m: 'imp', n: 14 }], text: 'The imps keep stealing my tools. Fourteen fewer imps, fourteen fewer thieves.', done: 'My hoe! My other hoe! You\'re a wonder.', reward: { xp: qx(7, 0.3), gold: 80 } },
  g4: { name: 'The Old Tusk', giver: 'hale', lvl: 8, obj: [{ t: 'collect', i: 'tusk', n: 1, from: ['oldtusk'], chance: 1 }], text: 'There\'s a monster boar in the far east. Old Tusk. Bring me his tusk.', done: 'By the soil... that\'s HIM. Take my old ring. It\'s lucky. Mostly.', reward: { xp: qx(9, 0.4), gold: 150, item: { slot: 'ring', rarity: 'green' } } },
  g10: { name: 'Mischief in the Grove', giver: 'hale', lvl: 4, obj: [{ t: 'collect', i: 'pixiedust', n: 6, from: ['pixie_sprite'], chance: 0.5 }], text: 'The sprites in the north-west grove keep souring my milk. Bring me their dust, I\'ll sour theirs.', done: 'Sparkly. Itchy. Thank you.', reward: { xp: qx(4, 0.3), gold: 45 } },
  g11: { name: 'Thorny Problem', giver: 'hale', lvl: 5, obj: [{ t: 'kill', m: 'pixie_thorn', n: 8 }], text: 'Thornpixies stab the sheep. The sheep are upset. I am upset.', done: 'The sheep send their regards.', reward: { xp: qx(5, 0.3), gold: 55, pots: { hp1: 5 } } },
  g8: { name: 'Bandits on the Road', giver: 'hale', lvl: 6, obj: [{ t: 'kill', m: 'bandit_cutthroat', n: 8 }, { t: 'kill', m: 'bandit_archer', n: 4 }], text: 'Cutthroats camp in the south-west and rob every cart. Teach them a lesson.', done: 'The road\'s safe again. Safer. Mostly.', reward: { xp: qx(7, 0.35), gold: 90, item: { slot: 'boots', rarity: 'green' } } },
  g9: { name: "Rask's Ledger", giver: 'hale', lvl: 8, pre: 'g8', obj: [{ t: 'collect', i: 'ledger', n: 1, from: ['rask'], chance: 1 }], text: 'Their chief, Rask, keeps a ledger of every farm he robs. Take it from him.', done: 'My name\'s in here six times! Six!', reward: { xp: qx(9, 0.35), gold: 160, item: { slot: 'earring', rarity: 'green' } } },
  gb: { name: 'Greenmoor Bounty', giver: 'hale', lvl: 4, repeat: true, obj: [{ t: 'kill', m: '*', n: 25 }], text: 'Thin out anything in Greenmoor. Twenty-five, any kind. I\'ll pay every time.', done: 'Same time tomorrow? Or now. Now\'s fine.', reward: { xp: qx(6, 0.12), gold: 60 } },
  // ===== Duskwood =====
  d1: { name: 'Eyes in the Dark', giver: 'sylwen', lvl: 8, obj: [{ t: 'kill', m: 'wolf', n: 12 }], text: 'Gloamwolves hunt in packs here. Thin them out.', done: 'The howling has softened. Thank you.', reward: { xp: qx(9, 0.3), gold: 120, item: { slot: 'boots', rarity: 'green' } } },
  d2: { name: 'Rotten to the Core', giver: 'sylwen', lvl: 9, obj: [{ t: 'collect', i: 'ichor', n: 8, from: ['grub'], chance: 0.45 }], text: 'Rotgrub ichor tells me how sick the soil is. Bring me eight vials.', done: 'Worse than I feared. The rot comes from the Barrow.', reward: { xp: qx(10, 0.3), gold: 130, pots: { hp2: 4, mp2: 4 } } },
  d3: { name: 'Hollow Hearts', giver: 'sylwen', lvl: 11, obj: [{ t: 'kill', m: 'sapling', n: 12 }], text: 'The saplings walk now. They should not. Lay them to rest.', done: 'Thank you. They are only trees again.', reward: { xp: qx(11, 0.3), gold: 180, item: { slot: 'pants', rarity: 'green' } } },
  d5: { name: 'Night Patrol', giver: 'sylwen', lvl: 12, obj: [{ t: 'goto', zone: 'duskwood', x: 80, z: -20, r: 10, label: 'the eastern watch-stones' }, { t: 'goto', zone: 'duskwood', x: -50, z: 30, r: 10, label: 'the western den' }], text: 'My rangers are stretched thin. Walk the eastern watch-stones and the western den for me.', done: 'Wolves at both. As always. At least now I know.', reward: { xp: qx(12, 0.2), gold: 150 } },
  d6: { name: 'Barrow Bones', giver: 'sylwen', lvl: 12, obj: [{ t: 'kill', m: 'skeleton', n: 10 }], text: 'The dead of Mossgrave Barrow are restless. Put ten of them down.', done: 'They will not walk again. I hope.', reward: { xp: qx(13, 0.3), gold: 200 } },
  d4: { name: 'Highway Robbery', giver: 'sylwen', lvl: 13, obj: [{ t: 'kill', m: 'bandit', n: 12 }, { t: 'collect', i: 'crate', n: 5, from: ['bandit'], chance: 0.4 }], text: 'Duskblade bandits raid our supply carts. Take back the crates.', done: 'Supplies! You\'re a better ranger than half my rangers.', reward: { xp: qx(14, 0.35), gold: 260, item: { slot: 'top', rarity: 'green' } } },
  d7: { name: 'Will-o\'-the-Barrow', giver: 'sylwen', lvl: 14, obj: [{ t: 'collect', i: 'wispglow', n: 6, from: ['wisp'], chance: 0.45 }], text: 'Barrow Wisps carry grave-light. Bring me six motes and I will make lanterns that keep the dead away.', done: 'Cold light. It will do.', reward: { xp: qx(14, 0.3), gold: 240 } },
  d8: { name: 'The Pack Leaders', giver: 'sylwen', lvl: 15, obj: [{ t: 'kill', m: 'wolf', n: 15 }, { t: 'kill', m: 'bandit', n: 8 }], text: 'The eastern pack has grown bold and the bandits feed them. Deal with both.', done: 'The wood is quieter. Go on, you are ready for the Crags.', reward: { xp: qx(16, 0.35), gold: 320, item: { slot: 'helmet', rarity: 'green' } } },
  d9: { name: 'The Hideout', giver: 'sylwen', lvl: 13, obj: [{ t: 'kill', m: 'bandit_cutthroat', n: 10 }, { t: 'kill', m: 'bandit_archer', n: 6 }], text: 'The road gangs have a hideout in the north-west of the wood. Break it.', done: 'They will scatter now. For a while.', reward: { xp: qx(14, 0.35), gold: 260 } },
  d10: { name: 'Captain Vex', giver: 'sylwen', lvl: 15, pre: 'd9', obj: [{ t: 'collect', i: 'vexmap', n: 1, from: ['vex'], chance: 1 }], text: 'Their leader, Captain Vex, carries a map of our patrol routes. I want it back. I do not want him back.', done: 'Good. Now I need new patrol routes.', reward: { xp: qx(16, 0.35), gold: 340, item: { slot: 'ring', rarity: 'green' } } },
  db: { name: 'Duskwood Bounty', giver: 'sylwen', lvl: 10, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Keep the wood safe. Thirty kills, any creature.', done: 'The wood thanks you, in its quiet way.', reward: { xp: qx(12, 0.12), gold: 160 } },
  // ===== Ashen Crags =====
  a1: { name: 'Cooling Off', giver: 'brann', lvl: 17, obj: [{ t: 'kill', m: 'cgolem', n: 12 }], text: 'Cinder Golems keep rolling into camp. Break twelve.', done: 'Good. My tent was on fire. It is less on fire now.', reward: { xp: qx(17, 0.3), gold: 400, item: { slot: 'helmet', rarity: 'green' } } },
  a2: { name: 'Feathers and Fury', giver: 'brann', lvl: 18, obj: [{ t: 'collect', i: 'feather', n: 8, from: ['harpy'], chance: 0.45 }], text: 'Harpy plumes make fine fletching. Bring eight.', done: 'Lovely. The archers will stop whining for a day.', reward: { xp: qx(19, 0.3), gold: 420, pots: { hp3: 4, mp3: 4 } } },
  a5: { name: 'Nests on the Ridge', giver: 'brann', lvl: 19, obj: [{ t: 'goto', zone: 'ashen', x: -20, z: -70, r: 12, label: 'the harpy nests' }, { t: 'kill', m: 'harpy', n: 12 }], text: 'The harpies nest on the northern ridge. Go up there and make them nest somewhere else.', done: 'Eggs, feathers and bones. Mostly bones. Ours, I think.', reward: { xp: qx(20, 0.3), gold: 460 } },
  a3: { name: 'The Ashfang Pack', giver: 'brann', lvl: 20, obj: [{ t: 'kill', m: 'gnoll', n: 15 }], text: 'The gnolls are massing. Break the pack before it breaks us.', done: 'That\'ll make them think twice. Gnolls rarely think once.', reward: { xp: qx(21, 0.3), gold: 560, item: { slot: 'weapon', rarity: 'green' } } },
  a6: { name: 'Thralls of the Forge', giver: 'brann', lvl: 22, obj: [{ t: 'kill', m: 'thrall', n: 12 }], text: 'Something enslaved the old forge workers. Free them, the only way left.', done: 'Rest now, lads.', reward: { xp: qx(23, 0.3), gold: 640 } },
  a4: { name: 'Scales of Flame', giver: 'brann', lvl: 22, obj: [{ t: 'collect', i: 'scale', n: 8, from: ['whelp'], chance: 0.4 }], text: 'Ember Whelp scales stay hot for years. The smiths want them.', done: 'Careful, they\'re... yes, they\'re hot. Told you.', reward: { xp: qx(23, 0.3), gold: 620, item: { slot: 'earring', rarity: 'green' } } },
  a7: { name: 'Molten Hearts', giver: 'brann', lvl: 24, obj: [{ t: 'collect', i: 'magma', n: 6, from: ['hound'], chance: 0.4 }], text: 'Magma Hounds have molten hearts. The forge-priests want six. Don\'t ask me why.', done: 'Still beating. Disgusting. Thank you.', reward: { xp: qx(25, 0.3), gold: 700 } },
  a8: { name: 'Whelp Season', giver: 'brann', lvl: 25, obj: [{ t: 'kill', m: 'whelp', n: 15 }], text: 'If the whelps grow up we are all dead. Make sure they don\'t.', done: 'Dragons, gone before they hatch properly. Good work, grim as it is.', reward: { xp: qx(25, 0.3), gold: 760, item: { slot: 'boots', rarity: 'green' } } },
  a9: { name: 'The Orc Warband', giver: 'brann', lvl: 21, obj: [{ t: 'kill', m: 'orc_grunt', n: 12 }, { t: 'kill', m: 'orc_shaman', n: 6 }], text: 'An orc warband has made camp in the south-west. Thin their ranks before they march.', done: 'Orcs AND gnolls. This place.', reward: { xp: qx(22, 0.35), gold: 600 } },
  a10: { name: 'Warchief Grukk', giver: 'brann', lvl: 23, pre: 'a9', obj: [{ t: 'kill', m: 'grukk', n: 1 }, { t: 'collect', i: 'warbanner', n: 3, from: ['orc_brute'], chance: 0.4 }], text: 'Kill their warchief and bring me their banners. No banners, no warband.', done: 'Burn them? No... I\'ll hang them in the mess tent.', reward: { xp: qx(24, 0.4), gold: 720, item: { slot: 'necklace', rarity: 'green' } } },
  ab: { name: 'Crags Bounty', giver: 'brann', lvl: 18, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Thirty kills in the Crags. Standing order.', done: 'Paid in full. Go again.', reward: { xp: qx(21, 0.12), gold: 400 } },
  // ===== Frostveil =====
  f1: { name: 'Webs of Ice', giver: 'ylva', lvl: 26, obj: [{ t: 'kill', m: 'gspider', n: 14 }], text: 'The glacier spiders spin traps across the pass. Clear them.', done: 'The pass is open. I saw that it would be.', reward: { xp: qx(26, 0.3), gold: 1100, item: { slot: 'boots', rarity: 'green' } } },
  f8: { name: 'Survey the Reach', giver: 'ylva', lvl: 27, obj: [{ t: 'goto', zone: 'frostveil', x: -10, z: -60, r: 12, label: 'the wraith fields' }, { t: 'goto', zone: 'frostveil', x: 90, z: -50, r: 12, label: 'the eastern glacier' }], text: 'I see the Reach in dreams, but dreams lie. Walk it for me: the wraith fields and the eastern glacier.', done: 'Exactly as I dreamt. Except colder. Dreams are never cold enough.', reward: { xp: qx(27, 0.2), gold: 1000 } },
  f4: { name: 'Wraith Hunt', giver: 'ylva', lvl: 28, obj: [{ t: 'kill', m: 'wraith', n: 15 }], text: 'The wraiths whisper my name at night. Make them stop.', done: 'Silence. Blessed silence.', reward: { xp: qx(28, 0.3), gold: 1200 } },
  f2: { name: 'Troll Toll', giver: 'ylva', lvl: 29, obj: [{ t: 'kill', m: 'troll', n: 12 }], text: 'Frost trolls demand a toll from travellers. Pay them in steel.', done: 'They will not charge anyone again.', reward: { xp: qx(30, 0.3), gold: 1300, item: { slot: 'ring', rarity: 'green' } } },
  f3: { name: 'Pelts for the Cold', giver: 'ylva', lvl: 31, obj: [{ t: 'collect', i: 'pelt', n: 8, from: ['yeti'], chance: 0.4 }], text: 'Bring me Snowmaul pelts. The village children are cold.', done: 'Warm children, happy seer. Thank you.', reward: { xp: qx(31, 0.3), gold: 1500, item: { slot: 'top', rarity: 'green' } } },
  f5: { name: 'Knights of Rime', giver: 'ylva', lvl: 32, obj: [{ t: 'kill', m: 'fknight', n: 12 }], text: 'Hollowfrost\'s knights guard the Sepulcher halls. Break their oath.', done: 'Their armor is still cold. It always will be.', reward: { xp: qx(32, 0.3), gold: 1700 } },
  f6: { name: 'Shadow Ash', giver: 'ylva', lvl: 33, obj: [{ t: 'collect', i: 'shadeash', n: 6, from: ['shade'], chance: 0.4 }], text: 'Sepulcher Shades leave ash that shows me the future. Six handfuls, please.', done: 'Hm. The future is... later. Thank you.', reward: { xp: qx(33, 0.3), gold: 1800 } },
  f7: { name: 'King of the Snowmauls', giver: 'ylva', lvl: 34, obj: [{ t: 'kill', m: 'yeti', n: 15 }], text: 'The Snowmauls grow bolder each winter. Show them who rules the Reach.', done: 'You, apparently. Long live the Snow Queen. King. Hero.', reward: { xp: qx(34, 0.3), gold: 2000, item: { slot: 'necklace', rarity: 'green' } } },
  f9: { name: 'Orcs in the Snow', giver: 'ylva', lvl: 30, obj: [{ t: 'kill', m: 'orc_brute', n: 10 }, { t: 'kill', m: 'orc_shaman', n: 8 }], text: 'Frost orcs camp in the south-west. Their shamans call the blizzards. Stop them.', done: 'The wind is softer already.', reward: { xp: qx(31, 0.35), gold: 1500 } },
  fb: { name: 'Frostveil Bounty', giver: 'ylva', lvl: 27, repeat: true, obj: [{ t: 'kill', m: '*', n: 30 }], text: 'Thirty kills in Frostveil. The cold never ends, neither does this job.', done: 'Again tomorrow. And the day after.', reward: { xp: qx(30, 0.12), gold: 900 } },
  // ===== Warfront =====
  w1: { name: 'Honor Bound', giver: 'kade', lvl: 10, repeat: true, obj: [{ t: 'rival', n: 3 }], text: 'Defeat three rivals on the Warfront.', done: 'Not bad. Here\'s your Honor.', reward: { xp: qx(12, 0.08), gold: 120, honor: 25 } },
  w2: { name: 'Warfront Veteran', giver: 'kade', lvl: 20, repeat: true, obj: [{ t: 'rival', n: 6 }], text: 'Six rivals. Prove you are a veteran and not a tourist.', done: 'A veteran, then. Here.', reward: { xp: qx(22, 0.1), gold: 400, honor: 60 } },
  // ===== Class promotion questlines (Lv 22-25) =====
  ...promoQuests(),
};

// ================= RAID (owner: raid engineer, js/raid.js + js/companions.js; see tools/CONTRACT-raid.md) =================
MONSTERS.vyrnax = { name: 'Emberwyrm Vyrnax', kind: 'vyrnax', model: 'vyrnax', color: 0x241c1e, accent: 0xff5a1a, glow: 0xff7a2a, scale: 1.8, boss: true };
MONSTERS.ember_spawn = { name: 'Ember Spawn', kind: 'ember_spawn', model: 'ember_spawn', color: 0x3a2a26, accent: 0xff6a1a, glow: 0xff6a1a, scale: 0.9 };
MONSTERS.ember_pylon = { name: 'Ember Pylon', kind: 'ember_pylon', model: 'ember_pylon', color: 0x3a3236, accent: 0xff6a1a, glow: 0xff6a1a, scale: 1, passive: true };
NPCS.mercenary = { name: 'Captain Varek', title: 'Mercenary Captain', look: { robe: 0x5a3a2a, armor: true, hair: 0x2a2018, beard: true, trim: 0xc8a040 }, services: ['mercs'], greet: 'Swords for hire. Shields, bows and healing hands too. Coin up front.' };
NPCS.raidmerc = { name: 'Sergeant Kira', title: 'Mercenary Captain', look: { robe: 0x7a2a1a, armor: true, hair: 0xd8d8d8, trim: 0xffa040 }, services: ['mercs'], greet: 'Nobody walks into that crater alone and walks out. Hire my people.' };
NPCS.raidvendor = { name: 'Ember-Warden Dagny', title: 'Raid Quartermaster', look: { robe: 0x3a1a14, armor: true, hair: 0xff7a3a, trim: 0xffc840 }, services: ['raidshop'], greet: 'Bring me Raid Embers from the wyrm\'s hoard and I\'ll forge you something worth dying for.' };
ZONES.town.npcs.push({ id: 'mercenary', x: -24, z: -14 });
// Mercenary captains at every field camp (gameplay): Z.mercs = extra NPCs that do NOT get their own camp built; same hire panel/rules (services 'mercs')
const MERC_CAMPS = { greenmoor: ['merc_greenmoor', 'Hedge-Knight Orla', 0x4a6a2a, 'Greenmoor folk pay in turnips. You pay in gold.'],
  duskwood: ['merc_duskwood', 'Ranger-Captain Bren', 0x2a3a2a, 'The wood eats lone travellers. Take a blade or two along.'],
  ashen: ['merc_ashen', 'Sellsword Garrick', 0x6a3a1a, 'Gnolls, golems, gold. I only care about the last one.'],
  frostveil: ['merc_frostveil', 'Captain Yrsa Coldhand', 0x5a7a9a, 'Cold steel for cold roads. Hire before the pass, not after.'] };
for (const [z, [id, name, robe, greet]] of Object.entries(MERC_CAMPS)) {
  NPCS[id] = { name, title: 'Mercenary Captain', look: { robe, armor: true, hair: 0x3a2a1a, trim: 0xc8a040, beard: id === 'merc_ashen' }, services: ['mercs'], greet };
  const n = ZONES[z].npcs[0]; ZONES[z].mercs = [{ id, x: n.x + 5, z: n.z + 5 }]; // camp NPC +5/+5: open ground east of the camp fire, off the portal path
}
ZONES['caldera'] = {
  name: 'Cinder Caldera', kind: 'raid', raid: true, size: 140, spawns: [], lvl: '30–35 · Raid', minLevel: 30,
  sky: 0x2a0a06, fog: 0x3a140c, ground: [0x3a2a24, 0x4a3226, 0x241a16], seed: 61, lava: true,
  spawn: [0, 52], arena: { x: 0, z: -5, r: 30 },
  portals: [{ to: 'ashen', x: 0, z: 61, label: 'Ashen Crags' }],
  npcs: [{ id: 'raidmerc', x: -9, z: 50 }, { id: 'raidvendor', x: 9, z: 50 }],
};
// Portal from Ashen Crags (gated Lv 30 by Z.minLevel; the m9 story gate is intentionally NOT required — see CONTRACT-raid.md)
if (!ZONES.ashen.portals.some((p) => p.to === 'caldera')) ZONES.ashen.portals.push({ to: 'caldera', x: 40, z: -102, label: 'Cinder Caldera (Raid)', lvl: 30 });
ZONE_MAP_POS['caldera'] = [0.6, 0.22];
// Raid loot sets (piece-count bonuses through the existing JEWEL_SETS/bonus-set system)
JEWEL_SETS.wyrmforged = { name: 'Wyrmforged', pieces: ['helmet', 'top', 'pants', 'boots'], size: 4, bonus: { 2: { hpPct: 8, dr: 3 }, 4: { dmgPct: 12, crit: 4 } }, raid: true, skill: 'Wyrmfire (4): critical hits erupt in wyrmfire around the target (every 6 s)' };
JEWEL_SETS.hoard = { name: "Vyrnax's Hoard", pieces: ['necklace', 'earring', 'ring', 'ring'], size: 4, bonus: { 2: { crit: 5, critDmg: 16 }, 4: { dmgPct: 12, dr: 5 } }, raid: true };
// ---------- Level 60 expansion content (Chapter 5+): zones/mobs/NPCs live in data60.js ----------
const ZONES_PRE_EXP = new Set(Object.keys(ZONES)); // owner (12-19): zones added by the expansion (Ch5-7) are flagged exp: true
installLv60({ ZONES, MONSTERS, NPCS, BOSS_UNIQUES, UNIQUE_WEAPONS, ZONE_MAP_POS, QUESTS, QUEST_ITEMS, CHAPTERS, SETS, qx });
installC6({ ZONES, MONSTERS, NPCS, BOSS_UNIQUES, UNIQUE_WEAPONS, ZONE_MAP_POS, QUESTS, QUEST_ITEMS, CHAPTERS, SETS, qx });
installPromo2({ ZONES, NPCS, QUESTS, QUEST_ITEMS, qx });
installC7({ ZONES, MONSTERS, NPCS, BOSS_UNIQUES, UNIQUE_WEAPONS, ZONE_MAP_POS, QUESTS, QUEST_ITEMS, CHAPTERS, SETS, qx });
for (const k of Object.keys(ZONES)) if (!ZONES_PRE_EXP.has(k) && !ZONES[k].promo && ZONES[k].kind !== 'arena') ZONES[k].exp = true;
installEnc({ QUESTS, qx });
// world map with the Lv60 lands: the original continent fills the left ~60%, the Sunward Reaches (Ch5-7) the east
{ const NEW = { solspire: [0.71, 0.36], stormbreak: [0.73, 0.6], thornwild: [0.84, 0.72], bastion: [0.95, 0.86], glasswind: [0.84, 0.46], observatory: [0.95, 0.56], starfall: [0.9, 0.26], voidscar: [0.74, 0.12], ashthrone: [0.9, 0.06] };
  for (const k of Object.keys(ZONE_MAP_POS)) if (!NEW[k]) ZONE_MAP_POS[k] = [+(0.04 + ZONE_MAP_POS[k][0] * 0.56).toFixed(3), ZONE_MAP_POS[k][1]];
  Object.assign(ZONE_MAP_POS, NEW);
  ['solspire', 'stormbreak', 'thornwild', 'glasswind', 'starfall', 'voidscar'].forEach((k, i) => { if (ZONES[k]) ZONES[k].mapCol = 5 + i; }); }
// Lv36+ quest XP: questing carries ~37-39% of Lv36-55 (Lv25-34 is ~28%) and ~50% of Lv56-60 (53 quests in 4 levels); grinding/dungeons/champions do the rest
for (const q of Object.values(QUESTS)) if (q.lvl >= 36 && q.reward?.xp) q.reward.xp = sig3(q.reward.xp * (q.lvl < 47 ? 0.62 : q.lvl < 56 ? 0.46 : 0.21));
