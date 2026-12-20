// Item generation, stat math, quest helpers. Pure functions (no 3D, no DOM).
import { CLASSES, PROMOTIONS, promoDef, WEAPON_TYPES, SKILL_TREES, SET_SKILLS, STATS, SETS, GEAR_NAMES, ACC_NAMES, SUFFIXES, BUFFS, TIERS, tierOf, ENHANCE, CONSUMABLES, QUEST_ITEMS, BOSS_JEWELS, LEVEL_CAP, JEWEL_SETS, PVP_GEAR, PVP_PIECES, DROP_SETS, ELITE_ARMOR_B1, BOSS_UNIQUES, WEAPON_RARITY, ROLL_LEVELS, OFFHAND_CLASSES, TWO_HANDED, UNIQUE_WEAPONS, ULTRA_WEAPONS, ULTRA_LVL, SHIELD_NAMES, ULTRA_SHIELDS, RAID_SHIELDS, GEAR_TUNE, NAMED_TUNE, CLASS_ARMOR_MULT, ACC_RARITY, ACC_THEMES, BUILD_WEIGHTS, CLASS_WTYPES, WTYPE_NAMES, UNIQUE_ALT, wtypeVal } from './data.js';

export const state = {}; // shared runtime state (G)
let uidN = Date.now() % 1e6;
export const uid = () => (++uidN).toString(36) + Math.random().toString(36).slice(2, 6);
export const rand = (a, b) => a + Math.random() * (b - a);
export const randi = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (a) => a[Math.floor(Math.random() * a.length)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ACC = ['necklace', 'earring', 'ring'];
export const isAcc = (slot) => ACC.includes(slot);
const ARMOR_MULT = CLASS_ARMOR_MULT; // live-tunable (data.js GEAR_TUNE / admin Gear tab)
const SLOT_ARMOR = { top: 1, pants: 0.75, boots: 0.5, helmet: 0.6 };
// Class stat focus for gear rolls (first two weigh more).
// each class's off-class stat (v0.15: converts into something useful instead of doing nothing; re-rolls / 4-stat rolls avoid it)
export const OFF_STAT = { fighter: 'int', cleric: 'int', archer: 'int', mage: 'str' };
export const PRIMARY = { fighter: ['str', 'end', 'dex'], cleric: ['str', 'spr', 'end'], archer: ['str', 'dex', 'end'], mage: ['int', 'spr', 'end'] };
const primPick = (cls) => { const P = PRIMARY[cls]; const r = Math.random(); return r < 0.42 ? P[0] : r < 0.8 ? P[1] : P[2]; };

// ---------- generation ----------
// opts: {slot, rarity, lvl, cls, set (set def), tier}
// ---------- loot v2: floor -> cap rolls (tools/DESIGN-loot-v2.md) ----------
// ROLL_SKEW (1.5): roll = floor + (cap - floor) * u^1.5, u uniform (design pillar: perfect rolls are rare).
export const ROLL_SKEW = 1.5;
// floor = value at the item level, cap = value at item level + 5 (exact when the generator knows its formula, else
// floor x (lvl+5)/lvl), at most floor x2 and floor+2 for single-digit values. Rolls are uniform; never below the floor.
export function capOf(floor, lvl, exact) {
  let c = exact != null ? exact : floor * (lvl + GEAR_TUNE.rollLevels) / Math.max(1, lvl);
  c = Math.min(c, floor * GEAR_TUNE.rollCapX); if (floor < 10) c = Math.min(c, floor + 2);
  return Math.max(floor, c);
}
// it.stats / it.buffs / it.dmg / it.armor / it.block hold FLOOR values on entry; exact = {key: cap} overrides.
// Writes the rolled values, item.roll = {key: [floor, cap]} and item.rollPct (0-100, average roll quality).
export function applyRolls(it, exact = {}) {
  const roll = {}, q = [];
  const one = (key, floor, dec) => {
    const [f, c] = rollRange(floor, it.lvl, exact[key], dec);
    const u = Math.pow(Math.random(), GEAR_TUNE.rollSkew); // bottom-weighted: high rolls are rare (mean ~40% of the range, P(>90%) ~7%)
    const v = dec ? +(f + u * (c - f)).toFixed(1) : Math.min(c, f + Math.floor(u * (c - f + 1)));
    roll[key] = [f, c]; if (c > f) q.push((v - f) / (c - f));
    return v;
  };
  for (const k of Object.keys(it.stats || {})) it.stats[k] = one(k, it.stats[k]);
  for (const k of Object.keys(it.buffs || {})) it.buffs[k] = one(k, it.buffs[k], true);
  for (const k of ['dmg', 'armor', 'block', 'res']) if (it[k]) it[k] = one(k, it[k], k === 'block');
  it.roll = roll; it.rollPct = q.length ? Math.round(q.reduce((a, b) => a + b, 0) / q.length * 100) : 100;
  it.gv = GEAR_VER; // made with the current gear formulas (migrateGear leaves it alone)
  return it;
}
// ---- gear rebalance migration (v0.20): items made before the gear curve are rescaled once, on load ----
// it.gv: gear formula version (absent = before v0.20). Floor, cap and the rolled value of every primary stat, damage, armor and Resist
// are multiplied by the same factor, so the roll % is kept. Block %, buffs and enhancement gains are not touched.
export const GEAR_VER = 2;
export function gearMigrateFactor(it) {
  let f = gearCurve(it.lvl || 1);
  if (it.raid === 'wyrmforged') f *= (GEAR_TUNE.raidMult ?? 1.2) / 1.2; // Wyrmforged was x1.2
  else if (it.pvp && !isAcc(it.slot)) f *= (GEAR_TUNE.pvpMult ?? 1.05) / 1.05; // PvP armor was x1.05
  else if (it.set && it.setTier != null && !it.pvp) f *= GEAR_TUNE.setMult ?? 1; // dungeon blue sets were x1
  return f;
}
export function migrateGear(it) {
  if (!it || it.type !== 'gear' || (it.gv || 0) >= GEAR_VER) return false;
  const f = gearMigrateFactor(it), L = it.lvl || 1; it.gv = GEAR_VER;
  if (Math.abs(f - 1) < 1e-6) return true;
  // damage / Resist (and armor of plain drops) have exact caps = the value at lvl + rollLevels, which now includes the curve there too
  const fc = gearCurve(L + GEAR_TUNE.rollLevels) / gearCurve(L), exactArmor = !(it.set || it.jset || it.raid === 'wyrmforged');
  const sc = (v, m = f) => Math.max(1, Math.round(v * m));
  const cur = (k) => (k in (it.stats || {}) ? it.stats[k] : it[k]), put = (k, v) => { if (k in (it.stats || {})) it.stats[k] = v; else it[k] = v; };
  for (const k of [...Object.keys(it.stats || {}), 'dmg', 'armor', 'res']) {
    const v = cur(k); if (!v) continue;
    const r = it.roll?.[k];
    if (!r) { put(k, sc(v)); continue; }
    const [a, b] = r, q = b > a ? Math.min(1, Math.max(0, (v - a) / (b - a))) : 0; // keep the roll position
    const A = sc(a), B = Math.max(A, sc(b, (k === 'dmg' || k === 'res' || (k === 'armor' && exactArmor)) ? f * fc : f));
    it.roll[k] = [A, B]; put(k, A + Math.round(q * (B - A)));
  }
  pruneRoll(it);
  return true;
}
// [floor, cap] exactly as applyRolls stores them (used by the admin Gear table preview too)
export function rollRange(floor, lvl, exact, dec) {
  const f = dec ? +floor.toFixed(1) : Math.max(1, Math.round(floor));
  const c = dec ? +capOf(f, lvl, exact).toFixed(1) : Math.round(capOf(f, lvl, exact));
  return [f, c];
}
// ---- gear progression curve (v0.20 gear rebalance, tools/t_gear_curve.py) ----
// Every level-scaled gear value (weapon damage, armor, primary stats, Resist) grows an extra curveLvl per level above curveFrom,
// the same pace as expansion monster HP (hardHp 3%/level from Lv35), so newer gear clearly beats older gear. Knobs gt_curveFrom / gt_curveLvl.
export const gearCurve = (L) => 1 + (GEAR_TUNE.curveLvl || 0) * Math.max(0, (L || 1) - (GEAR_TUNE.curveFrom ?? 35));
// shared formulas (generation + admin preview)
export const statCoef = (i) => [GEAR_TUNE.coef1, GEAR_TUNE.coef2, GEAR_TUNE.coef3, GEAR_TUNE.coef4][Math.min(3, i)];
export const weaponDmgAt = (L, R, wt) => (GEAR_TUNE.wDmgBase + L * GEAR_TUNE.wDmgLvl) * 1.12 * R.dmg * (wt && WEAPON_TYPES[wt] ? WEAPON_TYPES[wt].dmg ?? 1 : 1) * gearCurve(L);
export const armorAt = (L, slot, cls, rarity) => (GEAR_TUNE.aBase + L * GEAR_TUNE.aLvl) * SLOT_ARMOR[slot] * ARMOR_MULT[cls] * (rarity === 'green' ? 1.1 : 1) * gearCurve(L);
export const shieldArmorAt = (L, R) => (GEAR_TUNE.aBase + L * GEAR_TUNE.aLvl) * 0.6 * 1.25 * R.arm * gearCurve(L);
// rarity row with a named weapon's multipliers (admin "Named weapons" table)
export function tunedRarity(rk, nkey) {
  const R0 = WEAPON_RARITY[rk] || WEAPON_RARITY.white, m = (nkey && NAMED_TUNE[nkey]) || {};
  return { ...R0, dmg: R0.dmg * (m.dmg ?? 1), arm: R0.arm * (m.dmg ?? 1), st: R0.st * (m.st ?? 1) };
}
// drop roll entries for keys an item no longer has (generators that clear stats) and recompute rollPct
export function pruneRoll(it) {
  if (!it?.roll) return it;
  for (const k of Object.keys(it.roll)) if (!(k in (it.stats || {})) && !(k in (it.buffs || {})) && !it[k]) delete it.roll[k];
  const q = Object.entries(it.roll).filter(([, [f, c]]) => c > f).map(([k, [f, c]]) => ((it.stats?.[k] ?? it.buffs?.[k] ?? it[k]) - f) / (c - f));
  it.rollPct = q.length ? Math.round(q.reduce((a, b) => a + b, 0) / q.length * 100) : 100;
  return it;
}
const rarKey = (rarity, unique) => (rarity === 'green' && unique ? 'unique' : WEAPON_RARITY[rarity] ? rarity : 'white');
export const isTwoHanded = (it) => !!it && TWO_HANDED.includes(it.wtype);
// ---- weapon types (data.js WEAPON_TYPES / CLASS_WTYPES): every class weapon has an item.wtype ----
export const classWtypes = (cls) => CLASS_WTYPES[cls] || [];
export const validWtype = (cls, wt) => (wt && classWtypes(cls).includes(wt) ? wt : null);
// the weapon type of a weapon (old items without one: the class default mace / bow / staff / sword & shield)
export const wtypeOf = (it, cls) => (it && it.slot === 'weapon' ? validWtype(it.cls || cls, it.wtype) || classWtypes(it.cls || cls)[0] || null : null);
// random type for a new weapon (Lv1 starters: the class default); prefer = a wanted type of this class. A prefer that is not one of
// the class's types (e.g. 'sword_shield' asked for a cleric by an old caller) gives the class default, so such callers stay deterministic.
export const pickWtype = (cls, lvl = 2, prefer) => validWtype(cls, prefer) || (prefer || lvl <= 1 ? classWtypes(cls)[0] : pick(classWtypes(cls))) || null;
// old saves: cleric / archer / mage weapons get their implicit type (mace / bow / staff); fighters already have one (else sword_shield via wtypeOf)
export function migrateWtype(it) {
  if (!it || it.type !== 'gear' || it.slot !== 'weapon' || it.wtype || !it.cls || it.cls === 'fighter' || !classWtypes(it.cls).length) return false;
  it.wtype = classWtypes(it.cls)[0]; return true;
}
export const wtypeHands = (wt) => WEAPON_TYPES[wt]?.hands || 1;
// tooltip lines for a weapon type: {name, hands: 'Two-handed' | 'One-handed (shield allowed)' | 'One-handed', trade}
export function wtypeInfo(wt) {
  const W = WEAPON_TYPES[wt]; if (!W) return null;
  return { key: wt, name: W.name, hands: W.hands === 2 ? 'Two-handed' : W.shield ? 'One-handed (shield allowed)' : 'One-handed', trade: W.trade || W.desc, desc: W.desc,
    spd: wtypeVal(wt, 'spd'), crit: wtypeVal(wt, 'crit'), range: wtypeVal(wt, 'range'), pierce: wtypeVal(wt, 'pierce'), sp: wtypeVal(wt, 'sp'), cast: wtypeVal(wt, 'cast') };
}
export const isShield = (it) => !!it && it.slot === 'offhand';
// bonus stats for weapons / shields: n stats, class primaries first, coefficients x rarity stat base
function weaponStats(it, cls, R, pool) {
  const n = randi(R.n[0], R.n[1]); if (!n) return;
  const P = (pool || PRIMARY[cls] || STATS).slice(), rest = STATS.filter((k) => !P.includes(k));
  const order = [...P.slice(0, 2).sort(() => Math.random() - 0.5), ...P.slice(2), ...rest.filter((k) => k !== OFF_STAT[cls]).sort(() => Math.random() - 0.5), ...rest.filter((k) => k === OFF_STAT[cls])];
  for (let i = 0; i < n; i++) it.stats[order[i]] = it.lvl * statCoef(i) * R.st * gearCurve(it.lvl);
}

// ---------- generation ----------
// opts: {slot, rarity: white|green|blue|orange, lvl, cls, wtype, unique (green named), name}
export function genItem({ slot, rarity = 'white', lvl = 1, cls, wtype, unique, name, nkey }) {
  lvl = clamp(lvl, 1, LEVEL_CAP);
  if (slot === 'offhand') return genShield({ lvl, rarity, unique, name, nkey });
  const t = tierOf(lvl);
  const ilvl = Math.max(1, lvl);
  const it = { uid: uid(), type: 'gear', slot, rarity, lvl, plus: 0, stats: {}, buffs: {} };
  const exact = {};
  if (isAcc(slot)) return genAccessory(slot, rarity, lvl, cls, { unique, name });
  it.cls = cls;
  const N = GEAR_NAMES[cls];
  if (slot === 'weapon') {
    const R = tunedRarity(rarKey(rarity, unique), nkey);
    const wt = pickWtype(cls, lvl, wtype);
    it.dmg = weaponDmgAt(ilvl, R, wt); exact.dmg = weaponDmgAt(ilvl + GEAR_TUNE.rollLevels, R, wt);
    it.name = `${N.mat[t]} ${N.weapon[t % 3]}`;
    if (wt) { it.wtype = wt; it.name = `${N.mat[t]} ${(WTYPE_NAMES[wt] || N.weapon)[t % 3]}`; }
    if (isTwoHanded(it)) it.twoHand = true;
    weaponStats(it, cls, R);
    if (rarity === 'green' && !unique && Object.keys(it.stats).length) { const sx = SUFFIXES.find((x) => x.s.every((k) => k in it.stats)) || pick(SUFFIXES.filter((x) => x.s.some((k) => k in it.stats))); if (sx) it.name += ' ' + sx.n; }
    if (unique) it.unique = true;
    if (name) it.name = name;
    return applyRolls(it, exact);
  }
  it.name = `${N.mat[t]} ${N[slot]}`;
  it.armor = armorAt(ilvl, slot, cls, rarity); exact.armor = armorAt(ilvl + GEAR_TUNE.rollLevels, slot, cls, rarity);
  const gc = gearCurve(ilvl);
  if (rarity === 'white') {
    if (Math.random() < 0.5) it.stats[primPick(cls)] = ilvl * 0.2 * gc;
  } else if (rarity === 'green') {
    const sx = Math.random() < 0.7 ? pick(SUFFIXES.filter((x) => x.s.some((k) => PRIMARY[cls].includes(k)))) : pick(SUFFIXES);
    it.name += ' ' + sx.n;
    sx.s.forEach((k) => { it.stats[k] = ilvl * 0.58 * gc; });
    if (Math.random() < 0.35) { const k = Math.random() < 0.7 ? primPick(cls) : pick(STATS); it.stats[k] = (it.stats[k] || 0) + ilvl * 0.28 * gc; }
  }
  if (name) it.name = name;
  return applyRolls(it, exact);
}
// Shields (offhand, fighter + cleric): armor + block chance + bonus stats like weapons of the same rarity.
export function genShield({ lvl = 1, rarity = 'white', unique, name, nkey } = {}) {
  lvl = clamp(lvl, 1, LEVEL_CAP);
  const R = tunedRarity(rarKey(rarity, unique), nkey), t = tierOf(lvl);
  const it = { uid: uid(), type: 'gear', slot: 'offhand', rarity, lvl, plus: 0, cls: null, classes: OFFHAND_CLASSES.slice(), stats: {}, buffs: {}, shield: true };
  const arm = (L) => shieldArmorAt(L, R);
  it.armor = arm(lvl); it.block = R.block;
  weaponStats(it, null, R, ['end', 'str', 'spr']);
  it.name = name || `${['Wooden', 'Iron', 'Steel', 'Darksteel', 'Emberforged', 'Stormforged', 'Abyssal', 'Starsteel', 'Sunforged'][t]} ${SHIELD_NAMES.at(Math.min(t, SHIELD_NAMES.length - 1))}`;
  if (unique) it.unique = true;
  return applyRolls(it, { armor: arm(lvl + GEAR_TUNE.rollLevels), block: R.block + 4 });
}
// ---------- accessories (necklace / earring / ring): base Resist + primary stats + slot-theme buffs ----------
const RES_SLOT = (slot) => ({ necklace: GEAR_TUNE.resNeck, earring: GEAR_TUNE.resEar, ring: GEAR_TUNE.resRing }[slot] || 0);
export const accTier = (it) => (it.rarity === 'green' && it.unique) || (it.rarity === 'blue' && it.unique && it.boss && !it.rare) ? 'unique' : ACC_RARITY[it.rarity] ? it.rarity : 'white';
// base Resist of an accessory slot at a level for a rarity tier (floor; cap = value at lvl + rollLevels)
export const resistAt = (L, slot, tier) => (GEAR_TUNE.resBase + L * GEAR_TUNE.resLvl) * RES_SLOT(slot) * (ACC_RARITY[tier]?.res || 1) * gearCurve(L);
export const STAT_W = [0.35, 0.27, 0.22, 0.16, 0.12];
// opts: {unique, name, stats (fixed floors), buffs (fixed floors), tier (rarity row override), cls}
export function genAccessory(slot, rarity = 'white', lvl = 1, cls, opts = {}) {
  lvl = clamp(lvl, 1, LEVEL_CAP);
  const it = { uid: uid(), type: 'gear', slot, rarity, lvl, plus: 0, cls: null, stats: {}, buffs: {}, name: opts.name || ACC_NAMES[slot][tierOf(lvl)] };
  if (opts.unique) it.unique = true;
  const tier = opts.tier || (rarity === 'green' && opts.unique ? 'unique' : ACC_RARITY[rarity] ? rarity : 'white'), A = ACC_RARITY[tier];
  const exact = { res: resistAt(lvl + GEAR_TUNE.rollLevels, slot, tier) };
  it.res = resistAt(lvl, slot, tier);
  if (opts.stats) Object.assign(it.stats, opts.stats);
  else {
    const n = randi(A.nMin, A.nMax), P = cls ? PRIMARY[cls] : [], pool = [...P.slice(0, 2), ...STATS.filter((k) => !P.slice(0, 2).includes(k) && k !== OFF_STAT[cls]).sort(() => Math.random() - 0.5), ...(OFF_STAT[cls] ? [OFF_STAT[cls]] : [])];
    const order = cls ? pool : STATS.slice().sort(() => Math.random() - 0.5), wsum = STAT_W.slice(0, n).reduce((a, b) => a + b, 0) || 1;
    for (let i = 0; i < n; i++) it.stats[order[i]] = lvl * GEAR_TUNE.accCoef * 2 * A.st * STAT_W[i] / wsum * gearCurve(lvl); // total budget = 2 x accCoef x st x lvl (green 0.64·lvl), split over n stats
  }
  if (opts.buffs) Object.assign(it.buffs, opts.buffs);
  else if (A.nb > 0) {
    const th = (ACC_THEMES[slot] || Object.keys(BUFFS)).slice().sort(() => Math.random() - 0.5), each = 1 + (A.st - 1) * 0.5; // per-buff strength grows with rarity (green 1, blue 1.5, orange 1.7)
    for (let i = 0; i < Math.min(A.nb, th.length); i++) { const k = th[i], [, lo, hi] = BUFFS[k], c = (lo + hi) / 2 * 0.85 * (k.endsWith('Regen') ? 0.4 : 0.5) * each;
      it.buffs[k] = Math.max(1, (3 + lvl) * c); exact[k] = Math.max(1, (3 + lvl + GEAR_TUNE.rollLevels) * c); }
  }
  if (rarity === 'green' && !opts.unique && !opts.name) { const sx = SUFFIXES.find((x) => x.s.every((k) => k in it.stats)) || SUFFIXES.find((x) => x.s.some((k) => k in it.stats)); if (sx) it.name += ' ' + sx.n; }
  return applyRolls(it, exact);
}
// old saves: give accessories without Resist their base floor (once)
export function addBaseResist(it) {
  if (!it || it.type !== 'gear' || !isAcc(it.slot) || it.res) return false;
  it.res = Math.max(1, Math.round(resistAt(it.lvl || 1, it.slot, accTier(it)))); (it.roll ||= {}).res = [it.res, it.res];
  return true;
}
// named green weapon (or shield) from a dungeon boss
export function genUniqueWeapon(boss, cls, lvl, slot = 'weapon', wtype) {
  const U = UNIQUE_WEAPONS[boss]; if (!U) return null;
  if (slot === 'offhand') return Object.assign(genShield({ lvl, rarity: 'green', unique: true, name: U.shield, nkey: `u_${boss}_shield` }), { boss });
  // weapon types: rolls between the class's types; the original name stays on the class default, UNIQUE_ALT names the other type
  const wt = pickWtype(cls, 2, wtype), alt = wt !== classWtypes(cls)[0] && cls !== 'fighter' ? UNIQUE_ALT[boss]?.[wt] : null;
  return Object.assign(genItem({ slot: 'weapon', rarity: 'green', unique: true, lvl, cls, wtype: wt, name: alt || U[cls], nkey: `u_${boss}_${cls}` }), { boss });
}
// ultra-rare blue weapon (item level 25), fixed names / model keys per class
export function genUltraWeapon(cls, wtype) { // wtype: only that type's ultras (if the class has one)
  const A = ULTRA_WEAPONS[cls], U = pick(A.filter((u) => wtype && u.wtype === wtype).length ? A.filter((u) => u.wtype === wtype) : A);
  const it = genItem({ slot: 'weapon', rarity: 'blue', lvl: ULTRA_LVL, cls, wtype: U.wtype || classWtypes(cls)[0], name: U.name, nkey: U.model });
  it.ultra = true; it.model = U.model; it.unique = true;
  return it;
}
// blue ultra-rare shield (boss-only, item level 25): Moonward Aegis / Bastion of Dawn
export function genUltraShield() { const U = pick(ULTRA_SHIELDS); return Object.assign(genShield({ lvl: ULTRA_LVL, rarity: 'blue', name: U.name, nkey: U.model }), { ultra: true, unique: true, model: U.model }); }
// raid weapon / shield (orange, item level 35) for raid.js. opts: {wtype, name, slot:'offhand'}
export function genRaidWeapon(cls, opts = {}) {
  if (opts.slot === 'offhand') { const R = RAID_SHIELDS[cls] || RAID_SHIELDS.fighter; return Object.assign(genShield({ lvl: 35, rarity: 'orange', name: opts.name || R.name, nkey: R.model }), { raid: 'signature', model: R.model, unique: true }); }
  return Object.assign(genItem({ slot: 'weapon', rarity: 'orange', lvl: 35, cls, wtype: validWtype(cls, opts.wtype) || (cls === 'fighter' ? 'greatsword' : classWtypes(cls)[0]), name: opts.name, nkey: 'raid_' + cls }), { raid: 'signature' });
}

export function genSetPiece(cls, tier, slot) {
  const S = SETS[cls][tier];
  slot = slot || pick(['top', 'pants', 'boots']);
  const it = genItem({ slot, rarity: 'white', lvl: S.lvl, cls });
  it.rarity = 'blue'; it.set = S.key; it.setTier = tier; it.stats = {};
  const prim = PRIMARY[cls];
  const m = GEAR_TUNE.setMult ?? 1, gc = gearCurve(S.lvl); // dungeon blue sets: knob gt_setMult (v0.20: 1.1, blues a bit better)
  prim.forEach((s, i) => { it.stats[s] = Math.max(1, Math.round(S.lvl * [0.95, 0.6, 0.35][i] * m * gc)); });
  it.armor = Math.round((it.roll?.armor?.[0] || it.armor) * 1.3 * m); it.buffs = {};
  applyRolls(it);
  const piece = { top: ['Chestguard', 'Vestments', 'Tunic', 'Robes'], pants: ['Legguards', 'Leggings', 'Breeches', 'Trousers'], boots: ['Stompers', 'Sandals', 'Striders', 'Steps'] }[slot][Object.keys(CLASSES).indexOf(cls)];
  it.name = `${S.name.replace(/^(The )/, '')} ${piece}`;
  return it;
}

export function genBossJewel(boss) {
  const J = pick(BOSS_JEWELS[boss]);
  return Object.assign(jewelFrom(J), { boss });
}
// rare boss unique (one per boss): unique-equipped (only one with this name can be worn)
export function genBossUnique(boss) {
  const J = BOSS_UNIQUES[boss]; if (!J) return null;
  return Object.assign(jewelFrom(J), { boss, rare: true });
}

// ---------- bracket gear (v0.10) ----------
const ACC_SLOT = { necklace: 1, earring: 1, ring: 1 };
// class-appropriate armor piece at level lvl with blue-set-like stats (mult scales vs dungeon sets)
function bracketArmor(cls, slot, lvl, mult) {
  const it = genItem({ slot, rarity: 'white', lvl, cls });
  it.rarity = 'blue'; it.stats = {}; it.buffs = {};
  const gc = gearCurve(lvl);
  PRIMARY[cls].forEach((k, i) => { it.stats[k] = Math.max(1, Math.round(lvl * [0.9, 0.55, 0.35][i] * mult * gc)); });
  it.armor = (it.roll?.armor?.[0] || it.armor) * 1.25 * mult;
  return applyRolls(it);
}
// jewelry: class-neutral stats (two primaries for the hero's class if given) + one buff
function bracketJewel(slot, lvl, cls) { return genAccessory(slot, 'blue', lvl, cls); } // blue tier: 3 primary stats + 2 themed buffs + Resist x1.6
const PVP_PIECE_NAMES = { helmet: 'Helm', top: 'Hauberk', pants: 'Legplates', boots: 'Warboots', necklace: 'Medallion', earring: 'Earring', ring: 'Signet' };
// PvP set piece for bracket n (1-4). Armor: {set:'pvpN', pvp:N, jset:'pvpN'}; jewelry: {set:'pvpjN', pvp:N, jset:'pvpjN'}.
export function genPvpPiece(cls, n, slot) {
  const P = PVP_GEAR[n - 1]; if (!P || !PVP_PIECES[slot]) return null;
  let it;
  if (ACC_SLOT[slot]) { it = bracketJewel(slot, P.lvl, cls, 1.05); it.set = it.jset = 'pvpj' + n; it.name = `${P.jname.replace(/s$/, '')} ${PVP_PIECE_NAMES[slot]}`; }
  else { it = bracketArmor(cls, slot, P.lvl, GEAR_TUNE.pvpMult ?? 1.05); it.set = it.jset = 'pvp' + n; it.name = `${P.name.split(' ')[0]} ${PVP_PIECE_NAMES[slot]}`; }
  it.pvp = n; it.bracket = n;
  return it;
}
// dungeon/elite jewelry set piece for bracket n
export function genDropJewel(n, slot, cls) {
  const S = DROP_SETS[n - 1]; slot = slot || pick(['necklace', 'earring', 'ring', 'ring']);
  const it = bracketJewel(slot, S.lvl, cls, 1); it.jset = S.key; it.bracket = n;
  it.name = `${S.name.split(' ')[0]} ${{ necklace: 'Pendant', earring: 'Drop', ring: 'Band' }[slot]}`;
  return it;
}
// bracket-1 elite armor (Greenmoor elites): top/pants/boots
export function genEliteArmor(cls, slot) {
  const S = ELITE_ARMOR_B1; slot = slot || pick(['top', 'pants', 'boots']);
  const it = bracketArmor(cls, slot, S.lvl, 1); it.jset = S.key; it.bracket = 1;
  it.name = `${S.name} ${{ top: 'Coat', pants: 'Leggings', boots: 'Boots' }[slot]}`;
  return it;
}
// active bonus sets (JEWEL_SETS) from equipped items: [{key, S, n, bonus:{...summed}}]
export function bonusSetInfo(equip) {
  const counts = {};
  Object.values(equip || {}).forEach((it) => { if (it?.jset && JEWEL_SETS[it.jset]) counts[it.jset] = (counts[it.jset] || 0) + 1; });
  const active = [];
  for (const [key, n] of Object.entries(counts)) {
    const S = JEWEL_SETS[key], bonus = {};
    for (const [need, o] of Object.entries(S.bonus)) if (n >= +need) for (const [k, v] of Object.entries(o)) bonus[k] = (bonus[k] || 0) + v;
    if (Object.keys(bonus).length) active.push({ key, S, n, bonus });
  }
  return { counts, active };
}
export function jewelFrom(J) {
  const gc = gearCurve(J.lvl), st = Object.fromEntries(Object.entries(J.stats).map(([k, v]) => [k, Math.max(1, Math.round(v * gc))])); // hand-written stats follow the gear curve too
  return genAccessory(J.slot, 'blue', J.lvl, null, { name: J.name, stats: st, buffs: { ...J.buffs }, unique: true, tier: 'unique' }); // boss jewels: fixed stats, Resist x1.25
}

export function mkCons(key, qty = 1) { return { uid: uid(), type: 'cons', key, qty }; }
export function mkQuest(key, qty = 1) { return { uid: uid(), type: 'quest', key, qty }; }

export function itemValue(it) {
  if (it.type === 'cons') { const c = CONSUMABLES[it.key]; return Math.max(1, Math.floor((c.sell ?? c.price / 4))); }
  if (it.type === 'quest') return 0;
  if (it.pvp) return Math.round(it.lvl * 2 + 5); // honor gear: token sell price (no honor -> gold conversion)
  return Math.round((it.lvl * 6 + 10) * (({ white: 1, green: 2.6, blue: 7, orange: 12 }[it.rarity] || 1) * (it.unique && it.rarity === 'green' ? 1.6 : 1)) * (1 + it.plus * 0.35));
}
export function itemIcon(it) {
  if (it.type === 'cons') return CONSUMABLES[it.key].icon;
  if (it.type === 'quest') return QUEST_ITEMS[it.key].icon;
  if (it.slot === 'weapon') return { fighter: '🗡️', cleric: '🔨', archer: '🏹', mage: '🪄' }[it.cls];
  if (it.slot === 'helmet') return { fighter: '⛑️', cleric: '🪖', archer: '🧢', mage: '🎩' }[it.cls];
  return { top: '🥋', pants: '👖', boots: '🥾', necklace: '📿', earring: '💎', ring: '💍', offhand: '🛡️' }[it.slot];
}
export function itemName(it) {
  if (it.type === 'cons') return CONSUMABLES[it.key].name;
  if (it.type === 'quest') return QUEST_ITEMS[it.key].name;
  return (it.plus ? `+${it.plus} ` : '') + it.name;
}
export const enhMul = (it) => 1 + (it.plus || 0) * ENHANCE.perLevel; // ENHANCE.perLevel follows knob gt_enhPerLevel (data.js applyGearKnobs) // damage / armor / block / Resist
// ---- enhancement stat gains (v0.12.11): each + adds a flat rolled amount to every primary stat on the item (ENHANCE.statGain by rarity) ----
const PRIM = ['str', 'end', 'dex', 'int', 'spr'];
export const enhTier = (it) => (it.rarity === 'green' && it.unique ? 'unique' : ENHANCE.statGain?.[it.rarity] ? it.rarity : 'white');
// Gains for enhancement level idx (0-based) of THIS item: its own rarity range, its own primary stats.
// Seeded by item id + level + stat, so the same item always gets the same gains for a level (no rerolling by swapping or failing).
const hash32 = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; };
export function rollEnhGain(it, idx = (it.enhGains?.length || 0)) { const [lo, hi] = ENHANCE.statGain[enhTier(it)] || [1, 1], g = {}; for (const k of Object.keys(it.stats || {})) if (PRIM.includes(k)) g[k] = lo + (hash32(`${it.uid}|${idx}|${k}${it.rerolls ? '|' + it.rerolls : ''}`) % (hi - lo + 1)); return g; } // |rerolls: a re-roll also gives fresh gains
export function enhGainsFor(it, n) { return Array.from({ length: Math.max(0, n || 0) }, (_, i) => rollEnhGain(it, i)); }
// gains must match the item: one entry per +level, exactly its own primary stats, values inside its rarity's range
export function enhGainsValid(it) {
  const n = it?.plus || 0, G = it?.enhGains; if (!n) return !G || !G.length; if (!Array.isArray(G) || G.length !== n) return false;
  const [lo, hi] = ENHANCE.statGain[enhTier(it)] || [1, 1], keys = Object.keys(it.stats || {}).filter((k) => PRIM.includes(k)).sort().join();
  return G.every((g) => Object.keys(g).sort().join() === keys && Object.values(g).every((v) => v >= lo && v <= hi));
}
// primary-stat gains from enhancement summed: {str: 12, ...}. Legacy items without enhGains fall back to the old +7%/level.
export function enhGainSum(it) { const o = {}; for (const g of it?.enhGains || []) for (const [k, v] of Object.entries(g)) o[k] = (o[k] || 0) + v; return o; }
export function statOf(it, k) {
  const v = it?.stats?.[k] || 0;
  if (!it?.plus) return v;
  if (!it.enhGains) return Math.round(v * enhMul(it));
  return v + (enhGainSum(it)[k] || 0);
}
// all stat keys incl. gains (gains moved over from another item may add keys)
export const statKeys = (it) => [...new Set([...Object.keys(it?.stats || {}), ...Object.keys(enhGainSum(it))])];
// the item as it would be with the + level (and gains) carried over from the item it replaces (enhancement transfer)
// the item with no enhancement (+0, no stat gains): upgrades are judged base stats vs base stats (owner, 12-13)
export const baseOf = (it) => (it && it.type === 'gear' && (it.plus || it.enhGains?.length) ? { ...it, plus: 0, enhGains: [] } : it);
export function withCarry(it, cur) { return cur && (cur.plus || 0) > (it.plus || 0) ? { ...it, plus: cur.plus, enhGains: (cur.enhGains || []).map((g) => ({ ...g })) } : it; }
// convert a legacy +N into rolled gains (migration)
export function migrateEnh(it) { if (!it || it.type !== 'gear') return false; if (enhGainsValid(it) && (it.enhGains || !it.plus)) return false; it.enhGains = enhGainsFor(it, it.plus || 0); return true; }
// ---- re-roll (Re-roll Stone): new random set of primary stats, same count, each value fresh in its floor→cap slot ----
// The item's existing floor/cap pairs (its generator's budget per stat position, biggest first) are kept and given to the new stats,
// so every item type keeps its own drop rules. Damage/armor/Resist/block, buffs, set membership and the +level are untouched;
// enhancement gains are re-derived for the new stats (seed includes it.rerolls).
export function rerollStats(it, cls) {
  if (!it || it.type !== 'gear') return null;
  const keys = Object.keys(it.stats || {}).filter((k) => PRIM.includes(k)); if (!keys.length) return null;
  const slots = keys.map((k) => { const r = it.roll?.[k]; const f = r ? r[0] : it.stats[k]; return [f, r ? r[1] : Math.round(capOf(f, it.lvl))]; }).sort((a, b) => b[0] - a[0]);
  const avoid = OFF_STAT[cls || it.cls] || null, pool = PRIM.filter((k) => !(avoid && keys.length < PRIM.length && k === avoid));
  const fresh = pool.slice().sort(() => Math.random() - 0.5).slice(0, keys.length);
  for (const k of keys) { delete it.stats[k]; if (it.roll) delete it.roll[k]; }
  it.roll ||= {};
  fresh.forEach((k, i) => { const [f, c] = slots[i], u = Math.pow(Math.random(), GEAR_TUNE.rollSkew); it.stats[k] = Math.min(c, f + Math.floor(u * (c - f + 1))); it.roll[k] = [f, c]; });
  pruneRoll(it);
  it.rerolls = (it.rerolls || 0) + 1;
  if (it.plus) it.enhGains = enhGainsFor(it, it.plus);
  return { ...it.stats };
}
// rings: fill an empty ring slot first, else replace the weaker of the two (class score, or gear score without a class)
export const eqSlotFor = (it, equip, cls, focus) => {
  if (it.slot !== 'ring') return it.slot;
  if (!equip.ring1) return 'ring1'; if (!equip.ring2) return 'ring2';
  const sc = (x) => (cls ? classItemScore(x, cls, focus || state.s?.focus) : gearScore(x));
  return sc(equip.ring1) <= sc(equip.ring2) ? 'ring1' : 'ring2';
};
export const canEquip = (it, s) => it.type === 'gear' && (!it.cls || it.cls === s.cls) && (!it.classes || it.classes.includes(s.cls)) && it.lvl <= s.level;
// usable by this class at all (level aside)
export const classOk = (it, cls) => !!it && (!it.cls || it.cls === cls) && (!it.classes || it.classes.includes(cls));

