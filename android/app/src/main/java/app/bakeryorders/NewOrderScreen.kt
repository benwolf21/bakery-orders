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
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import kotlinx.coroutines.launch

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun NewOrderScreen(session: Session, done: (Order?) -> Unit) {
    val boot by session.boot.collectAsState()
    val b = boot ?: return
    val scope = rememberCoroutineScope()
    val today = b.now.take(10)
    val lines = remember { mutableStateListOf<DraftLine>() }
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var search by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("") }
    val openDays = (0L..13L).map { When.addDays(today, it) }.filter { When.weekday(it) !in b.settings.closedWeekdays }
    var day by remember { mutableStateOf(openDays.firstOrNull() ?: today) }
    var time by remember { mutableStateOf("") }
    var paid by remember { mutableStateOf(false) }
    var method by remember { mutableStateOf("card") }
    var errors by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var busy by remember { mutableStateOf(false) }
    val token = remember { session.newDraftToken() }

    val nowMinutes = if (day == today) When.minutes(b.now) else -1
    val times = pickupTimes(b.settings, When.weekday(day), nowMinutes)
    val categories = b.products.map { it.category }.distinct()
    val words = search.trim().lowercase().split(" ").filter { it.isNotEmpty() }
    val shown = b.products.filter { p -> (category.isEmpty() || p.category == category) && p.soldOut != true && words.all { p.name.lowercase().contains(it) || p.family.lowercase().contains(it) } }
    val total = lines.sumOf { it.qty * it.priceCents }

    fun add(p: Product) {
        val i = lines.indexOfFirst { it.productId == p.id }
        if (i >= 0) lines[i] = lines[i].copy(qty = lines[i].qty + 1) else lines.add(DraftLine(p.id, p.name, 1, p.priceCents))
        errors = errors - "items"
    }

    fun check(): Map<String, String> = buildMap {
        if ("customer_name" in b.settings.requiredFields && name.isBlank()) put("customer_name", t("Enter the customer name."))
        if ("customer_phone" in b.settings.requiredFields && phone.isBlank()) put("customer_phone", t("Enter the phone number."))
        if (time.isEmpty()) put("pickup_at", t("Choose the pickup date and time."))
        if (lines.isEmpty()) put("items", t("Add at least one product."))
    }

    LazyVerticalGrid(GridCells.Adaptive(108.dp), Modifier.fillMaxSize().padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item(span = { GridItemSpan(maxLineSpan) }) { Section(t("New order")) }
        item(span = { GridItemSpan(maxLineSpan) }) {
            OutlinedTextField(search, { search = it }, placeholder = { Text(t("Search")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
        }
        item(span = { GridItemSpan(maxLineSpan) }) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Pill(t("All"), category.isEmpty()) { category = "" }
                categories.forEach { c -> Pill(t(c), category == c) { category = c } }
            }
        }
        items(shown, key = { it.id }) { p -> ProductTile(session, p, lines.firstOrNull { it.productId == p.id }?.qty ?: 0) { add(p) } }

        item(span = { GridItemSpan(maxLineSpan) }) { Section(t("Items"), if (lines.isEmpty()) "" else money(total)) }
        if (lines.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) { Text(errors["items"] ?: t("Tap a product to add it."), color = if ("items" in errors) Ink.red else Ink.grey) }
        lines.forEachIndexed { i, line ->
            item(span = { GridItemSpan(maxLineSpan) }, key = "line-${line.productId}") {
                val product = b.products.firstOrNull { it.id == line.productId }
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color.White).border(1.dp, Ink.line, RoundedCornerShape(14.dp)).padding(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(line.name, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        IconButton({ if (line.qty <= 1) lines.removeAt(i) else lines[i] = line.copy(qty = line.qty - 1) }) { Icon(Icons.Filled.Remove, t("Less")) }
                        Text("${line.qty}", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        IconButton({ lines[i] = line.copy(qty = line.qty + 1) }) { Icon(Icons.Filled.Add, t("More")) }
                        Text(money(line.qty * line.priceCents), modifier = Modifier.width(72.dp))
                    }
                    if (product?.asksInscription == true) OutlinedTextField(line.instructions, { lines[i] = line.copy(instructions = it) },
                        placeholder = { Text(t("Message (optional)")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
            }
        }

        item(span = { GridItemSpan(maxLineSpan) }) { Section(t("Customer")) }
        item(span = { GridItemSpan(maxLineSpan) }) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it; errors = errors - "customer_name" }, label = { Text(t("Name")) }, singleLine = true,
                    isError = "customer_name" in errors, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(phone, { phone = it; errors = errors - "customer_phone" }, label = { Text(t("Phone")) }, singleLine = true,
                    isError = "customer_phone" in errors, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(notes, { notes = it }, label = { Text(t("Note")) }, modifier = Modifier.fillMaxWidth())
            }
        }

        item(span = { GridItemSpan(maxLineSpan) }) { Section(t("Pickup")) }
        item(span = { GridItemSpan(maxLineSpan) }) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    openDays.forEach { d -> Pill(When.dayName(d, today), d == day) { day = d; time = "" } }
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    times.forEach { tm -> Pill(When.clock(tm), tm == time) { time = tm; errors = errors - "pickup_at" } }
                }
                if (times.isEmpty()) Text(t("Closed"), color = Ink.grey)
            }
        }

        item(span = { GridItemSpan(maxLineSpan) }) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 10.dp)) {
                Text(if (paid) t("Paid") else t("Not paid"), fontWeight = FontWeight.Bold, fontSize = 17.sp, modifier = Modifier.weight(1f))
                if (paid) {
                    Pill(t("Card"), method == "card") { method = "card" }
                    Spacer(Modifier.width(6.dp))
                    Pill(t("Cash"), method == "cash") { method = "cash" }
                    Spacer(Modifier.width(10.dp))
                }
                Switch(paid, { paid = it }, colors = SwitchDefaults.colors(checkedTrackColor = Ink.gold, checkedThumbColor = Color.White))
            }
        }

        item(span = { GridItemSpan(maxLineSpan) }) {
            val problems = errors.values.distinct()
            Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                problems.forEach { Text(it, color = Ink.red, fontWeight = FontWeight.SemiBold) }
                GoldButton("${t("Confirm order")} · ${money(total)}", enabled = !busy) {
                    errors = check()
                    if (errors.isNotEmpty()) return@GoldButton
                    busy = true
                    scope.launch {
                        val draft = DraftOrder(token, name.trim(), phone.trim(), "${day}T$time", notes.trim(), paid, method, lines.toList())
                        try {
                            val saved = session.placeOrder(draft)
                            if (saved == null) session.show(t("1 order is saved on this phone and waiting to send."))
                            else session.show(t("Order #%d saved.", saved.code))
                            done(saved)
                        } catch (e: ApiError) {
                            errors = e.fields.ifEmpty { mapOf("" to (e.message ?: "")) }
                        }
                        busy = false
                    }
                }
                Spacer(Modifier.height(60.dp))
            }
        }
    }
}

