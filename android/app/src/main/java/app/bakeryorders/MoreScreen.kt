package app.bakeryorders

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

@Composable
fun MoreScreen(session: Session) {
    val me by session.me.collectAsState()
    val lang by session.language.collectAsState()
    val server by session.server.collectAsState()
    val live by session.live.collectAsState()
    val outbox by session.outbox.collectAsState()
    val scope = rememberCoroutineScope()

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Section(t("Language"))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { Lang.entries.forEach { l -> Pill(l.label, l == lang) { session.setLanguage(l) } } }

        if (outbox.isNotEmpty()) {
            Section(t("Waiting to send"))
            OutboxBanner(session)
        }

        Section(t("This phone"))
        Card {
            Text("${me?.name.orEmpty()} · ${me?.role.orEmpty()}", fontWeight = FontWeight.Bold)
            Text(server, color = Ink.grey)
            Text(if (live) t("Live") else t("Offline"), color = if (live) Ink.green else Ink.red, fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(10.dp))
        OutlinedButton({ scope.launch { session.signOut() } }) { Text(t("Sign out"), fontSize = 16.sp, color = Ink.black) }
        Spacer(Modifier.height(40.dp))
    }
}
