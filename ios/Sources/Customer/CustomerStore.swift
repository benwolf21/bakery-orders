import SwiftUI
import UserNotifications

@MainActor
final class CustomerStore: ObservableObject {
    @Published var menu: CMenu? { didSet { if let b = menu?.bakery { Brand.update(b) } } }
    @Published var me: CProfile?
    @Published var cart: [BasketLine] = [] { didSet { saveCart() } }
    @Published var orders: [COrder] = []
    @Published var requests: [CakeRequest] = []
    @Published var loyalty: CLoyalty?
    @Published var notifications: [CNotification] = []
    @Published var loadError: String?
    @Published var loading = false
    @Published var lastPlaced: COrder?
    @Published var fullSlots: [String: [Int]] = [:]

    let session: Session
    private var api: API { session.api }

    init(session: Session) {
        self.session = session
        if let data = UserDefaults.standard.data(forKey: "customerCart"), let saved = try? JSONDecoder().decode([BasketLine].self, from: data) { cart = saved }
    }

    private func saveCart() { if let data = try? JSONEncoder().encode(cart) { UserDefaults.standard.set(data, forKey: "customerCart") } }

    var today: String { String((menu?.now ?? "").prefix(10)) }
    var timezone: String { menu?.settings.timezone ?? "America/Los_Angeles" }
    var cartCount: Int { cart.reduce(0) { $0 + $1.qty } }
    var cartCents: Int { cart.reduce(0) { $0 + $1.qty * $1.priceCents } }
    var signedIn: Bool { me != nil && me?.hasAccount == true }

    // MARK: loading

    func start() async {
        loading = true; defer { loading = false }
        async let m: Void = loadMenu()
        async let p: Void = loadMe()
        _ = await (m, p)
        if me == nil, session.isDemo { try? await signIn(phone: "310-555-0100", password: "demo1234") }
        if signedIn { await refreshAll() }
    }

    func loadMenu(date: String? = nil) async {
        do {
            let fresh = try await api.get("/api/c/menu" + (date.map { "?date=\($0)" } ?? ""), as: CMenu.self)
            menu = fresh
            if date == nil { DiskCache.save("cmenu", fresh) }
            loadError = nil
            if let base = api.baseURL, let menu {
                let urls = Array(Set(menu.products.compactMap(\.image))).sorted().compactMap { URL(string: $0.replacingOccurrences(of: "/products/", with: "/products/t/"), relativeTo: base)?.absoluteURL }
                ImageStore.shared.prefetch(urls)
            }
        } catch {
            if menu == nil, let cached: CMenu = DiskCache.load("cmenu") { menu = cached; loadError = nil } // offline: show the last menu we saw
            else if menu == nil { loadError = error.localizedDescription }
        }
    }

    func loadFull(_ day: String) async {
        if let r = try? await api.get("/api/c/slots?date=\(day)", as: CSlots.self) { fullSlots[day] = r.full }
    }

    func loadMe() async {
        if let r = try? await api.get("/api/c/me", as: CProfileResponse.self) { me = r.customer; if let l = r.customer?.language, let lang = Lang(rawValue: l), UserDefaults.standard.string(forKey: "language") == nil { session.setLanguage(lang, saveToServer: false) } }
    }

    func refreshAll() async {
        guard signedIn else { return }
        async let a: Void = loadOrders()
        async let b: Void = loadRequests()
        async let c: Void = loadLoyalty()
        async let d: Void = loadNotifications()
        _ = await (a, b, c, d)
    }

    func loadOrders() async {
        do { let r = try await api.get("/api/c/orders", as: COrderList.self); orders = r.orders; CustomerReminders.sync(orders, timezone: timezone) }
        catch let e as ApiError where e.status == 401 { me = nil; orders = []; requests = []; loyalty = nil } // the sign-in expired: show the sign-in screen
        catch { }
    }
    func loadRequests() async { if let r = try? await api.get("/api/c/cake-requests", as: CakeRequestList.self) { requests = r.requests } }
    func loadLoyalty() async { if let r = try? await api.get("/api/c/loyalty", as: CLoyalty.self) { loyalty = r } }

    func loadNotifications() async {
        guard let r = try? await api.get("/api/c/notifications", as: CNotificationList.self) else { return }
        let seen = UserDefaults.standard.integer(forKey: "customerSeenNote")
        let fresh = r.notifications.filter { $0.id > seen && $0.readAt.isEmpty }
        notifications = r.notifications
        if seen > 0, let newest = fresh.first(where: { ["ready", "quote", "canceled"].contains($0.kind) }) { session.show(newest.title + ". " + newest.body) }
        if let top = r.notifications.first?.id { UserDefaults.standard.set(max(top, seen), forKey: "customerSeenNote") }
    }

    // MARK: account

    func signIn(phone: String, password: String) async throws {
        _ = try await api.call("POST", "/api/c/login", body: ["phone": phone, "password": password], as: CProfileResponse.self)
        await loadMe(); await refreshAll()
        syncLanguage()
    }

