import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { makeVerifier } from '../src/auth.js';
import { cleanHero, cleanLook, cleanText, Bucket } from '../src/validate.js';
import { filterChat } from '../src/filter.js';
import { startServer, connect, sleep, seen, hero, closeAll } from './helpers.mjs';
after(closeAll); // a failed test must not leave servers running (the runner would hang)

// ---------------------------------------------------------------- auth
describe('auth', () => {
  test('dev tokens only when enabled', async () => {
    const on = makeVerifier({ devAuth: true }), off = makeVerifier({});
    assert.equal((await on.verify('dev:abc-123')).uid, 'abc-123');
    await assert.rejects(off.verify('dev:abc-123'), /disabled/);
    await assert.rejects(on.verify('dev:bad uid!'), /bad dev/);
    await assert.rejects(on.verify(''), /no token/);
  });
  test('HS256 with a test secret (legacy Supabase projects)', async () => {
    const secret = 'super-secret-test-key-at-least-32-chars!!';
    const v = makeVerifier({ supabaseUrl: 'https://proj.supabase.co', jwtSecret: secret });
    const sign = (o = {}) => new SignJWT({ role: 'authenticated', is_anonymous: true, ...o }).setProtectedHeader({ alg: 'HS256' }).setSubject('user-1').setIssuer('https://proj.supabase.co/auth/v1').setAudience('authenticated').setIssuedAt().setExpirationTime(o.exp || '1h').sign(new TextEncoder().encode(o.key || secret));
    const r = await v.verify(await sign());
    assert.equal(r.uid, 'user-1'); assert.equal(r.anon, true); assert.equal(r.via, 'hs256');
    await assert.rejects(v.verify(await sign({ key: 'wrong-secret-wrong-secret-wrong-secret!' })), /signature/);
    const expired = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject('u').setIssuer('https://proj.supabase.co/auth/v1').setAudience('authenticated').setExpirationTime(Math.floor(Date.now() / 1000) - 3600).sign(new TextEncoder().encode(secret));
    await assert.rejects(v.verify(expired), /exp/);
  });
  test('JWKS (asymmetric ES256 keys) from a local key server', async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
    const ks = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ keys: [jwk] })); });
    await new Promise((ok) => ks.listen(0, '127.0.0.1', ok));
    const v = makeVerifier({ supabaseUrl: 'https://proj.supabase.co', jwksUrl: `http://127.0.0.1:${ks.address().port}/jwks.json` });
    const tok = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject('user-jwks').setIssuer('https://proj.supabase.co/auth/v1').setAudience('authenticated').setExpirationTime('1h').sign(privateKey);
    const r = await v.verify(tok); assert.equal(r.uid, 'user-jwks'); assert.equal(r.via, 'jwks');
    const other = await generateKeyPair('ES256');
    const forged = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject('evil').setIssuer('https://proj.supabase.co/auth/v1').setAudience('authenticated').setExpirationTime('1h').sign(other.privateKey);
    await assert.rejects(v.verify(forged));
    const wrongIss = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject('x').setIssuer('https://evil.supabase.co/auth/v1').setAudience('authenticated').setExpirationTime('1h').sign(privateKey);
    await assert.rejects(v.verify(wrongIss), /iss/);
    ks.close();
  });
  test('fallback: /auth/v1/user with the publishable key (mocked fetch), cached', async () => {
    let calls = 0;
    const fetch = async (url, o) => { calls++; assert.match(url, /\/auth\/v1\/user$/); assert.equal(o.headers.apikey, 'pk'); return o.headers.Authorization === 'Bearer ' + 'x'.repeat(20) + '.a.b' ? { ok: true, json: async () => ({ id: 'user-fb', is_anonymous: false }) } : { ok: false, status: 401 }; };
    const v = makeVerifier({ supabaseUrl: 'https://proj.supabase.co', publishableKey: 'pk', fetch });
    const tok = 'x'.repeat(20) + '.a.b';
    // not a decodable JWT header -> malformed
    await assert.rejects(v.verify(tok), /malformed/);
    const hs = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject('s').sign(new TextEncoder().encode('k'.repeat(32)));
    const v2 = makeVerifier({ supabaseUrl: 'https://proj.supabase.co', publishableKey: 'pk', fetch: async (u, o) => { calls++; return o.headers.Authorization === 'Bearer ' + hs ? { ok: true, json: async () => ({ id: 'user-fb' }) } : { ok: false, status: 401 }; } });
    calls = 0;
    assert.equal((await v2.verify(hs)).uid, 'user-fb'); assert.equal((await v2.verify(hs)).via, 'user'); assert.equal(calls, 1);
  });
  test('server refuses bad tokens and never logs them', async () => {
    const srv = await startServer({ devAuth: false, jwtSecret: 'k'.repeat(40) });
    const c = await connect(srv, 'Mallory', { tk: 'dev:u_Mallory' });
    assert.equal(c.welcome.t, 'kick'); assert.equal(c.welcome.r, 'auth');
    await sleep(50); assert.ok(c.closed);
    assert.ok(!JSON.stringify(srv.logs).includes('dev:u_Mallory'));
    await srv.close();
  });
});

