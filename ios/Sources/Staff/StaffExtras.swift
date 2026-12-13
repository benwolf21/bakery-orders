import SwiftUI

/// What the team must know about a customer, shown at the top of their order.
struct CustomerFlagsBanner: View {
    let flags: CustomerFlags
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if !flags.allergens.isEmpty { Label(t("ALLERGY: %@", flags.allergens.map { t($0) }.joined(separator: ", ")), systemImage: "exclamationmark.triangle.fill").font(.sized(16, weight: .heavy)).foregroundStyle(.white) }
            if !flags.diet.isEmpty { Text(flags.diet.map { t($0) }.joined(separator: ", ")).font(.sized(15, weight: .bold)).foregroundStyle(.white) }
            if !flags.notes.isEmpty { Text("✎ \(flags.notes)").font(.sized(15, weight: .semibold)).foregroundStyle(.white.opacity(0.95)) }
            if !flags.tags.isEmpty { Text(flags.tags.joined(separator: " · ")).font(.sized(13, weight: .semibold)).foregroundStyle(Theme.gold) }
        }.padding(10).frame(maxWidth: .infinity, alignment: .leading).background(Theme.black, in: RoundedRectangle(cornerRadius: 10))
    }
}

/// Lists the tools beyond orders in More.
struct StaffTools: View {
    @EnvironmentObject var session: Session
    @State private var newRequests = 0
    var body: some View {
        VStack(spacing: 10) {
            TodayCard()
            ToolLink(title: t("Production list"), icon: "list.clipboard") { ProductionView() }
            ToolLink(title: t("Sold out today"), icon: "exclamationmark.circle") { SoldOutView() }
            ToolLink(title: t("Customers"), icon: "person.2") { CustomersView() }
            ToolLink(title: t("Cake requests"), icon: "birthday.cake", badge: newRequests) { CakeRequestsView() }
            ToolLink(title: t("Standing orders"), icon: "repeat") { StandingView() }
            ToolLink(title: t("Deliveries"), icon: "shippingbox") { DeliveriesView() }
            ToolLink(title: t("Checklists"), icon: "checklist") { ChecklistView() }
            ToolLink(title: t("Shifts"), icon: "calendar") { ShiftsView() }
            ToolLink(title: t("Time clock"), icon: "clock") { TimeClockView() }
            ToolLink(title: t("Gift cards"), icon: "giftcard") { GiftCardsView() }
            ToolLink(title: t("Feedback"), icon: "star.bubble") { FeedbackView() }
            ToolLink(title: t("Stock"), icon: "tray.full") { InventoryView() }
            ToolLink(title: t("Prices and products"), icon: "tag") { PricesView() }
            if session.approverId != nil { ToolLink(title: t("Sales"), icon: "chart.bar") { SalesView() } }
            ToolLink(title: t("People"), icon: "person.badge.key") { PeopleView() }
            ToolLink(title: t("Online ordering"), icon: "iphone.gen3") { OnlineSettingsView() }
            if session.approverId != nil { ToolLink(title: t("Business details"), icon: "building.2") { BusinessView() } }
        }
        .task(id: session.eventTick) {
            if let r = try? await session.api.get("/api/cake-requests?status=new", as: CakeRequestList.self) { newRequests = r.requests.count }
        }
    }
}

