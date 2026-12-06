import SwiftUI
import MapKit

/// What the rider tapped on the map.
enum MapSelection: Identifiable, Equatable {
    case facility(Facility)
    case liveCamera(CameraDetection)
    case heatCamera(id: String, name: String)
    case following(FollowingMapSpot)
    var id: String {
        switch self {
        case .facility(let f): "facility-\(f.id)"
        case .liveCamera(let d): "live-\(d.cameraId)"
        case .heatCamera(let id, _): "heat-\(id)"
        case .following(let spot): "following-\(spot.id)"
        }
    }
}

/// The Zones map (and the homepage minimaps): MKMapView in a dark, muted
/// style with the website's zones and markers. Updates are diffs: annotations
/// reconciled by id, overlays rebuilt only when their inputs change, the
/// camera moved only when the city changes.
struct ZoneMapView: UIViewRepresentable {
    var cityKey: String
    var heatMode = false
    var liveDetections: [CameraDetection] = []
    /// The Following filter's markers; empty on All Sightings.
    var followingSpots: [FollowingMapSpot] = []
    var heatPoints: [ZonesModel.HeatPoint] = []
    var cameraDots: [ZonesModel.CameraDot] = []
    /// The Robotaxi facilities to show (the selected city's, after its filter).
    var facilities: [Facility] = []
    var place: PlaceResults.Place?
    var locationFix: CLLocation?
    var recenterID = 0
    var locationTarget: CLLocationCoordinate2D?
    var showsMarkers = true
    var interactive = true
    var bottomInset: CGFloat = 0
    /// Extra top padding when the map runs under the status bar and floating controls (Zones).
    var topInset: CGFloat = 0
    /// Zones: where the controls really are, in window coordinates (the bottom edge of the
    /// top controls, the top edge of the bottom controls), measured by SwiftUI. They grow
    /// with the text size and the heatmap panel; nil until measured (then the insets above).
    var topClearY: CGFloat? = nil
    var bottomClearY: CGFloat? = nil
    /// The zone's framing padding; nil = the Zones page's. The Home minimap
    /// passes the website's minimap fitBounds padding (top 70, bottom 54, sides 24).
    var framePadding: UIEdgeInsets? = nil
    /// Whether a marker's sheet is open: the tapped marker stays selected until it closes.
    var selectionActive = false
    var onSelect: (MapSelection) -> Void = { _ in }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> MKMapView {
        let map = SizedMapView()
        map.delegate = context.coordinator
        map.overrideUserInterfaceStyle = .dark
        let config = MKStandardMapConfiguration(elevationStyle: .flat, emphasisStyle: .muted)
        config.pointOfInterestFilter = .excludingAll
        map.preferredConfiguration = config
        map.showsCompass = false
        map.isRotateEnabled = false
        map.isPitchEnabled = false
        map.isScrollEnabled = interactive
        map.isZoomEnabled = interactive
        map.cameraZoomRange = MKMapView.CameraZoomRange(minCenterCoordinateDistance: 400, maxCenterCoordinateDistance: 400_000)
        map.backgroundColor = UIColor(Color.chSurface)
        map.register(MKAnnotationView.self, forAnnotationViewWithReuseIdentifier: "facility")
        map.register(CybercabMarkerView.self, forAnnotationViewWithReuseIdentifier: "live")
        map.register(CybercabClusterView.self, forAnnotationViewWithReuseIdentifier: "cybercabCluster")
        map.register(MKAnnotationView.self, forAnnotationViewWithReuseIdentifier: "dot")
        map.register(MKMarkerAnnotationView.self, forAnnotationViewWithReuseIdentifier: "place")
        map.isUserInteractionEnabled = interactive
        map.addOverlay(DarkMatterOverlay(), level: .aboveRoads)
        // Both zones are always drawn, as on the website.
        for city in WebData.zones.cities { context.coordinator.addZone(city, to: map, dimmed: heatMode) }
        // Framed once the map has a size (and again if the size or its insets change).
        let coordinator = context.coordinator
        map.onSize = { [weak coordinator] in coordinator?.frameIfResized($0) }
        return map
    }

