import Foundation
import UserNotifications

enum Reminders {
    private static let prefix = "due-"
    private static let lead = 30 * 60

    static func sync(_ d: Dashboard) {
        let center = UNUserNotificationCenter.current()
        let orders = (d.today + d.tomorrow + d.upcoming).filter { $0.status == "open" }
        let upcoming = orders.map { ($0, orderSeconds(from: d.now, to: $0.pickupAt)) }.filter { $0.1 > lead + 10 }.sorted { $0.1 < $1.1 }.prefix(40)
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            guard granted else { return }
            center.getPendingNotificationRequests { pending in
                center.removePendingNotificationRequests(withIdentifiers: pending.map(\.identifier).filter { $0.hasPrefix(prefix) })
                for (order, secs) in upcoming {
                    let content = UNMutableNotificationContent()
                    content.title = t("Due in 30 minutes")
                    let time = When.clock(String(order.pickupAt.dropFirst(11).prefix(5)))
                    content.body = t("#%d %@ is due at %@ and is not ready yet.", order.code, order.customerName.isEmpty ? t("No name") : order.customerName, time)
                    content.sound = .default
                    let trigger = UNTimeIntervalNotificationTrigger(timeInterval: TimeInterval(secs - lead), repeats: false)
                    center.add(UNNotificationRequest(identifier: prefix + String(order.id), content: content, trigger: trigger))
                }
            }
        }
    }
}
