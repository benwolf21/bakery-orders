import SwiftUI

struct StandingView: View {
    @EnvironmentObject var session: Session
    @State private var rows: [Standing] = []
    @State private var editing: Standing?
    @State private var adding = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text(t("Orders that repeat by themselves, like a café that wants 20 baguettes every morning. The app makes a real order for each day, two weeks ahead.")).font(.sized(15)).foregroundStyle(Theme.grey)
                Button { adding = true } label: { Label(t("New standing order"), systemImage: "plus").frame(maxWidth: .infinity) }.buttonStyle(GoldButton())
                ErrorLine(text: error)
                ForEach(rows) { s in
                    Button { editing = s } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack { Text(s.customerName).font(.sized(18, weight: .bold)); Spacer(); if !s.active { Chip(text: t("Stopped"), look: .grey) } else if !s.pausedUntil.isEmpty { Chip(text: t("Paused"), look: .goldSoft) } }
                            Text(s.weekdays.map { Names.days[currentLang]![$0] }.joined(separator: " · ") + " · " + When.clock(s.pickupTime)).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.goldDeep)
                            ForEach(s.items) { i in Text(verbatim: "\(i.qty) × \(i.name)").font(.sized(15)) }
                            if let next = s.nextRuns.first { Text(t("Next: %@", When.dayShort(next))).font(.footnote).foregroundStyle(Theme.grey) }
                        }.frame(maxWidth: .infinity, alignment: .leading).padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 1.5)).foregroundStyle(Theme.black)
                    }.buttonStyle(.plain)
                }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Standing orders", back: true)
        .task { await load() }
        .refreshable { await load() }
        .sheet(item: $editing) { s in StandingEditor(existing: s) { editing = nil; Task { await load() } } }
        .sheet(isPresented: $adding) { StandingEditor(existing: nil) { adding = false; Task { await load() } } }
    }

    private func load() async {
        do { rows = try await session.api.get("/api/standing", as: StandingList.self).standing; error = nil } catch { self.error = error.localizedDescription }
    }
}

struct StandingEditor: View {
    @EnvironmentObject var session: Session
    let existing: Standing?
    let done: () -> Void
    @State private var name = ""
    @State private var phone = ""
    @State private var notes = ""
    @State private var address = ""
    @State private var days = Set<Int>()
    @State private var time = Calendar.current.date(from: DateComponents(hour: 7, minute: 30)) ?? Date()
    @State private var items: [(id: Int, name: String, qty: Int, note: String)] = []
    @State private var active = true
    @State private var pause = false
    @State private var pauseUntil = Date().addingTimeInterval(7 * 86400)
    @State private var picking = false
    @State private var error: String?
    @State private var fields: [String: String] = [:]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Labeled(title: t("Customer")) { TextField(t("Name"), text: $name).field(error: fields["customer_name"] != nil, mic: $name) }
                    Labeled(title: t("Phone")) { TextField(t("Phone"), text: $phone).keyboardType(.phonePad).field(error: fields["customer_phone"] != nil) }
                    Labeled(title: t("Days")) { WeekdayRow(days: $days) }
                    if let f = fields["weekdays"] { Text(f).font(.sized(14, weight: .semibold)).foregroundStyle(.red) }
                    Labeled(title: t("Pickup time")) { DatePicker("", selection: $time, displayedComponents: .hourAndMinute).labelsHidden().frame(maxWidth: .infinity, alignment: .leading) }
                    Labeled(title: t("Items")) {
                        VStack(spacing: 8) {
                            ForEach(items.indices, id: \.self) { i in QtyRow(name: items[i].name, qty: Binding(get: { items[i].qty }, set: { items[i].qty = $0 }), remove: { items.remove(at: i) }) }
                            Button { picking = true } label: { Label(t("Add a product"), systemImage: "plus") }.buttonStyle(OutlineButton())
                            if let f = fields["items"] { Text(f).font(.sized(14, weight: .semibold)).foregroundStyle(.red) }
                        }
                    }
                    Labeled(title: t("Delivery address (leave empty for pick up)")) { TextField(t("Address"), text: $address).field() }
                    Labeled(title: t("Note")) { TextField(t("Back door, ring twice…"), text: $notes).field() }
                    if existing != nil {
                        Toggle(t("Active"), isOn: $active).tint(Theme.goldDeep)
                        Toggle(t("Pause for a while"), isOn: $pause).tint(Theme.goldDeep)
                        if pause { DatePicker(t("Back on"), selection: $pauseUntil, in: Date()..., displayedComponents: .date) }
                    }
                    ErrorLine(text: error)
                    Button { Task { await save() } } label: { Text(t("Save")) }.buttonStyle(GoldButton(big: true))
                }.padding(16)
            }
            .background(Theme.paper)
            .navigationTitle(existing == nil ? t("New standing order") : t("Standing order")).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button(t("Cancel")) { done() } } }
        }
        .sheet(isPresented: $picking) { ProductPicker { p in items.append((p.id, p.name, 1, "")) } }
        .onAppear(perform: fill)
    }

    private func fill() {
        guard let s = existing, name.isEmpty else { return }
        name = s.customerName; phone = s.customerPhone; notes = s.notes; address = s.deliveryAddress; days = Set(s.weekdays); active = s.active
        let p = s.pickupTime.split(separator: ":").compactMap { Int($0) }
        if p.count == 2, let d = Calendar.current.date(from: DateComponents(hour: p[0], minute: p[1])) { time = d }
        items = s.items.map { ($0.productId, $0.name, $0.qty, $0.instructions) }
        if !s.pausedUntil.isEmpty { pause = true; pauseUntil = Standing.parse(s.pausedUntil) ?? pauseUntil }
    }

    private func save() async {
        let c = Calendar.current.dateComponents([.hour, .minute], from: time)
        var body: [String: Any] = ["customer_name": name, "customer_phone": phone, "weekdays": Array(days).sorted(), "pickup_time": String(format: "%02d:%02d", c.hour ?? 7, c.minute ?? 0),
                                   "items": items.map { ["product_id": $0.id, "qty": $0.qty, "instructions": $0.note] }, "delivery_address": address, "notes": notes]
        if existing != nil { body["active"] = active; body["paused_until"] = pause ? Standing.format(pauseUntil) : "" }
        do {
            try await session.api.send(existing == nil ? "POST" : "PUT", existing == nil ? "/api/standing" : "/api/standing/\(existing!.id)", body: body)
            done()
        } catch let e as ApiError { fields = e.fields; error = e.fields.isEmpty ? e.message : nil } catch { }
    }
}

extension Standing {
    static func parse(_ s: String) -> Date? { let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.locale = Locale(identifier: "en_US_POSIX"); return f.date(from: s) }
    static func format(_ d: Date) -> String { let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.locale = Locale(identifier: "en_US_POSIX"); return f.string(from: d) }
}
