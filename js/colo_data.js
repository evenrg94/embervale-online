// Embervale Online — The Sunken Colosseum: pure data + rules shared by the game (js/colosseum.js) and the multiplayer
// server (server/src/raid_colosseum.js). No three.js, no DOM: registering into data.js tables happens at import time,
// exactly as colosseum.js did before (it re-exports everything from here, so nothing else changes for the game).
import * as D from './data.js';
// =====================================================================================================
// DATA (registered into data.js tables at import time — game.js imports this right after raid.js)
// =====================================================================================================
export const ZONE = 'colosseum', BOSS_LVL = 62, MOB_LVL = 60;
D.ZONES[ZONE] = {
  name: 'The Sunken Colosseum', kind: 'raid', colosseum: true, legends: true, size: 150, spawns: [], lvl: '58–60 · Raid', minLevel: 58,
  sky: 0x8ac4dc, fog: 0xa8d0d8, ground: [0xd8c098, 0xc8b088, 0x8a8a7a], seed: 73,
  spawn: [0, 54], arena: { x: 0, z: -10, r: 28 }, ante: { x0: -21, x1: 21, z0: 37, z1: 68 },
  portals: [{ to: 'solspire', x: 0, z: 64, label: 'Solspire' }],
  npcs: [{ id: 'colo_steward', x: -11, z: 47 }, { id: 'colo_merc', x: 13, z: 52 }],
};
if (D.ZONES.solspire && !D.ZONES.solspire.portals.some((p) => p.to === ZONE)) D.ZONES.solspire.portals.push({ to: ZONE, x: 46, z: 30, label: 'The Sunken Colosseum (Raid)', lvl: 58 });
D.ZONE_MAP_POS[ZONE] = [0.79, 0.3];
D.NPCS.colo_steward = { name: 'Steward Maelo', title: 'Arena Steward', look: { robe: 0x1e6a7a, armor: false, hair: 0xd8d8d8, beard: true, trim: 0xd8b04a }, services: ['coloshop'], greet: 'The sea took the city, not the games. Step into the ring when you are ready — the crowd is always ready.' };
D.NPCS.colo_merc = { name: 'Captain Brisa Saltblade', title: 'Mercenary Captain', look: { robe: 0x2a5a6a, armor: true, hair: 0x3a2a1a, trim: 0xd8b04a }, services: ['mercs'], greet: 'Champions die alone. Smart ones hire friends — Bane included, if your purse can bear it.' };
export const MON = {
  colo_netcaster: { name: 'Sella the Netcaster', model: 'gladiator', gear: 'net', color: 0x6a4a30, accent: 0x2ab8a8, glow: 0x7ae8ff, skin: 0xc89070, hair: 0x2a1a12, scale: 1.3 },
  colo_tridentier: { name: 'Kael of the Tide', model: 'gladiator', gear: 'trident', color: 0x4a3a2a, accent: 0x2a8ac8, glow: 0x7ae8ff, skin: 0xa8704a, scale: 1.35 },
  colo_orrun: { name: 'Beastmaster Orrun', model: 'gladiator', gear: 'whip', color: 0x5a3a22, accent: 0xc8a040, glow: 0xffc84a, skin: 0x8a5a3a, scale: 1.45 },
  colo_beast: { name: 'Arena Sabrecat', model: 'quad', ears: true, color: 0xc8984a, accent: 0x3a2a1a, glow: 0xffa040, scale: 1.25 },
  colo_colossus: { name: 'The Siege Colossus', model: 'colossus', color: 0x9a9284, accent: 0x2a9a8a, glow: 0xffa040, scale: 1.9 },
  colo_duelist_a: { name: 'Vey, the Bright Mirror', model: 'gladiator', gear: 'twin', color: 0xe8e8f0, accent: 0x4ae0ff, glow: 0x7af0ff, skin: 0xe0c0a0, hair: 0xe8e8f0, scale: 1.25 },
  colo_duelist_b: { name: 'Vos, the Dark Mirror', model: 'gladiator', gear: 'twin', color: 0x2a2a34, accent: 0xff4a6a, glow: 0xff6a8a, skin: 0x8a6a5a, hair: 0x1a1a22, scale: 1.25 },
  colo_varok: { name: 'Lanista Varok, the Undying', model: 'gladiator', gear: 'lanista', color: 0x8a6a3a, accent: 0xd8b04a, glow: 0xffc84a, skin: 0xb07a5a, hair: 0x2a1a12, scale: 2.1, boss: true },
};
Object.assign(D.MONSTERS, MON);
// Champion's Regalia: orange accessory set with 2/3/4-piece bonuses (bonus-set system, item.jset)
D.JEWEL_SETS.regalia = { name: "Champion's Regalia", pieces: ['necklace', 'earring', 'ring', 'ring'], size: 4, bonus: { 2: { crit: 6, critDmg: 18 }, 3: { hpPct: 6, dr: 3 }, 4: { dmgPct: 14, dr: 5 } }, raid: true };
export const SIG = { fighter: { sword_shield: 'Tidebreaker', greatsword: 'Tidebreaker Greatblade', greataxe: 'Tidebreaker Cleaver' }, cleric: "Steward's Saltmace", archer: 'Riptide Recurve', mage: 'Drowned Crown Staff' };
// weapon types 2026-12-18: names for the second type of each class (the SIG names above stay on mace / bow / staff)
export const SIG_ALT = { hammer: "Steward's Tidemaul", crossbow: 'Riptide Arbalest', wand: 'Drowned Crown Wand' };
export const SHIELDS = { fighter: 'Bulwark of the Sunken Gate', cleric: "Champion's Tideguard" };
export const REGALIA = { necklace: "Champion's Torc", earring: "Crowd's Roar Earring", ring: 'Laurel Signet' };
export const MOUNT = { key: 'tidecharger', name: 'Tidecharger', kind: 'tidecharger', spd: 2.0 };
export const TITLE = 'Grand Champion';
export const VENDOR = [
  { id: 'cr:ring', kind: 'regalia', slot: 'ring', cost: 5 }, { id: 'cr:earring', kind: 'regalia', slot: 'earring', cost: 6 }, { id: 'cr:necklace', kind: 'regalia', slot: 'necklace', cost: 6 },
  { id: 'cw:weapon', kind: 'weapon', slot: 'weapon', cost: 16 }, { id: 'cw:shield', kind: 'shield', slot: 'offhand', cost: 12, classes: ['fighter', 'cleric'] },
];

