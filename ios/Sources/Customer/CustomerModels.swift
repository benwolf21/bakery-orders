import Foundation

struct CMenuProduct: Codable, Identifiable, Hashable {
    let id: Int; let name: String; let category: String; let priceCents: Int; let family: String; let sizeLabel: String; let label: String
    let image: String?; let description: String; let leadDays: Int; let cutoffTime: String?; let availableFrom: String?; let availableUntil: String?; let soldOut: Bool; let left: Int?; let allergens: [String]?
}
struct LoyaltyRules: Codable, Hashable { let enabled: Bool; let pointsPerDollar: Int; let redeemPoints: Int; let redeemCents: Int }
struct CMenuSettings: Codable {
    let pickupNote: String?; let timezone: String; let hours: [String: [String]]; let closedWeekdays: [Int]; let pickupStepMinutes: Int; let kitchenCloses: String?
    let enabled: Bool; let deliveryEnabled: Bool; let deliveryFeeCents: Int; let deliveryMinCents: Int; let minHoursAhead: Int; let slotCapacity: Int?; let blackoutDates: [String]; let payNow: String
    let loyalty: LoyaltyRules; let cakeDepositPercent: Int
}
struct CMenu: Codable { let bakery: Bakery; let products: [CMenuProduct]; let date: String; let now: String; let settings: CMenuSettings; let customerAllergens: [String] }
struct CProfile: Codable {
    let id: Int; var name: String; let phone: String; var email: String; var language: String; var allergens: [String]; var diet: [String]; var address: String; var birthday: String?; let points: Int; let verified: Bool; let hasAccount: Bool
}
struct CProfileResponse: Codable { let customer: CProfile? }
struct COrderItem: Codable, Identifiable { let productId: Int?; let name: String; let qty: Int; let instructions: String?; let unitPriceCents: Int?; var id: String { "\(productId ?? 0)-\(name)-\(instructions ?? "")" } }
struct COrder: Codable, Identifiable {
    let id: Int; let number: Int; let state: String; let pickupAt: String; let deliveryAddress: String; let deliveryStatus: String; let kind: String; let notes: String; let items: [COrderItem]
    let creditCents: Int; let deliveryFeeCents: Int; let totalCents: Int; let paidCents: Int; let balanceCents: Int; let depositCents: Int; let depositDueCents: Int; let pointsUsed: Int; let canCancel: Bool; let createdAt: String; let photos: Int
}
struct COrderList: Codable { let orders: [COrder] }
struct COrderPayment: Codable { let amountCents: Int; let method: String; let at: String }
struct COrderDetail: Codable { let order: COrder; let payments: [COrderPayment] }
struct COrderOne: Codable { let order: COrder; let duplicate: Bool? }
struct CPayResult: Codable { let status: String; let order: COrder?; let url: String? }
struct CReorder: Codable { struct Line: Codable { let productId: Int; let name: String; let qty: Int; let instructions: String; let priceCents: Int }; let items: [Line]; let unavailable: [String]; let notes: String; let deliveryAddress: String }
struct CLoyalty: Codable {
    struct Row: Codable, Identifiable { let kind: String; let points: Int; let note: String; let at: String; var id: String { "\(at)-\(kind)-\(points)" } }
    let rules: LoyaltyRules; let points: Int; let pending: Int; let verified: Bool; let rewardCents: Int; let pointsToNext: Int; let history: [Row]
}
struct CNotification: Codable, Identifiable { let id: Int; let orderId: Int?; let kind: String; let title: String; let body: String; let createdAt: String; let readAt: String }
struct CNotificationList: Codable { let notifications: [CNotification] }

struct BasketLine: Codable, Identifiable, Hashable {
    var id = UUID()
    let productId: Int; let name: String; let priceCents: Int; var qty: Int; var note: String; let image: String?
}

struct CRequestResult: Codable { let request: CakeRequest }

struct CSlots: Codable { let date: String; let full: [Int] }