// ---------- character math ----------
export function setInfo(equip, cls) {
  const counts = {};
  Object.values(equip).forEach((it) => { if (it?.set) counts[it.set] = (counts[it.set] || 0) + 1; });
  const active = [];
  let skillRank = 0;
  SETS[cls].forEach((S, tier) => {
    const n = counts[S.key] || 0;
    if (n >= 2) active.push({ S, n, tier });
    if (n >= 3) skillRank = Math.max(skillRank, tier + 1);
  });
  return { counts, active, skillRank };
}

// ---------- hit / miss ----------
// Chance that an attack with `aim` lands on a defender with `eva` (5%..98%).
// v0.15 hit model (owner: misses should matter in PvE and PvP): equal aim/eva = 84% hit; ~1.9x aim reaches the 95% cap;
// half the aim = ~60%. Knobs gt_hitBase / hitUp / hitDown / hitMax / hitMin, mob evasion gt_mobEvaLv / mobEvaBase.
export const hitChance = (aim, eva) => { const T = GEAR_TUNE, r = (aim - eva) / (aim + eva + 10); return clamp((T.hitBase ?? 0.84) + (r > 0 ? T.hitUp ?? 0.35 : T.hitDown ?? 0.6) * r, T.hitMin ?? 0.3, T.hitMax ?? 0.95); };
export const mobAim = (lv) => Math.round(lv * 5.4 + 10);
export const mobEva = (lv) => Math.round(lv * (GEAR_TUNE.mobEvaLv ?? 4) + (GEAR_TUNE.mobEvaBase ?? 8));
// (mob aim/eva roughly match a same-level hero with no DEX investment)

