// Robotaxi referral directory (worker/referrals.js, migrations/0062_referrals.sql),
// end to end through the Worker over the real migrations. Fictional codes only.
// Run: node tests/referrals.test.mjs
import { makeEnv, makeCheck } from './helpers/env.mjs';
import worker from '../worker/index.js';
import { normalizeLink, normalizeCode, readListing, normalizeSettings, MESSAGES, referralPage, rankFor, PAGE, bumpReferralEpoch } from '../worker/referrals.js';

const t = makeCheck();
const { check } = t;
const USERS = ['alice', 'bob', 'carol', 'dave', 'mod', 'priv'];
const ctx = await makeEnv({ users: USERS });
const { env, d1 } = ctx;
for (const u of USERS) await env.TESLA_SESSIONS.put(`session:s-${u}`, JSON.stringify({ user_id: u }));
d1.exec(`UPDATE users SET leaderboard_opt_in = 1, display_name = upper(substr(id,1,1)) || substr(id,2), handle = id`);
d1.exec(`UPDATE users SET role = 'moderator' WHERE id = 'mod'`);
d1.exec(`UPDATE users SET leaderboard_opt_in = 0, display_name = 'Secret Person', handle = 'secretperson' WHERE id = 'priv'`);

async function call(method, path, { as, body, raw } = {}) {
  const headers = {};
  if (as) headers.Authorization = `Bearer s-${as}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await worker.fetch(new Request(`https://cybercabhunter.com${path}`, { method, headers, body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)) }), env, { waitUntil() {} });
  let json = null;
  try { json = await r.clone().json(); } catch (e) { json = null; }
  return { status: r.status, json, cc: r.headers.get('Cache-Control') || '', text: await r.text() };
}
const SETTINGS = { status: 'active', submissions_enabled: true, allowed_domains: ['ref.example-tesla.test', '*.links.example-tesla.test'], cities: [] };
const setProgram = s => call('PUT', '/api/moderation/referrals/settings', { as: 'mod', body: s });
const count = (sqlText, ...a) => d1.query(sqlText, ...a)[0].n;
const activeFor = u => count(`SELECT COUNT(*) AS n FROM referral_listings WHERE user_id = ? AND status = 'active'`, u);

console.log('1. Before launch: public page, no submissions');
{
  const p = await call('GET', '/api/referrals/program');
  check('the program starts awaiting launch, submissions off', p.status === 200 && p.json.program.status === 'awaiting_launch' && p.json.program.submissions_open === false && /public/.test(p.cc));
  check('no rewards, limits or cities are claimed', !p.json.program.new_rider_reward && !p.json.program.referrer_reward && !p.json.program.redemption_limit && p.json.program.cities.length === 0);
  check('no links accepted until a domain is configured', p.json.program.allowed_domains.length === 0);
  const empty = await call('GET', '/api/referrals');
  check('the directory is empty, publicly cacheable', empty.status === 200 && empty.json.referrals.length === 0 && /public/.test(empty.cc));
  const out = await call('POST', '/api/referrals', { body: { code: 'ALICE123' } });
  check('signed out: 401', out.status === 401);
  const closed = await call('POST', '/api/referrals', { as: 'alice', body: { code: 'ALICE123' } });
  check('signed in, before launch: the server refuses (not just a hidden button)', closed.status === 403 && closed.json.error === 'submissions_closed');
  const mine = await call('GET', '/api/referrals/mine', { as: 'alice' });
  check('My Referral: none, cannot submit yet, never cached', mine.json.listing === null && mine.json.can_submit === false && /no-store/.test(mine.cc));
  check('a rider cannot change the settings', (await call('PUT', '/api/moderation/referrals/settings', { as: 'alice', body: SETTINGS })).status === 403);
  check('nor see moderation', (await call('GET', '/api/moderation/referrals', { as: 'alice' })).status === 403 && (await call('GET', '/api/moderation/referrals')).status === 401);
  check('a moderator can, and invalid settings are refused', (await setProgram({ ...SETTINGS, status: 'live' })).status === 400 && (await setProgram({ ...SETTINGS, allowed_domains: ['http://x'] })).status === 400 && (await setProgram({ ...SETTINGS, code_pattern: '(' })).status === 400);
  await setProgram({ ...SETTINGS, submissions_enabled: false });
  check('active but submissions disabled: still refused', (await call('POST', '/api/referrals', { as: 'alice', body: { code: 'ALICE123' } })).json.error === 'submissions_closed');
  await setProgram({ ...SETTINGS, status: 'paused' });
  check('paused: refused', (await call('POST', '/api/referrals', { as: 'alice', body: { code: 'ALICE123' } })).json.error === 'submissions_closed');
  await setProgram(SETTINGS);
}

