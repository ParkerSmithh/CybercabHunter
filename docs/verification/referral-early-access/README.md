# Robotaxi Referrals: moderator early submission access (verification, 2026-12-07)

Branch `claude/referral-moderator-early-access`, from main `538701b`. Website only, local fixtures only. No migrations, tables, settings changes or production data.

## The rule (worker/referrals.js `postingAccess`)
| Program state | Signed out | Regular user | Moderator |
|---|---|---|---|
| awaiting_launch (production today) | no (401) | no (403 `submissions_closed`) | **yes: early access, own listing only** |
| active, submissions enabled | no (401) | yes | yes (ordinary access) |
| active, submissions disabled | no | no | no |
| paused (either switch) | no | no | no |
| ended | no | no | no |

- **Where the moderator flag comes from.** It is `users.role = 'moderator'`, read by the existing `viewer()` lookup that every signed-in referral request already makes. Nothing the client sends counts: body fields, headers, cookies or local storage. The test sends `moderator: true`, `X-Moderator` and a cookie as a regular user and gets 403. Revoking the role takes effect on the next request.
- **Which routes use it.** Create (`POST /api/referrals`) and edit (`PATCH /api/referrals/mine`) both use `postingAccess`. Delete was always allowed for your own listing and is unchanged.
- **Everything else still applies to moderators.** That means:
  - one active listing per account;
  - code normalization and the code character rule;
  - the link allowlist;
  - code/link match and city rules;
  - duplicate code and link refusal;
  - no reposting a removed code;
  - posting blocks;
  - hourly and daily limits.
- **Early posts are labelled in history.** An early-access create or edit records `"early_access": true` in its `referral_events` detail. This adds no extra write.
- **`/api/referrals/mine`** adds `early_access` (true only for a moderator before launch). `can_submit` and `can_edit` follow the rule. `submissions_open` still reports the public state, which stays false.
- **Public launch.** Switching to active with submissions enabled in the dashboard opens posting to everyone with no deploy or migration. Moderator listings stay as they are, with the same row and rotation slot.
- **Turning submissions off again.** If submissions are switched off again while active, moderators get no special access. That case isn't early access.

## The page (public/js/referrals.js, referrals.html, css/referrals.css)
- **Moderators before launch** see a **Moderator Early Access** badge with the requested explanation, both in My Referral and in the post/edit form. Post is enabled for them.
- **Regular users and signed-out visitors** see the page as before: Post disabled, "Referral posting opens when Tesla launches…". They never see the badge.
- **Pre-launch listings note.** Before launch, when listings exist, the directory shows the cards with a note above them: "Shared before Tesla's launch. Tesla hasn't officially launched a Robotaxi referral program…" The hero still says Awaiting official launch, and the program and FAQ text are unchanged.
- **Ordering.** Cards use the existing rotation. A moderator's listing gets the account's ordinary hash slot (tested).
- **Unchanged.** Hero design and spacing, the empty state with CybercabFlipped, the homepage card, moderation menus and dialogs, reporting and the FAQ.
- **Light theme.** The badge is 5.22:1 and the explanation 12.08:1.

## Validation settings before launch
Production settings: `allowed_domains` is empty, `code_pattern` is empty and `cities` is empty. So before launch:
- **Code-only posts work.** Codes are 3–40 characters (A–Z, 0–9, `-`, `_`), uppercased.
- **Links are refused** (`links_not_accepted_yet`), for moderators too, and the link field is disabled. To accept links, add Tesla's confirmed domain under the dashboard's settings, `allowed_domains`.
- **A city can't be chosen** until the program lists cities.

Nothing here prevents a moderator from posting a code.

## Cost (measured in tests/referrals-early-access.test.mjs)
- **D1 statements** (`prepare` calls, which are not rows): 12 for a moderator's early post and 12 for an ordinary post.
- **D1 rows written** (SQLite change counts): 4 and 4. That's the listing, its history event, the stats row and the contributor row on a first post.
- **KV:** 2 reads (the session and cache epoch) and 1 write (the epoch bump), the same for both.
- **D1 rows read are not measured locally**, because the SQLite stand-in doesn't report them; production D1 reports `rows_read`. Estimate from the query plans, the same for both: about 8–10 index lookups, plus the hourly and daily history counts, which read at most 6 and 20 event rows.
- My Referral (4 statements) and the public directory are unchanged. There are no new queries or requests to decide moderator status, no polling and no jobs.

## Tests
- `tests/referrals-early-access.test.mjs`: 71 of 71. It covers:
  - the rule;
  - the awaiting-launch refusals and the forged-moderator attempts;
  - submit, edit, delete and replace;
  - one active listing per account, duplicates, links, invalid code and city;
  - removed-code reposting, a blocked moderator and the hourly limit;
  - reporting;
  - paused, ended, paused with the switch on, and active with submissions off;
  - the launch transition and the cost;
  - the security review: refused requests write nothing and don't bump the cache, removing the role revokes access on the next request, a private moderator is Anonymous, and edits and deletes touch only your own listing.
- `tests/e2e/referral-early-access-browser.mjs`: 36 of 36. Signed out, regular user and moderator, at desktop and 390, in light theme, with screenshots.
- Regressions:
  - `tests/referrals.test.mjs`: 105 of 105.
  - Moderation browser: 55 of 55. Design browser: 144 of 144. Hero browser: 95 of 95.
  - `tests/*.test.mjs`: 130 of 130.

## Screenshots
- **Moderator:**
  - `desktop-moderator-my-referral-empty` and `-listed`;
  - `desktop-moderator-form`;
  - `desktop-moderator-my-referral-light`;
  - `desktop-moderator-directory`;
  - `mobile-moderator-my-referral` and `mobile-moderator-form`.
- **Regular user:** `desktop-regular-user-my-referral`, `mobile-regular-user-directory`.
- **Signed out:** `desktop-signed-out-directory`.
