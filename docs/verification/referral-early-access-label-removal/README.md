# Robotaxi Referrals: moderator early-access label removed (verification, 2026-12-07)

Branch `claude/referral-early-access-label-removal`, from main `ada9cba`. This is a frontend-only change. Worker, database, caching, settings and iOS are unchanged.

## What changed
- **`public/js/referrals.js`:** removed the "Moderator Early Access" badge and its explanation from My Referral and from the post/edit form. That includes the shield icon and the `EARLY_NOTE` markup. Served as v6.
- **`public/referrals.html`:** removed the form's `#refFormEarly` container and bumped the assets to css v7 and js v6.
- **`public/css/referrals.css`:** removed the `.ref-early` and `.ref-early-badge` styles.

## What stays the same
- **Moderator early access still works.** The server's `postingAccess()` rule decides it, and `can_submit`/`can_edit` from `/api/referrals/mine` enable the buttons.
  - Before launch, moderators get the enabled "Post your referral" button and the ordinary text: "Share your Tesla Robotaxi referral with riders…".
  - Regular users still see the disabled button and "Referral posting opens when Tesla launches…".
- **Unchanged parts of the page:**
  - the pre-launch directory disclaimer and the "Awaiting official launch" status;
  - the hero, the homepage card and direct moderation;
  - the light-theme colours.

## Tests (local fixtures only)
- `tests/e2e/referral-early-access-browser.mjs`: 38 of 38. The label checks now assert that no badge or message appears for a moderator, regular user or signed-out visitor, in My Referral, the form, light theme or at 390. Two new checks confirm there's no leftover gap:
  - the form goes straight from its title to the instructions;
  - My Referral starts with the code.

  All functional and authorization checks are unchanged: submit, edit, delete, replace, the regular user refused with 403, and the pre-launch note.
- **Unchanged and passing:**
  - `tests/referrals-early-access.test.mjs`: 71 of 71;
  - `tests/referrals.test.mjs`: 105 of 105;
  - design browser: 144 of 144;
  - hero browser: 95 of 95;
  - moderation browser: 55 of 55.

## Screenshots
- **Moderator:** desktop My Referral (empty, listed, light), form and directory; mobile My Referral and form.
- **Regular user:** desktop My Referral and mobile directory.
- **Signed out:** desktop directory.
