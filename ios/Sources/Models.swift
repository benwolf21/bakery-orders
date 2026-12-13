import Foundation


struct Employee: Codable, Identifiable { let id: Int; let name: String; let username: String; let role: String; let departmentId: Int?; let active: Bool; let language: String?; let permissions: [String]? }
struct Department: Codable, Identifiable, Hashable { let id: Int; let slug: String; let name: String; let sort: Int? }
struct Product: Codable, Identifiable, Hashable {
    let id: Int; let name: String; let category: String; let priceCents: Int; let asksInscription: Bool; let family: String; let sizeLabel: String; let label: String; let image: String?; let openPrice: Bool?; let soldOut: Bool?; let canPrecut: Bool?; let departmentIds: [Int]
    let allergens: [String]?; let allergensVerified: Bool?; let leftToday: Int?; let dailyLimit: Int?; let description: String?
}
struct Settings: Codable { let requiredFields: [String]; let hours: [String: [String]]; let pickupStart: String; let pickupEnd: String; let pickupStepMinutes: Int; let closedWeekdays: [Int]; let timezone: String }
struct Bakery: Codable { let name: String; let tagline: String; let address: String; let phone: String; let email: String; let website: String; let dietary: String; let about: String; let hours: [String]; let notes: [String] }
struct Person: Codable, Identifiable, Hashable { let id: Int; let name: String; let stationId: Int?; let role: String?; let permissions: [String]? }
struct Bootstrap: Codable { let departments: [Department]; let people: [Person]?; let products: [Product]; let settings: Settings; let bakery: Bakery; let now: String; let discounts: [Int]?; let dailyCounts: [String: Int]? }

struct TaskRow: Codable, Identifiable {
    let id: Int; let departmentId: Int; let status: String; let modified: Bool; let departmentName: String; let departmentSlug: String
    let acknowledgedAt: String?; let readyAt: String?; let items: [OrderItem]?
}
struct LastChange: Codable, Hashable { let at: String; let detail: String }
struct OrderItem: Codable, Identifiable { let id: Int?; let productId: Int?; let name: String; let qty: Int; let unitPriceCents: Int?; let instructions: String?; let was: String?; let made: Bool?; var rowId: String { "\(id ?? 0)-\(name)" } }
struct Payment: Codable, Identifiable { let id: Int; let amountCents: Int; let method: String; let note: String; let recordedByName: String; let recordedAt: String }
struct AuditRow: Codable, Identifiable { let id: Int; let actorName: String; let action: String; let detail: String; let at: String }

struct Order: Codable, Identifiable {
    let id: Int; let number: Int; let source: String; let customerName: String; let customerPhone: String; let pickupAt: String; let notes: String; let deliveryAddress: String?
    let status: String; let totalCents: Int; let paidCents: Int; let takenByName: String; let revision: Int; let createdAt: String
    let paymentStatus: String; let balanceCents: Int; let discountPercent: Int?; let dailyNumber: Int?
    let items: [OrderItem]; let tasks: [TaskRow]; let payments: [Payment]?; let audit: [AuditRow]?; let photos: [String]?; let removedItems: [String]?; let wasPickup: String?; let approval: String?; let approvedBy: String?
    let customerFlags: CustomerFlags?; let depositDueCents: Int?; let depositCents: Int?; let kind: String?; let creditCents: Int?; let deliveryFeeCents: Int?; let driverName: String?; let deliveryStatus: String?; let customerId: Int?
}
struct OrderResponse: Codable { let order: Order; let duplicate: Bool? }

