import SwiftUI

/// Opening and closing tasks: tick them off, the app remembers who did what each day.
struct ChecklistView: View {
    @EnvironmentObject var session: Session
    @AppStorage("personId") private var personId = 0
    @State private var data: Checklist?
    @State private var newTitle = ""
    @State private var newList = "Opening"
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let d = data {
                    Text(d.left == 0 ? t("Everything is done today.") : (d.left == 1 ? t("1 task left today.") : t("%d tasks left today.", d.left))).font(.sized(16, weight: .semibold)).foregroundStyle(d.left == 0 ? Theme.goldDeep : Theme.black)
                    ForEach(d.lists) { list in
                        Card {
                            Text(t(list.name)).font(Theme.serif(20))
                            ForEach(list.items) { i in
                                Button { Task { await toggle(i) } } label: {
                                    HStack(alignment: .top, spacing: 10) {
                                        Image(systemName: i.done ? "checkmark.circle.fill" : "circle").font(.sized(24)).foregroundStyle(i.done ? Color(red: 0.18, green: 0.62, blue: 0.36) : Theme.goldDeep)
                                        VStack(alignment: .leading, spacing: 2) { Text(i.title).font(.sized(17, weight: .semibold)).strikethrough(i.done, color: Theme.grey).foregroundStyle(i.done ? Theme.grey : Theme.black); if i.done { Text(t("%@ at %@", i.by, When.clock(String(i.at.dropFirst(11).prefix(5))))).font(.footnote).foregroundStyle(Theme.grey) } }
                                        Spacer()
                                    }
                                }.buttonStyle(.plain)
                            }
                        }
                    }
                    Card(accent: Theme.goldDeep) {
                        Text(t("Add a task")).font(Theme.serif(20))
                        TextField(t("Clean the espresso machine"), text: $newTitle).field(mic: $newTitle)
                        HStack(spacing: 8) { ForEach(["Opening", "Closing", "Weekly"], id: \.self) { n in ChipToggle(text: t(n), on: newList == n) { newList = n } } }
                        ErrorLine(text: error)
                        Button(t("Add")) { Task { await add() } }.buttonStyle(GoldButton()).disabled(newTitle.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
            }.padding(14)
        }
        .background(Theme.paper).brandedBar("Checklists", back: true)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async { data = try? await session.api.get("/api/checklist", as: Checklist.self) }
    private func toggle(_ i: CheckItem) async {
        do { data = try await session.api.call("POST", "/api/checklist-items/\(i.id)/done", body: ["done": !i.done, "person_id": personId], as: Checklist.self); UISelectionFeedbackGenerator().selectionChanged() } catch { session.show(error.localizedDescription, urgent: true) }
    }
    private func add() async {
        do { data = try await session.api.call("POST", "/api/checklist-items", body: ["title": newTitle, "list": newList], as: Checklist.self); newTitle = ""; error = nil } catch { self.error = error.localizedDescription }
    }
}

/// Who works when. Anyone can look; the manager (or whoever the owner allows) can add shifts.
struct ShiftsView: View {
    @EnvironmentObject var session: Session
    @State private var data: ShiftsResponse?
    @State private var adding = false
    @State private var error: String?
    private var days: [String] { (0..<7).map { When.addDays(session.today, $0) } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Button { adding = true } label: { Label(t("Add a shift"), systemImage: "plus").frame(maxWidth: .infinity) }.buttonStyle(GoldButton())
                ErrorLine(text: error)
                ForEach(days, id: \.self) { d in
                    let rows = (data?.shifts ?? []).filter { $0.day == d }
                    VStack(alignment: .leading, spacing: 6) {
                        Text(When.dayName(d, today: session.today)).font(Theme.serif(18))
                        if rows.isEmpty { Text(t("No one scheduled.")).font(.footnote).foregroundStyle(Theme.grey) }
                        ForEach(rows) { r in
                            HStack {
                                VStack(alignment: .leading, spacing: 1) { Text(r.employee).font(.sized(16, weight: .semibold)); if !r.note.isEmpty { Text(r.note).font(.footnote).foregroundStyle(Theme.grey) } }
                                Spacer()
                                Text("\(When.clock(r.startTime)) – \(When.clock(r.endTime))").font(.sized(15, weight: .semibold).monospacedDigit()).foregroundStyle(Theme.goldDeep)
                                Button { Task { await remove(r) } } label: { Image(systemName: "xmark.circle").accessibilityLabel(t("Remove")).foregroundStyle(Theme.grey) }.buttonStyle(.plain)
                            }
                        }
                    }.padding(14).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 1.5))
                }
            }.padding(14)
        }
        .background(Theme.paper).brandedBar("Shifts", back: true)
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $adding) { ShiftEditor(people: data?.people ?? []) { adding = false; Task { await load() } } }
    }

    private func load() async { do { data = try await session.api.get("/api/shifts?from=\(session.today)&days=7", as: ShiftsResponse.self); error = nil } catch { self.error = error.localizedDescription } }
    private func remove(_ r: Shift) async {
        guard let who = needBoss(session) else { return }
        do { try await session.api.send("DELETE", "/api/shifts/\(r.id)?person_id=\(who)"); await load() } catch { session.show(error.localizedDescription, urgent: true) }
    }
}

