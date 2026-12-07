// Moderator early access to referral submissions (worker/referrals.js postingAccess),
// end to end through the Worker over the real migrations. Local fixtures and fictional
// codes only. Run: node tests/referrals-early-access.test.mjs
import { makeEnv, makeCheck } from './helpers/env.mjs';
import worker from '../worker/index.js';
import { postingAccess, normalizeSettings, rankFor } from '../worker/referrals.js';

const t = makeCheck();
const { check } = t;
const USERS = ['alice', 'bob', 'carol', 'mod', 'mod2', 'mod3', 'mod4'];
const ctx = await makeEnv({ users: USERS });
const { env, d1 } = ctx;
for (const u of USERS) await env.TESLA_SESSIONS.put(`session:s-${u}`, JSON.stringify({ user_id: u }));
d1.exec(`UPDATE users SET leaderboard_opt_in = 1, display_name = upper(substr(id,1,1)) || substr(id,2), handle = id`);
d1.exec(`UPDATE users SET role = 'moderator' WHERE id IN ('mod', 'mod2', 'mod3', 'mod4')`);

// Count every D1 statement and KV call the Worker makes (for the cost check).
const counts = { d1: 0, kvGet: 0, kvPut: 0, written: 0 };
const db = env.cybercabhunter_db, prep = db.prepare.bind(db), batch = db.batch.bind(db);
const sumChanges = r => (Array.isArray(r) ? r : [r]).reduce((n, x) => n + Number((x && x.meta && x.meta.changes) || 0), 0);
db.prepare = (...a) => {
  counts.d1++;
  const st = prep(...a);
  for (const m of ['run']) if (st[m]) { const f = st[m].bind(st); st[m] = async (...b) => { const r = await f(...b); counts.written += sumChanges(r); return r; }; }
  const bind = st.bind.bind(st);
  st.bind = (...b) => { const x = bind(...b); if (x.run && x !== st) { const f = x.run.bind(x); x.run = async (...c) => { const r = await f(...c); counts.written += sumChanges(r); return r; }; } return x; };
  return st;
};
db.batch = async list => { const r = await batch(list); counts.written += sumChanges(r); return r; };
const kv = env.TESLA_SESSIONS, kvGet = kv.get.bind(kv), kvPut = kv.put.bind(kv);
kv.get = (...a) => { counts.kvGet++; return kvGet(...a); };
kv.put = (...a) => { counts.kvPut++; return kvPut(...a); };
const measure = async fn => { const b = { ...counts }; const r = await fn(); return { r, d1: counts.d1 - b.d1, kvGet: counts.kvGet - b.kvGet, kvPut: counts.kvPut - b.kvPut, written: counts.written - b.written }; };

async function call(method, path, { as, body, headers: extra = {} } = {}) {
  const headers = { ...extra };
  if (as) headers.Authorization = `Bearer s-${as}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await worker.fetch(new Request(`https://cybercabhunter.com${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  let json = null;
  try { json = await r.clone().json(); } catch (e) { json = null; }
  return { status: r.status, json, cc: r.headers.get('Cache-Control') || '' };
}
const setProgram = s => call('PUT', '/api/moderation/referrals/settings', { as: 'mod', body: s });
const program = async () => (await call('GET', '/api/referrals/program')).json;
const activeFor = u => d1.query(`SELECT COUNT(*) AS n FROM referral_listings WHERE user_id = ? AND status = 'active'`, u)[0].n;
const AWAITING = { status: 'awaiting_launch', submissions_enabled: false };

