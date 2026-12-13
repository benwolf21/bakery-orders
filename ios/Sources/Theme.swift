import SwiftUI

struct Palette: Identifiable {
    let id: String; let mark: String
    var flag: [(color: Color, weight: Double)] = []
    let head: [Color]; let glow: [Color]
    let dark, charcoal, accent, accentDeep, soft, softLine, paper, grey, line: Color
    private static func c(_ hex: UInt32) -> Color { Color(red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255) }
    private static func make(_ id: String, mark: String = "", flag: [(UInt32, Double)] = [], head: [UInt32], glow: [UInt32], accent: UInt32, deep: UInt32, soft: UInt32, softLine: UInt32, paper: UInt32, ink: UInt32? = nil, grey: UInt32 = 0x6D6A60, line: UInt32 = 0xE6E2D8) -> Palette {
        Palette(id: id, mark: mark, flag: flag.map { (c($0.0), $0.1) }, head: head.map(c), glow: glow.map(c), dark: c(ink ?? head[0]), charcoal: c(head.last ?? head[0]), accent: c(accent), accentDeep: c(deep), soft: c(soft), softLine: c(softLine), paper: c(paper), grey: c(grey), line: c(line))
    }
    static let all: [Palette] = [
        make("classic", head: [0x0F0F0E, 0x24211A], glow: [0xE2C27B, 0xB98F3E], accent: 0xC9A45C, deep: 0x94722D, soft: 0xF6EED9, softLine: 0xE4D4A8, paper: 0xFBFAF6),
        make("blackwhite", head: [0x000000, 0x1C1C1E], glow: [0xFFFFFF, 0xC4C4C8], accent: 0xFFFFFF, deep: 0x2B2B2E, soft: 0xF0F0F1, softLine: 0xD4D4D8, paper: 0xFFFFFF, grey: 0x66666B, line: 0xE6E6E8),
        make("pink", head: [0xE0408A, 0xF27BB2], glow: [0xFFE6F0, 0xFFB5D3], accent: 0xFFFFFF, deep: 0xC2185B, soft: 0xFFE8F1, softLine: 0xFFC2DB, paper: 0xFFF7FA, ink: 0x3A0F26, grey: 0x7F5F6F, line: 0xF4DCE7),
        make("navy", head: [0x0A1F4D, 0x1B3C8C], glow: [0xFFFFFF, 0xD3DDF5], accent: 0xFFFFFF, deep: 0x1F4AA8, soft: 0xE9EEFA, softLine: 0xBFCBEA, paper: 0xF8FAFF, ink: 0x0A1633, grey: 0x56638A, line: 0xDDE3F2),
        make("metal", head: [0x30343B, 0x7D8592], glow: [0xF6F8FA, 0xA9B0BB], accent: 0xEEF1F4, deep: 0x3F4651, soft: 0xECEEF1, softLine: 0xCDD2DA, paper: 0xF6F7F8, ink: 0x15181C, grey: 0x666C76, line: 0xDEE1E5),
        make("red", head: [0xB3121F, 0xE0303C], glow: [0xFFFFFF, 0xFFD3D6], accent: 0xFFFFFF, deep: 0xB3121F, soft: 0xFFECEE, softLine: 0xF5BCC1, paper: 0xFFF8F8, ink: 0x3A0A10, grey: 0x7A5A5E, line: 0xF3DDE0),
        make("usa", mark: "🇺🇸", flag: [(0x0A3161, 3), (0xB31942, 1), (0xFFFFFF, 1), (0xB31942, 1), (0xFFFFFF, 1), (0xB31942, 1), (0xFFFFFF, 1), (0xB31942, 1)], head: [0x0A2A5E, 0x1F4C9A], glow: [0xFFFFFF, 0xD9E3F7], accent: 0xFFFFFF, deep: 0xB22234, soft: 0xFDECEE, softLine: 0xF1BFC6, paper: 0xFAFBFE, ink: 0x0A1F44, grey: 0x5B6682, line: 0xE1E5EF),
        make("mexico", mark: "🇲🇽", flag: [(0x006847, 1), (0xFFFFFF, 1), (0xCE1126, 1)], head: [0x04503A, 0x0C8A5F], glow: [0xFFFFFF, 0xE0F2E8], accent: 0xFFFFFF, deep: 0xC8102E, soft: 0xFDECEE, softLine: 0xF1BFC6, paper: 0xFAFDFB, ink: 0x06281D, grey: 0x56685F, line: 0xDDE9E2),
        make("guatemala", mark: "🇬🇹", flag: [(0x4997D0, 1), (0xFFFFFF, 1), (0x4997D0, 1)], head: [0x2578B5, 0x4A9ED8], glow: [0xFFFFFF, 0xF4E6B8], accent: 0xFFFFFF, deep: 0xA27B14, soft: 0xFBF3DC, softLine: 0xE8D597, paper: 0xFBFDFF, ink: 0x0C2740, grey: 0x556B7C, line: 0xDDE8F0),
        make("france", mark: "🇫🇷", flag: [(0x002395, 1), (0xFFFFFF, 1), (0xED2939, 1)], head: [0x1C3BB0, 0x3F68E4], glow: [0xFFFFFF, 0xFFD6DA], accent: 0xFFFFFF, deep: 0xD91E32, soft: 0xFFECEE, softLine: 0xF6BDC4, paper: 0xFAFBFF, ink: 0x0B1A5C, grey: 0x5A6286, line: 0xE0E4F2),
        make("iran", mark: "🇮🇷", flag: [(0x239F40, 1), (0xFFFFFF, 1), (0xDA0000, 1)], head: [0x0F6B2A, 0x27A648], glow: [0xFFFFFF, 0xD9F1E0], accent: 0xFFFFFF, deep: 0xC40000, soft: 0xE8F6EC, softLine: 0xBCE0C8, paper: 0xFAFDFB, ink: 0x07260F, grey: 0x56695C, line: 0xDCEADF),
        make("israel", mark: "🇮🇱", flag: [(0x0038B8, 1), (0xFFFFFF, 3), (0x0038B8, 1)], head: [0x0A3AA8, 0x2E62D8], glow: [0xFFFFFF, 0xDCE6FA], accent: 0xFFFFFF, deep: 0x0A3AA8, soft: 0xE8EFFC, softLine: 0xBFD0F3, paper: 0xF9FBFF, ink: 0x0A1E55, grey: 0x56638A, line: 0xDDE4F4),
    ]
    static func named(_ id: String?) -> Palette { all.first { $0.id == id } ?? all[0] }
}

