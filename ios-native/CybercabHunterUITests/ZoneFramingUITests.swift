import XCTest

/// The whole Austin and Dallas zone stays inside the map's unobstructed area, on
/// every path that frames it. The app (launched with -framingProbe) reports where
/// each vertex lands on screen, read back from MapKit; the controls' frames come
/// from the accessibility tree, so the check doesn't share the app's assumptions.
/// Measurements go to /tmp/cch-framing/results.txt, screenshots beside them.
@MainActor
final class ZoneFramingUITests: XCTestCase {
    static let server = "http://127.0.0.1:8799"
    /// Minimum clear space between the zone's outline and a control or the screen edge.
    static let margin: CGFloat = 8

    override func setUp() { continueAfterFailure = true }

    private func launch(_ extra: [String] = []) -> XCUIApplication {
        let app = XCUIApplication.forTests()
        app.launchArguments = ["-apiBase", Self.server, "-tab", "zones", "-framingProbe"] + extra
        app.launch()
        XCTAssertTrue(app.descendants(matching: .any)["zonesCityPicker"].waitForExistence(timeout: 20))
        return app
    }

    struct Probe { let city: String; let moved: Bool; let points: [CGPoint] }

    private func probe(_ app: XCUIApplication) -> Probe? {
        let el = app.descendants(matching: .any)["framingProbe"]
        guard el.exists, let v = el.value as? String else { return nil }
        let parts = v.split(separator: "|", omittingEmptySubsequences: false)
        guard parts.count == 3 else { return nil }
        let pts = parts[2].split(separator: ";").compactMap { pair -> CGPoint? in
            let xy = pair.split(separator: ":").compactMap { Double($0) }
            return xy.count == 2 ? CGPoint(x: xy[0], y: xy[1]) : nil
        }
        return Probe(city: String(parts[0]), moved: parts[1] == "1", points: pts)
    }

    /// The probe once the camera has settled (two equal readings 0.8 s apart).
    /// `city` nil: whichever city is showing.
    private func settled(_ app: XCUIApplication, city: String?, file: StaticString = #filePath, line: UInt = #line) -> Probe? {
        var last: String?
        let deadline = Date().addingTimeInterval(15)
        while Date() < deadline {
            let el = app.descendants(matching: .any)["framingProbe"]
            let v = el.exists ? el.value as? String : nil
            if let v, city.map({ v.hasPrefix($0 + "|") }) ?? true, v == last { return probe(app) }
            last = v
            Thread.sleep(forTimeInterval: 0.8)
        }
        XCTFail("no settled framing for \(city ?? "any city") (last: \(last?.prefix(20) ?? "none"))", file: file, line: line)
        return nil
    }

    struct Clearance { var top, bottom, left, right: CGFloat; var underButtons: Int; var ok: Bool }

