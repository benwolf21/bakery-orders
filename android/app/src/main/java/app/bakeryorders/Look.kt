package app.bakeryorders

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.LocalDate

/** The iPhone app's classic palette: black, gold and paper. */
object Ink {
    val black = Color(0xFF0F0F0E)
    val charcoal = Color(0xFF24211A)
    val gold = Color(0xFFC9A45C)
    val goldDeep = Color(0xFF94722D)
    val glow = Brush.verticalGradient(listOf(Color(0xFFE2C27B), Color(0xFFB98F3E)))
    val head = Brush.verticalGradient(listOf(black, charcoal))
    val soft = Color(0xFFF6EED9)
    val softLine = Color(0xFFE4D4A8)
    val paper = Color(0xFFFBFAF6)
    val grey = Color(0xFF6D6A60)
    val line = Color(0xFFE6E2D8)
    val green = Color(0xFF2E8B57)
    val red = Color(0xFFB3261E)
}

val Serif = FontFamily.Serif

@Composable
fun BakeryTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = lightColorScheme(
            primary = Ink.black,
            onPrimary = Color.White,
            secondary = Ink.gold,
            background = Ink.paper,
            surface = Color.White,
            onSurface = Ink.black,
            outline = Ink.line,
        ),
        content = content,
    )
}

/** What each ticket status is called and how it looks. */
fun statusWords(status: String, modified: Boolean): Pair<String, Color> = when {
    modified -> t("Changed") to Ink.red
    status == "new" -> t("New") to Ink.red
    status == "acknowledged" -> t("Acknowledged") to Ink.goldDeep
    status == "preparing" -> t("In progress") to Color(0xFF1F5FA8)
    status == "ready" -> t("Ready") to Ink.green
    status == "canceled" -> t("Canceled") to Ink.grey
    else -> status to Ink.grey
}

@Composable
fun Chip(text: String, color: Color, filled: Boolean = false, modifier: Modifier = Modifier) {
    Box(
        modifier
            .background(if (filled) color else color.copy(alpha = 0.10f), RoundedCornerShape(50))
            .border(1.dp, color.copy(alpha = if (filled) 1f else 0.35f), RoundedCornerShape(50))
            .padding(horizontal = 10.dp, vertical = 4.dp),
    ) {
        Text(text, color = if (filled) Color.White else color, fontSize = 12.sp, fontWeight = FontWeight.Bold)
    }
}

/** The server sends bakery-local time as "YYYY-MM-DDTHH:MM"; the app shows it as written. */
object When {
    private val days = listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")
    private val months = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

    fun date(day: String): LocalDate? = runCatching { LocalDate.parse(day.take(10)) }.getOrNull()

    /** 0 = Sunday, like the server. */
    fun weekday(day: String): Int = date(day)?.dayOfWeek?.value?.rem(7) ?: 0

    fun addDays(day: String, n: Long): String = date(day)?.plusDays(n)?.toString() ?: day

    fun clock(time: String): String {
        val p = time.split(":").mapNotNull { it.toIntOrNull() }
        if (p.size < 2) return time
        return "${(p[0] + 11) % 12 + 1}:${p[1].toString().padStart(2, '0')} ${if (p[0] < 12) "AM" else "PM"}"
    }

    fun short(day: String): String = date(day)?.let { "${t(months[it.monthValue - 1])} ${it.dayOfMonth}" } ?: day

    fun dayName(day: String, today: String): String = when (day) {
        today -> t("Today")
        addDays(today, 1) -> t("Tomorrow")
        else -> date(day)?.let { "${t(days[weekday(day)])} ${short(day)}" } ?: day
    }

    fun pickup(iso: String, today: String): String = "${dayName(iso.take(10), today)} · ${clock(iso.drop(11).take(5))}"

    fun minutes(iso: String): Int = iso.drop(11).take(5).split(":").let { (it.getOrNull(0)?.toIntOrNull() ?: 0) * 60 + (it.getOrNull(1)?.toIntOrNull() ?: 0) }
}
