import SwiftUI

struct SplitNote { let precut: Bool; let text: String }
func splitNote(_ instructions: String?) -> SplitNote {
    let raw = (instructions ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard raw.hasPrefix("Pre-cut") else { return SplitNote(precut: false, text: raw) }
    let rest = String(raw.dropFirst(7)).trimmingCharacters(in: CharacterSet(charactersIn: ", "))
    return SplitNote(precut: true, text: rest)
}

struct OldLine: View {
    let text: String
    var body: some View { Text(text).font(.sized(14, weight: .regular)).strikethrough().foregroundStyle(Theme.grey).lineLimit(1).minimumScaleFactor(0.8) }
}

struct NoteLine: View {
    let note: String
    var body: some View {
        HStack(alignment: .top, spacing: 6) {
            Image(systemName: "note.text").font(.sized(13, weight: .bold))
            Text(note).font(.sized(14, weight: .semibold)).lineLimit(3)
        }.foregroundStyle(Theme.goldDeep)
    }
}

struct PhotoStrip: View {
    let orderId: Int
    let files: [String]
    @EnvironmentObject var session: Session
    var size: CGFloat = 54
    var body: some View {
        if !files.isEmpty, let base = session.api.baseURL {
            HStack(spacing: 6) {
                ForEach(Array(files.prefix(4).enumerated()), id: \.offset) { _, file in
                    CachedImage(url: URL(string: "/api/orders/\(orderId)/photos/\(file)", relativeTo: base)).frame(width: size, height: size).clipShape(RoundedRectangle(cornerRadius: 10))
                }
                Spacer(minLength: 0)
            }
        }
    }
}

struct ItemLine: View {
    let item: SummaryItem
    let mine: Bool?
    var onToggle: (() -> Void)? = nil
    var body: some View {
        let note = splitNote(item.instructions)
        let made = item.made == true
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                if let onToggle, mine == true {
                    Button { onToggle() } label: { Image(systemName: made ? "checkmark.circle.fill" : "circle").accessibilityLabel(made ? t("Made") : t("Not made yet")).font(.sized(22, weight: .semibold)).foregroundStyle(made ? Color(red: 0.18, green: 0.62, blue: 0.36) : Theme.goldDeep.opacity(0.6)) }.buttonStyle(.plain)
                }
                Text(verbatim: "\(item.qty) × \(item.name)")
                    .font(.sized(mine == true ? 21 : mine == false ? 14 : 16, weight: mine == true ? .heavy : .regular))
                    .foregroundStyle(mine == true ? Theme.goldDeep : mine == false ? Theme.grey.opacity(0.8) : Theme.black)
                    .lineLimit(1).minimumScaleFactor(0.8)
                if note.precut { Text(t("Pre-cut")).font(.sized(mine == true ? 15 : 12, weight: .heavy)).foregroundStyle(mine == false ? Theme.grey : Theme.goldDeep).padding(.horizontal, 8).padding(.vertical, 2).background(Theme.goldSoft, in: Capsule()) }
                Spacer(minLength: 6)
                if let u = item.unitPriceCents { Text(money(u * item.qty)).font(.sized(15, weight: .semibold).monospacedDigit()).foregroundStyle(mine == true ? Theme.goldDeep : Theme.grey) }
            }
            .padding(.vertical, mine == true ? 4 : 0).padding(.horizontal, mine == true ? 8 : 0)
            .background(mine == true ? Theme.goldSoft : Color.clear, in: RoundedRectangle(cornerRadius: 10))
            .padding(.horizontal, mine == true ? -8 : 0)
            if let was = item.was, !was.isEmpty { OldLine(text: was).padding(.leading, onToggle != nil && mine == true ? 30 : 0) }
            if !note.text.isEmpty { Text(verbatim: "✎ \(note.text)").font(.sized(mine == true ? 16 : 14, weight: mine == true ? .bold : .semibold)).foregroundStyle(Theme.goldDeep).lineLimit(3).padding(.leading, 22) }
        }
    }
}

