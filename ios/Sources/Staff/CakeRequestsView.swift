import SwiftUI
import PhotosUI

func requestKindName(_ k: String) -> String {
    switch k { case "wedding": return t("Wedding cake"); case "event": return t("Event cake"); case "catering": return t("Catering"); default: return t("Custom cake") }
}
func requestStatusName(_ s: String) -> String {
    switch s { case "new": return t("New"); case "quoted": return t("Priced"); case "converted": return t("Ordered"); case "declined": return t("Declined"); case "expired": return t("Expired"); default: return s }
}

struct CakeRequestsView: View {
    @EnvironmentObject var session: Session
    @State private var filter = "open"
    @State private var rows: [CakeRequest] = []
    @State private var error: String?
    @State private var adding = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Picker("", selection: $filter) { Text(t("To price")).tag("open"); Text(t("Waiting for the customer")).tag("quoted"); Text(t("All")).tag("all") }.pickerStyle(.segmented)
                Button { adding = true } label: { Label(t("New request (phone or walk-in)"), systemImage: "plus").frame(maxWidth: .infinity) }.buttonStyle(GoldButton())
                ErrorLine(text: error)
                if rows.isEmpty && error == nil { Text(t("Nothing here.")).foregroundStyle(Theme.grey).frame(maxWidth: .infinity).padding(.top, 30) }
                ForEach(rows) { r in
                    NavigationLink { CakeRequestDetail(requestId: r.id) } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            HStack { Text(r.name).font(.sized(18, weight: .bold)); Spacer(); Chip(text: requestStatusName(r.status), look: r.status == "new" ? .solidBlack : r.status == "quoted" ? .goldSoft : .grey) }
                            Text(requestKindName(r.kind) + (r.occasion.isEmpty ? "" : " · \(r.occasion)")).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.goldDeep)
                            Text(When.pickup(r.neededAt, today: session.today) + (r.servings > 0 ? " · " + t("serves %d", r.servings) : "")).font(.sized(15))
                            if !r.photos.isEmpty { Label(t("%d pictures", r.photos.count), systemImage: "photo").font(.footnote).foregroundStyle(Theme.grey) }
                        }.frame(maxWidth: .infinity, alignment: .leading).padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 1.5)).foregroundStyle(Theme.black)
                    }
                }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Cake requests", back: true)
        .task(id: filter) { await load() }
        .refreshable { await load() }
        .onChange(of: session.eventTick) { _, _ in Task { await load() } }
        .sheet(isPresented: $adding) { CakeRequestForm(customer: nil, photoUploader: .staff) { adding = false; Task { await load() } } }
    }

    private func load() async {
        let status = filter == "open" ? "?status=new" : filter == "quoted" ? "?status=quoted" : ""
        do { rows = try await session.api.get("/api/cake-requests\(status)", as: CakeRequestList.self).requests; error = nil } catch { self.error = error.localizedDescription }
    }
}

