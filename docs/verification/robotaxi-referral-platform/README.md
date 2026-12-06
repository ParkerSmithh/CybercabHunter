# Robotaxi referral platform: verification (local only, 2026-12-05)

Built on `claude/robotaxi-referral-platform` from `main` `b977683`. Nothing committed, merged, deployed or applied to production. All listings in these screenshots are fictional, on a local Worker with an in-memory database; production was blocked in every browser test.

## How one-listing-per-account is enforced
- Database: `idx_referral_one_active_per_user`, a partial unique index on `referral_listings(user_id) WHERE status = 'active'`. A second active row is refused by SQLite itself, whatever the code does.
- Duplicate codes and links across accounts: partial unique indexes on normalized code and link over active rows.
- Server: create checks first and maps the index's refusal to the exact message; edit is an `UPDATE` of the same row; delete sets `status = 'deleted'` and frees the slot at once.
- Race test: two simultaneous creates for one account (the website and the app at the same instant): exactly one succeeds (`tests/referrals.test.mjs`).

## No monthly anything
No monthly limit, monthly expiry, reset job, countdown or month column. A listing ends only on the owner's delete, an official expiry date (read-time filter, indexed) or a moderator. Tested with simulated dates across Dec 31 → Jan 1 → Feb 1 → four years later. Anti-spam limits are hourly and daily: 6 creates per hour, 20 per day, 20 edits per hour, 20 reports per day.

## Fair rotation
Each account gets a fixed slot (a hash of the account). Recommended starts at a point that moves every 6 hours and wraps; Random starts at one of 16 seeds; Newest sorts by when the account first listed. A repost keeps its slot and "first listed" time, so deleting and reposting gains nothing. No `ORDER BY RANDOM()`, popularity score, paid or owner priority.

## D1 usage
Measured with Wrangler's local D1, which reports the same rows_read and rows_written as production, with 1,000 and with 100 active listings. Each row below is rows read / rows written per request.

| Request | Rows read / written |
|---|---|
| Program (edge miss) | 4 / 0 |
| Directory page 1, any sort (edge miss) | 30 / 0 |
| Directory page 2 (edge miss) | 42 / 0 |
| One listing, a shared link (edge miss) | 2 / 0 |
| My Referral (private, never cached) | 5–8 / 0 |
| Submit | 12 / 18 |
| Edit | 12 / 10 |
| Delete | 6 / 12 |
| Replacement after delete | 15 / 16 |
| Report | 5 / 5 |
| Moderation: reported list | 9 / 0 |
| Moderation: search | 13 / 0 |
| Moderation: remove | 7 / 12 |
| Settings save (recounts) | 2 × listings / 7 |

Writes no longer depend on the number of listings: the counts move in the same batch. Public answers are edge-cached for 15 minutes per data center and replaced on any write (a version key in KV), so public reads are bounded by the cache rather than traffic: about 96 misses per URL per data center per day plus one per write. Before launch the directory is empty, so a miss reads only a few rows.

Projected rows read per day. Assumptions at 1x: 3 data centers, 30 signed-in My Referral views, 5 writes. Pagination and Random seeds add about 30–40 rows per extra cached variant.

| Traffic | Public directory + program | My Referral | Writes | Total |
|---|---|---|---|---|
| 1x | ≈ 2,500 | ≈ 210 | ≈ 60 | ≈ 2,800 |
| 2x | ≈ 2,500 | ≈ 420 | ≈ 120 | ≈ 3,000 |
| 5x | ≈ 2,600 | ≈ 1,050 | ≈ 300 | ≈ 4,000 |
| 10x | ≈ 2,700 | ≈ 2,100 | ≈ 600 | ≈ 5,400 |

Before launch there are no writes and the directory is empty, so it's a few hundred rows a day. Each referral API request also reads 2 KV keys (the two cache versions). Unrelated pages make no new requests: the nav link is a plain link.

Click and copy tracking is left out: one write per click would cost more than the whole directory and can't show real redemptions.

## Screenshots
`web-*`: the website (desktop pre-launch and full page, empty directory, submission form, My Referral, second referral refused, edit, delete confirmation, replacement, active directory, moderation, program settings, mobile, split-screen 768 px, compact menu). `ios-*`: the app (Home Referral button, Referrals signed out, form, My Referral, edit, delete confirmation, after delete).