// ---------- skills ----------
const SKILL_INDEX = {};
Object.entries(SKILL_TREES).forEach(([cls, L]) => L.forEach((k) => { SKILL_INDEX[k.id] = { ...k, cls }; }));
Object.entries(SET_SKILLS).forEach(([cls, k]) => { SKILL_INDEX[k.id] = { ...k, cls, setSkill: true, maxRank: 3, reqLvl: 0, req: [] }; });
export const skillDef = (id) => SKILL_INDEX[id] || null;
// Resolve a skill at a rank: rank-scaled `r` values are flattened onto the object.
export function skillAt(id, rank = 1) {
  const d = SKILL_INDEX[id]; if (!d) return null;
  rank = clamp(rank || 1, 1, d.maxRank || 5);
  const o = { ...d, rank, lvl: d.reqLvl, passive: d.kind === 'passive' };
  if (d.buff) o.buff = { ...d.buff };
  for (const [k, [b, per]] of Object.entries(d.r || {})) {
    const v = +(b + per * (rank - 1)).toFixed(3);
    if (k.includes('.')) { const [g, f] = k.split('.'); (o[g] ||= {})[f] = v; } else o[k] = v;
  }
  if (d.setSkill) { o.mult = d.mult * (1 + 0.3 * (rank - 1)); if (d.pct) o.pct = d.pct * (1 + 0.3 * (rank - 1)); }
  o.mp = Math.round(o.mp || 0);
  if (o.cd == null) o.cd = 1;
  if (o.buff && !o.dur) o.dur = 8;
  return o;
}
const fmtNum = (v) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));
export function skillDescText(o) {
  if (!o) return '';
  return String(o.desc || '').replace(/\{([\w.]+)(%?)\}/g, (m, key, pc) => {
    const v = key.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
    if (typeof v !== 'number') return m;
    return pc ? fmtNum(v * 100) + '%' : fmtNum(v);
  });
}
// Sum of passive skill bonuses ({crit, hpPct, ...})
export function passiveBonuses(s) {
  const out = {};
  for (const [id, rank] of Object.entries(s.skills || {})) {
    const d = SKILL_INDEX[id]; if (!d || d.kind !== 'passive' || !rank) continue;
    const o = skillAt(id, rank);
    for (const [k, v] of Object.entries(o.pas || {})) out[k] = (out[k] || 0) + v;
  }
  return out;
}

