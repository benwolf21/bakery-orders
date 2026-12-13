import Foundation

struct ApiError: LocalizedError {
    let status: Int
    let message: String
    var fields: [String: String] = [:]
    var balanceCents: Int? = nil
    var code: String? = nil
    var errorDescription: String? { message }
}

@MainActor
final class API {
    var baseURL: URL?
    let session: URLSession = {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 15
        config.waitsForConnectivity = false
        config.httpCookieAcceptPolicy = .always
        config.protocolClasses = [DemoURLProtocol.self] + (config.protocolClasses ?? [])
        return URLSession(configuration: config)
    }()
    private let decoder: JSONDecoder = { let d = JSONDecoder(); d.keyDecodingStrategy = .convertFromSnakeCase; return d }()

    func raw(_ method: String, _ path: String, body: [String: Any]? = nil, timeout: TimeInterval = 15) async throws -> Data {
        guard let base = baseURL, let url = URL(string: path, relativeTo: base) else { throw ApiError(status: 0, message: t("Enter the server address first.")) }
        var request = URLRequest(url: url, timeoutInterval: timeout)
        request.httpMethod = method
        request.setValue(currentLang.rawValue, forHTTPHeaderField: "x-lang")
        if method != "GET" {
            request.setValue("1", forHTTPHeaderField: "x-bakery")
            let who = UserDefaults.standard.integer(forKey: "personId")
            if who > 0 { request.setValue(String(who), forHTTPHeaderField: "x-bakery-person") }
        }
        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "content-type")
        }
        let data: Data, response: URLResponse
        do { (data, response) = try await session.data(for: request) } catch {
            throw ApiError(status: 0, message: t("Cannot reach the orders server. Check your phone's internet or Wi-Fi."))
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status >= 400 {
            let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            var fields: [String: String] = [:]
            var balance: Int? = nil, code: String? = nil
            for (key, value) in (json?["fields"] as? [String: Any]) ?? [:] {
                if key == "balance_cents" { balance = value as? Int }
                else if key == "code" { code = value as? String }
                else { fields[key] = "\(value)" }
            }
            if status == 401, path != "/api/login", !path.hasPrefix("/api/c/") { NotificationCenter.default.post(name: .signedOut, object: nil) } // a customer's wrong password must not sign the staff out
            throw ApiError(status: status, message: json?["error"] as? String ?? t("Something went wrong."), fields: fields, balanceCents: balance, code: code)
        }
        return data
    }

    func get<T: Decodable>(_ path: String, as type: T.Type, timeout: TimeInterval = 15) async throws -> T { try decode(type, from: try await raw("GET", path, timeout: timeout)) }
    func call<T: Decodable>(_ method: String, _ path: String, body: [String: Any] = [:], as type: T.Type) async throws -> T { try decode(type, from: try await raw(method, path, body: body)) }
    func send(_ method: String, _ path: String, body: [String: Any] = [:]) async throws { _ = try await raw(method, path, body: body) }

    private func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        do { return try decoder.decode(type, from: data) } catch {
            throw ApiError(status: 0, message: "The app and the orders server do not match (\(error.localizedDescription)). Update the app.")
        }
    }
}

extension Notification.Name { static let signedOut = Notification.Name("BakeryOrdersSignedOut") }
