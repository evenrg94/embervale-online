// Phase 3a: shared server monsters in field zones.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, connect, sleep, closeAll } from './helpers.mjs';
import { save, mockSupa } from './fixtures.mjs';
after(closeAll);

async function field(specs, opts = {}) {
  const rows = {}; specs.forEach((s) => { rows['h_' + s.name] = { user: 'u_' + s.name, data: save(s.cls, s.lv, { id: 'h_' + s.name, name: s.name, ...s.o }) }; });
  const srv = await startServer({ supa: mockSupa(rows), mobs: true, ...opts });
  const cs = [];
  for (const s of specs) { const c = await connect(srv, s.name, { zone: s.zone || 'greenmoor', kind: 'field', p: s.p || [10, 0, -50], hero: { cls: s.cls, lv: s.lv } }); await c.wait((m) => m.t === 'pvp', 3000); cs.push(c); }
  return { srv, cs, P: (c) => srv.players.get(c.id), mobs: srv.pvp.mobs };
}
const nearestMob = (srv, P, f = () => true) => srv.pvp.mobs.inZone(P.zone).filter((M) => !M.dead && f(M)).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];

describe('server monsters (field zones)', () => {
  test('zone wakes up: full population, fighter in PvE mode, snapshots of nearby monsters only', async () => {
    const { srv, cs: [a], P } = await field([{ name: 'Ada', cls: 'fighter', lv: 8 }]);
    const zr = a.msgs.find((m) => m.t === 'welcome'); assert.equal(zr.mobs, 1);
    assert.equal(a.msgs.find((m) => m.t === 'pvp').mode, 'pve');
    assert.equal(P(a).f.mode, 'pve');
    assert.equal(srv.pvp.mobs.inZone('greenmoor').length, 9 + 9 + 10 + 10 + 5 + 10 + 7 + 6 + 7 + 5 - 3 + 3); // spawns + 3 elites
    const mj = await a.wait((m) => m.t === 'mj', 2000); assert.ok(mj.m.k);
    await a.wait((m) => m.t === 'ms', 2000);
    const ids = new Set(a.msgs.filter((m) => m.t === 'mj').map((m) => m.m.id));
    for (const id of ids) { const M = srv.pvp.mobs.get(id); assert.ok(Math.hypot(M.x - 10, M.z + 50) < 160, 'only monsters within 150 m'); }
    await srv.close();
  });
  test('hit a monster (server damage), it aggroes, kill credit to damagers + party share; non-party bystander gets nothing', async () => {
    const { srv, cs: [a, b, c, d], P } = await field([{ name: 'Bo', cls: 'fighter', lv: 8 }, { name: 'Cy', cls: 'mage', lv: 8 }, { name: 'Di', cls: 'cleric', lv: 8 }, { name: 'Ed', cls: 'archer', lv: 8 }]);
    a.send({ t: 'pinv', n: 'Di' }); const i = await c.wait((m) => m.t === 'pinv'); c.send({ t: 'pacc', fi: i.fi }); await a.wait((m) => m.t === 'party' && m.p?.m.length === 2);
    const M = nearestMob(srv, P(a), (M) => M.key === 'imp');
    for (const x of [a, b, c, d]) { const Q = P(x); Q.x = M.x + 1.5; Q.z = M.z; }
    Object.assign(M, { target: 0, aggroPt: null, returning: false, home: { x: M.x, z: M.z, r: 10 } }); M.threat.clear(); // fresh (an earlier aggro from the spawn point would leash)
    M.st = { ...M.st, eva: 0 }; P(a).f.st = { ...P(a).f.st, aim: 9999 }; P(b).f.st = { ...P(b).f.st, aim: 9999 };
    const hp0 = M.hp;
    const swing = async (c, until) => { for (let i = 0; i < 20 && !until(); i++) { P(c).f.nextAtk = 0; c.send({ t: 'cast', sk: null, tg: M.id }); await sleep(300); } }; // hit chance caps at 95 %
    await swing(a, () => M.hp < hp0);
    assert.ok(M.hp < hp0); assert.ok(M.threat.has(P(a).id) || M.target === P(a).id || M.tags.has(P(a).id) || M.dead, 'the monster turns on its attacker');
    await swing(b, () => b.msgs.some((m) => m.t === 'hit' && m.a === P(b).id && m.d > 0));
    M.hp = 1; await swing(a, () => M.dead);
    const ka = await a.wait((m) => m.t === 'mk' && m.id === M.id, 2000); assert.equal(ka.share, 1); assert.equal(ka.k, 'imp');
    const kb = await b.wait((m) => m.t === 'mk' && m.id === M.id, 2000); assert.equal(kb.share, 1, 'second damager also credited');
    const kc = await c.wait((m) => m.t === 'mk' && m.id === M.id, 2000); assert.equal(kc.share, 0.5, 'party member: party share');
    await sleep(200); assert.ok(!d.msgs.some((m) => m.t === 'mk'), 'bystander: no credit');
    assert.ok(M.dead && M.respawnAt > Date.now() / 1000);
    M.respawnAt = Date.now() / 1000; await sleep(250); assert.ok(!M.dead && M.hp === M.maxHp, 'respawned');
    await srv.close();
  });
  test('aggressive monsters attack players (server hits, HP pushed), out-of-range and forged hits refused', async () => {
    const { srv, cs: [a], P } = await field([{ name: 'Flo', cls: 'mage', lv: 3 }]);
    const M = nearestMob(srv, P(a), (M) => M.key === 'imp');
    M.atkT = 0; M.st = { ...M.st, aim: 9999 }; P(a).f.st = { ...P(a).f.st, eva: 0, block: 0 };
    P(a).x = M.x + 1; P(a).z = M.z;
    const hp0 = P(a).f.hp;
    const mh = await a.wait((m) => m.t === 'mh' && m.d > 0, 4000); assert.equal(mh.m, M.id);
    assert.ok(P(a).f.hp < hp0); await a.wait((m) => m.t === 'me' && m.hp < hp0, 2000);
    P(a).x = M.x + 40; P(a).f.nextAtk = 0;
    a.send({ t: 'cast', sk: null, tg: M.id, d: 1e9 }); await a.wait((m) => m.t === 'nope' && m.why === 'range', 2000);
    assert.ok(srv.pvp.flags.some((f) => f.kind === 'forged') && srv.pvp.flags.some((f) => f.kind === 'range'));
    await srv.close();
  });
  test('elite slam: telegraph first, then damage inside the circle only', async () => {
    const { srv, cs: [a, b], P } = await field([{ name: 'Gil', cls: 'fighter', lv: 10 }, { name: 'Hob', cls: 'fighter', lv: 10 }]);
    const M = srv.pvp.mobs.inZone('greenmoor').find((M) => M.key === 'oldtusk');
    P(a).x = M.x + 2; P(a).z = M.z; P(b).x = M.x + 7; P(b).z = M.z;
    M.target = P(a).id; M.threat.set(P(a).id, 10); M.eliteT = 0; M.atkT = 99;
    const tel = await a.wait((m) => m.t === 'tel' && m.m === M.id, 3000); assert.equal(tel.r, 4.5); assert.equal(tel.ab, 'eslam');
    await sleep(1600);
    assert.ok(a.msgs.some((m) => m.t === 'mh' && m.m === M.id && m.v === P(a).id), 'inside: hit');
    assert.ok(!b.msgs.some((m) => m.t === 'mh' && m.v === P(b).id), 'outside: safe');
    await srv.close();
  });
  test('empty zones go to sleep; monsters are not simulated without players', async () => {
    const { srv, cs: [a], P } = await field([{ name: 'Ivo', cls: 'fighter', lv: 5 }], { knobs: { mpMobIdleSecs: 0.3 } });
    a.send({ t: 'zone', z: 'town', k: 'town', p: [0, 0, 0] }); await sleep(800);
    assert.equal(srv.pvp.mobs.sims.size, 0);
    await srv.close();
  });
});