struct ShiftEditor: View {
    @EnvironmentObject var session: Session
    let people: [Driver]
    let done: () -> Void
    @State private var who = 0
    @State private var day = Date()
    @State private var start = Calendar.current.date(from: DateComponents(hour: 6, minute: 0)) ?? Date()
    @State private var end = Calendar.current.date(from: DateComponents(hour: 14, minute: 0)) ?? Date()
    @State private var note = ""
    @State private var error: String?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(t("New shift")).font(Theme.serif(24))
                Labeled(title: t("Who")) { Picker(t("Who"), selection: $who) { Text("—").tag(0); ForEach(people) { Text($0.name).tag($0.id) } }.pickerStyle(.menu).tint(Theme.black) }
                Labeled(title: t("Day")) { DatePicker("", selection: $day, in: Date()..., displayedComponents: .date).labelsHidden() }
                HStack { Labeled(title: t("From")) { DatePicker("", selection: $start, displayedComponents: .hourAndMinute).labelsHidden() }; Labeled(title: t("To")) { DatePicker("", selection: $end, displayedComponents: .hourAndMinute).labelsHidden() } }
                Labeled(title: t("Note")) { TextField(t("Cakes, cover the counter…"), text: $note).field() }
                ErrorLine(text: error)
                HStack(spacing: 12) { Button(t("Cancel")) { done() }.buttonStyle(OutlineButton()); Button(t("Save")) { Task { await save() } }.buttonStyle(GoldButton()).disabled(who == 0) }
            }.padding(18)
        }.background(Theme.paper.ignoresSafeArea()).presentationDetents([.large])
    }
    private func hm(_ d: Date) -> String { let c = Calendar.current.dateComponents([.hour, .minute], from: d); return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0) }
    private func save() async {
        guard let boss = needBoss(session) else { return }
        do { try await session.api.send("POST", "/api/shifts", body: ["employee_id": who, "day": Standing.format(day), "start_time": hm(start), "end_time": hm(end), "note": note, "person_id": boss]); done() }
        catch let e as ApiError { error = e.fields.values.first ?? e.message } catch { }
    }
}

/// What to buy: everything low, by supplier, ready to send or read out.
struct ReorderSheet: View {
    @EnvironmentObject var session: Session
    let done: () -> Void
    @State private var data: ReorderResponse?
    @State private var failed: String?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(t("What to order")).font(Theme.serif(24))
                if let d = data {
                    if d.suppliers.isEmpty { Text(t("Nothing is running low.")).foregroundStyle(Theme.grey) }
                    ForEach(d.suppliers) { s in
                        Card {
                            HStack { Text(s.supplier == "No supplier" ? t("No supplier set") : s.supplier).font(Theme.serif(20)); Spacer(); if s.estimateCents > 0 { Text(t("about %@", money(s.estimateCents))).font(.footnote).foregroundStyle(Theme.grey) } }
                            ForEach(s.items) { i in HStack { Text(i.name).font(.sized(16, weight: .semibold)); Spacer(); Text("\(i.suggest) \(i.unit)").font(.sized(16, weight: .bold)); Text(t("have %@", qtyText(i.onHand))).font(.footnote).foregroundStyle(Theme.grey) } }
                        }
                    }
                    if !d.suppliers.isEmpty { ShareLink(item: text(d)) { Label(t("Share the order list"), systemImage: "square.and.arrow.up").frame(maxWidth: .infinity, minHeight: 48) }.buttonStyle(.plain).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.black, lineWidth: 2)).font(.sized(17, weight: .semibold)).foregroundStyle(Theme.black) }
                } else if let failed { ErrorLine(text: failed) } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 30) }
                Button(t("Close")) { done() }.buttonStyle(OutlineButton())
            }.padding(18)
        }.background(Theme.paper.ignoresSafeArea()).presentationDetents([.large])
        .task { do { data = try await session.api.get("/api/reorder", as: ReorderResponse.self) } catch { failed = error.localizedDescription } }
    }
    private func text(_ d: ReorderResponse) -> String {
        d.suppliers.map { s in "\(s.supplier):\n" + s.items.map { "• \($0.name): \($0.suggest) \($0.unit)" }.joined(separator: "\n") }.joined(separator: "\n\n")
    }
}

