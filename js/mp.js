// Live multiplayer client (Phase 1): see other players, chat, parties. Talks to the dedicated server in server/ over
// WebSocket (protocol: docs/multiplayer.md). OFF unless a server URL is configured AND switched on:
//   - js/net.js MP_URL (deployed wss:// address) + game knob mpOn = 1 (admin Tuning tab) -> on for everyone
//   - localStorage 'embervale_mp_url' = wss://... (one device, e.g. the owner testing; 'off' forces off)
//   - ?mp=ws://localhost:8787 (local testing; add &mpdev=1 for unsigned dev tokens against an MP_DEV_AUTH=1 server)
// Without a server (or if it is unreachable) the game plays exactly as before: solo, saves unchanged. This module never
// reads or writes the hero save: the server only sees a display copy (name, class, level, look) and positions.
import * as THREE from 'three';
import { state as G } from './items.js';
import * as D from './data.js';
import { Net, MP_URL } from './net.js';
import * as UI from './mpui.js';
import * as CMP from './companions.js'; // raid hazard list (dodge logic of the raid bot / companions)

export const PROTO = 1;
const ANIM = { idle: 0, walk: 1, run: 2, attack: 3, cast: 4, dead: 5, mounted: 6 }; // same codes as server/src/validate.js
const SEND_MS = 100;            // own state at most 10 Hz, only when it changed
const INTERP_MS = 130;          // remote heroes are drawn this far in the past (smooth between 10 Hz snapshots)
const MOUNTS = ['emberhorse', 'fluffbird', 'frostwolf', 'stormstrider', 'sunmane', 'ashwing'];
const qs = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const LS_URL = 'embervale_mp_url';

let I = null;                   // engine internals from game.js (scene, camera, buildHero, animate, nameplate, ...)
let ws = null, status = 'off', myId = 0, retry = 0, retryT = null, stopped = true, noRetry = null, zoneWait = false;
let sendAcc = 0, last = null, lastLookSig = '', lookT = 0, ac = 0, prevAtk = 0, prevPos = null, tpFlag = false, pingT = 0;
let clockOff = null, rtt = 0, onlineN = 0, lastTk = null, tkT = 0, wfN = 0, statSig = '', statT = 0, statTry = 0, mobsOn = false, mobsHere = false;
const smobs = new Map(); // server monster id -> {e (a normal game monster entity with e.srv = id), buf}
const remotes = new Map();      // net id -> remote hero
let party = null;               // {id, ld, m:[{id,n,c,l,hp,z,on,ld}]}
let follow = null;
const stats = { bytesIn: 0, bytesOut: 0, msgsIn: 0, msgsOut: 0, t0: 0, built: 0, disposed: 0 };
const maxFull = () => { const k = +Net.knobs?.mpMaxHeroes; return k > 0 ? k : 20; }; // fully rendered remote heroes (phones too: tested at 20)

// ---------------------------------------------------------------- config
export function serverUrl() {
  const q = qs.get('mp'); if (q) return /^wss?:\/\/[\w.:\-\[\]]+(\/[\w\-./]*)?$/.test(q) ? q : '';
  let o = ''; try { o = localStorage.getItem(LS_URL) || ''; } catch {}
  if (o === 'off') return '';
  if (o && /^wss?:\/\//.test(o)) return o;
  if (!MP_URL) return '';
  return Net.knobs?.mpOn === 1 ? MP_URL : ''; // the live switch (admin Tuning tab); default off
}
export const enabled = () => !!serverUrl();
export const active = () => wired && status !== 'off';
function devToken() {
  if (qs.get('mpdev') !== '1') return null;
  let id = qs.get('mpuid'); if (id) return 'dev:' + id.replace(/[^\w-]/g, '').slice(0, 40);
  try { id = sessionStorage.getItem('mp_dev_uid'); if (!id) { id = 'dev-' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('mp_dev_uid', id); } } catch { id = 'dev-' + Math.random().toString(36).slice(2, 10); }
  return 'dev:' + id;
}

// ---------------------------------------------------------------- init / lifecycle (hooks called from game.js)
let wired = false;
export function init(internals) { I = internals; } // engine internals only; nothing runs until start() finds MP enabled
export function start() { // G.startGame: the hero is in the world
  if (!I || !enabled()) return; // feature flag off: nothing else in this module ever runs
  if (!wired) {
    wired = true; UI.mount(api);
    Net.onKick?.(() => { noRetry = 'session'; disconnect(); setStatus('offline', 'Signed in on another device'); });
    addEventListener('pagehide', () => { try { ws?.send(JSON.stringify({ t: 'bye' })); } catch {} });
    // mobile networks (M7): a socket can die silently (iOS Safari in the background, Wi-Fi <-> 5G switch, captive
    // portals). Every message refreshes lastIn; the watchdog (timers keep running in the background, unlike frames)
    // reconnects a socket that went quiet, and coming back to the page / the network changing probes it at once.
    addEventListener('online', () => probe('online'));
    addEventListener('pageshow', (e) => { if (e.persisted) probe('bfcache', true); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { hiddenAt = performance.now(); return; }
      const away = hiddenAt ? (performance.now() - hiddenAt) / 1000 : 0; hiddenAt = 0;
      probe('resume', away > HIDDEN_RECONNECT_S); // long in the background: iOS has dropped the socket, don't wait for it
    });
    try { navigator.connection?.addEventListener?.('change', () => probe('network')); } catch {}
    setInterval(watchdog, 2000);
  }
  stopped = false; noRetry = null; retry = 0; lastLookSig = '';
  UI.show(true);
  connect();
}
export function stop() { // quit to title / sign out
  if (!I || !wired) return;
  stopped = true;
  try { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'bye' })); } catch {}
  disconnect(); clearRemotes(); party = null; UI.onParty(null); UI.show(false); setStatus(enabled() ? 'offline' : 'off');
}
const STALE_S = 8, PROBE_S = 4, HIDDEN_RECONNECT_S = 25; // we ping every 5 s (the pong + the server's 10 s "on" keep a live link talking)
let lastIn = 0, hiddenAt = 0, probeAt = 0, restartAt = -1e9;
function watchdog() {
  if (stopped || !ws) return;
  const t = performance.now(), quiet = (t - lastIn) / 1000;
  if (ws.readyState === 1 && status === 'online') {
    if (quiet > 5) send({ t: 'ping', c: Date.now() });
    if (quiet > STALE_S || (probeAt && (t - probeAt) / 1000 > PROBE_S && lastIn < probeAt)) { stats.stale = (stats.stale || 0) + 1; reconnect('stale'); }
  }
}
// something happened (back to the page, network change): ping now; no answer within PROBE_S -> fresh connection
function probe(why, hard) {
  if (stopped || noRetry) return;
  retry = 0; // a user who comes back should not wait out a long backoff
  if (hard || !ws) { if (ws) reconnect(why); else connectSoon(0); return; }
  if (ws.readyState === 1) { probeAt = performance.now(); send({ t: 'ping', c: Date.now() }); } else if (ws.readyState > 1) reconnect(why);
}
function reconnect(why) { // drop the (maybe half-open) socket without waiting for its close event, then connect again
  const w = ws; ws = null; probeAt = 0; stats.reconnects = (stats.reconnects || 0) + 1; stats.lastReconnect = why;
  if (w) { w.onclose = w.onmessage = w.onerror = null; try { w.close(4000, why); } catch {} }
  clearRemotes(); if (mobsHere || smobs.size) localMobsFallback();
  setStatus('offline'); connectSoon(250 + Math.random() * 500);
}
function disconnect() { clearTimeout(retryT); retryT = null; const w = ws; ws = null; if (w) { w.onclose = w.onmessage = w.onerror = null; try { w.close(); } catch {} } clearRemotes(); }
function setStatus(s, why) { status = s; UI.onStatus(s, why, onlineN); }

