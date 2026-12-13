import SwiftUI

struct CustomersView: View {
    @EnvironmentObject var session: Session
    @State private var search = ""
    @State private var rows: [CRMCustomer] = []
    @State private var adding = false
    @State private var error: String?
    @State private var csv: URL?

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 10) {
                TextField(t("Search customers…"), text: $search).textInputAutocapitalization(.never).autocorrectionDisabled().field()
                Button { adding = true } label: { Label(t("Add"), systemImage: "plus").font(.sized(16, weight: .bold)).padding(.horizontal, 14).frame(minHeight: 44) }.buttonStyle(GoldButton())
            }.padding(.horizontal, 14).padding(.top, 8)
            if let error { Text(error).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
            if let csv { ShareLink(item: csv) { Label(t("Share the customer list (CSV)"), systemImage: "square.and.arrow.up").font(.sized(14, weight: .semibold)) }.padding(.horizontal, 14) }
            List(rows) { c in
                NavigationLink { CustomerDetailView(customerId: c.id) } label: {
                    HStack(alignment: .center, spacing: 12) {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 6) {
                                Text(c.name.isEmpty ? t("No name") : c.name).font(.sized(17, weight: .semibold))
                                if c.hasAccount { Image(systemName: "iphone").font(.sized(12)).foregroundStyle(Theme.goldDeep) }
                            }
                            Text(verbatim: prettyPhone(c.phone) + ((c.spentCents ?? 0) > 0 ? "  ·  " + money(c.spentCents ?? 0) : "")).font(.footnote).foregroundStyle(Theme.grey)
                            if c.points > 0 { Chip(text: t("%d points", c.points), look: .goldSoft) }
                            if !c.allergens.isEmpty { Text("⚠ " + c.allergens.map { t($0) }.joined(separator: ", ")).font(.sized(13, weight: .bold)).foregroundStyle(Theme.black) }
                        }
                        Spacer(minLength: 8)
                        if let n = c.orders, n > 0 {
                            VStack(spacing: 0) {
                                Text(verbatim: "\(n)").font(Theme.serif(28)).foregroundStyle(Theme.goldDeep)
                                Text(n == 1 ? t("order") : t("orders")).font(.sized(12, weight: .semibold)).foregroundStyle(Theme.grey)
                            }.frame(minWidth: 60).padding(.vertical, 6).background(Theme.goldSoft.opacity(0.6), in: RoundedRectangle(cornerRadius: 12))
                        }
                    }
                }.listRowBackground(Color.white)
            }.listStyle(.plain)
        }
        .background(Theme.paper)
        .brandedBar("Customers", back: true)
        .task(id: search) {
            if !search.isEmpty { try? await Task.sleep(nanoseconds: 250_000_000) }
            if Task.isCancelled { return }
            await load()
        }
        .sheet(isPresented: $adding) { NavigationStack { CustomerDetailView(customerId: nil, onSaved: { adding = false; Task { await load() } }) } }
    }

    private func load() async {
        let q = search.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
        do { rows = try await session.api.get("/api/crm/customers?q=\(q)", as: CRMList.self).customers; error = nil } catch { self.error = error.localizedDescription }
        if csv == nil, let who = session.approverId, let data = try? await session.api.raw("GET", "/api/crm/export.csv?person_id=\(who)") {
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("bakery-customers.csv"); try? data.write(to: file); csv = file
        }
    }
}