enum Theme {
    static var palette = Palette.named(UserDefaults.standard.string(forKey: "theme"))
    static var black: Color { palette.dark }
    static var charcoal: Color { palette.charcoal }
    static var gold: Color { palette.accent }
    static var goldDeep: Color { palette.accentDeep }
    static var goldSoft: Color { palette.soft }
    static var goldLine: Color { palette.softLine }
    static var paper: Color { palette.paper }
    static var grey: Color { palette.grey }
    static var line: Color { palette.line }
    static var headGradient: LinearGradient { LinearGradient(colors: palette.head, startPoint: .topLeading, endPoint: .bottomTrailing) }
    static var glowGradient: LinearGradient { LinearGradient(colors: palette.glow, startPoint: .topLeading, endPoint: .bottomTrailing) }
    static func serif(_ size: CGFloat, _ weight: Font.Weight = .semibold) -> Font { .sized(size, weight: weight, design: .serif) }
}

struct BlackButton: ButtonStyle {
    var big = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.sized(big ? 19 : 17, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, minHeight: big ? 58 : 48)
            .padding(.horizontal, 14).background(Theme.headGradient.opacity(configuration.isPressed ? 0.8 : 1), in: RoundedRectangle(cornerRadius: 12)).foregroundStyle(.white)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.glowGradient, lineWidth: 1.5))
            .shadow(color: Theme.gold.opacity(0.25), radius: 8, y: 3)
    }
}
struct GoldButton: ButtonStyle {
    var big = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.sized(big ? 19 : 17, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, minHeight: big ? 58 : 48)
            .padding(.horizontal, 14).background(Theme.glowGradient.opacity(configuration.isPressed ? 0.8 : 1), in: RoundedRectangle(cornerRadius: 12)).foregroundStyle(Theme.black)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.goldDeep.opacity(0.6), lineWidth: 1.5))
            .shadow(color: Theme.gold.opacity(0.35), radius: 8, y: 3)
    }
}
struct OutlineButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.sized(17, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, minHeight: 48).padding(.horizontal, 14)
            .background(.white.opacity(configuration.isPressed ? 0.7 : 1), in: RoundedRectangle(cornerRadius: 12)).foregroundStyle(Theme.black)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.black, lineWidth: 2))
    }
}

struct Card<Content: View>: View {
    var accent: Color = Theme.gold
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 10) { content }
            .padding(14).frame(maxWidth: .infinity, alignment: .leading)
            .background(.white, in: RoundedRectangle(cornerRadius: 14))
            .overlay(alignment: .top) { UnevenRoundedRectangle(topLeadingRadius: 14, topTrailingRadius: 14).fill(accent).frame(height: 3) }
            .shadow(color: .black.opacity(0.07), radius: 6, y: 2)
    }
}

