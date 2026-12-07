# Referrals page and homepage referral card: five visual improvements, verification (2026-12-07)

Branch `claude/referral-responsive-hero-fix`, from main `c160689`. Website only: HTML, CSS, two small JS changes and two new images. No changes to worker/, migrations/, caching, packages, Cloudflare configuration, production data or ios-native/.

The owner's two reference screenshots didn't come through. Everything below was rendered locally at the listed CSS viewport sizes and looked at, not just measured. The local harness has no city statistics and blocks the map library and tiles, so in the homepage screenshots Service Zones shows "We couldn't load the city details" and empty minimap and chart boxes. Production loads them; nothing in Service Zones was changed.

## 1. Empty directory: CybercabFlipped.png
- "Referrals open when Tesla launches its program" now shows `CybercabFlipped.png` as WebP: `images/referrals/cybercab-flipped-300.webp` (16 KB) and `-525.webp` (29 KB).
- Only the transparent margins are trimmed, so the orientation, aspect ratio and transparency are unchanged and the whole car shows. The original PNG is unchanged.
- It is shown at 300 px wide on desktop and scales to the card on phones, in light and dark themes (`after/empty-*.webp`).
- The main hero still uses the night photo.

## 2. Laptops: the car moved clear of the heading
- **The problem.** The photo used to cover the whole hero (`object-fit: cover`, 100% wide), so the car sat under the heading.
- **The fix.** The photo is now a box as tall as the hero and 1.5× as wide, the file's own shape, anchored right. Its left edge fades into the black. The darkening behind the text is anchored to the page centre, where the text column is, not to viewport percentages.
- The heading size and the car's brightness are unchanged.

