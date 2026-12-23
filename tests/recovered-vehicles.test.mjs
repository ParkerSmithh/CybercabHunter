// Restored vehicles (migrations/0063): a vehicle rebuilt from the 2026-12
// public snapshot whose origin is unknown stays public on its recorded
// moderator approval. No ordinary vehicle gains visibility from the change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv } from './helpers/env.mjs';
import { publicVehicleEligibleSql } from '../worker/ride-status.js';
import worker from '../worker/index.js';

const SNAP = 'public-registry-snapshot-2026-12-05..07';

function insert(d1, id, o = {}) {
  const v = { origin: 'receipt', visibility: 'public', approval_basis: 'vin-verified', vin: null, recovery_source: null, origin_unknown: 0, ...o };
  d1.prepare(`INSERT INTO robotaxi_vehicles (id, license_plate, model, service_area, origin, visibility, approval_basis, vin, recovery_source, origin_unknown)
              VALUES (?, ?, 'Cybercab', 'Austin', ?, ?, ?, ?, ?, ?)`)
    .bind(id, 'P' + id.toUpperCase(), v.origin, v.visibility, v.approval_basis, v.vin, v.recovery_source, v.origin_unknown).run();
}
async function eligibleIds(d1) {
  const { results } = await d1.prepare(`SELECT v.id FROM robotaxi_vehicles v WHERE ${publicVehicleEligibleSql('v')} ORDER BY v.id`).all();
  return results.map(r => r.id);
}

test('restored origin-unknown vehicle with an approval is public; ordinary rows are unchanged', async () => {
  const { d1 } = await makeEnv();
  insert(d1, 'r1', { recovery_source: SNAP, origin_unknown: 1 });                          // restored, approved → public
  insert(d1, 'r2', { recovery_source: SNAP, origin_unknown: 1, approval_basis: null });    // restored, no approval → not
  insert(d1, 'r3', { recovery_source: SNAP, origin_unknown: 1, visibility: 'private' });  // restored but hidden → not
  insert(d1, 'n1', {});                                                                    // ordinary receipt, no rides → not (as before)
  insert(d1, 'n2', { origin_unknown: 1 });                                                 // flag without recovery_source → not
  insert(d1, 'n3', { recovery_source: SNAP });                                             // restored, origin known receipt, no rides → not
  insert(d1, 's1', { origin: 'sighting' });                                                // ordinary sighting w/ approval → public (as before)
  assert.deepEqual(await eligibleIds(d1), ['r1', 's1']);
});

test('the public registry API lists the restored vehicle and the moderator payload agrees', async () => {
  const { env, d1 } = await makeEnv({ users: ['mod'] });
  d1.exec(`UPDATE users SET role = 'moderator' WHERE id = 'mod'`);
  insert(d1, 'r1', { recovery_source: SNAP, origin_unknown: 1 });
  insert(d1, 'n1', {});
  const res = await worker.fetch(new Request('https://cybercabhunter.com/api/robotaxi-vehicles'), env, { waitUntil() {}, passThroughOnException() {} });
  const body = await res.json();
  assert.deepEqual(body.vehicles.map(v => v.id), ['r1']);
  assert.equal(body.total, 1);
  assert.equal('origin_unknown' in body.vehicles[0], false, 'restoration provenance is not part of the public payload');
});

test('migration 0063 defaults keep every normally created vehicle unflagged', async () => {
  const { d1 } = await makeEnv();
  d1.prepare(`INSERT INTO robotaxi_vehicles (id, license_plate) VALUES ('plain', 'PLAIN1')`).run();
  const row = await d1.prepare(`SELECT recovery_source, origin_unknown FROM robotaxi_vehicles WHERE id = 'plain'`).first();
  assert.deepEqual({ ...row }, { recovery_source: null, origin_unknown: 0 });
  await assert.rejects(async () => d1.prepare(`UPDATE robotaxi_vehicles SET origin_unknown = 2 WHERE id = 'plain'`).run());
});