struct CompactOrderRow: View {
    let order: OrderSummary
    let now: String
    let loadedAt: Date
    var act: () -> Void = { }
    var body: some View {
        let late = order.status == "open" && orderMinutes(from: now, to: order.pickupAt) < 0
        HStack(spacing: 10) {
            Text(verbatim: "#\(order.code)").font(.sized(19, weight: .heavy, design: .rounded)).foregroundStyle(Theme.goldDeep).frame(minWidth: 40, alignment: .leading)
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 6) {
                    Text(order.customerName.isEmpty ? t("No name") : order.customerName).font(.sized(17, weight: .bold)).lineLimit(1)
                    if order.paymentStatus != "paid" { Circle().fill(Theme.goldDeep).frame(width: 8, height: 8) }
                }
                Text(order.items.prefix(3).map { "\($0.qty)× \($0.name)" }.joined(separator: " · ")).font(.sized(13)).foregroundStyle(Theme.grey).lineLimit(1)
            }
            Spacer(minLength: 4)
            VStack(alignment: .trailing, spacing: 1) {
                Text(When.clock(String(order.pickupAt.dropFirst(11).prefix(5)))).font(Theme.serif(17))
                if order.status == "open" || order.status == "ready" { PickupCountdown(pickupAt: order.pickupAt, now: now, loadedAt: loadedAt) }
                else { Text(order.status == "collected" ? t("Picked up") : t("Canceled")).font(.sized(12, weight: .bold)).foregroundStyle(Theme.grey) }
            }
            if order.status == "open" { Button(action: act) { Image(systemName: "checkmark").accessibilityLabel(t("Ready")).font(.sized(16, weight: .bold)).frame(width: 40, height: 40).background(Theme.glowGradient, in: Circle()).foregroundStyle(Theme.black).overlay(Circle().stroke(Theme.goldDeep.opacity(0.45), lineWidth: 1.5)) }.buttonStyle(.plain) }
            else if order.status == "ready" { Button(action: act) { Image(systemName: "bag.fill").accessibilityLabel(t("Picked up")).font(.sized(15, weight: .bold)).frame(width: 40, height: 40).background(Theme.headGradient, in: Circle()).foregroundStyle(.white) }.buttonStyle(.plain) }
        }
        .padding(.horizontal, 12).padding(.vertical, 9).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(late ? Theme.black : Theme.line, lineWidth: late ? 2 : 1.5))
        .opacity(order.status == "canceled" ? 0.6 : 1)
    }
}

struct BakeListCard: View {
    let orders: [OrderSummary]
    let stations: [Department]
    let stationOf: (SummaryItem) -> Int?
    var imageFor: (SummaryItem) -> String? = { _ in nil }
    var now = ""
    var loadedAt = Date()
    let focusStation: Int?
    @EnvironmentObject var session: Session
    var showTitle = true

    private typealias Line = MakeLine
    private typealias Msg = MakeMessage

    @ViewBuilder private func thumb(_ path: String?) -> some View {
        Group {
            if let path, let base = session.api.baseURL {
                CachedImage(url: URL(string: path.replacingOccurrences(of: "/products/", with: "/products/t/"), relativeTo: base)?.absoluteURL)
            } else {
                Image(systemName: "birthday.cake").font(.sized(20)).foregroundStyle(Theme.goldDeep).frame(maxWidth: .infinity, maxHeight: .infinity).background(Theme.goldSoft)
            }
        }.frame(width: 54, height: 54).clipShape(RoundedRectangle(cornerRadius: 12))
    }

    private var live: [OrderSummary] { orders.filter { $0.status == "open" || $0.status == "ready" } }

    private func lines(for station: Int) -> [Line] { MakeList.lines(live, station: station, stationOf: stationOf, imageFor: imageFor) }
    private func messages(for station: Int) -> [Msg] { MakeList.messages(live, station: station, stationOf: stationOf) }