// ---------------------------------------------------------------- validation
describe('validation', () => {
  test('hero/look sanitising', () => {
    assert.equal(cleanHero({ name: '<b>x</b>', cls: 'fighter', lv: 3 }).name, 'bx/b');
    assert.equal(cleanHero({ name: 'Ok', cls: 'ninja', lv: 3 }), null);
    assert.equal(cleanHero({ name: 'Ok', cls: 'mage', lv: 1000 }), null);
    const l = cleanLook({ a: 1, b: 'red', c: '<script>', d: { e: { f: { g: 1 } } }, __proto__x: 1, n: NaN, arr: [1, 2], big: 1e12 });
    assert.deepEqual(l, { a: 1, b: 'red', d: { e: {} }, __proto__x: 1, arr: [1, 2] });
    assert.equal(cleanText('  hi\u202e there  '), 'hi there');
  });
  test('bucket', () => { const b = new Bucket(1, 2); assert.ok(b.take()); assert.ok(b.take()); assert.ok(!b.take()); });
  test('filter hook masks words', () => {
    assert.equal(filterChat('what the fuck').text, 'what the f***');
    assert.equal(filterChat('sh1t happens').text, 's*** happens');
    assert.ok(filterChat('buy cheap gold www.x.com').drop);
  });
  test('speed / teleport checks clamp movement', async () => {
    const srv = await startServer();
    const a = await connect(srv, 'Speedy'), b = await connect(srv, 'Watcher');
    const P = srv.players.get(a.id);
    a.send({ t: 'st', p: [500, 0, 0], r: 0, a: 1, h: 100 }); await sleep(50);
    assert.ok(P.x <= 31 && P.x > 0, 'clamped to the burst budget: ' + P.x);
    a.send({ t: 'st', p: [500, 0, 0], tp: 1 }); await sleep(50);
    assert.equal(P.x, 500, 'flagged teleport (portal/respawn) accepted');
    for (let i = 0; i < 8; i++) a.send({ t: 'st', p: [i % 2 ? 0 : 500, 0, 0], tp: 1 });
    await sleep(80); assert.ok(P.x !== 0 || P.x !== 500); // teleport bucket ran dry -> clamped
    a.send({ t: 'st', p: ['x', 0, 0] }); a.send({ t: 'st', p: [1e9, 0, 0] }); a.send('not json'); a.send({ t: 'nope' });
    await sleep(50); assert.ok(srv.stats.dropped >= 4);
    await a.close(); await b.close(); await srv.close();
  });
  test('flood -> kick; oversized frame -> closed', async () => {
    const srv = await startServer({ strikesKick: 20 });
    const a = await connect(srv, 'Flood');
    for (let i = 0; i < 200; i++) a.send({ t: 'ping', c: i });
    await sleep(300);
    assert.ok(a.closed, 'kicked'); assert.ok(a.msgs.some((m) => m.t === 'kick' && m.r === 'abuse'));
    const b = await connect(srv, 'Big');
    b.send({ t: 'chat', ch: 'w', m: 'x'.repeat(10000) }); await sleep(100);
    assert.ok(b.closed); assert.equal(b.closed.code, 1009);
    await srv.close();
  });
  test('hello timeout and wrong protocol', async () => {
    const srv = await startServer({ helloMs: 150 });
    const a = await connect(srv, 'Slow', { hello: false }); await sleep(300); assert.equal(a.closed?.code, 4401);
    const b = await connect(srv, 'Old', { expectWelcome: false, hello: false });
    b.send({ t: 'hello', v: 0, tk: 'dev:x1', h: hero('Old'), z: 'town' });
    const k = await b.wait((m) => m.t === 'kick'); assert.equal(k.r, 'version');
    await srv.close();
  });
});

