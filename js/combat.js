// Shared combat formulas: used by the game (js/game.js) AND the multiplayer server (server/src/pvp.js), so live PvP
// damage on the server is computed exactly like damage in the game. Pure: no DOM, no 3D, randomness passed in
// (rnd() in [0,1)), knobs passed in as knobOr(key, default). Keep the order of rnd() calls: the game relies on it.
import { hitChance } from './items.js';
import { GEAR_TUNE } from './data.js';

export const rand = (rnd, a, b) => a + rnd() * (b - a);
// Resist curve: res / (res + resK x attacker level), capped at resCap (admin Gear tab gt_resK / gt_resCap)
export const resistRed = (res, lv) => Math.min(GEAR_TUNE.resCap, res / (res + GEAR_TUNE.resK * Math.max(1, lv)));

// Attacker side: a basic attack (base = st.atk) or a skill (base = st.spell, mult = skill multiplier).
// b = the attacker's buff sums {dmg, crit, critDmg, nextCrit}. Returns {d, crit}.
export function rollDamage(st, base, mult, b, rnd = Math.random, forceCrit) {
  let d = base * mult * rand(rnd, 0.9, 1.1) * (1 + st.dmgPct / 100 + (b.dmg || 0));
  let crit = forceCrit || rnd() * 100 < st.crit + (b.crit || 0);
  if ((b.nextCrit || 0) > 0) crit = true;
  if (crit) d *= (st.critDmg + (b.critDmg || 0)) / 100;
  return { d, crit };
}

// Hit roll (attacker aim vs defender evasion; skills get +10% aim at the call site).
export const rollHit = (aim, eva, rnd = Math.random) => rnd() < hitChance(aim, eva);

// Damage a HERO takes (the game's hurtPlayer; live PvP victims too).
//  vic: {st, eva, dodge, dr}  (st = computeStats of the victim, eva/dodge/dr = the victim's buff sums)
//  att: {aim, lvl, pierce, weaken, brk, pvp}  (pvp: PvP armor curve + pvpDmgMult; brk: armor break on the victim, live PvP)
//  o:   {magic, sure}
// Returns {dodge:true} or {dmg, block}. dmg is before absorb shields / mana shield.
export function heroMitigate(raw, vic, att, o, knobOr, rnd = Math.random) {
  if (!o.sure) {
    if (rnd() > hitChance(att.aim, vic.st.eva + (vic.eva || 0)) || rnd() < (vic.dodge || 0)) return { dodge: true };
  }
  let block = false;
  if (!o.sure && vic.st.block && rnd() * 100 < vic.st.block) { raw *= 0.5; block = true; }
  const lv = att.lvl;
  if (att.weaken) raw *= 1 - att.weaken;
  const pdef = vic.st.def * (1 - Math.min(90, att.pierce || 0) / 100); // crossbow pierce
  const armorRed = pdef / (pdef + 40 + (att.pvp ? knobOr('pvpArmorK', 20) : 14) * lv);
  if (att.pvp) raw *= knobOr('pvpDmgMult', 1);
  const mit = o.magic ? (1 - armorRed * GEAR_TUNE.magicArmor) * (1 - resistRed(vic.st.res || 0, lv)) : 1 - armorRed;
  let dmg = raw * mit * (1 - vic.st.dr / 100) * (1 - Math.min(0.7, vic.dr || 0));
  if (att.brk) dmg *= 1 + att.brk;
  dmg = Math.max(1, Math.round(dmg * rand(rnd, 0.9, 1.1)));
  return { dmg, block };
}

// Absorb shields (Divine Aegis, Blessed Barrier, Frost Armor, Unbreakable), then mana shield. Mutates shields / mp.
// buffs: [{shield, until}], pool: {mp}. Returns {dmg, absorbed}.
export function absorb(dmg, buffs, manaShield, pool) {
  let absorbed = 0;
  for (const sh of buffs) {
    if (!(sh.shield > 0) || dmg <= 0) continue;
    const a = Math.min(sh.shield, dmg); sh.shield -= a; dmg -= a; absorbed += a; if (sh.shield <= 0) sh.until = 0;
  }
  if (manaShield && dmg > 0) { const toMp = Math.min(pool.mp, Math.round(dmg * manaShield)); pool.mp -= toMp; dmg -= toMp; }
  return { dmg, absorbed };
}

// Heal / shield / mana skill amounts (the game's execSkill 'heal' / 'shield' / 'mana' cases).
export const healAmount = (sk, st, maxHp) => Math.round((maxHp * (sk.pct || 0) + (sk.pct ? st.heal : 0)) * (1 + (st.pas?.healPct || 0) / 100));
export const shieldAmount = (sk, st, maxHp, cls) => Math.round(maxHp * sk.pct + (cls === 'cleric' ? st.heal * 0.5 : 0));
export const dotDps = (pow, sk, st, dmgBuff) => pow * sk.dot * (1 + (st.dotPct || 0) / 100) * (1 + st.dmgPct / 100 + dmgBuff);

// Honor for a Warfront kill (the game's rival rule: 6-10 per kill). gapLevels (knob pvpHonorGap, default 0 = off,
// i.e. today's behaviour): when > 0, no honor for a victim more than gapLevels below the killer.
export function killHonor(killerLv, victimLv, knobOr, rnd = Math.random) {
  const gap = knobOr('pvpHonorGap', 0);
  if (gap > 0 && victimLv < killerLv - gap) return 0;
  return 6 + Math.floor(rnd() * 5);
}

// Damage a MONSTER (or simulated rival) takes from a hero (the game's hurtEnemy; server monsters too).
// def = the target's defense, pierce = the attacker's armor pierce % (0 for dots), heroLvl = the attacker's level,
// brk = armor-break debuff on the target, pvp = the rival curve (+ pvpDmgMult). Returns the integer damage (>= 1).
export function enemyDamage(amount, def, pierce, heroLvl, brk, pvp, knobOr) {
  const d = def * (1 - Math.min(90, pierce || 0) / 100);
  const red = pvp ? d / (d + 40 + knobOr('pvpArmorK', 20) * heroLvl) : d / (d + 50 + 10 * heroLvl);
  if (pvp) amount *= knobOr('pvpDmgMult', 1);
  return Math.max(1, Math.round(amount * (1 - red) * (1 + (brk || 0))));
}
