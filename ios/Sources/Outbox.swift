import SwiftUI

struct OutboxEntry: Codable, Identifiable {
    let id: String
    let body: Data
    let name: String
    let pickupAt: String
    let total: Int
    var problem: String?
}

@MainActor
final class Outbox: ObservableObject {
    static let shared = Outbox()
    @Published private(set) var entries: [OutboxEntry] = []
    @Published var sending = false
    private let key = "outbox"

    init() {
        if let data = UserDefaults.standard.data(forKey: key), let saved = try? JSONDecoder().decode([OutboxEntry].self, from: data) { entries = saved }
    }

    private func persist() { UserDefaults.standard.set(try? JSONEncoder().encode(entries), forKey: key) }

    func add(body: [String: Any], token: String, name: String, pickupAt: String, total: Int) {
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return }
        guard !entries.contains(where: { $0.id == token }) else { return }
        entries.append(OutboxEntry(id: token, body: data, name: name, pickupAt: pickupAt, total: total))
        persist()
    }

    func discard(_ id: String) { entries.removeAll { $0.id == id }; persist() }

    func flush(_ session: Session) async {
        guard !sending, !entries.isEmpty, session.me != nil else { return }
        sending = true; defer { sending = false }
        var sent = 0
        for entry in entries {
            guard let body = (try? JSONSerialization.jsonObject(with: entry.body)) as? [String: Any] else { discard(entry.id); continue }
            do {
                _ = try await session.api.raw("POST", "/api/orders", body: body)
                discard(entry.id); sent += 1
            } catch let e as ApiError {
                if e.status == 0 { break }
                if let i = entries.firstIndex(where: { $0.id == entry.id }) { entries[i].problem = e.fields.isEmpty ? e.message : Array(e.fields.values).sorted().joined(separator: ", "); persist() }
            } catch { break }
        }
        if sent > 0 {
            session.show(sent == 1 ? t("1 waiting order was sent.") : t("%d waiting orders were sent.", sent), quick: true)
            await session.loadBoot()
            session.eventTick += 1
        }
    }
}

struct OutboxBanner: View {
    @EnvironmentObject var session: Session
    @ObservedObject var outbox = Outbox.shared

    var body: some View {
        if !outbox.entries.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Image(systemName: "wifi.exclamationmark").font(.sized(16, weight: .bold))
                    Text(outbox.entries.count == 1 ? t("1 order is saved on this phone and waiting to send.") : t("%d orders are saved on this phone and waiting to send.", outbox.entries.count)).font(.sized(15, weight: .semibold))
                    Spacer(minLength: 0)
                    Button { Task { await outbox.flush(session) } } label: { if outbox.sending { ProgressView().tint(Theme.black) } else { Text(t("Send now")).font(.sized(15, weight: .bold)).padding(.horizontal, 12).frame(minHeight: 34).background(Theme.glowGradient, in: Capsule()).foregroundStyle(Theme.black) } }.buttonStyle(.plain)
                }
                ForEach(outbox.entries) { e in
                    HStack {
                        Text("\(e.name.isEmpty ? t("No name") : e.name) · \(e.pickupAt.replacingOccurrences(of: "T", with: " ")) · \(money(e.total))").font(.sized(13)).opacity(0.85)
                        Spacer()
                        if let p = e.problem { Text(p).font(.sized(12, weight: .semibold)).foregroundStyle(Theme.gold); Button(t("Remove")) { outbox.discard(e.id) }.font(.sized(12, weight: .bold)).buttonStyle(.plain) }
                    }
                }
            }
            .foregroundStyle(.white).padding(12).background(Theme.black, in: RoundedRectangle(cornerRadius: 14)).padding(.horizontal, 14).padding(.top, 8)
        }
    }
}
