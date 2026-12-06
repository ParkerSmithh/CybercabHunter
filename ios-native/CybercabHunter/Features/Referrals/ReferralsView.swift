import SwiftUI
import UIKit

/// Robotaxi Referrals: the website's /referrals as a native screen, pushed from
/// Home's Referral button. Same API, same listings, same one-listing rule.
struct ReferralsView: View {
    @Environment(SessionStore.self) private var session
    @State private var model = ReferralsModel()
    @State private var form: FormState?
    @State private var confirmDelete = false
    @State private var reporting: ReferralListing?

    struct FormState: Identifiable { let id = UUID(); let editing: ReferralListing? }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 22) {
                header
                statsGrid
                MyReferralCard(model: model, signedIn: session.token != nil,
                               onPost: { form = FormState(editing: nil) }, onEdit: { form = FormState(editing: $0) }, onDelete: { confirmDelete = true })
                programCard
                directory
                howItWorks
                faq
                Text("CybercabHunter is an independent community app and is not affiliated with, endorsed by or sponsored by Tesla, Inc.")
                    .font(.inter(12)).foregroundStyle(Color.chCaption)
            }
            .padding(.horizontal, 16).padding(.bottom, 32)
        }
        .appBackground()
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { BrandToolbarItem() }
        .accessibilityIdentifier("referralsScreen")
        .task { await model.loadAll(using: session.api, signedIn: session.token != nil) }
        .refreshable { await model.loadAll(using: session.api, signedIn: session.token != nil) }
        .sheet(item: $form) { f in
            ReferralFormSheet(model: model, editing: f.editing) { await model.loadAll(using: session.api, signedIn: true, fresh: true) }
                .presentationDetents([.large])
        }
        .sheet(item: $reporting) { listing in
            ReferralReportSheet(model: model, listing: listing).presentationDetents([.medium, .large])
        }
        .confirmationDialog("Delete your referral?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete referral", role: .destructive) {
                Task {
                    if let e = await model.delete(using: session.api) { model.toast = e }
                    await model.loadAll(using: session.api, signedIn: true, fresh: true)
                }
            }
            .accessibilityIdentifier("referralDeleteConfirm")
        } message: {
            Text("Your referral will be removed from the public directory. You can submit a new referral right away. This does not delete or deactivate your actual Tesla referral code or link.")
        }
        .overlay(alignment: .top) {
            if let toast = model.toast {
                ToastBanner(text: toast).padding(.top, 8)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .task(id: toast) { try? await Task.sleep(for: .seconds(3.2)); withAnimation { model.toast = nil } }
            }
        }
        .animation(.snappy, value: model.toast)
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            Eyebrow(text: "Tesla Robotaxi")
            Text("ROBOTAXI REFERRALS").font(.inter(34, .bold, relativeTo: .largeTitle)).tracking(-1).foregroundStyle(Color.chInk)
                .accessibilityAddTraits(.isHeader)
            Text("Discover Robotaxi referrals and share your referral code with the CybercabHunter community.")
                .font(.inter(15)).foregroundStyle(Color.chMist)
            HStack(spacing: 8) {
                Circle().fill(statusColor).frame(width: 8, height: 8)
                Text(model.program.map { $0.statusTitle.uppercased() } ?? (model.error == nil ? "Checking program status…" : "Status unavailable"))
                    .font(.inter(12, .bold)).tracking(1.2).foregroundStyle(Color.chInk)
            }
            .padding(.horizontal, 12).padding(.vertical, 8)
            .overlay(Capsule().strokeBorder(Color.chLine))
            .accessibilityElement(children: .combine)
            .accessibilityLabel(model.program.map { "Tesla Robotaxi referral program status: \($0.statusTitle)" } ?? "Referral program status unavailable")
            .accessibilityIdentifier("referralStatus")
            if let a = model.program?.announcement {
                Text(a).font(.inter(14)).foregroundStyle(Color.chInk).padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.brandGold.opacity(0.08), in: .rect(cornerRadius: 10))
            }
        }
        .padding(.top, 12)
    }
    private var statusColor: Color {
        switch model.program?.status {
        case "active": Color.chOK
        case "paused": Color.orange
        case "ended": Color.chDanger
        case nil: Color.chFog
        default: Color.brandGold
        }
    }

    private var statsGrid: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            stat("Active listings", model.stats.map { "\($0.active)" } ?? "—", nil)
            stat("Community contributors", model.stats.map { "\($0.contributors)" } ?? "—", nil)
            stat("New-rider reward", model.program?.newRiderReward ?? "TBD", "Official, once Tesla confirms")
            stat("Referrer reward", model.program?.referrerReward ?? "TBD", "Official, once Tesla confirms")
        }
    }
    private func stat(_ label: String, _ value: String, _ note: String?) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label.uppercased()).font(.inter(10, .semibold)).tracking(1.2).foregroundStyle(Color.chCaption)
            Text(value).font(.inter(24, .bold)).foregroundStyle(Color.chInk).lineLimit(1).minimumScaleFactor(0.6)
            if let note { Text(note).font(.inter(10)).foregroundStyle(Color.chCaption) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .dataPanel(padding: 14)
        .accessibilityElement(children: .combine)
    }

    private var programCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("PROGRAM STATUS").font(.inter(15, .bold)).tracking(0.8).foregroundStyle(Color.chInk)
            Text(programText).font(.inter(14)).foregroundStyle(Color.chMist).fixedSize(horizontal: false, vertical: true)
            fact("Eligibility", model.program?.eligibility)
            fact("Supported cities", (model.program?.cities.isEmpty ?? true) ? nil : model.program!.cities.map(ReferralsModel.cityName).joined(separator: ", "))
            fact("Referral limits", model.program?.redemptionLimit)
            fact("Allowance resets", model.program?.resetInfo)
            fact("Expiration", model.program?.expirationRule)
            Text(model.program?.lastVerified.map { "Last verified \($0)." } ?? "Not yet verified against an official Tesla source.")
                .font(.inter(12)).foregroundStyle(Color.chCaption)
            ForEach(model.program?.sources ?? [], id: \.self) { s in
                if let url = URL(string: s.url) { Link(s.label, destination: url).font(.inter(12, .semibold)).foregroundStyle(Color.brandGold) }
            }
        }
        .dataPanel()
    }
    private var programText: String {
        if let info = model.program?.info { return info }
        switch model.program?.status {
        case "active": return "Tesla's Robotaxi referral program is active. Terms below come from Tesla's official sources."
        case "paused": return "Tesla's Robotaxi referral program is temporarily paused. Existing listings stay listed; new ones open again when it resumes."
        case "ended": return "Tesla's Robotaxi referral program has ended. Listings may no longer work."
        default: return "Based on the latest verified information, Tesla has not officially confirmed a Robotaxi referral program. When it does, this screen will list the official terms and open for referral listings."
        }
    }
    private func fact(_ label: String, _ value: String?) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).font(.inter(13)).foregroundStyle(Color.chCaption).frame(width: 120, alignment: .leading)
            Text(value ?? ReferralCopy.unknown).font(.inter(13, value == nil ? .regular : .semibold)).italic(value == nil)
                .foregroundStyle(value == nil ? Color.chFog : Color.chInk)
        }
    }

    private var directory: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("COMMUNITY REFERRALS").font(.inter(15, .bold)).tracking(0.8).foregroundStyle(Color.chInk)
            Picker("Sort", selection: Binding(get: { model.sort }, set: { s in
                model.sort = s
                if s == .random { model.seed = Int.random(in: 0..<16) }
                Task { await model.loadPage(using: session.api, reset: true) }
            })) { ForEach(ReferralsModel.Sort.allCases) { Text($0.title).tag($0) } }
                .pickerStyle(.segmented).accessibilityIdentifier("referralSort")
            if let cities = model.program?.cities, !cities.isEmpty {
                Picker("City", selection: Binding(get: { model.city }, set: { c in model.city = c; Task { await model.loadPage(using: session.api, reset: true) } })) {
                    Text("All referrals").tag("")
                    ForEach(cities, id: \.self) { Text(ReferralsModel.cityName($0)).tag($0) }
                }
                .pickerStyle(.menu)
            }
            Text(ReferralCopy.disclosure).font(.inter(12)).foregroundStyle(Color.chCaption).fixedSize(horizontal: false, vertical: true)
            if let error = model.error, model.listings.isEmpty, !model.loading {
                VStack(alignment: .leading, spacing: 10) {
                    InlineMessage(text: error, systemImage: "wifi.exclamationmark")
                    Button("Try again") { Task { await model.loadAll(using: session.api, signedIn: session.token != nil, fresh: true) } }
                        .buttonStyle(GoldButtonStyle(small: true)).accessibilityIdentifier("referralsRetry")
                }
                .accessibilityElement(children: .contain).accessibilityIdentifier("referralsError")
            } else if model.listings.isEmpty && !model.loading {
                EmptyStateCard(title: emptyTitle, text: emptyText).accessibilityIdentifier("referralsEmpty")
            }
            ForEach(model.listings) { r in
                ReferralCardView(listing: r, onReport: { reporting = r }, onCopied: { model.toast = $0 })
            }
            if model.loading && model.listings.isEmpty { ProgressView().frame(maxWidth: .infinity).padding() }
            if model.nextCursor != nil {
                Button("Load more") { Task { await model.loadPage(using: session.api, reset: false) } }
                    .buttonStyle(.bordered).tint(Color.chInk).frame(maxWidth: .infinity)
                    .accessibilityIdentifier("referralsLoadMore")
            }
        }
    }
    private var emptyTitle: String {
        switch model.program?.status {
        case "active": "No referrals listed yet"
        case "paused": "The program is paused"
        case "ended": "The program has ended"
        default: "Referrals open when Tesla launches its program"
        }
    }
    private var emptyText: String {
        switch model.program?.status {
        case "active": "Be the first to share your Robotaxi referral."
        case "paused": "New referrals open again when Tesla resumes the program."
        case "ended": "Tesla's Robotaxi referral program is no longer running."
        default: "Tesla hasn't announced a Robotaxi referral program yet. When it does, community members will list their codes and links here, in a fair rotation."
        }
    }

    private var howItWorks: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("HOW IT WORKS").font(.inter(15, .bold)).tracking(0.8).foregroundStyle(Color.chInk)
            step(1, "Pick a referral", "Copy a code or open a link from the directory. Listings rotate so every contributor gets a fair turn at the top.")
            step(2, "Use it in Tesla's app", model.program?.howToApply ?? "How a referral is applied will follow Tesla's official instructions once the program launches.")
            step(3, "Share your own", "Each CybercabHunter account can keep one active referral listing at a time. It stays listed until you remove or replace it, unless it expires or is removed by moderation. This is CybercabHunter's rule, not Tesla's.")
        }
    }
    private func step(_ n: Int, _ title: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text("\(n)").font(.inter(14, .heavy)).foregroundStyle(Color(hex: 0x1A1204)).frame(width: 28, height: 28).background(Color.brandGold, in: .circle)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.inter(15, .bold)).foregroundStyle(Color.chInk)
                Text(text).font(.inter(13)).foregroundStyle(Color.chFog).fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .dataPanel(padding: 14)
    }

    private var faq: some View {
        let p = model.program
        let known: (String?) -> String = { $0 ?? "\(ReferralCopy.unknown) yet." }
        let items: [(String, String)] = [
            ("Who is eligible?", known(p?.eligibility)), ("What does a new rider get?", known(p?.newRiderReward)), ("What does the referrer get?", known(p?.referrerReward)),
            ("Which cities are supported?", (p?.cities.isEmpty ?? true) ? "\(ReferralCopy.unknown) yet." : p!.cities.map(ReferralsModel.cityName).joined(separator: ", ")),
            ("Does Tesla limit how many times a referral can be used?", known(p?.redemptionLimit)), ("Are Tesla referral links permanent?", known(p?.linkPermanence)),
            ("Does the allowance reset periodically?", known(p?.resetInfo)), ("Do referrals or credits expire?", known(p?.expirationRule)),
            ("Is a first ride required?", known(p?.firstRideRule)), ("How do I apply a referral?", known(p?.howToApply)), ("Does Tesla allow public sharing?", known(p?.publicSharing)),
            ("How do I post my referral?", "Sign in, then tap Post your referral here or on the website. Submissions open once Tesla launches its program."),
            ("How do I edit, delete or replace it?", "Use Edit or Delete in My Referral. After deleting, you can post a new referral right away. One active listing per account is CybercabHunter's rule; listings never expire on a schedule.")
        ]
        return VStack(alignment: .leading, spacing: 6) {
            Text("FREQUENTLY ASKED QUESTIONS").font(.inter(15, .bold)).tracking(0.8).foregroundStyle(Color.chInk)
            ForEach(items, id: \.0) { q, a in
                DisclosureGroup {
                    Text(a).font(.inter(13)).foregroundStyle(Color.chFog).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 4)
                } label: { Text(q).font(.inter(14, .semibold)).foregroundStyle(Color.chInk).multilineTextAlignment(.leading) }
                .tint(Color.brandGold)
                .padding(.vertical, 6)
                Divider().overlay(Color.chLine)
            }
        }
    }
}

