import { getSettings } from './db.js';
import { AppError, bad, notFound, clean, cleanBlock, localNow, addDays, isCalendarDay } from './util.js';
import { createOrder, writeAudit, orderPhoneError } from './orders.js';

const parseJson = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };

export function publicStanding(db, row) {
  const items = parseJson(row.items, []);
  const names = new Map(db.prepare('SELECT id, name, price_cents FROM products').all().map((p) => [p.id, p]));
  return {
    id: row.id, customer_name: row.customer_name, customer_phone: row.customer_phone, weekdays: parseJson(row.weekdays, []), pickup_time: row.pickup_time,
    items: items.map((i) => ({ product_id: i.product_id, qty: i.qty, instructions: i.instructions || '', name: names.get(i.product_id)?.name || 'Removed item', price_cents: names.get(i.product_id)?.price_cents || 0 })),
    delivery_address: row.delivery_address, notes: row.notes, start_date: row.start_date, end_date: row.end_date, paused_until: row.paused_until, active: !!row.active, created_at: row.created_at,
    // A run records a generation attempt, including skips. A pickup can move after that.
    next_runs: db.prepare(`SELECT DISTINCT substr(o.pickup_at, 1, 10) AS day
      FROM standing_runs r JOIN orders o ON o.id = r.order_id AND o.standing_id = r.standing_id
      WHERE r.standing_id = ? AND o.status IN ('open', 'ready') AND o.pickup_at >= ?
      ORDER BY day LIMIT 3`).all(row.id, localNow(getSettings(db).timezone).slice(0, 10)).map((r) => r.day),
  };
}

export function listStanding(db) {
  return db.prepare('SELECT * FROM standing_orders ORDER BY active DESC, customer_name').all().map((r) => publicStanding(db, r));
}