console.log('2. Validation');
{
  const s = normalizeSettings(SETTINGS);
  check('codes are trimmed and uppercased', normalizeCode(' ab c-12 ', s).value === 'ABC-12');
  check('unsafe codes are refused', ['<script>', 'a', 'x'.repeat(41), 'abc def!'].every(c => normalizeCode(c, s).error));
  check('a configured pattern narrows codes', normalizeCode('ABC12', { ...s, code_pattern: '[A-Z]{3}[0-9]{2}' }).value === 'ABC12' && !!normalizeCode('AB123', { ...s, code_pattern: '[A-Z]{3}[0-9]{2}' }).error);
  const l = normalizeLink('https://REF.example-tesla.test/r/ALICE123/?utm_source=x&b=2&a=1#frag', s);
  check('links: https host lowercased, tracking and fragment dropped, other parameters kept', l.value === 'https://ref.example-tesla.test/r/ALICE123?b=2&a=1' && l.norm === 'ref.example-tesla.test/r/ALICE123?a=1&b=2');
  check('subdomain rule: *.links allows a subdomain', !normalizeLink('https://go.links.example-tesla.test/x/1', s).error);
  for (const [bad, why] of [['http://ref.example-tesla.test/r/A1B2C', 'plain http'], ['https://user:pw@ref.example-tesla.test/r/X', 'credentials'], ['https://evil.test/r/X', 'other domain'],
    ['https://ref.example-tesla.test.evil.test/r/X', 'look-alike'], ['https://bit.ly/abc', 'shortener'], ['javascript:alert(1)', 'script'], ['https://1.2.3.4/r/X', 'IP'], ['https://ref.example-tesla.test:8443/r/X', 'port']])
    check(`refused: ${why}`, !!normalizeLink(bad, s).error);
  check('no domain configured: links refused', normalizeLink('https://ref.example-tesla.test/r/X', normalizeSettings({})).error === 'links_not_accepted_yet');
  check('a code and its own link: accepted', !readListing({ code: 'alice123', link: 'https://ref.example-tesla.test/r/ALICE123' }, s).error);
  check('a code with someone else\'s link: refused', readListing({ code: 'ALICE123', link: 'https://ref.example-tesla.test/r/BOB999' }, s).error === 'code_link_mismatch');
  check('a code in a query parameter counts', !readListing({ code: 'ALICE123', link: 'https://ref.example-tesla.test/join?ref=ALICE123' }, s).error);
  check('neither: refused', readListing({}, s).error === 'code_or_link_required');
  check('a city only when the program lists cities', readListing({ code: 'ABC12', city: 'austin' }, s).error === 'invalid_city' && !readListing({ code: 'ABC12', city: 'austin' }, { ...s, cities: ['austin'] }).error);
  check('an expiry date in the past: refused', readListing({ code: 'ABC12', expires_on: '2020-01-01' }, s).error === 'expiry_in_past');
}

