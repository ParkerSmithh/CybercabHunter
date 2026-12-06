# Tesla Robotaxi referral program: research (verified 2026-12-05)

**Bottom line: Tesla has not launched or announced a Robotaxi rider referral program.** Everything known comes from decompiled app code and community screenshots. CybercabHunter's referral page therefore launches in "Awaiting official launch" mode, with submissions disabled and every program detail shown as "Not confirmed by Tesla."

## Evidence levels
- **Official:** stated by Tesla (tesla.com, Tesla support, the Robotaxi app's own terms, official Tesla or Robotaxi accounts).
- **Reported:** a credible outlet describing something it observed (a screenshot, a test ride).
- **App code:** found by decompiling the app. Features found this way may never ship.
- **Speculation:** guesses, including ours.

## Sources

| Source | Published | Type | What it says |
|---|---|---|---|
| [Drive Tesla: "Tesla Robotaxi App Hints at Referral Program With Ride Credits"](https://driveteslacanada.ca/news/tesla-robotaxi-referral-program-ride-credits/) (Matt Wilson) | 2026-09-08 | App code | A decompile of Robotaxi app **26.8.0** by @Tesla_App_iOS has a "Refer and Earn" system. The code "doesn't reveal their value, what they can be redeemed for, or what a rider would need to do to earn them." "These features aren't guaranteed to launch." |
| [Latest EV News: "Tesla Robotaxi Could Offer Ride Credits for Referrals"](https://www.latestevnews.com/articles/tesla-robotaxi-could-offer-ride-credits-for-referrals) | 2026-09-13 | App code + speculation | Same 26.8.0 finding; "no details or launch date have been confirmed"; guesses rewards might follow a referred rider's first paid ride (its own speculation). |
| [Robotaxi Radar on X](https://x.com/RobotaxiRadar/status/2115401321801003075) | about 2026-10-27 | App code (second-hand) | Per search-result text only (the post itself could not be loaded): app **26.10.6** applies referral credit automatically when someone installs from the referrer's **link**, uses **device matching** against reinstall abuse, and shows an animated coin. Not verified by us. |
| [Basenor: "Tesla Robotaxi UI: 5 Details That Matter"](https://www.basenor.com/blogs/news/tesla-robotaxi-ui-5-details-that-matter) | not read | App code (second-hand) | Could not be loaded; search text ties the referral code to 26.10.6 and device fingerprint matching. Not verified. |
| [Drive Tesla: owner cars and FSD referrals](https://driveteslacanada.ca/news/tesla-robotaxi-app-code-owner-cars-fsd-referrals/) (Darryn John) | 2026-10-22 | App code | Tesla app **4.62.0** has a separate **FSD** referral tab (a free year of FSD after several referrals). Not a Robotaxi ride referral. |
| [Drive Tesla: "Tesla Robotaxi App Now Offers New Riders Their First Ride Free"](https://driveteslacanada.ca/news/tesla-robotaxi-free-first-ride-new-users/) | 2026-10-29 | Reported (screenshot) | "First ride on us" at $0.00 for new riders. "Tesla has not officially announced the promotion." Unknown: maximum value, expiry, markets. **A first-ride promotion, not a referral.** |
| [Not a Tesla App: "Tesla Offers Free Robotaxi Rides for First-Time Riders"](https://www.notateslaapp.com/news/4917/tesla-offers-free-robotaxi-rides-for-first-time-riders) (Nehal Malik) | 2026-10-29 | Reported (testing) | The first-ride offer was seen in Houston and Dallas and "doesn't appear to be live in Austin." "No word yet on whether the free ride comes with any terms." |
| [tesla.com/referral](https://www.tesla.com/referral), [tesla.com/support/fsd/refer](https://www.tesla.com/support/fsd/refer) | — | Official (not readable) | Tesla's vehicle/energy and FSD referral programs. Both refused automated reads (HTTP 403); neither is known to cover Robotaxi rides. |

Not found: any Robotaxi app release note, Tesla support page or official Tesla/Robotaxi X post announcing a rider referral program, and no Reddit thread with confirmed terms.

## The fifteen questions

| # | Question | Status |
|---|---|---|
| 1 | Official launch date | Not announced. |
| 2 | Referrer reward | Unknown (code shows "credits", no value). |
| 3 | New-rider reward | Unknown for referrals. Separately, a "First ride on us" promotion was reported (Houston, Dallas). |
| 4 | Code and link format | Unknown. App code reportedly uses a **link** with automatic credit; whether a typed code exists is unknown. No domain known. |
| 5 | Monthly or lifetime limits | Unknown. |
| 6 | Credit expiration | Unknown. |
| 7 | First-ride requirements | Unknown (one outlet speculates). |
| 8 | Supported cities | Unknown for referrals. |
| 9 | Tesla owner benefits | Unknown for Robotaxi; owners have separate vehicle/FSD referral programs. |
| 10 | Public promotion permitted | Unknown; no terms published. |
| 11 | Permanent link or code per user | Unknown (the owner's working assumption, not confirmed). |
| 12 | Allowance resets periodically | Unknown. |
| 13 | Replacement links after a limit | Unknown. |
| 14 | Do links expire | Unknown. |
| 15 | Authorized way to verify uses or redemptions | None known. CybercabHunter must not claim redemptions. |

## What this means for CybercabHunter
- Keep the program status at **Awaiting official launch** and submissions **off** until Tesla publishes terms and the owner approves.
- Leave allowed referral domains **empty** until Tesla's real link domain is seen in the app or its terms; links are refused until then.
- The code format is a configurable pattern; the default only rejects obviously unsafe input.
- Show rewards, limits, cities, reset rules and expiration as "Not confirmed by Tesla" until an official source exists; the settings store a source link and a last-verified date for each update.
- If Tesla turns out to use one permanent link per rider with a resetting allowance, nothing has to change: a CybercabHunter listing has no monthly expiry.

## Unresolved questions to watch
Launch date and markets; whether there is a typed code or only a link; the link domain (and whether it is a third-party deep-link service); reward values for each side; any cap, reset period or expiry; whether public posting of links is allowed by Tesla's terms; whether a replaced link invalidates the old one.

Monitoring is out of scope for the production site: no scraping or scheduled research job is part of this feature.
