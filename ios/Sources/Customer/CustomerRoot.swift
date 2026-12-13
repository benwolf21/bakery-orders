import SwiftUI

extension CustomerStore {
    func weekday(_ day: String) -> Int { When.parts(day + "T12:00")?.weekday ?? 0 }

    func openDays(_ count: Int = 21) -> [String] {
        guard let s = menu?.settings else { return [] }
        var out: [String] = []; var d = today; var guardCount = 0
        while out.count < count && guardCount < 90 { if !s.closedWeekdays.contains(weekday(d)) && !s.blackoutDates.contains(d) && s.hours[String(weekday(d))] != nil { out.append(d) }; d = When.addDays(d, 1); guardCount += 1 }
        return out
    }

    func slots(_ day: String) -> [String] {
        guard let s = menu?.settings, let hours = s.hours[String(weekday(day))], hours.count == 2 else { return [] }
        func minutes(_ t: String) -> Int { let p = t.split(separator: ":").compactMap { Int($0) }; return p.count >= 2 ? p[0] * 60 + p[1] : 0 }
        let nowMin = minutes(String((menu?.now ?? "").dropFirst(11).prefix(5)))
        let earliest = day == today ? nowMin + s.minHoursAhead * 60 : 0
        var out: [String] = []; var m = minutes(hours[0]); let end = minutes(hours[1])
        let busy = fullSlots[day] ?? []
        while m <= end { if m >= earliest && !busy.contains((m / 30) * 30) { out.append(String(format: "%02d:%02d", m / 60, m % 60)) }; m += max(5, s.pickupStepMinutes) }
        return out
    }

    func conflicts(_ p: CMenuProduct) -> [String] {
        guard let mine = menu?.customerAllergens, !mine.isEmpty, let a = p.allergens else { return [] }
        return a.filter { mine.contains($0) }
    }
}

struct CustomerRoot: View {
    @EnvironmentObject var session: Session
    @StateObject private var holder = CustomerHolder()
    var body: some View {
        Group {
            if let store = holder.store { CustomerTabs().environmentObject(store) }
            else { ProgressView() }
        }.onAppear { if holder.store == nil { holder.store = CustomerStore(session: session) } }
    }
}
@MainActor final class CustomerHolder: ObservableObject { @Published var store: CustomerStore? }

struct CustomerTabs: View {
    @EnvironmentObject var session: Session
    @EnvironmentObject var store: CustomerStore
    @Environment(\.scenePhase) private var phase
    #if DEBUG
    @State private var tab = UserDefaults.standard.string(forKey: "debugTab") ?? "menu"
    #else
    @State private var tab = "menu"
    #endif
    var body: some View {
        TabView(selection: $tab) {
            NavigationStack { CustomerMenuView(goOrders: { tab = "orders" }) }.tabItem { Label(t("Menu"), systemImage: "menucard") }.tag("menu")
            NavigationStack { CustomerCakeView() }.tabItem { Label(t("Cakes"), systemImage: "birthday.cake") }.tag("cake")
            NavigationStack { CustomerOrdersView() }.tabItem { Label(t("My orders"), systemImage: "bag") }.tag("orders").badge(store.orders.filter { $0.state == "ready" || $0.state == "out" }.count)
            NavigationStack { CustomerRewardsView() }.tabItem { Label(t("Rewards"), systemImage: "star.circle") }.tag("rewards")
            NavigationStack { CustomerAccountView() }.tabItem { Label(t("Account"), systemImage: "person.crop.circle") }.tag("account")
        }
        .toolbarBackground(Theme.headGradient, for: .tabBar).toolbarBackground(.visible, for: .tabBar).tint(Theme.black)
        .task { await store.start() }
        .task(id: store.signedIn) {
            while store.signedIn && !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 20_000_000_000)
                if phase == .active { await store.loadOrders(); await store.loadNotifications(); await store.loadRequests() }
            }
        }
        .onChange(of: phase) { _, p in if p == .active { Task { await store.loadMenu(); await store.refreshAll() } } }
    }
}

// MARK: menu

private struct Group_: Identifiable { let key: String; let name: String; let category: String; let items: [CMenuProduct]; var id: String { key } }

struct CustomerMenuView: View {
    @EnvironmentObject var store: CustomerStore
    @EnvironmentObject var session: Session
    var goOrders: () -> Void
    @State private var search = ""
    @State private var category = ""
    @State private var chosen: String?
    @State private var showCart = false
    @AppStorage("hideAllergic") private var hideAllergic = false

    private var usual: [String] {
        var counts: [String: Int] = [:]
        for o in store.orders where o.state != "canceled" { for i in o.items { if let p = store.menu?.products.first(where: { $0.id == i.productId }) { counts[p.family.isEmpty ? p.name : p.family, default: 0] += i.qty } } }
        return counts.sorted { $0.value > $1.value }.prefix(6).map(\.key)
    }

