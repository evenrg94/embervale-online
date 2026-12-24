// M6: server-side zone entry gates (the game's G.zoneReq: level + story quest) from the cloud save, read-only.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, connect, sleep, closeAll } from './helpers.mjs';
import { save, mockSupa } from './fixtures.mjs';
import { zoneGate, backOf } from '../src/gates.js';
after(closeAll);
const row = (name, cls, lv, extra) => ({ ['h_' + name]: { user: 'u_' + name, data: save(cls, lv, { id: 'h_' + name, name, extra }) } });

describe('zone entry gates', () => {
  test('the rule is the game\'s: level + story quest; friendly text; back to the zone it came from', () => {
    assert.equal(zoneGate('town', { level: 1 }).ok, true);
    const g = zoneGate('colosseum', { level: 55 }); assert.equal(g.ok, false); assert.match(g.reason, /Lv 58/); assert.match(g.reason, /you are Lv 55/);
    const q = zoneGate('ashthrone', { level: 60, quests: { done: {} } }); assert.equal(q.ok, false); assert.match(q.reason, /story quest/);
    assert.equal(zoneGate('ashthrone', { level: 60, quests: { done: { c7_7: 1 } } }).ok, true);
    assert.deepEqual(backOf('colosseum'), { z: 'solspire', at: null });
    assert.equal(backOf('barrow').z, 'duskwood');
  });
  test('too low for the Colosseum: refused with the reason + where to go back; stays in its old room', async () => {
    const srv = await startServer({ supa: mockSupa(row('Low', 'fighter', 40)) });
    const a = await connect(srv, 'Low', { zone: 'solspire', kind: 'field', hero: { cls: 'fighter', lv: 40 } });
    a.send({ t: 'zone', z: 'colosseum', k: 'raid', p: [0, 0, 54] });
    const r = await a.wait((m) => m.t === 'zrej', 4000);
    assert.equal(r.z, 'colosseum'); assert.equal(r.back, 'solspire'); assert.match(r.why, /Lv 58/);
    assert.equal(srv.players.get(a.id).room, 'solspire'); assert.ok(!a.msgs.some((m) => m.t === 'zr' && m.z === 'colosseum'));
    assert.ok(srv.pvp.flags.some((f) => f.kind === 'gate'));
    await srv.close();
  });
  test('story quest gate; a save that catches up (level-up) within the retry is let in', async () => {
    const rows = { ...row('Qi', 'mage', 60), ...row('Up', 'archer', 57) };
    const srv = await startServer({ supa: mockSupa(rows) });
    const a = await connect(srv, 'Qi', { zone: 'voidscar', kind: 'field', hero: { cls: 'mage', lv: 60 } });
    a.send({ t: 'zone', z: 'ashthrone', k: 'dungeon', p: [0, 0, 0] });
    const r = await a.wait((m) => m.t === 'zrej', 4000); assert.match(r.why, /story quest/); assert.equal(r.back, 'voidscar');
    const b = await connect(srv, 'Up', { zone: 'solspire', kind: 'field', hero: { cls: 'archer', lv: 57 } });
    b.send({ t: 'zone', z: 'colosseum', k: 'raid', p: [0, 0, 54] });
    await sleep(300); rows.h_Up.data.level = 58; // the client's save lands a moment later
    await b.wait((m) => m.t === 'zr' && m.z === 'colosseum', 4000);
    assert.match(srv.players.get(b.id).room, /^colosseum#/);
    await srv.close();
  });
  test('joining (hello / resume) inside a gated zone is checked too; no Supabase = the client\'s gate only (fail-open)', async () => {
    const srv = await startServer({ supa: mockSupa(row('Sly', 'fighter', 12)) });
    const a = await connect(srv, 'Sly', { zone: 'colosseum', kind: 'raid', p: [0, 0, 54], hero: { cls: 'fighter', lv: 60 } });
    const r = await a.wait((m) => m.t === 'zrej', 4000); assert.equal(r.back, 'solspire');
    assert.equal(srv.players.get(a.id).room, null);
    await srv.close();
    const off = await startServer({ supa: { on: false } });
    const b = await connect(off, 'Free', { zone: 'solspire', kind: 'field' });
    b.send({ t: 'zone', z: 'colosseum', k: 'raid', p: [0, 0, 54] });
    await b.wait((m) => m.t === 'zr' && m.z === 'colosseum', 3000);
    await off.close();
  });
});
