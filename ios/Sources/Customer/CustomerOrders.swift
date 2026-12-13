import SwiftUI

func orderStateText(_ s: String, delivery: Bool = false) -> String {
    switch s {
    case "received": return t("Received"); case "making": return t("Being made"); case "ready": return t("Ready to pick up"); case "out": return t("Out for delivery")
    case "picked_up": return t("Picked up"); case "delivered": return t("Delivered"); case "canceled": return t("Canceled"); default: return s
    }
}

struct CustomerOrdersView: View {
    @EnvironmentObject var store: CustomerStore
    @State private var needSignIn = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if !store.signedIn {
                    Card { Text(t("Sign in to see your orders")).font(Theme.serif(20)); Text(t("Orders you place in the app show up here with their progress.")).foregroundStyle(Theme.grey); Button(t("Sign in or create an account")) { needSignIn = true }.buttonStyle(GoldButton()) }
                } else {
                    let active = store.orders.filter { !["picked_up", "delivered", "canceled"].contains($0.state) }
                    let past = store.orders.filter { ["picked_up", "delivered", "canceled"].contains($0.state) }
                    if store.orders.isEmpty { Text(t("No orders yet. Pick something from the menu.")).foregroundStyle(Theme.grey).frame(maxWidth: .infinity).padding(.top, 40) }
                    ForEach(active) { o in row(o) }
                    if !past.isEmpty { SectionTitle(text: t("Earlier")); ForEach(past) { o in row(o) } }
                }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("My orders")
        .refreshable { await store.refreshAll() }
        .sheet(isPresented: $needSignIn) { NavigationStack { CustomerAuthView(onDone: { needSignIn = false }).environmentObject(store) } }
    }

    private func row(_ o: COrder) -> some View {
        NavigationLink { CustomerOrderDetail(orderId: o.id) } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack { Text(t("Order #%d", o.number)).font(.sized(18, weight: .bold)); Spacer(); Chip(text: orderStateText(o.state), look: o.state == "ready" || o.state == "out" ? .solidGold : o.state == "canceled" ? .grey : o.state == "making" ? .goldSoft : .goldOutline) }
                Text(When.pickup(o.pickupAt, today: store.today)).font(.sized(16, weight: .semibold)).foregroundStyle(Theme.goldDeep)
                Text(o.items.prefix(3).map { "\($0.qty) × \($0.name)" }.joined(separator: ", ") + (o.items.count > 3 ? " …" : "")).font(.sized(14)).foregroundStyle(Theme.grey).lineLimit(2)
                HStack { Text(money(o.totalCents)).font(.sized(16, weight: .bold)); if o.balanceCents > 0 { Text(t("%@ due", money(o.balanceCents))).font(.footnote).foregroundStyle(Theme.grey) } }
            }.frame(maxWidth: .infinity, alignment: .leading).padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(o.state == "ready" ? Theme.goldDeep : Theme.line, lineWidth: o.state == "ready" ? 2.5 : 1.5)).foregroundStyle(Theme.black)
        }
    }
}

struct CustomerOrderDetail: View {
    @EnvironmentObject var store: CustomerStore
    @EnvironmentObject var session: Session
    @Environment(\.openURL) private var openURL
    let orderId: Int
    @State private var detail: COrderDetail?
    @State private var showCancel = false
    @State private var error: String?
    @State private var busy = false
    @State private var note: String?
    @State private var stars = 0
    @State private var here = false
    @State private var comment = ""
    @State private var rated = false