struct CustomerDetailView: View {
    @EnvironmentObject var session: Session
    let customerId: Int?
    var onSaved: (() -> Void)? = nil
    @State private var c: CRMCustomer?
    @State private var name = ""
    @State private var phone = ""
    @State private var email = ""
    @State private var notes = ""
    @State private var tags = ""
    @State private var address = ""
    @State private var allergens = Set<String>()
    @State private var diet = Set<String>()
    @State private var error: String?
    @State private var fields: [String: String] = [:]
    @State private var pointsText = ""
    @State private var pointsNote = ""
    @State private var saved = false
    @State private var newPassword = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Card {
                    Labeled(title: t("Name")) { TextField(t("Name"), text: $name).field(error: fields["name"] != nil, mic: $name) }
                    Labeled(title: t("Phone")) { TextField(t("Phone"), text: $phone).keyboardType(.phonePad).field(error: fields["phone"] != nil, mic: $phone, digits: true) }
                    if let f = fields["phone"] ?? fields["name"] { Text(f).font(.sized(14, weight: .semibold)).foregroundStyle(.red) }
                    Labeled(title: t("Email")) { TextField(t("Email"), text: $email).textInputAutocapitalization(.never).keyboardType(.emailAddress).field() }
                    Labeled(title: t("Address for deliveries")) { TextField(t("Address"), text: $address).field() }
                }
                Card(accent: Theme.goldDeep) {
                    Labeled(title: t("Allergies (shown on every order)")) { FlowChips { ForEach(allergenList, id: \.self) { a in ChipToggle(text: t(a), on: allergens.contains(a)) { toggle(&allergens, a) } } } }
                    Labeled(title: t("Diet")) { FlowChips { ForEach(dietList, id: \.self) { a in ChipToggle(text: t(a), on: diet.contains(a)) { toggle(&diet, a) } } } }
                    Labeled(title: t("Notes for the team")) { TextField(t("Always wants the card signed…"), text: $notes, axis: .vertical).lineLimit(2...5).field() }
                    Labeled(title: t("Tags")) { TextField("vip, synagogue, school", text: $tags).textInputAutocapitalization(.never).field() }
                }
                ErrorLine(text: error)
                Button { Task { await save() } } label: { Text(saved ? t("Saved") : t("Save")) }.buttonStyle(GoldButton(big: true)).disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                if let c {
                    Card {
                        HStack { Text(t("Points")).font(Theme.serif(20)); Spacer(); Text("\(c.points)").font(Theme.serif(28)) }
                        if c.hasAccount && !c.verified {
                            Text(t("They made an account in the app and have older orders here. Confirm it is the same person (ask for their name or pickup number), then confirm.")).font(.footnote.weight(.semibold)).foregroundStyle(Theme.goldDeep)
                            Button(t("Yes, same person")) { Task { await verify() } }.buttonStyle(BlackButton())
                        }
                        HStack { TextField(t("+ or − points"), text: $pointsText).keyboardType(.numbersAndPunctuation).field(); TextField(t("Why"), text: $pointsNote).field() }
                        Button(t("Change points")) { Task { await adjust() } }.buttonStyle(OutlineButton()).disabled(Int(pointsText) == nil)
                        ForEach((c.ledger ?? []).prefix(6)) { l in HStack { Text(l.note.isEmpty ? l.kind : l.note).font(.footnote); Spacer(); Text(l.points > 0 ? "+\(l.points)" : "\(l.points)").font(.footnote.weight(.bold)) }.foregroundStyle(Theme.grey) }
                    }
                    if c.hasAccount {
                        Card {
                            Text(t("App account")).font(Theme.serif(20))
                            SecureField(t("New password (6 or more)"), text: $newPassword).field()
                            Button(t("Set a new password")) { Task { await resetPassword() } }.buttonStyle(OutlineButton()).disabled(newPassword.count < 6)
                        }
                    }
                    if let favorites = c.favorites, !favorites.isEmpty {
                        Card { Text(t("Usually orders")).font(Theme.serif(20)); ForEach(favorites) { f in HStack { Text(f.name); Spacer(); Text("×\(f.qty)").foregroundStyle(Theme.grey) } } }
                    }
                    if let history = c.history, !history.isEmpty {
                        Card {
                            Text(t("Orders")).font(Theme.serif(20))
                            ForEach(history) { h in
                                NavigationLink { OrderDetailView(orderId: h.id) } label: {
                                    HStack { Text(verbatim: "#\(h.dailyNumber)").fontWeight(.bold); Text(When.stamp(h.pickupAt)).font(.footnote); Spacer(); Text(money(h.totalCents)); Text(h.status == "canceled" ? t("Canceled") : h.status == "collected" ? t("Picked up") : t("Open")).font(.footnote).foregroundStyle(Theme.grey) }.foregroundStyle(Theme.black)
                                }
                            }
                        }
                    }
                }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar(customerId == nil ? "New customer" : "Customer", back: onSaved == nil, leading: onSaved == nil ? nil : AnyView(Button { onSaved?() } label: { HeaderText(text: t("Close")) }.buttonStyle(.plain)))
        .task { await load() }
    }

    private func toggle(_ set: inout Set<String>, _ v: String) { if set.contains(v) { set.remove(v) } else { set.insert(v) } }

    private func fill(_ x: CRMCustomer) {
        c = x; name = x.name; phone = x.phone; email = x.email; notes = x.notes; address = x.address; tags = x.tags.joined(separator: ", ")
        allergens = Set(x.allergens); diet = Set(x.diet)
    }

    private func load() async {
        guard let customerId else { return }
        do { fill(try await session.api.get("/api/crm/customers/\(customerId)", as: CRMOne.self).customer) } catch { self.error = error.localizedDescription }
    }

    private func save() async {
        let body: [String: Any] = ["name": name, "phone": phone, "email": email, "notes": notes, "address": address, "tags": tags, "allergens": Array(allergens), "diet": Array(diet)]
        do {
            let result = try await session.api.call(customerId == nil ? "POST" : "PUT", customerId == nil ? "/api/crm/customers" : "/api/crm/customers/\(customerId!)", body: body, as: CRMOne.self)
            fields = [:]; error = nil; fill(result.customer); saved = true
            if let onSaved { onSaved() }
            try? await Task.sleep(nanoseconds: 1_500_000_000); saved = false
        } catch let e as ApiError { fields = e.fields; error = e.fields.isEmpty ? e.message : nil } catch { }
    }

    private func verify() async {
        guard let customerId else { return }
        if let r = try? await session.api.call("POST", "/api/crm/customers/\(customerId)/verify", as: CRMOne.self) { fill(r.customer) }
    }
    private func adjust() async {
        guard let customerId, let who = needBoss(session), let n = Int(pointsText) else { return }
        do { fill(try await session.api.call("POST", "/api/crm/customers/\(customerId)/points", body: ["points": n, "note": pointsNote, "person_id": who], as: CRMOne.self).customer); pointsText = ""; pointsNote = "" }
        catch { session.show(error.localizedDescription, urgent: true) }
    }
    private func resetPassword() async {
        guard let customerId, let who = needBoss(session) else { return }
        do { try await session.api.send("POST", "/api/crm/customers/\(customerId)/password", body: ["password": newPassword, "person_id": who]); newPassword = ""; session.show(t("Password changed.")) }
        catch { session.show(error.localizedDescription, urgent: true) }
    }
}
