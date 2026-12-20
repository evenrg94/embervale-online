// Auto-play "mechanics brain" (owner 12-19: "auto hunt / quest learns the boss / mobs mechanics so we aren't just tanking damage").
// 1) Danger registry: every PvE telegraph from game.js (boss / elite / champion abilities) is registered here as a hazard in the
//    shared companions.js list (C.hazards), so the hero's auto-play AND hired companions/Bane dodge them (same list the raid and
//    colosseum bots use). Each hazard knows its shape, when it lands, its source monster and ability id.
// 2) Dodge planner: while auto-play is on, a hazard on the hero (or on the way to its target) makes it step to the nearest safe
//    spot after a human-like reaction delay, keep attacking from there if it can, and wait for the hit to land before walking back in.
// 3) Memory ("learning"): s.mech = { monsterKey: { abilityId: { n: casts seen, h: hits taken, d: avg damage, r: rule, k: learned } } },
//    pre-seeded from the ability table below. Experience shortens the reaction, a hit widens the safety margin, the remembered
//    damage drives potions / shields before a big hit lands, and bosses whose adds hurt get their adds killed first.
// Only acts while auto-play is on (never during manual play) and only when G.settings.autoDodge !== false.
import { state as G, rand } from './items.js';
import * as C from './companions.js';

// Pre-seeded knowledge, from the ability definitions in game.js (monsterKey:abilityId; '*' = generic boss / elite abilities).
// rule: out = get out of a circle around the caster · in = get close to the caster · move = circle on you, keep moving ·
//       line = sidestep a line · band = stand in the gaps of rings · adds = kill the adds first · enrage = hits harder, drink earlier
export const ABIL = {
  '*:slam': { name: 'Crushing Slam', rule: 'out', mult: 2.6 },
  '*:target': { name: 'Hex Circles', rule: 'move', mult: 2.2 },
  '*:eslam': { name: 'Ground Slam', rule: 'out', mult: 1.8 },
  '*:enrage': { name: 'Enrage', rule: 'enrage', mult: 0 },
  '*:adds': { name: 'adds', rule: 'adds', mult: 0 },
  'corvane:undertow': { name: 'Undertow', rule: 'out', mult: 3.0 },
  'corvane:surge': { name: 'Tidal Surge', rule: 'line', mult: 2.4 },
  'corvane:anchor': { name: 'Anchor Drop', rule: 'move', mult: 2.6 },
  'veylith:well': { name: 'Gravity Well', rule: 'out', mult: 2.8 },
  'veylith:orbit': { name: 'Orbit', rule: 'band', mult: 1.6 },
  'veylith:starfall': { name: 'Starfall', rule: 'move', mult: 1.9 },
  'malzor:crown': { name: 'Ashen Crown', rule: 'out', mult: 3.2 },
  'malzor:ashfall': { name: 'Ashfall', rule: 'move', mult: 2.2 },
  'malzor:sun': { name: 'Stolen Sun', rule: 'in', mult: 2.8 },
  'malzor:cross': { name: 'Throne Cross', rule: 'line', mult: 2.6 },
  'malzor:brand': { name: 'Emberbrand', rule: 'move', mult: 3.0 },
};
const abDef = (key, ab) => ABIL[`${key}:${ab}`] || ABIL[`*:${ab}`] || { name: ab, rule: 'move', mult: 2 };
const short = (e) => String(e?.name || 'it').split(',')[0];
const ruleText = (rule, e, name) => ({
  out: `step out of ${short(e)}'s ${name}`, in: `stay close to ${short(e)} during ${name}`, move: `keep moving out of ${short(e)}'s ${name}`,
  line: `sidestep ${short(e)}'s ${name}`, band: `stand in the gaps of ${short(e)}'s ${name}`, adds: `clear ${short(e)}'s adds first`,
  enrage: `drink earlier when ${short(e)} is enraged`,
}[rule] || `avoid ${short(e)}'s ${name}`);

