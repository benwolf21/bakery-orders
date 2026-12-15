import { getSettings } from './db.js';
import { bad, notFound, localNow, localDate, addDays } from './util.js';
import { getOrder } from './orders.js';
import { listOf, notify } from './customers.js';
import { businessOf } from './business.js';


// What each section has to make on a day: one line per product with the total, the earliest pickup and who it is for.
export function productionList(db, date, sectionSlug) {
  const departments = db.prepare('SELECT id, slug, name, sort FROM departments WHERE active = 1 ORDER BY sort, id').all().filter((d) => !sectionSlug || d.slug === sectionSlug);
  const rows = db.prepare(`
    SELECT d.id AS department_id, i.id AS item_id, i.product_id AS pid, i.name, i.qty, i.instructions, i.made_at != '' AS made, i.product_id, o.id AS order_id, o.daily_number, o.customer_name, o.pickup_at, o.kind, o.status, o.customer_id,
           p.family, p.label, p.size_label
    FROM task_items ti JOIN tasks t ON t.id = ti.task_id AND t.status != 'canceled' JOIN departments d ON d.id = t.department_id
    JOIN order_items i ON i.id = ti.item_id JOIN orders o ON o.id = t.order_id JOIN products p ON p.id = i.product_id
    WHERE substr(o.pickup_at, 1, 10) = ? AND o.status IN ('open','ready') AND o.approval != 'pending'
    ORDER BY o.pickup_at, o.daily_number`).all(date);
  const flagged = new Map();
  for (const r of rows) if (r.customer_id && !flagged.has(r.customer_id)) {
    const c = db.prepare('SELECT allergens, notes FROM customers WHERE id = ?').get(r.customer_id);
    flagged.set(r.customer_id, c && (c.allergens || c.notes) ? { allergens: listOf(c.allergens), notes: c.notes } : null);
  }
  return {
    date,
    sections: departments.map((d) => {
      const mine = rows.filter((r) => r.department_id === d.id);
      const byItem = new Map();
      const sizes = new Map();
      const counts = new Map();
      for (const r of mine) {
        // Keep the ticket's name even when a product was renamed after ordering.
        const key = JSON.stringify([r.pid, r.name]);
        if (!byItem.has(key)) {
          const name = r.name.normalize();
          counts.set(name, (counts.get(name) || 0) + 1);
          sizes.set(r.pid, r.size_label);
        }
        const line = byItem.get(key) || { product_id: r.pid, name: r.name, family: r.family, label: r.label, qty: 0, made: 0, earliest: r.pickup_at.slice(11, 16), orders: [] };
        line.qty += r.qty; if (r.made) line.made += r.qty;
        line.orders.push({ order_id: r.order_id, number: r.daily_number, customer: r.customer_name, time: r.pickup_at.slice(11, 16), qty: r.qty, instructions: r.instructions, made: !!r.made, kind: r.kind, customer_flags: flagged.get(r.customer_id) || null });
        byItem.set(key, line);
      }
      // Both the daily and weekly clients use the display name as a row ID.
      // Reserve literal names before adding size and catalog ID to collisions.
      const used = new Set(counts.keys());
      const lines = [...byItem.values()];
      for (const line of lines) {
        if (counts.get(line.name.normalize()) === 1) continue;
        const size = sizes.get(line.product_id);
        const suffix = [size, '#' + line.product_id].filter(Boolean).join(' · ');
        const base = line.name + ' · ' + suffix;
        let display = base;
        for (let n = 2; used.has(display.normalize()); n += 1) display = base + ' (' + n + ')';
        used.add(display.normalize());
        line.name = display;
      }
      lines.sort((a, b) => a.earliest.localeCompare(b.earliest) || a.name.localeCompare(b.name));
      return { department_id: d.id, slug: d.slug, name: d.name, total_qty: lines.reduce((s, l) => s + l.qty, 0), made_qty: lines.reduce((s, l) => s + l.made, 0), order_count: new Set(mine.map((r) => r.order_id)).size, lines };
    }),
  };
}