// ---- Moderation of the restored vehicles: hide, then re-approve -------------
// The restored origin-unknown vehicles have no rides (they were lost with the
// database). A moderator must still be able to take one down and bring it back
// without inventing a ride, while an ordinary receipt vehicle with no counted
// ride stays blocked exactly as before.
const vid = n => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
async function modApp() {
  const ctx = await makeEnv({ users: ['mod'] });
  ctx.d1.exec(`UPDATE users SET role = 'moderator' WHERE id = 'mod'`);
  await ctx.env.TESLA_SESSIONS.put('session:session-mod', JSON.stringify({ user_id: 'mod' }));
  return ctx;
}
function reviewCall(ctx, id, action) {
  return worker.fetch(new Request(`https://x/api/moderation/robotaxi-vehicles/${id}/review`, {
    method: 'POST',
    headers: { Origin: 'https://cybercabhunter.com', Authorization: 'Bearer session-mod', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action })
  }), ctx.env, {});
}
const publicIds = async ctx => (await (await worker.fetch(new Request('https://cybercabhunter.com/api/robotaxi-vehicles'), ctx.env, { waitUntil() {}, passThroughOnException() {} })).json()).vehicles.map(v => v.id);
const rideCount = async d1 => (await d1.prepare('SELECT COUNT(*) n FROM trips').first()).n;
const sightingCount = async d1 => (await d1.prepare('SELECT COUNT(*) n FROM vehicle_observations').first()).n;

test('a restored origin-unknown vehicle can be hidden and re-approved (with a VIN) without inventing rides or sightings', async () => {
  const ctx = await modApp();
  const r = vid(1);
  insert(ctx.d1, r, { recovery_source: SNAP, origin_unknown: 1, vin: '7SA1234567890ABCD' });
  assert.deepEqual(await publicIds(ctx), [r]);

  const hide = await reviewCall(ctx, r, 'return_private');
  assert.equal(hide.status, 200);
  assert.deepEqual(await publicIds(ctx), [], 'hidden from the public registry');
  const hidden = (await hide.json()).vehicle;
  assert.equal(hidden.approval.state, 'eligible_for_approval');
  assert.deepEqual(hidden.approval.blocking_reasons, []);

  const back = await reviewCall(ctx, r, 'approve_cybercab');
  assert.equal(back.status, 200);
  assert.equal((await back.json()).vehicle.approval.state, 'public');
  assert.deepEqual(await publicIds(ctx), [r], 'public again');
  assert.equal(await rideCount(ctx.d1), 0, 'no ride invented');
  assert.equal(await sightingCount(ctx.d1), 0, 'no sighting invented');
  const actions = (await ctx.d1.prepare(`SELECT action FROM robotaxi_vehicle_reviews WHERE robotaxi_vehicle_id = ? ORDER BY rowid`).bind(r).all()).results.map(x => x.action);
  assert.deepEqual(actions, ['returned_private', 'approved_public'], 'both steps audited');
});

test('a restored vehicle without a VIN is re-approved only by the manual action (the normal VIN rule)', async () => {
  const ctx = await modApp();
  const r = vid(2);
  insert(ctx.d1, r, { recovery_source: SNAP, origin_unknown: 1, approval_basis: 'manual' });
  assert.equal((await reviewCall(ctx, r, 'return_private')).status, 200);
  const refused = await reviewCall(ctx, r, 'approve_cybercab');
  assert.equal(refused.status, 409);
  assert.deepEqual((await refused.json()).blocking_reasons, ['no_vin']);
  assert.equal((await reviewCall(ctx, r, 'approve_manual')).status, 200);
  assert.deepEqual(await publicIds(ctx), [r]);
});

test('ordinary moderation is unchanged: a receipt vehicle with no counted ride still cannot be approved', async () => {
  const ctx = await modApp();
  const plain = vid(3), flagOnly = vid(4), knownOrigin = vid(5);
  insert(ctx.d1, plain, { visibility: 'private', approval_basis: null, vin: '7SA1234567890ABC1' });
  insert(ctx.d1, flagOnly, { visibility: 'private', approval_basis: null, origin_unknown: 1, vin: '7SA1234567890ABC2' });
  insert(ctx.d1, knownOrigin, { visibility: 'private', approval_basis: null, recovery_source: SNAP, vin: '7SA1234567890ABC3' });
  for (const id of [plain, flagOnly, knownOrigin]) {
    const res = await reviewCall(ctx, id, 'approve_cybercab');
    assert.equal(res.status, 409, id);
    assert.ok((await res.json()).blocking_reasons.includes('no_counted_rides'), id);
  }
  assert.deepEqual(await publicIds(ctx), []);
});
