import XCTest

extension XCTestCase {
    /// Scrolls Home until the link is on screen and taps it (Referral, View News,
    /// Fleet simulation in the panel below the hero).
    func tapHomeLink(_ app: XCUIApplication, _ id: String, swipes: Int = 12) {
        let link = app.buttons[id]
        XCTAssertTrue(app.scrollViews.firstMatch.waitForExistence(timeout: 20))
        var n = 0
        while !(link.exists && link.isHittable) && n < swipes { app.swipeUp(velocity: .slow); n += 1 }
        XCTAssertTrue(link.waitForExistence(timeout: 10), id)
        link.tap()
    }
}
