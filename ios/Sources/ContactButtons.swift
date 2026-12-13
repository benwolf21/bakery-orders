import SwiftUI

func phoneDigits(_ phone: String) -> String { phone.filter { $0.isNumber || $0 == "+" } }
func telURL(_ phone: String) -> URL? { URL(string: "tel:" + phoneDigits(phone)) }
func mailURL() -> URL? { URL(string: "mailto:") }
func contactColor(_ icon: String) -> Color {
    switch icon {
    case "phone.fill": return Color(red: 0.20, green: 0.74, blue: 0.33)
    case "message.fill": return Color(red: 0.0, green: 0.48, blue: 1.0)
    default: return Color(red: 0.90, green: 0.26, blue: 0.21)
    }
}
func smsURL(_ phone: String, body: String = "") -> URL? {
    let enc = body.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed)?.replacingOccurrences(of: "&", with: "%26") ?? ""
    return URL(string: "sms:" + phoneDigits(phone) + (body.isEmpty ? "" : "&body=" + enc))
}

extension Session {
    func readyMessage(code: Int) -> String {
        let b = boot?.bakery
        return "\(b?.name ?? Brand.name): your order is ready for pickup. Your pickup number is \(code)." + (b.map { " \($0.address)" } ?? "")
    }
}

struct ContactButtons: View {
    let phone: String
    var size: CGFloat = 38
    @Environment(\.openURL) private var openURL
    var body: some View {
        HStack(spacing: 8) {
            circle("phone.fill", telURL(phone))
            circle("message.fill", smsURL(phone))
            circle("envelope.fill", mailURL())
        }
    }
    private func circle(_ icon: String, _ url: URL?) -> some View {
        Button { if let url { UIImpactFeedbackGenerator(style: .light).impactOccurred(); openURL(url) } } label: {
            Image(systemName: icon).font(.sized(size * 0.42, weight: .bold)).foregroundStyle(.white).frame(width: size, height: size).background(contactColor(icon), in: Circle())
        }.buttonStyle(.plain)
    }
}

struct ContactActions: View {
    let phone: String
    var size: CGFloat = 36
    var code: Int? = nil
    @EnvironmentObject var session: Session
    @Environment(\.openURL) private var openURL
    var body: some View {
        HStack(spacing: 8) {
            icon("phone.fill", telURL(phone))
            if let code {
                Menu {
                    Button { go(smsURL(phone)) } label: { Label(t("New message"), systemImage: "square.and.pencil") }
                    Button { go(smsURL(phone, body: session.readyMessage(code: code))) } label: { Label(t("Order is ready"), systemImage: "checkmark.circle") }
                    Button { go(smsURL(phone, body: session.lateMessage(code: code))) } label: { Label(t("Running late"), systemImage: "clock") }
                    Button { go(smsURL(phone, body: session.substituteMessage(code: code))) } label: { Label(t("Out of an item"), systemImage: "arrow.triangle.2.circlepath") }
                } label: { glyph("message.fill") }
            } else { icon("message.fill", smsURL(phone)) }
            icon("envelope.fill", mailURL())
        }
    }
    private func go(_ url: URL?) { if let url { UIImpactFeedbackGenerator(style: .light).impactOccurred(); openURL(url) } }
    private func glyph(_ name: String) -> some View {
        Image(systemName: name).font(.sized(size * 0.4, weight: .bold)).foregroundStyle(.white).frame(width: size, height: size).background(contactColor(name), in: Circle())
    }
    private func icon(_ name: String, _ url: URL?) -> some View {
        Button { if let url { UIImpactFeedbackGenerator(style: .light).impactOccurred(); openURL(url) } } label: {
            Image(systemName: name).font(.sized(size * 0.4, weight: .bold)).foregroundStyle(.white).frame(width: size, height: size).background(contactColor(name), in: Circle())
        }.buttonStyle(.plain)
    }
}

func prettyPhone(_ phone: String) -> String {
    let d = phone.filter { $0.isNumber }
    let n = d.count == 11 && d.hasPrefix("1") ? String(d.dropFirst()) : d
    guard n.count == 10 else { return phone }
    let a = n.prefix(3), b = n.dropFirst(3).prefix(3), c = n.suffix(4)
    return "(\(a)) \(b)-\(c)"
}

struct ContactPill: View {
    let phone: String
    var size: CGFloat = 34
    var framed = true
    @Environment(\.openURL) private var openURL
    var body: some View {
        HStack(spacing: 6) {
            Button { go(telURL(phone)) } label: {
                Text(verbatim: prettyPhone(phone)).font(.sized(size * 0.44, weight: .semibold, design: .rounded).monospacedDigit()).foregroundStyle(Theme.black).lineLimit(1).minimumScaleFactor(0.8)
            }.buttonStyle(.plain)
            if framed { Rectangle().fill(Theme.line).frame(width: 1.5, height: size * 0.5) }
            HStack(spacing: 4) {
                icon("phone.fill", telURL(phone))
                icon("message.fill", smsURL(phone))
                icon("envelope.fill", mailURL())
            }
        }
        .padding(.leading, framed ? size * 0.38 : 0).padding(.trailing, framed ? 4 : 0).frame(height: framed ? size + 8 : size)
        .background(framed ? Theme.goldSoft : .clear, in: Capsule()).overlay(Capsule().stroke(framed ? Theme.line : .clear, lineWidth: 1.5))
        .fixedSize()
    }
    private func icon(_ name: String, _ url: URL?) -> some View {
        Button { go(url) } label: {
            Image(systemName: name).font(.sized(size * 0.4, weight: .bold)).foregroundStyle(.white).frame(width: size, height: size).background(contactColor(name), in: Circle())
        }.buttonStyle(.plain)
    }
    private func go(_ url: URL?) { if let url { UIImpactFeedbackGenerator(style: .light).impactOccurred(); openURL(url) } }
}
