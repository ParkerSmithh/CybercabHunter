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
