import { getSettings } from './db.js';
import { AppError, conflict, clean, localNow, localDate, addDays } from './util.js';
import { listOrders, writeAudit } from './orders.js';

export function nextOpenDay(settings, today) {
  let day = addDays(today, 1);
  for (let i = 0; i < 7 && (settings.closed_weekdays || []).includes(new Date(day + 'T12:00:00Z').getUTCDay()); i += 1) day = addDays(day, 1);
  return day;
}

export function closingCheck(db, now = null) {
  const settings = getSettings(db);
  const stamp = now || localNow(settings.timezone);
  const today = localDate(stamp);
  const target = nextOpenDay(settings, today);
  const orders = listOrders(db, { to: target, statuses: ['open', 'ready'] });
  const blockers = [];
  const departments = new Map();
  for (const order of orders) {
    const active = order.tasks.filter((t) => t.status !== 'canceled');
    const late = order.pickup_at.slice(0, 10) < today;
    const waiting = active.filter((t) => t.status === 'new');
    const dayOfOrder = order.pickup_at.slice(0, 10);
    if (dayOfOrder === target) for (const t of active) {
      const row = departments.get(t.department_id) || { department_id: t.department_id, name: t.department_name, orders: 0, unacknowledged: 0 };
      row.orders += 1;
      if (t.status === 'new') row.unacknowledged += 1;
      departments.set(t.department_id, row);
    }
    if (late) blockers.push({ order_id: order.id, number: order.daily_number, customer_name: order.customer_name, pickup_at: order.pickup_at, reason: 'Was due before today and is still open. Check whether it was collected.' });
    else if (waiting.length) blockers.push({ order_id: order.id, number: order.daily_number, customer_name: order.customer_name, pickup_at: order.pickup_at, reason: `${waiting.map((t) => t.department_name).join(', ')} ${waiting.length === 1 ? 'has' : 'have'} not acknowledged it` });
  }
  const last = db.prepare(`SELECT actor_name, at, detail FROM audit WHERE action = 'closing.confirmed' ORDER BY id DESC LIMIT 1`).get() || null;
  return {
    today, target_date: target, target_orders: orders.filter((o) => o.pickup_at.slice(0, 10) === target).length,
    ok: blockers.length === 0, blockers, departments: [...departments.values()], last_confirmed: last,
  };
}

export function confirmClosing(db, actor, { note } = {}) {
  const check = closingCheck(db);
  const why = clean(note, 300);
  if (!check.ok && why.length < 3) throw new AppError(409, `${check.blockers.length} order${check.blockers.length === 1 ? ' is' : 's are'} still not sorted out. Fix them, or say why you are closing anyway.`, { code: 'blockers', blockers: check.blockers });
  const detail = check.ok
    ? `Closed. ${check.target_orders} order${check.target_orders === 1 ? '' : 's'} for ${check.target_date}, all acknowledged.`
    : `Closed with ${check.blockers.length} open problem${check.blockers.length === 1 ? '' : 's'} (${check.blockers.map((b) => `#${b.number}`).join(', ')}): ${why}`;
  writeAudit(db, actor, null, 'closing.confirmed', detail);
  return closingCheck(db);
}
