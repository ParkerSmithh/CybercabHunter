# Dallas boundary accuracy check (Dec 2026)

The first part is the investigation that found the drift; "deployed" there means the Nov 2026 polygon. The owner then approved correcting the whole outline: see "Correction applied" at the end. Both polygons are estimates reconstructed from Tesla's maps, not official coordinates.

## Finding
The deployed Dallas polygon has geographic drift. The original calibration used the pre-2026-11 polygon, whose own corners are off by 16–119 m, and that error carried into the new edges. Calibrating both reference images on OpenStreetMap motorways and trunk roads shows the new corners off by **59–119 m** (two-image range). The two images, calibrated separately, agree with each other within **2–13 m**.

| Corner (deployed) | Move, image 1 | Move, image 2 | Images differ |
|---|---|---|---|
| −96.89899, 32.82199 | 71 m | 70 m | 2 m |
| −96.87550, 32.84569 | 61 m | 59 m | 9 m |
| −96.87175, 32.85335 | 59 m | 60 m | 3 m |
| −96.90215, 32.95459 (NW) | 115 m | 119 m | 5 m |
| −96.85089, 32.95377 | 102 m | 103 m | 9 m |
| −96.84441, 32.95510 | 100 m | 105 m | 13 m |
| −96.71917, 32.95555 (NE) | 97 m | 106 m | 9 m |
| −96.70955, 32.88203 | 70 m | 68 m | 3 m |

Southern corners, from image 1's white line (image 2 doesn't show them): 66, 16, 110, 119, 66, 83 and 111 m from the east elbow round to the west corner.

## Roads, held out of the fit
Half the road segments fitted, half tested; they share some highways. Old calibration → road calibration.
- Image 1: north 61 → 0 m, south 45 → 0, west 33 → 0, east 29 → 0, NW 64 → 0, NE 65 → 0.
- Image 2: north 70 → 0 m, west 68 → 0, east 68 → 22, NW 86 → 0, NE 78 → 14.
- 0 m means below the test's half-pixel step (about 9 m).

Interchanges (image 1 / image 2): I-635 & I-35E 54 → 0 / 95 → 10 m; I-635 & DNT 65 → 0 / 80 → 0; I-635 & US 75 71 → 0 / 70 → 0; I-35E & Loop 12 33 → 0 / 83 → 0; SH 183 & Loop 12 49 → 0 / 80 → 0; I-30 & I-35E 45 → 9 m; I-30 & I-45 45 → 0 m. One exception: US 75 & Loop 12 went from 0 to 61 m in image 1, but reads 10 m both ways in image 2. The white notch line runs beside US 75 there in image 1, which may have misled that reading.

## Area
| Polygon | Area |
|---|---|
| Deployed | 147.9 mi² (shown as 148) |
| New edges corrected, southern corners kept (`proposed-ring-new-edges.json`) | 149.0 mi² |
| Whole outline by road calibration (`proposed-ring-whole-outline.json`) | 149.7 mi² |

Uncertainty: the road calibration is good to roughly 10–25 m at the drawn lines; image 1 is 18 m per pixel and image 2 is 19 m. The deployed boundary is typically 50–60 m and up to about 120 m from the drawn line. Area: deployed is about 1–2 mi² low against the drawn outline; corrected, about ±1 mi² before the map's own simplification. Press reports say about 150.

## Love Field
FAA airport reference point (via AirNav, marked "estimated"): 32.84594, −96.85088. Image 2's DAL icon is 167 m from it by roads (127 m by the old alignment). OurAirports lists a different point (32.84478, −96.84765). An icon is too loose to calibrate with, so it isn't evidence for or against the polygon.

## Is a correction needed?
A modest one is justified: about 50–60 m typically and up to about 120 m, outward in the north. It isn't urgent: it changes the area by about 0.8–1.2%. Recommended: the whole-outline version, since it corrects the south too. It would show about 150 mi² if rounded. Needs the owner's approval.

## Files
`before-*`: deployed ring (red) with OSM roads (cyan) on each image. `after-*`: the new-edges ring (green). `detail-*`: both rings, enlarged, at a northern corner. `cal.py`, `run.py`, `run2.py`: the scripts; they read local copies of the images and road data.

## Correction applied
`DALLAS_SERVICE_ZONE` is now `proposed-ring-whole-outline.json` (15 vertices), on the website and in the app. Measured 149.7 mi², shown as 150 (est.). It adds 1.80 mi² and removes less than 0.005; the boundary moves 57 m on average, 113 m at most.

Final ring against the drawn line's centre, by road calibration (`final-check.py`):

| Line | Mean | 95% | Max |
|---|---|---|---|
| Image 1, new edges | 8 m | 54 m | 80 m |
| Image 1, south (white line) | 8 m | 26 m | 56 m |
| Image 2, new edges | 9 m | 55 m | 83 m |

Eight of the nine new edges average 2–6 m (max 20 m). The larger values are all on the last east edge, down to the east elbow (mean about 40 m, up to 83 m): the new line is drawn outside the old one there, and the elbow follows the old (white) line like the rest of the south. Remaining uncertainty: roughly 10–50 m on most of the boundary and up to about 85 m beside the east elbow, plus whatever the map's own outline simplifies. Area about ±1 mi². The southern corners rest on image 1 alone.

Cameras: 42 of 50 Dallas cameras inside, the same as before. The nearest outside one, IH35E @ Raceway, is 64 m beyond the boundary, so it's within the uncertainty.

`cal.py`, `run.py` and `run2.py` expect the polygon as of `77ea9c7`.

## Tests (2026-12-03)
- Website: 114 files, 6,466 checks, 0 failed.
- iOS unit: 377 passed, 1 failed (LocationTests.timeoutAndUnavailable, intermittent; passes alone).
- iOS UI (15 classes, not the full suite): 39 passed, 10 failed. Nine as before.
  The tenth, RefinementUITests.testZonesMapIsFullScreenWithAlignedButtons, stopped at
  live search suggestions not loading; it passed in all three completed reruns (one more stalled on an overloaded machine).
- Web framing for Dallas (by link and by tap) and rotation: 44 of 44 clear in Chrome and
  in WebKit, after fixing Zones, which only remembered Austin's framing (live in 77ea9c7).

Re-run before release (2026-12-03): website 114 files, 6,466 checks, 0 failed; iOS unit 378
passed, 1 failed (LocationTests.timeoutAndUnavailable again); framing 88 of 88 clear in Chrome
and in WebKit (Dallas by link and tap, Austin, Dallas Replay; seven sizes, rotated). The UI
tests were not run again.
