package app.bakeryorders

import android.app.Application
import android.content.Context
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.addJsonObject
import okhttp3.Request
import java.util.UUID

data class Banner(val text: String, val urgent: Boolean = false, val id: Long = System.nanoTime())

data class OutboxEntry(val order: DraftOrder, val problem: String? = null)

class Session(app: Application) : AndroidViewModel(app) {
    private val prefs = app.getSharedPreferences("bakery", Context.MODE_PRIVATE)
    val api = Api(prefs)

    val me = MutableStateFlow<Employee?>(null)
    val boot = MutableStateFlow<Bootstrap?>(null)
    val dashboard = MutableStateFlow<Dashboard?>(null)
    val station = MutableStateFlow<StationTasks?>(null)
    val banner = MutableStateFlow<Banner?>(null)
    val live = MutableStateFlow(false)
    val starting = MutableStateFlow(true)
    val server = MutableStateFlow(prefs.getString("server", DEFAULT_SERVER) ?: DEFAULT_SERVER)
    val language = MutableStateFlow(Lang.entries.firstOrNull { it.code == prefs.getString("lang", "en") } ?: Lang.EN)
    private val _outbox = MutableStateFlow(loadOutbox())
    val outbox: StateFlow<List<OutboxEntry>> = _outbox

    private var events: Job? = null
    private val sending = Mutex()

    init {
        L10n.load(app)
        L10n.lang = language.value
        api.language = language.value.code
        api.base = Api.address(server.value)
        api.onSignedOut = { viewModelScope.launch { dropSession() } }
        viewModelScope.launch { start() }
    }

    val today: String get() = (boot.value?.now ?: dashboard.value?.now ?: "").take(10)
    val isAdmin: Boolean get() = me.value?.role in listOf("owner", "manager")
    val myDepartment: Department? get() = boot.value?.departments?.firstOrNull { it.id == me.value?.departmentId }

    fun show(text: String, urgent: Boolean = false) {
        banner.value = Banner(text, urgent)
    }

    suspend fun start() {
        starting.value = true
        try {
            if (api.base == null) return
            @Serializable data class Me(val employee: Employee? = null)
            val found = runCatching { api.get<Me>("/api/me").employee }.getOrNull()
            if (found != null) {
                signedIn(found)
                return
            }
            @Serializable data class Demo(val demo: Boolean = false, val password: String? = null)
            val demo = runCatching { api.get<Demo>("/api/demo") }.getOrNull()
            if (demo?.demo == true && demo.password != null) runCatching { signIn(server.value, "counter1", demo.password) }
        } finally {
            starting.value = false
        }
    }

    suspend fun signIn(address: String, username: String, password: String) {
        val base = Api.address(address) ?: throw ApiError(0, t("Enter the server address first."))
        server.value = address.trim()
        prefs.edit().putString("server", server.value).apply()
        api.base = base
        @Serializable data class Login(val employee: Employee)
        val result = api.call<Login>("POST", "/api/login", buildJsonObject {
            put("username", username.trim())
            put("password", password)
        })
        signedIn(result.employee)
    }

    private suspend fun signedIn(employee: Employee) {
        me.value = employee
        employee.language?.let { code -> Lang.entries.firstOrNull { it.code == code }?.let { setLanguage(it, tellServer = false) } }
        loadBoot()
        refresh()
        connectEvents()
    }

    suspend fun signOut() {
        runCatching { api.send("POST", "/api/logout") }
        dropSession()
    }

    private fun dropSession() {
        events?.cancel()
        live.value = false
        api.base?.let { api.cookies.clear(it) }
        me.value = null
        dashboard.value = null
        station.value = null
    }

    fun setLanguage(lang: Lang, tellServer: Boolean = true) {
        language.value = lang
        L10n.lang = lang
        api.language = lang.code
        prefs.edit().putString("lang", lang.code).apply()
        if (tellServer && me.value != null) viewModelScope.launch {
            runCatching { api.send("PUT", "/api/me/language", buildJsonObject { put("language", lang.code) }) }
            refresh()
        }
    }

    suspend fun loadBoot() {
        runCatching { api.get<Bootstrap>("/api/bootstrap") }
            .onSuccess { boot.value = it }
            .onFailure { show(it.message ?: t("Something went wrong."), urgent = true) }
    }

    /** Reloads whatever the signed-in person looks at. */
    suspend fun refresh() {
        val who = me.value ?: return
        if (who.role == "department") {
            val slug = myDepartment?.slug ?: return
            runCatching { api.get<StationTasks>("/api/departments/$slug/tasks") }.onSuccess { station.value = it }
        } else {
            runCatching { api.get<Dashboard>("/api/dashboard") }
                .onSuccess { dashboard.value = it }
                .onFailure { if (dashboard.value == null) show(it.message ?: "", urgent = true) }
        }
    }

    suspend fun loadStation(slug: String): StationTasks? =
        runCatching { api.get<StationTasks>("/api/departments/$slug/tasks") }
            .onFailure { show(it.message ?: "", urgent = true) }
            .getOrNull()

    suspend fun order(id: Int): Order? =
        runCatching { api.get<OrderResponse>("/api/orders/$id").order }
            .onFailure { show(it.message ?: "", urgent = true) }
            .getOrNull()

    /** Runs a server action, shows what happened, and reloads. */
    fun act(done: String?, block: suspend () -> Unit) {
        viewModelScope.launch {
            try {
                block()
                done?.let { show(it) }
            } catch (e: ApiError) {
                show(e.message ?: "", urgent = true)
            }
            refresh()
        }
    }

