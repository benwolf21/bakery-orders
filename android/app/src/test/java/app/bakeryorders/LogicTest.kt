package app.bakeryorders

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class LogicTest {
    @After
    fun english() {
        L10n.lang = Lang.EN
    }

    @Test
    fun moneyShowsDollarsAndCents() {
        assertEquals("$23.50", money(2350))
        assertEquals("$0.05", money(5))
        assertEquals("-$4.00", money(-400))
    }

    @Test
    fun pickupTimesFollowTheOpeningHours() {
        val settings = Settings(hours = mapOf("1" to listOf("08:00", "09:00")), pickupStepMinutes = 15, closedWeekdays = listOf(6))
        assertEquals(listOf("08:00", "08:15", "08:30", "08:45", "09:00"), pickupTimes(settings, weekday = 1))
        assertEquals(listOf("08:45", "09:00"), pickupTimes(settings, weekday = 1, nowMinutes = 8 * 60 + 30))
        assertTrue(pickupTimes(settings, weekday = 6).isEmpty())
    }

    @Test
    fun datesReadTheWayTheCounterSaysThem() {
        assertEquals("Today", When.dayName("2026-12-13", "2026-12-13"))
        assertEquals("Tomorrow", When.dayName("2026-12-14", "2026-12-13"))
        assertEquals("Tue Dec 15", When.dayName("2026-12-15", "2026-12-13"))
        assertEquals("2:15 PM", When.clock("14:15"))
        assertEquals("12:00 AM", When.clock("00:00"))
        assertEquals(0, When.weekday("2026-12-13"))
    }

    @Test
    fun translationsFillNumbersInOrder() {
        L10n.use(mapOf("Order #%d is ready." to mapOf("fr" to "La commande n° %d est prête.")))
        L10n.lang = Lang.FR
        assertEquals("La commande n° 7 est prête.", t("Order #%d is ready.", 7))
        L10n.lang = Lang.EN
        assertEquals("Order #7 is ready.", t("Order #%d is ready.", 7))
    }

    @Test
    fun everySharedTranslationFileParses() {
        val shared = File("../../public/app/strings.json")
        if (shared.exists()) assertTrue(L10n.parse(shared.readText()).size > 100)
        val extra = File("src/main/assets/strings-android.json")
        assertTrue(L10n.parse(extra.readText()).values.all { it.keys == setOf("es", "fr", "fa") })
    }

    @Test
    fun readsTheServersSnakeCaseOrders() {
        val text = """{"order":{"id":4,"number":1004,"daily_number":3,"customer_name":"Léa S.","customer_phone":"(310) 555-0107",
            "pickup_at":"2026-12-13T15:15","status":"open","total_cents":6500,"paid_cents":0,"balance_cents":6500,
            "items":[{"id":9,"product_id":2,"name":"Tarte Tatin","qty":1,"unit_price_cents":6500}],
            "tasks":[{"id":11,"department_id":3,"status":"new","modified":true,"department_name":"Tarts","department_slug":"tarts"}],
            "something_new":"ignored"}}"""
        val order = json.decodeFromString<OrderResponse>(text).order
        assertEquals(3, order.code)
        assertEquals("2026-12-13", order.day)
        assertEquals("Tarts", order.tasks.single().departmentName)
        assertTrue(order.tasks.single().modified)
        assertEquals(6500, order.items.single().unitPriceCents)
    }

    @Test
    fun serverAddressesGetASchemeAndATrailingSlash() {
        assertEquals("http://10.0.2.2:3000/", Api.address("10.0.2.2:3000").toString())
        assertEquals("https://orders.example.com/", Api.address(" https://orders.example.com/ ").toString())
        assertEquals(null, Api.address("  "))
    }
}
