# Bakery Orders: Android app

A native Android app for the counter and the kitchen sections, written in Kotlin with Jetpack Compose. It talks to the same orders server as the iPhone app and the web page, with the same accounts, rules and live updates.

Counter staff (owner, manager, front counter) get New order, Front, My station and More. Section staff (Cakes, Bread, Tarts, Kitchen) get only their own board and More.

## What it does

- **Front:** the next seven days with how many orders each has, then one card per order: customer, pickup time, items, every section's ticket status, what is still to pay. Mark ready when every section is done; mark picked up, with a check first if money is still owed.
- **My station:** a section's tickets by day. Acknowledge, start, ready. A changed or canceled order comes back with a red border until the section acknowledges the change.
- **New order:** products with photos from the server, quantities, the cake message where a product asks for one, customer name and phone, pickup days and times from the bakery's real opening hours, paid or not.
- **Live:** the app keeps one connection open to the server's event stream (`/api/events`) and reloads what is on screen when anything changes. It reconnects on its own, waiting a little longer each time.
- **Works without Wi-Fi:** an order taken while the server cannot be reached is saved on the phone and sent when the connection is back. Each order carries a token, so the server never makes it twice.
- **Four languages:** English, Spanish, French and Farsi (right to left), from the same `public/app/strings.json` the web app uses; Gradle copies it in at build time.

## How it's built

- Kotlin 2.5, Jetpack Compose with Material 3, one `ViewModel` (`Session.kt`) holding the signed-in person, the menu and the orders as `StateFlow`s.
- OkHttp for the API and the event stream, kotlinx.serialization for JSON (the server's `snake_case` is mapped by a naming strategy, unknown fields are ignored), Coil for product photos.
- The session cookie is kept between launches; every change sends the `x-bakery` header the server requires, like the other apps.
- Unit tests (`app/src/test`) cover pickup times, dates, money, translations and reading the server's JSON.

## Run it

You need JDK 17 and the Android SDK (Android Studio has both).

```bash
npm run demo                      # from the repo root: the server with demo data on port 3000
cd android
./gradlew testDebugUnitTest       # the unit tests
./gradlew installDebug            # install on a running emulator
```

In the emulator, `10.0.2.2` is the computer the emulator runs on, so the app's default server address is `10.0.2.2:3000`. With a demo server it signs in as `counter1` by itself. On a real phone, type the address the server prints (like `192.168.1.50:3000`).