## Test results (2026-12-05)
- Website suite: 116 files, 6,611 checks, 0 failed (new: `tests/referrals.test.mjs`, 103 checks; updated nav, moderation and layout tests for the seventh destination).
- Website flows in a real browser against a local Worker (24 checks): pre-launch, open, submit, second refused, edit, rejected edit kept, delete, replace, copy, report, shared and unavailable links, moderation, mobile, split-screen, compact menu.
- Navigation sweep: 17 pages × 29 widths × signed out, signed in, moderator × mouse and touch (4,437 cases). Chromium 159: 4,437/4,437. Brave 158 (the installed app): 4,437/4,437. WebKit 27.2: 4,424/4,437. The 13 are a 7 px wordmark clip at 375–401 px, signed out, on Cars, vehicle and DMV only, identical on `main` (pre-existing). Firefox not run (its test build won't start on this Mac).
- iOS unit (alone): 385 passed, 1 failed: `LocationTests.timeoutAndUnavailable`, a 30 ms timing test this branch doesn't touch; it passed 3 of 3 reruns.
- iOS UI, full suite (iPhone 16 Pro simulator): 100 passed, 19 failed. Each failure was compared with unmodified `main` (same simulator, same test server):
  - Same failure on `main` (pre-existing): Facilities, FollowingMap, KeyboardZones, Navigation, Siri, SystemControls, ZoneSearch, ZonesReplayCity, Zones heatmap, DMVLive, DMVTracker ×3, Polish `testHomeStatsFollowTheHero`, Push, SightingsAccount test1 ("1 sighting in Dallas"), ZonesStyle markers, Phase6 widget gallery (SpringBoard; skipped or failed depending on the simulator).
  - Polish `testHomeStatsFollowTheHero`: hero-to-stats gap 383 pt on `main`, 415 pt here (the Fleet simulation row adds about 32 pt). The check (< 120 pt) already fails on `main`; not changed.
  - Phase51 `test1ModerationRegistryVehicles` failed once on keyboard focus; rerun alone, Phase51 5/5 passed. Flaky.
  - No failure is caused by this branch.
- `ReferralsUITests` 4/4 (signed out, post/edit/delete, error state with retry, large text with VoiceOver labels) plus `HomeButtonsAvatarUITests` 2/2 on iPhone 16 Pro, iPhone 17e and iPhone 18 Pro.
- iPhone Duo: the three referral tests that don't go back to Home pass. The signed-out test and both HomeButtonsAvatar tests stop at the shared `navigationBars`/`tabBars` queries, which don't see the Duo's side rail. The two HomeButtonsAvatar tests fail identically on `main` (test-harness limitation, not changed).
- Fleet Simulation stays discoverable: the "Fleet simulation" row (`homeSimulation`) in the panel below the hero opens the ROI simulation (Parity, FleetROI2, Phase7 and the Referrals signed-out test check it).

## Final audit (2026-12-05, before release)

### Cache consistency
- Public directory, listing and program answers are stored per Cloudflare location for up to 15 minutes (lowered from 1 hour in the final audit), under a key that includes a version number kept in KV (`referral_epoch`, plus the existing `profile_epoch`). Every create, edit, delete, moderator action and settings save writes a new version, so the next request in every location misses the old copy and reads fresh data.
- Delay: KV can take up to about 60 seconds to reach other locations, and browsers may keep their own copy for up to 60 seconds (`max-age=60`). A change everywhere therefore shows within about 1–2 minutes. The location that took the write, and the person who made it, see it at once: the page and the app skip their own copy for 2 minutes after a write.
- Submissions and edits read the program switch from D1 on every request, never from a cache: turning submissions off stops the very next one.
- My Referral and every write answer `private, no-store` and are never put in a shared cache.
- Tested with two simulated locations sharing one KV: a create, an edit, a removal and a status change made through one location show at the other on the next request.
- If a KV write ever fails (for example the account's free cap of 1,000 KV writes per day; about 390 a day are used today), the bump is retried once and logged as `referral_epoch_bump_failed`, and stale copies expire within 15 minutes. Before launch referral writes are only moderator settings saves. After activation, watch KV writes: each referral write adds one.
- Final TTLs: edge copies 900 s (directory, single listing, program); browsers 60 s; My Referral and all writes `private, no-store`. Expected delays: same location and the writer's own page or app at once; other locations about 60 s (KV) plus up to 60 s in a browser; worst case if KV fails, 15 minutes.
- Nothing purges caches or changes Cloudflare settings.

### Security
- Database-level one-active-per-account (partial unique index), duplicate codes and links (partial unique indexes), a race test, edits rejected without changing the listing, removed codes blocked from relisting by any account, blocked accounts refused, restore of a mistaken removal (and refused if the owner has posted a new one since), moderator-only settings and actions.
- Link checks resist look-alike hosts (punycode), credentials before the host, the allowed host hidden in a query or as a subdomain of another domain, backslashes, protocol-relative links, data and javascript schemes, and embedded whitespace or newlines (refused before parsing).
- No reward, redemption, click or copy figures exist in the API.

### Production pre-launch state
The migration seeds the program as `awaiting_launch`, submissions off, no allowed link domains, the text "Based on the latest verified information, Tesla has not officially confirmed a Robotaxi referral program…" and last verified 2026-12-05. The page shows AWAITING OFFICIAL LAUNCH. Rewards show TBD, everything else "Not confirmed by Tesla", and counts are real (0).

### Navigation
Brave (real app): the Tesla link button is icon-only with its accessible name ("Link Tesla Account") and tooltip from 900 px, and hidden from 768–899 px, where tabs need the room. Zoom 80–150% at 125% and 100% Windows scaling gives tabs from 768 CSS px and the menu below. Austin and Dallas framing on Zones and Replay: 24 of 24 clear. Bottom bar: every item at least 44 × 59 px, labels 9–10 px, Referrals marked.

Known and accepted:
- WebKit only: the wordmark is clipped by 7 px at 375–401 px, signed out, on Cars, vehicle and DMV pages. Identical on `main`; every destination stays reachable.
- A 320 px desktop window with a 10 px scrollbar (WebKit): "Community" overlaps its neighbour by 2 px. Phones use overlay scrollbars and aren't affected.
