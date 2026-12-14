import Foundation

// Models for the staff tools added on top of orders: customers, standing orders, cake requests, stock, production, deliveries.

struct HistoryRow: Codable, Identifiable { let id: Int; let dailyNumber: Int; let pickupAt: String; let status: String; let totalCents: Int; let paidCents: Int; let kind: String; let source: String }
struct Favorite: Codable, Identifiable { let name: String; let qty: Int; var id: String { name } }
struct LedgerRow: Codable, Identifiable { let kind: String; let points: Int; let note: String; let at: String; let orderId: Int?; var id: String { "\(at)-\(kind)-\(points)-\(note)" } }
struct CRMCustomer: Codable, Identifiable {
    let id: Int; var name: String; var phone: String; var email: String; var language: String; var notes: String
    var allergens: [String]; var diet: [String]; var tags: [String]; var birthday: String; var address: String
    let points: Int; let verified: Bool; let hasAccount: Bool; let createdAt: String
    let orders: Int?; let spentCents: Int?; let lastPickup: String?; let favorites: [Favorite]?; let history: [HistoryRow]?; let ledger: [LedgerRow]?
}
struct CRMList: Codable { let customers: [CRMCustomer] }
struct CRMOne: Codable { let customer: CRMCustomer }

struct StandingItem: Codable, Identifiable { let productId: Int; let qty: Int; let instructions: String; let name: String; let priceCents: Int; var id: String { "\(productId)-\(instructions)" } }
struct Standing: Codable, Identifiable {
    let id: Int; let customerName: String; let customerPhone: String; let weekdays: [Int]; let pickupTime: String; let items: [StandingItem]
    let deliveryAddress: String; let notes: String; let startDate: String; let endDate: String; let pausedUntil: String; let active: Bool; let nextRuns: [String]
}
struct StandingList: Codable { let standing: [Standing] }

struct CakeRequest: Codable, Identifiable {
    let id: Int; let customerId: Int?; let kind: String; let name: String; let phone: String; let neededAt: String; let occasion: String; let servings: Int; let tiers: Int
    let flavor: String; let filling: String; let frosting: String; let inscription: String; let theme: String; let allergies: String; let budgetCents: Int
    let deliveryAddress: String; let notes: String; let photos: [String]; let status: String; let quoteCents: Int; let depositCents: Int; let staffNote: String; let orderId: Int?; let quotedBy: String; let createdAt: String
}
struct CakeRequestList: Codable { let requests: [CakeRequest] }
struct CakeRequestOne: Codable { let request: CakeRequest; let order: Order? }

struct StockItem: Codable, Identifiable { let id: Int; var name: String; var unit: String; var section: String; var onHand: Double; var lowAt: Double; var supplier: String; var costCents: Int; var active: Bool; let low: Bool }
struct StockList: Codable { let items: [StockItem] }
struct StockLogRow: Codable, Identifiable { let id: Int; let change: Double; let reason: String; let byName: String; let at: String }
struct StockLog: Codable { let log: [StockLogRow] }

// The production endpoint returns only these two fields. Full order details
// use CustomerFlags, which also requires diet and tags.
struct ProductionFlags: Codable { let notes: String; let allergens: [String] }
struct ProdOrder: Codable, Identifiable { let orderId: Int; let number: Int; let customer: String; let time: String; let qty: Int; let instructions: String; let made: Bool; let kind: String; let customerFlags: ProductionFlags?; var id: String { "\(orderId)-\(instructions)-\(qty)" } }
struct CustomerFlags: Codable, Hashable { let notes: String; let allergens: [String]; let diet: [String]; let tags: [String] }
struct ProdLine: Codable, Identifiable { let productId: Int?; let name: String; let family: String; let label: String; let qty: Int; let made: Int; let earliest: String; let orders: [ProdOrder]; var id: String { name } }
struct ProdSection: Codable, Identifiable { let departmentId: Int; let slug: String; let name: String; let totalQty: Int; let madeQty: Int; let orderCount: Int; let lines: [ProdLine]; var id: Int { departmentId } }
struct Production: Codable { let date: String; let sections: [ProdSection] }
struct WeekTop: Codable, Identifiable { let name: String; let qty: Int; var id: String { name } }
struct WeekSection: Codable, Identifiable { let slug: String; let name: String; let totalQty: Int; let orderCount: Int; let top: [WeekTop]; var id: String { slug } }
struct WeekDay: Codable, Identifiable { let date: String; let sections: [WeekSection]; var id: String { date } }
struct ProductionWeek: Codable { let days: [WeekDay] }

