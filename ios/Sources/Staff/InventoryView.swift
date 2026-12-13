import SwiftUI

func qtyText(_ v: Double) -> String { v == v.rounded() ? String(Int(v)) : String(format: "%.2f", v).replacingOccurrences(of: "0+$", with: "", options: .regularExpression) }

struct InventoryView: View {
    @EnvironmentObject var session: Session
    @State private var items: [StockItem] = []
    @State private var adjusting: StockItem?
    @State private var editing: StockItem?
    @State private var adding = false
    @State private var reorder = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text(t("Flour, butter, boxes: count what is on the shelf. Items at or under their low line are marked so someone orders them.")).font(.sized(15)).foregroundStyle(Theme.grey)
                Button { adding = true } label: { Label(t("Add an item"), systemImage: "plus").frame(maxWidth: .infinity) }.buttonStyle(GoldButton())
                if items.contains(where: \.low) { Button { reorder = true } label: { Label(t("What to order"), systemImage: "cart").frame(maxWidth: .infinity) }.buttonStyle(OutlineButton()) }
                ErrorLine(text: error)
                if items.contains(where: \.low) {
                    Card(accent: Theme.black) {
                        Text(t("Running low")).font(Theme.serif(20))
                        ForEach(items.filter(\.low)) { i in Text("• \(i.name): \(fmt(i.onHand)) \(i.unit)").font(.sized(16, weight: .semibold)) }
                    }
                }
                ForEach(items) { i in
                    HStack(spacing: 10) {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack { Text(i.name).font(.sized(17, weight: .semibold)); if i.low { Chip(text: t("Low"), look: .solidBlack) } }
                            Text([i.section, i.supplier].filter { !$0.isEmpty }.joined(separator: " · ")).font(.footnote).foregroundStyle(Theme.grey)
                        }
                        Spacer()
                        Button { adjusting = i } label: { Text("\(fmt(i.onHand)) \(i.unit)").font(.sized(17, weight: .bold, design: .rounded)).padding(.horizontal, 12).frame(minHeight: 40).background(i.low ? Theme.gold : Theme.goldSoft, in: Capsule()).foregroundStyle(Theme.black) }.buttonStyle(.plain)
                        Button { editing = i } label: { Image(systemName: "pencil").accessibilityLabel(t("Edit")).frame(width: 36, height: 36) }.buttonStyle(.plain).foregroundStyle(Theme.grey)
                    }.padding(12).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(i.low ? Theme.black : Theme.line, lineWidth: i.low ? 2 : 1.5)).opacity(i.active ? 1 : 0.5)
                }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Stock", back: true)
        .task { await load() }
        .refreshable { await load() }
        .sheet(item: $adjusting) { i in AdjustStock(item: i) { adjusting = nil; Task { await load() } } }
        .sheet(item: $editing) { i in StockEditor(item: i) { editing = nil; Task { await load() } } }
        .sheet(isPresented: $reorder) { ReorderSheet { reorder = false } }
        .sheet(isPresented: $adding) { StockEditor(item: nil) { adding = false; Task { await load() } } }
    }

    private func fmt(_ v: Double) -> String { qtyText(v) }
    private func load() async { do { items = try await session.api.get("/api/inventory", as: StockList.self).items; error = nil } catch { self.error = error.localizedDescription } }
}

struct AdjustStock: View {
    @EnvironmentObject var session: Session
    let item: StockItem
    let done: () -> Void
    @State private var amount = ""
    @State private var reason = ""
    @State private var error: String?
    @State private var log: [StockLogRow] = []
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(item.name).font(Theme.serif(24))
            Text(t("Now: %@ %@", qtyText(item.onHand), item.unit)).foregroundStyle(Theme.grey)
            TextField(t("How many (use − for used or thrown away)"), text: $amount).keyboardType(.numbersAndPunctuation).field()
            TextField(t("Why (delivery, croissants, waste…)"), text: $reason).field()
            ErrorLine(text: error)
            HStack(spacing: 12) {
                Button(t("Cancel")) { done() }.buttonStyle(OutlineButton())
                Button(t("Save")) { Task { await save() } }.buttonStyle(GoldButton()).disabled(Double(amount.replacingOccurrences(of: "−", with: "-")) == nil)
            }
            ScrollView { VStack(alignment: .leading, spacing: 4) { ForEach(log) { l in HStack { Text(When.stamp(l.at)); Text(l.reason); Spacer(); Text(l.change > 0 ? "+\(qtyText(l.change))" : qtyText(l.change)).fontWeight(.bold) }.font(.footnote).foregroundStyle(Theme.grey) } } }
        }.padding(18).background(Theme.paper.ignoresSafeArea()).presentationDetents([.medium, .large])
        .task { log = (try? await session.api.get("/api/inventory/\(item.id)/log", as: StockLog.self).log) ?? [] }
    }
    private func save() async {
        guard let n = Double(amount.replacingOccurrences(of: "−", with: "-")) else { return }
        do { try await session.api.send("POST", "/api/inventory/\(item.id)/adjust", body: ["change": n, "reason": reason]); done() } catch { self.error = error.localizedDescription }
    }
}

struct StockEditor: View {
    @EnvironmentObject var session: Session
    let item: StockItem?
    let done: () -> Void
    @State private var name = ""
    @State private var unit = "each"
    @State private var section = ""
    @State private var supplier = ""
    @State private var onHand = "0"
    @State private var lowAt = "0"
    @State private var active = true
    @State private var error: String?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(item == nil ? t("New item") : t("Edit item")).font(Theme.serif(24))
                Labeled(title: t("Name")) { TextField(t("Name"), text: $name).field(mic: $name) }
                HStack { Labeled(title: t("Unit")) { TextField("lb, bag, box", text: $unit).textInputAutocapitalization(.never).field() }; Labeled(title: t("Section")) { TextField(t("Bread, Cakes…"), text: $section).field() } }
                HStack { Labeled(title: t("On hand")) { TextField("0", text: $onHand).keyboardType(.decimalPad).field() }; Labeled(title: t("Low at or under")) { TextField("0", text: $lowAt).keyboardType(.decimalPad).field() } }
                Labeled(title: t("Supplier")) { TextField(t("Supplier"), text: $supplier).field() }
                if item != nil { Toggle(t("In use"), isOn: $active).tint(Theme.goldDeep) }
                ErrorLine(text: error)
                HStack(spacing: 12) { Button(t("Cancel")) { done() }.buttonStyle(OutlineButton()); Button(t("Save")) { Task { await save() } }.buttonStyle(GoldButton()).disabled(name.trimmingCharacters(in: .whitespaces).isEmpty) }
            }.padding(18)
        }.background(Theme.paper.ignoresSafeArea()).presentationDetents([.large])
        .onAppear { if let i = item, name.isEmpty { name = i.name; unit = i.unit; section = i.section; supplier = i.supplier; onHand = qtyText(i.onHand); lowAt = qtyText(i.lowAt); active = i.active } }
    }
    private func save() async {
        let body: [String: Any] = ["name": name, "unit": unit, "section": section, "supplier": supplier, "on_hand": Double(onHand) ?? 0, "low_at": Double(lowAt) ?? 0, "active": active]
        do { try await session.api.send(item == nil ? "POST" : "PUT", item == nil ? "/api/inventory" : "/api/inventory/\(item!.id)", body: body); done() } catch { self.error = error.localizedDescription }
    }
}
