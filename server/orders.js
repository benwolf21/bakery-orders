import { createHash } from 'node:crypto';
import { tx, getSettings } from './db.js';
import { AppError, bad, conflict, forbidden, notFound, clean, cleanBlock, isIsoMinute, localNow, localDate, addDays, money } from './util.js';
import { can } from './auth.js';
import { DISCOUNTS } from './menu.js';
import { syncStock } from './inventory.js';
import { customerForOrder, phoneKey, phoneSearchDigits, loyaltyRules, rewardFor, settleLoyalty, notify, earnedText, customerFlags } from './customers.js';

const ACTIVE_TASK = ['new', 'acknowledged', 'preparing', 'ready'];

export function paymentStatus(order) {
  if (order.paid_cents <= 0) return 'unpaid';
  return order.paid_cents >= order.total_cents ? 'paid' : 'partial';
}

export function writeAudit(db, actor, orderId, action, detail = '', at = null) {
  const when = at || localNow(getSettings(db).timezone);
  db.prepare('INSERT INTO audit(order_id, actor_id, actor_name, action, detail, at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(orderId, actor?.id ?? null, actor?.name ?? 'System', action, detail, when);
}

function productMap(db) {
  const products = new Map();
  for (const row of db.prepare('SELECT * FROM products').all()) products.set(row.id, { ...row, departments: [] });
  for (const row of db.prepare(`SELECT pd.product_id, pd.department_id FROM product_departments pd
                                JOIN departments d ON d.id = pd.department_id WHERE d.active = 1`).all()) {
    products.get(row.product_id)?.departments.push(row.department_id);
  }
  return products;
}

function noPrecut(product, text) {
  if (product.can_precut || !/^pre-?cut\b/i.test(text)) return text;
  return text.replace(/^pre-?cut\b[,\s]*/i, '').trim();
}

export function orderPhoneError(phone, required) {
  if (!phone) return required ? 'Enter the customer phone number.' : null;
  const digits = phone.replace(/\D/g, '');
  return digits.length < 7 || digits.length > 15 ? 'That phone number does not look right.' : null;
}

export function normalizeOrderInput(db, input, { editing = false, existingProductIds = new Set(), orderId = 0 } = {}) {
  const settings = getSettings(db);
  const fields = {};
  const required = new Set(settings.required_fields || []);

  const customer_name = clean(input.customer_name, 120);
  if (required.has('customer_name') && !customer_name) fields.customer_name = 'Enter the customer name.';

  const rawPhone = clean(input.customer_phone, 40);
  const phoneError = orderPhoneError(rawPhone, required.has('customer_phone'));
  if (phoneError) fields.customer_phone = phoneError;

  const pickup_at = clean(input.pickup_at, 16);
  if (!isIsoMinute(pickup_at)) fields.pickup_at = 'Choose the pickup date and time.';
  else {
    const day = new Date(pickup_at.slice(0, 10) + 'T12:00:00Z').getUTCDay();
    const time = pickup_at.slice(11, 16);
    const [opens, closes] = settings.hours?.[day] ?? [settings.pickup_start, settings.pickup_end];
    if ((settings.closed_weekdays || []).includes(day)) fields.pickup_at = 'The bakery is closed that day.';
    else if (time < opens || time > closes) fields.pickup_at = `Pickups that day are between ${opens} and ${closes}.`;
    else if (!editing && pickup_at < localNow(settings.timezone).slice(0, 16)) fields.pickup_at = 'That pickup time has already passed.';
  }

  const items = Array.isArray(input.items) ? input.items : [];
  const products = productMap(db);
  const normalizedItems = [];
  items.forEach((item, index) => {
    const product = products.get(Number(item?.product_id));
    const qty = Number(item?.qty);
    if (!product || (!product.active && !existingProductIds.has(product.id))) fields[`items.${index}`] = 'Choose a product from the list.';
    else if (!Number.isInteger(qty) || qty < 1 || qty > 999) fields[`items.${index}`] = `${product.name}: enter a quantity from 1 to 999.`;
    else if (!product.departments.length) fields[`items.${index}`] = `${product.name} is not assigned to a section yet. Ask the owner to fix this.`;
    else if (product.open_price) {
      const unit = Number(item?.price_cents);
      if (!Number.isInteger(unit) || unit < 1 || unit > 1_000_000) fields[`items.${index}`] = `${product.name}: type the price that was quoted.`;
      else normalizedItems.push({ product, qty, instructions: noPrecut(product, cleanBlock(item.instructions, 500)), unit });
    } else normalizedItems.push({ product, qty, instructions: noPrecut(product, cleanBlock(item.instructions, 500)), unit: product.price_cents });
  });
  if (!items.length) fields.items = 'Add at least one product.';
  if (isIsoMinute(pickup_at) && !fields.pickup_at && settings.kitchen_closes && pickup_at.slice(11, 16) > settings.kitchen_closes) {
    const kitchen = db.prepare("SELECT id FROM departments WHERE slug = 'kitchen'").get()?.id;
    if (kitchen && normalizedItems.some((i) => i.product.departments.includes(kitchen) && !i.product.category.startsWith('Catering'))) {
      const [hh, mm] = settings.kitchen_closes.split(':').map(Number);
      fields.pickup_at = `The café kitchen closes at ${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}. Choose an earlier pickup for kitchen food.`;
    }
  }

  const notes = cleanBlock(input.notes, 1000);
  const subtotal = normalizedItems.reduce((sum, i) => sum + i.unit * i.qty, 0);
  const discount_percent = input.discount_percent == null ? (editing ? (input._existing_discount ?? 0) : 0) : Number(input.discount_percent);
  if (!DISCOUNTS.includes(discount_percent)) fields.discount_percent = 'Choose a discount from the list.';
  const delivery_address = cleanBlock(input.delivery_address, 300);
  const source = ['counter', 'uber_eats', 'doordash', 'app', 'standing', 'phone', 'cake_request'].includes(input.source) ? input.source : 'counter';
  const online = settings.online || {};

  // customer-side rules: only the online app is held to these, the counter can always override
  if (source === 'app' && !editing) {
    const today = localNow(settings.timezone).slice(0, 10);
    if (online.enabled === false) fields.items = 'Online ordering is paused. Please call the bakery.';
    if (isIsoMinute(pickup_at) && !fields.pickup_at) {
      const hoursAhead = (Date.parse(pickup_at + ':00Z') - Date.parse(localNow(settings.timezone).slice(0, 16) + ':00Z')) / 3600000;
      if (hoursAhead < (online.min_hours_ahead ?? 0)) fields.pickup_at = `Online orders need at least ${online.min_hours_ahead} hours notice. Choose a later time or call us.`;
      if ((online.blackout_dates || []).includes(pickup_at.slice(0, 10))) fields.pickup_at = 'We cannot take online orders for that day. Please call us.';
    }
    const cateringItems = normalizedItems.map((i, index) => ({ i, index })).filter(({ i }) => i.product.category.startsWith('Catering'));
    if (cateringItems.length && isIsoMinute(pickup_at)) {
      const subtotalCatering = cateringItems.reduce((sum, { i }) => sum + i.unit * i.qty, 0);
      const lead = online.catering_lead_days ?? 0, minimum = online.catering_min_cents ?? 0;
      if (pickup_at.slice(0, 10) < addDays(today, lead)) fields[`items.${cateringItems[0].index}`] = `Catering needs ${lead} days notice.`;
      else if (subtotalCatering < minimum) fields[`items.${cateringItems[0].index}`] = `Catering orders start at ${money(minimum)}.`;
    }
    if (online.slot_capacity > 0 && isIsoMinute(pickup_at) && !fields.pickup_at) {
      const bucket = (hhmm) => Math.floor((Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))) / 30);
      const same = db.prepare("SELECT pickup_at FROM orders WHERE source = 'app' AND status != 'canceled' AND substr(pickup_at, 1, 10) = ?").all(pickup_at.slice(0, 10)).filter((r) => bucket(r.pickup_at.slice(11, 16)) === bucket(pickup_at.slice(11, 16))).length;
      if (same >= online.slot_capacity) fields.pickup_at = 'That time is full. Please choose another time.';
    }
    for (const [index, item] of normalizedItems.entries()) {
      if (item.product.online === 0) fields[`items.${index}`] = `${item.product.name} is not sold online. Please call us.`;
      else if (isIsoMinute(pickup_at) && ((item.product.available_from && pickup_at.slice(0, 10) < item.product.available_from) || (item.product.available_until && pickup_at.slice(0, 10) > item.product.available_until))) fields[`items.${index}`] = `${item.product.name} is only available ${item.product.available_from ? 'from ' + item.product.available_from + ' ' : ''}${item.product.available_until ? 'until ' + item.product.available_until : ''}.`.trim();
      else if (item.product.lead_days > 0 && isIsoMinute(pickup_at) && pickup_at.slice(0, 10) < addDays(today, item.product.lead_days)) fields[`items.${index}`] = `${item.product.name} needs ${item.product.lead_days} days notice.`;
      else if (item.product.lead_days > 0 && item.product.cutoff_time && isIsoMinute(pickup_at) && pickup_at.slice(0, 10) === addDays(today, item.product.lead_days) && localNow(settings.timezone).slice(11, 16) > item.product.cutoff_time) fields[`items.${index}`] = `${item.product.name} must be ordered by ${item.product.cutoff_time} ${item.product.lead_days === 1 ? 'the day before' : item.product.lead_days + ' days before'}.`;
    }
  }
  if (((source === 'app' && !editing) || input.enforce_limits === true) && isIsoMinute(pickup_at)) {
    const day = pickup_at.slice(0, 10);
    for (const [index, item] of normalizedItems.entries()) {
      if (item.product.daily_limit > 0) {
        const sold = db.prepare(`SELECT COALESCE(SUM(i.qty), 0) AS n FROM order_items i JOIN orders o ON o.id = i.order_id
                                 WHERE i.product_id = ? AND substr(o.pickup_at, 1, 10) = ? AND o.status != 'canceled' AND o.id != ?`).get(item.product.id, day, orderId).n;
        const left = Math.max(0, item.product.daily_limit - sold);
        if (item.qty > left) fields[`items.${index}`] = left ? `Only ${left} ${item.product.name} left for that day.` : `${item.product.name} is sold out for that day.`;
      }
    }
  }
  let delivery_fee_cents = editing ? (input._existing_fee ?? 0) : 0;
  if (!editing && delivery_address) {
    if (source === 'app') {
      if (online.delivery_enabled === false) fields.delivery_address = 'We do not deliver online orders right now. Choose pick up.';
      else if (subtotal < (online.delivery_min_cents || 0)) fields.delivery_address = `Delivery needs an order of at least ${money(online.delivery_min_cents)}.`;
      else delivery_fee_cents = online.delivery_fee_cents || 0;
    } else delivery_fee_cents = Math.max(0, Math.min(100000, Number(input.delivery_fee_cents) || 0));
  }
  // loyalty reward (counter or app): spend whole rewards from the customer's points
  let credit_cents = editing ? (input._existing_credit ?? 0) : 0, points_used = editing ? (input._existing_points ?? 0) : 0;
  if (!editing && Number(input.redeem_points) > 0) {
    const key = phoneKey(rawPhone);
    const person = key ? db.prepare('SELECT points, verified FROM customers WHERE phone_key = ?').get(key) : null;
    const rules = loyaltyRules(db);
    if (!rules.enabled || !person) fields.redeem_points = 'No points to use for this phone number.';
    else if (!person.verified) fields.redeem_points = 'Points can be used once the bakery confirms your account. Ask at the counter.';
    else {
      const reward = rewardFor(db, Math.min(person.points, Number(input.redeem_points)));
      if (!reward.steps) fields.redeem_points = `Rewards start at ${rules.redeem_points} points.`;
      else { points_used = reward.points; credit_cents = reward.cents; }
    }
  }
  const afterDiscount = Math.round(subtotal * (100 - (DISCOUNTS.includes(discount_percent) ? discount_percent : 0)) / 100);
  if (credit_cents > afterDiscount) {
    const rules = loyaltyRules(db);
    const steps = Math.floor(afterDiscount / rules.redeem_cents);
    credit_cents = steps * rules.redeem_cents; points_used = steps * rules.redeem_points;
  }
  const total = afterDiscount - credit_cents + delivery_fee_cents;
  const hasCateringItem = normalizedItems.some((i) => i.product.category.startsWith('Catering'));
  const kind = ['regular', 'custom_cake', 'wedding', 'catering', 'event'].includes(input.kind) ? input.kind : (normalizedItems.some((i) => i.product.open_price) ? 'custom_cake' : (hasCateringItem ? 'catering' : 'regular'));

  let paid_cents = 0, payment_method = clean(input.payment_method, 40);
  if (!editing) {
    const status = input.payment_status;
    if (!['unpaid', 'partial', 'paid'].includes(status)) fields.payment_status = 'Choose unpaid, partially paid or paid.';
    else if (status === 'unpaid') paid_cents = 0;
    else if (status === 'paid') {
      paid_cents = total;
      if (input.paid_cents != null && Number(input.paid_cents) !== total) fields.paid_cents = `Paid in full means ${money(total)}.`;
    } else {
      paid_cents = Number(input.paid_cents);
      if (!Number.isInteger(paid_cents) || paid_cents <= 0 || paid_cents >= total) fields.paid_cents = `Enter the amount paid so far (more than $0.00 and less than ${money(total)}).`;
    }
  }

  if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
  const depositPercent = ['custom_cake', 'wedding', 'catering', 'event'].includes(kind) ? (Number(settings.cake_deposit_percent) || 0) : 0;
  const deposit_cents = editing ? (input._existing_deposit ?? 0) : Math.round(total * depositPercent / 100);
  return { customer_name, customer_phone: rawPhone, pickup_at, notes, delivery_address, discount_percent, subtotal, items: normalizedItems, total, paid_cents, payment_method, source, external_ref: clean(input.external_ref, 60), kind, credit_cents, points_used, delivery_fee_cents, deposit_cents, standing_id: Number(input.standing_id) || null };
}