// ---- Blessings (party buffs, v0.17.6): { valor|aegis|vigor|clarity: { pct, until(ms epoch), by } } on a save or a companion
export const BLESSINGS = {
  valor: { name: 'Blessing of Valor', icon: '🗡️', what: 'attack & skill power' },
  aegis: { name: 'Blessing of the Aegis', icon: '🛡️', what: 'defense' },
  vigor: { name: 'Blessing of Vigor', icon: '❤️', what: 'max HP' },
  clarity: { name: 'Blessing of Clarity', icon: '💧', what: 'max MP' },
};
export function activeBlessings(bl, t = Date.now()) { const o = {}; for (const [k, b] of Object.entries(bl || {})) if (b && b.until > t && BLESSINGS[k]) o[k] = b.pct; return o; }
export function blessStats(st, bl) {
  const B = activeBlessings(bl); if (!Object.keys(B).length) return st;
  if (B.valor) { st.atk = Math.round(st.atk * (1 + B.valor)); st.spell = Math.round(st.spell * (1 + B.valor)); }
  if (B.aegis) st.def = Math.round(st.def * (1 + B.aegis));
  if (B.vigor) st.maxHp = Math.round(st.maxHp * (1 + B.vigor));
  if (B.clarity) st.maxMp = Math.round(st.maxMp * (1 + B.clarity));
  st.blessed = B; return st;
}
export function computeStats(s) { return blessStats(computeStatsBase(s), s?.blessings); }
function computeStatsBase(s) {
  const C = CLASSES[s.cls];
  const lv = s.level;
  const base = {};
  STATS.forEach((k) => { base[k] = Math.round(C.base[k] + C.grow[k] * (lv - 1)); });
  const alloc = s.alloc || {};
  const gearStats = {}; STATS.forEach((k) => { gearStats[k] = 0; });
  const buff = {}; Object.keys(BUFFS).forEach((k) => { buff[k] = 0; });
  let armor = 0, weapon = 3, res = 0;
  const uniq = new Set();
  const offOk = (sh) => sh && OFFHAND_CLASSES.includes(s.cls) && (!sh.classes || sh.classes.includes(s.cls)) && !isTwoHanded(s.equip.weapon);
  for (const [slot, it] of Object.entries(s.equip)) {
    if (!it) continue;
    if (slot === 'offhand' && !offOk(it)) continue; // two-hander equipped (or wrong class): the shield does nothing
    if (it.rare && it.unique) { if (uniq.has(it.name)) continue; uniq.add(it.name); } // rare boss uniques: unique-equipped
    const m = enhMul(it);
    for (const k of statKeys(it)) if (k in gearStats) gearStats[k] += statOf(it, k);
    for (const [k, v] of Object.entries(it.buffs || {})) buff[k] += v;
    if (it.armor) armor += it.armor * m;
    if (it.res) res += it.res * m;
    if (it.dmg) weapon = it.dmg * m;
  }
  const si = setInfo(s.equip, s.cls);
  si.active.forEach(({ S, n }) => {
    for (const [k, v] of Object.entries(S.two)) buff[k] += v;
    if (n >= 3) for (const [k, v] of Object.entries(S.three)) buff[k] += v;
  });
  bonusSetInfo(s.equip).active.forEach(({ bonus }) => { for (const [k, v] of Object.entries(bonus)) if (k in buff) buff[k] += v; });
  const P = promoDef(s); // path-resolved (promotion 2 paths replace promotion 1's bonuses)
  if (P?.buffs) for (const [k, v] of Object.entries(P.buffs)) buff[k] += v;
  // weapon type modifiers (data.js WEAPON_TYPES, admin knobs wt_<type>_<field>): no weapon = the class default type
  const wtype = wtypeOf(s.equip.weapon, s.cls) || classWtypes(s.cls)[0] || null, W = wtype ? WEAPON_TYPES[wtype] : null, wv = (f) => wtypeVal(wtype, f);
  buff.crit += wv('crit');
  const pas = passiveBonuses(s);
  for (const k of Object.keys(BUFFS)) if (pas[k]) buff[k] += pas[k];
  const st = {};
  STATS.forEach((k) => { st[k] = base[k] + (alloc[k] || 0) + gearStats[k] + (P?.bonus?.[k] || 0); });
  // Owner's definitions: STR physical dmg · END HP+defense · DEX aim+evasion · SPR MP+crit · INT magic dmg (mage)
  // v0.15 balance: aim 1.2 per DEX (was 2) so evasion still matters against geared attackers (knob statAimDex)
  const aim = Math.round(lv * (GEAR_TUNE.aimLv ?? 4) + st.dex * (GEAR_TUNE.aimDex ?? 1.2) + (pas.aim || 0));
  const off = OFF_STAT[s.cls], offV = off ? st[off] : 0; // off-class stat: INT (non-mage) -> Resist + MP, STR (mage) -> defense
  if (off === 'int') res += offV * (GEAR_TUNE.intRes ?? 0.5);
  const eva = Math.round(lv * 2 + st.dex * 1.0 + (pas.eva || 0));
  const out = {
    ...st, base, alloc: { ...alloc }, gearStats, buff, pas, armor: Math.round(armor), weapon: Math.round(weapon), setRank: si.skillRank, sets: si, bonusSets: bonusSetInfo(s.equip),
    maxHp: Math.round((80 + st.end * 12 + lv * 10) * C.hpMult * (1 + buff.hpPct / 100)),
    maxMp: Math.round((30 + lv * 4 + st.spr * 7 + (off === 'int' ? offV * (GEAR_TUNE.intMp ?? 3) : 0)) * (C.mpMult || 1) * (1 + buff.mpPct / 100)),
    atk: Math.round((weapon + st[C.atkStat] * 1.6) * C.atkMult * wv('sp')),
    spell: Math.round((weapon + st[C.skillStat] * 1.8) * (C.spellMult || 1) * wv('sp')),
    heal: Math.round((st.spr * 3 + lv * 4) * (1 + (pas.healPct || 0) / 100)),
    crit: Math.min(60, 5 + (C.critBonus || 0) + st.spr * 0.08 + buff.crit),
    critDmg: 150 + buff.critDmg,
    res: Math.round(res), resPct: Math.round(Math.min(GEAR_TUNE.resCap, res / (res + GEAR_TUNE.resK * lv)) * 1000) / 10, // vs a same-level attacker
    def: Math.round((armor + st.end * 1.0 + (off === 'str' ? offV * (GEAR_TUNE.strDef ?? 1) : 0)) * (1 + (pas.defPct || 0) / 100 + (W?.def || 0)) * (C.defMult || 1)),
    block: offOk(s.equip.offhand) ? Math.round((s.equip.offhand.block || 0) * enhMul(s.equip.offhand) * 10) / 10 : 0, shield: !!offOk(s.equip.offhand), twoHand: isTwoHanded(s.equip.weapon), wtype, hands: wtypeHands(wtype), pierce: wv('pierce'), wrange: wv('range'), castMul: wv('cast'), promo: s.promo || 0,
    dr: Math.min(40, buff.dr),
    dmgPct: buff.dmgPct,
    dotPct: pas.dotPct || 0,
    atkSpd: C.speed * wv('spd') / (1 + buff.atkSpd / 100),
    move: 7.2 * (1 + buff.move / 100),
    hpRegen: 1 + st.end * 0.2 + lv * 0.05 + buff.hpRegen,
    mpRegen: 0.8 + st.spr * 0.14 + buff.mpRegen,
    aim, eva,
    hit: Math.round(hitChance(aim, mobEva(lv)) * 1000) / 10, // % vs same-level monster
    dodge: Math.round((1 - hitChance(mobAim(lv), eva)) * 1000) / 10, // % a same-level monster misses you
    xpPct: buff.xpPct, goldPct: buff.goldPct,
    range: Math.round(C.range * wv('range') * 100) / 100,
  };
  return out;
}
// Gear score (rough) for comparisons
export function gearScore(it) {
  if (!it || it.type !== 'gear') return 0;
  const m = enhMul(it);
  let g = (it.dmg || 0) * 2 * m + (it.armor || 0) * m + (it.res || 0) * m + (it.block || 0) * 4 * m;
  for (const k of statKeys(it)) g += statOf(it, k) * 2;
  for (const v of Object.values(it.buffs || {})) g += v * 3;
  return Math.round(g);
}