    func updateUIView(_ map: MKMapView, context: Context) {
        let c = context.coordinator
        c.parent = self
        if c.lastFix != locationFix?.timestamp {
            c.lastFix = locationFix?.timestamp
            map.removeAnnotations(map.annotations.compactMap { $0 as? LocationFixAnnotation })
            if let circle = c.accuracyCircle { map.removeOverlay(circle); c.accuracyCircle = nil }
            if let fix = locationFix {
                map.addAnnotation(LocationFixAnnotation(fix.coordinate))
                let circle = MKCircle(center: fix.coordinate, radius: fix.horizontalAccuracy)
                c.accuracyCircle = circle
                map.addOverlay(circle)
            }
        }
        if c.lastRecenter != recenterID {
            c.lastRecenter = recenterID
            if let target = locationTarget {
                c.moved = true
                map.setCamera(MKMapCamera(lookingAtCenter: target, fromDistance: max(2500, (locationFix?.horizontalAccuracy ?? 0)*4), pitch: 0, heading: 0), animated: true)
            }
        }
        if !selectionActive { for a in map.selectedAnnotations { map.deselectAnnotation(a, animated: true) } }
        if let framed = c.lastCity, framed != cityKey { c.frame(cityKey, on: map, animated: true) } else { c.frameIfResized(map) }
        if c.lastHeatMode != heatMode {
            c.lastHeatMode = heatMode
            for overlay in map.overlays.compactMap({ $0 as? ZonePolygon }) {
                map.removeOverlay(overlay)
                c.addZone(WebData.city(overlay.cityKey), to: map, dimmed: heatMode)
            }
        }
        c.syncAnnotations(on: map)
        c.syncHeat(on: map)
        if c.lastPlace != place {
            c.lastPlace = place
            map.removeAnnotations(map.annotations.compactMap { $0 as? PlaceAnnotation })
            if let place {
                // A known spot (a charging location) already has its marker: just fly there.
                if !place.id.hasPrefix("spot:") { map.addAnnotation(PlaceAnnotation(place)) }
                c.moved = true
                map.setCamera(MKMapCamera(lookingAtCenter: .init(latitude: place.lat, longitude: place.lng), fromDistance: 2_500, pitch: 0, heading: 0), animated: true)
            }
        }
    }

    final class Coordinator: NSObject, MKMapViewDelegate {
        var parent: ZoneMapView
        var lastFix: Date?
        var lastRecenter = 0
        var accuracyCircle: MKCircle?
        var lastCity: String?
        var lastHeatMode: Bool
        var lastPlace: PlaceResults.Place?
        var lastHeat: [ZonesModel.HeatPoint] = []
        var heatOverlay: HeatmapOverlay?

        init(_ parent: ZoneMapView) { self.parent = parent; lastHeatMode = parent.heatMode }

        func addZone(_ city: WebData.City, to map: MKMapView, dimmed: Bool) {
            var coords = city.polygon
            let zone = ZonePolygon(coordinates: &coords, count: coords.count)
            zone.lineWeight = parent.interactive ? 1.1 : 0.8   // the minimap is small: a finer line
            zone.cityKey = city.key
            zone.dimmed = dimmed
            map.addOverlay(zone, level: .aboveRoads)
        }

        /// Frames the city's zone: the whole outline inside the part of the map that no
        /// control covers, with padding on every side (the website's fitBounds).
        ///
        /// The rect is computed for the map's full bounds, in plain view points, so the
        /// result doesn't depend on how MapKit treats the safe area. Then it is checked:
        /// where the vertices really land (MapKit's own conversion) is compared with the
        /// target and corrected if needed (build 18 trusted MapKit to add the safe area to
        /// the padding and never looked).
        func frame(_ key: String, on map: MKMapView, animated: Bool) {
            lastCity = key
            framedSize = map.bounds.size; framedPad = ZoneFraming.insets(parent, in: map)
            moved = false
            corrections = 0
            let zone = WebData.city(key).zoneRect
            guard let target = ZoneFraming.target(map.bounds.size, framedPad) else { return }
            map.setVisibleMapRect(ZoneFraming.visibleRect(zone, in: map.bounds.size, target: target), animated: animated)
            if !animated { ensureFramed(map) }
        }

