import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, getSettings, saveSetting } from '../server/db.js';
import { seedIfEmpty } from '../server/seed.js';
import { createApp } from '../server/index.js';
import { resetFailures } from '../server/auth.js';
import { resetCustomerFailures } from '../server/customers.js';
import { resetSignupLimit } from '../server/routes-extra.js';
import { verifyStripeSignature } from '../server/payments.js';
import { addDays, localDate, localNow } from '../server/util.js';
import { createHmac } from 'node:crypto';

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  seedIfEmpty(db, { demoPasswords: true });
  server = createApp(db);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections?.(); server.close(); });

async function call(method, path, { body, cookie, raw } = {}) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(method !== 'GET' ? { 'x-bakery': '1' } : {}), ...(raw?.headers || {}) }, body: raw ? raw.body : (body ? JSON.stringify(body) : undefined) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, headers: res.headers, text };
}
async function staff(username = 'counter1') {
  resetFailures();
  const res = await call('POST', '/api/login', { body: { username, password: 'demo1234' } });
  return res.headers.get('set-cookie').split(';')[0];
}
const tz = () => getSettings(db).timezone;
function openDay(offset = 3) {
  let day = addDays(localDate(localNow(tz())), offset);
  while (getSettings(db).closed_weekdays.includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, 1);
  return day;
}
const productId = (name) => db.prepare('SELECT id FROM products WHERE name = ?').get(name).id;
const person = (username) => db.prepare('SELECT id, name FROM employees WHERE username = ?').get(username);
let phoneN = 0;
const newPhone = () => `310-555-${String(7000 + phoneN++).padStart(4, '0')}`;

async function register(phone = newPhone(), name = 'Maya Cohen', language = 'en') {
  resetCustomerFailures();
  resetSignupLimit();
  const res = await call('POST', '/api/c/register', { body: { name, phone, password: 'secret12', language } });
  assert.equal(res.status, 201, res.text);
  return { phone, cookie: res.headers.get('set-cookie').split(';')[0], customer: res.json.customer };
}

test('every counter order creates one customer record per phone number, even when written differently', async () => {
  const cookie = await staff();
  const day = openDay();
  const body = (phone) => ({ client_token: `c-${Math.random()}`, customer_name: 'Rina', customer_phone: phone, pickup_at: `${day}T10:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 2 }], payment_status: 'unpaid' });
  const a = await call('POST', '/api/orders', { cookie, body: body('(424) 555-0111') });
  const b = await call('POST', '/api/orders', { cookie, body: body('+1 424-555-0111') });
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  assert.equal(a.json.order.customer_id, b.json.order.customer_id);
  const list = await call('GET', '/api/crm/customers?q=424', { cookie });
  assert.equal(list.json.customers.length, 1);
  assert.equal(list.json.customers[0].orders, 2);
});

test('customer notes and allergies show on the order for staff', async () => {
  const cookie = await staff();
  const phone = newPhone();
  const day = openDay();
  const first = await call('POST', '/api/orders', { cookie, body: { client_token: `n-${Math.random()}`, customer_name: 'Noa', customer_phone: phone, pickup_at: `${day}T11:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 1 }], payment_status: 'unpaid' } });
  const put = await call('PUT', `/api/crm/customers/${first.json.order.customer_id}`, { cookie, body: { allergens: ['tree nuts', 'bogus'], diet: ['nut-free'], notes: 'Wants the card signed Savta', tags: 'vip,synagogue' } });
  assert.equal(put.status, 200);
  assert.deepEqual(put.json.customer.allergens, ['tree nuts'], 'unknown allergens are dropped');
  const order = await call('GET', `/api/orders/${first.json.order.id}`, { cookie });
  assert.deepEqual(order.json.order.customer_flags.allergens, ['tree nuts']);
  assert.equal(order.json.order.customer_flags.notes, 'Wants the card signed Savta');
  const bad = await call('PUT', `/api/crm/customers/${first.json.order.customer_id}`, { cookie, body: { phone: '12' } });
  assert.equal(bad.status, 400);
});

test('loyalty: points arrive when the order is picked up, can be spent, and come back if the order is canceled', async () => {
  const cookie = await staff();
  const phone = newPhone();
  const day = openDay();
  const make = (extra = {}) => call('POST', '/api/orders', { cookie, body: { client_token: `l-${Math.random()}`, customer_name: 'Loyal Lee', customer_phone: phone, pickup_at: `${day}T09:00`, items: [{ product_id: productId('Petit Pain Cake, 8″'), qty: 3 }], payment_status: 'paid', payment_method: 'Card', ...extra } });
  const o1 = await make();
  assert.equal(o1.status, 201, o1.text);
  const cid = o1.json.order.customer_id;
  const points = () => db.prepare('SELECT points FROM customers WHERE id = ?').get(cid).points;
  assert.equal(points(), 0, 'nothing yet: not picked up');
  assert.equal((await call('POST', `/api/orders/${o1.json.order.id}/collect`, { cookie, body: {} })).status, 200);
  assert.equal(points(), 180, '$180 spent = 180 points');
  assert.equal((await call('POST', `/api/orders/${o1.json.order.id}/collect`, { cookie, body: {} })).status, 409);
  assert.equal(points(), 180, 'picking up twice does not pay twice');
  assert.equal((await call('POST', `/api/orders/${o1.json.order.id}/reopen`, { cookie })).status, 200);
  assert.equal(points(), 0, 'undoing the pick up takes the points back');
  await call('POST', `/api/orders/${o1.json.order.id}/collect`, { cookie, body: {} });
  // spend one reward ($5 for 100 points)
  const o2 = await make({ redeem_points: 100, payment_status: 'unpaid' });
  assert.equal(o2.status, 201, o2.text);
  assert.equal(o2.json.order.credit_cents, 500);
  assert.equal(o2.json.order.total_cents, 18000 - 500);
  assert.equal(points(), 80);
  const cancel = await call('POST', `/api/orders/${o2.json.order.id}/cancel`, { cookie, body: { reason: 'changed mind' } });
  assert.equal(cancel.status, 200);
  assert.equal(points(), 180, 'canceling gives the spent points back');
  const tooMany = await make({ redeem_points: 100000, payment_status: 'unpaid' });
  assert.equal(tooMany.status, 201);
  assert.equal(tooMany.json.order.points_used, 100 * Math.floor(180 / 100), 'only whole rewards the customer has');
  const none = await call('POST', '/api/orders', { cookie, body: { client_token: `l-${Math.random()}`, customer_name: 'Nobody', customer_phone: newPhone(), pickup_at: `${day}T09:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 1 }], payment_status: 'unpaid', redeem_points: 100 } });
  assert.equal(none.status, 400);
});

test('a manager can adjust points, staff cannot', async () => {
  const cookie = await staff();
  const c = await call('POST', '/api/crm/customers', { cookie, body: { name: 'Gift Gila', phone: newPhone() } });
  assert.equal(c.status, 201);
  const counter1 = person('counter1'), manager = person('manager');
  const denied = await call('POST', `/api/crm/customers/${c.json.customer.id}/points`, { cookie, body: { points: 50, person_id: counter1.id } });
  assert.equal(denied.status, 403);
  const ok = await call('POST', `/api/crm/customers/${c.json.customer.id}/points`, { cookie, body: { points: 50, note: 'Birthday', person_id: manager.id } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.customer.points, 50);
  const below = await call('POST', `/api/crm/customers/${c.json.customer.id}/points`, { cookie, body: { points: -80, person_id: manager.id } });
  assert.equal(below.status, 400);
});

test('standing orders make real orders for the coming weeks, once each, and can be stopped', async () => {
  const cookie = await staff();
  const open = [0, 1, 2, 3, 4, 5].filter((d) => !getSettings(db).closed_weekdays.includes(d));
  const body = { customer_name: 'Cafe Lumiere (standing)', customer_phone: newPhone(), weekdays: open, pickup_time: '07:30', items: [{ product_id: productId('Baguette (Regular)'), qty: 20 }, { product_id: productId('Country Sourdough Loaf'), qty: 6 }], notes: 'Back door' };
  const made = await call('POST', '/api/standing', { cookie, body });
  assert.equal(made.status, 201, made.text);
  const count = () => db.prepare("SELECT COUNT(*) AS n FROM orders WHERE source = 'standing' AND customer_name = ?").get(body.customer_name).n;
  const first = count();
  assert.ok(first >= 10, `expected a couple of weeks of orders, got ${first}`);
  const again = await call('POST', '/api/standing-generate', { cookie, body: {} });
  assert.equal(again.json.made, 0, 'running again makes nothing new');
  assert.equal(count(), first);
  const order = db.prepare("SELECT id FROM orders WHERE source = 'standing' AND customer_name = ? ORDER BY pickup_at LIMIT 1").get(body.customer_name);
  const detail = await call('GET', `/api/orders/${order.id}`, { cookie });
  assert.equal(detail.json.order.tasks.length, 1, 'goes to the bread section like any order');
  assert.match(detail.json.order.notes, /Standing order/);
  const bad = await call('POST', '/api/standing', { cookie, body: { ...body, weekdays: [] } });
  assert.equal(bad.status, 400);
  const id = made.json.standing.id;
  const paused = await call('PUT', `/api/standing/${id}`, { cookie, body: { paused_until: addDays(localDate(localNow(tz())), 60) } });
  assert.equal(paused.status, 200);
  assert.equal((await call('DELETE', `/api/standing/${id}`, { cookie })).status, 200);
  assert.equal((await call('GET', '/api/standing', { cookie })).json.standing.find((s) => s.id === id).active, false);
});

test('customers: sign up, sign in, wrong passwords are throttled, and nobody sees another customer\'s orders', async () => {
  const a = await register();
  assert.equal((await call('POST', '/api/c/register', { body: { name: 'Dup', phone: a.phone, password: 'secret12' } })).status, 409);
  assert.equal((await call('POST', '/api/c/register', { body: { name: '', phone: '12', password: 'x' } })).status, 400);
  resetCustomerFailures();
  for (let i = 0; i < 5; i += 1) assert.equal((await call('POST', '/api/c/login', { body: { phone: a.phone, password: 'wrongwrong' } })).status, 401);
  assert.equal((await call('POST', '/api/c/login', { body: { phone: a.phone, password: 'secret12' } })).status, 429);
  resetCustomerFailures();
  const login = await call('POST', '/api/c/login', { body: { phone: a.phone, password: 'secret12' } });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /HttpOnly/);
  assert.equal((await call('GET', '/api/c/orders')).status, 401);
  const b = await register();
  const day = openDay(4);
  const order = await call('POST', '/api/c/orders', { cookie: a.cookie, body: { client_token: 'x1', pickup_at: `${day}T10:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 2 }] } });
  assert.equal(order.status, 201, order.text);
  assert.equal((await call('GET', `/api/c/orders/${order.json.order.id}`, { cookie: b.cookie })).status, 404);
  assert.equal((await call('POST', `/api/c/orders/${order.json.order.id}/cancel`, { cookie: b.cookie })).status, 404);
  assert.equal((await call('GET', `/api/c/orders/${order.json.order.id}`, { cookie: a.cookie })).status, 200);
  // a customer cannot use a staff route and staff cookies are not customer cookies
  assert.equal((await call('GET', '/api/dashboard', { cookie: a.cookie })).status, 401);
});

