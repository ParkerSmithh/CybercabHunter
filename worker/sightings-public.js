// Public Cybercab Sightings gallery (public/sightings.html): approved photo
// sightings, newest first, filterable by city, with a live "Seen" count —
// plus the 30-day photo retention cleanup run by the scheduled handler.
//
// Built entirely on the existing photo-sighting records (worker/sightings.js
// creates them; moderation approves them): no second sighting system, and
// photos are served straight from the existing R2 evidence bucket — never
// copied. What counts as public lives in ONE place, db.js
// PUBLIC_PHOTO_SIGHTING_SQL (approved + photo still stored + public id +
// within 30 days), shared by the list, the counter and the photo route.
//
// Privacy: responses carry only city, approximate location, plate, date
// spotted and an image URL built from the sighting's random public_id.
// Never a user/submission/observation id, the R2 key, the submitter, the
// description, or moderation data.

import { getSiteStatCounters } from './site-stats.js';
import { db } from './db.js';
import { publicLocation } from './places.js';
import { timeZoneFor, usLocalParts } from './timezones.js';
import { SERVICE_AREAS, serviceAreaFor, isInServiceArea } from './service-areas.js';
import { tesla } from './tesla.js';
import { authorJson } from './social.js';
import { removeSightingsFromMap } from './camera-sightings.js';

// The city filter buttons (Austin, Dallas). The API also answers city=all
// (every city, including sightings with no city), which the page no longer
// offers as a button.
// The filter cities are the service areas (worker/service-areas.js).
export const SIGHTING_CITIES = Object.fromEntries(SERVICE_AREAS.map(a => [a.key, a.name]));
const DISPLAY_CITIES = { ...SIGHTING_CITIES, houston: 'Houston', 'san antonio': 'San Antonio' };

const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 48;
const PUBLIC_ID_RE = /^[0-9a-f]{32}$/;
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXPIRY_BATCH = 10;   // photos deleted per scheduled run (Workers Free: 50 subrequests per invocation)

// "austin, tx" -> "Austin, TX"-style display: a known city gets its canonical
// name; anything else is shown as the submitter typed it (trimmed).
function displayCity(raw) {
  const text = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const key = text.toLowerCase().split(',')[0].trim();
  return DISPLAY_CITIES[key] || text;
}

// observed_at is stored as UTC 'YYYY-MM-DD HH:MM:SS'.
const toIso = t => (t ? `${String(t).replace(' ', 'T')}Z` : null);

