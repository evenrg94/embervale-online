import WebSocket from 'ws';
import { createMpServer } from '../src/server.js';

const live = new Set(), socks = new Set();
export async function closeAll() { for (const w of socks) try { w.terminate(); } catch {} for (const s of live) await s.close().catch(() => {}); }
export async function startServer(opts = {}) {
  const logs = [];
  const srv = createMpServer({ devAuth: true, adminToken: 'test-admin-token', log: (ev, o) => logs.push({ ev, ...o }), graceMs: 1500, ...opts });
  const port = await srv.listen(0, '127.0.0.1');
  live.add(srv); srv.port = port; srv.url = `ws://127.0.0.1:${port}`; srv.logs = logs;
  return srv;
}
export const hero = (name, o = {}) => ({ id: 'h_' + name, name, cls: o.cls || 'fighter', lv: o.lv || 10, promo: 0, look: { style: o.cls || 'fighter', top: 13640234, gear: { weapon: { tier: 2, plus: 7, wtype: 'sword' } } }, ...o });

// a test client: collects messages, helpers to wait for a predicate
export async function connect(srv, name, o = {}) {
  const ws = new WebSocket(srv.url); socks.add(ws);
  const c = { ws, name, msgs: [], waiters: [], closed: null };
  ws.on('message', (d) => { const m = JSON.parse(d.toString()); c.msgs.push(m); for (const w of [...c.waiters]) if (w.f(m)) { c.waiters.splice(c.waiters.indexOf(w), 1); w.ok(m); } });
  ws.on('close', (code, r) => { c.closed = { code, r: r.toString() }; for (const w of c.waiters) w.ok(null); });
  await new Promise((ok, bad) => { ws.once('open', ok); ws.once('error', bad); });
  c.send = (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  c.wait = (f, ms = 2000) => { const hit = c.msgs.find(f); if (hit) return Promise.resolve(hit); return new Promise((ok, bad) => { const w = { f, ok }; c.waiters.push(w); setTimeout(() => { const i = c.waiters.indexOf(w); if (i >= 0) { c.waiters.splice(i, 1); bad(new Error(`${name}: timeout waiting`)); } }, ms); }); };
  c.next = (f, ms) => { c.msgs = []; return c.wait(f, ms); };
  c.close = () => new Promise((ok) => { if (ws.readyState === 3) return ok(); ws.once('close', ok); ws.close(); });
  if (o.hello !== false) {
    c.send({ t: 'hello', v: 1, tk: o.tk || 'dev:u_' + name, h: o.h || hero(name, o.hero), z: o.zone || 'town', k: o.kind || 'town', p: o.p || [0, 0, 0] });
    if (o.expectWelcome !== false) c.welcome = await c.wait((m) => m.t === 'welcome' || m.t === 'kick');
    c.id = c.welcome?.id;
  }
  return c;
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const seen = (c, id) => c.msgs.some((m) => m.t === 's' && m.e.some((e) => e[0] === id));