test('a customer order reaches the sections, shows plain status words, notifies in their language, and can be reordered', async () => {
  const me = await register(newPhone(), 'Sofía Ramos', 'es');
  const day = openDay(4);
  const placed = await call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: 'o1', pickup_at: `${day}T10:30`, notes: 'Sin nueces por favor', items: [{ product_id: productId('Petit Pain Cake, 8″'), qty: 1, instructions: 'Write "Feliz cumpleaños"' }, { product_id: productId('Baguette (Regular)'), qty: 3 }] } });
  assert.equal(placed.status, 201, placed.text);
  const id = placed.json.order.id;
  assert.equal(placed.json.order.state, 'received');
  assert.equal(placed.json.order.total_cents, 6000 + 3 * 300);
  assert.equal((await call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: 'o1', pickup_at: `${day}T10:30`, items: [{ product_id: productId('Baguette (Regular)'), qty: 3 }] } })).json.duplicate, true, 'sending twice makes one order');
  const full = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  assert.equal(full.source, 'app');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE order_id = ?').get(id).n, 2, 'cakes and bread both got a ticket');
  const cookie = await staff();
  assert.equal((await call('POST', `/api/orders/${id}/ready`, { cookie })).status, 200);
  const status = await call('GET', `/api/c/orders/${id}`, { cookie: me.cookie });
  assert.equal(status.json.order.state, 'ready');
  const notes = await call('GET', '/api/c/notifications', { cookie: me.cookie });
  assert.deepEqual(notes.json.notifications.map((n) => n.kind).sort(), ['ready', 'received']);
  assert.match(notes.json.notifications.find((n) => n.kind === 'ready').title, /listo/, 'Spanish text');
  await call('POST', `/api/orders/${id}/payments`, { cookie, body: { amount_cents: 6900, method: 'Cash' } });
  assert.equal((await call('POST', `/api/orders/${id}/collect`, { cookie, body: {} })).status, 200);
  const loyalty = await call('GET', '/api/c/loyalty', { cookie: me.cookie });
  assert.equal(loyalty.json.points, 69);
  const again = await call('GET', `/api/c/orders/${id}/reorder`, { cookie: me.cookie });
  assert.equal(again.json.items.length, 2);
  assert.equal(again.json.items[0].instructions, 'Write "Feliz cumpleaños"');
  db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(productId('Baguette (Regular)'));
  const gone = await call('GET', `/api/c/orders/${id}/reorder`, { cookie: me.cookie });
  assert.deepEqual(gone.json.unavailable, ['Baguette (Regular)']);
  db.prepare('UPDATE products SET active = 1 WHERE id = ?').run(productId('Baguette (Regular)'));
});

test('online ordering rules: notice time, closed days, lead days, daily limits, delivery fee and minimum', async () => {
  const me = await register();
  const place = (extra) => call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: `r-${Math.random()}`, items: [{ product_id: productId('Baguette (Regular)'), qty: 1 }], ...extra } });
  const soon = `${localNow(tz()).slice(0, 10)}T${localNow(tz()).slice(11, 16)}`;
  const tooSoon = await place({ pickup_at: soon });
  assert.equal(tooSoon.status, 400);
  const day = openDay(5);
  // blackout
  saveSetting(db, 'online', { ...getSettings(db).online, blackout_dates: [day] });
  const blocked = await place({ pickup_at: `${day}T10:00` });
  assert.equal(blocked.status, 400);
  assert.match(blocked.json.fields.pickup_at, /call us/);
  saveSetting(db, 'online', { ...getSettings(db).online, blackout_dates: [] });
  // lead days
  const wedding = productId('Petit Pain Cake, 8″');
  db.prepare('UPDATE products SET lead_days = 30 WHERE id = ?').run(wedding);
  const lead = await place({ pickup_at: `${day}T10:00`, items: [{ product_id: wedding, qty: 1 }] });
  assert.equal(lead.status, 400);
  db.prepare('UPDATE products SET lead_days = 0 WHERE id = ?').run(wedding);
  // daily limit
  const loaf = productId('Seeded Brioche, Regular');
  db.prepare('UPDATE products SET daily_limit = 5 WHERE id = ?').run(loaf);
  const four = await place({ pickup_at: `${day}T10:00`, items: [{ product_id: loaf, qty: 4 }] });
  assert.equal(four.status, 201);
  const two = await place({ pickup_at: `${day}T10:00`, items: [{ product_id: loaf, qty: 2 }] });
  assert.equal(two.status, 400);
  assert.match(Object.values(two.json.fields)[0], /Only 1/);
  const staffCookie = await staff();
  const menu = await call('GET', `/api/c/menu?date=${day}`);
  assert.equal(menu.json.products.find((p) => p.id === loaf).left, 1);
  const counter = await call('POST', '/api/orders', { cookie: staffCookie, body: { client_token: `r-${Math.random()}`, customer_name: 'Counter', customer_phone: newPhone(), pickup_at: `${day}T10:00`, items: [{ product_id: loaf, qty: 2 }], payment_status: 'unpaid' } });
  assert.equal(counter.status, 201, 'the counter can always override a limit');
  db.prepare('UPDATE products SET daily_limit = 0 WHERE id = ?').run(loaf);
  // delivery
  const small = await place({ pickup_at: `${day}T11:00`, delivery: true, delivery_address: '1 Example Ave' });
  assert.equal(small.status, 400);
  assert.match(small.json.fields.delivery_address, /at least/);
  const big = await place({ pickup_at: `${day}T11:00`, delivery: true, delivery_address: '1 Example Ave', items: [{ product_id: productId('Petit Pain Cake, 8″'), qty: 2 }] });
  assert.equal(big.status, 201, big.text);
  assert.equal(big.json.order.delivery_fee_cents, getSettings(db).online.delivery_fee_cents);
  assert.equal(big.json.order.total_cents, 12000 + getSettings(db).online.delivery_fee_cents);
  // staff see the delivery and can assign a driver
  const list = await call('GET', `/api/deliveries?date=${day}`, { cookie: staffCookie });
  const d = list.json.deliveries.find((x) => x.id === big.json.order.id);
  assert.ok(d);
  const assigned = await call('POST', `/api/orders/${d.id}/delivery`, { cookie: staffCookie, body: { driver_id: person('counter2').id } });
  assert.equal(assigned.status, 200);
  assert.equal(assigned.json.order.delivery_status, 'assigned');
  assert.equal((await call('POST', `/api/orders/${two.json?.order?.id || 99999}/delivery`, { cookie: staffCookie, body: { driver_id: person('counter1').id } })).status, 404);
  // pausing online ordering
  saveSetting(db, 'online', { ...getSettings(db).online, enabled: false });
  assert.equal((await place({ pickup_at: `${day}T10:00` })).status, 400);
  saveSetting(db, 'online', { ...getSettings(db).online, enabled: true });
});

test('canceling in the app is allowed only far enough ahead and only before work starts', async () => {
  const me = await register();
  const cookie = await staff();
  const far = openDay(6), near = localDate(localNow(tz()));
  const placed = await call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: 'cx', pickup_at: `${far}T10:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 1 }] } });
  assert.equal(placed.json.order.can_cancel, true);
  const task = db.prepare('SELECT id FROM tasks WHERE order_id = ?').get(placed.json.order.id);
  await call('POST', `/api/tasks/${task.id}/start`, { cookie });
  assert.equal((await call('GET', `/api/c/orders/${placed.json.order.id}`, { cookie: me.cookie })).json.order.can_cancel, false);
  assert.equal((await call('POST', `/api/c/orders/${placed.json.order.id}/cancel`, { cookie: me.cookie })).status, 409);
  const second = await call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: 'cy', pickup_at: `${far}T11:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 1 }] } });
  const gone = await call('POST', `/api/c/orders/${second.json.order.id}/cancel`, { cookie: me.cookie });
  assert.equal(gone.status, 200);
  assert.equal(gone.json.order.state, 'canceled');
  void near;
});

