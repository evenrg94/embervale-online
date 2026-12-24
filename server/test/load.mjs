// Headless load test: N bot players (dev auth) walking around one zone at 10 Hz, chatting now and then.
// Measures server CPU (via /admin/stats), memory, and bytes per client per second.
// Usage: node test/load.mjs [bots=50] [secs=60] [zones=1]   (starts its own server with MP_DEV_AUTH=1 on a free port)
import { spawn } from 'node:child_process';
import WebSocket from 'ws';

const N = +(process.argv[2] || 50), SECS = +(process.argv[3] || 60), ZONES = +(process.argv[4] || 1);
const PORT = 18000 + Math.floor(Math.random() * 1000), TOKEN = 'load-admin';
const srv = spawn('node', ['src/index.js'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, PORT, MP_DEV_AUTH: '1', MP_CONN_BURST: '10000', MP_ADMIN_TOKEN: TOKEN }, stdio: ['ignore', 'ignore', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p) => fetch(`http://127.0.0.1:${PORT}/admin/${p}`, { headers: { Authorization: 'Bearer ' + TOKEN } }).then((r) => r.json());
for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${PORT}/health`); break; } catch { await sleep(100); } }

const look = { style: 'fighter', top: 13640234, pants: 4864554, boots: 3812906, trim: 15908928, weapon: 'sword', weaponColor: 13686992, tier: 2, seed: 4, hair: 15779920, hairStyle: 'spiky', gender: 'f', cape: 9050650, gear: { weapon: { set: -1, tier: 3, lvl: 30, rarity: 'blue', plus: 7, wtype: 'greataxe' }, helmet: { set: 1, tier: 3, lvl: 28, rarity: 'blue', plus: 5 }, top: { set: 1, tier: 3, lvl: 28, rarity: 'blue', plus: 5 }, pants: null, boots: null, offhand: null }, promo: 1, wtype: 'greataxe' };
const bots = [];
let recvBytes = 0, sentBytes = 0;
for (let i = 0; i < N; i++) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  const b = { ws, i, x: Math.random() * 80 - 40, z: Math.random() * 80 - 40, a: Math.random() * 6.28, rx: 0, tx: 0, seen: new Set() };
  ws.on('open', () => { const m = JSON.stringify({ t: 'hello', v: 1, tk: 'dev:bot' + i, h: { id: 'b' + i, name: 'Bot' + i, cls: ['fighter', 'cleric', 'archer', 'mage'][i % 4], lv: 10 + (i % 40), look }, z: 'z' + (i % ZONES), k: 'field', p: [b.x, 0, b.z] }); ws.send(m); });
  ws.on('message', (d) => { b.rx += d.length; recvBytes += d.length; const m = JSON.parse(d); if (m.t === 'pj') b.seen.add(m.p.id); });
  bots.push(b);
  await sleep(10);
}
await sleep(1000);
const s0 = await api('stats'); const t0 = Date.now(); recvBytes = 0; sentBytes = 0; bots.forEach((b) => { b.rx = 0; });
let tick = 0;
const timer = setInterval(() => {
  tick++;
  for (const b of bots) {
    if (b.ws.readyState !== 1) continue;
    const moving = (b.i + Math.floor(tick / 50)) % 5 !== 0; // 80% of bots moving at any time
    if (moving) { b.a += (Math.random() - 0.5) * 0.4; b.x = Math.max(-70, Math.min(70, b.x + Math.sin(b.a) * 0.7)); b.z = Math.max(-70, Math.min(70, b.z + Math.cos(b.a) * 0.7)); }
    if (!moving && tick % 10) continue;
    const m = JSON.stringify({ t: 'st', p: [+b.x.toFixed(2), 0, +b.z.toFixed(2)], r: +b.a.toFixed(2), v: [7, 0], a: moving ? 2 : 0, h: 100, c: 0 });
    b.ws.send(m); sentBytes += m.length;
    if (Math.random() < 0.002) { const c = JSON.stringify({ t: 'chat', ch: 'z', m: 'hello from bot ' + b.i }); b.ws.send(c); sentBytes += c.length; }
  }
}, 100);
await sleep(SECS * 1000);
clearInterval(timer);
const s1 = await api('stats'); const el = (Date.now() - t0) / 1000;
const cpuMs = (s1.cpuUserMs + s1.cpuSysMs) - (s0.cpuUserMs + s0.cpuSysMs);
const per = bots.map((b) => b.rx / el).sort((a, b) => a - b);
const r = {
  bots: N, zones: ZONES, secs: Math.round(el), online: s1.online,
  serverCpuPct: +(cpuMs / (el * 1000) * 100).toFixed(1), serverRssMB: s1.rssMB,
  downPerClientKBs: { median: +(per[per.length >> 1] / 1024).toFixed(2), max: +(per[per.length - 1] / 1024).toFixed(2) },
  upPerClientKBs: +((sentBytes / N / el) / 1024).toFixed(2),
  serverOutMBperHour: +((s1.bytesOut - s0.bytesOut) / el * 3600 / 1048576).toFixed(1),
  avgPlayersSeen: +(bots.reduce((n, b) => n + b.seen.size, 0) / N).toFixed(1),
  kicked: s1.kicked, dropped: s1.dropped,
};
console.log(JSON.stringify(r, null, 1));
for (const b of bots) b.ws.close();
srv.kill('SIGTERM');
process.exit(0);
