# Robotaxi Referrals: directory replaces Program Status (verification, 2026-12-08)

Branch `claude/referral-directory-layout`, from main `611faed`. Frontend only: `public/referrals.html`, `public/css/referrals.css` (v8), `public/js/referrals.js` (v7) and the design browser test.

## Change
- **Program Status removed from the page.** That covers:
  - the heading and description;
  - the three-step track;
  - eligibility, cities, limits, resets and expiration;
  - "Last verified";
  - its panel, and the CSS and JS that rendered it.
- **Kept in the backend:** program settings, official terms and the moderator dashboard are unchanged. The FAQ, hero status, statistics, posting form, city filter and link hints still read the same program data.
- **Directory moved, not copied.** The Community Referrals section moved into Program Status's slot: the first column of the grid beside My Referral, directly below the statistics. It appears once. On narrow screens, where the grid stacks, it comes before My Referral.
- **Empty-state text:** no longer mentions "official terms above".
- **Hero buttons:** "See program status" linked to the removed section. The first button is now "Browse referrals" (`#refDirectory`) in every state. The second is "How it works", or "Post your referral" while submissions are open.
- **New order:** hero → stats → Community Referrals + Post your referral / My referral → How it works → FAQ.

## Tests (local fixtures only)
- **Referral browser tests:**
  - design: 146 of 146. It checks that Program Status is absent, that the directory appears once in the first grid column after the stats, the section order, and that the empty text has no "terms above";
  - early access: 38 of 38;
  - moderation: 55 of 55;
  - hero: 95 of 95.
- **API:** `referrals.test.mjs` 105 of 105; `referrals-early-access.test.mjs` 71 of 71.
- **All 116 `tests/*.test.mjs` files** pass.
- **Screenshot runs:**
  - views: signed out (empty and with a listing) at 1440 and 390, light mode, and a moderator with a listing;
  - no overflow and no console errors;
  - API requests identical to before: program and directory, plus `/mine`, `/me` and moderation access when signed in.
