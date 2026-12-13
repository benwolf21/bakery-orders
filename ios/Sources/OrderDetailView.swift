import SwiftUI
import PhotosUI

struct OrderDetailView: View {
    let orderId: Int
    @EnvironmentObject var session: Session
    @Environment(\.dismiss) private var dismiss
    @State private var order: Order?
    @State private var error: String?
    @State private var editing = false
    @State private var showCancel = false
    @State private var cancelReason = ""
    @State private var showBalance = false
    @State private var showRefund = false
    @State private var showGift = false
    @State private var amountText = ""
    @State private var method = "Cash"
    @State private var payNote = ""
    @State private var payError: String?
    @State private var textReady = false
    @State private var editNote = false
    @State private var noteText = ""
    @State private var pickerItems: [PhotosPickerItem] = []
    @Environment(\.openURL) private var openURL
    @State private var nowAtLoad = ""
    @State private var loadedAt = Date()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let error { Text(error).font(.sized(16, weight: .semibold)).foregroundStyle(.white).padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Theme.black, in: RoundedRectangle(cornerRadius: 12)) }
                if let order { content(order) } else if error == nil { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
            }.padding(14).frame(maxWidth: 720).frame(maxWidth: .infinity)
        }
        .brandedBar(order.map { t("Order #%d", $0.code) } ?? t("Order"), back: true)
        .task { await load() }
        .onChange(of: session.eventTick) { _, _ in Task { await load() } }
        .alert(t("Note for this order"), isPresented: $editNote) {
            TextField(t("Allergies, details…"), text: $noteText)
            Button(t("Save")) { Task { await saveNote() } }
            Button(t("Cancel"), role: .cancel) { }
        }
        .onChange(of: pickerItems) { _, items in
            guard !items.isEmpty else { return }
            Task {
                for item in items {
                    if let d = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: d) {
                        let scale = min(1, 1600 / max(img.size.width, img.size.height)); let size = CGSize(width: img.size.width * scale, height: img.size.height * scale)
                        if let jpeg = UIGraphicsImageRenderer(size: size).image(actions: { _ in img.draw(in: CGRect(origin: .zero, size: size)) }).jpegData(compressionQuality: 0.72) {
                            try? await session.api.send("POST", "/api/orders/\(orderId)/photos", body: ["image_base64": jpeg.base64EncodedString()])
                        }
                    }
                }
                pickerItems = []; await load()
            }
        }
        .sheet(isPresented: $editing) { if let order { NavigationStack { NewOrderView(editing: order) { editing = false; Task { await load() } } } } }
        .alert(t("Cancel this order?"), isPresented: $showCancel) {
            TextField(t("Reason (optional)"), text: $cancelReason)
            Button(t("Keep the order"), role: .cancel) { cancelReason = "" }
            Button(t("Cancel the order"), role: .destructive) { Task { await cancelOrder() } }
        } message: { Text(t("The order will be marked canceled.")) }
        .sheet(isPresented: $showGift) { if let o = order { GiftCardRedeemSheet(orderId: o.id, balanceCents: o.balanceCents) { showGift = false; Task { await load() } } } }
        .sheet(isPresented: $showRefund) { if let o = order { RefundSheet(orderId: o.id, paidCents: o.paidCents) { showRefund = false; Task { await load() } } } }
        .confirmationDialog(t("Text the customer that it's ready?"), isPresented: $textReady, titleVisibility: .visible) {
            Button(t("Text now")) { if let o = order, let url = smsURL(o.customerPhone, body: session.readyMessage(code: o.code)) { openURL(url) } }
            Button(t("Not now"), role: .cancel) { }
        }
        .confirmationDialog(t("The customer still owes %@", money(order?.balanceCents ?? 0)), isPresented: $showBalance, titleVisibility: .visible) {
            Button(t("Paid %@, pick up", money(order?.balanceCents ?? 0))) { Task { await payAndCollect() } }
            Button(t("Pick up without paying"), role: .destructive) { Task { await collect(confirm: true) } }
            Button(t("Go back"), role: .cancel) { }
        } message: { Text(t("Either way it is saved in the history with your name.")) }
    }

    @ViewBuilder private func content(_ o: Order) -> some View {
        let today = session.today
        let live = o.status == "open" || o.status == "ready"
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(When.pickup(o.pickupAt, today: today)).font(Theme.serif(28))
                    if let was = o.wasPickup, !was.isEmpty, live { OldLine(text: When.pickup(was, today: today)) }
                }
                Spacer()
                Text(verbatim: "#\(o.code)").font(.sized(22, weight: .bold, design: .rounded)).foregroundStyle(Theme.grey)
            }
            FlowChips {
                Chip(text: o.status == "ready" ? t("Ready for pickup") : o.status == "open" ? t("Open") : o.status == "collected" ? t("Picked up") : t("Canceled"), look: o.status == "ready" ? .solidGold : o.status == "canceled" ? .grey : o.status == "open" ? .goldSoft : .plain)
                Chip(text: o.paymentStatus == "paid" ? t("Paid") : o.balanceCents > 0 && o.paidCents > 0 ? t("%@ due", money(o.balanceCents)) : t("Not paid"), look: o.paymentStatus == "paid" ? .goldSoft : .solidBlack)
                if let d = o.discountPercent, d > 0 { Chip(text: d == 50 ? t("Employee 50%") : "\(d)%", look: .goldOutline) }
            }
            HStack(spacing: 8) {
                Text(o.customerName.isEmpty ? t("No name") : o.customerName).font(.sized(20, weight: .bold))
                if !o.customerPhone.isEmpty { Spacer(minLength: 4); Text(verbatim: prettyPhone(o.customerPhone)).font(.sized(16, weight: .semibold, design: .rounded).monospacedDigit()).foregroundStyle(Theme.grey).lineLimit(1).minimumScaleFactor(0.7).fixedSize(horizontal: false, vertical: true); ContactActions(phone: o.customerPhone, size: 36, code: o.code) }
            }
            if let address = o.deliveryAddress, !address.isEmpty { Text(t("Delivery to %@", address)).font(.sized(16, weight: .bold)).padding(10).frame(maxWidth: .infinity, alignment: .leading).background(Theme.black, in: RoundedRectangle(cornerRadius: 10)).foregroundStyle(.white) }
            if let f = o.customerFlags { CustomerFlagsBanner(flags: f) }
            if live, (o.depositDueCents ?? 0) > 0 { Text(t("Deposit not paid yet: %@", money(o.depositDueCents ?? 0))).font(.sized(16, weight: .bold)).padding(10).frame(maxWidth: .infinity, alignment: .leading).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.black, lineWidth: 2)) }
            if let n = o.driverName, !n.isEmpty { Text(t("Driver: %@", n)).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.grey) }
            if o.source == "app" || o.source == "cake_request" { Chip(text: t("Placed in the app"), look: .goldOutline) }
            if !o.notes.isEmpty || live {
                Button { noteText = o.notes; editNote = true } label: {
                    HStack(spacing: 6) { Image(systemName: "note.text"); Text(o.notes.isEmpty ? t("Add a note") : o.notes).multilineTextAlignment(.leading); Spacer(minLength: 0) }
                        .font(.sized(15, weight: .semibold)).padding(10).frame(maxWidth: .infinity, alignment: .leading).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 10)).foregroundStyle(o.notes.isEmpty ? Theme.grey : Theme.goldDeep)
                }.buttonStyle(.plain).disabled(!live)
            }
            if o.approval == "pending", o.status == "open" { ApprovalStrip(canApprove: session.approverId != nil, approve: { Task { await approveOrder() } }) }
            if let photos = o.photos, !photos.isEmpty { PhotoStrip(orderId: o.id, files: photos, size: 104) }
            if live, o.items.contains(where: { i in session.boot?.products.first(where: { $0.id == i.productId })?.openPrice == true }) { PhotosPicker(selection: $pickerItems, maxSelectionCount: 3, matching: .images) { Label(t("Add a photo"), systemImage: "camera").font(.sized(15, weight: .semibold)).foregroundStyle(Theme.goldDeep) } }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 16)).shadow(color: .black.opacity(0.07), radius: 6, y: 2)
        Card {
            ForEach(o.items, id: \.rowId) { item in
                HStack(alignment: .top) {
                    Text(verbatim: "\(item.qty) ×").font(.sized(18, weight: .bold)).frame(width: 46, alignment: .leading)
                    VStack(alignment: .leading, spacing: 2) { Text(item.name).font(.sized(18, weight: .semibold)); if let ins = item.instructions, !ins.isEmpty { Text(verbatim: "✎ \(ins)").font(.sized(15, weight: .bold)).foregroundStyle(Theme.goldDeep) }; if let was = item.was, !was.isEmpty { OldLine(text: was) } }
                    Spacer(); Text(money(item.qty * (item.unitPriceCents ?? 0))).font(.sized(17, weight: .semibold))
                }
                Divider()
            }
            ForEach(Array((o.removedItems ?? []).enumerated()), id: \.offset) { _, line in OldLine(text: line) }
            if let d = o.discountPercent, d > 0 { HStack { Text(d == 50 ? t("Employee 50%") : t("Discount")); Spacer(); Text("−\(d)%") }.foregroundStyle(Theme.grey) }
            HStack { Text(t("Total")).font(.sized(18, weight: .semibold)); Spacer(); Text(money(o.totalCents)).font(Theme.serif(28)) }
            if o.paidCents > 0 && o.balanceCents > 0 { HStack { Text(t("Paid")); Spacer(); Text(money(o.paidCents)) }.foregroundStyle(Theme.grey); HStack { Text(t("Balance")).fontWeight(.bold); Spacer(); Text(money(o.balanceCents)).fontWeight(.bold) } }
            if o.status != "canceled" && o.balanceCents > 0 { Button(t("Paid in full (%@)", money(o.balanceCents))) { Task { await payRest() } }.buttonStyle(GoldButton()) }
        }
        if live, !nowAtLoad.isEmpty { HStack { Spacer(); PickupCountdown(pickupAt: o.pickupAt, now: nowAtLoad, loadedAt: loadedAt) } }
        if live {
            if o.status == "open" { HStack(spacing: 10) { Button(t("Mark ready")) { Task { await markReady() } }.buttonStyle(GoldButton(big: true)); Button(t("Pick up")) { Task { await collect(confirm: false) } }.buttonStyle(BlackButton(big: true)) } }
            else { Button(t("Pick up")) { Task { await collect(confirm: false) } }.buttonStyle(BlackButton(big: true)); Button(t("Back to open")) { Task { await reopen() } }.buttonStyle(OutlineButton()) }
            HStack(spacing: 10) { Button(t("Edit order")) { editing = true }.buttonStyle(OutlineButton()); Button(t("Cancel order")) { showCancel = true }.buttonStyle(OutlineButton()) }
        }
        SendToCustomer(phone: o.customerPhone, subject: "\(session.boot?.bakery.name ?? Brand.name) · #\(o.code)", message: confirmation(o))
        if live { Button { Task { await LabelPrinter.print(orderId: o.id, session: session) } } label: { Label(t("Print labels"), systemImage: "tag").frame(maxWidth: .infinity, minHeight: 48) }.buttonStyle(.plain).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.black, lineWidth: 2)).font(.sized(17, weight: .semibold)).foregroundStyle(Theme.black) }
        if live { Button { MakeList.printTicket(o, code: o.code, when: When.pickup(o.pickupAt, today: today)) } label: { Label(t("Print ticket"), systemImage: "printer").frame(maxWidth: .infinity, minHeight: 48) }.buttonStyle(.plain).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.black, lineWidth: 2)).font(.sized(17, weight: .semibold)).foregroundStyle(Theme.black) }
        if o.status == "collected" || o.status == "canceled" { Button(o.status == "collected" ? t("Undo: not picked up") : t("Restore order")) { Task { await reopen() } }.buttonStyle(OutlineButton()) }
        DisclosureGroup(t("More payment options")) {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(o.payments ?? []) { p in Text("\(money(p.amountCents)) \(p.method.isEmpty ? "" : "· \(p.method) ")· \(p.recordedByName), \(When.stamp(p.recordedAt))\(p.note.isEmpty ? "" : " · \(p.note)")").font(.footnote).foregroundStyle(Theme.grey) }
                if o.status != "canceled" {
                    HStack { TextField(t("Amount $"), text: $amountText).keyboardType(.decimalPad).field(); Picker("Method", selection: $method) { ForEach(paymentMethods, id: \.self) { Text(t($0)) } }.pickerStyle(.menu).tint(Theme.black) }
                    TextField(t("Note (needed to take money off)"), text: $payNote).field()
                    ErrorLine(text: payError)
                    Button(t("Record payment")) { Task { await pay(sign: 1) } }.buttonStyle(BlackButton())
                    if o.balanceCents > 0 { Button(t("Use a gift card…")) { showGift = true }.buttonStyle(OutlineButton()) }
                    if o.paidCents > 0 { Button(t("Take this off (correction or refund)")) { Task { await pay(sign: -1) } }.buttonStyle(OutlineButton()) }
                    if o.paidCents > 0 { Button(t("Refund to the customer…")) { showRefund = true }.buttonStyle(OutlineButton()) }
                }
            }.padding(.top, 8)
        }.tint(Theme.black).padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14))
        Text(t("Taken by %@ on %@", o.takenByName, When.stamp(o.createdAt))).font(.footnote).foregroundStyle(Theme.grey)
        if let audit = o.audit, !audit.isEmpty {
            DisclosureGroup(t("History")) { VStack(alignment: .leading) { ForEach(audit) { a in VStack(alignment: .leading, spacing: 2) { Text("\(When.stamp(a.at)) · \(a.actorName)").font(.footnote).foregroundStyle(Theme.grey); Text(a.detail.isEmpty ? a.action : a.detail) }; Divider() } }.padding(.top, 8) }.tint(Theme.black).padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14))
        }
    }

    private func note(_ text: String, fill: Color = .white) -> some View { Text(text).font(.sized(16, weight: .semibold)).padding(12).frame(maxWidth: .infinity, alignment: .leading).background(fill, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.gold, lineWidth: 2)) }
    private func row(_ a: String, _ b: String, strong: Bool = false) -> some View { HStack { Text(a); Spacer(); Text(b).fontWeight(.bold).padding(.horizontal, strong ? 8 : 0).background(strong ? Theme.black : .clear, in: RoundedRectangle(cornerRadius: 8)).foregroundStyle(strong ? Color.white : Theme.black) } }

    private func load() async {
        do { order = try await session.api.get("/api/orders/\(orderId)", as: OrderResponse.self).order; nowAtLoad = bakeryNow(session.boot?.settings.timezone ?? "America/Los_Angeles"); loadedAt = Date(); error = nil }
        catch let e as ApiError { if order == nil { error = e.message } } catch { }
    }
    private func confirmation(_ o: Order) -> String {
        let days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        var when = o.pickupAt
        if let p = When.parts(o.pickupAt) { when = "\(days[p.weekday]) \(months[p.m - 1]) \(p.d) · \(When.clock(p.time))" }
        var lines = ["\(session.boot?.bakery.name ?? Brand.name) · Pickup number \(o.code)", "Pickup: \(when)", ""]
        for i in o.items { lines.append("\(i.qty) × \(i.name)" + ((i.instructions ?? "").isEmpty ? "" : " (\(i.instructions!))")) }
        lines.append("")
        lines.append("Total: \(money(o.totalCents))" + (o.paymentStatus == "paid" ? " · Paid" : o.balanceCents > 0 ? " · \(money(o.balanceCents)) due at pickup" : ""))
        if let b = session.boot?.bakery { lines.append(""); lines.append(b.address); lines.append(b.phone) }
        return lines.joined(separator: "\n")
    }
    private func approveOrder() async {
        guard let who = session.approverId else { return }
        do { try await session.api.send("POST", "/api/orders/\(orderId)/approve", body: ["approver_id": who]); await load() } catch { session.show(error.localizedDescription, urgent: true) }
    }
    private func saveNote() async {
        do { try await session.api.send("POST", "/api/orders/\(orderId)/note", body: ["note": noteText]); await load() } catch { session.show(error.localizedDescription, urgent: true) }
    }
    private func markReady() async {
        do { try await session.api.send("POST", "/api/orders/\(orderId)/ready"); session.show(t("Order #%d is ready.", (order?.code ?? 0)), quick: true); if let p = order?.customerPhone, !p.isEmpty { textReady = true } } catch { session.show(error.localizedDescription, urgent: true) }
        await load()
    }
    private func reopen() async {
        do { try await session.api.send("POST", "/api/orders/\(orderId)/reopen") } catch { session.show(error.localizedDescription, urgent: true) }
        await load()
    }
    private func cents(_ text: String) -> Int? { let clean = text.filter { $0.isNumber || $0 == "." }; guard let d = Double(clean) else { return nil }; return Int((d * 100).rounded()) }
    private func collect(confirm: Bool) async {
        do { _ = try await session.api.call("POST", "/api/orders/\(orderId)/collect", body: confirm ? ["confirm_balance": true] : [:], as: OrderResponse.self); session.show(t("Order picked up.")) }
        catch let e as ApiError { if e.code == "balance_due" { showBalance = true } else { session.show(e.message, urgent: true) } } catch { }
        await load()
    }
    private func payAndCollect() async {
        guard let balance = order?.balanceCents else { return }
        do { try await session.api.send("POST", "/api/orders/\(orderId)/payments", body: ["amount_cents": balance, "method": "Cash", "note": "Paid at pickup"]); await collect(confirm: false) }
        catch { session.show(error.localizedDescription, urgent: true) }
    }
    private func cancelOrder() async {
        do { try await session.api.send("POST", "/api/orders/\(orderId)/cancel", body: ["reason": cancelReason]); session.show(t("Order canceled.")) } catch { session.show(error.localizedDescription, urgent: true) }
        cancelReason = ""; await load()
    }
    private func pay(sign: Int) async {
        payError = nil
        guard let c = cents(amountText), c > 0 else { payError = "Enter an amount."; return }
        await sendPayment(c * sign)
    }
    private func payRest() async { if let b = order?.balanceCents { await sendPayment(b) } }
    private func sendPayment(_ amount: Int) async {
        do { try await session.api.send("POST", "/api/orders/\(orderId)/payments", body: ["amount_cents": amount, "method": method, "note": payNote]); amountText = ""; payNote = ""; session.show(t("Payment recorded.")) }
        catch let e as ApiError { payError = e.fields["amount_cents"] ?? e.fields["note"] ?? e.message } catch { }
        await load()
    }
}

