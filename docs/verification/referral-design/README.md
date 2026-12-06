# Website referral design: verification (2026-12-06)

Branch `claude/website-referral-design-improvements`, based on the latest origin/main. Website only.

## What changed
- `public/index.html`:
  - The hero's "Explore service zones" link becomes **Submit Referral** (gift icon, links to `/referrals`, 152×44; it was 165×44). Service zones keep the `#map` section, the nav, the bottom tab bar and the footer.
  - The Robotaxi Referrals card is added directly below Cybercab Daily. Both cards sit in one `.home-card-stack` grid.
- `public/css/home-referrals.css` and `public/js/home-referrals.js` (new): the card, plus a single `GET /api/referrals/program` once the card nears the viewport. That is the existing edge-cached endpoint. There is no polling.
- `public/referrals.html`, `public/css/referrals.css` and `public/js/referrals.js`: the redesign.
  - Hero with photograph; calls to action that follow the program state.
  - Stats band; Program Status with a three-step track.
  - How It Works (the owner's copy).
  - Directory with an illustrated empty state.
  - My Referral restyled.
  - Two-column FAQ.
  - Touch targets of 44 px.
- `public/images/referrals/` (new): compressed WebP copies. The originals are untouched.
  - `robotaxi-night-1600.webp` (76 KB) and `-960.webp` (36 KB), from `images/HeroImage.png`. Used for the referrals hero.
  - `cybercab-gold-720.webp` (28 KB) and `-360.webp` (12 KB), from `images/Cybercab2.png`. Used for the homepage card and the directory empty state.
- `tests/e2e/referral-design-browser.mjs` (new): 129 checks.

## Card dimensions (Daily vs Referrals)
1920/1440/1280: 1120×178 both · 1100: 1020×178 both · 1024: 944×202 both.
Below 1024 each card takes its own height: 768 720×248 / 720×232; 390 342×194 / 342×288; 320 272×220 / 272×389. Nothing is clipped. The full list is in `after/measurements.txt`.

## Tests
- `PW_CHANNEL=chromium node tests/e2e/referral-design-browser.mjs docs/verification/referral-design/after`: 129 passed, 0 failed.
  - It uses the real Worker over an in-memory D1 and never contacts production.
  - States covered: awaiting launch, which is the default, and active, set through the local moderator API only.
  - Viewports: 1920, 1440, 1280, 1100, 1024, 820, 768, 600, 390, 375, 320 and 844×390 landscape. The test also checks the light theme and keyboard activation.
- `tests/*.test.mjs`: 115 of 115 pass.
- Brave on Windows uses the same Chromium engine as the browser tested here. Brave itself was not run.

## Screenshots
- `before/`: the original page.
- `after/`: the new design.
- The screenshots are stored as WebP at quality 78, about 1.6 MB in total. They were PNG at about 14 MB. Full-page phone captures and the landscape capture are kept at 1× scale; the others at 2×. The test writes PNGs, so convert them the same way if you re-run it.
- In full-page captures, the fixed top nav or bottom tab bar may appear partway down the page. This comes from the capture method and doesn't appear in the browser.
