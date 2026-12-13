import SwiftUI

func centsFrom(_ text: String) -> Int? {
    let clean = text.filter { $0.isNumber || $0 == "." }
    guard !clean.isEmpty, let d = Double(clean) else { return nil }
    return Int((d * 100).rounded())
}
func dollarsText(_ cents: Int) -> String { String(format: "%.2f", Double(cents) / 100) }

/// A white button-like row used for every tool in More.
struct ToolLink<Destination: View>: View {
    let title: String
    var icon: String = "chevron.right"
    var badge: Int = 0
    @ViewBuilder var destination: Destination
    var body: some View {
        NavigationLink { destination } label: {
            HStack(spacing: 10) {
                Image(systemName: icon).font(.sized(16, weight: .semibold)).frame(width: 24)
                Text(title).font(.sized(17, weight: .semibold))
                Spacer()
                if badge > 0 { Text("\(badge)").font(.sized(13, weight: .heavy)).padding(.horizontal, 8).padding(.vertical, 2).background(Theme.gold, in: Capsule()).foregroundStyle(Theme.black) }
                Image(systemName: "chevron.right").font(.sized(13, weight: .bold)).foregroundStyle(Theme.grey)
            }
            .padding(.horizontal, 14).frame(maxWidth: .infinity, minHeight: 48).background(.white, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.black, lineWidth: 2)).foregroundStyle(Theme.black)
        }
    }
}

struct ChipToggle: View {
    let text: String
    let on: Bool
    var action: () -> Void
    var body: some View {
        Button { UISelectionFeedbackGenerator().selectionChanged(); action() } label: {
            Text(text).font(.sized(15, weight: .semibold)).padding(.horizontal, 12).frame(minHeight: 36)
                .background(on ? Theme.black : Color.white, in: Capsule()).foregroundStyle(on ? Theme.gold : Theme.black)
                .overlay(Capsule().stroke(on ? Theme.black : Theme.line, lineWidth: 2))
        }.buttonStyle(.plain)
    }
}

struct WrapChips<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View { FlowChips { content } }
}

struct Labeled<Content: View>: View {
    let title: String
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title.uppercased()).font(.sized(12, weight: .semibold)).tracking(0.5).foregroundStyle(Theme.grey)
            content
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct WeekdayRow: View {
    @Binding var days: Set<Int>
    var body: some View {
        HStack(spacing: 6) {
            ForEach(0..<7, id: \.self) { d in
                let on = days.contains(d)
                Button { if on { days.remove(d) } else { days.insert(d) } } label: {
                    Text(String(Names.days[currentLang]![d].prefix(currentLang == .fa ? 2 : 3))).font(.sized(13, weight: .bold)).frame(maxWidth: .infinity, minHeight: 40)
                        .background(on ? Theme.black : Color.white, in: RoundedRectangle(cornerRadius: 10)).foregroundStyle(on ? Theme.gold : Theme.black)
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(on ? Theme.black : Theme.line, lineWidth: 2))
                }.buttonStyle(.plain)
            }
        }
    }
}

/// Searchable list of menu products. Calls back with the one the person taps.
struct ProductPicker: View {
    @EnvironmentObject var session: Session
    var includeOpenPrice = false
    let pick: (Product) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""
    private var shown: [Product] {
        let opts: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        let words = search.split(separator: " ").map(String.init)
        return (session.boot?.products ?? []).filter { p in (includeOpenPrice || p.openPrice != true) && words.allSatisfy { w in p.name.range(of: w, options: opts) != nil || p.category.range(of: w, options: opts) != nil } }
    }
    var body: some View {
        NavigationStack {
            VStack(spacing: 8) {
                TextField(t("Search products…"), text: $search).textInputAutocapitalization(.never).autocorrectionDisabled().field().padding(.horizontal, 14).padding(.top, 10)
                List(shown) { p in
                    Button { pick(p); dismiss() } label: { HStack { Text(p.name).foregroundStyle(Theme.black); Spacer(); Text(money(p.priceCents)).foregroundStyle(Theme.grey) } }.listRowBackground(Color.white)
                }.listStyle(.plain)
            }
            .background(Theme.paper)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button(t("Cancel")) { dismiss() } } }
            .navigationTitle(t("Add a product")).navigationBarTitleDisplayMode(.inline)
        }.presentationDetents([.large])
    }
}

/// A quantity row for a chosen product, with a stepper and remove.
struct QtyRow: View {
    let name: String
    @Binding var qty: Int
    var remove: () -> Void
    var body: some View {
        HStack(spacing: 10) {
            Text(name).font(.sized(16, weight: .semibold)).frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 0) {
                Button { if qty > 1 { qty -= 1 } else { remove() } } label: { Image(systemName: qty > 1 ? "minus" : "trash").accessibilityLabel(qty > 1 ? t("Fewer") : t("Remove")).frame(width: 38, height: 36) }
                Text("\(qty)").font(.sized(17, weight: .bold).monospacedDigit()).frame(minWidth: 30)
                Button { qty += 1 } label: { Image(systemName: "plus").accessibilityLabel(t("More")).frame(width: 38, height: 36) }
            }.buttonStyle(.plain).foregroundStyle(Theme.black).background(Theme.goldSoft, in: Capsule())
        }.padding(10).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.line, lineWidth: 1.5))
    }
}

/// Pick a boss's name before a sensitive action. Staff share one login, so the person chosen at the top decides.
@MainActor func needBoss(_ session: Session) -> Int? {
    if let id = session.approverId { return id }
    session.show(t("Only the owner or a manager can do that. Pick your name at the top first."), urgent: true)
    return nil
}

struct SectionTitle: View {
    let text: String
    var body: some View { Text(text).font(Theme.serif(20)).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 6) }
}

func localizedAllergen(_ key: String) -> String { t(key) }