    private var categories: [String] { var seen = Set<String>(); return (store.menu?.products ?? []).map(\.category).filter { !$0.isEmpty && seen.insert($0).inserted } }
    private var groups: [Group_] {
        var map: [String: [CMenuProduct]] = [:]; var order: [String] = []
        let opts: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        let words = search.split(separator: " ").map(String.init)
        for p in store.menu?.products ?? [] where (category.isEmpty || p.category == category) && words.allSatisfy({ p.name.range(of: $0, options: opts) != nil || p.category.range(of: $0, options: opts) != nil }) {
            let key = p.family.isEmpty ? p.name : p.family
            if map[key] == nil { order.append(key) }
            map[key, default: []].append(p)
        }
        if hideAllergic { order = order.filter { key in !(map[key] ?? []).allSatisfy { !store.conflicts($0).isEmpty } } }
        return order.map { Group_(key: $0, name: $0, category: map[$0]![0].category, items: map[$0]!) }
    }

    var body: some View {
        VStack(spacing: 0) {
            if let m = store.menu, !m.settings.enabled { Text(t("Online ordering is paused. Please call us at %@.", m.bakery.phone)).font(.sized(15, weight: .bold)).padding(10).frame(maxWidth: .infinity).background(Theme.goldSoft) }
            TextField(t("Search the menu…"), text: $search).textInputAutocapitalization(.never).autocorrectionDisabled().field().padding(.horizontal, 14).padding(.top, 10)
            if !usual.isEmpty && search.isEmpty && category.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text(t("Your usual")).font(.sized(13, weight: .semibold)).foregroundStyle(Theme.grey).padding(.horizontal, 14)
                    ScrollView(.horizontal, showsIndicators: false) { HStack(spacing: 8) { ForEach(usual, id: \.self) { key in Button { chosen = key } label: { Text(key).font(.sized(14, weight: .semibold)).lineLimit(1).padding(.horizontal, 12).frame(minHeight: 34).background(Theme.goldSoft, in: Capsule()).foregroundStyle(Theme.black) }.buttonStyle(.plain) } }.padding(.horizontal, 14) }
                }.padding(.top, 8)
            }
            if !(store.menu?.customerAllergens ?? []).isEmpty { Toggle(t("Hide what I am allergic to"), isOn: $hideAllergic).tint(Theme.goldDeep).font(.sized(14, weight: .semibold)).padding(.horizontal, 14).padding(.top, 6) }
            ScrollView(.horizontal, showsIndicators: false) { HStack(spacing: 8) { ChipToggle(text: t("All"), on: category.isEmpty) { category = "" }; ForEach(categories, id: \.self) { c in ChipToggle(text: t(c), on: category == c) { category = c } } }.padding(.horizontal, 14).padding(.vertical, 8) }
            if store.menu == nil {
                VStack(spacing: 10) { if let e = store.loadError { Text(e).foregroundStyle(Theme.grey).multilineTextAlignment(.center); Button(t("Try again")) { Task { await store.loadMenu() } }.buttonStyle(OutlineButton()).frame(maxWidth: 220) } else { ProgressView() } }.frame(maxHeight: .infinity).padding()
            } else {
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 160), spacing: 12)], spacing: 12) {
                        ForEach(groups) { g in
                            Button { chosen = g.key } label: { ProductTile(group: g.items, name: g.name) }.buttonStyle(.plain)
                        }
                    }.padding(14).padding(.bottom, store.cartCount > 0 ? 70 : 0)
                }
            }
        }
        .background(Theme.paper)
        .brandedBar("Menu")
        .overlay(alignment: .bottom) {
            if store.cartCount > 0 {
                Button { showCart = true } label: { HStack { Image(systemName: "bag.fill"); Text(t("View my order (%d)", store.cartCount)); Spacer(); Text(money(store.cartCents)).fontWeight(.bold) } }.buttonStyle(BlackButton(big: true)).padding(14)
            }
        }
        .sheet(isPresented: Binding(get: { chosen != nil }, set: { if !$0 { chosen = nil } })) { if let key = chosen { ProductSheet(name: key, items: (store.menu?.products ?? []).filter { ($0.family.isEmpty ? $0.name : $0.family) == key }) } }
        .sheet(isPresented: $showCart) { CheckoutView(goOrders: { showCart = false; goOrders() }) }
    }
}

struct ProductTile: View {
    @EnvironmentObject var session: Session
    let group: [CMenuProduct]
    let name: String
    var body: some View {
        let prices = group.map(\.priceCents)
        let out = group.allSatisfy(\.soldOut)
        VStack(alignment: .leading, spacing: 6) {
            ZStack {
                Theme.goldSoft
                if let path = group.compactMap(\.image).first, let base = session.api.baseURL { CachedImage(url: URL(string: path.replacingOccurrences(of: "/products/", with: "/products/t/"), relativeTo: base)).scaledToFill() }
                else { Image(systemName: "birthday.cake").font(.sized(30)).foregroundStyle(Theme.goldDeep.opacity(0.6)) }
            }.frame(height: 110).clipped().clipShape(RoundedRectangle(cornerRadius: 12)).overlay(alignment: .topLeading) { if out { Chip(text: t("Sold out today"), look: .solidBlack).padding(6) } }
            Text(name).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.black).lineLimit(2).multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 38, alignment: .topLeading)
            HStack {
                Text(prices.min() == prices.max() ? money(prices[0]) : t("from %@", money(prices.min() ?? 0))).font(.sized(15, weight: .bold)).foregroundStyle(Theme.goldDeep)
                Spacer()
                if let l = group.first?.label, !l.isEmpty { Text(t(l)).font(.sized(11, weight: .bold)).padding(.horizontal, 6).padding(.vertical, 2).background(Theme.goldSoft, in: Capsule()).foregroundStyle(Theme.black) }
            }
        }.padding(8).background(.white, in: RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1.5)).opacity(out ? 0.6 : 1)
    }
}

