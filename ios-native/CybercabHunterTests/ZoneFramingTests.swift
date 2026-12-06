import Testing
import MapKit
@testable import CybercabHunter

/// The Zones map's default view shows the whole zone, clear of its controls, on every iPhone size.
@MainActor
@Suite struct ZoneFramingTests {
    struct Phone { let name: String; let size: CGSize; let top, bottom: CGFloat }   // safe area: status + navigation bars; tab bar
    static let phones = [
        Phone(name: "375 × 667", size: .init(width: 375, height: 667), top: 64, bottom: 49),
        Phone(name: "390 × 844", size: .init(width: 390, height: 844), top: 101, bottom: 83),
        Phone(name: "402 × 874", size: .init(width: 402, height: 874), top: 116, bottom: 83),
        Phone(name: "440 × 956", size: .init(width: 440, height: 956), top: 116, bottom: 83),
    ]

    /// The app's own rect for the map's full bounds (build 19: no reliance on MapKit's safe-area handling).
    static func visibleRect(_ zone: MKMapRect, in size: CGSize, insets: UIEdgeInsets) -> MKMapRect {
        ZoneFraming.visibleRect(zone, in: size, target: ZoneFraming.target(size, insets)!)
    }

    @Test(arguments: ["austin", "dallas"]) func wholeZoneIsClearOfTheControls(_ key: String) {
        let city = WebData.city(key)
        for p in Self.phones {
            let insets = ZoneFraming.zones(top: p.top + 8 + MapControl.height, bottom: p.bottom + 64 + MapControl.height)
            let rect = Self.visibleRect(city.zoneRect, in: p.size, insets: insets)
            let perPoint = rect.width / p.size.width
            #expect(abs(rect.height / p.size.height - perPoint) < 1e-6 * perPoint, "\(p.name): the view's own shape, so MapKit adds nothing")
            // 16 pt of clear space below the top controls and above the bottom ones.
            #expect(ZoneFraming.gap == 16)
            let pts = city.polygon.map { c -> CGPoint in let m = MKMapPoint(c); return CGPoint(x: (m.x - rect.minX) / perPoint, y: (m.y - rect.minY) / perPoint) }
            let column = CGRect(x: p.size.width - 12 - 48, y: p.top + 8, width: 48, height: 4 * 48 + 3 * 10)
            for (i, a) in pts.enumerated() {
                let b = pts[(i + 1) % pts.count]
                for t in stride(from: 0.0, through: 1.0, by: 0.02) {
                    let q = CGPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t)
                    #expect(q.x >= 12 && q.x <= p.size.width - 12, "\(p.name) \(key)")
                    #expect(q.y >= p.top + 8 + 48 + 16 - 0.01 && q.y <= p.size.height - p.bottom - 64 - 48 - 16 + 0.01, "\(p.name) \(key): \(q)")
                    #expect(!column.insetBy(dx: -3, dy: -3).contains(q), "\(p.name) \(key): under the round buttons")
                }
            }
        }
    }

    @Test func theMinimapKeepsTheWebsitesPadding() {
        let size = CGSize(width: 370, height: 340), insets = UIEdgeInsets(top: 70, left: 24, bottom: 54, right: 24)
        let zone = WebData.city("austin").zoneRect, rect = Self.visibleRect(zone, in: size, insets: insets)
        let perPoint = rect.height / size.height
        #expect(abs((zone.minY - rect.minY) / perPoint - 70) < 0.01)
        #expect(abs((rect.maxY - zone.maxY) / perPoint - 54) < 0.01)
    }
}

extension ZoneFramingTests {
    /// Larger text: the measured controls push the target, and the whole zone still fits.
    @Test(arguments: ["austin", "dallas"]) func tallerControlsStillFitTheWholeZone(_ key: String) {
        let zone = WebData.city(key).zoneRect, size = CGSize(width: 375, height: 667)
        let pad = ZoneFraming.zones(top: 64 + 8 + 90, bottom: 49 + 64 + 120)   // an AX-size picker and a heatmap panel
        let target = ZoneFraming.target(size, pad)!
        let f = ZoneFraming.fitted(zone, in: target)
        #expect(f.minX >= target.minX - 0.01 && f.maxX <= target.maxX + 0.01 && f.minY >= target.minY - 0.01 && f.maxY <= target.maxY + 0.01)
        #expect(abs(f.midX - target.midX) < 0.01 && abs(f.midY - target.midY) < 0.01, "centred in the clear area")
    }
}
