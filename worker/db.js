// D1 queries for Cybercab Hunter's users / Tesla connections / vehicles.
// Every query touching tesla_connections or vehicles is scoped by user_id —
// callers must resolve that from the session first; never from request input.

import { getSiteStatCounters } from './site-stats.js';
import { rideQueries } from './db-rides.js';
import { gmailQueries } from './db-gmail.js';
import { RIDES_FROM, COUNTED_RIDES_WHERE, registryEvidenceSql, approvalEvidenceSql, publicVehicleEligibleSql, physicalRidesFrom, recoveredOriginUnknownBacked, recoveredOriginUnknown } from './ride-status.js';
import { normalizePlate, sqlNormalizedPlate } from './plate.js';
import { DEFAULT_CITY, SERVICE_AREAS, serviceAreaFor } from './service-areas.js';
import { googlePicture } from './avatars.js';
import { markNewAccountForTeslaSync } from './onboarding.js';

// Registry visibility values. 'private' is the value this schema already
// uses for non-public rows (see the personal `vehicles` table); the column
// has no CHECK constraint, so these two are enforced here and in the
// moderator endpoint, not by the database.
const VEHICLE_VISIBILITY = { PUBLIC: 'public', PRIVATE: 'private' };

// A registry vehicle is publicly eligible only when a moderator has made it
// public AND at least one counted, non-superseded ride backs it.
// countedRideExistsSql / publicVehicleEligibleSql now live in
// worker/ride-status.js (imported above) so worker/db-rides.js can reuse the
// exact same definition — see that file for the full rationale. Query-time
// only: nothing is deleted or rewritten when a vehicle stops being eligible.

// What must be true for a moderator to APPROVE a vehicle for the public
// registry (worker/moderation.js's review action): a counted, non-superseded
// ride, or a sighting-origin vehicle (approvalEvidenceSql — once approved, its
// approval_basis is what backs it under registryEvidenceSql), PLUS, when
// requireVin, a VIN on file (Approve Cybercab), PLUS a usable, UNIQUE plate,
// so approving one of several registry rows for the same plate can never make
// an ambiguous vehicle public. Needs-review-only, rejected-only and orphaned
// vehicles all fail on the ride requirement. `alias` is the robotaxi_vehicles
// name/alias in the caller's statement; the inner v2 alias is private to it.
function vehicleApprovalGuardSql(alias, { requireVin = false } = {}) {
  const plate = sqlNormalizedPlate(`${alias}.license_plate`);
  const vin = requireVin ? `
    AND ${alias}.vin IS NOT NULL AND ${alias}.vin <> ''` : '';
  return `${approvalEvidenceSql(alias)}${vin}
    AND ${plate} <> ''
    AND (SELECT COUNT(*) FROM robotaxi_vehicles v2
         WHERE ${sqlNormalizedPlate('v2.license_plate')} = ${plate}) = 1`;
}

function newId() {
  return crypto.randomUUID();
}

async function findOrCreateUserByTeslaIdentifier(sql, teslaAccountIdentifier) {
  if (teslaAccountIdentifier) {
    const existing = await sql.prepare(
      `SELECT user_id FROM tesla_connections WHERE provider = 'tesla' AND tesla_account_identifier = ?`
    ).bind(teslaAccountIdentifier).first();
    if (existing) return existing.user_id;
  }
  const id = newId();
  // New accounts are on the Community leaderboard by default (they can turn
  // it off on their Profile page) — see the privacy page's "What is public".
  await sql.prepare(`INSERT INTO users (id, profile_visibility, leaderboard_opt_in) VALUES (?, 'public', 1)`).bind(id).run();
  return id;
}

async function upsertTeslaConnection(sql, { userId, encryptedAccessToken, encryptedRefreshToken, accessTokenExpiresAt, teslaAccountIdentifier }) {
  await sql.prepare(`
    INSERT INTO tesla_connections (id, user_id, tesla_account_identifier, encrypted_access_token, encrypted_refresh_token, access_token_expires_at, status, last_refresh_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET
      tesla_account_identifier = excluded.tesla_account_identifier,
      encrypted_access_token = excluded.encrypted_access_token,
      encrypted_refresh_token = excluded.encrypted_refresh_token,
      access_token_expires_at = excluded.access_token_expires_at,
      status = 'active',
      updated_at = datetime('now'),
      last_refresh_at = datetime('now')
  `).bind(newId(), userId, teslaAccountIdentifier || null, encryptedAccessToken, encryptedRefreshToken, accessTokenExpiresAt).run();
}

async function getTeslaConnectionByUserId(sql, userId) {
  return sql.prepare(`SELECT * FROM tesla_connections WHERE user_id = ?`).bind(userId).first();
}

async function updateConnectionTokens(sql, userId, { encryptedAccessToken, encryptedRefreshToken, accessTokenExpiresAt }) {
  await sql.prepare(`
    UPDATE tesla_connections SET
      encrypted_access_token = ?,
      encrypted_refresh_token = ?,
      access_token_expires_at = ?,
      status = 'active',
      updated_at = datetime('now'),
      last_refresh_at = datetime('now')
    WHERE user_id = ?
  `).bind(encryptedAccessToken, encryptedRefreshToken, accessTokenExpiresAt, userId).run();
}

// Soft revoke: used automatically when a stored refresh token turns out to
// be dead (see getValidAccessToken in tesla.js). Deliberately keeps
// tesla_account_identifier so the SAME user can recover simply by
// re-linking, rather than losing the connection to the (provider,
// tesla_account_identifier) unique index the next time they try.
async function markConnectionRevoked(sql, userId) {
  await sql.prepare(`UPDATE tesla_connections SET status = 'revoked', updated_at = datetime('now') WHERE user_id = ?`).bind(userId).run();
}

// User-initiated unlink (POST /api/tesla/disconnect): unlike
// markConnectionRevoked above, this also clears tesla_account_identifier —
// otherwise the (provider, tesla_account_identifier) unique index would
// keep blocking this same Tesla account from ever being linked to a
// different (or the same) Cybercab Hunter user again. Keeps the row's
// history and the user's discovered vehicles intact.
async function unlinkTeslaConnection(sql, userId) {
  await sql.prepare(`
    UPDATE tesla_connections SET status = 'revoked', tesla_account_identifier = NULL, updated_at = datetime('now') WHERE user_id = ?
  `).bind(userId).run();
}

// Hard delete: used only by DELETE /api/tesla/data. Vehicles are removed
// before the connection row since both reference users independently (no FK
// between them), keeping deletion order predictable either way.
async function deleteConnectionAndVehicles(sql, userId) {
  await sql.prepare(`DELETE FROM vehicles WHERE owner_user_id = ?`).bind(userId).run();
  await sql.prepare(`DELETE FROM tesla_connections WHERE user_id = ?`).bind(userId).run();
}

async function upsertVehicles(sql, userId, teslaVehicles) {
  for (const v of teslaVehicles) {
    const teslaVehicleId = String(v.id ?? v.vehicle_id ?? '');
    if (!teslaVehicleId) continue;
    await sql.prepare(`
      INSERT INTO vehicles (id, owner_user_id, source, visibility, provider, tesla_vehicle_id, vin, display_name, active_status, first_known_at, last_known_at, last_synced_at)
      VALUES (?, ?, 'tesla_oauth', 'private', 'tesla', ?, ?, ?, ?, datetime('now'), datetime('now'), datetime('now'))
      ON CONFLICT(owner_user_id, tesla_vehicle_id) DO UPDATE SET
        vin = excluded.vin,
        display_name = excluded.display_name,
        active_status = excluded.active_status,
        last_known_at = datetime('now'),
        last_synced_at = datetime('now'),
        updated_at = datetime('now')
    `).bind(newId(), userId, teslaVehicleId, v.vin || null, v.display_name || null, v.state || 'unknown').run();
  }
}

async function getVehiclesByOwner(sql, userId) {
  const result = await sql.prepare(
    `SELECT id, tesla_vehicle_id, display_name, model, model_year, active_status, last_synced_at
     FROM vehicles WHERE owner_user_id = ? AND visibility = 'private' ORDER BY created_at`
  ).bind(userId).all();
  return result.results || [];
}

async function countVehiclesByOwner(sql, userId) {
  const row = await sql.prepare(`SELECT COUNT(*) as count FROM vehicles WHERE owner_user_id = ?`).bind(userId).first();
  return row ? row.count : 0;
}

async function getUserById(sql, userId) {
  return sql.prepare(`SELECT * FROM users WHERE id = ?`).bind(userId).first();
}

// Moderator-only rider lookup for the receipt-import page: users whose
// display_name contains `query` (case-insensitive; LIKE wildcards in it are
// literal). Users without a display name are never returned — the import
// page attributes a ride by display name, so a nameless user can't be
// chosen. Exact matches first, then alphabetical, then oldest account.
// Selects identity fields only: no email, no connection or token data.
async function searchUsersByDisplayName(sql, query, limit = 10) {
  const text = String(query || '').trim().toLowerCase();
  if (!text) return [];
  const like = '%' + text.replace(/[\\%_]/g, c => '\\' + c) + '%';
  const rows = await sql.prepare(`
    SELECT id, display_name, handle, created_at
    FROM users
    WHERE display_name IS NOT NULL AND TRIM(display_name) <> ''
      AND LOWER(display_name) LIKE ? ESCAPE '\\'
    ORDER BY (LOWER(TRIM(display_name)) = ?) DESC, LOWER(display_name) ASC, created_at ASC, id ASC
    LIMIT ?
  `).bind(like, text, limit).all();
  return rows.results || [];
}

// A username from a Google name: "Blair Hayes" -> "blairhayes". Accents are
// dropped and anything outside a-z/0-9 removed, then fitted to the Profile
// page's rule (3-20 of a-z, 0-9, _). Empty (e.g. a name in a non-Latin
// script) falls back to "rider". Not unique by itself — see assignHandleFromName.
export function handleBaseFromName(name) {
  const base = String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20);
  return base.length >= 3 ? base : (base + 'rider').slice(0, 20);
}

// Gives a user with NO username one derived from their Google name: the base
// if it is free, else the base plus a few random digits (a handful of tries).
// Never overwrites an existing username (a rider can always change it on
// Profile), and a race with another sign-in claiming the same name just moves
// on to the next candidate. Returns the username, or null if none was set.
async function assignHandleFromName(sql, userId, name) {
  const base = handleBaseFromName(name);
  const candidates = [base];
  for (let i = 0; i < 6; i++) candidates.push(`${base.slice(0, 16)}${Math.floor(1000 + Math.random() * 9000)}`);
  for (const handle of candidates) {
    try {
      const r = await sql.prepare(`
        UPDATE users SET handle = ?, updated_at = datetime('now')
        WHERE id = ? AND handle IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE handle = ?)
      `).bind(handle, userId, handle).run();
      if (r && r.meta && r.meta.changes > 0) return handle;
      const current = await sql.prepare(`SELECT handle FROM users WHERE id = ?`).bind(userId).first();
      if (!current || current.handle) return null;   // gone, or already has one
    } catch (err) { /* unique race: try the next candidate */ }
  }
  return null;
}

// Google Sign-In identity — a separate account-creation path from
// findOrCreateUserByTeslaIdentifier above, keyed by google_connections
// instead of tesla_connections. The Google name is only applied when the
// user is first created, so a later Google sign-in never clobbers a
// display_name the user has since customized on Profile. A user
// without a username gets one from their Google name (assignHandleFromName) —
// at account creation, and on a later sign-in if they still have none.
//
// The Google picture (worker/avatars.js has the whole rule) is recorded in
// users.google_avatar_url at every sign-in, and is the picture SHOWN
// (avatar_url) unless the rider uploaded their own: an upload is never
// replaced. Returns the user id; `onAvatarChange(userId, shownUrl)` is called when the
// shown picture changed, so the caller can refresh what shows riders.
async function findOrCreateUserByGoogleIdentity(sql, { googleSub, email, name, avatarUrl }, { onAvatarChange } = {}) {
  const picture = googlePicture(avatarUrl);
  const existing = await sql.prepare(
    `SELECT user_id FROM google_connections WHERE google_sub = ?`
  ).bind(googleSub).first();
  if (existing) {
    if (name) {
      try {
        const user = await sql.prepare(`SELECT handle FROM users WHERE id = ?`).bind(existing.user_id).first();
        if (user && !user.handle) await assignHandleFromName(sql, existing.user_id, name);
      } catch (err) { /* sign-in never fails over this */ }
    }
    if (picture) {
      try {
        const before = await sql.prepare(`SELECT avatar_url, google_avatar_url FROM users WHERE id = ?`).bind(existing.user_id).first();
        const custom = before && typeof before.avatar_url === 'string' && before.avatar_url.startsWith('/api/avatars/');
        const shown = custom ? before.avatar_url : picture;
        if (before && (before.google_avatar_url !== picture || before.avatar_url !== shown)) {
          // Re-checked in SQL, so an upload that lands meanwhile is never overwritten.
          await sql.prepare(`UPDATE users SET google_avatar_url = ?,
              avatar_url = CASE WHEN avatar_url LIKE '/api/avatars/%' THEN avatar_url ELSE ? END,
              updated_at = datetime('now') WHERE id = ?`).bind(picture, picture, existing.user_id).run();
          if (before.avatar_url !== shown && onAvatarChange) await onAvatarChange(existing.user_id, shown);
        }
      } catch (err) { /* sign-in never fails over this */ }
    }
    return existing.user_id;
  }

  const id = newId();
  await sql.prepare(
    `INSERT INTO users (id, display_name, avatar_url, google_avatar_url, profile_visibility, leaderboard_opt_in) VALUES (?, ?, ?, ?, 'public', 1)`
  ).bind(id, name || null, picture, picture).run();
  await sql.prepare(
    `INSERT INTO google_connections (id, user_id, google_sub, email) VALUES (?, ?, ?, ?)`
  ).bind(newId(), id, googleSub, email || null).run();
  if (name) {
    try { await assignHandleFromName(sql, id, name); } catch (err) { /* sign-in never fails over this */ }
  }
  // Created by this sign-in: the one-time Tesla Sync invitation is due
  // (worker/onboarding.js; the website and the app both offer it once).
  await markNewAccountForTeslaSync(sql, id);
  return id;
}

