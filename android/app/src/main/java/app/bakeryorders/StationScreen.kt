package app.bakeryorders

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** One section's tickets: acknowledge, start, ready. The counter can look at any section. */
@Composable
fun StationScreen(session: Session, open: (Int) -> Unit) {
    val boot by session.boot.collectAsState()
    val me by session.me.collectAsState()
    val dash by session.dashboard.collectAsState()
    val mine by session.station.collectAsState()
    val sections = boot?.departments.orEmpty().sortedBy { it.sort ?: 0 }
    val isSection = me?.role == "department"
    var slug by rememberSaveable { mutableStateOf(session.myDepartment?.slug ?: sections.firstOrNull()?.slug ?: "") }
    var tasks by remember { mutableStateOf<StationTasks?>(null) }
    LaunchedEffect(slug, dash, mine) { if (slug.isNotEmpty()) tasks = if (isSection) mine ?: session.loadStation(slug) else session.loadStation(slug) }
    val today = session.today

    val live = tasks?.tasks.orEmpty().filter { it.status != "ready" && (it.status != "canceled" || it.modified) && it.orderStatus in listOf("open", "ready", "canceled") }
    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item { Spacer(Modifier.height(4.dp)) }
        if (!isSection) item {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                sections.forEach { d ->
                    val on = d.slug == slug
                    Column(
                        Modifier.widthIn(min = 92.dp).clip(RoundedCornerShape(14.dp))
                            .background(if (on) Ink.head else androidx.compose.ui.graphics.SolidColor(Color.White))
                            .border(if (on) 2.dp else 1.5.dp, if (on) Ink.gold else Ink.line, RoundedCornerShape(14.dp))
                            .clickable { slug = d.slug }.padding(horizontal = 14.dp, vertical = 10.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(t(d.name), fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, color = if (on) Color.White else Ink.black)
                    }
                }
            }
        }
        if (tasks != null && live.isEmpty()) item {
            Text(t("No orders"), color = Ink.grey, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 40.dp))
        }
        live.groupBy { it.day }.toSortedMap().forEach { (day, rows) ->
            item(key = "day-$day") { Section(When.dayName(day, today), if (day == today || day == When.addDays(today, 1)) When.short(day) else "") }
            items(rows, key = { it.id }) { task -> Ticket(session, task, dash?.all?.firstOrNull { it.id == task.orderId }?.code ?: task.number) { open(task.orderId) } }
        }
        item { Spacer(Modifier.height(80.dp)) }
    }
}

@Composable
fun Ticket(session: Session, task: StationTask, code: Int, open: () -> Unit) {
    val (word, color) = statusWords(task.status, task.modified)
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Color.White)
            .border(if (task.modified || task.status == "new") 2.dp else 1.dp, if (task.modified || task.status == "new") color else Ink.line, RoundedCornerShape(16.dp))
            .clickable(onClick = open).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("#$code", color = Ink.goldDeep, fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 20.sp)
            Spacer(Modifier.padding(4.dp))
            Text(task.customerName, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            Text(When.clock(task.pickupAt.drop(11)), color = Ink.red, fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 20.sp)
        }
        task.items.forEach { item ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("${item.qty} ×", color = Ink.red, fontWeight = FontWeight.ExtraBold, fontSize = 22.sp, modifier = Modifier.padding(end = 10.dp))
                Column {
                    Text(item.name, fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                    if (!item.instructions.isNullOrBlank()) Text("“${item.instructions}”", color = Ink.goldDeep, fontSize = 14.sp)
                }
            }
        }
        if (task.modified && task.lastChange.isNotEmpty()) Text(task.lastChange, color = Ink.red, fontSize = 13.sp)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Chip(word, color)
            Spacer(Modifier.weight(1f))
            when {
                task.modified || task.status == "new" -> GoldButton(if (task.modified) t("✓ Acknowledge the change") else t("✓ Acknowledge"), Modifier) { session.ticket(task.id, "acknowledge") }
                task.status == "acknowledged" -> GoldButton(t("Start"), Modifier) { session.ticket(task.id, "start") }
                task.status == "preparing" -> GoldButton(t("Ready"), Modifier) { session.ticket(task.id, "ready") }
            }
        }
    }
}