test('a returning phone number claims its old record, but the old history and points stay hidden until the counter confirms', async () => {
  const cookie = await staff();
  const phone = newPhone();
  const day = openDay();
  const old = await call('POST', '/api/orders', { cookie, body: { client_token: `v-${Math.random()}`, customer_name: 'Old Friend', customer_phone: phone, pickup_at: `${day}T10:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 1 }], payment_status: 'paid', payment_method: 'Cash' } });
  await call('POST', `/api/orders/${old.json.order.id}/collect`, { cookie, body: {} });
  const me = await register(phone, 'Old Friend');
  assert.equal(me.customer.verified, false);
  assert.equal((await call('GET', '/api/c/orders', { cookie: me.cookie })).json.orders.length, 0, 'past counter orders are not shown yet');
  assert.equal((await call('GET', '/api/c/loyalty', { cookie: me.cookie })).json.points, 0);
  assert.equal((await call('GET', `/api/c/orders/${old.json.order.id}`, { cookie: me.cookie })).status, 404);
  assert.equal((await call('POST', `/api/crm/customers/${me.customer.id}/verify`, { cookie, body: {} })).status, 200);
  assert.equal((await call('GET', '/api/c/orders', { cookie: me.cookie })).json.orders.length, 1);
  assert.equal((await call('GET', '/api/c/loyalty', { cookie: me.cookie })).json.points, 3, '$3.00 earns 3 points');
});

test('custom cake request: photos, a quote from a manager, acceptance, a deposit, and the cake section sees it', async () => {
  const me = await register();
  const cookie = await staff();
  const needed = `${openDay(10)}T15:00`;
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]).toString('base64');
  const early = await call('POST', '/api/c/cake-requests', { cookie: me.cookie, body: { needed_at: `${openDay(0)}T15:00`, theme: 'x' } });
  assert.equal(early.status, 400);
  const req = await call('POST', '/api/c/cake-requests', { cookie: me.cookie, body: { kind: 'custom', needed_at: needed, occasion: 'Anniversary', servings: 40, tiers: 2, flavor: 'Chocolate', filling: 'Raspberry', theme: 'Soccer ball, blue and gold', inscription: 'Mazal tov Talia', allergies: 'No nuts', budget_cents: 40000, photos: [jpg, jpg] } });
  assert.equal(req.status, 201, req.text);
  const id = req.json.request.id;
  assert.equal(req.json.request.photos.length, 2);
  assert.equal((await call('GET', `/api/cake-requests/${id}/photos/${req.json.request.photos[0]}`, { cookie })).status, 200);
  assert.equal((await call('GET', `/api/cake-requests/${id}/photos/${req.json.request.photos[0]}`)).status, 401);
  const queue = await call('GET', '/api/cake-requests?status=new', { cookie });
  assert.ok(queue.json.requests.some((r) => r.id === id));
  assert.equal((await call('POST', `/api/c/cake-requests/${id}/accept`, { cookie: me.cookie })).status, 409, 'cannot accept before there is a price');
  const counter1 = person('counter1'), manager = person('manager');
  assert.equal((await call('POST', `/api/cake-requests/${id}/quote`, { cookie, body: { quote_cents: 38000, person_id: counter1.id } })).status, 403);
  assert.equal((await call('POST', `/api/cake-requests/${id}/quote`, { cookie, body: { quote_cents: 38000, deposit_cents: 99999999, person_id: manager.id } })).status, 400);
  const quoted = await call('POST', `/api/cake-requests/${id}/quote`, { cookie, body: { quote_cents: 38000, person_id: manager.id, staff_note: 'Fondant soccer ball' } });
  assert.equal(quoted.status, 200, quoted.text);
  assert.equal(quoted.json.request.deposit_cents, 19000, 'half down by default');
  const notes = await call('GET', '/api/c/notifications', { cookie: me.cookie });
  assert.ok(notes.json.notifications.some((n) => n.kind === 'quote' && /380\.00/.test(n.body)));
  const accepted = await call('POST', `/api/c/cake-requests/${id}/accept`, { cookie: me.cookie });
  assert.equal(accepted.status, 200, accepted.text);
  const order = accepted.json.order;
  assert.equal(order.total_cents, 38000);
  assert.equal(order.deposit_due_cents, 19000);
  assert.equal(order.kind, 'custom_cake');
  const again = await call('POST', `/api/c/cake-requests/${id}/accept`, { cookie: me.cookie });
  assert.equal(again.status, 200); assert.equal(again.json.order, null, 'accepting twice makes one order');
  const full = await call('GET', `/api/orders/${order.id}`, { cookie });
  assert.equal(full.json.order.approval, 'approved');
  assert.equal(full.json.order.photos.length, 2);
  assert.ok(full.json.order.tasks.some((t) => t.department_slug === 'cakes'));
  assert.match(full.json.order.items[0].instructions, /Soccer ball/);
  assert.match(full.json.order.items[0].instructions, /ALLERGIES: No nuts/);
  // deposit: the alert fires inside three days; pay it in the app (test mode)
  assert.equal((await call('POST', `/api/c/orders/${order.id}/pay`, { cookie: me.cookie, body: {} })).status, 400, 'card payment is off by default');
  saveSetting(db, 'online', { ...getSettings(db).online, pay_now: 'test' });
  const paid = await call('POST', `/api/c/orders/${order.id}/pay`, { cookie: me.cookie, body: { amount_cents: 19000 } });
  assert.equal(paid.status, 200, paid.text);
  assert.equal(paid.json.order.deposit_due_cents, 0);
  const pays = await call('GET', `/api/orders/${order.id}`, { cookie });
  assert.match(pays.json.order.payments[0].method, /test/i, 'test payments are labeled so nobody thinks money moved');
  assert.equal((await call('POST', `/api/c/orders/${order.id}/pay`, { cookie: me.cookie, body: { amount_cents: 99999 } })).status, 400);
  saveSetting(db, 'online', { ...getSettings(db).online, pay_now: 'off' });
});

test('staff can take a wedding request over the phone and decline one', async () => {
  const cookie = await staff();
  const wedding = await call('POST', '/api/cake-requests', { cookie, body: { kind: 'wedding', name: 'Hila & Dan', phone: newPhone(), needed_at: `${openDay(30)}T17:00`, servings: 150, tiers: 4, theme: 'Naked cake with flowers' } });
  assert.equal(wedding.status, 201, wedding.text);
  const tooSoon = await call('POST', '/api/cake-requests', { cookie, body: { kind: 'wedding', name: 'Rush', phone: newPhone(), needed_at: `${openDay(3)}T17:00`, servings: 100 } });
  assert.equal(tooSoon.status, 400, 'weddings need two weeks');
  const declined = await call('POST', `/api/cake-requests/${wedding.json.request.id}/decline`, { cookie, body: { note: 'Booked that day' } });
  assert.equal(declined.json.request.status, 'declined');
});

test('production list totals each section, flags allergies, and week view and labels work', async () => {
  const cookie = await staff();
  const day = openDay(7);
  const phone = newPhone();
  const a = await call('POST', '/api/orders', { cookie, body: { client_token: `p-${Math.random()}`, customer_name: 'Prod A', customer_phone: phone, pickup_at: `${day}T08:00`, items: [{ product_id: productId('Multigrain Loaf'), qty: 10 }], payment_status: 'unpaid' } });
  await call('PUT', `/api/crm/customers/${a.json.order.customer_id}`, { cookie, body: { allergens: ['sesame'] } });
  await call('POST', '/api/orders', { cookie, body: { client_token: `p-${Math.random()}`, customer_name: 'Prod B', customer_phone: newPhone(), pickup_at: `${day}T07:30`, items: [{ product_id: productId('Multigrain Loaf'), qty: 5 }, { product_id: productId('Petit Pain Cake, 8″'), qty: 1 }], payment_status: 'unpaid' } });
  const list = await call('GET', `/api/production?date=${day}`, { cookie });
  const bread = list.json.sections.find((s) => s.slug === 'bread');
  const line = bread.lines.find((l) => l.name === 'Multigrain Loaf');
  assert.equal(line.qty, 15);
  assert.equal(line.earliest, '07:30');
  assert.equal(line.orders.length, 2);
  assert.deepEqual(line.orders.find((o) => o.customer === 'Prod A').customer_flags.allergens, ['sesame']);
  assert.equal(list.json.sections.find((s) => s.slug === 'cakes').lines.length, 1);
  const only = await call('GET', `/api/production?date=${day}&section=cakes`, { cookie });
  assert.equal(only.json.sections.length, 1);
  const week = await call('GET', `/api/production/week?from=${day}&days=3`, { cookie });
  assert.equal(week.json.days.length, 3);
  assert.ok(week.json.days[0].sections.find((s) => s.slug === 'bread').total_qty >= 15);
  const labels = await call('GET', `/api/orders/${a.json.order.id}/labels`, { cookie });
  assert.equal(labels.json.labels[0].customer_allergens[0], 'sesame');
  assert.deepEqual(labels.json.labels[0].allergens, [], 'product allergens are not printed until the owner confirms them');
  assert.match(labels.json.labels[0].dietary, /dairy or parve/);
  await call('POST', `/api/orders/${a.json.order.id}/cancel`, { cookie, body: {} });
  const after = await call('GET', `/api/production?date=${day}&section=bread`, { cookie });
  assert.equal(after.json.sections[0].lines.find((l) => l.name === 'Multigrain Loaf').qty, 5, 'canceled orders leave the make list');
});

test('product allergens: suggestions are never shown to customers until confirmed', async () => {
  const cookie = await staff();
  const products = (await call('GET', '/api/admin/products', { cookie })).json.products;
  const almond = products.find((p) => p.name.startsWith('Almond Croissant'));
  assert.ok(almond.suggested_allergens.includes('tree nuts'));
  assert.equal(almond.allergens_verified, false);
  assert.equal((await call('GET', '/api/c/menu')).json.products.find((p) => p.id === almond.id).allergens, null);
  const save = await call('PUT', `/api/admin/products/${almond.id}`, { cookie, body: { allergens: ['gluten', 'dairy', 'eggs', 'tree nuts'], allergens_verified: true } });
  assert.equal(save.status, 200, save.text);
  assert.deepEqual((await call('GET', '/api/c/menu')).json.products.find((p) => p.id === almond.id).allergens, ['gluten', 'dairy', 'eggs', 'tree nuts']);
  const rejected = await call('PUT', `/api/admin/products/${almond.id}`, { cookie, body: { daily_limit: -3 } });
  assert.equal(rejected.status, 400);
});

test('stock: items count up and down, refuse to go below zero, and show as low', async () => {
  const cookie = await staff();
  const made = await call('POST', '/api/inventory', { cookie, body: { name: 'Butter (lb)', unit: 'lb', section: 'Bread', on_hand: 40, low_at: 20, supplier: 'Costco' } });
  assert.equal(made.status, 201, made.text);
  const id = made.json.id;
  assert.equal(made.json.items.find((i) => i.id === id).low, false);
  const used = await call('POST', `/api/inventory/${id}/adjust`, { cookie, body: { change: -25, reason: 'Croissants' } });
  assert.equal(used.json.items.find((i) => i.id === id).low, true);
  assert.equal((await call('POST', `/api/inventory/${id}/adjust`, { cookie, body: { change: -100 } })).status, 400);
  assert.equal((await call('POST', `/api/inventory/${id}/adjust`, { cookie, body: { change: 0 } })).status, 400);
  const log = await call('GET', `/api/inventory/${id}/log`, { cookie });
  assert.equal(log.json.log.length, 2);
});

test('a daily limit marks the item sold out in the app when today runs out', async () => {
  const cookie = await staff();
  const id = productId('Marble Cake');
  db.prepare('UPDATE products SET daily_limit = 2 WHERE id = ?').run(id);
  const today = localNow(tz()).slice(0, 10);
  const time = getSettings(db).hours[new Date(today + 'T12:00:00Z').getUTCDay()]?.[1] || '16:00';
  const left = await call('GET', '/api/bootstrap', { cookie });
  assert.equal(left.json.products.find((p) => p.id === id).left_today, 2);
  const o = await call('POST', '/api/orders', { cookie, body: { client_token: `s-${Math.random()}`, customer_name: 'Last cakes', customer_phone: newPhone(), pickup_at: `${today}T${time}`, items: [{ product_id: id, qty: 2 }], payment_status: 'unpaid' } });
  if (o.status === 201) {
    const after = await call('GET', '/api/bootstrap', { cookie });
    assert.equal(after.json.products.find((p) => p.id === id).sold_out, true);
  }
  db.prepare('UPDATE products SET daily_limit = 0 WHERE id = ?').run(id);
});

test('reports: categories, sources, new customers, previous period, deposits, and a CSV download', async () => {
  const cookie = await staff();
  const manager = person('manager');
  const from = localDate(localNow(tz())), to = addDays(from, 30);
  const r = await call('GET', `/api/reports?from=${from}&to=${to}&person_id=${manager.id}`, { cookie });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.json.by_category.length > 0);
  assert.ok(r.json.by_source.some((s) => s.name === 'app'));
  assert.ok(r.json.customers.distinct > 0);
  assert.ok(r.json.previous && r.json.previous.from < from);
  assert.ok(r.json.delivery.orders >= 1);
  assert.equal(r.json.by_weekday.length, 7);
  assert.equal(r.json.by_weekday.reduce((n, w) => n + w.days, 0), 31);
  assert.equal(r.json.by_weekday.reduce((n, w) => n + w.orders, 0), r.json.orders);
  assert.equal(r.json.by_week.reduce((n, w) => n + w.revenue_cents, 0), r.json.revenue_cents);
  assert.ok(r.json.by_week.every((w) => new Date(w.week_of + 'T12:00:00Z').getUTCDay() === 1));
  const csv = await call('GET', `/api/reports?from=${from}&to=${to}&person_id=${manager.id}&format=csv`, { cookie });
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.text, /^Petit Pain Bakery sales/);
  assert.equal((await call('GET', `/api/reports?from=${from}&to=${to}&person_id=${person('counter1').id}`, { cookie })).status, 403);
});

test('reminders: a customer is told the day before, once, in their language', async () => {
  const me = await register(newPhone(), 'Léa', 'fr');
  const tomorrow = addDays(localDate(localNow(tz())), 1);
  const row = db.prepare('SELECT id FROM orders LIMIT 1').get();
  void row;
  const cookie = await staff();
  const day = openDay(1) === tomorrow ? tomorrow : null;
  if (!day) return; // tomorrow is a closed day this week: nothing to remind
  const placed = await call('POST', '/api/orders', { cookie, body: { client_token: `rem-${Math.random()}`, customer_name: 'Léa', customer_phone: me.phone, pickup_at: `${day}T16:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 1 }], payment_status: 'unpaid' } });
  assert.equal(placed.status, 201, placed.text);
  assert.equal(server.extra.runReminders(), 1);
  assert.equal(server.extra.runReminders(), 0, 'not twice');
  const notes = (await call('GET', '/api/c/notifications', { cookie: me.cookie })).json.notifications;
  assert.match(notes.find((n) => n.kind === 'reminder').title, /demain/);
  assert.ok(notes.some((n) => n.kind === 'balance'));
});

