import SwiftUI

func orderMinutes(from now: String, to iso: String) -> Int {
    guard let a = When.parts(now), let b = When.parts(iso) else { return 0 }
    func mins(_ p: (y: Int, m: Int, d: Int, time: String, weekday: Int)) -> Int {
        let t = p.time.split(separator: ":").compactMap { Int($0) }
        var comps = DateComponents(); comps.year = p.y; comps.month = p.m; comps.day = p.d
        let days = Calendar(identifier: .gregorian).date(from: comps).map { Int($0.timeIntervalSince1970 / 86400) } ?? 0
        return days * 1440 + (t.first ?? 0) * 60 + (t.count > 1 ? t[1] : 0)
    }
    return mins(b) - mins(a)
}

func orderSeconds(from now: String, to iso: String) -> Int {
    orderMinutes(from: now, to: iso) * 60 - (Int(now.dropFirst(17).prefix(2)) ?? 0)
}

func bakeryNow(_ zone: String) -> String {
    let f = DateFormatter(); f.timeZone = TimeZone(identifier: zone) ?? .current; f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
    return f.string(from: Date())
}

func countdownColor(_ secs: Int) -> Color {
    let t = min(1, max(0, 1 - Double(secs) / 900))
    return Color(hue: 0.36 * (1 - t), saturation: 0.78, brightness: 0.60 + 0.12 * t)
}

struct PickupCountdown: View {
    let pickupAt: String
    let now: String
    let loadedAt: Date
    private var start: Int { orderSeconds(from: now, to: pickupAt) - Int(Date().timeIntervalSince(loadedAt)) }
    private func text(_ secs: Int) -> String {
        if secs <= 0 { let m = max(1, (-secs) / 60); return m >= 60 ? t("late") : t("%d min late", m) }
        if secs >= 3600 { let h = secs / 3600, m = (secs % 3600) / 60; return m == 0 ? t("in %d h", h) : t("in %d h %d min", h, m) }
        if secs >= 900 { return t("in %d min", secs / 60) }
        return String(format: "%d:%02d", secs / 60, secs % 60)
    }
    var body: some View {
        TimelineView(.periodic(from: .now, by: start < 1200 ? 1 : 20)) { ctx in
            let secs = orderSeconds(from: now, to: pickupAt) - Int(ctx.date.timeIntervalSince(loadedAt))
            HStack(spacing: 4) {
                Image(systemName: secs <= 0 ? "exclamationmark.circle.fill" : "clock.fill").font(.sized(11, weight: .bold))
                Text(text(secs)).font(.sized(12, weight: .bold).monospacedDigit())
            }.foregroundStyle(countdownColor(secs))
        }
    }
}

struct OrdersView: View {
    var fixedStation: Int? = nil
    var showOrders: Binding<Bool>? = nil
    private var stationsMode: Bool { fixedStation != nil }
    private var station: Int? { fixedStation }
    @EnvironmentObject var session: Session
    @State private var dash: Dashboard? = DiskCache.load("dash")
    @State private var tab = ""
    @State private var query = ""
    @State private var results: [OrderSummary]?
    @State private var error: String?
    @State private var searchTask: Task<Void, Never>?
    @State private var owing: OrderSummary?
    @State private var textReady: OrderSummary?
    @Environment(\.openURL) private var openURL
    @State private var picked = false
    @State private var loadedAt = Date()
    @State private var paying: OrderSummary?
    @AppStorage("orderFilter") private var filterRaw = "all"
    @AppStorage("compactCards") private var compact = false

    private var current: String { tab.isEmpty ? "day:\(session.today)" : tab }

    private func stationIds(_ item: SummaryItem) -> [Int] {
        guard let p = session.boot?.products.first(where: { $0.id == item.productId }), p.category != "Extras" else { return [] }
        return p.departmentIds
    }
    private var focusFilter: ((SummaryItem) -> Bool)? { guard stationsMode, let s = station else { return nil }; return { stationIds($0).contains(s) } }

