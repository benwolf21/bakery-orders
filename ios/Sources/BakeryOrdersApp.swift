import SwiftUI

@main
struct BakeryOrdersApp: App {
    @StateObject private var session = Session()
    @Environment(\.scenePhase) private var phase

    init() {
        let bar = UINavigationBarAppearance()
        bar.configureWithOpaqueBackground()
        bar.backgroundColor = UIColor(Theme.black)
        bar.titleTextAttributes = [.foregroundColor: UIColor(Theme.gold)]
        bar.largeTitleTextAttributes = [.foregroundColor: UIColor(Theme.gold)]
        UINavigationBar.appearance().standardAppearance = bar
        UINavigationBar.appearance().scrollEdgeAppearance = bar
        UINavigationBar.appearance().compactAppearance = bar
        UINavigationBar.appearance().tintColor = UIColor(Theme.gold)
        let tabs = UITabBarAppearance()
        tabs.configureWithOpaqueBackground()
        tabs.backgroundColor = UIColor(Theme.black)
        for item in [tabs.stackedLayoutAppearance, tabs.inlineLayoutAppearance, tabs.compactInlineLayoutAppearance] {
            for state in [item.normal, item.selected] { state.badgeBackgroundColor = UIColor(Theme.gold); state.badgeTextAttributes = [.foregroundColor: UIColor(Theme.black)] }
        }
        UITabBar.appearance().standardAppearance = tabs
        UITabBar.appearance().scrollEdgeAppearance = tabs
        UISearchTextField.appearance().overrideUserInterfaceStyle = .dark
        if let path = ProcessInfo.processInfo.environment["BAKERY_TEST_AUDIO"] {
            Task { @MainActor in
                let ok = await Dictation.shared.prepare()
                let text = await Dictation.shared.transcribe(URL(fileURLWithPath: path))
                try? "whisper=\(ok) error=\(Dictation.shared.modelError ?? "-")\n\(text)".write(toFile: path + ".txt", atomically: true, encoding: .utf8)
            }
        }
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .id(session.language.rawValue + session.themeId)
                .modifier(TextSizeWatcher())
                .environment(\.layoutDirection, session.language.rtl ? .rightToLeft : .leftToRight)
                .environmentObject(session)
                .tint(Theme.black)
                .task { await session.start() }
                .onChange(of: phase) { _, now in if now == .active { session.reconnectIfNeeded() } }
        }
    }
}

struct RootView: View {
    @EnvironmentObject var session: Session
    var body: some View {
        ZStack(alignment: .top) {
            Theme.paper.ignoresSafeArea()
            if session.customerMode { CustomerRoot() }
            else if session.starting { VStack { Image("WordmarkBlack").resizable().scaledToFit().frame(width: 260); ProgressView().padding(.top, 20) } }
            else if session.me == nil { SignInView() }
            else if session.boot == nil { VStack(spacing: 12) { ProgressView(); Text(t("Loading the menu…")).foregroundStyle(Theme.grey); Button(t("Try again")) { Task { await session.loadBoot() } }.buttonStyle(OutlineButton()).frame(width: 200) } }
            else {
                #if DEBUG
                if let d = UserDefaults.standard.string(forKey: "debugScreen"), !d.isEmpty { DebugHost(name: d) } else { MainTabs() }
                #else
                MainTabs()
                #endif
            }
            if let banner = session.banner {
                Text(banner.text).font(.sized(16, weight: .semibold)).foregroundStyle(.white).frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 12).padding(.leading, 20).padding(.trailing, 12)
                .overlay(alignment: .leading) { Rectangle().fill(Theme.gold).frame(width: 6).clipShape(RoundedRectangle(cornerRadius: 3)).padding(.vertical, 4).padding(.leading, 6) }
                .background(Theme.black, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.gold, lineWidth: banner.urgent ? 2 : 0))
                .padding(.horizontal, 12).padding(.top, 6).transition(.move(edge: .top).combined(with: .opacity))
                .onTapGesture { session.banner = nil }
            }
        }
        .animation(.easeInOut(duration: 0.25), value: session.banner?.id)
    }
}

