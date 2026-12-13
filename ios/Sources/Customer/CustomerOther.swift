import SwiftUI

// MARK: cakes

struct CustomerCakeView: View {
    @EnvironmentObject var store: CustomerStore
    @EnvironmentObject var session: Session
    @State private var asking = false
    @State private var needSignIn = false
    @State private var error: String?
    @State private var busy = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Card {
                    Text(t("A cake made for you")).font(Theme.serif(24))
                    Text(t("Birthdays, anniversaries, weddings, parties. Tell us what you picture and add pictures. We will send you a price in the app. You pay a deposit to book it.")).font(.sized(16)).foregroundStyle(Theme.grey)
                    Button { if store.signedIn { asking = true } else { needSignIn = true } } label: { Label(t("Ask for a custom cake"), systemImage: "sparkles") }.buttonStyle(GoldButton(big: true))
                    if let pct = store.menu?.settings.cakeDepositPercent, pct > 0 { Text(t("Deposit: %d%% of the price.", pct)).font(.footnote).foregroundStyle(Theme.grey) }
                }
                ErrorLine(text: error)
                if !store.requests.isEmpty { SectionTitle(text: t("My cake requests")) }
                ForEach(store.requests) { r in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack { Text(requestKindName(r.kind)).font(.sized(18, weight: .bold)); Spacer(); Chip(text: customerStatus(r.status), look: r.status == "quoted" ? .solidGold : r.status == "new" ? .goldOutline : r.status == "converted" ? .goldSoft : .grey) }
                        Text(When.pickup(r.neededAt, today: store.today)).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.goldDeep)
                        if r.status == "quoted" {
                            Text(t("Our price: %@", money(r.quoteCents))).font(Theme.serif(24))
                            Text(t("Deposit to book it: %@", money(r.depositCents))).font(.sized(15, weight: .semibold))
                            if !r.staffNote.isEmpty { Text("“\(r.staffNote)”").font(.sized(15)).foregroundStyle(Theme.grey) }
                            HStack(spacing: 10) {
                                Button(t("Yes, book it")) { Task { await answer(r, true) } }.buttonStyle(GoldButton()).disabled(busy)
                                Button(t("No thanks")) { Task { await answer(r, false) } }.buttonStyle(OutlineButton()).disabled(busy)
                            }
                        } else if r.status == "new" { Text(t("We are pricing it. You will get a message here.")).font(.footnote).foregroundStyle(Theme.grey) }
                        else if r.status == "declined", !r.staffNote.isEmpty { Text(r.staffNote).font(.footnote).foregroundStyle(Theme.grey) }
                        else if r.status == "converted" { Text(t("Booked. Pay the deposit under My orders.")).font(.footnote).foregroundStyle(Theme.grey) }
                    }.padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(r.status == "quoted" ? Theme.goldDeep : Theme.line, lineWidth: r.status == "quoted" ? 2.5 : 1.5))
                }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Cakes")
        .refreshable { await store.loadRequests() }
        .sheet(isPresented: $asking) { CakeRequestForm(customer: (store.me?.name ?? "", store.me?.phone ?? ""), photoUploader: .customer) { asking = false; Task { await store.loadRequests() } }.environmentObject(session) }
        .sheet(isPresented: $needSignIn) { NavigationStack { CustomerAuthView(onDone: { needSignIn = false }).environmentObject(store) } }
    }
    private func customerStatus(_ s: String) -> String { s == "new" ? t("Being priced") : s == "quoted" ? t("Price ready") : s == "converted" ? t("Booked") : s == "declined" ? t("Closed") : s }
    private func answer(_ r: CakeRequest, _ yes: Bool) async {
        busy = true; defer { busy = false }
        do { try await store.answerQuote(r, accept: yes); if yes { session.show(t("Booked! Pay the deposit under My orders.")) } } catch { self.error = error.localizedDescription }
    }
}

// MARK: rewards

