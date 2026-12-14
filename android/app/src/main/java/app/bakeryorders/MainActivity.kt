package app.bakeryorders

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.AddCircle
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    private val session: Session by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val lang by session.language.collectAsState()
            CompositionLocalProvider(LocalLayoutDirection provides if (lang.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                BakeryTheme { App(session) }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (session.me.value != null && !session.live.value) session.connectEvents()
    }
}

enum class Tab(val words: String) { NewOrder("New order"), Front("Front"), Station("My station"), More("More") }

@Composable
fun App(session: Session) {
    val me by session.me.collectAsState()
    val starting by session.starting.collectAsState()
    val lang by session.language.collectAsState()
    var openOrder by rememberSaveable { mutableIntStateOf(0) }
    val isSection = me?.role == "department"
    var tab by rememberSaveable { mutableStateOf(Tab.Front) }
    if (isSection && tab != Tab.More) tab = Tab.Station

    Scaffold(
        containerColor = Ink.paper,
        topBar = { Header(session) },
        bottomBar = {
            if (me != null && openOrder == 0) {
                NavigationBar(containerColor = Color.White) {
                    Tab.entries.filter { !isSection || it == Tab.Station || it == Tab.More }.forEach { item ->
                        NavigationBarItem(
                            selected = tab == item,
                            onClick = { tab = item },
                            icon = {
                                Icon(
                                    when (item) {
                                        Tab.NewOrder -> Icons.Filled.AddCircle
                                        Tab.Front -> Icons.AutoMirrored.Filled.List
                                        Tab.Station -> Icons.Filled.GridView
                                        Tab.More -> Icons.Filled.MoreHoriz
                                    },
                                    contentDescription = null,
                                )
                            },
                            label = { Text(t(item.words), fontSize = 11.sp) },
                            colors = NavigationBarItemDefaults.colors(indicatorColor = Ink.soft, selectedIconColor = Ink.black, selectedTextColor = Ink.black),
                        )
                    }
                }
            }
        },
    ) { pad ->
        Box(Modifier.padding(pad).fillMaxSize()) {
            androidx.compose.runtime.key(lang) {
                when {
                    me == null && starting -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Ink.gold) }
                    me == null -> SignInScreen(session)
                    openOrder != 0 -> OrderScreen(session, openOrder) { openOrder = 0 }
                    else -> when (tab) {
                        Tab.NewOrder -> NewOrderScreen(session) { saved -> tab = Tab.Front; if (saved != null) openOrder = saved.id }
                        Tab.Front -> FrontScreen(session) { openOrder = it }
                        Tab.Station -> StationScreen(session) { openOrder = it }
                        Tab.More -> MoreScreen(session)
                    }
                }
            }
            BannerView(session, Modifier.align(Alignment.BottomCenter))
        }
    }
}

@Composable
fun Header(session: Session) {
    val me by session.me.collectAsState()
    val live by session.live.collectAsState()
    Row(
        Modifier.fillMaxWidth().background(Ink.head).windowInsetsPadding(WindowInsets.statusBars).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            if (me != null) {
                Text(me!!.name, color = Ink.gold, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(7.dp).clip(CircleShape).background(if (live) Ink.green else Ink.grey))
                    Spacer(Modifier.size(5.dp))
                    Text(if (live) t("Live") else t("Offline"), color = Color.White.copy(alpha = 0.7f), fontSize = 11.sp)
                }
            }
        }
        Image(painterResource(R.drawable.wordmark_gold), contentDescription = "Petit Pain Bakery", modifier = Modifier.height(40.dp))
        Spacer(Modifier.weight(1f))
    }
}

@Composable
fun BannerView(session: Session, modifier: Modifier = Modifier) {
    val banner by session.banner.collectAsState()
    val now = banner ?: return
    LaunchedEffect(now.id) {
        delay(if (now.urgent) 5_000 else 2_500)
        if (session.banner.value?.id == now.id) session.banner.value = null
    }
    Box(
        modifier.padding(16.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp))
            .background(if (now.urgent) Ink.red else Ink.black).padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Text(now.text, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
    }
}

@Composable
fun Section(title: String, sub: String = "", modifier: Modifier = Modifier) {
    Row(modifier.padding(top = 14.dp, bottom = 6.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 22.sp, color = Ink.black)
        if (sub.isNotEmpty()) Text(sub, color = Ink.grey, fontSize = 13.sp, modifier = Modifier.padding(bottom = 3.dp))
    }
}
