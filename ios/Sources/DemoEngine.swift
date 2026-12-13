import Foundation
import JavaScriptCore
import SQLite3
import CryptoKit

/// Runs the bakery server code inside the phone, with its own database, so the whole app works with no Mac.
final class DemoEngine: @unchecked Sendable {
    static let shared = DemoEngine()
    static let host = "demo.bakery"
    static let address = "http://demo.bakery"

    struct Reply { var head: (Int, [String: String]) -> Void; var data: (Data) -> Void; var end: () -> Void }

    var scriptURL: URL? = Bundle.main.url(forResource: "demo-engine", withExtension: "js")
    var databasePath: String = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Demo", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("demo.sqlite").path
    }()

    private let queue = DispatchQueue(label: "bakery.demo.engine")
    private var context: JSContext?
    private var db: OpaquePointer?
    private var nextId = 0
    private var replies: [Int: Reply] = [:]
    private var timers: [Int: DispatchSourceTimer] = [:]
    private var cookie = UserDefaults.standard.string(forKey: "demoCookie") ?? ""
    var log: (String) -> Void = { print("[demo] \($0)") }

    @discardableResult
    func perform(method: String, path: String, headers: [String: String], body: Data?, reply: Reply) -> Int {
        let id = queue.sync { nextId += 1; return nextId }
        queue.async { [self] in
            guard let ctx = startedContext() else {
                reply.head(500, ["content-type": "application/json"]); reply.data(Data(#"{"error":"The demo could not start."}"#.utf8)); reply.end(); return
            }
            replies[id] = reply
            var sent = headers.reduce(into: [String: String]()) { $0[$1.key.lowercased()] = $1.value }
            if !cookie.isEmpty { sent["cookie"] = cookie }
            let headerJSON = String(data: (try? JSONSerialization.data(withJSONObject: sent)) ?? Data("{}".utf8), encoding: .utf8) ?? "{}"
            let bodyText: Any = body.flatMap { String(data: $0, encoding: .utf8) } ?? NSNull()
            ctx.objectForKeyedSubscript("__handle").call(withArguments: [id, method, path, headerJSON, bodyText])
        }
        return id
    }

    func cancel(_ id: Int) {
        queue.async { [self] in
            replies[id] = nil
            context?.objectForKeyedSubscript("__close").call(withArguments: [id])
        }
    }

    func reset() {
        queue.sync {
            timers.values.forEach { $0.cancel() }; timers = [:]
            replies = [:]; context = nil
            if let db { sqlite3_close(db); self.db = nil }
            for suffix in ["", "-wal", "-shm"] { try? FileManager.default.removeItem(atPath: databasePath + suffix) }
            cookie = ""; UserDefaults.standard.removeObject(forKey: "demoCookie")
        }
    }

    private func startedContext() -> JSContext? {
        if let context { return context }
        guard let scriptURL, let source = try? String(contentsOf: scriptURL, encoding: .utf8), let ctx = JSContext() else { return nil }
        ctx.exceptionHandler = { [weak self] _, error in self?.log("JS error: \(error?.toString() ?? "?")") }
        installNatives(ctx)
        ctx.evaluateScript(source)
        ctx.objectForKeyedSubscript("__start").call(withArguments: [databasePath])
        context = ctx
        return ctx
    }

    private func installNatives(_ ctx: JSContext) {
        let native = JSValue(newObjectIn: ctx)!
        let log: @convention(block) (String) -> Void = { [weak self] text in self?.log(text) }
        let randomHex: @convention(block) (Int) -> String = { count in (0..<count).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined() }
        let sha256: @convention(block) (String) -> String = { text in Self.hex(Self.sha(Data(text.utf8), 256)) }
        let sha1: @convention(block) (String) -> String = { text in Self.hex(Self.sha(Data(text.utf8), 1)) }
        let dbOpen: @convention(block) (String) -> String = { [weak self] path in self?.open(path) ?? "{}" }
        let dbExec: @convention(block) (String) -> String = { [weak self] sql in self?.exec(sql) ?? "{}" }
        let dbRun: @convention(block) (String, String) -> String = { [weak self] sql, params in self?.run(sql, params) ?? "{}" }
        let dbAll: @convention(block) (String, String) -> String = { [weak self] sql, params in self?.all(sql, params) ?? "[]" }
        let setTimer: @convention(block) (Int, Double, Bool) -> Void = { [weak self] id, ms, repeating in self?.setTimer(id, ms, repeating) }
        let clearTimer: @convention(block) (Int) -> Void = { [weak self] id in self?.timers.removeValue(forKey: id)?.cancel() }
        let respond: @convention(block) (Int, String, String) -> Void = { [weak self] id, kind, payload in self?.respond(id, kind, payload) }
        for (name, block) in [("log", log), ("randomHex", randomHex), ("sha256", sha256), ("sha1", sha1), ("dbOpen", dbOpen), ("dbExec", dbExec), ("dbRun", dbRun), ("dbAll", dbAll), ("setTimer", setTimer), ("clearTimer", clearTimer), ("respond", respond)] as [(String, Any)] {
            native.setObject(block, forKeyedSubscript: name as NSString)
        }
        ctx.setObject(native, forKeyedSubscript: "__native" as NSString)
    }

    private func respond(_ id: Int, _ kind: String, _ payload: String) {
        guard let reply = replies[id] else { return }
        switch kind {
        case "head":
            let object = (try? JSONSerialization.jsonObject(with: Data(payload.utf8))) as? [String: Any] ?? [:]
            var headers = (object["headers"] as? [String: Any] ?? [:]).mapValues { "\($0)" }
            if let setCookie = headers.removeValue(forKey: "set-cookie") { storeCookie(setCookie) }
            reply.head(object["status"] as? Int ?? 200, headers)
        case "text": reply.data(Data(payload.utf8))
        case "base64": reply.data(Data(base64Encoded: payload) ?? Data())
        default: reply.end(); replies[id] = nil
        }
    }

    private func storeCookie(_ header: String) {
        // A small cookie jar: the staff sign-in (sid) and the customer sign-in (csid) live side by side.
        let first = header.split(separator: ";").first.map(String.init) ?? ""
        let name = first.split(separator: "=", maxSplits: 1).first.map(String.init) ?? ""
        var jar = cookie.split(separator: ";").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty && !$0.hasPrefix(name + "=") }
        if !header.contains("Max-Age=0") { jar.append(first) }
        cookie = jar.joined(separator: "; ")
        UserDefaults.standard.set(cookie, forKey: "demoCookie")
    }

    private func setTimer(_ id: Int, _ ms: Double, _ repeating: Bool) {
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + ms / 1000, repeating: repeating ? max(ms, 1) / 1000 : .infinity)
        timer.setEventHandler { [weak self] in
            if !repeating { self?.timers[id] = nil }
            self?.context?.objectForKeyedSubscript("__fire").call(withArguments: [id])
        }
        timers[id] = timer
        timer.resume()
    }

    // MARK: sqlite

    private func open(_ path: String) -> String {
        if db != nil { return "{}" }
        return sqlite3_open(path, &db) == SQLITE_OK ? "{}" : failure()
    }

    private func failure() -> String {
        let message = db.map { String(cString: sqlite3_errmsg($0)) } ?? "database is not open"
        return "{\"__error\":\(Self.quote(message))}"
    }

    private func exec(_ sql: String) -> String {
        sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK ? "{}" : failure()
    }

    private func prepared(_ sql: String, _ params: String) -> OpaquePointer? {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return nil }
        let values = (try? JSONSerialization.jsonObject(with: Data(params.utf8))) as? [Any] ?? []
        for (index, value) in values.enumerated() {
            let slot = Int32(index + 1)
            if value is NSNull { sqlite3_bind_null(statement, slot) }
            else if let number = value as? NSNumber {
                if CFGetTypeID(number) == CFBooleanGetTypeID() { sqlite3_bind_int64(statement, slot, number.boolValue ? 1 : 0) }
                else if CFNumberIsFloatType(number) { sqlite3_bind_double(statement, slot, number.doubleValue) }
                else { sqlite3_bind_int64(statement, slot, number.int64Value) }
            } else if let text = value as? String { sqlite3_bind_text(statement, slot, text, -1, unsafeBitCast(-1, to: sqlite3_destructor_type.self)) }
            else { sqlite3_bind_null(statement, slot) }
        }
        return statement
    }

    private func run(_ sql: String, _ params: String) -> String {
        guard let statement = prepared(sql, params) else { return failure() }
        defer { sqlite3_finalize(statement) }
        var code = sqlite3_step(statement)
        while code == SQLITE_ROW { code = sqlite3_step(statement) }
        guard code == SQLITE_DONE else { return failure() }
        return "{\"changes\":\(sqlite3_changes(db)),\"lastInsertRowid\":\(sqlite3_last_insert_rowid(db))}"
    }

    private func all(_ sql: String, _ params: String) -> String {
        guard let statement = prepared(sql, params) else { return failure() }
        defer { sqlite3_finalize(statement) }
        let columns = (0..<sqlite3_column_count(statement)).map { String(cString: sqlite3_column_name(statement, $0)) }
        var rows: [String] = []
        while true {
            let code = sqlite3_step(statement)
            if code == SQLITE_DONE { break }
            guard code == SQLITE_ROW else { return failure() }
            var cells: [String] = []
            for (index, name) in columns.enumerated() {
                let slot = Int32(index)
                let value: String
                switch sqlite3_column_type(statement, slot) {
                case SQLITE_INTEGER: value = "\(sqlite3_column_int64(statement, slot))"
                case SQLITE_FLOAT: value = "\(sqlite3_column_double(statement, slot))"
                case SQLITE_TEXT: value = Self.quote(String(cString: sqlite3_column_text(statement, slot)))
                default: value = "null"
                }
                cells.append("\(Self.quote(name)):\(value)")
            }
            rows.append("{" + cells.joined(separator: ",") + "}")
        }
        return "[" + rows.joined(separator: ",") + "]"
    }

    private static func quote(_ text: String) -> String {
        guard let data = try? JSONEncoder().encode(text), let out = String(data: data, encoding: .utf8) else { return "\"\"" }
        return out
    }

    private static func hex(_ data: Data) -> String { data.map { String(format: "%02x", $0) }.joined() }

    private static func sha(_ data: Data, _ bits: Int) -> Data {
        bits == 1 ? Data(Insecure.SHA1.hash(data: data)) : Data(SHA256.hash(data: data))
    }
}