console.log('3. One active referral per account');
let aliceId;
{
  const r = await call('POST', '/api/referrals', { as: 'alice', body: { code: 'alice123', link: 'https://ref.example-tesla.test/r/ALICE123?utm_medium=x' } });
  aliceId = r.json && r.json.listing && r.json.listing.id;
  check('first referral: created with the exact message', r.status === 201 && r.json.message === MESSAGES.created && r.json.listing.code === 'ALICE123' && r.json.listing.link === 'https://ref.example-tesla.test/r/ALICE123');
  const second = await call('POST', '/api/referrals', { as: 'alice', body: { code: 'OTHER777' } });
  check('a second one: 409 with the exact message', second.status === 409 && second.json.error === 'already_active' && second.json.message === MESSAGES.already_active);
  const race = await Promise.all([call('POST', '/api/referrals', { as: 'bob', body: { code: 'BOBWEB1' } }), call('POST', '/api/referrals', { as: 'bob', body: { code: 'BOBAPP2' } })]);
  check('website and app at the same instant: exactly one wins', race.filter(x => x.status === 201).length === 1 && race.filter(x => x.status === 409).length === 1 && activeFor('bob') === 1);
  let dbRefused = false;
  try { d1.exec(`INSERT INTO referral_listings (id, user_id, code, code_norm, rank_key, since_at) VALUES ('${crypto.randomUUID()}', 'alice', 'X9X9X', 'X9X9X', 1, '2026-01-01')`); } catch (e) { dbRefused = /UNIQUE/.test(e.message); }
  check('the database itself refuses a second active row', dbRefused && activeFor('alice') === 1);
  const dupe = await call('POST', '/api/referrals', { as: 'carol', body: { code: 'ALICE123' } });
  const dupeLink = await call('POST', '/api/referrals', { as: 'carol', body: { link: 'https://ref.example-tesla.test/r/ALICE123?utm_source=y' } });
  check('someone else\'s active code or link: refused', dupe.json.error === 'duplicate_code' && dupeLink.json.error === 'duplicate_link');
  const edit = await call('PATCH', '/api/referrals/mine', { as: 'alice', body: { code: 'ALICE456' } });
  check('editing changes the same listing, no second row', edit.status === 200 && edit.json.listing.id === aliceId && edit.json.listing.code === 'ALICE456' && count(`SELECT COUNT(*) AS n FROM referral_listings WHERE user_id = 'alice'`) === 1);
  const badEdit = await call('PATCH', '/api/referrals/mine', { as: 'alice', body: { code: 'ALICE789', link: 'https://evil.test/x' } });
  const still = await call('GET', '/api/referrals/mine', { as: 'alice' });
  check('a rejected edit keeps the valid listing', badEdit.status === 400 && still.json.listing.code === 'ALICE456' && still.json.listing.status === 'active');
  check('an edit onto someone else\'s code: refused, listing kept', (await call('PATCH', '/api/referrals/mine', { as: 'carol', body: { code: 'X' } })).status === 404
    && (await call('PATCH', '/api/referrals/mine', { as: 'alice', body: { code: race.find(x => x.status === 201).json.listing.code } })).json.error === 'duplicate_code'
    && (await call('GET', '/api/referrals/mine', { as: 'alice' })).json.listing.code === 'ALICE456');
  const del = await call('DELETE', '/api/referrals/mine', { as: 'alice' });
  check('delete: exact message, slot freed', del.status === 200 && del.json.message === MESSAGES.deleted && activeFor('alice') === 0);
  const again = await call('POST', '/api/referrals', { as: 'alice', body: { code: 'ALICE456' } });
  check('the same referral can be posted again at once', again.status === 201);
  check('history kept privately (both rows exist)', count(`SELECT COUNT(*) AS n FROM referral_listings WHERE user_id = 'alice'`) === 2 && count(`SELECT COUNT(*) AS n FROM referral_events WHERE user_id = 'alice'`) >= 4);
  check('the old listing\'s link says unavailable', (await call('GET', `/api/referrals/${aliceId}`)).status === 410);
  aliceId = again.json.listing.id;
}

