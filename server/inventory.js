import { getSettings } from './db.js';
import { bad, notFound, clean, localNow, localDate } from './util.js';

const now = (db) => localNow(getSettings(db).timezone);

// ----- ingredient and supply stock -----

export function listInventory(db) {
  return db.prepare('SELECT * FROM inventory_items ORDER BY active DESC, section, name').all()
    .map((r) => ({ ...r, active: !!r.active, low: !!r.active && r.low_at > 0 && r.on_hand <= r.low_at }));
}

export function saveInventoryItem(db, actor, id, input) {
  const existing = id ? db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(id) : null;
  if (id && !existing) throw notFound('No such item.');
  const name = clean(input.name ?? existing?.name ?? '', 100);
  if (!name) throw bad('Enter a name.', { name: 'Enter a name.' });
  const num = (v, fallback) => (v === undefined ? fallback : Number(v));
  const onHand = num(input.on_hand, existing?.on_hand ?? 0), lowAt = num(input.low_at, existing?.low_at ?? 0), cost = num(input.cost_cents, existing?.cost_cents ?? 0);
  if (![onHand, lowAt, cost].every((n) => Number.isFinite(n) && n >= 0 && n < 1e9)) throw bad('Use numbers that are zero or more.', { on_hand: 'Use a number.' });
  const row = [name, clean(input.unit ?? existing?.unit ?? 'each', 20) || 'each', clean(input.section ?? existing?.section ?? '', 40), onHand, lowAt, clean(input.supplier ?? existing?.supplier ?? '', 80), Math.round(cost), input.active === undefined ? (existing?.active ?? 1) : (input.active ? 1 : 0)];
  if (existing) {
    db.prepare('UPDATE inventory_items SET name=?, unit=?, section=?, on_hand=?, low_at=?, supplier=?, cost_cents=?, active=? WHERE id=?').run(...row, existing.id);
    if (onHand !== existing.on_hand) db.prepare('INSERT INTO inventory_log(item_id, change, reason, by_name, at) VALUES (?, ?, ?, ?, ?)').run(existing.id, onHand - existing.on_hand, 'Count corrected', actor?.name || '', now(db));
    return existing.id;
  }
  const newId = Number(db.prepare('INSERT INTO inventory_items(name, unit, section, on_hand, low_at, supplier, cost_cents, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...row).lastInsertRowid);
  if (onHand) db.prepare('INSERT INTO inventory_log(item_id, change, reason, by_name, at) VALUES (?, ?, ?, ?, ?)').run(newId, onHand, 'Starting count', actor?.name || '', now(db));
  return newId;
}

// change > 0 for a delivery, < 0 for use or waste
export function adjustInventory(db, actor, id, change, reason) {
  const item = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(id);
  if (!item) throw notFound('No such item.');
  const n = Number(change);
  if (!Number.isFinite(n) || n === 0 || Math.abs(n) > 1e7) throw bad('Enter how much came in or went out.', { change: 'Enter an amount.' });
  if (item.on_hand + n < 0) throw bad(`Only ${item.on_hand} ${item.unit} on hand.`, { change: 'More than we have.' });
  db.prepare('UPDATE inventory_items SET on_hand = on_hand + ? WHERE id = ?').run(n, id);
  db.prepare('INSERT INTO inventory_log(item_id, change, reason, by_name, at) VALUES (?, ?, ?, ?, ?)').run(id, n, clean(reason, 120) || (n > 0 ? 'Delivery' : 'Used'), actor?.name || '', now(db));
  return db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(id);
}

export function inventoryLog(db, id) {
  return db.prepare('SELECT * FROM inventory_log WHERE item_id = ? ORDER BY id DESC LIMIT 50').all(id);
}

export function lowStock(db) {
  return db.prepare('SELECT id, name, unit, on_hand, low_at FROM inventory_items WHERE active = 1 AND low_at > 0 AND on_hand <= low_at ORDER BY name').all();
}

// ----- how many of a product are left on a day (set a limit and the app stops taking orders at zero) -----

export function soldOnDay(db, productId, day, exceptOrderId = 0) {
  return db.prepare(`SELECT COALESCE(SUM(i.qty), 0) AS n FROM order_items i JOIN orders o ON o.id = i.order_id
                     WHERE i.product_id = ? AND substr(o.pickup_at, 1, 10) = ? AND o.status != 'canceled' AND o.id != ?`).get(productId, day, exceptOrderId).n;
}

export function availability(db, day) {
  const out = {};
  for (const p of db.prepare('SELECT id, daily_limit FROM products WHERE active = 1 AND daily_limit > 0').all()) {
    const sold = soldOnDay(db, p.id, day);
    out[p.id] = { limit: p.daily_limit, sold, left: Math.max(0, p.daily_limit - sold) };
  }
  return out;
}

export const today = (db) => localDate(now(db));

// ----- recipes: what one of a product uses, so stock goes down by itself and the cost of a product is known -----

export function getRecipe(db, productId) {
  return db.prepare(`SELECT r.item_id, r.qty, i.name, i.unit, i.cost_cents FROM recipe_lines r JOIN inventory_items i ON i.id = r.item_id WHERE r.product_id = ? ORDER BY i.name`).all(productId);
}

export function setRecipe(db, productId, lines) {
  if (!db.prepare('SELECT 1 FROM products WHERE id = ?').get(productId)) throw notFound('No such product.');
  if (!Array.isArray(lines)) throw bad('Send the list of ingredients.');
  const clean_ = [];
  for (const [index, l] of lines.entries()) {
    const item = db.prepare('SELECT id FROM inventory_items WHERE id = ?').get(Number(l?.item_id));
    const qty = Number(l?.qty);
    if (!item || !Number.isFinite(qty) || qty <= 0 || qty > 1e6) throw bad('Check the ingredients.', { [`lines.${index}`]: 'Choose an item and an amount above zero.' });
    clean_.push([item.id, qty]);
  }
  db.prepare('DELETE FROM recipe_lines WHERE product_id = ?').run(productId);
  for (const [item, qty] of clean_) db.prepare('INSERT OR REPLACE INTO recipe_lines(product_id, item_id, qty) VALUES (?, ?, ?)').run(productId, item, qty);
}

export function productCostCents(db, productId) {
  return Math.round(getRecipe(db, productId).reduce((s, r) => s + r.qty * r.cost_cents, 0));
}

// Makes the stock match the order: an order that is not canceled uses its recipes once. Safe to call after every change.
export function syncStock(db, orderId) {
  const order = db.prepare('SELECT daily_number, status FROM orders WHERE id = ?').get(orderId);
  if (!order) return;
  const want = new Map();
  if (order.status !== 'canceled') {
    for (const r of db.prepare(`SELECT r.item_id, SUM(r.qty * i.qty) AS used FROM order_items i JOIN recipe_lines r ON r.product_id = i.product_id WHERE i.order_id = ? GROUP BY r.item_id`).all(orderId)) want.set(r.item_id, r.used);
  }
  const have = new Map(db.prepare('SELECT item_id, qty FROM stock_usage WHERE order_id = ?').all(orderId).map((r) => [r.item_id, r.qty]));
  const stamp = now(db);
  for (const id of new Set([...want.keys(), ...have.keys()])) {
    const delta = (want.get(id) || 0) - (have.get(id) || 0);
    if (Math.abs(delta) < 1e-9) continue;
    db.prepare('UPDATE inventory_items SET on_hand = on_hand - ? WHERE id = ?').run(delta, id);
    db.prepare('INSERT INTO inventory_log(item_id, change, reason, by_name, at) VALUES (?, ?, ?, ?, ?)').run(id, -delta, delta > 0 ? `Used for order #${order.daily_number}` : `Returned: order #${order.daily_number} changed`, 'Automatic', stamp);
    if (want.has(id)) db.prepare('INSERT OR REPLACE INTO stock_usage(order_id, item_id, qty) VALUES (?, ?, ?)').run(orderId, id, want.get(id));
    else db.prepare('DELETE FROM stock_usage WHERE order_id = ? AND item_id = ?').run(orderId, id);
  }
}

// What to buy: everything at or under its low line, grouped by supplier, with enough to get back to twice the low line.
export function reorderList(db) {
  const rows = db.prepare('SELECT id, name, unit, supplier, on_hand, low_at, cost_cents FROM inventory_items WHERE active = 1 AND low_at > 0 AND on_hand <= low_at ORDER BY supplier, name').all()
    .map((r) => ({ ...r, suggest: Math.max(1, Math.ceil(r.low_at * 2 - r.on_hand)), estimate_cents: Math.round(Math.max(1, Math.ceil(r.low_at * 2 - r.on_hand)) * r.cost_cents) }));
  const groups = new Map();
  for (const r of rows) { const key = r.supplier || 'No supplier'; groups.set(key, [...(groups.get(key) || []), r]); }
  return { suppliers: [...groups].map(([supplier, items]) => ({ supplier, items, estimate_cents: items.reduce((s, i) => s + i.estimate_cents, 0) })) };
}

// ----- team checklists and shifts -----

const weekdayOf = (day) => new Date(day + 'T12:00:00Z').getUTCDay();

export function checklistFor(db, day) {
  const items = db.prepare('SELECT * FROM checklist_items WHERE active = 1 ORDER BY list, sort, id').all().filter((i) => JSON.parse(i.weekdays).includes(weekdayOf(day)));
  const done = new Map(db.prepare('SELECT item_id, by_name, at FROM checklist_done WHERE day = ?').all(day).map((d) => [d.item_id, d]));
  const lists = new Map();
  for (const i of items) lists.set(i.list, [...(lists.get(i.list) || []), { id: i.id, title: i.title, done: done.has(i.id), by: done.get(i.id)?.by_name || '', at: done.get(i.id)?.at || '' }]);
  return { day, lists: [...lists].map(([name, rows]) => ({ name, items: rows })), left: items.filter((i) => !done.has(i.id)).length };
}

export function saveChecklistItem(db, id, input) {
  const title = clean(input.title ?? '', 120);
  if (!title) throw bad('Write the task.', { title: 'Write the task.' });
  const weekdays = Array.isArray(input.weekdays) && input.weekdays.length && input.weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ? input.weekdays : [0, 1, 2, 3, 4, 5, 6];
  const list = clean(input.list || 'Opening', 40);
  if (id) {
    if (!db.prepare('SELECT 1 FROM checklist_items WHERE id = ?').get(id)) throw notFound('No such task.');
    db.prepare('UPDATE checklist_items SET title = ?, list = ?, weekdays = ?, active = ? WHERE id = ?').run(title, list, JSON.stringify(weekdays), input.active === false ? 0 : 1, id);
    return id;
  }
  return Number(db.prepare('INSERT INTO checklist_items(title, list, weekdays, sort) VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM checklist_items))').run(title, list, JSON.stringify(weekdays)).lastInsertRowid);
}

export function setChecklistDone(db, actor, id, day, done) {
  if (!db.prepare('SELECT 1 FROM checklist_items WHERE id = ?').get(id)) throw notFound('No such task.');
  if (done) db.prepare('INSERT OR REPLACE INTO checklist_done(item_id, day, by_name, at) VALUES (?, ?, ?, ?)').run(id, day, actor?.name || '', now(db));
  else db.prepare('DELETE FROM checklist_done WHERE item_id = ? AND day = ?').run(id, day);
}

export function shiftsFor(db, from, days) {
  const to = new Date(Date.parse(from + 'T12:00:00Z') + (days - 1) * 86400000).toISOString().slice(0, 10);
  return db.prepare('SELECT s.id, s.employee_id, e.name AS employee, s.day, s.start_time, s.end_time, s.note FROM shifts s JOIN employees e ON e.id = s.employee_id WHERE s.day BETWEEN ? AND ? ORDER BY s.day, s.start_time, e.name').all(from, to);
}

export function saveShift(db, input) {
  const emp = db.prepare("SELECT id FROM employees WHERE id = ? AND active = 1 AND username NOT IN ('online')").get(Number(input.employee_id));
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  const fields = {};
  if (!emp) fields.employee_id = 'Choose a person.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day || '')) fields.day = 'Choose the day.';
  if (!time.test(input.start_time || '')) fields.start_time = 'Choose the start.';
  if (!time.test(input.end_time || '')) fields.end_time = 'Choose the end.';
  else if (time.test(input.start_time || '') && input.end_time <= input.start_time) fields.end_time = 'The end must be after the start.';
  if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
  const clash = db.prepare('SELECT 1 FROM shifts WHERE employee_id = ? AND day = ? AND start_time < ? AND end_time > ?').get(emp.id, input.day, input.end_time, input.start_time);
  if (clash) throw bad('That person already works then.', { start_time: 'That person already works then.' });
  return Number(db.prepare('INSERT INTO shifts(employee_id, day, start_time, end_time, note) VALUES (?, ?, ?, ?, ?)').run(emp.id, input.day, input.start_time, input.end_time, clean(input.note || '', 120)).lastInsertRowid);
}

export function removeShift(db, id) {
  if (!db.prepare('SELECT 1 FROM shifts WHERE id = ?').get(id)) throw notFound('No such shift.');
  db.prepare('DELETE FROM shifts WHERE id = ?').run(id);
}
