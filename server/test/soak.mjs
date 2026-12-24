// M7 soak test: 50 bot players for 30 minutes of VIRTUAL time against one in-process server (manual ticks, Date.now
// driven by the test), with a memory-growth check. Bots walk + fight in field zones, run a dungeon, Vyrnax and the
// Sunken Colosseum (server bots fill their parties), chat, party up / leave, hop zones and drop + reconnect. Every 5
// virtual minutes: heap after GC, map sizes (players, rooms, sims, monsters, timers, chat history), CPU per tick.
// Usage: node --expose-gc test/soak.mjs [bots=50] [minutes=30]
import WebSocket from 'ws';
import { createMpServer } from '../src/server.js';
import { save, mockSupa } from './fixtures.mjs';
import * as D from '../../js/data.js';

const N = +(process.argv[2] || 50), MIN = +(process.argv[3] || 30), STEP = 100;
let VT = Date.UTC(2026, 11, 21, 18, 0, 0); const realNow = Date.now; Date.now = () => VT; // the virtual clock (server + buckets)
const STORY = { m3b: 1, m5c: 1, m7b: 1, c5_6: 1, c6_5: 1, c7_7: 1 };
const CLS = ['fighter', 'cleric', 'archer', 'mage'];
// roles: 24 field, 8 dungeon, 6 Vyrnax, 6 Colosseum, 6 town (chat + parties)
const plan = (i) => (i < 24 ? ['field', ['greenmoor', 'duskwood', 'ashen'][i % 3], 15 + (i % 15)] : i < 32 ? ['dungeon', 'barrow', 14] : i < 38 ? ['raid', 'caldera', 50] : i < 44 ? ['raid', 'colosseum', 60] : ['town', 'town', 20]);
const rows = {};
for (let i = 0; i < N; i++) { const [, , lv] = plan(i), cls = CLS[i % 4]; rows['h_S' + i] = { user: 'u_S' + i, data: save(cls, lv, { id: 'h_S' + i, name: 'S' + i, pots: 200, pot: lv >= 50 ? 'hp4' : 'hp2', extra: { quests: { done: STORY } } }) }; }
const srv = createMpServer({ devAuth: true, adminToken: 'soak', log: () => {}, supa: mockSupa(rows), mobs: true, manualTick: true, connBurst: 1e6, connRate: 1e6, graceMs: 20e3 });
const port = await srv.listen(0, '127.0.0.1');
const flush = () => new Promise((r) => setImmediate(r));
const bots = [];
let rx = 0;
function connect(b) {
  const [kind, zone, lv] = plan(b.i), cls = CLS[b.i % 4];
  b.zone = zone; b.kind = kind; b.mobs = new Map(); b.dead = false;
  const Z = D.ZONES[zone], sp = kind === 'field' ? Z.spawns[b.i % Z.spawns.length] : null;
  if (sp) { b.x = sp[4]; b.z = sp[5]; } else if (zone === 'caldera') { b.x = 0; b.z = 30; } else if (zone === 'colosseum') { b.x = 0; b.z = 30; } else if (kind === 'dungeon') { b.x = Z.rooms[0][0]; b.z = Z.rooms[0][1]; } else { b.x = (b.i % 10) * 2; b.z = 0; }
  b.ws = new WebSocket(`ws://127.0.0.1:${port}`);
  b.ws.on('open', () => b.ws.send(JSON.stringify({ t: 'hello', v: 1, tk: 'dev:u_S' + b.i, h: { id: 'h_S' + b.i, name: 'S' + b.i, cls, lv, look: { style: cls } }, z: zone, k: kind, p: [b.x, 0, b.z] })));
  b.ws.on('message', (d) => { rx += d.length; const m = JSON.parse(d);
    if (m.t === 'welcome') b.id = m.id;
    if (m.t === 'ms') for (const e of m.e) b.mobs.set(e[0], { x: e[1] / 10, z: e[2] / 10, dead: !!(e[5] & 2) });
    if (m.t === 'ml') b.mobs.delete(m.id);
    if (m.t === 'died') b.dead = true; if ((m.t === 'pvp' || m.t === 'me') && m.on !== 0 && m.dead === 0) b.dead = false;
    if (m.t === 'pinv') b.ws.send(JSON.stringify({ t: 'pacc', fi: m.fi })); });
  b.ws.on('error', () => {});
}
for (let i = 0; i < N; i++) { const b = { i, t: 0 }; bots.push(b); connect(b); }
for (let k = 0; k < 200; k++) { await flush(); if (bots.every((b) => b.id)) break; await new Promise((r) => setTimeout(r, 10)); }
const send = (b, m) => { if (b.ws.readyState === 1) b.ws.send(JSON.stringify(m)); };
const samples = []; let tickCpu = 0, ticks = 0, actions = { st: 0, cast: 0, chat: 0, zone: 0, party: 0, drop: 0, colo: 0, rsp: 0 };
function mem(label) {
  global.gc?.(); const m = process.memoryUsage();
  const sims = srv.pvp.mobs.sims; let mobs = 0; for (const S of sims.values()) mobs += S.mobs.length;
  const o = { label, heapMB: +(m.heapUsed / 1048576).toFixed(1), rssMB: Math.round(m.rss / 1048576), players: srv.players.size, rooms: srv.rooms.size, sims: sims.size, mobs, byId: srv.pvp.mobs.byId.size, timers: srv.pvp.timersN, cpuMsPerTick: ticks ? +(tickCpu / ticks).toFixed(2) : 0 };
  samples.push(o); console.log(JSON.stringify(o)); tickCpu = 0; ticks = 0;
}
const total = MIN * 60 * 1000 / STEP;
mem('start');
for (let s = 1; s <= total; s++) {
  VT += STEP;
  const vsec = (s * STEP) / 1000;
  for (const b of bots) {
    if (!b.ws || b.ws.readyState !== 1) continue;
    if (b.dead) { if (Math.random() < 0.02) { send(b, { t: 'rsp' }); actions.rsp++; } continue; }
    // movement: toward the nearest live monster (fighters) or a wander point, 10 Hz
    let tg = null, bd = 1e9; for (const [id, M] of b.mobs) { if (M.dead) continue; const d = Math.hypot(M.x - b.x, M.z - b.z); if (d < bd) { bd = d; tg = { id, ...M }; } }
    if (b.zone === 'colosseum' || b.zone === 'caldera') { /* raid heroes stand near the action */ if (tg && bd > 3) { b.x += (tg.x - b.x) / bd * 0.5; b.z += (tg.z - b.z) / bd * 0.5; } }
    else if (tg && bd > 2.5 && bd < 40) { b.x += (tg.x - b.x) / bd * 0.55; b.z += (tg.z - b.z) / bd * 0.55; }
    else { b.x += Math.sin(vsec / 7 + b.i) * 0.3; b.z += Math.cos(vsec / 9 + b.i) * 0.3; }
    send(b, { t: 'st', p: [+b.x.toFixed(2), 0, +b.z.toFixed(2)], r: 0, a: 1, h: 100, c: 0 }); actions.st++;
    if (tg && bd < 4 && s % 10 === b.i % 10) { send(b, { t: 'cast', sk: null, tg: tg.id, r: 0 }); actions.cast++; }
  }
  // slower, randomised activity (per virtual second)
  if (s % 10 === 0) for (const b of bots) {
    if (!b.ws || b.ws.readyState !== 1) continue;
    const r = Math.random();
    if (b.kind === 'town' && r < 0.05) { send(b, { t: 'chat', ch: Math.random() < 0.5 ? 'w' : 'z', m: 'soak ' + s }); actions.chat++; }
    if (b.kind === 'town' && r > 0.995) { send(b, { t: 'pinv', n: 'S' + (44 + ((b.i + 1) % 6)) }); actions.party++; }
    if (b.kind === 'town' && r > 0.98 && r < 0.985) { send(b, { t: 'pleave' }); actions.party++; }
    if (b.zone === 'colosseum' && r < 0.01) { send(b, { t: 'colo', a: 'start' }); actions.colo++; }
    if (b.kind === 'field' && r < 0.0015) { const z = ['greenmoor', 'duskwood', 'ashen'][Math.floor(Math.random() * 3)]; b.zone = z; b.mobs.clear(); const sp = D.ZONES[z].spawns[0]; b.x = sp[4]; b.z = sp[5]; send(b, { t: 'zone', z, k: 'field', p: [b.x, 0, b.z] }); actions.zone++; }
    if (r > 0.9993) { b.ws.terminate(); actions.drop++; setTimeout(() => connect(b), 5 + Math.random() * 50); } // network drop + reconnect (resume)
  }
  const c0 = process.cpuUsage(); srv.step(); const c1 = process.cpuUsage(c0); tickCpu += (c1.user + c1.system) / 1000; ticks++;
  if (s % 50 === 0) srv.pingStep(); // keep-alive every 5 virtual s (bots answer pings)
  await flush(); await flush();
  if (s % (5 * 600) === 0 || s === total) mem(`${s * STEP / 60000} min`);
}
const st = await (await fetch(`http://127.0.0.1:${port}/admin/stats`, { headers: { Authorization: 'Bearer soak' } })).json();
const inst = await (await fetch(`http://127.0.0.1:${port}/admin/instances`, { headers: { Authorization: 'Bearer soak' } })).json();
console.log(JSON.stringify({ actions, kicked: st.kicked, dropped: st.dropped, dropWhy: st.dropWhy, peak: st.peak, resumes: st.resumes, rxMB: +(rx / 1048576).toFixed(1), instances: inst.instances.map((o) => `${o.room}:${o.players.length}h/${o.bots.length}b/${o.mobs ? o.mobs.alive : '-'}`).join(' ') }));
// growth check: heap at the end vs after warm-up (10 min), allow 15 % (+ 8 MB slack for GC noise)
const warm = samples.find((x) => x.label === '10 min') || samples[1], end = samples[samples.length - 1];
const ok = end.heapMB <= warm.heapMB * 1.15 + 8 && end.byId === end.mobs && end.timers < 2000;
console.log(ok ? `SOAK OK: heap ${warm.heapMB} -> ${end.heapMB} MB, ${end.players} players, ${end.sims} instances` : `SOAK FAIL: heap ${warm.heapMB} -> ${end.heapMB} MB, byId ${end.byId} vs mobs ${end.mobs}, timers ${end.timers}`);
Date.now = realNow;
for (const b of bots) try { b.ws.terminate(); } catch {}
await srv.close(); process.exit(ok ? 0 : 1);