/// My Referral: Post (none yet) or my listing with Edit, Copy, Share and Delete.
struct MyReferralCard: View {
    let model: ReferralsModel
    let signedIn: Bool
    let onPost: () -> Void
    let onEdit: (ReferralListing) -> Void
    let onDelete: () -> Void
    @Environment(\.openSignIn) private var openSignIn

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let listing = model.mine?.listing {
                HStack {
                    Text("MY REFERRAL").font(.inter(15, .bold)).tracking(0.8).foregroundStyle(Color.chInk)
                    Spacer()
                    Text(listing.status == "active" ? "ACTIVE" : listing.status.uppercased()).font(.inter(10, .bold)).tracking(1)
                        .foregroundStyle(listing.status == "active" ? Color.chOK : Color.chDanger)
                        .padding(.horizontal, 8).padding(.vertical, 3).overlay(Capsule().strokeBorder(Color.chLine))
                }
                if let code = listing.code { CodeChip(code: code) }
                if let link = listing.link { Text(link).font(.inter(12)).foregroundStyle(Color.chFog).textSelection(.enabled) }
                Text(["Listed \(listing.listedOn ?? "")", listing.updatedOn.flatMap { $0 != listing.listedOn ? "Updated \($0)" : nil }].compactMap { $0 }.joined(separator: " · "))
                    .font(.inter(12)).foregroundStyle(Color.chCaption)
                FlowButtons {
                    if model.mine?.canEdit == true { Button("Edit referral") { onEdit(listing) }.buttonStyle(GoldButtonStyle(small: true)).accessibilityIdentifier("referralEdit") }
                    if let code = listing.code { Button("Copy code") { UIPasteboard.general.string = code; model.toast = "Code copied" }.buttonStyle(OutlineSmall()) }
                    if let link = listing.link { Button("Copy link") { UIPasteboard.general.string = link; model.toast = "Link copied" }.buttonStyle(OutlineSmall()) }
                    ShareLink(item: listing.shareURL, message: Text(listing.code.map { "My Tesla Robotaxi referral code: \($0)" } ?? "My Tesla Robotaxi referral")) { Text("Share referral") }
                        .buttonStyle(OutlineSmall()).accessibilityIdentifier("referralShare")
                    Button("Delete referral", action: onDelete).buttonStyle(OutlineSmall()).accessibilityIdentifier("referralDelete")
                }
                Text(ReferralCopy.oneListing).font(.inter(12)).foregroundStyle(Color.chFog).fixedSize(horizontal: false, vertical: true)
            } else {
                Text("POST YOUR REFERRAL").font(.inter(15, .bold)).tracking(0.8).foregroundStyle(Color.chInk)
                if !signedIn {
                    Text(model.program?.submissionsOpen == true ? "Sign in to share your Robotaxi referral with the community." : "Referral posting opens when Tesla launches its Robotaxi referral program. Sign in now so you're ready.")
                        .font(.inter(13)).foregroundStyle(Color.chFog)
                    Button("Sign in to post") { openSignIn() }.buttonStyle(GoldButtonStyle()).accessibilityIdentifier("referralSignIn")
                } else if model.mine?.blocked == true {
                    Text("Referral posting is disabled for this account.").font(.inter(13)).foregroundStyle(Color.chFog)
                } else {
                    Text(model.mine?.submissionsOpen == true ? "Share your Tesla Robotaxi referral with riders. Your listing stays up until you remove or replace it." : "Referral posting opens when Tesla launches its Robotaxi referral program.")
                        .font(.inter(13)).foregroundStyle(Color.chFog)
                    Button("Post your referral", action: onPost).buttonStyle(GoldButtonStyle())
                        .disabled(model.mine?.canSubmit != true)
                        .accessibilityIdentifier("referralPost")
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(LinearGradient(colors: [Color.brandGold.opacity(0.08), Color.chSurface], startPoint: .topLeading, endPoint: .bottomTrailing), in: .rect(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Color.brandGold.opacity(0.3)))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("myReferral")
    }
}

struct ReferralCardView: View {
    let listing: ReferralListing
    let onReport: () -> Void
    let onCopied: (String) -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                PersonAvatar(name: listing.contributor.name, url: SocialAuthor.avatarURL(listing.contributor.avatarUrl), anonymous: listing.contributor.anonymous, size: 34)
                VStack(alignment: .leading, spacing: 2) {
                    Text(listing.contributor.anonymous ? "Anonymous" : listing.contributor.name).font(.inter(14, .semibold)).foregroundStyle(Color.chInk).lineLimit(1)
                    Text(["Listed \(listing.listedOn ?? "")", listing.city.map(ReferralsModel.cityName)].compactMap { $0 }.joined(separator: " · ")).font(.inter(11)).foregroundStyle(Color.chCaption)
                }
                Spacer()
                Button("Report", action: onReport).font(.inter(12)).foregroundStyle(Color.chFog).accessibilityLabel("Report this referral")
            }
            if let code = listing.code { CodeChip(code: code) }
            FlowButtons {
                if let code = listing.code { Button("Copy code") { UIPasteboard.general.string = code; onCopied("Code copied") }.buttonStyle(GoldButtonStyle(small: true)) }
                if let link = listing.link, let url = URL(string: link) {
                    Link(destination: url) { Text("Use referral") }.buttonStyle(OutlineSmall())
                    Button("Copy link") { UIPasteboard.general.string = link; onCopied("Link copied") }.buttonStyle(OutlineSmall())
                }
            }
        }
        .dataPanel(padding: 14)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("referralCard")
    }
}