/// Money back to the customer. Needs a reason; the manager (or someone the owner allowed) approves.
struct RefundSheet: View {
    @EnvironmentObject var session: Session
    let orderId: Int
    let paidCents: Int
    let done: () -> Void
    @State private var amount = ""
    @State private var reason = ""
    @State private var method = "Card"
    @State private var error: String?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(t("Refund")).font(Theme.serif(24))
                Text(t("Paid so far: %@", money(paidCents))).foregroundStyle(Theme.grey)
                Labeled(title: t("Give back $")) { TextField(dollarsText(paidCents), text: $amount).keyboardType(.decimalPad).field() }
                Labeled(title: t("How")) { FlowChips { ForEach(paymentMethods, id: \.self) { m in ChipToggle(text: t(m), on: method == m) { method = m } } } }
                Labeled(title: t("Why (needed)")) { TextField(t("The cake was damaged"), text: $reason).field(mic: $reason) }
                ErrorLine(text: error)
                HStack(spacing: 12) { Button(t("Cancel")) { done() }.buttonStyle(OutlineButton()); Button(t("Give the money back")) { Task { await send() } }.buttonStyle(BlackButton()).disabled(reason.trimmingCharacters(in: .whitespaces).count < 3) }
            }.padding(18)
        }.background(Theme.paper.ignoresSafeArea()).presentationDetents([.medium, .large])
        .onAppear { if amount.isEmpty { amount = dollarsText(paidCents) } }
    }
    private func send() async {
        guard let who = needBoss(session) else { return }
        do { try await session.api.send("POST", "/api/orders/\(orderId)/refund", body: ["amount_cents": centsFrom(amount) ?? 0, "method": method, "reason": reason, "person_id": who]); session.show(t("Refund recorded."), quick: true); done() }
        catch let e as ApiError { error = e.fields.values.first ?? e.message } catch { }
    }
}


struct TimeClockView: View {
    @EnvironmentObject var session: Session
    @State private var status: ClockStatus?
    @State private var hours: HoursReport?
    @State private var error: String?
    @State private var busy = false
    @AppStorage("personId") private var personId = 0
    private var personName: String { session.boot?.people?.first { $0.id == personId }?.name ?? "" }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if personId == 0 {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(t("Who are you?")).font(Theme.serif(24))
                        ForEach(session.boot?.people ?? []) { p in
                            Button { personId = p.id } label: { HStack { Image(systemName: "person.crop.circle"); Text(p.name); Spacer(); Image(systemName: "chevron.right").font(.sized(13, weight: .bold)) }.frame(minHeight: 44) }.buttonStyle(.plain).font(.sized(17, weight: .semibold))
                        }
                    }.padding(16).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 14))
                } else {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(personName).font(Theme.serif(24))
                        if let o = status?.open { Text(t("In since %@", When.clock(String(o.clockIn.dropFirst(11).prefix(5))))).font(.sized(17, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                        else { Text(t("Not clocked in")).font(.sized(17)).foregroundStyle(Theme.grey) }
                        Text(t("Today: %@ hours", hoursText(status?.todayMinutes ?? 0))).font(.footnote).foregroundStyle(Theme.grey)
                        if status?.open == nil { Button { Task { await tap("in") } } label: { Label(t("Clock in"), systemImage: "play.fill").frame(maxWidth: .infinity) }.buttonStyle(GoldButton()).disabled(busy) }
                        else { Button { Task { await tap("out") } } label: { Label(t("Clock out"), systemImage: "stop.fill").frame(maxWidth: .infinity) }.buttonStyle(BlackButton()).disabled(busy) }
                        ErrorLine(text: error)
                    }.padding(16).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1.5))
                }
                if let h = hours {
                    SectionTitle(text: t("Hours, last 7 days"))
                    ForEach(h.people) { p in
                        HStack { VStack(alignment: .leading, spacing: 1) { Text(p.name).font(.sized(16, weight: .semibold)); Text(t("Days: %d", p.days)).font(.footnote).foregroundStyle(Theme.grey) }
                            Spacer()
                            if p.stillIn { Text(t("In now")).font(.sized(13, weight: .bold)).foregroundStyle(Theme.goldDeep) }
                            Text(hoursText(p.minutes)).font(.sized(18, weight: .bold).monospacedDigit()) }
                            .padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 1.5))
                    }
                    if h.people.isEmpty { Text(t("No one has clocked in yet.")).font(.footnote).foregroundStyle(Theme.grey) }
                    else { HStack { Text(t("Total")).font(.sized(16, weight: .semibold)); Spacer(); Text(hoursText(h.totalMinutes)).font(.sized(18, weight: .bold).monospacedDigit()) }.padding(.horizontal, 14) }
                }
            }.padding(14)
        }
        .background(Theme.paper).brandedBar("Time clock", back: true)
        .task(id: personId) { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        if personId != 0 { status = try? await session.api.get("/api/timeclock?person_id=\(personId)", as: ClockStatus.self) }
        if let who = session.approverId { hours = try? await session.api.get("/api/timeclock/hours?person_id=\(who)", as: HoursReport.self) } else { hours = nil }
    }
    private func tap(_ way: String) async {
        busy = true; defer { busy = false }
        do { status = try await session.api.call("POST", "/api/timeclock/\(way)", body: ["person_id": personId], as: ClockStatus.self); error = nil; await load() } catch { self.error = error.localizedDescription }
    }
}


