// Google Sign-In accepts only an email address Google has verified
// (worker/google-auth.js handleCallback). An unverified or missing email
// creates no user, no Google connection and no session, on the website and
// in the iPhone app's flow alike; a verified one signs in as before.
// Fake KV and D1 as in tests/app-signin.test.mjs; no network.

import { webcrypto } from 'node:crypto';
import { googleAuth } from '../worker/google-auth.js';

let pass = 0, fail = 0;
const check = (label, cond) => { if (cond) { pass++; console.log(`  ok — ${label}`); } else { fail++; console.log(`  FAIL — ${label}`); } };

function fakeKV() {
  const store = new Map();
  return { async get(k) { return store.has(k) ? store.get(k) : null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); }, _store: store };
}
function fakeD1() {
  const users = new Map(), conns = new Map();
  const stmt = sql => {
    const s = { _args: [] };
    s.bind = (...a) => { s._args = a; return s; };
    s.run = async () => {
      if (/INSERT INTO users/.test(sql)) users.set(s._args[0], { id: s._args[0] });
      else if (/INSERT INTO google_connections/.test(sql)) conns.set(s._args[2], s._args[1]);
      return { success: true };
    };
    s.first = async () => (/SELECT user_id FROM google_connections WHERE google_sub = \?/.test(sql) && conns.has(s._args[0]) ? { user_id: conns.get(s._args[0]) } : null);
    s.all = async () => ({ results: [] });
    return s;
  };
  return { prepare: stmt, batch: async () => [], _users: users, _conns: conns };
}
const makeEnv = () => ({
  TESLA_SESSIONS: fakeKV(), cybercabhunter_db: fakeD1(), FRONTEND_URL: 'https://cybercabhunter.com/',
  GOOGLE_CLIENT_ID: 'test-google-client-id', GOOGLE_CLIENT_SECRET: 'test-google-client-secret', GOOGLE_REDIRECT_URI: 'https://cybercabhunter.com/oauth/google/callback'
});
const b64url = bytes => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const VERIFIER = b64url(webcrypto.getRandomValues(new Uint8Array(32)));
const CHALLENGE = b64url(new Uint8Array(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(VERIFIER))));

const realFetch = globalThis.fetch;
const google = profile => { globalThis.fetch = async url => {
  if (String(url).includes('oauth2.googleapis.com/token')) return Response.json({ access_token: 'tok' });
  if (String(url).includes('userinfo')) return Response.json(profile);
  throw new Error('unexpected fetch ' + url);
}; };
const start = (env, qs = '') => googleAuth.startOAuth(new Request(`https://cybercabhunter.com/oauth/google/start${qs}`), env);
const stateOf = resp => new URL(resp.headers.get('Location')).searchParams.get('state');
const callback = (env, state) => googleAuth.handleCallback(new Request(`https://cybercabhunter.com/oauth/google/callback?code=gcode&state=${state}`), env);
const sessions = env => [...env.TESLA_SESSIONS._store.keys()].filter(k => k.startsWith('session:') || k.startsWith('google_app_code:'));

try {
  const cases = [
    ['email_verified false', { sub: 's1', email: 'a@example.com', email_verified: false, name: 'A' }],
    ['email_verified missing', { sub: 's2', email: 'b@example.com', name: 'B' }],
    ['email_verified as the string "true"', { sub: 's3', email: 'c@example.com', email_verified: 'true', name: 'C' }],
    ['no email at all', { sub: 's4', email_verified: true, name: 'D' }]
  ];
  console.log('1. Website flow: rejected without creating anything');
  for (const [label, profile] of cases) {
    const env = makeEnv(); google(profile);
    const r = await callback(env, stateOf(await start(env)));
    check(`${label}: 302 to ?signin=unverified_email`, r.status === 302 && r.headers.get('Location') === 'https://cybercabhunter.com/?signin=unverified_email');
    check(`${label}: no user, no Google connection, no session`, env.cybercabhunter_db._users.size === 0 && env.cybercabhunter_db._conns.size === 0 && sessions(env).length === 0);
  }

  console.log('2. App flow: rejected back to the app, no one-time code');
  {
    const env = makeEnv(); google(cases[0][1]);
    const r = await callback(env, stateOf(await start(env, `?app=ios&challenge=${CHALLENGE}`)));
    check('302 to cybercabhunter://oauth/callback?signin=unverified_email', r.status === 302 && r.headers.get('Location') === 'cybercabhunter://oauth/callback?signin=unverified_email');
    check('no user and no app code', env.cybercabhunter_db._users.size === 0 && sessions(env).length === 0);
  }

  console.log('3. A verified email signs in as before');
  {
    const env = makeEnv(); google({ sub: 's5', email: 'e@example.com', email_verified: true, name: 'E' });
    const r = await callback(env, stateOf(await start(env)));
    check('302 with a session handed back', r.status === 302 && /\?signin=success.*#tesla_session=[a-f0-9]+$/.test(r.headers.get('Location')));
    check('one user and one Google connection', env.cybercabhunter_db._users.size === 1 && env.cybercabhunter_db._conns.size === 1);
  }
} finally {
  globalThis.fetch = realFetch;
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
