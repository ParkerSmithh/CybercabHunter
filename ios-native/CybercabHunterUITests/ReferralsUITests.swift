import XCTest

/// Home's Referral button opens the native Referrals screen (no web view). Needs the
/// local test server: `node ios-native/scripts/community-test-server.mjs --serve 8799 --referrals`
/// (fictional listings only).
@MainActor
final class ReferralsUITests: XCTestCase {
    static let server = "http://127.0.0.1:8799"
    override func setUp() { continueAfterFailure = false }

    private func openReferrals(_ app: XCUIApplication) {
        let button = app.buttons["homeReferral"]
        XCTAssertTrue(button.waitForExistence(timeout: 20))
        XCTAssertEqual(button.label, "Referral")
        button.tap()
        XCTAssertTrue(app.descendants(matching: .any)["referralStatus"].waitForExistence(timeout: 15))
        XCTAssertEqual(app.webViews.count, 0, "native, not a web view")
    }
    /// The screen is a lazy list: scroll until the element exists and is on screen.
    private func reveal(_ e: XCUIElement, in app: XCUIApplication, swipes: Int = 8) -> XCUIElement {
        var n = 0
        while !(e.exists && e.isHittable) && n < swipes { app.swipeUp(velocity: .slow); n += 1 }
        return e
    }
    func testSignedOutSeesDirectoryAndSignInPrompt() throws {
        let app = XCUIApplication.forTests()
        app.launchArguments = ["-tab", "home", "-apiBase", Self.server]
        app.launch()
        saveShot(app, "ios-home-referral-button")
        openReferrals(app)
        XCTAssertTrue(reveal(app.buttons["referralSignIn"], in: app).waitForExistence(timeout: 10))
        saveShot(app, "ios-referrals-my-referral-signed-out")
        XCTAssertTrue(reveal(app.descendants(matching: .any)["referralCard"].firstMatch, in: app).waitForExistence(timeout: 10), "the shared directory")
        saveShot(app, "ios-referrals-signed-out")
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(app.buttons["homeReferral"].waitForExistence(timeout: 10), "back to Home")
        XCTAssertTrue(reveal(app.buttons["homeSimulation"], in: app).exists, "Simulation still reachable from Home")
    }

    func testPostEditAndDeleteMyReferral() throws {
        let app = XCUIApplication.forTests()
        app.launchArguments = ["-tab", "home", "-apiBase", Self.server, "-session", "s-alice"]
        app.launch()
        openReferrals(app)
        let post = reveal(app.buttons["referralPost"], in: app)
        XCTAssertTrue(post.waitForExistence(timeout: 10))
        post.tap()
        let code = app.textFields["referralFormCode"]
        XCTAssertTrue(code.waitForExistence(timeout: 5))
        code.tap(); code.typeText("ALICEIOS1")
        saveShot(app, "ios-referral-form")
        app.buttons["referralFormSubmit"].tap()
        let edit = reveal(app.buttons["referralEdit"], in: app)
        XCTAssertTrue(edit.waitForExistence(timeout: 10), "my listing with its actions")
        XCTAssertTrue(app.staticTexts["MY REFERRAL"].exists)
        saveShot(app, "ios-my-referral")
        edit.tap()
        let field = app.textFields["referralFormCode"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap(); field.clearAndType("ALICEIOS2")
        saveShot(app, "ios-referral-edit")
        app.buttons["referralFormSubmit"].tap()
        XCTAssertTrue(app.staticTexts["ALICEIOS2"].waitForExistence(timeout: 10) || app.descendants(matching: .any)["Referral code ALICEIOS2"].waitForExistence(timeout: 5), "edited in place")
        reveal(app.buttons["referralDelete"], in: app).tap()
        XCTAssertTrue(app.buttons["referralDeleteConfirm"].firstMatch.waitForExistence(timeout: 5))
        saveShot(app, "ios-referral-delete-confirm")
        app.buttons["referralDeleteConfirm"].firstMatch.tap()
        for _ in 0..<4 { app.swipeDown(velocity: .fast) }
        XCTAssertTrue(reveal(app.buttons["referralPost"], in: app).waitForExistence(timeout: 10), "Post Your Referral comes back")
        saveShot(app, "ios-referral-after-delete")
    }
}

extension ReferralsUITests {
    /// Offline (nothing listening): an error with Try again, never a fake empty directory.
    func testErrorStateWhenTheServerIsUnreachable() throws {
        let app = XCUIApplication.forTests()
        app.launchArguments = ["-tab", "home", "-apiBase", "http://127.0.0.1:9"]
        app.launch()
        let button = app.buttons["homeReferral"]
        XCTAssertTrue(button.waitForExistence(timeout: 20))
        button.tap()
        XCTAssertTrue(app.descendants(matching: .any)["referralStatus"].waitForExistence(timeout: 15))
        var n = 0
        while !app.buttons["referralsRetry"].exists && n < 6 { app.swipeUp(velocity: .slow); n += 1 }
        XCTAssertTrue(app.buttons["referralsRetry"].waitForExistence(timeout: 20), "error with Try again")
        XCTAssertFalse(app.descendants(matching: .any)["referralsEmpty"].exists, "no misleading empty state")
        saveShot(app, "ios-referrals-error")
    }

    /// The largest accessibility text size: everything still reachable, labels for VoiceOver.
    func testLargeTextAndVoiceOverLabels() throws {
        let app = XCUIApplication.forTests()
        app.launchArguments = ["-tab", "home", "-apiBase", Self.server, "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        let button = app.buttons["homeReferral"]
        XCTAssertTrue(button.waitForExistence(timeout: 20))
        XCTAssertEqual(button.label, "Referral")
        button.tap()
        let status = app.descendants(matching: .any)["referralStatus"]
        XCTAssertTrue(status.waitForExistence(timeout: 15))
        XCTAssertTrue(status.label.hasPrefix("Tesla Robotaxi referral program status"), status.label)
        saveShot(app, "ios-referrals-large-text")
        var n = 0
        let card = app.descendants(matching: .any)["referralCard"].firstMatch
        while !(card.exists && card.isHittable) && n < 14 { app.swipeUp(velocity: .slow); n += 1 }
        XCTAssertTrue(card.exists, "listings reachable at the largest text size")
        XCTAssertTrue(app.buttons["Report this referral"].firstMatch.exists, "report has a spoken label")
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Referral code '")).firstMatch.exists, "codes are read as codes")
        saveShot(app, "ios-referrals-large-text-card")
    }
}

private extension XCUIElement {
    func clearAndType(_ text: String) {
        if let v = value as? String, !v.isEmpty { typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: v.count)) }
        typeText(text)
    }
}
