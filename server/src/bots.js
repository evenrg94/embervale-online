// Raid bot fill-ins on the server (Phase 3c): when a party brings fewer than 4 heroes to the Vyrnax instance, server bots
// fill the empty slots (knobs mpRaidBots = 1, mpRaidSize = 4), like the game's hired companions do solo. A bot is a
// player-like unit (shown to everyone as a hero, attacked by the boss) with a real kit built by the game's own item code
// at the party's level; it fights through the same validated cast path as players, dodges the telegraphs, stacks in
// the Heart of Embers, and the Lightbinder heals the lowest ally.
import * as D from '../../js/data.js';
import { genItem, computeStats } from '../../js/items.js';

const ROLES = [['guardian', 'fighter', 'Bastion'], ['lightbinder', 'cleric', 'Lumen'], ['ranger', 'archer', 'Kestrel'], ['spellblade', 'mage', 'Vesper']];
const WT = { fighter: 'greataxe', cleric: 'mace', archer: 'bow', mage: 'staff' };

export function createBots(ctx) {
  const { players, rooms, send, nowS, rnd, knobOr, dist } = ctx;
  // S.ctl (mobs.js): the raid controller's arena, telegraphs (hz), targets (foes / pick), safe spot, busy (fight running)
  const home = (S) => { const a = S.ctl.arena; return a.botSpawn || { x: a.center.x, z: a.center.z + a.radius - 4 }; };
  function kitSave(cls, lv) {
    const tree = D.SKILL_TREES[cls].filter((k) => k.kind !== 'passive' && k.reqLvl <= lv && !k.path && !k.wreq).slice(-8);
    const eq = { weapon: genItem({ slot: 'weapon', rarity: 'blue', lvl: lv, cls, wtype: WT[cls] }) };
    for (const sl of ['helmet', 'top', 'pants', 'boots']) eq[sl] = genItem({ slot: sl, rarity: 'blue', lvl: lv, cls });
    for (const it of Object.values(eq)) it.plus = 6;
    return { id: 'bot_' + cls, name: 'bot', cls, level: lv, alloc: { str: lv * 2, end: lv * 2, dex: lv, spr: cls === 'cleric' ? lv : 0, int: cls === 'mage' ? lv * 2 : 0 }, equip: eq, skills: Object.fromEntries(tree.map((k) => [k.id, 3])), hotbar: tree.map((k) => k.id), bag: [], pouch: {} };
  }
  function make(S, role, cls, name, lv) {
    const st = ctx.statsOf({ data: kitSave(cls, lv), level: lv });
    const B = { id: ctx.allocId(), isBot: true, botRole: role, uid: 'bot:' + S.room + ':' + role, uidh: 'bot', online: true, ws: null, room: S.room, zone: S.zone, kind: 'raid', party: 0, known: new Map(), knownM: new Map(), invites: new Map(), pv: 1, seq: 1,
      hero: { id: 'bot_' + role, name, cls, lv, promo: 1, look: { style: cls, wtype: WT[cls], gear: { weapon: { tier: 4, plus: 6, wtype: WT[cls], rarity: 'blue' } } }, mount: null },
      x: home(S).x + (rnd() - 0.5) * 6, y: 0, z: home(S).z, yaw: Math.PI, vx: 0, vz: 0, anim: 0, hp: 100, ac: 0, bytesIn: 0, bytesOut: 0, buckets: null, since: Date.now() };
    B.f = { ready: true, mode: 'pve', cls, lvl: lv, st: st.st, skills: st.skills, stock: {}, maxHp: st.st.maxHp, maxMp: st.st.maxMp, hp: st.st.maxHp, mp: st.st.maxMp, cds: {}, gcd: 0, nextAtk: 0, buffs: [], deb: {}, dots: [], stun: 0, root: 0, silence: 0, dead: false, deadAt: 0, lastCombat: 0, potCd: 0, lastAct: nowS(), match: { b: 1, honor: 0, kills: 0, deaths: 0, t0: nowS() }, sent: '', bossTimers: {}, raidKilledAt: 0 };
    players.set(B.id, B); rooms.get(S.room)?.add(B);
    return B;
  }
  function remove(S, B) { players.delete(B.id); rooms.get(S.room)?.delete(B); for (const V of rooms.get(S.room) || []) if (V.known?.delete(B.id)) send(V, { t: 'pl', id: B.id }); }
  // keep the instance at mpRaidSize units: bots for the empty slots (roles the party lacks first); none without heroes
  function fill(S, ps) {
    S.bots ||= [];
    const humans = ps.filter((P) => !P.isBot);
    const busy = S.ctl.busy(S); // during a fight the bots stay (also through a hero's reconnect grace); none when idle and empty
    const want = busy ? S.bots.length : !humans.length || knobOr('mpRaidBots', 1) === 0 ? 0 : Math.max(0, knobOr('mpRaidSize', 4) - humans.length);
    while (S.bots.length > want) remove(S, S.bots.pop());
    if (S.bots.length >= want) return;
    const lv = Math.round(humans.reduce((n, P) => n + P.f.lvl, 0) / humans.length);
    const have = new Set([...humans.map((P) => P.f.cls), ...S.bots.map((B) => B.f.cls)]);
    for (const [role, cls, name] of [...ROLES.filter((r) => !have.has(r[1])), ...ROLES]) { if (S.bots.length >= want) break; if (S.bots.some((B) => B.botRole === role)) continue; S.bots.push(make(S, role, cls, name, lv)); }
  }
  const step = (S, B, tx, tz, spd, dt) => { const dx = tx - B.x, dz = tz - B.z, L = Math.hypot(dx, dz); if (L < 0.2) return false; const k = Math.min(L, spd * dt) / L, nx = B.x + dx * k, nz = B.z + dz * k; if (S.ctl.walkable && !S.ctl.walkable(S, nx, nz)) return false; B.x = nx; B.z = nz; B.yaw = Math.atan2(dx, dz); B.seq++; return true; };
  function tick(S, dt) {
    const t = nowS(), ctl = S.ctl; if (!ctl) return;
    if (![...(rooms.get(S.room) || [])].some((P) => !P.isBot && P.online)) return; // no hero here (reconnect grace): the bots wait
    for (const B of S.bots || []) {
      const F = B.f;
      if (F.dead) { if (t - F.deadAt > 10) { Object.assign(F, { dead: false, hp: Math.round(F.maxHp * 0.6), mp: Math.round(F.maxMp * 0.6), buffs: [], deb: {}, dots: [], stun: 0, root: 0 }); const h = S.ctl.arena.botRespawn || home(S); B.x = h.x; B.z = h.z; B.hp = 60; B.anim = 0; B.seq++; } continue; }
      if (F.stun > t) continue;
      let moved = false;
      // 1) telegraphs: soak circles pull bots in, everything else pushes them out
      const hz = ctl.hz(S).filter((h) => h.until > t);
      const soak = hz.find((h) => h.soak), safe = ctl.safe?.(S, B);
      const bad = hz.find((h) => !h.soak && !h.safe && h.inside(B.x, B.z));
      if (safe && dist(safe, B) > safe.r * 0.5) moved = step(S, B, safe.x, safe.z, 7, dt); // golden circle (Spear Volley)
      else if (safe) moved = false;
      else if (soak && !soak.inside(B.x, B.z)) moved = step(S, B, soak.shape.x, soak.shape.z, 7, dt);
      else if (ctl.lavaAt?.(S, B.x, B.z)) { for (let k = 0; k < 8 && !moved; k++) { const a = k * Math.PI / 4, tx = B.x + Math.sin(a) * 4, tz = B.z + Math.cos(a) * 4; if (!ctl.lavaAt(S, tx, tz)) moved = step(S, B, tx, tz, 7, dt); } } // out of the lava river
      else if (bad) { const dx = B.x - bad.shape.x, dz = B.z - bad.shape.z, L = Math.hypot(dx, dz) || 1; moved = step(S, B, B.x + dx / L * 6, B.z + dz / L * 6, 7, dt) || step(S, B, B.x - dz / L * 6, B.z + dx / L * 6, 7, dt) || step(S, B, B.x + dz / L * 6, B.z - dx / L * 6, 7, dt); }
      // 2) the Lightbinder keeps the party up
      if (B.botRole === 'lightbinder' && t >= (B.healT || 0)) {
        const ally = [...(rooms.get(S.room) || [])].filter((u) => u.f?.ready && !u.f.dead && dist(u, B) < 25).sort((a, b) => a.f.hp / a.f.maxHp - b.f.hp / b.f.maxHp)[0];
        if (ally && ally.f.hp < ally.f.maxHp * 0.75) { B.healT = t + 3; const h = Math.round(ally.f.maxHp * 0.18); ally.f.hp = Math.min(ally.f.maxHp, ally.f.hp + h); ally.hp = Math.round(ally.f.hp / ally.f.maxHp * 100); ally.seq++; ctx.push(ally); B.ac = (B.ac + 1) & 255; B.anim = 4; B.seq++; continue; }
      }
      // 3) fight: the wyrm when it can be hurt, else adds / pylons
      const wp = ctl.route?.(S, B); // e.g. back from the Colosseum antechamber: down the corridor first
      if (wp && !moved) { step(S, B, wp.x, wp.z, 7, dt); B.anim = 2; continue; }
      const foes = ctl.foes(S);
      const T = foes.length ? ctl.pick(S, B, foes) : null;
      if (!T) continue;
      const want = B.f.st.range > 5 ? 9 : 2.2, d = dist(B, T);
      if (!moved && !safe && (d > want + 0.5)) moved = step(S, B, T.x, T.z, 7, dt);
      B.anim = moved ? 2 : B.anim === 2 ? 0 : B.anim;
      if (d > want + 2) continue;
      B.yaw = Math.atan2(T.x - B.x, T.z - B.z);
      const sk = [...F.skills.values()].find((k) => (F.cds[k.id] || 0) <= t && F.mp >= (k.mp || 0) && k.mult > 0 && (k.kind === 'aoeSelf' ? d < (k.radius || 3) : !k.range || d <= k.range));
      if (sk && F.gcd <= t) { ctx.cast(B, { t: 'cast', sk: sk.id, tg: ['single', 'aoeTarget', 'chain'].includes(sk.kind) ? T.id : 0, r: B.yaw }); B.ac = (B.ac + 1) & 255; B.anim = 4; B.seq++; }
      else if (t >= F.nextAtk) { ctx.cast(B, { t: 'cast', sk: null, tg: T.id, r: B.yaw }); B.ac = (B.ac + 1) & 255; B.anim = 3; B.seq++; }
    }
  }
  return { fill, tick };
}