console.log('0. The rule itself');
{
  const s = st => normalizeSettings(st);
  check('awaiting launch: moderators only, as early access', postingAccess(s(AWAITING), { moderator: true }) === 'moderator_early' && postingAccess(s(AWAITING), { moderator: false }) === null && postingAccess(s(AWAITING), null) === null);
  check('a moderator flag that is not exactly true grants nothing', postingAccess(s(AWAITING), { moderator: 'true' }) === null && postingAccess(s(AWAITING), { moderator: 1 }) === null);
  check('paused, ended, or active with submissions off: nobody', ['paused', 'ended'].every(x => postingAccess(s({ status: x, submissions_enabled: true }), { moderator: true }) === null) && postingAccess(s({ status: 'active', submissions_enabled: false }), { moderator: true }) === null);
  check('a stray submissions_enabled before launch opens nothing to the public', postingAccess(s({ status: 'awaiting_launch', submissions_enabled: true }), { moderator: false }) === null);
  check('open: everyone signed in', postingAccess(s({ status: 'active', submissions_enabled: true }), { moderator: false }) === 'public');
}

console.log('1. Awaiting launch: the public is still closed');
let modListing;
{
  const p = await program();
  check('the program is awaiting launch, submissions off', p.program.status === 'awaiting_launch' && p.program.submissions_open === false);
  check('signed out: 401', (await call('POST', '/api/referrals', { body: { code: 'ALICE123' } })).status === 401);
  const a = await call('POST', '/api/referrals', { as: 'alice', body: { code: 'ALICE123' } });
  check('a regular user: 403 submissions_closed', a.status === 403 && a.json.error === 'submissions_closed');
  const forged = await call('POST', '/api/referrals', { as: 'alice', body: { code: 'ALICE123', moderator: true, early_access: true, role: 'moderator' }, headers: { 'X-Moderator': 'true', Cookie: 'moderator=1' } });
  check('a regular user claiming to be a moderator (body, header, cookie): still 403', forged.status === 403 && forged.json.error === 'submissions_closed');
  check('a regular user cannot edit either', (await call('PATCH', '/api/referrals/mine', { as: 'alice', body: { code: 'ALICE123' } })).json.error === 'submissions_closed');
  check('a forged moderator session (unknown user) gets nothing', (await call('POST', '/api/referrals', { headers: { Authorization: 'Bearer s-nobody' }, body: { code: 'X1X1X' } })).status === 401);
  check('nothing was written for alice', activeFor('alice') === 0);
  const am = (await call('GET', '/api/referrals/mine', { as: 'alice' })).json;
  check('alice\'s My Referral: no early access, cannot submit, not a moderator', am.early_access === false && am.can_submit === false && am.can_edit === false && am.moderator === false && am.submissions_open === false);
  const mm = await call('GET', '/api/referrals/mine', { as: 'mod' });
  check('the moderator\'s My Referral: early access, can submit, public still closed, never cached', mm.json.early_access === true && mm.json.can_submit === true && mm.json.submissions_open === false && /no-store/.test(mm.cc));
}

