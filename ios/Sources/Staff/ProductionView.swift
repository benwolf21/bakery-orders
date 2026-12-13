import SwiftUI

struct ProductionView: View {
    @EnvironmentObject var session: Session
    @State private var date = ""
    @State private var section = ""
    @State private var mode = "day"
    @State private var data: Production?
    @State private var week: [WeekDay] = []
    @State private var error: String?

    private var days: [String] { (0..<8).map { When.addDays(session.today, $0) } }
    private var shown: [ProdSection] { (data?.sections ?? []).filter { section.isEmpty || $0.slug == section } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Picker("", selection: $mode) { Text(t("One day")).tag("day"); Text(t("Week")).tag("week") }.pickerStyle(.segmented)
                if mode == "day" {
                    ScrollView(.horizontal, showsIndicators: false) { HStack(spacing: 8) { ForEach(days, id: \.self) { d in ChipToggle(text: When.dayName(d, today: session.today), on: d == date) { date = d } } } }
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ChipToggle(text: t("All sections"), on: section.isEmpty) { section = "" }
                        ForEach(session.boot?.departments ?? []) { d in ChipToggle(text: t(d.name), on: section == d.slug) { section = d.slug } }
                    }
                }
                ErrorLine(text: error)
                if mode == "day" { dayView } else { weekView }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Production list", back: true, trailing: AnyView(Button { printList() } label: { HeaderIcon(name: "printer") }.buttonStyle(.plain)))
        .task { if date.isEmpty { date = session.today; if let s = session.fixedStationId, let slug = session.boot?.departments.first(where: { $0.id == s })?.slug { section = slug } } }
        .task(id: "\(date)|\(mode)|\(section)|\(session.eventTick)") { await load() }
        .refreshable { await load() }
    }

    @ViewBuilder private var dayView: some View {
        if let data {
            ForEach(shown) { s in
                VStack(alignment: .leading, spacing: 8) {
                    HStack { Text(t(s.name)).font(Theme.serif(22)); Spacer(); Text(s.orderCount == 1 ? t("%d to make · 1 order", s.totalQty) : t("%d to make · %d orders", s.totalQty, s.orderCount)).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.grey) }
                    if s.lines.isEmpty { Text(t("Nothing to make.")).foregroundStyle(Theme.grey) }
                    ForEach(s.lines) { l in
                        DisclosureGroup {
                            VStack(alignment: .leading, spacing: 6) {
                                ForEach(l.orders) { o in
                                    HStack(alignment: .top, spacing: 8) {
                                        Text(When.clock(o.time)).font(.sized(14, weight: .semibold).monospacedDigit()).frame(width: 74, alignment: .leading)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text("#\(o.number) \(o.customer) · ×\(o.qty)").font(.sized(15, weight: .semibold))
                                            if !o.instructions.isEmpty { Text("✎ \(o.instructions)").font(.sized(14, weight: .bold)) }
                                            if let f = o.customerFlags, !f.allergens.isEmpty { Text("⚠ " + f.allergens.map { t($0) }.joined(separator: ", ")).font(.sized(13, weight: .heavy)).foregroundStyle(.white).padding(.horizontal, 6).padding(.vertical, 2).background(Theme.black, in: Capsule()) }
                                        }
                                    }
                                }
                                if let pid = l.productId { Button { Task { await soldOut(pid, l.name) } } label: { Label(t("Sold out today"), systemImage: "exclamationmark.circle").font(.sized(14, weight: .semibold)) }.buttonStyle(OutlineButton()).padding(.top, 4) }
                            }.padding(.top, 4)
                        } label: {
                            HStack {
                                Text("\(l.qty)").font(.sized(22, weight: .heavy, design: .rounded)).frame(minWidth: 42, alignment: .leading)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(l.name).font(.sized(17, weight: .semibold))
                                    Text(t("first at %@", When.clock(l.earliest)) + (l.made > 0 ? " · " + t("%d made", l.made) : "")).font(.footnote).foregroundStyle(Theme.grey)
                                }
                                Spacer()
                                if !l.label.isEmpty { Chip(text: t(l.label), look: .goldSoft) }
                            }
                        }.tint(Theme.black)
                        Divider()
                    }
                }.padding(14).background(.white, in: RoundedRectangle(cornerRadius: 16)).shadow(color: .black.opacity(0.06), radius: 5, y: 2)
            }
        } else if error == nil { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
    }

    @ViewBuilder private var weekView: some View {
        ForEach(week) { d in
            VStack(alignment: .leading, spacing: 8) {
                Text(When.dayName(d.date, today: session.today)).font(Theme.serif(20))
                ForEach(d.sections.filter { section.isEmpty || $0.slug == section }) { s in
                    HStack(alignment: .top) {
                        Text(t(s.name)).font(.sized(16, weight: .bold)).frame(width: 90, alignment: .leading)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s.orderCount == 1 ? t("%d to make · 1 order", s.totalQty) : t("%d to make · %d orders", s.totalQty, s.orderCount)).font(.sized(14, weight: .semibold))
                            Text(s.top.map { "\($0.qty) \($0.name)" }.joined(separator: ", ")).font(.footnote).foregroundStyle(Theme.grey)
                        }
                    }
                }
            }.padding(14).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 16)).shadow(color: .black.opacity(0.06), radius: 5, y: 2)
        }
    }

    private func load() async {
        guard !date.isEmpty else { return }
        do {
            if mode == "day" { data = try await session.api.get("/api/production?date=\(date)", as: Production.self) }
            else { week = try await session.api.get("/api/production/week?from=\(session.today)&days=7", as: ProductionWeek.self).days }
            error = nil
        } catch { self.error = error.localizedDescription }
    }

    private func soldOut(_ id: Int, _ name: String) async {
        do { try await session.api.send("POST", "/api/products/sold-out", body: ["ids": [id], "sold_out": true]); session.show(t("%@ is marked sold out for today.", name), quick: true); await session.loadBoot() }
        catch { session.show(error.localizedDescription, urgent: true) }
    }

    private func printList() {
        guard let data else { return }
        func esc(_ s: String) -> String { s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;") }
        var html = "<html><body style=\"font-family:-apple-system,Helvetica\"><h1 style=\"margin:0\">\(esc(Brand.name)) · \(esc(When.dayName(data.date, today: session.today)))</h1>"
        for s in shown where !s.lines.isEmpty {
            html += "<h2 style=\"border-bottom:2px solid #000;margin:16px 0 6px\">\(esc(t(s.name))) · \(s.totalQty)</h2><table style=\"width:100%;font-size:16px\">"
            for l in s.lines {
                html += "<tr><td style=\"width:48px;font-weight:800;font-size:20px\">\(l.qty)</td><td><b>\(esc(l.name))</b> <span style=\"color:#555\">first \(When.clock(l.earliest))</span>"
                for o in l.orders where !o.instructions.isEmpty { html += "<div style=\"font-weight:800\">✎ #\(o.number) \(esc(o.customer)): \(esc(o.instructions))</div>" }
                for o in l.orders { if let f = o.customerFlags, !f.allergens.isEmpty { html += "<div style=\"font-weight:800\">⚠ #\(o.number) \(esc(f.allergens.joined(separator: ", ")))</div>" } }
                html += "</td></tr>"
            }
            html += "</table>"
        }
        html += "</body></html>"
        let info = UIPrintInfo.printInfo(); info.outputType = .general; info.jobName = "Production \(data.date)"
        let controller = UIPrintInteractionController.shared
        controller.printInfo = info; controller.printFormatter = UIMarkupTextPrintFormatter(markupText: html)
        controller.present(animated: true)
    }
}