        private var framedSize = CGSize.zero
        private var framedPad = UIEdgeInsets.zero
        /// Corrections since the last framing (a guard against a camera that never settles).
        private var corrections = 0
        /// The view was moved since the last framing: a gesture, a search or a location.
        var moved = false

        /// The first framing, and again when the map's size or the controls around it
        /// change, unless the rider (or a search or location) has moved the map since.
        func frameIfResized(_ map: MKMapView) {
            let size = map.bounds.size
            guard size.width > 40, size.height > 40 else { return }
            let pad = ZoneFraming.insets(parent, in: map)
            guard lastCity == nil || size != framedSize || !pad.isClose(to: framedPad) else { return }
            if moved && lastCity != nil { framedSize = size; framedPad = pad; return }
            frame(parent.cityKey, on: map, animated: false)
        }

        /// The framed view, as the rider sees it: if the outline isn't where it should be
        /// (MapKit adjusted the rect, or reset the camera after it), move the map so it is.
        /// Only while the rider hasn't moved the map; at most three corrections per framing.
        func ensureFramed(_ map: MKMapView) {
            guard !moved, let key = lastCity, key == parent.cityKey, corrections < 3,
                  let target = ZoneFraming.target(map.bounds.size, framedPad) else { return }
            let city = WebData.city(key), zone = city.zoneRect
            let pts = city.polygon.map { map.convert($0, toPointTo: map) }
            guard let xs = pts.map(\.x).minMax, let ys = pts.map(\.y).minMax, xs.1 > xs.0, ys.1 > ys.0 else { return }
            let shown = CGRect(x: xs.0, y: ys.0, width: xs.1 - xs.0, height: ys.1 - ys.0)
            let want = ZoneFraming.fitted(zone, in: target)
            guard abs(shown.minX - want.minX) > 1 || abs(shown.minY - want.minY) > 1 || abs(shown.maxX - want.maxX) > 1 || abs(shown.maxY - want.maxY) > 1 else { return }
            corrections += 1
            // The rect MapKit really shows (from the outline's measured position), and the
            // one asked for: shift and scale the request by their difference.
            let k = shown.width / zone.width          // points per map unit, as shown
            let shownRect = MKMapRect(x: zone.minX - shown.minX / k, y: zone.minY - shown.minY / k, width: map.bounds.width / k, height: map.bounds.height / k)
            let wanted = ZoneFraming.visibleRect(zone, in: map.bounds.size, target: target)
            let current = map.visibleMapRect
            let sx = wanted.width / shownRect.width, sy = wanted.height / shownRect.height
            let next = MKMapRect(x: wanted.minX + (current.minX - shownRect.minX) * sx, y: wanted.minY + (current.minY - shownRect.minY) * sy,
                                 width: current.width * sx, height: current.height * sy)
            map.setVisibleMapRect(next, animated: false)
        }