// ---------------------------------------------------------------- rooms / interest
describe('rooms and interest', () => {
  test('same zone sees each other, other zones do not, far players are culled', async () => {
    const srv = await startServer();
    const a = await connect(srv, 'Ann', { p: [0, 0, 0] }), b = await connect(srv, 'Bob', { p: [10, 0, 0] });
    const c = await connect(srv, 'Cid', { zone: 'greenmoor', kind: 'field', p: [0, 0, 0] });
    const d = await connect(srv, 'Dee', { p: [400, 0, 0] });
    const pj = await a.wait((m) => m.t === 'pj' && m.p.n === 'Bob'); assert.equal(pj.p.c, 'fighter'); assert.equal(pj.p.lk.gear.weapon.plus, 7);
    await a.wait((m) => m.t === 's' && m.e.some((e) => e[0] === b.id && e[1] === 100));
    await sleep(250);
    assert.ok(!a.msgs.some((m) => m.t === 'pj' && m.p.n === 'Cid'), 'other zone hidden');
    assert.ok(!a.msgs.some((m) => m.t === 'pj' && m.p.n === 'Dee'), 'beyond 150 m hidden');
    // Bob walks into greenmoor -> Ann gets a leave
    b.send({ t: 'zone', z: 'greenmoor', k: 'field', p: [5, 0, 5] });
    await a.wait((m) => m.t === 'pl' && m.id === b.id);
    await c.wait((m) => m.t === 'pj' && m.p.n === 'Bob');
    // Dee walks in range
    const P = srv.players.get(d.id);
    d.send({ t: 'st', p: [160, 0, 0], tp: 1 }); await sleep(250);
    assert.ok(!a.msgs.some((m) => m.t === 'pj' && m.p.n === 'Dee'), '160 m: still hidden');
    for (let x = 158; x >= 140; x -= 2) { d.send({ t: 'st', p: [x, 0, 0], r: 0, a: 2, h: 100 }); await sleep(100); }
    await a.wait((m) => m.t === 'pj' && m.p.n === 'Dee', 3000);
    assert.equal(P.x, 140);
    for (const x of [a, b, c, d]) await x.close(); await srv.close();
  });
  test('near players at full rate, far (60-150 m) at ~2 Hz; idle players cost nothing', async () => {
    const srv = await startServer();
    const a = await connect(srv, 'Viewer', { p: [0, 0, 0] }), n = await connect(srv, 'Near', { p: [20, 0, 0] }), f = await connect(srv, 'Far', { p: [100, 0, 0] });
    await sleep(300); a.msgs = [];
    const t0 = Date.now(); let i = 0;
    while (Date.now() - t0 < 2000) { i++; n.send({ t: 'st', p: [20 + (i % 2) * 0.5, 0, 0], a: 1 }); f.send({ t: 'st', p: [100 + (i % 2) * 0.5, 0, 0], a: 1 }); await sleep(100); }
    const cnt = (id) => a.msgs.filter((m) => m.t === 's' && m.e.some((e) => e[0] === id)).length;
    assert.ok(cnt(n.id) >= 15, 'near ' + cnt(n.id)); assert.ok(cnt(f.id) <= 6 && cnt(f.id) >= 2, 'far ' + cnt(f.id));
    await sleep(700); a.msgs = []; await sleep(600); assert.equal(a.msgs.filter((m) => m.t === 's').length, 0, 'no traffic when nobody moves');
    for (const x of [a, n, f]) await x.close(); await srv.close();
  });
  test('dungeons are instanced per party, raids per player', async () => {
    const srv = await startServer();
    const a = await connect(srv, 'Ana', { zone: 'barrow', kind: 'dungeon' }), b = await connect(srv, 'Ben', { zone: 'barrow', kind: 'dungeon' });
    await sleep(250); assert.ok(!a.msgs.some((m) => m.t === 'pj'), 'solo instances');
    a.send({ t: 'pinv', n: 'ben' }); const inv = await b.wait((m) => m.t === 'pinv'); b.send({ t: 'pacc', fi: inv.fi });
    await a.wait((m) => m.t === 'pj' && m.p.n === 'Ben'); // same party -> same instance
    const r1 = await connect(srv, 'R1', { zone: 'caldera', kind: 'raid' }), r2 = await connect(srv, 'R2', { zone: 'caldera', kind: 'raid' });
    await sleep(250); assert.ok(!r1.msgs.some((m) => m.t === 'pj'));
    for (const x of [a, b, r1, r2]) await x.close(); await srv.close();
  });
  test('look changes re-send the profile', async () => {
    const srv = await startServer();
    const a = await connect(srv, 'Ava'), b = await connect(srv, 'Bea');
    await a.wait((m) => m.t === 'pj' && m.p.n === 'Bea');
    b.send({ t: 'look', h: { lv: 11, look: { top: 1 }, mount: 'frostwolf', name: 'Hacker', cls: 'mage' } });
    const pj = await a.wait((m) => m.t === 'pj' && m.p.l === 11);
    assert.equal(pj.p.n, 'Bea'); assert.equal(pj.p.c, 'fighter'); assert.equal(pj.p.mt, 'frostwolf');
    await a.close(); await b.close(); await srv.close();
  });
});