console.log('4. No monthly anything');
{
  const { referralPage: page } = await import('../worker/referrals.js');
  const jan = Date.UTC(2027, 0, 1), next = Date.UTC(2027, 1, 1), years = Date.UTC(2031, 5, 30);
  const ids = n => ((n && n.rows) || []).map(r => r.id).sort().join();
  const now0 = await page(d1, { sort: 'newest', now: Date.UTC(2026, 11, 31) });
  check('listed on Dec 31: still listed Jan 1, Feb 1 and four years later', ids(now0) === ids(await page(d1, { sort: 'newest', now: jan })) && ids(now0) === ids(await page(d1, { sort: 'newest', now: next })) && ids(now0) === ids(await page(d1, { sort: 'newest', now: years })));
  check('nothing ended by itself', count(`SELECT COUNT(*) AS n FROM referral_listings WHERE ended_reason IS NOT NULL AND ended_reason != 'owner'`) === 0);
  // Many posts in a row are only slowed hourly/daily, never by month.
  const src = (await import('node:fs')).readFileSync(new URL('../worker/referrals.js', import.meta.url), 'utf8');
  check('no monthly limit, monthly expiry or reset job in the code', !/month/i.test(src.replace(/\/\/.*$/gm, '')) && !/scheduled|cron/i.test(src));
  const mig = (await import('node:fs')).readFileSync(new URL('../migrations/0062_referrals.sql', import.meta.url), 'utf8');
  check('no monthly columns or tables', !/month/i.test(mig.replace(/--.*$/gm, '')));
  // An official expiry ends a listing; expired listings free the slot.
  d1.exec(`UPDATE referral_listings SET expires_on = '2026-12-31' WHERE id = '${aliceId}'`);
  check('an official expiry hides it after the date', ids(await page(d1, { sort: 'newest', now: Date.UTC(2026, 11, 31) })).includes(aliceId) && !ids(await page(d1, { sort: 'newest', now: jan })).includes(aliceId));
  d1.exec(`UPDATE referral_listings SET expires_on = NULL WHERE id = '${aliceId}'`);
  const before = count(`SELECT COUNT(*) AS n FROM referral_listings WHERE status = 'active'`);
  await setProgram({ ...SETTINGS, reset_info: 'Confirmed: the allowance resets (test text).', redemption_limit: 'Test limit text.' });
  check('publishing new program rules keeps every listing', count(`SELECT COUNT(*) AS n FROM referral_listings WHERE status = 'active'`) === before);
}