// Always sets every settings field at once (rather than a dynamic partial
// UPDATE) so a deliberate "clear this field" (null) can't be confused with
// "field not sent" — the caller (apiUpdateProfile) always resolves the
// full set first. Throws on the existing unique-handle constraint if
// `handle` is already taken by a different user; the caller translates
// that into a clean error rather than a raw D1 message.
async function updateUserSettings(sql, userId, { displayName, handle, bio, profileVisibility, leaderboardOptIn }) {
  await sql.prepare(`
    UPDATE users SET
      display_name = ?,
      handle = ?,
      bio = ?,
      profile_visibility = ?,
      leaderboard_opt_in = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).bind(displayName, handle, bio, profileVisibility, leaderboardOptIn ? 1 : 0, userId).run();
}

async function touchUserSync(sql, userId) {
  await sql.prepare(`UPDATE users SET last_sync_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).bind(userId).run();
}

// ---- Ride-submission evidence (submissions table) ----

async function createSubmission(sql, { id, userId, submissionType, evidenceType, evidenceRef }) {
  await sql.prepare(`
    INSERT INTO submissions (id, user_id, submission_type, status, evidence_type, evidence_ref, submitted_at)
    VALUES (?, ?, ?, 'pending', ?, ?, datetime('now'))
  `).bind(id, userId, submissionType, evidenceType, evidenceRef).run();
}

// rejection_reason is deliberately NOT selected: it is a moderator's private
// note (see worker/moderation.js) and this list is returned to the ordinary
// submitting user. Moderators read it through the moderation queries, which
// select it explicitly.
async function getSubmissionsByUser(sql, userId) {
  const result = await sql.prepare(`
    SELECT id, submission_type, evidence_type, status, submitted_at, reviewed_at
    FROM submissions WHERE user_id = ? ORDER BY submitted_at DESC
  `).bind(userId).all();
  return result.results || [];
}

// Scoped to the owner — returns nothing if the submission exists but
// belongs to a different user, which is what makes this safe to use for
// evidence access without a separate authorization check.
async function getSubmissionForOwner(sql, submissionId, userId) {
  return sql.prepare(`
    SELECT id, user_id, status, evidence_ref, evidence_type FROM submissions WHERE id = ? AND user_id = ?
  `).bind(submissionId, userId).first();
}

// Used both to roll back a submission row if a step after its creation
// fails, and by the authenticated delete endpoint (which always passes
// userId too, scoping the delete to the caller's own rows).
//
// A ride that other trips were marked superseded_by (legacy duplicates of
// the same receipt) takes those duplicates with it: they are only alternate
// representations of that ride, and leaving them behind would re-activate
// them the moment their canonical ride disappeared.
async function deleteSubmission(sql, submissionId, userId) {
  const duplicateSubmissions = sql.prepare(`
    DELETE FROM submissions WHERE id IN (
      SELECT d.submission_id FROM trips d JOIN trips c ON d.superseded_by = c.id
      WHERE c.submission_id = ?1 ${userId ? 'AND c.user_id = ?2' : ''}
    )
  `).bind(...(userId ? [submissionId, userId] : [submissionId]));
  const target = userId
    ? sql.prepare(`DELETE FROM submissions WHERE id = ? AND user_id = ?`).bind(submissionId, userId)
    : sql.prepare(`DELETE FROM submissions WHERE id = ?`).bind(submissionId);
  await sql.batch([duplicateSubmissions, target]);
}

// ---- Receipt-email ingestion ----

// The rider's active receipt token, issuing one on first use. One row per
// rider (UNIQUE user_id): the insert is a no-op if a row already exists, so
// two first requests racing each other (e.g. two open tabs) both end up with
// the SAME token instead of one of them failing. Returns null when the
// rider's row exists but is revoked — a revoked address is never silently
// re-issued; that stays a deliberate, manual decision.
async function findOrCreateReceiptIngestionAddress(sql, userId) {
  const active = () => sql.prepare(
    `SELECT opaque_token FROM receipt_ingestion_addresses WHERE user_id = ? AND status = 'active'`
  ).bind(userId).first();
  const existing = await active();
  if (existing) return existing.opaque_token;

  const token = crypto.randomUUID().replace(/-/g, '');
  await sql.prepare(`
    INSERT INTO receipt_ingestion_addresses (id, user_id, opaque_token, status)
    VALUES (?, ?, ?, 'active')
    ON CONFLICT(user_id) DO NOTHING
  `).bind(newId(), userId, token).run();
  const row = await active();
  return row ? row.opaque_token : null;
}

async function getUserIdByActiveReceiptToken(sql, token) {
  const row = await sql.prepare(
    `SELECT user_id FROM receipt_ingestion_addresses WHERE opaque_token = ? AND status = 'active'`
  ).bind(token).first();
  return row ? row.user_id : null;
}

// Replaces a rider's receipt address with a fresh one, so a leaked address
// (the rider is told to treat it like a password) can be shut off. There is
// a UNIQUE index on user_id alone (one address row per rider, active or
// not — see migrations/0003_receipt_ingestion.sql), so rotation can't be
// "revoke old row, insert a new one" without a schema change; instead the
// SAME row's token is replaced in place. The old token stops resolving
// immediately (nothing in the table holds it any more) while the row's id,
// user_id and created_at — and every receipt_ingestions/trips row, which
// key off user_id, never the token — are untouched. last_received_at and
// any pending Gmail confirmation code described the OLD address, so they're
// cleared; they'll be set again once the new address actually receives mail.
async function rotateReceiptIngestionAddress(sql, userId) {
  const token = crypto.randomUUID().replace(/-/g, '');
  const result = await sql.prepare(`
    UPDATE receipt_ingestion_addresses
    SET opaque_token = ?, last_received_at = NULL, setup_completed_at = NULL, forwarding_code = NULL, forwarding_link = NULL,
        forwarding_requested_by = NULL, forwarding_code_received_at = NULL
    WHERE user_id = ? AND status = 'active'
  `).bind(token, userId).run();
  if (!result || !result.meta || !result.meta.changes) {
    // No address existed yet — rotating one that was never issued is the
    // same as issuing it for the first time.
    return findOrCreateReceiptIngestionAddress(sql, userId);
  }
  return token;
}

// Registry lookup/creation by plate. "Same plate" means the same NORMALIZED
// plate (worker/plate.js): "XJR-2195" and "xjr2195" are one plate, so the
// receipt parser, sighting submission and registry all agree on identity.
//
// Trust boundary: this is the ONLY function that creates registry rows, and
// what it creates is INTERNAL. A receipt is not authenticated (forwarded
// email is not SPF/DKIM-verified and a pasted receipt has no sender at all),
// so a new vehicle starts 'private' and only becomes publicly visible when a
// moderator sets it public (worker/moderation.js) — and even then only while
// it has a counted ride (publicVehicleEligibleSql).

// Every row for a normalized plate, in one fixed order (oldest first, id as
// the final tiebreak) so "first" is never arbitrary. A well-formed registry
// has at most one; more than one is a data problem to be resolved by a human
// (see registry-preflight.js), never guessed at here. LIMIT 2 is enough to
// tell unique from ambiguous.
async function lookupVehiclesByPlate(sql, normalizedPlate) {
  const result = await sql.prepare(`
    SELECT id FROM robotaxi_vehicles
    WHERE ${sqlNormalizedPlate('license_plate')} = ?
    ORDER BY first_seen_at ASC, created_at ASC, id ASC
    LIMIT 2
  `).bind(normalizedPlate).all();
  return (result.results || []).map(r => r.id);
}

// Read-only. { status: 'none' | 'unique' | 'ambiguous', vehicleId } —
// vehicleId is set ONLY for 'unique'. Callers that can act on ambiguity
// (sighting linking, public matching) must not attach to any vehicle when it
// is 'ambiguous'. Internal detail: never returned by a public endpoint.
async function resolveRobotaxiVehicleByPlate(sql, plate) {
  const normalized = normalizePlate(plate);
  if (!normalized) return { status: 'none', vehicleId: null };
  const ids = await lookupVehiclesByPlate(sql, normalized);
  if (ids.length === 0) return { status: 'none', vehicleId: null };
  if (ids.length > 1) return { status: 'ambiguous', vehicleId: null };
  return { status: 'unique', vehicleId: ids[0] };
}

// Read-only counterpart for worker/sightings.js. NEVER creates a row and
// NEVER advances last_seen_at — an unreviewed crowdsourced sighting must not
// create a vehicle or mutate receipt-derived vehicle state (Phase 3D trust
// boundary). Returns an id only for a UNIQUE match: no match and an
// ambiguous match both return null, so a sighting is never linked to an
// arbitrary one of several vehicles.
async function findRobotaxiVehicleByPlate(sql, plate) {
  return (await resolveRobotaxiVehicleByPlate(sql, plate)).vehicleId;
}

// Race-safe find-or-create. The row is inserted by ONE conditional
// statement (INSERT ... SELECT ... WHERE NOT EXISTS), so "no row for this
// plate yet" and "insert it" are evaluated together by the database rather
// than as a separate SELECT followed by an INSERT that another request can
// slip between. Whichever call inserts reports it via meta.changes; every
// other call falls through to the existing row, which is reused unchanged
// except for last_seen_at/updated_at — model, color, service area,
// visibility and verification_status are never overwritten.
//
// If duplicate rows for a plate already exist (legacy data), a ride still
// needs a vehicle to attach to: the oldest row wins, deterministically, and
// nothing is merged, deleted or rewritten. That choice is internal — public
// sighting matching refuses ambiguous plates entirely.
//
// Returns null for a plate with nothing left after normalization.
async function findOrCreateRobotaxiVehicleByPlate(sql, plate) {
  const found = await findOrCreateRobotaxiVehicleByPlateDetailed(sql, plate);
  return found ? found.id : null;
}