function ticketHash(items, pickup_at, notes) {
  const rows = items.map((i) => `${i.name}|${i.qty}|${i.instructions}`).sort();
  return createHash('sha1').update(JSON.stringify({ pickup_at, notes, rows })).digest('hex');
}

function nextDaily(db, day, exceptId = 0) {
  const row = db.prepare('SELECT MAX(daily_number) AS n FROM orders WHERE substr(pickup_at, 1, 10) = ? AND id != ?').get(day, exceptId);
  return (row.n || 0) + 1;
}

function nextNumber(db) {
  const row = db.prepare('SELECT MAX(number) AS n FROM orders').get();
  return (row.n || 99) + 1;
}

function insertItemsAndTasks(db, orderId, normalized, now, existingTasks = new Map()) {
  const events = [];
  const insertItem = db.prepare('INSERT INTO order_items(order_id, product_id, name, qty, unit_price_cents, instructions) VALUES (?, ?, ?, ?, ?, ?)');
  const byDepartment = new Map();
  for (const item of normalized.items) {
    const id = Number(insertItem.run(orderId, item.product.id, item.product.name, item.qty, item.unit, item.instructions).lastInsertRowid);
    for (const departmentId of item.product.departments) {
      if (!byDepartment.has(departmentId)) byDepartment.set(departmentId, []);
      byDepartment.get(departmentId).push({ id, name: item.product.name, qty: item.qty, instructions: item.instructions });
    }
  }
  const linkItem = db.prepare('INSERT OR IGNORE INTO task_items(task_id, item_id) VALUES (?, ?)');
  const affected = [];
  for (const [departmentId, items] of byDepartment) {
    const hash = ticketHash(items, normalized.pickup_at, normalized.notes);
    const existing = existingTasks.get(departmentId);
    let taskId;
    if (!existing) {
      taskId = Number(db.prepare(`INSERT INTO tasks(order_id, department_id, status, modified, ticket_hash, created_at, waiting_since, updated_at)
                                  VALUES (?, ?, 'acknowledged', 0, ?, ?, ?, ?)`).run(orderId, departmentId, hash, now, now, now).lastInsertRowid);
      affected.push({ department_id: departmentId, change: 'new' });
    } else {
      taskId = existing.id;
      if (existing.status === 'canceled') {
        db.prepare(`UPDATE tasks SET status='acknowledged', modified=1, ticket_hash=?, waiting_since=?, ready_at=NULL, updated_at=? WHERE id=?`).run(hash, now, now, taskId);
        affected.push({ department_id: departmentId, change: 'new' });
      } else if (existing.ticket_hash !== hash) {
        db.prepare(`UPDATE tasks SET status='acknowledged', modified=1, ticket_hash=?, waiting_since=?, ready_at=NULL, updated_at=? WHERE id=?`).run(hash, now, now, taskId);
        affected.push({ department_id: departmentId, change: 'modified' });
      }
    }
    for (const item of items) linkItem.run(taskId, item.id);
  }
  for (const [departmentId, task] of existingTasks) {
    if (!byDepartment.has(departmentId) && task.status !== 'canceled') {
      db.prepare(`UPDATE tasks SET status='canceled', modified=1, updated_at=? WHERE id=?`).run(now, task.id);
      affected.push({ department_id: departmentId, change: 'removed' });
    }
  }
  return affected;
}

