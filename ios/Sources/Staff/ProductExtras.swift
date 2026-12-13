import SwiftUI

/// Per-product settings beyond name and price: daily limit, notice days, online, description and allergens.
struct ProductSettingsEditor: View {
    @EnvironmentObject var session: Session
    let productId: Int
    let productName: String
    let done: () -> Void
    @State private var p: AdminProduct?
    @State private var limit = ""
    @State private var lead = ""
    @State private var cutoff = ""
    @State private var from = ""
    @State private var until = ""
    @State private var recipe = false
    @State private var online = true
    @State private var text = ""
    @State private var allergens = Set<String>()
    @State private var confirmed = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(productName).font(Theme.serif(24))
                Labeled(title: t("Most we can make a day (0 = no limit)")) { TextField("0", text: $limit).keyboardType(.numberPad).field() }
                Labeled(title: t("Days of notice the customer must give")) { TextField("0", text: $lead).keyboardType(.numberPad).field() }
                Labeled(title: t("Order by this time on the last day (like 18:00, optional)")) { TextField("18:00", text: $cutoff).keyboardType(.numbersAndPunctuation).field() }
                HStack(spacing: 10) {
                    Labeled(title: t("Sold from (YYYY-MM-DD)")) { TextField("2026-11-01", text: $from).keyboardType(.numbersAndPunctuation).field() }
                    Labeled(title: t("Sold until")) { TextField("2026-11-25", text: $until).keyboardType(.numbersAndPunctuation).field() }
                }
                Button { recipe = true } label: { Label(t("Ingredients it uses (recipe)"), systemImage: "list.bullet.clipboard") }.buttonStyle(OutlineButton())
                Toggle(t("Customers can order it in the app"), isOn: $online).tint(Theme.goldDeep)
                Labeled(title: t("Short description for customers")) { TextField(t("Description"), text: $text, axis: .vertical).lineLimit(1...3).field() }
                Card(accent: Theme.goldDeep) {
                    Text(t("Allergens")).font(Theme.serif(20))
                    FlowChips { ForEach(allergenList, id: \.self) { a in ChipToggle(text: t(a), on: allergens.contains(a)) { if allergens.contains(a) { allergens.remove(a) } else { allergens.insert(a) } } } }
                    if let p, !p.allergensVerified, !p.suggestedAllergens.isEmpty {
                        Text(t("Suggested from the name: %@. Check the recipe before you confirm.", p.suggestedAllergens.map { t($0) }.joined(separator: ", "))).font(.footnote).foregroundStyle(Theme.grey)
                        Button(t("Use the suggestion")) { allergens = Set(p.suggestedAllergens) }.buttonStyle(OutlineButton())
                    }
                    Toggle(t("I checked the recipe: show this to customers and on labels"), isOn: $confirmed).tint(Theme.goldDeep).font(.sized(15, weight: .semibold))
                }
                ErrorLine(text: error)
                HStack(spacing: 12) { Button(t("Cancel")) { done() }.buttonStyle(OutlineButton()); Button(t("Save")) { Task { await save() } }.buttonStyle(GoldButton()) }
            }.padding(18)
        }
        .background(Theme.paper.ignoresSafeArea()).presentationDetents([.large])
        .sheet(isPresented: $recipe) { RecipeEditor(productId: productId, productName: productName) { recipe = false } }
        .task { await load() }
    }

    private func load() async {
        do {
            let all = try await session.api.get("/api/admin/products", as: AdminProductList.self).products
            guard let x = all.first(where: { $0.id == productId }) else { return }
            p = x; limit = String(x.dailyLimit); lead = String(x.leadDays); cutoff = x.cutoffTime ?? ""; from = x.availableFrom ?? ""; until = x.availableUntil ?? ""; online = x.online; text = x.description; allergens = Set(x.allergens); confirmed = x.allergensVerified
        } catch { self.error = error.localizedDescription }
    }

    private func save() async {
        let body: [String: Any] = ["daily_limit": Int(limit) ?? 0, "lead_days": Int(lead) ?? 0, "cutoff_time": cutoff, "available_from": from, "available_until": until, "online": online, "description": text, "allergens": Array(allergens), "allergens_verified": confirmed]
        do { try await session.api.send("PUT", "/api/admin/products/\(productId)", body: body); await session.loadBoot(); done() } catch { self.error = error.localizedDescription }
    }
}


