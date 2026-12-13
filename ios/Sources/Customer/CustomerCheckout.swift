import SwiftUI

struct CheckoutView: View {
    @EnvironmentObject var store: CustomerStore
    @EnvironmentObject var session: Session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    var goOrders: () -> Void
    @State private var delivery = false
    @State private var address = ""
    @State private var day = ""
    @State private var time = ""
    @State private var notes = ""
    @State private var useReward = false
    @State private var payNow = false
    @State private var error: String?
    @State private var fields: [String: String] = [:]
    @State private var busy = false
    @State private var token = UUID().uuidString
    @State private var placed: COrder?
    @State private var needSignIn = false

    private var settings: CMenuSettings? { store.menu?.settings }
    private var rules: LoyaltyRules? { settings?.loyalty }
    private var canUseReward: Bool { (rules?.enabled ?? false) && store.signedIn && (store.me?.verified ?? false) && (store.me?.points ?? 0) >= (rules?.redeemPoints ?? 1_000_000) }
    private var fee: Int { delivery ? (settings?.deliveryFeeCents ?? 0) : 0 }
    private var credit: Int { useReward ? min(rules?.redeemCents ?? 0, store.cartCents) : 0 }
    private var total: Int { max(0, store.cartCents - credit) + fee }

    var body: some View {
        NavigationStack {
            Group {
                if let placed { confirmation(placed) } else { form }
            }
            .background(Theme.paper)
            .navigationTitle(placed == nil ? t("My order") : t("Thank you")).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button(placed == nil ? t("Close") : t("Done")) { if placed != nil { goOrders() } else { dismiss() } } } }
        }
        .sheet(isPresented: $needSignIn) { NavigationStack { CustomerAuthView(onDone: { needSignIn = false }).environmentObject(store) } }
        .task(id: day) { guard !day.isEmpty else { return }; await store.loadFull(day); if !store.slots(day).contains(time) { time = store.slots(day).first ?? "" } }
        .onAppear { if day.isEmpty { day = store.openDays().first ?? ""; time = store.slots(day).first ?? "" }; if address.isEmpty { address = store.me?.address ?? "" } }
    }

    private var form: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if store.cart.isEmpty { Text(t("Your order is empty.")).foregroundStyle(Theme.grey).frame(maxWidth: .infinity).padding(.top, 40) }
                ForEach($store.cart) { $line in
                    VStack(alignment: .leading, spacing: 4) {
                        QtyRow(name: line.name + " · " + money(line.priceCents), qty: $line.qty, remove: { store.cart.removeAll { $0.id == line.id } })
                        if !line.note.isEmpty { Text("✎ \(line.note)").font(.sized(14, weight: .semibold)).padding(.leading, 12) }
                    }
                }
                if !store.cart.isEmpty {
                    Picker("", selection: $delivery) { Text(t("Pick up")).tag(false); if settings?.deliveryEnabled == true { Text(t("Delivery")).tag(true) } }.pickerStyle(.segmented)
                    if delivery {
                        Labeled(title: t("Delivery address")) { TextField(t("Street, city, apartment"), text: $address, axis: .vertical).lineLimit(1...3).field(error: fields["delivery_address"] != nil) }
                        if let f = fields["delivery_address"] { Text(f).font(.sized(14, weight: .semibold)).foregroundStyle(.red) }
                        Text(t("Delivery fee %@. Orders of %@ or more.", money(settings?.deliveryFeeCents ?? 0), money(settings?.deliveryMinCents ?? 0))).font(.footnote).foregroundStyle(Theme.grey)
                    }
                    Labeled(title: delivery ? t("Day and time") : t("Pick-up day and time")) {
                        VStack(alignment: .leading, spacing: 8) {
                            ScrollView(.horizontal, showsIndicators: false) { HStack(spacing: 8) { ForEach(store.openDays(), id: \.self) { d in ChipToggle(text: When.dayName(d, today: store.today), on: d == day) { day = d; if !store.slots(d).contains(time) { time = store.slots(d).first ?? "" } } } } }
                            let slots = store.slots(day)
                            if slots.isEmpty { Text(t("No times left that day. Choose another day.")).font(.footnote).foregroundStyle(Theme.goldDeep) }
                            else { Picker(t("Time"), selection: $time) { ForEach(slots, id: \.self) { Text(When.clock($0)).tag($0) } }.pickerStyle(.menu).tint(Theme.black).padding(.horizontal, 10).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(fields["pickup_at"] != nil ? Theme.black : Theme.line, lineWidth: 2)) }
                            if let f = fields["pickup_at"] { Text(f).font(.sized(14, weight: .semibold)).foregroundStyle(.red) }
                        }
                    }
                    Labeled(title: t("Note for the bakery (optional)")) { TextField(t("Allergies, how to reach you…"), text: $notes, axis: .vertical).lineLimit(1...4).field(mic: $notes) }
                    if canUseReward {
                        Toggle(isOn: $useReward) { VStack(alignment: .leading) { Text(t("Use a reward")).font(.sized(17, weight: .semibold)); Text(t("%@ off for %d points", money(rules?.redeemCents ?? 0), rules?.redeemPoints ?? 0)).font(.footnote).foregroundStyle(Theme.grey) } }.tint(Theme.goldDeep)
                    }
                    if let p = settings?.payNow, p != "off" {
                        Picker("", selection: $payNow) { Text(t("Pay at pick up")).tag(false); Text(p == "test" ? t("Pay now (test)") : t("Pay now by card")).tag(true) }.pickerStyle(.segmented)
                    } else { Text(t("You pay when you pick up.")).font(.footnote).foregroundStyle(Theme.grey) }
                    Card {
                        HStack { Text(t("Items")); Spacer(); Text(money(store.cartCents)) }
                        if credit > 0 { HStack { Text(t("Reward")); Spacer(); Text("−" + money(credit)) } }
                        if fee > 0 { HStack { Text(t("Delivery")); Spacer(); Text(money(fee)) } }
                        HStack { Text(t("Total")).font(.sized(18, weight: .semibold)); Spacer(); Text(money(total)).font(Theme.serif(26)) }
                    }
                    ErrorLine(text: error)
                    Button { Task { await place() } } label: { Text(busy ? t("Sending…") : store.signedIn ? t("Place order") : t("Sign in to place order")) }.buttonStyle(GoldButton(big: true)).disabled(busy || (settings?.enabled == false))
                    Text(t("We will start on it as soon as you order. You can see its progress under My orders.")).font(.footnote).foregroundStyle(Theme.grey)
                }
            }.padding(16)
        }
    }

    private func confirmation(_ o: COrder) -> some View {
        VStack(spacing: 14) {
            Image(systemName: "checkmark.seal.fill").font(.sized(56)).foregroundStyle(Theme.goldDeep).padding(.top, 30)
            Text(t("Order #%d is in", o.number)).font(Theme.serif(28))
            Text(When.pickup(o.pickupAt, today: store.today)).font(.sized(20, weight: .bold)).foregroundStyle(Theme.goldDeep)
            Text(o.deliveryAddress.isEmpty ? t("Pick up at %@", Brand.address) : t("Delivery to %@", o.deliveryAddress)).multilineTextAlignment(.center).foregroundStyle(Theme.grey)
            Text(o.balanceCents > 0 ? t("%@ to pay when you pick up", money(o.balanceCents)) : t("Paid")).font(.sized(17, weight: .semibold))
            Spacer()
            Button(t("See my orders")) { goOrders() }.buttonStyle(BlackButton(big: true))
        }.padding(20)
    }

    private func place() async {
        guard store.signedIn else { needSignIn = true; return }
        busy = true; defer { busy = false }
        do {
            let order = try await store.place(pickupAt: "\(day)T\(time)", delivery: delivery, address: address, notes: notes, redeem: useReward ? (rules?.redeemPoints ?? 0) : 0, token: token)
            fields = [:]; error = nil
            if payNow {
                if let r = try? await store.pay(order, cents: nil), r.status == "redirect", let u = r.url, let url = URL(string: u) { openURL(url) }
                if let fresh = store.orders.first(where: { $0.id == order.id }) { placed = fresh } else { placed = order }
            } else { placed = order }
            token = UUID().uuidString
        } catch let e as ApiError {
            fields = e.fields.reduce(into: [String: String]()) { $0[$1.key.hasPrefix("items.") ? "items" : $1.key] = $1.value }
            error = e.fields.isEmpty ? e.message : (e.fields.first { $0.key.hasPrefix("items") }?.value ?? (fields.isEmpty ? e.message : nil))
        } catch { self.error = error.localizedDescription }
    }
}
