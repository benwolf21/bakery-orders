import SwiftUI

struct SoldOutView: View {
    @EnvironmentObject var session: Session
    @State private var search = ""
    @State private var busy = false

    private struct Row: Identifiable { let id: String; let title: String; let ids: [Int]; let soldOut: Bool; let image: String? }

    private var rows: [Row] {
        guard let boot = session.boot else { return [] }
        let mine = session.me?.role == "department" ? session.me?.departmentId : nil
        var groups: [String: [Product]] = [:]; var order: [String] = []
        for p in boot.products where mine == nil || p.departmentIds.contains(mine!) {
            let key = p.family.isEmpty ? p.name : p.family
            if groups[key] == nil { order.append(key) }
            groups[key, default: []].append(p)
        }
        let opts: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        let words = search.split(separator: " ").map(String.init)
        return order.filter { key in words.allSatisfy { key.range(of: $0, options: opts) != nil } }.map { key in
            let ps = groups[key]!
            return Row(id: key, title: key, ids: ps.map(\.id), soldOut: ps.allSatisfy { $0.soldOut == true }, image: ps.compactMap(\.image).first)
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text(t("Switch an item on when it runs out. Everyone at the counter sees it right away. It switches itself off tomorrow.")).font(.sized(15)).foregroundStyle(Theme.grey)
                TextField(t("Search…"), text: $search).textInputAutocapitalization(.never).autocorrectionDisabled().field()
                ForEach(rows) { row in
                    HStack(spacing: 12) {
                        if let path = row.image, let base = session.api.baseURL {
                            CachedImage(url: URL(string: path.replacingOccurrences(of: "/products/", with: "/products/t/"), relativeTo: base)?.absoluteURL).frame(width: 54, height: 54).clipShape(RoundedRectangle(cornerRadius: 10))
                        }
                        Text(row.title).font(.sized(17, weight: .semibold)).frame(maxWidth: .infinity, alignment: .leading)
                        Toggle("", isOn: Binding(get: { row.soldOut }, set: { value in Task { await set(row, value) } })).labelsHidden().tint(Theme.black).disabled(busy)
                    }
                    .padding(12).background(row.soldOut ? Theme.goldSoft : .white, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(row.soldOut ? Theme.black : Theme.line, lineWidth: 2))
                }
            }.padding(14)
        }
        .brandedBar("Sold out", back: true)
        .refreshable { await session.loadBoot() }
        .task { await session.loadBoot() }
    }

    private func set(_ row: Row, _ value: Bool) async {
        busy = true; defer { busy = false }
        do { try await session.api.send("POST", "/api/products/sold-out", body: ["ids": row.ids, "sold_out": value]); await session.loadBoot() }
        catch { session.show(error.localizedDescription, urgent: true) }
    }
}