console.log('2. Moderator early access: submit, edit, delete, replace');
{
  const m = await measure(() => call('POST', '/api/referrals', { as: 'mod', body: { code: ' modcode1 ' } }));
  check('a moderator posts a code-only referral (normalized)', m.r.status === 201 && m.r.json.listing.code === 'MODCODE1' && m.r.json.listing.status === 'active');
  modListing = m.r.json.listing;
  globalThis.modCreateCost = m;
  const ev = d1.query(`SELECT detail FROM referral_events WHERE listing_id = ? AND action = 'created'`, modListing.id)[0];
  check('the history records it as early access', /"early_access":true/.test(ev.detail));
  const p = await program();
  check('the program is still awaiting launch, submissions off; the count shows the listing', p.program.status === 'awaiting_launch' && p.program.submissions_open === false && p.stats.active === 1);
  check('a second active referral: refused (one per account)', (await call('POST', '/api/referrals', { as: 'mod', body: { code: 'MODCODE2' } })).json.error === 'already_active' && activeFor('mod') === 1);
  check('links stay refused: no official domain configured (no bypass)', (await call('PATCH', '/api/referrals/mine', { as: 'mod', body: { link: 'https://ref.example-tesla.test/r/MODCODE1' } })).json.error === 'links_not_accepted_yet');
  check('an unsafe code is refused', (await call('PATCH', '/api/referrals/mine', { as: 'mod', body: { code: '<b>x</b>' } })).json.error === 'invalid_code');
  check('a city the program does not list is refused', (await call('PATCH', '/api/referrals/mine', { as: 'mod', body: { code: 'MODCODE1', city: 'austin' } })).json.error === 'invalid_city');
  const e = await call('PATCH', '/api/referrals/mine', { as: 'mod', body: { code: 'modcode9' } });
  check('the moderator edits it (same listing)', e.status === 200 && e.json.listing.code === 'MODCODE9' && e.json.listing.id === modListing.id);
  const d = await call('DELETE', '/api/referrals/mine', { as: 'mod' });
  check('deletes it', d.status === 200 && activeFor('mod') === 0);
  const r = await call('POST', '/api/referrals', { as: 'mod', body: { code: 'MODCODE3' } });
  check('and posts a replacement right away', r.status === 201 && activeFor('mod') === 1);
  modListing = r.json.listing;
  const c = (await call('GET', '/api/referrals')).json;
  check('the public directory lists it (signed out)', c.referrals.length === 1 && c.referrals[0].code === 'MODCODE3');
  check('no user ids in the public answer', !JSON.stringify(c).includes('"user_id"'));
  const row = d1.query(`SELECT rank_key FROM referral_listings WHERE id = ?`, modListing.id)[0];
  check('its rotation slot is the account\'s ordinary hash slot (no priority)', row.rank_key === await rankFor('mod'));
}

console.log('3. Every other rule still holds for moderators');
{
  check('a second moderator cannot list the same code', (await call('POST', '/api/referrals', { as: 'mod2', body: { code: 'modcode3' } })).json.error === 'duplicate_code');
  const two = await call('POST', '/api/referrals', { as: 'mod2', body: { code: 'MODTWO22' } });
  check('a second moderator can list their own', two.status === 201);
  check('a moderator removal still works', (await call('POST', '/api/moderation/referrals/action', { as: 'mod', body: { listing_id: two.json.listing.id, action: 'remove', reason: 'test' } })).status === 200);
  check('a removed code cannot be listed again, even by a moderator', (await call('POST', '/api/referrals', { as: 'mod3', body: { code: 'MODTWO22' } })).json.error === 'referral_blocked');
  check('blocking a moderator\'s posting works', (await call('POST', '/api/moderation/referrals/block', { as: 'mod', body: { user_id: 'mod2', blocked: true, reason: 'test' } })).status === 200);
  check('a blocked moderator cannot post', (await call('POST', '/api/referrals', { as: 'mod2', body: { code: 'MODTWO33' } })).json.error === 'posting_blocked');
  check('and My Referral says so', (await call('GET', '/api/referrals/mine', { as: 'mod2' })).json.can_submit === false);
  // Hourly create limit (6): post and delete until refused.
  let n = 0, last;
  for (let i = 0; i < 8; i++) {
    last = await call('POST', '/api/referrals', { as: 'mod3', body: { code: `LIMIT${i}AA` } });
    if (last.status !== 201) break;
    n++;
    await call('DELETE', '/api/referrals/mine', { as: 'mod3' });
  }
  check('the hourly create limit applies to moderators (6 per hour)', n === 6 && last.status === 429 && last.json.error === 'rate_limited');
  check('alice can report the moderator\'s referral', (await call('POST', `/api/referrals/${modListing.id}/report`, { as: 'alice', body: { reason: 'invalid_code' } })).status < 300);
  check('the public still cannot post', (await call('POST', '/api/referrals', { as: 'bob', body: { code: 'BOB12345' } })).json.error === 'submissions_closed');
}