async function connect() {
  if (stopped || ws || !G.s || !G.p) return;
  const url = serverUrl(); if (!url) return;
  const tk = devToken() || Net.session?.access_token;
  if (!tk) { setStatus('offline', 'Sign in (or play as a guest) to see other players'); return; }
  setStatus('connecting');
  let w;
  try { w = new WebSocket(url); } catch { return connectSoon(); }
  ws = w;
  const t0 = performance.now();
  const openT = setTimeout(() => { if (ws === w && w.readyState !== 1) { try { w.close(); } catch {} } }, 8000);
  w.onopen = () => {
    clearTimeout(openT); lastIn = performance.now();
    const p = G.p.pos, Z = D.ZONES[G.s.zone] || {};
    sendRaw({ t: 'hello', v: PROTO, tk, sid: Net.sessionId, h: heroCard(), z: G.s.zone, k: zoneKind(Z), p: [r2(p.x), r2(p.y), r2(p.z)] }); lastTk = tk;
    rtt = performance.now() - t0;
  };
  w.onmessage = (ev) => { lastIn = performance.now(); if (probeAt) probeAt = 0; stats.msgsIn++; stats.bytesIn += ev.data.length; let m; try { m = JSON.parse(ev.data); } catch { return; } try { handle(m); } catch (e) { console.warn('[mp]', e); } };
  w.onclose = (ev) => {
    clearTimeout(openT);
    if (ws !== w) return;
    ws = null; clearRemotes();
    if (mobsHere || smobs.size) localMobsFallback(); // the server's monsters vanish: the zone's own come back (solo rules)
    if (ev.code === 4001) noRetry = 'session';
    if (ev.code === 1012) { retry = 0; restartAt = performance.now(); } // the server is restarting: retry every 1-2 s (jittered) for 45 s
    if (stopped || noRetry) { setStatus('offline', noRetry === 'session' ? 'Signed in on another device' : noRetry === 'version' ? 'Reload to play online (game updated)' : noRetry === 'admin' ? 'Disconnected by a moderator' : noRetry === 'auth' ? 'Online sign-in failed' : ''); return; }
    setStatus('offline'); connectSoon();
  };
  w.onerror = () => {};
}
function connectSoon(ms) {
  clearTimeout(retryT); if (stopped || noRetry) return;
  const d = ms ?? (performance.now() - restartAt < 45000 ? 1000 + Math.random() * 1000 : Math.min(30000, 1000 * 2 ** Math.min(retry++, 5)) * (0.75 + Math.random() * 0.5)); // 1, 2, 4 ... 30 s
  retryT = setTimeout(() => { retryT = null; connect(); }, d);
}
function sendRaw(m) { if (!ws || ws.readyState !== 1) return false; const s = JSON.stringify(m); ws.send(s); stats.msgsOut++; stats.bytesOut += s.length; return true; }
const send = (m) => sendRaw(m);

// ---------------------------------------------------------------- own hero
const r2 = (v) => Math.round(v * 100) / 100;
function zoneKind(Z) { return Z.kind === 'dungeon' ? 'dungeon' : Z.kind === 'raid' ? 'raid' : Z.pvp ? 'pvp' : Z.kind === 'town' ? 'town' : 'field'; }
function heroCard() {
  const s = G.s;
  const look = { ...I.heroLook(s), promo: s.promo || 0, promoPath2: s.promoPath2 || null, wtype: s.equip?.weapon?.wtype || null };
  delete look.outline; delete look.mainHero;
  return { id: s.id, name: s.name, cls: s.cls, lv: s.level | 0, promo: s.promo | 0, look, mount: G.mount ? G.mount.kind : null };
}
function lookSig() { const s = G.s; return JSON.stringify([s.level, s.promo, s.promoPath2, G.mount?.kind || 0, Object.values(s.equip || {}).map((it) => (it ? it.uid + ':' + (it.plus || 0) : 0))]); }
function myAnim() {
  const p = G.p;
  if (p.dead) return ANIM.dead;
  if (p.anim.atk > 0) return p.anim.cast ? ANIM.cast : ANIM.attack;
  if (G.mount) return ANIM.mounted;
  const v = p.speed || 0; return v > 5.5 ? ANIM.run : v > 0.4 ? ANIM.walk : ANIM.idle;
}
function sendState(dt) {
  const p = G.p; if (!p?.pos) return;
  // attack counter: every swing/cast is replayed once on other screens
  if (p.anim.atk > 0 && !(prevAtk > 0)) ac = (ac + 1) & 255;
  prevAtk = p.anim.atk;
  if (prevPos && Math.hypot(p.pos.x - prevPos.x, p.pos.z - prevPos.z) > 8) tpFlag = true; // portal / respawn / scroll
  prevPos = prevPos || new THREE.Vector3(); prevPos.copy(p.pos);
  sendAcc += dt * 1000; if (sendAcc < SEND_MS) return; const el = sendAcc / 1000; sendAcc = 0;
  if (status !== 'online' || zoneWait) return;
  const hp = Math.max(0, Math.min(100, Math.round((p.hp / (p.maxHp || 1)) * 100)));
  const st = { p: [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z)], r: r2(p.mesh?.rotation.y ?? p.yaw), a: myAnim(), h: hp, c: ac };
  if (last) {
    const same = Math.abs(st.p[0] - last.p[0]) < 0.03 && Math.abs(st.p[2] - last.p[2]) < 0.03 && Math.abs(st.p[1] - last.p[1]) < 0.2 && Math.abs(st.r - last.r) < 0.03 && st.a === last.a && st.h === last.h && st.c === last.c;
    if (same && !tpFlag) return;
    st.v = [r2((st.p[0] - last.p[0]) / el), r2((st.p[2] - last.p[2]) / el)];
  }
  if (tpFlag) { st.tp = 1; tpFlag = false; st.v = [0, 0]; }
  send({ t: 'st', ...st }); last = st;
}

