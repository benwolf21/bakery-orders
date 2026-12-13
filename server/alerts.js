import { getSettings } from './db.js';
import { localNow, minutesBetween, money } from './util.js';
import { paymentStatus } from './orders.js';

const SEVERITY_ORDER = { urgent: 0, warn: 1, info: 2 };

export function computeAlerts(db, now = null) {
  const settings = getSettings(db);
  const stamp = now || localNow(settings.timezone);
  const alerts = [];
  const push = (type, severity, order, message, departmentId = null) => alerts.push({
    id: `${type}:${order.id}:${departmentId ?? 'all'}`, type, severity, order_id: order.id, order_number: order.daily_number, department_id: departmentId, message,
  });

  const orders = db.prepare(`SELECT * FROM orders WHERE status IN ('open','ready') OR (status='canceled' AND canceled_at >= ?) OR (status='collected' AND collected_at >= ?)`)
    .all(stamp.slice(0, 10) + 'T00:00:00', stamp.slice(0, 10) + 'T00:00:00');
  const tasks = db.prepare(`SELECT t.*, d.name AS department_name FROM tasks t JOIN departments d ON d.id = t.department_id`).all();

  for (const order of orders) {
    const mine = tasks.filter((t) => t.order_id === order.id);
    const pickup = order.pickup_at;
    const minutesToPickup = minutesBetween(stamp, pickup);

    if (order.status === 'open') {
      for (const task of mine) {
        if (task.status === 'new') {
          const waited = minutesBetween(task.waiting_since, stamp);
          if (waited >= settings.unacknowledged_minutes) {
            const what = task.modified ? 'the change to' : '';
            push('unacknowledged', waited >= settings.unacknowledged_minutes * 2 ? 'urgent' : 'warn', order,
              `${task.department_name} has not acknowledged ${what ? what + ' ' : ''}order #${order.daily_number} (waiting ${waited} min)`, task.department_id);
          }
        }
        if (false) {
          push('cancel_unacknowledged', 'warn', order, `${task.department_name}: part of order #${order.daily_number} was removed. Please acknowledge.`, task.department_id);
        }
      }
      const unfinished = mine.filter((t) => t.status !== 'canceled' && t.status !== 'ready');
      if (minutesToPickup < 0) {
        push('overdue', 'urgent', order, `Order #${order.daily_number} was due at ${pickup.slice(11, 16)} and is not ready (${unfinished.map((t) => `${t.department_name}: ${t.status}`).join(', ')})`);
      } else if (minutesToPickup <= settings.approaching_minutes && unfinished.length) {
        push('approaching', 'warn', order, `Order #${order.daily_number} is due in ${minutesToPickup} min. Still waiting on ${unfinished.map((t) => t.department_name).join(', ')}`);
      }
    }

    if (order.status === 'ready') {
      const balance = order.total_cents - order.paid_cents;
      push('ready', 'info', order, `Order #${order.daily_number} is ready for pickup${order.customer_name ? ` (${order.customer_name})` : ''}${balance > 0 ? `. Collect ${money(balance)} first` : ''}`);
      if (minutesToPickup < -60) push('left_waiting', 'warn', order, `Order #${order.daily_number} has been ready since before ${pickup.slice(11, 16)} and was not collected`);
    }

    if (order.status !== 'canceled') {
      const balance = order.total_cents - order.paid_cents;
      if (order.paid_cents > order.total_cents) push('payment_inconsistent', 'urgent', order, `Order #${order.daily_number}: paid ${money(order.paid_cents)} is more than the total ${money(order.total_cents)}`);
      else if (order.status === 'collected' && balance > 0) push('payment_inconsistent', 'warn', order, `Order #${order.daily_number} was collected with ${money(balance)} unpaid`);
      else if (order.status === 'open' && paymentStatus(order) === 'unpaid' && minutesToPickup >= 0 && minutesToPickup <= 24 * 60) push('payment_missing', 'info', order, `Order #${order.daily_number} is unpaid (${money(balance)} due at pickup)`);
      if (order.status === 'open' && order.deposit_cents > order.paid_cents && minutesToPickup <= 3 * 24 * 60) push('deposit_missing', minutesToPickup <= 24 * 60 ? 'urgent' : 'warn', order, `Order #${order.daily_number}: deposit of ${money(order.deposit_cents - order.paid_cents)} has not been paid`);
      if (!order.customer_phone && order.status === 'open') push('missing_phone', 'info', order, `Order #${order.daily_number} has no phone number`);
    }
  }
  return alerts.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.order_number - b.order_number);
}