// ---------- weekly modifiers ----------
export const MODS = {
  nomercy: { name: 'No Mercy', icon: '💔', desc: 'Healing −60%' },
  frenzy: { name: 'Frenzy', icon: '⚡', desc: 'Enemies +35% move and attack speed' },
  glass: { name: 'Glass Arena', icon: '🔮', desc: 'Everyone deals and takes +40% damage' },
  tide: { name: 'Rising Tide', icon: '🌊', desc: 'The outer ring floods and hurts; the safe area shrinks' },
  blood: { name: 'Bloodbound', icon: '🩸', desc: 'Enemies heal 20% of the damage they deal' },
  iron: { name: 'Ironhide', icon: '🛡️', desc: 'Enemies +60% defense, −15% HP' },
  volatile: { name: 'Volatile', icon: '💥', desc: 'Enemies explode on death (telegraphed)' },
  wrath: { name: "Crowd's Wrath", icon: '🗡️', desc: 'Spears rain down every few seconds' },
};
export const MOD_KEYS = Object.keys(MODS);
// ISO-8601 week (UTC): weeks start Monday, week 1 holds the year's first Thursday
export function isoWeek(t = Date.now()) {
  const d = new Date(t), day = (d.getUTCDay() + 6) % 7; // Monday = 0
  const thu = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3), y = new Date(thu).getUTCFullYear();
  const w = 1 + Math.floor((thu - Date.UTC(y, 0, 1)) / 86400000 / 7), monday = thu - 3 * 86400000;
  return { year: y, week: w, key: `${y}-W${String(w).padStart(2, '0')}`, resetsAt: monday + 7 * 86400000 };
}
const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// 4 distinct modifiers for a week, deterministic from the week number (same for every player). Knob coloForceMods = 4 digits 1-8
// (index into MOD_KEYS, 1-based) overrides it for testing; coloWeekOffset shifts the week (preview next week's set).
// knob(k, def): the live game_knobs reader (client: companions.knob; server: the server's knob cache) — both read the same table.
export function weeklyMods(t = Date.now(), knob = (k, d) => d) {
  const f = Math.round(knob('coloForceMods', 0));
  if (f >= 1111) { const ds = String(f).split('').map((x) => MOD_KEYS[+x - 1]).filter(Boolean); if (ds.length >= 4) return ds.slice(0, 4); }
  const W = isoWeek(t + Math.round(knob('coloWeekOffset', 0)) * 7 * 86400000), r = mulberry(W.year * 100 + W.week * 7919), pool = MOD_KEYS.slice();
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, 4);
}
export const STAGES = [
  { key: 'w1', name: 'The Net and the Tide', icon: '🕸️', spawn: [['colo_netcaster', 1], ['colo_tridentier', 2]] },
  { key: 'w2', name: 'Beastmaster Orrun', icon: '🐆', spawn: [['colo_orrun', 0], ['colo_beast', 1], ['colo_beast', 2], ['colo_beast', 0]] },
  { key: 'w3', name: 'The Siege Colossus', icon: '🗿', spawn: [['colo_colossus', 0]] },
  { key: 'w4', name: 'The Mirror Duelists', icon: '🪞', spawn: [['colo_duelist_a', 1], ['colo_duelist_b', 2]] },
  { key: 'boss', name: 'Lanista Varok, the Undying', icon: '👑', spawn: [['colo_varok', 0]] },
];
// per-enemy base HP (solo, before coloHpMult and party scaling); Varok = coloBossHp
export const BASE_HP = { colo_netcaster: 65000, colo_tridentier: 65000, colo_orrun: 70000, colo_beast: 25000, colo_colossus: 200000, colo_duelist_a: 90000, colo_duelist_b: 90000 };
export const AUTO = { // melee autos: [mult, cd, range, speed]
  colo_netcaster: [0.5, 1.6, 3.2, 5], colo_tridentier: [0.55, 1.7, 3.8, 5], colo_orrun: [0.5, 1.8, 3.4, 5], colo_beast: [0.32, 1.2, 2.9, 7],
  colo_colossus: [0.9, 2.6, 5.2, 2.2], colo_duelist_a: [0.36, 1.0, 3.0, 6.5], colo_duelist_b: [0.36, 1.0, 3.0, 6.5], colo_varok: [0.85, 1.9, 4.6, 4.6],
};
