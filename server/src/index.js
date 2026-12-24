// Entry point: env config, start, graceful shutdown. See server/README.md.
import { createMpServer } from './server.js';

const env = process.env;
if (env.MP_DEV_AUTH === '1' && env.NODE_ENV === 'production') { console.error('MP_DEV_AUTH=1 is refused in production'); process.exit(1); }
const srv = createMpServer({
  port: +env.PORT || 8787,
  supabaseUrl: env.SUPABASE_URL || '',
  jwtSecret: env.SUPABASE_JWT_SECRET || '',
  publishableKey: env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_sJWJHfcvHKBAuiwCDpc-aQ_GnGj1H3y', // public by design (also in js/net.js)
  jwksUrl: env.SUPABASE_JWKS_URL || '',
  devAuth: env.MP_DEV_AUTH === '1',
  adminToken: env.MP_ADMIN_TOKEN || '',
  corsOrigin: env.MP_CORS_ORIGIN || '*',
  motd: env.MP_MOTD || '',
  tickHz: +env.MP_TICK_HZ || 10,
  mobs: env.MP_MOBS === '1',
  ...(env.MP_CONN_BURST ? { connBurst: +env.MP_CONN_BURST, connRate: +env.MP_CONN_RATE || 50 } : {}), // load tests from one machine // shared field monsters for everyone (also game knob mpMobs = 1)
});
const port = await srv.listen(+env.PORT || 8787, env.HOST || '0.0.0.0');
console.log(JSON.stringify({ t: new Date().toISOString(), ev: 'start', port, auth: srv.config.devAuth ? 'dev+' : '', admin: !!env.MP_ADMIN_TOKEN }));

let closing = false;
async function shutdown(sig) {
  if (closing) return; closing = true;
  console.log(JSON.stringify({ t: new Date().toISOString(), ev: 'shutdown', sig }));
  const t = setTimeout(() => process.exit(0), 8000); t.unref();
  try { await srv.close(); } catch {}
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