let I = null; // game.js internals: { walkable, clearance, nav(dest, dt), knob, hostile, usePot, potCount, roomOf }
export function init(internals) { I = internals; }
const GT = () => C.gameTime();
const on = () => G.settings?.autoDodge !== false;
const knob = (k, d) => (I?.knob ? I.knob(k, d) : d);

// ---------------------------------------------------------------- stats (tests / balancing)
export const stats = { tele: 0, hit: 0, dodges: 0, dmg: 0, teleDmg: 0, pots: 0, shields: 0, moveT: 0, holdT: 0, by: {} };
export function resetStats() { Object.assign(stats, { tele: 0, hit: 0, dodges: 0, dmg: 0, teleDmg: 0, pots: 0, shields: 0, moveT: 0, holdT: 0, by: {} }); }

// ---------------------------------------------------------------- memory (persisted in the hero save, size-capped)
const MAX_KEYS = 40;
function mem(key) {
  const s = G.s; if (!s || !key) return null;
  const M = (s.mech ||= {});
  if (!M[key]) {
    const ks = Object.keys(M); if (ks.length >= MAX_KEYS) { ks.sort((a, b) => (M[a]._t || 0) - (M[b]._t || 0)); delete M[ks[0]]; }
    M[key] = {};
  }
  M[key]._t = Date.now();
  return M[key];
}
export function entry(key, ab) {
  const m = mem(key); if (!m) return null;
  return (m[ab] ||= { n: 0, h: 0, d: 0, r: abDef(key, ab).rule });
}
const peek = (key, ab) => G.s?.mech?.[key]?.[ab] || null;
// the first time a rule is put to use, say so (once per monster+ability, ever: the flag is saved)
function learned(e, ab) {
  if (!e || !G.s || !G.autoPlay || !on()) return;
  const a = entry(e.key, ab); if (!a || a.k) return;
  a.k = 1; G.toast?.(`🧠 Learned: ${ruleText(a.r, e, abDef(e.key, ab).name)}`);
}