// The same find-or-create, also reporting whether THIS call inserted the row
// ({ id, created }), so a caller (the moderator receipt import) can tell a
// new private vehicle from an existing one without a second, racy lookup.
async function findOrCreateRobotaxiVehicleByPlateDetailed(sql, plate) {
  const normalized = normalizePlate(plate);
  if (!normalized) return null;

  const id = newId();
  const inserted = await sql.prepare(`
    INSERT INTO robotaxi_vehicles (id, license_plate, visibility, first_seen_at, last_seen_at)
    SELECT ?, ?, '${VEHICLE_VISIBILITY.PRIVATE}', datetime('now'), datetime('now')
    WHERE NOT EXISTS (
      SELECT 1 FROM robotaxi_vehicles WHERE ${sqlNormalizedPlate('license_plate')} = ?
    )
  `).bind(id, normalized, normalized).run();
  if (inserted && inserted.meta && inserted.meta.changes > 0) return { id, created: true };

  const [existingId] = await lookupVehiclesByPlate(sql, normalized);
  // Every new ride of an already-known plate advances last_seen_at —
  // otherwise "most recent known ride" can never be answered correctly once
  // a vehicle has more than one trip.
  await sql.prepare(
    `UPDATE robotaxi_vehicles SET last_seen_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
  ).bind(existingId).run();
  return { id: existingId, created: false };
}

// An accidental-double-submit guard only — the same rider, the same
// normalized plate, within the last couple of minutes. Not spam/anti-abuse
// protection (deferred to a later Phase 3D step); uses only data this
// endpoint already writes, no new table or index.
async function findRecentDuplicateSighting(sql, userId, normalizedPlate) {
  const row = await sql.prepare(`
    SELECT o.id AS observation_id, o.submission_id
    FROM vehicle_observations o
    WHERE o.user_id = ?
      AND UPPER(REPLACE(REPLACE(o.license_plate, '-', ''), ' ', '')) = ?
      AND o.created_at >= datetime('now', '-2 minutes')
    ORDER BY o.created_at DESC LIMIT 1
  `).bind(userId, normalizedPlate).first();
  return row || null;
}

// Records a rider's vehicle sighting: a submissions row (submission_type
// 'vehicle_sighting', status 'pending' — nothing reviews it yet) and its
// vehicle_observations row, created atomically in one batch (matching
// createRideRecords's pattern below) so the two can never go out of sync.
// robotaxiVehicleId is null when the observed plate didn't match an
// existing registry vehicle — the caller decides that with a read-only
// lookup; this function never creates or mutates a robotaxi_vehicles row.
async function createVehicleSighting(sql, { userId, robotaxiVehicleId, licensePlate, serviceArea, approxLocation, model, color, notes, observedAt, evidenceRef, cameraId , position}) {
  const submissionId = newId();
  const observationId = newId();

  // A photo sighting (worker/sightings.js apiCreatePhotoSighting) also
  // records its R2 key: evidence_type 'photo' + evidence_ref on the
  // submission (the owner can fetch it via GET /api/submissions/:id/evidence),
  // and the same key on the observation. Without a photo both stay NULL.
  const submissionStmt = sql.prepare(`
    INSERT INTO submissions (id, user_id, submission_type, status, evidence_type, evidence_ref, submitted_at)
    VALUES (?, ?, 'vehicle_sighting', 'pending', ?, ?, datetime('now'))
  `).bind(submissionId, userId, evidenceRef ? 'photo' : null, evidenceRef || null);

  // observed_at is only included when the caller supplied one — binding an
  // explicit NULL would violate the column's NOT NULL constraint instead of
  // letting its own datetime('now') default apply.
  const columns = ['id', 'robotaxi_vehicle_id', 'user_id', 'submission_id', 'service_area', 'approx_location', 'license_plate', 'model', 'color', 'verification_status', 'notes', 'evidence_ref'];
  const values = [observationId, robotaxiVehicleId || null, userId, submissionId, serviceArea || null, approxLocation || null, licensePlate || null, model || null, color || null, 'unverified', notes || null, evidenceRef || null];
  if (observedAt) { columns.push('observed_at'); values.push(observedAt); }
  // The traffic camera a photo was captured from (migrations/0020), when picked.
  if (cameraId) { columns.push('camera_id'); values.push(cameraId); }
  // The verified place, rounded (migrations/0052): only what the Following map reads.
  if (position) { columns.push('map_lat', 'map_lng'); values.push(position.lat, position.lng); }

  const observationStmt = sql.prepare(`
    INSERT INTO vehicle_observations (${columns.join(', ')})
    VALUES (${columns.map(() => '?').join(', ')})
  `).bind(...values);

  await sql.batch([submissionStmt, observationStmt]);
  return { submissionId, observationId };
}

// ---- Moderation (Phase 3D-C2) — vehicle-sighting review queue only ----
// Every function here is reached exclusively through worker/moderation.js's
// requireModerator gate; none of it is exposed to an ordinary rider or to
// any public/unauthenticated route.

// The reviewable queue: vehicle_sighting submissions still awaiting a
// decision. needs_review is included alongside pending for completeness —
// nothing currently puts a sighting there (createVehicleSighting always
// inserts 'pending'), but the column's own status model already allows it,
// and treating it as reviewable costs nothing extra here.
async function getPendingVehicleSightings(sql) {
  const result = await sql.prepare(`
    SELECT
      s.id AS submission_id, s.status, s.submitted_at, s.evidence_ref AS submission_evidence_ref,
      o.id AS observation_id, o.robotaxi_vehicle_id, o.observed_at, o.service_area, o.approx_location,
      o.license_plate, o.model, o.color, o.evidence_ref AS observation_evidence_ref, o.verification_status, o.notes, o.camera_id
    FROM submissions s
    JOIN vehicle_observations o ON o.submission_id = s.id
    WHERE s.submission_type = 'vehicle_sighting' AND s.status IN ('pending', 'needs_review')
    ORDER BY s.submitted_at ASC
  `).all();
  return result.results || [];
}

// A single submission+observation pair, for the review endpoint to check
// eligibility (type, current status) before attempting the transition —
// the UPDATE's own WHERE clause below is the real race guard; this is what
// lets the caller return an accurate 404 vs 409 rather than a generic
// failure.
async function getVehicleSightingSubmission(sql, submissionId) {
  const row = await sql.prepare(`
    SELECT s.id AS submission_id, s.submission_type, s.status, s.reviewed_at, s.reviewed_by, s.rejection_reason,
           o.id AS observation_id, o.robotaxi_vehicle_id, o.verification_status, o.license_plate, o.camera_id
    FROM submissions s
    JOIN vehicle_observations o ON o.submission_id = s.id
    WHERE s.id = ?
  `).bind(submissionId).first();
  return row || null;
}

// The most recently approved photo sightings whose photo is still stored,
// newest decision first, with whether each already has a Zones-map detection:
// its own (source_submission_id), or the marker its camera already has at
// that same moment (see camera-sightings.js placeSightingOnMap). The moderation Images tab's
// "Recently approved" list; moderators only (worker/moderation.js).
async function getRecentApprovedPhotoSightings(sql, limit) {
  const result = await sql.prepare(`
    SELECT s.id AS submission_id, s.reviewed_at, o.observed_at, o.service_area, o.approx_location, o.license_plate, o.camera_id,
           -- Its own detection, or its camera's marker at that moment: two
           -- indexed lookups (one OR'd lookup scanned every detection per row).
           (SELECT MAX(m) FROM (
              SELECT MAX(d.observed_at) AS m FROM camera_detections d WHERE d.source_submission_id = s.id
              UNION ALL
              SELECT MAX(d.observed_at) FROM camera_detections d
                     WHERE d.camera_id = o.camera_id AND d.observed_at = replace(o.observed_at, ' ', 'T') || 'Z')) AS map_observed_at
    FROM submissions s
    JOIN vehicle_observations o ON o.submission_id = s.id
    WHERE s.submission_type = 'vehicle_sighting' AND s.status = 'approved'
      AND s.evidence_type = 'photo' AND s.evidence_ref IS NOT NULL
    ORDER BY s.reviewed_at DESC, s.id DESC
    LIMIT ?
  `).bind(limit).all();
  return (result.results || []).map(r => ({ ...r, on_map: r.map_observed_at !== null }));
}

// ---- Public Cybercab Sightings gallery (worker/sightings-public.js) ----
// A photo sighting is publicly displayable ONLY while all of this holds:
// moderator-approved, a photo sighting, its photo still stored (evidence_ref
// is cleared when the photo is deleted), a public gallery id (assigned on
// approval), and submitted within the last 30 days (the photo retention
// window — so a photo stops showing at 30 days even before the scheduled
// cleanup has deleted it). Pending, rejected and expired sightings never match.
// The ONE definition used by the gallery, its Seen counter and the photo route.
const SIGHTING_PHOTO_RETENTION_DAYS = 30;
export const PUBLIC_PHOTO_SIGHTING_SQL = `
  s.submission_type = 'vehicle_sighting' AND s.status = 'approved' AND s.evidence_type = 'photo'
  AND o.evidence_ref IS NOT NULL AND o.public_id IS NOT NULL
  AND s.submitted_at > datetime('now', '-${SIGHTING_PHOTO_RETENTION_DAYS} days')`;

// City filter: the trimmed, case-insensitive service area equals the city,
// or starts with "<city>," (e.g. "Austin, TX"). No filter = every city,
// including unlisted ones and sightings with no city at all.
// "Starts with '<city>,'" is written as the range ['<city>,', '<city>-')
// (',' and '-' are adjacent characters) rather than LIKE '<city>,%': the same
// rows, but an index on lower(trim(service_area)) can serve it
// (migrations/0055), so a city's sightings are read without scanning every
// sighting (D1 rows-read budget, Nov 2026).
function publicSightingCityFilter(city) {
  return city
    ? { sql: ` AND (lower(trim(o.service_area)) = ? OR (lower(trim(o.service_area)) >= ? AND lower(trim(o.service_area)) < ?))`, binds: [city, `${city},`, `${city}-`] }
    : { sql: '', binds: [] };
}
// Public photo sightings are read starting from the observations (only the
// public ones, through the partial indexes in migrations/0055), then their
// submission by primary key. CROSS JOIN fixes that order: SQLite would
// otherwise start from every submission (the full scan behind the Nov 2026
// D1 read-limit incident). The rows and results are the same either way.
// `o.observed_at >= ''` is always true (a NOT NULL text column) but gives the
// planner a range on idx_vehicle_observations_public_time (0055: the photos
// still held, about 30 days), instead of idx_vehicle_observations_public_id
// (every approved photo ever, growing forever). Unlike INDEXED BY, it still
// works, unchanged, on a database without that index.
export const PUBLIC_SIGHTINGS_FROM = `vehicle_observations o CROSS JOIN submissions s ON s.id = o.submission_id AND o.observed_at >= ''`;

// Newest first by date spotted (observed_at, which defaults to the
// submission time), then public_id as a stable tie-break. `after` is the
// keyset cursor { observedAt, publicId } of the previous page's last item.
// Only public fields are selected — never user, submission or observation
// ids, the storage key, or any moderation data.
async function getPublicPhotoSightings(sql, { city = null, limit, after = null, order = 'desc' }) {
  const filter = publicSightingCityFilter(city);
  const asc = order === 'asc';
  const cmp = asc ? '>' : '<';
  const dir = asc ? 'ASC' : 'DESC';
  // The leading `observed_at <=/>= ?` is implied by the OR (same rows); it
  // lets the index walk start at the cursor instead of the newest sighting.
  const cursorSql = after ? ` AND o.observed_at ${cmp}= ? AND (o.observed_at ${cmp} ? OR (o.observed_at = ? AND o.public_id ${cmp} ?))` : '';
  const cursorBinds = after ? [after.observedAt, after.observedAt, after.observedAt, after.publicId] : [];
  const rows = await sql.prepare(`
    SELECT o.public_id, o.service_area, o.approx_location, o.observed_at,
           -- The plate (and Cybercab label) only from a PUBLICLY ELIGIBLE registry
           -- vehicle — never the submitter's text, never a private vehicle's plate
           -- (the same gate as the public vehicle page). A primary-key lookup per row.
           pv.license_plate AS public_plate,
           (pv.approval_basis IS NOT NULL) AS public_cybercab
    FROM ${PUBLIC_SIGHTINGS_FROM}
    LEFT JOIN robotaxi_vehicles pv ON pv.id = o.robotaxi_vehicle_id AND ${publicVehicleEligibleSql('pv')}
    WHERE ${PUBLIC_PHOTO_SIGHTING_SQL}${filter.sql}${cursorSql}
    ORDER BY o.observed_at ${dir}, o.public_id ${dir}
    LIMIT ?
  `).bind(...filter.binds, ...cursorBinds, limit).all();
  return rows.results || [];
}

// One signed-in rider's Following map (worker/sightings-public.js): the same
// public sightings as the gallery, submitted by accounts this rider follows with
// an ACCEPTED relationship, newest first. Pending requests never match, and the
// follow is read on every request, so unfollowing or removal takes effect at
// once. The plan walks this rider's follows, then each account's observations.
async function getFollowingMapSightings(sql, { followerId, city, limit, after = null }) {
  const filter = publicSightingCityFilter(city);
  const cursorSql = after ? ` AND (o.observed_at < ? OR (o.observed_at = ? AND o.public_id < ?))` : '';
  const cursorBinds = after ? [after.observedAt, after.observedAt, after.publicId] : [];
  const rows = await sql.prepare(`
    SELECT o.public_id, o.service_area, o.approx_location, o.observed_at, o.map_lat, o.map_lng,
           pv.id AS public_vehicle_id, pv.license_plate AS public_plate, (pv.approval_basis IS NOT NULL) AS public_cybercab,
           u.handle, u.display_name, u.avatar_url, x.xp
    FROM user_follows f
    JOIN vehicle_observations o ON o.user_id = f.followed_id
    JOIN submissions s ON s.id = o.submission_id AND s.user_id = f.followed_id
    JOIN users u ON u.id = f.followed_id
    LEFT JOIN user_xp x ON x.user_id = u.id
    LEFT JOIN robotaxi_vehicles pv ON pv.id = o.robotaxi_vehicle_id AND ${publicVehicleEligibleSql('pv')}
    WHERE f.follower_id = ? AND f.status = 'accepted' AND ${PUBLIC_PHOTO_SIGHTING_SQL}${filter.sql}${cursorSql}
    ORDER BY o.observed_at DESC, o.public_id DESC
    LIMIT ?
  `).bind(followerId, ...filter.binds, ...cursorBinds, limit).all();
  return rows.results || [];
}

// Sightings STATS (the Sightings page's stat cards) count exactly the
// sightings the page lists: the same PUBLIC_PHOTO_SIGHTING_SQL as the list,
// its count and the photo route, so a stat can never include a sighting the
// list doesn't show (e.g. one whose photo a moderator deleted, which stays
// approved but leaves the gallery) — it drops out of every stat at once.
//
// One grouped query: sighting counts per UTC hour of observed_at (the stored
// 'YYYY-MM-DD HH:MM:SS' UTC), plus how many in each bucket fall in the exact
// trailing 7×24 hours. The caller converts buckets to the area's local time
// (sightings-public.js buildSightingStats) — US zones are whole-hour offsets,
// so every UTC hour maps to exactly one local hour and day.
async function getApprovedPhotoSightingHourBuckets(sql, { city = null } = {}) {
  const filter = publicSightingCityFilter(city);
  const rows = await sql.prepare(`
    SELECT substr(o.observed_at, 1, 13) AS utc_hour, COUNT(*) AS n,
           SUM(o.observed_at > datetime('now', '-7 days')) AS last_7_days
    FROM ${PUBLIC_SIGHTINGS_FROM}
    WHERE ${PUBLIC_PHOTO_SIGHTING_SQL}${filter.sql}
    GROUP BY utc_hour
  `).bind(...filter.binds).all();
  return rows.results || [];
}

// The homepage's sighting numbers in ONE pass over a city's public sightings
// (they used to be five counts and the hour buckets, six passes): the same
// hour buckets as getApprovedPhotoSightingHourBuckets, plus per bucket how many
// fall in each trailing window, so the total and the 24h / 48h / 7-day /
// 14-day counts are sums over the buckets — exactly what
// countPublicPhotoSightings returns for the same windows.
async function getPublicPhotoSightingSummary(sql, { city = null } = {}) {
  const filter = publicSightingCityFilter(city);
  const rows = (await sql.prepare(`
    SELECT substr(o.observed_at, 1, 13) AS utc_hour, COUNT(*) AS n,
           SUM(o.observed_at > datetime('now', '-7 days')) AS last_7_days,
           SUM(o.observed_at > datetime('now', '-24 hours')) AS h24,
           SUM(o.observed_at > datetime('now', '-48 hours')) AS h48,
           SUM(o.observed_at > datetime('now', '-168 hours')) AS h168,
           SUM(o.observed_at > datetime('now', '-336 hours')) AS h336
    FROM ${PUBLIC_SIGHTINGS_FROM}
    WHERE ${PUBLIC_PHOTO_SIGHTING_SQL}${filter.sql}
    GROUP BY utc_hour
  `).bind(...filter.binds).all()).results || [];
  const sum = k => rows.reduce((t, r) => t + (Number(r[k]) || 0), 0);
  return {
    buckets: rows.map(r => ({ utc_hour: r.utc_hour, n: r.n, last_7_days: r.last_7_days })),
    total: sum('n'), last24: sum('h24'), last48: sum('h48'), last168: sum('h168'), last336: sum('h336')
  };
}

// `sinceHours`: only sightings spotted in that trailing window (homepage).
async function countPublicPhotoSightings(sql, { city = null, sinceHours = null } = {}) {
  const filter = publicSightingCityFilter(city);
  const since = Number.isInteger(sinceHours) && sinceHours > 0 ? ` AND o.observed_at > datetime('now', '-${sinceHours} hours')` : '';
  const row = await sql.prepare(`
    SELECT COUNT(*) AS n FROM ${PUBLIC_SIGHTINGS_FROM}
    WHERE ${PUBLIC_PHOTO_SIGHTING_SQL}${filter.sql}${since}
  `).bind(...filter.binds).first();
  return row ? row.n : 0;
}

// The most-sighted places (the stored approximate location; the caller makes
// it public with publicLocation), same public sightings as above.
async function getPublicPhotoSightingSpots(sql, { city = null, limit = 10 } = {}) {
  const filter = publicSightingCityFilter(city);
  const rows = await sql.prepare(`
    SELECT o.approx_location AS location, COUNT(*) AS n
    FROM ${PUBLIC_SIGHTINGS_FROM}
    WHERE ${PUBLIC_PHOTO_SIGHTING_SQL}${filter.sql} AND trim(COALESCE(o.approx_location, '')) <> ''
    GROUP BY o.approx_location
    ORDER BY n DESC, location
    LIMIT ?
  `).bind(...filter.binds, limit).all();
  return rows.results || [];
}

// The storage key for ONE publicly displayable photo, by its public id —
// null for anything not currently public (the photo route's only lookup).
async function getPublicSightingPhoto(sql, publicId) {
  return (await sql.prepare(`
    SELECT s.id AS submission_id, o.evidence_ref
    FROM submissions s JOIN vehicle_observations o ON o.submission_id = s.id
    WHERE o.public_id = ? AND ${PUBLIC_PHOTO_SIGHTING_SQL}
  `).bind(publicId).first()) || null;
}

// Photo sightings (any status) whose photo is past the retention window and
// still stored — the scheduled cleanup's work list, oldest first.
async function listExpiredSightingPhotos(sql, limit) {
  const rows = await sql.prepare(`
    SELECT id AS submission_id, evidence_ref FROM submissions
    WHERE submission_type = 'vehicle_sighting' AND evidence_type = 'photo' AND evidence_ref IS NOT NULL
      AND submitted_at <= datetime('now', '-${SIGHTING_PHOTO_RETENTION_DAYS} days')
    ORDER BY submitted_at ASC
    LIMIT ?
  `).bind(limit).all();
  return rows.results || [];
}

// Records that these sightings' photos are gone (deleted, or found missing):
// clears the storage key on both rows. Everything else — city, location,
// plate, dates, status, public_id — stays as history. Photo sightings only.
async function clearSightingPhotos(sql, submissionIds) {
  if (!submissionIds.length) return;
  const marks = submissionIds.map(() => '?').join(', ');
  await sql.batch([
    sql.prepare(`
      UPDATE vehicle_observations SET evidence_ref = NULL
      WHERE submission_id IN (${marks})
        AND submission_id IN (SELECT id FROM submissions WHERE submission_type = 'vehicle_sighting' AND evidence_type = 'photo')
    `).bind(...submissionIds),
    sql.prepare(`
      UPDATE submissions SET evidence_ref = NULL, updated_at = datetime('now')
      WHERE id IN (${marks}) AND submission_type = 'vehicle_sighting' AND evidence_type = 'photo'
    `).bind(...submissionIds)
  ]);
}

// Moderator "delete photo": the photo is already gone from R2; record it.
// Clears the storage key on both rows, and a still-pending sighting is
// closed as rejected (it has nothing left to review), with the moderator
// and reason recorded. An approved sighting stays approved — it simply has
// no photo any more, so it leaves the public gallery. Everything else is
// kept as history. Returns whether anything changed.
async function deleteSightingPhotoRecord(sql, { submissionId, moderatorId }) {
  const pending = `EXISTS (SELECT 1 FROM submissions WHERE id = ? AND status IN ('pending', 'needs_review'))`;
  const [, submissionResult] = await sql.batch([
    sql.prepare(`
      UPDATE vehicle_observations
      SET evidence_ref = NULL,
          verification_status = CASE WHEN ${pending} THEN 'rejected' ELSE verification_status END
      WHERE submission_id = ?
    `).bind(submissionId, submissionId),
    sql.prepare(`
      UPDATE submissions SET
        evidence_ref = NULL,
        reviewed_at = CASE WHEN status IN ('pending', 'needs_review') THEN datetime('now') ELSE reviewed_at END,
        reviewed_by = CASE WHEN status IN ('pending', 'needs_review') THEN ? ELSE reviewed_by END,
        rejection_reason = CASE WHEN status IN ('pending', 'needs_review') THEN 'Photo deleted by a moderator' ELSE rejection_reason END,
        status = CASE WHEN status IN ('pending', 'needs_review') THEN 'rejected' ELSE status END,
        updated_at = datetime('now')
      WHERE id = ? AND submission_type = 'vehicle_sighting' AND evidence_type = 'photo'
    `).bind(moderatorId, submissionId)
  ]);
  return !!(submissionResult && submissionResult.meta && submissionResult.meta.changes);
}

// The submission behind a public gallery id (any status/age) — for the
// moderator delete control on the Sightings page.
async function getSubmissionIdByPublicId(sql, publicId) {
  const row = await sql.prepare(`SELECT submission_id FROM vehicle_observations WHERE public_id = ?`).bind(publicId).first();
  return row ? row.submission_id : null;
}

// A sighting's photo key for the moderation queue (any status).
async function getSightingPhotoRef(sql, submissionId) {
  const row = await sql.prepare(`
    SELECT evidence_ref FROM submissions
    WHERE id = ? AND submission_type = 'vehicle_sighting' AND evidence_type = 'photo'
  `).bind(submissionId).first();
  return row && row.evidence_ref ? row.evidence_ref : null;
}

// A fresh public gallery id for an approved photo sighting: 32 random hex
// characters (128 bits), unrelated to any internal id or storage key.
const NEW_PUBLIC_ID_SQL = 'lower(hex(randomblob(16)))';

// Approves or rejects a pending/needs_review vehicle-sighting submission.
// Atomic and race-safe: every statement runs in ONE batch (one transaction),
// and each is independently gated by the submission's status at the START
// of the transaction (the observation update's subquery reads
// submissions.status before the submission update — which comes second —
// has touched it, so a concurrent second reviewer's batch, whichever one
// the database serializes second, sees the ALREADY-transitioned status and
// updates zero rows in every statement). The caller checks
// submissionResult.meta.changes to know whether this call actually won the
// transition; 0 means someone else already reviewed it — a 409, never a
// silently overwritten decision.
//
// This still never CREATES a robotaxi_vehicles row (a new plate is never
// registered from a sighting) and never changes visibility/eligibility —
// that trust boundary is unchanged. Candidate A (Phase 3D-D-lite) adds one
// narrow exception: an APPROVED sighting whose observation is linked to an
// EXISTING registry vehicle (o.robotaxi_vehicle_id already set — see
// worker/sightings.js's read-only plate match) may fill that vehicle's
// currently-blank model/color/service_area. COALESCE keeps whichever value
// is non-null: an existing value always wins, so this can only fill a gap,
// never overwrite or blank out a value the vehicle already has. Gated on
// THIS transaction having actually verified the observation, so the losing
// side of a review race (or a reject, or an unmatched sighting) writes
// nothing to robotaxi_vehicles. last_seen_at, ride/trip data, and every
// other column are untouched.
async function reviewVehicleSighting(sql, { submissionId, decision, reviewerId, rejectionReason }) {
  const observationStatus = decision === 'approved' ? 'verified' : 'rejected';

  // An approved PHOTO sighting also gets its public gallery id (see
  // migrations/0017 and worker/sightings-public.js); nothing else does.
  const observationStmt = sql.prepare(`
    UPDATE vehicle_observations
    SET verification_status = ?,
        public_id = CASE WHEN ? = 'verified' AND evidence_ref IS NOT NULL
                         THEN COALESCE(public_id, ${NEW_PUBLIC_ID_SQL}) ELSE public_id END
    WHERE submission_id = ?
      AND EXISTS (
        SELECT 1 FROM submissions
        WHERE id = ? AND submission_type = 'vehicle_sighting' AND status IN ('pending', 'needs_review')
      )
  `).bind(observationStatus, observationStatus, submissionId, submissionId);

  const submissionStmt = sql.prepare(`
    UPDATE submissions
    SET status = ?, reviewed_at = datetime('now'), reviewed_by = ?, rejection_reason = ?
    WHERE id = ? AND submission_type = 'vehicle_sighting' AND status IN ('pending', 'needs_review')
  `).bind(decision, reviewerId, rejectionReason || null, submissionId);

  const statements = [observationStmt, submissionStmt];

  if (decision === 'approved') {
    statements.push(sql.prepare(`
      UPDATE robotaxi_vehicles
      SET model = COALESCE(model, (
            SELECT o.model FROM vehicle_observations o
            WHERE o.submission_id = ? AND o.model IS NOT NULL AND o.model <> ''
          )),
          color = COALESCE(color, (
            SELECT o.color FROM vehicle_observations o
            WHERE o.submission_id = ? AND o.color IS NOT NULL AND o.color <> ''
          )),
          service_area = COALESCE(service_area, (
            SELECT o.service_area FROM vehicle_observations o
            WHERE o.submission_id = ? AND o.service_area IS NOT NULL AND o.service_area <> ''
          ))
      WHERE id = (
        SELECT o.robotaxi_vehicle_id FROM vehicle_observations o
        WHERE o.submission_id = ? AND o.verification_status = 'verified' AND o.robotaxi_vehicle_id IS NOT NULL
      )
    `).bind(submissionId, submissionId, submissionId, submissionId));
  }

  const [, submissionResult] = await sql.batch(statements);
  return { applied: !!(submissionResult && submissionResult.meta && submissionResult.meta.changes) };
}

// Moderator action: turn ONE pending community sighting into a private
// registry vehicle. Sightings otherwise never create registry rows (see
// worker/sightings.js), so this is the only path, and it is deliberately the
// moderator's explicit act. One atomic batch:
//   1. insert the vehicle (private, origin 'sighting') from the observation's
//      plate/model/color/service area — conditional on the sighting still
//      being pending, having a usable plate, and NO registry row already
//      holding that normalized plate (evaluated together with the insert, so
//      two moderators or a racing receipt cannot create a duplicate);
//   2. link the observation to it and mark the observation verified;
//   3. approve the sighting (reviewed_at/by), only if step 1 inserted.
// No ride is created: the vehicle's evidence is the VIN a moderator enters
// later (registryEvidenceSql). Returns { applied, vehicleId }.
//
// auto: true is the Muse connector registering its OWN submission the moment
// it arrives (worker/connector.js), with no moderator involved. The vehicle is
// created identically (private, origin 'sighting'), but no human has looked at
// the sighting, so the observation is left 'unverified' (never asserted
// verified) and the submission is closed with no reviewer (reviewed_by NULL —
// the audit trail shows it was not a moderator's decision).
async function promoteSightingToRegistryVehicle(sql, { submissionId, reviewerId = null, auto = false, keepPending = false }) {
  const vehicleId = newId();
  const plateOfObservation = sqlNormalizedPlate('o.license_plate');
  const pending = `EXISTS (SELECT 1 FROM submissions WHERE id = ? AND submission_type = 'vehicle_sighting' AND status IN ('pending', 'needs_review'))`;

  const insertStmt = sql.prepare(`
    INSERT INTO robotaxi_vehicles
      (id, license_plate, model, color, service_area, visibility, origin, first_seen_at, last_seen_at)
    SELECT ?, ${plateOfObservation}, o.model, o.color, o.service_area, '${VEHICLE_VISIBILITY.PRIVATE}', 'sighting',
           o.observed_at, o.observed_at
    FROM vehicle_observations o
    WHERE o.submission_id = ?
      AND ${plateOfObservation} <> ''
      AND ${pending}
      AND NOT EXISTS (
        SELECT 1 FROM robotaxi_vehicles v2 WHERE ${sqlNormalizedPlate('v2.license_plate')} = ${plateOfObservation}
      )
  `).bind(vehicleId, submissionId, submissionId);

  const linkStmt = sql.prepare(`
    UPDATE vehicle_observations
    SET robotaxi_vehicle_id = ?, verification_status = ${auto ? 'verification_status' : "'verified'"}${auto ? '' : `,
        public_id = CASE WHEN evidence_ref IS NOT NULL THEN COALESCE(public_id, ${NEW_PUBLIC_ID_SQL}) ELSE public_id END`}
    WHERE submission_id = ? AND ${pending}
      AND EXISTS (SELECT 1 FROM robotaxi_vehicles WHERE id = ? AND origin = 'sighting')
  `).bind(vehicleId, submissionId, submissionId, vehicleId);

  const approveStmt = sql.prepare(`
    UPDATE submissions
    SET status = 'approved', reviewed_at = datetime('now'), reviewed_by = ?, rejection_reason = NULL
    WHERE id = ? AND submission_type = 'vehicle_sighting' AND status IN ('pending', 'needs_review')
      AND EXISTS (SELECT 1 FROM robotaxi_vehicles WHERE id = ? AND origin = 'sighting')
  `).bind(reviewerId, submissionId, vehicleId);

  // keepPending (a photo sighting with a new plate, worker/sightings.js): the
  // private vehicle is created and linked, but the sighting itself stays
  // pending for a moderator to review its photo.
  const [inserted] = await sql.batch(keepPending ? [insertStmt, linkStmt] : [insertStmt, linkStmt, approveStmt]);
  const applied = !!(inserted && inserted.meta && inserted.meta.changes > 0);
  return { applied, vehicleId: applied ? vehicleId : null };
}

// Moderator action: record ONE structured ride against an existing registry
// vehicle — a normal approved submission + counted trip, so every existing
// aggregate (Cars list, vehicle page, homepage) picks it up with no new
// counters. Nothing about the vehicle changes except last_seen_at/updated_at
// (the same "receipt activity" touch findOrCreateRobotaxiVehicleByPlate makes);
// visibility, approval, VIN, model, color and service area are never written.
//
// Ownership vs provenance. A moderator logging a ride is recording a registry
// observation, not claiming the ride as their own, so submissions.user_id and
// trips.user_id are the dedicated SYSTEM owner (`ownerUserId` — the same
// non-login user, configured as MUSE_CONNECTOR_USER_ID, that already owns the
// Muse connector's registry-level records). Every rider-level path (Rider
// Data, "delete my rides", account deletion) is scoped to the caller's own
// user_id, so none of them can touch or remove it. The actual moderator is
// recorded in reviewed_by (+ reviewed_at). evidence_type and trips.source are
// 'manual_entry'.
// ride_key stays NULL — this adds no new identity scheme, and a trip with no
// ride_key counts on its own in the physical-ride aggregation.
//
// UNITS: every aggregate sums trips.distance as MILES (distance_unit is
// informational only), so a kilometre value is converted to miles here and the
// row is stored as 'mi' — storing raw kilometres would silently corrupt the
// public "Recorded Distance". Rounded to 3 decimals.
//
// Duplicate guard (no new identity): refuse when a counted, non-superseded ride
// (RIDES_FROM + COUNTED_RIDES_WHERE) already exists for the same vehicle, same
// ride_date and same distance (NULL matches NULL, via IS). The guard is part of
// the writes themselves, and each later statement only runs if the earlier one
// did, so the batch (one D1 transaction) writes the submission, the trip and
// the vehicle touch together or not at all.
//
// ONE write path for every manual ride. logManualRide takes the provenance as
// arguments: `reviewedBy` (the human who reviewed it, or null when nobody did)
// and `source` (written to BOTH submissions.evidence_type and trips.source).
// logModeratorRide below is the moderator's thin wrapper. The Muse machine
// endpoint passes reviewedBy null and source 'muse_api'; callers of HTTP
// endpoints never choose either value.
// `requirePublicEligible` (machine caller) makes the write refuse — atomically,
// inside the same statements — unless the vehicle passes publicVehicleEligibleSql
// right now, so it can never revive a vehicle the public registry would hide.
// Returns { status: 'created', tripId, submissionId, distance } | { status: 'not_found' } | { status: 'owner_missing' } | { status: 'duplicate' }.
// The moderator's Log ride: the human moderator is the reviewer, the label is 'manual_entry'.
async function logModeratorRide(sql, { moderatorId, ...ride }) {
  return logManualRide(sql, { ...ride, reviewedBy: moderatorId, source: 'manual_entry' });
}

const KM_TO_MILES = 0.621371;
async function logManualRide(sql, { vehicleId, reviewedBy = null, ownerUserId, source = 'manual_entry', requirePublicEligible = false, rideDate, distance = null, distanceUnit = 'mi', serviceArea = null }) {
  // A vehicle that fails the eligibility requirement is reported exactly like a missing one.
  const vehicleOk = `EXISTS (SELECT 1 FROM robotaxi_vehicles v WHERE v.id = ?${requirePublicEligible ? ` AND ${publicVehicleEligibleSql('v')}` : ''})`;
  const vehicle = await sql.prepare(`SELECT 1 AS ok WHERE ${vehicleOk}`).bind(vehicleId).first();
  if (!vehicle) return { status: 'not_found' };
  // Never fall back to the moderator: with no usable system owner nothing is written.
  const owner = ownerUserId ? await sql.prepare('SELECT id FROM users WHERE id = ?').bind(ownerUserId).first() : null;
  if (!owner) return { status: 'owner_missing' };

  const miles = distance === null || distance === undefined
    ? null
    : (distanceUnit === 'km' ? Math.round(distance * KM_TO_MILES * 1000) / 1000 : distance);
  const submissionId = newId();
  const tripId = newId();
  const duplicate = `EXISTS (
    SELECT 1 FROM ${RIDES_FROM}
    WHERE t.robotaxi_vehicle_id = ? AND ${COUNTED_RIDES_WHERE} AND t.ride_date = ? AND t.distance IS ?)`;

  const submissionStmt = sql.prepare(`
    INSERT INTO submissions (id, user_id, submission_type, status, evidence_type, submitted_at, reviewed_at, reviewed_by)
    SELECT ?, ?, 'ride_receipt', 'approved', ?, datetime('now'), datetime('now'), ?
    WHERE ${vehicleOk} AND NOT ${duplicate}
  `).bind(submissionId, ownerUserId, source, reviewedBy, vehicleId, vehicleId, rideDate, miles);

  const tripStmt = sql.prepare(`
    INSERT INTO trips (id, submission_id, user_id, service_area, ride_date, distance, distance_unit,
                       currency, currency_source, robotaxi_vehicle_id, source)
    SELECT ?, ?, ?, ?, ?, ?, 'mi', NULL, NULL, ?, ?
    WHERE EXISTS (SELECT 1 FROM submissions WHERE id = ? AND evidence_type = ?)
  `).bind(tripId, submissionId, ownerUserId, serviceArea, rideDate, miles, vehicleId, source, submissionId, source);

  const touchStmt = sql.prepare(`
    UPDATE robotaxi_vehicles SET last_seen_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ? AND EXISTS (SELECT 1 FROM trips WHERE id = ?)
  `).bind(vehicleId, tripId);

  const results = await sql.batch([submissionStmt, tripStmt, touchStmt]);
  const created = !!(results[1] && results[1].meta && results[1].meta.changes > 0);
  if (created) return { status: 'created', tripId, submissionId, distance: miles };

  // Nothing was written: the vehicle vanished, or an identical ride landed first.
  const stillThere = await sql.prepare(`SELECT 1 AS ok WHERE ${vehicleOk}`).bind(vehicleId).first();
  return { status: stillThere ? 'duplicate' : 'not_found' };
}

// Public registry AGGREGATES for the homepage: how many vehicles are publicly
// eligible, and how many counted rides belong to exactly those vehicles. Both
// come from the SAME gate the registry list and the vehicle page use
// (publicVehicleEligibleSql — public AND at least one counted ride) and the
// same counted-ride rule (COUNTED_RIDES_WHERE), so the totals always equal the
// sum of what the public list shows. Only two numbers leave this function: no
// ids, no per-vehicle, per-user, per-submission or moderation data. Sightings
// are deliberately NOT counted here: the public sighting list de-duplicates by
// day and area and caps each vehicle's list, so a raw total would not match
// anything a visitor can verify.
// The moderator receipt import's read-back of ONE ride it just ingested, for
// the import page's result card. Scoped to the importing user's own trip
// (the same ownership every ride read uses), and reports the linked
// vehicle's CURRENT registry state — visibility, whether a VIN is on file,
// and public eligibility by the one shared rule (publicVehicleEligibleSql).
// Returns null if the trip is gone (e.g. a duplicate of a since-deleted ride).
async function getImportedRideSummary(sql, userId, tripId) {
  const row = await sql.prepare(`
    SELECT t.id AS trip_id, t.ride_date, t.pickup_time, t.distance, t.distance_unit,
           t.fare_amount_cents, t.currency, t.service_area, t.source, s.status AS submission_status,
           v.id AS vehicle_id, v.license_plate AS vehicle_plate, v.visibility AS vehicle_visibility,
           (v.vin IS NOT NULL AND v.vin <> '') AS vehicle_has_vin,
           CASE WHEN v.id IS NULL THEN 0 WHEN ${publicVehicleEligibleSql('v')} THEN 1 ELSE 0 END AS vehicle_public_eligible
    FROM ${RIDES_FROM}
    LEFT JOIN robotaxi_vehicles v ON v.id = t.robotaxi_vehicle_id
    WHERE t.id = ? AND t.user_id = ?
  `).bind(tripId, userId).first();
  return row || null;
}

async function getPublicRegistryStats(sql) {
  const counters = await getSiteStatCounters(sql);
  return { public_vehicles: counters.cybercabs_spotted, recorded_rides: counters.rides_total };
}

// The public registry LIST: exactly the vehicles getPublicRobotaxiVehicle would
// return (same gate, publicVehicleEligibleSql — public AND at least one
// counted ride), with the same public fields plus a small ride summary taken
// from the same counted-ride rule the detail page uses. Nothing private is
// selected: no user/ride/submission ids, no fares, no addresses. Most recently
// seen first, then plate, then id, so the order is stable between pages.
//
// `q` (optional) narrows the list to vehicles matching free text: the plate
// and VIN compared with punctuation/spaces ignored (so "abc-123" finds
// ABC123), and the model, color, service area and counted-ride cities as a
// case-insensitive substring. It is always a bound parameter, and LIKE's own
// wildcards in it are escaped so "%" or "_" match literally.
// Registry list orders (the Cars page's sort menu). "Recently used" is the
// latest ride date; on the same day, whichever vehicle's receipt data
// arrived most recently (a new ride or new data moves a car to the top).
// Vehicles with no counted ride yet always sit at the end.
const RECENT_FIRST = `(last_ride_date IS NULL), last_ride_date DESC, last_data_at DESC`;
export const REGISTRY_SORTS = {
  recent: RECENT_FIRST,
  least_recent: `(last_ride_date IS NULL), last_ride_date ASC, last_data_at ASC`,
  most_miles: `(total_distance IS NULL), total_distance DESC, ${RECENT_FIRST}`,
  most_rides: `trip_count DESC, ${RECENT_FIRST}`
};

// THE registry city rule (the Cars page, the homepage rows, the city stats):
// ' AND …' for the robotaxi_vehicles alias. A vehicle's city is, in order:
//   1. its own service_area, when recorded;
//   2. else the city of its counted rides (a non-default city wins, as on main:
//      a car first ridden in Dallas is a Dallas car);
//   3. else the default city (Austin).
// Receipt-created vehicles and sightings sent without a city have no
// service_area of their own, so rules 2 and 3 keep them in a city view
// instead of only under "All cities". Stored values are city names
// ("Austin"); both the key and the name match, case- and space-insensitively.
export function registryCitySql(alias, city) {
  const area = serviceAreaFor(city);
  const match = a => [a.key, a.name.toLowerCase()];
  const target = area ? match(area) : [String(city).trim().toLowerCase()];
  const own = `lower(trim(COALESCE(${alias}.service_area, '')))`;
  const ridIn = n => `EXISTS (SELECT 1 FROM ${RIDES_FROM} WHERE t.robotaxi_vehicle_id = ${alias}.id AND ${COUNTED_RIDES_WHERE} AND lower(trim(t.service_area)) IN (${Array(n).fill('?').join(', ')}))`;
  if (area && area.key === DEFAULT_CITY) {
    const others = SERVICE_AREAS.filter(a => a.key !== DEFAULT_CITY).flatMap(match);
    const noOtherRide = others.length ? ` AND NOT ${ridIn(others.length)}` : '';
    return { sql: ` AND (${own} IN (?, ?) OR (${own} = ''${noOtherRide}))`, binds: [...target, ...others] };
  }
  return { sql: ` AND (${own} IN (${target.map(() => '?').join(', ')}) OR (${own} = '' AND ${ridIn(target.length)}))`, binds: [...target, ...target] };
}

async function getPublicRobotaxiVehicles(sql, { limit = 50, offset = 0, q = '', sort = 'recent', city = null } = {}) {
  const order = REGISTRY_SORTS[sort] || REGISTRY_SORTS.recent;
  const counted = extra => `FROM ${RIDES_FROM} WHERE t.robotaxi_vehicle_id = v.id AND ${COUNTED_RIDES_WHERE}${extra || ''}`;
  const text = String(q || '').trim();
  const compact = normalizePlate(text);
  let search = '';
  const searchBinds = [];
  if (text) {
    const like = s => '%' + s + '%';
    if (compact) {
      search = ` AND (${sqlNormalizedPlate('v.license_plate')} LIKE ? OR UPPER(v.vin) LIKE ?)`;
      searchBinds.push(like(compact), like(compact));   // already A-Z0-9 only: nothing to escape
    } else {
      search = ' AND 0';   // no letters or digits: nothing can match a plate or a VIN
    }
  }
  if (city) {
    const rule = registryCitySql('v', city);
    search += rule.sql;
    searchBinds.push(...rule.binds);
  }
  // last_data_at (when this vehicle's newest counted receipt data arrived) is
  // used only for ordering; the API does not return it.
  // Recorded ride totals of vehicles whose rides were lost in the Dec 2026
  // database loss (vehicle_ride_baselines, migrations/0064) plus live rides.
  const rows = await sql.prepare(`
    SELECT * FROM (SELECT x.*,
      live_trip_count + COALESCE(base_trip_count, 0) AS trip_count,
      CASE WHEN base_first_ride_date IS NULL THEN live_first_ride_date WHEN live_first_ride_date IS NULL THEN base_first_ride_date
           ELSE MIN(live_first_ride_date, base_first_ride_date) END AS first_ride_date,
      CASE WHEN base_last_ride_date IS NULL THEN live_last_ride_date WHEN live_last_ride_date IS NULL THEN base_last_ride_date
           ELSE MAX(live_last_ride_date, base_last_ride_date) END AS last_ride_date,
      CASE WHEN live_total_distance IS NULL AND base_total_distance IS NULL THEN NULL
           ELSE ROUND(COALESCE(live_total_distance, 0) + COALESCE(base_total_distance, 0), 1) END AS total_distance,
      CASE WHEN base_service_areas IS NULL THEN live_service_areas WHEN live_service_areas IS NULL THEN base_service_areas
           WHEN instr(',' || live_service_areas || ',', ',' || base_service_areas || ',') > 0 THEN live_service_areas
           ELSE live_service_areas || ',' || base_service_areas END AS service_areas
    FROM (
      SELECT v.id, v.provider, v.license_plate, v.model, v.color, v.service_area,
             v.first_seen_at, v.last_seen_at, v.verification_status, v.vin, v.approval_basis,
             (SELECT COUNT(*) FROM ${physicalRidesFrom('v.id')}) AS live_trip_count,
             (SELECT MIN(ride_date) FROM ${physicalRidesFrom('v.id')}) AS live_first_ride_date,
             (SELECT MAX(ride_date) FROM ${physicalRidesFrom('v.id')}) AS live_last_ride_date,
             (SELECT SUM(distance) FROM ${physicalRidesFrom('v.id')}) AS live_total_distance,
             (SELECT GROUP_CONCAT(DISTINCT t.service_area) ${counted()}) AS live_service_areas,
             (SELECT MAX(MAX(t.created_at, t.updated_at)) ${counted()}) AS last_data_at,
             b.trip_count AS base_trip_count, b.first_ride_date AS base_first_ride_date, b.last_ride_date AS base_last_ride_date,
             b.total_distance AS base_total_distance, b.service_areas AS base_service_areas
      FROM robotaxi_vehicles v
      LEFT JOIN vehicle_ride_baselines b ON b.vehicle_id = v.id
      WHERE ${publicVehicleEligibleSql('v')}${search}
    ) x)
    ORDER BY ${order}, license_plate ASC, id ASC
    LIMIT ? OFFSET ?
  `).bind(...searchBinds, limit, offset).all();
  const total = await sql.prepare(`
    SELECT COUNT(*) AS n FROM robotaxi_vehicles v WHERE ${publicVehicleEligibleSql('v')}${search}
  `).bind(...searchBinds).first();
  return { vehicles: rows.results || [], total: total ? total.n : 0 };
}

// The public-facing view of a single registry row, for worker/vehicles.js.
// Selects only vehicle-descriptive columns — never `visibility` itself,
// which is part of the gate this query enforces rather than a fact about the
// car. The gate is publicVehicleEligibleSql: visibility 'public' AND at least
// one counted, non-superseded ride. A vehicle that fails either half comes
// back exactly like a nonexistent one; the caller can't tell the difference,
// which is the point of the column existing. license_plate/model/color/service_area are frequently
// NULL today (receipts only ever fill in the plate — see
// findOrCreateRobotaxiVehicleByPlate above), returned honestly as null
// rather than defaulted to something invented.
async function getPublicRobotaxiVehicle(sql, vehicleId) {
  const row = await sql.prepare(`
    SELECT v.id, v.provider, v.license_plate, v.model, v.color, v.service_area,
           v.first_seen_at, v.last_seen_at, v.verification_status, v.vin, v.approval_basis
    FROM robotaxi_vehicles v
    WHERE v.id = ? AND ${publicVehicleEligibleSql('v')}
  `).bind(vehicleId).first();
  return row || null;
}

// Public, read-only: approved community sightings for ONE vehicle that the
// caller has already established is a public registry vehicle (the route
// gates on getPublicRobotaxiVehicle first; the query below re-asserts the
// same eligibility so this function is safe on its own).
//
// An observation counts for the vehicle when EITHER its frozen
// robotaxi_vehicle_id points at it, OR that FK is still NULL and the
// observation's normalized plate equals the vehicle's normalized plate AND
// that plate belongs to exactly ONE registry vehicle (of any visibility).
// If two or more registry rows share the plate the match is ambiguous and
// the sighting stays private — it is never shown on several vehicles and
// never assigned to an arbitrary one. The second branch is a read-time match
// only: nothing is ever written back (no relink, no backfill), so an
// unmatched sighting stays private until a receipt independently creates the
// registry vehicle AND a moderator makes it public.
//
// Only trusted server-side data leaves this query: the date is the
// submissions.submitted_at DAY (server-set; the client-controlled
// observed_at is never selected) and the raw service_area, which the caller
// normalizes before publishing. Returned rows are pre-grouped by
// (date, lower/trimmed area) purely to bound the row count; the JS below
// then normalizes the area and re-aggregates, so every published entry is
// one per vehicle + date + normalized area, with no submitter counts.
const PUBLIC_SIGHTING_AREAS = { austin: 'Austin', dallas: 'Dallas', houston: 'Houston', 'san antonio': 'San Antonio' };
const AREA_NOT_SPECIFIED = 'Area not specified';

// Case-insensitive, whitespace-tolerant match against the known launch
// cities; anything else (free text a submitter typed) is never published.
function normalizePublicServiceArea(raw) {
  const key = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ').toLowerCase();
  return PUBLIC_SIGHTING_AREAS[key] || AREA_NOT_SPECIFIED;
}

async function getPublicVehicleSightings(sql, vehicleId, limit = 10) {
  const plateOfObservation = sqlNormalizedPlate('o.license_plate');
  const plateOfVehicle = sqlNormalizedPlate('v.license_plate');
  const plateOfAnyVehicle = sqlNormalizedPlate('v2.license_plate');
  const result = await sql.prepare(`
    SELECT substr(s.submitted_at, 1, 10) AS date,
           LOWER(TRIM(o.service_area)) AS area_key,
           MIN(o.service_area) AS raw_service_area
    FROM robotaxi_vehicles v
    JOIN vehicle_observations o
      ON o.robotaxi_vehicle_id = v.id
      OR (o.robotaxi_vehicle_id IS NULL
          AND ${plateOfObservation} <> ''
          AND ${plateOfObservation} = ${plateOfVehicle}
          AND (SELECT COUNT(*) FROM robotaxi_vehicles v2
               WHERE ${plateOfAnyVehicle} = ${plateOfVehicle}) = 1)
    JOIN submissions s ON s.id = o.submission_id
    WHERE v.id = ? AND ${publicVehicleEligibleSql('v')}
      AND s.status = 'approved'
      AND s.submission_type = 'vehicle_sighting'
      AND o.verification_status = 'verified'
    GROUP BY date, area_key
    ORDER BY date DESC
  `).bind(vehicleId).all();

  const seen = new Set();
  const out = [];
  for (const row of result.results || []) {
    const service_area = normalizePublicServiceArea(row.raw_service_area);
    const key = `${row.date}|${service_area}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ date: row.date, service_area });
  }
  return out.slice(0, limit);
}