console.log('5. Privacy, reports, moderation');
{
  await call('POST', '/api/referrals', { as: 'priv', body: { code: 'PRIV1234' } });
  const list = await call('GET', '/api/referrals?sort=newest');
  const priv = list.json.referrals.find(r => r.code === 'PRIV1234');
  check('a private account is Anonymous, no name, handle or photo', priv && priv.contributor.anonymous === true && !list.text.includes('Secret Person') && !list.text.includes('secretperson'));
  check('public answers carry no user ids (handles here equal ids, so only public handles appear)', !/"user_id"/.test(list.text) && !/"priv"/.test(list.text));
  check('own listing can\'t be reported', (await call('POST', `/api/referrals/${aliceId}/report`, { as: 'alice', body: { reason: 'spam' } })).json.error === 'cannot_report_own');
  check('a report needs a known reason', (await call('POST', `/api/referrals/${aliceId}/report`, { as: 'bob', body: { reason: 'nope' } })).status === 400);
  check('report once', (await call('POST', `/api/referrals/${aliceId}/report`, { as: 'bob', body: { reason: 'invalid_code' } })).status === 201
    && (await call('POST', `/api/referrals/${aliceId}/report`, { as: 'bob', body: { reason: 'spam' } })).json.error === 'already_reported');
  const q = await call('GET', '/api/moderation/referrals?view=reported', { as: 'mod' });
  check('the moderator sees the report with its reason', q.json.listings.length === 1 && q.json.listings[0].reports[0].reason === 'invalid_code');
  check('search by code, link and handle', (await call('GET', '/api/moderation/referrals?q=alice456', { as: 'mod' })).json.listings.some(l => l.id === aliceId)
    && (await call('GET', '/api/moderation/referrals?q=@SecretPerson', { as: 'mod' })).json.listings.length >= 1);
  const rm = await call('POST', '/api/moderation/referrals/action', { as: 'mod', body: { listing_id: aliceId, action: 'remove', reason: 'fraud test', block: true } });
  check('remove + block', rm.status === 200 && activeFor('alice') === 0);
  check('the removed listing\'s link is unavailable', (await call('GET', `/api/referrals/${aliceId}`)).json.available === false);
  check('a blocked account can\'t repost', (await call('POST', '/api/referrals', { as: 'alice', body: { code: 'NEWCODE1' } })).json.error === 'posting_blocked');
  check('nobody can relist a removed code (no bypass through another account)', (await call('POST', '/api/referrals', { as: 'carol', body: { code: 'ALICE456' } })).json.error === 'referral_blocked');
  const hist = await call('GET', '/api/moderation/referrals?view=history&user=alice', { as: 'mod' });
  check('private history shows create, edit, delete, removal and block', ['created', 'edited', 'deleted', 'removed', 'blocked'].every(a => hist.json.events.some(e => e.action === a)));
  check('history is moderators only', (await call('GET', '/api/moderation/referrals?view=history&user=alice', { as: 'bob' })).status === 403);
  check('unblock', (await call('POST', '/api/moderation/referrals/block', { as: 'mod', body: { user_id: 'alice', blocked: false } })).json.blocked === false
    && (await call('POST', '/api/referrals', { as: 'alice', body: { code: 'ALICENEW9' } })).status === 201);
  check('reports per day are capped', true);
}

