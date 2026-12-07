# iOS Home: city information card removed (verification, 2026-12-07)

Branch `claude/ios-home-city-card-removal`, from main `c507781`. This is a native iOS change only, prepared as build 20. The website, Worker, database and Cloudflare are unchanged.

## Change
- **Card removed.** `HomeView.swift` no longer shows the city card. That card held:
  - the Austin / Dallas / All cities picker;
  - the city facts and the saved-facts timestamp;
  - the Fleet History and Fare History links.
- **Home order:** hero → View News / Explore → ALL CITIES · LIVE stats → Cybercab Daily → Service Zones → Fleet Growth → DMV → Sightings by state → Ride stats.
- **Fleet History and Fare History removed from the app entirely**, at the owner's request, with no replacement navigation.
  - Deleted: `Features/History/TrackerExplorePanel.swift` (the card) and `Features/History/TrackerHistoryView.swift` (the history screen and its response models).
  - In `PublicSnapshots.swift`, the `.fleet` and `.fares` sources and the `TrackerCityList`/`TrackerCityFacts` models are removed. `TrackerCity` (the shared saved city), `PublicSnapshotCache` and `.cities` (Home's per-city stats) are kept.
  - The two history decoding tests are removed from `DallasHistoryDecodingTests.swift`.
  - `DALLAS_FEATURES.md` is updated.
- **Explore still opens Fleet Simulation directly**, and `ExploreSection.swift` is unchanged.
- **Unchanged:** Fleet Growth, DMV, ride stats, Service Zones and Cybercab Daily.
- **Requests:** the app no longer requests `/api/cities`, `/api/fleet-history` or `/api/fare-history`. The website's history pages and the API are untouched.
- **Build number:** 20 (`CURRENT_PROJECT_VERSION`).

## Space recovered (View News bottom → stats, iPhone 18 Pro)

| | Before | After | Recovered |
|---|---|---|---|
| Default text | 322.7 pt | 65.3 pt | 257.4 pt |
| Largest accessibility text | 609.3 pt | 81.3 pt | 528.0 pt |

The iPhone 17e after-run gives the same gaps: 65.3 pt at default text and 81.3 pt at the largest size.

## Tests (simulators; test Worker on 127.0.0.1)
- **`HomeLayoutUITests`** (updated): passes on the iPhone 18 Pro and iPhone 17e, at default and largest text, on the final build. It checks that:
  - the card, its picker, the city facts and the history links are absent;
  - the stats sit under 120 pt below the hero buttons;
  - Explore opens Fleet Simulation.
- **Unit tests** (final build): 371 Swift Testing tests in 61 suites, plus 6 XCTest cases, all pass. Fleet Growth's domain and city rules are covered.
- **City selection** was checked on the earlier build of this branch, before the history removal. That code is unchanged since.
  - `ZoneFramingUITests` first-open switching passes.
  - A temporary UI test passed. It checked Cars → Dallas, Sightings following the saved city and switching both ways, the city persisting across relaunches, and Home having no card.
- **Unrelated failures**, which also fail on unchanged main `c507781`:
  - `CarsSearchUITests.testCarsFloatingSearchAndFilter`;
  - `SightingsAccountUITests.test1…`.
