import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { getSettings } from './db.js';
import { require as need, can, hasCap, CAPABILITIES, publicEmployee } from './auth.js';
import { AppError, bad, forbidden, notFound, localNow, localDate, addDays } from './util.js';
import { getOrder, addOrderPhoto, refundOrder } from './orders.js';
import { listCustomers, getCustomer, saveCustomer, adjustPoints, verifyCustomer, resetCustomerPassword, registerCustomer, runBirthdays, loginCustomer, logoutCustomer, changeCustomerPassword, publicCustomer } from './customers.js';
import { listStanding, saveStanding, deleteStanding, generateStanding } from './standing.js';
import { listRequests, getRequest, createCakeRequest, addRequestPhoto, quoteRequest, declineRequest, acceptRequest } from './cakes.js';
import { reorderList, checklistFor, saveChecklistItem, setChecklistDone, shiftsFor, saveShift, removeShift, getRecipe, setRecipe, productCostCents, listInventory, saveInventoryItem, adjustInventory, inventoryLog, availability } from './inventory.js';
import { productionList, productionWeek, orderLabels, deliveries, assignDelivery } from './production.js';
import { customerMenu, fullSlots, requestRestock, runRestock, arrived, placeOrder, myOrders, myOrder, cancelMine, reorderDraft, loyaltyView, myNotifications, updateProfile, publicOrder, runReminders, onlineEmployee } from './online.js';
import { startPayment, verifyStripeSignature, recordStripeEvent, payMode } from './payments.js';
import { rewardFor } from './customers.js';
import { SHARED_USERNAME } from './seed.js';
import { issueGiftCard, findGiftCard, listGiftCards, redeemGiftCard, setGiftCardActive } from './giftcards.js';
import { receiptText } from './receipt.js';
import { businessOf, saveBusiness } from './business.js';
import { clockStatus, clockIn, clockOut, hoursReport, fixEntry } from './timeclock.js';

function jpeg(base64) {
  const data = Buffer.from(String(base64 || ''), 'base64');
  if (data.length < 100 || data[0] !== 0xff || data[1] !== 0xd8) throw bad('That picture could not be read.');
  return data;
}

const signups = new Map();
export function resetSignupLimit() { signups.clear(); }
// At most 10 new accounts an hour from one address, so nobody can fill the customer list with junk.
function signupAllowed(req) {
  const key = req.socket?.remoteAddress || 'unknown';
  const hour = Math.floor(Date.now() / 3600000);
  const row = signups.get(key);
  if (!row || row.hour !== hour) { signups.set(key, { hour, n: 1 }); return true; }
  row.n += 1;
  return row.n <= 10;
}

