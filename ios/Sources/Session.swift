import SwiftUI
import AudioToolbox

struct Banner: Identifiable { let id = UUID(); let text: String; let urgent: Bool; let orderId: Int? }

#if CUSTOMER_APP
let isCustomerApp = true
#else
let isCustomerApp = false
#endif

@MainActor
final class Session: ObservableObject {
    @Published var me: Employee?
    @Published var boot: Bootstrap? { didSet { if let b = boot?.bakery { Brand.update(b) } } }
    @Published var alerts: [Alert] = []
    @Published var serverText: String = UserDefaults.standard.string(forKey: "serverText") ?? (isCustomerApp ? "https://orders.example.com" : "bakery-computer.local:3077")
    @Published var eventTick = 0
    @Published var banner: Banner?
    @Published var live = false
    @Published var starting = true
    @Published var language: Lang = currentLang
    @Published var ordersTab: String?
    @Published var confirmText: ConfirmText?
    @Published var themeId: String = Theme.palette.id
    @Published var customerMode: Bool = isCustomerApp || UserDefaults.standard.bool(forKey: "customerMode") { didSet { UserDefaults.standard.set(customerMode, forKey: "customerMode") } }
    func setTheme(_ id: String) { Theme.palette = Palette.named(id); themeId = id; UserDefaults.standard.set(id, forKey: "theme") }
    @Published var soundOn: Bool = UserDefaults.standard.object(forKey: "soundOn") as? Bool ?? true

    let api = API()
    private var eventTask: Task<Void, Never>?
    private var signedOutObserver: NSObjectProtocol?