        func syncAnnotations(on map: MKMapView) {
            let p = parent
            // Robotaxi facilities: the selected city's, after its filter; reconciled by id
            // (a refresh never duplicates one).
            let wantFacilities = p.showsMarkers ? p.facilities : []
            let facilityCurrent = map.annotations.compactMap { $0 as? FacilityAnnotation }
            let stale = facilityCurrent.filter { have in !wantFacilities.contains { $0.id == have.facility.id && $0 == have.facility } }
            map.removeAnnotations(stale)
            let kept = Set(facilityCurrent.filter { !stale.contains($0) }.map(\.facility.id))
            map.addAnnotations(wantFacilities.filter { !kept.contains($0.id) }.map(FacilityAnnotation.init))
            // Camera-spotted Cybercabs: Normal Map only (Heatmap hides them).
            let wantLive = p.showsMarkers && !p.heatMode ? p.liveDetections : []
            let liveCurrent = map.annotations.compactMap { $0 as? LiveCameraAnnotation }
            let byId = Dictionary(liveCurrent.map { ($0.detection.cameraId, $0) }, uniquingKeysWith: { a, _ in a })
            let wantedIds = Set(wantLive.map(\.cameraId))
            map.removeAnnotations(liveCurrent.filter { !wantedIds.contains($0.detection.cameraId) })
            for d in wantLive {
                if let existing = byId[d.cameraId] {
                    if existing.detection != d { existing.detection = d; existing.coordinate = d.coordinate }
                } else {
                    map.addAnnotation(LiveCameraAnnotation(d))
                }
            }
            // Following: the same marker, reconciled by spot (Normal Map only).
            let wantSpots = p.showsMarkers && !p.heatMode ? p.followingSpots : []
            let spotCurrent = map.annotations.compactMap { $0 as? FollowingSpotAnnotation }
            let spotById = Dictionary(spotCurrent.map { ($0.spot.id, $0) }, uniquingKeysWith: { a, _ in a })
            let wantedSpots = Set(wantSpots.map(\.id))
            map.removeAnnotations(spotCurrent.filter { !wantedSpots.contains($0.spot.id) })
            for s in wantSpots {
                if let existing = spotById[s.id] {
                    if existing.spot != s { existing.spot = s; existing.coordinate = .init(latitude: s.lat, longitude: s.lng) }
                } else {
                    map.addAnnotation(FollowingSpotAnnotation(s))
                }
            }
            // Heatmap camera dots.
            let wantDots = p.heatMode ? p.cameraDots : []
            let dotCurrent = map.annotations.compactMap { $0 as? CameraDotAnnotation }
            if dotCurrent.map(\.dot) != wantDots {
                map.removeAnnotations(dotCurrent)
                map.addAnnotations(wantDots.map(CameraDotAnnotation.init))
            }
        }

        func syncHeat(on map: MKMapView) {
            let want = parent.heatMode ? parent.heatPoints : []
            guard want != lastHeat else { return }
            lastHeat = want
            if let heatOverlay { map.removeOverlay(heatOverlay) }
            heatOverlay = nil
            guard !want.isEmpty else { return }
            let overlay = HeatmapOverlay(points: want.map { .init(mapPoint: MKMapPoint($0.coordinate), weight: $0.weight) })
            heatOverlay = overlay
            map.addOverlay(overlay, level: .aboveLabels)
        }

        func mapView(_ mapView: MKMapView, regionDidChangeAnimated animated: Bool) {
            // After a city switch's animation, or a camera change nobody asked for.
            ensureFramed(mapView)
            #if DEBUG
            if parent.interactive { ZoneFramingProbe.shared.record(cityKey: parent.cityKey, map: mapView, moved: moved) }
            #endif
        }

        func mapView(_ mapView: MKMapView, regionWillChangeAnimated animated: Bool) {
            let gestures = mapView.subviews.first?.gestureRecognizers ?? []
            if gestures.contains(where: { $0.state == .began || $0.state == .changed || $0.state == .ended }) { moved = true }
        }

        func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
            if let circle = overlay as? MKCircle, circle === accuracyCircle {
                let renderer = MKCircleRenderer(circle: circle)
                renderer.fillColor = UIColor.systemBlue.withAlphaComponent(0.12)
                renderer.strokeColor = UIColor.systemBlue.withAlphaComponent(0.6)
                renderer.lineWidth = 1
                return renderer
            }

