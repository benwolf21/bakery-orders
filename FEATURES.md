# What the app does

The bakery, its menu and its staff accounts are fictional demo data.

Everything below is built and tested (`npm test`) in the iPhone and iPad app. The Android app (`android/`) covers the counter and the sections: orders by day, new orders, section tickets, order details with pickup and payment, live updates, offline orders and the four languages.

## Inside (staff)

| Area | What it does | Where |
| --- | --- | --- |
| Orders | Take, change, cancel, pay, mark ready, pick up; Today / Tomorrow / Later; search; voice orders; offline queue | New order, Front |
| Sections | Each section's make-list per day with totals, earliest pickup, messages, pre-cut, made ticks | My station |
| **Production list** | One list per section for any day or the week, with who each item is for and allergy warnings; prints | More → Production list |
| **Customers** | One record per phone number: notes, allergies, diet, tags, favorites, history, points. The allergy and notes show at the top of every order for that customer | More → Customers |
| **Cake requests** | Custom, wedding, event and catering requests with pictures. A manager prices it, the customer says yes in the app (or by phone), and the order goes to the cake section with the pictures and a deposit due | More → Cake requests |
| **Deposits** | Custom, wedding, event and catering orders ask for a deposit (default half). An alert fires when it is unpaid three days out | Order, Alerts |
| **Standing orders** | A café that wants 20 baguettes every morning: the app makes the real orders two weeks ahead, once each. Pause or stop any time | More → Standing orders |
| **Stock** | Ingredient and supply counts with a low line, delivery and waste log | More → Stock |
| **Order cutoff** | A product can close its orders at a time on the last day (Friday bread: 1 day before, by 18:00). The customer app says "Order by 6:00 PM 1 day before" and refuses later orders | Product settings |
| **Birthday points** | A customer who gives their birthday in Account gets 50 points on the day, once a year, with a message in their language | Customer app |
| **Daily limits** | Set "only 12 of these a day" on a product. At zero it shows sold out and the app stops taking orders for it | Product settings (server), Sold out |
| **Deliveries** | Delivery list per day, choose the driver, out for delivery, delivered | More → Deliveries |
| **Labels** | One sticker per item: Dairy/Parve, confirmed allergens, the customer's allergy, the bakery's dietary line | Order → Print labels |
| Sales | Revenue, average, by day, top items, categories, sources (counter / app / standing), new vs returning customers, compared with the period before, deposits owed, delivery fees, CSV download | More → Sales |
| Rewards | Points per dollar when an order is picked up; spend whole rewards at the counter or in the app; managers can adjust points | Customers |
| Online ordering settings | Turn app ordering on/off, delivery fee and minimum, notice hours, closed dates, cancel window, rewards rules, deposit percent | More → Online ordering |
| People and permissions | Owner, manager, counter, section accounts; prices, sales, points, quotes and settings need the owner or a manager picked at the top | More → People |
| Printing | Ticket, labels, production list | Order, Production |
| Offline | Orders taken without Wi-Fi are saved on the phone and sent when it is back; the whole app also runs as a demo on the phone | automatic |

## Outside (customers, inside the same app: "I'm a customer")

Browse the menu with prices (and photos when the owner adds them); sizes; Dairy/Parve; allergens (only shown once the owner has confirmed them for that product, otherwise "ask us"); a warning when an item contains something on the customer's allergy list; order for pick up or delivery; pick a day and time from the opening hours; notice-time, closed-date, lead-time and daily-limit rules; use rewards; pay at pick up (or in the app when payment is turned on); order status in plain words (Received, Being made, Ready, Picked up / Out for delivery, Delivered); reorder; cancel while it is early enough; custom cake request with up to four pictures, see the price, accept and pay the deposit; points and history; reminders on their own phone the evening before and an hour before; messages when the order is ready or a price is ready; English, Spanish, French and Farsi (Farsi right to left).

## Two apps

`ios/project.yml` builds two apps from the same code: **BakeryOrders** (staff, `com.example.bakeryorders`) and **BakeryOrdersCustomer** (customers, `com.example.bakeryorders.customer`: opens straight into ordering, no staff sign-in or tools). Both run in the simulator without an Apple Developer account. The staff app still has "See the customer app" in More for testing.

## Not done, and why

- **Card payments are off.** The server has the payment code (test mode that moves no money, and a Stripe Checkout adapter with signed webhooks), but nothing can be charged until there is a Stripe account, a key on the server and a test with real Stripe. Customers pay at pick up.
- **Push notifications when the app is closed** need the paid Apple Developer Program. Until then: alerts while the app is open and reminders scheduled on the phone.
- **Allergen data is not guessed.** Products have an allergen list and a "confirmed" switch. The server suggests allergens from product names for the owner to check, but customers and stickers only show a list the owner confirmed.
- **Account claim:** if a customer makes an app account with a phone number the counter already knows, their old orders and points stay hidden until staff tap "Yes, same person" (no text-message check exists yet).
- Supplier purchase orders, Uber Eats / DoorDash real integration.

## Defaults (change any of them in More → Online ordering)

- Rewards: 1 point per $1 once an order is picked up; 100 points = $5 off. A manager can add or take off points.
- Custom cake deposit: half. Weddings need two weeks' notice, events and catering three days, other custom cakes two days.
- Online orders need 3 hours' notice, can be canceled in the app until 24 hours before and only before a section starts it. Delivery $12 with a $60 minimum (placeholders: set the real ones).
- Customers cannot see a product's allergens until the owner has confirmed them; staff can set them per product (server) and see suggestions.
- An app order from a customer goes straight to the sections like a counter order (no approval step), except custom cakes, which a manager prices first.

## Added most recently (staff app, More tab)
- Refunds: on an order, "Refund" asks how much, how and why. A reason is required; only a manager, or someone the owner lets approve refunds, can do it. It shows in the audit trail and as Refunds in Sales.
- What to order: Stock shows what is low, grouped by supplier, with a suggested amount, and can be shared as a list.
- Checklists (opening, closing, weekly): anyone can tick a task; the Today card shows how many are left.
- Shifts: who works when, a week at a time. Needs the schedule permission.
- Owner permissions per person: sales, points, quotes, online settings, export, refunds, schedule.
- Not yet proved: card payments against real Stripe, push when the app is closed, native-speaker review of Spanish/French/Persian text.
- Time clock: each person taps Clock in / Clock out (More → Time clock) after picking their name at the top; anyone with the schedule permission sees hours per person for the last 7 days and can fix a forgotten clock-out.
- Gift cards: sell with a code, check the balance, use on an order as a "Gift card" payment (never more than the balance), switch off a lost card; every use is logged.
