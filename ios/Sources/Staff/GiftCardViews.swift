import SwiftUI

struct GiftLog: Codable, Identifiable { let deltaCents: Int; let orderId: Int?; let note: String; let byName: String; let at: String; var id: String { "\(at)-\(deltaCents)-\(note)" } }
struct GiftCard: Codable, Identifiable { let id: Int; let code: String; let initialCents: Int; let balanceCents: Int; let buyerName: String; let note: String; let createdAt: String; let active: Bool; let log: [GiftLog]? }
private struct CardBox: Codable { let card: GiftCard }
private struct CardList: Codable { let cards: [GiftCard] }

struct GiftCardsView: View {
    @EnvironmentObject var session: Session
    @State private var amounts = [2500, 5000, 7500, 10000]
    @State private var amount = 5000
    @State private var custom = ""
    @State private var buyer = ""
    @State private var note = ""
    @State private var sold: GiftCard?
    @State private var lookupCode = ""
    @State private var found: GiftCard?
    @State private var recent: [GiftCard] = []
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                SectionTitle(text: t("Sell a gift card"))
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) { ForEach(amounts, id: \.self) { a in Chip(text: money(a), look: amount == a && custom.isEmpty ? .solidBlack : .goldSoft).onTapGesture { amount = a; custom = "" } } }
                    TextField(t("Other amount $"), text: $custom).keyboardType(.decimalPad).field()
                    TextField(t("Who bought it (optional)"), text: $buyer).field()
                    TextField(t("Note (optional)"), text: $note).field()
                    ErrorLine(text: error)
                    Button { Task { await sell() } } label: { Text(t("Sell for %@", money(chosen))).frame(maxWidth: .infinity) }.buttonStyle(GoldButton(big: true)).disabled(busy || chosen <= 0)
                    Text(t("Take the payment first (cash, card or Zelle). The app only keeps the code and the balance.")).font(.footnote).foregroundStyle(Theme.grey)
                }.padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 1.5))
                if let c = sold { cardBox(c, title: t("Sold. Give the customer this code")) }
                SectionTitle(text: t("Check a gift card"))
                HStack { TextField("GC-XXXX-XXXX", text: $lookupCode).textInputAutocapitalization(.characters).autocorrectionDisabled().field(); Button(t("Look up")) { Task { await look(lookupCode) } }.buttonStyle(BlackButton()) }
                if let c = found { cardBox(c, title: nil) }
                if !recent.isEmpty {
                    SectionTitle(text: t("Recent gift cards"))
                    ForEach(recent) { c in
                        Button { lookupCode = c.code; Task { await look(c.code) } } label: {
                            HStack { VStack(alignment: .leading, spacing: 1) { Text(c.code).font(.system(size: 16, weight: .semibold).monospaced()); if !c.buyerName.isEmpty { Text(c.buyerName).font(.footnote).foregroundStyle(Theme.grey) } }
                                Spacer()
                                if !c.active { Text(t("Off")).font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.grey) }
                                Text(money(c.balanceCents)).font(.system(size: 17, weight: .bold).monospacedDigit()) }
                            .padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 1.5))
                        }.buttonStyle(.plain)
                    }
                }
            }.padding(14)
        }
        .background(Theme.paper).brandedBar("Gift cards", back: true)
        .task { await loadRecent() }
        .refreshable { await loadRecent() }
    }

    private var chosen: Int { if let d = Double(custom.replacingOccurrences(of: ",", with: ".")), d > 0 { return Int((d * 100).rounded()) } else { return custom.isEmpty ? amount : 0 } }

    private func cardBox(_ c: GiftCard, title: String?) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let title { Text(title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.grey) }
            Text(c.code).font(.system(size: 30, weight: .bold).monospaced()).foregroundStyle(Theme.black).textSelection(.enabled)
            HStack { Text(t("Balance")).foregroundStyle(Theme.grey); Spacer(); Text(money(c.balanceCents)).font(Theme.serif(26)) }
            if !c.active { Text(t("This card is switched off.")).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.goldDeep) }
            ShareLink(item: "\(Brand.name) gift card \(c.code) · \(money(c.balanceCents))") { Label(t("Share the code"), systemImage: "square.and.arrow.up").frame(maxWidth: .infinity, minHeight: 44) }.buttonStyle(.plain).foregroundStyle(Theme.black)
            if let log = c.log, !log.isEmpty {
                DisclosureGroup(t("History")) { VStack(alignment: .leading, spacing: 6) { ForEach(log) { l in HStack { Text("\(When.stamp(l.at)) · \(l.note) · \(l.byName)").font(.footnote).foregroundStyle(Theme.grey); Spacer(); Text((l.deltaCents < 0 ? "−" : "+") + money(l.deltaCents)).font(.footnote.monospacedDigit()) } } }.padding(.top, 6) }.tint(Theme.black)
            }
            if session.approverId != nil { Button(c.active ? t("Switch this card off") : t("Switch this card on")) { Task { await toggle(c) } }.buttonStyle(OutlineButton()) }
        }.padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.goldDeep.opacity(0.5), lineWidth: 1.5))
    }

    private func sell() async {
        busy = true; defer { busy = false }
        do {
            let r = try await session.api.call("POST", "/api/gift-cards", body: ["amount_cents": chosen, "buyer_name": buyer, "note": note], as: CardBox.self)
            sold = r.card; error = nil; buyer = ""; note = ""; custom = ""; await loadRecent()
        } catch let e as ApiError { error = e.fields["amount_cents"] ?? e.message } catch { self.error = error.localizedDescription }
    }
    private func look(_ code: String) async {
        do { found = try await session.api.get("/api/gift-cards/lookup?code=\(code.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? code)", as: CardBox.self).card; error = nil }
        catch { found = nil; self.error = error.localizedDescription }
    }
    private func toggle(_ c: GiftCard) async {
        guard let who = needBoss(session) else { return }
        do { let r = try await session.api.call("POST", "/api/gift-cards/switch", body: ["code": c.code, "active": !c.active, "person_id": who], as: CardBox.self); found = r.card; await loadRecent() }
        catch { session.show(error.localizedDescription, urgent: true) }
    }
    private func loadRecent() async { recent = (try? await session.api.get("/api/gift-cards", as: CardList.self).cards) ?? recent }
}

