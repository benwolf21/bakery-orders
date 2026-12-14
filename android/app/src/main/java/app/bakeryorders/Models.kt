package app.bakeryorders

import kotlinx.serialization.Serializable

@Serializable
data class Employee(
    val id: Int,
    val name: String,
    val username: String,
    val role: String,
    val departmentId: Int? = null,
    val active: Boolean = true,
    val language: String? = null,
    val permissions: List<String>? = null,
)

@Serializable
data class Department(val id: Int, val slug: String, val name: String, val sort: Int? = null)

@Serializable
data class Product(
    val id: Int,
    val name: String,
    val category: String,
    val priceCents: Int,
    val asksInscription: Boolean = false,
    val family: String = "",
    val sizeLabel: String = "",
    val label: String = "",
    val image: String? = null,
    val openPrice: Boolean? = null,
    val soldOut: Boolean? = null,
    val canPrecut: Boolean? = null,
    val departmentIds: List<Int> = emptyList(),
    val allergens: List<String>? = null,
    val leftToday: Int? = null,
    val description: String? = null,
)

@Serializable
data class Settings(
    val requiredFields: List<String> = emptyList(),
    val hours: Map<String, List<String>> = emptyMap(),
    val pickupStart: String = "07:00",
    val pickupEnd: String = "19:00",
    val pickupStepMinutes: Int = 15,
    val closedWeekdays: List<Int> = emptyList(),
    val timezone: String = "",
)

@Serializable
data class Bakery(val name: String = "", val tagline: String = "", val address: String = "", val phone: String = "")

@Serializable
data class Bootstrap(
    val departments: List<Department>,
    val products: List<Product>,
    val settings: Settings,
    val bakery: Bakery = Bakery(),
    val now: String,
)

@Serializable
data class OrderItem(
    val id: Int? = null,
    val productId: Int? = null,
    val name: String,
    val qty: Int,
    val unitPriceCents: Int? = null,
    val instructions: String? = null,
    val was: String? = null,
    val made: Boolean? = null,
)

@Serializable
data class TaskRow(
    val id: Int,
    val departmentId: Int,
    val status: String,
    val modified: Boolean = false,
    val departmentName: String,
    val departmentSlug: String,
    val acknowledgedAt: String? = null,
    val readyAt: String? = null,
    val items: List<OrderItem>? = null,
)

@Serializable
data class Payment(val id: Int, val amountCents: Int, val method: String, val note: String = "", val recordedByName: String = "", val recordedAt: String = "")

@Serializable
data class AuditRow(val id: Int, val actorName: String, val action: String, val detail: String, val at: String)

/** The dashboard's short form and the detail screen's full form share these fields. */
@Serializable
data class Order(
    val id: Int,
    val number: Int,
    val customerName: String = "",
    val customerPhone: String = "",
    val pickupAt: String,
    val notes: String? = null,
    val status: String,
    val totalCents: Int,
    val paidCents: Int = 0,
    val takenByName: String = "",
    val paymentStatus: String = "",
    val balanceCents: Int = 0,
    val dailyNumber: Int? = null,
    val items: List<OrderItem> = emptyList(),
    val tasks: List<TaskRow> = emptyList(),
    val payments: List<Payment>? = null,
    val audit: List<AuditRow>? = null,
    val approval: String? = null,
) {
    val code: Int get() = dailyNumber ?: number
    val day: String get() = pickupAt.take(10)
}

@Serializable
data class OrderResponse(val order: Order, val duplicate: Boolean? = null)

@Serializable
data class Alert(val id: String, val type: String, val severity: String, val orderId: Int, val orderNumber: Int, val departmentId: Int? = null, val message: String)

@Serializable
data class Dashboard(
    val now: String,
    val today: List<Order> = emptyList(),
    val tomorrow: List<Order> = emptyList(),
    val upcoming: List<Order> = emptyList(),
    val alerts: List<Alert> = emptyList(),
) {
    /** Every open order once, soonest pickup first. */
    val all: List<Order> get() = (today + tomorrow + upcoming).distinctBy { it.id }.sortedBy { it.pickupAt }
}

@Serializable
data class StationTasks(val department: Department, val tasks: List<StationTask> = emptyList(), val alerts: List<Alert> = emptyList(), val now: String = "")

@Serializable
data class StationTask(
    val id: Int,
    val orderId: Int,
    val status: String,
    val modified: Boolean = false,
    val number: Int = 0,
    val customerName: String = "",
    val pickupAt: String = "",
    val orderStatus: String = "",
    val lastChange: String = "",
    val items: List<OrderItem> = emptyList(),
) {
    val day: String get() = pickupAt.take(10)
}

/** One line of a new order before it is sent. */
@Serializable
data class DraftLine(val productId: Int, val name: String, val qty: Int, val priceCents: Int, val instructions: String = "")

/** A new order waiting in the outbox; the token lets the server drop a repeat. */
@Serializable
data class DraftOrder(
    val clientToken: String,
    val customerName: String,
    val customerPhone: String,
    val pickupAt: String,
    val notes: String,
    val paid: Boolean,
    val paymentMethod: String,
    val lines: List<DraftLine>,
)

fun money(cents: Int): String {
    val sign = if (cents < 0) "-" else ""
    val c = kotlin.math.abs(cents)
    return "$sign$${c / 100}.${(c % 100).toString().padStart(2, '0')}"
}
