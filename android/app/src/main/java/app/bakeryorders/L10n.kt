package app.bakeryorders

import android.content.Context
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** English, Spanish, French and Farsi, from the same strings.json the web app uses. */
enum class Lang(val code: String, val label: String, val rtl: Boolean = false) {
    EN("en", "English"),
    ES("es", "Español"),
    FR("fr", "Français"),
    FA("fa", "فارسی", rtl = true),
}

object L10n {
    @Volatile var lang: Lang = Lang.EN
    private var table: Map<String, Map<String, String>> = emptyMap()

    fun load(context: Context) {
        fun read(name: String) = runCatching {
            parse(context.assets.open(name).bufferedReader().use { it.readText() })
        }.getOrDefault(emptyMap())
        table = read("strings.json") + read("strings-android.json")
    }

    fun parse(text: String): Map<String, Map<String, String>> =
        Json.parseToJsonElement(text).jsonObject.mapValues { (_, v) ->
            (v as JsonObject).mapValues { (_, s) -> s.jsonPrimitive.content }
        }

    fun use(parsed: Map<String, Map<String, String>>) {
        table = parsed
    }

    fun lookup(key: String): String = if (lang == Lang.EN) key else table[key]?.get(lang.code) ?: key
}

/** Translate, then fill %d and %@ / %s in order, like the iPhone app's t(). */
fun t(key: String, vararg args: Any): String {
    var out = L10n.lookup(key)
    for (a in args) {
        val at = Regex("%(d|@|s)").find(out) ?: break
        out = out.replaceRange(at.range, a.toString())
    }
    return out
}