    var body: some View {
        VStack(spacing: 0) {
            PersonBar(showOrders: showOrders, ordersShown: true, stationActive: stationsMode)
            HStack(spacing: 8) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").font(.sized(14, weight: .semibold)).foregroundStyle(Theme.grey)
                TextField(t("Name, phone, order number or date"), text: $query).textInputAutocapitalization(.never).autocorrectionDisabled().font(.sized(16))
                if !query.isEmpty { Button { query = "" } label: { Image(systemName: "xmark.circle.fill").accessibilityLabel(t("Clear")).foregroundStyle(Theme.grey) }.buttonStyle(.plain) }
                MicButton(text: $query, size: 28)
            }.padding(.horizontal, 12).frame(height: 40).background(.white, in: Capsule()).overlay(Capsule().stroke(Theme.line, lineWidth: 1.5))
            toolButtons
            }.padding(.horizontal, 14).padding(.top, 10)
            OutboxBanner()
            if let dash, results == nil { dayStrip(dash) }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    if let error { Text(error).font(.sized(16, weight: .semibold)).foregroundStyle(.white).padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Theme.black, in: RoundedRectangle(cornerRadius: 12)) }
                    if let dash {
                        let shown = (results.map { filtered(forStation($0)) } ?? list(current, dash)).sorted { current == "completed" || current == "canceled" ? $0.pickupAt > $1.pickupAt : $0.pickupAt < $1.pickupAt }
                        if results == nil, !shown.isEmpty, current != "canceled" {
                            let owed = shown.reduce(0) { $0 + ($1.status == "canceled" ? 0 : $1.balanceCents) }
                            Text(([shown.count == 1 ? t("1 order") : t("%d orders", shown.count), stationsMode ? "" : money(shown.reduce(0) { $0 + $1.totalCents }), !stationsMode && owed > 0 ? t("%@ still to pay", money(owed)) : ""].filter { !$0.isEmpty }).joined(separator: " · ")).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.grey)
                        }
                        if results != nil { Text(shown.count == 1 ? t("1 result for “%@”", query) : t("%d results for “%@”", shown.count, query)).foregroundStyle(Theme.grey) }
                        let grouped = current == "later" || results != nil
                        let groups: [(String, [OrderSummary])] = grouped ? Dictionary(grouping: shown) { String($0.pickupAt.prefix(10)) }.sorted { current == "completed" ? $0.key > $1.key : $0.key < $1.key }.map { ($0.key, $0.value) } : [("", shown)]
                        ForEach(groups, id: \.0) { day, orders in
                            if grouped { Text(When.dayName(day, today: String(dash.now.prefix(10)))).font(Theme.serif(20)).padding(.top, 6) }
                            LazyVGrid(columns: [GridItem(.adaptive(minimum: compact ? 340 : 380), spacing: 10, alignment: .top)], alignment: .leading, spacing: compact ? 8 : 10) {
                                ForEach(orders) { order in
                                    if compact {
                                        NavigationLink(value: order.id) { CompactOrderRow(order: order, now: dash.now, loadedAt: loadedAt, act: { act(order) }) }.buttonStyle(.plain)
                                    } else {
                                        NavigationLink(value: order.id) { OrderRow(order: order, now: dash.now, loadedAt: loadedAt, today: String(dash.now.prefix(10)), act: { act(order) }, focus: focusFilter, showContact: !stationsMode, onToggle: { item in toggleMade(item) }, payTap: { paying = order }, approveTap: { Task { await approve(order) } }, canApprove: session.approverId != nil) }.buttonStyle(.plain)
                                    }
                                }
                            }
                        }
                        if shown.isEmpty { Text(results == nil ? t("No orders") : t("No order matches.")).foregroundStyle(Theme.grey).frame(maxWidth: .infinity).padding(.top, 40) }
                    } else if error == nil { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
                }.padding(.horizontal, 14).padding(.bottom, 14)
            }
        }
        .background(Theme.paper)
        .brandedBar("Orders", gear: true, person: true)
        .navigationDestination(for: Int.self) { OrderDetailView(orderId: $0) }
        .onChange(of: query) { _, text in search(text) }
        .onChange(of: session.ordersTab) { _, key in if !stationsMode, let key { tab = key; query = ""; session.ordersTab = nil; Task { await load() } } }
        .refreshable { await load() }
        .task { if let d = dash, !picked { picked = true; tab = firstBusy(d) }; await load() }
        .onChange(of: session.eventTick) { _, _ in Task { await load() } }
        .confirmationDialog(t("Text %@ that it's ready?", textReady?.customerName.isEmpty == false ? textReady!.customerName : t("the customer")), isPresented: Binding(get: { textReady != nil }, set: { if !$0 { textReady = nil } }), titleVisibility: .visible) {
            Button(t("Text now")) { if let o = textReady, let url = smsURL(o.customerPhone, body: session.readyMessage(code: o.code)) { openURL(url) } }
            Button(t("Not now"), role: .cancel) { }
        }
        .confirmationDialog(t("How was %@ paid?", paying.map { money($0.balanceCents) } ?? ""), isPresented: Binding(get: { paying != nil }, set: { if !$0 { paying = nil } }), titleVisibility: .visible) {
            ForEach(paymentMethods, id: \.self) { m in Button(t(m)) { if let o = paying { Task { await pay(o, method: m) } } } }
            Button(t("Cancel"), role: .cancel) { }
        }
        .confirmationDialog(t("The customer still owes %@", money(owing?.balanceCents ?? 0)), isPresented: Binding(get: { owing != nil }, set: { if !$0 { owing = nil } }), titleVisibility: .visible) {
            Button(t("Paid %@, pick up", money(owing?.balanceCents ?? 0))) { if let o = owing { Task { await payAndCollect(o) } } }
            Button(t("Pick up without paying"), role: .destructive) { if let o = owing { Task { await collect(o, confirm: true) } } }
            Button(t("Cancel"), role: .cancel) { }
        }
    }

    private func pool(_ d: Dashboard) -> [OrderSummary] {
        var seen = Set<Int>(); return (d.today + d.tomorrow + d.upcoming).filter { seen.insert($0.id).inserted }
    }

    private func forStation(_ orders: [OrderSummary]) -> [OrderSummary] {
        guard stationsMode, let s = station else { return orders }
        return orders.filter { $0.items.contains { stationIds($0).contains(s) } }
    }

    private func filtered(_ orders: [OrderSummary]) -> [OrderSummary] {
        let orders = stationsMode ? orders.filter { $0.approval != "pending" } : orders
        switch filterRaw {
        case "unpaid": return orders.filter { $0.paymentStatus != "paid" && $0.status != "canceled" }
        case "ready": return orders.filter { $0.status == "ready" }
        case "notready": return orders.filter { $0.status == "open" }
        default: return orders
        }
    }

    private func list(_ key: String, _ d: Dashboard) -> [OrderSummary] { filtered(forStation(rawList(key, d))) }

    private func rawList(_ key: String, _ d: Dashboard) -> [OrderSummary] {
        let today = String(d.now.prefix(10))
        switch key {
        case "completed": return d.completed
        case "canceled": return d.canceled
        case "later": let edge = stripDays(d).last ?? today; return pool(d).filter { String($0.pickupAt.prefix(10)) > edge }
        default:
            let day = String(key.dropFirst(4))
            return pool(d).filter { let x = String($0.pickupAt.prefix(10)); return day == today ? x <= today : x == day }
        }
    }

    private func stripDays(_ d: Dashboard) -> [String] {
        let today = String(d.now.prefix(10)); let closed = session.boot?.settings.closedWeekdays ?? []
        var days: [String] = []; var i = 0
        while days.count < 7 && i < 21 {
            let date = When.addDays(today, i); i += 1
            let isClosed = When.parts(date + "T12:00").map { closed.contains($0.weekday) } ?? false
            let busy = pool(d).contains { String($0.pickupAt.prefix(10)) == date }
            if !isClosed || busy || date == today { days.append(date) }
        }
        return days
    }

    private func firstBusy(_ d: Dashboard) -> String {
        let today = String(d.now.prefix(10))
        for date in stripDays(d) { if !list("day:" + date, d).isEmpty { return "day:" + date } }
        return "day:" + today
    }

    private func label(_ date: String, _ format: String) -> String {
        guard let p = When.parts(date + "T12:00") else { return date }
        var c = DateComponents(); c.year = p.y; c.month = p.m; c.day = p.d; c.hour = 12
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "UTC")!
        guard let d = cal.date(from: c) else { return date }
        let f = DateFormatter(); f.calendar = cal; f.timeZone = cal.timeZone; f.locale = Locale(identifier: currentLang.rawValue); f.setLocalizedDateFormatFromTemplate(format)
        return f.string(from: d)
    }

    private func dayStrip(_ d: Dashboard) -> some View {
        let today = String(d.now.prefix(10))
        return ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(stripDays(d), id: \.self) { date in
                        stripCard(proxy, key: "day:" + date, top: date == today ? t("Today") : date == When.addDays(today, 1) ? t("Tomorrow") : label(date, "EEE"), middle: label(date, "MMMd"), count: list("day:" + date, d).count)
                    }
                    stripCard(proxy, key: "later", top: t("Later"), middle: "›", count: list("later", d).count)
                    Rectangle().fill(Theme.line).frame(width: 2, height: 56).padding(.horizontal, 2)
                    stripCard(proxy, key: "completed", top: t("Done"), middle: "✓", count: list("completed", d).count, compact: true)
                    stripCard(proxy, key: "canceled", top: t("Canceled"), middle: "✕", count: list("canceled", d).count, compact: true)
                }.padding(.horizontal, 14).padding(.vertical, 10)
            }
        }
    }

    private func stripCard(_ proxy: ScrollViewProxy, key: String, top: String, middle: String, count: Int, compact: Bool = false) -> some View {
        let on = current == key
        return Button { UISelectionFeedbackGenerator().selectionChanged(); withAnimation(.spring(response: 0.3, dampingFraction: 0.8)) { tab = key }; withAnimation(.easeOut(duration: 0.25)) { proxy.scrollTo(key, anchor: .center) } } label: {
            VStack(spacing: 4) {
                Text(top).font(.sized(12, weight: .bold)).textCase(.uppercase).tracking(0.2).lineLimit(1).minimumScaleFactor(0.7).foregroundStyle(on ? Theme.gold : Theme.grey)
                Text(middle).font(compact ? .sized(18, weight: .bold) : Theme.serif(19, .bold)).lineLimit(1).minimumScaleFactor(0.7).foregroundStyle(on ? Color.white : Theme.black)
                Text(count == 1 ? t("1 order") : t("%d orders", count)).font(.sized(12, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(on ? Theme.gold : count > 0 ? Theme.goldSoft : Color.clear, in: Capsule())
                    .foregroundStyle(on ? Theme.black : count > 0 ? Theme.black : Theme.grey.opacity(0.7))
            }
            .frame(width: compact ? 82 : 98, height: 104)
            .background(on ? AnyShapeStyle(Theme.headGradient) : AnyShapeStyle(Color.white), in: RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(on ? Theme.black : Theme.line, lineWidth: on ? 0 : 1.5))
            .shadow(color: on ? Theme.gold.opacity(0.45) : .black.opacity(0.04), radius: on ? 12 : 4, y: on ? 5 : 2)
            .scaleEffect(on ? 1.0 : 0.97)
            .opacity(count == 0 && !on ? 0.72 : 1)
        }.buttonStyle(.plain).id(key)
    }

    private func act(_ order: OrderSummary) {
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        Task {
            if order.status == "ready" { await collect(order, confirm: false) }
            else { do { try await session.api.send("POST", "/api/orders/\(order.id)/ready"); session.show(t("Order #%d is ready.", order.code), quick: true); if !order.customerPhone.isEmpty { textReady = order } } catch { session.show(error.localizedDescription, urgent: true) }; await load() }
        }
    }

    private func collect(_ order: OrderSummary, confirm: Bool) async {
        do { _ = try await session.api.call("POST", "/api/orders/\(order.id)/collect", body: confirm ? ["confirm_balance": true] : [:], as: OrderResponse.self); session.show(t("Order picked up."), quick: true) }
        catch let e as ApiError { if e.code == "balance_due" { owing = order } else { session.show(e.message, urgent: true) } } catch { }
        await load()
    }

    private var toolButtons: some View {
        HStack(spacing: 8) {
            Menu {
                Picker(t("Show"), selection: $filterRaw) { Text(t("All orders")).tag("all"); Text(t("Not paid")).tag("unpaid"); Text(t("Ready")).tag("ready"); Text(t("Not ready")).tag("notready") }
                Picker(t("View"), selection: $compact) { Label(t("Cards"), systemImage: "rectangle.grid.1x2").tag(false); Label(t("Compact"), systemImage: "list.bullet").tag(true) }
            } label: {
                Image(systemName: filterRaw == "all" && !compact ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill").font(.sized(16, weight: .bold)).frame(width: 40, height: 40).background(filterRaw == "all" && !compact ? AnyShapeStyle(Color.white) : AnyShapeStyle(Theme.goldSoft), in: Circle()).overlay(Circle().stroke(Theme.line, lineWidth: 1.5)).foregroundStyle(Theme.goldDeep)
            }
        }
    }

    private func approve(_ order: OrderSummary) async {
        guard let who = session.approverId else { return }
        do { try await session.api.send("POST", "/api/orders/\(order.id)/approve", body: ["approver_id": who]); session.show(t("Order #%d approved.", order.code), quick: true); await load() }
        catch { session.show(error.localizedDescription, urgent: true) }
    }

    private func toggleMade(_ item: SummaryItem) {
        guard let id = item.id else { return }
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        Task {
            try? await session.api.send("POST", "/api/order-items/\(id)/made", body: ["made": !(item.made == true)])
            await load()
        }
    }

    private func pay(_ order: OrderSummary, method: String) async {
        do { try await session.api.send("POST", "/api/orders/\(order.id)/payments", body: ["amount_cents": order.balanceCents, "method": method, "note": "Paid at the counter"]); session.show(t("Payment recorded."), quick: true); await load() }
        catch { session.show(error.localizedDescription, urgent: true) }
    }

    private func payAndCollect(_ order: OrderSummary) async {
        do { try await session.api.send("POST", "/api/orders/\(order.id)/payments", body: ["amount_cents": order.balanceCents, "method": "Cash", "note": "Paid at pickup"]); await collect(order, confirm: false) }
        catch { session.show(error.localizedDescription, urgent: true) }
    }

    private func search(_ text: String) {
        searchTask?.cancel()
        let q = text.trimmingCharacters(in: .whitespaces)
        if q.isEmpty { results = nil; return }
        searchTask = Task {
            try? await Task.sleep(nanoseconds: 300_000_000)
            if Task.isCancelled { return }
            let encoded = q.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? q
            if let found = try? await session.api.get("/api/orders?q=\(encoded)", as: OrdersList.self) { results = found.orders }
        }
    }

    private func load() async {
        do {
            let d = try await session.api.get("/api/dashboard", as: Dashboard.self); dash = d; loadedAt = Date(); DiskCache.save("dash", d); session.alerts = d.alerts; error = nil; Reminders.sync(d)
            if !picked { picked = true; tab = firstBusy(d) }
        }
        catch let e as ApiError { if dash == nil { error = e.message } } catch { }
    }
}

struct OrderRow: View {
    let order: OrderSummary
    let now: String
    var loadedAt = Date()
    let today: String
    var act: () -> Void = { }
    var focus: ((SummaryItem) -> Bool)? = nil
    var showContact = true
    var onToggle: ((SummaryItem) -> Void)? = nil
    var payTap: (() -> Void)? = nil
    var approveTap: (() -> Void)? = nil
    var canApprove = false
    private var open: Bool { order.status == "open" || order.status == "ready" }
    private var mins: Int { orderMinutes(from: now, to: order.pickupAt) }
    private var late: Bool { open && order.status == "open" && mins < 0 }
    private var soon: Bool { open && order.status == "open" && mins >= 0 && mins <= 90 }
    private var edge: Color { order.status == "ready" ? Theme.gold : late ? Theme.black : soon ? Theme.goldDeep : Theme.line }
    private var whenText: String {
        if order.status == "ready" { return "✔ " + t("Ready") }
        return order.status == "collected" ? t("Picked up") : order.status == "canceled" ? t("Canceled") : ""
    }
    private var dateText: String { When.dayName(String(order.pickupAt.prefix(10)), today: today) }
    private var who: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(order.customerName.isEmpty ? t("No name") : order.customerName).font(.sized(19, weight: .bold)).fixedSize()
            if !order.customerPhone.isEmpty { Text(verbatim: prettyPhone(order.customerPhone)).font(.sized(15, weight: .semibold, design: .rounded).monospacedDigit()).foregroundStyle(Theme.grey).fixedSize() }
        }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(verbatim: "#\(order.code)").font(.sized(22, weight: .bold, design: .rounded)).foregroundStyle(Theme.goldDeep)
            HStack(alignment: .top, spacing: 10) {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 10) { who; if showContact, !order.customerPhone.isEmpty { ContactActions(phone: order.customerPhone, size: 34, code: order.code) } }
                    VStack(alignment: .leading, spacing: 8) { who; if showContact, !order.customerPhone.isEmpty { ContactActions(phone: order.customerPhone, size: 34, code: order.code) } }
                }
                .padding(.horizontal, 12).padding(.vertical, 9)
                .background(Theme.goldSoft.opacity(0.55), in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 1.5))
                Spacer(minLength: 0)
                VStack(alignment: .trailing, spacing: 3) {
                    Text(dateText).font(.sized(17, weight: .bold)).foregroundStyle(Theme.grey).lineLimit(1).minimumScaleFactor(0.8)
                    Text(When.clock(String(order.pickupAt.dropFirst(11).prefix(5)))).font(Theme.serif(23)).lineLimit(1).fixedSize()
                    if let was = order.wasPickup, !was.isEmpty, order.status == "open" || order.status == "ready" { OldLine(text: String(was.prefix(10)) == String(order.pickupAt.prefix(10)) ? When.clock(String(was.dropFirst(11).prefix(5))) : When.pickup(was, today: today)) }
                    if order.status == "open" || order.status == "ready" { PickupCountdown(pickupAt: order.pickupAt, now: now, loadedAt: loadedAt) }
                }
            }
            VStack(alignment: .leading, spacing: 5) {
                ForEach(Array((focus == nil ? Array(order.items.prefix(5)) : order.items).enumerated()), id: \.offset) { _, item in
                    let mine = focus?(item)
                    ItemLine(item: item, mine: mine, onToggle: mine == true && onToggle != nil ? { onToggle?(item) } : nil)
                }
                if focus == nil, order.items.count > 5 { Text(t("+ %d more", order.items.count - 5)).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.grey) }
                ForEach(Array((order.removedItems ?? []).enumerated()), id: \.offset) { _, line in OldLine(text: line) }
            }
            if order.approval == "pending", order.status == "open" { ApprovalStrip(canApprove: canApprove, approve: approveTap ?? { }) }
            if let note = order.notes, !note.isEmpty { NoteLine(note: note) }
            if let photos = order.photos, !photos.isEmpty { PhotoStrip(orderId: order.id, files: photos) }
            HStack(alignment: .bottom, spacing: 6) {
                VStack(alignment: .leading, spacing: 6) {
                    Button { if order.paymentStatus != "paid", order.status != "canceled" { payTap?() } } label: {
                        Chip(text: order.paymentStatus == "paid" ? t("Paid") : order.paymentStatus == "partial" ? t("%@ due", money(order.balanceCents)) : t("Not paid"), look: order.paymentStatus == "paid" ? .goldSoft : .solidBlack)
                    }.buttonStyle(.plain)
                    HStack(spacing: 6) {
                        if let a = order.deliveryAddress, !a.isEmpty { Chip(text: t("Delivery"), look: .goldOutline, icon: "➜") }
                        if (order.discountPercent ?? 0) > 0 { Chip(text: "\(order.discountPercent ?? 0)%", look: .goldOutline) }
                        if order.source != "counter" { Chip(text: sourceName(order.source), look: order.source == "app" || order.source == "cake_request" ? .solidGold : .goldOutline) }
                    }
                }
                Spacer(minLength: 0)
                VStack(alignment: .trailing, spacing: 5) {
                    Text(money(order.totalCents)).font(Theme.serif(24, .bold))
                    if order.status == "open" { Button(action: act) { Text(t("Mark ready")).font(.sized(15, weight: .bold)).padding(.horizontal, 16).frame(minHeight: 40).background(Theme.glowGradient, in: Capsule()).foregroundStyle(Theme.black).overlay(Capsule().stroke(Theme.goldDeep.opacity(0.45), lineWidth: 1.5)) }.buttonStyle(.plain) }
                    else if order.status == "ready" { Button(action: act) { Text(t("Pick up")).font(.sized(15, weight: .bold)).padding(.horizontal, 18).frame(minHeight: 40).background(Theme.headGradient, in: Capsule()).foregroundStyle(Theme.gold) }.buttonStyle(.plain) }
                }
            }
        }
        .overlay(alignment: .bottom) {
            if !whenText.isEmpty { Text(whenText).font(.sized(15, weight: .bold)).padding(.horizontal, 16).padding(.vertical, 6).background(order.status == "ready" ? Theme.goldSoft : Theme.line.opacity(0.6), in: Capsule()).overlay(Capsule().stroke(order.status == "ready" ? Theme.goldDeep.opacity(0.45) : .clear, lineWidth: 1.5)).foregroundStyle(order.status == "ready" ? Theme.goldDeep : Theme.black).padding(.bottom, 6) }
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 16))
        .overlay(alignment: .leading) { Rectangle().fill(edge).frame(width: 7).clipShape(RoundedRectangle(cornerRadius: 3.5)) }
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(late ? Theme.black : .clear, lineWidth: 2))
        .shadow(color: .black.opacity(0.07), radius: 6, y: 2).opacity(order.status == "canceled" ? 0.6 : 1)
    }
}

struct FlowChips<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View { FlowLayout(spacing: 6) { content } }
}

struct FlowLayout: Layout {
    var spacing: CGFloat = 6
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 320
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x + size.width > width, x > 0 { x = 0; y += rowHeight + spacing; rowHeight = 0 }
            x += size.width + spacing; rowHeight = max(rowHeight, size.height)
        }
        return CGSize(width: width, height: y + rowHeight)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowHeight: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x + size.width > bounds.maxX, x > bounds.minX { x = bounds.minX; y += rowHeight + spacing; rowHeight = 0 }
            view.place(at: CGPoint(x: x, y: y), proposal: .unspecified)
            x += size.width + spacing; rowHeight = max(rowHeight, size.height)
        }
    }
}