// ---------------------------------------------------------------- messages
function handle(m) {
  switch (m.t) {
    case 'welcome':
      pvp = null; statSig = ''; mobsOn = !!m.mobs; mobsHere = mobsOn && isMobZone(G.s?.zone);
      if (mobsHere) { for (const e of G.ents.filter((x) => x.kind === 'mob' && !x.srv)) dropMob(e); } // (re)connected in a field zone: the server's monsters replace the local ones
      else if (isMobZone(G.s?.zone) && !G.ents.some((e) => e.kind === 'mob')) G.mpSpawnLocalMobs?.(); // e.g. server without monsters
      if (!m.resumed && party) { party = null; UI.onParty(null); G.toast?.('The server restarted — your party was reset. Invite your friends again.'); } // a fresh server knows no parties
      myId = m.id; retry = 0; onlineN = m.n || 1; zoneWait = false; last = null; stats.t0 = stats.t0 || performance.now();
      setStatus('online'); lastLookSig = lookSig();
      if (m.motd) UI.onChat({ ch: 's', m: m.motd, ts: Date.now() });
      return;
    case 'hist': return UI.onHist(m.ch, m.l || []);
    case 'zr': zoneWait = false; mobsHere = !!m.mobs && isMobZone(G.s?.zone); if (!m.mobs) localMobsFallback(); return;
    case 'deb': if (G.p) { G.buffs = G.buffs.filter((b) => b.id !== m.id); G.buffs.push({ id: m.id, name: m.name, icon: m.icon, until: I.now() + (m.secs || 8), debuff: true, mpShow: true }); G.toast?.(`${m.icon || ''} ${m.name}!`); } return; // display only: the server applies it
    case 'mj': return mobProfile(m.m);
    case 'ml': return mobGone(m.id);
    case 'ms': if (!zoneWait) mobSnap(m); return;
    case 'mh': if (m.v === myId && G.p) { if (m.x) I.floater(G.p.pos, 'Dodge', 'miss'); else { I.floater(G.p.pos, '-' + m.d + (m.b ? ' (block)' : ''), 'hurt'); G.p.hitT = I.now(); G.p.lastCombat = I.now(); I.mechHurt?.(m.d, smobs.get(m.m)?.e, { sure: !!m.s }); } } return; // the dodge planner learns what landed
    case 'tel': { const S = smobs.get(m.m); if (m.colo && G.colo?.serverTel) { G.colo.serverTel(m, S?.e); return; } raidHazard(m, S?.e);
      if (m.shape?.kind === 'cone') coneDecal(m); else if (!m.soak) I.telegraph({ x: m.x, y: I.groundY(m.x, m.z), z: m.z }, m.r, m.dur, m.inv ? 0xffd86a : m.color, S ? { src: S.e, ab: m.ab, inv: !!m.inv, follow: m.follow ? S.e : undefined } : undefined);
      else I.telegraph({ x: m.x, y: I.groundY(m.x, m.z), z: m.z }, m.r, m.dur, 0xffc23a); // Heart of Embers: stand IN it (no dodge registration)
      return; }
    case 'raid': G.raid?.serverEvent?.(m); if (m.meter) return; if (m.phase != null) G.world?.setRaidPhase?.(Math.max(1, m.phase)); if (m.arena) G.world?.setArenaRadius?.(m.arena); if (m.reset) G.world?.setArenaRadius?.(null, true); return;
    case 'mk': return G.mpMobKill?.(m, smobs.get(m.id)?.e);
    case 'zrej': if (G.s?.zone !== m.z) return; zoneWait = false; G.toast?.(`🔒 ${m.why}`, true); G.mpZoneRefused?.(m); return; // the server's entry gate (level / story quest, from the cloud save)
    case 'colo': return G.colo?.serverMsg?.(m, (id) => smobs.get(id)?.e); // the Sunken Colosseum's run state / rewards
    case 'pj': if (!zoneWait) upsertRemote(m.p); return;
    case 'pl': if (!zoneWait) removeRemote(m.id); return;
    case 's': if (!zoneWait) snapshot(m); return;
    case 'c': if (m.raid) G.toast?.(m.m, true); return UI.onChat(m);
    case 'party': setParty(m.p, m.why); return;
    case 'pinv': return UI.onInvite(m);
    case 'kill': return G.mpKillCredit?.(m);
    case 'err': return UI.onError(m);
    case 'on': onlineN = m.n; UI.onStatus(status, '', onlineN); return;
    case 'pong': if (m.c) rtt = Date.now() - m.c; return;
    case 'pvp': if (!m.on && m.why && isMobZone(G.s?.zone) && mobsHere) { /* only a failed fighter load (why) means no server monsters; a plain off = we left the previous fighter zone */ pvp = null; localMobsFallback(); if (m.why) G.toast?.(m.why.replace('Live PvP', 'Shared monsters').replace('Fighting simulated rivals only.', 'Playing with your own monsters.')); return; }
      if (m.on && m.mode === 'pve') { pvp = { ...(pvp || {}), mode: 'pve' }; applyMe(m); return; }
      if (m.on) { if (!pvp?.on) G.toast?.('⚔️ <b>Live Warfront</b><br><span style="font-size:13px">Other players can attack you here, and you them.</span>', true); applyMe(m); } else { const was = pvp?.on; pvp = null; G.p && (G.p.rootT = 0, G.p.silT = 0, G.p.slowPct = 0); for (const R of remotes.values()) dropEnt(R); if (m.why && G.Z?.pvp && !was) G.toast?.(m.why); } return;
    case 'me': if (pvp?.on) applyMe(m); return;
    case 'hit': return onHit(m);
    case 'died': if (pvp) pvp.by = m.by; G.mpDie?.(m.by); return;
    case 'pk': return G.mpPvpKill?.(m);
    case 'wf': wfN = m.n; G.mpWarfrontHumans?.(m.n); return;
    case 'kb': if (G.p && fighterOn()) { const [x, z] = m.p; G.p.pos.set(x, I.groundY(x, z), z); if (prevPos) prevPos.set(x, G.p.pos.y, z); } return; // knock-back / pull by the server
    case 'rs': if (m.same && statTry < 3) { statTry++; statT = Date.now() + 4000; } return; // save not in the cloud yet: ask again shortly
    case 'nope': if (m.why === 'los') G.toast?.('No line of sight'); else if (m.why === 'range') G.toast?.('Out of range'); else if (m.why === 'no potions') G.toast?.('No potions left'); return;
    case 'hon': if (m.r?.ok) G.log?.(`🏆 Warfront: +${m.r.awarded} honor on the leaderboard (bracket ${m.b})`); return;
    case 'kick': noRetry = m.r || 'kick'; if (m.r === 'session') G.toast?.('You are playing online on another device.'); if (m.r === 'admin') G.toast?.('You were disconnected by a moderator.'); return;
  }
}
function setParty(p, why) {
  const had = !!party; party = p || null;
  for (const R of remotes.values()) { const inP = !!party?.m.some((x) => x.id === R.id); if (inP !== R.inParty) { R.inParty = inP; R.plateDirty = true; } }
  UI.onParty(party, myId);
  if (had && !party && why === 'kicked') G.toast?.('You were removed from the party.');
}