            if let zone = overlay as? ZonePolygon { return ZoneRenderer(zone: zone) }
            if overlay is DarkMatterOverlay { return DarkMatterRenderer(overlay: overlay) }
            if overlay is HeatmapOverlay { let r = HeatmapRenderer(overlay: overlay); r.alpha = 1; return r }
            return MKOverlayRenderer(overlay: overlay)
        }

        func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
            if annotation is LocationFixAnnotation {
                let view = MKAnnotationView(annotation: annotation, reuseIdentifier: nil)
                let dot = UIView(frame: CGRect(x: 0, y: 0, width: 16, height: 16))
                dot.backgroundColor = .systemBlue; dot.layer.cornerRadius = 8
                dot.layer.borderColor = UIColor.white.cgColor; dot.layer.borderWidth = 3
                view.frame = dot.bounds; view.addSubview(dot)
                view.displayPriority = .required
                view.isAccessibilityElement = true; view.accessibilityLabel = "Your location, approximate"
                return view
            }
            switch annotation {
            case let a as FacilityAnnotation:
                let v = mapView.dequeueReusableAnnotationView(withIdentifier: "facility", for: a)
                MarkerViews.facility(v, kind: a.facility.type)
                v.displayPriority = .required
                v.isAccessibilityElement = true
                v.accessibilityTraits = .button
                v.accessibilityLabel = "\(FacilityStore.typeTitle(a.facility.type)): \(a.facility.name)"
                v.accessibilityIdentifier = "facilityMarker-\(a.facility.id)"
                return v
            case let a as LiveCameraAnnotation:
                let v = mapView.dequeueReusableAnnotationView(withIdentifier: "live", for: a)
                v.accessibilityLabel = a.title
                return v
            case let a as FollowingSpotAnnotation:
                let v = mapView.dequeueReusableAnnotationView(withIdentifier: "live", for: a)
                v.isAccessibilityElement = true
                v.accessibilityLabel = a.title
                v.accessibilityIdentifier = "followingMarker"
                return v
            case let c as MKClusterAnnotation:
                return mapView.dequeueReusableAnnotationView(withIdentifier: "cybercabCluster", for: c)
            case let a as CameraDotAnnotation:
                let v = mapView.dequeueReusableAnnotationView(withIdentifier: "dot", for: a)
                MarkerViews.cameraDot(v, count: a.dot.count); v.displayPriority = .required; v.accessibilityLabel = a.title
                return v
            case let a as PlaceAnnotation:
                let v = mapView.dequeueReusableAnnotationView(withIdentifier: "place", for: a) as! MKMarkerAnnotationView
                v.markerTintColor = MarkerViews.gold; v.glyphTintColor = .black
                return v
            default:
                return nil
            }
        }

        func mapView(_ mapView: MKMapView, didSelect annotation: MKAnnotation) {
            switch annotation {
            case let a as FacilityAnnotation: parent.onSelect(.facility(a.facility))
            case let a as LiveCameraAnnotation: parent.onSelect(.liveCamera(a.detection))
            case let a as FollowingSpotAnnotation: parent.onSelect(.following(a.spot))
            case let a as CameraDotAnnotation: parent.onSelect(.heatCamera(id: a.dot.id, name: a.dot.name))
            case let c as MKClusterAnnotation:
                // Zoom in until the Cybercabs separate (their real positions; nothing moves).
                mapView.showAnnotations(c.memberAnnotations, animated: true)
            default: break
            }
            // A cluster only zooms: let it be tapped again. A marker stays selected
            // while its sheet is open (updateUIView deselects when it closes).
            if annotation is MKClusterAnnotation || annotation is PlaceAnnotation {
                DispatchQueue.main.async { mapView.deselectAnnotation(annotation, animated: false) }
            }
        }
    }
}

final class LocationFixAnnotation: NSObject, MKAnnotation {
    let coordinate: CLLocationCoordinate2D
    init(_ coordinate: CLLocationCoordinate2D) { self.coordinate = coordinate }
}

