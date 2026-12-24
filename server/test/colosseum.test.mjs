// M5: the Sunken Colosseum as a party instance on the server, with server bot fill-ins.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, connect, sleep, closeAll } from './helpers.mjs';
import { save, mockSupa } from './fixtures.mjs';
import { weeklyMods, isoWeek, BASE_HP } from '../../js/colo_data.js';
after(closeAll);

async function colo(specs, opts = {}) {
  const rows = {}; specs.forEach((s) => { rows['h_' + s.name] = { user: 'u_' + s.name, data: save(s.cls, s.lv, { id: 'h_' + s.name, name: s.name, pot: 'hp4', pots: 20, ...s.o }) }; });
  const srv = await startServer({ supa: mockSupa(rows), mobs: true, ...opts });
  if (opts.knobs) srv.pvp.setKnobs(opts.knobs);
  const cs = [];
  for (const s of specs) { const c = await connect(srv, s.name, { zone: 'colosseum', kind: 'raid', p: [0, 0, 54], hero: { cls: s.cls, lv: s.lv } }); await c.wait((m) => m.t === 'pvp', 3000); cs.push(c); }
  await sleep(250);
  const P = (c) => srv.players.get(c.id), S = () => srv.pvp.mobs.sims.get(P(cs[0]).room), co = srv.pvp.mobs.co;
  const party = async (a, b) => { a.send({ t: 'pinv', n: b.name }); const i = await b.wait((m) => m.t === 'pinv'); b.send({ t: 'pacc', fi: i.fi }); await a.wait((m) => m.t === 'party' && m.p?.m.length === 2); await sleep(300); };
  const startRun = async (c) => { P(c).x = 0; P(c).z = 12; await c.wait((m) => m.t === 'colo' && m.ev === 'start', 2000); };
  const nextStage = async (c, i) => { co.skip(S()); return c.wait((m) => m.t === 'colo' && m.ev === 'stage' && m.stage === i, 2000); };
  const killAll = () => { for (const M of S().C.mobs.filter((m) => !m.dead)) srv.pvp.mobs.damage(M, P(cs[0]), M.hp + 10); };
  const inArena = () => { for (const c of cs) { P(c).x = (Math.random() - 0.5) * 4; P(c).z = 0; } };
  return { srv, cs, P, S, co, party, startRun, nextStage, killAll, inArena };
}
const L60 = (name, cls = 'fighter', o) => ({ name, cls, lv: 60, o });