struct CodeChip: View {
    let code: String
    var body: some View {
        Text(code).font(.system(size: 18, weight: .bold, design: .monospaced)).tracking(1.5).foregroundStyle(Color.chInk)
            .padding(.horizontal, 12).padding(.vertical, 8)
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Color.brandGold.opacity(0.5), style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
            .textSelection(.enabled)
            .accessibilityLabel("Referral code \(code)")
    }
}

struct OutlineSmall: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.inter(13, .semibold)).foregroundStyle(Color.chInk)
            .padding(.horizontal, 12).frame(minHeight: 34)
            .overlay(Capsule().strokeBorder(Color.chInk.opacity(0.2)))
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/// Buttons in rows that wrap onto the next line instead of squeezing.
struct FlowButtons<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View { WrapLayout(spacing: 8) { content } }
}

struct WrapLayout: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(width: proposal.width ?? .infinity, subviews)
        return CGSize(width: proposal.width ?? rows.map(\.width).max() ?? 0, height: rows.reduce(0) { $0 + $1.height } + spacing * CGFloat(max(0, rows.count - 1)))
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in arrange(width: bounds.width, subviews) {
            var x = bounds.minX
            for i in row.items {
                let size = subviews[i].sizeThatFits(.unspecified)
                subviews[i].place(at: CGPoint(x: x, y: y + (row.height - size.height) / 2), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }
    private struct Row { var items: [Int] = []; var width: CGFloat = 0; var height: CGFloat = 0 }
    private func arrange(width: CGFloat, _ subviews: Subviews) -> [Row] {
        var rows = [Row()]
        for (i, v) in subviews.enumerated() {
            let size = v.sizeThatFits(.unspecified)
            if !rows[rows.count - 1].items.isEmpty && rows[rows.count - 1].width + spacing + size.width > width { rows.append(Row()) }
            let gap = rows[rows.count - 1].items.isEmpty ? 0 : spacing
            rows[rows.count - 1].items.append(i)
            rows[rows.count - 1].width += gap + size.width
            rows[rows.count - 1].height = max(rows[rows.count - 1].height, size.height)
        }
        return rows
    }
}

struct ReferralFormSheet: View {
    let model: ReferralsModel
    let editing: ReferralListing?
    let done: () async -> Void
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var code = ""
    @State private var link = ""
    @State private var city = ""
    @State private var expires: Date?
    @State private var error: String?
    @State private var saving = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Referral code", text: $code).textInputAutocapitalization(.characters).autocorrectionDisabled().accessibilityIdentifier("referralFormCode")
                    TextField("Official Tesla referral link", text: $link).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .disabled(model.program?.acceptsLinks != true).accessibilityIdentifier("referralFormLink")
                } footer: {
                    Text(model.program?.acceptsLinks == true ? "Enter your code, your official link, or both if they are the same referral." : "Links open once Tesla's official link format is confirmed. Post your code for now.")
                }
                if let cities = model.program?.cities, !cities.isEmpty {
                    Picker("City", selection: $city) { Text("Not city-specific").tag(""); ForEach(cities, id: \.self) { Text(ReferralsModel.cityName($0)).tag($0) } }
                }
                if model.program?.expirationRule != nil {
                    DatePicker("Expires", selection: Binding(get: { expires ?? .now.addingTimeInterval(86400 * 30) }, set: { expires = $0 }), in: Date.now..., displayedComponents: .date)
                }
                if let error { Section { Text(error).foregroundStyle(Color(hex: 0xF08A84)).accessibilityIdentifier("referralFormError") } }
            }
            .scrollContentBackground(.hidden).background(Color.chBackground)
            .navigationTitle(editing == nil ? "Post your referral" : "Edit your referral")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(editing == nil ? "Post" : "Save") {
                        Task {
                            saving = true
                            let day = expires.map { $0.formatted(.iso8601.year().month().day()) }
                            error = await model.save(code: code, link: link, city: city, expiresOn: day, editing: editing != nil, using: session.api)
                            saving = false
                            if error == nil { dismiss(); await done() }
                        }
                    }
                    .disabled(saving || (code.isEmpty && link.isEmpty))
                    .accessibilityIdentifier("referralFormSubmit")
                }
            }
            .onAppear { code = editing?.code ?? ""; link = editing?.link ?? ""; city = editing?.city ?? "" }
        }
    }
}

struct ReferralReportSheet: View {
    let model: ReferralsModel
    let listing: ReferralListing
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openSignIn) private var openSignIn
    @State private var reason = "invalid_code"
    @State private var details = ""
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                if session.token == nil {
                    Section { Text("Sign in to report a referral."); Button("Sign in") { dismiss(); openSignIn() } }
                } else {
                    Picker("Reason", selection: $reason) { ForEach(ReferralCopy.reportReasons, id: \.0) { Text($0.1).tag($0.0) } }.pickerStyle(.inline)
                    Section("Details (optional)") { TextField("What's wrong?", text: $details, axis: .vertical).lineLimit(2...5) }
                    if let error { Section { Text(error).foregroundStyle(Color(hex: 0xF08A84)) } }
                }
            }
            .scrollContentBackground(.hidden).background(Color.chBackground)
            .navigationTitle("Report referral").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                if session.token != nil {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Send") { Task { error = await model.report(listing.id, reason: reason, details: details, using: session.api); if error == nil { dismiss() } } }
                    }
                }
            }
        }
    }
}