    init() {
        api.baseURL = Self.url(from: serverText)
        if let cachedMe: Employee = DiskCache.load("me"), let cachedBoot: Bootstrap = DiskCache.load("boot") { me = cachedMe; boot = cachedBoot; starting = false; prefetchPhotos(cachedBoot) }
        signedOutObserver = NotificationCenter.default.addObserver(forName: .signedOut, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.dropSession() }
        }
    }

    static func url(from text: String) -> URL? {
        var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return nil }
        if !t.lowercased().hasPrefix("http") { t = "http://" + t }
        return URL(string: t)
    }

    var isStaff: Bool { me != nil }
    var isAdmin: Bool { ["owner", "manager"].contains(me?.role ?? "") }
    var today: String { String((boot?.now ?? "").prefix(10)) }
    var myDepartment: Department? { boot?.departments.first { $0.id == me?.departmentId } }

    func start() async {
        if isCustomerApp { starting = false; return } // the customer app never signs in as staff
        if me == nil { starting = true }
        defer { starting = false }
        guard api.baseURL != nil else { return }
        struct Me: Codable { let employee: Employee? }
        async let freshMe = try? api.get("/api/me", as: Me.self, timeout: 5)
        async let freshBoot = try? api.get("/api/bootstrap", as: Bootstrap.self, timeout: 5)
        let (meResult, bootResult) = await (freshMe, freshBoot)
        if meResult == nil && bootResult == nil, await switchToPublicAddress() { await start(); return }
        if let employee = meResult?.employee {
            self.me = employee; DiskCache.save("me", employee); adoptAccountLanguage(employee)
            if let b = bootResult { boot = b; DiskCache.save("boot", b); prefetchPhotos(b) } else { await loadBoot() }
            connectEvents(); return
        }
        if me != nil { connectEvents(); return }
        struct Demo: Codable { let demo: Bool; let password: String? }
        if let demo = try? await api.get("/api/demo", as: Demo.self), demo.demo, let password = demo.password {
            try? await signIn(server: serverText, username: "counter1", password: password)
        }
    }

    static let publicServer = "https://orders.example.com"

    private func switchToPublicAddress() async -> Bool {
        guard serverText != Self.publicServer, let url = Self.url(from: Self.publicServer) else { return false }
        let previous = api.baseURL
        api.baseURL = url
        struct Me: Codable { let employee: Employee? }
        if (try? await api.get("/api/me", as: Me.self, timeout: 5)) != nil {
            serverText = Self.publicServer
            UserDefaults.standard.set(Self.publicServer, forKey: "serverText")
            return true
        }
        api.baseURL = previous
        return false
    }

    var isDemo: Bool { serverText == DemoEngine.address }

    func useDemo(startOver: Bool = false) async {
        eventTask?.cancel(); live = false
        if startOver { DemoEngine.shared.reset() }
        me = nil
        try? await Task.sleep(nanoseconds: 120_000_000) // let the screens that need the menu go away before it is cleared
        boot = nil; alerts = []; DiskCache.remove("me"); DiskCache.remove("boot"); DiskCache.remove("dash")
        serverText = DemoEngine.address
        UserDefaults.standard.set(DemoEngine.address, forKey: "serverText")
        api.baseURL = Self.url(from: DemoEngine.address)
        starting = true
        await start()
    }

    func signIn(server: String, username: String, password: String) async throws {
        serverText = server
        UserDefaults.standard.set(server, forKey: "serverText")
        api.baseURL = Self.url(from: server)
        struct Login: Codable { let employee: Employee }
        let result = try await api.call("POST", "/api/login", body: ["username": username, "password": password], as: Login.self)
        me = result.employee
        DiskCache.save("me", result.employee)
        adoptAccountLanguage(result.employee)
        await loadBoot()
        connectEvents()
    }

    func useServer(_ text: String) async {
        let server = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard Self.url(from: server) != nil else { return }
        if isDemo { me = nil; try? await Task.sleep(nanoseconds: 120_000_000); boot = nil }
        serverText = server
        UserDefaults.standard.set(server, forKey: "serverText")
        api.baseURL = Self.url(from: server)
        eventTask?.cancel(); live = false
        await start()
    }

    func signOut() async {
        try? await api.send("POST", "/api/logout")
        dropSession()
    }

    private func dropSession() {
        eventTask?.cancel(); live = false
        me = nil; boot = nil; alerts = []; DiskCache.remove("me"); DiskCache.remove("boot"); DiskCache.remove("dash")
    }

    func loadBoot() async { if let b = try? await api.get("/api/bootstrap", as: Bootstrap.self) { boot = b; DiskCache.save("boot", b); prefetchPhotos(b); Dictation.shared.hints = Array(Set(b.products.map { $0.family.isEmpty ? $0.name : $0.family })).sorted() } }
    func prefetchPhotos(_ b: Bootstrap) {
        guard let base = api.baseURL else { return }
        let urls = Array(Set(b.products.compactMap(\.image))).sorted().compactMap { URL(string: $0.replacingOccurrences(of: "/products/", with: "/products/t/"), relativeTo: base)?.absoluteURL }
        ImageStore.shared.prefetch(urls)
    }

    func refreshAlerts() async {
        guard isStaff else { return }
        if let a = try? await api.get("/api/alerts", as: AlertsResponse.self) { alerts = a.alerts }
    }

    func setLanguage(_ lang: Lang, saveToServer: Bool = true) {
        currentLang = lang; language = lang
        UserDefaults.standard.set(lang.rawValue, forKey: "language")
        if saveToServer, me != nil { Task { try? await api.send("PUT", "/api/me/language", body: ["language": lang.rawValue]) } }
    }

    private func adoptAccountLanguage(_ employee: Employee) {
        guard UserDefaults.standard.string(forKey: "language") == nil, let code = employee.language, let lang = Lang(rawValue: code) else { return }
        currentLang = lang; language = lang
    }

    func setSound(_ on: Bool) { soundOn = on; UserDefaults.standard.set(on, forKey: "soundOn") }

    func show(_ text: String, urgent: Bool = false, orderId: Int? = nil, quick: Bool = false) {
        banner = Banner(text: text, urgent: urgent, orderId: orderId)
        if quick { UIImpactFeedbackGenerator(style: .medium).impactOccurred() } else {
            UINotificationFeedbackGenerator().notificationOccurred(urgent ? .warning : .success)
            if soundOn { AudioServicesPlaySystemSound(1007) }
        }
        let id = banner?.id
        let seconds: UInt64 = quick ? 2_200_000_000 : 7_000_000_000
        Task { try? await Task.sleep(nanoseconds: seconds); if banner?.id == id { banner = nil } }
    }

    // Live updates: a server-sent-events stream, reconnected whenever it drops.
    func connectEvents() {
        eventTask?.cancel()
        eventTask = Task { [weak self] in
            var delay = 1.0
            while !Task.isCancelled {
                guard let self, let base = self.api.baseURL, let url = URL(string: "/api/events", relativeTo: base) else { return }
                do {
                    var request = URLRequest(url: url, timeoutInterval: 3600)
                    request.setValue("text/event-stream", forHTTPHeaderField: "accept")
                    let (bytes, response) = try await self.api.session.bytes(for: request)
                    guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw ApiError(status: 0, message: "no stream") }
                    self.live = true; delay = 1
                    Task { await Outbox.shared.flush(self) }
                    self.eventTick += 1
                    for try await line in bytes.lines where line.hasPrefix("data: ") { self.handle(String(line.dropFirst(6))) }
                } catch { }
                self.live = false
                try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
                delay = min(delay * 2, 15)
            }
        }
    }

    func reconnectIfNeeded() {
        guard me != nil else { return }
        if !live { connectEvents() }
        eventTick += 1
        Task { await Outbox.shared.flush(self) }
        Task { await refreshAlerts() }
    }

    private func handle(_ json: String) {
        guard let data = json.data(using: .utf8), let event = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let type = event["type"] as? String else { return }
        if type == "stock-changed" {
            let names = event["names"] as? String ?? ""
            Task { await loadBoot() }
            if isStaff { show("\(names): " + (event["sold_out"] as? Bool == true ? t("sold out today") : t("back in stock")), urgent: event["sold_out"] as? Bool == true) }
            return
        }
        let number = event["number"] as? Int ?? 0
        let orderId = event["order_id"] as? Int
        if type == "customer-arrived", isStaff { let who = (event["name"] as? String) ?? ""; show(t("%@ is here for order #%d.", who.isEmpty ? t("A customer") : who, number), urgent: event["ready"] as? Bool == true, orderId: orderId); eventTick += 1; return }
        if type == "cake-request", isStaff { show(t("New cake request.")); eventTick += 1; return }
        if type == "order-created", event["source"] as? String == "app", isStaff { show(t("New online order #%d.", number), orderId: orderId) }
        if type == "order-ready" {
            show(t("Order #%d is ready for pickup.", number), orderId: orderId)
        }
        let mine = fixedStationId ?? 0
        if mine > 0, let ids = event["departments"] as? [Int], ids.contains(mine), let name = boot?.departments.first(where: { $0.id == mine })?.name {
            if type == "order-created" { show(t("New order #%d for %@", number, t(name)), orderId: orderId) }
            else if type == "order-modified" { show(t("Order #%d for %@ was CHANGED.", number, t(name)), urgent: true, orderId: orderId) }
        }
        eventTick += 1
        Task { await refreshAlerts() }
    }
}