export const EMPTY_SKILL = Object.freeze({ id: null, empty: true, name: '', icon: '', mp: 0, cd: 1, locked: true, lvl: 0, desc: '' });
// Hotbar (HOTBAR_N = 10) resolved to skill objects + slot HOTBAR_N = blue set skill (if a full set is worn).
export const HOTBAR_N = 10;
export function skillsFor(s, stats) {
  const hb = s.hotbar || [];
  const list = [];
  for (let i = 0; i < HOTBAR_N; i++) {
    const id = hb[i];
    if (!id || !SKILL_INDEX[id]) { list.push(EMPTY_SKILL); continue; }
    const rank = s.skills?.[id] || 0;
    const o = skillAt(id, rank || 1);
    o.locked = !rank; o.desc = skillDescText(o);
    if (stats.wrange && stats.wrange !== 1 && o.range > 5 && o.kind !== 'dash') o.range = Math.round(o.range * stats.wrange * 10) / 10; // crossbow: shorter shots
    list.push(o);
  }
  if (stats.setRank) { const o = skillAt(SET_SKILLS[s.cls].id, stats.setRank); o.locked = false; o.lvl = 0; o.desc = skillDescText(o); list.push(o); }
  else list.push(EMPTY_SKILL);
  return list;
}

// Monster combat stats from level
// owner (12-18): the expansion zones (above Lv hardFrom) get tougher per level: HP +hardHp, damage +hardDmg per level, dungeons +hardDung more.
export const HARD = { from: 35, hp: 0.03, dmg: 0.02, dung: 0.1 }; // knobs hardFrom / hardHp / hardDmg / hardDung
const kOr = (k, d) => (state.knobOr ? state.knobOr(k, d) : d);
export function hardMul(lv, dung) {
  const over = Math.max(0, lv - kOr('hardFrom', HARD.from)); if (!over) return { hp: 1, dmg: 1 };
  const extra = dung ? 1 + kOr('hardDung', HARD.dung) : 1;
  return { hp: (1 + over * kOr('hardHp', HARD.hp)) * extra, dmg: (1 + over * kOr('hardDmg', HARD.dmg)) * extra };
}
// owner (12-19): expansion zones (Ch5-7 fields and dungeons) are tougher: knobs expHp (2) / expDmg (1) / expDef (1.5)
export function mobStats(def, lv, zoneKind, exp) {
  const dung = zoneKind === 'dungeon', H = hardMul(lv, dung);
  // owner (12-19 pm): expansion damage reverted (x1), HP stays x2, armor x1.5 (knobs expHp / expDmg / expDef)
  let D2 = 1; if (exp) { H.hp *= kOr('expHp', 2); H.dmg *= kOr('expDmg', 1); D2 = kOr('expDef', 1.5); }
  const k = def.boss ? 28 : def.champion ? 30 : def.elite ? 8 : 1; // field elites: 8x HP (was 5x); world champions ~ a dungeon boss, meant for groups
  return {
    maxHp: Math.round((40 + lv * 30) * k * (dung ? 1.6 : 1) * H.hp),
    dmg: Math.round((6 + lv * 4.4) * (def.boss ? 2.1 : def.champion ? 2.3 : def.elite ? 2.0 : 1) * (dung ? 1.25 : 1) * H.dmg),
    def: Math.round(lv * 2.5 * (dung ? 1.3 : 1) * D2),
    speed: def.passive ? 3.2 : def.boss ? 4.2 : 4.8,
    atkCd: def.boss ? 2.0 : 1.8,
    range: def.ranged ? 11 : 2.0 + (def.scale || 1) * 0.9,
    aggro: def.passive ? 0 : def.boss ? 16 : 11,
    aim: Math.round(mobAim(lv) * (def.boss ? 1.15 : def.elite ? 1.08 : 1)),
    eva: Math.round(mobEva(lv) * (def.boss ? 1.1 : 1)),
  };
}