struct DeliveryRow: Codable, Identifiable { let id: Int; let number: Int; let customerName: String; let customerPhone: String; let address: String; let pickupAt: String; let status: String; let deliveryStatus: String; let driverId: Int?; let driverName: String; let balanceCents: Int; let feeCents: Int; let items: [String]; let notes: String }
struct Driver: Codable, Identifiable, Hashable { let id: Int; let name: String }
struct DeliveriesResponse: Codable { let date: String; let deliveries: [DeliveryRow]; let drivers: [Driver] }

struct OnlineConfig: Codable { var enabled: Bool; var deliveryEnabled: Bool; var deliveryFeeCents: Int; var deliveryMinCents: Int; var minHoursAhead: Int; var slotCapacity: Int?; var pickupNote: String?; var cateringMinCents: Int?; var cateringLeadDays: Int?; var blackoutDates: [String]; var cancelHours: Int; var payNow: String }
struct LoyaltyConfig: Codable { var enabled: Bool; var pointsPerDollar: Int; var redeemPoints: Int; var redeemCents: Int }
struct OnlineSettingsResponse: Codable { var online: OnlineConfig; var loyalty: LoyaltyConfig; let cakeDepositPercent: Int }

struct AdminProduct: Codable, Identifiable {
    let id: Int; let name: String; let category: String; let priceCents: Int; let active: Bool; let sizeLabel: String; let departmentIds: [Int]
    let allergens: [String]; let suggestedAllergens: [String]; let allergensVerified: Bool; let dailyLimit: Int; let leadDays: Int; let cutoffTime: String?; let availableFrom: String?; let availableUntil: String?; let online: Bool; let description: String
}
struct AdminProductList: Codable { let products: [AdminProduct] }

struct LabelRow: Codable, Identifiable { let itemId: Int?; let name: String; let qty: Int; let instructions: String; let label: String; let allergens: [String]; let allergensConfirmed: Bool; let customerAllergens: [String]; let dietary: String; var id: String { "\(itemId ?? 0)-\(name)" } }
struct LabelOrder: Codable { let id: Int; let number: Int; let customer: String; let pickupAt: String; let phone: String; let delivery: Bool }
struct Labels: Codable { let order: LabelOrder; let labels: [LabelRow] }

let allergenList = ["gluten", "dairy", "eggs", "peanuts", "tree nuts", "sesame", "soy", "fish"]
let dietList = ["dairy-free", "nut-free", "egg-free", "vegan", "low sugar"]

struct RecipeLine: Codable, Identifiable { let itemId: Int; let qty: Double; let name: String; let unit: String; let costCents: Int; var id: Int { itemId } }
struct RecipeResponse: Codable { let lines: [RecipeLine]; let costCents: Int }
struct FeedbackRow: Codable, Identifiable { let id: Int; let rating: Int; let comment: String; let createdAt: String; let number: Int; let orderId: Int; let customer: String }
struct FeedbackResponse: Codable { let feedback: [FeedbackRow]; let average: Double?; let count: Int }

struct ReorderItem: Codable, Identifiable { let id: Int; let name: String; let unit: String; let supplier: String; let onHand: Double; let lowAt: Double; let suggest: Int; let estimateCents: Int }
struct ReorderSupplier: Codable, Identifiable { let supplier: String; let items: [ReorderItem]; let estimateCents: Int; var id: String { supplier } }
struct ReorderResponse: Codable { let suppliers: [ReorderSupplier] }

struct CheckItem: Codable, Identifiable { let id: Int; let title: String; let done: Bool; let by: String; let at: String }
struct CheckList: Codable, Identifiable { let name: String; let items: [CheckItem]; var id: String { name } }
struct Checklist: Codable { let day: String; let lists: [CheckList]; let left: Int }

struct Shift: Codable, Identifiable { let id: Int; let employeeId: Int; let employee: String; let day: String; let startTime: String; let endTime: String; let note: String }
struct ShiftsResponse: Codable { let from: String; let shifts: [Shift]; let people: [Driver] }

struct ClockOpen: Codable { let id: Int; let clockIn: String }
struct ClockStatus: Codable { let open: ClockOpen?; let todayMinutes: Int }
struct HoursPerson: Codable, Identifiable { let employeeId: Int; let name: String; let minutes: Int; let days: Int; let stillIn: Bool; var id: Int { employeeId } }
struct HoursReport: Codable { let from: String; let to: String; let totalMinutes: Int; let people: [HoursPerson] }
func hoursText(_ minutes: Int) -> String { String(format: "%d:%02d", minutes / 60, minutes % 60) }