    var body: some View {
        let shown = focusStation.map { id in stations.filter { $0.id == id } } ?? stations
        VStack(alignment: .leading, spacing: 12) {
            ForEach(shown) { s in
                let ls = lines(for: s.id), ms = messages(for: s.id)
                if !ls.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        if showTitle { Text(t(s.name)).font(Theme.serif(22)) }
                        ForEach(ls) { l in
                            HStack(alignment: .center, spacing: 10) {
                                thumb(l.image)
                                Text(verbatim: "\(l.qty) ×").font(.sized(22, weight: .heavy, design: .rounded)).foregroundStyle(Theme.goldDeep).frame(minWidth: 52, alignment: .leading)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(l.name.replacingOccurrences(of: ", Regular", with: "")).font(.sized(18, weight: .bold)).fixedSize(horizontal: false, vertical: true)
                                    if l.precut > 0 { Text(t("%d pre-cut", l.precut)).font(.sized(13, weight: .heavy)).foregroundStyle(Theme.goldDeep) }
                                }
                                Spacer(minLength: 6)
                                TimelineView(.periodic(from: .now, by: 30)) { ctx in
                                    let soon = !now.isEmpty && orderMinutes(from: now, to: l.first) - Int(ctx.date.timeIntervalSince(loadedAt) / 60) <= 60
                                    Text(When.clock(String(l.first.dropFirst(11).prefix(5)))).font(Theme.serif(19, soon ? .heavy : .semibold)).monospacedDigit().foregroundStyle(soon ? Color(red: 0.80, green: 0.10, blue: 0.16) : Theme.black)
                                }
                            }
                        }
                        if !ms.isEmpty {
                            Text(t("Messages and notes")).font(.sized(13, weight: .heavy)).foregroundStyle(Theme.grey).padding(.top, 6)
                            ForEach(ms) { m in
                                NavigationLink(value: m.orderId) { HStack(alignment: .top, spacing: 8) {
                                    Text(verbatim: "\(When.clock(m.time))  #\(m.code)").font(.sized(13, weight: .bold).monospacedDigit()).foregroundStyle(Theme.grey).frame(width: 92, alignment: .leading)
                                    VStack(alignment: .leading, spacing: 1) { Text(m.item).font(.sized(13)).foregroundStyle(Theme.grey); Text(m.text).font(.sized(16, weight: .bold)).foregroundStyle(Theme.goldDeep) }
                                    Spacer(minLength: 0)
                                } }.buttonStyle(.plain)
                            }
                        }
                    }
                    .padding(14).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1.5))
                }
            }
            if showTitle, shown.allSatisfy({ lines(for: $0.id).isEmpty }) { Text(t("Nothing to make for this day.")).foregroundStyle(Theme.grey).frame(maxWidth: .infinity).padding(.top, 30) }
        }
    }
}


struct ApprovalStrip: View {
    let canApprove: Bool
    let approve: () -> Void
    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "hourglass").font(.sized(14, weight: .bold))
            Text(canApprove ? t("This custom cake needs your approval.") : t("Waiting for the owner or a manager to approve.")).font(.sized(14, weight: .semibold))
            Spacer(minLength: 0)
            if canApprove { Button(action: approve) { Text(t("Approve")).font(.sized(14, weight: .heavy)).padding(.horizontal, 14).frame(minHeight: 32).background(Theme.glowGradient, in: Capsule()).foregroundStyle(Theme.black).overlay(Capsule().stroke(Theme.goldDeep.opacity(0.5), lineWidth: 1.5)) }.buttonStyle(.plain) }
        }
        .foregroundStyle(Theme.goldDeep).padding(.horizontal, 12).padding(.vertical, 8).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.goldDeep.opacity(0.35), lineWidth: 1.5))
    }
}


struct MakeLine: Identifiable { let id: String; let name: String; let qty: Int; let precut: Int; let first: String; let image: String? }
struct MakeMessage: Identifiable { let id: String; let orderId: Int; let time: String; let code: Int; let item: String; let text: String }

enum MakeList {
    static func lines(_ orders: [OrderSummary], station: Int, stationOf: (SummaryItem) -> Int?, imageFor: (SummaryItem) -> String? = { _ in nil }) -> [MakeLine] {
        var map: [String: (qty: Int, pre: Int, first: String, image: String?)] = [:]
        for o in orders { for i in o.items where stationOf(i) == station {
            let key = i.name; let n = splitNote(i.instructions); let time = o.pickupAt
            var e = map[key] ?? (0, 0, time, imageFor(i))
            e.qty += i.qty; if n.precut { e.pre += i.qty }; if time < e.first { e.first = time }
            map[key] = e
        } }
        return map.map { MakeLine(id: $0.key, name: $0.key, qty: $0.value.qty, precut: $0.value.pre, first: $0.value.first, image: $0.value.image) }.sorted { $0.name < $1.name }
    }

    static func messages(_ orders: [OrderSummary], station: Int, stationOf: (SummaryItem) -> Int?) -> [MakeMessage] {
        orders.flatMap { o in o.items.filter { stationOf($0) == station }.compactMap { i -> MakeMessage? in
            let n = splitNote(i.instructions); guard !n.text.isEmpty else { return nil }
            return MakeMessage(id: "\(o.id)-\(i.id ?? 0)-\(i.name)", orderId: o.id, time: String(o.pickupAt.dropFirst(11).prefix(5)), code: o.code, item: i.name, text: n.text)
        } }.sorted { $0.time < $1.time }
    }