// ---------- class-weighted item score (upgrade checks, bulk sell, auto-play selling) ----------
export const CLASS_STAT_WEIGHTS = {
  fighter: { str: 2, end: 1.6, dex: 0.7, spr: 0.3, int: 0.3 },
  cleric: { str: 1.6, spr: 1.5, end: 1.3, dex: 0.4, int: 0.3 },
  archer: { dex: 1.7, str: 1.8, end: 0.7, spr: 0.4, int: 0.3 },
  mage: { int: 2.1, spr: 1.5, end: 0.7, dex: 0.4, str: 0.3 },
};
const BUFF_W = { crit: 6, critDmg: 1.2, hpPct: 4, mpPct: 2, atkSpd: 5, move: 2, dmgPct: 7, dr: 6, hpRegen: 3, mpRegen: 4, xpPct: 1.5, goldPct: 0.5 };
// focus: 'pve' | 'pvp' | 'balanced' (default) -> data.js BUILD_WEIGHTS[cls][focus] (tools/DESIGN-builds.md)
export function classItemScore(it, cls, focus = 'balanced') {
  if (!it || it.type !== 'gear') return 0;
  const W = BUILD_WEIGHTS[cls]?.[focus] || BUILD_WEIGHTS[cls]?.balanced || {}, m = enhMul(it);
  let sc = (it.dmg || 0) * (W.dmg ?? 1.5) * m * (it.slot === 'weapon' ? wtypeScoreMul(wtypeOf(it, cls)) : 1) + (it.armor || 0) * (W.armor ?? 0.6) * m + (it.res || 0) * (W.res ?? 0.5) * m + (it.block || 0) * (W.block ?? 0.5) * m;
  for (const k of statKeys(it)) sc += statOf(it, k) * (W[k] ?? 0.3);
  for (const [k, v] of Object.entries(it.buffs || {})) sc += v * (W[k] ?? BUFF_W[k] ?? 1);
  return Math.round(sc * 10) / 10;
}
// weapon types: how much a point of item damage is worth (power x speed, crit, armor pierce) — keeps hammer / crossbow / greataxe
// damage numbers from always winning the auto-equip just because they are bigger
export const wtypeScoreMul = (wt) => (!wt ? 1 : wtypeVal(wt, 'sp') / wtypeVal(wt, 'spd') * (1 + wtypeVal(wt, 'crit') / 100) * (1 + wtypeVal(wt, 'pierce') / 200) * (wtypeVal(wt, 'range') < 1 ? 0.97 : 1));
// how well an accessory's stats suit a class (0..1): share of its stat value in the class's useful stats
export function statFit(it, cls) {
  const W = CLASS_STAT_WEIGHTS[cls] || {}; let good = 0, all = 0;
  for (const [k, v] of Object.entries(it.stats || {})) { all += v; if ((W[k] || 0) >= 1) good += v; }
  return all ? good / all : 1;
}