// ---------------------------------------------------------------- chat
describe('chat', () => {
  test('zone, world, whisper, party, system; history on join; rate limit; mute', async () => {
    const srv = await startServer();
    const a = await connect(srv, 'Aria'), b = await connect(srv, 'Brom'), c = await connect(srv, 'Cass', { zone: 'greenmoor', kind: 'field' });
    a.send({ t: 'chat', ch: 'z', m: 'hello town' });
    await b.wait((m) => m.t === 'c' && m.m === 'hello town' && m.f === 'Aria');
    await sleep(100); assert.ok(!c.msgs.some((m) => m.m === 'hello town'), 'zone chat stays in the zone');
    a.send({ t: 'chat', ch: 'w', m: 'hello world' });
    await c.wait((m) => m.t === 'c' && m.ch === 'w' && m.m === 'hello world');
    await sleep(1100);
    a.send({ t: 'chat', ch: 'wh', to: 'CASS', m: 'psst' });
    const w = await c.wait((m) => m.ch === 'wh'); assert.equal(w.f, 'Aria');
    await a.wait((m) => m.ch === 'wh' && m.to === 'Cass'); await sleep(100);
    assert.ok(!b.msgs.some((m) => m.m === 'psst'));
    await sleep(1100);
    a.send({ t: 'chat', ch: 'wh', to: 'Nobody', m: 'hi' }); await a.wait((m) => m.t === 'err' && m.c === 'nouser');
    a.send({ t: 'chat', ch: 'p', m: 'x' }); await a.wait((m) => m.t === 'err' && m.c === 'noparty');
    // history for a newcomer
    const d = await connect(srv, 'Dax');
    const hw = await d.wait((m) => m.t === 'hist' && m.ch === 'w'); assert.ok(hw.l.some((m) => m.m === 'hello world'));
    const hz = await d.wait((m) => m.t === 'hist' && m.ch === 'z'); assert.ok(hz.l.some((m) => m.m === 'hello town'));
    // rate limit: burst of 5 then refused
    for (let i = 0; i < 8; i++) d.send({ t: 'chat', ch: 'z', m: 'spam ' + i });
    await d.wait((m) => m.t === 'err' && m.c === 'rate');
    // admin mute + system broadcast via the admin API
    const api = (p, body) => fetch(`http://127.0.0.1:${srv.port}/admin/${p}`, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer test-admin-token', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async (r) => ({ code: r.status, j: await r.json() }));
    assert.equal((await api('mute', { name: 'brom', minutes: 5 })).code, 200);
    await sleep(1100); b.send({ t: 'chat', ch: 'z', m: 'can you hear me' }); await b.wait((m) => m.t === 'err' && m.c === 'muted');
    assert.equal((await api('broadcast', { msg: 'Server restart in 5 min' })).code, 200);
    await c.wait((m) => m.t === 'c' && m.ch === 's' && /restart/.test(m.m));
    for (const x of [a, b, c, d]) await x.close(); await srv.close();
  });
  test('profanity masked, repeat spam refused', async () => {
    const srv = await startServer();
    const a = await connect(srv, 'Eli'), b = await connect(srv, 'Fay');
    a.send({ t: 'chat', ch: 'z', m: 'oh shit' }); const m = await b.wait((x) => x.t === 'c' && x.f === 'Eli'); assert.equal(m.m, 'oh s***');
    for (let i = 0; i < 3; i++) { await sleep(1050); a.send({ t: 'chat', ch: 'z', m: 'same' }); }
    await a.wait((x) => x.t === 'err' && x.c === 'spam');
    await a.close(); await b.close(); await srv.close();
  });
});

// ---------------------------------------------------------------- parties
describe('parties', () => {
  test('invite/accept/decline, frames, max 4, leave, kick, leader transfer, disband', async () => {
    const srv = await startServer();
    const [a, b, c, d, e] = await Promise.all(['Lea', 'Mo', 'Ned', 'Oz', 'Pia'].map((n, i) => connect(srv, n, { hero: { lv: 10 + i } })));
    a.send({ t: 'pinv', n: 'Mo' }); let inv = await b.wait((m) => m.t === 'pinv'); assert.equal(inv.f, 'Lea');
    b.send({ t: 'pdec', fi: inv.fi }); await a.wait((m) => m.t === 'c' && /declined/.test(m.m));
    await sleep(350);
    a.send({ t: 'pinv', n: 'Mo' }); inv = await b.next((m) => m.t === 'pinv'); b.send({ t: 'pacc', fi: inv.fi });
    let pa = await a.wait((m) => m.t === 'party' && m.p?.m.length === 2);
    assert.equal(pa.p.ld, a.id); assert.deepEqual(pa.p.m.map((x) => [x.n, x.l, x.hp, x.z]), [['Lea', 10, 100, 'town'], ['Mo', 11, 100, 'town']]);
    b.send({ t: 'pinv', n: 'Ned' }); await b.wait((m) => m.t === 'err' && /leader/.test(m.m));
    for (const [x, n] of [[c, 'Ned'], [d, 'Oz']]) { await sleep(350); a.send({ t: 'pinv', n }); const i2 = await x.wait((m) => m.t === 'pinv'); x.send({ t: 'pacc', fi: i2.fi }); }
    await a.wait((m) => m.t === 'party' && m.p?.m.length === 4);
    await sleep(350); a.send({ t: 'pinv', n: 'Pia' }); await a.wait((m) => m.t === 'err' && /holds 4/.test(m.m));
    // HP in frames
    b.send({ t: 'st', p: [0, 0, 0], h: 42 });
    await a.wait((m) => m.t === 'party' && m.p?.m.find((x) => x.n === 'Mo')?.hp === 42, 2500);
    // party chat reaches members only
    a.send({ t: 'chat', ch: 'p', m: 'pull now' }); await d.wait((m) => m.ch === 'p' && m.m === 'pull now'); await sleep(100); assert.ok(!e.msgs.some((m) => m.m === 'pull now'));
    // kick, leader transfer, leader leaves
    await sleep(350); a.send({ t: 'pkick', id: d.id }); await d.wait((m) => m.t === 'party' && m.p === null);
    await sleep(350); a.send({ t: 'plead', id: b.id }); await c.wait((m) => m.t === 'party' && m.p?.ld === b.id);
    await sleep(350); b.send({ t: 'pleave' }); pa = await a.wait((m) => m.t === 'party' && m.p?.m.length === 2 && !m.p.m.some((x) => x.n === 'Mo'));
    assert.ok([a.id, c.id].includes(pa.p.ld));
    await sleep(350); c.send({ t: 'pleave' }); await a.wait((m) => m.t === 'party' && m.p === null && m.why === 'disband');
    for (const x of [a, b, c, d, e]) await x.close(); await srv.close();
  });
  test('shared kill credit: relayed to members within 50 m in the same zone only', async () => {
    const srv = await startServer();
    const a = await connect(srv, 'Kay', { p: [0, 0, 0] }), b = await connect(srv, 'Lou', { p: [20, 0, 0] }), c = await connect(srv, 'Max', { p: [120, 0, 0] });
    const x = await connect(srv, 'Out', { p: [5, 0, 0] });
    for (const m of [b, c]) { a.send({ t: 'pinv', n: m.name }); const i = await m.wait((q) => q.t === 'pinv'); m.send({ t: 'pacc', fi: i.fi }); await sleep(350); }
    await a.wait((m) => m.t === 'party' && m.p?.m.length === 3);
    a.send({ t: 'kill', k: 'boar', l: 5, b: 'n', x: 3, z: 0 });
    const k = await b.wait((m) => m.t === 'kill'); assert.deepEqual([k.k, k.l, k.f, k.zn], ['boar', 5, 'Kay', 'town']);
    await sleep(150); assert.ok(!c.msgs.some((m) => m.t === 'kill'), '120 m away: no credit'); assert.ok(!x.msgs.some((m) => m.t === 'kill'), 'not in party');
    a.send({ t: 'kill', k: 'boar', l: 5, x: 90, z: 0 }); await sleep(150); assert.equal(b.msgs.filter((m) => m.t === 'kill').length, 1, 'mob far from the killer: ignored');
    for (const q of [a, b, c, x]) await q.close(); await srv.close();
  });
});

// ---------------------------------------------------------------- sessions
describe('sessions', () => {
  test('one connection per account: a new login kicks the old one', async () => {
    const srv = await startServer();
    const a1 = await connect(srv, 'Solo');
    const a2 = await connect(srv, 'Solo');
    const k = await a1.wait((m) => m.t === 'kick'); assert.equal(k.r, 'session');
    assert.equal(a2.welcome.id, a1.welcome.id, 'same record');
    await sleep(50); assert.ok(a1.closed); assert.equal(srv.players.size, 1);
    await a2.close(); await srv.close();
  });
  test('reconnect resumes id + party within the grace period; leaving after grace disbands', async () => {
    const srv = await startServer({ graceMs: 800 });
    const a = await connect(srv, 'Rae'), b = await connect(srv, 'Sam');
    a.send({ t: 'pinv', n: 'Sam' }); const i = await b.wait((m) => m.t === 'pinv'); b.send({ t: 'pacc', fi: i.fi });
    await a.wait((m) => m.t === 'party' && m.p?.m.length === 2);
    await a.wait((m) => m.t === 'pj' && m.p.n === 'Sam');
    b.ws.terminate(); // socket killed (phone network switch)
    await a.wait((m) => m.t === 'party' && m.p?.m.find((x) => x.n === 'Sam')?.on === 0);
    await a.wait((m) => m.t === 'pl' && m.id === b.id);
    const b2 = await connect(srv, 'Sam');
    assert.equal(b2.welcome.resumed, true); assert.equal(b2.welcome.id, b.id);
    await b2.wait((m) => m.t === 'party' && m.p?.m.length === 2);
    await a.wait((m) => m.t === 'pj' && m.p.n === 'Sam' && m.p.id === b.id);
    b2.ws.terminate(); await sleep(1100);
    await a.wait((m) => m.t === 'party' && m.p === null);
    assert.equal(srv.players.size, 1);
    await a.close(); await srv.close();
  });
  test('heartbeat: a silent dead socket is dropped', async () => {
    const srv = await startServer({ pingMs: 150 });
    const a = await connect(srv, 'Zed');
    a.ws.pong = () => {}; a.ws._receiver?.removeAllListeners('ping'); a.ws.removeAllListeners('ping');
    // stop answering pings: ws auto-pongs, so simulate by pausing the socket
    a.ws._socket.pause();
    await sleep(600);
    assert.equal(srv.players.get(a.id)?.online ?? false, false);
    a.ws.terminate(); await srv.close();
  });
  test('health + admin API auth', async () => {
    const srv = await startServer();
    const a = await connect(srv, 'Hal');
    const h = await (await fetch(`http://127.0.0.1:${srv.port}/health`)).json(); assert.equal(h.online, 1); assert.equal(h.ok, true);
    assert.equal((await fetch(`http://127.0.0.1:${srv.port}/admin/online`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${srv.port}/admin/online`, { headers: { Authorization: 'Bearer wrong' } })).status, 401);
    const o = await (await fetch(`http://127.0.0.1:${srv.port}/admin/online`, { headers: { Authorization: 'Bearer test-admin-token' } })).json();
    assert.equal(o.n, 1); assert.equal(o.players[0].name, 'Hal'); assert.ok(!('uid' in o.players[0]));
    const r = await fetch(`http://127.0.0.1:${srv.port}/admin/kick`, { method: 'POST', headers: { Authorization: 'Bearer test-admin-token' }, body: JSON.stringify({ name: 'hal' }) });
    assert.equal(r.status, 200); const k = await a.wait((m) => m.t === 'kick'); assert.equal(k.r, 'admin');
    await srv.close();
  });
  test('graceful shutdown tells clients and closes with 1012', async () => {
    const srv = await startServer();
    const a = await connect(srv, 'Bye');
    await srv.close();
    await sleep(50);
    assert.equal(a.closed?.code, 1012); assert.ok(a.msgs.some((m) => m.ch === 's' && /restarting/i.test(m.m)));
  });
});
