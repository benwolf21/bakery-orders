import SwiftUI

struct DeliveriesView: View {
    @EnvironmentObject var session: Session
    @State private var date = ""
    @State private var data: DeliveriesResponse?
    @State private var error: String?
    private var days: [String] { (0..<8).map { When.addDays(session.today, $0) } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                ScrollView(.horizontal, showsIndicators: false) { HStack(spacing: 8) { ForEach(days, id: \.self) { d in ChipToggle(text: When.dayName(d, today: session.today), on: d == date) { date = d } } } }
                ErrorLine(text: error)
                if let data {
                    if data.deliveries.isEmpty { Text(t("No deliveries this day.")).foregroundStyle(Theme.grey).frame(maxWidth: .infinity).padding(.top, 30) }
                    ForEach(data.deliveries) { d in
                        VStack(alignment: .leading, spacing: 8) {
                            HStack { Text(verbatim: "#\(d.number)").font(.sized(20, weight: .heavy, design: .rounded)); Text(When.clock(String(d.pickupAt.dropFirst(11).prefix(5)))).font(.sized(18, weight: .bold)); Spacer(); Chip(text: stateText(d.deliveryStatus), look: d.deliveryStatus == "delivered" ? .goldSoft : d.deliveryStatus.isEmpty ? .solidBlack : .goldOutline) }
                            Text(d.customerName).font(.sized(17, weight: .semibold))
                            Text(d.address).font(.sized(16, weight: .bold)).padding(8).frame(maxWidth: .infinity, alignment: .leading).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 8))
                            Text(d.items.joined(separator: ", ")).font(.footnote).foregroundStyle(Theme.grey)
                            if d.balanceCents > 0 { Text(t("Collect %@ at the door", money(d.balanceCents))).font(.sized(14, weight: .bold)).foregroundStyle(Theme.goldDeep) }
                            HStack(spacing: 8) {
                                Menu {
                                    ForEach(data.drivers) { driver in Button(driver.name) { Task { await set(d, ["driver_id": driver.id]) } } }
                                } label: { Label(d.driverName.isEmpty ? t("Choose driver") : d.driverName, systemImage: "person.fill").font(.sized(15, weight: .semibold)).padding(.horizontal, 12).frame(minHeight: 40).background(.white, in: Capsule()).overlay(Capsule().stroke(Theme.black, lineWidth: 2)).foregroundStyle(Theme.black) }
                                if d.deliveryStatus != "out" && d.deliveryStatus != "delivered" { Button(t("Out for delivery")) { Task { await set(d, ["status": "out"]) } }.buttonStyle(GoldButton()).frame(maxWidth: 190) }
                                if d.deliveryStatus == "out" { Button(t("Delivered")) { Task { await set(d, ["status": "delivered"]) } }.buttonStyle(BlackButton()).frame(maxWidth: 190) }
                                ContactActions(phone: d.customerPhone)
                            }
                        }.padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 1.5))
                    }
                } else if error == nil { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Deliveries", back: true)
        .task { if date.isEmpty { date = session.today } }
        .task(id: "\(date)|\(session.eventTick)") { await load() }
        .refreshable { await load() }
    }

    private func stateText(_ s: String) -> String { s == "assigned" ? t("Driver chosen") : s == "out" ? t("Out for delivery") : s == "delivered" ? t("Delivered") : t("No driver yet") }
    private func load() async { guard !date.isEmpty else { return }; do { data = try await session.api.get("/api/deliveries?date=\(date)", as: DeliveriesResponse.self); error = nil } catch { self.error = error.localizedDescription } }
    private func set(_ d: DeliveryRow, _ body: [String: Any]) async {
        do { try await session.api.send("POST", "/api/orders/\(d.id)/delivery", body: body); await load() } catch { session.show(error.localizedDescription, urgent: true) }
    }
}
