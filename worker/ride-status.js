// THE definition of which rides count toward a rider's statistics. Every
// statistic and the ride-history list are built from these fragments, so
// there is exactly one place to change the rule.
//
// Trust model:
//  - 'pending' / 'approved' submissions COUNT. A receipt the classifier
//    accepted starts as 'pending' (accepted, awaiting optional moderation);
//    a moderator approving it makes it 'approved'.
//  - 'needs_review' rides are kept and shown in ride history, clearly
//    labelled, but are NOT counted — they hold a partial or ambiguous
//    receipt that the classifier would not vouch for. Re-sending a clearer
//    copy of the same ride upgrades it (see ride-ingest.js).
//  - 'rejected' rides never count.
//  - A trip marked superseded_by is a legacy duplicate of another trip and
//    never counts and never appears.
//
// These rules serve live statistics and seed the lifetime headline counters.

export const COUNTED_SUBMISSION_STATUSES = ['pending', 'approved'];

// `trips t` joined to its submission `s`. Alias names are part of the
// contract: callers write `t.` / `s.` columns against these fragments.
export const RIDES_FROM = 'trips t JOIN submissions s ON s.id = t.submission_id';

// Rides that exist as the rider's history (everything except superseded duplicates).
export const LIVE_RIDES_WHERE = 't.superseded_by IS NULL';

// Rides that count toward statistics.
export const COUNTED_RIDES_WHERE =
  `t.superseded_by IS NULL AND s.status IN (${COUNTED_SUBMISSION_STATUSES.map(s => `'${s}'`).join(', ')})`;

// What the UI is told about a single ride, derived from its submission status.
export function rideReviewState(submissionStatus) {
  if (COUNTED_SUBMISSION_STATUSES.includes(submissionStatus)) return 'counted';
  if (submissionStatus === 'rejected') return 'rejected';
  return 'under_review';
}

// THE definition of "at least one counted, non-superseded ride exists for
// this vehicle" — reused everywhere a caller needs to know a vehicle has ride
// activity backing it (public eligibility below, the moderator approval
// guard in worker/db.js). Lives here rather than in worker/db.js so
// worker/db-rides.js can reuse the exact same predicate too, without a
// circular import (worker/db.js already imports worker/db-rides.js).
// `alias` is the robotaxi_vehicles alias in the caller's query; the inner
// t/s aliases come from RIDES_FROM and deliberately shadow any outer ones.
export function countedRideExistsSql(alias) {
  return `EXISTS (
    SELECT 1 FROM ${RIDES_FROM}
    WHERE t.robotaxi_vehicle_id = ${alias}.id AND ${COUNTED_RIDES_WHERE}
  )`;
}

// PHYSICAL rides, for PUBLIC aggregates. Two riders in the same car each get a
// receipt, and each receipt is a separate counted trip (deduplication is per
// user), but it is ONE ride on the vehicle. A physical ride is identified by
// trips.ride_key — 'v1|<local ride date>|<pickup HH:MM, 24-hour>|<normalized
// plate>' (worker/ride-canonical.js): one vehicle cannot start two rides in
// the same minute, and every rider's receipt of a ride prints the same local
// date and time. A trip with no ride_key (legacy rows) counts on its own
// (its id). Within one physical ride the distance is taken once (MAX ignores
// NULL, so a missing distance never hides a recorded one, and stays NULL when
// no submission recorded one). Yields one row per physical ride:
// { ride_date, distance }, over the same counted rides as everything else
// (COUNTED_RIDES_WHERE). `vehicleRef` is a SQL expression for the vehicle id
// (an alias column like 'v.id', or '?').
export function physicalRidesFrom(vehicleRef) {
  return `(SELECT MIN(t.ride_date) AS ride_date, MAX(t.distance) AS distance
           FROM ${RIDES_FROM}
           WHERE t.robotaxi_vehicle_id = ${vehicleRef} AND ${COUNTED_RIDES_WHERE}
           GROUP BY COALESCE(t.ride_key, t.id))`;
}

// THE definition of what backs a registry vehicle. A receipt-origin vehicle
// (every vehicle created by the receipt pipeline) needs a counted ride. A
// sighting-origin vehicle — added by a moderator from a reviewed sighting —
// has no ride by construction, so a moderator's own decision stands in for
// it: a moderator-entered VIN, or a recorded approval (approval_basis, set
// only by a moderator's approval and cleared when the vehicle is returned to
// private — migrations/0025). Both are only ever written by a moderator
// (worker/moderation.js).
//
// One narrow exception (migrations/0063): a vehicle restored after the
// 2026-12-22 data loss whose origin cannot be known (origin_unknown = 1: it
// had rides, and the rides were lost) is backed by its recorded moderator
// approval, the same evidence a sighting-origin vehicle needs. Only the
// restoration import sets recovery_source/origin_unknown; ordinary vehicles
// never satisfy this clause.
export function registryEvidenceSql(alias) {
  return `(${countedRideExistsSql(alias)}
    OR (${alias}.origin = 'sighting' AND ((${alias}.vin IS NOT NULL AND ${alias}.vin <> '')
                                          OR ${alias}.approval_basis IS NOT NULL))
    OR (${alias}.origin_unknown = 1 AND ${alias}.recovery_source IS NOT NULL
        AND ${alias}.approval_basis IS NOT NULL))`;
}

// The same restored-vehicle exception for a row already loaded in JavaScript
// (worker/db.js moderation payload), so the moderator view and the public SQL
// can't disagree.
export function recoveredOriginUnknownBacked(row) {
  return row.origin_unknown === 1 && !!row.recovery_source && !!row.approval_basis;
}

// What must back a vehicle for a moderator to APPROVE it: a counted ride, or
// for a sighting-origin vehicle nothing more (the moderator's approval itself
// is what then backs it publicly, via approval_basis above). A VIN is not
// required here; the VIN-gated Approve Cybercab action adds that check itself.
// A restored vehicle of unknown origin (recovery_source + origin_unknown, set
// only by the Dec 2026 restoration import) stands where a sighting-origin
// vehicle does: its original rides were lost with the database, so it can be
// returned to private and re-approved without inventing a ride. Ordinary
// receipt vehicles still need a counted ride.
export function approvalEvidenceSql(alias) {
  return `(${countedRideExistsSql(alias)} OR ${alias}.origin = 'sighting'
    OR (${alias}.origin_unknown = 1 AND ${alias}.recovery_source IS NOT NULL))`;
}

// The same restored-vehicle approval exception for a row loaded in JavaScript.
export function recoveredOriginUnknown(row) {
  return row.origin_unknown === 1 && !!row.recovery_source;
}

// THE definition of public eligibility: a moderator has made the vehicle
// public AND it is backed (registryEvidenceSql above — for a receipt vehicle,
// at least one counted, non-superseded ride). Every public-facing surface
// (the registry list/detail pages, the homepage stats, and any other caller)
// must reuse this exact function — never a hand-derived equivalent — so
// eligibility can't quietly drift into a second, weaker definition.
export function publicVehicleEligibleSql(alias) {
  return `${alias}.visibility = 'public' AND ${registryEvidenceSql(alias)}`;
}
