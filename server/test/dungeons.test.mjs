// Phase 3b: dungeons as per-party server instances with bosses and their mechanics.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, connect, sleep, closeAll } from './helpers.mjs';
import { save, mockSupa } from './fixtures.mjs';
after(closeAll);

const STORY = { m3b: 1, m5c: 1, m7b: 1, c5_6: 1, c6_5: 1, c7_7: 1 }; // the story quests that open the dungeons (M6 entry gates)
async function dungeon(zone, specs, opts = {}) {
  const rows = {}; specs.forEach((s) => { rows['h_' + s.name] = { user: 'u_' + s.name, data: save(s.cls, s.lv, { id: 'h_' + s.name, name: s.name, ...s.o, extra: { quests: { done: STORY } , ...(s.o?.extra || {}) } }) }; });
  const srv = await startServer({ supa: mockSupa(rows), mobs: true, ...opts });
  const cs = [];
  for (const s of specs) { const c = await connect(srv, s.name, { zone: s.zone || zone, kind: s.zone && s.zone !== zone ? 'town' : 'dungeon', p: s.p || [0, 0, 0], hero: { cls: s.cls, lv: s.lv } }); if (!s.zone || s.zone === zone) await c.wait((m) => m.t === 'pvp', 3000); cs.push(c); }
  return { srv, cs, P: (c) => srv.players.get(c.id), mobs: srv.pvp.mobs };
}
const party = async (a, b) => { a.send({ t: 'pinv', n: b.name }); const i = await b.wait((m) => m.t === 'pinv'); b.send({ t: 'pacc', fi: i.fi }); await a.wait((m) => m.t === 'party' && m.p?.m.length >= 2); };
const bossOf = (srv, P) => srv.pvp.mobs.sims.get(P.room)?.mobs.find((M) => M.boss && !M.dead);

describe('dungeon instances', () => {
  test('solo heroes get their own instance; a party shares one (same monsters); the boss is in its room', async () => {
    const { srv, cs: [a, b, c], P } = await dungeon('barrow', [{ name: 'Ann', cls: 'fighter', lv: 13 }, { name: 'Ben', cls: 'cleric', lv: 13 }, { name: 'Cal', cls: 'mage', lv: 13 }]);
    assert.notEqual(P(a).room, P(b).room);
    const ida = new Set(srv.pvp.mobs.sims.get(P(a).room).mobs.map((M) => M.id)), idb = new Set(srv.pvp.mobs.sims.get(P(b).room).mobs.map((M) => M.id));
    assert.ok(ida.size > 20 && [...ida].every((i) => !idb.has(i)), 'separate monsters');
    await party(a, b); await sleep(150);
    assert.equal(P(a).room, P(b).room, 'party -> one instance'); assert.match(P(a).room, /^barrow#p/);
    await sleep(3200); // boss check
    const B = bossOf(srv, P(a)); assert.ok(B, 'boss spawned'); assert.equal(B.key, 'grimmoss'); assert.ok(Math.hypot(B.x - 44, B.z - 112) < 16, 'in its room (it wanders like the game)');
    await srv.close();
  });
  test('boss credit only for heroes whose own boss timer allows it; the kill starts their timer; adds at 66 %', async () => {
    const later = Date.now() + 3600e3;
    const { srv, cs: [a, b], P } = await dungeon('barrow', [{ name: 'Dee', cls: 'fighter', lv: 15 }, { name: 'Eli', cls: 'archer', lv: 15, o: { extra: { bossTimers: { grimmoss: later } } } }]);
    await party(a, b); await sleep(3300);
    const B = bossOf(srv, P(a)); assert.ok(B);
    for (const x of [a, b]) { P(x).x = B.x + 1.5; P(x).z = B.z; P(x).f.st = { ...P(x).f.st, aim: 9999 }; }
    B.st = { ...B.st, eva: 0 }; B.atkT = 99; B.abilT = 99;
    B.hp = B.maxHp * 0.6; for (let i = 0; i < 10 && B.phase < 1; i++) { P(a).f.nextAtk = 0; a.send({ t: 'cast', sk: null, tg: B.id }); await sleep(250); }
    const S = srv.pvp.mobs.sims.get(P(a).room); assert.equal(S.mobs.filter((M) => M.summoned).length, 3, 'three adds called');
    B.hp = 1; for (let i = 0; i < 15 && !B.dead; i++) { P(a).f.nextAtk = 0; P(b).f.nextAtk = 0; a.send({ t: 'cast', sk: null, tg: B.id }); b.send({ t: 'cast', sk: null, tg: B.id }); await sleep(250); }
    assert.ok(B.dead);
    const k = await a.wait((m) => m.t === 'mk' && m.id === B.id, 2000); assert.equal(k.b, 'b'); assert.equal(k.share, 1);
    await sleep(200); assert.ok(!b.msgs.some((m) => m.t === 'mk' && m.id === B.id), 'timer still running: no credit');
    assert.ok(P(a).f.bossTimers.grimmoss > Date.now() + 10 * 60e3, 'timer started (15-20 min)');
    await sleep(3300); assert.ok(!bossOf(srv, P(a)), 'one boss per instance run');
    await srv.close();
  });
  test('boss mechanics: telegraph on the target, damage only inside; Corvane Undertow drags players in', async () => {
    const seq = [0.9, 0.2]; let i = 0; const rnd = () => (i < seq.length ? seq[i++] : Math.random()); // first ability roll: circles on the target
    const { srv, cs: [a, b], P } = await dungeon('barrow', [{ name: 'Fay', cls: 'fighter', lv: 15 }, { name: 'Gus', cls: 'fighter', lv: 15 }]);
    await party(a, b); await sleep(3300);
    const B = bossOf(srv, P(a));
    P(a).x = B.x + 2; P(a).z = B.z; P(b).x = B.x - 12; P(b).z = B.z;
    B.target = P(a).id; B.threat.set(P(a).id, 100); B.atkT = 99; B.abilT = 0;
    const tl = await a.wait((m) => m.t === 'tel' && m.m === B.id, 3000);
    assert.ok(['slam', 'target'].includes(tl.ab));
    await sleep(1900);
    const hitA = a.msgs.some((m) => m.t === 'mh' && m.m === B.id && m.v === P(a).id), hitB = b.msgs.some((m) => m.t === 'mh' && m.m === B.id && m.v === P(b).id);
    assert.ok(hitA && !hitB, `inside hit (${hitA}), outside safe (${hitB})`);
    await srv.close();
    // Corvane (Drowned Bastion) below 50 %: Undertow pulls everyone near him (server moves them; their clients are told)
    let j = 0; const r2 = () => (j++ % 2 ? 0.1 : 0.1);
    const d = await dungeon('bastion', [{ name: 'Hal', cls: 'fighter', lv: 47 }], { rnd: r2 });
    await sleep(3300);
    const C = bossOf(d.srv, d.P(d.cs[0])); assert.equal(C.key, 'corvane');
    const H = d.P(d.cs[0]); H.x = C.x + 12; H.z = C.z; C.hp = C.maxHp * 0.4; C.phase = 2; C.target = H.id; C.threat.set(H.id, 100); C.atkT = 99; C.abilT = 0;
    const kb = await d.cs[0].wait((m) => m.t === 'kb', 3000); assert.ok(Math.hypot(kb.p[0] - C.x, kb.p[1] - C.z) < 8, 'dragged toward the admiral');
    await d.cs[0].wait((m) => m.t === 'tel' && m.ab === 'undertow', 2000);
    await d.srv.close();
  });
});
