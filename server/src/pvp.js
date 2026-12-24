// Live PvP in the Warfront (Phase 2): one shared open-PvP room for all levels. The server is authoritative for every
// hit between players: clients send intents (skill id + target + facing), the server checks the skill is on the hero's
// bar (from the cloud save), cooldown / global cooldown / mana / silence / stun, range (with latency tolerance), picks the
// victims from its own positions, rolls hit / crit / block / dodge, applies armor, resist, pierce, damage reduction,
// shields, CC, damage-over-time and potions, decides deaths and honor. Formulas: js/items.js + js/combat.js (the very
// same modules the game runs). Saves are read-only here; honor goes through the existing submit_honor RPC.
import * as D from '../../js/data.js';
import { computeStats, skillsFor } from '../../js/items.js';
import * as CB from '../../js/combat.js';
import { zoneNav } from './nav.js';
import { createMobs, MOB_BASE } from './mobs.js';
import { state as ITEMS_STATE, mobAim } from '../../js/items.js';

const MAGIC = (cls, sk) => (sk ? cls === 'mage' || cls === 'cleric' : cls === 'mage');
const BUFF_KEYS = ['dmg', 'crit', 'critDmg', 'dr', 'eva', 'aim', 'dodge', 'regen', 'manaShield', 'nextCrit'];
export const RANGE_TOL = 3;          // m: latency + interpolation slack on range checks
export const CD_TOL = 0.15;          // s: cooldown slack (network jitter)
const bracketOf = (lv) => (D.PVP_BRACKETS.find((b) => (+lv || 1) <= b.max) || D.PVP_BRACKETS[D.PVP_BRACKETS.length - 1]).id;

