import XCTest

/// Home's first screen: the hero buttons (View News, Explore), the panel's two links
/// (Fleet History, Fare History) and the headline stats. Records the hero-to-stats
/// gap and each link's size to /tmp/cch-home/results.txt with a screenshot.
@MainActor
final class HomeLayoutUITests: XCTestCase {
    static let server = "http://127.0.0.1:8799"
    override func setUp() { continueAfterFailure = true }

    private var device: String { ProcessInfo.processInfo.environment["SIMULATOR_DEVICE_NAME"] ?? "device" }

    private func link(_ app: XCUIApplication, id: String, label: String) -> XCUIElement {
        let byId = app.buttons[id]
        return byId.exists ? byId : app.buttons[label].firstMatch
    }

    private func measure(_ name: String, _ extra: [String]) {
        let app = XCUIApplication.forTests()
        app.launchArguments = ["-tab", "home", "-apiBase", Self.server] + extra
        app.launch()
        let news = app.buttons["homeViewNews"]
        XCTAssertTrue(news.waitForExistence(timeout: 20))
        // The first screen's links and Explore, measured before any scrolling.
        let links = [("homeHistory-fleet", "Fleet History"), ("homeHistory-fares", "Fare History")]
            .map { link(app, id: $0.0, label: $0.1) }
        let explore = app.buttons["homeExplore"]
        let newsBottom = news.frame.maxY
        for l in links where !l.exists { _ = l.waitForExistence(timeout: 5) }
        let linkFrames = links.map { $0.exists ? $0.frame : .zero }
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
        for (f, id) in zip(linkFrames, ["fleet", "fares"]) {
            row += String(format: " | %@ %.0fx%.0f@%.0f,%.0f", id, f.width, f.height, f.minX, f.minY)
            XCTAssertFalse(f.isEmpty, "\(id) link on Home")
            XCTAssertGreaterThanOrEqual(f.height, 43.5, "\(id): a 44 pt touch target")
        }
        row += exploreFrame.isEmpty ? " | explore missing" : String(format: " | explore %.0fx%.0f@%.0f,%.0f", exploreFrame.width, exploreFrame.height, exploreFrame.minX, exploreFrame.minY)
        XCTAssertFalse(exploreFrame.isEmpty, "Explore is back at the top of Home")
        XCTAssertGreaterThanOrEqual(exploreFrame.height, 43.5, "Explore: a 44 pt touch target")
        XCTAssertEqual(exploreFrame.midY, news.frame.midY, accuracy: 2, "Explore beside View News")
        log(row)
        // Back to the top, then each link opens its screen (Explore: Fleet Simulation).
        for _ in 0..<8 where !news.isHittable { app.swipeDown(velocity: .fast) }
        for (l, target) in zip(links + [explore], ["Fleet History", "Fare History", "roiTitle"]) {
            guard l.exists else { continue }
            if !l.isHittable { app.swipeUp(velocity: .slow) }
            l.tap()
            let opened = target == "roiTitle" ? app.staticTexts["roiTitle"].waitForExistence(timeout: 10) : app.navigationBars[target].waitForExistence(timeout: 10)
            XCTAssertTrue(opened, "\(target) opens from Home")
            app.navigationBars.buttons.firstMatch.tap()
            XCTAssertTrue(news.waitForExistence(timeout: 10))
            if !news.isHittable { app.swipeDown(velocity: .slow) }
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

    func testHomePanelLinksDefaultText() { measure("default-text", []) }
    func testHomePanelLinksLargestText() { measure("largest-text", ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL"]) }
}