struct CustomerRewardsView: View {
    @EnvironmentObject var store: CustomerStore
    @State private var needSignIn = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let l = store.loyalty, store.signedIn {
                    VStack(spacing: 6) {
                        Text(t("Your points")).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.gold)
                        Text("\(l.points)").font(.sized(64, weight: .bold, design: .serif)).foregroundStyle(.white)
                        if l.rewardCents > 0 { Text(t("You have %@ in rewards to use at checkout", money(l.rewardCents))).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.gold).multilineTextAlignment(.center) }
                        else { Text(t("%d more points for your next reward", l.pointsToNext)).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.gold) }
                        ProgressView(value: Double(l.rules.redeemPoints - l.pointsToNext), total: Double(max(1, l.rules.redeemPoints))).tint(Theme.gold).padding(.horizontal, 30).padding(.top, 4)
                    }.frame(maxWidth: .infinity).padding(22).background(Theme.headGradient, in: RoundedRectangle(cornerRadius: 20))
                    if !l.verified {
                        Text(t("You have points from earlier visits (%d). Show your phone number at the counter and we will add them to your account.", l.pending)).font(.sized(15, weight: .semibold)).padding(12).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 12))
                    }
                    Card { Text(t("How it works")).font(Theme.serif(20)); Text(t("Earn %d point for every $1 you spend once your order is picked up. Every %d points is %@ off.", l.rules.pointsPerDollar, l.rules.redeemPoints, money(l.rules.redeemCents))).foregroundStyle(Theme.grey) }
                    if !l.history.isEmpty { Card { Text(t("History")).font(Theme.serif(20)); ForEach(l.history) { h in HStack { VStack(alignment: .leading) { Text(h.note.isEmpty ? h.kind : h.note).font(.sized(15, weight: .semibold)); Text(When.stamp(h.at)).font(.footnote).foregroundStyle(Theme.grey) }; Spacer(); Text(h.points > 0 ? "+\(h.points)" : "\(h.points)").fontWeight(.bold) } } } }
                } else {
                    Card { Text(t("Earn points on every order")).font(Theme.serif(22)); Text(t("Sign in to earn points and use them for rewards.")).foregroundStyle(Theme.grey); Button(t("Sign in or create an account")) { needSignIn = true }.buttonStyle(GoldButton()) }
                }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Rewards")
        .refreshable { await store.loadLoyalty() }
        .sheet(isPresented: $needSignIn) { NavigationStack { CustomerAuthView(onDone: { needSignIn = false }).environmentObject(store) } }
    }
}

// MARK: account

struct CustomerAccountView: View {
    @EnvironmentObject var store: CustomerStore
    @EnvironmentObject var session: Session
    @Environment(\.openURL) private var openURL
    @State private var name = ""
    @State private var email = ""
    @State private var address = ""
    @State private var allergens = Set<String>()
    @State private var diet = Set<String>()
    @State private var saved = false
    @State private var error: String?
    @State private var loadedFor = 0
    @State private var bMonth = 0
    @State private var bDay = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Picker(t("Language"), selection: Binding(get: { session.language }, set: { session.setLanguage($0, saveToServer: false); store.syncLanguage() })) { ForEach(Lang.allCases) { Text($0.own).tag($0) } }.pickerStyle(.segmented)
                if store.signedIn, let me = store.me {
                    Card {
                        Text(me.phone).font(.footnote).foregroundStyle(Theme.grey)
                        Labeled(title: t("Name")) { TextField(t("Name"), text: $name).field() }
                        Labeled(title: t("Email")) { TextField(t("Email"), text: $email).textInputAutocapitalization(.never).keyboardType(.emailAddress).field() }
                        Labeled(title: t("Delivery address")) { TextField(t("Address"), text: $address).field() }
                    }
                    Card(accent: Theme.goldDeep) {
                        Text(t("Allergies")).font(Theme.serif(20))
                        Text(t("We show a warning on items that contain these, and tell the bakers when you order.")).font(.footnote).foregroundStyle(Theme.grey)
                        FlowChips { ForEach(allergenList, id: \.self) { a in ChipToggle(text: t(a), on: allergens.contains(a)) { if allergens.contains(a) { allergens.remove(a) } else { allergens.insert(a) } } } }
                        Labeled(title: t("Diet")) { FlowChips { ForEach(dietList, id: \.self) { a in ChipToggle(text: t(a), on: diet.contains(a)) { if diet.contains(a) { diet.remove(a) } else { diet.insert(a) } } } } }
                    }
                    Card {
                        Text(t("Birthday")).font(Theme.serif(20))
                        Text(t("Tell us and we add points to your account on the day.")).font(.footnote).foregroundStyle(Theme.grey)
                        HStack(spacing: 10) {
                            Picker(t("Month"), selection: $bMonth) { Text("—").tag(0); ForEach(1...12, id: \.self) { Text(Names.months[currentLang]![$0 - 1]).tag($0) } }.pickerStyle(.menu).tint(Theme.black)
                            Picker(t("Day"), selection: $bDay) { Text("—").tag(0); ForEach(1...31, id: \.self) { Text("\($0)").tag($0) } }.pickerStyle(.menu).tint(Theme.black)
                            Spacer()
                        }
                    }
                    ErrorLine(text: error)
                    Button { Task { await save() } } label: { Text(saved ? t("Saved") : t("Save")) }.buttonStyle(GoldButton(big: true))
                    if !store.notifications.isEmpty {
                        Card { Text(t("Messages")).font(Theme.serif(20)); ForEach(store.notifications.prefix(8)) { n in VStack(alignment: .leading, spacing: 2) { Text(n.title).font(.sized(15, weight: .bold)); Text(n.body).font(.sized(14)).foregroundStyle(Theme.grey); Text(When.stamp(n.createdAt)).font(.caption2).foregroundStyle(Theme.grey) } } }
                    }
                    Button(t("Sign out")) { Task { await store.signOut() } }.buttonStyle(OutlineButton())
                } else { CustomerAuthView(onDone: nil).environmentObject(store) }
                if let b = store.menu?.bakery {
                    Card {
                        Image("WordmarkBlack").resizable().scaledToFit().frame(width: 200)
                        Text(b.address).fontWeight(.semibold)
                        Button { if let url = URL(string: "tel:" + b.phone.filter { $0.isNumber }) { openURL(url) } } label: { Label(b.phone, systemImage: "phone") }.buttonStyle(OutlineButton())
                        Text(t("Hours")).font(Theme.serif(18)); ForEach(b.hours, id: \.self) { Text($0) }
                        Text(b.dietary).font(.footnote).foregroundStyle(Theme.grey)
                    }.font(.sized(15))
                }
                if !isCustomerApp { Button { session.customerMode = false } label: { Text(t("I work at the bakery")) }.buttonStyle(OutlineButton()) }
                Text(t("Notifications arrive while the app is open, and reminders are scheduled on your phone.")).font(.footnote).foregroundStyle(Theme.grey)
            }.padding(14).foregroundStyle(Theme.black)
        }
        .background(Theme.paper)
        .brandedBar("Account")
        .onAppear(perform: fill)
        .onChange(of: store.me?.id) { _, _ in fill() }
    }

    private func fill() { guard let me = store.me, loadedFor != me.id else { return }; loadedFor = me.id; name = me.name; email = me.email; address = me.address; allergens = Set(me.allergens); diet = Set(me.diet)
        let b = (me.birthday ?? "").split(separator: "-").compactMap { Int($0) }; bMonth = b.count == 2 ? b[0] : 0; bDay = b.count == 2 ? b[1] : 0 }
    private func save() async {
        do { try await store.saveProfile(["name": name, "email": email, "address": address, "allergens": Array(allergens), "diet": Array(diet), "birthday": (bMonth > 0 && bDay > 0) ? String(format: "%02d-%02d", bMonth, bDay) : ""]); error = nil; saved = true; try? await Task.sleep(nanoseconds: 1_500_000_000); saved = false } catch { self.error = error.localizedDescription }
    }
}

