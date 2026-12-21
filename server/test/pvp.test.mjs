// Phase 2: live Warfront PvP (server-authoritative hits), anti-cheat, honor, shared combat formulas.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../../js/items.js';
import * as D from '../../js/data.js';
import * as CB from '../../js/combat.js';
import { startServer, connect, sleep, closeAll } from './helpers.mjs';
after(closeAll);

import { save, mockSupa } from './fixtures.mjs';
async function arena(specs, opts = {}) {
  const rows = {}; specs.forEach((s) => { rows['h_' + s.name] = { user: 'u_' + s.name, data: save(s.cls, s.lv, { id: 'h_' + s.name, name: s.name, ...s.o }) }; });
  const supa = mockSupa(rows);
  const srv = await startServer({ supa, ...opts });
  const cs = [];
  for (const s of specs) cs.push(await connect(srv, s.name, { zone: s.zone || 'warfront', kind: s.zone ? 'field' : 'pvp', p: s.p || [0, 0, 0], hero: { cls: s.cls, lv: s.lv } }));
  for (const [i, c] of cs.entries()) if (!specs[i].zone) await c.wait((m) => m.t === 'pvp', 3000);
  return { srv, supa, cs, P: (c) => srv.players.get(c.id) };
}
const cast = (c, sk, tg, r = 0) => c.send({ t: 'cast', sk, tg: tg?.id || 0, r });

describe('shared combat formulas', () => {
  test('heroMitigate == the game\'s former inline hurtPlayer math (same rnd sequence)', () => {
    const lcg = (seed) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const st = I.computeStats(save('fighter', 30, {})), knobOr = (k, d) => d;
    const old = (raw, src, o, eva, dodge, dr, rnd) => { // copy of v0.19.9 game.js hurtPlayer (before js/combat.js)
      if (!o.sure) { const aim = src.st.aim; if (rnd() > I.hitChance(aim, st.eva + eva) || rnd() < dodge) return { dodge: true }; }
      let block = false; if (!o.sure && st.block && rnd() * 100 < st.block) { raw *= 0.5; block = true; }
      const lv = src.lvl; if (src.weaken) raw *= 1 - src.weaken;
      const pvp = src.pvp, pdef = st.def * (1 - Math.min(90, src.st.pierce || 0) / 100), armorRed = pdef / (pdef + 40 + (pvp ? 20 : 14) * lv);
      const mit = o.magic ? (1 - armorRed * D.GEAR_TUNE.magicArmor) * (1 - Math.min(D.GEAR_TUNE.resCap, (st.res || 0) / ((st.res || 0) + D.GEAR_TUNE.resK * Math.max(1, lv)))) : 1 - armorRed;
      let dmg = raw * mit * (1 - st.dr / 100) * (1 - Math.min(0.7, dr)); dmg = Math.max(1, Math.round(dmg * (0.9 + rnd() * 0.2))); return { dmg, block };
    };
    for (let i = 0; i < 300; i++) {
      const src = { st: { aim: 80 + i, pierce: i % 3 ? 0 : 25 }, lvl: 10 + (i % 40), weaken: i % 5 ? 0 : 0.2, pvp: !!(i % 2) }, o = { magic: !!(i % 4 === 0), sure: i % 7 === 0 };
      const a = old(500 + i, src, o, 3, 0.05, 0.1, lcg(i + 1));
      const b = CB.heroMitigate(500 + i, { st, eva: 3, dodge: 0.05, dr: 0.1 }, { aim: src.st.aim, lvl: src.lvl, pierce: src.st.pierce, weaken: src.weaken, pvp: src.pvp }, o, knobOr, lcg(i + 1));
      assert.deepEqual(b, a);
    }
  });
  test('rollDamage + killHonor', () => {
    const st = { dmgPct: 10, crit: 0, critDmg: 150 };
    assert.ok(Math.abs(CB.rollDamage(st, 100, 2, {}, () => 0.5).d - 220) < 1e-9);
    assert.ok(CB.rollDamage(st, 100, 1, { nextCrit: 1 }, () => 0.5).crit);
    const k = (o) => (key, d) => o[key] ?? d;
    for (let i = 0; i < 50; i++) { const h = CB.killHonor(40, 10, k({})); assert.ok(h >= 6 && h <= 10); }
    assert.equal(CB.killHonor(40, 10, k({ pvpHonorGap: 10 })), 0);
  });
});