@Composable
fun Pill(text: String, on: Boolean, pick: () -> Unit) {
    Box(
        Modifier.clip(RoundedCornerShape(50)).background(if (on) Ink.black else Color.White)
            .border(1.dp, if (on) Ink.black else Ink.line, RoundedCornerShape(50)).clickable(onClick = pick)
            .padding(horizontal = 14.dp, vertical = 9.dp),
    ) { Text(text, color = if (on) Ink.gold else Ink.black, fontWeight = FontWeight.SemiBold, fontSize = 14.sp) }
}

@Composable
fun ProductTile(session: Session, p: Product, inOrder: Int, add: () -> Unit) {
    Column(
        Modifier.clip(RoundedCornerShape(16.dp)).background(Color.White)
            .border(if (inOrder > 0) 2.dp else 1.dp, if (inOrder > 0) Ink.gold else Ink.line, RoundedCornerShape(16.dp)).clickable(onClick = add),
    ) {
        Box {
            val path = p.image.orEmpty()
            if (path.isNotEmpty()) AsyncImage(
                model = session.api.url(path.replace("/products/", "/products/t/")).toString(),
                contentDescription = p.name, contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.25f).background(Ink.soft),
            ) else Box(Modifier.fillMaxWidth().aspectRatio(1.25f).background(Ink.soft))
            if (inOrder > 0) Box(Modifier.padding(8.dp).size(30.dp).clip(CircleShape).background(Ink.gold), contentAlignment = Alignment.Center) {
                Text("$inOrder", fontWeight = FontWeight.Bold, color = Ink.black)
            }
        }
        Column(Modifier.padding(10.dp)) {
            Text(p.name, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, lineHeight = 16.sp)
            Text(if (p.openPrice == true) t("Price on request") else money(p.priceCents), color = Ink.goldDeep, fontWeight = FontWeight.Bold, fontSize = 14.sp)
        }
    }
}
