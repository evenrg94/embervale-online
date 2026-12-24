// Embervale Online live multiplayer server: presence (see other players), chat, parties, admin API.
// One process, all state in memory and ephemeral (positions, chat history, parties). It never reads or writes saves:
// the Supabase cloud save + localStorage stay the only store for heroes (docs/multiplayer.md "Carry-over guarantee").
// Protocol: compact JSON over WebSocket (docs/multiplayer.md).
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { makeVerifier, hashId } from './auth.js';
import { ANIM, ZONE_KINDS, isZone, num, int, cleanName, cleanText, cleanHero, makeBuckets, Bucket } from './validate.js';
import { filterChat } from './filter.js';
import { createPvp } from './pvp.js';
import { makeSupa } from './supa.js';
import { createGates, gated } from './gates.js';

export const PROTO = 1;
export const VERSION = '0.1.0';
const ANIM_MAX = Math.max(...Object.values(ANIM));

export const DEFAULTS = {
  port: 8787,
  tickHz: 10,               // snapshot rate
  nearR: 60,                // m: full rate
  farR: 150,                // m: 2 Hz between nearR and farR, not sent beyond
  farEvery: 5,              // ticks between far updates
  maxSpeed: 26,             // m/s sustained (base 7.2 x mount 2.0 x move buffs, plus slack)
  moveBurst: 30,            // m of instant movement allowed (dash/charge/knockback), refills at maxSpeed
  tpBurst: 6, tpRate: 0.5,  // teleports (portal/respawn/scroll/zone load): 6 burst, 1 per 2 s after that
  graceMs: 60e3,            // a dropped player keeps id + party this long (reconnect = resume)
  helloMs: 10e3,            // first message must be hello
  connRate: 2, connBurst: 30, // new connections per IP (per s, burst): reconnect storms / scripted floods; Fly gives the IP in Fly-Client-IP
  pingMs: 10e3,             // ws ping; dead after 2 missed
  partyMax: 4,
  inviteMs: 60e3,
  killRelayR: 50,           // shared XP/quest credit radius
  killSrcR: 25,             // killer must be within this of the reported mob position
  histN: 30,                // chat history per channel
  chatMax: 200,
  maxPayload: 8192,
  maxBuffered: 512 * 1024,  // slow client: skip snapshots above this, kick above 4x
  strikesKick: 60,          // dropped/invalid messages within strikeWindow -> kick
  strikeWindow: 10e3,
};