export function createPvp(ctx) {
  const { log, send, players, rooms, supa } = ctx;
  let knobs = ctx.knobs || {};
  const knobOr = (k, d) => { const v = knobs[k]; return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d; };
  const rnd = ctx.rnd || Math.random;
  const nowS = () => ctx.now() / 1000;
  const timers = []; // {at (s), fn}
  const after = (s, fn) => timers.push({ at: nowS() + s, fn });
  const flags = [];  // anti-cheat log (admin)
  const honorLog = []; // honor submissions (admin / tests)
  function flag(P, kind, detail) {
    const f = { t: new Date(ctx.now()).toISOString(), id: P.id, name: P.hero?.name, kind, detail: String(detail).slice(0, 120) };
    flags.push(f); if (flags.length > 300) flags.shift();
    P.flagN = (P.flagN || 0) + 1;
    ctx.onFlag?.(P, kind, f.detail);
    if (P.flagN % 20 === 1) log('flag', { id: P.id, u: P.uidh, kind, detail: f.detail });
  }

  // ---------------------------------------------------------------- fighters
  const roomPeers = (P) => [...(rooms.get(P.room) || [])].filter((Q) => Q !== P && Q.f?.ready && Q.online);
  const alive = (Q) => (Q.isMob ? !Q.dead : !!(Q.f && Q.f.ready && !Q.f.dead));
  const sameRoom = (P, V) => (V.isMob ? V.zone === P.room : V.room === P.room);
  // who a hero can hurt: other players in the live Warfront (party = friendly); server monsters in a field zone
  const enemies = (P) => (P.f?.mode === 'pve' ? mobs.inZone(P.room).filter((M) => !M.dead) : roomPeers(P).filter((Q) => alive(Q) && !(P.party && Q.party === P.party)));
  ITEMS_STATE.knobOr = (k, d) => knobOr(k, d); // mobStats' difficulty knobs (hardFrom, expHp...) read the live tuning
  const mobs = createMobs({ log, send, rooms, players, rnd, now: ctx.now, allocId: () => ctx.allocId(), knobOr: (k, d) => knobOr(k, d), after: (s, fn) => after(s, fn),
    mobHitsPlayer: (M, P, raw, o) => mobHitsPlayer(M, P, raw, o), trueHit: (P, a, M, by) => trueHit(P, a, M, by), cast: (P, m) => cast(P, m), statsOf: (row) => statsOf(row), push: (P, f) => push(P, f),
    shovePlayer: (P, x, z) => shove(P, x - P.x, z - P.z, Math.hypot(x - P.x, z - P.z)),
    debuffPlayer: (P, d) => { const F = P.f; if (!F?.ready) return; addBuff(F, d.id, { dr: d.dr || 0, dmg: d.dmg || 0 }, d.secs); send(P, { t: 'deb', ...d }); }, dotMob: (M, d) => { const A = players.get(d.a); if (A?.f?.ready) hit(A, M, null, 0, { dot: d.dps }); else mobs.damage(M, { id: d.a }, Math.round(d.dps)); } });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const navOf = (P) => zoneNav(P.zone);
  const clearShot = (P, a, b) => { const N = navOf(P); return !N || N.los(a.x, a.z, b.x, b.z); }; // no map = no check
  const bsum = (F, k) => F.buffs.reduce((n, b) => n + (b.until > nowS() ? b[k] || 0 : 0), 0);
  const deb = (F, k) => (F.deb[k] && F.deb[k].until > nowS() ? F.deb[k].pct : 0);

  async function enter(P) {
    if (P.f && P.f.loading) return;
    P.f = { ready: false, loading: true };
    const t0 = ctx.now();
    try {
      if (!P.hero?.id) throw new Error('no hero id');
      const row = await supa.loadHero(P.hero.id, P.tk);
      if (!row || !row.data) throw new Error('hero not found in the cloud save');
      if (row.user_id !== P.uid) { flag(P, 'hero', 'hero belongs to another account'); throw new Error('not your hero'); }
      if (!P.f || !P.online || !ctx.wantsFighter(P)) return; // left meanwhile
      const { st, skills, lvl, stock, cls, seq, bossTimers, raidKilledAt, raidResetGen, coloWeek } = statsOf(row);
      if (Math.abs(lvl - P.hero.lv) > 1) flag(P, 'level', `client says Lv${P.hero.lv}, save Lv${lvl}`);
      const hpPct = Math.max(1, Math.min(100, P.hp || 100)) / 100;
      P.f = { ready: true, mode: P.kind === 'pvp' ? 'pvp' : 'pve', bossTimers, raidKilledAt, raidResetGen, coloWeek, cls, lvl, st, skills, stock, seq, reloadAt: 0, maxHp: st.maxHp, maxMp: st.maxMp, hp: Math.round(st.maxHp * hpPct), mp: st.maxMp,
        cds: {}, gcd: 0, nextAtk: 0, buffs: [], deb: {}, dots: [], stun: 0, root: 0, silence: 0, dead: false, deadAt: 0, lastCombat: 0, potCd: 0,
        lastAct: nowS(), hitBy: null, match: { b: bracketOf(lvl), honor: 0, kills: 0, deaths: 0, t0: nowS() }, sent: '' };
      push(P, true);
      log('pvp_enter', { id: P.id, u: P.uidh, lvl, ms: ctx.now() - t0 });
    } catch (e) {
      if (P.f) P.f = { ready: false, err: String(e.message || e).slice(0, 80) };
      send(P, { t: 'pvp', on: 0, why: 'Live PvP needs your hero saved to your account (online). Fighting simulated rivals only.' });
      log('pvp_nostats', { id: P.id, u: P.uidh, why: String(e.message || e).slice(0, 60) });
    }
  }
  function statsOf(row) {
    const s = row.data, st = computeStats(s);
    const skills = new Map(skillsFor(s, st).filter((k) => k && k.id && !k.empty && !k.locked && !k.passive).map((k) => [k.id, k]));
    const stock = {}; for (const it of s.bag || []) if (it && it.type === 'cons') stock[it.key] = (stock[it.key] || 0) + (it.qty || 1);
    for (const [k, n] of Object.entries(s.pouch || {})) stock[k] = (stock[k] || 0) + (+n || 0);
    return { st, skills, stock, raidKilledAt: s.raid?.killedAt || 0, raidResetGen: s.raid?.resetGen ?? 0, coloWeek: s.colo?.chestWeek || null, lvl: s.level | 0 || row.level || 1, cls: s.cls, seq: `${s.saveSeq ?? ''}:${s.savedAt ?? ''}`, bossTimers: { ...(s.bossTimers || {}) } };
  }
  // gear / skills / points changed inside the Warfront: re-read the CLOUD save (the client never sends stats) and swap
  // in the new stats, keeping HP/MP %, cooldowns, buffs and the running match. At most once per 4 s.
  async function reload(P) {
    const F = P.f; if (!F?.ready || F.loading2 || nowS() < F.reloadAt) return;
    F.loading2 = true; F.reloadAt = nowS() + 4;
    try {
      const row = await supa.loadHero(P.hero.id, P.tk);
      if (!row || row.user_id !== P.uid || P.f !== F) return;
      const n = statsOf(row);
      if (n.seq === F.seq) { send(P, { t: 'rs', same: 1 }); return; }
      const hp = F.hp / F.maxHp, mp = F.mp / F.maxMp;
      Object.assign(F, { st: n.st, skills: n.skills, lvl: n.lvl, seq: n.seq, maxHp: n.st.maxHp, maxMp: n.st.maxMp, hp: Math.round(n.st.maxHp * hp), mp: Math.round(n.st.maxMp * mp) });
      F.stock = n.stock; // the cloud save is the truth (the client saves after every potion / loot / purchase)
      log('pvp_reload', { id: P.id }); push(P, true); send(P, { t: 'rs', ok: 1 });
    } catch (e) { log('pvp_reload_fail', { id: P.id, why: String(e.message || e).slice(0, 60) }); }
    finally { F.loading2 = false; }
  }
  function leave(P, why) {
    const F = P.f; if (!F) return;
    if (F.ready && !F.dead) {
      // leaver rule: leaving (zone change / disconnect) within 10 s of being hit by a player counts as a death to that player
      if (F.hitBy && nowS() - F.hitBy.t < 10) { const K = players.get(F.hitBy.id); if (K?.f?.ready && K.room === P.room) kill(P, K, 'fled'); }
    }
    if (P.f?.ready) endMatch(P, why);
    P.f = null;
    send(P, { t: 'pvp', on: 0 });
  }
  // own HP / MP / CC to the owner (when changed) — the client's hero shows exactly this in the Warfront
  function push(P, first) {
    const F = P.f; if (!F?.ready) return;
    const t = nowS();
    const o = { t: first ? 'pvp' : 'me', on: 1, mode: first ? F.mode : undefined, hp: Math.max(0, Math.round(F.hp)), mhp: F.maxHp, mp: Math.round(F.mp), mmp: F.maxMp, dead: F.dead ? 1 : 0,
      st: F.stun > t ? +(F.stun - t).toFixed(2) : 0, rt: F.root > t ? +(F.root - t).toFixed(2) : 0, si: F.silence > t ? +(F.silence - t).toFixed(2) : 0, sl: deb(F, 'slow'),
      sh: Math.round(bsum(F, 'shield')) };
    const sig = `${o.hp}|${o.mp}|${o.dead}|${o.st > 0}|${o.rt > 0}|${o.si > 0}|${o.sl}|${o.sh}`;
    if (!first && sig === F.sent) return; F.sent = sig;
    send(P, o);
  }

  // ---------------------------------------------------------------- hits
  function viewers(P) { return [...(rooms.get(P.room) || [])].filter((V) => V.online && (V === P || dist(V, P) < 70)); }
  // a hero hits a server monster: hit roll vs the monster's evasion, the game's damage roll + enemy armor (js/combat.js)
  function hitMob(A, M, sk, mult, opts = {}) {
    const FA = A.f; if (M.dead || !FA?.ready) return false;
    let dmg = 0, crit = false;
    if (opts.dot) dmg = Math.max(1, Math.round(opts.dot));
    else {
      if (!(mult > 0)) { applyFxMob(A, M, sk); mobs.aggro(M, A, 0); return true; }
      const aim = (sk ? FA.st.aim * 1.1 : FA.st.aim) + bsum(FA, 'aim');
      if (!sk?.sure && !CB.rollHit(aim, M.st.eva || 0, rnd)) { for (const W of mobViewers(M)) send(W, { t: 'hit', a: A.id, v: M.id, d: 0, m: 1, sk: sk?.id || null }); mobs.aggro(M, A, 0); return false; }
      let m = mult; if (sk && sk.execute && M.hp < M.maxHp * 0.3) m *= 1 + sk.execute;
      const nc = bsum(FA, 'nextCrit');
      const r = CB.rollDamage(FA.st, sk ? FA.st.spell : FA.st.atk, m, { dmg: bsum(FA, 'dmg'), crit: bsum(FA, 'crit'), critDmg: bsum(FA, 'critDmg'), nextCrit: nc }, rnd);
      if (nc > 0) FA.buffs.forEach((b) => { if (b.nextCrit) b.nextCrit = 0; });
      crit = r.crit;
      dmg = CB.enemyDamage(r.d, M.st.def, FA.st.pierce || 0, FA.lvl, mobs.deb(M, 'brk'), false, knobOr);
    }
    FA.lastCombat = nowS();
    mobs.damage(M, A, dmg);
    for (const W of mobViewers(M)) send(W, { t: 'hit', a: A.id, v: M.id, d: dmg, c: crit ? 1 : undefined, dot: opts.dot ? 1 : undefined, sk: sk?.id || null, h: Math.max(0, Math.round(M.hp / M.maxHp * 100)) });
    if (!M.dead && !opts.dot) applyFxMob(A, M, sk);
    return true;
  }
  const mobViewers = (M) => [...(rooms.get(M.zone) || [])].filter((V) => V.online && dist(V, M) < 70);
  function applyFxMob(A, M, sk) {
    if (!sk || M.dead) return;
    const t = nowS(), cc = (x) => (M.def.boss ? x * 0.5 : x); // bosses: half-length hard control (the game's rule)
    if (sk.stun) M.stun = Math.max(M.stun, t + cc(sk.stun));
    if (sk.root) M.root = Math.max(M.root, t + cc(sk.root));
    if (sk.silence) M.silence = Math.max(M.silence, t + cc(sk.silence));
    for (const [k, durK, def] of [['slow', 'slowDur', 4], ['weaken', 'weakDur', 8], ['brk', 'brkDur', 8]]) if (sk[k]) M.deb[k] = { pct: sk[k], until: t + (sk[durK] || def) };
    if (sk.dot) M.dots.push({ a: A.id, dps: CB.dotDps(A.f.st.spell, sk, A.f.st, bsum(A.f, 'dmg')), until: t + (sk.dotDur || 5) + 0.05, next: t + 1 });
    if (sk.knock && !M.def.boss) { const dx = M.x - A.x, dz = M.z - A.z, L = Math.hypot(dx, dz) || 1, N = zoneNav(M.navZone); for (let d = sk.knock; d > 0.4; d -= 0.5) { const nx = M.x + dx / L * d, nz = M.z + dz / L * d; if (!N || N.walkable(nx, nz)) { M.x = nx; M.z = nz; M.seq++; break; } } }
  }
  // a server monster hits a hero: the game's hurtPlayer math (js/combat.js), shields, death
  function mobHitsPlayer(M, P, raw, o = {}) {
    const F = P.f; if (!F?.ready || F.dead) return;
    const r = CB.heroMitigate(raw, { st: F.st, eva: bsum(F, 'eva'), dodge: bsum(F, 'dodge'), dr: bsum(F, 'dr') }, { aim: M.st.aim ?? mobAim(M.lvl), lvl: M.lvl, pierce: 0, weaken: mobs.deb(M, 'weaken'), pvp: false }, o, knobOr, rnd);
    if (r.dodge) { send(P, { t: 'mh', m: M.id, v: P.id, d: 0, x: 1 }); return 0; }
    const ab = CB.absorb(r.dmg, F.buffs, bsum(F, 'manaShield'), F);
    F.hp -= ab.dmg; F.lastCombat = nowS();
    const hpPct = Math.max(0, Math.round(F.hp / F.maxHp * 100)); P.hp = hpPct; P.seq++;
    for (const W of [...(rooms.get(P.room) || [])].filter((V) => V.online && dist(V, P) < 70)) send(W, { t: 'mh', m: M.id, v: P.id, d: ab.dmg, ab: ab.absorbed || undefined, b: r.block ? 1 : undefined, s: o.sure ? 1 : undefined, h: hpPct });
    if (F.hp <= 0) kill(P, null, 'pve', M.def.name); else push(P);
    return ab.dmg;
  }
  // true damage (raid lava / Heart of Embers / Cataclysm: % of max HP, no mitigation)
  function trueHit(P, amount, M, by) {
    const F = P.f; if (!F?.ready || F.dead) return 0;
    const d = Math.max(1, Math.round(amount)); F.hp -= d; F.lastCombat = nowS();
    P.hp = Math.max(0, Math.round(F.hp / F.maxHp * 100)); P.seq++;
    for (const W of [...(rooms.get(P.room) || [])].filter((V) => V.online && dist(V, P) < 70)) send(W, { t: 'mh', m: M?.id || 0, v: P.id, d, s: 1, h: P.hp, by });
    if (F.hp <= 0) kill(P, null, 'pve', M?.def?.name || 'the lava'); else push(P);
    return d;
  }
  function hit(A, V, sk, mult, opts = {}) {
    if (V.isMob) return hitMob(A, V, sk, mult, opts);
    const FA = A.f, FV = V.f; if (!alive(V) || !FA?.ready || FA.dead && !opts.dot) return false;
    const t = nowS();
    let m = mult;
    if (sk && sk.execute && FV.hp < FV.maxHp * 0.3) m *= 1 + sk.execute;
    let dmg = 0, crit = false, res;
    if (opts.dot) { dmg = Math.max(1, Math.round(opts.dot)); res = { dmg }; }
    else {
      if (!(m > 0)) { applyFx(A, V, sk); return true; }
      const pow = sk ? FA.st.spell : FA.st.atk;
      const nc = bsum(FA, 'nextCrit');
      const r = CB.rollDamage(FA.st, pow, m, { dmg: bsum(FA, 'dmg'), crit: bsum(FA, 'crit'), critDmg: bsum(FA, 'critDmg'), nextCrit: nc }, rnd);
      if (nc > 0) FA.buffs.forEach((b) => { if (b.nextCrit) b.nextCrit = 0; });
      crit = r.crit;
      const aim = (sk ? FA.st.aim * 1.1 : FA.st.aim) + bsum(FA, 'aim');
      res = CB.heroMitigate(r.d, { st: FV.st, eva: bsum(FV, 'eva'), dodge: bsum(FV, 'dodge'), dr: bsum(FV, 'dr') },
        { aim, lvl: FA.lvl, pierce: FA.st.pierce || 0, weaken: deb(FA, 'weaken'), brk: deb(FV, 'brk'), pvp: true }, { magic: MAGIC(FA.cls, sk), sure: !!sk?.sure }, knobOr, rnd);
      if (res.dodge) { for (const W of viewers(V)) send(W, { t: 'hit', a: A.id, v: V.id, d: 0, m: 1, sk: sk?.id || null }); FA.lastCombat = FV.lastCombat = t; return false; }
      dmg = res.dmg;
    }
    const ab = CB.absorb(dmg, FV.buffs, bsum(FV, 'manaShield'), FV);
    FV.hp -= ab.dmg; FV.lastCombat = FA.lastCombat = t; FV.hitBy = { id: A.id, t };
    const hpPct = Math.max(0, Math.round(FV.hp / FV.maxHp * 100)); V.hp = hpPct; V.seq++;
    for (const W of viewers(V)) send(W, { t: 'hit', a: A.id, v: V.id, d: ab.dmg, ab: ab.absorbed || undefined, c: crit ? 1 : undefined, b: res?.block ? 1 : undefined, dot: opts.dot ? 1 : undefined, sk: sk?.id || null, h: hpPct });
    if (FV.hp <= 0) { kill(V, A, 'pvp'); return true; }
    if (!opts.dot) applyFx(A, V, sk);
    push(V);
    return true;
  }
  function applyFx(A, V, sk) {
    if (V.isMob) return applyFxMob(A, V, sk);
    if (!sk || !alive(V)) return;
    const FV = V.f, FA = A.f, t = nowS();
    if (sk.stun) FV.stun = Math.max(FV.stun, t + sk.stun);
    if (sk.root) FV.root = Math.max(FV.root, t + sk.root);
    if (sk.silence) FV.silence = Math.max(FV.silence, t + sk.silence);
    for (const [k, durK, def] of [['slow', 'slowDur', 4], ['weaken', 'weakDur', 8], ['brk', 'brkDur', 8]]) if (sk[k]) FV.deb[k] = { pct: sk[k], until: t + (sk[durK] || def) };
    if (sk.knock) shove(V, V.x - A.x, V.z - A.z, sk.knock);
    if (sk.dot) FV.dots.push({ a: A.id, dps: CB.dotDps(FA.st.spell, sk, FA.st, bsum(FA, 'dmg')), until: t + (sk.dotDur || 5) + 0.05, next: t + 1 });
    push(V);
  }
  // move a player (knock-back / pull) along the game's collision rules; the victim's client is told where it landed
  function shove(V, dx, dz, k) {
    if (V.isMob) { const L = Math.hypot(dx, dz) || 1, N = zoneNav(V.navZone); for (let d = k; d > 0.4; d -= 0.5) { const nx = V.x + dx / L * d, nz = V.z + dz / L * d; if (!N || N.walkable(nx, nz)) { V.x = nx; V.z = nz; V.seq++; return true; } } return false; }
    const L = Math.hypot(dx, dz) || 1, N = navOf(V);
    for (let d = k; d > 0.4; d -= 0.5) {
      const nx = V.x + dx / L * d, nz = V.z + dz / L * d;
      if (!N || N.free(nx, nz)) { V.x = nx; V.z = nz; V.seq++; V.kbAt = ctx.now(); V.kb = { x: nx, z: nz }; send(V, { t: 'kb', p: [+nx.toFixed(2), +nz.toFixed(2)] }); return true; }
    }
    return false;
  }
  function kill(V, A, how, byName) {
    const FV = V.f, FA = A?.f; if (!FV?.ready || FV.dead) return;
    FV.dead = true; FV.deadAt = nowS(); FV.hp = 0; FV.dots = []; FV.match.deaths++;
    V.hp = 0; V.anim = 5; V.seq++;
    send(V, { t: 'died', by: A ? A.hero.name : byName || null, bi: A ? A.id : 0 });
    if (FV.mode === 'pve') mobs.playerDied(V, byName); // the Colosseum's death log
    push(V);
    endMatch(V, 'death');
    if (A && FA?.ready && A !== V) {
      const afk = nowS() - FV.lastAct > knobOr('pvpAfkSecs', 180);
      const honor = afk ? 0 : CB.killHonor(FA.lvl, FV.lvl, knobOr, rnd);
      FA.match.kills++; FA.match.honor += honor;
      send(A, { t: 'pk', v: V.id, n: V.hero.name, l: FV.lvl, c: FV.cls, honor, how, afk: afk ? 1 : undefined });
      for (const W of rooms.get(V.room) || []) send(W, { t: 'c', ch: 's', m: `⚔️ ${A.hero.name} defeated ${V.hero.name}${how === 'fled' ? ' (fled the fight)' : ''}`, ts: ctx.now() });
      log('pvp_kill', { a: A.id, v: V.id, honor, how });
      if (FA.match.honor >= D.HONOR_MATCH.maxHonor || nowS() - FA.match.t0 >= D.HONOR_MATCH.maxSecs) { endMatch(A, 'full'); FA.match = { b: bracketOf(FA.lvl), honor: 0, kills: 0, deaths: 0, t0: nowS() }; }
    } else log('pvp_death', { v: V.id, how });
  }
  // a Warfront "match" for the leaderboard (same rules as the game: ends on leaving, death, 10 min or 150 honor):
  // live-kill honor is submitted by the server through the existing submit_honor RPC, as the player, into the bracket
  // of the hero's own level.
  function endMatch(P, why) {
    const F = P.f; if (!F?.ready) return;
    const M = F.match; F.match = { b: bracketOf(F.lvl), honor: 0, kills: 0, deaths: 0, t0: nowS() };
    const amount = Math.min(D.HONOR_MATCH.maxHonor, M.honor);
    if (amount <= 0) return;
    const rec = { t: new Date(ctx.now()).toISOString(), id: P.id, name: P.hero.name, char: P.hero.id, bracket: M.b, amount, kills: M.kills, deaths: M.deaths, why, result: 'pending' };
    honorLog.push(rec); if (honorLog.length > 200) honorLog.shift();
    if (!supa.on || !P.tk) { rec.result = 'skipped (no Supabase)'; return; }
    supa.submitHonor(P.tk, { char: P.hero.id, bracket: M.b, amount, session: P.sid, match: { live: true, kills: M.kills, deaths: M.deaths, won: M.kills > M.deaths, secs: Math.round(nowS() - M.t0) } })
      .then((r) => { rec.result = r?.ok ? `ok +${r.awarded}` : `refused: ${r?.error || '?'}`; if (r && !r.ok && r.error === 'rate') after(61, () => { if (P.f?.ready) { P.f.match.honor += amount; } }); send(P, { t: 'hon', r: r || null, amount, b: M.b }); })
      .catch((e) => { rec.result = 'error: ' + String(e.message || e).slice(0, 60); });
  }

  // ---------------------------------------------------------------- intents
  const TARGETED = ['single', 'aoeTarget', 'chain'];
  function cast(P, m) {
    const F = P.f; if (!F?.ready) return;
    const t = nowS();
    if ('d' in m || 'dmg' in m || 'hp' in m) flag(P, 'forged', 'client sent damage/hp in a cast (ignored)');
    if (F.dead) return;
    if (F.stun > t) return reject(P, m, 'stunned');
    F.lastAct = t;
    const skId = typeof m.sk === 'string' ? m.sk : null;
    const sk = skId ? F.skills.get(skId) : null;
    if (skId && !sk) { flag(P, 'skill', `${skId} not on this hero's bar`); return reject(P, m, 'skill'); }
    const T = m.tg ? (+m.tg >= MOB_BASE ? mobs.get(+m.tg) : players.get(+m.tg)) : null;
    if (m.tg && !T) return reject(P, m, 'target');
    if (T && (T === P || !sameRoom(P, T) || !alive(T))) return reject(P, m, 'target');
    if (T && !T.isMob && (F.mode !== 'pvp' || (P.party && T.party === P.party))) return reject(P, m, 'friendly');
    if (T && T.isMob && F.mode !== 'pve') return reject(P, m, 'target');
    const yaw = typeof m.r === 'number' && Number.isFinite(m.r) ? m.r : 0;
    if (!sk) { // basic attack
      if (!T) return reject(P, m, 'target');
      if (t < F.nextAtk - CD_TOL) { F.atkSpam = (F.atkSpam || 0) + 1; if (F.atkSpam % 5 === 1) flag(P, 'attack-speed', `attack ${((F.nextAtk - t) * 1000) | 0} ms early`); return reject(P, m, 'cooldown'); }
      const range = F.st.range || 3;
      if (dist(P, T) > range + RANGE_TOL) { flag(P, 'range', `basic at ${dist(P, T).toFixed(1)} m (max ${range})`); return reject(P, m, 'range'); }
      if (range > 5 && !clearShot(P, P, T)) return reject(P, m, 'los'); // arrows / bolts need a clear line
      F.nextAtk = t + (F.st.atkSpd || 1);
      const travel = range > 5 ? dist(P, T) / 32 : 0.18;
      after(travel, () => { if (alive(P) && alive(T) && sameRoom(P, T)) hit(P, T, null, 1); });
      return;
    }
    if (F.silence > t) return reject(P, m, 'silenced');
    if ((F.cds[sk.id] || 0) > t + CD_TOL) { flag(P, 'cooldown', `${sk.id} ${((F.cds[sk.id] - t) * 1000) | 0} ms early`); return reject(P, m, 'cooldown'); }
    if (F.gcd > t + CD_TOL) return reject(P, m, 'gcd');
    if (F.mp + 0.5 < (sk.mp || 0)) { flag(P, 'mana', `${sk.id} needs ${sk.mp} MP, has ${F.mp | 0}`); return reject(P, m, 'mana'); }
    const needsT = TARGETED.includes(sk.kind) || (sk.kind === 'dash' && sk.toTarget);
    if (needsT && !T && sk.kind !== 'dash') return reject(P, m, 'target');
    if (T && needsT && dist(P, T) > (sk.range || 3) + RANGE_TOL) { flag(P, 'range', `${sk.id} at ${dist(P, T).toFixed(1)} m (max ${sk.range})`); return reject(P, m, 'range'); }
    if (T && needsT && (sk.range || 3) > 5 && !clearShot(P, P, T)) return reject(P, m, 'los');
    F.mp -= sk.mp || 0; F.cds[sk.id] = t + (sk.cd || 0); F.gcd = t + 0.55 * (F.st.castMul || 1);
    const fwd = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const ticks = sk.ticks || 1, pow = F.st.spell;
    switch (sk.kind) {
      case 'single': for (let k = 0; k < ticks; k++) after(k * 0.18 + (F.st.range > 5 ? dist(P, T) / 34 : 0.15), () => { if (alive(T) && sameRoom(P, T)) hit(P, T, sk, sk.mult); }); break;
      case 'cone': for (let k = 0; k < ticks; k++) after(k * 0.3 + 0.15, () => { let n = 0; for (const Q of enemies(P)) { const d = dist(P, Q); if (d > sk.range + 1 + 0.5) continue; const L = d || 1, dot = ((Q.x - P.x) * fwd.x + (Q.z - P.z) * fwd.z) / L; if ((dot > 0.45 || d < 1.5) && n++ < (sk.maxTargets || 99)) hit(P, Q, sk, sk.mult); } }); break;
      case 'aoeSelf': for (let k = 0; k < ticks; k++) after(k * 0.35, () => { for (const Q of enemies(P)) if (dist(P, Q) < sk.radius + 0.5 + 0.5 && clearShot(P, P, Q)) hit(P, Q, sk, sk.mult); }); break;
      case 'aoeTarget': { const c = { x: T.x, z: T.z }; for (let k = 0; k < ticks; k++) after((sk.delay || 0.2) + k * 0.4, () => { for (const Q of enemies(P)) if (dist(c, Q) < sk.radius + 0.5 + 0.5 && clearShot(P, c, Q)) { if (sk.pull) shove(Q, c.x - Q.x, c.z - Q.z, dist(c, Q) * 0.7); hit(P, Q, sk, sk.mult); } }); break; }
      case 'line': { const a = { x: P.x, z: P.z }, b = { x: P.x + fwd.x * sk.length, z: P.z + fwd.z * sk.length }; for (const Q of enemies(P)) { if (segDist(Q, a, b) < sk.width / 2 + 0.6 + 0.5 && ((Q.x - a.x) * fwd.x + (Q.z - a.z) * fwd.z) > -0.5) after(dist(a, Q) / 40, () => hit(P, Q, sk, sk.mult)); } break; }
      case 'chain': { let cur = T, mm = sk.mult; const seen = new Set(); for (let j = 0; j <= sk.jumps && cur; j++) { const Q = cur, mx = mm; after(j * 0.1, () => hit(P, Q, sk, mx)); seen.add(cur); mm *= 0.85; const from = cur; cur = enemies(P).filter((x) => !seen.has(x) && dist(x, from) < 9).sort((x, y) => dist(x, from) - dist(y, from))[0]; } break; }
      case 'dash': if (sk.buff) addBuff(F, sk.id, sk.buff, sk.dur || 8); if (sk.mult) after(0.26, () => { for (const Q of enemies(P)) if (dist(P, Q) < (sk.radius || 3) + 0.5 + 1) hit(P, Q, sk, sk.mult); }); break;
      case 'heal': { const h = CB.healAmount(sk, F.st, F.maxHp); if (h > 0) F.hp = Math.min(F.maxHp, F.hp + h); if (sk.hot) addBuff(F, sk.id, { regen: sk.hot * (1 + (F.st.pas?.healPct || 0) / 100) }, sk.hotDur || 8); if (sk.buff) addBuff(F, sk.id + '_b', sk.buff, sk.dur || 6); break; }
      case 'shield': { addBuff(F, sk.id, { shield: CB.shieldAmount(sk, F.st, F.maxHp, F.cls) }, sk.dur || 8); const h = Math.round(F.maxHp * (sk.heal || 0)); if (h > 0) F.hp = Math.min(F.maxHp, F.hp + h); break; }
      case 'mana': F.mp = Math.min(F.maxMp, F.mp + Math.round(F.maxMp * (sk.mpPct || 0))); if (sk.buff) addBuff(F, sk.id, sk.buff, sk.dur || 8); break;
      case 'buff': addBuff(F, sk.id, sk.buff, sk.dur || 8); break;
      case 'taunt': for (const Q of enemies(P)) if (dist(P, Q) < (sk.radius || 8)) { if (Q.isMob) mobs.aggro(Q, P, 1e6); applyFx(P, Q, { weaken: sk.weaken, weakDur: sk.weakDur }); } break;
      default: break; // bless: out-of-combat 15-min buff, already part of the saved stats
    }
    push(P);
  }
  function reject(P, m, why) { send(P, { t: 'nope', why, sk: typeof m.sk === 'string' ? m.sk : null }); push(P); }
  function addBuff(F, id, vals, dur) { F.buffs = F.buffs.filter((b) => b.id !== id); F.buffs.push({ id, until: nowS() + (dur || 8), ...vals }); }
  function segDist(p, a, b) { const dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz || 1; let t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / l; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz)); }

  function potion(P, m) {
    const F = P.f; if (!F?.ready || F.dead) return;
    const c = D.CONSUMABLES[m.k], t = nowS();
    if (!c || !(c.hp || c.mp) || c.lvl > F.lvl) { flag(P, 'potion', `bad potion ${String(m.k).slice(0, 20)}`); return; }
    if (F.potCd > t + CD_TOL) { flag(P, 'potion-cd', `${((F.potCd - t) * 1000) | 0} ms early`); return reject(P, m, 'potion cooldown'); }
    if (!(F.stock[m.k] > 0)) { flag(P, 'potion-stock', `${m.k}: none left in the save`); return reject(P, m, 'no potions'); }
    F.stock[m.k]--; F.potCd = t + (F.mode === 'pvp' ? knobOr('pvpPotCd', 8) : P.zone === 'caldera' ? knobOr('raidPotCd', 6) : 1); // caldera: the game's "Ember haze" F.lastAct = t;
    if (c.hp) F.hp = Math.min(F.maxHp, F.hp + c.hp);
    if (c.mp) F.mp = Math.min(F.maxMp, F.mp + c.mp);
    push(P);
  }
  // damage from the simulated rivals / monsters (client-side PvE in the Warfront). Trusted: it can only hurt the sender.
  function pve(P, m) {
    const F = P.f; if (!F?.ready || F.dead) return;
    const d = typeof m.d === 'number' && Number.isFinite(m.d) ? Math.max(0, Math.min(F.maxHp, m.d)) : 0;
    if (!d) return;
    F.hp -= d; F.lastCombat = nowS();
    if (F.hp <= 0) kill(P, null, 'pve'); else push(P);
  }
  function respawn(P) {
    const F = P.f; if (!F?.ready || !F.dead) return;
    if (nowS() - F.deadAt < 1.5) return reject(P, {}, 'too soon');
    Object.assign(F, { dead: false, hp: Math.round(F.maxHp * 0.6), mp: Math.round(F.maxMp * 0.6), buffs: [], deb: {}, dots: [], stun: 0, root: 0, silence: 0, hitBy: null, lastAct: nowS() });
    P.hp = 60; P.anim = 0; P.seq++;
    push(P, true);
  }

  // ---------------------------------------------------------------- tick (server 10 Hz)
  let acc = 0;
  function tick(dtS) {
    const t = nowS();
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= t) { const T = timers.splice(i, 1)[0]; try { T.fn(); } catch (e) { log('pvp_err', { e: String(e.message || e).slice(0, 80) }); } }
    mobs.tick(dtS);
    acc += dtS; if (acc < 0.25) return; const dt = acc; acc = 0;
    for (const P of players.values()) {
      const F = P.f; if (!F?.ready || F.dead || !P.online) continue;
      const inCombat = t - F.lastCombat < 5;
      F.hp = Math.min(F.maxHp, F.hp + (F.st.hpRegen * (inCombat ? (F.mode === 'pvp' ? knobOr('pvpRegenMult', 0.25) : 1) : 3) + F.maxHp * bsum(F, 'regen')) * dt);
      F.mp = Math.min(F.maxMp, F.mp + F.st.mpRegen * (inCombat ? 1 : 2.5) * dt);
      F.buffs = F.buffs.filter((b) => b.until > t);
      for (const d of F.dots) if (t >= d.next && d.until > t) { d.next += 1; if (d.raw) trueHit(P, d.dps, null, d.by || 'burn'); else { const A = players.get(d.a); if (A?.f?.ready) hit(A, P, null, 0, { dot: d.dps }); } if (F.dead) break; } // raw: monster burns (Vyrnax Fire Breath)
      F.dots = F.dots.filter((d) => d.until > t);
      if (!F.dead) { const hp = Math.round(F.hp / F.maxHp * 100); if (hp !== P.hp) { P.hp = hp; P.seq++; } push(P); }
    }
  }
  // movement limits for the server's speed check: rooted/stunned players do not move, slowed ones move slower
  function moveLimit(P) {
    const F = P.f; if (!F?.ready) return null; const t = nowS();
    if (F.dead) return { frozen: false, mult: 1 };
    if (F.stun > t || F.root > t) return { frozen: true, mult: 0 };
    return { frozen: false, mult: 1 - deb(F, 'slow') };
  }
  return { get timersN() { return timers.length; }, mobs, enter, leave, cast, potion, pve, respawn, reload, tick, moveLimit, flags, honorLog, flag, setKnobs(k) { knobs = k || {}; try { D.applyGearKnobs?.(knobs); } catch {} }, get knobs() { return knobs; } };
}
