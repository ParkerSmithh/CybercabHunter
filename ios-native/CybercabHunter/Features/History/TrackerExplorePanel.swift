import SwiftUI

struct TrackerExplorePanel: View {
    @AppStorage(TrackerCity.storageKey) private var city = TrackerCity.austin
    @Environment(SessionStore.self) private var session
    @State private var snapshot: PublicSnapshot<TrackerCityList>?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Picker("Tracker city", selection: $city) {
                ForEach(TrackerCity.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            if let snapshot, let selected = snapshot.value.cities.first(where: { $0.key == city.rawValue }) {
                Eyebrow(text: selected.name)
                Text("≈\(selected.zone.squareMiles) mi² (est.) · \(selected.zone.hours.allDay ? "24/7" : selected.zone.hours.open + "–" + selected.zone.hours.close)")
                    .font(.inter(14)).foregroundStyle(Color.chMist)
                Text("Robotaxi service since \(Format.day(selected.zone.inServiceSince))").font(.inter(13)).foregroundStyle(Color.chFog)
                if let since = selected.stats?.cybercabSince ?? selected.cybercabSince {
                    Text("First documented Cybercab · \(Format.day(since))").font(.inter(13)).foregroundStyle(Color.chFog)
                }
                if let count = selected.stats?.registry {
                    Text("\(Format.int(count)) public registry vehicles").font(.inter(13)).foregroundStyle(Color.chFog)
                }
                if snapshot.cached { Text("Saved city facts · " + snapshot.fetchedAt.formatted(date: .abbreviated, time: .shortened)).font(.inter(11)).foregroundStyle(Color.chCaption) }
            }
            // Fleet History and Fare History: compact 44 pt chips side by side when they fit,
            // one per line at the largest text sizes.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { historyLinks() }
                VStack(alignment: .leading, spacing: 8) { historyLinks(wide: true) }
            }
        }
        .glassCard()
        .task {
            snapshot = try? await PublicSnapshotCache.shared.load("/api/cities", source: .cities, api: session.api)
        }
    }

    @ViewBuilder private func historyLinks(wide: Bool = false) -> some View {
        ForEach(TrackerHistoryKind.allCases) { kind in
            NavigationLink { TrackerHistoryView(kind: kind) } label: {
                PanelLinkChip(title: kind.title, systemImage: kind == .fleet ? "chart.xyaxis.line" : "dollarsign.circle", wide: wide)
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("homeHistory-\(kind.rawValue)")
        }
    }
}

/// A compact link in the Home panel: icon and title in a 44 pt capsule.
private struct PanelLinkChip: View {
    let title: String
    let systemImage: String
    var wide = false
    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: systemImage).font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.brandGold)
                .accessibilityHidden(true)
            Text(title).font(.inter(13, .semibold)).foregroundStyle(Color.chInk)
                .lineLimit(wide ? 3 : 1).fixedSize(horizontal: !wide, vertical: wide)
                .multilineTextAlignment(.leading)
            if wide { Spacer(minLength: 0) }
        }
        .padding(.horizontal, 12).padding(.vertical, 6)
        .frame(minHeight: 44)
        .frame(maxWidth: wide ? .infinity : nil, alignment: .leading)
        .background(Color.chSurface2, in: .capsule)
        .overlay(Capsule().strokeBorder(Color.chLine))
        .contentShape(.capsule)
        .accessibilityElement(children: .combine)
    }
}
