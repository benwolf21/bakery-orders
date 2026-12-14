package app.bakeryorders

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

@Composable
fun SignInScreen(session: Session) {
    val saved by session.server.collectAsState()
    var server by remember { mutableStateOf(saved) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(t("Sign in"), fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 34.sp)
        OutlinedTextField(server, { server = it }, label = { Text(t("Server address")) }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
        OutlinedTextField(username, { username = it }, label = { Text(t("Username")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(password, { password = it }, label = { Text(t("Password")) }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
        error?.let {
            Text(it, color = Color.White, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.fillMaxWidth().background(Ink.red, RoundedCornerShape(12.dp)).padding(12.dp))
        }
        Button(
            onClick = {
                busy = true; error = null
                scope.launch {
                    try { session.signIn(server, username, password) } catch (e: ApiError) { error = e.message }
                    busy = false
                }
            },
            enabled = !busy && username.isNotBlank() && password.isNotEmpty(),
            colors = ButtonDefaults.buttonColors(containerColor = Ink.black, contentColor = Ink.gold),
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth().height(54.dp),
        ) {
            if (busy) CircularProgressIndicator(color = Ink.gold, modifier = Modifier.height(22.dp)) else Text(t("Sign in"), fontSize = 17.sp, fontWeight = FontWeight.Bold)
        }
        Text(t("On the emulator, 10.0.2.2 is the computer it runs on. Start the server there with npm run demo and the app signs in as counter1 by itself."),
            color = Ink.grey, fontSize = 13.sp)
    }
}