struct ConfirmText: Identifiable { let id = UUID(); let phone: String; let name: String; let body: String }

extension Session {
    private var bakeryName: String { boot?.bakery.name ?? Brand.name }
    func lateMessage(code: Int) -> String { "\(bakeryName): sorry, your order (pickup number \(code)) will be a few minutes late. Thank you for your patience." }
    func substituteMessage(code: Int) -> String { "\(bakeryName): we are out of an item in your order (pickup number \(code)). May we substitute something similar? Please reply." }
    func confirmMessage(code: Int, pickupAt: String, totalCents: Int) -> String {
        let day = When.dayName(String(pickupAt.prefix(10)), today: today)
        return "\(bakeryName): order confirmed for \(day) at \(When.clock(String(pickupAt.dropFirst(11).prefix(5)))). Your pickup number is \(code). Total \(money(totalCents))."
    }
}


extension Session {
    var fixedStationId: Int? {
        let pid = UserDefaults.standard.integer(forKey: "personId")
        if let p = boot?.people?.first(where: { $0.id == pid }) { return p.stationId }
        return me?.departmentId
    }
    var fixedStationName: String? { boot?.departments.first { $0.id == fixedStationId }?.name }
}


extension Session {
    var approverId: Int? {
        let pid = UserDefaults.standard.integer(forKey: "personId")
        if let p = boot?.people?.first(where: { $0.id == pid }) { return (["owner", "manager"].contains(p.role ?? "") || !(p.permissions ?? []).isEmpty) ? p.id : nil }
        if let me, ["owner", "manager"].contains(me.role) { return me.id }
        return nil
    }
}


extension Session {
    /// The owner's id, when the owner is the person chosen at the top. Only the owner can change who may do what.
    var ownerId: Int? {
        let pid = UserDefaults.standard.integer(forKey: "personId")
        return boot?.people?.first(where: { $0.id == pid && $0.role == "owner" })?.id
    }
}
