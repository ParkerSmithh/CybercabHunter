import XCTest

/// Phase 7 acceptance: the website's remaining pages, natively. Simulation,
/// News and the Texas DMV roster read the live site (read only); the signed-in
/// screens (Rider data, Gmail, Tesla) use the isolated test Worker.
@MainActor
final class Phase7UITests: XCTestCase {
    static let server = "http://127.0.0.1:8799"
    override func setUp() { continueAfterFailure = false }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }
    private func reveal(_ e: XCUIElement, in app: XCUIApplication, swipes: Int = 10) {
        var n = 0
        while !(e.exists && e.isHittable) && n < swipes { app.swipeUp(velocity: .slow); n += 1 }
    }
    private func openHomeLink(_ app: XCUIApplication, _ id: String) {
        let card = app.buttons[id]
        XCTAssertTrue(app.scrollViews.firstMatch.waitForExistence(timeout: 20))
        reveal(card, in: app)
        XCTAssertTrue(card.waitForExistence(timeout: 10), id)
        card.tap()
    }

    func testHomeNavigationAndBack() throws {
        let app = XCUIApplication.forTests()
        app.launch()
        XCTAssertTrue(app.buttons["homeViewNews"].waitForExistence(timeout: 20))
        XCTAssertTrue(app.buttons["homeReferral"].isHittable)
        XCTAssertEqual(app.buttons["homeViewNews"].label, "View News")
        XCTAssertEqual(app.buttons["homeReferral"].label, "Referral")
        XCTAssertFalse(app.buttons["exploreDMV"].exists)
        for title in ["Home", "Zones", "Cars", "Sightings", "Community"] {
            XCTAssertTrue(app.tabBars.buttons[title].exists)
        }
        shot(app, "home-navigation")
        for (id, title) in [("homeViewNews", "newsTitle"), ("homeReferral", "referralStatus"), ("homeSimulation", "roiTitle")] {
            openHomeLink(app, id)
            XCTAssertTrue(app.staticTexts[title].waitForExistence(timeout: 10) || app.descendants(matching: .any)[title].waitForExistence(timeout: 5))
            XCTAssertEqual(app.webViews.count, 0)
            app.navigationBars.buttons.element(boundBy: 0).tap()
            XCTAssertTrue(app.buttons["homeViewNews"].waitForExistence(timeout: 10))
        }
        openHomeLink(app, "dmvEveryVin")
        XCTAssertTrue(app.staticTexts["dmvTitle"].waitForExistence(timeout: 10))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(app.buttons["dmvEveryVin"].waitForExistence(timeout: 10))
    }

    // MARK: Simulation

    func testSimulationROIAndFleetEta() throws {
        let app = XCUIApplication.forTests()
        app.launch()
        openHomeLink(app, "homeSimulation")
        XCTAssertTrue(app.staticTexts["roiTitle"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.navigationBars.firstMatch.staticTexts["Simulation"].exists, "no redundant title")
        shot(app, "p7-roi")
        // The simulator (FleetROI2View): 10 Cybercabs at the defaults and the five fixed values.
        let ten = app.buttons["roi2Preset-10"]
        reveal(ten, in: app, swipes: 15)
        ten.tap()
        let results = app.descendants(matching: .any)["roi2Metrics"]
        reveal(results, in: app)
        func shown(_ text: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", text, text)).firstMatch }
        XCTAssertTrue(shown("$51,840").waitForExistence(timeout: 5), "gross revenue for 10 cabs: 16 rides × 30 days × 90% × $12 × 10")
        XCTAssertTrue(shown("$30,438").exists, "operating profit: 10 × ($5,184 − 25% Tesla share − $84.24 charging − $300 − $250 − $60 − $150)")
        XCTAssertFalse(app.descendants(matching: .any)["roiResults"].exists, "the old quick calculator is gone")
        app.segmentedControls["roi2Segments"].buttons["Timeline"].tap()
        let chart = app.descendants(matching: .any)["roi2Timeline"]
        reveal(chart, in: app)
        shot(app, "p7-roi-results")

        // Fleet ETA: Austin, then Dallas (each its own numbers).
        var up = 0
        while !app.buttons["simTab-eta"].isHittable && up < 45 { app.swipeDown(velocity: .fast); up += 1 }
        app.buttons["simTab-eta"].tap()
        XCTAssertTrue(app.staticTexts["etaTitle"].waitForExistence(timeout: 10))
        let cyCard = app.otherElements["etaCard-cybercab"]
        XCTAssertTrue(cyCard.waitForExistence(timeout: 20), "the Cybercab card (live estimates)")
        let fare = app.staticTexts["etaFare-cybercab"]
        XCTAssertTrue(fare.label.hasPrefix("$") || fare.label == "Insufficient data", "a range or no number, never a guess: \(fare.label)")
        XCTAssertTrue(app.staticTexts["etaAssumed"].label.contains("not a Tesla label"))
        shot(app, "p7-eta-austin")
        reveal(cyCard, in: app)
        shot(app, "p7-eta-austin-cards")
        app.buttons["scenario-busy"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["etaAssumed"].label.hasPrefix("Showing Busy") || app.staticTexts["etaAssumed"].label.contains("Busy"))
        for _ in 0..<12 { app.swipeDown(velocity: .fast) }
        app.otherElements["etaCityPicker"].buttons["Dallas"].tap()
        let dalCard = app.otherElements["etaCard-cybercab"]
        XCTAssertTrue(dalCard.waitForExistence(timeout: 20))
        let dalFare = app.staticTexts["etaFare-cybercab"]
        XCTAssertTrue(dalFare.label.hasPrefix("$") || dalFare.label == "Insufficient data")
        XCTAssertFalse(app.staticTexts["etaFleetLine"].exists, "the registry count line is Austin's only")
        reveal(dalCard, in: app)
        shot(app, "p7-eta-dallas")
        app.segmentedControls["etaSegments"].buttons["Method"].tap()   // how it's estimated: under Method
        let method = app.descendants(matching: .any)["etaMethod"]
        reveal(method, in: app)
        XCTAssertTrue(method.exists)
        XCTAssertEqual(app.webViews.count, 0)
    }

    // MARK: News

    func testNewsFeedFiltersSearchAndOpensTheArticle() throws {
        let app = XCUIApplication.forTests()
        app.launch()
        openHomeLink(app, "homeViewNews")
        XCTAssertTrue(app.staticTexts["newsTitle"].waitForExistence(timeout: 10))
        let story = app.otherElements["newsStory"].firstMatch
        XCTAssertTrue(story.waitForExistence(timeout: 20), "live headlines")
        let stats = app.descendants(matching: .any)["newsStats"]
        expectation(for: NSPredicate(format: "NOT (label CONTAINS '—')"), evaluatedWith: stats)
        waitForExpectations(timeout: 30)
        shot(app, "p7-news")
        // Major only: every card is Major.
        let major = app.buttons["newsFilter-major"]
        reveal(major, in: app)
        major.tap()
        sleep(3)
        let majors = app.otherElements.matching(identifier: "newsStory")
        if majors.count > 0 { XCTAssertTrue(majors.firstMatch.staticTexts["MAJOR"].exists, "Major only lists Major stories") }
        else { XCTAssertTrue(app.descendants(matching: .any)["newsEmpty"].exists) }
        app.buttons["newsFilter-all"].tap()
        // Search with no match: the site's empty message.
        let search = app.textFields["newsSearch"]
        search.tap()
        search.typeText("zzqqxxnomatch")
        XCTAssertTrue(app.descendants(matching: .any)["newsEmpty"].waitForExistence(timeout: 15), "No stories match.")
        shot(app, "p7-news-empty-search")
        search.buttons.firstMatch.exists ? search.buttons.firstMatch.tap() : app.buttons["Clear search"].tap()
        XCTAssertTrue(app.otherElements["newsStory"].firstMatch.waitForExistence(timeout: 20))
        // Opening a story shows the publisher's own page (Safari's in-app viewer, not a web view of ours).
        app.otherElements["newsStory"].firstMatch.buttons.firstMatch.tap()
        let done = app.buttons["Done"].firstMatch
        XCTAssertTrue(done.waitForExistence(timeout: 15) || app.buttons["Close"].firstMatch.waitForExistence(timeout: 5), "the original article opened")
        shot(app, "p7-news-article")
    }

    // Texas DMV: DMVTrackerUITests (the local dev server; the tracker's endpoints aren't live yet).
}