export function saveStanding(db, actor, id, input) {
  const existing = id ? db.prepare('SELECT * FROM standing_orders WHERE id = ?').get(id) : null;
  if (id && !existing) throw notFound('No such standing order.');
  const fields = {};
  const name = clean(input.customer_name ?? existing?.customer_name ?? '', 120);
  const phone = clean(input.customer_phone ?? existing?.customer_phone ?? '', 40);
  if (!name) fields.customer_name = 'Enter the customer name.';
  const active = input.active === undefined ? (existing?.active ?? 1) : (input.active ? 1 : 0);
  const settings = getSettings(db);
  const phoneError = orderPhoneError(phone, active && settings.required_fields?.includes('customer_phone'));
  if (phoneError) fields.customer_phone = phoneError;
  const weekdays = input.weekdays !== undefined ? input.weekdays : parseJson(existing?.weekdays, []);
  if (!Array.isArray(weekdays) || !weekdays.length || weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) fields.weekdays = 'Choose the days of the week.';
  const time = clean(input.pickup_time ?? existing?.pickup_time ?? '', 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fields.pickup_time = 'Choose the pickup time.';
  const rawItems = input.items !== undefined ? input.items : parseJson(existing?.items, []);
  const items = [];
  if (!Array.isArray(rawItems) || !rawItems.length) fields.items = 'Add at least one product.';
  else for (const [index, item] of rawItems.entries()) {
    const product = db.prepare('SELECT id, active, open_price FROM products WHERE id = ?').get(Number(item?.product_id));
    const qty = Number(item?.qty);
    if (!product || !product.active || product.open_price) fields[`items.${index}`] = 'Choose a product from the list.';
    else if (!Number.isInteger(qty) || qty < 1 || qty > 999) fields[`items.${index}`] = 'Enter a quantity from 1 to 999.';
    else items.push({ product_id: product.id, qty, instructions: cleanBlock(item.instructions, 300) });
  }
  const today = localNow(settings.timezone).slice(0, 10);
  const start = clean(input.start_date ?? existing?.start_date ?? today, 10);
  const end = clean(input.end_date ?? existing?.end_date ?? '', 10);
  if (!isCalendarDay(start)) fields.start_date = 'Choose the first day.';
  if (end && (!isCalendarDay(end) || end < start)) fields.end_date = 'The last day must be after the first day.';
  const paused = clean(input.paused_until ?? existing?.paused_until ?? '', 10);
  if (paused && !isCalendarDay(paused)) fields.paused_until = 'Choose a date.';
  if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
  const sortedDays = [...new Set(weekdays)].sort();
  const values = [name, phone, JSON.stringify(sortedDays), time, JSON.stringify(items), cleanBlock(input.delivery_address ?? existing?.delivery_address ?? '', 300), cleanBlock(input.notes ?? existing?.notes ?? '', 500), start, end, paused, active];
  let sid = id;
  if (existing) db.prepare('UPDATE standing_orders SET customer_name=?, customer_phone=?, weekdays=?, pickup_time=?, items=?, delivery_address=?, notes=?, start_date=?, end_date=?, paused_until=?, active=? WHERE id=?').run(...values, id);
  else sid = Number(db.prepare('INSERT INTO standing_orders(customer_name, customer_phone, weekdays, pickup_time, items, delivery_address, notes, start_date, end_date, paused_until, active, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...values, actor.id, localNow(getSettings(db).timezone)).lastInsertRowid);
  writeAudit(db, actor, null, existing ? 'standing.changed' : 'standing.created', `${name}: ${sortedDays.length} days a week at ${time}${active ? '' : ' (stopped)'}`);
  return sid;
}

export function deleteStanding(db, actor, id) {
  const row = db.prepare('SELECT * FROM standing_orders WHERE id = ?').get(id);
  if (!row) throw notFound('No such standing order.');
  // Orders already made stay. Only the repeat stops.
  db.prepare('UPDATE standing_orders SET active = 0 WHERE id = ?').run(id);
  writeAudit(db, actor, null, 'standing.stopped', row.customer_name);
}

// Makes a real order for every coming day a standing order covers. Running it twice makes nothing twice.
export function generateStanding(db, { days = 14 } = {}) {
  const settings = getSettings(db);
  const stamp = localNow(settings.timezone);
  const today = stamp.slice(0, 10);
  const made = [], skipped = [];
  for (const row of db.prepare('SELECT * FROM standing_orders WHERE active = 1').all()) {
    const creator = db.prepare('SELECT id, name, role, department_id FROM employees WHERE id = ?').get(row.created_by);
    if (!creator) continue;
    const weekdays = parseJson(row.weekdays, []);
    for (let n = 0; n <= days; n += 1) {
      const day = addDays(today, n);
      const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
      if (!weekdays.includes(weekday) || day < row.start_date || (row.end_date && day > row.end_date) || (row.paused_until && day <= row.paused_until)) continue;
      if (db.prepare('SELECT 1 FROM standing_runs WHERE standing_id = ? AND day = ?').get(row.id, day)) continue;
      try {
        const result = createOrder(db, creator, {
          client_token: `standing-${row.id}-${day}`, customer_name: row.customer_name, customer_phone: row.customer_phone, pickup_at: `${day}T${row.pickup_time}`,
          items: parseJson(row.items, []), notes: row.notes ? `Standing order. ${row.notes}` : 'Standing order', delivery_address: row.delivery_address,
          payment_status: 'unpaid', source: 'standing', standing_id: row.id,
        });
        db.prepare('INSERT INTO standing_runs(standing_id, day, order_id) VALUES (?, ?, ?)').run(row.id, day, result.order.id);
        made.push({ standing_id: row.id, day, order_id: result.order.id, events: result.events });
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        const why = Object.values(error.fields || {})[0] || error.message;
        db.prepare('INSERT INTO standing_runs(standing_id, day, order_id) VALUES (?, ?, NULL)').run(row.id, day);
        writeAudit(db, null, null, 'standing.skipped', `${row.customer_name} on ${day}: ${why}`);
        skipped.push({ standing_id: row.id, day, why });
      }
    }
  }
  return { made, skipped };
}
