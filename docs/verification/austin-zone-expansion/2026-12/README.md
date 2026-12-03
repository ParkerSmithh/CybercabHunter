# Austin service zone expansion (Dec 2026)

The boundary is **reconstructed from one map image, not official coordinates**. No official coordinates, GeoJSON or Tesla area figure was found.

| | Area | Vertices |
|---|---|---|
| Previous zone (Nov 2026) | 440.0 mi² measured | 31 |
| **New zone, as traced** | **687.9 mi²** | 29 |
| New zone, as reported and shown | 689 mi² (0.16% above the trace) | |

Shown figures: 440 → 689 (+249, about +56.6%). Dallas unchanged at 148; together 837. Press reports say about 690 mi². The 689 was supplied by the owner; it wasn't derived here, and the polygon wasn't stretched to reach it.

## Method
1. **First calibration:** the image's white "old geofence" line was fitted to the code's previous polygon (line centre to line: mean 0.64 px, about 15 m; max 2.4 px; 24 m per pixel).
2. **Landmark check:** OpenStreetMap motorways and trunk roads, projected with that fit, landed within about 25 m in the south but 76–87 m off in the new north, which the old polygon doesn't reach.
3. **Second calibration:** an affine fit to the roads drawn in the image. Fitted on half the road segments and tested on the other half: 0–12 m left in the north, northwest, northeast, far north and south. (The halves share highways, so this isn't fully independent.) The whole outline measured this way is 689.0 mi².
4. **New corners:** each blue edge is a least-squares line through the blue line's centre (mean 0.06–0.2 px); neighbouring edges were intersected, then converted with the road calibration.
5. **Southern part:** the previous polygon's 16 vertices from the west junction (−97.885771, 30.338962) round to the east junction (−97.479603, 30.368874), unchanged. That's why the polygon is 687.9: the old vertices sit about 50–60 m from the road calibration at the junctions.

## Accuracy
- New edges: roughly 25–50 m, up to about 100 m next to the junctions. Area: about ±3 mi².
- Only as accurate as the image; a real geofence may follow streets more closely.

## Cameras
70 Austin cameras: 69 inside before, 70 inside now. Changed: 220, FM 620 RD / ANDERSON MILL RD. No camera code filters by this polygon, and no camera configuration changed.

## Classification
Inside now: Round Rock, Cedar Park City Hall, Pflugerville, Dell Diamond. Outside: Georgetown Square (3.8 km), Leander Station (about 380 m), Hutto (2.5 km), Taylor, Liberty Hill, Lakeway, Elgin, Buda.

## Files
`before-*` / `after-*`: website and iOS. `after-web-zones-north-zoom11` and `-zoom8`: other zoom levels. `validation-final-polygon-on-reference.png`: the final polygon over the reference. The Nov 2026 expansion is in the parent folder.

## Map framing (added before release)

The default view now shows the whole zone with no control over any of it; the
polygon is unchanged. Files named `framed-*` show the result; `after-*` are
from before this fix (some show the southern tip behind the controls).

- Website: `js/zone-frame.js` picks the largest clear view from the controls'
  measured positions (Zones and Replay; load, resize and rotation, unless the
  view was moved). Measured in Chrome and WebKit: desktop 1280 to 1920, tablet,
  and five phone sizes in portrait and landscape, loaded and rotated. No zone
  point off the map or under a control.
- iOS: the map was framed before it had a size, and MapKit's own safe-area
  margin moved it (about 41 pt measured on an iPhone 16 Pro). It is now framed
  once laid out, with that margin taken off, and the farthest zoom-out went
  from 250 km to 400 km because 250 km was too close for the whole zone.
  Checked on iPhone SE (3rd gen), 17e, 16 Pro, 18 Pro Max and Duo simulators,
  Austin and Dallas. The app is portrait only. `ZoneFramingTests` covers the
  four rectangular sizes.
- Dallas is framed by the same code. Its polygon is unchanged.

## Wording

Both minimaps say "Estimated service zone"; the Zones panels, the Home notes and
Siri say the boundary and area are reconstructed from Tesla's map, not official
coordinates or figures.

## Final tests (2026-12-02)

- Website: 114 files, 6,464 checks, 0 failed.
- iOS unit: 377 passed, 1 failed: SiriAITests.entitiesResolveThroughTheCachedPublicAPI,
  intermittent (passed 3 of 3 alone). LocationTests.timeoutAndUnavailable failed in
  two earlier runs and passed in this one and 3 of 3 alone: intermittent too.
- iOS UI (15 map, navigation and Siri classes, not the full suite): 40 passed,
  9 failed, the same nine as before the framing change: FacilitiesUITests,
  FollowingMapUITests, KeyboardZonesUITests, NavigationUITests, SiriUITests,
  SystemControlsUITests, ZoneSearchUITests, ZonesReplayCityUITests (known), and
  ZonesUITests.testZonesHeatmapAndReplayAreNative (fails on unmodified main too).