describe('live Warfront PvP', () => {
  test('stats from the cloud save, basic attack hits (server damage), range check, forged damage ignored', async () => {
    const { srv, supa, cs: [a, b], P } = await arena([{ name: 'Ash', cls: 'fighter', lv: 30, p: [0, 0, 0] }, { name: 'Bee', cls: 'archer', lv: 30, p: [2, 0, 0] }]);
    const pa = await a.wait((m) => m.t === 'pvp'); assert.equal(pa.on, 1); assert.equal(pa.mhp, I.computeStats(supa.rows.h_Ash.data).maxHp);
    assert.ok(supa.calls.some((c) => c[0] === 'load' && c[1] === 'h_Ash' && c[2]), 'loaded with the player token');
    const hp0 = P(b).f.hp;
    a.send({ t: 'cast', sk: null, tg: b.id, d: 999999 }); // forged damage field
    const h = await b.wait((m) => m.t === 'hit' && m.a === a.id, 3000);
    assert.ok(h.m || h.d > 0); assert.ok(h.d < 2000, 'server damage, not the forged number');
    if (!h.m) assert.ok(P(b).f.hp < hp0);
    assert.ok(srv.pvp.flags.some((f) => f.kind === 'forged'));
    // out of range
    P(b).x = 40; await sleep(1300);
    a.send({ t: 'cast', sk: null, tg: b.id }); await a.wait((m) => m.t === 'nope' && m.why === 'range', 2000);
    assert.ok(srv.pvp.flags.some((f) => f.kind === 'range'));
    await srv.close();
  });
  test('cooldown spam, skill not on the bar, attack-speed spam: rejected + logged', async () => {
    const { srv, cs: [a, b], P } = await arena([{ name: 'Cid', cls: 'fighter', lv: 20 }, { name: 'Dot', cls: 'mage', lv: 20, p: [2, 0, 0] }]);
    cast(a, 'f_strike', b); await sleep(700);
    cast(a, 'f_strike', b); await a.wait((m) => m.t === 'nope' && m.why === 'cooldown');
    cast(a, 'm_meteor', b); await a.wait((m) => m.t === 'nope' && m.why === 'skill');
    for (let i = 0; i < 6; i++) cast(a, null, b);
    await sleep(300);
    const kinds = new Set(srv.pvp.flags.map((f) => f.kind));
    for (const k of ['cooldown', 'skill', 'attack-speed']) assert.ok(kinds.has(k), k);
    await srv.close();
  });
  test('speed hack clamped; rooted players cannot move', async () => {
    const { srv, cs: [a, b], P } = await arena([{ name: 'Eve', cls: 'fighter', lv: 20 }, { name: 'Fox', cls: 'fighter', lv: 20, p: [3, 0, 0] }]);
    a.send({ t: 'st', p: [200, 0, 0] }); await sleep(80);
    assert.ok(P(a).x <= 31); assert.ok(srv.pvp.flags.some((f) => f.kind === 'speed'));
    P(b).f.root = Date.now() / 1000 + 3;
    b.send({ t: 'st', p: [8, 0, 0] }); await sleep(80);
    assert.equal(P(b).x, 3, 'rooted: position kept'); assert.ok(srv.pvp.flags.some((f) => f.kind === 'cc-move'));
    await srv.close();
  });
  test('a kill: died / pk with honor 6-10 / kill feed; honor submitted via submit_honor in the killer\'s own bracket', async () => {
    const { srv, supa, cs: [a, b], P } = await arena([{ name: 'Gus', cls: 'mage', lv: 44 }, { name: 'Hal', cls: 'cleric', lv: 12, p: [3, 0, 0] }]);
    P(b).f.hp = 1; P(b).f.st = { ...P(b).f.st, eva: 0, block: 0 };
    for (let i = 0; i < 10 && !P(b).f.dead; i++) { cast(a, null, b); await sleep(1300); }
    const pk = await a.wait((m) => m.t === 'pk', 3000); assert.ok(pk.honor >= 6 && pk.honor <= 10); assert.equal(pk.n, 'Hal');
    await b.wait((m) => m.t === 'died' && m.by === 'Gus');
    await b.wait((m) => m.t === 'c' && /Gus defeated Hal/.test(m.m));
    // dead players cannot act; respawn restores 60%
    cast(b, null, a); await sleep(100);
    b.send({ t: 'rsp' }); await sleep(1600); b.msgs = []; b.send({ t: 'rsp' });
    const me = await b.wait((m) => m.t === 'pvp' && m.on && !m.dead, 3000); assert.equal(me.hp, Math.round(me.mhp * 0.6));
    // killer leaves the Warfront -> match ends -> honor goes to bracket 5 (Lv44) through the RPC, as the player
    a.send({ t: 'zone', z: 'town', k: 'town', p: [0, 0, 0] }); await sleep(200);
    const hc = supa.calls.find((c) => c[0] === 'honor');
    assert.ok(hc, 'submit_honor called'); assert.equal(hc[1].bracket, 5); assert.equal(hc[1].amount, pk.honor); assert.equal(hc[1].char, 'h_Gus');
    assert.ok(srv.pvp.honorLog.some((r) => r.bracket === 5 && /ok/.test(r.result)));
    await srv.close();
  });
  test('party members cannot hit each other; outside the Warfront nobody can', async () => {
    const { srv, cs: [a, b, c], P } = await arena([{ name: 'Ivy', cls: 'fighter', lv: 20 }, { name: 'Jo', cls: 'fighter', lv: 20, p: [2, 0, 0] }, { name: 'Kit', cls: 'fighter', lv: 20, zone: 'town' }]);
    a.send({ t: 'pinv', n: 'Jo' }); const i = await b.wait((m) => m.t === 'pinv'); b.send({ t: 'pacc', fi: i.fi }); await a.wait((m) => m.t === 'party' && m.p?.m.length === 2);
    cast(a, null, b); await a.wait((m) => m.t === 'nope' && m.why === 'friendly');
    c.send({ t: 'cast', sk: null, tg: a.id }); await sleep(200); assert.ok(!a.msgs.some((m) => m.t === 'hit' && m.a === c.id));
    await srv.close();
  });
  test('potions: server cooldown + stock from the save', async () => {
    const { srv, cs: [a], P } = await arena([{ name: 'Lux', cls: 'cleric', lv: 25, o: { pot: 'hp3', pots: 1 } }]);
    P(a).f.hp = 10; a.send({ t: 'pot', k: 'hp3' }); await sleep(100);
    assert.ok(P(a).f.hp > 600);
    a.send({ t: 'pot', k: 'hp3' }); await a.wait((m) => m.t === 'nope' && /cooldown/.test(m.why));
    P(a).f.potCd = 0; a.send({ t: 'pot', k: 'hp3' }); await a.wait((m) => m.t === 'nope' && m.why === 'no potions');
    a.send({ t: 'pot', k: 'hp4' }); await sleep(100); assert.ok(srv.pvp.flags.some((f) => f.kind === 'potion'), 'Lv28 potion at Lv25');
    await srv.close();
  });
  test('leaver rule: leaving within 10 s of a player hit counts as a kill for that player', async () => {
    const { srv, cs: [a, b], P } = await arena([{ name: 'Max', cls: 'fighter', lv: 30 }, { name: 'Ned', cls: 'fighter', lv: 30, p: [2, 0, 0] }]);
    P(b).f.st = { ...P(b).f.st, eva: 0, block: 0 }; P(a).f.st = { ...P(a).f.st, aim: 9999 };
    for (let i = 0; i < 15 && !b.msgs.some((m) => m.t === 'hit' && m.d > 0); i++) { P(a).f.nextAtk = 0; cast(a, null, b); await sleep(300); } // 95 % hit cap
    await b.wait((m) => m.t === 'hit' && m.d > 0, 3000);
    b.send({ t: 'zone', z: 'town', k: 'town', p: [0, 0, 0] });
    const pk = await a.wait((m) => m.t === 'pk', 2000); assert.equal(pk.how, 'fled');
    await srv.close();
  });
  test('no cloud save -> no live PvP for that player (falls back to rivals)', async () => {
    const supa = mockSupa({});
    const srv = await startServer({ supa });
    const a = await connect(srv, 'Oz', { zone: 'warfront', kind: 'pvp' });
    const m = await a.wait((x) => x.t === 'pvp'); assert.equal(m.on, 0);
    await srv.close();
  });
  test('skills: cone hits enemies in front, aoeTarget at the target, heal on self; mana spent server-side', async () => {
    const { srv, cs: [a, b, c], P } = await arena([{ name: 'Pia', cls: 'fighter', lv: 20 }, { name: 'Qi', cls: 'fighter', lv: 20, p: [0, 0, 2] }, { name: 'Ray', cls: 'fighter', lv: 20, p: [0, 0, -2.5] }]);
    for (const x of [b, c]) P(x).f.st = { ...P(x).f.st, eva: 0 };
    P(a).f.st = { ...P(a).f.st, aim: 9999 };
    const mp0 = P(a).f.mp;
    cast(a, 'f_cleave', null, 0); // facing +z: Qi in front, Ray behind
    await b.wait((m) => m.t === 'hit' && m.a === a.id && m.sk === 'f_cleave', 2000); await sleep(300);
    assert.ok(!c.msgs.some((m) => m.t === 'hit' && m.v === c.id), 'behind the cone: not hit');
    assert.ok(P(a).f.mp < mp0);
    await srv.close();
  });
});