/// Take payment on an order from a gift card.
struct GiftCardRedeemSheet: View {
    @EnvironmentObject var session: Session
    let orderId: Int
    let balanceCents: Int
    var done: () -> Void
    @State private var code = ""
    @State private var card: GiftCard?
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(t("Use a gift card")).font(Theme.serif(26))
                Text(t("The order still needs %@.", money(balanceCents))).foregroundStyle(Theme.grey)
                TextField("GC-XXXX-XXXX", text: $code).textInputAutocapitalization(.characters).autocorrectionDisabled().field()
                ErrorLine(text: error)
                if let c = card { Text(t("Used. The card has %@ left.", money(c.balanceCents))).font(.system(size: 17, weight: .bold)).foregroundStyle(Theme.goldDeep) }
                HStack(spacing: 10) {
                    Button(t(card == nil ? "Cancel" : "Close")) { done() }.buttonStyle(OutlineButton())
                    if card == nil { Button(t("Use the card")) { Task { await use() } }.buttonStyle(BlackButton()).disabled(busy || code.count < 8) }
                }
            }.padding(18)
        }
        .background(Theme.paper).presentationDetents([.medium])
    }

    private func use() async {
        busy = true; defer { busy = false }
        do { card = try await session.api.call("POST", "/api/gift-cards/redeem", body: ["code": code, "order_id": orderId], as: CardBox.self).card; error = nil }
        catch let e as ApiError { error = e.fields["amount_cents"] ?? e.message } catch { self.error = error.localizedDescription }
    }
}
