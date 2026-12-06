import Foundation
import Observation

/// The Referrals screen: the program, one page of the directory at a time, and
/// my listing. Every write goes to the same endpoints as the website, so the
/// two always show the same listing; after each write the screen reloads from
/// the server rather than guessing.
@MainActor
@Observable
final class ReferralsModel {
    enum Sort: String, CaseIterable, Identifiable { case recommended, newest, random; var id: String { rawValue }; var title: String { rawValue.capitalized } }

    var program: ReferralProgram?
    var stats: ReferralStats?
    var mine: MyReferral?
    var listings: [ReferralListing] = []
    var nextCursor: String?
    var sort: Sort = .recommended
    var city: String = ""
    var seed = Int.random(in: 0..<16)
    var loading = false
    var error: String?
    var toast: String?

    /// `fresh` after my own write: skip this device's 60 s HTTP copy (the edge already has the new version).
    func loadAll(using api: APIClient, signedIn: Bool, fresh: Bool = false) async {
        async let p: Void = loadProgram(using: api, fresh: fresh)
        async let m: Void = loadMine(using: api, signedIn: signedIn)
        _ = await (p, m)
        await loadPage(using: api, reset: true, fresh: fresh)
    }

    func loadProgram(using api: APIClient, fresh: Bool = false) async {
        do {
            let r: ReferralProgramResponse = try await api.get("/api/referrals/program", fresh: fresh)
            program = r.program; stats = r.stats; error = nil
        } catch { if program == nil { self.error = (error as? APIError)?.errorDescription ?? "Couldn't load referrals." } }
    }

    func loadMine(using api: APIClient, signedIn: Bool) async {
        guard signedIn else { mine = nil; return }
        mine = try? await api.get("/api/referrals/mine", authenticated: true, fresh: true)
    }

    func loadPage(using api: APIClient, reset: Bool, fresh: Bool = false) async {
        if loading { return }
        loading = true
        defer { loading = false }
        var q = [URLQueryItem(name: "sort", value: sort.rawValue)]
        if sort == .random { q.append(URLQueryItem(name: "seed", value: String(seed))) }
        if !city.isEmpty { q.append(URLQueryItem(name: "city", value: city)) }
        if !reset, let c = nextCursor { q.append(URLQueryItem(name: "cursor", value: c)) }
        do {
            let page: ReferralPage = try await api.get("/api/referrals", query: q, fresh: fresh)
            error = nil
            listings = reset ? page.referrals : listings + page.referrals.filter { n in !listings.contains { $0.id == n.id } }
            nextCursor = page.nextCursor
        } catch {
            if reset { listings = []; nextCursor = nil; self.error = (error as? APIError)?.errorDescription ?? "Couldn't load referrals." }
        }
    }

    /// Create (no listing yet) or edit (my listing). On a refusal the listing stays as the server has it.
    func save(code: String, link: String, city: String?, expiresOn: String?, editing: Bool, using api: APIClient) async -> String? {
        var body: [String: Any] = [:]
        let c = code.trimmingCharacters(in: .whitespacesAndNewlines), l = link.trimmingCharacters(in: .whitespacesAndNewlines)
        if c.isEmpty && l.isEmpty { return ReferralCopy.error("code_or_link_required") }
        body["code"] = c.isEmpty ? NSNull() : c
        body["link"] = l.isEmpty ? NSNull() : l
        body["city"] = (city ?? "").isEmpty ? NSNull() : city!
        body["expires_on"] = (expiresOn ?? "").isEmpty ? NSNull() : expiresOn!
        do {
            let r: ReferralWriteResult = try await api.send(editing ? "/api/referrals/mine" : "/api/referrals", method: editing ? "PATCH" : "POST", body: JSONBody.make(body))
            toast = editing ? "Your referral was updated." : (r.message ?? ReferralCopy.created)
            return nil
        } catch APIError.http(_, let code) {
            return ReferralCopy.error(code)
        } catch {
            return (error as? APIError)?.errorDescription ?? ReferralCopy.error(nil)
        }
    }

    func delete(using api: APIClient) async -> String? {
        do {
            let r: ReferralWriteResult = try await api.send("/api/referrals/mine", method: "DELETE")
            toast = r.message ?? ReferralCopy.deleted
            return nil
        } catch APIError.http(_, let code) { return ReferralCopy.error(code) } catch { return (error as? APIError)?.errorDescription ?? ReferralCopy.error(nil) }
    }

    func report(_ id: String, reason: String, details: String, using api: APIClient) async -> String? {
        var body: [String: Any] = ["reason": reason]
        if !details.isEmpty { body["details"] = details }
        struct Reported: Decodable, Sendable { let reported: Bool? }
        do {
            let _: Reported = try await api.send("/api/referrals/\(id)/report", method: "POST", body: JSONBody.make(body))
            toast = "Thanks. A moderator will review it."
            return nil
        } catch APIError.http(_, let code) { return ReferralCopy.error(code) } catch { return (error as? APIError)?.errorDescription ?? ReferralCopy.error(nil) }
    }

    static func cityName(_ key: String) -> String { WebData.zones.cities.first { $0.key == key }?.name ?? key.capitalized }
}