export function registerExtraRoutes(route, { db, send, publish, settingsNow, cookieHeader }) {
  const boss = (id, cap) => {
    const e = hasCap(db, id, cap);
    if (!e) throw forbidden('You do not have permission for that. Pick your name at the top first, or ask the owner.');
    return e;
  };
  const customerOnly = (customer) => { if (!customer) throw new AppError(401, 'Please sign in.'); return customer; };
  const savePhoto = async (name, base64) => {
    await mkdir(db.photoDir, { recursive: true });
    await writeFile(join(db.photoDir, name), jpeg(base64));
    return name;
  };
  const sendPhoto = async (res, file) => {
    try {
      const name = file.replace(/[^\w.-]/g, '');
      const data = await readFile(name.startsWith('inspo-') ? new URL(`../public/products/inspo/${name.slice(6)}`, import.meta.url) : join(db.photoDir, name));
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=604800' });
      res.end(data);
    } catch { throw notFound('No such picture.'); }
  };

  route('GET', '/api/today', async ({ actor, res }) => {
    need(actor, 'order.view');
    const day = localDate(localNow(settingsNow().timezone));
    const count = (sql, ...a) => db.prepare(sql).get(...a).n;
    send(res, 200, {
      date: day,
      orders: count("SELECT COUNT(*) AS n FROM orders WHERE substr(pickup_at, 1, 10) = ? AND status != 'canceled'", day),
      waiting: count("SELECT COUNT(*) AS n FROM orders WHERE substr(pickup_at, 1, 10) = ? AND status = 'open'", day),
      ready: count("SELECT COUNT(*) AS n FROM orders WHERE substr(pickup_at, 1, 10) = ? AND status = 'ready'", day),
      picked_up: count("SELECT COUNT(*) AS n FROM orders WHERE substr(pickup_at, 1, 10) = ? AND status = 'collected'", day),
      online: count("SELECT COUNT(*) AS n FROM orders WHERE substr(pickup_at, 1, 10) = ? AND source = 'app' AND status != 'canceled'", day),
      deliveries: count("SELECT COUNT(*) AS n FROM orders WHERE substr(pickup_at, 1, 10) = ? AND delivery_address != '' AND status != 'canceled'", day),
      owed_cents: count("SELECT COALESCE(SUM(total_cents - paid_cents), 0) AS n FROM orders WHERE substr(pickup_at, 1, 10) = ? AND status IN ('open','ready')", day),
      cake_requests_new: count("SELECT COUNT(*) AS n FROM cake_requests WHERE status = 'new'"),
      quotes_waiting: count("SELECT COUNT(*) AS n FROM cake_requests WHERE status = 'quoted'"),
      low_stock: count('SELECT COUNT(*) AS n FROM inventory_items WHERE active = 1 AND low_at > 0 AND on_hand <= low_at'),
      low_ratings: count("SELECT COUNT(*) AS n FROM feedback WHERE rating <= 3 AND created_at >= ?", `${addDays(day, -7)}T00:00:00`),
      tasks_left: checklistFor(db, day).left,
      deposits_due: count("SELECT COUNT(*) AS n FROM orders WHERE status = 'open' AND deposit_cents > paid_cents"),
    });
  });
  route('GET', '/api/crm/export.csv', async ({ actor, res, query }) => {
    need(actor, 'order.view');
    boss(query.get('person_id'), 'export');
    const cell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const rows = [['Name', 'Phone', 'Email', 'Orders', 'Spent', 'Last pickup', 'Points', 'Allergies', 'Tags', 'Has app account'].join(',')];
    for (const c of listCustomers(db, '')) rows.push([c.name, c.phone, c.email, c.orders, ((c.spent_cents || 0) / 100).toFixed(2), c.last_pickup || '', c.points, c.allergens.join(' '), c.tags.join(' '), c.has_account ? 'yes' : 'no'].map(cell).join(','));
    send(res, 200, rows.join('\n') + '\n', { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="bakery-customers.csv"' });
  });

  route('PUT', '/api/admin/employees/:id/permissions', async ({ actor, res, body, params }) => {
    need(actor, 'admin.manage');
    const owner = db.prepare("SELECT id, name FROM employees WHERE id = ? AND active = 1 AND role = 'owner'").get(Number(body.person_id));
    if (!owner) throw forbidden('Only the owner can change who may do what. Pick the owner at the top first.');
    const row = db.prepare('SELECT * FROM employees WHERE id = ?').get(Number(params.id));
    if (!row) throw notFound('No such person.');
    const list = (Array.isArray(body.permissions) ? body.permissions : []).filter((c) => CAPABILITIES.includes(c));
    db.prepare('UPDATE employees SET permissions = ? WHERE id = ?').run([...new Set(list)].join(','), row.id);
    db.prepare('INSERT INTO audit(order_id, actor_id, actor_name, action, detail, at) VALUES (NULL, ?, ?, ?, ?, ?)').run(actor.id, owner.name, 'admin.permissions', `${row.name}: ${list.join(', ') || 'none'}`, localNow(settingsNow().timezone));
    send(res, 200, { employee: publicEmployee(db.prepare('SELECT * FROM employees WHERE id = ?').get(row.id)) });
  });
  route('GET', '/api/admin/capabilities', async ({ actor, res }) => { need(actor, 'order.view'); send(res, 200, { capabilities: CAPABILITIES }); });

  // ----- staff: customers -----
  route('GET', '/api/crm/customers', async ({ actor, res, query }) => { need(actor, 'order.view'); send(res, 200, { customers: listCustomers(db, query.get('q') || '') }); });
  route('GET', '/api/crm/customers/:id', async ({ actor, res, params }) => {
    need(actor, 'order.view');
    const c = getCustomer(db, Number(params.id));
    if (!c) throw notFound('No such customer.');
    send(res, 200, { customer: c });
  });
  route('GET', '/api/crm/by-phone', async ({ actor, res, query }) => {
    need(actor, 'order.view');
    const found = listCustomers(db, query.get('phone') || '').find((c) => c.phone && c.phone.replace(/\D/g, '').endsWith((query.get('phone') || '').replace(/\D/g, '').slice(-10)));
    const customer = found ? getCustomer(db, found.id) : null;
    send(res, 200, { customer, reward: customer && customer.verified ? rewardFor(db, customer.points) : null });
  });
  route('POST', '/api/crm/customers', async ({ actor, res, body }) => { need(actor, 'order.create'); send(res, 201, { customer: getCustomer(db, saveCustomer(db, null, body)) }); });
  route('PUT', '/api/crm/customers/:id', async ({ actor, res, body, params }) => { need(actor, 'order.edit'); send(res, 200, { customer: getCustomer(db, saveCustomer(db, Number(params.id), body)) }); });
  route('POST', '/api/crm/customers/:id/points', async ({ actor, res, body, params }) => {
    need(actor, 'order.edit');
    boss(body.person_id, 'points');
    adjustPoints(db, Number(params.id), body.points, body.note, actor);
    send(res, 200, { customer: getCustomer(db, Number(params.id)) });
  });
  route('POST', '/api/crm/customers/:id/verify', async ({ actor, res, body, params }) => {
    need(actor, 'order.edit');
    verifyCustomer(db, Number(params.id), body.verified !== false);
    send(res, 200, { customer: getCustomer(db, Number(params.id)) });
  });
  route('POST', '/api/crm/customers/:id/password', async ({ actor, res, body, params }) => {
    need(actor, 'order.edit');
    boss(body.person_id, 'points');
    resetCustomerPassword(db, Number(params.id), body.password);
    send(res, 200, { ok: true });
  });

  // ----- staff: standing orders -----
  route('GET', '/api/standing', async ({ actor, res }) => { need(actor, 'order.view'); send(res, 200, { standing: listStanding(db) }); });
  route('POST', '/api/standing', async ({ actor, res, body }) => {
    need(actor, 'order.create');
    const id = saveStanding(db, actor, null, body);
    publish(generateStanding(db, { days: 14 }).made.reduce((acc, m) => ({ events: [...acc.events, ...m.events] }), { events: [] }));
    send(res, 201, { standing: listStanding(db).find((s) => s.id === id) });
  });
  route('PUT', '/api/standing/:id', async ({ actor, res, body, params }) => {
    need(actor, 'order.edit');
    const id = saveStanding(db, actor, Number(params.id), body);
    publish(generateStanding(db, { days: 14 }).made.reduce((acc, m) => ({ events: [...acc.events, ...m.events] }), { events: [] }));
    send(res, 200, { standing: listStanding(db).find((s) => s.id === id) });
  });
  route('DELETE', '/api/standing/:id', async ({ actor, res, params }) => { need(actor, 'order.edit'); deleteStanding(db, actor, Number(params.id)); send(res, 200, { ok: true }); });
  route('POST', '/api/standing-generate', async ({ actor, res }) => {
    need(actor, 'order.create');
    const out = generateStanding(db, { days: 14 });
    publish({ events: out.made.flatMap((m) => m.events) });
    send(res, 200, { made: out.made.length, skipped: out.skipped });
  });

  // ----- staff: cake requests -----
  route('GET', '/api/cake-requests', async ({ actor, res, query }) => { need(actor, 'order.view'); send(res, 200, { requests: listRequests(db, { status: query.get('status') || undefined }) }); });
  route('GET', '/api/cake-requests/:id', async ({ actor, res, params }) => {
    need(actor, 'order.view');
    const r = getRequest(db, Number(params.id));
    if (!r) throw notFound('No such request.');
    send(res, 200, { request: r });
  });
  route('POST', '/api/cake-requests', async ({ actor, res, body }) => {
    need(actor, 'order.create');
    const id = createCakeRequest(db, body);
    const photos = Array.isArray(body.photos) ? body.photos.slice(0, 4) : [];
    for (const [n, data] of photos.entries()) addRequestPhoto(db, id, await savePhoto(`req-${id}-${n}.jpg`, data));
    publish({ events: [{ type: 'cake-request', request_id: id }] });
    send(res, 201, { request: getRequest(db, id) });
  });
  route('GET', '/api/cake-requests/:id/photos/:file', async ({ actor, res, params }) => { need(actor, 'order.view'); await sendPhoto(res, params.file); });
  route('POST', '/api/cake-requests/:id/quote', async ({ actor, res, body, params }) => {
    need(actor, 'order.edit');
    send(res, 200, { request: quoteRequest(db, actor, Number(params.id), body) });
  });
  route('POST', '/api/cake-requests/:id/decline', async ({ actor, res, body, params }) => { need(actor, 'order.edit'); send(res, 200, { request: declineRequest(db, actor, Number(params.id), body.note) }); });
  route('POST', '/api/cake-requests/:id/accept', async ({ actor, res, params }) => {
    need(actor, 'order.edit');
    const out = acceptRequest(db, actor, Number(params.id), { by: 'staff' });
    publish(out);
    send(res, 200, { request: out.request, order: out.order });
  });

  // ----- staff: stock -----
  route('GET', '/api/inventory', async ({ actor, res }) => { need(actor, 'order.view'); send(res, 200, { items: listInventory(db) }); });
  route('POST', '/api/inventory', async ({ actor, res, body }) => { need(actor, 'task.work'); const id = saveInventoryItem(db, actor, null, body); send(res, 201, { items: listInventory(db), id }); });
  route('PUT', '/api/inventory/:id', async ({ actor, res, body, params }) => { need(actor, 'task.work'); saveInventoryItem(db, actor, Number(params.id), body); send(res, 200, { items: listInventory(db) }); });
  route('POST', '/api/inventory/:id/adjust', async ({ actor, res, body, params }) => { need(actor, 'task.work'); adjustInventory(db, actor, Number(params.id), body.change, body.reason); send(res, 200, { items: listInventory(db) }); });
  route('GET', '/api/inventory/:id/log', async ({ actor, res, params }) => { need(actor, 'order.view'); send(res, 200, { log: inventoryLog(db, Number(params.id)) }); });
  route('GET', '/api/reorder', async ({ actor, res }) => { need(actor, 'order.view'); send(res, 200, reorderList(db)); });
  route('POST', '/api/orders/:id/refund', async ({ actor, res, body, params }) => {
    need(actor, 'payment.record');
    const approver = boss(body.person_id, 'refunds');
    send(res, 200, { order: publish(refundOrder(db, actor, Number(params.id), body, approver)).order });
  });
  route('GET', '/api/checklist', async ({ actor, res, query }) => { need(actor, 'order.view'); send(res, 200, checklistFor(db, query.get('date') || localDate(localNow(settingsNow().timezone)))); });
  route('POST', '/api/checklist-items', async ({ actor, res, body }) => { need(actor, 'task.work'); saveChecklistItem(db, null, body); send(res, 201, checklistFor(db, body.date || localDate(localNow(settingsNow().timezone)))); });
  route('PUT', '/api/checklist-items/:id', async ({ actor, res, body, params }) => { need(actor, 'task.work'); saveChecklistItem(db, Number(params.id), body); send(res, 200, checklistFor(db, body.date || localDate(localNow(settingsNow().timezone)))); });
  route('POST', '/api/checklist-items/:id/done', async ({ actor, res, body, params }) => {
    need(actor, 'task.work');
    const day = body.date || localDate(localNow(settingsNow().timezone));
    setChecklistDone(db, { name: db.prepare('SELECT name FROM employees WHERE id = ?').get(Number(body.person_id))?.name || actor.name }, Number(params.id), day, body.done !== false);
    send(res, 200, checklistFor(db, day));
  });
  route('GET', '/api/shifts', async ({ actor, res, query }) => {
    need(actor, 'order.view');
    const from = query.get('from') || localDate(localNow(settingsNow().timezone));
    send(res, 200, { from, shifts: shiftsFor(db, from, Math.min(14, Number(query.get('days')) || 7)), people: db.prepare("SELECT id, name FROM employees WHERE active = 1 AND username NOT IN ('online', ?) ORDER BY name").all(SHARED_USERNAME) });
  });
  route('POST', '/api/shifts', async ({ actor, res, body }) => { need(actor, 'task.work'); boss(body.person_id, 'schedule'); saveShift(db, body); send(res, 201, { shifts: shiftsFor(db, body.day, 7) }); });
  route('DELETE', '/api/shifts/:id', async ({ actor, res, params, query }) => { need(actor, 'task.work'); boss(query.get('person_id'), 'schedule'); removeShift(db, Number(params.id)); send(res, 200, { ok: true }); });
  route('GET', '/api/timeclock', async ({ actor, res, query }) => { need(actor, 'task.work'); send(res, 200, clockStatus(db, query.get('person_id'))); });
  route('POST', '/api/timeclock/in', async ({ actor, res, body }) => { need(actor, 'task.work'); send(res, 200, clockIn(db, body.person_id)); });
  route('POST', '/api/timeclock/out', async ({ actor, res, body }) => { need(actor, 'task.work'); send(res, 200, clockOut(db, body.person_id)); });
  route('GET', '/api/timeclock/hours', async ({ actor, res, query }) => {
    need(actor, 'task.work'); boss(query.get('person_id'), 'schedule');
    const today = localDate(localNow(settingsNow().timezone));
    send(res, 200, hoursReport(db, query.get('from') || addDays(today, -6), query.get('to') || today));
  });
  route('PUT', '/api/timeclock/entries/:id', async ({ actor, res, params, body }) => { need(actor, 'task.work'); boss(body.person_id, 'schedule'); fixEntry(db, Number(params.id), body); send(res, 200, { ok: true }); });
  route('GET', '/api/gift-cards', async ({ actor, res }) => { need(actor, 'order.view'); send(res, 200, { cards: listGiftCards(db) }); });
  route('POST', '/api/gift-cards', async ({ actor, res, body }) => { need(actor, 'task.work'); send(res, 201, { card: issueGiftCard(db, actor, body) }); });
  route('GET', '/api/gift-cards/lookup', async ({ actor, res, query }) => { need(actor, 'order.view'); send(res, 200, { card: findGiftCard(db, query.get('code')) }); });
  route('POST', '/api/gift-cards/redeem', async ({ actor, res, body }) => { need(actor, 'task.work'); const r = redeemGiftCard(db, actor, body.code, Number(body.order_id), body.amount_cents); publish(r); send(res, 200, { card: r.card, order: r.order }); });
  route('POST', '/api/gift-cards/switch', async ({ actor, res, body }) => { need(actor, 'task.work'); boss(body.person_id, 'points'); send(res, 200, { card: setGiftCardActive(db, actor, body.code, body.active !== false) }); });
  route('GET', '/api/business', async ({ actor, res }) => { need(actor, 'order.view'); send(res, 200, { business: businessOf(db) }); });
  route('PUT', '/api/business', async ({ actor, res, body }) => { need(actor, 'task.work'); boss(body.person_id, 'online_settings'); send(res, 200, { business: saveBusiness(db, body) }); });
  route('GET', '/api/orders/:id/receipt', async ({ actor, res, params }) => {
    need(actor, 'order.view');
    send(res, 200, receiptText(db, Number(params.id)), { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename="receipt-${Number(params.id)}.txt"` });
  });
  route('GET', '/api/availability', async ({ actor, res, query }) => {
    need(actor, 'order.view');
    send(res, 200, { date: query.get('date') || localDate(localNow(settingsNow().timezone)), products: availability(db, query.get('date') || localDate(localNow(settingsNow().timezone))) });
  });

  route('GET', '/api/recipes/:id', async ({ actor, res, params }) => { need(actor, 'order.view'); send(res, 200, { lines: getRecipe(db, Number(params.id)), cost_cents: productCostCents(db, Number(params.id)) }); });
  route('PUT', '/api/recipes/:id', async ({ actor, res, params, body }) => {
    need(actor, 'task.work');
    setRecipe(db, Number(params.id), body.lines);
    send(res, 200, { lines: getRecipe(db, Number(params.id)), cost_cents: productCostCents(db, Number(params.id)) });
  });
  route('GET', '/api/feedback', async ({ actor, res }) => {
    need(actor, 'order.view');
    const rows = db.prepare(`SELECT f.id, f.rating, f.comment, f.created_at, o.daily_number AS number, o.id AS order_id, c.name AS customer FROM feedback f JOIN orders o ON o.id = f.order_id JOIN customers c ON c.id = f.customer_id ORDER BY f.id DESC LIMIT 100`).all();
    const avg = db.prepare('SELECT AVG(rating) AS a, COUNT(*) AS n FROM feedback').get();
    send(res, 200, { feedback: rows, average: avg.n ? Math.round(avg.a * 10) / 10 : null, count: avg.n });
  });
  route('POST', '/api/c/orders/:id/feedback', async ({ res, customer, params, body }) => {
    customerOnly(customer);
    const order = getOrder(db, Number(params.id));
    if (!order || order.customer_id !== customer.id) throw notFound('That order does not exist.');
    if (order.status !== 'collected') throw bad('You can rate an order after you pick it up.');
    const rating = Number(body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad('Choose 1 to 5 stars.', { rating: 'Choose 1 to 5 stars.' });
    if (db.prepare('SELECT 1 FROM feedback WHERE order_id = ?').get(order.id)) throw new AppError(409, 'You already rated this order. Thank you!');
    db.prepare('INSERT INTO feedback(order_id, customer_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?)').run(order.id, customer.id, rating, String(body.comment || '').replace(/\s+/g, ' ').trim().slice(0, 500), localNow(settingsNow().timezone));
    publish({ events: [{ type: 'feedback', order_id: order.id, rating }] });
    send(res, 201, { ok: true });
  });

  // ----- staff: production, labels, delivery -----
  route('GET', '/api/production', async ({ actor, res, query }) => {
    if (!can(actor, 'order.view')) need(actor, 'task.work');
    send(res, 200, productionList(db, query.get('date') || localDate(localNow(settingsNow().timezone)), query.get('section') || undefined));
  });
  route('GET', '/api/production/week', async ({ actor, res, query }) => {
    need(actor, 'order.view');
    send(res, 200, { days: productionWeek(db, query.get('from') || localDate(localNow(settingsNow().timezone)), Number(query.get('days')) || 7, query.get('section') || undefined) });
  });
  route('GET', '/api/orders/:id/labels', async ({ actor, res, params }) => { need(actor, 'order.view'); send(res, 200, orderLabels(db, Number(params.id))); });
  route('GET', '/api/deliveries', async ({ actor, res, query }) => {
    need(actor, 'order.view');
    const drivers = db.prepare("SELECT id, name FROM employees WHERE active = 1 AND username NOT IN ('online', ?) ORDER BY name").all(SHARED_USERNAME);
    send(res, 200, { date: query.get('date') || localDate(localNow(settingsNow().timezone)), deliveries: deliveries(db, query.get('date') || localDate(localNow(settingsNow().timezone))), drivers });
  });
  route('POST', '/api/orders/:id/delivery', async ({ actor, res, body, params }) => {
    need(actor, 'order.edit');
    const order = assignDelivery(db, actor, Number(params.id), body);
    publish({ events: [{ type: 'order-touched', order_id: order.id }] });
    send(res, 200, { order });
  });
  route('POST', '/api/online-settings', async ({ actor, res, body }) => {
    need(actor, 'admin.manage');
    boss(body.person_id, 'online_settings');
    const cur = getSettings(db);
    const online = { ...cur.online }, loyalty = { ...cur.loyalty };
    const int = (v, lo, hi, label) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw bad(`Check ${label}.`); return n; };
    const b = body.online || {}, l = body.loyalty || {};
    if (b.enabled !== undefined) online.enabled = !!b.enabled;
    if (b.delivery_enabled !== undefined) online.delivery_enabled = !!b.delivery_enabled;
    if (b.delivery_fee_cents !== undefined) online.delivery_fee_cents = int(b.delivery_fee_cents, 0, 100000, 'the delivery fee');
    if (b.delivery_min_cents !== undefined) online.delivery_min_cents = int(b.delivery_min_cents, 0, 1000000, 'the delivery minimum');
    if (b.min_hours_ahead !== undefined) online.min_hours_ahead = int(b.min_hours_ahead, 0, 336, 'the notice hours');
    if (b.slot_capacity !== undefined) online.slot_capacity = int(b.slot_capacity, 0, 200, 'the orders per half hour');
    if (b.catering_min_cents !== undefined) online.catering_min_cents = int(b.catering_min_cents, 0, 10000000, 'the catering minimum');
    if (b.catering_lead_days !== undefined) online.catering_lead_days = int(b.catering_lead_days, 0, 60, 'the catering notice days');
    if (b.pickup_note !== undefined) online.pickup_note = String(b.pickup_note).replace(/\s+/g, ' ').trim().slice(0, 200);
    if (b.cancel_hours !== undefined) online.cancel_hours = int(b.cancel_hours, 0, 336, 'the cancel hours');
    if (b.blackout_dates !== undefined) {
      if (!Array.isArray(b.blackout_dates) || b.blackout_dates.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))) throw bad('Closed dates look like 2026-12-25.');
      online.blackout_dates = [...new Set(b.blackout_dates)].sort();
    }
    if (b.pay_now !== undefined) { if (!['off', 'test', 'stripe'].includes(b.pay_now)) throw bad('Choose off, test or stripe.'); online.pay_now = b.pay_now; }
    if (l.enabled !== undefined) loyalty.enabled = !!l.enabled;
    if (l.points_per_dollar !== undefined) loyalty.points_per_dollar = int(l.points_per_dollar, 1, 100, 'points per dollar');
    if (l.redeem_points !== undefined) loyalty.redeem_points = int(l.redeem_points, 1, 100000, 'points for a reward');
    if (l.birthday_points !== undefined) loyalty.birthday_points = int(l.birthday_points, 0, 10000, 'the birthday points');
    if (l.redeem_cents !== undefined) loyalty.redeem_cents = int(l.redeem_cents, 1, 100000, 'the reward value');
    const deposit = body.cake_deposit_percent === undefined ? cur.cake_deposit_percent : int(body.cake_deposit_percent, 0, 100, 'the deposit percent');
    db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('online', JSON.stringify(online));
    db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('loyalty', JSON.stringify(loyalty));
    db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('cake_deposit_percent', JSON.stringify(deposit));
    send(res, 200, { online, loyalty, cake_deposit_percent: deposit });
  });
  route('GET', '/api/online-settings', async ({ actor, res }) => {
    need(actor, 'order.view');
    const s = getSettings(db);
    send(res, 200, { online: s.online, loyalty: s.loyalty, cake_deposit_percent: s.cake_deposit_percent });
  });

  // ----- customers (the customer app) -----
  const start = (res, out, status = 200) => send(res, status, { customer: publicCustomer(db.prepare('SELECT * FROM customers WHERE id = ?').get(out.id)) }, { 'set-cookie': cookieHeader('csid', out.token, out.maxAge) });
  route('GET', '/api/c/menu', async ({ res, customer, query }) => send(res, 200, customerMenu(db, customer, query.get('date') || null)));
  route('GET', '/api/c/slots', async ({ res, query }) => send(res, 200, { date: query.get('date') || '', full: fullSlots(db, query.get('date') || '') }));
  route('POST', '/api/c/notify-me', async ({ res, customer, body }) => { customerOnly(customer); requestRestock(db, customer, body.product_id); send(res, 200, { ok: true }); });
  route('POST', '/api/c/orders/:id/arrived', async ({ res, customer, params }) => { customerOnly(customer); publish(arrived(db, customer, Number(params.id))); send(res, 200, { ok: true }); });
  route('POST', '/api/c/register', async ({ req, res, body }) => {
    if (!signupAllowed(req)) throw new AppError(429, 'Too many new accounts from here. Please try again later or call the bakery.');
    start(res, registerCustomer(db, body), 201);
  });
  route('POST', '/api/c/login', async ({ res, body }) => start(res, loginCustomer(db, body.phone, body.password)));
  route('POST', '/api/c/logout', async ({ res, cookies }) => { logoutCustomer(db, cookies.csid); send(res, 200, { ok: true }, { 'set-cookie': cookieHeader('csid', '', 0) }); });
  route('GET', '/api/c/me', async ({ res, customer }) => send(res, 200, { customer: customer ? publicCustomer(customer) : null }));
  route('PUT', '/api/c/me', async ({ res, customer, body }) => { customerOnly(customer); updateProfile(db, customer, body); send(res, 200, { customer: publicCustomer(db.prepare('SELECT * FROM customers WHERE id = ?').get(customer.id)) }); });
  route('POST', '/api/c/password', async ({ res, customer, body }) => { customerOnly(customer); changeCustomerPassword(db, customer.id, body.old_password, body.new_password); send(res, 200, { ok: true }); });
  route('GET', '/api/c/orders', async ({ res, customer }) => { customerOnly(customer); send(res, 200, { orders: myOrders(db, customer) }); });
  route('POST', '/api/c/orders', async ({ res, customer, body }) => {
    customerOnly(customer);
    const result = publish(placeOrder(db, customer, body));
    send(res, result.duplicate ? 200 : 201, { order: publicOrder(db, result.order), duplicate: result.duplicate });
  });
  route('GET', '/api/c/orders/:id/receipt', async ({ res, customer, params }) => {
    customerOnly(customer);
    myOrder(db, customer, Number(params.id)); // refuses anyone else's order
    send(res, 200, receiptText(db, Number(params.id)), { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename="receipt-${Number(params.id)}.txt"` });
  });
  route('GET', '/api/c/orders/:id', async ({ res, customer, params }) => { customerOnly(customer); send(res, 200, myOrder(db, customer, Number(params.id))); });
  route('POST', '/api/c/orders/:id/cancel', async ({ res, customer, params }) => {
    customerOnly(customer);
    const out = publish(cancelMine(db, customer, Number(params.id)));
    send(res, 200, { order: publicOrder(db, out.order) });
  });
  route('GET', '/api/c/orders/:id/reorder', async ({ res, customer, params }) => { customerOnly(customer); send(res, 200, reorderDraft(db, customer, Number(params.id))); });
  route('POST', '/api/c/orders/:id/pay', async ({ req, res, customer, body, params }) => {
    customerOnly(customer);
    const order = getOrder(db, Number(params.id));
    if (!order || order.customer_id !== customer.id) throw notFound('That order does not exist.');
    const out = await startPayment(db, order, body.amount_cents, { returnUrl: body.return_url });
    if (out.events) publish(out);
    send(res, 200, out.status === 'paid' ? { status: 'paid', order: publicOrder(db, out.order) } : out);
  });
  route('POST', '/api/stripe/webhook', async ({ res, raw, req }) => {
    if (payMode(db) !== 'stripe' || !verifyStripeSignature(raw, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET)) throw new AppError(400, 'Not accepted.');
    const out = recordStripeEvent(db, JSON.parse(raw));
    if (out) publish(out);
    send(res, 200, { received: true });
  });
  route('GET', '/api/c/loyalty', async ({ res, customer }) => { customerOnly(customer); send(res, 200, loyaltyView(db, customer)); });
  route('POST', '/api/c/loyalty/preview', async ({ res, customer, body }) => {
    customerOnly(customer);
    const have = customer.verified ? customer.points : 0;
    send(res, 200, rewardFor(db, Math.min(have, Number(body.points) || have)));
  });
  route('GET', '/api/c/notifications', async ({ res, customer, query }) => { customerOnly(customer); send(res, 200, { notifications: myNotifications(db, customer, { markRead: query.get('read') === '1' }) }); });

  route('GET', '/api/c/cake-requests', async ({ res, customer }) => { customerOnly(customer); send(res, 200, { requests: listRequests(db, { customerId: customer.id }) }); });
  route('POST', '/api/c/cake-requests', async ({ res, customer, body }) => {
    customerOnly(customer);
    const id = createCakeRequest(db, body, customer);
    for (const [n, data] of (Array.isArray(body.photos) ? body.photos.slice(0, 4) : []).entries()) addRequestPhoto(db, id, await savePhoto(`req-${id}-${n}.jpg`, data));
    publish({ events: [{ type: 'cake-request', request_id: id }] });
    send(res, 201, { request: getRequest(db, id) });
  });
  const mine = (customer, id) => {
    const r = getRequest(db, id);
    if (!r || r.customer_id !== customer.id) throw notFound('No such request.');
    return r;
  };
  route('GET', '/api/c/cake-requests/:id', async ({ res, customer, params }) => { customerOnly(customer); send(res, 200, { request: mine(customer, Number(params.id)) }); });
  route('GET', '/api/c/cake-requests/:id/photos/:file', async ({ res, customer, params }) => { customerOnly(customer); mine(customer, Number(params.id)); await sendPhoto(res, params.file); });
  route('POST', '/api/c/cake-requests/:id/accept', async ({ res, customer, params }) => {
    customerOnly(customer);
    mine(customer, Number(params.id));
    const out = acceptRequest(db, onlineEmployee(db), Number(params.id), { by: 'customer' });
    publish(out);
    send(res, 200, { request: out.request, order: out.order ? publicOrder(db, out.order) : null });
  });
  route('POST', '/api/c/cake-requests/:id/decline', async ({ res, customer, params }) => {
    customerOnly(customer);
    mine(customer, Number(params.id));
    send(res, 200, { request: declineRequest(db, null, Number(params.id), 'Declined by the customer') });
  });

  return { runRestock: () => runRestock(db), runBirthdays: () => runBirthdays(db), runReminders: () => runReminders(db), generate: () => generateStanding(db, { days: 14 }) };
}