describe('Sunken Colosseum instance', () => {
  test('solo hero: own instance, 3 server bots fill the party, idle HUD state with this week\'s modifiers', async () => {
    const { srv, cs: [a], P, S } = await colo([L60('Ari')]);
    assert.match(P(a).room, /^colosseum#u\d+$/);
    assert.equal(S().bots.length, 3); assert.deepEqual(S().bots.map((b) => b.f.cls).sort(), ['archer', 'cleric', 'mage']);
    const st = await a.wait((m) => m.t === 'colo' && m.s, 2000);
    assert.equal(st.s.a, 0); assert.deepEqual(st.s.mods, weeklyMods(Date.now())); assert.equal(st.s.wk, isoWeek().key);
    assert.ok(!S().C.active);
    await srv.close();
  });
  test('start ring -> breather -> wave 1 (party-scaled HP, the week\'s modifier) -> wave reward -> wave 2; Orrun falls -> beasts enrage', async () => {
    const { srv, cs: [a], S, startRun, nextStage, killAll, inArena, P } = await colo([L60('Bo')], { knobs: { coloForceMods: 3456 } }); // glass, tide, blood, iron
    await startRun(a); inArena();
    assert.ok(S().C.active); assert.equal(S().C.n, 4, 'hero + 3 bots');
    assert.deepEqual(S().C.mods, ['glass', 'tide', 'blood', 'iron']);
    const s0 = await nextStage(a, 0);
    assert.equal(s0.mod, 'glass'); assert.equal(s0.ids.length, 2);
    const net = S().C.mobs.find((m) => m.key === 'colo_netcaster');
    assert.equal(net.maxHp, Math.round(BASE_HP.colo_netcaster * (1 + 0.25 * 3)));
    const pj = await a.wait((m) => m.t === 'mj' && m.m.k === 'colo_netcaster', 2000);
    assert.equal(pj.m.c, 1); assert.equal(pj.m.mh, net.maxHp, 'clients get the champion profile (party-scaled HP)');
    // Glass Arena: the party deals +40 %
    const hp0 = net.hp; srv.pvp.mobs.damage(net, P(a), 1000); assert.equal(Math.round(hp0 - net.hp), 1400);
    killAll();
    const w = await a.wait((m) => m.t === 'colo' && m.ev === 'wave' && m.stage === 0, 2000); assert.ok(w);
    assert.equal(S().C.phase, 'breather');
    await nextStage(a, 1); inArena();
    assert.equal(S().C.mod, 'tide'); assert.ok(S().C.tide, 'Rising Tide on');
    const orrun = S().C.mobs.find((m) => m.key === 'colo_orrun');
    srv.pvp.mobs.damage(orrun, P(a), orrun.hp + 10);
    assert.ok(S().C.mobs.filter((m) => m.key === 'colo_beast' && !m.dead).every((b) => b.enraged), 'beasts berserk');
    await srv.close();
  });
  test('champions fight on the server: autos + telegraphed abilities land on players, bots dodge; the Mirror Duelists share wounds', async () => {
    const { srv, cs: [a], S, co, startRun, nextStage, inArena, P } = await colo([L60('Cy')], { knobs: { coloForceMods: 5678 } });
    await startRun(a); inArena(); await nextStage(a, 0);
    const tl = await a.wait((m) => m.t === 'tel' && m.colo && (m.ab === 'net' || m.ab === 'sweep'), 9000);
    assert.ok(['circle', 'cone'].includes(tl.shape.kind));
    await a.wait((m) => m.t === 'mh' && S().C.mobs.some((e) => e.id === m.m), 9000);
    // jump to wave 4 (the duelists)
    S().C.stage = 2; S().C.phase = 'breather'; S().C.breatherT = 0; for (const M of S().C.mobs) srv.pvp.mobs.damage(M, P(a), M.hp + 1);
    await a.wait((m) => m.t === 'colo' && m.ev === 'stage' && m.stage === 3, 3000);
    const da = S().C.mobs.find((m) => m.key === 'colo_duelist_a'), db = S().C.mobs.find((m) => m.key === 'colo_duelist_b');
    const a0 = da.hp, b0 = db.hp; srv.pvp.mobs.damage(da, P(a), 1000);
    assert.equal(Math.round(a0 - da.hp), 500); assert.equal(Math.round(b0 - db.hp), 500);
    assert.ok(co.summary(S()).enemies.length === 2);
    await srv.close();
  });
  test('Varok copies the modifier that hurt the party most; Spear Volley spares the golden circles; Salute shield breaks', async () => {
    const { srv, cs: [a], S, startRun, inArena, P } = await colo([L60('Dax')], { knobs: { coloForceMods: 1234, mpRaidBots: 0 } });
    await startRun(a); inArena();
    S().C.dmgByMod = { nomercy: 10, frenzy: 900, glass: 50 };
    S().C.stage = 3; S().C.phase = 'breather'; S().C.breatherT = 0;
    const st = await a.wait((m) => m.t === 'colo' && m.ev === 'stage' && m.stage === 4, 3000);
    assert.equal(st.mod, 'frenzy'); assert.equal(S().C.copied, 'frenzy'); assert.equal(st.boss, 1);
    const e = S().C.boss; assert.equal(e.key, 'colo_varok'); assert.equal(e.maxHp, 950000, 'solo, no bots: no party scaling');
    // Spear Volley: stand in the first golden circle -> no damage
    e.casting = 0; S().C.cd.volley = 0; S().C.cd.chain = 1e12; S().C.cd.cleave = 1e12;
    const tl = await a.wait((m) => m.t === 'tel' && m.ab === 'volley', 3000);
    assert.equal(tl.shape.safe.length, 3);
    const q = tl.shape.safe[0]; P(a).x = q.x; P(a).z = q.z; P(a).f.hp = P(a).f.maxHp;
    const hp0 = P(a).f.hp; await sleep(3700);
    assert.ok(P(a).f.hp >= hp0 - P(a).f.maxHp * 0.2, 'safe in the golden circle');
    // Salute: shield, broken by damage -> stun + favor reset
    S().C.favor = 6; e.favorMul = 1.36; S().C.cd.salute = 0; e.casting = 0; e.stun = 0; S().C.cd.volley = 1e12;
    await sleep(300); assert.ok(S().C.soak, 'salute started');
    srv.pvp.mobs.damage(e, P(a), S().C.soak.left + 1); await sleep(250);
    assert.equal(S().C.favor, 0); assert.ok(e.stun > 0, 'booed: stunned');
    await srv.close();
  });
  test('Varok kill: 3 % share + weekly chest lockout from the hero\'s own save (session copy), then idle again', async () => {
    const wk = isoWeek().key;
    const { srv, cs: [a, b], S, party, startRun, inArena, P } = await colo([L60('Eve', 'mage'), L60('Fay', 'archer', { extra: { colo: { chestWeek: wk, marks: 3 } } })]);
    await party(a, b);
    assert.equal(P(a).room, P(b).room); assert.equal(S().bots.length, 2);
    await startRun(a); inArena();
    S().C.stage = 3; S().C.phase = 'breather'; S().C.breatherT = 0;
    await a.wait((m) => m.t === 'colo' && m.ev === 'stage' && m.stage === 4, 3000);
    const e = S().C.boss;
    srv.pvp.mobs.damage(e, P(a), e.maxHp * 0.05); srv.pvp.mobs.damage(e, P(b), e.maxHp * 0.04);
    srv.pvp.mobs.damage(e, P(a), e.hp + 10);
    const ka = await a.wait((m) => m.t === 'colo' && m.ev === 'kill', 2000), kb = await b.wait((m) => m.t === 'colo' && m.ev === 'kill', 2000);
    assert.equal(ka.ok, 1); assert.equal(ka.chest, 1); assert.ok(ka.pct >= 3);
    assert.equal(kb.ok, 1); assert.equal(kb.chest, 0, 'already claimed this week (saved colo.chestWeek)');
    assert.equal(P(a).f.coloWeek, wk, 'session copy: a reconnect cannot claim twice');
    assert.ok(!S().C.active); assert.equal(S().C.mobs.length, 0);
    await srv.close();
  });
  test('wipe: nobody standing in the arena for 6 s ends the run; the start ring must be left before a new run', async () => {
    const { srv, cs: [a], S, startRun, nextStage, P } = await colo([L60('Gus')], { knobs: { mpRaidBots: 0 } });
    await startRun(a); await nextStage(a, 0);
    P(a).x = 0; P(a).z = 54; // fled to the antechamber
    const end = await a.wait((m) => m.t === 'colo' && m.ev === 'end', 9000);
    assert.equal(end.why, 'wipe'); assert.ok(!S().C.active);
    for (let i = 0; i < 20 && P(a).f.dead; i++) { a.send({ t: 'rsp' }); await sleep(300); } // the champions may have caught the hero
    P(a).x = 0; P(a).z = 12; await sleep(400); assert.ok(S().C.active, "ring re-armed after leaving it");
    await srv.close();
  });
  test('steward start message; No Mercy takes back 60 % of healing; a lone hero leaving ends the run after the reconnect grace', async () => {
    const { srv, cs: [a], S, P } = await colo([L60('Hal', 'cleric')], { knobs: { coloForceMods: 1234, mpRaidBots: 0, mpRunGraceSecs: 1 } });
    a.send({ t: 'colo', a: 'start' }); await a.wait((m) => m.t === 'colo' && m.ev === 'start', 2000);
    assert.ok(Math.hypot(P(a).x - 0, P(a).z - 12) < 1, 'moved to the start ring');
    S().C.phase = 'breather'; S().C.breatherT = 0; await a.wait((m) => m.t === 'colo' && m.ev === 'stage', 2000);
    assert.equal(S().C.mod, 'nomercy');
    const F = P(a).f; F.hp = F.maxHp * 0.5; await sleep(250); F.hp += 1000; await sleep(250);
    assert.ok(F.hp < F.maxHp * 0.5 + 1000 * 0.5, 'healing cut'); assert.ok(S().C.dmgByMod.nomercy > 0);
    a.send({ t: 'zone', z: 'solspire', k: 'field', p: [46, 0, 30] }); await sleep(400);
    const sim = [...srv.pvp.mobs.sims.values()].find((x) => x.colo);
    assert.ok(sim.C.active, 'a short grace first (reconnects)');
    await sleep(1200); assert.ok(!sim.C.active, 'run over');
    await srv.close();
  });
});