// ---------- build score (design pillar: gear alone never wins) ----------
// {gear, sets, statFit (0-100), skills, total}. gear = class-weighted score of equipped items; sets = value of active set /
// bonus-set bonuses; statFit = how much of the hero's total stats sit in the class's useful stats; skills = learned ranks.
// total = (gear + sets) x (0.6 + statFit/250) + skills — a well-fitted build beats raw gear.
export function buildScore(s) {
  if (!s) return { gear: 0, sets: 0, statFit: 0, skills: 0, total: 0 };
  const st = computeStats(s), W = CLASS_STAT_WEIGHTS[s.cls] || {}, maxW = Math.max(...Object.values(W));
  const gear = Math.round(Object.values(s.equip || {}).reduce((n, it) => n + classItemScore(it, s.cls), 0));
  let sets = 0;
  st.sets.active.forEach(({ S, n }) => { for (const [k, v] of Object.entries(S.two)) sets += v * (BUFF_W[k] ?? 2); if (n >= 3) for (const [k, v] of Object.entries(S.three)) sets += v * (BUFF_W[k] ?? 2); });
  st.bonusSets.active.forEach(({ bonus }) => { for (const [k, v] of Object.entries(bonus)) sets += v * (BUFF_W[k] ?? 2); });
  sets = Math.round(sets + (st.setRank || 0) * 40);
  let good = 0, all = 0; for (const k of STATS) { all += st[k] * maxW; good += st[k] * (W[k] || 0); }
  const statFit = all ? Math.round(good / all * 100) : 0;
  const skills = Math.round(Object.entries(s.skills || {}).reduce((n, [, r]) => n + r * 12, 0) + (s.hotbar || []).filter(Boolean).length * 8);
  const total = Math.round((gear + sets) * (0.6 + statFit / 250) + skills);
  return { gear, sets, statFit, skills, total };
}
