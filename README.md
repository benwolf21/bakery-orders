# Bakery Orders

An order system for a busy bakery counter: one order is taken once, split into a ticket for each kitchen section, and tracked until the customer picks it up.

The bakery in this repository, "Petit Pain Bakery", is fictional. Its menu, prices, hours, address, staff accounts and customers are invented demo data.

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
- **Browser version:** the server also serves the staff screens as a web page (`public/app`).
- **Tests:** 103 automated tests in 5 files (`test/`), run with Node's built-in test runner. They cover order routing, payments, permissions, the customer app, cake requests, standing orders, reports, backups and the HTTP API.

## Run it

You need Node 22.13 or newer. There is nothing to install.

```bash
npm run demo    # demo mode: every account has the password demo1234
npm test        # the 103 automated tests
```

Demo mode prints the accounts: `owner`, `manager`, `counter1`, `counter2`, `counter3`, `cakes`, `tarts`, `bread`, `kitchen` (and a shared `bakery` login), all with the password `demo1234`. Open http://localhost:3000 in a browser, or use the iPhone app.

For the iPhone app in the simulator (needs Xcode and XcodeGen):

```bash
node tools/bundle-server-for-phone.mjs
cd ios && xcodegen generate && open BakeryOrders.xcodeproj
```

Run it on an iPhone simulator and tap "Demo on this phone (no Wi-Fi needed)". See [ios/README.md](ios/README.md).

`npm start` is for real use: it creates the accounts once with random passwords and prints them. Data lives in `data/bakery.sqlite`, with a backup every 3 hours in `data/backups/`.

## Screenshots

From the iPhone app, each in a different colour theme. Product and cake photos are from Wikimedia Commons under free licences ([credits](CREDITS.md)).

| Orders | Order | New order |
| --- | --- | --- |
| <img src="docs/screenshots/orders.png" alt="Today's orders with call, text and email buttons" width="260"> | <img src="docs/screenshots/order-detail.png" alt="One order with call, text and email" width="260"> | <img src="docs/screenshots/new-order.png" alt="New order with product photos" width="260"> |

| Cake sizes | Voice order | My station |
| --- | --- | --- |
| <img src="docs/screenshots/cake-sizes.png" alt="Choosing a cake size, with how many people each serves" width="260"> | <img src="docs/screenshots/voice-order.png" alt="Taking an order by voice" width="260"> | <img src="docs/screenshots/my-station.png" alt="The bread baker's make list" width="260"> |

| Custom cake request | Customers | More |
| --- | --- | --- |
| <img src="docs/screenshots/cake-request.png" alt="A wedding cake request with the customer's photos" width="260"> | <img src="docs/screenshots/customers.png" alt="Customers with order counts and points" width="260"> | <img src="docs/screenshots/more-settings.png" alt="Today's summary and languages" width="260"> |

## How I built it

I work the front counter of a bakery and saw this problem every day, so I built this on my own time with Claude Code, an AI coding agent. Most of the code was written by the agent under my direction. My part:

- **The problem and the workflow.** I mapped how orders really move: who takes them, which section makes which item, where slips got lost, and what the counter needs to see at a glance.
- **The specification.** I decided what the app should do, in what order, and what to leave out, and wrote it up for the agent feature by feature.
- **Testing.** I tried every feature in the simulator and on my own iPhone, reported what was wrong, and checked each fix before moving on. The 103 automated tests keep those fixes from breaking again.
- **The screens and words.** I chose the layout, the colours and the plain wording, with four languages for a team that speaks English, Spanish, French and Farsi.

## Licence

MIT. See [LICENSE](LICENSE). WhisperKit keeps its own MIT licence in `ios/Vendor/WhisperKit/LICENSE`.