function refreshOrderStatus(db, orderId, now) {
  const order = db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId);
  if (!order || order.status === 'collected' || order.status === 'canceled') return null;
  const tasks = db.prepare(`SELECT status FROM tasks WHERE order_id = ? AND status != 'canceled'`).all(orderId);
  const allReady = tasks.length > 0 && tasks.every((t) => t.status === 'ready');
  const next = allReady ? 'ready' : 'open';
  if (next === order.status) return null;
  db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(next, now, orderId);
  return next;
}

function describeChanges(before, after) {
  const lines = [];
  if (before.customer_name !== after.customer_name) lines.push(`Customer: ${before.customer_name || '(none)'} → ${after.customer_name || '(none)'}`);
  if (before.customer_phone !== after.customer_phone) lines.push(`Phone: ${before.customer_phone || '(none)'} → ${after.customer_phone || '(none)'}`);
  if (before.pickup_at !== after.pickup_at) lines.push(`Pickup: ${before.pickup_at.replace('T', ' ')} → ${after.pickup_at.replace('T', ' ')}`);
  if (before.notes !== after.notes) lines.push('Order notes changed');
  if ((before.discount_percent || 0) !== (after.discount_percent || 0)) lines.push(`Discount ${before.discount_percent || 0}% → ${after.discount_percent || 0}%`);
  if ((before.delivery_address || '') !== (after.delivery_address || '')) lines.push(after.delivery_address ? `Delivery to ${after.delivery_address}` : 'Changed from delivery to pickup');
  const was = new Map(before.items.map((i) => [`${i.name}|${i.instructions}`, { qty: i.qty, unit: i.unit_price_cents }]));
  const now = new Map(after.items.map((i) => [`${i.product.name}|${i.instructions}`, { qty: i.qty, unit: i.unit }]));
  for (const [key, { qty, unit }] of now) {
    const [name, note] = key.split('|');
    if (!was.has(key)) lines.push(`Added ${qty} × ${name}${note ? ` (${note})` : ''}`);
    else {
      if (was.get(key).qty !== qty) lines.push(`${name}: ${was.get(key).qty} → ${qty}`);
      if (was.get(key).unit !== unit) lines.push(`${name} price: ${money(was.get(key).unit)} → ${money(unit)}`);
    }
  }
  for (const [key, { qty }] of was) {
    const [name, note] = key.split('|');
    if (!now.has(key)) lines.push(`Removed ${qty} × ${name}${note ? ` (${note})` : ''}`);
  }
  return lines;
}

