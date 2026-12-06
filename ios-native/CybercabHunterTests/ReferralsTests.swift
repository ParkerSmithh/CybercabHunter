import Testing
import Foundation
@testable import CybercabHunter

/// The Referrals screen talks to the same endpoints as the website (worker/referrals.js),
/// so a listing made on one shows on the other; the server's answers decide everything.
@MainActor
@Suite struct ReferralsTests {
    static let program = #"{"program":{"status":"awaiting_launch","submissions_enabled":false,"submissions_open":false,"cities":[],"allowed_domains":[],"code_pattern":null,"sources":[],"last_verified":null},"stats":{"active":0,"contributors":0}}"#
    static let listing = #"{"id":"11111111-2222-4333-8444-555555555555","code":"BOBTEST1","link":null,"city":null,"expires_on":null,"status":"active","listed_on":"2026-12-05","updated_on":null,"contributor":{"name":"Bob B","handle":"bob_b","avatar_url":null,"anonymous":false}}"#

    @Test func decodesTheProgramBeforeLaunch() throws {
        let r = try APIClient.makeDecoder().decode(ReferralProgramResponse.self, from: Data(Self.program.utf8))
        #expect(r.program.statusTitle == "Awaiting official launch" && !r.program.submissionsOpen && !r.program.acceptsLinks)
        #expect(r.program.newRiderReward == nil && r.program.referrerReward == nil, "no reward is claimed before Tesla confirms one")
    }

    @Test func loadsProgramDirectoryAndMyListing() async throws {
        let s = StubServer()
        s.responses = [
            "GET /api/referrals/program": (200, Self.program),
            "GET /api/referrals": (200, #"{"sort":"recommended","referrals":[\#(Self.listing)],"next_cursor":"1.0.5"}"#),
            "GET /api/referrals/mine": (200, #"{"signed_in":true,"listing":\#(Self.listing),"blocked":false,"submissions_open":false,"can_submit":false,"can_edit":false,"can_delete":true,"moderator":false}"#)
        ]
        let model = ReferralsModel()
        await model.loadAll(using: s.api(), signedIn: true)
        #expect(model.program?.status == "awaiting_launch")
        #expect(model.listings.map(\.code) == ["BOBTEST1"] && model.nextCursor == "1.0.5")
        #expect(model.mine?.listing?.code == "BOBTEST1" && model.mine?.canDelete == true)
        #expect(s.requests.contains { $0.0.url?.path == "/api/referrals/mine" && $0.0.value(forHTTPHeaderField: "Authorization") == "Bearer s-test" })
        #expect(s.requests.first { $0.0.url?.path == "/api/referrals" }?.0.value(forHTTPHeaderField: "Authorization") == nil, "the public directory is requested without a session (cacheable)")
    }

    @Test func aSecondReferralShowsTheServersMessage() async throws {
        let s = StubServer()
        s.responses = ["POST /api/referrals": (409, #"{"success":false,"error":"already_active","message":"You already have an active referral. Edit or delete your existing referral to post a different one."}"#)]
        let error = await ReferralsModel().save(code: "OTHER1", link: "", city: nil, expiresOn: nil, editing: false, using: s.api())
        #expect(error == ReferralCopy.alreadyActive)
    }

    @Test func createEditAndDeleteUseTheSharedEndpoints() async throws {
        let s = StubServer()
        s.responses = [
            "POST /api/referrals": (201, #"{"success":true,"message":"Your referral is now active. It will remain listed until you remove or replace it, unless it expires or is removed by moderation.","listing":\#(Self.listing)}"#),
            "PATCH /api/referrals/mine": (200, #"{"success":true,"listing":\#(Self.listing)}"#),
            "DELETE /api/referrals/mine": (200, #"{"success":true,"message":"Your referral has been removed. You can submit a new referral at any time."}"#)
        ]
        let model = ReferralsModel()
        #expect(await model.save(code: " bobtest1 ", link: "", city: nil, expiresOn: nil, editing: false, using: s.api()) == nil)
        #expect(model.toast == ReferralCopy.created)
        let created = try #require(s.requests.first { $0.0.httpMethod == "POST" })
        let body = try JSONSerialization.jsonObject(with: created.1) as? [String: Any]
        #expect(body?["code"] as? String == "bobtest1", "the server normalizes; the app sends what was typed, trimmed")
        #expect(body?["link"] is NSNull)
        #expect(await model.save(code: "BOBTEST2", link: "", city: nil, expiresOn: nil, editing: true, using: s.api()) == nil)
        #expect(s.requests.contains { $0.0.httpMethod == "PATCH" && $0.0.url?.path == "/api/referrals/mine" })
        #expect(await model.delete(using: s.api()) == nil && model.toast == ReferralCopy.deleted)
    }

    @Test func emptyFormNeverCallsTheServer() async {
        let s = StubServer()
        let error = await ReferralsModel().save(code: "  ", link: "", city: nil, expiresOn: nil, editing: false, using: s.api())
        #expect(error == ReferralCopy.error("code_or_link_required") && s.requests.isEmpty)
    }

    @Test func everyServerErrorHasWords() {
        for code in ["already_active", "submissions_closed", "posting_blocked", "invalid_code", "invalid_link", "links_not_accepted_yet", "link_domain_not_allowed",
                     "code_link_mismatch", "duplicate_code", "duplicate_link", "referral_blocked", "rate_limited", "already_reported", "cannot_report_own"] {
            #expect(ReferralCopy.error(code) != ReferralCopy.error(nil), "\(code)")
        }
    }

    @Test func shareUsesTheOfficialLinkOrTheListingPage() throws {
        let l = try APIClient.makeDecoder().decode(ReferralListing.self, from: Data(Self.listing.utf8))
        #expect(l.shareURL.absoluteString.hasSuffix("/referrals?r=11111111-2222-4333-8444-555555555555"))
    }
}
