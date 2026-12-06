# iOS build 19: verification (2026-12-05)

Branch `claude/ios-build-19-preparation`, base `main` `64c9cf3`. Build number 19 (the 10 `CURRENT_PROJECT_VERSION`
lines). Info.plist, the icon, signing and the zone coordinates are unchanged (Austin 689 mi², Dallas 150 mi²).
iOS only: no website, Worker, backend or migration file is changed.

## Scope (revised by the owner on 2026-12-05)

- Austin and Dallas geofence framing, camera initialization and city switching after a manual pan
  (`ZoneMapView.swift`, `ZonesView.swift`).
- Home: Explore restored exactly as on `main`. The native referral feature is removed; referrals are website-only.
  Fleet History and Fare History become 44 pt chips (`TrackerExplorePanel.swift`).

## Framing change

Build 18 called `setVisibleMapRect(edgePadding:)` with the top and bottom padding reduced by the map's safe area. It
assumed MapKit adds the safe area back, and it used fixed control heights. Nothing checked the result. The physical
iPhone (iOS 27.2.1, no matching simulator) showed clipped zones, while the iOS 27.0 simulator did not. The likely cause
is this open-loop dependence on MapKit's safe-area handling. It can't be reproduced locally.

Build 19:
- Measures the clear area between the city picker and the bottom controls.
- Fits the whole zone into it in plain view points: 16 pt gap, 68 pt on the right for the button column.
- Reads back where the polygon actually landed and corrects up to 3 times.
- Reframes when the map size or controls change.
- Keeps a manual pan or zoom until the rider picks a city again.

## Results: targeted run, iPhone 16 Pro simulator (owner's shortened plan)

Logs, measurements and screenshots: `after/targeted-16pro/`.

| Step | Result |
|---|---|
| Full unit suite | 371 Swift Testing (61 suites) + 8 XCTest, 0 failed |
| ZoneFramingUITests (3 tests) | 3 passed, 16 of 16 framings CLEAR |
| HomeLayoutUITests, largest text | passed |
| HomeLayoutUITests, default text (earlier, after the referral removal) | passed (`after/no-referral-check/`) |
| Zones and Home UI (ZonesUITests, ZonesStyle, ZonesReplayCity, ZoneSearch, HomeHeight) | 7 passed, 3 failed, all pre-existing on `main` |

Framing (clear space from the zone outline, in pt):
- Austin: top/bottom 27.5, left 16, right 68.
- Dallas: top/bottom 59.0, left 16, right 68.
- Nothing lies under the map buttons on any path. Paths covered:
  - First open, Austin↔Dallas switching, returning to Zones from another tab.
  - Back from the background, after rotation, and the largest text size.
  - Switching to Dallas and back to Austin after a manual pan.

Manual pan: the drag moved the zone 152 pt, and the view was kept to 0.0 pt after the background and a tab switch.

Home (16 Pro):

| | Before (build 18 code, Referral + Fleet Simulation row) | After |
|---|---|---|
| Hero-to-stats gap, default text | 361.7 pt | 322.7 pt |
| History links, default text | 125×20, 119×20 | 128×44, 122×44 side by side |
| Hero-to-stats gap, largest text | 661.3 pt | 609.3 pt |
| History links, largest text | 264×43, 250×43 | 338×46 each |
| Explore | (replaced by Referral) | 73×44 beside View News (145×44 at largest text); opens Fleet Simulation |

Failures, all on the recorded `main` list (`docs/verification/robotaxi-referral-platform/README.md`,
`docs/verification/austin-zone-expansion/2026-12/README.md`):
- `ZonesReplayCityUITests.testDallasHoldsForTheSessionAndAFreshLaunchIsAustin`: the app keeps the last city between
  launches; the test expects Austin.
- `ZonesStyleUITests.testZonesMarkersClustersAndControls`: "Cybercab markers".
- `ZonesUITests.testZonesHeatmapAndReplayAreNative`: "sightings landed during playback".

## Earlier measurements

- SE (fixed code, first pass): all framings top/bottom 16.0 pt, CLEAR.
- Old code: SE, 16 Pro and 17e normal paths were CLEAR on the simulator (`before/`).

## Not run (owner's decisions)

- Old-code baseline on the 18 Pro, Duo and SE second pass; the 18 Pro Max never ran (disk).
- The baseline pan rows and the 17e first-open row are invalid: the test labelled the expected city, not the one
  shown. The test was fixed before the runs above.
- The five-simulator fixed-version run was stopped when referrals were dropped (partial: `after/halted-pass-2-with-referral/`).
- The full UI regression suite and the other simulators were skipped: the targeted tests showed no new failure.

## Physical iPhone: RESOLVED (2026-12-05)

- Build 19 (0.1, Debug, owner's signing) was installed over the existing app on the owner's iPhone 16 Pro
  (iOS 27.2.1). It was not uninstalled, so app data was kept. It was not launched or captured from the Mac.
- It was built from this branch with the owner's local CybercabAppIcon, Info.plist and project file copied in.
  Checked before install:
  - CFBundleVersion 19 for the app and both extensions.
  - Icon CybercabAppIcon; location, camera and Live Activities keys present.
  - No referral code.
- The owner ran eight checks on the device and reported all eight passed. Both the Austin and Dallas geofences are
  fully visible, and the other functionality tested works. The physical-device framing issue for both cities is
  resolved.

## Finding: the phone was not running build 18

Before the build 19 install, the iPhone reported bundle version 9, not 18. Build 18 was installed on 2026-12-03 and
reported 0.1 (18) then. It was later replaced, most likely by a run from Xcode in the owner's main checkout
(`claude/city-framework`, base `1fb1d0d`, `CURRENT_PROJECT_VERSION = 9`). That code predates the build 17 and 18
framing work, so the failed "build 18" device check probably ran that older code. The build 19 framing changes
(measured clear area, read-back correction) stay: they remove the dependence on MapKit's safe-area handling either way.
