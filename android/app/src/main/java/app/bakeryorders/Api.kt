package app.bakeryorders

import android.content.SharedPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNamingStrategy
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

class ApiError(val status: Int, message: String, val fields: Map<String, String> = emptyMap()) : Exception(message)

@OptIn(ExperimentalSerializationApi::class)
val json = Json {
    ignoreUnknownKeys = true
    namingStrategy = JsonNamingStrategy.SnakeCase
    explicitNulls = false
    coerceInputValues = true
}

/** Keeps the session cookie across launches, like the iPhone app's cookie store. */
class SavedCookies(private val prefs: SharedPreferences) : CookieJar {
    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        val sid = cookies.firstOrNull { it.name == "sid" } ?: return
        prefs.edit().putString("cookie:${url.host}:${url.port}", if (sid.expiresAt < System.currentTimeMillis()) null else sid.value).apply()
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val value = prefs.getString("cookie:${url.host}:${url.port}", null) ?: return emptyList()
        return listOf(Cookie.Builder().name("sid").value(value).hostOnlyDomain(url.host).path("/").httpOnly().build())
    }

    fun clear(url: HttpUrl) = prefs.edit().remove("cookie:${url.host}:${url.port}").apply()
}

class Api(private val prefs: SharedPreferences) {
    val cookies = SavedCookies(prefs)
    val client: OkHttpClient = OkHttpClient.Builder()
        .cookieJar(cookies)
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    /** Live updates hold one request open, so they get their own long read timeout. */
    val liveClient: OkHttpClient = client.newBuilder().readTimeout(0, TimeUnit.SECONDS).build()

    var base: HttpUrl? = null
    var language: String = "en"
    var onSignedOut: () -> Unit = {}

    fun url(path: String): HttpUrl? = base?.resolve(path)

    suspend fun raw(method: String, path: String, body: JsonElement? = null): String = withContext(Dispatchers.IO) {
        val target = url(path) ?: throw ApiError(0, t("Enter the server address first."))
        val request = Request.Builder().url(target).header("x-lang", language)
        if (method != "GET") {
            request.header("x-bakery", "1")
            val text = body?.toString() ?: "{}"
            request.method(method, text.toRequestBody("application/json".toMediaType()))
        }
        val response = try {
            client.newCall(request.build()).execute()
        } catch (e: IOException) {
            throw ApiError(0, t("Cannot reach the orders server. Check your phone's internet or Wi-Fi."))
        }
        response.use {
            val text = it.body?.string().orEmpty()
            if (it.code >= 400) {
                val obj = runCatching { json.parseToJsonElement(text).jsonObject }.getOrNull()
                val fields = (obj?.get("fields") as? JsonObject)?.mapValues { (_, v) -> runCatching { v.jsonPrimitive.contentOrNull }.getOrNull().orEmpty() }.orEmpty()
                if (it.code == 401 && path != "/api/login") onSignedOut()
                val message = obj?.get("error")?.let { e -> runCatching { e.jsonPrimitive.contentOrNull }.getOrNull() } ?: t("Something went wrong.")
                throw ApiError(it.code, message, fields)
            }
            text
        }
    }

    suspend inline fun <reified T> get(path: String): T = decode(raw("GET", path))

    suspend inline fun <reified T> call(method: String, path: String, body: JsonElement? = null): T = decode(raw(method, path, body))

    suspend fun send(method: String, path: String, body: JsonElement? = null) {
        raw(method, path, body)
    }

    inline fun <reified T> decode(text: String): T = try {
        json.decodeFromString<T>(text)
    } catch (e: Exception) {
        throw ApiError(0, "The app and the orders server do not match (${e.message?.take(120)}). Update the app.")
    }

    companion object {
        fun address(text: String): HttpUrl? {
            var t = text.trim()
            if (t.isEmpty()) return null
            if (!t.lowercase().startsWith("http")) t = "http://$t"
            return t.trimEnd('/').plus("/").toHttpUrlOrNull()
        }
    }
}
