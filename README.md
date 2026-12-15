<p align="center">
  <img src="docs/hero.png" alt="Bakery Orders: five iPhone screens of the order app for a fictional bakery" width="100%">
</p>

# Bakery Orders

[![Tests](https://github.com/benwolf21/bakery-orders/actions/workflows/tests.yml/badge.svg)](https://github.com/benwolf21/bakery-orders/actions/workflows/tests.yml)

An order system for a busy bakery counter: you take the order at the counter, each part goes to the kitchen section that makes it, and you can follow the order until the customer picks it up.

The bakery in this repository, "Petit Pain Bakery", is fictional. Its menu, prices, hours, address, staff accounts and customers are invented demo data.

**[Try the live demo in your browser](https://benwolf21.github.io/bakery-orders/)**: nothing to install. Tap "Front counter staff" to take orders, or a section (Cakes, Bread…) to see its tickets. The whole system, server and database included, runs inside your browser, so each visitor gets their own bakery to play with.

[Watch the one-minute tour](https://benwolf21.github.io/#tour) · [Read the bilingual support case](https://github.com/benwolf21/technical-support-portfolio/blob/main/knowledge-base/cake-ticket.md) · [Run the SQL and API exercise](https://github.com/benwolf21/technical-support-portfolio)

![Browser menu with a separate illustration for every product](docs/menu.png)

## The problem

At a busy bakery counter, special orders were written on paper slips. A slip had to reach the right section (cakes, tarts, bread, kitchen) and be filed under the right day. Slips got lost, went to the wrong section or sat under the wrong date, and nobody noticed until the customer came to pick up an order that had never been made.

## What it does

- **One order, a ticket per section.** The counter takes the order once. Each item belongs to a section, so the order is split into one ticket for each section that has to make part of it, all under one order number.
- **Live status.** Each section sees only its own tickets and marks them acknowledged, in progress and ready. The counter sees every section's status on one screen, updated live. An order is ready only when every section is done. A change or a cancel sends the ticket back to the section to acknowledge again.
- **Pickup times that make sense.** Pickup days and times are limited to the opening hours, closed days and the café kitchen's closing time. Orders are grouped by day: today, tomorrow, later.
- **Reminders and alerts.** Alerts for tickets not acknowledged, orders due soon or late, unpaid balances and missing phone numbers, with a sound for new and changed orders. Customers get pickup reminders on their phone.
- **Works without Wi-Fi.** Orders taken on the phone while offline are saved and sent when the connection is back. The whole server can also run inside the phone as a demo.
- **Voice order entry.** Say the order ("New order for Rachel L, phone 310 555 0142. One Napoleon eight by eight pre-cut, write Happy Birthday Noa, and two baguettes. Pickup tomorrow at ten thirty AM. Paid by card.") and the app fills in a draft. Speech-to-text runs on the device with WhisperKit (Whisper); the server turns the text into name, phone, items, sizes, message, pickup time and payment.
- **Payments tracking.** Total, deposits, balance, method, refunds with a required reason, gift cards and loyalty points. Every payment records who took it and when. Tracking only: it does not process cards.
- **Roles and permissions.** Owner, manager, counter and section accounts. Sales, prices, refunds, points and settings need the owner or a manager.
- **Four languages.** English, Spanish, French and Farsi (right to left), chosen per person.
- **Closing check.** Before the last person leaves, the app lists anything for the next open day that a section has not acknowledged, and records who closed.
- **More for the shop:** production lists per section, dairy/parve and allergen labels, custom cake requests with photos and quotes, standing orders, stock with low-stock alerts, deliveries, checklists, shifts and a time clock, sales reports with CSV export, and a customer app for ordering ahead.

See [FEATURES.md](FEATURES.md) for the full list and what is not done yet.

## How it's built

- **Server:** Node.js 22 (22.13 or newer) using only built-in modules, including `node:sqlite` for the database. There are no npm dependencies. Passwords are hashed with scrypt; sessions use HttpOnly cookies; changes need a custom request header; repeated wrong passwords cause a short lockout.
- **iPhone and iPad app:** SwiftUI, iOS 17 or newer, generated with XcodeGen from `ios/project.yml`. The same code builds a staff app and a customer app. Voice entry uses [WhisperKit](https://github.com/argmaxinc/WhisperKit) (MIT licence, vendored in `ios/Vendor/WhisperKit`).
- **Demo on the phone:** `tools/bundle-server-for-phone.mjs` packs the Node server into one JavaScript file that runs inside the app with small shims for the file system, crypto and SQLite.
- **Android app:** Kotlin and Jetpack Compose (Android 8 or newer), in `android/`. It does what the counter and the sections do on the iPhone: today, tomorrow and later orders, new orders with product photos and pickup times from the opening hours, each section's tickets, order details with payments, live updates over server-sent events, orders saved on the phone while offline, and the same four languages, reading the same translation file as the web app. OkHttp for the network, kotlinx.serialization for JSON, Coil for photos.
- **Browser version:** the server also serves the staff screens as a web page (`public/app`).
- **Live demo in the browser:** `tools/build-web-demo.mjs` packs the same server into a service worker (`web/sw.js`) that answers the web page's requests inside the browser, with SQLite compiled to WebAssembly ([sql.js](https://github.com/sql-js/sql.js), MIT licence, in `web/vendor`). Each visitor's bakery is saved in the browser (IndexedDB), and opening the demo address with `?reset` at the end gives a fresh one. It is published to GitHub Pages.
- **Tests** · Run the [web and server suite](test/) with Node’s built-in test runner. They cover order routing, payments, permissions, the customer app, cake requests, standing orders, reports, backups and the HTTP API. The Android app has 7 more for prices, pickup times, dates, translations and the order data it sends. [Check keyboard and payment cancellation behavior](docs/counter-dialogs.md).
- **Localization QA** · Search for `Crème %d` with the interface set to French. With zero matches, the label should read `0 résultats pour « Crème %d »`. The old formatter processed inserted text twice and changed the query to `Crème 0`. [Run the regression tests](test/localization.test.js) with `node --test test/localization.test.js`. They also check that translated templates preserve argument numbers and types, even when the word order changes.

## Why could one customer note prevent a whole production list from loading?

The server included a short customer summary on some orders. The iOS production screen expected two additional fields from the full order detail response. When a note was present, decoding could fail for the entire list. The production model now reads the two fields that this endpoint supplies. The server response stays unchanged.

Run `node --test test/production-decoding.test.js` with Node.js and Swift installed. The [test](test/production-decoding.test.js) creates three fictional orders in memory, serializes the server response and passes it to the [Swift decoder](test/production/main.swift). The decoder uses the app’s production models. It checks the data contract without launching the iOS interface.

## Can a pickup land on February 29 in a non-leap year?

The API used to accept `2099-02-29T10:00`. JavaScript could interpret the date as March 1 while the order kept the original text. A customer and the kitchen could end up looking at different days.

Run `node --test --test-name-pattern='calendar rejects|pickup dates|pickup minute' test/calendar.test.js test/features.test.js`. The [HTTP regression](test/features.test.js) uses a temporary in-memory database. It expects a 400 response identifying the invalid field and checks that the counts of orders, kitchen tickets, cake requests, standing orders and scheduled runs stay unchanged. The [calendar tests](test/calendar.test.js) also cover leap centuries and midnight.

If a customer reports this issue, confirm the intended date before changing an existing order. Validation applies to new submissions and edits. It leaves earlier records untouched.

## Why does a repeat schedule show a pickup the kitchen never received?

A standing order records each date it tried to generate, including closed days. The old preview treated those attempts as pickups. The API now lists up to three distinct dates from open or ready orders, using the current pickup date after a reschedule. A canceled or collected order drops out of the preview. Stopping the schedule leaves existing orders in place.

Check the original order before entering a replacement. If the shop requires a phone number, an active schedule now needs one too. Correcting a schedule does not automatically retry previously skipped days.

Run `node --test --test-name-pattern='standing pickup' test/workflow.test.js` to follow a simulated café order through a closure, cancellation, collection and reschedule. The tests also verify that rerunning generation creates no duplicate orders.

## Check a translation change

Run `node --test test/catalog-generation.test.js test/localization.test.js` with Python 3 available. The first test rebuilds both catalogs in a temporary directory and compares each with its checked-in version. The second verifies the arguments in translated messages and the behavior of search results. The generator check skips locally when `python3` is unavailable.

The catalogs intentionally differ. The browser has its own size picker, contact buttons and speech prompts. The phone has demo controls and supplies the app name to the microphone alert at runtime. To change a phrase, edit [the generator](tools/make-strings.py), run `python3 tools/make-strings.py` from the repository root and review the changes to both files.

## Run it

You need Node 22.13 or newer. There is nothing to install.

```bash
npm run demo    # demo mode: every account has the password demo1234
npm test        # run the web and server suite
```

Demo mode prints the accounts: `owner`, `manager`, `counter1`, `counter2`, `counter3`, `cakes`, `tarts`, `bread`, `kitchen` (and a shared `bakery` login), all with the password `demo1234`. Open http://localhost:3000 in a browser, or use the iPhone or Android app.

For the iPhone app in the simulator (needs Xcode and XcodeGen):

```bash
node tools/bundle-server-for-phone.mjs
cd ios && xcodegen generate && open BakeryOrders.xcodeproj
```

Run it on an iPhone simulator and tap "Demo on this phone (no Wi-Fi needed)". See [ios/README.md](ios/README.md).

For the Android app (needs JDK 17 and the Android SDK), start `npm run demo`, then:

```bash
cd android && ./gradlew installDebug
```

The emulator reaches the demo server at `10.0.2.2:3000` and signs in by itself. See [android/README.md](android/README.md).

`npm start` is for real use: it creates the accounts once with random passwords and prints them. Data lives in `data/bakery.sqlite`, with a backup every 3 hours in `data/backups/`. A second backup in the same hour replaces the previous snapshot only after the new one finishes.

For a recovery drill, stop the test server and restore into a disposable directory with `node tools/restore-backup.mjs path/to/backup.sqlite path/to/practice.sqlite`. Verify the order count and open tickets before switching over. An existing target is copied aside first. If that recovery name already exists or a nonempty write-ahead log is present, the restore stops. Keep database files and their sidecars together and verify a clean SQLite checkpoint before retrying.

## Can every item be ordered with a picture?

[Open the practice bakery](https://benwolf21.github.io/bakery-orders/) and choose **Front counter staff**. Open Royal Chocolate to see its larger picture and size options. Choose **Cancel** to return to the menu without adding anything.

Try typing `royal 8x8`, `royal ۸×۸` or `royal 1/2 sheet` in the web search box. The first two find the same 8×8 cake. The last finds the half sheet. The [search tests](test/menu-search.test.js) compare product IDs and prices against the printed sizes.

The [catalog check](test/catalog.test.js) compares every active item with the current artwork map. It checks for missing pairs, duplicate files, unused menu pictures and outdated image counts. The [browser check](tools/check-menu.mjs) also decodes each thumbnail and full-size image, opens each size picker and verifies the number of choices. A missing thumbnail fails even if the browser displays the full-size fallback.

<details>
<summary>Run the checks on a local demo build</summary>

Use a clean checkout with Node.js 22.13 or later. The optional browser check uses an existing Chrome installation, Playwright Core and Python 3. The build replaces the generated demo folders.

```sh
node --test test/catalog.test.js
node tools/build-web-demo.mjs
python3 -m http.server 8765 --bind 127.0.0.1 --directory web-demo
```

In a second terminal at the repository root, run `node tools/check-menu.mjs`. Stop the local server with Control-C when done. The check uses a fresh practice session. It does not submit orders or inspect an existing browser profile. Matching a file to its entry cannot establish whether the illustration accurately depicts the ingredients.

</details>

## Screenshots

From the iPhone app, each screen in a different colour theme, and the Android app. The current catalog has 186 AI-generated illustrations for 355 menu variants. Earlier screenshots and the inspiration gallery use Wikimedia Commons photos ([credits](CREDITS.md)).

<p align="center">
  <img src="docs/1-a-ticket-per-section.png" alt="Today's orders at the counter and the bread baker's make list" width="100%">
  <img src="docs/2-voice-orders.png" alt="Taking an order by voice, and the new-order screen with product photos" width="100%">
  <img src="docs/3-cakes.png" alt="Choosing a cake size with how many people it serves, and a wedding cake request with photos" width="100%">
  <img src="docs/4-the-whole-shop.png" alt="Customers with points, and the day's summary with the language picker" width="100%">
  <img src="docs/5-android.png" alt="The Android app: tomorrow's orders, the new-order screen with product photos, the bakery section's tickets, and an order's details" width="100%">
</p>

## How I built it

I work the front counter of a bakery and saw this problem every day, so I built this on my own time with Claude Code, an AI coding agent. Most of the code was written by the agent under my direction. My part:

- **The problem and the workflow.** I mapped how orders really move: who takes them, which section makes which item, where slips got lost, and what the counter needs to see at a glance.
- **The specification.** I decided what the app should do, in what order, and what to leave out, and wrote it up for the agent feature by feature.
- **Testing.** I tried every feature in the simulator and on my own iPhone, and on an Android emulator, reported what was wrong, and checked each fix before moving on. Automated regression tests check those fixes.
- **The screens and words.** I chose the layout, the colours and the plain wording, with four languages for a team that speaks English, Spanish, French and Farsi.

## Licence

MIT. See [LICENSE](LICENSE). WhisperKit keeps its own MIT licence in `ios/Vendor/WhisperKit/LICENSE`.