// ---------------------------------------------------------------- danger registry
let N = 0;
// pos: centre; r: radius; dur: seconds until it lands; meta: { src, ab, inv (danger OUTSIDE r of meta.follow), follow }
// One meta object may be shared by several circles of one cast (a line / cross / ring wave): they count as one telegraph.
export function reg(pos, r, dur, meta = {}) {
  const t0 = GT(), id = 'mz' + ++N, inv = !!meta.inv, fol = meta.follow || null, cx = pos.x, cz = pos.z;
  const ctr = () => (fol ? fol.pos : { x: cx, z: cz });
  const h = {
    id, kind: inv ? 'inv' : 'circle', mech: true, src: meta.src || null, ab: meta.ab || '?', grp: meta, r, inv, t0, land: t0 + dur, until: t0 + dur + 0.05,
    ctr, dist: (x, z) => { const c = ctr(); return Math.hypot(x - c.x, z - c.z); },
    exact(x, z) { const d = this.dist(x, z); return inv ? d > r : d < r; },
    inside(x, z) { const d = this.dist(x, z); return inv ? d > r - 0.6 : d < r + 0.4; }, // companions.js margin
  };
  C.hazards.push(h);
  meta._n = (meta._n || 0) + 1;
  G.after(dur, () => landed(h));
  return h;
}
// unsafe within the next T seconds (with a margin)?
export function unsafe(x, z, T = 9, margin = 0.6) { const t = GT(); return C.hazards.some((h) => h.until > t && (h.land ?? h.until) <= t + T && danger(h, x, z, margin)); }
function danger(h, x, z, m) {
  if (h.mech) { const d = h.dist(x, z); return h.inv ? d > h.r - m : d < h.r + m; }
  return h.inside(x, z); // raid / colosseum shapes (own margin)
}
// per-frame damage bookkeeping (hurtPlayer -> onHurt), to know what a landed telegraph actually cost
let hurtFrame = -1, hurtBy = new Map();
export function onHurt(dmg, src, o = {}) {
  if (!G.p) return;
  stats.dmg += dmg;
  const t = GT(); if (t !== hurtFrame) { hurtFrame = t; hurtBy = new Map(); }
  if (o.sure && src) hurtBy.set(src, (hurtBy.get(src) || 0) + dmg);
  // adds vs boss damage (a boss whose adds do a real share of the damage: kill the adds first)
  if (src && src.summoned && !src.enc) { const b = engagedBoss(); if (b) { const a = entry(b.key, 'adds'); a.d = (a.d || 0) + dmg; a.n++; } }
  else if (src && src.boss) { const a = entry(src.key, 'adds'); a.h = (a.h || 0) + dmg; }
}
function landed(h) {
  const g = h.grp, p = G.p; g._l = (g._l || 0) + 1;
  if (h.src && h.src.dead) return;
  if (p && !p.dead && h.exact(p.pos.x, p.pos.z)) g._hit = true;
  if (g._l < g._n || g._done) return;
  g._done = true;
  if (!h.src || h.src.target !== 'player' || !p || p.dead && !g._hit) return; // not aimed at us (or we were already down)
  const dmg = g._hit ? (hurtBy.get(h.src) || 0) : 0, key = h.src.key;
  stats.tele++; if (g._hit) { stats.hit++; stats.teleDmg += dmg; }
  const b = (stats.by[key] ||= { tele: 0, hit: 0 }); b.tele++; if (g._hit) b.hit++;
  const a = entry(key, h.ab); if (!a) return;
  a.n++; if (g._hit) { a.h++; if (dmg > 0) a.d = Math.round(a.d ? a.d * 0.7 + dmg * 0.3 : dmg); }
  learned(h.src, h.ab); // first time we've watched it land (hit or dodged): the rule is now ours
}
function engagedBoss() { return G.ents?.find((e) => e.boss && !e.dead && e.target === 'player' && !e.raid && !e.colo) || null; }

// ---------------------------------------------------------------- learned knobs
function react(h) {
  const a = h.src?.key ? peek(h.src.key, h.ab) : null, n = Math.min(5, a?.n || 0);
  return Math.max(0.12, Math.min(0.4, knob('autoDodgeReact', 0.25) - 0.02 * n + rand(-0.05, 0.05)));
}
function margin(h) {
  if (!h.mech) return 0;
  const a = h.src?.key ? peek(h.src.key, h.ab) : null;
  return 0.6 + 0.2 * Math.min(4, a?.h || 0); // every hit taken widens the berth a little (cap +0.8 m)
}
function expected(h) { // damage this telegraph is expected to do to the hero (remembered, else from the ability table)
  const s = h.src; if (!s) return 0;
  const a = peek(s.key, h.ab); if (a?.d) return a.d;
  return (s.st?.dmg || 0) * abDef(s.key, h.ab).mult * 0.55;
}
// adds first: only for adds that change the fight (heal / shield the boss, or explode: def.heals / def.shieldsBoss / def.explodes).
// Plain adds are left to cleave: tests showed switching to them cost 20+ s per boss (they die to AoE anyway), so the
// adds' damage share is only remembered (s.mech[boss].adds: d = damage from adds, h = from the boss) for later tuning.
export function addsFirst(boss) {
  if (!on() || !boss) return false;
  const ok = G.ents.some((x) => x.summoned && !x.dead && x.target === 'player' && (x.def?.heals || x.def?.shieldsBoss || x.def?.explodes));
  if (ok) learned(boss, 'adds');
  return ok;
}

// ---------------------------------------------------------------- rest before a pull (hysteresis)
let resting = false;
export function restBeforePull() {
  if (!on() || !G.p) return false;
  const p = G.p, hp = p.hp / p.maxHp, mp = p.mp / Math.max(1, p.maxMp);
  if (G.ents.some((e) => e.target === 'player' && !e.dead && e.kind !== 'npc')) return resting = false;
  if (!resting && (hp < 0.7 || mp < 0.35)) resting = true;
  else if (resting && hp >= 0.92 && mp >= 0.6) resting = false;
  return resting;
}

