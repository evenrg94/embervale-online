// M7: launch hardening — reconnect grace inside live raids, the admin instances / per-player anomaly views, restart.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, connect, sleep, closeAll } from './helpers.mjs';
import { save, mockSupa } from './fixtures.mjs';
after(closeAll);
const rowsOf = (specs) => Object.fromEntries(specs.map((s) => ['h_' + s.name, { user: 'u_' + s.name, data: save(s.cls, s.lv, { id: 'h_' + s.name, name: s.name, pot: 'hp4', pots: 20 }) }]));
const api = (srv, p, body) => fetch(`http://127.0.0.1:${srv.port}/admin/${p}`, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer test-admin-token', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async (r) => ({ code: r.status, j: await r.json() }));

describe('launch hardening', () => {
  test('a blip mid-gauntlet: the run waits (frozen, bots kept), the hero resumes the same instance and run', async () => {
    const srv = await startServer({ supa: mockSupa(rowsOf([{ name: 'Ivy', cls: 'fighter', lv: 60 }])), mobs: true, graceMs: 60e3 });
    let a = await connect(srv, 'Ivy', { zone: 'colosseum', kind: 'raid', p: [0, 0, 12], hero: { cls: 'fighter', lv: 60 } });
    await a.wait((m) => m.t === 'colo' && m.ev === 'start', 4000);
    const P = srv.players.get(a.id), room = P.room, S = srv.pvp.mobs.sims.get(room);
    srv.pvp.mobs.co.skip(S); await a.wait((m) => m.t === 'colo' && m.ev === 'stage', 3000);
    const hp = S.C.mobs.map((m) => m.hp), t0 = S.C.t;
    a.ws.terminate(); await sleep(2500); // the phone lost its network
    assert.ok(S.C.active, 'run still on'); assert.equal(S.bots.length, 3, 'bots kept'); assert.ok(S.C.t - t0 < 0.5, 'frozen while nobody is here');
    assert.deepEqual(S.C.mobs.map((m) => m.hp), hp, 'champions wait');
    a = await connect(srv, 'Ivy', { zone: 'colosseum', kind: 'raid', p: [0, 0, 0], hero: { cls: 'fighter', lv: 60 } });
    assert.equal(a.welcome.resumed, true); assert.equal(a.id, P.id);
    await a.wait((m) => m.t === 'pvp' && m.on, 3000);
    assert.equal(srv.players.get(a.id).room, room, 'same instance'); assert.ok(S.C.active);
    const st = await a.wait((m) => m.t === 'colo' && m.s && m.s.a === 1, 3000); assert.equal(st.s.ph, 'fight');
    await srv.close();
  });
  test('Vyrnax mid-fight: frozen through a blip, reset only after the grace (mpRunGraceSecs)', async () => {
    const srv = await startServer({ supa: mockSupa(rowsOf([{ name: 'Jo', cls: 'mage', lv: 50 }])), mobs: true });
    srv.pvp.setKnobs({ mpRunGraceSecs: 2 });
    const a = await connect(srv, 'Jo', { zone: 'caldera', kind: 'raid', p: [0, 0, 40], hero: { cls: 'mage', lv: 50 } }); await a.wait((m) => m.t === 'pvp', 3000);
    const S = srv.pvp.mobs.sims.get(srv.players.get(a.id).room), e = S.R.boss;
    await sleep(300); srv.players.get(a.id).x = e.x + 3; srv.players.get(a.id).z = e.z; await sleep(400);
    assert.ok(S.R.engaged); e.hp = e.maxHp * 0.8;
    a.ws.terminate(); await sleep(1000);
    assert.ok(S.R.engaged, 'waits'); assert.equal(Math.round(e.hp), Math.round(e.maxHp * 0.8));
    await sleep(2000); assert.ok(!S.R.engaged, 'reset after the grace');
    await srv.close();
  });
  test('admin: instances (rooms, bots, raid/gauntlet state) + a player\'s anomaly log (flags, rate drops, gate)', async () => {
    const srv = await startServer({ supa: mockSupa(rowsOf([{ name: 'Kai', cls: 'fighter', lv: 60 }, { name: 'Lu', cls: 'archer', lv: 12 }])), mobs: true });
    const a = await connect(srv, 'Kai', { zone: 'colosseum', kind: 'raid', p: [0, 0, 54], hero: { cls: 'fighter', lv: 60 } }); await a.wait((m) => m.t === 'pvp', 3000);
    const b = await connect(srv, 'Lu', { zone: 'greenmoor', kind: 'field', hero: { cls: 'archer', lv: 12 } }); await b.wait((m) => m.t === 'pvp', 3000);
    for (let i = 0; i < 12; i++) b.send({ t: 'chat', ch: 'w', m: 'spam ' + i }); // chat bucket: 5 burst
    b.send({ t: 'cast', sk: 'not_my_skill', tg: 0 });
    b.send({ t: 'zone', z: 'colosseum', k: 'raid', p: [0, 0, 54] }); await b.wait((m) => m.t === 'zrej', 4000);
    await sleep(300);
    const I = (await api(srv, 'instances')).j;
    const co = I.instances.find((x) => x.kind === 'colosseum'); assert.ok(co, JSON.stringify(I).slice(0, 300));
    assert.equal(co.players[0].name, 'Kai'); assert.equal(co.bots.length, 3); assert.ok(co.colo && co.colo.active === false);
    assert.ok(I.instances.some((x) => x.zone === 'greenmoor' && x.mobs?.alive > 10));
    const pl = (await api(srv, 'player?id=' + b.id)).j;
    assert.equal(pl.name, 'Lu'); assert.ok(pl.anomalies.counts['rate:chat'] >= 1, JSON.stringify(pl.anomalies.counts));
    assert.ok(Object.keys(pl.anomalies.counts).some((k) => k.startsWith('skill')), 'flag'); assert.ok(Object.keys(pl.anomalies.counts).some((k) => k.startsWith('gate')), 'gate');
    assert.ok(pl.anomalies.recent.length >= 3);
    const st = (await api(srv, 'stats')).j; assert.ok(st.dropWhy.chat >= 1 || st.dropWhy['chat rate'] >= 1, JSON.stringify(st.dropWhy));
    await srv.close();
  });
  test('restart: clients are told (1012 + a message) and a fresh server takes them back', async () => {
    const rows = rowsOf([{ name: 'Mo', cls: 'cleric', lv: 20 }]);
    const s1 = await startServer({ supa: mockSupa(rows) });
    const a = await connect(s1, 'Mo', { zone: 'town', kind: 'town' });
    const closed = new Promise((ok) => a.ws.once('close', (code) => ok(code)));
    await s1.close();
    assert.equal(await closed, 1012); assert.ok(a.msgs.some((m) => m.t === 'c' && /restarting/i.test(m.m)));
    const s2 = await startServer({ supa: mockSupa(rows) });
    const b = await connect(s2, 'Mo', { zone: 'town', kind: 'town' }); assert.equal(b.welcome.t, 'welcome'); assert.equal(b.welcome.resumed, false);
    await s2.close();
  });
});
