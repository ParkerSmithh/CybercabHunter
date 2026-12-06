-- Robotaxi referral directory (/referrals, worker/referrals.js). Numbered 0062:
-- 0057 and 0058 are reserved by other branches.
--
-- One ACTIVE listing per account is enforced here, not only in code: a partial
-- unique index on user_id over status = 'active'. Two requests racing to create
-- a listing can't both succeed; deleted, removed and expired rows stay as
-- private history and never block a new listing. The same partial uniqueness
-- keeps one active listing per normalized code and per normalized link.
--
-- status: active | deleted (by its owner) | removed (by a moderator)
--         | expired (past an official expiry) | unavailable (moderator: link no longer works)
-- There is no monthly limit, monthly expiry or reset job: an active listing
-- stays active until its owner, an official expiry date or a moderator ends it.
CREATE TABLE referral_listings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT,
  code_norm TEXT,
  link TEXT,
  link_norm TEXT,
  city TEXT,
  expires_on TEXT,                       -- YYYY-MM-DD, only from official rules
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted', 'removed', 'expired', 'unavailable')),
  rank_key INTEGER NOT NULL,             -- the account's rotation slot (referral_contributors), not the listing's
  since_at TEXT NOT NULL,                -- when the account first listed (for "Newest"; a repost keeps it)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT,
  ended_at TEXT,
  ended_reason TEXT,
  CHECK (code_norm IS NOT NULL OR link_norm IS NOT NULL)
);
CREATE UNIQUE INDEX idx_referral_one_active_per_user ON referral_listings(user_id) WHERE status = 'active';
CREATE UNIQUE INDEX idx_referral_active_code ON referral_listings(code_norm) WHERE status = 'active' AND code_norm IS NOT NULL;
CREATE UNIQUE INDEX idx_referral_active_link ON referral_listings(link_norm) WHERE status = 'active' AND link_norm IS NOT NULL;
CREATE INDEX idx_referral_rotation ON referral_listings(status, rank_key);
CREATE INDEX idx_referral_city_rotation ON referral_listings(status, city, rank_key);
CREATE INDEX idx_referral_newest ON referral_listings(status, since_at DESC, id DESC);
CREATE INDEX idx_referral_user ON referral_listings(user_id, created_at DESC);
CREATE INDEX idx_referral_code_history ON referral_listings(code_norm, status);
CREATE INDEX idx_referral_link_history ON referral_listings(link_norm, status);
CREATE INDEX idx_referral_expiry ON referral_listings(status, expires_on) WHERE expires_on IS NOT NULL;

-- One row per account that ever listed: its stable rotation slot (a hash of the
-- account, so deleting and reposting lands in the same place), when it first
-- listed, and a moderator's posting block.
CREATE TABLE referral_contributors (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  rank_key INTEGER NOT NULL,
  first_listed_at TEXT NOT NULL,
  posting_blocked INTEGER NOT NULL DEFAULT 0,
  blocked_reason TEXT,
  blocked_at TEXT,
  blocked_by TEXT
);

CREATE TABLE referral_reports (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES referral_listings(id) ON DELETE CASCADE,
  reporter_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('invalid_code', 'expired', 'incorrect_reward', 'suspicious_link', 'spam', 'duplicate', 'other')),
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (listing_id, reporter_user_id)
);
CREATE INDEX idx_referral_reports_open ON referral_reports(status, created_at DESC);
CREATE INDEX idx_referral_reports_reporter ON referral_reports(reporter_user_id, created_at);

-- Private history for moderators: every create, edit, delete, removal, expiry,
-- block and settings change. Never served publicly.
CREATE TABLE referral_events (
  id TEXT PRIMARY KEY,
  listing_id TEXT,
  user_id TEXT,
  actor_user_id TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_referral_events_user ON referral_events(user_id, action, created_at);
CREATE INDEX idx_referral_events_listing ON referral_events(listing_id, created_at);
CREATE INDEX idx_referral_events_recent ON referral_events(created_at DESC);

-- The program settings (one JSON row) and the directory's counts (one row,
-- recounted on writes so a page view never counts).
CREATE TABLE referral_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT
);
INSERT INTO referral_settings (key, value) VALUES
  ('program', '{"status":"awaiting_launch","submissions_enabled":false,"info":"Based on the latest verified information, Tesla has not officially confirmed a Robotaxi referral program. When it does, this page will list the official terms and open for referral listings.","last_verified":"2026-12-05"}'),
  ('stats', '{"active":0,"contributors":0}');
