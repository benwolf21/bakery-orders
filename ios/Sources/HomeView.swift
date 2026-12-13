import SwiftUI

struct PersonMenu: View {
    @EnvironmentObject var session: Session
    @AppStorage("personId") private var personId = 0
    private var team: [Person] { session.boot?.people ?? [] }
    private var person: Person? { team.first { $0.id == personId } }
    var body: some View {
        Menu {
            ForEach(team) { p in Button { personId = p.id } label: { if p.id == personId { Label(p.name, systemImage: "checkmark") } else { Text(p.name) } } }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "person.crop.circle.fill").font(.sized(14))
                Text(person?.name ?? session.me?.name ?? t("Who are you?")).font(.sized(14, weight: .semibold)).lineLimit(1).fixedSize()
                Image(systemName: "chevron.down").font(.sized(9, weight: .bold))
            }
            .foregroundStyle(Theme.gold).padding(.horizontal, 11).frame(height: 32)
            .background(.white.opacity(0.14), in: Capsule()).overlay(Capsule().stroke(Theme.gold.opacity(0.35), lineWidth: 1))
        }
    }
}

struct PersonBar: View {
    var showOrders: Binding<Bool>?
    var ordersShown: Bool
    var stationActive: Bool
    var onPrint: (() -> Void)? = nil

    var body: some View {
        if stationActive, let showOrders {
            HStack(spacing: 8) {
                Spacer()
                if let onPrint { Button(action: onPrint) { Image(systemName: "printer").accessibilityLabel(t("Print")).font(.sized(16, weight: .bold)).frame(width: 40, height: 36).background(.white, in: Capsule()).overlay(Capsule().stroke(Theme.line, lineWidth: 1.5)).foregroundStyle(Theme.goldDeep) }.buttonStyle(.plain).accessibilityLabel(t("Print")) }
                Button { UISelectionFeedbackGenerator().selectionChanged(); showOrders.wrappedValue.toggle() } label: {
                    HStack(spacing: 6) {
                        Image(systemName: ordersShown ? "checklist" : "list.bullet.rectangle").font(.sized(15, weight: .bold))
                        Text(ordersShown ? t("Make list") : t("My orders")).font(.sized(15, weight: .bold))
                    }.padding(.horizontal, 14).frame(minHeight: 36).background(Theme.glowGradient, in: Capsule()).foregroundStyle(Theme.black).overlay(Capsule().stroke(Theme.goldDeep.opacity(0.5), lineWidth: 1.5))
                }.buttonStyle(.plain)
            }.padding(.horizontal, 14).padding(.top, 10)
        }
    }
}

struct StationsHome: View {
    @EnvironmentObject var session: Session
    @AppStorage("personId") private var personId = 0
    @AppStorage("station") private var savedStation = 0
    @State private var showOrders = false
    @State private var peek: Int?

    private var stations: [Department] { (session.boot?.departments ?? []).sorted { ($0.sort ?? 0) < ($1.sort ?? 0) } }
    private var selected: Int {
        if let peek { return peek }
        if let fixed = session.fixedStationId { return fixed }
        if stations.contains(where: { $0.id == savedStation }) { return savedStation }
        return stations.first?.id ?? 0
    }

    var body: some View {
        Group {
            if showOrders { OrdersView(fixedStation: selected, showOrders: $showOrders) }
            else { StationsView(station: selected, showOrders: $showOrders, pick: pick) }
        }
        .onChange(of: personId) { _, _ in peek = nil; showOrders = false }
    }

    private func pick(_ id: Int) {
        if let fixed = session.fixedStationId { peek = id == fixed ? nil : id } else { savedStation = id; peek = nil }
    }
}