    struct Section { let title: String; let lines: [MakeLine]; let messages: [MakeMessage] }

    @MainActor static func printTicket(_ o: Order, code: Int, when: String) {
        func esc(_ s: String) -> String { s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;") }
        let stamp = DateFormatter.localizedString(from: Date(), dateStyle: .medium, timeStyle: .short)
        var groups: [(String, [OrderItem])] = o.tasks.filter { !($0.items ?? []).isEmpty }.map { ($0.departmentName, $0.items ?? []) }
        if groups.isEmpty { groups = [("", o.items)] }
        var html = "<html><body style=\"font-family:-apple-system,Helvetica;margin:0\"><div style=\"font-size:34px;font-weight:800\">#\(code)</div><div style=\"font-size:20px;font-weight:800\">\(esc(when))</div><div style=\"font-size:18px\">\(esc(o.customerName)) \(esc(o.customerPhone))</div>"
        if let a = o.deliveryAddress, !a.isEmpty { html += "<div style=\"font-weight:800;font-size:16px\">Delivery: \(esc(a))</div>" }
        if !o.notes.isEmpty { html += "<div style=\"font-weight:800;font-size:16px;margin-top:4px\">Note: \(esc(o.notes))</div>" }
        for (name, items) in groups {
            if !name.isEmpty { html += "<div style=\"font-size:18px;font-weight:700;margin:12px 0 4px;border-bottom:2px solid #000\">\(esc(t(name)))</div>" }
            for i in items {
                html += "<div style=\"font-size:18px;margin:5px 0\"><b>\(i.qty) ×</b> \(esc(i.name))</div>"
                if let n = i.instructions, !n.isEmpty { html += "<div style=\"font-weight:800;font-size:15px;margin-left:42px\">✎ \(esc(n))</div>" }
            }
        }
        html += "<div style=\"font-size:13px;color:#444;margin-top:12px\">\(esc(Brand.name)) · printed \(esc(stamp))</div></body></html>"
        let info = UIPrintInfo.printInfo(); info.outputType = .general; info.jobName = "Ticket #\(code)"
        let controller = UIPrintInteractionController.shared
        controller.printInfo = info
        controller.printFormatter = UIMarkupTextPrintFormatter(markupText: html)
        controller.present(animated: true)
    }

    @MainActor static func printSheet(station: String, sections: [Section]) {
        func esc(_ s: String) -> String { s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;") }
        let stamp = DateFormatter.localizedString(from: Date(), dateStyle: .medium, timeStyle: .short)
        var html = "<html><body style=\"font-family:-apple-system,Helvetica;margin:0\"><h1 style=\"margin:0 0 4px\">\(esc(station))</h1><div style=\"color:#666;margin-bottom:18px\">\(esc(Brand.name)) · printed \(esc(stamp))</div>"
        for s in sections {
            html += "<h2 style=\"border-bottom:2px solid #000;padding-bottom:4px;margin:22px 0 8px\">\(esc(s.title))</h2><table style=\"width:100%;border-collapse:collapse;font-size:16px\">"
            for l in s.lines {
                let pre = l.precut > 0 ? " <b>(\(l.precut) pre-cut)</b>" : ""
                html += "<tr><td style=\"width:60px;font-weight:700;font-size:20px;padding:5px 0\">\(l.qty) ×</td><td>\(esc(l.name))\(pre)</td><td style=\"text-align:right;font-weight:700\">\(esc(When.clock(String(l.first.dropFirst(11).prefix(5)))))</td></tr>"
            }
            html += "</table>"
            if !s.messages.isEmpty {
                html += "<div style=\"margin-top:10px;font-weight:700;color:#555\">Messages and notes</div><table style=\"width:100%;font-size:15px\">"
                for m in s.messages { html += "<tr><td style=\"width:120px;color:#555\">\(esc(When.clock(m.time))) #\(m.code)</td><td>\(esc(m.item)) — <b>\(esc(m.text))</b></td></tr>" }
                html += "</table>"
            }
        }
        html += "</body></html>"
        let info = UIPrintInfo.printInfo(); info.outputType = .general; info.jobName = "Make list"
        let controller = UIPrintInteractionController.shared
        controller.printInfo = info
        controller.printFormatter = UIMarkupTextPrintFormatter(markupText: html)
        controller.present(animated: true)
    }
}
