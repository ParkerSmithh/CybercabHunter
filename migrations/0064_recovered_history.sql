-- Historical recovery (Dec 2026). The production database was deleted on
-- 2026-12-22 and could not be restored. These tables hold what was recovered
-- from cached public API responses (simulator and browser HTTP caches, every
-- response carrying Cloudflare's cf-ray header), kept apart from the live
-- tables so that:
--   * nothing recovered is ever mistaken for a live record (no invented
--     users, submissions, rides or detections);
--   * a recovered aggregate is never double counted: each baseline records
--     the live value already present when it was imported (live_at_import),
--     and a display adds only live activity beyond that;
--   * the whole layer can be switched off (active = 0) or replaced if
--     Cloudflare Support ever recovers the original database.
-- Every row records when its source was captured and the sha256 of the
-- cached response it came from. The archive itself stays outside git.

-- News stories restored from the public feed. pruneOld and recluster leave
-- these rows alone (worker/news.js); live ingestion still dedupes by url.
ALTER TABLE news_articles ADD COLUMN recovery_source TEXT;

-- Recovered aggregates. kind:
--   carry_forward  a recorded total that live activity after the cutoff is
--                  added to (headline counters, per-city ride/fare totals)
--   snapshot       one captured payload, preserved for provenance only and
--                  never shown as a time series
CREATE TABLE recovery_baselines (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('carry_forward', 'snapshot')),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  captured_at TEXT NOT NULL,
  cutoff TEXT NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256) = 64),
  provenance TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  imported_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Cybercab Daily, one row per recovered America/Chicago day. complete = 1
-- when the day was captured after it ended (as Daily's "previous" day);
-- 0 when only a same-day, partial capture exists. Nothing is interpolated:
-- a day with no capture has no row.
CREATE TABLE recovered_daily (
  date TEXT PRIMARY KEY CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  registry INTEGER, dmv INTEGER, sightings INTEGER, cameras INTEGER, cybercab INTEGER, model_y INTEGER,
  complete INTEGER NOT NULL CHECK (complete IN (0, 1)),
  captured_at TEXT NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256) = 64)
) WITHOUT ROWID;

-- TxDMV roster totals. approx = 1 for the pre-tracking history read from
-- Robotaxi Tracker's chart; 0 for the site's own daily snapshots. added is
-- the recorded per-class additions (JSON) where the growth endpoint was
-- captured, else NULL (unknown, not zero). The VIN roster itself was only
-- partially captured and is NOT restored: dmv_snapshots / dmv_av_vehicles
-- stay empty so the first live poll becomes a fresh, complete baseline.
CREATE TABLE recovered_dmv_points (
  date TEXT PRIMARY KEY CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  total INTEGER NOT NULL CHECK (total >= 0),
  cybercab INTEGER NOT NULL CHECK (cybercab >= 0),
  model_y INTEGER NOT NULL CHECK (model_y >= 0),
  approx INTEGER NOT NULL CHECK (approx IN (0, 1)),
  baseline INTEGER NOT NULL DEFAULT 0 CHECK (baseline IN (0, 1)),
  added TEXT CHECK (added IS NULL OR json_valid(added)),
  polled_at TEXT,
  captured_at TEXT NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256) = 64)
) WITHOUT ROWID;

-- Public gallery sightings exactly as the public API served them: no author,
-- no submission, no precise location (the public payload had none). Shown
-- as archived; never counted again on top of the recovered totals.
CREATE TABLE archived_sightings (
  id TEXT PRIMARY KEY CHECK (length(id) = 32),
  city TEXT,
  plate TEXT,
  robotaxi_vehicle_id TEXT REFERENCES robotaxi_vehicles(id) ON DELETE SET NULL,
  spotted_at TEXT NOT NULL,
  time_zone TEXT,
  location TEXT,
  cybercab INTEGER NOT NULL DEFAULT 0 CHECK (cybercab IN (0, 1)),
  photo_key TEXT,
  captured_at TEXT NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256) = 64)
);
CREATE INDEX idx_archived_sightings_spotted ON archived_sightings(spotted_at DESC, id DESC);
CREATE INDEX idx_archived_sightings_vehicle ON archived_sightings(robotaxi_vehicle_id) WHERE robotaxi_vehicle_id IS NOT NULL;

-- Per-vehicle ride totals as the public registry last showed them, for
-- vehicles whose rides were lost. Live rides recorded later are added on top.
CREATE TABLE vehicle_ride_baselines (
  vehicle_id TEXT PRIMARY KEY REFERENCES robotaxi_vehicles(id) ON DELETE CASCADE,
  trip_count INTEGER NOT NULL CHECK (trip_count >= 0),
  first_ride_date TEXT,
  last_ride_date TEXT,
  total_distance REAL CHECK (total_distance IS NULL OR total_distance >= 0),
  service_areas TEXT,
  captured_at TEXT NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256) = 64)
) WITHOUT ROWID;