struct MainTabs: View {
    @EnvironmentObject var session: Session
    @AppStorage("personId") private var personId = 0
    @Environment(\.openURL) private var openURL
    @State private var selection = "new"
    @State private var showOffline = false
    var body: some View {
        TabView(selection: $selection) {
            NavigationStack { NewOrderView(editing: nil) { selection = "orders" } }.tabItem { Label(t("New order"), systemImage: "plus.circle.fill") }.tag("new")
            NavigationStack { OrdersView() }.tabItem { Label(t("Front"), systemImage: "list.bullet.rectangle") }.tag("orders")
            NavigationStack { StationsHome() }.tabItem { Label(t("My station"), systemImage: "square.grid.2x2.fill") }.tag("stations")
            NavigationStack { MoreView() }.tabItem { Label(t("More"), systemImage: "ellipsis.circle.fill") }.tag("more")
        }
        .toolbarBackground(Theme.headGradient, for: .tabBar)
        .toolbarBackground(.visible, for: .tabBar)
        .tint(Theme.black)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if showOffline {
                HStack(spacing: 10) {
                    Text(t("Can't reach the bakery computer. Orders you take are saved on this phone and sent when it is back."))
                        .font(.sized(14, weight: .semibold)).foregroundStyle(.white).multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    Button { showOffline = false; Task { await session.useDemo() } } label: { Text(t("Use the demo")).font(.sized(14, weight: .bold)).foregroundStyle(Theme.black).padding(.horizontal, 12).padding(.vertical, 8).background(.white, in: Capsule()) }
                    Button { showOffline = false } label: { Image(systemName: "xmark.circle.fill").accessibilityLabel(t("Close")).font(.sized(24)).foregroundStyle(.white.opacity(0.85)).frame(width: 44, height: 44) }
                }
                .frame(maxWidth: .infinity).padding(.leading, 12).padding(.vertical, 2).background(Theme.black)
            }
        }
        .task(id: session.live) {
            if session.live { showOffline = false; return }
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            if !Task.isCancelled { showOffline = !session.live }
        }
        .onAppear { selection = "new" }
        .onChange(of: personId) { _, _ in selection = session.fixedStationId == nil ? "orders" : "stations" }
        .confirmationDialog(t("Text %@ the confirmation?", session.confirmText.map { $0.name.isEmpty ? t("the customer") : $0.name } ?? ""), isPresented: Binding(get: { session.confirmText != nil }, set: { if !$0 { session.confirmText = nil } }), titleVisibility: .visible) {
            Button(t("Text now")) { if let c = session.confirmText, let url = smsURL(c.phone, body: c.body) { openURL(url) }; session.confirmText = nil }
            Button(t("Not now"), role: .cancel) { session.confirmText = nil }
        }
    }
}

extension View {
    func brandedBar(_ title: String, gear: Bool = false, person: Bool = false, back: Bool = false, leading: AnyView? = nil, trailing: AnyView? = nil) -> some View {
        self.navigationTitle(t(title)).toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .top, spacing: 0) { BrandHeader(gear: gear, person: person, back: back, leading: leading, trailing: trailing) }
            .background(Theme.paper)
    }
}

struct HeaderIcon: View {
    let name: String
    var body: some View {
        Image(systemName: name).font(.sized(14, weight: .semibold)).foregroundStyle(Theme.gold)
            .frame(width: 32, height: 32).background(.white.opacity(0.14), in: Circle()).overlay(Circle().stroke(Theme.gold.opacity(0.35), lineWidth: 1))
    }
}

struct HeaderText: View {
    let text: String
    var body: some View { Text(text).font(.sized(15, weight: .semibold)).foregroundStyle(Theme.gold).padding(.horizontal, 12).frame(height: 32).background(.white.opacity(0.14), in: Capsule()).overlay(Capsule().stroke(Theme.gold.opacity(0.35), lineWidth: 1)) }
}

struct BrandHeader: View {
    var gear: Bool
    var person = false
    var back: Bool
    var leading: AnyView?
    var trailing: AnyView?
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        ZStack {
            if gear && person && leading == nil {
                HStack(spacing: 8) {
                    PersonMenu()
                    Image("WordmarkGold").renderingMode(.template).resizable().scaledToFit().frame(height: 56).foregroundStyle(Theme.gold).frame(maxWidth: .infinity)
                    if let trailing { trailing } else { GearButton() }
                }.padding(.horizontal, 14)
            } else {
            Image("WordmarkGold").renderingMode(.template).resizable().scaledToFit().frame(height: 62).foregroundStyle(Theme.gold)
            HStack {
                if let leading { leading }
                else if back { Button { dismiss() } label: { HeaderIcon(name: "chevron.left") }.buttonStyle(.plain) }
                else if gear { if person { PersonMenu() } else { GearButton() } }
                Spacer()
                if let trailing { trailing } else if gear && person { GearButton() }
            }.padding(.horizontal, 14)
            }
        }
        .frame(maxWidth: .infinity).frame(height: 76)
        .background(HeaderBackground().ignoresSafeArea(edges: .top))
    }
}

