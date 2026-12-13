# Bakery Orders: iPhone and iPad app

A native SwiftUI app for every bakery worker. It talks to the orders server (`npm start`) over the shop Wi-Fi, or runs the whole server inside the phone as a demo.

Counter staff (owner, manager, front counter) get New order, Front (all orders), My station and More. Section staff (Cakes, Bread, Tarts, Kitchen) get only their own board. Everyone gets More (hours, address, dietary wording, language, sound, sign out). The first time, a worker types the server address (the server prints it, like `192.168.1.50:3000`), their username and password.

## Run it in the simulator (no Apple account needed)

```bash
node tools/bundle-server-for-phone.mjs   # from the repo root: packs the server for the on-phone demo
cd ios && xcodegen generate              # makes BakeryOrders.xcodeproj from project.yml
open BakeryOrders.xcodeproj              # press Run, pick an iPhone simulator
```

In the app, tap "Demo on this phone (no Wi-Fi needed)". It signs in as `counter1` with sample orders. More has "Start the demo over". To use a real server instead, start it with `npm run demo` in the repo root and type `localhost:3000` (or the port you chose).

`project.yml` builds two apps from the same code: **BakeryOrders** (staff) and **BakeryOrdersCustomer** (customers: opens straight into ordering, no staff sign-in or tools).

## Put it on phones

Needs the Apple Developer Program. In `ios/project.yml` uncomment `DEVELOPMENT_TEAM`, put your Team ID there, run `xcodegen generate`, then archive and upload to TestFlight (bundle ID `com.example.bakeryorders`; change it to your own).

## Things to know

- The server speaks plain HTTP on the local network. The app allows that only for local network addresses (`NSAllowsLocalNetworking`), and iOS asks once for Local Network permission.
- Push notifications when the app is closed are not built. Alerts, sound and vibration work while the app is open, over a live connection; pickup reminders are scheduled on the phone.
- Voice order entry uses WhisperKit (`Vendor/WhisperKit`, MIT licence) with the Whisper base model on the device. The model is downloaded the first time the microphone is used.
- Product photos are optional. Without one, a product shows a neutral cake icon.
- `DemoEngine/harness/main.swift` runs the same on-phone engine on a Mac for testing.
