# Responsive navigation fix (Dec 2026, website only)

## Root cause
Below 1024 CSS px the header tabs were hidden and only a bar fixed to the window's bottom edge replaced them. At 125% display scaling the reported window is about 1,022 CSS px wide, and it runs behind the Windows taskbar, which covered the bar: in the screenshot only the bar's border and first 7 px of background are visible (rows 1013–1019, `#0d0f10`). No width had neither control, but any desktop window under 1024 CSS px depended on its bottom edge. The switch used viewport width only (no device detection). Browser zoom and display scaling both shrink the CSS width, so they trigger it sooner.

`before-owner-window-taskbar-over-bottom.jpg` simulates it: the old page at 1022 px with its bottom 56 px cut off.

## Now (`public/css/site-nav.css`, `initSiteMenu` in `public/js/main.js`)
Exactly one control shows:

| Control | When |
|---|---|
| Header tabs | 744 px and wider; unchanged from 1024, and spacing, logo and text shrink from 1023 to 744 |
| Menu button | 400–743 px with a mouse or trackpad; 640–743 px on tablets |
| Bottom bar | Touch under 640 px; touch under 500 px tall and 1024 px wide (phones on their side); any window under 400 px |

Without the bottom bar, pages drop the space kept for it, and the Zones and Replay maps use it.

## Results
- Website suite: 115 files, 6,501 checks, 0 failed (new: `tests/responsive-nav.test.mjs`, 35 checks; it evaluates every width from 240 to 2600 px, mouse and touch).
- Sweep: 16 pages × 38 widths (the requested ones and both sides of each breakpoint) × signed out, signed in, moderator × mouse and touch: 5,472 of 5,472 in Chromium, WebKit and Brave. One control, six links, nothing overlapping or clipped.
- Behavior (Chromium, WebKit, Brave): open, Escape with focus return, click outside, arrow keys, resize, 20 switches without reload, underline position, link, zoom 80–150%. In WebKit, Tab skips links (Safari's default); arrow keys work.
- Signed-in (mocked account reply): account drawer, Submit and menu at eight sizes, Chromium and WebKit.
- Maps: Austin and Dallas on Zones and Replay at nine sizes, 36 of 36 clear.
- Against `main`: measured positions identical on phones and at 1024 px and wider (11 pages at seven sizes, and five pages at desktop widths).

## Not tested
- Firefox: the test build wouldn't start on this Mac.
- Windows itself and Safari itself; WebKit and the same window sizes stand in.
- `moderation`, `import-receipt`, `privacy` and `signin` have their own headers without these tabs, as before.
- Error text in the screenshots is expected: they were taken without the API.