/// Prints one sticker per item with Dairy or Parve, confirmed allergens and the customer's allergies.
enum LabelPrinter {
    @MainActor static func print(orderId: Int, session: Session) async {
        do {
            let data = try await session.api.get("/api/orders/\(orderId)/labels", as: Labels.self)
            func esc(_ s: String) -> String { s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;") }
            var html = "<html><body style=\"font-family:-apple-system,Helvetica;margin:0\">"
            for (n, l) in data.labels.enumerated() {
                html += "<div style=\"border:2px solid #000;border-radius:8px;padding:10px;margin:0 0 12px;width:3.6in;\(n > 0 && n % 5 == 0 ? "page-break-before:always;" : "")\">"
                html += "<div style=\"font-size:13px;font-weight:700\">\(esc(Brand.name)) · #\(data.order.number) · \(esc(data.order.customer))</div>"
                html += "<div style=\"font-size:20px;font-weight:800;margin:4px 0\">\(l.qty > 1 ? "\(l.qty) × " : "")\(esc(l.name))</div>"
                if !l.instructions.isEmpty { html += "<div style=\"font-size:14px;font-weight:700\">✎ \(esc(l.instructions))</div>" }
                if !l.label.isEmpty { html += "<div style=\"display:inline-block;border:2px solid #000;border-radius:12px;padding:1px 10px;font-weight:800;margin-top:4px\">\(esc(t(l.label)))</div>" }
                if !l.allergens.isEmpty { html += "<div style=\"font-size:13px;margin-top:4px\"><b>Contains:</b> \(esc(l.allergens.joined(separator: ", ")))</div>" }
                else if !l.allergensConfirmed { html += "<div style=\"font-size:12px;margin-top:4px\">Allergens: ask at the counter</div>" }
                if !l.customerAllergens.isEmpty { html += "<div style=\"font-size:14px;font-weight:800;margin-top:4px\">⚠ Customer allergy: \(esc(l.customerAllergens.joined(separator: ", ")))</div>" }
                html += "<div style=\"font-size:11px;margin-top:6px\">\(esc(l.dietary)) · pick up \(esc(data.order.pickupAt.replacingOccurrences(of: "T", with: " ")))</div></div>"
            }
            html += "</body></html>"
            let info = UIPrintInfo.printInfo(); info.outputType = .general; info.jobName = "Labels #\(data.order.number)"
            let controller = UIPrintInteractionController.shared
            controller.printInfo = info; controller.printFormatter = UIMarkupTextPrintFormatter(markupText: html)
            controller.present(animated: true)
        } catch { session.show(error.localizedDescription, urgent: true) }
    }
}

/// Under the phone number on a new order: what the team must know about this customer, and a reward they can spend.
struct CounterCustomerCard: View {
    let phone: String
    @Binding var redeemPoints: Int
    @EnvironmentObject var session: Session
    private struct Reward: Codable { let steps: Int; let points: Int; let cents: Int }
    private struct Info: Codable { let customer: CRMCustomer?; let reward: Reward? }
    @State private var info: Info?
    private var digits: String { phone.filter { $0.isNumber } }

    var body: some View {
        VStack(spacing: 0) {
            Color.clear.frame(height: 0).task(id: digits) {
                guard digits.count >= 10 else { info = nil; redeemPoints = 0; return }
                try? await Task.sleep(nanoseconds: 300_000_000)
                if Task.isCancelled { return }
                info = try? await session.api.get("/api/crm/by-phone?phone=\(digits)", as: Info.self)
                if info?.reward == nil || (info?.reward?.steps ?? 0) == 0 { redeemPoints = 0 }
            }
            if let c = info?.customer, !c.allergens.isEmpty || !c.notes.isEmpty || !c.diet.isEmpty || c.points > 0 {
                VStack(alignment: .leading, spacing: 6) {
                    if !c.allergens.isEmpty || !c.diet.isEmpty || !c.notes.isEmpty { CustomerFlagsBanner(flags: CustomerFlags(notes: c.notes, allergens: c.allergens, diet: c.diet, tags: c.tags)) }
                    if let r = info?.reward, r.steps > 0 {
                        Toggle(isOn: Binding(get: { redeemPoints > 0 }, set: { redeemPoints = $0 ? r.points : 0 })) {
                            Text(t("Use a reward: %@ off (%d points)", money(r.cents), r.points)).font(.sized(15, weight: .semibold))
                        }.tint(Theme.goldDeep).padding(10).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 10))
                    } else if c.points > 0 {
                        Text(t("%d points", c.points)).font(.sized(13, weight: .semibold)).foregroundStyle(Theme.grey)
                    }
                }
            }
        }
    }
}


struct TodaySummary: Codable {
    let date: String; let orders: Int; let waiting: Int; let ready: Int; let pickedUp: Int; let online: Int; let deliveries: Int; let owedCents: Int
    let cakeRequestsNew: Int; let quotesWaiting: Int; let lowStock: Int; let depositsDue: Int; let lowRatings: Int?; let tasksLeft: Int?
}

