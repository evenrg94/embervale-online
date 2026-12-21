// Walking bot players around a point (for client fps / visual tests). Dev auth only.
// Usage: node test/bots.mjs ws://localhost:8787 20 60 [cx=0] [cz=0] [zone=town] [radius=14]
import WebSocket from 'ws';
const [url, n = 20, secs = 60, cx = 0, cz = 0, zone = 'town', R = 14] = process.argv.slice(2);
const CLS = ['fighter', 'cleric', 'archer', 'mage'], WT = { fighter: 'greataxe', cleric: 'mace', archer: 'bow', mage: 'staff' };
const COL = [0xd02a2a, 0x2a5aa8, 0x2fa84a, 0x8a3ad8, 0xe0b25a];
const bots = [];
for (let i = 0; i < +n; i++) {
  const cls = CLS[i % 4], ws = new WebSocket(url);
  const b = { ws, a: (i / n) * 6.283, r: 5 + (i % 4) * (+R / 4), spd: 0.25 + (i % 3) * 0.08, t: 0 };
  const look = { style: cls, top: COL[i % 5], pants: 0x4a3a2a, boots: 0x3a2a1a, trim: 0xf2c040, weapon: { fighter: 'sword', cleric: 'mace', archer: 'bow', mage: 'staff' }[cls], weaponColor: 0xd0d8e0, weaponGlow: i % 3 ? null : 0xc84aff, tier: (i % 3) + 1, seed: i, hair: [0xd8322a, 0xf0c850, 0x1a1420, 0x8a4ad8][i % 4], hairStyle: ['spiky', 'long', 'pony', 'twin'][i % 4], gender: i % 2 ? 'f' : 'm', armor: cls === 'fighter' ? 'heavy' : null, cape: i % 2 ? 0x8a1a1a : null, wtype: WT[cls], promo: i % 2,
    gear: { weapon: { set: -1, tier: 3, lvl: 30, rarity: ['green', 'blue', 'orange'][i % 3], plus: (i * 3) % 11, wtype: WT[cls] }, top: { set: i % 3, tier: 3, lvl: 28, rarity: 'blue', plus: 5 }, helmet: i % 2 ? { set: 1, tier: 3, lvl: 28, rarity: 'blue', plus: 5 } : null } };
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', v: 1, tk: 'dev:walker' + i, h: { id: 'w' + i, name: ['Kira', 'Thane', 'Lyra', 'Orin', 'Sable', 'Vex', 'Mira', 'Dax'][i % 8] + (i >= 8 ? i : ''), cls, lv: 12 + (i * 7) % 40, promo: i % 2, look, mount: 'emberhorse' }, z: zone, k: 'field', p: [+cx, 0, +cz] })));
  ws.on('error', () => {});
  bots.push(b);
}
let k = 0;
const T = setInterval(() => {
  k++;
  for (const b of bots) {
    if (b.ws.readyState !== 1) continue;
    b.a += b.spd * 0.1 / (b.r / 6);
    const x = +cx + Math.cos(b.a) * b.r, z = +cz + Math.sin(b.a) * b.r, yaw = Math.atan2(-Math.sin(b.a), Math.cos(b.a));
    const atk = k % 40 === bots.indexOf(b) % 40;
    b.ws.send(JSON.stringify({ t: 'st', p: [+x.toFixed(2), 0, +z.toFixed(2)], r: +yaw.toFixed(2), a: atk ? 3 : 1, h: 100, c: Math.floor(k / 40) & 255 }));
  }
}, 100);
setTimeout(() => { clearInterval(T); bots.forEach((b) => b.ws.close()); setTimeout(() => process.exit(0), 300); }, +secs * 1000);