// ---- Registry vehicle visibility (Phase 3E) — moderator-only, reached only
// through worker/moderation.js's requireModerator gate. These expose
// registry facts and counts ONLY: never a rider id, receipt content, an
// address, or evidence. ----

// One moderator-facing row per registry vehicle: identity, current
// visibility, how many counted rides back it, how those rides ENTERED the
// system, and whether the plate is shared with another registry row (a
// duplicate a human must resolve).
//
// Provenance is descriptive only. counted_rides_by_source groups the SAME
// counted rides (RIDES_FROM + COUNTED_RIDES_WHERE — there is no second
// definition of "counted") by trips.source, the path the receipt took in:
//   receipt_email  — arrived at the rider's forwarding address
//   receipt_import — pasted text or an uploaded .eml. The stored data does
//                    not distinguish those two, so neither does this.
//   other          — any other value (e.g. the legacy 'manual' default)
// It says how data entered Cybercab Hunter. It does NOT show that a receipt
// was really issued by Tesla, and nothing here scores or ranks it. No rider
// identity, address, or receipt content is selected.
const COUNTED_BY = extra => `(SELECT COUNT(*) FROM ${RIDES_FROM}
           WHERE t.robotaxi_vehicle_id = v.id AND ${COUNTED_RIDES_WHERE}${extra})`;