    fun markReady(order: Order) = act(t("Order #%d is ready.", order.code)) { api.send("POST", "/api/orders/${order.id}/ready") }

    fun pickedUp(order: Order, confirmBalance: Boolean = false) = act(t("Order picked up.")) {
        api.send("POST", "/api/orders/${order.id}/collect", buildJsonObject { if (confirmBalance) put("confirm_balance", true) })
    }

    fun ticket(taskId: Int, action: String) = act(null) { api.send("POST", "/api/tasks/$taskId/$action") }

    // --- New orders and the outbox ---

    fun newDraftToken(): String = UUID.randomUUID().toString()

    private fun body(d: DraftOrder): JsonElement = buildJsonObject {
        put("client_token", d.clientToken)
        put("customer_name", d.customerName)
        put("customer_phone", d.customerPhone)
        put("pickup_at", d.pickupAt)
        put("notes", d.notes)
        put("payment_status", if (d.paid) "paid" else "unpaid")
        put("payment_method", if (d.paid) d.paymentMethod else "")
        me.value?.id?.let { put("taken_by", it) }
        putJsonArray("items") {
            d.lines.forEach { l ->
                addJsonObject {
                    put("product_id", l.productId)
                    put("qty", l.qty)
                    put("instructions", l.instructions)
                }
            }
        }
    }

    /**
     * Sends the order. Returns the saved order, or null when it was kept in the outbox
     * because the server could not be reached. Other errors are thrown so the form can show them.
     */
    suspend fun placeOrder(d: DraftOrder): Order? = try {
        val saved = api.call<OrderResponse>("POST", "/api/orders", body(d)).order
        refresh()
        saved
    } catch (e: ApiError) {
        if (e.status != 0) throw e
        keep(d)
        null
    }

    private fun keep(d: DraftOrder) {
        if (_outbox.value.any { it.order.clientToken == d.clientToken }) return
        _outbox.value = _outbox.value + OutboxEntry(d)
        saveOutbox()
    }

    fun discard(token: String) {
        _outbox.value = _outbox.value.filterNot { it.order.clientToken == token }
        saveOutbox()
    }

    fun flushOutbox() {
        viewModelScope.launch {
            if (me.value == null || _outbox.value.isEmpty()) return@launch
            sending.withLock {
                var sent = 0
                for (entry in _outbox.value) {
                    try {
                        api.send("POST", "/api/orders", body(entry.order))
                        discard(entry.order.clientToken)
                        sent += 1
                    } catch (e: ApiError) {
                        if (e.status == 0) break
                        val problem = if (e.fields.isEmpty()) e.message else e.fields.values.sorted().joinToString(", ")
                        _outbox.value = _outbox.value.map { if (it.order.clientToken == entry.order.clientToken) it.copy(problem = problem) else it }
                    }
                }
                if (sent > 0) {
                    show(if (sent == 1) t("1 waiting order was sent.") else t("%d waiting orders were sent.", sent))
                    refresh()
                }
            }
        }
    }

    private fun saveOutbox() {
        val text = json.encodeToString(ListSerializer(DraftOrder.serializer()), _outbox.value.map { it.order })
        prefs.edit().putString("outbox", text).apply()
    }

    private fun loadOutbox(): List<OutboxEntry> = runCatching {
        json.decodeFromString(ListSerializer(DraftOrder.serializer()), prefs.getString("outbox", "[]") ?: "[]").map { OutboxEntry(it) }
    }.getOrDefault(emptyList())

    // --- Live updates (server-sent events) ---

    fun connectEvents() {
        events?.cancel()
        events = viewModelScope.launch {
            var wait = 1_000L
            while (isActive && me.value != null) {
                val target = api.url("/api/events") ?: return@launch
                runCatching {
                    withContext(Dispatchers.IO) {
                        val request = Request.Builder().url(target).header("accept", "text/event-stream").build()
                        api.liveClient.newCall(request).execute().use { response ->
                            if (response.code != 200) throw ApiError(response.code, "no stream")
                            live.value = true
                            wait = 1_000L
                            flushOutbox()
                            refresh()
                            val source = response.body!!.source()
                            while (isActive) {
                                val line = source.readUtf8Line() ?: break
                                if (line.startsWith("data: ")) refresh()
                            }
                        }
                    }
                }
                live.value = false
                delay(wait)
                wait = (wait * 2).coerceAtMost(15_000L)
            }
        }
    }

    companion object {
        /** The Android emulator reaches the computer it runs on at 10.0.2.2. */
        const val DEFAULT_SERVER = "10.0.2.2:3000"
    }
}

/** Pickup times inside the day's opening hours, every step minutes; for today only times still ahead. */
fun pickupTimes(settings: Settings, weekday: Int, nowMinutes: Int = -1): List<String> {
    if (weekday in settings.closedWeekdays) return emptyList()
    val span = settings.hours[weekday.toString()] ?: listOf(settings.pickupStart, settings.pickupEnd)
    fun minutes(s: String) = s.split(":").let { (it.getOrNull(0)?.toIntOrNull() ?: 0) * 60 + (it.getOrNull(1)?.toIntOrNull() ?: 0) }
    val from = minutes(span.getOrElse(0) { settings.pickupStart })
    val to = minutes(span.getOrElse(1) { settings.pickupEnd })
    val step = settings.pickupStepMinutes.coerceAtLeast(5)
    return (from..to step step).filter { it > nowMinutes }.map { "%02d:%02d".format(it / 60, it % 60) }
}