/// What one of this product uses from stock. Orders then use stock up by themselves, and the cost of one is worked out.
struct RecipeEditor: View {
    @EnvironmentObject var session: Session
    let productId: Int
    let productName: String
    let done: () -> Void
    @State private var items: [StockItem] = []
    @State private var amounts: [Int: String] = [:]
    @State private var cost = 0
    @State private var error: String?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(productName).font(Theme.serif(24))
                Text(t("How much of each item goes into ONE of these. Leave blank if it does not use it.")).font(.sized(15)).foregroundStyle(Theme.grey)
                if items.isEmpty { Text(t("Add your ingredients under More → Stock first.")).foregroundStyle(Theme.goldDeep) }
                ForEach(items.filter(\.active)) { i in
                    HStack { Text(i.name).font(.sized(16, weight: .semibold)); Spacer(); TextField("0", text: Binding(get: { amounts[i.id] ?? "" }, set: { amounts[i.id] = $0 })).keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(width: 90).field(); Text(i.unit).foregroundStyle(Theme.grey).frame(width: 40, alignment: .leading) }
                }
                if cost > 0 { Text(t("Cost of one: %@", money(cost))).font(.sized(17, weight: .bold)) }
                ErrorLine(text: error)
                HStack(spacing: 12) { Button(t("Close")) { done() }.buttonStyle(OutlineButton()); Button(t("Save")) { Task { await save() } }.buttonStyle(GoldButton()) }
            }.padding(18)
        }.background(Theme.paper.ignoresSafeArea()).presentationDetents([.large])
        .task { await load() }
    }
    private func load() async {
        items = (try? await session.api.get("/api/inventory", as: StockList.self).items) ?? []
        if let r = try? await session.api.get("/api/recipes/\(productId)", as: RecipeResponse.self) { amounts = Dictionary(uniqueKeysWithValues: r.lines.map { ($0.itemId, qtyText($0.qty)) }); cost = r.costCents }
    }
    private func save() async {
        let lines = amounts.compactMap { (id, text) -> [String: Any]? in guard let q = Double(text.replacingOccurrences(of: ",", with: ".")), q > 0 else { return nil }; return ["item_id": id, "qty": q] }
        do { let r = try await session.api.call("PUT", "/api/recipes/\(productId)", body: ["lines": lines], as: RecipeResponse.self); cost = r.costCents; error = nil; session.show(t("Saved"), quick: true) } catch { self.error = error.localizedDescription }
    }
}

/// Everything customers said after picking up.
struct FeedbackView: View {
    @EnvironmentObject var session: Session
    @State private var data: FeedbackResponse?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                if let d = data {
                    if let a = d.average { HStack(alignment: .firstTextBaseline) { Text(String(format: "%.1f", a)).font(Theme.serif(44, .bold)); Text("★").font(.sized(28)).foregroundStyle(Theme.goldDeep); Text(t("%d ratings", d.count)).foregroundStyle(Theme.grey) } }
                    if d.feedback.isEmpty { Text(t("No ratings yet. Customers can rate an order after they pick it up.")).foregroundStyle(Theme.grey) }
                    ForEach(d.feedback) { f in
                        NavigationLink { OrderDetailView(orderId: f.orderId) } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack { Text(String(repeating: "★", count: f.rating) + String(repeating: "☆", count: 5 - f.rating)).foregroundStyle(f.rating <= 3 ? Theme.black : Theme.goldDeep); Spacer(); Text("#\(f.number) · \(f.customer)").font(.footnote).foregroundStyle(Theme.grey) }
                                if !f.comment.isEmpty { Text("“\(f.comment)”").font(.sized(16)) }
                            }.padding(14).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(f.rating <= 3 ? Theme.black : Theme.line, lineWidth: f.rating <= 3 ? 2 : 1.5)).foregroundStyle(Theme.black)
                        }
                    }
                } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
            }.padding(14)
        }
        .background(Theme.paper).brandedBar("Feedback", back: true)
        .task { data = try? await session.api.get("/api/feedback", as: FeedbackResponse.self) }
    }
}
