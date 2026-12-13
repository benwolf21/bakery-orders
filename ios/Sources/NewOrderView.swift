import SwiftUI
import PhotosUI

struct CustomerSuggestion: Codable, Identifiable, Hashable { let name: String; let phone: String; var id: String { phone + "|" + name } }
struct CustomersResponse: Codable { let customers: [CustomerSuggestion] }

struct CartLine: Identifiable { let id = UUID(); var productId: Int; var name: String; var priceCents: Int; var qty: Int; var message: String; var precut: Bool; var asksInscription: Bool; var canPrecut: Bool; var openPrice = false
    var instructions: String { ([precut ? "Pre-cut" : ""] + [message.trimmingCharacters(in: .whitespaces)]).filter { !$0.isEmpty }.joined(separator: ", ") }
}

struct NewOrderView: View {
    let editing: Order?
    var onDone: () -> Void
    @EnvironmentObject var session: Session
    @Environment(\.horizontalSizeClass) private var sizeClass

    @State private var lines: [CartLine] = []
    @State private var name = ""
    @State private var phone = ""
    @State private var notes = ""
    @State private var date = Date()
    @State private var time = ""
    @State private var paid = false
    @State private var method = "Cash"
    @State private var discount = 0
    @State private var redeemPoints = 0
    @State private var search = ""
    @State private var category = "All"
    @State private var familyPick: String?
    @State private var errors: [String: String] = [:]
    @State private var topError: String?
    @State private var sending = false
    @State private var token = UUID().uuidString
    @State private var ready = false
    @State private var step = 0
    @State private var deliver = false
    @State private var deliveryAddress = ""
    @State private var openPick: Product?
    @State private var openPriceText = ""
    @State private var suggestions: [CustomerSuggestion] = []
    @State private var suggestTask: Task<Void, Never>?
    @State private var duplicate: OrderSummary?
    @State private var dupConfirmed = false
    @State private var photos: [Data] = []
    @State private var pickerItems: [PhotosPickerItem] = []
    @ObservedObject private var voice = Dictation.shared
    @AppStorage("voiceAutoSave") private var voiceAutoSave = true
    @AppStorage("personId") private var personId = 0
    private var people: [Person] { boot.people ?? [] }
    private var takerId: Int { people.contains { $0.id == personId } ? personId : (people.contains { $0.id == session.me?.id } ? session.me!.id : 0) }
    private var takerChip: some View {
        Menu {
            ForEach(people) { p in Button { personId = p.id } label: { if p.id == takerId { Label(p.name, systemImage: "checkmark") } else { Text(p.name) } } }
        } label: {
            HStack(spacing: 5) {
                Image(systemName: "person.fill").font(.sized(12, weight: .bold))
                Text(people.first { $0.id == takerId }?.name ?? t("Who is taking this?")).font(.sized(14, weight: .bold)).lineLimit(1)
                Image(systemName: "chevron.up.chevron.down").font(.sized(10, weight: .bold))
            }.padding(.horizontal, 11).frame(minHeight: 34).background(takerId == 0 ? AnyShapeStyle(Theme.glowGradient) : AnyShapeStyle(Theme.goldSoft), in: Capsule()).foregroundStyle(takerId == 0 ? Theme.black : Theme.goldDeep).overlay(Capsule().stroke(Theme.line, lineWidth: 1.5))
        }
    }
    @State private var voiceHeard = ""
    @State private var voiceWarnings: [String] = []
    @State private var autoCountdown: Int?
    @State private var autoTask: Task<Void, Never>?