// ---------------------------------------------------------------- the planner
let plan = null, seen = new Map(), replanT = 0, defT = 0;
const HERO_R = 0.45;
export function reset() { plan = null; seen = new Map(); resting = false; for (let i = C.hazards.length - 1; i >= 0; i--) if (C.hazards[i].mech) C.hazards.splice(i, 1); } // zone change
export function state() { return { plan: plan && { ...plan }, resting, hazards: C.hazards.filter((h) => h.mech && h.until > GT()).length }; }
function activeHz() { const t = GT(); return C.hazards.filter((h) => h.until > t && !h.tank); }
// t: current target (or null); opts.walkOnly: auto-walk travel (dodge only, no holding)
// returns 'moved' | 'hold' | null (null = carry on as usual)
export function tick(dt, t, opts = {}) {
  const p = G.p;
  if (!I || !on() || !p || p.dead) { plan = null; return null; }
  if (G.s.zone === 'caldera' || G.s.zone === 'colosseum') return null; // their own autopilots
  const hz = activeHz(), now = GT();
  if (!hz.length) { plan = null; return null; }
  defT -= dt; if (defT <= 0) { defT = 0.2; defend(hz); }
  if (p.stun > 0) return null;
  const P = p.pos;
  const threats = hz.filter((h) => danger(h, P.x, P.z, margin(h)));
  for (const h of threats) { const k = h.grp || h.id; if (!seen.has(k)) seen.set(k, now + react(h)); }
  if (seen.size > 120) seen = new Map([...seen].slice(-60));
  const ready = threats.some((h) => seen.get(h.grp || h.id) <= now);
  replanT -= dt;
  if (ready && (!plan || replanT <= 0 && !spotOk(plan, hz))) { const sp = pickSpot(hz, t); if (sp) { if (!plan) stats.dodges++; plan = sp; replanT = 0.25; } }
  if (plan && !threats.length && Math.hypot(P.x - plan.x, P.z - plan.z) < 0.5) plan = null; // there and safe
  if (plan && !hz.some((h) => danger(h, plan.x, plan.z, 3) || danger(h, P.x, P.z, 1))) plan = null; // the danger is gone
  if (plan) {
    if (Math.hypot(P.x - plan.x, P.z - plan.z) < 0.35) { stats.holdT += dt; return 'hold'; }
    const r = I.nav(plan, dt);
    if (r !== 'moved') { plan = null; return null; } // blocked: don't freeze, let the normal code run
    stats.moveT += dt; return 'moved';
  }
  if (threats.length) return null; // not reacted yet: carry on (reaction delay)
  // safe now: don't walk back into a pending hit (melee chasing its target / auto-walk through a circle)
  if (opts.walkOnly) return null;
  if (t && !t.dead) {
    const range = (G.st?.range || 3) - 0.3, d = Math.hypot(t.pos.x - P.x, t.pos.z - P.z);
    if (d > range) {
      const L = d, ux = (t.pos.x - P.x) / L, uz = (t.pos.z - P.z) / L, goal = Math.max(0.5, L - range);
      for (let s = 0.8; s <= goal + 0.01; s += 0.8) {
        const x = P.x + ux * s, z = P.z + uz * s;
        if (hz.some((h) => !h.inv && danger(h, x, z, margin(h)) && (h.land ?? h.until) - now < s / Math.max(1, G.st.move) + 0.2)) { stats.holdT += dt; return 'hold'; } // walk back in so we arrive just after it lands
      }
    }
  }
  return null;
}
busy.ok = () => on() && !!G.p && G.s?.zone !== 'caldera' && G.s?.zone !== 'colosseum' && !!G.autoPlay;
// a dodge is under way or a telegraph is about to make us (and the boss chasing us) move: hold multi-tick ground skills
// (Arrow Rain, Blizzard, Whirlwind...) for a moment, so their ticks don't land where we and the boss used to be
export function busy() {
  if (!busy.ok()) return false;
  if (plan) return true;
  const t = GT(), P = G.p.pos;
  return C.hazards.some((h) => h.mech && h.until > t && danger(h, P.x, P.z, margin(h) + 0.5));
}
// multi-tick ground skills: wait until they'll land on a target that stays put
export function holdAoe(sk, t) {
  if ((sk.ticks || 1) < 2 || !['aoeTarget', 'aoeSelf', 'cone', 'line'].includes(sk.kind) || !busy.ok()) return false;
  if (busy()) return true;
  if (sk.kind === 'aoeTarget' && t && !t.dead && t.target === 'player' && !t.root && !(t.stun > 0)) { // still walking to us: the zone would be left behind
    const P = G.p.pos; if (Math.hypot(t.pos.x - P.x, t.pos.z - P.z) > (t.st?.range || 2) + 0.6) return true;
  }
  return false;
}
function spotOk(sp, hz) { return !hz.some((h) => danger(h, sp.x, sp.z, margin(h))); }
function pickSpot(hz, t) {
  const p = G.p, P = p.pos, now = GT(), spd = Math.max(2, G.st?.move || 6), range = (G.st?.range || 3) - 0.3;
  const boss = t && t.boss ? t : null, home = boss?.home, A = G._apState?.();
  const idle = G.ents.filter((e) => e.kind === 'mob' && !e.dead && e.target !== 'player' && !e.returning && Math.hypot(e.pos.x - P.x, e.pos.z - P.z) < 30);
  let best = null, bs = 1e9;
  const cand = [];
  for (let ring = 1; ring <= 9; ring++) { const r = ring * 1.1; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2 + ring * 0.37; cand.push([P.x + Math.sin(a) * r, P.z + Math.cos(a) * r, r]); } }
  for (const h of hz) if (h.mech) { // straight out of each threat (fast exits from big circles) / straight in for inverted ones
    const c = h.ctr(), dx = P.x - c.x, dz = P.z - c.z, L = Math.hypot(dx, dz) || 1, m = margin(h) + 0.2;
    const want = h.inv ? Math.max(0, h.r - m - 1) : h.r + m;
    cand.push([c.x + dx / L * want, c.z + dz / L * want, Math.abs(want - L)]);
    if (t && !t.dead && !h.inv) { // past / beside the target: a circle dropped on us is often best left by stepping through the boss
      const tx = t.pos.x - c.x, tz = t.pos.z - c.z, TL = Math.hypot(tx, tz) || 1;
      for (const k of [0, 0.5, -0.5]) { const ux = tx / TL * Math.cos(k) - tz / TL * Math.sin(k), uz = tz / TL * Math.cos(k) + tx / TL * Math.sin(k), x = c.x + ux * (h.r + m), z = c.z + uz * (h.r + m); cand.push([x, z, Math.hypot(x - P.x, z - P.z)]); }
    }
  }
  for (const [x, z, d0] of cand) {
    if (!I.walkable(x, z) || I.clearance(x, z) < HERO_R + 0.15) continue;
    if (hz.some((h) => danger(h, x, z, margin(h) + 0.2))) continue;
    if (home && Math.hypot(x - home.x, z - home.z) > home.r + 1.5) continue; // bosses drop you past their room: never leash them
    if (t && !boss && t.aggroPt && Math.hypot(x - t.aggroPt.x, z - t.aggroPt.z) > 24) continue;
    if (A?.leash && Math.hypot(x - A.anchor.x, z - A.anchor.z) > A.leash - 1) continue; // survival ring
    let sc = d0;
    // the path there: through a circle that lands before we're past it?
    const steps = Math.max(2, Math.ceil(d0 / 0.9));
    for (let i = 1; i < steps; i++) {
      const f = i / steps, x1 = P.x + (x - P.x) * f, z1 = P.z + (z - P.z) * f, tt = d0 * f / spd;
      if (!I.walkable(x1, z1)) { sc += 50; break; }
      if (hz.some((h) => !h.inv && !danger(h, P.x, P.z, 0) && danger(h, x1, z1, 0.3) && (h.land ?? h.until) - now < tt + 0.4)) sc += 6;
    }
    if (d0 / spd > Math.min(...hz.map((h) => (h.land ?? h.until) - now)) + 0.1) sc += 3; // can't make it in time: prefer the nearer
    if (t && !t.dead) { const dt2 = Math.hypot(x - t.pos.x, z - t.pos.z); sc += Math.max(0, dt2 - range) * 1.5 + (t.target === 'player' ? Math.max(0, dt2 - (t.st?.range || 2.5) - 0.3) * 0.8 : 0); } // stay in reach (melee: step out and straight back in); ranged too: stay inside the boss's own reach so it doesn't walk off our ground spells
    for (const e of idle) { const ag = (e.st?.aggro || 8) + 1.5, de = Math.hypot(x - e.pos.x, z - e.pos.z); if (de < ag) sc += (ag - de) * 2; } // no new packs
    if (I.clearance(x, z) < 1.2) sc += 1;
    if (sc < bs) { bs = sc; best = { x, z }; }
  }
  return best;
}
// defensive play: a big telegraph about to land on the hero that it can't get out of in time -> shield / heal / potion first
function defend(hz) {
  const p = G.p, P = p.pos, now = GT(), spd = Math.max(2, G.st?.move || 6);
  let inc = 0;
  for (const h of hz) {
    if (!h.mech || !h.exact(P.x, P.z)) continue;
    const left = (h.land ?? h.until) - now, out = h.inv ? Math.max(0, h.dist(P.x, P.z) - h.r) : Math.max(0, h.r - h.dist(P.x, P.z));
    const tgo = plan ? Math.hypot(plan.x - P.x, plan.z - P.z) / spd : out / spd + 0.3;
    if (left < 1.2 && (!plan || tgo > left - 0.05 || p.stun > 0)) inc = Math.max(inc, expected(h));
  }
  if (!inc) return;
  const hp = p.hp, mx = p.maxHp;
  if (inc > mx * 0.22 && castDefensive()) { stats.shields++; return; }
  if (hp - inc < mx * 0.35 && (G.potCd || 0) <= performance.now() / 1000 && I.potCount('hp') > 0) { G.usePot('h'); stats.pots++; }
}
function castDefensive() {
  const p = G.p, T = performance.now() / 1000;
  if ((G.gcd || 0) > T) return false;
  for (let i = 0; i < (G.skills?.length || 0); i++) {
    const sk = G.skills[i]; if (!sk || sk.empty || sk.locked || sk.passive || !sk.id) continue;
    if ((G.cds[sk.id] || 0) > T || p.mp < sk.mp) continue;
    if (sk.wreq && G.st.wtype !== sk.wreq) continue;
    const def = sk.kind === 'shield' || (sk.kind === 'buff' && (sk.buff?.dr || sk.buff?.manaShield)) || (sk.kind === 'heal' && p.hp < p.maxHp * 0.75);
    if (!def || G.buffs.some((b) => b.id === sk.id)) continue;
    G.castSkill(i); if ((G.cds[sk.id] || 0) > T) return true;
  }
  return false;
}
// potion threshold bump: enraged elites / bosses in their last quarter hit harder (learned once seen)
export function potBump(t) {
  if (!on() || !t || t.dead) return 0;
  if (t.enraged || (t.boss && t.hp < t.maxHp * 0.25)) { const a = entry(t.key, 'enrage'); if (a && !a.k) learned(t, 'enrage'); return 15; }
  return 0;
}