    /// The smallest distance from the zone outline (vertices and points along each edge)
    /// to the top controls, the bottom controls, the screen sides; and how many outline
    /// points fall under the round buttons on the right.
    private func clearance(_ app: XCUIApplication, _ p: Probe) -> Clearance {
        let screen = app.windows.firstMatch.frame
        let any = app.descendants(matching: .any)
        let topBar = ["zonesCityPicker", "zoneDetailsButton"].map { any[$0].frame }.filter { !$0.isEmpty }.map(\.maxY).max() ?? 0
        let bottomBar = ["replayButton", "mapSourceAll", "heatmapButton"].map { any[$0].firstMatch.frame }.filter { !$0.isEmpty }.map(\.minY).min() ?? screen.maxY
        let column = ["zoneSearchButton", "zoneMyLocationButton", "facilityFilterButton"].map { any[$0].firstMatch.frame }.filter { !$0.isEmpty }
        var outline: [CGPoint] = []
        for (i, a) in p.points.enumerated() {
            let b = p.points[(i + 1) % p.points.count]
            for t in stride(from: 0.0, to: 1.0, by: 0.05) { outline.append(CGPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t)) }
        }
        let top = (outline.map(\.y).min() ?? 0) - topBar
        let bottom = bottomBar - (outline.map(\.y).max() ?? 0)
        let left = (outline.map(\.x).min() ?? 0) - screen.minX
        let right = screen.maxX - (outline.map(\.x).max() ?? 0)
        let under = outline.filter { q in column.contains { $0.insetBy(dx: -4, dy: -4).contains(q) } }.count
        let m = Self.margin
        return Clearance(top: top, bottom: bottom, left: left, right: right, underButtons: under,
                         ok: !outline.isEmpty && top >= m && bottom >= m && left >= m && right >= m && under == 0)
    }

    private var device: String { ProcessInfo.processInfo.environment["SIMULATOR_DEVICE_NAME"] ?? "device" }

    @discardableResult
    private func check(_ app: XCUIApplication, _ city: String?, _ scenario: String, expectFramed: Bool = true,
                       file: StaticString = #filePath, line: UInt = #line) -> Probe? {
        guard let p = settled(app, city: city, file: file, line: line) else { return nil }
        let c = clearance(app, p)
        // The city the map really shows (from the probe), not the one expected.
        let row = String(format: "%@ | %@ | %@ | top %.1f bottom %.1f left %.1f right %.1f underButtons %d | %@",
                         device, scenario, p.city, c.top, c.bottom, c.left, c.right, c.underButtons, c.ok ? "CLEAR" : "CLIPPED")
        log(row)
        save(app, "\(device)-\(scenario)-\(p.city)")
        if expectFramed { XCTAssertTrue(c.ok, row, file: file, line: line) }
        return p
    }

    private func log(_ row: String) {
        let dir = URL(fileURLWithPath: "/tmp/cch-framing")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent("results.txt")
        let data = Data((row + "\n").utf8)
        if let h = try? FileHandle(forWritingTo: url) { h.seekToEndOfFile(); h.write(data); try? h.close() } else { try? data.write(to: url) }
        print("FRAMING", row)
    }

    private func save(_ app: XCUIApplication, _ name: String) {
        let dir = URL(fileURLWithPath: "/tmp/cch-framing")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? app.screenshot().pngRepresentation.write(to: dir.appendingPathComponent(name.replacingOccurrences(of: " ", with: "_") + ".png"))
    }

    private func pick(_ app: XCUIApplication, _ city: String) {
        app.descendants(matching: .any)["zonesCityPicker"].buttons[city].tap()
    }

    func testFirstOpenSwitchingReturningBackgroundAndRotation() {
        let app = launch()
        // A launch opens the city last shown (kept between launches): framed, whichever it is.
        check(app, nil, "1-first-open")
        pick(app, "Austin"); check(app, "austin", "1b-austin")
        pick(app, "Dallas"); check(app, "dallas", "2-austin-to-dallas")
        pick(app, "Austin"); check(app, "austin", "3-dallas-to-austin")
        pick(app, "Dallas"); check(app, "dallas", "4-dallas-again")
        // Another tab and back.
        app.tabButton("Home").tap()
        app.tabButton("Zones").tap()
        check(app, "dallas", "5-returning-to-zones")
        // Background and back.
        XCUIDevice.shared.press(.home); sleep(2); app.activate()
        XCTAssertTrue(app.descendants(matching: .any)["zonesCityPicker"].waitForExistence(timeout: 10))
        check(app, "dallas", "6-back-from-background")
        // Rotation (the app is portrait-only on iPhone: it must come back framed).
        XCUIDevice.shared.orientation = .landscapeLeft; sleep(2)
        XCUIDevice.shared.orientation = .portrait; sleep(2)
        check(app, "dallas", "7-after-rotation")
        pick(app, "Austin"); check(app, "austin", "8-austin-after-rotation")
    }

    func testManualPanIsKeptAndASwitchReframes() {
        let app = launch()
        check(app, nil, "9a-first-open")
        // Start on Austin so the switch below is a real change of city.
        pick(app, "Austin")
        let before = check(app, "austin", "9-before-pan")
        let map = app.descendants(matching: .any)["zonesMap"]
        map.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.55))
            .press(forDuration: 0.3, thenDragTo: map.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.4)), withVelocity: .slow, thenHoldForDuration: 0.4)
        let panned = settled(app, city: "austin")
        XCTAssertEqual(panned?.moved, true, "the drag counts as the rider's own view")
        if let a = before?.points.first, let b = panned?.points.first {
            XCTAssertGreaterThan(hypot(a.x - b.x, a.y - b.y), 20, "the drag moved the map")
            log(String(format: "%@ | 9b-pan | austin | first vertex moved %.1f pt by the drag", device, hypot(a.x - b.x, a.y - b.y)))
        }
        // The rider's view survives a trip to the background and another tab.
        XCUIDevice.shared.press(.home); sleep(2); app.activate()
        app.tabButton("Home").tap(); app.tabButton("Zones").tap()
        let kept = settled(app, city: "austin")
        if let a = panned?.points.first, let b = kept?.points.first {
            XCTAssertLessThan(hypot(a.x - b.x, a.y - b.y), 2, "the panned view is kept")
            log(String(format: "%@ | 10-pan-kept | austin | first vertex moved %.1f pt after background and tab switch", device, hypot(a.x - b.x, a.y - b.y)))
        }
        // Choosing a city frames that city's whole zone again.
        pick(app, "Dallas"); check(app, "dallas", "11-switch-after-pan")
        pick(app, "Austin"); check(app, "austin", "12-back-to-austin-after-pan")
    }

    func testLargestTextSizes() {
        let app = launch(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL"])
        check(app, nil, "13a-largest-text-first-open")
        pick(app, "Austin"); check(app, "austin", "13-largest-text")
        pick(app, "Dallas"); check(app, "dallas", "14-largest-text")
    }
}
