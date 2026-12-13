import SwiftUI
import Charts

struct SalesDay: Codable, Identifiable { let date: String; let orders: Int; let revenueCents: Int; var id: String { date } }
struct SalesItem: Codable, Identifiable { let name: String; let qty: Int; let revenueCents: Int; var id: String { name } }
struct SalesMethod: Codable, Identifiable { let method: String; let cents: Int; var id: String { method } }
struct SalesCategory: Codable, Identifiable { let category: String; let qty: Int; let revenueCents: Int; var id: String { category } }
struct SalesSource: Codable, Identifiable { let name: String; let orders: Int; let revenueCents: Int; var id: String { name } }
struct SalesPrevious: Codable { let from: String; let to: String; let orders: Int; let revenueCents: Int }
struct SalesCustomers: Codable { let distinct: Int; let new: Int; let returning: Int }
struct SalesTop: Codable, Identifiable { let name: String; let orders: Int; let revenueCents: Int; var id: String { name } }
struct SalesDelivery: Codable { let orders: Int; let feesCents: Int }
struct SalesReport: Codable {
    let from: String; let to: String; let orders: Int; let revenueCents: Int; let paidCents: Int; let owedCents: Int; let discountsCents: Int; let cateringCents: Int; let averageCents: Int
    let byDay: [SalesDay]; let items: [SalesItem]; let methods: [SalesMethod]
    let previous: SalesPrevious?; let byCategory: [SalesCategory]?; let bySource: [SalesSource]?; let customers: SalesCustomers?; let topCustomers: [SalesTop]?; let delivery: SalesDelivery?; let depositsOutstandingCents: Int?; let foodCostCents: Int?; let rating: SalesRating?; let refundsCents: Int?
    let byWeekday: [SalesWeekday]?; let byWeek: [SalesWeek]?
}
struct SalesWeekday: Codable, Identifiable { let weekday: Int; let days: Int; let orders: Int; let revenueCents: Int; let averageCents: Int; var id: Int { weekday } }
struct SalesWeek: Codable, Identifiable { let weekOf: String; let orders: Int; let revenueCents: Int; var id: String { weekOf } }
struct SalesRating: Codable { let average: Double; let count: Int }

struct SalesView: View {
    @EnvironmentObject var session: Session
    @State private var range = "week"
    @State private var report: SalesReport?
    @State private var error: String?
    @State private var csvURL: URL?

