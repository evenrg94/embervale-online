// Local stand-in for the Supabase REST API (tests only): the multiplayer server reads hero rows and calls submit_honor.
// POST /__seed {id, user_id, level, data} adds a row; GET /__calls lists submit_honor calls. Usage: node test/mock_rest.mjs PORT
import http from 'node:http';
const rows = new Map(), calls = [];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const j = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/__seed') { const r = JSON.parse(body); rows.set(r.id, r); return j(200, { ok: true }); }
    if (u.pathname === '/__calls') return j(200, calls);
    if (u.pathname === '/rest/v1/characters') { const id = (u.searchParams.get('id') || '').replace(/^eq\./, ''); const r = rows.get(id); return j(200, r ? [r] : []); }
    if (u.pathname === '/rest/v1/game_knobs') return j(200, Object.entries(JSON.parse(process.env.MOCK_KNOBS || '{}')).map(([key, value]) => ({ key, value }))); // MOCK_KNOBS='{"k":1}' (tests)
    if (u.pathname === '/rest/v1/rpc/submit_honor') { const a = JSON.parse(body); const auth = req.headers.authorization || ''; calls.push({ ...a, as: auth.replace(/^Bearer dev:/, 'dev:').slice(0, 40) }); return j(200, { ok: true, awarded: Math.min(150, a.p_amount), total: a.p_amount, bracket: a.p_bracket }); }
    j(404, { message: 'not found' });
  });
});
srv.listen(+process.argv[2] || 8790, () => console.log('mock rest on', srv.address().port));
