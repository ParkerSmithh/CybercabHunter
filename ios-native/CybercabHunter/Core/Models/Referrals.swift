import Foundation

// Robotaxi referral directory (worker/referrals.js; the website's /referrals).
// The server is the authority on every rule: one active listing per account,
// what a valid code or link is, and when submissions are open.

/// GET /api/referrals/program: the program as an administrator last published it.
struct ReferralProgram: Decodable, Sendable, Equatable {
    struct Source: Decodable, Sendable, Equatable, Hashable { let label: String; let url: String }
    let status: String
    let submissionsEnabled: Bool
    let submissionsOpen: Bool
    let cities: [String]
    let allowedDomains: [String]
    let codePattern: String?
    let sources: [Source]
    let lastVerified: String?
    let eligibility: String?
    let newRiderReward: String?
    let referrerReward: String?
    let info: String?
    let announcement: String?
    let expirationRule: String?
    let redemptionLimit: String?
    let resetInfo: String?
    let linkPermanence: String?
    let publicSharing: String?
    let firstRideRule: String?
    let howToApply: String?
    let codeHint: String?

    var statusTitle: String {
        switch status {
        case "active": "Active"
        case "paused": "Temporarily paused"
        case "ended": "Ended"
        default: "Awaiting official launch"
        }
    }
    var acceptsLinks: Bool { !allowedDomains.isEmpty }
}

struct ReferralStats: Decodable, Sendable, Equatable { let active: Int; let contributors: Int }
struct ReferralProgramResponse: Decodable, Sendable, Equatable { let program: ReferralProgram; let stats: ReferralStats }

/// One listing as the public sees it (no account ids; a private account is Anonymous).
struct ReferralListing: Decodable, Sendable, Equatable, Identifiable, Hashable {
    struct Contributor: Decodable, Sendable, Equatable, Hashable {
        let name: String
        let handle: String?
        let avatarUrl: String?
        let anonymous: Bool
    }
    let id: String
    let code: String?
    let link: String?
    let city: String?
    let expiresOn: String?
    let status: String
    let listedOn: String?
    let updatedOn: String?
    let contributor: Contributor

    /// The share address: the official link when there is one, else this listing on the site.
    var shareURL: URL { link.flatMap(URL.init(string:)) ?? AppConfig.webURL("/referrals?r=\(id)") }
}

struct ReferralPage: Decodable, Sendable, Equatable {
    let referrals: [ReferralListing]
    let nextCursor: String?
}

/// GET /api/referrals/mine.
struct MyReferral: Decodable, Sendable, Equatable {
    let listing: ReferralListing?
    let blocked: Bool
    let submissionsOpen: Bool
    let canSubmit: Bool
    let canEdit: Bool
    let canDelete: Bool
}

struct ReferralWriteResult: Decodable, Sendable, Equatable {
    let success: Bool
    let message: String?
    let listing: ReferralListing?
}

enum ReferralCopy {
    static let alreadyActive = "You already have an active referral. Edit or delete your existing referral to post a different one."
    static let created = "Your referral is now active. It will remain listed until you remove or replace it, unless it expires or is removed by moderation."
    static let deleted = "Your referral has been removed. You can submit a new referral at any time."
    static let oneListing = "You can have one active referral listing at a time. Your referral will remain listed until you remove or replace it, unless it expires or is removed by moderation."
    static let unknown = "Not confirmed by Tesla"
    static let disclosure = "Contributors may receive benefits when their referrals are used. A listing only passed CybercabHunter's format check; it is not verified by Tesla and may not work. Copies and clicks are not tracked."

    /// The server's error codes, in words.
    static func error(_ code: String?) -> String {
        switch code {
        case "already_active": alreadyActive
        case "submissions_closed": "Referral submissions are not open right now."
        case "posting_blocked": "Referral posting is disabled for this account."
        case "invalid_code": "That code doesn't look like a referral code. Use letters, numbers, dashes or underscores."
        case "invalid_link": "Use the full https:// referral link from Tesla."
        case "links_not_accepted_yet": "Referral links aren't accepted until Tesla's official link format is confirmed. Post your code instead."
        case "link_domain_not_allowed": "Only official Tesla referral links are accepted."
        case "code_link_mismatch": "The code and the link must be the same referral. Remove one, or use the link that contains your code."
        case "code_or_link_required": "Enter a referral code or an official referral link."
        case "duplicate_code": "That code is already listed by another account."
        case "duplicate_link": "That link is already listed by another account."
        case "referral_blocked": "That referral was removed by moderation and can't be listed again."
        case "invalid_city": "Choose one of the listed cities."
        case "expiry_in_past", "invalid_expiry": "Enter a valid future date."
        case "rate_limited": "Too many changes in a short time. Try again later."
        case "no_active_referral": "You don't have an active referral."
        case "already_reported": "You've already reported this referral."
        case "cannot_report_own": "You can't report your own referral."
        default: "Something went wrong. Please try again."
        }
    }

    static let reportReasons: [(String, String)] = [("invalid_code", "Invalid code"), ("expired", "Expired referral"), ("incorrect_reward", "Incorrect reward information"),
        ("suspicious_link", "Suspicious link"), ("spam", "Spam"), ("duplicate", "Duplicate referral"), ("other", "Other")]
}
