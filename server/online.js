import { getSettings } from './db.js';
import { bad, conflict, notFound, clean, cleanBlock, localNow, localDate, addDays, money } from './util.js';
import { createOrder, cancelOrder, getOrder } from './orders.js';
import { businessOf } from './business.js';
import { availability } from './inventory.js';
import { listOf, loyaltyRules, notifyCustomer } from './customers.js';
import { writeAudit } from './orders.js';

// The bakery's own "Online orders" account. It cannot sign in; it is only the name on orders that customers placed themselves.
export function onlineEmployee(db) {
  let row = db.prepare("SELECT id, name, role, department_id, username FROM employees WHERE username = 'online'").get();
  if (!row) {
    const at = localNow(getSettings(db).timezone);
    const id = Number(db.prepare("INSERT INTO employees(name, username, password_hash, role, department_id, language, created_at, active) VALUES ('Online orders', 'online', 'disabled', 'counter', NULL, 'en', ?, 1)").run(at).lastInsertRowid);
    row = { id, name: 'Online orders', role: 'counter', department_id: null, username: 'online' };
  }
  return row;
}

const ALLERGEN_WORDS = [
  ['tree nuts', /almond|hazelnut|pistachio|pecan|walnut|noccella|nutella|praline|dubai/i],
  ['sesame', /sesame|multi-?seed/i],
  ['gluten', /./],
];

// What the bakery might say contains an allergen, guessed from the product's name. Never shown to customers until the owner confirms it.
export function suggestAllergens(product) {
  const out = new Set();
  for (const [allergen, pattern] of ALLERGEN_WORDS) if (pattern.test(product.name) && !/gluten free/i.test(product.name)) out.add(allergen);
  if (product.label === 'Dairy' || /cheese|cream|butter|croissant|danish|crepe|latte/i.test(product.name)) out.add('dairy');
  if (/egg|omelette|quiche|brioche|custard|meringue|waffle|benedict/i.test(product.name)) out.add('eggs');
  return [...out].sort();
}

export function customerMenu(db, customer = null, day = null) {
  const settings = getSettings(db);
  const today = localDate(localNow(settings.timezone));
  const date = day || today;
  const left = availability(db, date);
  const products = db.prepare('SELECT id, name, category, price_cents, family, size_label, label, image, sold_out_on, open_price, description, allergens, allergens_verified, lead_days, cutoff_time, available_from, available_until, daily_limit FROM products WHERE active = 1 AND online = 1 ORDER BY id').all()
    .filter((p) => !p.open_price && !(p.available_until && p.available_until < today))
    .map((p) => ({
      id: p.id, name: p.name, category: p.category, price_cents: p.price_cents, family: p.family, size_label: p.size_label, label: p.label, image: p.image || null, description: p.description, lead_days: p.lead_days, cutoff_time: p.cutoff_time, available_from: p.available_from, available_until: p.available_until,
      sold_out: p.sold_out_on === today || (left[p.id] ? left[p.id].left <= 0 : false), left: left[p.id]?.left ?? null,
      allergens: p.allergens_verified ? listOf(p.allergens) : null,
    }));
  const online = settings.online || {};
  return {
    bakery: businessOf(db), products, date, now: localNow(settings.timezone),
    settings: { pickup_note: online.pickup_note || '', timezone: settings.timezone, hours: settings.hours, closed_weekdays: settings.closed_weekdays, pickup_step_minutes: settings.pickup_step_minutes, kitchen_closes: settings.kitchen_closes, enabled: online.enabled !== false, delivery_enabled: online.delivery_enabled !== false, delivery_fee_cents: online.delivery_fee_cents || 0, delivery_min_cents: online.delivery_min_cents || 0, slot_capacity: online.slot_capacity || 0, min_hours_ahead: online.min_hours_ahead || 0, blackout_dates: online.blackout_dates || [], pay_now: online.pay_now || 'off', loyalty: loyaltyRules(db), cake_deposit_percent: settings.cake_deposit_percent },
    customer_allergens: customer && customer.verified ? listOf(customer.allergens) : [],
  };
}