    private var boot: Bootstrap { session.boot! }
    private var tz: TimeZone { TimeZone(identifier: boot.settings.timezone) ?? .current }
    private var calendar: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = tz; return c }
    private var dayString: String { let f = DateFormatter(); f.calendar = calendar; f.timeZone = tz; f.dateFormat = "yyyy-MM-dd"; return f.string(from: date) }
    private var weekday: Int { calendar.component(.weekday, from: date) - 1 }
    private var subtotal: Int { lines.reduce(0) { $0 + $1.priceCents * $1.qty } }
    private var total: Int { Int((Double(subtotal) * Double(100 - discount) / 100).rounded()) }
    private var itemCount: Int { lines.reduce(0) { $0 + $1.qty } }
    private var discountChoices: [Int] { boot.discounts ?? [0, 10, 15, 20, 50] }
    private var categories: [String] { ["All"] + Array(NSOrderedSet(array: boot.products.map(\.category))).compactMap { $0 as? String } }
    private var timeChoices: [(String, String)] {
        let range = boot.settings.hours[String(weekday)] ?? [boot.settings.pickupStart, boot.settings.pickupEnd]
        func mins(_ s: String) -> Int { let p = s.split(separator: ":").compactMap { Int($0) }; return p.count == 2 ? p[0] * 60 + p[1] : 0 }
        let nowMins = dayString == session.today ? mins(String(boot.now.dropFirst(11).prefix(5))) : -1
        var out: [(String, String)] = []; var t = mins(range[0])
        while t <= mins(range[1]) { let v = String(format: "%02d:%02d", t / 60, t % 60); if t > nowMins { out.append((v, When.clock(v))) }; t += max(5, boot.settings.pickupStepMinutes) }
        return out
    }
    private var shownProducts: [Product] {
        let opts: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        let words = search.split(separator: " ").map(String.init)
        return boot.products.filter { p in (category == "All" || p.category == category) && words.allSatisfy { p.name.range(of: $0, options: opts) != nil || p.family.range(of: $0, options: opts) != nil } }
    }

    var body: some View {
        Group {
            if step == 0 { productsScreen } else { reviewScreen }
        }
        .overlay(alignment: .bottomTrailing) { if step == 0, editing == nil, voice.state == .idle { speakButton } }
        .overlay(alignment: .bottom) { if voice.state != .idle { listeningCard } }
        .safeAreaInset(edge: .bottom) { if step == 0, !lines.isEmpty { summaryBar } }
        .overlay { if let fam = familyPick { sizeChooser(fam) } }
        .animation(.easeOut(duration: 0.18), value: familyPick)
        .brandedBar(editing == nil ? "New order" : "Edit order", gear: editing == nil,
                    leading: editing != nil ? AnyView(Button { onDone() } label: { HeaderText(text: t("Close")) }.buttonStyle(.plain)) : nil,
                    trailing: step == 1 ? AnyView(Button { step = 0; topError = nil } label: { HeaderText(text: t("Add items")) }.buttonStyle(.plain)) : nil)
        .alert(t("Price quoted"), isPresented: Binding(get: { openPick != nil }, set: { if !$0 { openPick = nil } })) {
            TextField(t("Price in dollars"), text: $openPriceText).keyboardType(.decimalPad)
            Button(t("Cancel"), role: .cancel) { }
            Button(t("Add")) { if let p = openPick, let c = cents(openPriceText), c > 0 { lines.append(line(for: p, price: c, open: true)) } }
        } message: { Text(openPick?.name ?? "") }
        .confirmationDialog(t("%@ already has order #%d for this day.", duplicate.map { $0.customerName.isEmpty ? t("This customer") : $0.customerName } ?? "", duplicate?.code ?? 0), isPresented: Binding(get: { duplicate != nil }, set: { if !$0 { duplicate = nil } }), titleVisibility: .visible) {
            Button(t("Save as a new order")) { dupConfirmed = true; duplicate = nil; Task { await send() } }
            Button(t("Cancel"), role: .cancel) { }
        }
        .onAppear { if !ready { prepare(); if editing != nil { step = 1 }; ready = true } }
        .onChange(of: name) { _, value in errors["customer_name"] = nil; if phone.isEmpty { suggest(value) } }
        .onChange(of: lines.count) { _, _ in if !hasCustomCake { photos = []; pickerItems = [] } }
        .onChange(of: pickerItems) { _, items in Task { var out: [Data] = []; for item in items { if let d = try? await item.loadTransferable(type: Data.self), let j = jpegData(d) { out.append(j) } }; photos = out } }
        .onChange(of: phone) { _, value in errors["customer_phone"] = nil; lookUp(value); suggest(value) }
        .onChange(of: time) { _, _ in errors["pickup_at"] = nil }
        .onChange(of: date) { _, _ in errors["pickup_at"] = nil }
        .onChange(of: lines.count) { _, _ in errors["items"] = nil }
    }

    private var speakButton: some View {
        Button { Task { await toggleSpeak() } } label: {
            Image(systemName: "mic.fill").font(.sized(24, weight: .bold)).foregroundStyle(Theme.black).frame(width: 62, height: 62)
                .background(Theme.glowGradient, in: Circle()).overlay(Circle().stroke(Theme.goldDeep.opacity(0.5), lineWidth: 1.5)).shadow(color: Theme.gold.opacity(0.5), radius: 12, y: 5)
        }.buttonStyle(.plain).padding(.trailing, 16).padding(.bottom, lines.isEmpty ? 16 : 8).accessibilityLabel("Speak an order")
    }

    private var listeningCard: some View {
        VStack(spacing: 12) {
            if voice.state == .listening {
                HStack(spacing: 4) { ForEach(0..<14, id: \.self) { i in Capsule().fill(Theme.glowGradient).frame(width: 5, height: 8 + voice.level * CGFloat(10 + (i * 7) % 26)) } }.frame(height: 40).animation(.easeOut(duration: 0.08), value: voice.level)
                Text(t("Listening…")).font(.sized(20, weight: .bold))
                Text(t("Say the name, what they want, the day and time.")).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.grey).multilineTextAlignment(.center)
                let heard = voice.latest.isEmpty ? (UserDefaults.standard.string(forKey: "screenshotHeard") ?? "") : voice.latest
                if !heard.isEmpty { Text(verbatim: heard).font(.sized(17, weight: .medium)).italic().foregroundStyle(Theme.grey.opacity(0.7)).multilineTextAlignment(.center).lineLimit(3).truncationMode(.head) }
                HStack(spacing: 10) {
                    Button(t("Cancel")) { voice.cancel() }.buttonStyle(OutlineButton())
                    Button(t("Done")) { Task { await toggleSpeak() } }.buttonStyle(GoldButton())
                }
            } else {
                ProgressView(); Text(voice.modelReady ? t("Writing the order…") : t("Getting the voice ready (first time only)…")).font(.sized(15, weight: .semibold))
            }
        }.padding(18).frame(maxWidth: 420).background(.white, in: RoundedRectangle(cornerRadius: 22)).overlay(RoundedRectangle(cornerRadius: 22).stroke(Theme.goldLine, lineWidth: 2)).shadow(color: .black.opacity(0.18), radius: 18, y: 6).padding(14).padding(.bottom, 4)
    }

    private func toggleSpeak() async {
        if voice.state == .idle { if !(await voice.start()) { session.show(t("The microphone is not available. Check Settings → %@ → Microphone.", Brand.name), urgent: true) } }
        else if voice.state == .listening { let heard = await voice.stop(); await applyHeard(heard) }
    }

    private func startOver() {
        cancelAuto()
        errors = [:]; topError = nil; voiceHeard = ""; voiceWarnings = []
        step = 0; lines = []; name = ""; phone = ""; notes = ""; time = ""; paid = false; discount = 0; redeemPoints = 0; deliver = false; deliveryAddress = ""; photos = []; pickerItems = []; suggestions = []; dupConfirmed = false; token = UUID().uuidString
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
    }

    private func applyHeard(_ spoken: String) async {
        let heard = spoken.replacingOccurrences(of: "\\[[A-Za-z_ ]*\\]|\\([A-Za-z_ ]*\\)", with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !heard.isEmpty else { session.show(t("I did not catch that. Try again."), urgent: true); return }
        do {
            let draft = try await session.api.call("POST", "/api/voice-order", body: ["text": heard], as: VoiceResponse.self).draft
            lines = draft.items.map { i in
                let pre = i.instructions.hasPrefix("Pre-cut")
                var rest = i.instructions; if pre { rest = String(rest.dropFirst(7)).trimmingCharacters(in: CharacterSet(charactersIn: ", ")) }
                return CartLine(productId: i.productId, name: i.name, priceCents: i.priceCents, qty: i.qty, message: rest, precut: pre, asksInscription: i.asksInscription, canPrecut: i.canPrecut)
            }
            name = draft.customerName; phone = draft.customerPhone
            paid = draft.paid; if !draft.paymentMethod.isEmpty { method = draft.paymentMethod }
            discount = draft.discountPercent
            var warnings = draft.warnings
            if draft.pickupAt.count >= 16 {
                if let d = parseDay(String(draft.pickupAt.prefix(10))) { date = d }
                let wanted = String(draft.pickupAt.dropFirst(11).prefix(5))
                if timeChoices.contains(where: { $0.0 == wanted }) { time = wanted } else { time = ""; warnings.append(t("The bakery is not open at %@ that day.", When.clock(wanted))) }
            }
            voiceHeard = heard; voiceWarnings = warnings; topError = nil; errors = [:]
            step = 1
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            let ready = warnings.isEmpty && !lines.isEmpty && !time.isEmpty && (!boot.settings.requiredFields.contains("customer_name") || !name.isEmpty) && (!boot.settings.requiredFields.contains("customer_phone") || !phone.isEmpty)
            if ready && voiceAutoSave { startAutoSave() }
        } catch { session.show(t("Could not turn that into an order. Try again."), urgent: true) }
    }

    private func startAutoSave() {
        autoTask?.cancel(); autoCountdown = 6
        autoTask = Task {
            for i in stride(from: 5, through: 0, by: -1) {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                if Task.isCancelled { return }
                autoCountdown = i
            }
            if !Task.isCancelled { autoCountdown = nil; await send() }
        }
    }

    private func cancelAuto() { autoTask?.cancel(); autoTask = nil; autoCountdown = nil }

    private var summaryBar: some View {
        VStack(spacing: 8) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(lines) { l in
                        Text(verbatim: "\(l.qty)× \(l.name)").font(.sized(14, weight: .semibold)).lineLimit(1).padding(.horizontal, 10).padding(.vertical, 6)
                            .background(Theme.goldSoft, in: Capsule()).overlay(Capsule().stroke(Theme.goldLine, lineWidth: 1.5)).foregroundStyle(Theme.black)
                    }
                }
            }
            Button { step = 1; topError = nil } label: {
                HStack { Text(itemCount == 1 ? t("Review order · 1 item") : t("Review order · %d items", itemCount)); Spacer(); Text(money(subtotal)) }
            }.buttonStyle(GoldButton(big: true))
        }.padding(.horizontal, 14).padding(.vertical, 8).background(Theme.paper.opacity(0.96))
    }

    private func sizeChooser(_ family: String) -> some View {
        let sizes = boot.products.filter { $0.family == family }
        return ZStack {
            Color.black.opacity(0.45).ignoresSafeArea().onTapGesture { familyPick = nil }
            VStack(spacing: 14) {
                photo(sizes.compactMap(\.image).first, height: 150)
                Text(family).font(Theme.serif(26)).multilineTextAlignment(.center)
                Text(t("Pick a size to add to the order")).font(.sized(16, weight: .semibold)).multilineTextAlignment(.center).foregroundStyle(Theme.grey)
                VStack(spacing: 10) {
                    ForEach(sizes) { p in
                        Button { add(p); familyPick = nil } label: {
                            HStack { VStack(alignment: .leading, spacing: 2) { Text(p.sizeLabel.replacingOccurrences(of: #"\s*\([^)]*\)$"#, with: "", options: .regularExpression)).font(.sized(19, weight: .bold)); if let n = servesPeople(p.sizeLabel) { Text(n).font(.sized(15, weight: .medium)).opacity(0.8) } }; Spacer(); Text(money(p.priceCents)).font(.sized(19, weight: .semibold)); Image(systemName: "plus.circle.fill").font(.sized(24, weight: .bold)) }
                                .foregroundStyle(Theme.gold).padding(.horizontal, 18).frame(maxWidth: .infinity, minHeight: 54).background(Theme.black, in: RoundedRectangle(cornerRadius: 14))
                        }.buttonStyle(.plain)
                    }
                }
                Button(t("Cancel")) { familyPick = nil }.font(.sized(17, weight: .semibold)).foregroundStyle(Theme.goldDeep).frame(minHeight: 40)
            }
            .padding(18).frame(maxWidth: 360).background(.white, in: RoundedRectangle(cornerRadius: 22)).overlay(RoundedRectangle(cornerRadius: 22).stroke(Theme.gold, lineWidth: 2)).padding(24)
            .shadow(radius: 20)
        }.transition(.opacity)
    }

    private var reviewScreen: some View {
        VStack(spacing: 8) {
            if let topError { Text(topError).font(.sized(14, weight: .bold)).foregroundStyle(.white).padding(8).frame(maxWidth: .infinity, alignment: .leading).background(Theme.black, in: RoundedRectangle(cornerRadius: 10)).overlay(alignment: .leading) { Rectangle().fill(Theme.gold).frame(width: 5) } }
            if !voiceHeard.isEmpty {
                HStack(alignment: .top, spacing: 6) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(verbatim: "🎙 \(voiceHeard)").font(.sized(13)).lineLimit(2).foregroundStyle(Theme.grey)
                        ForEach(voiceWarnings, id: \.self) { w in Text(verbatim: "• \(w)").font(.sized(13, weight: .bold)).foregroundStyle(Theme.goldDeep) }
                    }
                    Spacer(minLength: 0)
                    Button { startOver() } label: { Image(systemName: "xmark.circle.fill").font(.sized(24)).foregroundStyle(Theme.goldDeep) }.buttonStyle(.plain).accessibilityLabel(t("Cancel this order"))
                }.padding(8).frame(maxWidth: .infinity, alignment: .leading).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 10))
            }
            if editing != nil { Text(verbatim: t("Editing order #%d", editing!.code)).font(.sized(13, weight: .semibold)).padding(8).frame(maxWidth: .infinity, alignment: .leading).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 10)) }
            HStack(spacing: 10) {
                TextField(t("Name") + (boot.settings.requiredFields.contains("customer_name") ? "" : " " + t("(optional)")), text: $name).field(error: errors["customer_name"] != nil, mic: $name)
                DatePicker("Pickup day", selection: $date, in: Date()..., displayedComponents: .date).labelsHidden().environment(\.calendar, calendar).environment(\.timeZone, tz).onChange(of: date) { _, _ in if !timeChoices.contains(where: { $0.0 == time }) { time = "" } }
            }
            HStack(spacing: 10) {
                TextField(t("Phone") + (boot.settings.requiredFields.contains("customer_phone") ? "" : " " + t("(optional)")), text: $phone).keyboardType(.phonePad).field(error: errors["customer_phone"] != nil, mic: $phone, digits: true)
                Picker("Time", selection: $time) { Text(t("Choose time")).tag(""); ForEach(timeChoices, id: \.0) { Text($0.1).tag($0.0) } }.pickerStyle(.menu).tint(Theme.black).padding(.horizontal, 6).frame(minHeight: 44).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(errors["pickup_at"] != nil ? Theme.gold : Theme.line, lineWidth: 2))
            }
            if let e = errors["customer_name"] ?? errors["customer_phone"] ?? errors["pickup_at"] { Text(e).font(.sized(13, weight: .semibold)).foregroundStyle(Theme.goldDeep).frame(maxWidth: .infinity, alignment: .leading) }
            if editing == nil { suggestionRow; CounterCustomerCard(phone: phone, redeemPoints: $redeemPoints); quickWhen }
            Divider()
            orderLines.frame(maxHeight: .infinity)
            Divider()
            TextField(t("Note for this order"), text: $notes).field(mic: $notes)
            HStack(spacing: 8) {
                Text(verbatim: "#\(editing?.code ?? ((boot.dailyCounts?[dayString] ?? 0) + 1))").font(Theme.serif(22))
                if editing == nil, !lines.isEmpty || !name.isEmpty || !phone.isEmpty {
                    Button { startOver() } label: { Label(t("Start over"), systemImage: "arrow.counterclockwise").font(.sized(14, weight: .semibold)).padding(.horizontal, 12).frame(minHeight: 34).background(Theme.goldSoft, in: Capsule()).foregroundStyle(Theme.goldDeep) }.buttonStyle(.plain)
                }
                Spacer()
                Toggle(t("Delivery"), isOn: $deliver).tint(Theme.gold).fixedSize()
            }
            if deliver { TextField(t("Delivery address"), text: $deliveryAddress).field(mic: $deliveryAddress) }
            if editing == nil {
                HStack(spacing: 8) {
                    Picker("Payment", selection: $paid) { Text(t("Not paid")).tag(false); Text(t("Paid")).tag(true) }.pickerStyle(.segmented)
                    if paid { Picker("Method", selection: $method) { ForEach(paymentMethods, id: \.self) { Text(t($0)) } }.pickerStyle(.menu).tint(Theme.black) }
                }
            }
            HStack(spacing: 6) {
                ForEach(discountChoices, id: \.self) { d in
                    Button { discount = d } label: { Text(d == 0 ? t("None") : d == 50 ? t("Employee 50%") : "\(d)%").font(.sized(13, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, minHeight: 36).background(discount == d ? Theme.black : .white, in: Capsule()).foregroundStyle(discount == d ? Theme.gold : Theme.black).overlay(Capsule().stroke(discount == d ? Theme.black : Theme.line, lineWidth: 2)) }.buttonStyle(.plain)
                }
            }
            HStack(spacing: 8) { if editing == nil, !people.isEmpty { takerChip }; if editing == nil, hasCustomCake { photoButton }; if discount > 0 { Text(verbatim: "\(money(subtotal)) − \(discount)%").font(.sized(14)).foregroundStyle(Theme.grey) }; Spacer(); Text(money(total)).font(Theme.serif(26)) }
            if let c = autoCountdown {
                HStack { Image(systemName: "timer"); Text(t("Saving in %d… tap anywhere to stop", c)).font(.sized(14, weight: .bold)); Spacer(); Button(t("Stop")) { cancelAuto() }.font(.sized(14, weight: .bold)).foregroundStyle(Theme.goldDeep) }.padding(.horizontal, 12).frame(height: 40).background(Theme.goldSoft, in: RoundedRectangle(cornerRadius: 10))
            }
            Button { Task { await send() } } label: { Text(sending ? t("Sending…") : editing == nil ? t("Confirm order") : t("Save changes")) }.buttonStyle(BlackButton(big: true)).disabled(sending)
        }.padding(.horizontal, 14).padding(.vertical, 8).frame(maxWidth: 720).frame(maxWidth: .infinity)
        .simultaneousGesture(TapGesture().onEnded { if autoCountdown != nil { cancelAuto() } })
    }

    private var orderLines: some View {
        ScrollView {
            VStack(spacing: 0) {
                if lines.isEmpty { Text(t("Tap a product below to add it.")).foregroundStyle(Theme.grey).padding(.top, 12) }
                ForEach($lines) { $line in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 8) {
                            lineThumb(line.productId)
                            HStack(spacing: 2) {
                                Button { UIImpactFeedbackGenerator(style: .light).impactOccurred(); line.qty -= 1; if line.qty < 1 { lines.removeAll { $0.id == line.id } } } label: {
                                    Image(systemName: line.qty <= 1 ? "trash" : "minus").font(.sized(15, weight: .bold)).frame(width: 36, height: 36).background(.white, in: Circle()).foregroundStyle(line.qty <= 1 ? Theme.grey : Theme.goldDeep)
                                }
                                Text("\(line.qty)").font(.sized(20, weight: .heavy, design: .rounded).monospacedDigit()).frame(minWidth: 30)
                                Button { UIImpactFeedbackGenerator(style: .light).impactOccurred(); line.qty = min(999, line.qty + 1) } label: {
                                    Image(systemName: "plus").font(.sized(15, weight: .bold)).frame(width: 36, height: 36).background(Theme.headGradient, in: Circle()).foregroundStyle(.white)
                                }
                            }
                            .padding(3).background(Theme.goldSoft, in: Capsule()).overlay(Capsule().stroke(Theme.line, lineWidth: 1.5))
                            Text(line.name).font(.sized(17, weight: .semibold)).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
                            Text(money(line.priceCents * line.qty)).font(.sized(17, weight: .semibold))
                        }.buttonStyle(.plain).foregroundStyle(Theme.black)
                        if line.asksInscription || line.canPrecut {
                            HStack(spacing: 8) {
                                if line.asksInscription { TextField(t("Message (optional)"), text: $line.message).font(.sized(15)).padding(.leading, 10).padding(.trailing, 36).frame(minHeight: 36).background(.white, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.line, lineWidth: 1.5)).overlay(alignment: .trailing) { MicButton(text: $line.message, size: 26).padding(.trailing, 5) } }
                                if line.canPrecut { Button { line.precut.toggle() } label: { Text(t("Pre-cut")).font(.sized(14, weight: .bold)).padding(.horizontal, 12).frame(minHeight: 36).background(line.precut ? Theme.black : .white, in: Capsule()).foregroundStyle(line.precut ? Theme.gold : Theme.black).overlay(Capsule().stroke(line.precut ? Theme.black : Theme.goldLine, lineWidth: 2)) }.buttonStyle(.plain) }
                            }
                        }
                    }.padding(.vertical, 8)
                    Divider()
                }
                if let e = errors["items"] { Text(e).font(.sized(13, weight: .semibold)).foregroundStyle(Theme.goldDeep).padding(.top, 4) }
            }
        }
    }

    private var productsScreen: some View {
        VStack(spacing: 10) {
            TextField(t("Search products…"), text: $search).textInputAutocapitalization(.never).autocorrectionDisabled().field(mic: $search)
            ScrollView(.horizontal, showsIndicators: false) { HStack { ForEach(categories, id: \.self) { c in
                Button { category = c } label: { Text(c).font(.sized(15, weight: .semibold)).padding(.horizontal, 14).padding(.vertical, 9).background(category == c ? Theme.black : .white, in: Capsule()).foregroundStyle(category == c ? Theme.gold : Theme.black).overlay(Capsule().stroke(category == c ? Theme.black : Theme.line, lineWidth: 2)) }
            } } }
            let tiles = tilesFor(shownProducts)
            let perRow = sizeClass == .regular ? 4 : 2
            let rows = stride(from: 0, to: tiles.count, by: perRow).map { Array(tiles[$0..<min($0 + perRow, tiles.count)]) }
            ScrollView {
                LazyVStack(spacing: 10) {
                    ForEach(rows, id: \.first!.key) { row in
                        HStack(alignment: .top, spacing: 10) {
                            ForEach(row, id: \.key) { tileView($0) }
                            ForEach(0..<(perRow - row.count), id: \.self) { _ in Color.clear.frame(maxWidth: .infinity) }
                        }.fixedSize(horizontal: false, vertical: true)
                    }
                    if tiles.isEmpty { Text(t("Nothing here.")).foregroundStyle(Theme.grey).padding(.top, 30) }
                }.padding(.bottom, 8)
            }.scrollDismissesKeyboard(.immediately)
        }.padding(.horizontal, 14).padding(.top, 10)
    }

    private func tileView(_ tile: Tile) -> some View {
        Button { tile.action() } label: {
            VStack(alignment: .leading, spacing: 6) {
                photo(tile.image)
                Text(tile.title).fontWeight(.semibold).multilineTextAlignment(.leading).foregroundStyle(Theme.black)
                ForEach(tile.prices, id: \.self) { Text($0).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.black) }
                if !tile.label.isEmpty { Chip(text: tile.label, look: tile.label == t("SOLD OUT TODAY") ? .solidBlack : tile.label == "Dairy" ? .goldOutline : .goldSoft) }
                Spacer(minLength: 0)
                Text(tile.to.uppercased()).font(.sized(11, weight: .bold)).tracking(0.5).foregroundStyle(Theme.goldDeep)
            }.padding(10).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).background(.white, in: RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 2))
        }.buttonStyle(.plain)
    }

    @ViewBuilder private func lineThumb(_ productId: Int) -> some View {
        let path = boot.products.first { $0.id == productId }?.image
        Group {
            if let path, let base = session.api.baseURL {
                CachedImage(url: URL(string: path.replacingOccurrences(of: "/products/", with: "/products/t/"), relativeTo: base)?.absoluteURL)
            } else {
                Image(systemName: "birthday.cake").font(.sized(18)).foregroundStyle(Theme.goldDeep).frame(maxWidth: .infinity, maxHeight: .infinity).background(Theme.goldSoft)
            }
        }.frame(width: 44, height: 44).clipShape(RoundedRectangle(cornerRadius: 10))
    }

    @ViewBuilder private func photo(_ path: String?, height: CGFloat = 110) -> some View {
        if let path, let base = session.api.baseURL {
            let small = height <= 120 ? path.replacingOccurrences(of: "/products/", with: "/products/t/") : path
            CachedImage(url: URL(string: small, relativeTo: base)?.absoluteURL).frame(height: height).frame(maxWidth: .infinity).clipShape(RoundedRectangle(cornerRadius: 12))
        } else {
            Image(systemName: "birthday.cake").font(.sized(28)).foregroundStyle(Theme.goldDeep).frame(height: height).frame(maxWidth: .infinity).background(Theme.goldSoft).clipShape(RoundedRectangle(cornerRadius: 12))
        }
    }

    private struct Tile { let key: String; let title: String; let prices: [String]; let image: String?; let label: String; let to: String; let action: () -> Void }
    private func tilesFor(_ products: [Product]) -> [Tile] {
        var families: [String: [Product]] = [:]
        for p in products where !p.family.isEmpty { families[p.family, default: []].append(p) }
        var seen = Set<String>(); var out: [Tile] = []
        func dept(_ p: Product) -> String { p.departmentIds.compactMap { id in boot.departments.first { $0.id == id }.map { t($0.name) } }.joined(separator: " + ") }
        for p in products {
            if let group = families[p.family], group.count > 1, !p.family.isEmpty {
                if !seen.insert(p.family).inserted { continue }
                out.append(Tile(key: "f-\(p.family)", title: p.family, prices: group.map { "\($0.sizeLabel.replacingOccurrences(of: #"\s*\([^)]*\)$"#, with: "", options: .regularExpression))  \(money($0.priceCents))" }, image: group.compactMap(\.image).first, label: p.label, to: dept(p), action: { familyPick = p.family }))
            } else { out.append(Tile(key: "p-\(p.id)", title: p.name, prices: p.openPrice == true ? [t("Type the price")] : [money(p.priceCents)], image: p.image, label: p.soldOut == true ? t("SOLD OUT TODAY") : p.label, to: dept(p), action: { add(p) })) }
        }
        return out
    }

    private var hasCustomCake: Bool { lines.contains { $0.openPrice } }

    private var suggestionRow: some View {
        let digits = phone.filter { $0.isNumber }
        let shown = suggestions.filter { !($0.phone.filter { $0.isNumber } == digits && $0.name == name) }
        return Group {
            if !shown.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(shown) { c in
                            Button { phone = c.phone; name = c.name; suggestions = []; UIImpactFeedbackGenerator(style: .light).impactOccurred() } label: {
                                HStack(spacing: 6) { Image(systemName: "person.crop.circle").font(.sized(14)); Text(verbatim: "\(c.name.isEmpty ? "—" : c.name) · \(prettyPhone(c.phone))").font(.sized(14, weight: .semibold)) }
                                    .padding(.horizontal, 12).frame(minHeight: 34).background(Theme.goldSoft, in: Capsule()).overlay(Capsule().stroke(Theme.line, lineWidth: 1.5)).foregroundStyle(Theme.black)
                            }.buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    private var quickWhen: some View {
        let closed = boot.settings.closedWeekdays
        var days: [String] = []; var d = session.today
        while days.count < 5 && days.count < 14 { if let p = When.parts(d + "T12:00"), !closed.contains(p.weekday) { days.append(d) }; d = When.addDays(d, 1); if d > When.addDays(session.today, 14) { break } }
        func label(_ day: String) -> String {
            if day == session.today { return t("Today") }
            if day == When.addDays(session.today, 1) { return t("Tomorrow") }
            let f = DateFormatter(); f.locale = Locale(identifier: currentLang.rawValue); f.dateFormat = "EEE d"; return f.string(from: parseDay(day) ?? Date())
        }
        return VStack(spacing: 6) {
            ScrollView(.horizontal, showsIndicators: false) { HStack(spacing: 6) { ForEach(days, id: \.self) { day in chip(label(day), on: dayString == day) { if let x = parseDay(day) { date = x } } } } }
        }
    }

    private func chip(_ text: String, on: Bool, _ action: @escaping () -> Void) -> some View {
        Button { UISelectionFeedbackGenerator().selectionChanged(); action() } label: {
            Text(text).font(.sized(14, weight: .bold)).padding(.horizontal, 12).frame(minHeight: 34)
                .background(on ? AnyShapeStyle(Theme.headGradient) : AnyShapeStyle(Color.white), in: Capsule()).foregroundStyle(on ? Color.white : Theme.black).overlay(Capsule().stroke(on ? Theme.gold : Theme.line, lineWidth: 1.5))
        }.buttonStyle(.plain)
    }

    private var photoButton: some View {
        PhotosPicker(selection: $pickerItems, maxSelectionCount: 3, matching: .images) {
            HStack(spacing: 3) {
                Image(systemName: photos.isEmpty ? "camera" : "camera.fill").font(.sized(15, weight: .bold))
                if !photos.isEmpty { Text("\(photos.count)").font(.sized(13, weight: .heavy)) }
            }.frame(minWidth: 36, minHeight: 34).padding(.horizontal, photos.isEmpty ? 0 : 6).background(photos.isEmpty ? Theme.goldSoft : Theme.goldDeep, in: Capsule()).foregroundStyle(photos.isEmpty ? Theme.goldDeep : Color.white).overlay(Capsule().stroke(Theme.line, lineWidth: 1.5))
        }.accessibilityLabel(t("Add a photo"))
    }

    private func jpegData(_ data: Data) -> Data? {
        guard let img = UIImage(data: data) else { return nil }
        let scale = min(1, 1600 / max(img.size.width, img.size.height))
        let size = CGSize(width: img.size.width * scale, height: img.size.height * scale)
        return UIGraphicsImageRenderer(size: size).image { _ in img.draw(in: CGRect(origin: .zero, size: size)) }.jpegData(compressionQuality: 0.72)
    }

    private func suggest(_ value: String) {
        suggestTask?.cancel()
        let digits = value.filter { $0.isNumber }
        guard editing == nil, digits.count >= 3 || (digits.isEmpty && value.trimmingCharacters(in: .whitespaces).count >= 2) else { suggestions = []; return }
        let q = digits.count >= 3 ? digits : value.trimmingCharacters(in: .whitespaces)
        suggestTask = Task {
            try? await Task.sleep(nanoseconds: 220_000_000)
            guard !Task.isCancelled else { return }
            if let r = try? await session.api.get("/api/customers?q=\(q.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? q)", as: CustomersResponse.self) { suggestions = r.customers }
        }
    }

    private func findDuplicate() async -> OrderSummary? {
        let digits = phone.filter { $0.isNumber }
        guard editing == nil, !dupConfirmed, digits.count >= 7 else { return nil }
        guard let found = try? await session.api.get("/api/orders?q=\(digits)&from=\(dayString)&to=\(dayString)&status=open,ready", as: OrdersList.self) else { return nil }
        return found.orders.first { $0.customerPhone.filter { $0.isNumber } == digits && String($0.pickupAt.prefix(10)) == dayString }
    }

    private func lookUp(_ value: String) {
        let digits = value.filter { $0.isNumber }
        guard editing == nil, name.isEmpty, digits.count >= 10 else { return }
        Task {
            if let found = try? await session.api.get("/api/orders?q=\(digits)", as: OrdersList.self),
               let match = found.orders.first(where: { $0.customerPhone.filter { $0.isNumber } == digits && !$0.customerName.isEmpty }), name.isEmpty {
                name = match.customerName
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
        }
    }

    private func parseDay(_ s: String) -> Date? { let f = DateFormatter(); f.calendar = calendar; f.timeZone = tz; f.dateFormat = "yyyy-MM-dd HH:mm"; return f.date(from: s + " 12:00") }
    private func cents(_ text: String) -> Int? { let clean = text.filter { $0.isNumber || $0 == "." }; guard let d = Double(clean) else { return nil }; return Int((d * 100).rounded()) }

    private func line(for p: Product, price: Int, open: Bool = false) -> CartLine {
        CartLine(productId: p.id, name: p.name, priceCents: price, qty: 1, message: "", precut: false, asksInscription: p.asksInscription, canPrecut: p.canPrecut == true, openPrice: open)
    }

    private func add(_ p: Product) {
        if p.openPrice == true { openPriceText = ""; openPick = p; return }
        if p.soldOut == true { session.show(t("%@ is sold out today. Check with the section before promising it.", p.family.isEmpty ? p.name : p.family), urgent: true) }
        if let i = lines.firstIndex(where: { $0.productId == p.id && $0.message.isEmpty && !$0.precut && !p.asksInscription }) { lines[i].qty += 1 }
        else { lines.append(line(for: p, price: p.priceCents)) }
        session.show(t("Added to the order: %@ · %d in the order", p.name, itemCount), quick: true)
    }

    private func prepare() {
        if let o = editing {
            name = o.customerName; phone = o.customerPhone; notes = o.notes
            deliveryAddress = o.deliveryAddress ?? ""; deliver = !deliveryAddress.isEmpty
            discount = o.discountPercent ?? 0
            if let d = parseDay(String(o.pickupAt.prefix(10))) { date = d }
            time = String(o.pickupAt.dropFirst(11).prefix(5))
            lines = o.items.map { i in
                let p = boot.products.first { $0.id == i.productId }
                var parts = (i.instructions ?? "").components(separatedBy: ", ")
                let pre = parts.first == "Pre-cut"; if pre { parts.removeFirst() }
                return CartLine(productId: i.productId ?? 0, name: i.name, priceCents: i.unitPriceCents ?? 0, qty: i.qty, message: parts.joined(separator: ", "), precut: pre, asksInscription: p?.asksInscription ?? false, canPrecut: p?.canPrecut == true, openPrice: p?.openPrice ?? false)
            }
        } else {
            var day = session.today
            func mins(_ s: String) -> Int { let p = s.split(separator: ":").compactMap { Int($0) }; return p.count == 2 ? p[0] * 60 + p[1] : 0 }
            if let p = When.parts(day + "T12:00"), let r = boot.settings.hours[String(p.weekday)], mins(String(boot.now.dropFirst(11).prefix(5))) >= mins(r[1]) { day = When.addDays(day, 1) }
            for _ in 0..<7 { if let p = When.parts(day + "T12:00"), boot.settings.closedWeekdays.contains(p.weekday) { day = When.addDays(day, 1) } else { break } }
            if let d = parseDay(day) { date = d }
        }
    }

    private func localMissing() -> [String: String] {
        var f: [String: String] = [:]
        let required = session.boot?.settings.requiredFields ?? []
        if required.contains("customer_name") && name.trimmingCharacters(in: .whitespaces).isEmpty { f["customer_name"] = t("Enter the customer name.") }
        if required.contains("customer_phone") && phone.filter({ $0.isNumber }).isEmpty { f["customer_phone"] = t("Enter the customer phone number.") }
        if time.isEmpty { f["pickup_at"] = t("Choose the pickup date and time.") }
        if lines.isEmpty { f["items"] = t("Add at least one product.") }
        return f
    }

    private func send() async {
        sending = true; defer { sending = false }
        let missing = localMissing()
        if !missing.isEmpty {
            errors = missing
            topError = missing.count == 1 ? t("Not sent yet. One thing needs fixing.") : t("Not sent yet. %d things need fixing.", missing.count)
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
            return
        }
        if let dup = await findDuplicate() { duplicate = dup; return }
        var body: [String: Any] = ["customer_name": name, "customer_phone": phone, "notes": notes,
            "pickup_at": time.isEmpty ? "" : "\(dayString)T\(time)",
            "delivery_address": deliver ? deliveryAddress : "",
            "discount_percent": discount,
            "items": lines.map { l -> [String: Any] in var row: [String: Any] = ["product_id": l.productId, "qty": l.qty, "instructions": l.instructions]; if l.openPrice { row["price_cents"] = l.priceCents }; return row }]
        if let a = session.approverId { body["approver_id"] = a }
        if editing == nil, redeemPoints > 0 { body["redeem_points"] = redeemPoints }
        if let o = editing { body["revision"] = o.revision }
        else { if takerId > 0 { body["taken_by"] = takerId }; body["client_token"] = token; body["payment_status"] = paid ? "paid" : "unpaid"; body["payment_method"] = paid ? method : "" }
        do {
            let result = editing == nil ? try await session.api.call("POST", "/api/orders", body: body, as: OrderResponse.self) : try await session.api.call("PUT", "/api/orders/\(editing!.id)", body: body, as: OrderResponse.self)
            if editing == nil, result.duplicate != true {
                let data = photos
                for jpeg in data { try? await session.api.send("POST", "/api/orders/\(result.order.id)/photos", body: ["image_base64": jpeg.base64EncodedString()]) }
                if !phone.filter({ $0.isNumber }).isEmpty { session.confirmText = ConfirmText(phone: phone, name: name, body: session.confirmMessage(code: result.order.code, pickupAt: result.order.pickupAt, totalCents: result.order.totalCents)) }
            }
            session.show(result.duplicate == true ? t("Order #%d was already sent. Nothing was duplicated.", result.order.code) : editing == nil ? t("Order #%d confirmed.", result.order.code) : t("Order #%d updated.", result.order.code), orderId: result.order.id)
            errors = [:]; topError = nil; voiceHeard = ""; voiceWarnings = []; cancelAuto()
            session.ordersTab = dayString > When.addDays(session.today, 6) ? "later" : "day:" + dayString
            if editing == nil { step = 0; lines = []; name = ""; phone = ""; notes = ""; time = ""; paid = false; discount = 0; redeemPoints = 0; deliver = false; deliveryAddress = ""; photos = []; pickerItems = []; suggestions = []; dupConfirmed = false; token = UUID().uuidString; await session.loadBoot() }
            onDone()
        } catch let e as ApiError where e.status == 0 && editing == nil {
            Outbox.shared.add(body: body, token: token, name: name, pickupAt: time.isEmpty ? dayString : "\(dayString)T\(time)", total: total)
            session.show(t("No connection. The order is saved on this phone and will send by itself."), urgent: true)
            errors = [:]; topError = nil; voiceHeard = ""; voiceWarnings = []; cancelAuto()
            step = 0; lines = []; name = ""; phone = ""; notes = ""; time = ""; paid = false; discount = 0; redeemPoints = 0; deliver = false; deliveryAddress = ""; token = UUID().uuidString
            session.ordersTab = nil
            onDone()
        } catch let e as ApiError {
            errors = e.fields
            topError = e.fields.isEmpty ? e.message : (e.fields.count == 1 ? t("Not sent yet. One thing needs fixing.") : t("Not sent yet. %d things need fixing.", e.fields.count))
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
        } catch { topError = error.localizedDescription }
    }
}

func servesPeople(_ size: String) -> String? {
    let s = size.trimmingCharacters(in: .whitespaces)
    if s == "Individual" { return t("1 person") }
    var n: String?
    if let r = s.range(of: #"\d+–\d+(?=\)$)"#, options: .regularExpression) { n = String(s[r]) }
    else if s.hasPrefix("6×6") || s.hasPrefix("6″") { n = "6–8" }
    else if s.hasPrefix("8×8") || s.hasPrefix("8″") { n = "8–10" }
    else if s.hasPrefix("9″") { n = "10–12" }
    return n.map { "\($0) \(t("people"))" }
}