struct GearButton: View {
    @State private var open = false
    var body: some View {
        Button { open = true } label: { HeaderIcon(name: "gearshape") }
            .buttonStyle(.plain).accessibilityLabel("Settings")
            .sheet(isPresented: $open) { SettingsSheet() }
    }
}

struct SettingsSheet: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack { MoreView(close: { dismiss() }) }.preferredColorScheme(.light)
    }
}

struct ThemePicker: View {
    @EnvironmentObject var session: Session
    var body: some View {
        let all = Palette.all
        let rows = stride(from: 0, to: all.count, by: 6).map { Array(all[$0..<min($0 + 6, all.count)]) }
        return VStack(spacing: 6) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                HStack(spacing: 8) {
                    ForEach(row) { p in
                        let on = session.themeId == p.id
                        Button { UISelectionFeedbackGenerator().selectionChanged(); session.setTheme(p.id) } label: {
                            ZStack {
                                Circle().fill(LinearGradient(colors: p.head, startPoint: .topLeading, endPoint: .bottomTrailing))
                                Circle().trim(from: 0.5, to: 1).rotation(.degrees(-45)).fill(LinearGradient(colors: p.glow, startPoint: .leading, endPoint: .trailing)).opacity(p.mark.isEmpty ? 1 : 0.0)
                                if !p.mark.isEmpty { Text(p.mark).font(.sized(22)) }
                            }
                            .frame(width: 38, height: 38).padding(3)
                            .overlay(Circle().stroke(on ? Theme.black : Color.clear, lineWidth: 2))
                            .overlay(Circle().stroke(Color.black.opacity(0.08), lineWidth: 1).padding(3))
                        }.buttonStyle(.plain)
                    }
                }.frame(maxWidth: .infinity)
            }
        }
    }
}

struct DemoAccount: Codable, Identifiable { let username: String; let name: String; let role: String; var id: String { username } }
struct DemoInfo: Codable { let demo: Bool; let password: String?; let accounts: [DemoAccount]? }

struct SignInView: View {
    @EnvironmentObject var session: Session
    @State private var server = ""
    @State private var username = ""
    @State private var password = ""
    @State private var error: String?
    @State private var busy = false
    @State private var demo: DemoInfo?
    @State private var showServer = false
    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Image("WordmarkBlack").resizable().scaledToFit().frame(width: 300).padding(.top, 40).padding(.bottom, 4)
                HStack(spacing: 8) { ForEach(Lang.allCases) { lang in Button { session.setLanguage(lang) } label: { Text(lang.own).font(.sized(15, weight: .semibold)).padding(.horizontal, 12).padding(.vertical, 8).background(session.language == lang ? Theme.black : .white, in: Capsule()).foregroundStyle(session.language == lang ? Theme.gold : Theme.black).overlay(Capsule().stroke(session.language == lang ? Theme.black : Theme.line, lineWidth: 2)) }.buttonStyle(.plain) } }.padding(.bottom, 6)
                if let demo, demo.demo, let accounts = demo.accounts {
                    VStack(spacing: 10) {
                        Text(t("TAP TO TRY THE APP")).font(.sized(12, weight: .semibold)).tracking(0.6).foregroundStyle(Theme.grey).frame(maxWidth: .infinity, alignment: .leading)
                        ForEach(accounts.filter { ["counter1", "cakes", "tarts", "bread", "kitchen"].contains($0.username) }) { account in
                            Button { Task { await go(account.username, demo.password ?? "") } } label: { Text(t(label(account))) }.buttonStyle(account.username == "counter1" ? AnyButtonStyle(BlackButton(big: true)) : AnyButtonStyle(OutlineButton())).disabled(busy)
                        }
                    }
                }
                ErrorLine(text: error)
                Button { session.customerMode = true } label: { Label(t("I'm a customer: order from %@", Brand.name), systemImage: "bag") }.buttonStyle(GoldButton(big: true))
                Button { Task { busy = true; await session.useDemo(); busy = false } } label: { Text(t("Demo on this phone (no Wi-Fi needed)")) }.buttonStyle(demo == nil ? AnyButtonStyle(BlackButton(big: true)) : AnyButtonStyle(OutlineButton())).disabled(busy)
                DisclosureGroup(isExpanded: $showServer) {
                    VStack(alignment: .leading, spacing: 12) {
                        TextField(t("Username"), text: $username).textInputAutocapitalization(.never).autocorrectionDisabled().textContentType(.username).field()
                        SecureField(t("Password"), text: $password).textContentType(.password).submitLabel(.go).onSubmit { Task { await go(username, password) } }.field()
                        Button { Task { await go(username, password) } } label: { Text(busy ? t("Signing in…") : t("Sign in")) }.buttonStyle(BlackButton()).disabled(busy || username.isEmpty || password.isEmpty)
                        Text(t("SERVER")).font(.sized(12, weight: .semibold)).tracking(0.6).foregroundStyle(Theme.grey)
                        TextField(t("Server address"), text: $server).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).field()
                    }.padding(.top, 10)
                } label: { Text(demo?.demo == true ? t("Sign in with a username") : t("Sign in")).font(.sized(17, weight: .semibold)).foregroundStyle(Theme.black) }
                .tint(Theme.black)
                VStack(spacing: 4) {
                    Text("\(Brand.address) · \(Brand.phone)")
                    Text(t("Sunday to Thursday 7:00 AM to 6:00 PM · Friday 7:00 AM to 2:00 PM · Saturday closed"))
                    Text(t("Every pastry is marked dairy or parve."))
                }.font(.footnote).foregroundStyle(Theme.grey).multilineTextAlignment(.center).padding(.top, 14)
            }.padding(.horizontal, 22)
        }
        .onAppear { server = session.serverText }
        .task { await loadDemo() }
        .onChange(of: server) { _, _ in Task { await loadDemo() } }
    }
    private func label(_ a: DemoAccount) -> String {
        switch a.username { case "counter1": return "Front counter staff"; case "cakes": return "Cakes section"; case "bread": return "Bread section"; case "tarts": return "Tarts section"; case "kitchen": return "Kitchen section"; default: return a.name }
    }
    private func loadDemo() async {
        session.api.baseURL = Session.url(from: server)
        demo = try? await session.api.get("/api/demo", as: DemoInfo.self)
        if demo == nil, session.api.baseURL != nil { error = t("Cannot reach the bakery server. Is your phone on the bakery Wi-Fi?"); showServer = true } else if demo != nil { error = nil }
    }
    private func go(_ user: String, _ pass: String) async {
        busy = true; error = nil
        do { try await session.signIn(server: server, username: user, password: pass) } catch { self.error = error.localizedDescription; password = "" }
        busy = false
    }
}