    private var bounds: (String, String) {
        let today = session.today
        switch range {
        case "today": return (today, today)
        case "month": return (String(today.prefix(8)) + "01", today)
        case "30": return (When.addDays(today, -29), today)
        default: return (When.addDays(today, -6), today)
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Picker("", selection: $range) { Text(t("Today")).tag("today"); Text(t("7 days")).tag("week"); Text(t("30 days")).tag("30"); Text(t("This month")).tag("month") }.pickerStyle(.segmented)
                if let error { Text(error).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                if let r = report { content(r) } else if error == nil { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
                if let url = csvURL { ShareLink(item: url) { Label(t("Share as a spreadsheet (CSV)"), systemImage: "square.and.arrow.up").lineLimit(1).minimumScaleFactor(0.75).frame(maxWidth: .infinity, minHeight: 48) }.buttonStyle(.plain).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.black, lineWidth: 2)).font(.sized(17, weight: .semibold)).foregroundStyle(Theme.black) }
                Text(t("Sales are counted by pickup day. Canceled orders are left out.")).font(.footnote).foregroundStyle(Theme.grey)
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Sales", back: true)
        .task(id: range) { await load() }
    }

    @ViewBuilder private func content(_ r: SalesReport) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(t("Sales")).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.grey)
            Text(money(r.revenueCents)).font(Theme.serif(44, .bold)).foregroundStyle(Theme.black)
        }.frame(maxWidth: .infinity, alignment: .leading).padding(16).background(.white, in: RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1.5))
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            stat(t("Orders"), "\(r.orders)")
            stat(t("Average order"), money(r.averageCents))
            stat(t("Paid"), money(r.paidCents))
            stat(t("Still to pay"), money(r.owedCents), warn: r.owedCents > 0)
            stat(t("Discounts given"), money(r.discountsCents))
            stat(t("Catering sales"), money(r.cateringCents))
        }
        if let p = r.previous, p.revenueCents > 0 || r.revenueCents > 0 {
            let change = p.revenueCents > 0 ? Int((Double(r.revenueCents - p.revenueCents) / Double(p.revenueCents) * 100).rounded()) : nil
            card(t("Compared with the period before")) {
                HStack { Text(money(p.revenueCents)).font(.sized(18, weight: .semibold)); Text(t("%d orders", p.orders)).font(.footnote).foregroundStyle(Theme.grey); Spacer()
                    if let change { Text(change >= 0 ? "▲ \(change)%" : "▼ \(-change)%").font(.sized(18, weight: .bold)).foregroundStyle(Theme.goldDeep) } }
            }
        }
        if let c = r.customers, c.distinct > 0 {
            card(t("Customers")) {
                HStack { stat(t("New"), "\(c.new)"); stat(t("Coming back"), "\(c.returning)") }
                ForEach((r.topCustomers ?? []).prefix(3)) { x in HStack { Text(x.name).font(.sized(16, weight: .semibold)); Spacer(); Text(money(x.revenueCents)).font(.sized(15, weight: .semibold).monospacedDigit()).foregroundStyle(Theme.grey) } }
            }
        }
        if let rows = r.byCategory, !rows.isEmpty {
            card(t("By kind of product")) { ForEach(rows.prefix(8)) { x in HStack { Text(t(x.category)).font(.sized(16, weight: .semibold)); Spacer(); Text(money(x.revenueCents)).font(.sized(15, weight: .semibold).monospacedDigit()).foregroundStyle(Theme.grey) } } }
        }
        if let rows = r.bySource, rows.count > 0 {
            card(t("Where orders came from")) { ForEach(rows) { x in HStack { Text(sourceName(x.name)).font(.sized(16, weight: .semibold)); Spacer(); Text("\(x.orders) · \(money(x.revenueCents))").font(.sized(15, weight: .semibold).monospacedDigit()).foregroundStyle(Theme.grey) } } }
        }
        if let cost = r.foodCostCents, r.revenueCents > 0 {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                stat(t("Food cost"), money(cost)); stat(t("Left after food cost"), "\(max(0, Int((Double(r.revenueCents - cost) / Double(r.revenueCents) * 100).rounded())))%")
            }
        }
        if let rf = r.refundsCents, rf > 0 { stat(t("Refunds"), money(rf), warn: true) }
        if let rt = r.rating { stat(t("Customer rating"), String(format: "%.1f ★ (%d)", rt.average, rt.count)) }
        if (r.depositsOutstandingCents ?? 0) > 0 || (r.delivery?.orders ?? 0) > 0 {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                if let d = r.depositsOutstandingCents, d > 0 { stat(t("Deposits still owed"), money(d), warn: true) }
                if let d = r.delivery, d.orders > 0 { stat(t("Deliveries"), "\(d.orders) · \(money(d.feesCents))") }
            }
        }
        if r.byDay.count > 1 {
            card(t("By day")) {
                Chart(r.byDay) { d in BarMark(x: .value("Day", String(d.date.suffix(5))), y: .value("Sales", Double(d.revenueCents) / 100)).foregroundStyle(Theme.goldDeep).cornerRadius(4) }
                    .frame(height: 170)
            }
        }
        if let weeks = r.byWeek, weeks.count > 1 {
            card(t("By week")) {
                ForEach(weeks) { w in HStack { Text(t("Week of %@", When.dayShort(w.weekOf))).font(.sized(16, weight: .semibold)); Spacer(); Text("\(w.orders) · \(money(w.revenueCents))").font(.sized(15, weight: .semibold).monospacedDigit()).foregroundStyle(Theme.grey) } }
            }
        }
        if let wd = r.byWeekday, r.orders > 0, r.byDay.count > 3 {
            let names = (0..<7).map { Names.days[currentLang]![($0 + 1) % 7] }
            card(t("Busiest days of the week")) {
                Chart(wd.filter { $0.days > 0 }) { d in BarMark(x: .value("Day", names[d.weekday]), y: .value("Average", Double(d.averageCents) / 100)).foregroundStyle(Theme.goldDeep).cornerRadius(4) }
                    .frame(height: 150)
                Text(t("Average sales on that day of the week")).font(.footnote).foregroundStyle(Theme.grey)
            }
        }
        if !r.items.isEmpty {
            card(t("Top items")) {
                ForEach(r.items.prefix(10)) { i in
                    HStack { Text(verbatim: "\(i.qty) ×").font(.sized(15, weight: .heavy, design: .rounded)).foregroundStyle(Theme.goldDeep).frame(width: 52, alignment: .leading); Text(i.name).font(.sized(16, weight: .semibold)); Spacer(); Text(money(i.revenueCents)).font(.sized(15, weight: .semibold).monospacedDigit()).foregroundStyle(Theme.grey) }
                }
            }
        }
        if !r.methods.isEmpty {
            card(t("How people paid")) {
                ForEach(r.methods) { m in HStack { Text(t(m.method)).font(.sized(16, weight: .semibold)); Spacer(); Text(money(m.cents)).font(.sized(15, weight: .semibold).monospacedDigit()).foregroundStyle(Theme.grey) } }
            }
        }
    }

    private func stat(_ title: String, _ value: String, warn: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.sized(13, weight: .semibold)).foregroundStyle(Theme.grey)
            Text(value).font(.sized(22, weight: .bold, design: .rounded)).foregroundStyle(warn ? Theme.goldDeep : Theme.black).minimumScaleFactor(0.7).lineLimit(1)
        }.frame(maxWidth: .infinity, alignment: .leading).padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 1.5))
    }

    private func card<C: View>(_ title: String, @ViewBuilder _ body: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 10) { Text(title).font(Theme.serif(20)); body() }
            .frame(maxWidth: .infinity, alignment: .leading).padding(14).background(.white, in: RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1.5))
    }

    private func load() async {
        guard let who = session.approverId else { error = t("Only the owner or a manager can see sales. Pick your name at the top first."); return }
        let (from, to) = bounds
        do {
            report = try await session.api.get("/api/reports?from=\(from)&to=\(to)&person_id=\(who)", as: SalesReport.self); error = nil
            if let data = try? await session.api.raw("GET", "/api/reports?from=\(from)&to=\(to)&person_id=\(who)&format=csv") {
                let file = FileManager.default.temporaryDirectory.appendingPathComponent("bakery-sales-\(from)-to-\(to).csv")
                try? data.write(to: file); csvURL = file
            }
        } catch { self.error = error.localizedDescription }
    }
}

func sourceName(_ s: String) -> String {
    switch s { case "app": return t("In the app"); case "counter": return t("At the counter"); case "standing": return t("Standing orders"); case "cake_request": return t("Cake requests"); case "uber_eats": return "Uber Eats"; case "doordash": return "DoorDash"; case "phone": return t("By phone"); default: return s }
}