// Live rides (not superseded) in a given NON-counted submission status. Facts
// about what is attached to the vehicle, so a moderator can see whether a
// vehicle has review/rejected history, not a judgment about it.
const LIVE_STATUS_COUNT = status => `(SELECT COUNT(*) FROM ${RIDES_FROM}
           WHERE t.robotaxi_vehicle_id = v.id AND t.superseded_by IS NULL AND s.status = '${status}')`;
// The most recent review of this vehicle (append-only history, Phase 3H).
const LAST_REVIEW = col => `(SELECT r.${col} FROM robotaxi_vehicle_reviews r
           WHERE r.robotaxi_vehicle_id = v.id ORDER BY r.created_at DESC, r.rowid DESC LIMIT 1)`;
const REGISTRY_VEHICLE_MOD_SELECT = `
  SELECT v.id, v.license_plate, v.visibility, v.verification_status, v.origin,
         v.recovery_source, v.origin_unknown,
         v.first_seen_at, v.last_seen_at, v.created_at,
         v.vin, v.vin_set_by_user_id, v.vin_set_at,
         v.approval_basis, v.approval_basis_set_at,
         ${COUNTED_BY('')} AS counted_ride_count,
         ${COUNTED_BY(` AND t.source = 'receipt_email'`)} AS counted_email,
         ${COUNTED_BY(` AND t.source = 'receipt_import'`)} AS counted_import,
         ${LIVE_STATUS_COUNT('needs_review')} AS needs_review_ride_count,
         ${LIVE_STATUS_COUNT('rejected')} AS rejected_ride_count,
         (SELECT COUNT(*) FROM trips t WHERE t.robotaxi_vehicle_id = v.id) AS total_trip_count,
         (SELECT MIN(t.ride_date) FROM ${RIDES_FROM}
           WHERE t.robotaxi_vehicle_id = v.id AND ${COUNTED_RIDES_WHERE}) AS first_counted_ride_date,
         (SELECT MAX(t.ride_date) FROM ${RIDES_FROM}
           WHERE t.robotaxi_vehicle_id = v.id AND ${COUNTED_RIDES_WHERE}) AS last_counted_ride_date,
         (SELECT COUNT(*) FROM robotaxi_vehicles v2
           WHERE v.license_plate IS NOT NULL
             AND ${sqlNormalizedPlate('v2.license_plate')} = ${sqlNormalizedPlate('v.license_plate')}) AS plate_vehicle_count,
         ${LAST_REVIEW('action')} AS last_review_action,
         ${LAST_REVIEW('created_at')} AS last_review_at,
         ${LAST_REVIEW('moderator_user_id')} AS last_review_moderator_id,
         (SELECT u.display_name FROM users u WHERE u.id = ${LAST_REVIEW('moderator_user_id')}) AS last_review_moderator_name
  FROM robotaxi_vehicles v
`;