export function getOrder(db, id, { withAudit = false } = {}) {
  const order = db.prepare(`SELECT o.*, e.name AS taken_by_name FROM orders o JOIN employees e ON e.id = o.taken_by WHERE o.id = ?`).get(id);
  if (!order) return null;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(id);
  const tasks = db.prepare(`SELECT t.*, d.name AS department_name, d.slug AS department_slug FROM tasks t
                            JOIN departments d ON d.id = t.department_id WHERE t.order_id = ? ORDER BY d.sort, d.id`).all(id);
  const linkRows = db.prepare(`SELECT ti.task_id, ti.item_id FROM task_items ti JOIN tasks t ON t.id = ti.task_id WHERE t.order_id = ?`).all(id);
  const itemsById = new Map(items.map((i) => [i.id, i]));
  for (const task of tasks) {
    task.items = linkRows.filter((l) => l.task_id === task.id).map((l) => itemsById.get(l.item_id)).filter(Boolean);
    task.modified = !!task.modified;
  }
  const payments = db.prepare(`SELECT p.*, e.name AS recorded_by_name FROM payments p JOIN employees e ON e.id = p.recorded_by WHERE p.order_id = ? ORDER BY p.id`).all(id);
  const photos = db.prepare('SELECT file FROM order_photos WHERE order_id = ? ORDER BY id').all(id).map((p) => p.file);
  const lastChange = db.prepare("SELECT at, detail FROM audit WHERE order_id = ? AND action = 'order.modified' ORDER BY id DESC LIMIT 1").get(id) || null;
  const result = { ...order, items: items.map((i) => ({ ...i, made: !!i.made_at })), tasks, payments, photos, last_change: lastChange, removed_items: JSON.parse(order.removed_items || '[]'), payment_status: paymentStatus(order), balance_cents: order.total_cents - order.paid_cents, deposit_due_cents: Math.max(0, (order.deposit_cents || 0) - order.paid_cents), customer_flags: customerFlags(db, order.customer_id), driver_name: order.driver_id ? (db.prepare('SELECT name FROM employees WHERE id = ?').get(order.driver_id)?.name || '') : '' };
  if (withAudit) result.audit = db.prepare('SELECT * FROM audit WHERE order_id = ? ORDER BY id DESC').all(id);
  return result;
}

export function setOrderNote(db, actor, id, note) {
  return tx(db, () => {
    const existing = getOrder(db, id);
    if (!existing) throw notFound('That order does not exist.');
    const text = cleanBlock(note, 500);
    db.prepare('UPDATE orders SET notes = ?, updated_at = ? WHERE id = ?').run(text, localNow(getSettings(db).timezone), id);
    writeAudit(db, actor, id, 'order.noted', text ? `Note: ${text}` : 'Note removed');
    return { order: getOrder(db, id), events: [{ type: 'order-touched', order_id: id, number: existing.daily_number }] };
  });
}

export function setItemMade(db, actor, itemId, made) {
  return tx(db, () => {
    const item = db.prepare('SELECT id, order_id, name FROM order_items WHERE id = ?').get(itemId);
    if (!item) throw notFound('That item does not exist.');
    const now = localNow(getSettings(db).timezone);
    db.prepare('UPDATE order_items SET made_at = ? WHERE id = ?').run(made ? now : '', itemId);
    return { item: { id: itemId, made: !!made }, events: [{ type: 'order-touched', order_id: item.order_id }] };
  });
}

export function addOrderPhoto(db, actor, orderId, file) {
  return tx(db, () => {
    if (!getOrder(db, orderId)) throw notFound('That order does not exist.');
    const custom = db.prepare('SELECT 1 FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = ? AND p.open_price = 1').get(orderId);
    if (!custom) throw bad('Photos are only for custom cakes.');
    db.prepare('INSERT INTO order_photos(order_id, file, created_at) VALUES (?, ?, ?)').run(orderId, file, localNow(getSettings(db).timezone));
    writeAudit(db, actor, orderId, 'order.photo', 'Photo added');
    return { events: [{ type: 'order-touched', order_id: orderId }] };
  });
}

// Order snapshots retain the phone formatting used at the counter.
const flatPhone = "replace(replace(replace(replace(replace(replace(customer_phone, '-', ''), ' ', ''), '(', ''), ')', ''), '+', ''), '.', '')";

export function recentCustomers(db, q) {
  const text = clean(q, 80);
  if (text.length < 2) return [];
  const digits = phoneSearchDigits(text);
  const parts = ['instr(lower(customer_name), lower(?))'];
  const params = [text];
  if (digits.length >= 3) {
    parts.push(`instr(${flatPhone}, ?)`);
    params.push(digits);
  }
  return db.prepare(`SELECT customer_name AS name, customer_phone AS phone, MAX(created_at) AS last
    FROM orders WHERE customer_phone != '' AND (${parts.join(' OR ')})
    GROUP BY customer_phone, customer_name ORDER BY last DESC LIMIT 6`).all(...params);
}

function managerFor(db, input, taker) {
  const ids = [input.approver_id, taker?.id].map(Number).filter(Number.isInteger);
  for (const id of ids) {
    const e = db.prepare("SELECT id, name, role FROM employees WHERE id = ? AND active = 1 AND role IN ('owner', 'manager')").get(id);
    if (e) return e;
  }
  return null;
}

const customSignature = (rows) => rows.filter((r) => r.custom).map((r) => `${r.name}|${r.unit}|${r.qty}|${r.instructions || ''}`).sort().join(';');

export function approveOrder(db, actor, id, approverId) {
  return tx(db, () => {
    const order = getOrder(db, id);
    if (!order) throw notFound('That order does not exist.');
    const boss = db.prepare("SELECT id, name FROM employees WHERE id = ? AND active = 1 AND role IN ('owner', 'manager')").get(Number(approverId));
    if (!boss) throw forbidden('Only the owner or a manager can approve a custom cake. Pick your name at the top first.');
    if (order.approval === 'approved') return { order, events: [] };
    db.prepare("UPDATE orders SET approval = 'approved', approved_by = ?, updated_at = ? WHERE id = ?").run(boss.name, localNow(getSettings(db).timezone), id);
    writeAudit(db, actor, id, 'order.approved', `Approved by ${boss.name}`);
    return { order: getOrder(db, id), events: [{ type: 'order-created', order_id: id, number: order.daily_number, departments: order.tasks.filter((t) => t.status !== 'canceled').map((t) => t.department_id) }] };
  });
}