console.log('4. Paused, ended, active with submissions off: no early access');
{
  for (const st of [{ status: 'paused', submissions_enabled: false }, { status: 'ended', submissions_enabled: false }, { status: 'paused', submissions_enabled: true }, { status: 'active', submissions_enabled: false }]) {
    await setProgram(st);
    const label = `${st.status}${st.submissions_enabled ? ' (submissions on)' : ''}`;
    check(`${label}: a moderator cannot post`, (await call('POST', '/api/referrals', { as: 'mod4', body: { code: 'MODFOUR4' } })).json.error === 'submissions_closed');
    check(`${label}: nor edit their listing`, (await call('PATCH', '/api/referrals/mine', { as: 'mod', body: { code: 'MODCODE7' } })).json.error === 'submissions_closed');
    const mm = (await call('GET', '/api/referrals/mine', { as: 'mod' })).json;
    check(`${label}: My Referral shows no early access`, mm.early_access === false && mm.can_edit === false && mm.can_delete === true);
  }
  check('the moderator\'s listing stayed active throughout', activeFor('mod') === 1);
  await setProgram(AWAITING);
  check('back to awaiting launch: early access returns', (await call('GET', '/api/referrals/mine', { as: 'mod' })).json.can_edit === true);
}

console.log('5. Public launch: submissions opened from the dashboard (local settings)');
{
  await setProgram({ status: 'active', submissions_enabled: true });
  const p = await program();
  check('the program is active and open', p.program.status === 'active' && p.program.submissions_open === true);
  const m = await measure(() => call('POST', '/api/referrals', { as: 'alice', body: { code: 'ALICE123' } }));
  check('a regular user can now post', m.r.status === 201);
  globalThis.publicCreateCost = m;
  check('the moderator\'s early listing is still active, unchanged', activeFor('mod') === 1 && d1.query(`SELECT id, code FROM referral_listings WHERE user_id = 'mod' AND status = 'active'`)[0].id === modListing.id);
  check('duplicates still refused (the moderator\'s code)', (await call('POST', '/api/referrals', { as: 'bob', body: { code: 'MODCODE3' } })).json.error === 'duplicate_code');
  const mm = (await call('GET', '/api/referrals/mine', { as: 'mod' })).json;
  check('the moderator now uses ordinary access (no early-access flag), can edit', mm.early_access === false && mm.can_edit === true);
  const dir = (await call('GET', '/api/referrals?sort=recommended')).json.referrals.map(x => x.code);
  check('both listings in the directory, in the ordinary rotation', dir.includes('MODCODE3') && dir.includes('ALICE123'));
  const ranks = d1.query(`SELECT user_id, rank_key FROM referral_listings WHERE status = 'active' ORDER BY rank_key`);
  check('order follows the accounts\' hash slots only', ranks.length === 2 && ranks[0].rank_key <= ranks[1].rank_key);
  await setProgram({ status: 'active', submissions_enabled: false });
  check('submissions switched off again while active: moderators get no special access', (await call('POST', '/api/referrals', { as: 'mod4', body: { code: 'MODFOUR4' } })).json.error === 'submissions_closed' && (await call('GET', '/api/referrals/mine', { as: 'mod' })).json.can_edit === false);
}

console.log('6. Cost: a moderator\'s early post costs what an ordinary post does');
{
  const a = globalThis.modCreateCost, b = globalThis.publicCreateCost;
  console.log(`   moderator early post: ${a.d1} D1 statements, ${a.written} rows written, ${a.kvGet} KV reads, ${a.kvPut} KV writes`);
  console.log(`   ordinary post:        ${b.d1} D1 statements, ${b.written} rows written, ${b.kvGet} KV reads, ${b.kvPut} KV writes`);
  check('same D1 statements, rows written and KV calls', a.d1 === b.d1 && a.written === b.written && a.kvGet === b.kvGet && a.kvPut === b.kvPut);
  const mine = await measure(() => call('GET', '/api/referrals/mine', { as: 'mod' }));
  console.log(`   My Referral: ${mine.d1} D1 statements, ${mine.kvGet} KV reads`);
  const pub = await measure(() => call('GET', '/api/referrals'));
  console.log(`   public directory: ${pub.d1} D1 statements, ${pub.kvGet} KV reads`);
}

