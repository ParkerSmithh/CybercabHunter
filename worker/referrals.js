// Robotaxi referral directory (public/referrals.html, the app's Referrals screen;
// migrations/0062_referrals.sql). One backend for the website and the app.
//
//   GET    /api/referrals/program                 public, edge-cached: program settings + counts
//   GET    /api/referrals?sort=&city=&seed=&cursor=  public, edge-cached: one page of active listings
//   GET    /api/referrals/:id                     public, edge-cached: one listing (410 once it is gone)
//   GET    /api/referrals/mine                    signed in, private: my listing and what I may do
//   POST   /api/referrals                         signed in: create my listing { code?, link?, city?, expires_on? }
//   PATCH  /api/referrals/mine                    signed in: edit my listing (same fields)
//   DELETE /api/referrals/mine                    signed in: delete my listing
//   POST   /api/referrals/:id/report              signed in: { reason, details? }
//   GET    /api/moderation/referrals?view=reported|active|ended|reposts|history&q=&user=
//   POST   /api/moderation/referrals/action       { listing_id, action: remove|unavailable|expire|restore|dismiss, reason?, block? }
//   POST   /api/moderation/referrals/block        { user_id, blocked, reason? }
//   GET    /api/moderation/referrals/settings     moderators: the full settings
//   PUT    /api/moderation/referrals/settings     moderators: replace the settings
//
// RULES (enforced here and in the database; the pages only mirror them):
//   - ONE active listing per account: a partial unique index
//     (idx_referral_one_active_per_user) refuses a second, even for two requests
//     at the same instant from the website and the app. An edit updates the
//     same row; a delete ends it and frees the slot at once. CybercabHunter's
//     own directory rule, not Tesla's limit.
//   - No monthly anything: no submission quota, no monthly expiry, no reset job.
//     A listing ends only when its owner deletes it, an official expiry date
//     passes, or a moderator ends it. Anti-spam limits are hourly/daily.
//   - Submissions need the program to be active AND submissions enabled
//     (referral_settings 'program'); before Tesla launches, both are off.
//     One narrow exception, moderator early access: while the program is
//     awaiting launch, a moderator (users.role, read on every request; never a
//     client flag) may post, edit and replace their OWN listing under every rule
//     below. Not when paused or ended, and not when an active program has
//     submissions switched off. See postingAccess().
//   - A link is accepted only on an allowed domain (empty until Tesla's real
//     domain is known), https, no credentials; tracking (utm_*) parameters are
//     dropped, every other parameter kept. A code and a link in one listing must
//     be the same referral (the link carries the code). No URL is ever built
//     from a code.
//   - No duplicate active code or link across accounts (partial unique indexes).
//     A code or link a moderator removed can't be listed again by anyone, and a
//     blocked account can't post: a removal can't be bypassed by reposting.
//   - Fair order: each account has a fixed rotation slot (a hash of the
//     account, kept across reposts); "Recommended" starts at a point that moves
//     every 6 hours and wraps around, "Random" at a point chosen from 16 seeds,
//     "Newest" by when the account first listed. No ORDER BY RANDOM(), no
//     popularity score, no paid or owner priority.
//   - Privacy: a private account (users.leaderboard_opt_in = 0) is "Anonymous".
//     Public responses never carry user ids; per-account answers are no-store.
//   - Nothing here tracks copies, clicks or redemptions.
//   - History (referral_events) is private to moderators.

import { tesla } from './tesla.js';
import { sha256Hex } from './account.js';
import { publicPerson } from './reviews.js';
import { profileEpoch } from './profile-cache.js';

export const STATUSES = ['awaiting_launch', 'active', 'paused', 'ended'];
export const REPORT_REASONS = ['invalid_code', 'expired', 'incorrect_reward', 'suspicious_link', 'spam', 'duplicate', 'other'];
export const LIMITS = { createsPerHour: 6, createsPerDay: 20, editsPerHour: 20, reportsPerDay: 20 };
export const PAGE = 12;
export const ROTATION_HOURS = 6;
export const RANDOM_SEEDS = 16;
// Every write and settings change bumps the referral epoch (a new cache key), and
// a profile change bumps the profile epoch, so other locations see a change once
// KV has spread the new epoch (about 60 s). Edge copies still expire after 15 min:
// if a KV write ever fails (e.g. the daily KV write cap), stale copies can't
// outlive that. Browsers keep 60 s at most.
const DIRECTORY_TTL = 900;
const PROGRAM_TTL = 900;
const EPOCH_KEY = 'referral_epoch';
// Codes: whatever Tesla's format turns out to be, never longer than this or
// outside these characters; the settings can narrow it further.
const CODE_SAFE = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;
const TRACKING_PARAM = /^(utm_[a-z]+|fbclid|gclid|mc_eid|igshid)$/i;
export const MESSAGES = {
  already_active: 'You already have an active referral. Edit or delete your existing referral to post a different one.',
  created: 'Your referral is now active. It will remain listed until you remove or replace it, unless it expires or is removed by moderation.',
  deleted: 'Your referral has been removed. You can submit a new referral at any time.'
};

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const fail = (error, status = 400, extra = {}) => Response.json({ success: false, error, ...(MESSAGES[error] ? { message: MESSAGES[error] } : {}), ...extra }, { status, headers: NO_STORE });
const unauthenticated = () => Response.json({ authenticated: false, error: 'sign_in_required' }, { status: 401, headers: NO_STORE });
const sqlNow = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const today = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
const newId = () => crypto.randomUUID();
const ID_RE = /^[0-9a-f-]{36}$/;