struct Chip: View {
    enum Look { case solidBlack, goldOutline, goldSoft, solidGold, grey, plain }
    var text: String
    var look: Look = .plain
    var icon: String? = nil
    var body: some View {
        HStack(spacing: 5) {
            if let icon { Text(icon).font(.sized(11)).foregroundStyle(look == .solidBlack ? Theme.gold : Theme.black) }
            Text(text).font(.sized(14, weight: look == .solidGold ? .bold : .semibold))
                .strikethrough(look == .grey)
        }
        .padding(.horizontal, 10).padding(.vertical, 5)
        .foregroundStyle(look == .solidBlack ? Color.white : look == .grey ? Theme.grey : Theme.black)
        .background(background, in: Capsule())
        .overlay(Capsule().stroke(stroke, lineWidth: 2))
    }
    private var background: Color {
        switch look { case .solidBlack: return Theme.black; case .goldOutline: return .white; case .goldSoft: return Theme.goldSoft; case .solidGold: return Theme.gold; case .grey: return Color(white: 0.91); case .plain: return Color(white: 0.94) }
    }
    private var stroke: Color {
        switch look { case .goldOutline: return Theme.gold; case .goldSoft: return Theme.goldLine; case .solidGold: return Theme.goldDeep; case .solidBlack: return Theme.black; default: return .clear }
    }
}

struct StatusChip: View {
    let status: String
    var name: String? = nil
    var changed = false
    var body: some View {
        let label = (name.map { "\(t($0)): " } ?? "") + statusLabel(status)
        HStack(spacing: 4) {
            Chip(text: label, look: look, icon: ["new": "●", "acknowledged": "✓", "preparing": "◔", "ready": "✔", "canceled": "✕"][status])
            if changed && status != "canceled" { Text("CHANGED").font(.sized(11, weight: .heavy)).padding(.horizontal, 6).padding(.vertical, 2).background(Theme.gold, in: RoundedRectangle(cornerRadius: 6)).foregroundStyle(Theme.black) }
        }
    }
    private var look: Chip.Look {
        switch status { case "new": return .solidBlack; case "acknowledged": return .goldOutline; case "preparing": return .goldSoft; case "ready": return .solidGold; default: return .grey }
    }
}

struct ErrorLine: View {
    let text: String?
    var body: some View { if let text, !text.isEmpty { Text("⚠ \(text)").font(.sized(15, weight: .bold)).foregroundStyle(Theme.black) } }
}

func money(_ cents: Int) -> String { String(format: "$%d.%02d", abs(cents) / 100, abs(cents) % 100) }


struct HeaderBackground: View {
    var body: some View {
        let flag = Theme.palette.flag
        ZStack {
            Theme.headGradient
            if let a = flag.first, let b = flag.last(where: { $0.color != flag.first?.color }) ?? flag.last {
                RadialGradient(colors: [a.color.opacity(0.9), .clear], center: .bottomLeading, startRadius: 0, endRadius: 300)
                RadialGradient(colors: [b.color.opacity(0.95), .clear], center: .bottomTrailing, startRadius: 0, endRadius: 330)
            }
        }
    }
}


/// Text that grows with the phone's Larger Text setting (a little less than the system, so layouts hold), and never gets smaller.
enum TextScale {
    static func scaled(_ size: CGFloat) -> CGFloat { min(UIFontMetrics.default.scaledValue(for: size), size * 1.3) }
}
extension Font {
    static func sized(_ size: CGFloat, weight: Font.Weight = .regular, design: Font.Design = .default) -> Font { .system(size: TextScale.scaled(size), weight: weight, design: design) }
}
/// Rebuilds the screen when the Larger Text setting changes, so every size above is read again.
struct TextSizeWatcher: ViewModifier {
    @Environment(\.dynamicTypeSize) private var size
    func body(content: Content) -> some View { content.id(size) }
}


/// The bakery's name and contact details as the server last told us (remembered, so they show before signing in).
/// The demo bakery is only the starting value; the owner changes it in More → Business details.
enum Brand {
    private static let d = UserDefaults.standard
    static var name: String { d.string(forKey: "brandName") ?? "Petit Pain Bakery" }
    static var address: String { d.string(forKey: "brandAddress") ?? "100 Example Street, Springfield" }
    static var phone: String { d.string(forKey: "brandPhone") ?? "(555) 010-0100" }
    static var street: String { address.split(separator: ",").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? address }
    static func update(_ b: Bakery) { d.set(b.name, forKey: "brandName"); d.set(b.address, forKey: "brandAddress"); d.set(b.phone, forKey: "brandPhone") }
}