test('Stripe webhooks must be signed; online card mode is off by default', async () => {
  const secret = 'whsec_test';
  const body = JSON.stringify({ type: 'checkout.session.completed' });
  const t = Math.floor(Date.now() / 1000);
  const good = `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
  assert.equal(verifyStripeSignature(body, good, secret, t), true);
  assert.equal(verifyStripeSignature(body, good.replace(/.$/, (c) => (c === '0' ? '1' : '0')), secret, t), false);
  assert.equal(verifyStripeSignature(body + ' ', good, secret, t), false);
  assert.equal(verifyStripeSignature(body, good, secret, t + 3600), false, 'old signatures are refused');
  const hook = await call('POST', '/api/stripe/webhook', { raw: { body, headers: { 'stripe-signature': good } } });
  assert.equal(hook.status, 400, 'webhook ignored unless Stripe mode is on');
});

test('online settings can only be changed by a manager and are checked', async () => {
  const cookie = await staff();
  const manager = person('manager'), counter1 = person('counter1');
  assert.equal((await call('POST', '/api/online-settings', { cookie, body: { person_id: counter1.id, online: { delivery_fee_cents: 500 } } })).status, 403);
  assert.equal((await call('POST', '/api/online-settings', { cookie, body: { person_id: manager.id, online: { delivery_fee_cents: -5 } } })).status, 400);
  const ok = await call('POST', '/api/online-settings', { cookie, body: { person_id: manager.id, online: { delivery_fee_cents: 1500, blackout_dates: ['2026-12-25'] }, loyalty: { redeem_cents: 600 }, cake_deposit_percent: 40 } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.online.delivery_fee_cents, 1500);
  assert.equal(ok.json.cake_deposit_percent, 40);
  assert.equal((await call('POST', '/api/online-settings', { cookie, body: { person_id: manager.id, online: { pay_now: 'bitcoin' } } })).status, 400);
  await call('POST', '/api/online-settings', { cookie, body: { person_id: manager.id, online: { delivery_fee_cents: 1200, blackout_dates: [] }, loyalty: { redeem_cents: 500 }, cake_deposit_percent: 50 } });
});

test('the counter sees a customer\'s allergies and spendable reward as soon as the phone number is typed', async () => {
  const cookie = await staff();
  const phone = newPhone();
  const made = await call('POST', '/api/crm/customers', { cookie, body: { name: 'Counter Cora', phone, allergens: ['sesame'], notes: 'Likes the card signed' } });
  assert.equal(made.status, 201, made.text);
  const none = await call('GET', `/api/crm/by-phone?phone=${phone.replace(/\D/g, '')}`, { cookie });
  assert.equal(none.json.customer.name, 'Counter Cora');
  assert.deepEqual(none.json.customer.allergens, ['sesame']);
  assert.equal(none.json.reward.steps, 0, 'no points yet');
  await call('POST', `/api/crm/customers/${made.json.customer.id}/points`, { cookie, body: { points: 250, person_id: person('manager').id } });
  const rich = await call('GET', `/api/crm/by-phone?phone=${phone.replace(/\D/g, '')}`, { cookie });
  assert.deepEqual(rich.json.reward, { steps: 2, points: 200, cents: 1000 });
  assert.equal((await call('GET', '/api/crm/by-phone?phone=3105559999', { cookie })).json.customer, null);
});

test('a product can close its orders at a time on the last day (Friday bread by Thursday evening)', async () => {
  const me = await register();
  const milkBread = productId('Milk Bread, Regular');
  const day = addDays(localDate(localNow(tz())), 1);
  const open = !getSettings(db).closed_weekdays.includes(new Date(day + 'T12:00:00Z').getUTCDay());
  if (!open) return; // tomorrow is closed: nothing to prove today
  const place = (token) => call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: token, pickup_at: `${day}T15:00`, items: [{ product_id: milkBread, qty: 1 }] } });
  db.prepare("UPDATE products SET lead_days = 1, cutoff_time = '00:00' WHERE id = ?").run(milkBread);
  const late = await place('cut1');
  assert.equal(late.status, 400, 'after the cutoff time');
  assert.match(Object.values(late.json.fields)[0], /must be ordered by 00:00 the day before/);
  db.prepare("UPDATE products SET cutoff_time = '23:59' WHERE id = ?").run(milkBread);
  assert.equal((await place('cut2')).status, 201, 'before the cutoff time');
  const menu = await call('GET', '/api/c/menu');
  assert.equal(menu.json.products.find((p) => p.id === milkBread).cutoff_time, '23:59');
  const cookie = await staff();
  const bad = await call('PUT', `/api/admin/products/${milkBread}`, { cookie, body: { cutoff_time: '6pm' } });
  assert.equal(bad.status, 400);
  const good = await call('PUT', `/api/admin/products/${milkBread}`, { cookie, body: { cutoff_time: '18:00' } });
  assert.equal(good.status, 200, good.text);
  db.prepare("UPDATE products SET lead_days = 0, cutoff_time = '' WHERE id = ?").run(milkBread);
});

test('abuse limits: a customer cannot place endless orders in a day, and one address cannot make endless accounts', async () => {
  const me = await register();
  const day = openDay(8);
  let last;
  for (let i = 0; i < 16; i += 1) last = await call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: `abuse-${i}`, pickup_at: `${day}T10:00`, items: [{ product_id: productId('Multigrain Loaf'), qty: 1 }] } });
  assert.equal(last.status, 400, 'the 16th order in a day is refused');
  assert.match(last.json.error, /call the bakery/);
  resetSignupLimit();
  let blocked = 0;
  for (let i = 0; i < 13; i += 1) {
    const r = await call('POST', '/api/c/register', { body: { name: `Bot ${i}`, phone: newPhone(), password: 'secret12' } });
    if (r.status === 429) blocked += 1;
  }
  assert.ok(blocked >= 2, `later sign-ups from one address are refused (blocked ${blocked})`);
  resetSignupLimit();
});

test('birthday: points and a message once a year, on the day, only for confirmed accounts', async () => {
  const me = await register(newPhone(), 'Bday Bea');
  const key = localNow(tz()).slice(5, 10);
  await call('PUT', '/api/c/me', { cookie: me.cookie, body: { birthday: key } });
  assert.equal(server.extra.runBirthdays(), 1);
  assert.equal(server.extra.runBirthdays(), 0, 'not twice in a year');
  const loyalty = await call('GET', '/api/c/loyalty', { cookie: me.cookie });
  assert.equal(loyalty.json.points, 50);
  const notes = (await call('GET', '/api/c/notifications', { cookie: me.cookie })).json.notifications;
  assert.ok(notes.some((n) => n.kind === 'birthday' && /50/.test(n.body)));
  const other = await register(newPhone(), 'Not today');
  await call('PUT', '/api/c/me', { cookie: other.cookie, body: { birthday: '01-01' === key ? '02-02' : '01-01' } });
  assert.equal(server.extra.runBirthdays(), 0);
});

test('catering orders from the counter are marked catering, ask half down, and show in the sales report', async () => {
  const cookie = await staff();
  const day = openDay(9);
  const made = await call('POST', '/api/orders', { cookie, body: { client_token: `cat-${Math.random()}`, customer_name: 'Law Firm Lunch', customer_phone: newPhone(), pickup_at: `${day}T11:30`, items: [{ product_id: productId('Catering Mini Croissant'), qty: 60 }, { product_id: productId('Catering Cheese Platter'), qty: 2 }], payment_status: 'unpaid' } });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.json.order.kind, 'catering');
  assert.equal(made.json.order.deposit_cents, Math.round(made.json.order.total_cents / 2));
  assert.equal(made.json.order.deposit_due_cents, made.json.order.deposit_cents);
  const paid = await call('POST', `/api/orders/${made.json.order.id}/payments`, { cookie, body: { amount_cents: made.json.order.deposit_cents, method: 'Zelle', note: 'Deposit' } });
  assert.equal(paid.json.order.deposit_due_cents, 0);
  const r = await call('GET', `/api/reports?from=${day}&to=${day}&person_id=${person('manager').id}`, { cookie });
  assert.ok(r.json.catering_cents > 0);
  assert.ok(r.json.by_kind.some((k) => k.name === 'catering'));
  const prod = await call('GET', `/api/production?date=${day}`, { cookie });
  assert.ok(prod.json.sections.some((s) => s.lines.some((l) => l.name === 'Catering Mini Croissant' && l.qty >= 60)), 'catering shows on the section make list');
});

test('customers hear when a delivery is on its way and delivered, and are nudged about unpaid deposits and unanswered quotes', async () => {
  const me = await register(newPhone(), 'Dee Livery');
  const cookie = await staff();
  const day = openDay(5);
  const placed = await call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: 'dl1', pickup_at: `${day}T11:00`, delivery: true, delivery_address: '9 Delivery Rd', items: [{ product_id: productId('Petit Pain Cake, 8″'), qty: 2 }] } });
  assert.equal(placed.status, 201, placed.text);
  const id = placed.json.order.id;
  await call('POST', `/api/orders/${id}/delivery`, { cookie, body: { driver_id: person('counter1').id } });
  await call('POST', `/api/orders/${id}/delivery`, { cookie, body: { status: 'out' } });
  await call('POST', `/api/orders/${id}/delivery`, { cookie, body: { status: 'out' } });
  await call('POST', `/api/orders/${id}/delivery`, { cookie, body: { status: 'delivered' } });
  const kinds = (await call('GET', '/api/c/notifications', { cookie: me.cookie })).json.notifications.map((n) => n.kind);
  assert.equal(kinds.filter((k) => k === 'out').length, 1, 'one message even if pressed twice');
  assert.ok(kinds.includes('delivered'));
  // deposit nudge: an order made yesterday with a deposit still unpaid
  const order = db.prepare('SELECT id FROM orders ORDER BY id DESC LIMIT 1').get();
  db.prepare("UPDATE orders SET deposit_cents = 5000, paid_cents = 0, created_at = '2000-01-01T10:00:00' WHERE id = ?").run(order.id);
  server.extra.runReminders();
  server.extra.runReminders();
  const notes = (await call('GET', '/api/c/notifications', { cookie: me.cookie })).json.notifications;
  assert.equal(notes.filter((n) => n.kind === 'deposit').length, 1);
  assert.match(notes.find((n) => n.kind === 'deposit').body, /\$50\.00/);
  // a quote nobody answered for 4 days gets one reminder; after 14 days it expires
  const req = db.prepare("INSERT INTO cake_requests(customer_id, kind, name, phone, needed_at, status, quote_cents, created_at, updated_at) VALUES (?, 'custom', 'Dee', '3105550000', '2030-01-01T10:00', 'quoted', 10000, '2000-01-01T10:00:00', ?)").run(me.customer.id, `${addDays(localDate(localNow(tz())), -4)}T10:00:00`);
  server.extra.runReminders(); server.extra.runReminders();
  const notes2 = (await call('GET', '/api/c/notifications', { cookie: me.cookie })).json.notifications;
  assert.equal(notes2.filter((n) => n.kind === 'quote_reminder').length, 1);
  db.prepare('UPDATE cake_requests SET updated_at = ? WHERE id = ?').run(`${addDays(localDate(localNow(tz())), -15)}T10:00:00`, Number(req.lastInsertRowid));
  server.extra.runReminders();
  assert.equal(db.prepare('SELECT status FROM cake_requests WHERE id = ?').get(Number(req.lastInsertRowid)).status, 'expired');
});

test('the today summary and the customer list export', async () => {
  const cookie = await staff();
  const t = await call('GET', '/api/today', { cookie });
  assert.equal(t.status, 200);
  for (const key of ['orders', 'waiting', 'ready', 'picked_up', 'online', 'deliveries', 'owed_cents', 'cake_requests_new', 'quotes_waiting', 'low_stock', 'deposits_due']) assert.equal(typeof t.json[key], 'number', key);
  const denied = await call('GET', `/api/crm/export.csv?person_id=${person('counter1').id}`, { cookie });
  assert.equal(denied.status, 403);
  const csv = await call('GET', `/api/crm/export.csv?person_id=${person('manager').id}`, { cookie });
  assert.match(csv.headers.get('content-type'), /csv/);
  assert.match(csv.text, /^Name,Phone,Email,Orders,Spent/);
  assert.ok(csv.text.split('\n').length > 5);
  const prod = await call('GET', `/api/production?date=${t.json.date}`, { cookie });
  const line = prod.json.sections.flatMap((s) => s.lines)[0];
  if (line) assert.equal(typeof line.product_id, 'number');
});

test('a busy half hour closes to online orders but not to the counter', async () => {
  const me = await register();
  const cookie = await staff();
  const manager = person('manager');
  const day = openDay(10);
  assert.equal((await call('POST', '/api/online-settings', { cookie, body: { person_id: manager.id, online: { slot_capacity: 2 } } })).status, 200);
  const place = (token, time) => call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: token, pickup_at: `${day}T${time}`, items: [{ product_id: productId('Multigrain Loaf'), qty: 1 }] } });
  assert.equal((await place('s1', '10:00')).status, 201);
  assert.equal((await place('s2', '10:20')).status, 201, 'same half hour, still room');
  const full = await place('s3', '10:10');
  assert.equal(full.status, 400);
  assert.match(full.json.fields.pickup_at, /full/);
  assert.equal((await place('s4', '10:30')).status, 201, 'the next half hour is open');
  const slots = await call('GET', `/api/c/slots?date=${day}`);
  assert.deepEqual(slots.json.full, [600], '10:00 to 10:29 is full');
  const counter = await call('POST', '/api/orders', { cookie, body: { client_token: `slot-${Math.random()}`, customer_name: 'Walk-in', customer_phone: newPhone(), pickup_at: `${day}T10:05`, items: [{ product_id: productId('Multigrain Loaf'), qty: 1 }], payment_status: 'unpaid' } });
  assert.equal(counter.status, 201, 'the counter can always add one');
  assert.equal((await call('POST', '/api/online-settings', { cookie, body: { person_id: manager.id, online: { slot_capacity: 0 } } })).status, 200);
  assert.equal((await place('s5', '10:15')).status, 201, 'off again');
});

test('holiday items: a product has a window of dates, the customer menu hides ended ones, and orders outside it are refused', async () => {
  const me = await register();
  const cookie = await staff();
  const pie = productId('Pecan Pie, 8″');
  const from = addDays(localDate(localNow(tz())), 20), until = addDays(localDate(localNow(tz())), 30);
  const saved = await call('PUT', `/api/admin/products/${pie}`, { cookie, body: { available_from: from, available_until: until } });
  assert.equal(saved.status, 200, saved.text);
  assert.equal((await call('PUT', `/api/admin/products/${pie}`, { cookie, body: { available_from: 'soon' } })).status, 400);
  const place = (day) => call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: `w-${day}-${Math.random()}`, pickup_at: `${day}T10:00`, items: [{ product_id: pie, qty: 1 }] } });
  assert.equal((await place(openDay(5))).status, 400, 'before the window');
  let inside = from; while (getSettings(db).closed_weekdays.includes(new Date(inside + 'T12:00:00Z').getUTCDay())) inside = addDays(inside, 1);
  assert.equal((await place(inside)).status, 201, 'inside the window');
  assert.equal((await place(addDays(until, 3))).status, 400, 'after the window');
  const menu = await call('GET', '/api/c/menu');
  assert.equal(menu.json.products.find((p) => p.id === pie).available_from, from);
  await call('PUT', `/api/admin/products/${pie}`, { cookie, body: { available_from: '', available_until: addDays(localDate(localNow(tz())), -1) } });
  assert.equal((await call('GET', '/api/c/menu')).json.products.find((p) => p.id === pie), undefined, 'ended items leave the menu');
  await call('PUT', `/api/admin/products/${pie}`, { cookie, body: { available_from: '', available_until: '' } });
});

test('recipes: orders use up stock by themselves, canceling gives it back, edits adjust it, and the report knows the food cost', async () => {
  const cookie = await staff();
  const flour = (await call('POST', '/api/inventory', { cookie, body: { name: 'Flour (test)', unit: 'kg', on_hand: 100, low_at: 20, cost_cents: 150 } })).json.id;
  const butter = (await call('POST', '/api/inventory', { cookie, body: { name: 'Butter (test)', unit: 'kg', on_hand: 30, low_at: 5, cost_cents: 900 } })).json.id;
  const croissant = productId('Croissant, Regular');
  const set = await call('PUT', `/api/recipes/${croissant}`, { cookie, body: { lines: [{ item_id: flour, qty: 0.06 }, { item_id: butter, qty: 0.03 }] } });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.json.cost_cents, Math.round(0.06 * 150 + 0.03 * 900));
  assert.equal((await call('PUT', `/api/recipes/${croissant}`, { cookie, body: { lines: [{ item_id: 99999, qty: 1 }] } })).status, 400);
  const level = async (id) => (await call('GET', '/api/inventory', { cookie })).json.items.find((i) => i.id === id).on_hand;
  const day = openDay(11);
  const order = await call('POST', '/api/orders', { cookie, body: { client_token: `rc-${Math.random()}`, customer_name: 'Recipe Rae', customer_phone: newPhone(), pickup_at: `${day}T08:00`, items: [{ product_id: croissant, qty: 100 }], payment_status: 'unpaid' } });
  assert.equal(order.status, 201, order.text);
  assert.ok(Math.abs((await level(flour)) - 94) < 1e-6, '100 croissants use 6 kg of flour');
  assert.ok(Math.abs((await level(butter)) - 27) < 1e-6);
  const edited = await call('PUT', `/api/orders/${order.json.order.id}`, { cookie, body: { revision: order.json.order.revision, customer_name: 'Recipe Rae', customer_phone: order.json.order.customer_phone, pickup_at: `${day}T08:00`, items: [{ product_id: croissant, qty: 50 }] } });
  assert.equal(edited.status, 200, edited.text);
  assert.ok(Math.abs((await level(flour)) - 97) < 1e-6, 'changing 100 to 50 gives 3 kg back');
  await call('POST', `/api/orders/${order.json.order.id}/cancel`, { cookie, body: {} });
  assert.ok(Math.abs((await level(flour)) - 100) < 1e-6, 'canceled: everything comes back');
  await call('POST', `/api/orders/${order.json.order.id}/reopen`, { cookie });
  assert.ok(Math.abs((await level(flour)) - 97) < 1e-6, 'restored: used again');
  assert.ok((await call('GET', '/api/inventory', { cookie })).json.items.find((i) => i.id === butter).low === false);
  const r = await call('GET', `/api/reports?from=${day}&to=${day}&person_id=${person('manager').id}`, { cookie });
  assert.equal(r.json.food_cost_cents, Math.round(50 * (0.06 * 150 + 0.03 * 900)));
  const log = await call('GET', `/api/inventory/${flour}/log`, { cookie });
  assert.ok(log.json.log.some((l) => /Used for order/.test(l.reason)));
});

test('feedback: only after pick up, only once, only the customer\'s own order, and staff see it', async () => {
  const me = await register();
  const other = await register();
  const cookie = await staff();
  const day = openDay(12);
  const order = await call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: 'fb1', pickup_at: `${day}T10:00`, items: [{ product_id: productId('Multigrain Loaf'), qty: 1 }] } });
  const id = order.json.order.id;
  assert.equal((await call('POST', `/api/c/orders/${id}/feedback`, { cookie: me.cookie, body: { rating: 5 } })).status, 400, 'not picked up yet');
  await call('POST', `/api/orders/${id}/payments`, { cookie, body: { amount_cents: order.json.order.total_cents, method: 'Cash' } });
  await call('POST', `/api/orders/${id}/collect`, { cookie, body: {} });
  assert.equal((await call('POST', `/api/c/orders/${id}/feedback`, { cookie: other.cookie, body: { rating: 5 } })).status, 404);
  assert.equal((await call('POST', `/api/c/orders/${id}/feedback`, { cookie: me.cookie, body: { rating: 9 } })).status, 400);
  assert.equal((await call('POST', `/api/c/orders/${id}/feedback`, { cookie: me.cookie, body: { rating: 2, comment: 'Crust was soft' } })).status, 201);
  assert.equal((await call('POST', `/api/c/orders/${id}/feedback`, { cookie: me.cookie, body: { rating: 5 } })).status, 409);
  const list = await call('GET', '/api/feedback', { cookie });
  assert.equal(list.json.feedback[0].comment, 'Crust was soft');
  assert.ok(list.json.average > 0 && list.json.count >= 1);
  assert.ok((await call('GET', '/api/today', { cookie })).json.low_ratings >= 1);
  const r = await call('GET', `/api/reports?from=${day}&to=${day}&person_id=${person('manager').id}`, { cookie });
  assert.equal(r.json.rating.count, 1);
});

test('online catering has its own minimum and notice; the counter is not held to them', async () => {
  const me = await register();
  const cookie = await staff();
  const small = [{ product_id: productId('Catering Mini Croissant'), qty: 5 }];
  const place = (items, day, token) => call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: token, pickup_at: `${day}T11:00`, items } });
  const tooSoon = await place(small, addDays(localDate(localNow(tz())), 0), 'ca0');
  assert.equal(tooSoon.status, 400);
  const day = openDay(6);
  const tooSmall = await place(small, day, 'ca1');
  assert.equal(tooSmall.status, 400);
  assert.match(Object.values(tooSmall.json.fields)[0], /start at \$150\.00/);
  const big = await place([{ product_id: productId('Catering Mini Croissant'), qty: 80 }], day, 'ca2');
  assert.equal(big.status, 201, big.text);
  assert.equal(big.json.order.kind, 'catering');
  const counter = await call('POST', '/api/orders', { cookie, body: { client_token: `ca-${Math.random()}`, customer_name: 'Small Cater', customer_phone: newPhone(), pickup_at: `${day}T11:00`, items: small, payment_status: 'unpaid' } });
  assert.equal(counter.status, 201, 'the counter can take a small catering order');
});

test('permissions: only the owner can grant, a granted person can do just that, and taking it away works', async () => {
  const cookie = await staff();
  const counter1 = person('counter1'), manager = person('manager'), owner = person('owner');
  const c = await call('POST', '/api/crm/customers', { cookie, body: { name: 'Perm Pat', phone: newPhone() } });
  const adjust = (who) => call('POST', `/api/crm/customers/${c.json.customer.id}/points`, { cookie, body: { points: 10, person_id: who } });
  assert.equal((await adjust(counter1.id)).status, 403, 'Counter 1 cannot yet');
  assert.equal((await call('PUT', `/api/admin/employees/${counter1.id}/permissions`, { cookie, body: { person_id: manager.id, permissions: ['points'] } })).status, 403, 'a manager cannot grant');
  const granted = await call('PUT', `/api/admin/employees/${counter1.id}/permissions`, { cookie, body: { person_id: owner.id, permissions: ['points', 'bogus'] } });
  assert.equal(granted.status, 200, granted.text);
  assert.deepEqual(granted.json.employee.permissions, ['points']);
  assert.equal((await adjust(counter1.id)).status, 200, 'now he can');
  const sales = await call('GET', `/api/reports?from=2026-01-01&to=2026-01-02&person_id=${counter1.id}`, { cookie });
  assert.equal(sales.status, 403, 'but not sales');
  const boot = await call('GET', '/api/bootstrap', { cookie });
  assert.deepEqual(boot.json.people.find((p) => p.id === counter1.id).permissions, ['points']);
  await call('PUT', `/api/admin/employees/${counter1.id}/permissions`, { cookie, body: { person_id: owner.id, permissions: [] } });
  assert.equal((await adjust(counter1.id)).status, 403, 'taken away');
  assert.equal((await adjust(manager.id)).status, 200, 'managers always can');
});

test('"tell me when it is back": one message when the item is available again; and "I am here" reaches the counter', async () => {
  const me = await register(newPhone(), 'Bea Back');
  const cookie = await staff();
  const loaf = productId('Country Sourdough Loaf');
  await call('POST', '/api/products/sold-out', { cookie, body: { ids: [loaf], sold_out: true } });
  assert.equal((await call('POST', '/api/c/notify-me', { cookie: me.cookie, body: { product_id: loaf } })).status, 200);
  assert.equal((await call('POST', '/api/c/notify-me', { cookie: me.cookie, body: { product_id: loaf } })).status, 200, 'asking twice is fine');
  assert.equal(server.extra.runRestock(), 0, 'still sold out');
  await call('POST', '/api/products/sold-out', { cookie, body: { ids: [loaf], sold_out: false } });
  assert.equal(server.extra.runRestock(), 1);
  assert.equal(server.extra.runRestock(), 0, 'only once');
  const notes = (await call('GET', '/api/c/notifications', { cookie: me.cookie })).json.notifications;
  assert.ok(notes.some((n) => n.kind === 'restock' && /Country Sourdough Loaf/.test(n.body)));
  assert.equal((await call('POST', '/api/c/notify-me', { cookie: me.cookie, body: { product_id: 999999 } })).status, 404);
  // arrived
  const order = await call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: 'arr', pickup_at: `${openDay(3)}T10:00`, items: [{ product_id: productId('Multigrain Loaf'), qty: 1 }] } });
  const id = order.json.order.id;
  assert.equal((await call('POST', `/api/c/orders/${id}/arrived`, { cookie: me.cookie })).status, 200);
  const other = await register();
  assert.equal((await call('POST', `/api/c/orders/${id}/arrived`, { cookie: other.cookie })).status, 404);
  const audit = db.prepare("SELECT detail FROM audit WHERE order_id = ? AND action = 'order.arrived'").get(id);
  assert.match(audit.detail, /here/);
  const menu = await call('GET', '/api/c/menu');
  assert.match(menu.json.settings.pickup_note, /front counter/);
  const manager = person('manager');
  assert.equal((await call('POST', '/api/online-settings', { cookie, body: { person_id: manager.id, online: { pickup_note: 'Curbside: call us when you arrive' } } })).status, 200);
  assert.match((await call('GET', '/api/c/menu')).json.settings.pickup_note, /Curbside/);
});

test('refunds need a reason, a permitted person and a real amount, and show in the history and the sales report', async () => {
  const cookie = await staff();
  const counter1 = person('counter1'), manager = person('manager');
  const day = openDay(13);
  const o = await call('POST', '/api/orders', { cookie, body: { client_token: `rf-${Math.random()}`, customer_name: 'Refund Rita', customer_phone: newPhone(), pickup_at: `${day}T10:00`, items: [{ product_id: productId('Petit Pain Cake, 8″'), qty: 1 }], payment_status: 'paid', payment_method: 'Card' } });
  const id = o.json.order.id;
  const refund = (body) => call('POST', `/api/orders/${id}/refund`, { cookie, body });
  assert.equal((await refund({ amount_cents: 1000, reason: 'Wrong cake', person_id: counter1.id })).status, 403, 'Counter 1 may not');
  assert.equal((await refund({ amount_cents: 1000, person_id: manager.id })).status, 400, 'needs a reason');
  assert.equal((await refund({ amount_cents: 999999, reason: 'Too much', person_id: manager.id })).status, 400);
  const ok = await refund({ amount_cents: 1500, method: 'Card', reason: 'Cake was damaged', person_id: manager.id });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.order.paid_cents, 6000 - 1500);
  assert.equal(ok.json.order.balance_cents, 1500);
  assert.ok(db.prepare("SELECT 1 FROM audit WHERE order_id = ? AND action = 'payment.refunded' AND detail LIKE '%Manager%'").get(id));
  const r = await call('GET', `/api/reports?from=${day}&to=${day}&person_id=${manager.id}`, { cookie });
  assert.equal(r.json.refunds_cents, 1500);
  await call('POST', '/api/online-settings', { cookie, body: { person_id: manager.id } });
  await call('PUT', `/api/admin/employees/${counter1.id}/permissions`, { cookie, body: { person_id: person('owner').id, permissions: ['refunds'] } });
  assert.equal((await refund({ amount_cents: 500, reason: 'Small thing', person_id: counter1.id })).status, 200, 'granted');
  await call('PUT', `/api/admin/employees/${counter1.id}/permissions`, { cookie, body: { person_id: person('owner').id, permissions: [] } });
});

test('reorder list groups what is low by supplier with an estimate', async () => {
  const cookie = await staff();
  await call('POST', '/api/inventory', { cookie, body: { name: 'Reorder Sugar', unit: 'kg', on_hand: 2, low_at: 10, supplier: 'Costco', cost_cents: 200 } });
  await call('POST', '/api/inventory', { cookie, body: { name: 'Reorder Yeast', unit: 'box', on_hand: 1, low_at: 3, supplier: 'Costco', cost_cents: 1000 } });
  await call('POST', '/api/inventory', { cookie, body: { name: 'Reorder Fine', unit: 'kg', on_hand: 50, low_at: 5, supplier: 'Costco' } });
  const r = await call('GET', '/api/reorder', { cookie });
  const costco = r.json.suppliers.find((s) => s.supplier === 'Costco');
  const names = costco.items.map((i) => i.name);
  assert.ok(names.includes('Reorder Sugar') && names.includes('Reorder Yeast') && !names.includes('Reorder Fine'));
  const sugar = costco.items.find((i) => i.name === 'Reorder Sugar');
  assert.equal(sugar.suggest, 18);
  assert.equal(sugar.estimate_cents, 3600);
});

test('checklists and shifts: tasks tick off per day, shifts cannot overlap, and only permitted people schedule', async () => {
  const cookie = await staff();
  const counter1 = person('counter1'), manager = person('manager'), cakesBaker = person('cakes');
  const made = await call('POST', '/api/checklist-items', { cookie, body: { title: 'Turn on the ovens', list: 'Opening' } });
  assert.equal(made.status, 201, made.text);
  await call('POST', '/api/checklist-items', { cookie, body: { title: 'Wipe the counters', list: 'Closing', weekdays: [0, 1, 2, 3, 4, 5] } });
  assert.equal((await call('POST', '/api/checklist-items', { cookie, body: { title: '' } })).status, 400);
  const today = localDate(localNow(tz()));
  const before = (await call('GET', `/api/checklist?date=${today}`, { cookie })).json;
  const item = before.lists.find((l) => l.name === 'Opening').items.find((i) => i.title === 'Turn on the ovens');
  assert.equal(item.done, false);
  const done = await call('POST', `/api/checklist-items/${item.id}/done`, { cookie, body: { date: today, person_id: counter1.id } });
  assert.equal(done.json.lists.find((l) => l.name === 'Opening').items.find((i) => i.id === item.id).by, 'Counter 1');
  assert.equal(done.json.left, before.left - 1);
  const undone = await call('POST', `/api/checklist-items/${item.id}/done`, { cookie, body: { date: today, done: false } });
  assert.equal(undone.json.left, before.left);
  const saturday = (() => { let d = today; while (new Date(d + 'T12:00:00Z').getUTCDay() !== 6) d = addDays(d, 1); return d; })();
  const sat = (await call('GET', `/api/checklist?date=${saturday}`, { cookie })).json;
  assert.ok(!sat.lists.some((l) => l.items.some((i) => i.title === 'Wipe the counters')), 'a weekday task does not show on Saturday');
  // shifts
  const day = openDay(4);
  assert.equal((await call('POST', '/api/shifts', { cookie, body: { employee_id: cakesBaker.id, day, start_time: '05:00', end_time: '13:00', person_id: counter1.id } })).status, 403);
  const s1 = await call('POST', '/api/shifts', { cookie, body: { employee_id: cakesBaker.id, day, start_time: '05:00', end_time: '13:00', note: 'Cakes', person_id: manager.id } });
  assert.equal(s1.status, 201, s1.text);
  assert.equal((await call('POST', '/api/shifts', { cookie, body: { employee_id: cakesBaker.id, day, start_time: '12:00', end_time: '15:00', person_id: manager.id } })).status, 400, 'overlap');
  assert.equal((await call('POST', '/api/shifts', { cookie, body: { employee_id: cakesBaker.id, day, start_time: '15:00', end_time: '14:00', person_id: manager.id } })).status, 400, 'end before start');
  const list = await call('GET', `/api/shifts?from=${day}&days=7`, { cookie });
  assert.equal(list.json.shifts.length, 1);
  assert.equal(list.json.shifts[0].employee, 'Cakes Baker');
  assert.equal((await call('DELETE', `/api/shifts/${list.json.shifts[0].id}?person_id=${manager.id}`, { cookie })).status, 200);
  assert.equal((await call('GET', `/api/shifts?from=${day}&days=7`, { cookie })).json.shifts.length, 0);
  assert.equal(typeof (await call('GET', '/api/today', { cookie })).json.tasks_left, 'number');
});

test('time clock: clock in and out once at a time, hours add up for a manager, and a forgotten clock-out can be fixed', async () => {
  const cookie = await staff();
  const counter1 = person('counter1'), manager = person('manager'), cakesBaker = person('cakes');
  assert.equal((await call('POST', '/api/timeclock/in', { cookie, body: {} })).status, 400, 'needs a person');
  const a = await call('POST', '/api/timeclock/in', { cookie, body: { person_id: cakesBaker.id } });
  assert.equal(a.status, 200, a.text);
  assert.ok(a.json.open);
  assert.equal((await call('POST', '/api/timeclock/in', { cookie, body: { person_id: cakesBaker.id } })).status, 409, 'already in');
  assert.equal((await call('GET', `/api/timeclock?person_id=${cakesBaker.id}`, { cookie })).json.open.id, a.json.open.id);
  const out = await call('POST', '/api/timeclock/out', { cookie, body: { person_id: cakesBaker.id } });
  assert.equal(out.status, 200);
  assert.equal(out.json.open, null);
  assert.equal((await call('POST', '/api/timeclock/out', { cookie, body: { person_id: cakesBaker.id } })).status, 409, 'not in');
  // Counter 1 cannot see everyone's hours; Manager can.
  assert.equal((await call('GET', `/api/timeclock/hours?person_id=${counter1.id}`, { cookie })).status, 403);
  // A forgotten clock-out: put an old open entry in, then fix it.
  const day = addDays(localDate(localNow(tz())), -1);
  const id = Number(db.prepare('INSERT INTO time_entries(employee_id, clock_in) VALUES (?, ?)').run(counter1.id, `${day}T05:00:00`).lastInsertRowid);
  const live = await call('GET', `/api/timeclock/hours?person_id=${manager.id}`, { cookie });
  assert.equal(live.status, 200, live.text);
  assert.ok(live.json.people.find((p) => p.name === person('counter1').name).still_in);
  assert.equal((await call('PUT', `/api/timeclock/entries/${id}`, { cookie, body: { clock_out: `${day}T04:00`, person_id: manager.id } })).status, 400, 'before arriving');
  assert.equal((await call('PUT', `/api/timeclock/entries/${id}`, { cookie, body: { clock_out: `${day}T13:30`, person_id: counter1.id } })).status, 403);
  assert.equal((await call('PUT', `/api/timeclock/entries/${id}`, { cookie, body: { clock_out: `${day}T13:30`, person_id: manager.id } })).status, 200);
  const after = await call('GET', `/api/timeclock/hours?person_id=${manager.id}`, { cookie });
  const row = after.json.people.find((p) => p.employee_id === counter1.id);
  assert.equal(row.minutes, 510);
  assert.equal(row.still_in, false);
});

// ---- security pass ----
const OPEN_ROUTES = new Set(['GET /api/demo', 'POST /api/login', 'POST /api/logout', 'GET /api/me', 'POST /api/demo', 'POST /api/stripe/webhook']);
const CUSTOMER_OPEN = new Set(['GET /api/c/menu', 'POST /api/c/register', 'POST /api/c/login', 'POST /api/c/logout', 'GET /api/c/me', 'GET /api/c/slots', 'POST /api/c/notify-me']);

test('security: every staff route refuses a request with no sign-in, and never fails with a server error', async () => {
  const routes = server.routeList;
  assert.ok(routes.length > 80, 'route list is exposed');
  const demo = await call('GET', '/api/demo');
  assert.deepEqual(demo.json, { demo: false }, 'outside demo mode the open demo route gives away nothing');
  const failures = [];
  for (const r of routes) {
    const key = `${r.method} ${r.pattern}`;
    if (OPEN_ROUTES.has(key) || r.pattern.startsWith('/api/c/') || !r.pattern.startsWith('/api/')) continue;
    const path = r.pattern.replace(/:\w+/g, '1');
    const res = await call(r.method, path, { body: r.method === 'GET' ? undefined : {} });
    if (res.status !== 401) failures.push(`${key} -> ${res.status}`);
  }
  assert.deepEqual(failures, []);
});

test('security: customer routes need a customer sign-in, and a customer can never reach a staff route', async () => {
  const failures = [];
  for (const r of server.routeList.filter((x) => x.pattern.startsWith('/api/c/'))) {
    const key = `${r.method} ${r.pattern}`;
    if (CUSTOMER_OPEN.has(key) || r.pattern === '/api/c/logout') continue;
    const res = await call(r.method, r.pattern.replace(/:\w+/g, '1'), { body: r.method === 'GET' ? undefined : {} });
    if (![401, 404].includes(res.status)) failures.push(`${key} -> ${res.status}`);
  }
  assert.deepEqual(failures, []);
  const me = await register();
  for (const path of ['/api/orders', '/api/customers', '/api/reports?from=2026-01-01&to=2026-01-02', '/api/inventory', '/api/shifts', '/api/timeclock?person_id=1', '/api/admin/employees']) {
    assert.equal((await call('GET', path, { cookie: me.cookie })).status, 401, path);
  }
});

test('security: changes need the request header, bad input is a clean 400, oversized bodies are refused, and cookies are locked down', async () => {
  const cookie = await staff();
  const noHeader = await fetch(base + '/api/orders', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(noHeader.status, 403);
  const broken = await fetch(base + '/api/orders', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-bakery': '1' }, body: '{not json' });
  assert.equal(broken.status, 400);
  const huge = await fetch(base + '/api/orders', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-bakery': '1' }, body: JSON.stringify({ notes: 'x'.repeat(300_000) }) });
  assert.ok([400, 413].includes(huge.status), `oversized body gave ${huge.status}`);
  for (const [path, body] of [['/api/orders', { items: 'nope' }], ['/api/orders', { items: [{ product_id: 'x', qty: -5 }] }], ['/api/shifts', { employee_id: '1; DROP TABLE orders', day: 'x' }], ['/api/standing', { weekdays: 'all' }]]) {
    const res = await call('POST', path, { cookie, body });
    assert.ok(res.status >= 400 && res.status < 500, `${path} gave ${res.status}`);
  }
  assert.ok(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n > 0, 'tables are intact');
  const login = await call('POST', '/api/login', { body: { username: 'counter1', password: 'demo1234' } });
  const flags = login.headers.get('set-cookie');
  assert.match(flags, /HttpOnly/i);
  assert.match(flags, /SameSite=(Strict|Lax)/i);
  const page = await fetch(base + '/');
  assert.match(page.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
});

test('security: wrong passwords lock sign-in for a while, for staff and for customers, and the lockout does not reveal which half was wrong', async () => {
  resetFailures();
  let last;
  for (let n = 0; n < 12; n++) last = await call('POST', '/api/login', { body: { username: 'counter1', password: 'wrong' + n } });
  assert.equal(last.status, 429);
  const goodWhileLocked = await call('POST', '/api/login', { body: { username: 'counter1', password: 'demo1234' } });
  assert.equal(goodWhileLocked.status, 429, 'a right password does not skip the wait');
  resetFailures();
  const unknown = await call('POST', '/api/login', { body: { username: 'nobody', password: 'x' } });
  const wrong = await call('POST', '/api/login', { body: { username: 'counter1', password: 'x' } });
  assert.equal(unknown.status, wrong.status);
  assert.equal(unknown.json.error, wrong.json.error);
  resetFailures();
  const c = await register();
  resetCustomerFailures();
  let lastC;
  for (let n = 0; n < 12; n++) lastC = await call('POST', '/api/c/login', { body: { phone: c.phone, password: 'wrong' + n } });
  assert.equal(lastC.status, 429);
  resetCustomerFailures();
});

test('security: permissions per role, a counter person cannot do a manager job', async () => {
  const cookie = await staff();
  const counter1 = person('counter1'), manager = person('manager');
  const day = openDay(), from = day, to = day;
  const asks = [
    ['GET', `/api/reports?from=${from}&to=${to}&person_id=${counter1.id}`], ['GET', `/api/timeclock/hours?person_id=${counter1.id}`],
    ['POST', '/api/shifts', { employee_id: manager.id, day, start_time: '05:00', end_time: '09:00', person_id: counter1.id }],
  ];
  for (const [m, p, b] of asks) assert.equal((await call(m, p, { cookie, body: b })).status, 403, `${m} ${p}`);
  assert.equal((await call('GET', `/api/reports?from=${from}&to=${to}&person_id=${manager.id}`, { cookie })).status, 200);
});

test('change log: an edit or cancel is recorded under the person picked at the top, not the shared sign-in, and cannot borrow their permissions', async () => {
  const cookie = await staff('counter1');
  const day = openDay(5);
  const make = await call('POST', '/api/orders', { cookie, body: { client_token: `log-${Math.random()}`, customer_name: 'Log Test', customer_phone: newPhone(), pickup_at: `${day}T10:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 2 }], payment_status: 'unpaid' } });
  assert.equal(make.status, 201, make.text);
  const id = make.json.order.id;
  const edit = await fetch(`${base}/api/orders/${id}`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json', 'x-bakery': '1', 'x-bakery-person': String(person('manager').id) }, body: JSON.stringify({ ...make.json.order, customer_name: 'Log Test', customer_phone: make.json.order.customer_phone, pickup_at: `${day}T10:30`, notes: '', delivery_address: '', discount_percent: 0, items: [{ product_id: productId('Baguette (Regular)'), qty: 3 }], payment_status: 'unpaid' }) });
  const editBody = await edit.json();
  assert.equal(edit.status, 200, JSON.stringify(editBody));
  const row = db.prepare("SELECT actor_name, detail FROM audit WHERE order_id = ? AND action = 'order.modified' ORDER BY id DESC").get(id);
  assert.equal(row.actor_name, person('manager').name, 'the history names who');
  assert.match(row.detail, /2 → 3|10:30/);
  // naming a person does not give their permissions: Counter 1 named as Manager still cannot see sales
  const sales = await fetch(`${base}/api/reports?from=${day}&to=${day}&person_id=${person('counter1').id}`, { headers: { cookie, 'x-bakery-person': String(person('manager').id) } });
  assert.equal(sales.status, 403);
  // an unknown or customer-side name is ignored
  const ghost = await fetch(`${base}/api/orders/${id}`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json', 'x-bakery': '1', 'x-bakery-person': '99999' }, body: JSON.stringify({ customer_name: 'Log Test', customer_phone: make.json.order.customer_phone, pickup_at: `${day}T10:30`, notes: 'x', delivery_address: '', discount_percent: 0, items: [{ product_id: productId('Baguette (Regular)'), qty: 3 }], payment_status: 'unpaid', revision: editBody.order.revision }) });
  assert.equal(ghost.status, 200, await ghost.clone().text());
  const stale = await call('PUT', `/api/orders/${id}`, { cookie, body: { customer_name: 'Log Test', customer_phone: make.json.order.customer_phone, pickup_at: `${day}T11:00`, notes: '', delivery_address: '', discount_percent: 0, items: [{ product_id: productId('Baguette (Regular)'), qty: 9 }], payment_status: 'unpaid', revision: 0 } });
  assert.equal(stale.status, 409, 'an edit made on an old copy is refused, not silently merged');
  assert.equal(db.prepare('SELECT qty FROM order_items WHERE order_id = ?').get(id).qty, 3, 'and nothing was overwritten');
  const last = db.prepare("SELECT actor_name FROM audit WHERE order_id = ? ORDER BY id DESC").get(id);
  assert.equal(last.actor_name, person('counter1').name);
});