// ---- Settings ----

const TEXT_FIELDS = { eligibility: 500, new_rider_reward: 80, referrer_reward: 80, info: 2000, announcement: 500, expiration_rule: 500,
  redemption_limit: 300, reset_info: 300, link_permanence: 300, public_sharing: 300, first_ride_rule: 300, how_to_apply: 500, code_hint: 120 };
export const DEFAULT_SETTINGS = Object.freeze({ status: 'awaiting_launch', submissions_enabled: false, cities: [], allowed_domains: [], code_pattern: '', sources: [], last_verified: null });

export function normalizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS };
  const r = raw && typeof raw === 'object' ? raw : {};
  if (STATUSES.includes(r.status)) s.status = r.status;
  s.submissions_enabled = r.submissions_enabled === true;
  for (const [k, max] of Object.entries(TEXT_FIELDS)) if (typeof r[k] === 'string' && r[k].trim()) s[k] = r[k].trim().slice(0, max);
  s.cities = Array.isArray(r.cities) ? [...new Set(r.cities.map(c => String(c).trim().toLowerCase()).filter(c => /^[a-z][a-z-]{1,39}$/.test(c)))].slice(0, 20) : [];
  s.allowed_domains = Array.isArray(r.allowed_domains) ? [...new Set(r.allowed_domains.map(d => String(d).trim().toLowerCase()).filter(validDomainRule))].slice(0, 10) : [];
  s.code_pattern = typeof r.code_pattern === 'string' && r.code_pattern.length <= 200 && compilePattern(r.code_pattern) ? r.code_pattern : '';
  s.sources = Array.isArray(r.sources) ? r.sources.map(x => ({ label: String((x && x.label) || '').trim().slice(0, 120), url: safeHttps(x && x.url) })).filter(x => x.label && x.url).slice(0, 10) : [];
  s.last_verified = typeof r.last_verified === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.last_verified) ? r.last_verified : null;
  return s;
}

// A settings update from a moderator: every field checked; a wrong one is an error, not ignored.
export function validateSettings(input) {
  if (!input || typeof input !== 'object') return { error: 'invalid_settings' };
  if (input.status !== undefined && !STATUSES.includes(input.status)) return { error: 'invalid_status' };
  if (input.submissions_enabled !== undefined && typeof input.submissions_enabled !== 'boolean') return { error: 'invalid_submissions_enabled' };
  if (input.code_pattern && !compilePattern(input.code_pattern)) return { error: 'invalid_code_pattern' };
  if (Array.isArray(input.allowed_domains) && !input.allowed_domains.every(d => validDomainRule(String(d).trim().toLowerCase()))) return { error: 'invalid_domain' };
  if (Array.isArray(input.sources) && !input.sources.every(x => x && safeHttps(x.url))) return { error: 'invalid_source_url' };
  if (input.last_verified && !/^\d{4}-\d{2}-\d{2}$/.test(input.last_verified)) return { error: 'invalid_date' };
  return { settings: normalizeSettings(input) };
}

function compilePattern(p) {
  if (!p) return null;
  try { return new RegExp(`^(?:${p})$`); } catch (e) { return null; }
}
function validDomainRule(d) {
  return /^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d);
}
function safeHttps(u) {
  try { const x = new URL(String(u)); return x.protocol === 'https:' && !x.username && !x.password ? x.toString() : null; } catch (e) { return null; }
}
export const submissionsOpen = s => s.status === 'active' && s.submissions_enabled === true;
// Who may post or edit right now: 'public' when submissions are open to everyone;
// 'moderator_early' for a moderator before launch (awaiting_launch only); else null.
// `who` is the server's viewer() (role read from users), never anything the client sent.
export function postingAccess(settings, who) {
  if (submissionsOpen(settings)) return 'public';
  if (who && who.moderator === true && settings.status === 'awaiting_launch') return 'moderator_early';
  return null;
}

async function readSettings(sql) {
  const rows = (await sql.prepare(`SELECT key, value FROM referral_settings WHERE key IN ('program', 'stats')`).all()).results || [];
  const get = k => { const r = rows.find(x => x.key === k); try { return r ? JSON.parse(r.value) : null; } catch (e) { return null; } };
  return { settings: normalizeSettings(get('program')), stats: get('stats') || { active: 0, contributors: 0 } };
}

// ---- Validation ----

export function normalizeCode(raw, settings = DEFAULT_SETTINGS) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return { value: null };
  const code = String(raw).replace(/\s+/g, '').toUpperCase();
  if (!CODE_SAFE.test(code)) return { error: 'invalid_code' };
  const pattern = compilePattern(settings.code_pattern);
  if (pattern && !pattern.test(code)) return { error: 'invalid_code' };
  return { value: code, norm: code };
}

export function normalizeLink(raw, settings = DEFAULT_SETTINGS) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return { value: null };
  const text = String(raw).trim();
  // Whitespace and control characters are refused outright: URL parsing silently drops some of them.
  if (text.length > 500 || /[\s\u0000-\u001f\u007f]/.test(text)) return { error: 'invalid_link' };
  let u;
  try { u = new URL(text); } catch (e) { return { error: 'invalid_link' }; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return { error: 'invalid_link' };
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (/^[\d.]+$/.test(host) || host.includes(':')) return { error: 'invalid_link' };
  if (!settings.allowed_domains.length) return { error: 'links_not_accepted_yet' };
  const allowed = settings.allowed_domains.some(d => d.startsWith('*.') ? host === d.slice(2) || host.endsWith(d.slice(1)) : host === d);
  if (!allowed) return { error: 'link_domain_not_allowed' };
  const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAM.test(k));
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : '';
  const query = params.length ? '?' + new URLSearchParams(params).toString() : '';
  const link = `https://${host}${path}${query}`;
  const sorted = params.length ? '?' + new URLSearchParams([...params].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))).toString() : '';
  return { value: link, norm: `${host}${path}${sorted}`, parts: [...path.split('/'), ...params.map(p => p[1])].filter(Boolean) };
}