    private var order: COrder? { store.orders.first { $0.id == orderId } ?? detail?.order }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let o = order {
                    Card {
                        HStack { Text(t("Order #%d", o.number)).font(Theme.serif(26)); Spacer(); Chip(text: orderStateText(o.state), look: o.state == "ready" || o.state == "out" ? .solidGold : o.state == "canceled" ? .grey : .goldSoft) }
                        Text(When.pickup(o.pickupAt, today: store.today)).font(.sized(20, weight: .bold)).foregroundStyle(Theme.goldDeep)
                        Text(o.deliveryAddress.isEmpty ? t("Pick up at %@", Brand.street) : t("Delivery to %@", o.deliveryAddress)).font(.sized(15)).foregroundStyle(Theme.grey)
                        if o.state != "canceled" { Progress4(state: o.state, delivery: !o.deliveryAddress.isEmpty) }
                        if o.deliveryAddress.isEmpty, ["received", "making", "ready"].contains(o.state), let n = store.menu?.settings.pickupNote, !n.isEmpty { Text(n).font(.sized(14)).foregroundStyle(Theme.grey) }
                    }
                    if o.deliveryAddress.isEmpty, o.state == "ready" || o.state == "making" || o.state == "received" {
                        Button { Task { do { try await session.api.send("POST", "/api/c/orders/\(o.id)/arrived"); here = true; error = nil } catch { self.error = error.localizedDescription } } } label: { Label(here ? t("We know you are here") : t("I'm here"), systemImage: "figure.wave") }.buttonStyle(o.state == "ready" ? AnyButtonStyle(GoldButton(big: true)) : AnyButtonStyle(OutlineButton())).disabled(here)
                    }
                    ReceiptLink(path: "/api/c/orders/\(o.id)/receipt", orderId: o.id)
                    if o.state != "canceled", let url = calendarFile(o) { ShareLink(item: url) { Label(t("Add to my calendar"), systemImage: "calendar.badge.plus").frame(maxWidth: .infinity, minHeight: 44) }.buttonStyle(.plain).foregroundStyle(Theme.black) }
                    if o.depositDueCents > 0, o.state != "canceled" {
                        Text(t("Deposit due: %@. We start on your cake once it is paid.", money(o.depositDueCents))).font(.sized(16, weight: .bold)).padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.black, lineWidth: 2))
                    }
                    Card {
                        ForEach(o.items) { i in
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(alignment: .top) { Text("\(i.qty) ×").fontWeight(.bold).frame(width: 40, alignment: .leading); Text(i.name).font(.sized(16, weight: .semibold)); Spacer(); Text(money(i.qty * (i.unitPriceCents ?? 0))) }
                                if let n = i.instructions, !n.isEmpty { Text("✎ \(n)").font(.sized(14)).foregroundStyle(Theme.grey).padding(.leading, 40) }
                            }
                        }
                        Divider()
                        if o.creditCents > 0 { HStack { Text(t("Reward")); Spacer(); Text("−" + money(o.creditCents)) }.foregroundStyle(Theme.grey) }
                        if o.deliveryFeeCents > 0 { HStack { Text(t("Delivery")); Spacer(); Text(money(o.deliveryFeeCents)) }.foregroundStyle(Theme.grey) }
                        HStack { Text(t("Total")).font(.sized(18, weight: .semibold)); Spacer(); Text(money(o.totalCents)).font(Theme.serif(24)) }
                        if o.paidCents > 0 { HStack { Text(t("Paid")); Spacer(); Text(money(o.paidCents)) }.foregroundStyle(Theme.grey) }
                        if o.balanceCents > 0 { HStack { Text(t("Still to pay")).fontWeight(.bold); Spacer(); Text(money(o.balanceCents)).fontWeight(.bold) } }
                    }
                    if o.balanceCents > 0, o.state != "canceled", let mode = store.menu?.settings.payNow, mode != "off" {
                        Button { Task { await pay(o) } } label: { Text(o.depositDueCents > 0 ? t("Pay the deposit · %@", money(o.depositDueCents)) : t("Pay now · %@", money(o.balanceCents))) }.buttonStyle(GoldButton(big: true)).disabled(busy)
                    }
                    ErrorLine(text: error)
                    if let note { Text(note).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                    Button { Task { let gone = await store.reorder(o); note = gone.isEmpty ? t("Added to your order. Open the Menu tab to check out.") : t("Added what we have. Not available now: %@", gone.joined(separator: ", ")) } } label: { Label(t("Order this again"), systemImage: "arrow.clockwise") }.buttonStyle(OutlineButton())
                    if o.state == "picked_up" || o.state == "delivered", !rated {
                        Card(accent: Theme.goldDeep) {
                            Text(t("How was it?")).font(Theme.serif(20))
                            HStack(spacing: 6) { ForEach(1...5, id: \.self) { n in Button { stars = n } label: { Image(systemName: n <= stars ? "star.fill" : "star").accessibilityLabel(t("Rating: %d of 5", n)).font(.sized(30)).foregroundStyle(Theme.goldDeep) }.buttonStyle(.plain) } }
                            if stars > 0 { TextField(t("Tell us more (optional)"), text: $comment, axis: .vertical).lineLimit(1...4).field(); Button(t("Send")) { Task { await sendRating(o) } }.buttonStyle(GoldButton()) }
                        }
                    } else if rated { Text(t("Thank you for your feedback!")).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                    if o.canCancel { Button(t("Cancel this order")) { showCancel = true }.buttonStyle(OutlineButton()) }
                    else if ["received", "making"].contains(o.state) { Text(t("To change or cancel this order, please call us.")).font(.footnote).foregroundStyle(Theme.grey) }
                    HStack(spacing: 10) {
                        if let b = store.menu?.bakery, let url = URL(string: "tel:" + b.phone.filter { $0.isNumber }) { Button { openURL(url) } label: { Label(t("Call"), systemImage: "phone") }.buttonStyle(OutlineButton()) }
                        Button { if let url = URL(string: "http://maps.apple.com/?q=" + (("\(Brand.name) \(Brand.address)").addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")) { openURL(url) } } label: { Label(t("Directions"), systemImage: "map") }.buttonStyle(OutlineButton())
                    }
                } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Order", back: true)
        .task { detail = try? await session.api.get("/api/c/orders/\(orderId)", as: COrderDetail.self) }
        .refreshable { await store.loadOrders() }
        .alert(t("Cancel this order?"), isPresented: $showCancel) {
            Button(t("Cancel order"), role: .destructive) { Task { do { if let o = order { try await store.cancel(o) } } catch { self.error = error.localizedDescription } } }
            Button(t("Keep it"), role: .cancel) { }
        }
    }

    /// A small calendar file for the pickup, so it can go into Apple Calendar.
    private func calendarFile(_ o: COrder) -> URL? {
        let tz = TimeZone(identifier: store.timezone) ?? .current
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd'T'HH:mm"; f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = tz
        guard let start = f.date(from: o.pickupAt) else { return nil }
        let out = DateFormatter(); out.dateFormat = "yyyyMMdd'T'HHmmss'Z'"; out.timeZone = TimeZone(identifier: "UTC"); out.locale = Locale(identifier: "en_US_POSIX")
        let text = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//\(Brand.name)//EN\r\nBEGIN:VEVENT\r\nUID:order-\(o.id)@bakery-app\r\nDTSTAMP:\(out.string(from: Date()))\r\nDTSTART:\(out.string(from: start))\r\nDTEND:\(out.string(from: start.addingTimeInterval(1800)))\r\nSUMMARY:Pick up Petit Pain order #\(o.number)\r\nLOCATION:100 Example Street\\, Springfield\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("bakery-pickup-\(o.number).ics")
        try? text.write(to: file, atomically: true, encoding: .utf8)
        return file
    }

    private func sendRating(_ o: COrder) async {
        do { try await session.api.send("POST", "/api/c/orders/\(o.id)/feedback", body: ["rating": stars, "comment": comment]); rated = true; error = nil }
        catch let e as ApiError { if e.status == 409 { rated = true } else { error = e.message } } catch { }
    }

    private func pay(_ o: COrder) async {
        busy = true; defer { busy = false }
        do {
            let r = try await store.pay(o, cents: o.depositDueCents > 0 ? o.depositDueCents : nil)
            if r.status == "redirect", let u = r.url, let url = URL(string: u) { openURL(url) } else { session.show(t("Payment received. Thank you!")) }
            error = nil
        } catch { self.error = error.localizedDescription }
    }
}

/// Received → Being made → Ready → Picked up, drawn as four dots.
struct Progress4: View {
    let state: String
    let delivery: Bool
    var body: some View {
        let steps = delivery ? ["received", "making", "out", "delivered"] : ["received", "making", "ready", "picked_up"]
        let at = steps.firstIndex(of: state) ?? 0
        HStack(spacing: 0) {
            ForEach(Array(steps.enumerated()), id: \.offset) { i, s in
                VStack(spacing: 4) {
                    ZStack { Circle().fill(i <= at ? Theme.black : Theme.goldSoft).frame(width: 22, height: 22); if i <= at { Image(systemName: "checkmark").font(.sized(11, weight: .bold)).foregroundStyle(Theme.gold) } }
                    Text(orderStateText(s)).font(.sized(11, weight: i == at ? .bold : .medium)).multilineTextAlignment(.center).foregroundStyle(i <= at ? Theme.black : Theme.grey).frame(maxWidth: .infinity)
                }.frame(maxWidth: .infinity)
                if i < steps.count - 1 { Rectangle().fill(i < at ? Theme.black : Theme.line).frame(height: 2).frame(maxWidth: 14).offset(y: -10) }
            }
        }
    }
}