struct CakeRequestDetail: View {
    @EnvironmentObject var session: Session
    let requestId: Int
    @State private var r: CakeRequest?
    @State private var quote = ""
    @State private var deposit = ""
    @State private var note = ""
    @State private var declineNote = ""
    @State private var showDecline = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let r {
                    Card {
                        HStack { Text(r.name).font(Theme.serif(24)); Spacer(); Chip(text: requestStatusName(r.status), look: r.status == "new" ? .solidBlack : .goldSoft) }
                        HStack { Text(verbatim: prettyPhone(r.phone)).font(.sized(16, weight: .semibold)); ContactActions(phone: r.phone) }
                        Text(requestKindName(r.kind) + " · " + When.pickup(r.neededAt, today: session.today)).font(.sized(17, weight: .bold)).foregroundStyle(Theme.goldDeep)
                    }
                    if !r.photos.isEmpty, let base = session.api.baseURL {
                        ScrollView(.horizontal) { HStack { ForEach(r.photos, id: \.self) { f in CachedImage(url: URL(string: "/api/cake-requests/\(r.id)/photos/\(f)", relativeTo: base)).frame(width: 150, height: 150).clipShape(RoundedRectangle(cornerRadius: 12)) } } }
                    }
                    Card {
                        spec(t("Occasion"), r.occasion); spec(t("Serves"), r.servings > 0 ? "\(r.servings)" : ""); spec(t("Tiers"), r.tiers > 1 ? "\(r.tiers)" : "")
                        spec(t("Flavor"), r.flavor); spec(t("Filling"), r.filling); spec(t("Frosting"), r.frosting); spec(t("Design"), r.theme); spec(t("Write on the cake"), r.inscription)
                        spec(t("Allergies"), r.allergies, warn: true); spec(t("Budget"), r.budgetCents > 0 ? money(r.budgetCents) : ""); spec(t("Delivery"), r.deliveryAddress); spec(t("Notes"), r.notes)
                    }
                    if r.status == "new" || r.status == "quoted" {
                        Card(accent: Theme.goldDeep) {
                            Text(r.status == "new" ? t("Price it") : t("Change the price")).font(Theme.serif(20))
                            HStack { TextField(t("Price $"), text: $quote).keyboardType(.decimalPad).field(); TextField(t("Deposit $ (blank = half)"), text: $deposit).keyboardType(.decimalPad).field() }
                            TextField(t("Note for the customer (optional)"), text: $note).field()
                            ErrorLine(text: error)
                            Button(t("Send the price")) { Task { await sendQuote() } }.buttonStyle(GoldButton()).disabled(centsFrom(quote) == nil)
                            if r.status == "quoted" { Button(t("Customer said yes by phone: make the order")) { Task { await accept() } }.buttonStyle(BlackButton()) }
                            Button(t("Decline")) { showDecline = true }.buttonStyle(OutlineButton())
                        }
                    }
                    if r.quoteCents > 0 { Text(t("Priced %@ · deposit %@ · by %@", money(r.quoteCents), money(r.depositCents), r.quotedBy)).font(.footnote).foregroundStyle(Theme.grey) }
                    if let oid = r.orderId { NavigationLink { OrderDetailView(orderId: oid) } label: { Text(t("Open the order")).frame(maxWidth: .infinity, minHeight: 48) }.buttonStyle(.plain).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.black, lineWidth: 2)).font(.sized(17, weight: .semibold)).foregroundStyle(Theme.black) }
                } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
            }.padding(14)
        }
        .background(Theme.paper)
        .brandedBar("Cake request", back: true)
        .task { await load() }
        .alert(t("Decline this request?"), isPresented: $showDecline) {
            TextField(t("Reason for the customer"), text: $declineNote)
            Button(t("Decline"), role: .destructive) { Task { await decline() } }
            Button(t("Cancel"), role: .cancel) { }
        }
    }

    @ViewBuilder private func spec(_ title: String, _ value: String, warn: Bool = false) -> some View {
        if !value.isEmpty { HStack(alignment: .firstTextBaseline) { Text(title).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.grey).frame(width: 120, alignment: .leading); Text(value).font(.sized(16, weight: warn ? .heavy : .medium)); Spacer(minLength: 0) } }
    }

    private func load() async {
        do { let x = try await session.api.get("/api/cake-requests/\(requestId)", as: CakeRequestOne.self).request; r = x; if x.quoteCents > 0 && quote.isEmpty { quote = dollarsText(x.quoteCents); deposit = dollarsText(x.depositCents) } } catch { self.error = error.localizedDescription }
    }
    private func sendQuote() async {
        guard let who = needBoss(session), let q = centsFrom(quote) else { return }
        var body: [String: Any] = ["quote_cents": q, "person_id": who, "staff_note": note]
        if let d = centsFrom(deposit) { body["deposit_cents"] = d }
        do { r = try await session.api.call("POST", "/api/cake-requests/\(requestId)/quote", body: body, as: CakeRequestOne.self).request; error = nil; session.show(t("Price sent to the customer."), quick: true) }
        catch let e as ApiError { error = e.fields.values.first ?? e.message } catch { }
    }
    private func accept() async {
        do { r = try await session.api.call("POST", "/api/cake-requests/\(requestId)/accept", as: CakeRequestOne.self).request; session.show(t("The order was made and sent to the cake section.")) } catch { session.show(error.localizedDescription, urgent: true) }
    }
    private func decline() async {
        do { r = try await session.api.call("POST", "/api/cake-requests/\(requestId)/decline", body: ["note": declineNote], as: CakeRequestOne.self).request } catch { session.show(error.localizedDescription, urgent: true) }
    }
}