// A listing's fields, checked against the program's current rules.
export function readListing(input, settings) {
  const p = input && typeof input === 'object' ? input : {};
  const code = normalizeCode(p.code, settings);
  if (code.error) return { error: code.error };
  const link = normalizeLink(p.link, settings);
  if (link.error) return { error: link.error };
  if (!code.value && !link.value) return { error: 'code_or_link_required' };
  // One referral per listing: a link given with a code must carry that code.
  if (code.value && link.value && !link.parts.some(x => x.toUpperCase() === code.value)) return { error: 'code_link_mismatch' };
  let city = null;
  if (p.city !== undefined && p.city !== null && String(p.city).trim()) {
    city = String(p.city).trim().toLowerCase();
    if (!settings.cities.includes(city)) return { error: 'invalid_city' };
  }
  let expires = null;
  if (p.expires_on) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.expires_on)) || isNaN(Date.parse(p.expires_on + 'T00:00:00Z'))) return { error: 'invalid_expiry' };
    if (p.expires_on < today()) return { error: 'expiry_in_past' };
    expires = String(p.expires_on);
  }
  return { listing: { code: code.value, code_norm: code.norm || null, link: link.value, link_norm: link.norm || null, city, expires_on: expires } };
}

// ---- Caching ----

async function referralEpoch(env) {
  if (!env || !env.TESLA_SESSIONS) return '0';
  try { const v = await env.TESLA_SESSIONS.get(EPOCH_KEY); return v && /^[0-9a-z]{1,32}$/.test(v) ? v : '0'; } catch (e) { return null; }
}
// Any write: every directory, listing and program copy is replaced on its next request.
export async function bumpReferralEpoch(env) {
  if (!env || !env.TESLA_SESSIONS) return false;
  for (let i = 0; i < 2; i++) {
    const next = Date.now().toString(36) + [...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(16).padStart(2, '0')).join('');
    try { await env.TESLA_SESSIONS.put(EPOCH_KEY, next); return true; } catch (e) { if (i === 0) await new Promise(r => setTimeout(r, 1100)); }
  }
  console.error(JSON.stringify({ event: 'referral_epoch_bump_failed' }));
  return false;
}