struct SendToCustomer: View {
    let phone: String; let subject: String; let message: String
    private func go(_ url: String) { if let u = URL(string: url) { UIApplication.shared.open(u) } }
    private func q(_ v: String) -> String { v.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "" }
    var body: some View {
        HStack(spacing: 10) {
            Button { go("tel:\(phone.filter { $0.isNumber || $0 == "+" })") } label: { pill(t("Call"), "phone.fill", contactColor("phone.fill")) }
            Button { go("sms:\(phone.filter { $0.isNumber || $0 == "+" })&body=\(q(message))") } label: { pill(t("Text"), "message.fill", contactColor("message.fill")) }
            Button { go("mailto:?subject=\(q(subject))&body=\(q(message))") } label: { pill(t("Email"), "envelope.fill", contactColor("envelope.fill")) }
        }.buttonStyle(.plain)
    }
    private func pill(_ title: String, _ icon: String, _ tint: Color) -> some View {
        HStack(spacing: 8) {
            Image(systemName: icon).font(.system(size: 15, weight: .semibold)).foregroundStyle(.white).frame(width: 30, height: 30).background(tint, in: RoundedRectangle(cornerRadius: 8))
            Text(title)
        }.frame(maxWidth: .infinity, minHeight: 48).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.black, lineWidth: 2)).font(.sized(17, weight: .semibold)).foregroundStyle(Theme.black)
    }
}