export function createOrder(db, actor, input) {
  return tx(db, () => {
    const token = clean(input.client_token, 80);
    if (token) {
      const existing = db.prepare('SELECT id FROM orders WHERE client_token = ?').get(token);
      if (existing) return { order: getOrder(db, existing.id), duplicate: true, events: [] };
    }
    const normalized = normalizeOrderInput(db, input);
    const settings = getSettings(db);
    const now = localNow(settings.timezone);
    const number = nextNumber(db);
    const named = Number.isInteger(Number(input.taken_by)) ? db.prepare("SELECT id, name, username, role FROM employees WHERE id = ? AND active = 1").get(Number(input.taken_by)) : null;
    const taker = named || actor;
    const customerId = customerForOrder(db, normalized.customer_name, normalized.customer_phone);
    const orderId = Number(db.prepare(`INSERT INTO orders(number, client_token, source, external_ref, customer_name, customer_phone, pickup_at, notes, delivery_address, discount_percent, total_cents, paid_cents, taken_by, created_at, updated_at, customer_id, kind, credit_cents, points_used, delivery_fee_cents, deposit_cents, standing_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(number, token || null, normalized.source, normalized.external_ref, normalized.customer_name, normalized.customer_phone,
      normalized.pickup_at, normalized.notes, normalized.delivery_address, normalized.discount_percent, normalized.total, normalized.paid_cents, taker.id, now, now, customerId, normalized.kind, normalized.credit_cents, normalized.points_used, normalized.delivery_fee_cents, normalized.deposit_cents, normalized.standing_id).lastInsertRowid);
    const daily = nextDaily(db, normalized.pickup_at.slice(0, 10));
    db.prepare('UPDATE orders SET daily_number = ? WHERE id = ?').run(daily, orderId);
    const affected = insertItemsAndTasks(db, orderId, normalized, now);
    const hasCustom = normalized.items.some((i) => i.product.open_price);
    const boss = hasCustom ? managerFor(db, input, taker) : null;
    const approval = hasCustom ? (boss ? 'approved' : 'pending') : '';
    if (approval) db.prepare('UPDATE orders SET approval = ?, approved_by = ? WHERE id = ?').run(approval, boss?.name || '', orderId);
    if (normalized.paid_cents > 0) {
      db.prepare('INSERT INTO payments(order_id, amount_cents, method, note, recorded_by, recorded_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(orderId, normalized.paid_cents, normalized.payment_method, 'Taken with the order', taker.id, now);
      writeAudit(db, taker, orderId, 'payment.recorded', `${money(normalized.paid_cents)} paid when the order was taken${normalized.payment_method ? ` (${normalized.payment_method})` : ''}`, now);
    }
    const lines = normalized.items.map((i) => `${i.qty} × ${i.product.name}`);
    writeAudit(db, taker, orderId, 'order.created', `Order #${daily} for ${normalized.customer_name || 'no name'}, pickup ${normalized.pickup_at.replace('T', ' ')}: ${lines.join(', ')}`, now);
    settleLoyalty(db, orderId);
    syncStock(db, orderId);
    if (normalized.source === 'app') notify(db, orderId, 'received');
    return { order: getOrder(db, orderId), duplicate: false, events: [{ type: 'order-created', order_id: orderId, number: daily, source: normalized.source, departments: approval === 'pending' ? [] : affected.map((a) => a.department_id) }] };
  });
}

function markReplacements(db, id, existing, normalized) {
  const key = (n, i) => `${n}|${i || ''}`;
  const family = (n) => (n.includes(', ') ? n.slice(0, n.lastIndexOf(', ')) : n);
  const oldByKey = new Map(existing.items.map((i) => [key(i.name, i.instructions), i]));
  const consumed = new Set();
  const fresh = [];
  for (const row of db.prepare('SELECT id, name, qty, instructions FROM order_items WHERE order_id = ? ORDER BY id').all(id)) {
    const old = oldByKey.get(key(row.name, row.instructions));
    if (old && !consumed.has(old.id)) {
      consumed.add(old.id);
      const same = old.qty === row.qty;
      db.prepare('UPDATE order_items SET was = ?, made_at = ? WHERE id = ?').run(same ? (old.was || '') : `${old.qty} × ${old.name}`, same ? (old.made_at || '') : '', row.id);
    } else fresh.push(row);
  }
  const leftover = existing.items.filter((o) => !consumed.has(o.id));
  for (const row of fresh) {
    const at = leftover.findIndex((o) => family(o.name) === family(row.name));
    if (at < 0) continue;
    const [old] = leftover.splice(at, 1);
    db.prepare('UPDATE order_items SET was = ? WHERE id = ?').run(`${old.qty} × ${old.name}${old.instructions ? ` (${old.instructions})` : ''}`, row.id);
  }
  const removed = (Array.isArray(existing.removed_items) ? existing.removed_items : JSON.parse(existing.removed_items || '[]')).concat(leftover.map((o) => `${o.qty} × ${o.name}`));
  const wasPickup = existing.pickup_at !== normalized.pickup_at ? existing.pickup_at : (existing.was_pickup || '');
  db.prepare('UPDATE orders SET removed_items = ?, was_pickup = ? WHERE id = ?').run(JSON.stringify(removed), wasPickup, id);
}

export function modifyOrder(db, actor, id, input) {
  return tx(db, () => {
    const existing = getOrder(db, id);
    if (!existing) throw notFound('That order does not exist.');
    if (existing.status === 'collected') throw conflict('This order was already picked up, so it cannot be changed.');
    if (existing.status === 'canceled') throw conflict('This order is canceled, so it cannot be changed.');
    if (Number(input.revision) !== existing.revision) throw conflict('Someone else changed this order while you were editing. Reload it and try again.');
    input._existing_discount = existing.discount_percent;
    input._existing_credit = existing.credit_cents; input._existing_points = existing.points_used; input._existing_fee = existing.delivery_fee_cents; input._existing_deposit = existing.deposit_cents;
    input.source = existing.source; input.kind = existing.kind;
    const normalized = normalizeOrderInput(db, input, { editing: true, orderId: id, existingProductIds: new Set(existing.items.map((i) => i.product_id)) });
    const settings = getSettings(db);
    const now = localNow(settings.timezone);
    const changes = describeChanges(existing, normalized);
    if (!changes.length) return { order: existing, changed: false, events: [] };
    const existingTasks = new Map(existing.tasks.map((t) => [t.department_id, t]));
    db.prepare('DELETE FROM order_items WHERE order_id = ?').run(id);
    db.prepare(`UPDATE orders SET customer_name=?, customer_phone=?, pickup_at=?, notes=?, delivery_address=?, discount_percent=?, total_cents=?, customer_id=?, revision=revision+1, updated_at=? WHERE id=?`)
      .run(normalized.customer_name, normalized.customer_phone, normalized.pickup_at, normalized.notes, normalized.delivery_address, normalized.discount_percent, normalized.total, customerForOrder(db, normalized.customer_name, normalized.customer_phone) ?? existing.customer_id ?? null, now, id);
    if (existing.pickup_at.slice(0, 10) !== normalized.pickup_at.slice(0, 10)) db.prepare('UPDATE orders SET daily_number = ? WHERE id = ?').run(nextDaily(db, normalized.pickup_at.slice(0, 10), id), id);
    const affected = insertItemsAndTasks(db, id, normalized, now, existingTasks);
    markReplacements(db, id, existing, normalized);
    const customIds = new Set(db.prepare('SELECT id FROM products WHERE open_price = 1').all().map((p) => p.id));
    const hasCustom = normalized.items.some((i) => i.product.open_price);
    let approval = '';
    let approvedBy = '';
    if (hasCustom) {
      const boss = managerFor(db, input, null);
      const changed = customSignature(existing.items.map((i) => ({ custom: customIds.has(i.product_id), name: i.name, unit: i.unit_price_cents, qty: i.qty, instructions: i.instructions }))) !== customSignature(normalized.items.map((i) => ({ custom: !!i.product.open_price, name: i.product.name, unit: i.unit, qty: i.qty, instructions: i.instructions })));
      if (boss) { approval = 'approved'; approvedBy = boss.name; }
      else if (existing.approval === 'approved' && !changed) { approval = 'approved'; approvedBy = existing.approved_by || ''; }
      else approval = 'pending';
    }
    db.prepare('UPDATE orders SET approval = ?, approved_by = ? WHERE id = ?').run(approval, approvedBy, id);
    refreshOrderStatus(db, id, now);
    syncStock(db, id);
    writeAudit(db, actor, id, 'order.modified', changes.join('; '), now);
    return { order: getOrder(db, id), changed: true, events: [{ type: 'order-modified', order_id: id, number: existing.daily_number, departments: approval === 'pending' ? [] : affected.map((a) => a.department_id), changes }] };
  });
}

export function cancelOrder(db, actor, id, reason) {
  return tx(db, () => {
    const existing = getOrder(db, id);
    if (!existing) throw notFound('That order does not exist.');
    if (existing.status === 'collected') throw conflict('This order was already picked up.');
    if (existing.status === 'canceled') throw conflict('This order is already canceled.');
    const why = clean(reason, 300) || 'a mistake';
    const now = localNow(getSettings(db).timezone);
    const departments = existing.tasks.filter((t) => t.status !== 'canceled').map((t) => t.department_id);
    db.prepare(`UPDATE tasks SET status='canceled', modified=1, updated_at=? WHERE order_id=? AND status != 'canceled'`).run(now, id);
    db.prepare(`UPDATE orders SET status='canceled', canceled_at=?, revision=revision+1, updated_at=? WHERE id=?`).run(now, now, id);
    settleLoyalty(db, id);
    syncStock(db, id);
    notify(db, id, 'canceled');
    writeAudit(db, actor, id, 'order.canceled', `Canceled: ${why}${existing.paid_cents > 0 ? `. ${money(existing.paid_cents)} was already paid and needs a refund decision.` : ''}`, now);
    return { order: getOrder(db, id), events: [{ type: 'order-canceled', order_id: id, number: existing.daily_number, departments }] };
  });
}

export function taskAction(db, actor, taskId, action) {
  return tx(db, () => {
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    if (!task) throw notFound('That task does not exist.');
    if (actor.role === 'department' && actor.department_id !== task.department_id) throw forbidden('That task belongs to another department.');
    if (!can(actor, 'task.work')) throw forbidden();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(task.order_id);
    const now = localNow(getSettings(db).timezone);
    const events = [];

    if (task.status === 'canceled') {
      if (action !== 'acknowledge' || !task.modified) throw conflict('This part of the order was canceled.');
      db.prepare('UPDATE tasks SET modified=0, updated_at=? WHERE id=?').run(now, taskId);
      writeAudit(db, actor, order.id, 'task.cancel_acknowledged', `${deptName(db, task.department_id)} acknowledged the cancellation`, now);
      return { order: getOrder(db, order.id), events: [{ type: 'task-updated', order_id: order.id, departments: [task.department_id] }] };
    }
    if (order.status === 'canceled') throw conflict('This order is canceled.');
    if (order.status === 'collected') throw conflict('This order was already picked up.');

    const department = deptName(db, task.department_id);
    if (action === 'acknowledge') {
      if (task.status !== 'new') { db.prepare('UPDATE tasks SET modified=0 WHERE id=?').run(taskId); return { order: getOrder(db, order.id), events: [] }; }
      db.prepare(`UPDATE tasks SET status='acknowledged', modified=0, acknowledged_at=?, acknowledged_by=?, updated_at=? WHERE id=?`).run(now, actor.id, now, taskId);
      writeAudit(db, actor, order.id, 'task.acknowledged', `${department} acknowledged${task.modified ? ' the change' : ''}`, now);
    } else if (action === 'start') {
      if (task.status === 'new' && task.modified) throw conflict('Acknowledge the change first.');
      if (!['new', 'acknowledged'].includes(task.status)) throw conflict('Already started.');
      db.prepare(`UPDATE tasks SET modified=0, status='preparing', acknowledged_at=COALESCE(acknowledged_at, ?), acknowledged_by=COALESCE(acknowledged_by, ?), updated_at=? WHERE id=?`).run(now, actor.id, now, taskId);
      writeAudit(db, actor, order.id, 'task.preparing', `${department} started preparing`, now);
    } else if (action === 'ready') {
      if (task.status === 'new' && task.modified) throw conflict('Acknowledge the change first.');
      if (!['new', 'acknowledged', 'preparing'].includes(task.status)) throw conflict('Not ready to finish.');
      db.prepare(`UPDATE tasks SET modified=0, status='ready', ready_at=?, acknowledged_at=COALESCE(acknowledged_at, ?), acknowledged_by=COALESCE(acknowledged_by, ?), updated_at=? WHERE id=?`).run(now, now, actor.id, now, taskId);
      writeAudit(db, actor, order.id, 'task.ready', `${department} finished`, now);
    } else if (action === 'reopen') {
      if (task.status !== 'ready') throw conflict('Only a finished task can be reopened.');
      db.prepare(`UPDATE tasks SET status='preparing', ready_at=NULL, updated_at=? WHERE id=?`).run(now, taskId);
      writeAudit(db, actor, order.id, 'task.reopened', `${department} reopened its task`, now);
    } else {
      throw bad('Unknown action.');
    }
    events.push({ type: 'task-updated', order_id: order.id, number: order.daily_number, departments: [task.department_id] });
    const next = refreshOrderStatus(db, order.id, now);
    if (next === 'ready') {
      writeAudit(db, null, order.id, 'order.ready', 'Every department is finished. Ready for pickup.', now);
      notify(db, order.id, 'ready');
      events.push({ type: 'order-ready', order_id: order.id, number: order.daily_number });
    } else if (next === 'open') {
      writeAudit(db, null, order.id, 'order.not_ready', 'A department reopened its task, so the order is no longer ready.', now);
    }
    return { order: getOrder(db, order.id), events };
  });
}

function deptName(db, id) {
  return db.prepare('SELECT name FROM departments WHERE id = ?').get(id)?.name || 'A department';
}

export function addPayment(db, actor, orderId, input) {
  return tx(db, () => {
    const order = getOrder(db, orderId);
    if (!order) throw notFound('That order does not exist.');
    if (order.status === 'canceled') throw conflict('This order is canceled.');
    const amount = Number(input.amount_cents);
    if (!Number.isInteger(amount) || amount === 0) throw bad('Enter an amount.', { amount_cents: 'Enter an amount.' });
    const note = clean(input.note, 200);
    if (amount < 0 && note.length < 3) throw bad('Say why money is being taken off.', { note: 'Say why money is being taken off.' });
    if (order.paid_cents + amount > order.total_cents) throw bad(`That is more than the balance (${money(order.balance_cents)}).`, { amount_cents: `Most you can add is ${money(order.balance_cents)}.` });
    if (order.paid_cents + amount < 0) throw bad('That would take the paid amount below $0.00.', { amount_cents: 'Too much to take off.' });
    const now = localNow(getSettings(db).timezone);
    const method = clean(input.method, 40);
    db.prepare('INSERT INTO payments(order_id, amount_cents, method, note, recorded_by, recorded_at) VALUES (?, ?, ?, ?, ?, ?)').run(orderId, amount, method, note, actor.id, now);
    db.prepare('UPDATE orders SET paid_cents = paid_cents + ?, updated_at = ? WHERE id = ?').run(amount, now, orderId);
    const after = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    writeAudit(db, actor, orderId, 'payment.recorded', `${amount > 0 ? '' : '-'}${money(Math.abs(amount))}${method ? ` (${method})` : ''}${note ? `: ${note}` : ''}. Now ${paymentStatus(after)}, balance ${money(after.total_cents - after.paid_cents)}`, now);
    return { order: getOrder(db, orderId), events: [{ type: 'payment-updated', order_id: orderId, number: order.daily_number }] };
  });
}

// A refund is money going back to the customer: it needs a reason, cannot be more than was paid, and shows in the history and the sales report.
export function refundOrder(db, actor, orderId, { amount_cents, method, reason }, approver) {
  return tx(db, () => {
    const order = getOrder(db, orderId);
    if (!order) throw notFound('That order does not exist.');
    const why = clean(reason, 200);
    if (why.length < 3) throw bad('Say why the money is going back.', { reason: 'Say why the money is going back.' });
    const amount = Number(amount_cents);
    if (!Number.isInteger(amount) || amount <= 0) throw bad('Enter the amount to give back.', { amount_cents: 'Enter the amount to give back.' });
    if (amount > order.paid_cents) throw bad(`Only ${money(order.paid_cents)} was paid on this order.`, { amount_cents: `Most you can give back is ${money(order.paid_cents)}.` });
    const now = localNow(getSettings(db).timezone);
    db.prepare('INSERT INTO payments(order_id, amount_cents, method, note, recorded_by, recorded_at) VALUES (?, ?, ?, ?, ?, ?)').run(orderId, -amount, clean(method, 40) || 'Refund', `Refund: ${why}`, actor.id, now);
    db.prepare('UPDATE orders SET paid_cents = paid_cents - ?, updated_at = ? WHERE id = ?').run(amount, now, orderId);
    writeAudit(db, actor, orderId, 'payment.refunded', `${money(amount)} refunded${method ? ` (${clean(method, 40)})` : ''}: ${why}. Approved by ${approver.name}`, now);
    return { order: getOrder(db, orderId), events: [{ type: 'payment-updated', order_id: orderId, number: order.daily_number }] };
  });
}

export function markOrderReady(db, actor, id) {
  return tx(db, () => {
    const order = getOrder(db, id);
    if (!order) throw notFound('That order does not exist.');
    if (order.status === 'collected') throw conflict('This order was already picked up.');
    if (order.status === 'canceled') throw conflict('This order is canceled.');
    const now = localNow(getSettings(db).timezone);
    db.prepare(`UPDATE tasks SET status='ready', modified=0, ready_at=COALESCE(ready_at, ?), updated_at=? WHERE order_id=? AND status != 'canceled'`).run(now, now, id);
    db.prepare(`UPDATE orders SET status='ready', updated_at=? WHERE id=?`).run(now, id);
    writeAudit(db, actor, id, 'order.ready', 'Marked ready for pickup', now);
    notify(db, id, 'ready');
    return { order: getOrder(db, id), events: [{ type: 'order-ready', order_id: id, number: order.daily_number }] };
  });
}

export function reopenOrder(db, actor, id) {
  return tx(db, () => {
    const order = getOrder(db, id);
    if (!order) throw notFound('That order does not exist.');
    const now = localNow(getSettings(db).timezone);
    if (order.status === 'ready') {
      db.prepare(`UPDATE tasks SET status='acknowledged', ready_at=NULL, updated_at=? WHERE order_id=? AND status = 'ready'`).run(now, id);
      db.prepare(`UPDATE orders SET status='open', updated_at=? WHERE id=?`).run(now, id);
      writeAudit(db, actor, id, 'order.reopened', 'Moved back to open', now);
    } else if (order.status === 'collected') {
      db.prepare(`UPDATE orders SET status='ready', collected_at=NULL, revision=revision+1, updated_at=? WHERE id=?`).run(now, id);
      writeAudit(db, actor, id, 'order.uncollected', 'Marked picked up by mistake: back to ready', now);
    } else if (order.status === 'canceled') {
      db.prepare(`UPDATE tasks SET status='acknowledged', modified=0, ready_at=NULL, updated_at=? WHERE order_id=? AND status = 'canceled'`).run(now, id);
      db.prepare(`UPDATE orders SET status='open', canceled_at=NULL, revision=revision+1, updated_at=? WHERE id=?`).run(now, id);
      writeAudit(db, actor, id, 'order.restored', 'Canceled by mistake: order restored', now);
    } else throw conflict('This order is already open.');
    settleLoyalty(db, id);
    syncStock(db, id);
    return { order: getOrder(db, id), events: [{ type: 'order-updated', order_id: id, number: order.daily_number }] };
  });
}

export function collectOrder(db, actor, id, { confirm_balance = false } = {}) {
  return tx(db, () => {
    const order = getOrder(db, id);
    if (!order) throw notFound('That order does not exist.');
    if (order.status === 'collected') throw conflict('This order was already picked up.');
    if (order.status === 'canceled') throw conflict('This order is canceled.');
    if (order.balance_cents > 0 && !confirm_balance) throw new AppError(409, `The customer still owes ${money(order.balance_cents)}.`, { code: 'balance_due', balance_cents: order.balance_cents });
    const now = localNow(getSettings(db).timezone);
    db.prepare(`UPDATE tasks SET status='ready', modified=0, ready_at=COALESCE(ready_at, ?), updated_at=? WHERE order_id=? AND status != 'canceled'`).run(now, now, id);
    db.prepare(`UPDATE orders SET status='collected', collected_at=?, revision=revision+1, updated_at=? WHERE id=?`).run(now, now, id);
    settleLoyalty(db, id);
    notify(db, id, 'collected', { points: earnedText(db, id) });
    writeAudit(db, actor, id, 'order.collected', order.balance_cents > 0 ? `Picked up with ${money(order.balance_cents)} still unpaid` : 'Picked up and paid in full', now);
    return { order: getOrder(db, id), events: [{ type: 'order-collected', order_id: id, number: order.daily_number }] };
  });
}

function summarize(db, rows) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const marks = ids.map(() => '?').join(',');
  const tasks = db.prepare(`SELECT t.id, t.order_id, t.department_id, t.status, t.modified, d.name AS department_name, d.slug AS department_slug
                            FROM tasks t JOIN departments d ON d.id = t.department_id WHERE t.order_id IN (${marks}) ORDER BY d.sort, d.id`).all(...ids);
  const items = db.prepare(`SELECT id, order_id, product_id, name, qty, instructions, unit_price_cents, was, made_at != '' AS made FROM order_items WHERE order_id IN (${marks}) ORDER BY id`).all(...ids).map((i) => ({ ...i, made: !!i.made }));
  const changes = new Map();
  for (const a of db.prepare(`SELECT order_id, detail, at FROM audit WHERE action = 'order.modified' AND order_id IN (${marks}) ORDER BY id`).all(...ids)) changes.set(a.order_id, a);
  const photos = new Map();
  for (const p of db.prepare(`SELECT order_id, file FROM order_photos WHERE order_id IN (${marks}) ORDER BY id`).all(...ids)) photos.set(p.order_id, [...(photos.get(p.order_id) || []), p.file]);
  return rows.map((row) => ({
    ...row,
    removed_items: JSON.parse(row.removed_items || '[]'),
    last_change: changes.get(row.id) ? { at: changes.get(row.id).at, detail: changes.get(row.id).detail } : null,
    photos: photos.get(row.id) || [],
    payment_status: paymentStatus(row),
    balance_cents: row.total_cents - row.paid_cents,
    tasks: tasks.filter((t) => t.order_id === row.id).map((t) => ({ ...t, modified: !!t.modified })),
    items: items.filter((i) => i.order_id === row.id),
  }));
}

export function listOrders(db, { from, to, statuses, q, departmentId } = {}) {
  const where = [], params = [];
  if (from) { where.push('substr(o.pickup_at, 1, 10) >= ?'); params.push(from); }
  if (to) { where.push('substr(o.pickup_at, 1, 10) <= ?'); params.push(to); }
  if (statuses?.length) { where.push(`o.status IN (${statuses.map(() => '?').join(',')})`); params.push(...statuses); }
  if (departmentId) { where.push('EXISTS (SELECT 1 FROM tasks t WHERE t.order_id = o.id AND t.department_id = ?)'); params.push(departmentId); }
  const term = clean(q || '', 80);
  if (term) {
    const parts = ['instr(lower(o.customer_name), lower(?))'];
    params.push(term);
    if (/^\d{4}-\d{2}-\d{2}$/.test(term)) {
      parts.push('substr(o.pickup_at, 1, 10) = ?');
      params.push(term);
    } else {
      const digits = phoneSearchDigits(term);
      if (digits) {
        parts.push(`instr(${flatPhone}, ?)`);
        params.push(digits);
      }
      if (/^(?:# ?)?\d{1,3}$/.test(term)) {
        parts.push('o.daily_number = ?');
        params.push(Number(term.replace('#', '')));
      }
    }
    where.push(`(${parts.join(' OR ')})`);
  }
  const sql = `SELECT o.*, e.name AS taken_by_name FROM orders o JOIN employees e ON e.id = o.taken_by
               ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.pickup_at, o.daily_number LIMIT 500`;
  return summarize(db, db.prepare(sql).all(...params));
}

export function dashboard(db, now = null) {
  const settings = getSettings(db);
  const stamp = now || localNow(settings.timezone);
  const today = localDate(stamp), tomorrow = addDays(today, 1);
  const open = listOrders(db, { statuses: ['open', 'ready'] });
  const recent = listOrders(db, { from: addDays(today, -7), to: addDays(today, 7), statuses: ['collected', 'canceled'] });
  const anyNew = (o) => o.tasks.some((t) => t.status === 'new');
  const active = (o) => o.tasks.filter((t) => t.status !== 'canceled');
  return {
    now: stamp,
    today: open.filter((o) => o.pickup_at.slice(0, 10) <= today),
    tomorrow: open.filter((o) => o.pickup_at.slice(0, 10) === tomorrow),
    upcoming: open.filter((o) => o.pickup_at.slice(0, 10) > tomorrow),
    awaiting: open.filter((o) => o.status === 'open' && anyNew(o)),
    preparing: open.filter((o) => o.status === 'open' && active(o).some((t) => t.status === 'preparing' || t.status === 'ready' || t.status === 'acknowledged') && !anyNew(o)),
    ready: open.filter((o) => o.status === 'ready'),
    completed: recent.filter((o) => o.status === 'collected'),
    canceled: recent.filter((o) => o.status === 'canceled'),
  };
}

export function departmentTasks(db, departmentId) {
  const rows = db.prepare(`SELECT t.*, o.number, o.customer_name, o.pickup_at, o.notes, o.status AS order_status, o.source
                           FROM tasks t JOIN orders o ON o.id = t.order_id WHERE t.department_id = ? ORDER BY o.pickup_at, o.number`).all(departmentId);
  const links = db.prepare(`SELECT ti.task_id, i.name, i.qty, i.instructions FROM task_items ti JOIN order_items i ON i.id = ti.item_id
                            JOIN tasks t ON t.id = ti.task_id WHERE t.department_id = ? ORDER BY i.id`).all(departmentId);
  const lastChange = db.prepare(`SELECT detail FROM audit WHERE order_id = ? AND action IN ('order.modified', 'order.canceled') ORDER BY id DESC LIMIT 1`);
  return rows.map((row) => ({ ...row, modified: !!row.modified, items: links.filter((l) => l.task_id === row.id), last_change: row.modified ? (lastChange.get(row.order_id)?.detail || '') : '' }));
}
