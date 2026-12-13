import SwiftUI

struct StationsView: View {
    @EnvironmentObject var session: Session
    @State private var dash: Dashboard? = DiskCache.load("dash")
    @State private var loadedAt = Date()
    let station: Int
    @Binding var showOrders: Bool
    var pick: (Int) -> Void = { _ in }
    @State private var error: String?

    private var stations: [Department] { (session.boot?.departments ?? []).sorted { ($0.sort ?? 0) < ($1.sort ?? 0) } }
    private var selected: Int { station }

    private func stationOf(_ item: SummaryItem) -> Int? {
        guard let p = session.boot?.products.first(where: { $0.id == item.productId }), p.category != "Extras" else { return nil }
        return p.departmentIds.first
    }
    private func live(_ d: Dashboard) -> [OrderSummary] {
        var seen = Set<Int>()
        return (d.today + d.tomorrow + d.upcoming).filter { ($0.status == "open" || $0.status == "ready") && $0.approval != "pending" && seen.insert($0.id).inserted }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                PersonBar(showOrders: $showOrders, ordersShown: false, stationActive: true, onPrint: printList).padding(.horizontal, -14).padding(.top, -10)
                OutboxBanner()
                cards
                if let error { Text(error).font(.sized(15, weight: .semibold)).foregroundStyle(.white).padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Theme.black, in: RoundedRectangle(cornerRadius: 12)) }
                if let dash { makeList(dash) } else if error == nil { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
            }.padding(.horizontal, 14).padding(.top, 10).padding(.bottom, 20)
        }
        .background(Theme.paper)
        .brandedBar("My station", gear: true, person: true)
        .navigationDestination(for: Int.self) { OrderDetailView(orderId: $0) }
        .refreshable { await load() }
        .task { await load() }
        .onChange(of: session.eventTick) { _, _ in Task { await load() } }
    }

    private var cards: some View {
        HStack(spacing: 8) {
            ForEach(stations) { d in
                let on = selected == d.id
                let n = dash.map { live($0).filter { $0.items.contains { stationOf($0) == d.id } }.count } ?? 0
                Button { UISelectionFeedbackGenerator().selectionChanged(); withAnimation(.easeOut(duration: 0.15)) { pick(d.id) } } label: {
                    VStack(spacing: 2) {
                        Text(t(d.name)).font(.sized(16, weight: .heavy, design: .rounded)).lineLimit(1).minimumScaleFactor(0.7)
                        Text(n == 1 ? t("1 order") : t("%d orders", n)).font(.sized(12, weight: .semibold)).opacity(0.75).lineLimit(1).minimumScaleFactor(0.7)
                    }
                    .frame(maxWidth: .infinity, minHeight: 56).padding(.horizontal, 4)
                    .background(on ? AnyShapeStyle(Theme.headGradient) : AnyShapeStyle(Color.white), in: RoundedRectangle(cornerRadius: 14))
                    .foregroundStyle(on ? Color.white : Theme.black)
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(on ? Theme.gold : Theme.line, lineWidth: on ? 2 : 1.5))
                }.buttonStyle(.plain)
            }
        }
    }

    @ViewBuilder private func makeList(_ dash: Dashboard) -> some View {
        let today = String(dash.now.prefix(10))
        let byDay = Dictionary(grouping: live(dash)) { (o: OrderSummary) -> String in let d = String(o.pickupAt.prefix(10)); return d < today ? today : d }
        let days = byDay.keys.sorted().filter { day in byDay[day]!.contains { $0.items.contains { stationOf($0) == selected } } }
        ForEach(days, id: \.self) { day in
            VStack(alignment: .leading, spacing: 8) {
                HStack { Text(When.dayName(day, today: today)).font(Theme.serif(22)); if !When.dayName(day, today: today).contains(When.dayShort(day)) { Text(When.dayShort(day)).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.grey) }; Spacer() }.padding(.top, 6)
                BakeListCard(orders: byDay[day] ?? [], stations: stations, stationOf: stationOf, imageFor: { item in session.boot?.products.first { $0.id == item.productId }?.image }, now: dash.now, loadedAt: loadedAt, focusStation: selected, showTitle: false)
            }
        }
        if days.isEmpty { Text(t("Nothing to make for this day.")).foregroundStyle(Theme.grey).frame(maxWidth: .infinity).padding(.top, 40) }
    }

    private func printList() {
        guard let dash else { return }
        let today = String(dash.now.prefix(10))
        let byDay = Dictionary(grouping: live(dash)) { (o: OrderSummary) -> String in let d = String(o.pickupAt.prefix(10)); return d < today ? today : d }
        let sections: [MakeList.Section] = byDay.keys.sorted().compactMap { day in
            let orders = byDay[day] ?? []
            let lines = MakeList.lines(orders, station: selected, stationOf: stationOf)
            guard !lines.isEmpty else { return nil }
            let title = When.dayName(day, today: today) + (When.dayName(day, today: today).contains(When.dayShort(day)) ? "" : " · " + When.dayShort(day))
            return MakeList.Section(title: title, lines: lines, messages: MakeList.messages(orders, station: selected, stationOf: stationOf))
        }
        MakeList.printSheet(station: t(stations.first { $0.id == selected }?.name ?? ""), sections: sections)
    }

    private func load() async {
        do {
            let d = try await session.api.get("/api/dashboard", as: Dashboard.self); dash = d; loadedAt = Date(); DiskCache.save("dash", d); error = nil
        } catch let e as ApiError { if dash == nil { error = e.message } } catch { }
    }
}