// A public answer through the edge cache, keyed by the referral and profile epochs
// (a name or privacy change shows at once too). Same for every viewer.
async function publicCached(env, ctx, name, params, ttl, build) {
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const send = r => new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${Math.min(ttl, 60)}` } });
  const [re, pe] = await Promise.all([referralEpoch(env), profileEpoch(env)]);
  if (!cache || re === null || pe === null) return send(await build());
  const key = new Request(`https://cybercabhunter.com/__referrals/${name}?${new URLSearchParams({ ...params, re, pe })}`, { method: 'GET' });
  const hit = await cache.match(key).catch(() => null);
  if (hit) return send(hit);
  const res = await build();
  if (res.status === 200 || res.status === 410) {
    const copy = new Response(await res.clone().text(), { status: res.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` } });
    const put = cache.put(key, copy).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(put);
  }
  return send(res);
}

// ---- Shared helpers ----

async function viewer(request, env) {
  const userId = await tesla.requireUserId(request, env);
  if (!userId) return null;
  const user = await env.cybercabhunter_db.prepare(`SELECT id, role FROM users WHERE id = ?`).bind(userId).first();
  return user ? { id: user.id, moderator: user.role === 'moderator' } : null;
}
async function bindingLimited(env, userId) {
  if (!env.REVIEWS_LIMITER) return false;
  try { return (await env.REVIEWS_LIMITER.limit({ key: `referrals:${await sha256Hex(userId)}` })).success === false; } catch (e) { return false; }
}
async function countEvents(sql, userId, action, sinceSql, cap) {
  const row = await sql.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM referral_events WHERE user_id = ? AND action = ? AND created_at >= ? LIMIT ${cap})`).bind(userId, action, sinceSql).first();
  return Number(row ? row.n : 0);
}
// A stable rotation slot for an account: 31 bits of a hash of its id.
export async function rankFor(userId) {
  return parseInt((await sha256Hex('referral-rank:' + userId)).slice(0, 8), 16) >>> 1;
}
export async function rotationStart(label) {
  return parseInt((await sha256Hex('referral-rotation:' + label)).slice(0, 8), 16) >>> 1;
}
const event = (sql, o) => sql.prepare(`INSERT INTO referral_events (id, listing_id, user_id, actor_user_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
  .bind(newId(), o.listing || null, o.user || null, o.actor || null, o.action, o.detail ? JSON.stringify(o.detail).slice(0, 2000) : null, o.at || sqlNow());
// The directory's counts, kept up to date by each write in the same batch (a
// page view never counts, and a write never scans). `delta` is the change in
// active listings; a new contributor adds one only if its row was just inserted
// (changes() of the statement right before). A moderator's settings save
// recounts once, which also corrects any drift.
const bumpStats = (sql, delta, newContributor = false) => sql.prepare(`UPDATE referral_settings SET value = json_set(value,
    '$.active', max(0, COALESCE(json_extract(value, '$.active'), 0) + ?),
    '$.contributors', COALESCE(json_extract(value, '$.contributors'), 0) + ${newContributor ? 'changes()' : '0'}), updated_at = datetime('now') WHERE key = 'stats'`).bind(delta);
const recountStats = sql => sql.prepare(`UPDATE referral_settings SET value = json_object(
    'active', (SELECT COUNT(*) FROM referral_listings WHERE status = 'active' AND (expires_on IS NULL OR expires_on >= ?)),
    'contributors', (SELECT COUNT(*) FROM referral_contributors)), updated_at = datetime('now') WHERE key = 'stats'`).bind(today());

function uniqueError(e) {
  const m = String(e && e.message || e);
  if (!/UNIQUE/i.test(m)) return null;
  if (/user_id/.test(m)) return 'already_active';
  if (/code_norm/.test(m)) return 'duplicate_code';
  if (/link_norm/.test(m)) return 'duplicate_link';
  return 'conflict';
}

const LISTING_SELECT = `SELECT l.id, l.user_id, l.code, l.link, l.city, l.expires_on, l.status, l.rank_key, l.since_at, l.created_at, l.updated_at,
  u.leaderboard_opt_in AS opt_in, u.display_name, u.handle, u.avatar_url
  FROM referral_listings l JOIN users u ON u.id = l.user_id`;

const dateOnly = s => (s ? String(s).slice(0, 10) : null);
const isExpired = (row, day = today()) => !!row.expires_on && row.expires_on < day;
export function listingJson(row, day = today()) {
  return {
    id: row.id,
    code: row.code || null,
    link: row.link || null,
    city: row.city || null,
    expires_on: row.expires_on || null,
    status: row.status === 'active' && isExpired(row, day) ? 'expired' : row.status,
    listed_on: dateOnly(row.created_at),
    updated_on: dateOnly(row.updated_at),
    contributor: publicPerson(row)
  };
}

// ---- Public reads ----

export async function apiReferralProgram(request, env, ctx) {
  return publicCached(env, ctx, 'program', {}, PROGRAM_TTL, async () => {
    const { settings, stats } = await readSettings(env.cybercabhunter_db);
    const { code_pattern, ...shown } = settings;
    return Response.json({ program: { ...shown, code_pattern: code_pattern || null, submissions_open: submissionsOpen(settings) }, stats: { active: Number(stats.active) || 0, contributors: Number(stats.contributors) || 0 } });
  });
}

// One page of the directory. Recommended and Random walk the rotation slots from
// a start point and wrap around once; Newest pages by when accounts first listed.
export async function referralPage(sql, { sort = 'recommended', city = null, seed = 0, cursor = null, now = Date.now(), limit = PAGE } = {}) {
  const day = today(now);
  const cityClause = city ? ' AND l.city = ?' : '';
  const cityBind = city ? [city] : [];
  const live = ` AND (l.expires_on IS NULL OR l.expires_on >= '${day}')`;
  if (sort === 'newest') {
    let after = '';
    const binds = [...cityBind];
    if (cursor) {
      const [since, id] = String(cursor).split('|');
      if (since && id) { after = ' AND (l.since_at < ? OR (l.since_at = ? AND l.id < ?))'; binds.push(since, since, id); }
    }
    const rows = (await sql.prepare(`${LISTING_SELECT} WHERE l.status = 'active'${cityClause}${live}${after} ORDER BY l.since_at DESC, l.id DESC LIMIT ${limit + 1}`).bind(...binds).all()).results || [];
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    return { rows: page, next: more ? `${page.at(-1).since_at}|${page.at(-1).id}` : null };
  }
  // Rotation: phase 0 = slots from the start upward, phase 1 = slots below the start.
  let start, phase = 0, last = -1;
  if (cursor && /^\d+\.\d+\.-?\d+$/.test(String(cursor))) {
    const [s, p, l] = String(cursor).split('.').map(Number);
    start = s; phase = p; last = l;
  } else {
    const label = sort === 'random' ? `seed-${Math.abs(Number(seed) || 0) % RANDOM_SEEDS}` : `window-${Math.floor(now / (ROTATION_HOURS * 3600000))}`;
    start = await rotationStart(label);
  }
  const out = [];
  while (out.length <= limit && phase < 2) {
    const range = phase === 0 ? 'l.rank_key >= ? AND l.rank_key > ?' : 'l.rank_key < ? AND l.rank_key > ?';
    const need = limit + 1 - out.length;
    const rows = (await sql.prepare(`${LISTING_SELECT} WHERE l.status = 'active'${cityClause}${live} AND ${range} ORDER BY l.rank_key LIMIT ${need}`).bind(...cityBind, start, last).all()).results || [];
    out.push(...rows);
    if (rows.length < need) { phase += 1; last = -1; } else last = rows.at(-1).rank_key;
  }
  const more = out.length > limit;
  const page = out.slice(0, limit);
  if (!more) return { rows: page, next: null };
  const tail = page.at(-1);
  const tailPhase = tail.rank_key >= start ? 0 : 1;
  return { rows: page, next: `${start}.${tailPhase}.${tail.rank_key}` };
}

export async function apiListReferrals(request, env, ctx) {
  const url = new URL(request.url);
  const sort = ['recommended', 'newest', 'random'].includes(url.searchParams.get('sort')) ? url.searchParams.get('sort') : 'recommended';
  const seed = sort === 'random' ? String(Math.abs(parseInt(url.searchParams.get('seed'), 10) || 0) % RANDOM_SEEDS) : '0';
  const cursor = (url.searchParams.get('cursor') || '').slice(0, 120);
  const cityParam = (url.searchParams.get('city') || '').toLowerCase().slice(0, 40);
  // The rotation window is part of the key, so a cached first page moves on when it does.
  const window = sort === 'recommended' && !cursor ? String(Math.floor(Date.now() / (ROTATION_HOURS * 3600000))) : '';
  return publicCached(env, ctx, 'list', { sort, seed, cursor, city: cityParam, w: window }, DIRECTORY_TTL, async () => {
    const sql = env.cybercabhunter_db;
    const { settings } = await readSettings(sql);
    const city = cityParam && settings.cities.includes(cityParam) ? cityParam : null;
    const { rows, next } = await referralPage(sql, { sort, city, seed, cursor: cursor || null });
    return Response.json({ sort, city, referrals: rows.map(r => listingJson(r)), next_cursor: next });
  });
}

export async function apiGetReferral(request, env, ctx, id) {
  if (!ID_RE.test(id)) return fail('not_found', 404);
  return publicCached(env, ctx, 'one', { id }, DIRECTORY_TTL, async () => {
    const row = await env.cybercabhunter_db.prepare(`${LISTING_SELECT} WHERE l.id = ?`).bind(id).first();
    if (!row || row.status !== 'active' || isExpired(row)) return Response.json({ available: false, error: 'unavailable' }, { status: 410 });
    return Response.json({ available: true, referral: listingJson(row) });
  });
}

// ---- My listing ----

async function myActive(sql, userId) {
  return sql.prepare(`${LISTING_SELECT} WHERE l.user_id = ? AND l.status = 'active'`).bind(userId).first();
}

export async function apiMyReferral(request, env) {
  const me = await viewer(request, env);
  if (!me) return unauthenticated();
  const sql = env.cybercabhunter_db;
  const [{ settings }, row, contributor] = await Promise.all([
    readSettings(sql), myActive(sql, me.id),
    sql.prepare(`SELECT posting_blocked FROM referral_contributors WHERE user_id = ?`).bind(me.id).first()
  ]);
  const blocked = !!(contributor && Number(contributor.posting_blocked) === 1);
  const listing = row ? listingJson(row) : null;
  const access = postingAccess(settings, me);
  return Response.json({
    signed_in: true,
    listing,
    blocked,
    submissions_open: submissionsOpen(settings),
    // Moderator early access: only this account's own listing, before launch.
    early_access: access === 'moderator_early',
    can_submit: !!access && !blocked && (!listing || listing.status === 'expired'),
    can_edit: !!access && !blocked && !!listing && listing.status === 'active',
    can_delete: !!listing,
    moderator: me.moderator
  }, { headers: NO_STORE });
}

// A code or link a moderator removed (from any account) can't come back.
async function blockedReferral(sql, listing) {
  const row = await sql.prepare(`SELECT 1 FROM referral_listings WHERE status = 'removed' AND ((? IS NOT NULL AND code_norm = ?) OR (? IS NOT NULL AND link_norm = ?)) LIMIT 1`)
    .bind(listing.code_norm, listing.code_norm, listing.link_norm, listing.link_norm).first();
  return !!row;
}

async function readBody(request) {
  try { return await request.json(); } catch (e) { return null; }
}

export async function apiCreateReferral(request, env, { now = Date.now() } = {}) {
  const me = await viewer(request, env);
  if (!me) return unauthenticated();
  const sql = env.cybercabhunter_db;
  const { settings } = await readSettings(sql);
  const access = postingAccess(settings, me);
  if (!access) return fail('submissions_closed', 403, { program_status: settings.status });
  const contributor = await sql.prepare(`SELECT posting_blocked FROM referral_contributors WHERE user_id = ?`).bind(me.id).first();
  if (contributor && Number(contributor.posting_blocked) === 1) return fail('posting_blocked', 403);
  const parsed = readListing(await readBody(request), settings);
  if (parsed.error) return fail(parsed.error);
  const L = parsed.listing;
  // An earlier listing past its official expiry no longer counts as active.
  const current = await myActive(sql, me.id);
  if (current && !isExpired(current, today(now))) return fail('already_active', 409);
  if (await countEvents(sql, me.id, 'created', sqlNow(now - 3600000), LIMITS.createsPerHour) >= LIMITS.createsPerHour
    || await countEvents(sql, me.id, 'created', sqlNow(now - 86400000), LIMITS.createsPerDay) >= LIMITS.createsPerDay
    || await bindingLimited(env, me.id)) return fail('rate_limited', 429);
  if (await blockedReferral(sql, L)) return fail('referral_blocked', 409);
  const id = newId(), at = sqlNow(now), rank = await rankFor(me.id);
  const statements = [];
  if (current) statements.push(sql.prepare(`UPDATE referral_listings SET status = 'expired', ended_at = ?, ended_reason = 'official_expiry' WHERE id = ? AND status = 'active'`).bind(at, current.id),
    event(sql, { listing: current.id, user: me.id, actor: me.id, action: 'expired', at }));
  statements.push(
    sql.prepare(`INSERT INTO referral_contributors (user_id, rank_key, first_listed_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO NOTHING`).bind(me.id, rank, at),
    bumpStats(sql, current ? 0 : 1, true),
    // The slot and "first listed" come from the account, so a repost keeps both.
    sql.prepare(`INSERT INTO referral_listings (id, user_id, code, code_norm, link, link_norm, city, expires_on, status, rank_key, since_at, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'active', c.rank_key, c.first_listed_at, ? FROM referral_contributors c WHERE c.user_id = ?`)
      .bind(id, me.id, L.code, L.code_norm, L.link, L.link_norm, L.city, L.expires_on, at, me.id),
    event(sql, { listing: id, user: me.id, actor: me.id, action: 'created', detail: { code: L.code, link: L.link, ...(access === 'moderator_early' ? { early_access: true } : {}) }, at })
  );
  try { await sql.batch(statements); } catch (e) {
    const u = uniqueError(e);
    if (u) return fail(u, 409);
    throw e;
  }
  await bumpReferralEpoch(env);
  const row = await sql.prepare(`${LISTING_SELECT} WHERE l.id = ?`).bind(id).first();
  return Response.json({ success: true, message: MESSAGES.created, listing: listingJson(row) }, { status: 201, headers: NO_STORE });
}

export async function apiUpdateReferral(request, env, { now = Date.now() } = {}) {
  const me = await viewer(request, env);
  if (!me) return unauthenticated();
  const sql = env.cybercabhunter_db;
  const { settings } = await readSettings(sql);
  const access = postingAccess(settings, me);
  if (!access) return fail('submissions_closed', 403, { program_status: settings.status });
  const contributor = await sql.prepare(`SELECT posting_blocked FROM referral_contributors WHERE user_id = ?`).bind(me.id).first();
  if (contributor && Number(contributor.posting_blocked) === 1) return fail('posting_blocked', 403);
  const current = await myActive(sql, me.id);
  if (!current || isExpired(current, today(now))) return fail('no_active_referral', 404);
  // Checked before anything is written: a rejected edit leaves the listing as it was.
  const parsed = readListing(await readBody(request), settings);
  if (parsed.error) return fail(parsed.error);
  const L = parsed.listing;
  if (await countEvents(sql, me.id, 'edited', sqlNow(now - 3600000), LIMITS.editsPerHour) >= LIMITS.editsPerHour || await bindingLimited(env, me.id)) return fail('rate_limited', 429);
  if (await blockedReferral(sql, L)) return fail('referral_blocked', 409);
  const at = sqlNow(now);
  try {
    const [res] = await sql.batch([
      sql.prepare(`UPDATE referral_listings SET code = ?, code_norm = ?, link = ?, link_norm = ?, city = ?, expires_on = ?, updated_at = ? WHERE id = ? AND user_id = ? AND status = 'active'`)
        .bind(L.code, L.code_norm, L.link, L.link_norm, L.city, L.expires_on, at, current.id, me.id),
      event(sql, { listing: current.id, user: me.id, actor: me.id, action: 'edited', detail: { from: { code: current.code, link: current.link }, to: { code: L.code, link: L.link }, ...(access === 'moderator_early' ? { early_access: true } : {}) }, at })
    ]);
    if (!res || !res.meta || !res.meta.changes) return fail('no_active_referral', 404);
  } catch (e) {
    const u = uniqueError(e);
    if (u) return fail(u, 409);
    throw e;
  }
  await bumpReferralEpoch(env);
  const row = await sql.prepare(`${LISTING_SELECT} WHERE l.id = ?`).bind(current.id).first();
  return Response.json({ success: true, listing: listingJson(row) }, { headers: NO_STORE });
}

export async function apiDeleteReferral(request, env, { now = Date.now() } = {}) {
  const me = await viewer(request, env);
  if (!me) return unauthenticated();
  const sql = env.cybercabhunter_db;
  const current = await myActive(sql, me.id);
  if (!current) return fail('no_active_referral', 404);
  const at = sqlNow(now);
  await sql.batch([
    sql.prepare(`UPDATE referral_listings SET status = 'deleted', ended_at = ?, ended_reason = 'owner' WHERE id = ? AND user_id = ? AND status = 'active'`).bind(at, current.id, me.id),
    event(sql, { listing: current.id, user: me.id, actor: me.id, action: 'deleted', at }),
    bumpStats(sql, -1)
  ]);
  await bumpReferralEpoch(env);
  return Response.json({ success: true, message: MESSAGES.deleted }, { headers: NO_STORE });
}

export async function apiReportReferral(request, env, id, { now = Date.now() } = {}) {
  const me = await viewer(request, env);
  if (!me) return unauthenticated();
  if (!ID_RE.test(id)) return fail('not_found', 404);
  const sql = env.cybercabhunter_db;
  const p = await readBody(request);
  if (!p || !REPORT_REASONS.includes(p.reason)) return fail('invalid_reason');
  const details = typeof p.details === 'string' ? p.details.trim().slice(0, 500) : '';
  const listing = await sql.prepare(`SELECT id, user_id, status FROM referral_listings WHERE id = ?`).bind(id).first();
  if (!listing || listing.status !== 'active') return fail('not_found', 404);
  if (listing.user_id === me.id) return fail('cannot_report_own');
  const n = await sql.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM referral_reports WHERE reporter_user_id = ? AND created_at >= ? LIMIT ${LIMITS.reportsPerDay})`).bind(me.id, sqlNow(now - 86400000)).first();
  if (Number(n.n) >= LIMITS.reportsPerDay) return fail('rate_limited', 429);
  const res = await sql.prepare(`INSERT INTO referral_reports (id, listing_id, reporter_user_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(listing_id, reporter_user_id) DO NOTHING`)
    .bind(newId(), id, me.id, p.reason, details || null, sqlNow(now)).run();
  if (!res || !res.meta || !res.meta.changes) return fail('already_reported', 409);
  return Response.json({ success: true, reported: true }, { status: 201, headers: NO_STORE });
}

// ---- Moderation ----

async function moderator(request, env) {
  const me = await viewer(request, env);
  if (!me) return { error: unauthenticated() };
  if (!me.moderator) return { error: fail('forbidden', 403) };
  return { me };
}

const MOD_SELECT = `SELECT l.id, l.user_id, l.code, l.link, l.city, l.expires_on, l.status, l.created_at, l.updated_at, l.ended_at, l.ended_reason,
  u.handle, u.display_name, u.leaderboard_opt_in AS opt_in, c.posting_blocked,
  (SELECT COUNT(*) FROM referral_reports r WHERE r.listing_id = l.id AND r.status = 'open') AS open_reports
  FROM referral_listings l JOIN users u ON u.id = l.user_id LEFT JOIN referral_contributors c ON c.user_id = l.user_id`;
const modJson = r => ({ id: r.id, user_id: r.user_id, handle: r.handle || null, display_name: r.display_name || null, private: Number(r.opt_in) !== 1,
  code: r.code, link: r.link, city: r.city, expires_on: r.expires_on, status: r.status, created_at: r.created_at, updated_at: r.updated_at,
  ended_at: r.ended_at || null, ended_reason: r.ended_reason || null, open_reports: Number(r.open_reports) || 0, posting_blocked: Number(r.posting_blocked) === 1 });

export async function apiModerationReferrals(request, env) {
  const { me, error } = await moderator(request, env);
  if (error) return error;
  const sql = env.cybercabhunter_db;
  const url = new URL(request.url);
  const view = url.searchParams.get('view') || 'reported';
  const q = (url.searchParams.get('q') || '').trim().slice(0, 500);
  const user = (url.searchParams.get('user') || '').slice(0, 64);
  const all = async (s, ...b) => ((await sql.prepare(s).bind(...b).all()).results || []);
  if (view === 'history') {
    if (!user) return fail('user_required');
    const events = await all(`SELECT listing_id, actor_user_id, action, detail, created_at FROM referral_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`, user);
    const listings = await all(`${MOD_SELECT} WHERE l.user_id = ? ORDER BY l.created_at DESC LIMIT 50`, user);
    return Response.json({ view, events: events.map(e => ({ ...e, detail: e.detail ? JSON.parse(e.detail) : null })), listings: listings.map(modJson) }, { headers: NO_STORE });
  }
  if (view === 'reposts') {
    // Accounts that created or deleted listings often in the last 30 days.
    const rows = await all(`SELECT e.user_id, u.handle, SUM(e.action = 'created') AS created, SUM(e.action = 'deleted') AS deleted, MAX(e.created_at) AS last_at
      FROM referral_events e JOIN users u ON u.id = e.user_id WHERE e.created_at >= ? AND e.action IN ('created', 'deleted')
      GROUP BY e.user_id HAVING COUNT(*) >= 4 ORDER BY COUNT(*) DESC LIMIT 50`, sqlNow(Date.now() - 30 * 86400000));
    return Response.json({ view, accounts: rows }, { headers: NO_STORE });
  }
  let rows;
  if (q) {
    const code = normalizeCode(q).value ?? null, handle = q.replace(/^@/, '').toLowerCase();
    let link = null;
    try { const u = new URL(q); link = u.hostname.toLowerCase() + (u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : ''); } catch (e) { link = null; }
    // Three indexed lookups (code, link prefix, account handle), never a scan.
    rows = await all(`${MOD_SELECT} WHERE l.id IN (
        SELECT id FROM referral_listings WHERE code_norm = ?1
        UNION SELECT id FROM referral_listings WHERE link_norm >= ?2 AND link_norm < ?2 || char(1114111)
        UNION SELECT r.id FROM referral_listings r WHERE r.user_id IN (SELECT id FROM users WHERE handle = ?3))
      ORDER BY l.created_at DESC LIMIT 50`, code, link, handle);
  } else if (view === 'active') rows = await all(`${MOD_SELECT} WHERE l.status = 'active' ORDER BY l.created_at DESC LIMIT 100`);
  else if (view === 'ended') rows = await all(`${MOD_SELECT} WHERE l.status != 'active' ORDER BY COALESCE(l.ended_at, l.created_at) DESC LIMIT 100`);
  else {
    const ids = await all(`SELECT listing_id, COUNT(*) AS n, MAX(created_at) AS last_at FROM referral_reports WHERE status = 'open' GROUP BY listing_id ORDER BY last_at DESC LIMIT 100`);
    const byId = new Map(ids.map(r => [r.listing_id, r]));
    rows = ids.length ? await all(`${MOD_SELECT} WHERE l.id IN (${ids.map(() => '?').join(',')})`, ...ids.map(r => r.listing_id)) : [];
    rows.sort((a, b) => String(byId.get(b.id).last_at).localeCompare(String(byId.get(a.id).last_at)));
    const reports = ids.length ? await all(`SELECT listing_id, reason, details, created_at FROM referral_reports WHERE status = 'open' AND listing_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 300`, ...ids.map(r => r.listing_id)) : [];
    return Response.json({ view: 'reported', listings: rows.map(r => ({ ...modJson(r), reports: reports.filter(x => x.listing_id === r.id).map(({ listing_id, ...x }) => x) })) }, { headers: NO_STORE });
  }
  return Response.json({ view: q ? 'search' : view, listings: rows.map(modJson), moderator: me.id ? true : false }, { headers: NO_STORE });
}

const MOD_ACTIONS = { remove: 'removed', unavailable: 'unavailable', expire: 'expired' };
export async function apiModerateReferral(request, env, { now = Date.now() } = {}) {
  const { me, error } = await moderator(request, env);
  if (error) return error;
  const sql = env.cybercabhunter_db;
  const p = await readBody(request);
  if (!p || !ID_RE.test(String(p.listing_id || ''))) return fail('invalid_listing');
  const reason = typeof p.reason === 'string' ? p.reason.trim().slice(0, 300) : '';
  const listing = await sql.prepare(`SELECT id, user_id, status FROM referral_listings WHERE id = ?`).bind(p.listing_id).first();
  if (!listing) return fail('not_found', 404);
  const at = sqlNow(now);
  const statements = [];
  if (MOD_ACTIONS[p.action]) {
    if (listing.status !== 'active') return fail('not_active', 409);
    statements.push(
      sql.prepare(`UPDATE referral_listings SET status = ?, ended_at = ?, ended_reason = ? WHERE id = ? AND status = 'active'`).bind(MOD_ACTIONS[p.action], at, reason || p.action, listing.id),
      sql.prepare(`UPDATE referral_reports SET status = 'resolved' WHERE listing_id = ? AND status = 'open'`).bind(listing.id),
      event(sql, { listing: listing.id, user: listing.user_id, actor: me.id, action: MOD_ACTIONS[p.action], detail: { reason }, at })
    );
    if (p.block === true) statements.push(
      sql.prepare(`UPDATE referral_contributors SET posting_blocked = 1, blocked_reason = ?, blocked_at = ?, blocked_by = ? WHERE user_id = ?`).bind(reason || 'abuse', at, me.id, listing.user_id),
      event(sql, { user: listing.user_id, actor: me.id, action: 'blocked', detail: { reason }, at }));
  } else if (p.action === 'restore') {
    if (listing.status === 'active') return fail('already_active_listing', 409);
    statements.push(
      sql.prepare(`UPDATE referral_listings SET status = 'active', ended_at = NULL, ended_reason = NULL, updated_at = ? WHERE id = ?`).bind(at, listing.id),
      event(sql, { listing: listing.id, user: listing.user_id, actor: me.id, action: 'restored', detail: { reason }, at }));
  } else if (p.action === 'dismiss') {
    statements.push(
      sql.prepare(`UPDATE referral_reports SET status = 'dismissed' WHERE listing_id = ? AND status = 'open'`).bind(listing.id),
      event(sql, { listing: listing.id, user: listing.user_id, actor: me.id, action: 'reports_dismissed', at }));
  } else return fail('invalid_action');
  if (MOD_ACTIONS[p.action]) statements.push(bumpStats(sql, -1));
  else if (p.action === 'restore') statements.push(bumpStats(sql, 1));
  try { await sql.batch(statements); } catch (e) {
    const u = uniqueError(e);
    if (u) return fail(u === 'already_active' ? 'owner_has_active_listing' : u, 409);
    throw e;
  }
  await bumpReferralEpoch(env);
  return Response.json({ success: true }, { headers: NO_STORE });
}

export async function apiBlockReferralPoster(request, env, { now = Date.now() } = {}) {
  const { me, error } = await moderator(request, env);
  if (error) return error;
  const sql = env.cybercabhunter_db;
  const p = await readBody(request);
  if (!p || typeof p.user_id !== 'string' || typeof p.blocked !== 'boolean') return fail('invalid_request');
  const user = await sql.prepare(`SELECT id FROM users WHERE id = ?`).bind(p.user_id).first();
  if (!user) return fail('not_found', 404);
  const reason = typeof p.reason === 'string' ? p.reason.trim().slice(0, 300) : null;
  const at = sqlNow(now);
  await sql.batch([
    sql.prepare(`INSERT INTO referral_contributors (user_id, rank_key, first_listed_at, posting_blocked, blocked_reason, blocked_at, blocked_by) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET posting_blocked = excluded.posting_blocked, blocked_reason = excluded.blocked_reason, blocked_at = excluded.blocked_at, blocked_by = excluded.blocked_by`)
      .bind(p.user_id, await rankFor(p.user_id), at, p.blocked ? 1 : 0, p.blocked ? reason : null, p.blocked ? at : null, p.blocked ? me.id : null),
    event(sql, { user: p.user_id, actor: me.id, action: p.blocked ? 'blocked' : 'unblocked', detail: { reason }, at })
  ]);
  return Response.json({ success: true, blocked: p.blocked }, { headers: NO_STORE });
}

export async function apiReferralSettings(request, env) {
  const { me, error } = await moderator(request, env);
  if (error) return error;
  const sql = env.cybercabhunter_db;
  if (request.method === 'GET') {
    const { settings, stats } = await readSettings(sql);
    const meta = await sql.prepare(`SELECT updated_at, updated_by FROM referral_settings WHERE key = 'program'`).first();
    return Response.json({ settings, stats, updated_at: meta ? meta.updated_at : null }, { headers: NO_STORE });
  }
  const { settings, error: bad } = validateSettings(await readBody(request));
  if (bad) return fail(bad);
  // Settings never touch listings: a new rule (say, a confirmed allowance reset) keeps every listing as it is.
  await sql.batch([
    sql.prepare(`UPDATE referral_settings SET value = ?, updated_at = datetime('now'), updated_by = ? WHERE key = 'program'`).bind(JSON.stringify(settings), me.id),
    event(sql, { actor: me.id, action: 'settings', detail: { status: settings.status, submissions_enabled: settings.submissions_enabled } }),
    recountStats(sql)
  ]);
  await bumpReferralEpoch(env);
  return Response.json({ success: true, settings }, { headers: NO_STORE });
}