export function createMpServer(opts = {}) {
  const C = { ...DEFAULTS, ...opts };
  const log = C.log || ((ev, o = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), ev, ...o })));
  const verifier = C.verifier || makeVerifier({ supabaseUrl: C.supabaseUrl, jwtSecret: C.jwtSecret, publishableKey: C.publishableKey, devAuth: C.devAuth, jwksUrl: C.jwksUrl });
  const adminToken = C.adminToken ? Buffer.from(C.adminToken) : null;

  const players = new Map();   // net id -> P
  const byUid = new Map();     // user id -> P (online or in grace)
  const rooms = new Map();     // room key -> Set<P>
  const parties = new Map();   // party id -> {id, leader: uid, members: [uid], sig}
  const mutes = new Map();     // uid -> until ms
  const hist = new Map();      // channel key -> [msg]
  let nextId = 1, nextParty = 1, tickN = 0, stopping = false;
  // Phase 2: live PvP in the Warfront (server-authoritative hits). Supabase is used read-only, as each player.
  const supa = C.supa || makeSupa({ url: C.supabaseUrl, key: C.publishableKey });
  // Phase 3a: server monsters in field zones when switched on (server option / env MP_MOBS=1, or game knob mpMobs = 1)
  const mobsOn = () => !!C.mobs || pvpKnob('mpMobs') === 1;
  const pvpKnob = (k) => pvp?.knobs?.[k];
  // server monsters: shared field zones + per-party dungeon instances + the Vyrnax raid + the Sunken Colosseum
  const mobZone = (P) => P.kind === 'field' || P.kind === 'dungeon' || (P.kind === 'raid' && (P.zone === 'caldera' || P.zone === 'colosseum'));
  const wantsFighter = (P) => P.kind === 'pvp' || (mobZone(P) && mobsOn() && !!P.room && P.room.split('#')[0] === P.zone);
  const gates = createGates({ supa, log, now: () => now() });
  const pvp = createPvp({ onFlag: (P, kind, detail) => anomaly(P, kind, detail), log, send: (P, m) => send(P, m), players, rooms, supa, now: () => Date.now(), allocId: () => nextId++, roomKind: (P) => P.kind, wantsFighter, knobs: C.knobs, rnd: C.rnd });
  const loadKnobs = () => supa.on && supa.knobs().then((k) => pvp.setKnobs({ ...k, ...(C.knobs || {}) })).catch(() => {});
  loadKnobs();
  const stats = { started: Date.now(), conns: 0, kicked: 0, msgsIn: 0, bytesIn: 0, msgsOut: 0, bytesOut: 0, dropped: 0, dropWhy: {}, peak: {}, resumes: 0, restarts: 0 };

  // ---------------- helpers ----------------
  const now = () => Date.now();
  function send(P, m) {
    const ws = P.ws; if (!ws || ws.readyState !== 1) return false;
    const s = JSON.stringify(m); ws.send(s); stats.msgsOut++; stats.bytesOut += s.length; P.bytesOut += s.length; return true;
  }
  const online = () => [...players.values()].filter((P) => P.online && !P.isBot); // heroes only: raid bot fill-ins are not players (counts, admin list)
  const partyOf = (P) => (P.party ? parties.get(P.party) : null);
  const nameKey = (n) => String(n || '').toLowerCase();
  const findByName = (n) => { const k = nameKey(n); if (!k) return null; for (const P of players.values()) if (P.online && P.hero && nameKey(P.hero.name) === k) return P; return null; };
  function pushHist(key, m) { const a = hist.get(key) || []; a.push(m); if (a.length > C.histN) a.shift(); hist.set(key, a); }
  // per-player anomaly log (admin Multiplayer tab): anti-cheat flags + rate-limit drops, last 60 per session
  function anomaly(P, kind, detail) {
    const A = (P.anom ||= { list: [], n: {} }), key = kind + ':' + String(detail).split(' ')[0];
    A.n[key] = (A.n[key] || 0) + 1;
    const last = A.list[A.list.length - 1];
    if (last && last.key === key && now() - last.at < 5000) { last.count++; last.at = now(); return; } // bursts fold into one row
    A.list.push({ key, t: new Date(now()).toISOString(), at: now(), kind, detail: String(detail).slice(0, 120), count: 1 }); if (A.list.length > 60) A.list.shift();
  }
  function strike(P, why) {
    stats.dropped++; stats.dropWhy[why] = (stats.dropWhy[why] || 0) + 1; anomaly(P, 'rate', why);
    const t = now(); if (t - P.strikeT > C.strikeWindow) { P.strikeT = t; P.strikes = 0; }
    if (++P.strikes >= C.strikesKick) kick(P, 'abuse', why);
  }
  function kick(P, reason, detail) {
    if (!P.ws) return;
    stats.kicked++;
    log('kick', { id: P.id, u: P.uidh, reason, detail }); anomaly(P, 'kick', `${reason} ${detail || ''}`);
    send(P, { t: 'kick', r: reason });
    if (reason !== 'session' && P.f) pvp.leave(P, 'kick');
    const ws = P.ws; P.ws = null;
    try { ws.close(reason === 'session' ? 4001 : reason === 'admin' ? 4002 : 4003, reason); } catch {}
    if (reason === 'session') return; // the new connection takes the record over
    drop(P, true);                     // kicked players do not keep a grace slot
  }

  // ---------------- rooms / interest ----------------
  function roomKeyOf(P) {
    if (!P.zone) return null;
    if (P.kind === 'dungeon' || P.kind === 'raid') return `${P.zone}#${P.party ? 'p' + P.party : 'u' + P.id}`; // per-party instance
    return P.zone;
  }
  function leaveRoom(P) {
    if (!P.room) return;
    const R = rooms.get(P.room);
    if (R) { R.delete(P); if (!R.size) rooms.delete(P.room); for (const V of R) forget(V, P); }
    P.room = null; P.known.clear();
  }
  function setRoom(P, force) {
    const k = P.online ? roomKeyOf(P) : null;
    if (k === P.room && !force) return;
    const old = P.room;
    if (P.f && (k !== old || !wantsFighter(P))) pvp.leave(P, 'zone'); // left the Warfront / server-monster zone
    P.knownM = new Map(); // monsters are re-sent after any (re)load of the zone
    leaveRoom(P);
    P.room = k;
    if (k) { if (!rooms.has(k)) rooms.set(k, new Set()); rooms.get(k).add(P); send(P, { t: 'hist', ch: 'z', l: hist.get('z:' + k) || [] }); }
    if (k && mobZone(P) && mobsOn()) pvp.mobs.simFor(k, P.zone); // wake the zone's monsters / the party's dungeon instance
    if (k && wantsFighter(P) && !P.f) pvp.enter(P);
    for (const r of new Set([old, k])) if (r && isPvpRoom(r)) wfCount(r);
  }
  const isPvpRoom = (r) => [...(rooms.get(r) || [])].some((Q) => Q.kind === 'pvp');
  function wfCount(r) { const R = rooms.get(r); if (!R) return; const n = R.size; for (const Q of R) send(Q, { t: 'wf', n }); }
  function forget(V, P) { if (V.known.delete(P.id)) send(V, { t: 'pl', id: P.id }); }
  const profile = (P) => ({ id: P.id, n: P.hero.name, c: P.hero.cls, l: P.hero.lv, pr: P.hero.promo, lk: P.hero.look, mt: P.hero.mount, g: P.hero.guild, pa: P.party || 0 });
  const q = (v, k) => Math.round(v * k);
  const entry = (P) => [P.id, q(P.x, 10), q(P.y, 10), q(P.z, 10), q(P.yaw, 100), P.anim, P.hp, P.ac, q(P.vx, 10), q(P.vz, 10)];

  function tick() {
    tickN++;
    const ts = now();
    for (const R of rooms.values()) {
      for (const V of R) {
        if (!V.ws || V.ws.readyState !== 1) continue;
        if (V.ws.bufferedAmount > C.maxBuffered) { if (V.ws.bufferedAmount > C.maxBuffered * 4) kick(V, 'slow'); continue; }
        const e = [];
        for (const P of R) {
          if (P === V || !P.hero) continue;
          const d = Math.hypot(P.x - V.x, P.z - V.z);
          let k = V.known.get(P.id);
          if (d > C.farR + (k ? 10 : 0)) { if (k) forget(V, P); continue; } // 10 m hysteresis
          if (!k || k.pv !== P.pv) { send(V, { t: 'pj', p: profile(P) }); if (!k) { k = { pv: P.pv, seq: -1, at: -99 }; V.known.set(P.id, k); } else k.pv = P.pv; }
          if (k.seq === P.seq) continue;
          if (d > C.nearR && tickN - k.at < C.farEvery) continue;
          k.seq = P.seq; k.at = tickN; e.push(entry(P));
        }
        if (e.length) send(V, { t: 's', ts, e });
        const S = pvp.mobs.sims.get(V.room);
        if (S && V.f?.ready) {
          V.knownM ||= new Map(); const me = [];
          for (const M of S.mobs) {
            const d = Math.hypot(M.x - V.x, M.z - V.z); let k = V.knownM.get(M.id);
            if (M.hidden || d > C.farR + (k ? 10 : 0)) { if (k) { V.knownM.delete(M.id); send(V, { t: 'ml', id: M.id }); } continue; } // hidden: the sleeping wyrm
            if (!k || k.pv !== M.pv) { send(V, { t: 'mj', m: pvp.mobs.profile(M) }); if (!k) { k = { pv: M.pv, seq: -1, at: -99 }; V.knownM.set(M.id, k); } else k.pv = M.pv; }
            if (k.seq === M.seq) continue;
            if (d > C.nearR && tickN - k.at < C.farEvery) continue;
            k.seq = M.seq; k.at = tickN; me.push(pvp.mobs.entry(M));
          }
          if (me.length) send(V, { t: 'ms', ts, e: me });
        }
      }
    }
    pvp.tick(1 / C.tickHz);
    if (tickN % C.tickHz === 0) partyTick();
    if (tickN % (C.tickHz * 180) === 0) loadKnobs();
    if (tickN % (C.tickHz * 10) === 0) { const n = online().length; for (const P of players.values()) if (P.online) send(P, { t: 'on', n }); }
  }

  // ---------------- parties ----------------
  function partyView(Pa) {
    return { id: Pa.id, ld: byUid.get(Pa.leader)?.id || 0, m: Pa.members.map((u) => { const P = byUid.get(u); return P ? { id: P.id, n: P.hero.name, c: P.hero.cls, l: P.hero.lv, pr: P.hero.promo, hp: P.hp, z: P.zone, on: P.online ? 1 : 0, ld: u === Pa.leader ? 1 : 0 } : null; }).filter(Boolean) };
  }
  function partySend(Pa, force) {
    const v = partyView(Pa), sig = JSON.stringify(v);
    if (!force && sig === Pa.sig) return; Pa.sig = sig;
    for (const u of Pa.members) { const P = byUid.get(u); if (P) send(P, { t: 'party', p: v }); }
  }
  function partyTick() { for (const Pa of parties.values()) partySend(Pa); }
  function setParty(P, pid) {
    P.party = pid || 0; P.pv++;
    if (P.kind === 'dungeon' || P.kind === 'raid') setRoom(P);
  }
  function leaveParty(P, why = 'left') {
    const Pa = partyOf(P); if (!Pa) return;
    Pa.members = Pa.members.filter((u) => u !== P.uid);
    setParty(P, 0); send(P, { t: 'party', p: null, why });
    partyMsg(Pa, `${P.hero.name} ${why === 'kicked' ? 'was removed from' : 'left'} the party.`);
    if (Pa.members.length <= 1) { // disband
      for (const u of Pa.members) { const M = byUid.get(u); if (M) { setParty(M, 0); send(M, { t: 'party', p: null, why: 'disband' }); } }
      parties.delete(Pa.id); hist.delete('p:' + Pa.id); return;
    }
    if (Pa.leader === P.uid) { const L = Pa.members.map((u) => byUid.get(u)).find((M) => M?.online) || byUid.get(Pa.members[0]); Pa.leader = L.uid; partyMsg(Pa, `${L.hero.name} now leads the party.`); }
    partySend(Pa, true);
  }
  function partyMsg(Pa, msg) { const m = { t: 'c', ch: 's', m: msg, ts: now() }; for (const u of Pa.members) { const P = byUid.get(u); if (P) send(P, m); } }

  // ---------------- chat ----------------
  function chat(P, m) {
    const ch = m.ch;
    if (!['z', 'w', 'p', 'wh'].includes(ch)) return strike(P, 'chat ch');
    if (!P.buckets.chat.take()) { send(P, { t: 'err', c: 'rate', m: 'You are sending messages too fast.' }); return strike(P, 'chat rate'); }
    if (ch === 'w' && !P.buckets.world.take()) return send(P, { t: 'err', c: 'rate', m: 'World chat: one message every few seconds.' });
    const mu = mutes.get(P.uid);
    if (mu && mu > now()) return send(P, { t: 'err', c: 'muted', m: `You are muted for ${Math.ceil((mu - now()) / 60e3)} more min.` });
    let text = cleanText(m.m, C.chatMax); if (!text) return;
    const f = filterChat(text, { name: P.hero.name, ch }); if (f.drop) return send(P, { t: 'err', c: 'filter', m: f.why || 'Message not sent.' });
    text = f.text;
    // spam: the same text 3 times in a row within 30 s
    if (P.lastChat === text && now() - P.lastChatT < 30e3) { if (++P.repeat >= 2) return send(P, { t: 'err', c: 'spam', m: 'Please don\'t repeat the same message.' }); }
    else P.repeat = 0;
    P.lastChat = text; P.lastChatT = now();
    const msg = { ch, f: P.hero.name, fi: P.id, m: text, ts: now() };
    if (ch === 'wh') {
      const T = findByName(cleanName(m.to)); if (!T) return send(P, { t: 'err', c: 'nouser', m: `${cleanName(m.to) || 'That player'} is not online.` });
      if (T === P) return;
      send(T, { t: 'c', ...msg }); send(P, { t: 'c', ...msg, to: T.hero.name }); return;
    }
    if (ch === 'p') { const Pa = partyOf(P); if (!Pa) return send(P, { t: 'err', c: 'noparty', m: 'You are not in a party.' }); pushHist('p:' + Pa.id, msg); for (const u of Pa.members) { const M = byUid.get(u); if (M) send(M, { t: 'c', ...msg }); } return; }
    if (ch === 'z') { if (!P.room) return; pushHist('z:' + P.room, msg); for (const V of rooms.get(P.room) || []) send(V, { t: 'c', ...msg }); return; }
    pushHist('w', msg); for (const V of players.values()) if (V.online) send(V, { t: 'c', ...msg });
  }
  function system(msg, to) { const m = { ch: 's', m: String(msg).slice(0, 300), ts: now() }; if (!to) pushHist('w', m); for (const V of to || players.values()) if (V.online) send(V, { t: 'c', ...m }); }

  // the Sunken Colosseum: the steward's "Enter the Gauntlet" (the start ring is stepped on server-side)
  function onColo(P, m) {
    const S = P.room ? pvp.mobs.sims.get(P.room) : null;
    if (!S?.colo || !P.f?.ready) return send(P, { t: 'colo', ev: 'nope', why: 'The gauntlet needs the live server (step into the arena first)' });
    if (m.a === 'start') { const r = pvp.mobs.co.start(S, P, 'steward'); if (!r.ok) send(P, { t: 'colo', ev: 'nope', why: r.reason }); }
  }
  // ---------------- messages ----------------
  function onState(P, m) {
    if (!P.buckets.st.take()) return strike(P, 'st rate');
    const x = num(m.p?.[0], -2000, 2000), y = num(m.p?.[1], -200, 400), z = num(m.p?.[2], -2000, 2000);
    if (x == null || y == null || z == null) return strike(P, 'st pos');
    if (P.kb && now() - P.kbAt < 500 && Math.hypot(x - P.kb.x, z - P.kb.z) > 2) return; // knocked back: stale position
    const t = now(), dt = Math.min(2, (t - P.moveT) / 1000); P.moveT = t;
    const lim = P.f ? pvp.moveLimit(P) : null; // Warfront: rooted/stunned players stay put, slowed ones are slower
    P.moveBudget = Math.min(C.moveBurst, P.moveBudget + dt * C.maxSpeed * (lim ? lim.mult : 1));
    const d = Math.hypot(x - P.x, z - P.z);
    let nx = x, nz = z;
    if (m.tp && d > 2 && !lim?.frozen && P.tpBucket.take()) P.moveBudget = C.moveBurst; // portal / respawn / scroll / zone load
    else if (lim?.frozen && d > 0.6) { nx = P.x; nz = P.z; P.speedFlags++; if (P.speedFlags % 20 === 1) pvp.flag(P, 'cc-move', `moved ${d.toFixed(1)} m while rooted/stunned`); }
    else if (d > P.moveBudget) { // too fast: move toward the claim at the allowed speed (others never see a teleport)
      const k = P.moveBudget / d; nx = P.x + (x - P.x) * k; nz = P.z + (z - P.z) * k; P.moveBudget = 0; P.speedFlags++;
      if (P.speedFlags % 50 === 1) log('speed', { id: P.id, u: P.uidh, d: Math.round(d) });
      if (P.speedFlags % 10 === 1) pvp.flag(P, m.tp ? 'teleport' : 'speed', `${d.toFixed(1)} m in ${(dt * 1000) | 0} ms`);
    } else P.moveBudget -= d;
    if (P.f?.ready && d > 0.05) P.f.lastAct = t / 1000;
    P.x = nx; P.y = y; P.z = nz;
    const yaw = num(m.r, -10, 10); if (yaw != null) P.yaw = yaw;
    P.vx = num(m.v?.[0], -40, 40) ?? 0; P.vz = num(m.v?.[1], -40, 40) ?? 0;
    const a = int(m.a, 0, ANIM_MAX); if (a != null) P.anim = a;
    const hp = int(m.h, 0, 100); if (hp != null && !P.f?.ready) P.hp = hp; // live Warfront: the server's own HP wins
    const ac = int(m.c, 0, 255); if (ac != null) P.ac = ac;
    P.seq++;
  }
  function onZone(P, m) {
    if (!P.buckets.zone.take()) return strike(P, 'zone rate');
    if (!isZone(m.z)) return strike(P, 'zone key');
    const seq = P.zoneSeq = (P.zoneSeq || 0) + 1;
    if (gated(m.z) && m.z !== P.zone) { // level / story-quest gate from the cloud save (M6); the old room is kept meanwhile
      gates.check(P, m.z).then((g) => { if (P.zoneSeq !== seq || !P.online) return; if (g.ok) enterZone(P, m); else refuse(P, m.z, g); });
      return;
    }
    enterZone(P, m);
  }
  function refuse(P, zone, g) { const b = gates.backOf(zone); send(P, { t: 'zrej', z: zone, why: g.reason, back: b.z, at: b.at }); pvp.flag(P, 'gate', `${zone}: ${g.reason}`.slice(0, 110)); }
  function enterZone(P, m) {
    P.zone = m.z; P.kind = ZONE_KINDS.has(m.k) ? m.k : 'field';
    const x = num(m.p?.[0], -2000, 2000), y = num(m.p?.[1], -200, 400), z = num(m.p?.[2], -2000, 2000);
    if (x != null && z != null) { P.x = x; P.y = y ?? 0; P.z = z; }
    P.moveBudget = C.moveBurst; P.seq++;
    send(P, { t: 'zr', z: P.zone, mobs: mobZone(P) && mobsOn() ? 1 : 0 }); // everything after this belongs to the new room
    setRoom(P, true); // re-entering the same zone (respawn / dungeon reset) refreshes everyone's view too
  }
  function onLook(P, m) {
    if (!P.buckets.look.take()) return strike(P, 'look rate');
    const h = cleanHero({ ...P.hero, ...(m.h && typeof m.h === 'object' ? m.h : {}), name: P.hero.name, cls: P.hero.cls }); // name/class fixed for the session
    if (!h) return strike(P, 'look');
    h.id = P.hero.id; P.hero = h; P.pv++;
  }
  function onParty(P, m) {
    if (!P.buckets.party.take()) return strike(P, 'party rate');
    const Pa = partyOf(P);
    if (m.t === 'pinv') {
      const T = findByName(cleanName(m.n)); if (!T || T === P) return send(P, { t: 'err', c: 'nouser', m: `${cleanName(m.n) || 'That player'} is not online.` });
      if (T.party && T.party === P.party) return send(P, { t: 'err', c: 'party', m: `${T.hero.name} is already in your party.` });
      if (T.party) return send(P, { t: 'err', c: 'party', m: `${T.hero.name} is already in a party.` });
      if (Pa && Pa.leader !== P.uid) return send(P, { t: 'err', c: 'party', m: 'Only the party leader can invite.' });
      if (Pa && Pa.members.length >= C.partyMax) return send(P, { t: 'err', c: 'party', m: `A party holds ${C.partyMax} heroes.` });
      if (T.invites.size > 5 && !T.invites.has(P.uid)) return send(P, { t: 'err', c: 'party', m: `${T.hero.name} has too many pending invites.` });
      T.invites.set(P.uid, now() + C.inviteMs);
      send(T, { t: 'pinv', fi: P.id, f: P.hero.name, c: P.hero.cls, l: P.hero.lv });
      send(P, { t: 'c', ch: 's', m: `You invited ${T.hero.name} to your party.`, ts: now() });
      return;
    }
    if (m.t === 'pacc' || m.t === 'pdec') {
      const I = players.get(int(m.fi, 1, 1e9)); const ex = I && P.invites.get(I.uid);
      if (I) P.invites.delete(I.uid);
      if (!I || !ex || ex < now() || !I.online) return send(P, { t: 'err', c: 'party', m: 'That invite has expired.' });
      if (m.t === 'pdec') { send(I, { t: 'c', ch: 's', m: `${P.hero.name} declined your invite.`, ts: now() }); return; }
      let IP = partyOf(I);
      if (IP && IP.leader !== I.uid) return send(P, { t: 'err', c: 'party', m: 'That invite is no longer valid.' });
      if (IP && IP.members.length >= C.partyMax) return send(P, { t: 'err', c: 'party', m: 'The party is full.' });
      if (Pa) { if (Pa === IP) return; leaveParty(P); }
      IP = partyOf(I);
      if (!IP) { IP = { id: nextParty++, leader: I.uid, members: [I.uid], sig: '' }; parties.set(IP.id, IP); setParty(I, IP.id); }
      IP.members.push(P.uid); setParty(P, IP.id);
      partyMsg(IP, `${P.hero.name} joined the party.`);
      partySend(IP, true);
      send(P, { t: 'hist', ch: 'p', l: hist.get('p:' + IP.id) || [] });
      return;
    }
    if (!Pa) return send(P, { t: 'err', c: 'noparty', m: 'You are not in a party.' });
    if (m.t === 'pleave') return leaveParty(P);
    const T = players.get(int(m.id, 1, 1e9));
    if (!T || T.party !== Pa.id) return send(P, { t: 'err', c: 'party', m: 'Not in your party.' });
    if (Pa.leader !== P.uid) return send(P, { t: 'err', c: 'party', m: 'Only the party leader can do that.' });
    if (m.t === 'pkick') { if (T !== P) leaveParty(T, 'kicked'); return; }
    if (m.t === 'plead') { Pa.leader = T.uid; partyMsg(Pa, `${T.hero.name} now leads the party.`); partySend(Pa, true); }
  }
  // shared XP / quest-kill credit: relay a kill to party members near the killer (clients grant the credit; see docs trust gap)
  function onKill(P, m) {
    if (!P.buckets.kill.take()) return strike(P, 'kill rate');
    const Pa = partyOf(P); if (!Pa) return;
    const k = typeof m.k === 'string' && /^[a-z0-9_]{1,32}$/.test(m.k) ? m.k : null, l = int(m.l, 1, 120);
    const x = num(m.x, -2000, 2000), z = num(m.z, -2000, 2000); if (!k || l == null || x == null || z == null) return strike(P, 'kill');
    if (Math.hypot(x - P.x, z - P.z) > C.killSrcR) return; // reported mob is not near the killer
    const b = ['n', 'e', 'b', 'c', 'd'].includes(m.b) ? m.b : 'n';
    for (const u of Pa.members) {
      const M = byUid.get(u); if (!M || M === P || !M.online || M.room !== P.room) continue;
      if (Math.hypot(M.x - P.x, M.z - P.z) > C.killRelayR) continue;
      send(M, { t: 'kill', fi: P.id, f: P.hero.name, k, l, b, x, z, zn: P.zone });
    }
  }

  function onMessage(P, raw) {
    stats.msgsIn++; stats.bytesIn += raw.length; P.bytesIn += raw.length;
    if (!P.buckets.all.take()) return strike(P, 'flood');
    let m; try { m = JSON.parse(raw); } catch { return strike(P, 'json'); }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return strike(P, 'shape');
    P.lastMsg = now();
    { const sec = Math.floor(now() / 1000), R = (P.rate ||= { sec, n: {} }); if (R.sec !== sec) { for (const [k, v] of Object.entries(R.n)) if (v > (stats.peak[k] || 0)) stats.peak[k] = v; R.sec = sec; R.n = {}; } const k = String(m.t).slice(0, 8); R.n[k] = (R.n[k] || 0) + 1; } // peak msgs/s per type (rate-limit tuning)
    switch (m.t) {
      case 'st': return onState(P, m);
      case 'zone': return onZone(P, m);
      case 'look': return onLook(P, m);
      case 'chat': return chat(P, m);
      case 'pinv': case 'pacc': case 'pdec': case 'pleave': case 'pkick': case 'plead': return onParty(P, m);
      case 'kill': return onKill(P, m);
      case 'colo': if (!P.buckets.rsp.take()) return; return onColo(P, m);
      case 'cast': if (!P.buckets.cast.take()) return strike(P, 'cast rate'); return P.f ? pvp.cast(P, m) : undefined;
      case 'pot': if (!P.buckets.pot.take()) return strike(P, 'pot rate'); return P.f ? pvp.potion(P, m) : undefined;
      case 'pve': if (!P.buckets.pve.take()) return strike(P, 'pve rate'); return P.f ? pvp.pve(P, m) : undefined;
      case 'rsp': if (!P.buckets.rsp.take()) return; return P.f ? pvp.respawn(P) : undefined;
      case 'rs': if (!P.buckets.rsp.take()) return; return P.f ? pvp.reload(P) : undefined; // gear/skills changed in the Warfront
      case 'tk': if (!P.buckets.tk.take()) return strike(P, 'tk rate'); return refreshToken(P, m.tk);
      case 'ping': if (!P.buckets.ping.take()) return strike(P, 'ping'); return send(P, { t: 'pong', c: num(m.c, 0, 1e15), s: now() });
      case 'bye': return drop(P, true); // quit to title / sign out: leave at once (no grace)
      default: return strike(P, 'type');
    }
  }

  // a fresh Supabase access token (they expire hourly): needed for read-only save loads + honor submission as the player
  async function refreshToken(P, tk) {
    try { const who = await verifier.verify(tk); if (who.uid !== P.uid) { pvp.flag(P, 'token', 'token of another account'); return; } P.tk = tk; P.exp = who.exp; } catch { /* keep the old one */ }
  }

  // ---------------- connections ----------------
  async function onHello(ws, m) {
    if (!m || m.t !== 'hello') throw new Error('hello expected');
    if (m.v !== PROTO) throw Object.assign(new Error('Please reload the game: it was updated.'), { code: 'version' });
    const hero = cleanHero(m.h); if (!hero) throw new Error('bad hero');
    if (!isZone(m.z)) throw new Error('bad zone');
    const who = await verifier.verify(m.tk);
    if (ws.readyState !== 1) return null;
    let P = byUid.get(who.uid), resumed = false;
    if (P && P.ws) kick(P, 'session'); // one connection per account: the new login wins (same rule as net.js claim)
    if (P) { resumed = true; stats.resumes++; clearTimeout(P.graceT); leaveRoom(P); }
    else {
      P = { id: nextId++, uid: who.uid, uidh: hashId(who.uid), party: 0, known: new Map(), invites: new Map(), pv: 0, seq: 0, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, anim: 0, hp: 100, ac: 0, zone: null, kind: 'field', room: null, bytesIn: 0, bytesOut: 0, since: now() };
      players.set(P.id, P); byUid.set(P.uid, P);
    }
    const buckets = makeBuckets();
    Object.assign(P, { ws, online: true, hero, anon: who.anon, exp: who.exp, tk: m.tk, sid: typeof m.sid === 'string' && /^[\w-]{8,64}$/.test(m.sid) ? m.sid : null, buckets, tpBucket: new Bucket(C.tpRate, C.tpBurst), moveBudget: C.moveBurst, moveT: now(), strikes: 0, strikeT: now(), speedFlags: 0, lastMsg: now(), repeat: 0, lastChat: '', lastChatT: 0, alive: true });
    P.pv++; P.seq++;
    const x = num(m.p?.[0], -2000, 2000), y = num(m.p?.[1], -200, 400), z = num(m.p?.[2], -2000, 2000);
    if (x != null && z != null) { P.x = x; P.y = y ?? 0; P.z = z; }
    P.zone = m.z; P.kind = ZONE_KINDS.has(m.k) ? m.k : 'field';
    send(P, { t: 'welcome', id: P.id, v: PROTO, hz: C.tickHz, s: now(), resumed, n: online().length, motd: C.motd || '', partyMax: C.partyMax, mobs: mobsOn() ? 1 : 0 });
    send(P, { t: 'hist', ch: 'w', l: hist.get('w') || [] });
    setRoom(P, true);
    if (gated(P.zone)) { const z = P.zone; gates.check(P, z).then((g) => { if (!g.ok && P.zone === z && P.online) { P.zone = null; setRoom(P, true); refuse(P, z, g); } }); } // joined (or resumed) inside a gated zone
    const Pa = partyOf(P);
    if (Pa) { send(P, { t: 'hist', ch: 'p', l: hist.get('p:' + Pa.id) || [] }); partySend(Pa, true); }
    log(resumed ? 'resume' : 'join', { id: P.id, u: P.uidh, via: who.via, zone: P.zone, n: online().length });
    return P;
  }
  // connection gone: keep the record for graceMs (resume), hide the avatar now
  function drop(P, final) {
    if (P.ws) { const ws = P.ws; P.ws = null; try { ws.close(1000); } catch {} }
    if (P.online) {
      if (P.f) pvp.leave(P, 'disconnect');
      const r = P.room;
      P.online = false; leaveRoom(P);
      if (r) wfCount(r);
      const Pa = partyOf(P); if (Pa) partySend(Pa, true);
      log('leave', { id: P.id, u: P.uidh, n: online().length, kbIn: Math.round(P.bytesIn / 1024), kbOut: Math.round(P.bytesOut / 1024) });
    }
    clearTimeout(P.graceT);
    const gone = () => { if (P.online) return; leaveParty(P); players.delete(P.id); if (byUid.get(P.uid) === P) byUid.delete(P.uid); for (const V of players.values()) V.invites.delete(P.uid); };
    if (final || stopping) gone(); else P.graceT = setTimeout(gone, C.graceMs); // shutting down: no grace timers left behind
  }

  // ---------------- HTTP: health + admin ----------------
  const cors = (res) => { res.setHeader('Access-Control-Allow-Origin', C.corsOrigin || '*'); res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS'); };
  const json = (res, code, o) => { cors(res); res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
  function isAdmin(req) {
    if (!adminToken) return false;
    const h = String(req.headers.authorization || ''); const tok = Buffer.from(h.startsWith('Bearer ') ? h.slice(7) : '');
    return tok.length === adminToken.length && timingSafeEqual(tok, adminToken);
  }
  const readBody = (req) => new Promise((ok, bad) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 4096) { bad(new Error('too big')); req.destroy(); } }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { bad(e); } }); });
  const findTarget = (o) => (o.id ? players.get(+o.id) : o.name ? findByName(cleanName(o.name)) : null);
  // admin: every room + server-monster instance (field zones, dungeon / raid instances, the Colosseum), with bots
  function instances() {
    const out = [], t = now();
    for (const [room, R] of rooms) {
      const S = pvp.mobs.sims.get(room), ps = [...R], hum = ps.filter((P) => !P.isBot);
      const o = { room, zone: room.split('#')[0], kind: S ? (S.colo ? 'colosseum' : S.raid ? 'raid' : S.Z.kind) : (hum[0]?.kind || 'room'), players: hum.map((P) => ({ id: P.id, name: P.hero?.name, lv: P.hero?.lv, online: !!P.online, hp: P.f?.ready ? Math.round(100 * P.f.hp / P.f.maxHp) : null, dead: !!P.f?.dead })), bots: ps.filter((P) => P.isBot).map((B) => ({ id: B.id, name: B.hero.name, role: B.botRole, dead: !!B.f?.dead })) };
      if (S) { o.mobs = { alive: S.mobs.filter((M) => !M.dead).length, total: S.mobs.length }; o.boss = (S.mobs.find((M) => (M.boss || M.raidBoss || M.colo === 'boss') && !M.dead) || null)?.key || null; o.ageMin = Math.round((nowS() - S.t0) / 60); if (S.raid && S.R) o.raid = pvp.mobs.vy.state(S); if (S.colo && S.C) o.colo = { ...pvp.mobs.co.summary(S), enemies: undefined, last: undefined }; }
      out.push(o);
    }
    for (const [room, S] of pvp.mobs.sims) if (!rooms.has(room)) out.push({ room, zone: S.zone, kind: S.colo ? 'colosseum' : S.raid ? 'raid' : S.Z.kind, players: [], bots: [], mobs: { alive: S.mobs.filter((M) => !M.dead).length, total: S.mobs.length }, sleepingIn: S.emptySince ? Math.max(0, Math.round((S.Z.kind === 'dungeon' ? 120 : 300) - (nowS() - S.emptySince))) : null });
    return { n: out.length, at: new Date(t).toISOString(), instances: out.sort((a, b) => b.players.length - a.players.length) };
  }
  const nowS = () => now() / 1000;
  function playerInfo(P) {
    const F = P.f;
    return { id: P.id, name: P.hero?.name, cls: P.hero?.cls, lv: P.hero?.lv, zone: P.zone, room: P.room, online: !!P.online, party: P.party || null, since: new Date(P.since).toISOString(), guest: !!P.anon,
      net: { kbIn: Math.round(P.bytesIn / 1024), kbOut: Math.round(P.bytesOut / 1024), speedFlags: P.speedFlags || 0, strikes: P.strikes || 0 },
      fighter: F?.ready ? { mode: F.mode, hp: Math.round(F.hp), maxHp: F.maxHp, dead: !!F.dead } : null,
      anomalies: { counts: P.anom?.n || {}, recent: (P.anom?.list || []).slice().reverse().map(({ key, at, ...r }) => r) } };
  }
  const httpServer = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); return res.end(); }
    if (u.pathname === '/health' || u.pathname === '/') return json(res, stopping ? 503 : 200, { ok: !stopping, online: online().length, rooms: rooms.size, parties: parties.size, version: VERSION, proto: PROTO, uptime: Math.round((now() - stats.started) / 1000) });
    if (!u.pathname.startsWith('/admin/')) return json(res, 404, { error: 'not found' });
    if (!isAdmin(req)) return json(res, 401, { error: 'admin token required' });
    try {
      const a = u.pathname.slice(7);
      if (req.method === 'GET' && a === 'online') return json(res, 200, { n: online().length, players: online().map((P) => ({ id: P.id, name: P.hero.name, cls: P.hero.cls, lv: P.hero.lv, zone: P.zone, room: P.room, party: P.party || null, guest: !!P.anon, since: new Date(P.since).toISOString(), muted: (mutes.get(P.uid) || 0) > now() })) });
      if (req.method === 'GET' && a === 'instances') return json(res, 200, instances());
      if (req.method === 'GET' && a === 'player') { const T = players.get(+u.searchParams.get('id')); if (!T) return json(res, 404, { error: 'not found' }); return json(res, 200, playerInfo(T)); }
      if (req.method === 'GET' && a === 'flags') return json(res, 200, { flags: pvp.flags.slice(-200).reverse(), honor: pvp.honorLog.slice(-100).reverse() });
      if (req.method === 'GET' && a === 'stats') { const mu = process.memoryUsage(), cpu = process.cpuUsage(); return json(res, 200, { ...stats, online: online().length, rooms: rooms.size, parties: parties.size, rssMB: Math.round(mu.rss / 1048576), cpuUserMs: Math.round(cpu.user / 1000), cpuSysMs: Math.round(cpu.system / 1000) }); }
      if (req.method !== 'POST') return json(res, 405, { error: 'POST' });
      const o = await readBody(req);
      if (a === 'broadcast') { const msg = cleanText(o.msg, 300); if (!msg) return json(res, 400, { error: 'msg' }); system(msg); log('admin', { act: 'broadcast' }); return json(res, 200, { ok: true, to: online().length }); }
      if (a === 'debug') { // test hook: only with MP_DEV_AUTH=1 (never in production)
        if (!C.devAuth) return json(res, 403, { error: 'dev only' });
        if (o.colo === 'skip') { let k = 0; for (const S of pvp.mobs.sims.values()) if (S.colo) { pvp.mobs.co.skip(S); k++; } return json(res, 200, { ok: true, n: k }); }
        if (o.colo === 'state') return json(res, 200, { ok: true, sims: [...pvp.mobs.sims.values()].filter((S) => S.colo).map((S) => ({ room: S.room, ...pvp.mobs.co.summary(S) })) });
        let n = 0; for (const S of pvp.mobs.sims.values()) for (const M of S.mobs) if (!M.dead && (!o.key || M.key === o.key)) { if (o.pct != null) { M.hp = Math.max(1, M.maxHp * +o.pct); M.seq++; } if (o.abil != null) M.abilT = +o.abil; n++; }
        return json(res, 200, { ok: true, n });
      }
      const T = findTarget(o);
      if (!T || !T.online) return json(res, 404, { error: 'player not online' });
      if (a === 'kick') { kick(T, 'admin'); log('admin', { act: 'kick', id: T.id }); return json(res, 200, { ok: true }); }
      if (a === 'mute') { const min = num(+o.minutes || 60, 1, 60 * 24 * 30) ?? 60; mutes.set(T.uid, now() + min * 60e3); send(T, { t: 'c', ch: 's', m: `You were muted for ${min} min by a moderator.`, ts: now() }); log('admin', { act: 'mute', id: T.id, min }); return json(res, 200, { ok: true, until: new Date(mutes.get(T.uid)).toISOString() }); }
      if (a === 'unmute') { mutes.delete(T.uid); log('admin', { act: 'unmute', id: T.id }); return json(res, 200, { ok: true }); }
      return json(res, 404, { error: 'unknown action' });
    } catch (e) { return json(res, 400, { error: String(e.message || e).slice(0, 100) }); }
  });

  const wss = new WebSocketServer({ server: httpServer, maxPayload: C.maxPayload, perMessageDeflate: false });
  const ipBuckets = new Map();
  wss.on('connection', (ws, req) => {
    if (stopping) return ws.close(1012, 'restarting');
    const ip = String(req?.headers?.['fly-client-ip'] || req?.socket?.remoteAddress || '?').slice(0, 64);
    let ib = ipBuckets.get(ip); if (!ib) { ib = new Bucket(C.connRate, C.connBurst); ipBuckets.set(ip, ib); }
    if (!ib.take()) { stats.dropWhy['conn rate'] = (stats.dropWhy['conn rate'] || 0) + 1; return ws.close(1013, 'slow down'); } // try again later
    stats.conns++;
    let P = null, pending = true;
    const helloT = setTimeout(() => { if (!P) ws.close(4401, 'hello timeout'); }, C.helloMs);
    ws.on('pong', () => { if (P) P.alive = true; });
    ws.on('message', async (data, isBinary) => {
      if (isBinary) { ws.close(4400, 'binary'); return; }
      const raw = data.toString();
      if (P) return onMessage(P, raw);
      if (!pending) return; pending = false; // exactly one hello in flight
      try { const m = JSON.parse(raw); P = await onHello(ws, m); clearTimeout(helloT); if (!P) ws.close(); }
      catch (e) {
        clearTimeout(helloT);
        try { ws.send(JSON.stringify({ t: 'kick', r: e.code === 'version' ? 'version' : 'auth', m: e.code === 'version' ? e.message : 'Sign-in could not be verified.' })); } catch {}
        ws.close(4401, 'auth'); log('auth_fail', { why: String(e.code || e.message || e).slice(0, 60) });
      }
    });
    ws.on('close', () => { clearTimeout(helloT); if (P && P.ws === ws) drop(P, false); });
    ws.on('error', () => {});
  });

  const tickT = C.manualTick ? null : setInterval(tick, Math.round(1000 / C.tickHz)); // manualTick: the soak test drives a virtual clock
  const pingStep = () => {
    for (const P of [...players.values()]) {
      if (!P.ws) continue;
      if (!P.alive) { log('timeout', { id: P.id }); const ws = P.ws; drop(P, false); try { ws.terminate(); } catch {} continue; }
      P.alive = false; try { P.ws.ping(); } catch {}
    }
    for (const P of players.values()) for (const [u, t] of P.invites) if (t < now()) P.invites.delete(u);
    for (const [u, t] of mutes) if (t < now()) mutes.delete(u);
    for (const [ip, b] of ipBuckets) if (now() - b.t > 60e3) ipBuckets.delete(ip);
    for (const k of hist.keys()) if (k.startsWith('z:') && k.includes('#') && !rooms.has(k.slice(2))) hist.delete(k); // zone chat of dungeon / raid instances that are gone
  };
  const pingT = C.manualTick ? null : setInterval(pingStep, C.pingMs);

  return {
    http: httpServer, wss, players, rooms, parties, stats, config: C, mutes, pvp,
    listen(port = C.port, host) { return new Promise((ok) => httpServer.listen(port, host, () => ok(httpServer.address().port))); },
    system, step: () => tick(), pingStep, // (manualTick) one server tick / one keep-alive round
    async close(reason = 'Server restarting, reconnecting shortly…') {
      if (stopping) return; stopping = true;
      clearInterval(tickT); clearInterval(pingT);
      for (const P of players.values()) { clearTimeout(P.graceT); if (P.ws) { send(P, { t: 'c', ch: 's', m: reason, ts: now() }); try { P.ws.close(1012, 'restart'); } catch {} } }
      await new Promise((ok) => wss.close(() => ok()));
      for (const c of wss.clients) try { c.terminate(); } catch {}
      await new Promise((ok) => httpServer.close(() => ok()));
    },
  };
}
