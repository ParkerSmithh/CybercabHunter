// The historical recovery layer (migrations/0064, worker/recovery.js): what
// survived the Dec 2026 database loss is shown as recorded history plus live
// activity after the restore, never counted twice, never invented, and never
// pruned or overwritten by the nightly jobs. All values below are test data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, seedRide } from './helpers/env.mjs';
import worker from '../worker/index.js';
import { getSiteStatCounters } from '../worker/site-stats.js';
import { mergeFareStats, mergeVehicleHistory } from '../worker/recovery.js';
import { computeFareStats } from '../worker/fleet-stats.js';
import { computeHomepageStats } from '../worker/homepage-stats.js';
import { buildDaily, localDate } from '../worker/daily.js';
import { buildFleetHistory } from '../worker/fleet-history.js';
import { pruneOld, sweepOrphans, runNewsIngest, FEEDS } from '../worker/news.js';
import { fakeR2 } from './helpers/d1-sqlite.mjs';
import { serviceAreaFor } from '../worker/service-areas.js';

const SHA = 'a'.repeat(64);
const ctxStub = { waitUntil() {}, passThroughOnException() {} };
const get = async (env, path) => {
  const res = await worker.fetch(new Request('https://cybercabhunter.com' + path), env, ctxStub);
  return { status: res.status, body: res.headers.get('Content-Type')?.includes('json') ? await res.json() : await res.arrayBuffer(), headers: res.headers };
};
function baseline(d1, key, payload, { kind = 'carry_forward', active = 1, captured = '2026-12-07T03:16:31Z' } = {}) {
  d1.prepare(`INSERT INTO recovery_baselines (key, kind, payload, captured_at, cutoff, source_sha256, provenance, active)
    VALUES (?, ?, ?, ?, ?, ?, 'test', ?)`).bind(key, kind, JSON.stringify(payload), captured, captured, SHA, active).run();
}
const vid = n => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, '0')}`;
function vehicle(d1, id, o = {}) {
  const v = { plate: 'P' + id.slice(-4), area: 'Austin', created: '2026-10-01 12:00:00', recovery: 'snapshot', unknown: 0, origin: 'sighting', ...o };
  d1.prepare(`INSERT INTO robotaxi_vehicles (id, license_plate, model, service_area, origin, visibility, approval_basis, vin, recovery_source, origin_unknown, created_at, first_seen_at)
    VALUES (?, ?, 'Cybercab', ?, ?, 'public', 'manual', NULL, ?, ?, ?, ?)`).bind(id, v.plate, v.area, v.origin, v.recovery, v.unknown, v.created, v.created).run();
}

test('0064 constraints reject malformed recovery rows; re-running an import changes nothing', async () => {
  const { d1 } = await makeEnv();
  await assert.rejects(async () => d1.prepare(`INSERT INTO recovery_baselines (key, kind, payload, captured_at, cutoff, source_sha256, provenance) VALUES ('x', 'guess', '{}', 'a', 'a', ?, 'p')`).bind(SHA).run());
  await assert.rejects(async () => d1.prepare(`INSERT INTO recovery_baselines (key, kind, payload, captured_at, cutoff, source_sha256, provenance) VALUES ('x', 'snapshot', 'not json', 'a', 'a', ?, 'p')`).bind(SHA).run());
  await assert.rejects(async () => d1.prepare(`INSERT INTO recovered_daily (date, complete, captured_at, source_sha256) VALUES ('2026-13', 1, 'a', ?)`).bind(SHA).run());
  await assert.rejects(async () => d1.prepare(`INSERT INTO recovered_dmv_points (date, total, cybercab, model_y, approx, captured_at, source_sha256) VALUES ('2026-10-09', -1, 0, 0, 0, 'a', ?)`).bind(SHA).run());
  await assert.rejects(async () => d1.prepare(`INSERT INTO archived_sightings (id, spotted_at, captured_at, source_sha256) VALUES ('short', 'x', 'a', ?)`).bind(SHA).run());
  const ins = () => d1.prepare(`INSERT INTO recovered_daily (date, registry, complete, captured_at, source_sha256) VALUES ('2026-10-21', 6, 1, 'a', ?) ON CONFLICT(date) DO NOTHING`).bind(SHA).run();
  await ins(); await ins();
  assert.equal((await d1.prepare('SELECT COUNT(*) n FROM recovered_daily').first()).n, 1);
});

test('headline counters: recorded total + live activity after the import, never double counted', async () => {
  const { d1 } = await makeEnv();
  // The fresh schema already holds one genuine ledger event (migration 0019's seed detection).
  const atImport = (await d1.prepare(`SELECT value FROM site_stat_counters WHERE key = 'sightings_all_time'`).first()).value;
  assert.equal(atImport, 1);
  baseline(d1, 'counter:sightings_all_time', { value: 1554, live_at_import: atImport });
  baseline(d1, 'counter:rides_total', { value: 15, live_at_import: 0 });
  let c = await getSiteStatCounters(d1);
  assert.equal(c.sightings_all_time, 1554, 'the seed the recorded total already counted is not added again');
  assert.equal(c.rides_total, 15);
  d1.exec(`INSERT INTO site_stat_events(counter_key, event_key) VALUES ('sightings_all_time', 'submission:new1'), ('rides_total', 'ride:new1')`);
  c = await getSiteStatCounters(d1);
  assert.deepEqual([c.sightings_all_time, c.rides_total], [1555, 16], 'new activity adds on top');
  d1.exec(`UPDATE recovery_baselines SET active = 0`);
  c = await getSiteStatCounters(d1);
  assert.deepEqual([c.sightings_all_time, c.rides_total], [atImport + 1, 1], 'switched off: live values only');
});

test('fare merge: exact sums and weighted averages, no median across two populations', () => {
  const base = { fare_rides: 9, fare_sum: 158.31, fare_miles: 40.3, median_fare: 15.1 };
  assert.deepEqual(mergeFareStats({ fares: [], miles: 0 }, base), { rides: 9, median_fare: 15.1, average_fare: 17.59, per_mile: 3.93 });
  const m = mergeFareStats({ fares: [20, 10], miles: 6 }, base);
  assert.equal(m.rides, 11);
  assert.equal(m.average_fare, Math.round((158.31 + 30) / 11 * 100) / 100);
  assert.equal(m.per_mile, Math.round((158.31 + 30) / 46.3 * 100) / 100);
  assert.equal(m.median_fare, null);
  assert.deepEqual(mergeFareStats({ fares: [4, 6, 20], miles: 10 }, null), { rides: 3, median_fare: 6, average_fare: 10, per_mile: 3 });
});

test('homepage ride stats and the fare model carry the recorded city totals forward', async () => {
  const { d1 } = await makeEnv({ users: ['rider'] });
  baseline(d1, 'rides:austin', { rides: 9, fare_rides: 9, fare_sum: 158.31, fare_miles: 40.3, median_fare: 15.1, miles: 40.3, with_miles: 9,
    longest_miles: 10.6, average_minutes: 24, minutes_rides: 9, weekly_fares: [{ week: '2026-09-21', average_fare: 11.75, rides: 2 }] }, { captured: '2026-12-22T11:00:10Z' });
  const area = serviceAreaFor('austin');
  const fares = await computeFareStats(d1, area.name);
  assert.deepEqual([fares.rides, fares.average_fare, fares.median_fare, fares.per_mile], [9, 17.59, 15.1, 3.93]);
  assert.deepEqual(fares.sources, ['recovered_history']);
  const home = await computeHomepageStats(d1, area, Date.now());
  assert.equal(home.rides.rides, 9);
  assert.equal(home.hero.city.rides, 9);
  assert.deepEqual([home.rides.miles, home.rides.average_miles, home.rides.longest_miles, home.rides.average_minutes, home.rides.minutes_rides], [40.3, 4.5, 10.6, 24, 9]);
  assert.equal(home.rides.rides_30d, 0, 'a time window stays live');
  assert.deepEqual(home.rides.weekly_fares, [{ week: '2026-09-21', average_fare: 11.75, rides: 2 }]);
  const dallas = await computeHomepageStats(d1, serviceAreaFor('dallas'), Date.now());
  assert.equal(dallas.rides.rides, 0, 'a city without a recorded baseline is unaffected');
});

test('Daily: a recovered day shows its recorded counts plus live activity; restored vehicles are not counted twice', async () => {
  const { d1 } = await makeEnv();
  const now = Date.now(), today = localDate(now);
  const prev = new Date(Date.parse(today + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
  d1.prepare(`INSERT INTO recovered_daily (date, registry, dmv, sightings, cameras, cybercab, model_y, complete, captured_at, source_sha256)
    VALUES (?, 4, 2, 3, 5, 2, 0, 1, 'x', ?)`).bind(prev, SHA).run();
  vehicle(d1, vid(1), { created: prev + ' 18:00:00' });                        // restored, created that day
  const daily = await buildDaily(d1, now);
  assert.equal(daily.previous.date, prev);
  assert.equal(daily.previous.registry, 4, 'the restored vehicle is already in the recorded 4');
  assert.deepEqual([daily.previous.sightings, daily.previous.cameras], [3, 5]);
  assert.deepEqual(daily.previous.recovered, { complete: true });
  assert.equal(daily.day.recovered, undefined, 'a day with no recovered row is live only, never interpolated');
});

test('TxDMV: recovered totals until the first live poll, which becomes a fresh baseline with no false additions', async () => {
  const { env, d1 } = await makeEnv();
  const pt = (date, total, cybercab, approx, extra = {}) => d1.prepare(`INSERT INTO recovered_dmv_points (date, total, cybercab, model_y, approx, baseline, added, polled_at, captured_at, source_sha256)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'x', ?)`).bind(date, total, cybercab, total - cybercab, approx, extra.baseline ? 1 : 0, extra.added ? JSON.stringify(extra.added) : null, extra.polled || null, SHA).run();
  pt('2026-06-12', 67, 0, 1); pt('2026-10-09', 739, 319, 0, { baseline: true }); pt('2026-10-15', 769, 349, 0, { added: { cybercab: 30, model_y: 0, other_tesla: 0, unknown: 0 } });
  pt('2026-12-22', 2446, 1712, 0, { polled: '2026-12-22T11:30:42.054Z' });
  baseline(d1, 'dmv:registrations', { snapshot: { date: '2026-12-22', other: 0 }, new: { d30: 939, d7: 151, cybercab_30d: 0, model_y_30d: 0, approx: false }, matched: { count: 537, spotted_30d: 209 }, latest_update: { date: '2026-12-03', added: 117 } }, { kind: 'snapshot' });
  let r = (await get(env, '/api/dmv-registrations')).body;
  assert.deepEqual([r.snapshot.date, r.snapshot.total, r.snapshot.recovered, r.tracking_since], ['2026-12-22', 2446, true, '2026-10-09']);
  assert.deepEqual(r.series.map(p => [p.date, !!p.approx]), [['2026-06-12', true], ['2026-10-09', false], ['2026-10-15', false], ['2026-12-22', false]]);
  assert.equal(r.new.d30, 939, 'the figures recorded with that snapshot, as published');
  const growth = (await get(env, '/api/dmv/growth')).body;
  assert.deepEqual(growth.points.map(p => [p.date, p.baseline, p.added ? p.added.cybercab : null]), [['2026-10-09', true, null], ['2026-10-15', false, 30], ['2026-12-22', false, null]]);
  assert.equal(growth.points.some(p => p.approx), false, 'growth shows actual snapshots only');
  // The first live poll: a complete roster, all baseline.
  d1.prepare(`INSERT INTO dmv_snapshots(snapshot_date, total, cybercab_count, model_y_count, other_count, authorization_number, raw_json, polled_at) VALUES ('2026-12-24', 2450, 1715, 735, 0, 't', '[]', '2026-12-24T11:30:00Z')`).run();
  d1.prepare(`INSERT INTO dmv_av_vehicles (vin, make, model, model_year, first_seen_date, last_seen_date, in_baseline) VALUES ('5YJAJEEU5VA000001', 'TESLA', 'CYBERCAB', 2026, '2026-12-24', '2026-12-24', 1)`).run();
  r = (await get(env, '/api/dmv-registrations')).body;
  assert.equal(r.snapshot.date, '2026-12-24');
  assert.equal(r.snapshot.recovered, undefined);
  assert.equal(r.new.d30, 2450 - 769, 'a window before the live roster is the change in the counts since the last total at or before its start (marked approximate)');
  assert.equal(r.new.approx, true);
  assert.equal((await d1.prepare('SELECT COUNT(*) n FROM dmv_av_vehicles WHERE in_baseline = 0').first()).n, 0, 'no VIN is counted as a change event');
});

test('news: restored stories survive pruning and are never duplicated by ingestion', async () => {
  const { env, d1 } = await makeEnv();
  const NOW = Date.parse('2026-12-23T12:00:00Z');
  const feed = FEEDS[0];
  const url = 'https://example.com/restored-story';
  d1.prepare(`INSERT INTO news_articles (id, title, url, source, source_type, published_at, excerpt, thumb_status, recovery_source)
    VALUES ('11111111-1111-4111-8111-111111111111', 'Tesla Cybercab restored story', ?, 'Example', 'press', '2026-12-20T10:00:00.000Z', 'x', 'skipped:recovered', 'test')`).bind(url).run();
  d1.prepare(`INSERT INTO news_articles (id, title, url, source, source_type, published_at, thumb_status, recovery_source)
    VALUES ('22222222-2222-4222-8222-222222222222', 'Old restored Cybercab story', 'https://example.com/old', 'Example', 'press', '2026-09-22T07:00:00.000Z', 'skipped:recovered', 'test')`).run();
  d1.prepare(`INSERT INTO news_articles (id, title, url, source, source_type, published_at, thumb_status)
    VALUES ('33333333-3333-4333-8333-333333333333', 'Old live Cybercab story', 'https://example.com/old-live', 'Example', 'press', '2026-09-22T07:00:00.000Z', 'pending')`).run();
  const pruned = await pruneOld(env, NOW);
  assert.equal(pruned.stories_pruned, 1);
  assert.deepEqual((await d1.prepare('SELECT id FROM news_articles ORDER BY id').all()).results.map(r => r.id[0]), ['1', '2']);
  const rss = `<?xml version="1.0"?><rss><channel><item><title>Tesla Cybercab restored story</title><link>${url}</link><pubDate>${new Date(Date.parse('2026-12-20T10:00:00Z')).toUTCString()}</pubDate><description>x</description></item></channel></rss>`;
  const fetchImpl = async u => (String(u) === feed.url ? new Response(rss, { headers: { 'Content-Type': 'application/rss+xml' } }) : new Response('nope', { status: 404 }));
  await runNewsIngest(env, { fetchImpl, nowMs: NOW });
  const rows = (await d1.prepare('SELECT id, recovery_source FROM news_articles WHERE url = ?').bind(url).all()).results;
  assert.deepEqual(rows.map(r => ({ ...r })), [{ id: '11111111-1111-4111-8111-111111111111', recovery_source: 'test' }]);
});

test('archived sightings: listed as archived, photos served by id, nothing beyond the original public fields', async () => {
  const { env, d1 } = await makeEnv();
  const before = (await getSiteStatCounters(d1)).sightings_all_time;
  const id1 = 'c'.repeat(32), id2 = 'd'.repeat(32);
  d1.prepare(`INSERT INTO archived_sightings (id, city, spotted_at, time_zone, photo_key, captured_at, source_sha256) VALUES (?, 'Austin', '2026-12-01T10:00:00Z', 'America/Chicago', ?, 'x', ?)`).bind(id1, `archived-sightings/${id1}.jpg`, SHA).run();
  d1.prepare(`INSERT INTO archived_sightings (id, city, spotted_at, time_zone, captured_at, source_sha256) VALUES (?, 'Dallas', '2026-11-01T10:00:00Z', 'America/Chicago', 'x', ?)`).bind(id2, SHA).run();
  await env.EVIDENCE_BUCKET.put(`archived-sightings/${id1}.jpg`, new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), { httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { verifiedContentType: 'image/jpeg' } });
  const list = (await get(env, '/api/sightings/archived')).body;
  assert.equal(list.archived, true);
  assert.deepEqual(list.sightings.map(s => [s.id, s.image_url, s.archived]), [[id1, `/api/sightings/${id1}/photo`, true], [id2, null, true]]);
  assert.deepEqual(Object.keys(list.sightings[0]).sort(), ['archived', 'city', 'cybercab', 'id', 'image_url', 'location', 'plate', 'spotted_at', 'time_zone']);
  const dallas = (await get(env, '/api/sightings/archived?city=dallas')).body;
  assert.deepEqual(dallas.sightings.map(s => s.id), [id2]);
  const photo = await get(env, `/api/sightings/${id1}/photo`);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('Content-Type'), 'image/jpeg');
  assert.equal((await get(env, `/api/sightings/${id2}/photo`)).status, 404);
  assert.equal((await get(env, '/api/sightings/archived?cursor=bogus')).status, 400);
  const counters = await getSiteStatCounters(d1);
  assert.equal(counters.sightings_all_time, before, 'archived rows are never counted again');
});

test('vehicle ride baselines: recorded totals on the list and detail page, live rides added on top', async () => {
  const { env, d1 } = await makeEnv({ users: ['rider'] });
  const v = vid(7);
  vehicle(d1, v, { unknown: 1, origin: 'receipt' });
  d1.exec(`UPDATE robotaxi_vehicles SET approval_basis = 'manual' WHERE id = '${v}'`);
  d1.prepare(`INSERT INTO vehicle_ride_baselines (vehicle_id, trip_count, first_ride_date, last_ride_date, total_distance, service_areas, captured_at, source_sha256)
    VALUES (?, 2, '2026-09-17', '2026-09-26', 7.9, 'Austin', 'x', ?)`).bind(v, SHA).run();
  let list = (await get(env, '/api/robotaxi-vehicles')).body.vehicles.find(x => x.id === v);
  assert.deepEqual([list.trip_count, list.first_ride_date, list.last_ride_date, list.total_distance, list.service_areas], [2, '2026-09-17', '2026-09-26', 7.9, 'Austin']);
  let detail = (await get(env, `/api/robotaxi-vehicles/${v}`)).body.history;
  assert.deepEqual([detail.trip_count, detail.total_distance], [2, 7.9]);
  seedRide(d1, { userId: 'rider', vehicleId: v, rideDate: '2026-12-23', distance: 3.1, serviceArea: 'Austin' });
  list = (await get(env, '/api/robotaxi-vehicles')).body.vehicles.find(x => x.id === v);
  assert.deepEqual([list.trip_count, list.first_ride_date, list.last_ride_date, list.total_distance], [3, '2026-09-17', '2026-12-23', 11]);
  detail = (await get(env, `/api/robotaxi-vehicles/${v}`)).body.history;
  assert.deepEqual([detail.trip_count, detail.last_ride_date, detail.total_distance], [3, '2026-12-23', 11]);
  assert.deepEqual(mergeVehicleHistory({ trip_count: 0, first_ride_date: null, last_ride_date: null, total_distance: null, service_areas: null }, null).trip_count, 0);
});

test('fleet history: the lost period is unknown (null), not zero; the cumulative line continues from the recorded total', () => {
  const recovered = { restoreDay: '2026-12-22', detections: new Map([['2026-12-20', 16]]), dmv: new Map([['2026-12-20', 1700]]), sightingsBase: 1554 };
  const out = buildFleetHistory({
    registry: [{ city: 'Austin', model: 'Cybercab', approved_at: '2026-12-19 12:00:00' }],
    sightings: [{ reviewed_at: '2026-12-23 15:00:00', evidence_type: 'photo', city: 'Austin', model: null }],
    detections: [], dmv: [], headline: 1555, recovered
  }, '2026-12-23').all;
  const row = day => out.rows.find(r => r[0] === day);
  assert.deepEqual(row('2026-12-20'), ['2026-12-20', 1, null, null, 16, 1700]);
  assert.deepEqual(row('2026-12-21'), ['2026-12-21', 1, null, null, null, null], 'no recovered value: unknown');
  assert.deepEqual(row('2026-12-22'), ['2026-12-22', 1, 1554, 0, 0, null]);
  assert.deepEqual(row('2026-12-23'), ['2026-12-23', 1, 1555, 1, 0, null]);
  assert.equal(out.recovered.restore_day, '2026-12-22');
});

test('news: the monthly thumbnail sweep keeps every restored story\'s thumbnail', async () => {
  const { env, d1 } = await makeEnv();
  env.NEWS_THUMBS = fakeR2();
  const id = '44444444-4444-4444-8444-444444444444';
  d1.prepare(`INSERT INTO news_articles (id, title, url, source, published_at, thumb_key, thumb_status, recovery_source)
    VALUES (?, 'Restored', 'https://example.com/r', 'Example', '2026-09-22T07:00:00.000Z', ?, 'done', 'test')`).bind(id, `thumbs/${id}.webp`).run();
  await env.NEWS_THUMBS.put(`thumbs/${id}.webp`, new Uint8Array([1]));
  await env.NEWS_THUMBS.put('thumbs/55555555-5555-4555-8555-555555555555.webp', new Uint8Array([1]));
  const r = await sweepOrphans(env);
  assert.equal(r.orphans_deleted, 1);
  assert.deepEqual((await env.NEWS_THUMBS.list({ prefix: 'thumbs/' })).objects.map(o => o.key), [`thumbs/${id}.webp`]);
});

test('unconfigured sign-in: a clear 503, never a broken redirect; providers report booleans only', async () => {
  const { env } = await makeEnv();
  for (const path of ['/oauth/tesla/start', '/oauth/tesla/callback?code=x&state=y', '/oauth/google/start', '/oauth/google/callback?code=x&state=y']) {
    const res = await worker.fetch(new Request('https://cybercabhunter.com' + path), env, ctxStub);
    assert.equal(res.status, 503, path);
    assert.equal(res.headers.get('Location'), null, path);
    assert.match((await res.json()).error, /not_configured/, path);
  }
  let p = (await get(env, '/api/auth/providers')).body;
  assert.deepEqual(p, { google: false, gmail: false, tesla: false, tesla_rides: false });
  const configured = { ...env, TESLA_CLIENT_ID: 'test-client', TESLA_CLIENT_SECRET: 'test-secret', GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'gs' };
  const res = await worker.fetch(new Request('https://cybercabhunter.com/oauth/tesla/start'), configured, ctxStub);
  assert.equal(res.status, 302, 'configured: the normal Tesla authorize redirect');
  assert.match(res.headers.get('Location'), /client_id=test-client/);
  p = (await get(configured, '/api/auth/providers')).body;
  assert.deepEqual(p, { google: true, gmail: false, tesla: true, tesla_rides: false });
  assert.doesNotMatch(JSON.stringify(p), /test-secret|test-client/);
});

test('per-vehicle recorded rides are never added to the headline or city ride totals', async () => {
  const { d1 } = await makeEnv();
  const v = vid(9);
  vehicle(d1, v, { unknown: 1, origin: 'receipt' });
  d1.prepare(`INSERT INTO vehicle_ride_baselines (vehicle_id, trip_count, captured_at, source_sha256) VALUES (?, 2, 'x', ?)`).bind(v, SHA).run();
  baseline(d1, 'counter:rides_total', { value: 15, live_at_import: 0 });
  baseline(d1, 'rides:austin', { rides: 9, fare_rides: 9, fare_sum: 158.31, fare_miles: 40.3, median_fare: 15.1, miles: 40.3, with_miles: 9, longest_miles: 10.6, average_minutes: 24, minutes_rides: 9, weekly_fares: [] });
  assert.equal((await getSiteStatCounters(d1)).rides_total, 15);
  const home = await computeHomepageStats(d1, serviceAreaFor('austin'), Date.now());
  assert.equal(home.rides.rides, 9);
  assert.equal((await computeFareStats(d1, 'Austin')).rides, 9);
});