// Several days at once so a section can plan the week (what to order, what to bake ahead).
export function productionWeek(db, from, days = 7, sectionSlug) {
  const out = [];
  for (let n = 0; n < Math.min(Math.max(days, 1), 14); n += 1) {
    const date = addDays(from, n);
    const list = productionList(db, date, sectionSlug);
    out.push({ date, sections: list.sections.map((s) => ({ slug: s.slug, name: s.name, total_qty: s.total_qty, order_count: s.order_count, top: s.lines.slice(0, 5).map((l) => ({ name: l.name, qty: l.qty })) })) });
  }
  return out;
}

// Stickers for an order: one per item line, with Dairy or Parve and the allergens only where the owner has confirmed them.
export function orderLabels(db, orderId) {
  const order = getOrder(db, orderId);
  if (!order) throw notFound('That order does not exist.');
  const products = new Map(db.prepare('SELECT id, label, allergens, allergens_verified FROM products').all().map((p) => [p.id, p]));
  const flags = order.customer_flags;
  const dietary = businessOf(db).dietary || '';
  return {
    order: { id: order.id, number: order.daily_number, customer: order.customer_name, pickup_at: order.pickup_at, phone: order.customer_phone, delivery: !!order.delivery_address },
    labels: order.items.map((i) => {
      const p = products.get(i.product_id);
      return { item_id: i.id, name: i.name, qty: i.qty, instructions: i.instructions, label: p?.label || '', allergens: p?.allergens_verified ? listOf(p.allergens) : [], allergens_confirmed: !!p?.allergens_verified, customer_allergens: flags?.allergens || [], dietary };
    }),
  };
}

// ----- delivery -----

export function deliveries(db, date) {
  const rows = db.prepare(`SELECT id FROM orders WHERE substr(pickup_at, 1, 10) = ? AND delivery_address != '' AND status != 'canceled' ORDER BY pickup_at, daily_number`).all(date);
  return rows.map((r) => {
    const o = getOrder(db, r.id);
    return { id: o.id, number: o.daily_number, customer_name: o.customer_name, customer_phone: o.customer_phone, address: o.delivery_address, pickup_at: o.pickup_at, status: o.status, delivery_status: o.delivery_status, driver_id: o.driver_id, driver_name: o.driver_name, balance_cents: o.balance_cents, fee_cents: o.delivery_fee_cents, items: o.items.map((i) => `${i.qty} × ${i.name}`), notes: o.notes };
  });
}

export function assignDelivery(db, actor, orderId, { driver_id, status }) {
  const o = db.prepare('SELECT id, daily_number, delivery_address FROM orders WHERE id = ?').get(orderId);
  if (!o) throw notFound('That order does not exist.');
  if (!o.delivery_address) throw bad('That order is a pick up, not a delivery.');
  if (status !== undefined && !['', 'assigned', 'out', 'delivered'].includes(status)) throw bad('Choose assigned, out for delivery or delivered.');
  let driver = null;
  if (driver_id !== undefined && driver_id !== null) {
    driver = db.prepare('SELECT id, name FROM employees WHERE id = ? AND active = 1').get(Number(driver_id));
    if (!driver) throw bad('Choose who is delivering.');
  }
  const current = db.prepare('SELECT driver_id, delivery_status FROM orders WHERE id = ?').get(orderId);
  const nextDriver = driver ? driver.id : (driver_id === null ? null : current.driver_id);
  const nextStatus = status !== undefined ? status : (driver ? 'assigned' : current.delivery_status);
  db.prepare('UPDATE orders SET driver_id = ?, delivery_status = ?, updated_at = ? WHERE id = ?').run(nextDriver, nextStatus, localNow(getSettings(db).timezone), orderId);
  db.prepare('INSERT INTO audit(order_id, actor_id, actor_name, action, detail, at) VALUES (?, ?, ?, ?, ?, ?)').run(orderId, actor.id, actor.name, 'order.delivery', `${driver ? `Driver ${driver.name}. ` : ''}${nextStatus || 'not assigned'}`, localNow(getSettings(db).timezone));
  if (nextStatus === 'out' && current.delivery_status !== 'out') notify(db, orderId, 'out');
  if (nextStatus === 'delivered' && current.delivery_status !== 'delivered') notify(db, orderId, 'delivered');
  return getOrder(db, orderId);
}

export const todayOf = (db) => localDate(localNow(getSettings(db).timezone));
