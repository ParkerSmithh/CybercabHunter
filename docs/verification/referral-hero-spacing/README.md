# Referrals hero: spacing refinement, verification (2026-12-07)

Branch `claude/referral-hero-spacing-refinement`, from main `d090d82`. Website only: `public/css/referrals.css`, and the stylesheet's version in `public/referrals.html` (v4 → v5). The 1024–1279 px landscape layout, every layout under 1024 px, the homepage, the light-theme colours and moderation are unchanged.

## What changed (1280 px and wider)
- **The photo is placed by its car, not by the screen edge.** `--ref-car-x` is where the Cybercab's nose goes:
  - the text column's left edge;
  - plus the heading's width, which is 5.43 em of its own font size (measured 5.427 at every size);
  - plus 56 px.

  The photo's left edge is 42% of its width before that point, which is where the nose sits in the file. Its scale is unchanged, because it still takes the hero's height.
- **Left fade:** a longer, eased fade (0 → 39% of the photo), so the photo's dark street shows faintly behind the heading.
- **Darkening behind the text** now follows `--ref-car-x`: strong behind the text, clear by the car's nose. Before, it was tied to the screen centre and dimmed the car's front.
- **Right edge:** now that the photo ends before the screen edge, it fades from 90% of its width. The car's rear tip, at 93.5%, stays about 80% opaque; the approved ultrawide version faded from 86%. Behind it, `.ref-hero::before` is the same file, heavily blurred, darkened and stretched to the right. The street lights trail off softly instead of stopping at a line.
  - There's no extra download: from 1280 px the page already loads `robotaxi-night-1600.webp`.
- **Heading size:** the heading's font size is now the custom property `--ref-title-fs` (same value), so the placement follows it. Short landscape screens change the property, not the heading rule.

## Measurements (`before/measurements.txt`, `after/measurements.txt`)
| Screen | Heading → car, before | After | Photo scale (unchanged) | Whole car |
|---|---|---|---|---|
| 1280×800 | 94 px | 56 px | 0.65× | yes |
| 1440×900 | 155 px | 56 px | 0.65× | yes |
| 1512×982 | 164 px | 56 px | 0.68× | yes |
| 1728×1117 | 272 px | 56 px | 0.68× | yes |
| 1920×1080 | 288 px | 56 px | 0.68× | yes |
| 2560×1440 | 148 px | 55 px | 0.84× | yes |
| 3440×1440 | 148 px | 55 px | 0.84× | yes |

Other hero text (eyebrow, paragraph, status, buttons) clears the car by 105–120 px. The whole photo is shown and nothing scrolls sideways at any size.

`after/other-sizes.txt`:
- **1024–1279 px, unchanged:** 1024×768 61 px, 1093×614 94 px, 1180×820 136 px.
- **Zoom and scaling sizes:** 1366×768, 1309×818 (1440×900 at 110%), 1600×1000 (90%) and 2293×960 (3440×1440 at 150%) are all 56 px.
- **Still stacked:** 931×698, 820×1180, 844×390 and 390×844, with the whole car.

## Tests (local fixtures, run one after another)
- `tests/e2e/referral-hero-browser.mjs`: 95 of 95. From 1280 px it now checks a 40–70 px gap instead of "at least 60 px". It adds 1366×768, 1309×818 and 1600×1000.
- `tests/e2e/referral-design-browser.mjs`: 144 of 144. `tests/e2e/referral-moderation-browser.mjs`: 55 of 55. `tests/*.test.mjs`: 129 of 129.

## Screenshots
`before/hero-*.webp` (live main `d090d82`) and `after/hero-*.webp` at 1280×800, 1440×900, 1512×982, 1728×1117, 1920×1080, 2560×1440 and 3440×1440.