struct SummaryItem: Codable, Hashable { let id: Int?; let made: Bool?; let was: String?; let productId: Int?; let name: String; let qty: Int; let instructions: String?; let unitPriceCents: Int? }
struct OrderSummary: Codable, Identifiable {
    let id: Int; let number: Int; let source: String; let customerName: String; let customerPhone: String; let pickupAt: String; let deliveryAddress: String?
    let status: String; let totalCents: Int; let paidCents: Int; let takenByName: String; let paymentStatus: String; let balanceCents: Int; let discountPercent: Int?; let dailyNumber: Int?
    let tasks: [TaskRow]; let items: [SummaryItem]; let notes: String?; let removedItems: [String]?; let wasPickup: String?; let photos: [String]?; let approval: String?; let approvedBy: String?
}
struct Alert: Codable, Identifiable { let id: String; let type: String; let severity: String; let orderId: Int; let orderNumber: Int; let departmentId: Int?; let message: String }
struct Dashboard: Codable {
    let now: String; let today: [OrderSummary]; let tomorrow: [OrderSummary]; let upcoming: [OrderSummary]; let awaiting: [OrderSummary]
    let preparing: [OrderSummary]; let ready: [OrderSummary]; let completed: [OrderSummary]; let canceled: [OrderSummary]; let alerts: [Alert]
}
struct VoiceItem: Codable { let productId: Int; let name: String; let qty: Int; let priceCents: Int; let canPrecut: Bool; let asksInscription: Bool; let instructions: String }
struct VoiceDraft: Codable { let heard: String; let customerName: String; let customerPhone: String; let pickupAt: String; let items: [VoiceItem]; let paid: Bool; let paymentMethod: String; let discountPercent: Int; let warnings: [String] }
struct VoiceResponse: Codable { let draft: VoiceDraft }
struct OrdersList: Codable { let orders: [OrderSummary] }
struct AlertsResponse: Codable { let alerts: [Alert] }



// Date helpers: the server sends local bakery time as "YYYY-MM-DDTHH:MM" and the app shows it as written.
enum When {
    static let days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    static func parts(_ iso: String) -> (y: Int, m: Int, d: Int, time: String, weekday: Int)? {
        let bits = iso.split(separator: "T"); guard let date = bits.first else { return nil }
        let n = date.split(separator: "-").compactMap { Int($0) }; guard n.count == 3 else { return nil }
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "UTC")!
        guard let d = cal.date(from: DateComponents(year: n[0], month: n[1], day: n[2], hour: 12)) else { return nil }
        return (n[0], n[1], n[2], bits.count > 1 ? String(bits[1].prefix(5)) : "00:00", cal.component(.weekday, from: d) - 1)
    }
    static func clock(_ time: String) -> String {
        let t = time.split(separator: ":").compactMap { Int($0) }; guard t.count >= 2 else { return time }
        return "\(((t[0] + 11) % 12) + 1):" + String(format: "%02d", t[1]) + (t[0] < 12 ? " AM" : " PM")
    }
    static func addDays(_ date: String, _ n: Int) -> String {
        guard let p = parts(date + "T12:00") else { return date }
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "UTC")!
        let base = cal.date(from: DateComponents(year: p.y, month: p.m, day: p.d, hour: 12))!
        let next = cal.date(byAdding: .day, value: n, to: base)!
        let c = cal.dateComponents([.year, .month, .day], from: next)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }
    static func dayShort(_ date: String) -> String {
        guard let p = parts(date + "T12:00") else { return date }
        return "\(Names.months[currentLang]![p.m - 1]) \(p.d)"
    }
    static func dayName(_ date: String, today: String) -> String {
        if date == today { return t("Today") }
        if date == addDays(today, 1) { return t("Tomorrow") }
        guard let p = parts(date + "T12:00") else { return date }
        return "\(Names.days[currentLang]![p.weekday]) \(Names.months[currentLang]![p.m - 1]) \(p.d)"
    }
    static func pickup(_ iso: String, today: String) -> String {
        guard let p = parts(iso) else { return iso }
        return "\(dayName(String(iso.prefix(10)), today: today)) · \(clock(p.time))"
    }
    static func stamp(_ iso: String) -> String {
        guard let p = parts(iso) else { return iso }
        return "\(Names.days[currentLang]![p.weekday]) \(Names.months[currentLang]![p.m - 1]) \(p.d), \(clock(p.time))"
    }
}

extension Order { var code: Int { dailyNumber ?? number } }
extension OrderSummary { var code: Int { dailyNumber ?? number } }