test('offline and sync: a replayed or double-sent order makes one order, a repeated cancel is harmless, and a late edit after a cancel is refused', async () => {
  const me = await register();
  const day = openDay(6);
  const body = { client_token: `sync-${Math.random()}`, pickup_at: `${day}T09:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 2 }] };
  // the phone was offline, sent it, lost the answer, and sent it again; two at the very same moment as well
  const [a, b, c] = await Promise.all([1, 2, 3].map(() => call('POST', '/api/c/orders', { cookie: me.cookie, body })));
  assert.equal([a, b, c].filter((r) => r.status === 201).length, 1, 'exactly one request created it');
  assert.ok([a, b, c].every((r) => r.status === 201 || r.json.duplicate === true || r.status === 200), 'the others were recognised as repeats');
  const ids = new Set([a, b, c].map((r) => r.json.order.id));
  assert.equal(ids.size, 1, 'one order, not three');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders WHERE customer_id = ?').get(me.customer.id).n, 1);
  const id = [...ids][0];
  const first = await call('POST', `/api/c/orders/${id}/cancel`, { cookie: me.cookie, body: {} });
  assert.equal(first.status, 200, first.text);
  const again = await call('POST', `/api/c/orders/${id}/cancel`, { cookie: me.cookie, body: {} });
  assert.ok(again.status < 500, `a repeated cancel gave ${again.status}`);
  assert.equal(db.prepare('SELECT status FROM orders WHERE id = ?').get(id).status, 'canceled');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit WHERE order_id = ? AND action = 'order.canceled'").get(id).n, 1, 'cancelled once in the history');
  const cookie = await staff();
  const late = await call('PUT', `/api/orders/${id}`, { cookie, body: { customer_name: me.customer.name, customer_phone: me.phone, pickup_at: `${day}T09:30`, notes: '', delivery_address: '', discount_percent: 0, items: [{ product_id: productId('Baguette (Regular)'), qty: 5 }], payment_status: 'unpaid', revision: 0 } });
  assert.ok(late.status >= 400 && late.status < 500, `an edit to a cancelled order gave ${late.status}`);
  assert.equal(db.prepare('SELECT status FROM orders WHERE id = ?').get(id).status, 'canceled');
});

test('another bakery: name and contact details come from a setting and reach receipts, messages, the CSV and the customer menu', async () => {
  const cookie = await staff();
  const counter1 = person('counter1'), manager = person('manager');
  const before = await call('GET', '/api/business', { cookie });
  assert.equal(before.json.business.name, 'Petit Pain Bakery', 'Petit Pain stays the default');
  assert.equal((await call('PUT', '/api/business', { cookie, body: { name: 'Sunrise Bakes', person_id: counter1.id } })).status, 403, 'a counter person cannot rename the bakery');
  assert.equal((await call('PUT', '/api/business', { cookie, body: { name: '', person_id: manager.id } })).status, 400);
  assert.equal((await call('PUT', '/api/business', { cookie, body: { email: 'nope', person_id: manager.id } })).status, 400);
  assert.equal((await call('PUT', '/api/business', { cookie, body: { website: 'javascript:alert(1)', person_id: manager.id } })).status, 400);
  // a receipt for a real order, before the change
  const me = await register();
  const day = openDay(4);
  const placed = await call('POST', '/api/c/orders', { cookie: me.cookie, body: { client_token: `rc-${Math.random()}`, pickup_at: `${day}T10:00`, items: [{ product_id: productId('Baguette (Regular)'), qty: 2 }] } });
  assert.equal(placed.status, 201, placed.text);
  const id = placed.json.order.id;
  const first = await call('GET', `/api/orders/${id}/receipt`, { cookie });
  assert.equal(first.status, 200);
  assert.match(first.headers.get('content-type'), /text\/plain/);
  assert.match(first.headers.get('content-disposition'), /attachment; filename="receipt-\d+\.txt"/);
  assert.match(first.text, /Petit Pain Bakery/);
  assert.match(first.text, /2 x Baguette \(Regular\)/);
  assert.match(first.text, /TOTAL/);
  // rename
  const saved = await call('PUT', '/api/business', { cookie, body: { name: 'Sunrise Bakes', phone: '(555) 010-2000', address: '1 Main St, Springfield', email: 'hello@sunrise.test', website: 'https://sunrise.test', dietary: '', person_id: manager.id } });
  assert.equal(saved.status, 200, saved.text);
  const after = await call('GET', `/api/orders/${id}/receipt`, { cookie });
  assert.match(after.text, /^Sunrise Bakes\n1 Main St, Springfield\n\(555\) 010-2000/);
  assert.doesNotMatch(after.text, /Petit Pain|Example Street|010-0100/);
  // the customer can get their own receipt, and not someone else's
  const mine = await call('GET', `/api/c/orders/${id}/receipt`, { cookie: me.cookie });
  assert.equal(mine.status, 200);
  const other = await register();
  const theirs = await call('GET', `/api/c/orders/${id}/receipt`, { cookie: other.cookie });
  assert.ok([403, 404].includes(theirs.status), `someone else's receipt gave ${theirs.status}`);
  assert.equal((await call('GET', `/api/c/orders/${id}/receipt`)).status, 401);
  // the customer menu, messages and CSV use the new details
  assert.equal((await call('GET', '/api/c/menu')).json.bakery.name, 'Sunrise Bakes');
  await call('POST', `/api/orders/${id}/cancel`, { cookie, body: { person_id: manager.id } });
  const note = db.prepare("SELECT body FROM notifications WHERE order_id = ? AND kind = 'canceled'").get(id);
  assert.ok(note, 'customer was told');
  assert.match(note.body, /\(555\) 010-2000/);
  assert.doesNotMatch(note.body, /010-0100/);
  const csv = await call('GET', `/api/reports?from=${day}&to=${day}&person_id=${manager.id}&format=csv`, { cookie });
  assert.match(csv.text, /^Sunrise Bakes sales/);
  // put Petit Pain back so the rest of the tests see the default
  await call('PUT', '/api/business', { cookie, body: { name: 'Petit Pain Bakery', phone: '(555) 010-0100', address: '100 Example Street, Springfield', email: 'hello@example.com', website: 'https://www.example.com', person_id: manager.id } });
});

test('gift cards: sold with a code, used on orders until the balance runs out, never overspent, and every use is logged', async () => {
  const cookie = await staff();
  const counter1 = person('counter1'), manager = person('manager');
  assert.equal((await call('POST', '/api/gift-cards', { cookie, body: { amount_cents: 100 } })).status, 400, 'too small');
  assert.equal((await call('POST', '/api/gift-cards', { cookie, body: { amount_cents: 99999999 } })).status, 400, 'too large');
  assert.equal((await call('POST', '/api/gift-cards', { body: { amount_cents: 5000 } })).status, 401);
  const made = await call('POST', '/api/gift-cards', { cookie, body: { amount_cents: 5000, buyer_name: 'Aunt Rivka', note: 'Birthday' } });
  assert.equal(made.status, 201, made.text);
  const code = made.json.card.code;
  assert.match(code, /^GC-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.doesNotMatch(code, /[01OI]/);
  assert.equal(made.json.card.balance_cents, 5000);
  // a code can be typed loosely
  const loose = code.toLowerCase().replace(/-/g, ' ');
  assert.equal((await call('GET', `/api/gift-cards/lookup?code=${encodeURIComponent(loose)}`, { cookie })).json.card.balance_cents, 5000);
  assert.equal((await call('GET', '/api/gift-cards/lookup?code=GC-AAAA-BBBB', { cookie })).status, 404);
  const order = async (qty) => (await call('POST', '/api/orders', { cookie, body: { client_token: `gc-${Math.random()}`, customer_name: 'Gift Test', customer_phone: newPhone(), pickup_at: `${openDay(5)}T10:00`, payment_status: 'unpaid', items: [{ product_id: productId('Baguette (Regular)'), qty }] } })).json.order;
  const small = await order(5);           // under $50
  const big = await order(40);            // over the remaining balance
  const half = await call('POST', '/api/gift-cards/redeem', { cookie, body: { code, order_id: small.id } });
  assert.equal(half.status, 200, half.text);
  assert.equal(half.json.order.balance_cents, 0, 'the whole small order was covered');
  assert.equal(half.json.order.payments.at(-1).method, 'Gift card');
  assert.equal(half.json.card.balance_cents, 5000 - small.total_cents);
  assert.equal((await call('POST', '/api/gift-cards/redeem', { cookie, body: { code, order_id: small.id } })).status, 409, 'already paid');
  const left = half.json.card.balance_cents;
  assert.equal((await call('POST', '/api/gift-cards/redeem', { cookie, body: { code, order_id: big.id, amount_cents: left + 1 } })).status, 400, 'more than the card has');
  assert.equal((await call('POST', '/api/gift-cards/redeem', { cookie, body: { code, order_id: big.id, amount_cents: -5 } })).status, 400);
  const rest = await call('POST', '/api/gift-cards/redeem', { cookie, body: { code, order_id: big.id } });
  assert.equal(rest.status, 200, rest.text);
  assert.equal(rest.json.card.balance_cents, 0, 'used up exactly');
  assert.equal(rest.json.order.balance_cents, big.total_cents - left, 'the rest of the big order is still to pay');
  assert.equal((await call('POST', '/api/gift-cards/redeem', { cookie, body: { code, order_id: big.id } })).status, 409, 'no balance left');
  const log = (await call('GET', `/api/gift-cards/lookup?code=${code}`, { cookie })).json.card.log;
  assert.deepEqual(log.map((l) => l.delta_cents).reverse(), [5000, -small.total_cents, -left]);
  // a card cannot be used on a canceled order, or while switched off
  const second = (await call('POST', '/api/gift-cards', { cookie, body: { amount_cents: 2000 } })).json.card;
  const doomed = await order(2);
  await call('POST', `/api/orders/${doomed.id}/cancel`, { cookie, body: { person_id: manager.id } });
  assert.equal((await call('POST', '/api/gift-cards/redeem', { cookie, body: { code: second.code, order_id: doomed.id } })).status, 409);
  assert.equal((await call('POST', '/api/gift-cards/switch', { cookie, body: { code: second.code, active: false, person_id: counter1.id } })).status, 403, 'a counter person cannot switch a card off');
  assert.equal((await call('POST', '/api/gift-cards/switch', { cookie, body: { code: second.code, active: false, person_id: manager.id } })).status, 200);
  const fresh = await order(1);
  assert.equal((await call('POST', '/api/gift-cards/redeem', { cookie, body: { code: second.code, order_id: fresh.id } })).status, 409, 'switched off');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit WHERE action = 'giftcard.issued'").get().n >= 2, true);
  // the report cannot be confused: payments by method now include Gift card
  assert.ok(db.prepare("SELECT 1 FROM payments WHERE method = 'Gift card'").get());
});

test('calendar rejects normalized dates before saving orders, cake requests or standing runs', async () => {
  const cookie = await staff();
  const phone = newPhone();
  const snapshot = () => ['orders', 'tasks', 'cake_requests', 'standing_orders', 'standing_runs'].map(
    table => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);
  const before = snapshot();
  const order = { customer_name: 'Calendar test', customer_phone: phone,
    items: [{ product_id: productId('Baguette (Regular)'), qty: 1 }], payment_status: 'unpaid' };
  const standing = { ...order, weekdays: [1], pickup_time: '10:00', start_date: '2099-01-01' };
  for (const [path, body, field] of [
    ['/api/orders', { ...order, client_token: 'calendar-2099', pickup_at: '2099-02-29T10:00' }, 'pickup_at'],
    ['/api/cake-requests', { name: order.customer_name, phone, theme: 'Flowers', needed_at: '2099-04-31T10:00' }, 'needed_at'],
    ['/api/standing', { ...standing, start_date: '2099-02-29' }, 'start_date'],
    ['/api/standing', { ...standing, end_date: '2099-06-31' }, 'end_date'],
    ['/api/standing', { ...standing, paused_until: '2099-11-31' }, 'paused_until'],
  ]) {
    const response = await call('POST', path, { cookie, body });
    assert.equal(response.status, 400, field);
    assert.ok(response.json.fields[field], field);
    assert.deepEqual(snapshot(), before, field);
  }
});