// MARK: sign in

struct CustomerAuthView: View {
    @EnvironmentObject var store: CustomerStore
    var onDone: (() -> Void)?
    @State private var creating = false
    @State private var name = ""
    @State private var phone = ""
    @State private var password = ""
    @State private var email = ""
    @State private var error: String?
    @State private var fields: [String: String] = [:]
    @State private var busy = false
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Picker("", selection: $creating) { Text(t("Sign in")).tag(false); Text(t("Create account")).tag(true) }.pickerStyle(.segmented)
            if creating { TextField(t("Your name"), text: $name).textContentType(.name).field(error: fields["name"] != nil, mic: $name) }
            TextField(t("Phone number"), text: $phone).keyboardType(.phonePad).textContentType(.telephoneNumber).field(error: fields["phone"] != nil)
            SecureField(creating ? t("Choose a password (6 or more)") : t("Password"), text: $password).textContentType(creating ? .newPassword : .password).field(error: fields["password"] != nil)
            if creating { TextField(t("Email (optional)"), text: $email).textInputAutocapitalization(.never).keyboardType(.emailAddress).field() }
            ForEach(fields.sorted { $0.key < $1.key }, id: \.key) { _, v in Text(v).font(.sized(14, weight: .semibold)).foregroundStyle(.red) }
            ErrorLine(text: fields.isEmpty ? error : nil)
            Button { Task { await go() } } label: { Text(busy ? t("One moment…") : creating ? t("Create account") : t("Sign in")) }.buttonStyle(GoldButton(big: true)).disabled(busy || phone.isEmpty || password.isEmpty)
            Text(t("We use your phone number to find your orders and points.")).font(.footnote).foregroundStyle(Theme.grey)
        }.padding(16).background(Theme.paper)
        .navigationTitle(t("Your account")).navigationBarTitleDisplayMode(.inline)
        .toolbar { if let onDone { ToolbarItem(placement: .topBarLeading) { Button(t("Close")) { onDone() } } } }
    }
    private func go() async {
        busy = true; defer { busy = false }
        do {
            if creating { try await store.register(name: name, phone: phone, password: password, email: email) } else { try await store.signIn(phone: phone, password: password) }
            fields = [:]; error = nil; onDone?()
        } catch let e as ApiError { fields = e.fields; error = e.message } catch { self.error = error.localizedDescription }
    }
}