// The cursor carries the sort order it was made for, so a "most recent" page
// cursor can never be reused for "least recent" (it would skip or repeat).
function encodeCursor(row, order) {
  return btoa(`${row.observed_at}|${row.public_id}|${order}`).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function decodeCursor(raw, order) {
  try {
    const [observedAt, publicId, cursorOrder = 'desc'] = atob(raw.replace(/-/g, '+').replace(/_/g, '/')).split('|');
    if (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(observedAt) && PUBLIC_ID_RE.test(publicId) && cursorOrder === order) return { observedAt, publicId };
  } catch (e) { /* invalid */ }
  return null;
}

const STATS_DEFAULT_ZONE = 'America/Chicago';   // Austin and Dallas; also used for "all"
const PEAK_HOUR_MIN_SIGHTINGS = 2;
const pad2 = n => String(n).padStart(2, '0');

// The Sightings page's stat cards, from sighting timestamps (observed_at) in
// the city's local time: counts per UTC hour (db) are mapped to local
// date/hour with the US daylight-saving rule (timezones.js usLocalParts) —
// cheap enough for the Workers Free plan however long the history grows.
//   last_7_days  — exact trailing 7×24 h (counted in SQL)
//   today        — local calendar day
//   this_month   — local calendar month
//   peak_hour    — busiest local hour of day over all history {hour 0-23, count},
//                  ONLY when the data shows a clear one: that hour has at least
//                  PEAK_HOUR_MIN_SIGHTINGS sightings and more than any other
//                  hour. Otherwise null ("Not enough data yet") — never a
//                  tie-break guess.
//   best_day     — local date with the most sightings {date YYYY-MM-DD, count}
//   first_day    — local date of the earliest sighting (YYYY-MM-DD), so the
//                  page can say what "all history" covers
// Best-day ties: the more recent day.
export function buildSightingStats(buckets, zone, nowMs = Date.now()) {
  const now = usLocalParts(nowMs, zone);
  const today = `${now.y}-${pad2(now.m)}-${pad2(now.d)}`;
  const month = `${now.y}-${pad2(now.m)}`;
  const hours = new Array(24).fill(0);
  const days = new Map();
  let total = 0, last7 = 0;
  for (const b of buckets) {
    const n = Number(b.n) || 0;
    const ms = Date.parse(`${String(b.utc_hour).replace(' ', 'T')}:00:00Z`);
    if (!n || Number.isNaN(ms)) continue;
    const local = usLocalParts(ms, zone);
    const date = `${local.y}-${pad2(local.m)}-${pad2(local.d)}`;
    total += n;
    last7 += Number(b.last_7_days) || 0;
    hours[local.h] += n;
    days.set(date, (days.get(date) || 0) + n);
  }
  let peak = null;
  hours.forEach((count, hour) => { if (count > 0 && (!peak || count > peak.count)) peak = { hour, count }; });
  // A peak only when the data clearly shows one: enough sightings in that
  // hour and no other hour tied with it.
  if (peak && (peak.count < PEAK_HOUR_MIN_SIGHTINGS || hours.filter(c => c === peak.count).length > 1)) peak = null;
  let best = null;
  for (const [date, count] of days) if (!best || count > best.count || (count === best.count && date > best.date)) best = { date, count };
  let first = null;
  for (const date of days.keys()) if (!first || date < first) first = date;
  let thisMonth = 0;
  for (const [date, count] of days) if (date.startsWith(month)) thisMonth += count;
  return {
    time_zone: zone,
    total,
    last_7_days: last7,
    today: days.get(today) || 0,
    this_month: thisMonth,
    peak_hour: peak,
    best_day: best,
    first_day: first
  };
}

// GET /api/sightings?city=all|austin|dallas&order=desc|asc&limit=&cursor=&stats=1
// -> { seen, order, stats?, sightings: [...], next_cursor }. `stats` (with
// stats=1): see buildSightingStats. `seen` is the live count for
// the selected filter (not just this page). sightings_all_time is the global
// lifetime counter, independent of filters, deletions and photo expiry.
// Responses are cached at the edge for LIST_CACHE_SECONDS (Cache API; works on
// the custom domain, where the Sightings page calls it). This protects D1's
// daily rows-read allowance from many open tabs polling once a minute — each
// poll's stats query scans the sighting history. It does NOT reduce Worker
// request counts: a request answered from the cache is still a request.
const LIST_CACHE_SECONDS = 30;

// The live count (and, with stats=1, the hour buckets) depend only on the
// city, not on the page, order or cursor, so they are shared per city for the
// same LIST_CACHE_SECONDS rather than recomputed for every page a reader
// scrolls to. With the buckets, the count is their total (the same sightings
// and filter as db.countPublicPhotoSightings), so it costs no second pass.
async function cityAggregates(sql, cityParam, city, wantStats, ctx) {
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const key = new Request(`https://cybercabhunter.com/__cache/sightings-aggregates?city=${encodeURIComponent(cityParam)}&stats=${wantStats ? 1 : 0}`);
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) { try { return await hit.json(); } catch (e) { /* recompute */ } }
  }
  let value;
  if (wantStats) {
    const buckets = await db.getApprovedPhotoSightingHourBuckets(sql, { city });
    value = { seen: buckets.reduce((t, b) => t + (Number(b.n) || 0), 0), buckets };
  } else {
    value = { seen: await db.countPublicPhotoSightings(sql, { city }), buckets: null };
  }
  if (cache) {
    const stored = cache.put(key, Response.json(value, { headers: { 'Cache-Control': `public, max-age=${LIST_CACHE_SECONDS}` } })).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(stored);
  }
  return value;
}