/// An MKMapView that reports when it is laid out (before that it has no size to frame in).
final class SizedMapView: MKMapView {
    var onSize: ((MKMapView) -> Void)?
    override func layoutSubviews() {
        super.layoutSubviews()
        onSize?(self)
    }
}

/// The padding that shows a whole zone clear of the controls over the map.
enum ZoneFraming {
    /// Clear space between the outline and a control or the screen edge.
    static let gap: CGFloat = 16

    /// The padding in the map's own points (the map runs edge to edge, under the bars).
    @MainActor static func insets(_ view: ZoneMapView, in map: UIView) -> UIEdgeInsets {
        if let pad = view.framePadding { return pad }
        var top = view.topInset, bottom = view.bottomInset
        // Measured controls win over the estimates once SwiftUI has laid them out.
        if let y = view.topClearY, y > 0, let window = map.window { top = max(top, map.convert(CGPoint(x: 0, y: y), from: window).y) }
        if let y = view.bottomClearY, y > 0, let window = map.window { bottom = max(bottom, map.bounds.height - map.convert(CGPoint(x: 0, y: y), from: window).y) }
        return zones(top: top, bottom: bottom)
    }

    /// The Zones page: below the city picker, above the bottom controls, and a
    /// little to the left of centre, beside the round buttons on the right.
    static func zones(top: CGFloat, bottom: CGFloat) -> UIEdgeInsets { UIEdgeInsets(top: top + gap, left: gap, bottom: bottom + gap, right: 68) }

    /// Where the outline may go, in the map's points; nil when nothing is left.
    static func target(_ size: CGSize, _ pad: UIEdgeInsets) -> CGRect? {
        let r = CGRect(origin: .zero, size: size).inset(by: pad)
        return r.width > 40 && r.height > 40 ? r : nil
    }

    /// The zone at the largest scale that fits `target`, centred in it (in points).
    static func fitted(_ zone: MKMapRect, in target: CGRect) -> CGRect {
        let k = min(target.width / zone.width, target.height / zone.height)
        let w = zone.width * k, h = zone.height * k
        return CGRect(x: target.midX - w / 2, y: target.midY - h / 2, width: w, height: h)
    }

    /// The visible map rect, for the map's full bounds, that puts the zone there.
    static func visibleRect(_ zone: MKMapRect, in size: CGSize, target: CGRect) -> MKMapRect {
        let f = fitted(zone, in: target)
        let perPoint = zone.width / f.width
        return MKMapRect(x: zone.minX - f.minX * perPoint, y: zone.minY - f.minY * perPoint,
                         width: size.width * perPoint, height: size.height * perPoint)
    }
}

private extension Array where Element == CGFloat {
    var minMax: (CGFloat, CGFloat)? { guard let a = self.min(), let b = self.max() else { return nil }; return (a, b) }
}

private extension UIEdgeInsets {
    func isClose(to o: UIEdgeInsets) -> Bool { abs(top - o.top) < 0.5 && abs(bottom - o.bottom) < 0.5 && abs(left - o.left) < 0.5 && abs(right - o.right) < 0.5 }
}

#if DEBUG
/// UI tests only (launch argument -framingProbe): where every vertex of the shown
/// city's zone lands on screen, read back from MapKit after each camera change.
/// The test compares these points with the controls' real frames.
@MainActor @Observable final class ZoneFramingProbe {
    static let shared = ZoneFramingProbe()
    nonisolated static let enabled = ProcessInfo.processInfo.arguments.contains("-framingProbe")
    var value = ""
    func record(cityKey: String, map: MKMapView, moved: Bool) {
        guard Self.enabled else { return }
        let window = map.window
        let points = WebData.city(cityKey).polygon.map { c -> CGPoint in
            let p = map.convert(c, toPointTo: map)
            return window.map { map.convert(p, to: $0) } ?? p
        }
        value = "\(cityKey)|\(moved ? 1 : 0)|" + points.map { String(format: "%.1f:%.1f", $0.x, $0.y) }.joined(separator: ";")
    }
}
#endif