// ---------------------------------------------------------------- remote heroes
function upsertRemote(p) {
  if (!p || p.id === myId) return;
  let R = remotes.get(p.id);
  const lookKey = JSON.stringify([p.lk, p.mt]);
  if (!R) {
    R = { kind: 'remote', id: p.id, name: p.n, cls: p.c, lvl: p.l, promo: p.pr, look: p.lk || {}, mountKind: p.mt, pa: p.pa, lookKey, buf: [], mesh: null, pos: new THREE.Vector3(), yaw: 0, anim: { t: Math.random() * 9, atk: 0, cast: false }, lastAc: null, hp: 100, dead: false, speed: 0, iv: 100, lastTs: 0, inParty: !!party?.m.some((x) => x.id === p.id), plateDirty: true, visible: false, seen: performance.now() };
    remotes.set(p.id, R); UI.onRoster(remotes);
    return;
  }
  const lv = R.lvl !== p.l || R.promo !== p.pr || R.name !== p.n;
  Object.assign(R, { name: p.n, cls: p.c, lvl: p.l, promo: p.pr, pa: p.pa });
  if (lookKey !== R.lookKey) { R.look = p.lk || {}; R.mountKind = p.mt; R.lookKey = lookKey; if (R.mesh) R.rebuild = true; }
  if (lv) R.plateDirty = true;
}
function removeRemote(id) {
  const R = remotes.get(id); if (!R) return;
  disposeRemote(R); remotes.delete(id); UI.onRoster(remotes);
  if (follow?.id === id) stopFollow();
}
function clearRemotes() { for (const R of remotes.values()) disposeRemote(R); remotes.clear(); if (follow) stopFollow(); UI.onRoster(remotes); }
function disposeRemote(R) {
  dropEnt(R);
  if (R.mount) { I.scene.remove(R.mount); I.disposeTree(R.mount); R.mount = null; }
  if (R.mesh) { I.scene.remove(R.mesh); I.disposeTree(R.mesh); R.mesh = null; R.plate = null; R.proxy = null; stats.disposed++; }
}
function snapshot(m) {
  const now = Date.now(), off = m.ts - now;
  clockOff = clockOff == null ? off : off > clockOff ? off : clockOff + (off - clockOff) * 0.02; // tracks the fastest path
  for (const e of m.e) {
    const R = remotes.get(e[0]); if (!R) continue;
    const ts = m.ts;
    if (R.lastTs) R.iv = R.iv * 0.8 + Math.min(1000, ts - R.lastTs) * 0.2;
    R.lastTs = ts;
    R.buf.push({ ts, x: e[1] / 10, y: e[2] / 10, z: e[3] / 10, yaw: e[4] / 100, a: e[5], hp: e[6], ac: e[7], vx: e[8] / 10, vz: e[9] / 10 });
    if (R.buf.length > 24) R.buf.splice(0, R.buf.length - 24);
    if (!R.placed) { const s0 = R.buf[R.buf.length - 1]; R.pos.set(s0.x, I.groundY(s0.x, s0.z), s0.z); R.yaw = s0.yaw; R.placed = true; }
  }
}
function buildRemote(R) {
  const look = { ...R.look, outline: G.settings.quality !== 'low' };
  let mesh;
  try { mesh = I.buildHero(look); } catch (e) { console.warn('[mp] hero build', e); try { mesh = I.buildHumanoid({ style: R.cls, outline: false }); } catch { return; } }
  mesh.position.copy(R.pos); mesh.rotation.y = R.yaw;
  // invisible pick volume (tap a player -> menu), like the game's addPickProxy
  const r = I.isTouch ? 1.45 : 1.2, h = 3;
  const px = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 6), new THREE.MeshBasicMaterial({ visible: false }));
  px.position.y = h / 2; px.userData.ent = R; mesh.add(px); R.proxy = px;
  R.mesh = mesh; R.plateDirty = true; R.rebuild = false;
  I.scene.add(mesh); stats.built++;
}
function plate(R) {
  if (R.plate) { R.mesh.remove(R.plate); R.plate.material.map?.dispose(); R.plate.material.dispose(); }
  const C = D.CLASSES[R.cls];
  R.plate = I.nameplate(R.name, R.inParty ? '#7dffa0' : R.ent ? '#ff7a6a' : '#9fd8ff', `${R.inParty ? '◆ ' : ''}Lv ${R.lvl} ${C?.name || ''}`);
  R.plate.position.y = I.heroPlateY(R.mesh); R.mesh.add(R.plate); R.plateDirty = false; if (R.ent) R.ent.plate = R.plate;
}
function sample(R, t) {
  const B = R.buf; if (!B.length) return null;
  if (t <= B[0].ts) return B[0];
  for (let i = B.length - 1; i > 0; i--) {
    const a = B[i - 1], b = B[i];
    if (t >= a.ts && t <= b.ts) { const k = (t - a.ts) / Math.max(1, b.ts - a.ts); let dy = b.yaw - a.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2; return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + dy * k, a: b.a, hp: b.hp, ac: b.ac }; }
  }
  const L = B[B.length - 1], ex = Math.min(0.2, (t - L.ts) / 1000); // short extrapolation only while moving
  return L.a === ANIM.walk || L.a === ANIM.run || L.a === ANIM.mounted ? { ...L, x: L.x + L.vx * ex, z: L.z + L.vz * ex } : L;
}
const _seat = new THREE.Vector3();
function updateRemotes(dt, t) {
  if (!remotes.size) return;
  const me = G.p.pos, now = Date.now() + (clockOff ?? 0);
  // who gets a full model: the closest maxFull() (phones: same cap; tested 20 at 60 fps budget)
  const list = [...remotes.values()].filter((R) => R.placed);
  list.forEach((R) => { R.d = Math.hypot(R.pos.x - me.x, R.pos.z - me.z); });
  list.sort((a, b) => a.d - b.d);
  const cap = maxFull(); let builds = 0;
  list.forEach((R, i) => {
    const want = i < cap;
    if (want && (!R.mesh || R.rebuild) && builds < 1) { if (R.mesh) disposeRemote(R); buildRemote(R); builds++; } // one model build per frame: no hitch
    if (!want && R.mesh && i >= cap + 4) disposeRemote(R); // free far models
    R.visible = want && !!R.mesh;
    if (R.mesh) R.mesh.visible = R.visible;
    if (R.mount) R.mount.visible = R.visible;
  });
  for (const R of list) {
    const delay = Math.max(INTERP_MS, R.iv * 1.3);
    const s = sample(R, now - delay); if (!s) continue;
    const px = R.pos.x, pz = R.pos.z;
    R.pos.set(s.x, I.groundY(s.x, s.z), s.z);
    const v = dt > 0 ? Math.hypot(R.pos.x - px, R.pos.z - pz) / dt : 0;
    R.speed += (Math.min(v, 15) - R.speed) * Math.min(1, dt * 10);
    R.yaw = s.yaw; R.hp = s.hp;
    R.dead = s.a === ANIM.dead;
    if (R.lastAc != null && s.ac !== R.lastAc && !R.dead) { R.anim.atk = 0.001; R.anim.cast = s.a === ANIM.cast; }
    R.lastAc = s.ac;
    if (R.anim.atk > 0) { R.anim.atk += dt * 3; if (R.anim.atk >= 1) { R.anim.atk = 0; R.anim.cast = false; } }
    R.anim.t += dt;
    if (!R.mesh || !R.visible) continue;
    if (R.plateDirty) plate(R);
    const mounted = s.a === ANIM.mounted || (R.mount && (s.a === ANIM.attack || s.a === ANIM.cast) && R.speed > 0.4);
    // mount (built on first use, kept while riding)
    if (mounted && !R.mount && R.mountKind !== undefined) {
      try { R.mount = I.MODELS.buildMount(MOUNTS.includes(R.mountKind) ? R.mountKind : 'emberhorse', Math.min(2, Math.floor((R.lvl || 1) / 12))); I.scene.add(R.mount); } catch { R.mount = null; R.mountKind = undefined; }
    } else if (!mounted && R.mount) { I.scene.remove(R.mount); I.disposeTree(R.mount); R.mount = null; }
    let dy = R.yaw - R.mesh.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    R.mesh.rotation.y += dy * Math.min(1, dt * 14);
    if (R.mount) {
      const M = R.mount; M.position.copy(R.pos); M.rotation.y = R.mesh.rotation.y;
      I.MODELS.animateMount?.(M, { t: R.anim.t, moving: R.speed > 0.4, speed01: R.speed > 0.4 ? 1 : 0 });
      const seat = M.userData.parts?.seat; if (seat) { M.updateMatrixWorld(true); seat.getWorldPosition(_seat); R.mesh.position.copy(_seat); } else R.mesh.position.copy(R.pos).add(new THREE.Vector3(0, 1.2, 0));
    } else R.mesh.position.copy(R.pos);
    I.applyLod?.(R.mesh);
    I.animate(R.mesh, { t: R.anim.t, speed: R.mount ? 0 : R.speed, turn: dy, moving: R.speed > 0.4 && !R.mount, mounted: !!R.mount, atk: R.anim.atk, bow: R.cls === 'archer', cast: R.anim.cast, dead: R.dead, hit: 0 });
  }
}