// The words a customer sees. Never the internal states.
// Half-hour slots that already hold as many online orders as the bakery allows on a day.
export function fullSlots(db, day) {
  const cap = getSettings(db).online?.slot_capacity || 0;
  if (!cap) return [];
  const counts = new Map();
  for (const r of db.prepare("SELECT pickup_at FROM orders WHERE source = 'app' AND status != 'canceled' AND substr(pickup_at, 1, 10) = ?").all(day)) {
    const mins = Number(r.pickup_at.slice(11, 13)) * 60 + Number(r.pickup_at.slice(14, 16));
    const b = Math.floor(mins / 30);
    counts.set(b, (counts.get(b) || 0) + 1);
  }
  return [...counts].filter(([, n]) => n >= cap).map(([b]) => b * 30);
}

export function stateOf(order) {
  if (order.status === 'canceled') return 'canceled';
  if (order.status === 'collected') return order.delivery_address && order.delivery_status === 'delivered' ? 'delivered' : 'picked_up';
  if (order.status === 'ready') return order.delivery_address ? 'out' : 'ready';
  if (order.approval === 'pending') return 'received';
  if (order.tasks.some((t) => ['preparing', 'ready'].includes(t.status))) return 'making';
  return 'received';
}

export function publicOrder(db, order) {
  const settings = getSettings(db);
  const cancelHours = settings.online?.cancel_hours ?? 24;
  const hoursAway = (Date.parse(order.pickup_at + ':00Z') - Date.parse(localNow(settings.timezone).slice(0, 16) + ':00Z')) / 3600000;
  const started = order.tasks.some((t) => ['preparing', 'ready'].includes(t.status));
  return {
    id: order.id, number: order.daily_number, state: stateOf(order), pickup_at: order.pickup_at, delivery_address: order.delivery_address, delivery_status: order.delivery_status, kind: order.kind, notes: order.notes,
    items: order.items.map((i) => ({ product_id: i.product_id, name: i.name, qty: i.qty, instructions: i.instructions, unit_price_cents: i.unit_price_cents })),
    subtotal_discount_percent: order.discount_percent, credit_cents: order.credit_cents, delivery_fee_cents: order.delivery_fee_cents, total_cents: order.total_cents, paid_cents: order.paid_cents, balance_cents: order.balance_cents,
    deposit_cents: order.deposit_cents, deposit_due_cents: order.deposit_due_cents, points_used: order.points_used,
    can_cancel: ['open'].includes(order.status) && !started && hoursAway >= cancelHours, created_at: order.created_at, photos: order.photos?.length || 0,
  };
}

function ownsOrder(customer, order) {
  return order && order.customer_id === customer.id;
}

export function myOrders(db, customer) {
  const rows = customer.verified
    ? db.prepare('SELECT id FROM orders WHERE customer_id = ? ORDER BY pickup_at DESC LIMIT 60').all(customer.id)
    : db.prepare("SELECT id FROM orders WHERE customer_id = ? AND source IN ('app', 'cake_request') ORDER BY pickup_at DESC LIMIT 60").all(customer.id);
  return rows.map((r) => publicOrder(db, getOrder(db, r.id)));
}

export function myOrder(db, customer, id) {
  const order = getOrder(db, id);
  if (!ownsOrder(customer, order) || (!customer.verified && !['app', 'cake_request'].includes(order.source))) throw notFound('That order does not exist.');
  return { order: publicOrder(db, order), payments: order.payments.map((p) => ({ amount_cents: p.amount_cents, method: p.method, at: p.recorded_at })) };
}

export function placeOrder(db, customer, body) {
  const online = onlineEmployee(db);
  // A person does not need more than a few orders a day; this stops a runaway or abusive account.
  const recent = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE customer_id = ? AND source = 'app' AND created_at >= ?").get(customer.id, addDays(localNow(getSettings(db).timezone).slice(0, 10), 0) + 'T00:00:00').n;
  if (recent >= 15) throw bad(`You have placed many orders today. Please call the bakery at ${businessOf(db).phone}.`);
  const items = Array.isArray(body.items) ? body.items.map((i) => ({ product_id: Number(i?.product_id), qty: Number(i?.qty), instructions: cleanBlock(i?.instructions, 300) })) : [];
  const delivery = body.delivery === true;
  const address = delivery ? cleanBlock(body.delivery_address, 300) : '';
  if (delivery && !address) throw bad('Please fix the highlighted fields.', { delivery_address: 'Enter the delivery address.' });
  const result = createOrder(db, online, {
    client_token: body.client_token ? `app-${customer.id}-${clean(body.client_token, 60)}` : undefined,
    customer_name: customer.name, customer_phone: customer.phone, pickup_at: clean(body.pickup_at, 16), items, notes: cleanBlock(body.notes, 800),
    delivery_address: address, source: 'app', payment_status: 'unpaid', redeem_points: Number(body.redeem_points) || 0,
  });
  return result;
}