// Factual approval readiness, computed once on the server so the UI never
// re-derives rules. NOT a score: every entry is a plain fact from the
// database.
//   blocking_reasons  — why a moderator cannot approve it right now
//   notes             — other facts worth seeing (never blocking on their own)
// state: 'public'                 visible on the public site
//        'eligible_for_approval'  private, and approval would be accepted
//        'not_eligible'           private (or public-but-hidden) and NOT
//                                 publicly eligible / approvable, with reasons
function evaluateVehicleApproval(row) {
  const counted = row.counted_ride_count;
  const fromSighting = row.origin === 'sighting';
  const blocking = [];
  const notes = [];

  if (!normalizePlate(row.license_plate)) blocking.push('no_plate');
  // A sighting-origin vehicle has no ride by construction; a moderator's
  // approval stands in for it. A VIN is never required to approve (only the
  // VIN-gated approve_cybercab action adds 'no_vin', at the response level).
  const restoredUnknown = recoveredOriginUnknown(row);
  if (counted === 0 && !fromSighting && !restoredUnknown) blocking.push('no_counted_rides');
  if (row.plate_vehicle_count > 1) blocking.push('duplicate_plate');

  if (counted > 0) notes.push('eligible_counted_ride_present');
  if (fromSighting) notes.push('added_from_sighting');
  if (row.needs_review_ride_count > 0) notes.push('needs_review_ride_present');
  if (counted === 0 && row.needs_review_ride_count === 0 && row.rejected_ride_count > 0) notes.push('rejected_only_history');
  if (row.total_trip_count === 0 && !fromSighting && !restoredUnknown) notes.push('no_rides_on_record');

  const isPublic = row.visibility === VEHICLE_VISIBILITY.PUBLIC;
  if (row.origin_unknown === 1) notes.push('restored_origin_unknown');
  const publiclyEligible = isPublic && (counted > 0 || (fromSighting && (!!row.vin || !!row.approval_basis))
    || recoveredOriginUnknownBacked(row));
  let state;
  if (isPublic) state = publiclyEligible ? 'public' : 'not_eligible';
  else state = blocking.length === 0 ? 'eligible_for_approval' : 'not_eligible';

  return { state, can_approve: !isPublic && blocking.length === 0, blocking_reasons: blocking, notes };
}