    func register(name: String, phone: String, password: String, email: String) async throws {
        _ = try await api.call("POST", "/api/c/register", body: ["name": name, "phone": phone, "password": password, "email": email, "language": currentLang.rawValue], as: CProfileResponse.self)
        await loadMe(); await refreshAll()
    }

    func signOut() async {
        try? await api.send("POST", "/api/c/logout")
        me = nil; orders = []; requests = []; loyalty = nil; notifications = []
        CustomerReminders.clear()
    }

    func syncLanguage() { Task { try? await api.send("PUT", "/api/c/me", body: ["language": currentLang.rawValue]) } }

    func saveProfile(_ body: [String: Any]) async throws {
        _ = try await api.call("PUT", "/api/c/me", body: body, as: CProfileResponse.self)
        await loadMe(); await loadMenu()
    }

    // MARK: cart

    func add(_ p: CMenuProduct, qty: Int, note: String) {
        if let i = cart.firstIndex(where: { $0.productId == p.id && $0.note == note }) { cart[i].qty += qty }
        else { cart.append(BasketLine(productId: p.id, name: p.name, priceCents: p.priceCents, qty: qty, note: note, image: p.image)) }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
    }

    func reorder(_ order: COrder) async -> [String] {
        guard let r = try? await api.get("/api/c/orders/\(order.id)/reorder", as: CReorder.self) else { return [] }
        for l in r.items { cart.append(BasketLine(productId: l.productId, name: l.name, priceCents: l.priceCents, qty: l.qty, note: l.instructions, image: menu?.products.first { $0.id == l.productId }?.image)) }
        return r.unavailable
    }

    // MARK: ordering

    func place(pickupAt: String, delivery: Bool, address: String, notes: String, redeem: Int, token: String) async throws -> COrder {
        let body: [String: Any] = [
            "client_token": token, "pickup_at": pickupAt, "delivery": delivery, "delivery_address": address, "notes": notes, "redeem_points": redeem,
            "items": cart.map { ["product_id": $0.productId, "qty": $0.qty, "instructions": $0.note] },
        ]
        let r = try await api.call("POST", "/api/c/orders", body: body, as: COrderOne.self)
        cart = []; lastPlaced = r.order
        await refreshAll(); await loadMenu()
        return r.order
    }

    func cancel(_ o: COrder) async throws { _ = try await api.call("POST", "/api/c/orders/\(o.id)/cancel", as: COrderOne.self); await refreshAll() }

    func pay(_ o: COrder, cents: Int?) async throws -> CPayResult {
        var body: [String: Any] = [:]
        if let cents { body["amount_cents"] = cents }
        let r = try await api.call("POST", "/api/c/orders/\(o.id)/pay", body: body, as: CPayResult.self)
        await refreshAll()
        return r
    }

    func answerQuote(_ r: CakeRequest, accept: Bool) async throws {
        _ = try await api.call("POST", "/api/c/cake-requests/\(r.id)/\(accept ? "accept" : "decline")", as: CRequestResult.self)
        await refreshAll()
    }
}

/// Reminders on the customer's own phone: the evening before, and an hour before pickup.
enum CustomerReminders {
    private static let prefix = "cust-"
    static func clear() { UNUserNotificationCenter.current().getPendingNotificationRequests { p in UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: p.map(\.identifier).filter { $0.hasPrefix(prefix) }) } }

    static func sync(_ orders: [COrder], timezone: String) {
        let tz = TimeZone(identifier: timezone) ?? .current
        var cal = Calendar(identifier: .gregorian); cal.timeZone = tz
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd'T'HH:mm"; f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = tz
        let center = UNUserNotificationCenter.current()
        let open = orders.filter { ["received", "making", "ready", "out"].contains($0.state) }
        if open.isEmpty { clear(); return } // do not ask for permission until there is something to remind about
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            guard granted else { return }
            center.getPendingNotificationRequests { pending in
                center.removePendingNotificationRequests(withIdentifiers: pending.map(\.identifier).filter { $0.hasPrefix(prefix) })
                for o in open {
                    guard let pickup = f.date(from: o.pickupAt) else { continue }
                    let time = When.clock(String(o.pickupAt.dropFirst(11).prefix(5)))
                    func add(_ id: String, _ date: Date, _ title: String, _ body: String) {
                        guard date > Date().addingTimeInterval(60) else { return }
                        let c = UNMutableNotificationContent(); c.title = title; c.body = body; c.sound = .default
                        let parts = cal.dateComponents([.year, .month, .day, .hour, .minute], from: date)
                        center.add(UNNotificationRequest(identifier: prefix + id, content: c, trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
                    }
                    if let evening = cal.date(bySettingHour: 18, minute: 0, second: 0, of: pickup.addingTimeInterval(-86400)) {
                        add("eve-\(o.id)", evening, t("Pick up tomorrow"), t("Order #%d is waiting for you tomorrow at %@.", o.number, time))
                    }
                    add("hour-\(o.id)", pickup.addingTimeInterval(-3600), t("Pick up in 1 hour"), t("Order #%d: %@ at %@.", o.number, time, Brand.street))
                }
            }
        }
    }
}