export async function apiListPublicSightings(request, env, ctx) {
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const cacheKey = new Request(new URL(request.url).toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  const params = new URL(request.url).searchParams;
  const cityParam = (params.get('city') || 'all').toLowerCase();
  if (cityParam !== 'all' && !SIGHTING_CITIES[cityParam]) {
    return Response.json({ success: false, error: 'invalid_city' }, { status: 400 });
  }
  // Matched against the stored City, which is always the area's canonical name.
  const city = cityParam === 'all' ? null : SIGHTING_CITIES[cityParam].toLowerCase();
  const rawLimit = params.get('limit');
  const limit = /^\d{1,3}$/.test(rawLimit || '') ? Math.min(Math.max(Number(rawLimit), 1), MAX_LIMIT) : DEFAULT_LIMIT;
  // Order: most recent first (default) or least recent first.
  const order = params.get('order') === 'asc' ? 'asc' : 'desc';
  let after = null;
  if (params.get('cursor')) {
    after = decodeCursor(params.get('cursor'), order);
    if (!after) return Response.json({ success: false, error: 'invalid_cursor' }, { status: 400 });
  }
  const wantStats = params.get('stats') === '1';

  const sql = env.cybercabhunter_db;
  const [{ seen, buckets }, rows, counters] = await Promise.all([
    cityAggregates(sql, cityParam, city, wantStats, ctx),
    db.getPublicPhotoSightings(sql, { city, limit: limit + 1, after, order }),
    getSiteStatCounters(sql)
  ]);
  const page = rows.slice(0, limit);
  const area = cityParam === 'all' ? null : serviceAreaFor(cityParam);
  const statsZone = area && usLocalParts(0, area.timeZone) ? area.timeZone : STATS_DEFAULT_ZONE;
  const response = Response.json({
    seen,
    sightings_all_time: counters.sightings_all_time,
    order,
    ...(wantStats ? { stats: { ...buildSightingStats(buckets, statsZone), sightings_all_time: counters.sightings_all_time } } : {}),
    sightings: page.map(publicSightingJson),
    next_cursor: rows.length > limit ? encodeCursor(page[page.length - 1], order) : null
  }, { headers: { 'Cache-Control': `public, max-age=${LIST_CACHE_SECONDS}` } });
  if (cache) {
    const stored = cache.put(cacheKey, response.clone()).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(stored);
  }
  return response;
}

// One public sighting as every public page receives it (db.getPublicPhotoSightings row).
export function publicSightingJson(r) {
  return {
    id: r.public_id,
    image_url: `/api/sightings/${r.public_id}/photo`,
    city: displayCity(r.service_area),
    location: publicLocation(r.approx_location),   // street/place + city, never a house number
    plate: r.public_plate || null,                   // only a publicly eligible registry vehicle's plate
    cybercab: !!r.public_cybercab,                   // that vehicle was approved as a Cybercab (the registry's Cybercab label)
    spotted_at: toIso(r.observed_at),
    // The area's local time zone, so the time is shown as it was there
    // (e.g. Austin in US Central); null when the area is unknown.
    time_zone: timeZoneFor({ serviceArea: r.service_area, location: r.approx_location })
  };
}

// GET /api/sightings/following?city=austin|dallas&limit=&cursor=  (signed in)
// The service-area maps' Following filter, on the website and in the app:
//   { following_count?, sightings: [{ ...public fields, vehicle_id, lat, lng, spotter }],
//     unplaced: [the same without a position], next_cursor }
//
// Same sightings as the public gallery (PUBLIC_PHOTO_SIGHTING_SQL: approved,
// photo still stored, within 30 days), narrowed on the server to accounts the
// viewer follows with an accepted relationship. A sighting is one past moment
// at a place rounded to about 110 m: never anyone's live location. A position
// outside the selected area, or none, is listed in `unplaced`, not guessed.
// Naming the spotter is what following grants: a private account only ever
// reaches an approved follower, because nothing else matches the query.
// Per viewer, so never stored by any cache (private, no-store), and no ids
// beyond the public sighting and vehicle ids and the spotter's public handle.
const FOLLOWING_DEFAULT_LIMIT = 100;
const FOLLOWING_MAX_LIMIT = 200;
const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function apiFollowingSightings(request, env) {
  const userId = await tesla.requireUserId(request, env);
  if (!userId) return Response.json({ authenticated: false, error: 'sign_in_required' }, { status: 401, headers: NO_STORE });
  const params = new URL(request.url).searchParams;
  const area = serviceAreaFor(params.get('city'));
  if (!area) return Response.json({ success: false, error: 'invalid_city' }, { status: 400, headers: NO_STORE });
  const rawLimit = params.get('limit');
  const limit = /^\d{1,3}$/.test(rawLimit || '') ? Math.min(Math.max(Number(rawLimit), 1), FOLLOWING_MAX_LIMIT) : FOLLOWING_DEFAULT_LIMIT;
  let after = null;
  if (params.get('cursor')) {
    after = decodeCursor(params.get('cursor'), 'desc');
    if (!after) return Response.json({ success: false, error: 'invalid_cursor' }, { status: 400, headers: NO_STORE });
  }
  const sql = env.cybercabhunter_db;
  const [rows, count] = await Promise.all([
    db.getFollowingMapSightings(sql, { followerId: userId, city: area.name.toLowerCase(), limit: limit + 1, after }),
    after ? null : sql.prepare(`SELECT COUNT(*) AS n FROM user_follows WHERE follower_id = ? AND status = 'accepted'`).bind(userId).first()
  ]);
  const page = rows.slice(0, limit);
  const sightings = [], unplaced = [];
  for (const r of page) {
    const { name, handle, avatar_url, rank, level } = authorJson({ ...r, opt_in: 1 });
    const json = { ...publicSightingJson(r), vehicle_id: r.public_vehicle_id || null, spotter: { name, handle, avatar_url, rank, level } };
    if (isInServiceArea(area, r.map_lng, r.map_lat)) sightings.push({ ...json, lat: r.map_lat, lng: r.map_lng });
    else unplaced.push(json);
  }
  return Response.json({
    ...(count ? { following_count: Number(count.n) || 0 } : {}),
    sightings,
    unplaced,
    next_cursor: rows.length > limit ? encodeCursor(page[page.length - 1], 'desc') : null
  }, { headers: NO_STORE });
}

const notFound = () => Response.json({ success: false, error: 'not_found' }, { status: 404 });

// Streams one R2 object as an image, trusting only the type recorded at
// upload (worker/sightings.js sniffs it from the file's bytes).
function imageResponse(object, cacheControl) {
  const type = (object.customMetadata && object.customMetadata.verifiedContentType)
    || (object.httpMetadata && object.httpMetadata.contentType);
  return new Response(object.body, {
    headers: {
      'Content-Type': PHOTO_TYPES.has(type) ? type : 'application/octet-stream',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline'
    }
  });
}

// GET /api/sightings/:publicId/photo — the photo of ONE currently public
// sighting. Anything else (unknown, pending, rejected, expired, malformed id)
// is the same 404: the R2 bucket is never addressable directly, only
// through a key looked up from an approved record. A photo that has gone
// missing from R2 is recorded as gone, so it immediately stops counting
// toward "Seen".
export async function apiGetPublicSightingPhoto(request, env, publicId) {
  if (!PUBLIC_ID_RE.test(publicId)) return notFound();
  const sql = env.cybercabhunter_db;
  const row = await db.getPublicSightingPhoto(sql, publicId);
  if (!row) return archivedSightingPhoto(env, publicId);
  const object = await env.EVIDENCE_BUCKET.get(row.evidence_ref);
  if (!object) {
    try { await db.clearSightingPhotos(sql, [row.submission_id]); } catch (e) { /* retried on the next request */ }
    return notFound();
  }
  return imageResponse(object, 'public, max-age=3600');
}

// Moderation queue: a sighting's photo for a signed-in moderator (the caller,
// worker/moderation.js, checks the role first). Never cached publicly.
export async function sightingPhotoForModerator(env, submissionId) {
  const ref = await db.getSightingPhotoRef(env.cybercabhunter_db, submissionId);
  if (!ref) return notFound();
  const object = await env.EVIDENCE_BUCKET.get(ref);
  if (!object) return notFound();
  return imageResponse(object, 'private, no-store');
}

// Scheduled: deletes sighting photos 30 days after submission (any status),
// a bounded batch per run, oldest first. The D1 sighting stays; only its
// storage key is cleared once the object is deleted. A failed delete leaves
// the key in place, so it is simply retried on a later run.
export async function expireSightingPhotos(env, { limit = EXPIRY_BATCH } = {}) {
  const sql = env.cybercabhunter_db;
  const due = await db.listExpiredSightingPhotos(sql, limit);
  const deleted = [];
  for (const row of due) {
    try {
      await env.EVIDENCE_BUCKET.delete(row.evidence_ref);
      deleted.push(row.submission_id);
    } catch (e) { /* retried next run */ }
  }
  await db.clearSightingPhotos(sql, deleted);
  // A traffic-camera sighting's copy on the Zones map expires with it.
  try { await removeSightingsFromMap(env, deleted); } catch (e) { /* best effort */ }
  return { due: due.length, deleted: deleted.length };
}

// Moderator "delete photo" (the caller, worker/moderation.js, checks the role
// first): deletes the R2 object, then records it (db.deleteSightingPhotoRecord).
// A failed R2 delete changes nothing, so it can simply be retried.
export async function deleteSightingPhoto(env, submissionId, moderatorId) {
  const sql = env.cybercabhunter_db;
  const ref = await db.getSightingPhotoRef(sql, submissionId);
  if (!ref) return notFound();
  try {
    await env.EVIDENCE_BUCKET.delete(ref);
  } catch (e) {
    return Response.json({ success: false, error: 'delete_failed' }, { status: 502 });
  }
  try {
    await db.deleteSightingPhotoRecord(sql, { submissionId, moderatorId });
  } catch (e) {
    // The object is gone; the public photo route also clears a missing photo.
    return Response.json({ success: false, error: 'record_update_failed' }, { status: 500 });
  }
  // A deleted photo leaves the Zones map too (its copy there, if any).
  try { await removeSightingsFromMap(env, [submissionId]); } catch (e) { /* best effort */ }
  return Response.json({ success: true, deleted: true });
}

export async function deleteSightingPhotoByPublicId(env, publicId, moderatorId) {
  if (!PUBLIC_ID_RE.test(publicId)) return notFound();
  const submissionId = await db.getSubmissionIdByPublicId(env.cybercabhunter_db, publicId);
  if (!submissionId) return notFound();
  return deleteSightingPhoto(env, submissionId, moderatorId);
}

// ---- Archived sightings (migrations/0064) ----------------------------------
// Public gallery sightings recovered after the Dec 2026 database loss, exactly
// as the public API served them (no author, no submission, no precise
// location — the public payload had none). Shown as archived; they are part of
// the recorded totals already and are never counted again. Photos live in the
// evidence bucket under archived-sightings/ and are reachable only through
// their row here, at the same URL the gallery used.
const ARCHIVE_PAGE = 48;

// GET /api/sightings/archived?city=&cursor=&limit= — newest first.
export async function apiListArchivedSightings(request, env) {
  const params = new URL(request.url).searchParams;
  const limit = Math.min(Math.max(Number(params.get('limit')) || ARCHIVE_PAGE, 1), ARCHIVE_PAGE);
  const where = [], binds = [];
  const cityParam = params.get('city');
  if (cityParam && cityParam !== 'all') {
    const area = serviceAreaFor(cityParam);
    if (!area) return Response.json({ success: false, error: 'invalid_city' }, { status: 400 });
    where.push('lower(city) = ?'); binds.push(area.name.toLowerCase());
  }
  const cursor = String(params.get('cursor') || '');
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\|([0-9a-f]{32})$/.exec(cursor);
  if (cursor && !m) return Response.json({ success: false, error: 'invalid_cursor' }, { status: 400 });
  if (m) { where.push('(spotted_at < ? OR (spotted_at = ? AND id < ?))'); binds.push(m[1], m[1], m[2]); }
  try {
    const { results } = await env.cybercabhunter_db.prepare(`SELECT id, city, location, plate, cybercab, spotted_at, time_zone, photo_key
      FROM archived_sightings ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY spotted_at DESC, id DESC LIMIT ?`).bind(...binds, limit + 1).all();
    const rows = (results || []).slice(0, limit);
    const last = rows[rows.length - 1];
    return Response.json({
      archived: true,
      note: 'Recovered from the public gallery after the December 2026 data loss. Shown as they were published.',
      sightings: rows.map(r => ({
        id: r.id, image_url: r.photo_key ? `/api/sightings/${r.id}/photo` : null, city: r.city, location: r.location,
        plate: r.plate, cybercab: !!r.cybercab, spotted_at: r.spotted_at, time_zone: r.time_zone, archived: true
      })),
      next_cursor: (results || []).length > limit && last ? `${last.spotted_at}|${last.id}` : null
    }, { headers: { 'Cache-Control': 'public, max-age=3600' } });
  } catch (e) {
    return Response.json({ success: false, error: 'archive_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}

async function archivedSightingPhoto(env, publicId) {
  let row = null;
  try {
    row = await env.cybercabhunter_db.prepare('SELECT photo_key FROM archived_sightings WHERE id = ? AND photo_key IS NOT NULL').bind(publicId).first();
  } catch (e) { row = null; }
  if (!row) return notFound();
  const object = await env.EVIDENCE_BUCKET.get(row.photo_key);
  if (!object) return notFound();
  return imageResponse(object, 'public, max-age=86400');
}
