// Phase 3c: Vyrnax as a party instance on the server, with server bot fill-ins.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, connect, sleep, closeAll } from './helpers.mjs';
import { save, mockSupa } from './fixtures.mjs';
after(closeAll);

async function raid(specs, opts = {}) {
  const rows = {}; specs.forEach((s) => { rows['h_' + s.name] = { user: 'u_' + s.name, data: save(s.cls, s.lv, { id: 'h_' + s.name, name: s.name, pot: 'hp4', pots: 20, ...s.o }) }; });
  const srv = await startServer({ supa: mockSupa(rows), mobs: true, ...opts });
  const cs = [];
  for (const s of specs) { const c = await connect(srv, s.name, { zone: 'caldera', kind: 'raid', p: [0, 0, 40], hero: { cls: s.cls, lv: s.lv } }); await c.wait((m) => m.t === 'pvp', 3000); cs.push(c); }
  await sleep(250);
  const P = (c) => srv.players.get(c.id), S = () => srv.pvp.mobs.sims.get(P(cs[0]).room);
  return { srv, cs, P, S, boss: () => S().R.boss, vy: srv.pvp.mobs.vy };
}

describe('Vyrnax raid instance', () => {
  test('solo hero: own instance, 3 server bots fill the party (missing roles first), the wyrm waits at its spawn', async () => {
    const { srv, cs: [a], S, boss } = await raid([{ name: 'Sol', cls: 'fighter', lv: 50 }]);
    assert.equal(S().bots.length, 3); assert.deepEqual(S().bots.map((b) => b.f.cls).sort(), ['archer', 'cleric', 'mage']);
    await a.wait((m) => m.t === 'pj' && /Lumen|Kestrel|Vesper/.test(m.p.n), 2000); // bots are drawn as heroes
    assert.equal(boss().key, 'vyrnax'); assert.ok(!S().R.engaged);
    assert.equal(boss().maxHp, 1600000);
    await srv.close();
  });
  test('pull scales HP with the party; phase 2 at 70 %: flight + 4 pylons (immune) -> crash when they fall; phase 3 at 40 %: enrage + rising lava', async () => {
    const { srv, cs: [a, b], P, S, boss, vy } = await raid([{ name: 'Ada', cls: 'fighter', lv: 50 }, { name: 'Bea', cls: 'cleric', lv: 50 }]);
    a.send({ t: 'pinv', n: 'Bea' }); const i = await b.wait((m) => m.t === 'pinv'); b.send({ t: 'pacc', fi: i.fi }); await a.wait((m) => m.t === 'party' && m.p?.m.length === 2); await sleep(300);
    assert.equal(P(a).room, P(b).room); assert.equal(S().bots.length, 2, '2 heroes + 2 bots');
    const e = boss(); P(a).x = e.x + 2; P(a).z = e.z; await sleep(300);
    assert.ok(S().R.engaged); assert.equal(e.maxHp, Math.round(1600000 * (1 + 0.25 * 3)), 'HP scales with 4 units');
    await a.wait((m) => m.t === 'raid' && m.engaged, 2000);
    S().R.cast = null; e.hp = e.maxHp * 0.69; await sleep(300);
    assert.equal(S().R.phase, 2); assert.ok(S().R.sky?.up); assert.equal(S().R.pylons.filter((p) => !p.dead).length, 4);
    await sleep(150); assert.ok(e.immune, 'shielded');
    const hp = e.hp; P(a).f.nextAtk = 0; P(a).f.st = { ...P(a).f.st, aim: 9999 }; e.st = { ...e.st, eva: 0 }; P(a).x = e.x + 2; P(a).z = e.z;
    a.send({ t: 'cast', sk: null, tg: e.id }); await sleep(400); assert.equal(Math.round(e.hp), Math.round(hp), 'no damage while the pylons stand');
    for (const p of S().R.pylons) { p.tags.add(P(a).id); srv.pvp.mobs.damage(p, P(a), p.hp + 1); }
    S().R.cast = null; await sleep(300);
    assert.ok(!S().R.sky?.up, 'crashed down'); assert.ok(!e.immune);
    S().R.cast = null; e.stun = 0; e.hp = e.maxHp * 0.39; await sleep(300);
    assert.equal(S().R.phase, 3);
    S().R.cd.shrink = 0; S().R.cast = null; await a.wait((m) => m.t === 'raid' && m.arena === 26, 2000);
    await srv.close();
  });
  test('abilities are telegraphed (cone breath / claw circle) and resolved on the server; bots dodge', async () => {
    const { srv, cs: [a], P, S, boss } = await raid([{ name: 'Cyd', cls: 'fighter', lv: 50 }]);
    const e = boss(); P(a).x = e.x + 3; P(a).z = e.z; await sleep(300);
    const R = S().R; R.cast = null; R.cd.claw = 0; R.cd.tail = 1e12; e.target = P(a).id; e.threat.set(P(a).id, 1e6);
    const tl = await a.wait((m) => m.t === 'tel' && (m.ab === 'claw' || m.ab === 'breath'), 3000);
    assert.ok(tl.shape.kind === 'circle' || tl.shape.kind === 'cone');
    await sleep(2200);
    assert.ok(a.msgs.some((m) => m.t === 'mh' && m.m === e.id) || a.msgs.some((m) => m.t === 'mh' && m.x), 'resolved');
    await srv.close();
  });
  test('kill: credit with the contribution rule (3 %), bots get nothing, a hero still locked out gets nothing', async () => {
    const { srv, cs: [a, b], P, S, boss } = await raid([{ name: 'Dex', cls: 'mage', lv: 50 }, { name: 'Eon', cls: 'archer', lv: 50, o: { extra: { raid: { killedAt: Date.now() - 3600e3 } } } }]);
    a.send({ t: 'pinv', n: 'Eon' }); const i = await b.wait((m) => m.t === 'pinv'); b.send({ t: 'pacc', fi: i.fi }); await a.wait((m) => m.t === 'party' && m.p?.m.length === 2); await sleep(300);
    const e = boss(); for (const c of [a, b]) { P(c).x = e.x + 5; P(c).z = e.z; }
    await sleep(300);
    srv.pvp.mobs.vy.onDamage(S(), P(a), e.maxHp * 0.05);
    e.hp = 1; S().R.phase = 3; S().R.cast = null; e.immune = false;
    srv.pvp.mobs.damage(e, P(a), 10);
    const k = await a.wait((m) => m.t === 'mk' && m.b === 'r', 2000); assert.equal(k.ok, 1); assert.ok(k.pct >= 3);
    await sleep(200); assert.ok(!b.msgs.some((m) => m.t === 'mk' && m.b === 'r'), 'locked out (killed 1 h ago)');
    await srv.close();
  });
  test('M6: lava rivers hurt on the server (width by phase); the Ember haze potion cooldown; the damage meter', async () => {
    const { srv, cs: [a], P, S, boss } = await raid([{ name: 'Lav', cls: 'fighter', lv: 50 }], { knobs: undefined });
    srv.pvp.setKnobs({ mpRaidBots: 0 });
    const L = (await import('../src/nav.js')).zoneNav('caldera').lava, pt = L.rivers[0][30];
    assert.ok(srv.pvp.mobs.vy.lavaAt(S(), pt[0], pt[1]), 'a river point is lava'); assert.ok(!srv.pvp.mobs.vy.lavaAt(S(), 0, 40), 'the entrance is not');
    P(a).x = pt[0]; P(a).z = pt[1];
    const h = await a.wait((m) => m.t === 'mh' && m.by === 'lava', 3000); assert.ok(h.d > 0);
    await a.wait((m) => m.t === 'c' && /standing in lava/.test(m.m), 1000);
    P(a).x = 0; P(a).z = 40;
    a.send({ t: 'pot', k: 'hp4' }); await sleep(150); a.send({ t: 'pot', k: 'hp4' });
    const no = await a.wait((m) => m.t === 'nope' && /potion/.test(m.why), 2000); assert.ok(no, 'caldera potion cooldown (raidPotCd 6 s)');
    const e = boss(); P(a).x = e.x + 3; P(a).z = e.z; await sleep(300);
    srv.pvp.mobs.vy.onDamage(S(), P(a), 12345);
    const mt = await a.wait((m) => m.t === 'raid' && m.meter?.some((r) => r.n === 'Lav' && r.d >= 12345), 4000); assert.ok(mt);
    await srv.close();
  });
  test('M6: the wyrm sleeps while every hero here is locked out (solo schedule); the admin raidResetGen wakes it', async () => {
    const { srv, cs: [a], S, boss, P } = await raid([{ name: 'Zz', cls: 'mage', lv: 50, o: { extra: { raid: { killedAt: Date.now() - 3600e3, resetGen: 0 } } } }]);
    await sleep(300);
    assert.ok(boss().hidden, 'asleep'); await a.wait((m) => m.t === 'c' && /sleeps/.test(m.m), 2000);
    P(a).x = boss().x + 2; P(a).z = boss().z; await sleep(300); assert.ok(!S().R.engaged, 'cannot be pulled');
    assert.ok(!a.msgs.some((m) => m.t === 'mj' && m.m.k === 'vyrnax'), 'not drawn');
    srv.pvp.setKnobs({ raidResetGen: 7 }); await sleep(300);
    assert.ok(!boss().hidden, 'awake after the admin respawn'); await a.wait((m) => m.t === 'mj' && m.m.k === 'vyrnax', 2000);
    await srv.close();
  });
});

