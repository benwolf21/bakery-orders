import SwiftUI

struct PriceRow: Codable, Identifiable { let id: Int; let name: String; let category: String; let priceCents: Int; let active: Bool; let sizeLabel: String; let departmentIds: [Int] }
struct PriceList: Codable { let products: [PriceRow] }

struct PricesView: View {
    @EnvironmentObject var session: Session
    @State private var rows: [PriceRow] = []
    @State private var search = ""
    @State private var editing: PriceRow?
    @State private var adding = false
    @State private var error: String?

    private var shown: [PriceRow] {
        let opts: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        let words = search.split(separator: " ").map(String.init)
        return rows.filter { r in words.allSatisfy { r.name.range(of: $0, options: opts) != nil || r.category.range(of: $0, options: opts) != nil } }
    }

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 10) {
                TextField(t("Search products…"), text: $search).textInputAutocapitalization(.never).autocorrectionDisabled().field()
                Button { adding = true } label: { Label(t("Add"), systemImage: "plus").font(.sized(16, weight: .bold)).padding(.horizontal, 14).frame(minHeight: 44) }.buttonStyle(GoldButton())
            }.padding(.horizontal, 14).padding(.top, 8)
            if let error { Text(error).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
            List(shown) { r in
                Button { editing = r } label: {
                    HStack {
                        VStack(alignment: .leading) {
                            Text(r.name).foregroundStyle(r.active ? Theme.black : Theme.grey).strikethrough(!r.active)
                            Text(r.active ? r.category : "\(r.category) · \(t("Hidden"))").font(.footnote).foregroundStyle(Theme.grey)
                        }
                        Spacer()
                        Text(money(r.priceCents)).fontWeight(.semibold).foregroundStyle(r.active ? Theme.black : Theme.grey)
                    }
                }.listRowBackground(Color.white)
            }.listStyle(.plain)
        }
        .brandedBar("Prices and products", back: true)
        .task { await load() }
        .sheet(item: $editing) { r in ProductEditor(row: r, categories: categories, onDone: { editing = nil; Task { await refresh() } }) }
        .sheet(isPresented: $adding) { ProductEditor(row: nil, categories: categories, template: rows, onDone: { adding = false; Task { await refresh() } }) }
    }

    private var categories: [String] {
        var seen = Set<String>(); return rows.map(\.category).filter { !$0.isEmpty && seen.insert($0).inserted }
    }

    private func load() async {
        do { rows = try await session.api.get("/api/admin/products", as: PriceList.self).products; error = nil } catch { self.error = error.localizedDescription }
    }

    private func refresh() async { await load(); await session.loadBoot() }
}

struct ProductEditor: View {
    @EnvironmentObject var session: Session
    let row: PriceRow?
    let categories: [String]
    var template: [PriceRow] = []
    let onDone: () -> Void
    @State private var name = ""
    @State private var price = ""
    @State private var category = ""
    @State private var visible = true
    @State private var error: String?
    @State private var saving = false
    @State private var moreSettings = false

    var body: some View {
        VStack(spacing: 14) {
            Text(row == nil ? t("New product") : t("Edit product")).font(.sized(22, weight: .bold)).foregroundStyle(Theme.black).frame(maxWidth: .infinity, alignment: .leading)
            TextField(t("Name"), text: $name).field(mic: $name)
            TextField(t("Price in dollars"), text: $price).keyboardType(.decimalPad).field()
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(categories, id: \.self) { c in
                        Button { category = c } label: { Text(c).font(.sized(15, weight: .semibold)).padding(.horizontal, 14).frame(minHeight: 38).background(category == c ? Theme.black : Color.white, in: Capsule()).foregroundStyle(category == c ? Color.white : Theme.black).overlay(Capsule().stroke(Theme.black, lineWidth: 1.5)) }
                    }
                }
            }
            if row != nil { Toggle(t("Show on the menu"), isOn: $visible).tint(Theme.goldDeep).foregroundStyle(Theme.black) }
            if row != nil { Button { moreSettings = true } label: { Label(t("More settings"), systemImage: "slider.horizontal.3") }.buttonStyle(OutlineButton()) }
            if let error { Text(error).font(.sized(14, weight: .semibold)).foregroundStyle(.red) }
            Spacer()
            HStack(spacing: 12) {
                Button { onDone() } label: { Text(t("Cancel")) }.buttonStyle(OutlineButton())
                Button { Task { await save() } } label: { Text(t("Save")) }.buttonStyle(GoldButton()).disabled(saving || name.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
        .padding(18).background(Theme.paper.ignoresSafeArea()).presentationDetents([.medium, .large])
        .sheet(isPresented: $moreSettings) { if let r = row { ProductSettingsEditor(productId: r.id, productName: r.name) { moreSettings = false } } }
        .onAppear {
            if let r = row { name = r.name; price = String(format: "%.2f", Double(r.priceCents) / 100); category = r.category; visible = r.active }
            else { category = categories.first ?? "" }
        }
    }

    private func save() async {
        let cents = Int(((Double(price.filter { $0.isNumber || $0 == "." }) ?? 0) * 100).rounded())
        var body: [String: Any] = ["name": name.trimmingCharacters(in: .whitespaces), "price_cents": cents, "category": category]
        if let r = row {
            body["active"] = visible
            if r.sizeLabel.isEmpty { body["family"] = body["name"] }
        } else {
            let sibling = template.first { $0.category == category && !$0.departmentIds.isEmpty }
            body["department_ids"] = sibling?.departmentIds ?? template.first?.departmentIds ?? []
            body["family"] = body["name"]
        }
        saving = true; defer { saving = false }
        do {
            try await session.api.send(row == nil ? "POST" : "PUT", row == nil ? "/api/admin/products" : "/api/admin/products/\(row!.id)", body: body)
            onDone()
        } catch { self.error = error.localizedDescription }
    }
}
