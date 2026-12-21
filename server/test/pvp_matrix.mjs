// Full live-PvP matches for every class pair (server-authoritative): two scripted fighters with real saves (blue gear
// +5, skills on the bar) fight to the death on the real server code: skills on cooldown, basic attacks, potions.
// Prints winner, time to kill, damage, rejected intents. Usage: node test/pvp_matrix.mjs [level=30] [secs=120]
import { startServer, connect, sleep, closeAll } from './helpers.mjs';
import { save, mockSupa } from './fixtures.mjs';
import * as I from '../../js/items.js';

const LV = +(process.argv[2] || 30), MAX = +(process.argv[3] || 120);
const CLS = ['fighter', 'cleric', 'archer', 'mage'];
async function duel(c1, c2, lv1 = LV, lv2 = LV) {
  const n1 = c1.slice(0, 3) + 'A', n2 = c2.slice(0, 3) + 'B';
  const rows = { ['h_' + n1]: { user: 'u_' + n1, data: save(c1, lv1, { id: 'h_' + n1, name: n1, pot: lv1 >= 28 ? 'hp4' : 'hp3', pots: 5 }) }, ['h_' + n2]: { user: 'u_' + n2, data: save(c2, lv2, { id: 'h_' + n2, name: n2, pot: lv2 >= 28 ? 'hp4' : 'hp3', pots: 5 }) } };
  const supa = mockSupa(rows);
  const srv = await startServer({ supa, log: () => {} });
  const mk = async (n, cls, lv, x) => { const c = await connect(srv, n, { zone: 'warfront', kind: 'pvp', p: [x, 0, 0], hero: { cls, lv } }); const s = rows['h_' + n].data, st = I.computeStats(s); c.sk = I.skillsFor(s, st).filter((k) => k.id && !k.passive && !k.locked); c.st = st; c.cd = {}; c.next = 0; c.pot = 0; c.dmg = 0; c.nope = 0; c.hp = 1; c.dead = false; await c.wait((m) => m.t === 'pvp'); return c; };
  const a = await mk(n1, c1, lv1, 0), b = await mk(n2, c2, lv2, 2.5);
  for (const [me, foe] of [[a, b], [b, a]]) me.ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'hit' && m.a === me.id) me.dmg += m.d; if (m.t === 'nope') me.nope++; if (m.t === 'me' || m.t === 'pvp') me.hp = m.hp / m.mhp; if (m.t === 'died') me.dead = true; });
  const t0 = Date.now(); let winner = null;
  while (Date.now() - t0 < MAX * 1000 && !winner) {
    const t = (Date.now() - t0) / 1000;
    for (const [me, foe] of [[a, b], [b, a]]) {
      if (me.dead) continue;
      const r = Math.atan2(foe === b ? 2.5 : -2.5, 0);
      if (me.hp < 0.4 && t >= me.pot) { me.send({ t: 'pot', k: (me === a ? lv1 : lv2) >= 28 ? 'hp4' : 'hp3' }); me.pot = t + 8.2; }
      const sk = me.sk.find((k) => (me.cd[k.id] || 0) <= t && (k.mult > 0 || k.kind === 'heal' || k.kind === 'shield' || k.kind === 'buff') && (!k.range || k.range >= 2.5 || k.kind === 'aoeSelf'));
      if (sk && t >= (me.gcd || 0)) { me.send({ t: 'cast', sk: sk.id, tg: foe.id, r: me === a ? 1.5708 : -1.5708 }); me.cd[sk.id] = t + sk.cd + 0.05; me.gcd = t + 0.6; }
      else if (t >= me.next) { me.send({ t: 'cast', sk: null, tg: foe.id }); me.next = t + (me.st.atkSpd || 1) + 0.05; }
    }
    if (a.dead || b.dead) winner = a.dead ? b : a;
    await sleep(100);
  }
  const res = { pair: `${c1} Lv${lv1} vs ${c2} Lv${lv2}`, winner: winner ? (winner === a ? c1 : c2) : 'timeout', secs: +((Date.now() - t0) / 1000).toFixed(1), dmg: [a.dmg, b.dmg], hpLeft: [Math.round(a.hp * 100), Math.round(b.hp * 100)], rejected: [a.nope, b.nope], flags: srv.pvp.flags.length };
  await srv.close();
  return res;
}
const pairs = []; for (let i = 0; i < 4; i++) for (let j = i; j < 4; j++) pairs.push([CLS[i], CLS[j]]);
const out = await Promise.all(pairs.map(([x, y]) => duel(x, y)));
out.push(await duel('fighter', 'mage', 44, 20));
console.table(out.map((r) => ({ ...r, dmg: r.dmg.join(' / '), hpLeft: r.hpLeft.join(' / '), rejected: r.rejected.join(' / ') })));
await closeAll(); process.exit(0);