struct ProductSheet: View {
    @EnvironmentObject var store: CustomerStore
    @EnvironmentObject var session: Session
    @Environment(\.dismiss) private var dismiss
    let name: String
    let items: [CMenuProduct]
    @State private var picked: CMenuProduct?
    @State private var qty = 1
    @State private var note = ""
    @State private var told = false
    var body: some View {
        let p = picked ?? items.first(where: { !$0.soldOut }) ?? items[0]
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let path = p.image, let base = session.api.baseURL { CachedImage(url: URL(string: path, relativeTo: base)).scaledToFill().frame(height: 220).frame(maxWidth: .infinity).clipped().clipShape(RoundedRectangle(cornerRadius: 16)) }
                Text(name).font(Theme.serif(28))
                if !p.description.isEmpty { Text(p.description).font(.sized(16)).foregroundStyle(Theme.grey) }
                HStack(spacing: 8) {
                    if !p.label.isEmpty { Chip(text: t(p.label), look: .goldSoft) }
                    Chip(text: t("Dairy and parve marked"), look: .goldOutline)
                }
                if items.count > 1 {
                    Labeled(title: t("Size")) { FlowChips { ForEach(items) { i in ChipToggle(text: "\(i.sizeLabel.isEmpty ? i.name : i.sizeLabel) · \(money(i.priceCents))", on: p.id == i.id) { picked = i } } } }
                }
                let bad = store.conflicts(p)
                if !bad.isEmpty { Label(t("Contains %@, which is on your allergy list.", bad.map { t($0) }.joined(separator: ", ")), systemImage: "exclamationmark.triangle.fill").font(.sized(15, weight: .heavy)).foregroundStyle(.white).padding(10).frame(maxWidth: .infinity, alignment: .leading).background(Theme.black, in: RoundedRectangle(cornerRadius: 10)) }
                if let a = p.allergens { Text(a.isEmpty ? t("No common allergens listed.") : t("Contains: %@", a.map { t($0) }.joined(separator: ", "))).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.grey) }
                else { Text(t("Allergens: please ask us at the counter before ordering if you have an allergy.")).font(.sized(14)).foregroundStyle(Theme.grey) }
                if let a = p.availableFrom, !a.isEmpty, let b = p.availableUntil, !b.isEmpty { Text(t("Seasonal: %@ to %@", When.dayShort(a), When.dayShort(b))).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                else if let b = p.availableUntil, !b.isEmpty { Text(t("Available until %@", When.dayShort(b))).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                else if let a = p.availableFrom, !a.isEmpty { Text(t("Available from %@", When.dayShort(a))).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                if p.leadDays > 0, let c = p.cutoffTime, !c.isEmpty { Text(t("Order by %@ %d day(s) before.", When.clock(c), p.leadDays)).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                else if p.leadDays > 0 { Text(t("Needs %d days notice.", p.leadDays)).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                if let left = p.left, left > 0, left <= 5 { Text(t("Only %d left today.", left)).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
                Labeled(title: t("Message or request (optional)")) { TextField(p.name.contains("Cake") || p.name.contains("″") ? t("Write: Happy Birthday…") : t("No sesame, extra crispy…"), text: $note).field(mic: $note) }
                HStack {
                    HStack(spacing: 0) {
                        Button { if qty > 1 { qty -= 1 } } label: { Image(systemName: "minus").accessibilityLabel(t("Fewer")).frame(width: 44, height: 44) }
                        Text("\(qty)").font(.sized(20, weight: .bold).monospacedDigit()).frame(minWidth: 36)
                        Button { qty += 1 } label: { Image(systemName: "plus").accessibilityLabel(t("More")).frame(width: 44, height: 44) }
                    }.buttonStyle(.plain).foregroundStyle(Theme.black).background(Theme.goldSoft, in: Capsule())
                    if p.soldOut {
                        Button { Task { try? await session.api.send("POST", "/api/c/notify-me", body: ["product_id": p.id]); told = true } } label: { Text(told ? t("We will tell you") : t("Tell me when it is back")) }.buttonStyle(GoldButton(big: true)).disabled(told || !store.signedIn)
                    } else { Button { store.add(p, qty: qty, note: note.trimmingCharacters(in: .whitespaces)); dismiss() } label: { Text(t("Add · %@", money(p.priceCents * qty))) }.buttonStyle(GoldButton(big: true)) }
                }
            }.padding(18)
        }.background(Theme.paper).presentationDetents([.large])
    }
}