/// The top of More: what today looks like, at a glance.
struct TodayCard: View {
    @EnvironmentObject var session: Session
    @State private var s: TodaySummary?
    var body: some View {
        // The invisible anchor matters: a task attached to an empty view never runs, so the card would never load.
        VStack(spacing: 0) {
            Color.clear.frame(height: 0).task(id: session.eventTick) { s = try? await session.api.get("/api/today", as: TodaySummary.self) }
            if let s {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .firstTextBaseline) { Text(t("Today")).font(Theme.serif(22)); Spacer(); Text(s.orders == 1 ? t("1 order") : t("%d orders", s.orders)).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.grey) }
                    HStack(spacing: 8) { box(t("Waiting"), s.waiting); box(t("Ready"), s.ready); box(t("Picked up"), s.pickedUp) }
                    Button { Task { await EndOfDay.print(session: session, summary: s) } } label: { Label(t("Print the end-of-day sheet"), systemImage: "printer").font(.sized(14, weight: .semibold)) }.buttonStyle(.plain).foregroundStyle(Theme.goldDeep)
                    FlowChips {
                        if s.online > 0 { Chip(text: t("%d in the app", s.online), look: .solidGold) }
                        if s.deliveries > 0 { Chip(text: s.deliveries == 1 ? t("1 delivery") : t("%d deliveries", s.deliveries), look: .goldOutline) }
                        if s.owedCents > 0 { Chip(text: t("%@ to collect", money(s.owedCents)), look: .goldSoft) }
                        if s.cakeRequestsNew > 0 { Chip(text: s.cakeRequestsNew == 1 ? t("1 new cake request") : t("%d new cake requests", s.cakeRequestsNew), look: .solidBlack) }
                        if s.quotesWaiting > 0 { Chip(text: s.quotesWaiting == 1 ? t("1 price waiting for an answer") : t("%d prices waiting for an answer", s.quotesWaiting), look: .goldSoft) }
                        if s.depositsDue > 0 { Chip(text: s.depositsDue == 1 ? t("1 deposit not paid") : t("%d deposits not paid", s.depositsDue), look: .goldOutline) }
                        if (s.tasksLeft ?? 0) > 0 { Chip(text: s.tasksLeft == 1 ? t("1 task left on the checklist") : t("%d tasks left on the checklist", s.tasksLeft ?? 0), look: .goldOutline) }
                        if (s.lowRatings ?? 0) > 0 { Chip(text: t("%d low ratings this week", s.lowRatings ?? 0), look: .solidBlack) }
                        if s.lowStock > 0 { Chip(text: s.lowStock == 1 ? t("1 item running low") : t("%d items running low", s.lowStock), look: .solidBlack) }
                    }
                }.padding(14).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1.5))
            }
        }
    }
    private func box(_ title: String, _ n: Int) -> some View {
        VStack(spacing: 2) { Text("\(n)").font(.sized(28, weight: .bold, design: .rounded)); Text(title).font(.sized(12, weight: .semibold)).foregroundStyle(Theme.grey) }
            .frame(maxWidth: .infinity).padding(.vertical, 8).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 12))
    }
}


/// One sheet for closing: how the day went, what is unpaid, what runs low, and what tomorrow needs.
enum EndOfDay {
    @MainActor static func print(session: Session, summary s: TodaySummary) async {
        func esc(_ x: String) -> String { x.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;") }
        let tomorrow = When.addDays(session.today, 1)
        async let stock = try? session.api.get("/api/inventory", as: StockList.self)
        async let prod = try? session.api.get("/api/production?date=\(tomorrow)", as: Production.self)
        let (st, pr) = await (stock, prod)
        var html = "<html><body style=\"font-family:-apple-system,Helvetica\"><h1 style=\"margin:0\">\(esc(Brand.name)) · end of day</h1><div style=\"color:#555\">\(esc(When.dayShort(s.date)))</div>"
        html += "<h2>Today</h2><div style=\"font-size:18px\">Orders: \(s.orders) · waiting \(s.waiting) · ready \(s.ready) · picked up \(s.pickedUp)<br>From the app: \(s.online) · deliveries: \(s.deliveries)<br><b>Still to collect: \(money(s.owedCents))</b><br>Deposits not paid: \(s.depositsDue) · cake requests to price: \(s.cakeRequestsNew) · prices waiting for an answer: \(s.quotesWaiting)</div>"
        let low = (st?.items ?? []).filter { $0.low }
        html += "<h2>Running low</h2>" + (low.isEmpty ? "<div>Nothing.</div>" : low.map { "<div style=\"font-size:18px\">☐ \(esc($0.name)): \(qtyText($0.onHand)) \(esc($0.unit))</div>" }.joined())
        html += "<h2>Tomorrow · \(esc(When.dayShort(tomorrow)))</h2>"
        for sec in (pr?.sections ?? []) where !sec.lines.isEmpty { html += "<div style=\"margin-top:6px\"><b>\(esc(t(sec.name))): \(sec.totalQty)</b> — " + sec.lines.prefix(6).map { "\($0.qty) \(esc($0.name))" }.joined(separator: ", ") + "</div>" }
        html += "</body></html>"
        let info = UIPrintInfo.printInfo(); info.outputType = .general; info.jobName = "End of day \(s.date)"
        let c = UIPrintInteractionController.shared; c.printInfo = info; c.printFormatter = UIMarkupTextPrintFormatter(markupText: html); c.present(animated: true)
    }
}
