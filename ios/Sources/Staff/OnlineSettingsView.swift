import SwiftUI

struct OnlineSettingsView: View {
    @EnvironmentObject var session: Session
    @State private var s: OnlineSettingsResponse?
    @State private var fee = ""
    @State private var minimum = ""
    @State private var reward = ""
    @State private var closedDate = Date()
    @State private var slotCap = ""
    @State private var pickupNote = ""
    @State private var catMin = ""
    @State private var catLead = ""
    @State private var deposit = ""
    @State private var notice = ""
    @State private var cancelHours = ""
    @State private var perDollar = ""
    @State private var redeemPoints = ""
    @State private var error: String?
    @State private var saved = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if var s {
                    Card {
                        Text(t("Online ordering")).font(Theme.serif(20))
                        Toggle(t("Customers can order in the app"), isOn: Binding(get: { s.online.enabled }, set: { s.online.enabled = $0; self.s = s })).tint(Theme.goldDeep)
                        Toggle(t("Deliveries"), isOn: Binding(get: { s.online.deliveryEnabled }, set: { s.online.deliveryEnabled = $0; self.s = s })).tint(Theme.goldDeep)
                        HStack { Labeled(title: t("Delivery fee $")) { TextField("12.00", text: $fee).keyboardType(.decimalPad).field() }; Labeled(title: t("Delivery minimum $")) { TextField("60.00", text: $minimum).keyboardType(.decimalPad).field() } }
                        HStack { Labeled(title: t("Notice (hours)")) { TextField("3", text: $notice).keyboardType(.numberPad).field() }; Labeled(title: t("Can cancel until (hours before)")) { TextField("24", text: $cancelHours).keyboardType(.numberPad).field() } }
                        Labeled(title: t("Most online orders in one half hour (0 = no limit)")) { TextField("0", text: $slotCap).keyboardType(.numberPad).field() }
                        HStack { Labeled(title: t("Catering minimum $")) { TextField("150.00", text: $catMin).keyboardType(.decimalPad).field() }; Labeled(title: t("Catering notice (days)")) { TextField("2", text: $catLead).keyboardType(.numberPad).field() } }
                        Labeled(title: t("What customers read about pick up")) { TextField(t("Pick up at the front counter…"), text: $pickupNote, axis: .vertical).lineLimit(1...3).field() }
                        Labeled(title: t("Paying in the app")) {
                            Picker("", selection: Binding(get: { s.online.payNow }, set: { s.online.payNow = $0; self.s = s })) { Text(t("Off")).tag("off"); Text(t("Test (no money)")).tag("test"); Text("Stripe").tag("stripe") }.pickerStyle(.segmented)
                        }
                        Text(t("Off means customers pay when they pick up. Test only pretends. Stripe needs an account and a key on the server.")).font(.footnote).foregroundStyle(Theme.grey)
                    }
                    Card {
                        Text(t("Days we do not take online orders")).font(Theme.serif(20))
                        ForEach(s.online.blackoutDates, id: \.self) { d in HStack { Text(When.dayName(d, today: session.today)); Spacer(); Button { s.online.blackoutDates.removeAll { $0 == d }; self.s = s } label: { Image(systemName: "xmark.circle.fill") }.buttonStyle(.plain).foregroundStyle(Theme.grey) } }
                        HStack { DatePicker("", selection: $closedDate, in: Date()..., displayedComponents: .date).labelsHidden(); Spacer(); Button(t("Add")) { let d = Standing.format(closedDate); if !s.online.blackoutDates.contains(d) { s.online.blackoutDates.append(d); s.online.blackoutDates.sort(); self.s = s } }.buttonStyle(OutlineButton()).frame(maxWidth: 110) }
                    }
                    Card {
                        Text(t("Rewards")).font(Theme.serif(20))
                        Toggle(t("Customers earn points"), isOn: Binding(get: { s.loyalty.enabled }, set: { s.loyalty.enabled = $0; self.s = s })).tint(Theme.goldDeep)
                        HStack { Labeled(title: t("Points per $1")) { TextField("1", text: $perDollar).keyboardType(.numberPad).field() }; Labeled(title: t("Points for a reward")) { TextField("100", text: $redeemPoints).keyboardType(.numberPad).field() }; Labeled(title: t("Reward is worth $")) { TextField("5.00", text: $reward).keyboardType(.decimalPad).field() } }
                    }
                    Card {
                        Text(t("Deposit on custom cakes")).font(Theme.serif(20))
                        Labeled(title: t("Percent asked up front")) { TextField("50", text: $deposit).keyboardType(.numberPad).field() }
                    }
                    ErrorLine(text: error)
                    Button { Task { await save() } } label: { Text(saved ? t("Saved") : t("Save")) }.buttonStyle(GoldButton(big: true))
                } else if error == nil { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) } else { ErrorLine(text: error) }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Online ordering", back: true)
        .task { await load() }
    }

    private func load() async {
        do {
            let r = try await session.api.get("/api/online-settings", as: OnlineSettingsResponse.self)
            s = r; fee = dollarsText(r.online.deliveryFeeCents); minimum = dollarsText(r.online.deliveryMinCents); notice = String(r.online.minHoursAhead); slotCap = String(r.online.slotCapacity ?? 0); pickupNote = r.online.pickupNote ?? ""; catMin = dollarsText(r.online.cateringMinCents ?? 15000); catLead = String(r.online.cateringLeadDays ?? 2); cancelHours = String(r.online.cancelHours)
            perDollar = String(r.loyalty.pointsPerDollar); redeemPoints = String(r.loyalty.redeemPoints); reward = dollarsText(r.loyalty.redeemCents); deposit = String(r.cakeDepositPercent)
        } catch { self.error = error.localizedDescription }
    }
    private func save() async {
        guard let s, let who = needBoss(session) else { return }
        let body: [String: Any] = [
            "person_id": who, "cake_deposit_percent": Int(deposit) ?? 50,
            "online": ["enabled": s.online.enabled, "delivery_enabled": s.online.deliveryEnabled, "delivery_fee_cents": centsFrom(fee) ?? 0, "delivery_min_cents": centsFrom(minimum) ?? 0, "min_hours_ahead": Int(notice) ?? 0, "slot_capacity": Int(slotCap) ?? 0, "pickup_note": pickupNote, "catering_min_cents": centsFrom(catMin) ?? 0, "catering_lead_days": Int(catLead) ?? 0, "cancel_hours": Int(cancelHours) ?? 24, "blackout_dates": s.online.blackoutDates, "pay_now": s.online.payNow],
            "loyalty": ["enabled": s.loyalty.enabled, "points_per_dollar": Int(perDollar) ?? 1, "redeem_points": Int(redeemPoints) ?? 100, "redeem_cents": centsFrom(reward) ?? 500],
        ]
        do { try await session.api.send("POST", "/api/online-settings", body: body); error = nil; saved = true; try? await Task.sleep(nanoseconds: 1_500_000_000); saved = false } catch { self.error = error.localizedDescription }
    }
}
