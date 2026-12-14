package app.bakeryorders

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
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
import kotlinx.coroutines.launch

@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun FrontScreen(session: Session, open: (Int) -> Unit) {
    val dash by session.dashboard.collectAsState()
    val outbox by session.outbox.collectAsState()
    var refreshing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { session.refresh() }

    val today = (dash?.now ?: "").take(10)
    val orders = dash?.all.orEmpty().filter { it.status == "open" || it.status == "ready" }
    val days = (0L..6L).map { When.addDays(today, it) }
    var day by rememberSaveable { mutableStateOf("") }
    val shownDay = day.ifEmpty { today }
    val shown = orders.filter { it.day == shownDay }

    PullToRefreshBox(refreshing, onRefresh = { scope.launch { refreshing = true; session.refresh(); refreshing = false } }) {
        LazyColumn(Modifier.fillMaxSize().padding(horizontal = 14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { Spacer(Modifier.height(4.dp)) }
            if (outbox.isNotEmpty()) item { OutboxBanner(session) }
            item {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    days.forEach { d ->
                        val n = orders.count { it.day == d }
                        DayCard(When.dayName(d, today).let { if (d == today || d == When.addDays(today, 1)) it else t(listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")[When.weekday(d)]) }, When.short(d), n, d == shownDay) { day = d }
                    }
                }
            }
            item {
                val total = shown.sumOf { it.totalCents }
                val due = shown.sumOf { it.balanceCents.coerceAtLeast(0) }
                Text(
                    "${if (shown.size == 1) t("1 order") else t("%d orders", shown.size)} · ${money(total)} · ${t("Still to pay")} ${money(due)}",
                    color = Ink.grey, fontSize = 13.sp,
                )
            }
            if (dash != null && shown.isEmpty()) item {
                Text(t("No orders"), color = Ink.grey, fontSize = 16.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 40.dp))
            }
            items(shown, key = { it.id }) { order -> OrderCard(session, order, today) { open(order.id) } }
            item { Spacer(Modifier.height(80.dp)) }
        }
    }
}

@Composable
fun DayCard(top: String, date: String, count: Int, on: Boolean, pick: () -> Unit) {
    Column(
        Modifier.width(104.dp).clip(RoundedCornerShape(16.dp))
            .background(if (on) Ink.head else androidx.compose.ui.graphics.SolidColor(Color.White))
            .border(1.5.dp, if (on) Ink.gold else Ink.line, RoundedCornerShape(16.dp))
            .clickable(onClick = pick).padding(vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(top.uppercase(), fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (on) Ink.gold else Ink.grey, letterSpacing = 1.sp)
        Text(date, fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 20.sp, color = if (on) Color.White else Ink.black)
        Spacer(Modifier.height(4.dp))
        Chip(if (count == 1) t("1 order") else t("%d orders", count), if (on) Ink.gold else Ink.grey, filled = on)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OrderCard(session: Session, order: Order, today: String, open: () -> Unit) {
    val allReady = order.tasks.filter { it.status != "canceled" }.all { it.status == "ready" }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Color.White)
            .border(1.dp, Ink.line, RoundedCornerShape(18.dp)).clickable(onClick = open),
    ) {
        Row {
            Box(Modifier.width(5.dp).height(1.dp))
            Column(Modifier.weight(1f).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f)) {
                        Text("#${order.code}", color = Ink.goldDeep, fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 22.sp)
                        Text(order.customerName.ifEmpty { t("No name") }, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        if (order.customerPhone.isNotEmpty()) Text(order.customerPhone, color = Ink.grey, fontSize = 14.sp)
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(When.dayName(order.day, today), color = Ink.grey, fontSize = 13.sp)
                        Text(When.clock(order.pickupAt.drop(11)), fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 22.sp)
                    }
                }
                order.items.forEach { item ->
                    Row {
                        Text("${item.qty} × ${item.name}", fontSize = 14.sp, modifier = Modifier.weight(1f))
                        item.unitPriceCents?.let { Text(money(it * item.qty), fontSize = 14.sp, color = Ink.grey) }
                    }
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    order.tasks.forEach { task ->
                        val (word, color) = statusWords(task.status, task.modified)
                        Chip("${t(task.departmentName)} · $word", color)
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Chip(if (order.balanceCents <= 0) t("Paid") else "${t("Still to pay")} ${money(order.balanceCents)}", if (order.balanceCents <= 0) Ink.green else Ink.red)
                    Spacer(Modifier.weight(1f))
                    Text(money(order.totalCents), fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 22.sp)
                }
                when {
                    order.status == "ready" -> GoldButton(t("Mark picked up")) { if (order.balanceCents > 0) open() else session.pickedUp(order) }
                    allReady && order.tasks.isNotEmpty() -> GoldButton(t("Mark ready")) { session.markReady(order) }
                }
            }
        }
    }
}

@Composable
fun GoldButton(text: String, modifier: Modifier = Modifier.fillMaxWidth(), enabled: Boolean = true, onClick: () -> Unit) {
    Button(
        onClick, enabled = enabled, modifier = modifier.height(48.dp), shape = RoundedCornerShape(50),
        colors = ButtonDefaults.buttonColors(containerColor = Ink.gold, contentColor = Ink.black),
    ) { Text(text, fontWeight = FontWeight.Bold, fontSize = 16.sp) }
}

@Composable
fun OutboxBanner(session: Session) {
    val outbox by session.outbox.collectAsState()
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Ink.black).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (outbox.size == 1) t("1 order is saved on this phone and waiting to send.") else t("%d orders are saved on this phone and waiting to send.", outbox.size),
                color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, modifier = Modifier.weight(1f),
            )
            GoldButton(t("Send now"), Modifier) { session.flushOutbox() }
        }
        outbox.forEach { e ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("${e.order.customerName.ifEmpty { t("No name") }} · ${e.order.pickupAt.replace('T', ' ')} · ${money(e.order.lines.sumOf { it.qty * it.priceCents })}",
                    color = Color.White.copy(alpha = 0.85f), fontSize = 13.sp, modifier = Modifier.weight(1f))
                e.problem?.let {
                    Text(it, color = Ink.gold, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 6.dp))
                    Text(t("Remove"), color = Color.White, fontWeight = FontWeight.Bold, fontSize = 12.sp, modifier = Modifier.clickable { session.discard(e.order.clientToken) })
                }
            }
        }
    }
}