/// The cake request form. The same form is used by the counter (phone and walk-in requests) and by the customer app.
struct CakeRequestForm: View {
    enum Uploader { case staff, customer }
    @EnvironmentObject var session: Session
    let customer: (name: String, phone: String)?
    let photoUploader: Uploader
    let done: () -> Void
    @State private var kind = "custom"
    @State private var name = ""
    @State private var phone = ""
    @State private var occasion = ""
    @State private var flavor = ""
    @State private var filling = ""
    @State private var frosting = ""
    @State private var inscription = ""
    @State private var theme = ""
    @State private var allergies = ""
    @State private var notes = ""
    @State private var address = ""
    @State private var servings = ""
    @State private var budget = ""
    @State private var tiers = 1
    @State private var needed = Calendar.current.date(byAdding: .day, value: 7, to: Date()) ?? Date()
    @State private var picks: [PhotosPickerItem] = []
    @State private var images: [UIImage] = []
    @State private var error: String?
    @State private var fields: [String: String] = [:]
    @State private var busy = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Picker("", selection: $kind) { Text(t("Custom")).tag("custom"); Text(t("Wedding")).tag("wedding"); Text(t("Event")).tag("event"); Text(t("Catering")).tag("catering") }.pickerStyle(.segmented)
                    if customer == nil {
                        Labeled(title: t("Name")) { TextField(t("Name"), text: $name).field(error: fields["name"] != nil, mic: $name) }
                        Labeled(title: t("Phone")) { TextField(t("Phone"), text: $phone).keyboardType(.phonePad).field(error: fields["phone"] != nil) }
                    }
                    Labeled(title: t("When do you need it?")) { DatePicker("", selection: $needed, in: Date()..., displayedComponents: [.date, .hourAndMinute]).labelsHidden().frame(maxWidth: .infinity, alignment: .leading) }
                    if let f = fields["needed_at"] { Text(f).font(.sized(14, weight: .semibold)).foregroundStyle(.red) }
                    Labeled(title: t("Occasion")) { TextField(t("Birthday, anniversary, wedding…"), text: $occasion).field() }
                    HStack(spacing: 10) {
                        Labeled(title: t("Serves")) { TextField("20", text: $servings).keyboardType(.numberPad).field(error: fields["servings"] != nil) }
                        Labeled(title: t("Tiers")) { Stepper("\(tiers)", value: $tiers, in: 1...8).padding(.horizontal, 12).frame(minHeight: 48).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.line, lineWidth: 2)) }
                    }
                    Labeled(title: t("Flavor")) { TextField(t("Chocolate, vanilla, lemon…"), text: $flavor).field() }
                    Labeled(title: t("Filling")) { TextField(t("Raspberry, cream, ganache…"), text: $filling).field() }
                    Labeled(title: t("Frosting")) { TextField(t("Buttercream, fondant, glaze…"), text: $frosting).field() }
                    Labeled(title: t("Design: colors and theme")) { TextField(t("What do you picture?"), text: $theme, axis: .vertical).lineLimit(2...5).field(error: fields["theme"] != nil, mic: $theme) }
                    Labeled(title: t("Write on the cake")) { TextField(t("Happy Birthday Dana"), text: $inscription).field(mic: $inscription) }
                    Labeled(title: t("Allergies we must know about")) { TextField(t("No nuts, no sesame…"), text: $allergies).field() }
                    Labeled(title: t("Budget (optional)")) { TextField("$", text: $budget).keyboardType(.decimalPad).field() }
                    Labeled(title: t("Delivery address (leave empty to pick up)")) { TextField(t("Address"), text: $address).field() }
                    Labeled(title: t("Anything else")) { TextField(t("Notes"), text: $notes, axis: .vertical).lineLimit(2...5).field() }
                    Labeled(title: t("Pictures for inspiration")) {
                        ScrollView(.horizontal) { HStack {
                            ForEach(images.indices, id: \.self) { i in Image(uiImage: images[i]).resizable().scaledToFill().frame(width: 84, height: 84).clipShape(RoundedRectangle(cornerRadius: 10)).overlay(alignment: .topTrailing) { Button { images.remove(at: i) } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.white, .black) }.padding(3) } }
                            if images.count < 4 { PhotosPicker(selection: $picks, maxSelectionCount: 4 - images.count, matching: .images) { Image(systemName: "photo.badge.plus").font(.sized(26)).frame(width: 84, height: 84).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 10)).foregroundStyle(Theme.black) } }
                        } }
                    }
                    ErrorLine(text: error)
                    Button { Task { await send() } } label: { Text(busy ? t("Sending…") : t("Send the request")) }.buttonStyle(GoldButton(big: true)).disabled(busy)
                }.padding(16)
            }
            .background(Theme.paper)
            .navigationTitle(t("Cake request")).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button(t("Cancel")) { done() } } }
            .onChange(of: picks) { _, items in Task { await load(items) } }
        }
    }

    private func load(_ items: [PhotosPickerItem]) async {
        for item in items { if let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) { images.append(img) } }
        picks = []
    }

    private func send() async {
        busy = true; defer { busy = false }
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd'T'HH:mm"; f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone(identifier: session.boot?.settings.timezone ?? "America/Los_Angeles")
        let jpegs = images.compactMap { $0.scaledDown(to: 1400).jpegData(compressionQuality: 0.7)?.base64EncodedString() }
        var body: [String: Any] = ["kind": kind, "needed_at": f.string(from: needed), "occasion": occasion, "tiers": tiers, "flavor": flavor, "filling": filling, "frosting": frosting, "inscription": inscription, "theme": theme, "allergies": allergies, "notes": notes, "delivery_address": address, "photos": jpegs]
        if let n = Int(servings) { body["servings"] = n }
        if let b = centsFrom(budget) { body["budget_cents"] = b }
        if customer == nil { body["name"] = name; body["phone"] = phone }
        do {
            _ = try await session.api.raw("POST", photoUploader == .staff ? "/api/cake-requests" : "/api/c/cake-requests", body: body, timeout: 60)
            session.show(t("Request sent."), quick: true); done()
        } catch let e as ApiError { fields = e.fields; error = e.fields.isEmpty ? e.message : nil } catch { }
    }
}

extension UIImage {
    func scaledDown(to maxSide: CGFloat) -> UIImage {
        let longest = max(size.width, size.height)
        guard longest > maxSide else { return self }
        let scale = maxSide / longest
        let newSize = CGSize(width: size.width * scale, height: size.height * scale)
        return UIGraphicsImageRenderer(size: newSize).image { _ in draw(in: CGRect(origin: .zero, size: newSize)) }
    }
}
