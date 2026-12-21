// Verifies the Supabase access token (JWT) a client connects with. Never logs tokens.
//  (a) asymmetric keys (ES256/RS256, current Supabase default): JWKS from ${SUPABASE_URL}/auth/v1/.well-known/jwks.json
//  (b) legacy HS256: SUPABASE_JWT_SECRET
//  (c) fallback: GET ${SUPABASE_URL}/auth/v1/user with the token + publishable key (one network call per login, cached 60 s)
//  dev: MP_DEV_AUTH=1 also accepts unsigned "dev:<userId>" tokens (local tests only; refused when NODE_ENV=production).
import { createRemoteJWKSet, jwtVerify, decodeProtectedHeader } from 'jose';
import { createHash } from 'node:crypto';

export const hashId = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 10);

export function makeVerifier(o = {}) {
  const url = (o.supabaseUrl || '').replace(/\/+$/, '');
  const issuer = url ? `${url}/auth/v1` : undefined;
  const secret = o.jwtSecret ? new TextEncoder().encode(o.jwtSecret) : null;
  const jwksUrl = o.jwksUrl || (url ? `${url}/auth/v1/.well-known/jwks.json` : null);
  const jwks = jwksUrl ? createRemoteJWKSet(new URL(jwksUrl), { cacheMaxAge: 10 * 60e3, cooldownDuration: 30e3, timeoutDuration: 5000 }) : null;
  const fetchImpl = o.fetch || globalThis.fetch;
  const userCache = new Map(); // token hash -> {at, res}
  const dev = !!o.devAuth;

  const result = (p, via) => {
    if (!p || typeof p.sub !== 'string' || !p.sub || p.sub.length > 64) throw new Error('bad subject');
    if (p.role && p.role !== 'authenticated') throw new Error('bad role');
    return { uid: p.sub, anon: !!p.is_anonymous, exp: typeof p.exp === 'number' ? p.exp * 1000 : null, via };
  };

  async function viaUserEndpoint(token) {
    if (!url || !o.publishableKey) throw new Error('no fallback configured');
    const key = hashId(token);
    const c = userCache.get(key);
    if (c && Date.now() - c.at < 60e3) return c.res;
    const r = await fetchImpl(`${url}/auth/v1/user`, { headers: { apikey: o.publishableKey, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`user endpoint ${r.status}`);
    const u = await r.json();
    const res = result({ sub: u.id, is_anonymous: u.is_anonymous, role: u.role || 'authenticated' }, 'user');
    userCache.set(key, { at: Date.now(), res });
    if (userCache.size > 500) userCache.delete(userCache.keys().next().value);
    return res;
  }

  return {
    mode: [dev && 'dev', secret && 'hs256', jwks && 'jwks', url && o.publishableKey && 'user'].filter(Boolean).join('+') || 'none',
    async verify(token) {
      if (typeof token !== 'string' || token.length < 8 || token.length > 4096) throw new Error('no token');
      if (token.startsWith('dev:')) {
        if (!dev) throw new Error('dev tokens disabled');
        const uid = token.slice(4);
        if (!/^[\w-]{1,64}$/.test(uid)) throw new Error('bad dev token');
        return { uid, anon: false, exp: null, via: 'dev' };
      }
      let alg;
      try { alg = decodeProtectedHeader(token).alg; } catch { throw new Error('malformed token'); }
      const opts = { algorithms: [alg], clockTolerance: 30, ...(issuer ? { issuer } : {}), audience: 'authenticated' };
      if (alg === 'HS256') {
        if (secret) return result((await jwtVerify(token, secret, opts)).payload, 'hs256');
        return viaUserEndpoint(token); // HS256 project without the secret configured on the server
      }
      if (jwks) {
        try { return result((await jwtVerify(token, jwks, opts)).payload, 'jwks'); }
        catch (e) {
          // signature/expiry problems are final; key-set fetch problems fall back to the user endpoint
          if (/JWKS|fetch|timed out|ECONN|ENOTFOUND|No applicable key/i.test(`${e.code} ${e.message}`) && url && o.publishableKey) return viaUserEndpoint(token);
          throw e;
        }
      }
      return viaUserEndpoint(token);
    },
  };
}