struct AnyButtonStyle: ButtonStyle {
    private let make: (ButtonStyleConfiguration) -> AnyView
    init<S: ButtonStyle>(_ style: S) { make = { AnyView(style.makeBody(configuration: $0)) } }
    func makeBody(configuration: Configuration) -> some View { make(configuration) }
}

extension View {
    func field(error: Bool = false, mic: Binding<String>? = nil, digits: Bool = false) -> some View {
        self.padding(.leading, 12).padding(.vertical, 12).padding(.trailing, mic == nil ? 12 : 46).frame(minHeight: 48).background(error ? Theme.goldSoft : Color.white, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(error ? Theme.black : Theme.line, lineWidth: error ? 3 : 2))
            .overlay(alignment: .trailing) { if let mic { MicButton(text: mic, digitsOnly: digits, size: 30).padding(.trailing, 9) } }
    }
}

struct MoreView: View {
    @EnvironmentObject var session: Session
    @State private var serverDraft = ""
    var close: (() -> Void)? = nil
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Card {
                    Text(session.me?.name ?? "").font(Theme.serif(22)); Text((session.me?.role ?? "").capitalized).foregroundStyle(Theme.grey)
                    HStack { Circle().fill(session.live ? Theme.gold : .clear).overlay(Circle().stroke(Theme.gold, lineWidth: 2)).frame(width: 10, height: 10); Text(session.live ? "Live updates on" : "Reconnecting…").foregroundStyle(Theme.grey) }
                    if !session.live && !session.isDemo { Text(t("Can't reach the server. Check the address below.")).font(.footnote.weight(.semibold)).foregroundStyle(Theme.goldDeep) }
                    Picker(t("Language"), selection: Binding(get: { session.language }, set: { session.setLanguage($0) })) { ForEach(Lang.allCases) { Text($0.own).tag($0) } }.pickerStyle(.segmented)
                    if session.isStaff { StaffTools() }
                    if session.isStaff { Button { session.customerMode = true } label: { Label(t("See the customer app"), systemImage: "bag") }.buttonStyle(OutlineButton()) }
                    Toggle(t("Voice orders save by themselves"), isOn: Binding(get: { UserDefaults.standard.object(forKey: "voiceAutoSave") as? Bool ?? true }, set: { UserDefaults.standard.set($0, forKey: "voiceAutoSave") })).tint(Theme.goldDeep)
                    Toggle(t("Sound and buzz for new orders"), isOn: Binding(get: { session.soundOn }, set: { session.setSound($0) })).tint(Theme.goldDeep)
                    if session.isDemo {
                        Text(t("You are using the demo on this phone. Nothing here reaches the bakery.")).font(.footnote.weight(.semibold)).foregroundStyle(Theme.goldDeep)
                        Button(t("Start the demo over")) { Task { await session.useDemo(startOver: true) } }.buttonStyle(OutlineButton())
                        Button(t("Use the bakery computer")) { Task { await session.useServer(Session.publicServer) } }.buttonStyle(OutlineButton())
                    } else {
                        Text(t("Connected to: %@", session.serverText)).font(.footnote).foregroundStyle(Theme.grey)
                        Button(t("Demo on this phone (no Wi-Fi needed)")) { Task { await session.useDemo() } }.buttonStyle(OutlineButton())
                    }
                    TextField(t("Server address"), text: $serverDraft).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).field()
                    Button(t("Use this server")) { Task { await session.useServer(serverDraft) } }.buttonStyle(OutlineButton()).disabled(serverDraft.trimmingCharacters(in: .whitespaces).isEmpty || serverDraft == session.serverText)
                    Button(t("Sign out")) { Task { await session.signOut() } }.buttonStyle(OutlineButton())
                    Divider().padding(.top, 4)
                    ThemePicker()
                }
                if let b = session.boot?.bakery {
                    Card {
                        Image("WordmarkBlack").resizable().scaledToFit().frame(width: 230)
                        Text(b.tagline)
                        Text(b.address).fontWeight(.semibold); Text(t("Phone %@", b.phone) + "\n" + b.email)
                        Text(t("Hours")).font(Theme.serif(18)); ForEach(b.hours, id: \.self) { Text($0) }
                        Text(t("Dietary")).font(Theme.serif(18)); Text(b.dietary)
                        Text(t("About")).font(Theme.serif(18)); Text(b.about)
                        Text(t("Good to know")).font(Theme.serif(18)); ForEach(b.notes, id: \.self) { Text("• \($0)") }
                    }.font(.sized(15))
                }
            }.padding(14).foregroundStyle(Theme.black)
        }.onAppear { if serverDraft.isEmpty { serverDraft = session.serverText } }.brandedBar("More", leading: close.map { c in AnyView(Button { c() } label: { HeaderText(text: t("Close")) }.buttonStyle(.plain)) })
    }
}