function toModeratorVehicle(row) {
  const approval = evaluateVehicleApproval(row);
  return {
    id: row.id,
    license_plate: row.license_plate,
    visibility: row.visibility,
    // 'receipt' (created by the receipt pipeline) or 'sighting' (added by a
    // moderator from a reviewed sighting — no ride behind it).
    origin: row.origin,
    // Restoration provenance (migrations/0063): the snapshot a restored row
    // came from, and whether its origin above is unknown (a placeholder).
    recovery_source: row.recovery_source || null,
    origin_unknown: row.origin_unknown === 1,
    // Set only by POST .../vin (a moderator manually entering what Robotaxi
    // Tracker showed them). Cybercab Hunter never derives, decodes, or infers
    // this — see migrations/0013's note.
    vin: row.vin || null,
    // The vehicle record's own status column ('unverified' by default). It is
    // NOT changed by anything in this workflow and says nothing about Tesla.
    verification_status: row.verification_status,
    // Why this vehicle is public (migrations/0025): 'vin-verified' (approved
    // with a Tracker-confirmed VIN on file), 'manual' (approved by a
    // moderator with no VIN), or null (not approved).
    approval_basis: row.approval_basis || null,
    approval_basis_set_at: row.approval_basis_set_at || null,
    counted_ride_count: row.counted_ride_count,
    // Facts about the rest of what is attached to the vehicle.
    needs_review_ride_count: row.needs_review_ride_count,
    rejected_ride_count: row.rejected_ride_count,
    total_trip_count: row.total_trip_count,
    // Provenance: how the counted rides entered the system (descriptive
    // counts of the same rides, not a judgment about them).
    counted_rides_by_source: {
      receipt_email: row.counted_email,
      receipt_import: row.counted_import,
      other: row.counted_ride_count - row.counted_email - row.counted_import
    },
    first_counted_ride_date: row.first_counted_ride_date,
    last_counted_ride_date: row.last_counted_ride_date,
    // Registry timestamps: when the ROW was created / last touched by a
    // receipt. Database facts, not evidence the vehicle exists.
    first_seen_at: row.first_seen_at,
    last_seen_at: row.last_seen_at,
    created_at: row.created_at,
    // The same rule the public endpoints apply: setting visibility public is
    // necessary but NOT sufficient — a counted ride is also required.
    publicly_eligible: row.visibility === VEHICLE_VISIBILITY.PUBLIC
      && (row.counted_ride_count > 0 || (row.origin === 'sighting' && (!!row.vin || !!row.approval_basis))
        || recoveredOriginUnknownBacked(row)),
    plate_vehicle_count: row.plate_vehicle_count,
    approval: approval,
    // The VIN-gated approve_cybercab action: everything approval.can_approve
    // requires, PLUS a VIN already saved. Unchanged, so anything relying on it
    // (the daily pipeline included) behaves exactly as before. A moderator can
    // also approve with no VIN at all (approve_manual) whenever
    // approval.can_approve is true — VIN is never part of manual eligibility.
    // Cybercab Hunter still does not know or guess whether this vehicle IS a
    // Cybercab; a moderator's own click is what asserts that.
    can_approve_cybercab: approval.can_approve && !!row.vin,
    // Upgrade manual -> vin-verified (review action verify_vin): only a public
    // vehicle, only with a VIN on file, only when not already vin-verified.
    can_verify_vin: row.visibility === VEHICLE_VISIBILITY.PUBLIC && !!row.vin && row.approval_basis !== 'vin-verified',
    // Most recent moderator decision on this vehicle, or null if none has
    // ever been recorded (e.g. it was made private by the legacy cleanup).
    latest_review: row.last_review_action ? {
      action: row.last_review_action,
      created_at: row.last_review_at,
      moderator_user_id: row.last_review_moderator_id,
      moderator_display_name: row.last_review_moderator_name || null
    } : null
  };
}

// scope 'awaiting' (default): not public, but has a counted ride — i.e.
// candidates for approval. scope 'private': every non-public vehicle, including
// ones with no counted rides (so nothing hides from review). scope 'public':
// currently public rows, for auditing/takedown. no_vin includes either visibility
// and combines with plate searches. Otherwise a plate search ignores scope and returns every row
// (any visibility) for that normalized plate, so duplicates are visible.
async function getRegistryVehiclesForModeration(sql, { plate, scope, limit = 50 } = {}) {
  let where; const binds = [];
  const normalized = plate ? normalizePlate(plate) : '';
  if (plate) {
    where = normalized ? `WHERE ${sqlNormalizedPlate('v.license_plate')} = ?` : 'WHERE 0';
    if (normalized) binds.push(normalized);
  } else if (scope === 'no_vin') {
    where = 'WHERE 1';
  } else if (scope === 'public') {
    where = `WHERE v.visibility = '${VEHICLE_VISIBILITY.PUBLIC}'`;
  } else if (scope === 'private') {
    where = `WHERE v.visibility <> '${VEHICLE_VISIBILITY.PUBLIC}'`;
  } else {
    where = `WHERE v.visibility <> '${VEHICLE_VISIBILITY.PUBLIC}' AND (v.origin = 'sighting' OR EXISTS (
      SELECT 1 FROM ${RIDES_FROM} WHERE t.robotaxi_vehicle_id = v.id AND ${COUNTED_RIDES_WHERE}))`;
  }
  // Match JavaScript trim's whitespace set, before ordering and the result cap.
  // NULL is how absent VINs are stored in D1; no separate records are needed.
  if (scope === 'no_vin') {
    const whitespace = ' \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';
    where += ` AND trim(COALESCE(v.vin, ''), ?) = ''`;
    binds.push(whitespace);
  }
  const result = await sql.prepare(`
    ${REGISTRY_VEHICLE_MOD_SELECT} ${where}
    ORDER BY v.last_seen_at DESC, v.id ASC LIMIT ?
  `).bind(...binds, limit).all();
  return (result.results || []).map(toModeratorVehicle);
}

async function getRegistryVehicleForModeration(sql, vehicleId) {
  const row = await sql.prepare(`${REGISTRY_VEHICLE_MOD_SELECT} WHERE v.id = ?`).bind(vehicleId).first();
  return row ? toModeratorVehicle(row) : null;
}

// Companion to deleteRegistryVehicle, always run alongside it. Removes every
// trip currently linked to this vehicle — ANY rider's, not just one — along
// with the submissions, receipt_ingestions log rows and superseded
// duplicates behind them (same shape as db-rides.js's deleteRideForUser,
// generalized from "one rider's one trip" to "every trip on this vehicle").
// This is what actually frees a receipt to be resent and reprocessed from
// scratch: the dedupe in worker/ride-ingest.js checks whether a trip with
// the same receipt_hash OR the same ride_key (date+time+plate) still exists,
// and neither check cares whether that trip's robotaxi_vehicle_id is set —
// only deleting the trip itself clears both.
//
// This deletes a RIDER's own private ride data (fare, pickup/dropoff
// descriptions) — not just a registry row — for whichever rider(s) logged a
// ride on this vehicle, which may not be the moderator performing the
// delete. Deliberate product decision: deleting a vehicle from the registry
// means deleting everything that made it exist.
async function purgeVehicleRides(sql, vehicleId) {
  const primary = await sql.prepare(`
    SELECT t.id, t.submission_id, s.evidence_ref
    FROM trips t JOIN submissions s ON s.id = t.submission_id
    WHERE t.robotaxi_vehicle_id = ?
  `).bind(vehicleId).all();
  const primaryRows = primary.results || [];
  if (primaryRows.length === 0) return { deletedTrips: 0, evidenceRefs: [] };

  const placeholders = primaryRows.map(() => '?').join(',');
  const dupes = await sql.prepare(`
    SELECT t.id, t.submission_id, s.evidence_ref
    FROM trips t JOIN submissions s ON s.id = t.submission_id
    WHERE t.superseded_by IN (${placeholders})
  `).bind(...primaryRows.map(r => r.id)).all();
  const dupeRows = dupes.results || [];

  // Duplicates deleted before the primaries they point at (superseded_by is
  // ON DELETE SET NULL — see deleteRideForUser's identical comment).
  const allRows = [...dupeRows, ...primaryRows];
  const evidenceRefs = allRows.filter(r => r.evidence_ref).map(r => r.evidence_ref);
  const submissionIds = [...new Set(allRows.map(r => r.submission_id))];

  const statements = allRows.map(r => sql.prepare(`DELETE FROM receipt_ingestions WHERE trip_id = ?`).bind(r.id));
  for (const r of dupeRows) statements.push(sql.prepare(`DELETE FROM trips WHERE id = ?`).bind(r.id));
  for (const r of primaryRows) statements.push(sql.prepare(`DELETE FROM trips WHERE id = ?`).bind(r.id));
  for (const sid of submissionIds) statements.push(sql.prepare(`DELETE FROM submissions WHERE id = ? AND submission_type = 'ride_receipt'`).bind(sid));

  await sql.batch(statements);
  return { deletedTrips: allRows.length, evidenceRefs };
}

// Hard delete of a registry vehicle (e.g. resolving a duplicate plate, or
// removing a row created in error). Always takes every trip logged against
// it with it (purgeVehicleRides — see its own comment for why: only that
// actually frees the underlying receipt to be resent). Review-history rows
// (robotaxi_vehicle_reviews) intentionally have no foreign key and are left
// in place regardless, as a record of what a moderator once decided (see
// migrations/0012's design notes) — this is the one place a
// robotaxi_vehicle_id in that table can point at a vehicle that no longer
// exists, by design.
// Returns { deleted, evidenceRefs } — evidenceRefs is any receipt evidence
// the caller must also delete from R2.
async function deleteRegistryVehicle(sql, vehicleId) {
  const purge = await purgeVehicleRides(sql, vehicleId);
  const result = await sql.prepare(`DELETE FROM robotaxi_vehicles WHERE id = ?`).bind(vehicleId).run();
  return { deleted: !!(result && result.meta && result.meta.changes > 0), evidenceRefs: purge.evidenceRefs };
}

// Re-asserts 'private' on a vehicle that is already private (the idempotent
// no-op of the takedown PATCH, which writes no history). It refuses any other
// value, so it can never be used to grant public visibility.
async function setRobotaxiVehicleVisibility(sql, vehicleId, visibility) {
  if (visibility !== VEHICLE_VISIBILITY.PRIVATE) {
    throw new Error('setRobotaxiVehicleVisibility can only set private; use changeRobotaxiVehicleVisibility for a reviewed change to public');
  }
  const result = await sql.prepare(
    `UPDATE robotaxi_vehicles SET visibility = ?, updated_at = datetime('now') WHERE id = ?`
  ).bind(visibility, vehicleId).run();
  return !!(result && result.meta && result.meta.changes > 0);
}

// Records, edits, or clears (vin null) the VIN a moderator read directly off
// Robotaxi Tracker (worker/moderation.js's POST .../vin), before or after
// approval. Writes ONLY vin/vin_set_by_user_id/vin_set_at — never
// visibility, never a robotaxi_vehicle_reviews row — plus one honesty rule:
// a 'vin-verified' approval was made on the OLD VIN, so changing or clearing
// it drops approval_basis to 'manual' until a moderator verifies again
// (verifyRegistryVehicleVin). A VIN write never upgrades anything. All SET
// expressions read the row's values from before this UPDATE.
// Returns whether a row was updated (false: no such vehicle).
async function setRegistryVehicleVin(sql, vehicleId, moderatorId, vin) {
  const result = await sql.prepare(`
    UPDATE robotaxi_vehicles
    SET approval_basis = CASE
          WHEN approval_basis = 'vin-verified' AND COALESCE(vin, '') <> COALESCE(?, '') THEN 'manual'
          ELSE approval_basis END,
        approval_basis_set_by_user_id = CASE
          WHEN approval_basis = 'vin-verified' AND COALESCE(vin, '') <> COALESCE(?, '') THEN ?
          ELSE approval_basis_set_by_user_id END,
        approval_basis_set_at = CASE
          WHEN approval_basis = 'vin-verified' AND COALESCE(vin, '') <> COALESCE(?, '') THEN datetime('now')
          ELSE approval_basis_set_at END,
        vin = ?, vin_set_by_user_id = ?, vin_set_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ?
  `).bind(vin, vin, moderatorId, vin, vin, moderatorId, vehicleId).run();
  return !!(result && result.meta && result.meta.changes > 0);
}