console.log('7. Security review');
{
  await setProgram(AWAITING);
  // Refusals write nothing and leave the public caches alone.
  const rows = () => d1.query(`SELECT (SELECT COUNT(*) FROM referral_listings) + (SELECT COUNT(*) FROM referral_events) + (SELECT COUNT(*) FROM referral_contributors) AS n`)[0].n;
  const statsBefore = d1.query(`SELECT value FROM referral_settings WHERE key = 'stats'`)[0].value;
  const before = rows();
  const refused = [];
  refused.push(await measure(() => call('POST', '/api/referrals', { body: { code: 'NOAUTH11' } })));
  refused.push(await measure(() => call('POST', '/api/referrals', { as: 'bob', body: { code: 'BOBEARLY1', moderator: true } })));
  refused.push(await measure(() => call('PATCH', '/api/referrals/mine', { as: 'alice', body: { code: 'ALICE999' } })));
  refused.push(await measure(() => call('POST', '/api/referrals', { as: 'mod2', body: { code: 'BLOCKED11' } })));
  check('refused requests (signed out, regular user, regular edit, blocked moderator) write no rows', refused.every(m => m.written === 0) && rows() === before);
  check('and never bump the public cache epoch (no KV writes)', refused.every(m => m.kvPut === 0));
  check('alice\'s listing is unchanged by her refused edit', d1.query(`SELECT code FROM referral_listings WHERE user_id = 'alice' AND status = 'active'`)[0].code === 'ALICE123');
  check('the public counts are unchanged', d1.query(`SELECT value FROM referral_settings WHERE key = 'stats'`)[0].value === statsBefore);
  // Revoking the role takes effect on the next request.
  check('mod4 has early access', (await call('GET', '/api/referrals/mine', { as: 'mod4' })).json.early_access === true);
  d1.exec(`UPDATE users SET role = 'user' WHERE id = 'mod4'`);
  check('role removed: the next request has no early access', (await call('GET', '/api/referrals/mine', { as: 'mod4' })).json.early_access === false);
  check('role removed: posting is refused', (await call('POST', '/api/referrals', { as: 'mod4', body: { code: 'MODFOUR4' } })).json.error === 'submissions_closed');
  d1.exec(`UPDATE users SET role = 'moderator' WHERE id = 'mod4'`);
  // Privacy: a private moderator's early listing is Anonymous in public.
  d1.exec(`UPDATE users SET leaderboard_opt_in = 0, display_name = 'Hidden Mod', handle = 'hiddenmod' WHERE id = 'mod4'`);
  check('a private moderator can post early', (await call('POST', '/api/referrals', { as: 'mod4', body: { code: 'PRIVMOD44' } })).status === 201);
  const pub = await call('GET', '/api/referrals?sort=newest');
  const card = pub.json.referrals.find(x => x.code === 'PRIVMOD44');
  check('and shows as Anonymous, with no name, handle or user id', card && card.contributor.anonymous === true && !/Hidden Mod|hiddenmod|mod4/.test(JSON.stringify(pub.json)));
  // Own listing only: a moderator's PATCH/DELETE touch only their own row.
  const aliceBefore = d1.query(`SELECT code, status FROM referral_listings WHERE user_id = 'alice' AND status = 'active'`)[0];
  await call('PATCH', '/api/referrals/mine', { as: 'mod4', body: { code: 'PRIVMOD45' } });
  await call('DELETE', '/api/referrals/mine', { as: 'mod4' });
  const aliceAfter = d1.query(`SELECT code, status FROM referral_listings WHERE user_id = 'alice' AND status = 'active'`)[0];
  check('a moderator\'s edit and delete only touch their own listing', aliceAfter && aliceAfter.code === aliceBefore.code && aliceAfter.status === 'active');
  check('the program is still awaiting launch with submissions off', (await program()).program.status === 'awaiting_launch' && (await program()).program.submissions_open === false);
}

t.finish();