#if DEBUG
/// Developer aid: `defaults write com.example.bakeryorders debugScreen sales` opens that screen directly so it can be checked without tapping through menus. Not in release builds.
struct DebugHost: View {
    let name: String
    @EnvironmentObject var session: Session
    var body: some View {
        NavigationStack {
            switch name {
            case "sales": SalesView()
            case "prices": PricesView()
            case "stock": InventoryView()
            case "online": OnlineSettingsView()
            case "production": ProductionView()
            case "customers": CustomersView()
            case "cakes": CakeRequestsView()
            case "newcake": Color.clear.sheet(isPresented: .constant(true)) { CakeRequestForm(customer: nil, photoUploader: .staff) { } }
            case "labels": Color.clear.task { await LabelPrinter.print(orderId: 1, session: session) }
            case "productsettings": Color.clear.sheet(isPresented: .constant(true)) { ProductSettingsEditor(productId: UserDefaults.standard.integer(forKey: "debugProduct"), productName: "Almond Croissant") { } }
            case "person": Color.clear.sheet(isPresented: .constant(true)) { PersonEditor(person: Employee(id: 3, name: "Counter 1", username: "counter1", role: "counter", departmentId: nil, active: true, language: "en", permissions: ["points"])) { } }
            case "checklist": ChecklistView()
            case "shifts": ShiftsView()
            case "timeclock": TimeClockView()
            case "business": BusinessView()
            case "giftcards": GiftCardsView()
            case "giftredeem": Color.clear.sheet(isPresented: .constant(true)) { GiftCardRedeemSheet(orderId: UserDefaults.standard.integer(forKey: "debugOrder"), balanceCents: 5250) { } }
            case "soldout": SoldOutView()
            case "people": PeopleView()
            case "reorder": Color.clear.sheet(isPresented: .constant(true)) { ReorderSheet { } }
            case "refund": Color.clear.sheet(isPresented: .constant(true)) { RefundSheet(orderId: 1, paidCents: 5250) { } }
            case "feedback": FeedbackView()
            case "recipe": Color.clear.sheet(isPresented: .constant(true)) { RecipeEditor(productId: UserDefaults.standard.integer(forKey: "debugProduct"), productName: "Croissant, Regular") { } }
            case "order": OrderDetailView(orderId: UserDefaults.standard.integer(forKey: "debugOrder"))
            default: MainTabs()
            }
        }
    }
}
#endif