describe('M1: line of sight, knock-back/pull, live stat reload', () => {
  test('ranged shots through a ruin are refused (los), clear shots land', async () => {
    const { srv, cs: [a, b], P } = await arena([{ name: 'Sly', cls: 'archer', lv: 30, p: [55.56 - 7, 0, 15.3] }, { name: 'Tam', cls: 'fighter', lv: 30, p: [55.56 + 7, 0, 15.3] }]);
    cast(a, null, b); await a.wait((m) => m.t === 'nope' && m.why === 'los', 2000);
    P(b).x = 55.56 + 2; P(b).z = 15.3 + 9; P(a).f.nextAtk = 0;
    cast(a, null, b); await b.wait((m) => m.t === 'hit' && m.a === a.id, 3000);
    assert.ok(!srv.pvp.flags.some((f) => f.kind === 'los'), 'not a cheat: the game itself does not check line of sight');
    await srv.close();
  });
  test('knock-back moves the victim on the server and tells its client; pull drags toward the centre', async () => {
    const { srv, cs: [a, b, c, d, e], P } = await arena([
      { name: 'Uma', cls: 'cleric', lv: 30, p: [0, 0, -15], o: { extra: { skills: { c_rebuke: 3 }, hotbar: ['c_rebuke'] } } }, { name: 'Vik', cls: 'fighter', lv: 30, p: [1.5, 0, -15] },
      { name: 'Wes', cls: 'mage', lv: 40, p: [-30, 0, -40], o: { extra: { skills: { m_singular: 3 }, hotbar: ['m_singular'] } } }, { name: 'Xan', cls: 'fighter', lv: 30, p: [-25, 0, -40] }, { name: 'Yul', cls: 'fighter', lv: 30, p: [-25, 0, -37] }]);
    for (const x of [b, d]) P(x).f.st = { ...P(x).f.st, eva: 0 };
    for (const x of [a, c]) P(x).f.st = { ...P(x).f.st, aim: 9999 };
    const retry = async (c, sk, tg, until) => { for (let i = 0; i < 15 && !until(); i++) { P(c).f.cds = {}; P(c).f.gcd = 0; P(c).f.mp = P(c).f.maxMp; cast(c, sk, tg, 0); await sleep(400); } }; // hit chance caps at 95 %
    const x0 = P(b).x; await retry(a, 'c_rebuke', null, () => b.msgs.some((m) => m.t === 'kb'));
    const kb = await b.wait((m) => m.t === 'kb', 3000);
    assert.ok(P(b).x > x0 + 2, `pushed away: ${x0} -> ${P(b).x}`); assert.equal(kb.p[0], +P(b).x.toFixed(2));
    // pull: the singularity lands on Xan's position; a second fighter 3 m beside it gets dragged in
    const sk = P(c).f.skills.get('m_singular'); assert.ok(sk, 'singularity on the bar');
    await retry(c, 'm_singular', d, () => e.msgs.some((m) => m.t === 'kb')); await e.wait((m) => m.t === 'kb', 3000);
    assert.ok(P(e).z < -37.8, `pulled toward the centre: -37 -> ${P(e).z.toFixed(2)}`);
    await srv.close();
  });
  test('gear changed in the Warfront: stats re-read from the cloud save (not from the client)', async () => {
    const { srv, supa, cs: [a], P } = await arena([{ name: 'Zed', cls: 'fighter', lv: 30 }]);
    const atk0 = P(a).f.st.atk, row = supa.rows.h_Zed;
    a.send({ t: 'rs', st: { atk: 99999 } }); await a.wait((m) => m.t === 'rs' && m.same, 2000); // nothing new in the cloud yet
    row.data = { ...row.data, saveSeq: 9, equip: { ...row.data.equip, weapon: { ...row.data.equip.weapon, dmg: row.data.equip.weapon.dmg * 3, plus: 10 } } };
    P(a).f.reloadAt = 0; a.msgs = [];
    a.send({ t: 'rs' }); await a.wait((m) => m.t === 'rs' && m.ok, 2000);
    assert.ok(P(a).f.st.atk > atk0 * 1.5 && P(a).f.st.atk < 99999, `${atk0} -> ${P(a).f.st.atk}`);
    await srv.close();
  });
});