/// A receipt as a plain text file the person can save or share themselves. The app never sends it anywhere.
struct ReceiptLink: View {
    @EnvironmentObject var session: Session
    let path: String
    let orderId: Int
    @State private var url: URL?
    @State private var failed = false
    var body: some View {
        Group {
            if let url {
                ShareLink(item: url) { Label(t("Share receipt"), systemImage: "doc.text").frame(maxWidth: .infinity, minHeight: 48) }
                    .buttonStyle(.plain).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.black, lineWidth: 2)).font(.sized(17, weight: .semibold)).foregroundStyle(Theme.black)
            } else if failed {
                EmptyView()
            } else { Color.clear.frame(height: 1) }
        }
        .task(id: orderId) {
            do {
                let data = try await session.api.raw("GET", path)
                let file = FileManager.default.temporaryDirectory.appendingPathComponent("receipt-\(orderId).txt")
                try data.write(to: file)
                url = file
            } catch { failed = true }
        }
    }
}

struct BusinessView: View {
    @EnvironmentObject var session: Session
    @State private var name = ""
    @State private var tagline = ""
    @State private var address = ""
    @State private var phone = ""
    @State private var email = ""
    @State private var website = ""
    @State private var loaded = false
    @State private var saved = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(t("This is what customers see on the menu, on receipts and in messages.")).font(.footnote).foregroundStyle(Theme.grey)
                row(t("Bakery name"), $name)
                row(t("One line about the bakery"), $tagline)
                row(t("Address"), $address)
                row(t("Phone"), $phone, keyboard: .phonePad)
                row(t("Email"), $email, keyboard: .emailAddress)
                row(t("Website"), $website, keyboard: .URL)
                ErrorLine(text: error)
                if saved { Text(t("Saved.")).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                Button { Task { await save() } } label: { Text(t("Save")).frame(maxWidth: .infinity) }.buttonStyle(GoldButton(big: true)).disabled(!loaded)
            }.padding(14)
        }
        .background(Theme.paper).brandedBar("Business details", back: true)
        .task { await load() }
    }

    private func row(_ title: String, _ value: Binding<String>, keyboard: UIKeyboardType = .default) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title.uppercased()).font(.sized(12, weight: .semibold)).tracking(0.6).foregroundStyle(Theme.grey)
            TextField(title, text: value).textInputAutocapitalization(keyboard == .default ? .sentences : .never).autocorrectionDisabled(keyboard != .default).keyboardType(keyboard).field()
        }
    }

    private func load() async {
        struct R: Codable { let business: Bakery }
        do {
            let b = try await session.api.get("/api/business", as: R.self).business
            name = b.name; tagline = b.tagline; address = b.address; phone = b.phone; email = b.email; website = b.website; loaded = true
        } catch { self.error = error.localizedDescription }
    }

    private func save() async {
        guard let who = needBoss(session) else { return }
        do {
            try await session.api.send("PUT", "/api/business", body: ["name": name, "tagline": tagline, "address": address, "phone": phone, "email": email, "website": website, "person_id": who])
            error = nil; saved = true
            await session.loadBoot()
        } catch { self.error = error.localizedDescription; saved = false }
    }
}
