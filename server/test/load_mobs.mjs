// Load test with shared server monsters: N bot players spread over several field zones (full monster populations),
// walking around and fighting the nearest monster. Measures server CPU / memory / bandwidth.
// Usage: node test/load_mobs.mjs [bots=50] [secs=60] [zones=5]
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { save } from './fixtures.mjs';
import * as D from '../../js/data.js';

const N = +(process.argv[2] || 50), SECS = +(process.argv[3] || 60), NZ = +(process.argv[4] || 5);
const ZONES = ['greenmoor', 'duskwood', 'ashen', 'frostveil', 'stormbreak', 'thornwild', 'glasswind', 'starfall', 'voidscar'].slice(0, NZ);
const PORT = 18000 + Math.floor(Math.random() * 1000), REST = PORT + 1000, TOKEN = 'load-admin';
const cwd = new URL('..', import.meta.url).pathname;
const rest = spawn('node', ['test/mock_rest.mjs', String(REST)], { cwd, stdio: 'ignore' });
const srv = spawn('node', ['src/index.js'], { cwd, env: { ...process.env, PORT, MP_DEV_AUTH: '1', MP_CONN_BURST: '10000', MP_ADMIN_TOKEN: TOKEN, MP_MOBS: '1', SUPABASE_URL: `http://127.0.0.1:${REST}`, SUPABASE_PUBLISHABLE_KEY: 'k' }, stdio: ['ignore', 'ignore', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p) => fetch(`http://127.0.0.1:${PORT}/admin/${p}`, { headers: { Authorization: 'Bearer ' + TOKEN } }).then((r) => r.json());
for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${PORT}/health`); await fetch(`http://127.0.0.1:${REST}/__calls`); break; } catch { await sleep(100); } }
const CLS = ['fighter', 'cleric', 'archer', 'mage'];
const bots = [];
let rx = 0;
for (let i = 0; i < N; i++) {
  const zone = ZONES[i % ZONES.length], Z = D.ZONES[zone], cls = CLS[i % 4], lv = 10 + (i % 20), name = 'Bot' + i;
  const sp = Z.spawns[i % Z.spawns.length];
  await fetch(`http://127.0.0.1:${REST}/__seed`, { method: 'POST', body: JSON.stringify({ id: 'h_' + name, user_id: 'bot' + i, level: lv, data: save(cls, lv, { id: 'h_' + name, name, pots: 50, pot: 'hp2' }) }) });
  const b = { i, zone, x: sp[4] + Math.random() * 10, z: sp[5] + Math.random() * 10, mobs: new Map(), hp: 1, dead: false, next: 0, rx: 0 };
  b.ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  b.ws.on('open', () => b.ws.send(JSON.stringify({ t: 'hello', v: 1, tk: 'dev:bot' + i, h: { id: 'h_' + name, name, cls, lv, look: { style: cls } }, z: zone, k: 'field', p: [b.x, 0, b.z] })));
  b.ws.on('message', (d) => { rx += d.length; b.rx += d.length; const m = JSON.parse(d);
    if (m.t === 'ms') for (const e of m.e) b.mobs.set(e[0], { x: e[1] / 10, z: e[2] / 10, dead: !!(e[5] & 2) });
    if (m.t === 'ml') b.mobs.delete(m.id);
    if (m.t === 'died') b.dead = true; if (m.t === 'pvp' && m.on) b.dead = !!m.dead; });
  bots.push(b); await sleep(5);
}
await sleep(3000);
const s0 = await api('stats'); const t0 = Date.now(); rx = 0;
let kills = 0, tick = 0;
const T = setInterval(() => {
  tick++;
  for (const b of bots) {
    if (b.ws.readyState !== 1) continue;
    if (b.dead) { if (tick % 30 === 0) b.ws.send(JSON.stringify({ t: 'rsp' })); continue; }
    let best = null, bd = 1e9; for (const [id, M] of b.mobs) { if (M.dead) continue; const d = Math.hypot(M.x - b.x, M.z - b.z); if (d < bd) { bd = d; best = [id, M]; } }
    if (best && bd > 2.2) { const [, M] = best; const s = Math.min(0.7, bd - 2); b.x += (M.x - b.x) / bd * s; b.z += (M.z - b.z) / bd * s; b.ws.send(JSON.stringify({ t: 'st', p: [+b.x.toFixed(2), 0, +b.z.toFixed(2)], r: 0, a: 2, h: 100, c: 0 })); }
    else if (best && Date.now() > b.next) { b.next = Date.now() + 1300; b.ws.send(JSON.stringify({ t: 'cast', sk: null, tg: best[0] })); }
    if (tick % 50 === 0 && Math.random() < 0.2) b.ws.send(JSON.stringify({ t: 'pot', k: 'hp2' }));
  }
}, 100);
await sleep(SECS * 1000);
clearInterval(T);
const s1 = await api('stats'), fl = await api('flags'), el = (Date.now() - t0) / 1000;
const per = bots.map((b) => b.rx / el).sort((a, b) => a - b);
const health = await (await fetch(`http://127.0.0.1:${PORT}/health`)).json();
console.log(JSON.stringify({ bots: N, zones: ZONES.length, secs: Math.round(el), online: s1.online,
  serverCpuPct: +(((s1.cpuUserMs + s1.cpuSysMs) - (s0.cpuUserMs + s0.cpuSysMs)) / (el * 1000) * 100).toFixed(1), serverRssMB: s1.rssMB,
  downPerClientKBs: { median: +(per[per.length >> 1] / 1024).toFixed(2), max: +(per[per.length - 1] / 1024).toFixed(2) },
  monstersSimulated: ZONES.reduce((n, z) => n + (D.ZONES[z].spawns || []).reduce((a, s) => a + s[3], 0) + (D.ZONES[z].elites || []).length, 0),
  flagsLogged: fl.flags.length, kicked: s1.kicked }, null, 1));
for (const b of bots) b.ws.close();
srv.kill('SIGTERM'); rest.kill(); process.exit(0);
