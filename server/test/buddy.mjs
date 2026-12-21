// A scripted party buddy for the demo video: greets, accepts the invite, follows the inviter, chats. Dev auth only.
// Usage: node test/buddy.mjs ws://localhost:8787 Brom mage x z
import WebSocket from 'ws';
const [url, name = 'Brom', cls = 'mage', x0 = 0, z0 = 0] = process.argv.slice(2);
const ws = new WebSocket(url);
let me = { x: +x0, z: +z0, yaw: 0 }, lead = null, leadId = 0, ac = 0, t = 0, following = false;
const look = { style: cls, top: 0x3a1a6a, pants: 0x2a1a3a, boots: 0x3a2a1a, trim: 0xe0b25a, weapon: 'staff', weaponColor: 0x9a7ae0, weaponGlow: 0xc84aff, tier: 3, seed: 7, hair: 0x1a1420, hairStyle: 'long', gender: 'm', cape: 0x3a1a6a, wtype: 'staff', promo: 1,
  gear: { weapon: { set: -1, tier: 5, lvl: 28, rarity: 'blue', plus: 8, wtype: 'staff' }, top: { set: 1, tier: 4, lvl: 27, rarity: 'blue', plus: 6 }, helmet: { set: 1, tier: 4, lvl: 27, rarity: 'blue', plus: 6 }, pants: { set: 1, tier: 4, lvl: 27, rarity: 'blue', plus: 6 } } };
const send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const say = (ch, m, d) => setTimeout(() => send({ t: 'chat', ch, m }), d);
ws.on('open', () => send({ t: 'hello', v: 1, tk: 'dev:buddy_' + name, h: { id: 'bud', name, cls, lv: 28, promo: 1, look }, z: 'town', k: 'town', p: [me.x, 0, me.z] }));
ws.on('message', (d) => {
  const m = JSON.parse(d);
  if (m.t === 'welcome') say('z', 'hey! anyone up for the Duskwood quests?', 2500);
  if (m.t === 'pj' && !leadId) leadId = m.p.id;
  if (m.t === 's') for (const e of m.e) if (e[0] === leadId) lead = { x: e[1] / 10, z: e[3] / 10 };
  if (m.t === 'c' && m.ch === 'z' && /sure/i.test(m.m)) say('z', 'great, invite me!', 1200);
  if (m.t === 'pinv') setTimeout(() => { send({ t: 'pacc', fi: m.fi }); say('p', 'joined! following you', 1500); following = true; }, 1500);
  if (m.t === 'c' && m.ch === 'p' && /hunt/i.test(m.m)) say('p', 'lead the way 🗡️', 1500);
});
setInterval(() => {
  t++;
  let moving = false;
  if (following && lead) { const dx = lead.x - me.x, dz = lead.z - me.z, d = Math.hypot(dx, dz); if (d > 3.2) { const s = Math.min(d - 3, 0.75); me.x += dx / d * s; me.z += dz / d * s; me.yaw = Math.atan2(dx, dz); moving = true; } }
  if (!moving && t % 5) return;
  send({ t: 'st', p: [+me.x.toFixed(2), 0, +me.z.toFixed(2)], r: +me.yaw.toFixed(2), a: moving ? 2 : 0, h: 100, c: ac });
}, 100);
setTimeout(() => process.exit(0), 120e3);
