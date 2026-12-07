# Direct referral moderation on /referrals: verification (2026-12-07)

Branch `claude/referral-direct-moderation`, from main `54167b1`. Website only. No changes to worker/, migrations/, packages, Cloudflare configuration or ios-native/.

## What it does
- **The menu.** Moderators see a ⋯ menu (44×44) on each directory card. It holds two items:
  - **Remove referral**, with a red trash icon.
  - **View in moderation**, which opens `moderation.html#referrals=<code or link>`: the Referrals tab, already searched for that listing.
- **Who sees it.** The page learns that the viewer is a moderator from the `moderator` field of `/api/referrals/mine`, which it already loads for My Referral. That adds no request and no database read. Signed-out visitors and regular users get no menu.
- **The dialog.** Remove referral opens a confirmation dialog showing:
  - the code or link;
  - the owner's public name, or "Anonymous" when the owner hides it (the same rule as the card);
  - a required reason, from the dashboard's existing list (Invalid code, Expired, Incorrect reward info, Suspicious link, Spam, Duplicate, Other);
  - an optional note.
  The buttons are Cancel and Remove referral. Cancel, Escape and a click outside send nothing.
- **The server.** It uses the existing `POST /api/moderation/referrals/action {action:'remove'}` and its server-side moderator check. That is a soft change to `removed`, not a delete. It also:
  - records an audit event (moderator, reason, time);
  - resolves open reports;
  - lowers the active count;
  - blocks the code from being reposted;
  - bumps the cache epoch.
- **After success.** Only once the server confirms is the card removed and the active count lowered. A toast appears: "Referral removed. It can be restored from Moderation."
- **On failure.** The card stays, the dialog stays open, and the error shows inside the dialog.

## Two pre-existing fixes this needed
- `js/referrals.js`: notifications on /referrals were browser `alert()` popups. The code checked `window.CCC`, but `CCC` is a top-level `const` in main.js, not a window property. The site toast is used now. This affects Code copied, report thanks and post or edit confirmations too.
- `js/moderation-referrals.js`: when the Referrals tab was the opening tab (remembered, or from the new link), its list never loaded. moderation.js picked the tab before this script listened. The script now catches up.

## Tests
- `PW_CHANNEL=chromium node tests/e2e/referral-moderation-browser.mjs`: 55 of 55 pass. It covers:
  - Who gets the menu: visitors signed out, a regular user, and a moderator.
  - Calling the API directly: refused with 401 when signed out and 403 for a regular user, and the listing stays active.
  - Using the menu: keyboard operation (Enter, the arrow keys, Escape) and a click outside to close.
  - Cancelling and validation: Cancel and Escape send nothing, and a missing reason is caught.
  - Failed requests: a server error (500) and a refusal (403) keep the card and show the error.
  - A successful removal: the card goes, the count drops and the toast shows.
  - Afterwards:
    - it stays gone after a refresh, and the public listing returns 410;
    - history records the moderator, the reason "Spam: local test" and the time, and keeps the earlier entries;
    - the removed code can't be reposted, and the one-listing rule still holds;
    - Restore works and the listing comes back.
  - A private account (not opted in) shows as "Anonymous" in the dialog, never by name.
  - View in moderation, on desktop and on phones (390 and 320), plus the light theme.
- `tests/e2e/referral-design-browser.mjs`: 129 of 129 pass.
- `tests/*.test.mjs`: 115 of 115 pass.
- `tests/e2e/social-browser.mjs`: 96 of 98 pass. The 2 failures are listed below.

## Known issue, not part of this release: two Social browser test failures
`tests/e2e/social-browser.mjs` fails the same two checks on unmodified main 54167b1 in this environment (full Chromium 155 through a launch wrapper, because the headless shell isn't installed):
1. "on a 390 px phone the five filter tabs fit (the sort no longer squeezes them)"
2. "Share copies the post's link (desktop: no share sheet)"
This release touches nothing on the Social page, and these failures are left for separate follow-up.

## Screenshots
WebP, 208 KB in total: the menu on desktop, in the light theme and on mobile; the dialog on desktop and mobile; the error state; the page after removal with its toast; and the dashboard deep link.