// ---------------------------------------------------------------- per-frame + game hooks
export function tick(dt, t) {
  if (!I || status === 'off' || !G.p) return;
  if (status === 'online') {
    sendState(dt);
    lookT += dt; if (lookT > 2) { lookT = 0; const sg = lookSig(); if (sg !== lastLookSig) { lastLookSig = sg; send({ t: 'look', h: heroCard() }); } }
    pingT += dt; if (pingT > 5) { pingT = 0; send({ t: 'ping', c: Date.now() }); }
    tkT += dt; if (tkT > 30) { tkT = 0; const tk = devToken() || Net.session?.access_token; if (tk && tk !== lastTk) { lastTk = tk; send({ t: 'tk', tk }); } } // Supabase refreshes tokens hourly
  }
  updateRemotes(dt, t);
  if (smobs.size) updateMobs(dt, t);
  if (pvp || G.ents.some((e) => e.kind === 'rplayer')) syncPvpEnts();
  if (fighterOn()) statWatch();
  if (follow) followTick();
}
export function onZone() { // G.loadZone finished (new zone or respawn): remotes of the old zone are gone
  if (!I || status === 'off') return;
  clearRemotes(); if (pvp && !G.Z?.pvp && G.Z?.kind !== 'field') pvp = null;
  clearMobs(false); // clearZone already removed + freed the old zone's monster models
  mobsHere = serverMobsZone(G.s.zone);
  const p = G.p.pos, Z = D.ZONES[G.s.zone] || {};
  if (status === 'online' && send({ t: 'zone', z: G.s.zone, k: zoneKind(Z), p: [r2(p.x), r2(p.y), r2(p.z)] })) zoneWait = true;
  prevPos = null; last = null;
}
export function onLook() { lookT = 2; } // gear / level / mount changed: send soon
// shared XP + quest credit: tell the party (the server relays it to members within 50 m in this zone)
export function onKill(e) {
  if (!party || status !== 'online' || !e || e.kind !== 'mob') return;
  const b = e.boss ? 'b' : e.def?.champion ? 'c' : e.def?.elite ? 'e' : G.Z?.kind === 'dungeon' ? 'd' : 'n';
  sendAcc = SEND_MS; sendState(0); // our latest position first: the server checks the kill happened next to us
  send({ t: 'kill', k: e.key, l: e.lvl | 0, b, x: r2(e.pos.x), z: r2(e.pos.z) });
}
// ---- live PvP (Warfront) hooks; inactive unless connected, in the Warfront, with server-loaded stats
// The server owns HP/MP/CC of a hero in the live Warfront (it applies every hit between players); local PvE damage
// (simulated rivals) is reported to it. Off everywhere else and whenever the server is unreachable (then: solo rules).
let pvp = null; // {on, hp, mhp, ...} while live PvP is active for this hero
export const pvpActive = () => !!(pvp?.on && status === 'online' && G.Z?.pvp && !zoneWait);
// the server owns this hero's combat (HP/MP/CC, hits): live Warfront, or a field zone with server monsters
export const fighterOn = () => !!(pvp?.on && status === 'online' && !zoneWait && (G.Z?.pvp || (pvp.mode === 'pve' && mobsHere)));
export const pvpHpAuthority = fighterOn;
export function pveHurt(d) { if (fighterOn()) send({ t: 'pve', d: Math.round(d) }); }
// field monsters come from the server when live multiplayer runs them (server option / knob mpMobs) and we are online
const MOB_KINDS = ['field', 'dungeon'];
const isMobZone = (key) => MOB_KINDS.includes(D.ZONES[key]?.kind) || key === 'caldera' || key === 'colosseum'; // + the two raids (party instances)
export const serverMobsZone = (key) => status === 'online' && mobsOn && isMobZone(key);
const TARGETED = ['single', 'aoeTarget', 'chain'];
const MOB_BASE = 100000; // server monster ids (server/src/mobs.js)
// ---- server monsters: drawn with the game's own monster entities (kind 'mob', e.srv = id) so targeting, plates,
// the minimap, auto-play and the dodge logic work unchanged; the engine skips their AI (game.js), we drive them here
function mobProfile(p) {
  if (!mobsHere || zoneWait) return;
  let S = smobs.get(p.id);
  if (S) { if (S.e.dead) revive(S.e); if (p.mh) S.e.maxHp = S.e.st.maxHp = p.mh; return; }
  let e; try { e = I.spawnMob(p.k, p.l, { x: p.hx, z: p.hz, r: p.hr }); } catch (err) { console.warn('[mp] mob', err); return; }
  e.srv = p.id; e.respawnAt = 0; e.respawn = undefined; if (p.s) e.summoned = true;
  if (p.b) { e.home.r = p.hr; e.leash = p.hr + 6; }
  if (p.mh) { e.maxHp = e.st.maxHp = p.mh; e.hp = p.mh; } // raid units: the server's HP (party-scaled)
  if (p.r) { e.boss = true; e.srvRaidBoss = true; }
  if (p.c) e.srvColo = true; // a Colosseum champion (driven by the server's gauntlet)
  smobs.set(p.id, { e, buf: [], placed: false, lastAc: null });
}
function revive(e) { e.dead = false; e.hp = e.maxHp; e.deadT = 0; e.mesh.visible = true; const b = e.mesh.userData.body; if (b) { b.rotation.z = 0; b.position.y = 0; } }
function mobGone(id) { const S = smobs.get(id); if (!S) return; dropMob(S.e); smobs.delete(id); }
function dropMob(e) { I.scene.remove(e.mesh); I.disposeTree(e.mesh); G.ents = G.ents.filter((x) => x !== e); G.pick = G.pick.filter((p) => p.userData.ent !== e); if (G.target === e) G.target = null; if (G.softTarget === e) G.softTarget = null; }
function clearMobs(dispose) { if (dispose) for (const S of smobs.values()) dropMob(S.e); smobs.clear(); }
function mobSnap(m) {
  for (const a of m.e) {
    const S = smobs.get(a[0]); if (!S) continue;
    S.buf.push({ ts: m.ts, x: a[1] / 10, z: a[2] / 10, yaw: a[3] / 100, hp: a[4], fl: a[5], ac: a[6], tg: a[7] });
    if (S.buf.length > 16) S.buf.splice(0, S.buf.length - 16);
    if (!S.placed) { S.placed = true; S.e.pos.set(a[1] / 10, I.groundY(a[1] / 10, a[2] / 10), a[2] / 10); }
  }
}
function updateMobs(dt, t) {
  const now = Date.now() + (clockOff ?? 0) - INTERP_MS;
  for (const S of smobs.values()) {
    const e = S.e, B = S.buf; if (!B.length) continue;
    let s = B[B.length - 1];
    for (let i = B.length - 1; i > 0; i--) { const a = B[i - 1], b = B[i]; if (now >= a.ts && now <= b.ts) { const k = (now - a.ts) / Math.max(1, b.ts - a.ts); s = { ...b, x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }; break; } if (now < a.ts) s = a; }
    const px = e.pos.x, pz = e.pos.z; e.pos.set(s.x, I.groundY(s.x, s.z), s.z); e.yaw = s.yaw;
    const sp = dt > 0 ? Math.hypot(e.pos.x - px, e.pos.z - pz) / dt : 0;
    const dead = !!(s.fl & 2);
    if (dead && !e.dead) { e.dead = true; e.deadT = 0; e.hp = 0; e.target = null; if (G.target === e) G.target = null; }
    else if (!dead && e.dead) revive(e);
    if (!dead) e.hp = s.hp / 100 * e.maxHp;
    e.enraged = !!(s.fl & 4); e.flying = !!(s.fl & 8); e.immune = !!(s.fl & 16);
    e.target = !dead && s.tg === myId ? 'player' : null;
    if (S.lastAc != null && s.ac !== S.lastAc && !dead) e.anim.atk = 0.001;
    S.lastAc = s.ac;
    if (e.anim.atk > 0) { e.anim.atk += dt * 2.5; if (e.anim.atk >= 1) e.anim.atk = 0; }
    let dy = e.yaw - e.mesh.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    e.mesh.rotation.y += dy * Math.min(1, dt * 10);
    if (e.dead) { e.deadT += dt; if (e.deadT > 2.5) e.mesh.visible = false; }
    else e.mesh.visible = Math.hypot(e.pos.x - G.p.pos.x, e.pos.z - G.p.pos.z) < 95;
    if (!e.mesh.visible) continue;
    I.applyLod?.(e.mesh);
    const moving = !dead && !!(s.fl & 1) && sp > 0.2;
    (I.MON?.animateMonster || I.animate)(e.mesh, { t: t + e.anim.t, flying: e.flying, action: e.anim.atk > 0 && e.srvRaidBoss ? 'claw' : null, enraged: e.enraged, moving, speed: moving ? sp : 0, atk: e.anim.atk, dead: e.dead, deadT: e.deadT || 0, hit: e.hitT ? Math.max(0, 1 - (I.now() - e.hitT) / 0.3) : 0 });
  }
}
// raid telegraphs also go into the game's raid hazard list (companions.js), which the raid autopilot dodges
const angD = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
function raidHazard(m, src) {
  if (G.s?.zone !== 'caldera' || !m.shape) return;
  const sh = m.shape, inside = (x, z) => { const dx = x - sh.x, dz = z - sh.z, d = Math.hypot(dx, dz); if (sh.kind === 'circle') return d < sh.r + 0.4; return d < sh.r + 0.4 && (d < 1.6 || angD(Math.atan2(dx, dz), sh.yaw) < sh.arc / 2 + 0.08); };
  if (m.soak) return;
  CMP.hazards.push({ id: 'srv' + Math.random().toString(36).slice(2, 7), kind: sh.kind, inside, until: CMP.gameTime() + m.dur, shape: sh, src });
}
function coneDecal(m) { // a filling cone on the ground (the game's telegraph() only draws circles)
  const sh = m.shape, geo = new THREE.CircleGeometry(sh.r, 32, 0, sh.arc), mat = new THREE.MeshBasicMaterial({ color: 0xff4a1a, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat); mesh.rotation.x = -Math.PI / 2; const g = new THREE.Group(); g.add(mesh);
  g.position.set(sh.x, I.groundY(sh.x, sh.z) + 0.12, sh.z); g.rotation.y = sh.yaw - sh.arc / 2 - Math.PI / 2;
  I.scene.add(g); const t0 = performance.now();
  const tick = () => { const k = Math.min(1, (performance.now() - t0) / (m.dur * 1000)); mesh.scale.setScalar(0.2 + 0.8 * k); if (k < 1 && g.parent) requestAnimationFrame(tick); else { I.scene.remove(g); geo.dispose(); mat.dispose(); } };
  requestAnimationFrame(tick);
}
function localMobsFallback() { // server monsters unavailable here: the zone's own monsters, exactly as solo
  if (!G.Z || !isMobZone(G.s.zone)) return;
  clearMobs(true); mobsHere = false;
  G.mpSpawnLocalMobs?.();
}
export function pvpCast(sk, target) {
  if (!fighterOn()) return;
  const tg = target && !target.dead ? (target.kind === 'rplayer' ? target.id : target.srv || 0) : 0;
  if (sk && !sk.id) return;
  if (!sk && !tg) return;                                         // basic attack at a rival: local only
  if (sk && (TARGETED.includes(sk.kind) || (sk.kind === 'dash' && sk.toTarget)) && !tg && ['single', 'chain'].includes(sk.kind)) return; // single-target skill at a rival
  send({ t: 'cast', sk: sk ? sk.id : null, tg, r: r2(G.p.yaw) });
}
export function coloStart() { return status === 'online' && send({ t: 'colo', a: 'start' }); }
export function pvpPot(key) { if (fighterOn()) send({ t: 'pot', k: key }); }
export function onRespawn() { if (fighterOn() || pvp?.dead) send({ t: 'rsp' }); }
function applyMe(m) {
  const p = G.p; if (!p) return;
  pvp = { ...(pvp || {}), ...m, on: !!m.on };
  if (!pvp.on) return;
  if (!p.dead) { p.hp = Math.max(0, (m.hp / (m.mhp || 1)) * p.maxHp); p.mp = Math.max(0, (m.mp / (m.mmp || 1)) * p.maxMp); }
  const n = I.now();
  if (m.st > 0) p.stun = Math.max(p.stun || 0, m.st);
  p.rootT = m.rt > 0 ? n + m.rt : 0; p.silT = m.si > 0 ? n + m.si : 0; p.slowPct = m.sl || 0;
  if (m.dead && !p.dead) G.mpDie?.(pvp.by || 'a player');
}
function onHit(m) {
  if (m.v >= MOB_BASE) { const S = smobs.get(m.v); if (!S) return; const e = S.e; if (m.h != null) e.hp = m.h / 100 * e.maxHp; e.hitT = I.now(); const y = I.entH(e) * 0.8; if (m.m) I.floater(e.pos, 'Miss', 'miss', y); else I.floater(e.pos, (m.c ? '✦' : '') + m.d, m.dot ? 'dot burn' : m.c ? 'crit' : '', y); return; }
  if (m.v === myId) {
    const p = G.p; if (!p) return;
    if (m.m) I.floater(p.pos, 'Dodge', 'miss'); else { I.floater(p.pos, (m.c ? '✦' : '') + '-' + m.d + (m.b ? ' (block)' : ''), 'hurt'); p.hitT = I.now(); p.lastCombat = I.now(); }
    return;
  }
  const R = remotes.get(m.v); if (!R) return;
  if (R.ent) R.ent.hp = m.h;
  R.hp = m.h;
  const y = (R.mesh ? I.heroPlateY(R.mesh) : 3) * 0.8;
  if (m.m) I.floater(R.pos, 'Miss', 'miss', y);
  else I.floater(R.pos, (m.c ? '✦' : '') + m.d, m.dot ? 'dot burn' : m.c ? 'crit' : '', y);
}
// live players as targetable enemies in the Warfront (G.ents entries of kind 'rplayer'; the engine skips their AI)
function syncPvpEnts() {
  const on = pvpActive();
  for (const R of remotes.values()) {
    const want = on && R.visible && !!R.mesh && !(party && party.m.some((x) => x.id === R.id));
    if (want && !R.ent) { R.ent = { kind: 'rplayer', id: R.id, name: R.name, lvl: R.lvl, cls: R.cls, mesh: R.mesh, pos: R.pos, hp: R.hp, maxHp: 100, dead: R.dead, st: { eva: 0, def: 0 }, def: { name: R.name, passive: false }, debuffs: [], anim: { t: 0, atk: 0 }, plate: null }; G.ents.push(R.ent); R.plateDirty = true; }
    if (R.ent) {
      if (!want) { dropEnt(R); continue; }
      R.ent.mesh = R.mesh; R.ent.dead = R.dead; R.ent.hp = R.hp; R.ent.lvl = R.lvl;
    }
  }
}
// gear, points or skills changed inside the live Warfront: once the cloud save has it, the server re-reads it ('rs')
function statWatch() { // real time (game time can be scaled / clamped)
  const s = G.s, sig = JSON.stringify([s.level, s.promo, s.alloc, s.skills, s.hotbar, Object.values(s.equip || {}).map((it) => (it ? it.uid + ':' + (it.plus || 0) : 0)), ['hp1', 'hp2', 'hp3', 'hp4', 'mp1', 'mp2', 'mp3', 'mp4'].map((k) => (G.count ? G.count('cons', k) > 0 : 0))]); // potions: only running out / getting new ones matters
  if (!statSig) statSig = sig;
  if (sig !== statSig) { statSig = sig; statTry = 0; statT = Date.now() + 3000; }
  if (statT && Date.now() >= statT) { statT = 0; send({ t: 'rs' }); stats.rs = (stats.rs || 0) + 1; }
}
function dropEnt(R) { const e = R.ent; if (!e) return; e.dead = true; G.ents = G.ents.filter((x) => x !== e); if (G.target === e) G.target = null; if (G.softTarget === e) G.softTarget = null; R.ent = null; R.plateDirty = true; }
export const ents = () => { const a = []; for (const R of remotes.values()) if (R.visible && R.mesh && !R.ent) a.push(R); return a; }; // for nameplate declutter
export const pickList = () => { const a = []; for (const R of remotes.values()) if (R.visible && R.proxy) a.push(R.proxy); return a; };
export function select(R) { // tap a player: menu; in the live Warfront: target them (the menu stays on chat names)
  if (pvpActive() && R.ent && !R.ent.dead) { G.target = R.ent; G.selNpc = null; return; }
  UI.playerMenu(R, api);
}

function followTick() {
  const R = remotes.get(follow.id);
  if (!R || G.p.dead) { stopFollow(); return; }
  if (follow.started && G.walkTo !== follow.goal) { follow = null; return; } // joystick / tap elsewhere / zone change: stop following
  if (Math.hypot(R.pos.x - G.p.pos.x, R.pos.z - G.p.pos.z) > 5) { G.walkTo = follow.goal; follow.started = true; }
}
function stopFollow() { if (follow && G.walkTo === follow.goal) G.walkTo = null; follow = null; }

// ---------------------------------------------------------------- API for mpui.js and tests
export const api = {
  get status() { return status; }, get myId() { return myId; }, get party() { return party; }, get online() { return onlineN; }, get rtt() { return rtt; },
  remotes, stats,
  chat(ch, m, to) { return send({ t: 'chat', ch, m, ...(to ? { to } : {}) }); },
  invite(n) { return send({ t: 'pinv', n }); },
  accept(fi) { return send({ t: 'pacc', fi }); },
  decline(fi) { return send({ t: 'pdec', fi }); },
  leave() { return send({ t: 'pleave' }); },
  kick(id) { return send({ t: 'pkick', id }); },
  lead(id) { return send({ t: 'plead', id }); },
  // follow-leader hook: walk after a player (same zone) until the joystick is used; the game's walk-to logic does the pathing
  follow(R) { stopFollow(); if (R) { follow = { id: R.id, goal: { kind: 'follow', mpFollow: true, pos: R.pos, name: R.name, dead: false }, started: false }; followTick(); } },
  get following() { return follow ? remotes.get(follow.id)?.name || null : null; },
  findByName(n) { const k = String(n || '').toLowerCase(); for (const R of remotes.values()) if (R.name.toLowerCase() === k) return R; return null; },
  heroLook: () => I?.heroLook, snapshot: (look, mode, w, h) => I?.snapshot?.(look, mode, w, h),
  reconnectNow() { if (ws) { try { ws.close(); } catch {} } else connectSoon(0); },
  _ws: () => ws, // tests
  netDbg: () => ({ quiet: +((performance.now() - lastIn) / 1000).toFixed(1), probeAt, ready: ws?.readyState ?? null, status, retry }), // tests
  get pvp() { return pvp; }, get serverMobs() { return smobs.size; }, get mobsHere() { return mobsHere; }, statDbg: () => ({ sig: statSig.length, statT, statTry }), get warfrontHumans() { return wfN; }, pvpActive,
  bandwidth() { const s = (performance.now() - (stats.t0 || performance.now())) / 1000 || 1; return { inBps: Math.round(stats.bytesIn / s), outBps: Math.round(stats.bytesOut / s), secs: Math.round(s) }; },
};
if (typeof window !== 'undefined') window.__MP = api;