export function cancelMine(db, customer, id) {
  const order = getOrder(db, id);
  if (!ownsOrder(customer, order)) throw notFound('That order does not exist.');
  if (!publicOrder(db, order).can_cancel) throw conflict(`This order can no longer be canceled in the app. Please call us at ${businessOf(db).phone}.`);
  return cancelOrder(db, onlineEmployee(db), id, 'Canceled by the customer in the app');
}

// A cart that matches an earlier order, with today's prices. Items that are gone or sold out are listed so the customer knows.
export function reorderDraft(db, customer, id) {
  const order = getOrder(db, id);
  if (!ownsOrder(customer, order)) throw notFound('That order does not exist.');
  const menu = customerMenu(db, customer);
  const byId = new Map(menu.products.map((p) => [p.id, p]));
  const items = [], unavailable = [];
  for (const i of order.items) {
    const p = byId.get(i.product_id);
    if (!p || p.sold_out) unavailable.push(i.name);
    else items.push({ product_id: p.id, name: p.name, qty: i.qty, instructions: i.instructions, price_cents: p.price_cents });
  }
  return { items, unavailable, notes: order.notes, delivery_address: order.delivery_address };
}

export function loyaltyView(db, customer) {
  const rules = loyaltyRules(db);
  const row = db.prepare('SELECT points, verified FROM customers WHERE id = ?').get(customer.id);
  const toNext = rules.redeem_points - (row.points % rules.redeem_points);
  return { rules, points: row.verified ? row.points : 0, pending: row.verified ? 0 : row.points, verified: !!row.verified, reward_cents: row.verified ? Math.floor(row.points / rules.redeem_points) * rules.redeem_cents : 0, points_to_next: toNext,
    history: row.verified ? db.prepare('SELECT kind, points, note, at FROM loyalty_ledger WHERE customer_id = ? ORDER BY id DESC LIMIT 30').all(customer.id) : [] };
}

export function myNotifications(db, customer, { markRead = false } = {}) {
  const rows = db.prepare('SELECT id, order_id, kind, title, body, created_at, read_at FROM notifications WHERE customer_id = ? ORDER BY id DESC LIMIT 50').all(customer.id);
  if (markRead) db.prepare("UPDATE notifications SET read_at = ? WHERE customer_id = ? AND read_at = ''").run(localNow(getSettings(db).timezone), customer.id);
  return rows;
}

