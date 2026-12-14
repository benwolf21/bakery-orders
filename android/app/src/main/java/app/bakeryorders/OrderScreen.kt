package app.bakeryorders

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun OrderScreen(session: Session, orderId: Int, close: () -> Unit) {
    BackHandler(onBack = close)
    var order by remember { mutableStateOf<Order?>(null) }
    var askBalance by remember { mutableStateOf(false) }
    val dash by session.dashboard.collectAsState()
    val station by session.station.collectAsState()
    LaunchedEffect(orderId, dash, station) { session.order(orderId)?.let { order = it } }
    val today = session.today

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = t("Back")) }
            Text(order?.let { "${t("Order")} #${it.code}" } ?: "", fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 26.sp)
        }
        val o = order
        if (o == null) {
            Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Ink.gold) }
            return@Column
        }
        Card {
            Text(o.customerName.ifEmpty { t("No name") }, fontWeight = FontWeight.Bold, fontSize = 20.sp)
            if (o.customerPhone.isNotEmpty()) Text(o.customerPhone, color = Ink.grey)
            Text(When.pickup(o.pickupAt, today), fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 20.sp)
            if (!o.notes.isNullOrBlank()) Text(o.notes, color = Ink.goldDeep, fontWeight = FontWeight.SemiBold)
            Row { Chip(statusName(o.status), if (o.status == "ready") Ink.green else Ink.goldDeep); Spacer(Modifier.padding(4.dp)); Text("${t("Taken by")} ${o.takenByName}", color = Ink.grey, fontSize = 13.sp) }
        }

        Section(t("Items"))
        Card {
            o.items.forEach { item ->
                Row {
                    Column(Modifier.weight(1f)) {
                        Text("${item.qty} × ${item.name}", fontWeight = FontWeight.SemiBold)
                        if (!item.instructions.isNullOrBlank()) Text("“${item.instructions}”", color = Ink.goldDeep, fontSize = 14.sp)
                    }
                    item.unitPriceCents?.let { Text(money(it * item.qty)) }
                }
            }
            Row(Modifier.padding(top = 6.dp)) {
                Text(t("Total"), fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                Text(money(o.totalCents), fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 20.sp)
            }
            if (o.balanceCents > 0) Row {
                Text(t("Still to pay"), color = Ink.red, modifier = Modifier.weight(1f))
                Text(money(o.balanceCents), color = Ink.red, fontWeight = FontWeight.Bold)
            }
        }

        Section(t("Sections"))
        o.tasks.forEach { task ->
            val (word, color) = statusWords(task.status, task.modified)
            Row(
                Modifier.fillMaxWidth().padding(bottom = 8.dp).clip(RoundedCornerShape(14.dp)).background(Color.White)
                    .border(1.dp, Ink.line, RoundedCornerShape(14.dp)).padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(t(task.departmentName), fontWeight = FontWeight.Bold, fontSize = 17.sp)
                    task.items?.let { Text(it.joinToString(", ") { i -> "${i.qty} × ${i.name}" }, color = Ink.grey, fontSize = 13.sp) }
                }
                Chip(word, color, filled = task.status == "ready")
            }
        }

        if (!o.payments.isNullOrEmpty()) {
            Section(t("Payments"))
            Card {
                o.payments.forEach { p ->
                    Row {
                        Text("${t(p.method.replaceFirstChar { it.uppercase() })} · ${p.recordedByName}", modifier = Modifier.weight(1f))
                        Text(money(p.amountCents), fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }

        if (!o.audit.isNullOrEmpty()) {
            Section(t("History"))
            Card {
                o.audit.takeLast(8).reversed().forEach { a ->
                    Text("${When.pickup(a.at, today)} · ${a.actorName}", color = Ink.grey, fontSize = 12.sp)
                    Text(a.detail, fontSize = 14.sp, modifier = Modifier.padding(bottom = 4.dp))
                }
            }
        }

        Spacer(Modifier.height(12.dp))
        val allReady = o.tasks.filter { it.status != "canceled" }.all { it.status == "ready" }
        when {
            o.status == "ready" -> GoldButton(t("Mark picked up")) { if (o.balanceCents > 0) askBalance = true else session.pickedUp(o) }
            o.status == "open" && allReady -> GoldButton(t("Mark ready")) { session.markReady(o) }
        }
        Spacer(Modifier.height(40.dp))

        if (askBalance) AlertDialog(
            onDismissRequest = { askBalance = false },
            title = { Text(t("Mark picked up")) },
            text = { Text("${t("Still to pay")}: ${money(o.balanceCents)}") },
            confirmButton = { TextButton({ askBalance = false; session.pickedUp(o, confirmBalance = true) }) { Text(t("Mark picked up")) } },
            dismissButton = { TextButton({ askBalance = false }) { Text(t("Cancel")) } },
        )
    }
}

fun statusName(status: String): String = when (status) {
    "open" -> t("In progress")
    "ready" -> t("Ready")
    "collected" -> t("Picked up")
    "canceled" -> t("Canceled")
    else -> status
}

@Composable
fun Card(content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Color.White)
            .border(1.dp, Ink.line, RoundedCornerShape(16.dp)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) { content() }
}
