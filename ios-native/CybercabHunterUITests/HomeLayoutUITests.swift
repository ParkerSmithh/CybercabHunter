import XCTest

/// Home's first screen: the hero buttons (View News, Explore) with the headline stats
/// directly below them (the city card with its picker and history links is gone).
/// Records the hero-to-stats gap to /tmp/cch-home/results.txt with a screenshot.
@MainActor
final class HomeLayoutUITests: XCTestCase {
    static let server = "http://127.0.0.1:8799"
    override func setUp() { continueAfterFailure = true }

    private var device: String { ProcessInfo.processInfo.environment["SIMULATOR_DEVICE_NAME"] ?? "device" }

    private func measure(_ name: String, _ extra: [String]) {
        let app = XCUIApplication.forTests()
        app.launchArguments = ["-tab", "home", "-apiBase", Self.server] + extra
        app.launch()
        let news = app.buttons["homeViewNews"]
        XCTAssertTrue(news.waitForExistence(timeout: 20))
        // Explore, measured before any scrolling.
        let explore = app.buttons["homeExplore"]
        let newsBottom = news.frame.maxY
        let exploreFrame = explore.exists ? explore.frame : .zero
        save(app, name)
        // The stats live in a lazy stack: at the largest text sizes they're below the first
        // screen and only exist once scrolled to. Their distance from the hero buttons is
        // the same either way (both scroll together), so it is measured after scrolling.
        let stat = app.staticTexts.matching(NSPredicate(format: "identifier BEGINSWITH 'headline-'")).firstMatch
        var scrolled: CGFloat? = 0
        if !stat.waitForExistence(timeout: 15) {
            for _ in 0..<6 where !stat.exists { app.swipeUp(velocity: .slow) }
            // The hero buttons may have left the lazy stack: then the gap isn't measurable.
            scrolled = news.exists ? newsBottom - news.frame.maxY : nil
        }
        XCTAssertTrue(stat.waitForExistence(timeout: 10), "the headline stats")
        let gap = scrolled.map { stat.frame.minY + $0 - newsBottom } ?? .nan
        var row = String(format: "%@ | %@ | gap %.1f | statsTop %.1f | screen %.0f", device, name,
                         gap, stat.frame.minY + (scrolled ?? .nan), app.windows.firstMatch.frame.height)
        // The stats follow the hero buttons with only the stack's spacing (28 pt), the stats
        // bar's top padding and its "ALL CITIES · LIVE" label between them (65 pt at default
        // text, 81 pt at the largest; with the city card it was 323 / 609 pt): no leftover gap.
        if !gap.isNaN { XCTAssertLessThan(gap, 120, "the stats sit directly below the hero buttons") }
        // The city card is gone: no history links, no city picker, no city facts on Home.
        for id in ["homeHistory-fleet", "homeHistory-fares"] { XCTAssertFalse(app.buttons[id].exists, "\(id) is not on Home") }
        XCTAssertFalse(app.buttons["Fleet History"].exists || app.buttons["Fare History"].exists, "no history links on Home")
        XCTAssertFalse(app.buttons["All cities"].exists, "the card's Austin / Dallas / All cities picker is gone")
        XCTAssertFalse(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'public registry vehicles' OR label BEGINSWITH 'Saved city facts' OR label BEGINSWITH 'Robotaxi service since'")).firstMatch.exists, "no city facts on Home")
        row += exploreFrame.isEmpty ? " | explore missing" : String(format: " | explore %.0fx%.0f@%.0f,%.0f", exploreFrame.width, exploreFrame.height, exploreFrame.minX, exploreFrame.minY)
        XCTAssertFalse(exploreFrame.isEmpty, "Explore is back at the top of Home")
        XCTAssertGreaterThanOrEqual(exploreFrame.height, 43.5, "Explore: a 44 pt touch target")
        XCTAssertEqual(exploreFrame.midY, news.frame.midY, accuracy: 2, "Explore beside View News")
        log(row)
        // Back to the top, then Explore opens Fleet Simulation.
        for _ in 0..<8 where !news.isHittable { app.swipeDown(velocity: .fast) }
        if explore.exists {
            if !explore.isHittable { app.swipeUp(velocity: .slow) }
            explore.tap()
            XCTAssertTrue(app.staticTexts["roiTitle"].waitForExistence(timeout: 10), "Fleet Simulation opens from Explore")
            app.navigationBars.buttons.firstMatch.tap()
            XCTAssertTrue(news.waitForExistence(timeout: 10))
        }
        app.terminate()
    }

    private func save(_ app: XCUIApplication, _ name: String) {
        let dir = URL(fileURLWithPath: "/tmp/cch-home")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? app.screenshot().pngRepresentation.write(to: dir.appendingPathComponent("\(device)-\(name)".replacingOccurrences(of: " ", with: "_") + ".png"))
    }

    private func log(_ row: String) {
        let dir = URL(fileURLWithPath: "/tmp/cch-home")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent("results.txt")
        let data = Data((row + "\n").utf8)
        if let h = try? FileHandle(forWritingTo: url) { h.seekToEndOfFile(); h.write(data); try? h.close() } else { try? data.write(to: url) }
        print("HOME", row)
    }

    func testHomeTopDefaultText() { measure("default-text", []) }
    func testHomeTopLargestText() { measure("largest-text", ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL"]) }
}