export function updateProfile(db, customer, input) {
  const sets = [], params = [];
  const put = (col, value) => { sets.push(`${col} = ?`); params.push(value); };
  if (input.name !== undefined) { const name = clean(input.name, 120); if (!name) throw bad('Enter your name.', { name: 'Enter your name.' }); put('name', name); }
  if (input.email !== undefined) put('email', clean(input.email, 120));
  if (input.language !== undefined && ['en', 'es', 'fr', 'fa'].includes(input.language)) put('language', input.language);
  if (input.address !== undefined) put('address', cleanBlock(input.address, 300));
  if (input.allergens !== undefined) put('allergens', (Array.isArray(input.allergens) ? input.allergens : []).map((x) => String(x).toLowerCase()).filter((x) => ['gluten', 'dairy', 'eggs', 'peanuts', 'tree nuts', 'sesame', 'soy', 'fish'].includes(x)).join(','));
  if (input.diet !== undefined) put('diet', (Array.isArray(input.diet) ? input.diet : []).map((x) => String(x).toLowerCase()).filter((x) => ['dairy-free', 'nut-free', 'egg-free', 'vegan', 'low sugar'].includes(x)).join(','));
  if (input.birthday !== undefined) put('birthday', /^\d{2}-\d{2}$/.test(input.birthday) ? input.birthday : '');
  if (sets.length) db.prepare(`UPDATE customers SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...params, localNow(getSettings(db).timezone), customer.id);
}

// ----- reminders sent to customers' phones -----

// "Tell me when it is back": a customer asks once; when the item is available today, they get one message and the request is removed.
export function requestRestock(db, customer, productId) {
  const p = db.prepare('SELECT id, name, family FROM products WHERE id = ? AND active = 1 AND online = 1').get(Number(productId));
  if (!p) throw notFound('No such product.');
  db.prepare('INSERT OR IGNORE INTO restock_requests(customer_id, product_id, created_at) VALUES (?, ?, ?)').run(customer.id, p.id, localNow(getSettings(db).timezone));
}

export function runRestock(db) {
  const today = localDate(localNow(getSettings(db).timezone));
  const left = availability(db, today);
  let sent = 0;
  for (const r of db.prepare('SELECT r.customer_id, r.product_id, p.name, p.family, p.sold_out_on FROM restock_requests r JOIN products p ON p.id = r.product_id').all()) {
    const soldOut = r.sold_out_on === today || (left[r.product_id] && left[r.product_id].left <= 0);
    if (soldOut) continue;
    notifyCustomer(db, r.customer_id, 'restock', { name: r.family || r.name });
    db.prepare('DELETE FROM restock_requests WHERE customer_id = ? AND product_id = ?').run(r.customer_id, r.product_id);
    sent += 1;
  }
  return sent;
}

// "I'm here": the customer tells the counter they have arrived for a ready order.
export function arrived(db, customer, id) {
  const order = getOrder(db, id);
  if (!order || order.customer_id !== customer.id) throw notFound('That order does not exist.');
  if (!['open', 'ready'].includes(order.status)) throw conflict('This order is no longer waiting.');
  writeAudit(db, null, id, 'order.arrived', `${order.customer_name || 'The customer'} says they are here`);
  return { order, events: [{ type: 'customer-arrived', order_id: id, number: order.daily_number, name: order.customer_name, ready: order.status === 'ready' }] };
}

export function runReminders(db) {
  const settings = getSettings(db);
  const stamp = localNow(settings.timezone);
  const tomorrow = addDays(stamp.slice(0, 10), 1);
  let sent = 0;
  const orders = db.prepare(`SELECT id, customer_id, daily_number, pickup_at, total_cents, paid_cents FROM orders WHERE substr(pickup_at, 1, 10) = ? AND status IN ('open','ready') AND customer_id IS NOT NULL`).all(tomorrow);
  for (const o of orders) {
    if (db.prepare("SELECT 1 FROM notifications WHERE order_id = ? AND kind = 'reminder'").get(o.id)) continue;
    if (!db.prepare("SELECT 1 FROM customers WHERE id = ? AND password_hash != ''").get(o.customer_id)) continue;
    notifyCustomer(db, o.customer_id, 'reminder', { order_id: o.id, n: o.daily_number, time: o.pickup_at.slice(11, 16) });
    sent += 1;
    if (o.total_cents > o.paid_cents) {
      notifyCustomer(db, o.customer_id, 'balance', { order_id: o.id, n: o.daily_number, amount: money(o.total_cents - o.paid_cents) });
    }
  }
  // deposits that were never paid, and quotes nobody answered
  const open = db.prepare(`SELECT id, customer_id, daily_number, deposit_cents, paid_cents, created_at FROM orders WHERE status = 'open' AND deposit_cents > paid_cents AND customer_id IS NOT NULL`).all();
  for (const o of open) {
    if (stamp < addDays(o.created_at.slice(0, 10), 1) + 'T' + o.created_at.slice(11, 16)) continue;
    if (db.prepare("SELECT 1 FROM notifications WHERE order_id = ? AND kind = 'deposit'").get(o.id)) continue;
    notifyCustomer(db, o.customer_id, 'deposit', { order_id: o.id, n: o.daily_number, amount: money(o.deposit_cents - o.paid_cents) });
    sent += 1;
  }
  for (const r of db.prepare("SELECT id, customer_id, updated_at FROM cake_requests WHERE status = 'quoted' AND customer_id IS NOT NULL").all()) {
    const age = (Date.parse(stamp.slice(0, 10) + 'T12:00:00Z') - Date.parse(r.updated_at.slice(0, 10) + 'T12:00:00Z')) / 86400000;
    if (age >= 14) { db.prepare("UPDATE cake_requests SET status = 'expired', updated_at = ? WHERE id = ?").run(stamp, r.id); continue; }
    if (age >= 3 && !db.prepare("SELECT 1 FROM notifications WHERE customer_id = ? AND kind = 'quote_reminder' AND created_at >= ?").get(r.customer_id, r.updated_at)) {
      notifyCustomer(db, r.customer_id, 'quote_reminder', {}); sent += 1;
    }
  }
  return sent;
}