## 3. Ultrawide: no more blow-up and crop
- **The problem.** At 3440×1440 the 1536 px photo was stretched 3440 px wide (2.24×) and then cropped to a 700 px tall slice: 31% of the image, with the roof cut off.
- **The fix.** The photo box now sits at the right edge of a centred 1760 px stage, both edges fading, so it is never upscaled. On large, tall screens (at least 1760 wide and 1000 high) the hero grows from 700 to 860 px, so the photo keeps its presence: 0.84× its file, all of it shown.
- Everything under 1024 px wide (phones either way up, small landscape windows such as 1024×768 at 110% zoom) and portrait tablets under 1280 px stack the photo above the text. Phones in landscape cap that photo at 72% of the screen height, with the car in its middle.
- 1024–1279 px landscape: the photo sits 5% further right (only street beyond the car's rear goes off screen; 95% of the photo shows) and the paragraph is at most 40% of the width, so all hero text ends before the car.
- Short landscape screens from 1024 px get a smaller heading. Portrait phones are unchanged.

## 4. Homepage: the referral card is now directly after Service Zones
- The single existing card was moved out of the Cybercab Daily block and now follows the `#map` (Service Zones) section, in its own block with the same page container (`max-w-7xl`, same padding). It is outside the section and before the Texas DMV panel.
- Daily now stands alone where it was. No other section moved.
- Spacing: the Service Zones section's own bottom padding sits above the card (80 px desktop, 56 px phones). Below the card is the same 56 / 36 px used between the other homepage panels.
- Switching between Austin and Dallas doesn't touch the card: it doesn't move, hide or duplicate, and makes no new request. The browser test checks this with the real map script running.

## 5. Homepage: the card image is removed and the card re-laid out
- The `<img>` (`cybercab-gold-360/720.webp`), its container and all image-specific CSS (`.hr-cta`, `.hr-car`, the masks and offsets) are gone. The homepage no longer downloads that image; the sweep found 0 requests at every size.
- The images themselves stay in the repo, unused: nothing was deleted.
- **Desktop layout.**
  - Left: the status (dynamic), the heading with its gift icon, the description, then Explore Referrals with the submissions note beside it.
  - Right: Discover, Share and Stay informed with their icons, between gold dividers.
  - The gold glow is the shared `.service-banner` style that Daily uses too, not an image effect.
- **Tablets and phones.** The text, then the button and note, then the three points in a row. The button spans the card on phones. The phone card is now 283 px tall, down from 288.
- **Same size as Daily.** The two cards no longer share a grid, so `js/home-referrals.js` uses a ResizeObserver (layout only, no requests) to give the card Daily's rendered height as a minimum height from 1024 px. Width comes from the shared container.
  - Daily's content height decides the match, so no CSS rule could tie two separate sections together.
  - Because it is a minimum, not a fixed height, the card can still grow with larger text and never clips.
  - Below 1024 px each card takes its own height.
- Its lazy loading is unchanged: one `GET /api/referrals/program` when the card comes within 400 px of the screen, none before (tested), and none on city switches.

| Width | Cybercab Daily | Robotaxi Referrals |
|---|---|---|
| 1920 | 1120×178.0 | 1120×178.0 |
| 1440 | 1120×178.0 | 1120×178.0 |
| 1280 | 1120×178.0 | 1120×178.0 |
| 1024 | 944×202.2 | 944×202.2 |
| 3440, 2560, 3840 | 1120×178.0 | 1120×178.0 |
| 768 / 820 (own heights) | 720 / 772×247.8 | 720 / 772×248.2 |
| 390 (own heights) | 342×193.5 | 342×282.8 |

## Viewport sweep (`after/viewport-sweep.txt`)
Both pages were checked at these CSS viewports: 320×568, 390×844, 768×1024, 820×1180, 844×390, 1024×768, 1280×800, 1440×900, 1512×982, 1728×1117, 1920×1080, 2560×1440, 3440×1440 and 3840×2160. Scaling and zoom were checked as the CSS viewports they produce:
- 3440×1440 at 125% Windows scaling: 2752×1152
- 3440×1440 at 150% Windows scaling: 2293×960
- 1920×1080 at 125%: 1536×864
- 1440×900 at 110% browser zoom: 1309×818
- 1440×900 at 90% browser zoom: 1600×1000

Every size passed:
- **Homepage:** one card, after Service Zones, no image, no gold-image request, one program request, the button at least 44 px, aligned with Daily, the same size as Daily from 1024 px, nothing clipped, no overflow.
- **Referrals page:** the heading clear of the car or the layout stacked, the whole car in frame, never upscaled, the Flipped car loaded, no overflow.

## Light theme: referral gold text (WCAG AA)
The site's text gold #FAE030 measured **1.32:1** on the white home card and **1.25:1** on the Referrals page canvas in light theme (the status line, Discover / Share / Stay informed, the stacked hero eyebrow and the outlined step numbers). In light theme only, the referral components now use a deep gold, **#8A6500**:
- `:root[data-theme="light"] #homeReferrals{--gold-ink:138 101 0}` (css/home-referrals.css)
- `:root[data-theme="light"] .ref-page{--gold-ink:138 101 0;}` and the step-number outline (css/referrals.css)

Rendered contrast, measured in the browser (text colour against the composited background behind it):

| Where | Before | After |
|---|---|---|
| Home card status and point labels, light (1440 and 390) | 1.32:1 | **5.27:1** on #FEFEFE |
| Referrals stacked hero eyebrow, light (390) | 1.25:1 | **5.01:1** on #F7F8F8 |
| Referrals step numbers 01–03 (outline), light | ~1.3:1 | **5.01:1** |
| Referrals desktop hero eyebrow, light (on its dark scrim) | 15.05:1 | 15.05:1 (unchanged #FAE030) |
| All of the above, dark theme | 14.44 / 15.05 / 10.82:1 | unchanged |

The site-wide `--gold-ink` token is unchanged (tested); Fleet Growth and every other component keep #FAE030. Buttons, dots and the gold glow still use the brand yellow. Screenshots: `after/homepage/card-light-contrast-*`, `after/steps-light-1440.webp`, `after/hero-light-390.webp`.

## Final responsive and performance review
- **Hero near 1024×768 and at zoom levels.** Heading gap / other text gap: 1024×768 61/101 px, 1024×1000 5/45, 1060×795 78/105, 1093×614 (1366×768 at 125%) 94/135, 1067×667 (1280×800 at 120% zoom) 82/111, 1180×820 136/179. 931×698 (1024×768 at 110% zoom) and everything narrower stack. The first review found that between 780 and 1000 px landscape the heading and paragraph overlapped the car (−14 px at 931×698; this predated the branch), hence the stacking and the 1024–1279 adjustments above.
- **The height-sync script.** No timers or polling (no setInterval, setTimeout or requestAnimationFrame). One ResizeObserver on Daily plus one media-query listener. It writes the card's min-height once on load, never while idle (0 writes in 3 s), and once per breakpoint change on resize (1440→1200→1440→900→1440: 0, 0, 1, 1). The card is not observed, so it cannot loop. Cumulative layout shift over load, scroll and resizing: 0.0001.
- **Larger text.** With the card's text enlarged, the card grew to 239 px (Daily 178) with nothing outside it: min-height, not height.
- **Requests.** No request for the removed card image; one `/api/referrals/program` when the card comes near; none on Austin ⇄ Dallas (browser test).

## Hero measurements (`before/measurements.txt`, `after/measurements.txt`)
| Screen | Before: heading vs car | Before: photo | After: heading vs car | After: photo |
|---|---|---|---|---|
| 1280×800 | covers it by 70 px | 0.83×, 78% shown | 94 px clear | 0.65×, whole |
| 1440×900 | covers it by 98 px | 0.94×, 70% shown | 154 px clear | 0.65×, whole |
| 1512×982 | covers it by 104 px | 0.98×, 69% shown | 163 px clear | 0.68×, whole |
| 1920×1080 | covers it by 136 px | 1.25×, 55% shown | 287 px clear | 0.68×, whole |
| 2560×1440 | covers it by 188 px | 1.67×, 41% shown, car cut | 148 px clear | 0.84×, whole |
| 3440×1440 | covers it by 258 px | 2.24×, 31% shown, car cut | 148 px clear | 0.84×, whole |
| 1024×768 | covers it by 32 px | 0.67× | 61 px clear (paragraph 101 px) | 0.61×, 95% shown, whole car |
| 820×1180 portrait | covers it by 87 px | 0.68× | stacked: photo above text | whole |
| 931×698 (1024×768 at 110% zoom) | (not measured) | | stacked: photo above text | whole |
| 844×390 landscape | (not measured) | | stacked: photo above text, 72% of the screen tall | whole |

## Tests (local fixtures only; run one after another)
- `tests/e2e/referral-hero-browser.mjs`: 80 of 80 pass: now also the rest of the hero text, the car on screen, sizes around 1024×768 and zoom equivalents, and the stacked 931×698 and 844×390.
- `tests/e2e/referral-design-browser.mjs`: 144 of 144 pass. It was 129; light-theme contrast (at least 4.5:1) and scope checks were added, and its homepage checks were updated for the new placement and the removed image.
  - New: no program request before the card is near; exactly one card; directly after Service Zones and outside it; nothing left by Daily; no image; the gold image not requested; below Service Zones at every swept size.
  - Austin ⇄ Dallas: the zone switches and the card stays, with one program request.
- `tests/e2e/referral-moderation-browser.mjs`: 55 of 55 pass.
- `tests/*.test.mjs`: 115 of 115 pass, including the Daily, responsive navigation and homepage tests.
- The two known Social browser test failures (`docs/verification/referral-moderation/README.md`) are not part of this task.

## Screenshots (WebP)
- **Referrals hero.** `before/hero-*` and `after/hero-*` at 1280, 1440, 1512, 1920, 2560, 3440, 1024, 820 portrait and 390. `after/` adds 1024×1366 portrait and 844×390 landscape.
- **Empty state.** `after/empty-*` at 1440, 390 and 320, and in the light theme.
- **Homepage.** `before/homepage/` and `after/homepage/`.
  - `home-daily-*` shows the Daily area: before, with the card under it; after, Daily alone.
  - `home-zones-*` shows Service Zones through the card.
  - Sizes: 1280, 1440, 1920, 3440, 1024, 768, 820 and 390, plus light theme at 1440 and 390 (after).

## Notes
- In light theme the card's gold labels use the site's `--gold-ink` (#FAE030), as the Fleet Growth label and the previous card did. It is a light gold on white, and the same everywhere on the site.
- In the 1024–1279 px landscape band 5% of the photo (street to the right of the car's rear) is off screen, so the car's text clearance holds at those widths.