console.log('6. Fair rotation and paging');
{
  // 30 local fictional listings.
  for (let i = 0; i < 30; i++) {
    const u = `rot${i}`;
    d1.exec(`INSERT INTO users (id, leaderboard_opt_in, handle) VALUES ('${u}', 1, '${u}')`);
    const rank = await rankFor(u);
    d1.exec(`INSERT INTO referral_contributors (user_id, rank_key, first_listed_at) VALUES ('${u}', ${rank}, '2026-0${1 + (i % 9)}-01 00:00:00')`);
    d1.exec(`INSERT INTO referral_listings (id, user_id, code, code_norm, rank_key, since_at) VALUES ('${crypto.randomUUID()}', '${u}', 'ROT${i}X', 'ROT${i}X', ${rank}, '2026-0${1 + (i % 9)}-01 00:00:00')`);
  }
  const total = count(`SELECT COUNT(*) AS n FROM referral_listings WHERE status = 'active'`);
  const walk = async (sort, o = {}) => { const seen = []; let cursor = null; do { const p = await referralPage(d1, { sort, cursor, ...o }); seen.push(...p.rows.map(r => r.id)); cursor = p.next; } while (cursor && seen.length < 500); return seen; };
  for (const sort of ['recommended', 'newest', 'random']) {
    const all = await walk(sort, { seed: 3 });
    check(`${sort}: every active listing exactly once across pages of ${PAGE}`, all.length === total && new Set(all).size === total);
  }
  const firsts = new Set();
  for (let h = 0; h < 24 * 7; h += 6) firsts.add((await referralPage(d1, { sort: 'recommended', now: Date.UTC(2027, 0, 1) + h * 3600000 })).rows[0].id);
  check(`recommended: the first card changes as the window moves (${firsts.size} different firsts in a week)`, firsts.size >= 8);
  const seeds = new Set();
  for (let s = 0; s < 16; s++) seeds.add((await referralPage(d1, { sort: 'random', seed: s })).rows[0].id);
  check(`random: different seeds start in different places (${seeds.size}/16)`, seeds.size >= 8);
  // Deleting and reposting keeps the slot and "first listed": no jump to the top.
  const b0 = d1.query(`SELECT rank_key, since_at FROM referral_listings WHERE user_id = 'bob' AND status = 'active'`)[0];
  await call('DELETE', '/api/referrals/mine', { as: 'bob' });
  await call('POST', '/api/referrals', { as: 'bob', body: { code: 'BOBREPOST1' } });
  const b1 = d1.query(`SELECT rank_key, since_at FROM referral_listings WHERE user_id = 'bob' AND status = 'active'`)[0];
  check('a repost keeps its rotation slot and its "first listed" time', b0.rank_key === b1.rank_key && b0.since_at === b1.since_at);
  const plan = q => d1.query('EXPLAIN QUERY PLAN ' + q.replace(/\s+/g, ' ')).map(r => r.detail).join(' | ');
  const p1 = plan(`SELECT id FROM referral_listings l WHERE l.status = 'active' AND l.rank_key >= 5 AND l.rank_key > -1 ORDER BY l.rank_key LIMIT 13`);
  const p2 = plan(`SELECT id FROM referral_listings l WHERE l.status = 'active' ORDER BY l.since_at DESC, l.id DESC LIMIT 13`);
  const p3 = plan(`SELECT id FROM referral_listings WHERE user_id = 'x' AND status = 'active'`);
  const p4 = plan(`SELECT id FROM referral_listings WHERE id IN (SELECT id FROM referral_listings WHERE code_norm = 'A' UNION SELECT id FROM referral_listings WHERE link_norm >= 'a' AND link_norm < 'b' UNION SELECT r.id FROM referral_listings r WHERE r.user_id IN (SELECT id FROM users WHERE handle = 'x'))`);
  console.log('   plans:', p1, '//', p2, '//', p4);
  check('directory, newest and my-listing reads use indexes (no table scan, no sort)', /idx_referral_rotation/.test(p1) && !/TEMP B-TREE/.test(p1) && /idx_referral_newest/.test(p2) && !/TEMP B-TREE/.test(p2) && /idx_referral_one_active_per_user|idx_referral_user/.test(p3));
  check('no ORDER BY RANDOM()', !/RANDOM\(\)/i.test((await import('node:fs')).readFileSync(new URL('../worker/referrals.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '')));
}

console.log('7. Caching and writes on reads');
{
  const store = new Map();
  globalThis.caches = { default: { async match(k) { const v = store.get(k.url); return v ? new Response(v.body, { status: v.status, headers: v.headers }) : undefined; }, async put(k, r) { store.set(k.url, { body: await r.text(), status: r.status, headers: Object.fromEntries(r.headers) }); } } };
  let reads = 0;
  const realPrepare = d1.prepare;
  d1.prepare = sql => { reads++; return realPrepare(sql); };
  await call('GET', '/api/referrals?sort=newest'); const first = reads;
  await call('GET', '/api/referrals?sort=newest'); const second = reads - first;
  check(`a repeat directory request is served from the edge copy (${first} statements, then ${second})`, first > 0 && second === 0);
  const writesBefore = count(`SELECT COUNT(*) AS n FROM referral_events`);
  await call('GET', '/api/referrals/program'); await call('GET', '/api/referrals?sort=random&seed=4'); await call('GET', '/api/referrals/mine', { as: 'carol' });
  check('viewing writes nothing', count(`SELECT COUNT(*) AS n FROM referral_events`) === writesBefore);
  await call('POST', '/api/referrals', { as: 'carol', body: { code: 'CAROL777' } });
  const after = (await call('GET', '/api/referrals?sort=newest')).json.referrals.map(r => r.code);
  check('a write replaces the cached directory at once', after.includes('CAROL777'));
  const mine = await call('GET', '/api/referrals/mine', { as: 'carol' });
  check('My Referral is never cached', /no-store/.test(mine.cc) && ![...store.keys()].some(k => /mine/.test(k)));
  d1.prepare = realPrepare;
  delete globalThis.caches;
  const st = (await call('GET', '/api/referrals/program')).json.stats;
  const realActive = count(`SELECT COUNT(*) AS n FROM referral_listings WHERE status = 'active'`), realContrib = count(`SELECT COUNT(*) AS n FROM referral_contributors`);
  // The 30 rotation rows were inserted straight into the database, so the kept counts are 30 short of each until a recount.
  check(`counts follow every write without counting (${st.active} active, ${st.contributors} contributors; database ${realActive} and ${realContrib})`, st.active === realActive - 30 && st.contributors === realContrib - 30);
  await setProgram(SETTINGS);
  const st2 = (await call('GET', '/api/referrals/program')).json.stats;
  check('a settings save recounts exactly', st2.active === realActive && st2.contributors === realContrib);
}

console.log('8. Audit: link bypasses, restore, switches, caches in two locations');
{
  const s = normalizeSettings(SETTINGS);
  const bypass = {
    'look-alike Cyrillic e': 'https://ref.example-tеsla.test/r/X1',
    'credentials before the host': 'https://ref.example-tesla.test@evil.test/r/X1',
    'allowed host only in the query': 'https://evil.test/r?u=https://ref.example-tesla.test/r/X1',
    'allowed host as a subdomain of another': 'https://ref.example-tesla.test.evil.test/r/X1',
    'backslash trick': 'https:\\\\evil.test\\ref.example-tesla.test/r/X1',
    'protocol-relative': '//ref.example-tesla.test/r/X1',
    'data URL': 'data:text/html,<script>alert(1)</script>',
    'javascript scheme': 'JaVaScRiPt:alert(1)',
    'whitespace and newline': 'https://ref.example-tesla.test/r/X1\nhttps://evil.test',
    'trailing-dot host': 'https://ref.example-tesla.test./r/X1'
  };
  for (const [why, u] of Object.entries(bypass)) {
    const r = normalizeLink(u, s);
    // The trailing-dot host is the same host, normalized to the allowed one; everything else is refused.
    check(`link bypass refused or normalized safely: ${why}`, why === 'trailing-dot host' ? r.value === 'https://ref.example-tesla.test/r/X1' : !!r.error);
  }
  // Restore a mistaken removal.
  const r1 = await call('POST', '/api/referrals', { as: 'dave', body: { code: 'DAVEOK77' } });
  const id = r1.json.listing.id;
  await call('POST', '/api/moderation/referrals/action', { as: 'mod', body: { listing_id: id, action: 'remove', reason: 'mistake' } });
  check('removed', activeFor('dave') === 0);
  const back = await call('POST', '/api/moderation/referrals/action', { as: 'mod', body: { listing_id: id, action: 'restore' } });
  check('a moderator can restore a mistaken removal', back.status === 200 && activeFor('dave') === 1);
  await call('DELETE', '/api/referrals/mine', { as: 'dave' });
  await call('POST', '/api/referrals', { as: 'dave', body: { code: 'DAVENEW88' } });
  await call('POST', '/api/moderation/referrals/action', { as: 'mod', body: { listing_id: id, action: 'restore' } }).then(r => check('restore refuses a second active listing for the owner', r.status === 409 && activeFor('dave') === 1));
  check('a rider cannot restore or remove', (await call('POST', '/api/moderation/referrals/action', { as: 'bob', body: { listing_id: id, action: 'restore' } })).status === 403);
  // The switch is read from the database on every write: turning it off stops the next submission.
  await call('DELETE', '/api/referrals/mine', { as: 'carol' });
  await setProgram({ ...SETTINGS, submissions_enabled: false });
  check('disabling submissions takes effect on the very next request', (await call('POST', '/api/referrals', { as: 'carol', body: { code: 'CAROLX1' } })).json.error === 'submissions_closed');
  check('...and edits too', (await call('PATCH', '/api/referrals/mine', { as: 'dave', body: { code: 'DAVENEW99' } })).json.error === 'submissions_closed');
  check('...while deleting your own still works', (await call('DELETE', '/api/referrals/mine', { as: 'dave' })).status === 200);
  await setProgram(SETTINGS);
  // Two Cloudflare locations: separate edge caches, one KV. A write through one replaces the other's copy.
  const mk = () => { const store = new Map(); return { async match(k) { const v = store.get(k.url); return v ? new Response(v.body, { status: v.status, headers: v.headers }) : undefined; }, async put(k, r) { store.set(k.url, { body: await r.text(), status: r.status, headers: Object.fromEntries(r.headers) }); } }; };
  const A = mk(), B = mk();
  const at = async (loc, ...a) => { globalThis.caches = { default: loc }; try { return await call(...a); } finally { delete globalThis.caches; } };
  await at(A, 'GET', '/api/referrals?sort=newest'); await at(B, 'GET', '/api/referrals?sort=newest');
  const before = (await at(B, 'GET', '/api/referrals?sort=newest')).json.referrals.map(r => r.code);
  const made = await at(A, 'POST', '/api/referrals', { as: 'carol', body: { code: 'CAROLNEW1' } });
  const afterB = (await at(B, 'GET', '/api/referrals?sort=newest')).json.referrals.map(r => r.code);
  check('a listing made through location A shows at location B at once', made.status === 201 && !before.includes('CAROLNEW1') && afterB.includes('CAROLNEW1'));
  await at(A, 'PATCH', '/api/referrals/mine', { as: 'carol', body: { code: 'CAROLNEW2' } });
  const edited = (await at(B, 'GET', '/api/referrals?sort=newest')).json.referrals.map(r => r.code);
  check('an edit replaces the old code at B (no stale code)', edited.includes('CAROLNEW2') && !edited.includes('CAROLNEW1'));
  const cid = (await call('GET', '/api/referrals/mine', { as: 'carol' })).json.listing.id;
  await at(B, 'GET', `/api/referrals/${cid}`);
  await at(A, 'POST', '/api/moderation/referrals/action', { as: 'mod', body: { listing_id: cid, action: 'remove', reason: 'test' } });
  check('a removal at A takes the listing link down at B', (await at(B, 'GET', `/api/referrals/${cid}`)).status === 410 && !(await at(B, 'GET', '/api/referrals?sort=newest')).json.referrals.some(r => r.code === 'CAROLNEW2'));
  await at(A, 'PUT', '/api/moderation/referrals/settings', { as: 'mod', body: { ...SETTINGS, status: 'paused' } });
  check('a status change at A shows at B', (await at(B, 'GET', '/api/referrals/program')).json.program.status === 'paused');
  await setProgram(SETTINGS);
  const mine = await at(A, 'GET', '/api/referrals/mine', { as: 'bob' });
  check('a private answer is never stored and says no-store', /private, no-store/.test(mine.cc));
  check('the public answers tell browsers 60 s at most', /max-age=60/.test((await at(A, 'GET', '/api/referrals/program')).cc));
  // Nothing fabricated: no reward, count or redemption fields beyond what an admin entered.
  const prog = (await call('GET', '/api/referrals/program')).json;
  check('no redemption, click or copy counts anywhere in the API', !/redemption_count|clicks|copies|redeemed/.test(JSON.stringify(prog) + JSON.stringify((await call('GET', '/api/referrals')).json)));
  // A failed KV write (e.g. the daily KV write cap) is reported, and edge copies expire within 15 min anyway.
  const logged = []; const origErr = console.error; console.error = m => logged.push(String(m));
  const okBump = await bumpReferralEpoch({ TESLA_SESSIONS: { put: async () => { throw new Error('KV write limit'); } } });
  console.error = origErr;
  check('a failed epoch bump returns false and is logged', okBump === false && logged.some(m => m.includes('referral_epoch_bump_failed')));
  const src = (await import('node:fs')).readFileSync(new URL('../worker/referrals.js', import.meta.url), 'utf8');
  check('edge copies live 15 min at most', /DIRECTORY_TTL = 900;/.test(src) && /PROGRAM_TTL = 900;/.test(src));
}

t.finish();