// Upgrades a manually approved public vehicle to 'vin-verified' (review action
// verify_vin). The moderator's explicit assertion that the VIN on file is the
// one Robotaxi Tracker shows for this Cybercab — the same standard as Approve
// Cybercab. Never touches visibility or the VIN itself. Returns whether the
// upgrade happened (false: not public, no VIN, or already vin-verified).
async function verifyRegistryVehicleVin(sql, vehicleId, moderatorId) {
  const result = await sql.prepare(`
    UPDATE robotaxi_vehicles
    SET approval_basis = 'vin-verified', approval_basis_set_by_user_id = ?,
        approval_basis_set_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ? AND visibility = 'public' AND vin IS NOT NULL AND vin <> ''
      AND COALESCE(approval_basis, '') <> 'vin-verified'
  `).bind(moderatorId, vehicleId).run();
  return !!(result && result.meta && result.meta.changes > 0);
}

// The audited, atomic visibility change behind every moderator decision.
//
// One batch (a single transaction) runs two statements with the SAME
// predicate: an INSERT of the review-history row, then the visibility UPDATE.
// Because neither touches what the predicate reads (vehicles/trips/submissions),
// they succeed or skip together — a vehicle never changes visibility without a
// history row, and a history row is never written for a change that did not
// happen. The history row snapshots the facts at decision time (plate, counted
// rides, how many registry rows share the plate) plus who acted and when.
//
// This is the ONLY function that can make a vehicle public, and it can only do
// so through vehicleApprovalGuardSql(): there is deliberately no option to skip
// that guard, so no caller (route, script, or future code) can grant public
// visibility without the approval rules being checked inside the write itself.
// Making a vehicle PRIVATE has no guard (a takedown must always be possible).
//
// History is append-only: nothing in the application UPDATEs or DELETEs
// robotaxi_vehicle_reviews.
// Returns { applied }. Not applied means the vehicle does not exist, is
// already in the target state, or (to public) no longer meets the guard.
// cybercabApproval (only ever passed true for the approve_cybercab action —
// see worker/moderation.js) also sets model/color/service_area in the SAME
// atomic UPDATE, since Approve Cybercab can only ever run once per
// private-to-public transition (the vehicle must already be private, per
// apiReviewRegistryVehicle's own guard) and IS the moderator's deliberate
// assertion that this vehicle is a Cybercab — not an inference from the vin.
// model/color are unconditionally 'Cybercab'/'Gold' (every Cybercab in this
// fleet is that model and color); service_area is fill-only, from the
// vehicle's OWN earliest counted ride (never a community sighting — that
// remains reviewVehicleSighting's separate, untouched fill path).
// requireVin (approve_cybercab) adds "a VIN is on file" to the atomic guard;
// a manual approval (approve_manual) passes false. Either way the approval
// records approval_basis from the VIN on file at that moment: 'vin-verified'
// with one, 'manual' without. Returning a vehicle to private clears it.
async function changeRobotaxiVehicleVisibility(sql, { vehicleId, moderatorId, target, reason, cybercabApproval = false, requireVin = false }) {
  const toPublic = target === VEHICLE_VISIBILITY.PUBLIC;
  const action = toPublic ? 'approved_public' : 'returned_private';
  const guard = toPublic
    ? vehicleApprovalGuardSql('robotaxi_vehicles', { requireVin })
    : '1 = 1';
  const basisFields = toPublic ? `,
      approval_basis = CASE WHEN vin IS NOT NULL AND vin <> '' THEN 'vin-verified' ELSE 'manual' END,
      approval_basis_set_by_user_id = ?, approval_basis_set_at = datetime('now')` : `,
      approval_basis = NULL, approval_basis_set_by_user_id = NULL, approval_basis_set_at = NULL`;
  const plateOuter = sqlNormalizedPlate('robotaxi_vehicles.license_plate');
  const cybercabFields = cybercabApproval ? `,
      model = 'Cybercab',
      color = 'Gold',
      service_area = COALESCE(service_area, (
        SELECT t.service_area FROM ${RIDES_FROM}
        WHERE t.robotaxi_vehicle_id = robotaxi_vehicles.id AND ${COUNTED_RIDES_WHERE}
          AND t.service_area IS NOT NULL AND t.service_area <> ''
        ORDER BY t.ride_date ASC, t.rowid ASC LIMIT 1
      ))` : '';

  const insert = sql.prepare(`
    INSERT INTO robotaxi_vehicle_reviews
      (id, robotaxi_vehicle_id, license_plate, moderator_user_id, action, previous_visibility, reason,
       counted_ride_count, plate_vehicle_count)
    SELECT ?, robotaxi_vehicles.id, robotaxi_vehicles.license_plate, ?, ?, robotaxi_vehicles.visibility, ?,
           (SELECT COUNT(*) FROM ${RIDES_FROM}
             WHERE t.robotaxi_vehicle_id = robotaxi_vehicles.id AND ${COUNTED_RIDES_WHERE}),
           (SELECT COUNT(*) FROM robotaxi_vehicles v2
             WHERE ${sqlNormalizedPlate('v2.license_plate')} = ${plateOuter})
    FROM robotaxi_vehicles
    WHERE robotaxi_vehicles.id = ? AND robotaxi_vehicles.visibility <> ? AND ${guard}
  `).bind(newId(), moderatorId, action, reason || null, vehicleId, target);

  const update = sql.prepare(`
    UPDATE robotaxi_vehicles SET visibility = ?, updated_at = datetime('now')${cybercabFields}${basisFields}
    WHERE id = ? AND visibility <> ? AND ${guard}
  `).bind(...(toPublic ? [target, moderatorId] : [target]), vehicleId, target);

  const results = await sql.batch([insert, update]);
  const updateResult = results[1];
  return { applied: !!(updateResult && updateResult.meta && updateResult.meta.changes > 0) };
}

// A vehicle's review history, newest first. Moderator-only: it names the
// moderator who acted. Never exposed by any public route.
async function getRobotaxiVehicleReviews(sql, vehicleId, limit = 100) {
  const result = await sql.prepare(`
    SELECT r.id, r.action, r.previous_visibility, r.reason, r.counted_ride_count, r.plate_vehicle_count,
           r.license_plate, r.created_at, r.moderator_user_id, u.display_name AS moderator_display_name
    FROM robotaxi_vehicle_reviews r
    LEFT JOIN users u ON u.id = r.moderator_user_id
    WHERE r.robotaxi_vehicle_id = ?
    ORDER BY r.created_at DESC, r.rowid DESC
    LIMIT ?
  `).bind(vehicleId, limit).all();
  return (result.results || []).map(r => ({ ...r, moderator_display_name: r.moderator_display_name || null }));
}

// Pure aggregate over this vehicle's known trips — deliberately excludes
// user_id and any pickup/dropoff text so a vehicle's history can be
// computed without ever exposing which user rode in it or where they
// went. Returns null fields (not zeros) when the vehicle has no trips yet,
// so callers can distinguish "no rides known" from "zero-mile rides."
async function getRobotaxiVehicleHistory(sql, vehicleId) {
  // Count, dates and distance are over PHYSICAL rides (physicalRidesFrom: the
  // same ride submitted by two riders is one ride). Fares are what each rider
  // individually paid and are never public, so they stay a plain sum of the
  // counted trips; service areas are a distinct set, unaffected by duplicates.
  return sql.prepare(`
    SELECT
      COUNT(*) AS trip_count,
      MIN(p.ride_date) AS first_ride_date,
      MAX(p.ride_date) AS last_ride_date,
      SUM(p.distance) AS total_distance,
      (SELECT SUM(t.fare_amount_cents) FROM ${RIDES_FROM}
         WHERE t.robotaxi_vehicle_id = ? AND ${COUNTED_RIDES_WHERE}) AS total_fare_cents,
      (SELECT GROUP_CONCAT(DISTINCT t.service_area) FROM ${RIDES_FROM}
         WHERE t.robotaxi_vehicle_id = ? AND ${COUNTED_RIDES_WHERE}) AS service_areas
    FROM ${physicalRidesFrom('?')} p
  `).bind(vehicleId, vehicleId, vehicleId).first();
}

// Recorded ride totals for a vehicle whose rides were lost in the Dec 2026
// database loss (migrations/0064), or null.
async function getVehicleRideBaseline(sql, vehicleId) {
  try {
    return await sql.prepare(`SELECT trip_count, first_ride_date, last_ride_date, total_distance, service_areas
      FROM vehicle_ride_baselines WHERE vehicle_id = ?`).bind(vehicleId).first();
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return null;
    throw e;
  }
}

// ---- Robotaxi ride-history (ownerapi) connections: removed Nov 2026 ----
// The table is dropped by migrations/0053 (docs/tesla-ride-sync.md).

// ---- Tesla Ride Sync — separate OAuth subsystem from Fleet API and from
// the earlier ownerapi token table (dropped, migrations/0053). Holds no token
// material itself; kv_token_key only points at the encrypted blob in
// TESLA_SESSIONS KV. ----

async function createTeslaRideSyncConnection(sql, { userId, kvTokenKey, accessTokenExpiresAt }) {
  await sql.prepare(`
    INSERT INTO tesla_ride_sync_connections (id, user_id, kv_token_key, status, connected_at, access_token_expires_at)
    VALUES (?, ?, ?, 'active', datetime('now'), ?)
    ON CONFLICT(user_id) DO UPDATE SET
      kv_token_key = excluded.kv_token_key,
      status = 'active',
      access_token_expires_at = excluded.access_token_expires_at,
      last_error = NULL,
      updated_at = datetime('now')
  `).bind(newId(), userId, kvTokenKey, accessTokenExpiresAt).run();
}

async function getTeslaRideSyncConnectionByUserId(sql, userId) {
  return sql.prepare(`SELECT * FROM tesla_ride_sync_connections WHERE user_id = ?`).bind(userId).first();
}

async function touchTeslaRideSyncRefresh(sql, userId, accessTokenExpiresAt) {
  await sql.prepare(`
    UPDATE tesla_ride_sync_connections SET
      access_token_expires_at = ?,
      status = 'active',
      last_error = NULL,
      last_refresh_at = datetime('now'),
      updated_at = datetime('now')
    WHERE user_id = ?
  `).bind(accessTokenExpiresAt, userId).run();
}

async function markTeslaRideSyncRevoked(sql, userId) {
  await sql.prepare(`
    UPDATE tesla_ride_sync_connections SET status = 'revoked', updated_at = datetime('now') WHERE user_id = ?
  `).bind(userId).run();
}

// error is a short internal code/message only — never a token, code, or
// raw Tesla response body.
async function markTeslaRideSyncError(sql, userId, error) {
  await sql.prepare(`
    UPDATE tesla_ride_sync_connections SET status = 'error', last_error = ?, updated_at = datetime('now') WHERE user_id = ?
  `).bind(String(error).slice(0, 200), userId).run();
}

export { VEHICLE_VISIBILITY };

export const db = {
  ...rideQueries,
  ...gmailQueries,
  findOrCreateUserByTeslaIdentifier,
  upsertTeslaConnection,
  getTeslaConnectionByUserId,
  updateConnectionTokens,
  markConnectionRevoked,
  unlinkTeslaConnection,
  deleteConnectionAndVehicles,
  upsertVehicles,
  getVehiclesByOwner,
  countVehiclesByOwner,
  getUserById,
  searchUsersByDisplayName,
  findOrCreateUserByGoogleIdentity,
  updateUserSettings,
  touchUserSync,
  createSubmission,
  getSubmissionsByUser,
  getSubmissionForOwner,
  deleteSubmission,
  findOrCreateReceiptIngestionAddress,
  rotateReceiptIngestionAddress,
  getUserIdByActiveReceiptToken,
  findOrCreateRobotaxiVehicleByPlate,
  findOrCreateRobotaxiVehicleByPlateDetailed,
  getImportedRideSummary,
  findRobotaxiVehicleByPlate,
  resolveRobotaxiVehicleByPlate,
  findRecentDuplicateSighting,
  createVehicleSighting,
  getPendingVehicleSightings,
  getRecentApprovedPhotoSightings,
  getVehicleSightingSubmission,
  reviewVehicleSighting,
  getPublicPhotoSightings, getFollowingMapSightings,
  getApprovedPhotoSightingHourBuckets, getPublicPhotoSightingSummary,
  countPublicPhotoSightings, getPublicPhotoSightingSpots,
  getPublicSightingPhoto,
  listExpiredSightingPhotos,
  clearSightingPhotos,
  getSightingPhotoRef,
  deleteSightingPhotoRecord,
  getSubmissionIdByPublicId,
  promoteSightingToRegistryVehicle,
  logModeratorRide,
  logManualRide,
  getPublicRobotaxiVehicle,
  getPublicRobotaxiVehicles,
  getPublicRegistryStats,
  getPublicVehicleSightings,
  getRegistryVehiclesForModeration,
  getRegistryVehicleForModeration,
  deleteRegistryVehicle,
  setRobotaxiVehicleVisibility,
  changeRobotaxiVehicleVisibility,
  setRegistryVehicleVin,
  verifyRegistryVehicleVin,
  getRobotaxiVehicleReviews,
  getRobotaxiVehicleHistory,
  getVehicleRideBaseline,
  createTeslaRideSyncConnection,
  getTeslaRideSyncConnectionByUserId,
  touchTeslaRideSyncRefresh,
  markTeslaRideSyncRevoked,
  markTeslaRideSyncError
};
