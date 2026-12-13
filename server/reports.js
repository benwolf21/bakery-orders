import { businessOf } from './business.js';

export function salesReport(db, from, to, { compare = true } = {}) {
  const orders = db.prepare(`SELECT id, pickup_at, status, total_cents, paid_cents, discount_percent, source, kind, customer_id, delivery_address, delivery_fee_cents, deposit_cents, credit_cents, points_used FROM orders
                             WHERE substr(pickup_at, 1, 10) BETWEEN ? AND ? AND status != 'canceled'`).all(from, to);
  const ids = orders.map((o) => o.id);
  const marks = ids.map(() => '?').join(',');
  const items = ids.length ? db.prepare(`SELECT order_id, name, qty, unit_price_cents FROM order_items WHERE order_id IN (${marks})`).all(...ids) : [];
  const discountOf = new Map(orders.map((o) => [o.id, o.discount_percent || 0]));
  const byItem = new Map();
  let discounts = 0;
  let catering = 0;
  for (const i of items) {
    const gross = i.qty * i.unit_price_cents;
    const net = Math.round(gross * (100 - discountOf.get(i.order_id)) / 100);
    discounts += gross - net;
    if (i.name.startsWith('Catering')) catering += net;
    const family = i.name.includes(', ') ? i.name.slice(0, i.name.lastIndexOf(', ')) : i.name;
    const row = byItem.get(family) || { name: family, qty: 0, revenue_cents: 0 };
    row.qty += i.qty; row.revenue_cents += net;
    byItem.set(family, row);
  }
  const byDay = new Map();
  for (const o of orders) {
    const day = o.pickup_at.slice(0, 10);
    const row = byDay.get(day) || { date: day, orders: 0, revenue_cents: 0 };
    row.orders += 1; row.revenue_cents += o.total_cents;
    byDay.set(day, row);
  }
  const weekday = (date) => (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7; // Monday = 0
  const byWeekday = Array.from({ length: 7 }, (_, n) => ({ weekday: n, days: 0, orders: 0, revenue_cents: 0 }));
  for (let d = from, guard = 0; d <= to && guard < 400; d = new Date(Date.parse(d + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10), guard += 1) byWeekday[weekday(d)].days += 1;
  const byWeekMap = new Map();
  for (const o of orders) {
    const day = o.pickup_at.slice(0, 10);
    const w = byWeekday[weekday(day)]; w.orders += 1; w.revenue_cents += o.total_cents;
    const monday = new Date(Date.parse(day + 'T12:00:00Z') - weekday(day) * 86400000).toISOString().slice(0, 10);
    const row = byWeekMap.get(monday) || { week_of: monday, orders: 0, revenue_cents: 0 };
    row.orders += 1; row.revenue_cents += o.total_cents; byWeekMap.set(monday, row);
  }
  const methods = ids.length ? db.prepare(`SELECT CASE WHEN method = '' THEN 'Unknown' ELSE method END AS method, SUM(amount_cents) AS cents FROM payments WHERE order_id IN (${marks}) GROUP BY 1 ORDER BY cents DESC`).all(...ids) : [];
  const revenue = orders.reduce((s, o) => s + o.total_cents, 0);
  const paid = orders.reduce((s, o) => s + o.paid_cents, 0);
  const byCategory = new Map();
  if (ids.length) for (const r of db.prepare(`SELECT COALESCE(NULLIF(p.category, ''), 'Other') AS category, i.order_id, i.qty, i.unit_price_cents FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id IN (${marks})`).all(...ids)) {
    const net = Math.round(r.qty * r.unit_price_cents * (100 - discountOf.get(r.order_id)) / 100);
    const row = byCategory.get(r.category) || { category: r.category, qty: 0, revenue_cents: 0 };
    row.qty += r.qty; row.revenue_cents += net; byCategory.set(r.category, row);
  }
  const countBy = (key) => { const m = new Map(); for (const o of orders) { const k = o[key] || 'counter'; const row = m.get(k) || { name: k, orders: 0, revenue_cents: 0 }; row.orders += 1; row.revenue_cents += o.total_cents; m.set(k, row); } return [...m.values()].sort((a, b) => b.revenue_cents - a.revenue_cents); };
  const byHour = new Map();
  for (const o of orders) { const h = o.pickup_at.slice(11, 13); const row = byHour.get(h) || { hour: h, orders: 0, revenue_cents: 0 }; row.orders += 1; row.revenue_cents += o.total_cents; byHour.set(h, row); }
  const customerIds = [...new Set(orders.map((o) => o.customer_id).filter(Boolean))];
  let newCustomers = 0;
  for (const cid of customerIds) if (!db.prepare("SELECT 1 FROM orders WHERE customer_id = ? AND status != 'canceled' AND substr(pickup_at, 1, 10) < ?").get(cid, from)) newCustomers += 1;
  const topCustomers = customerIds.length ? db.prepare(`SELECT c.name, COUNT(*) AS orders, SUM(o.total_cents) AS revenue_cents FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id IN (${marks}) GROUP BY c.id ORDER BY revenue_cents DESC LIMIT 5`).all(...ids) : [];
  const previous = compare ? (() => {
    const days = Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400000) + 1;
    const d = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    const r = salesReport(db, d(from, -days), d(from, -1), { compare: false });
    return { from: r.from, to: r.to, orders: r.orders, revenue_cents: r.revenue_cents };
  })() : null;
  let foodCost = 0, hasRecipes = false;
  if (ids.length) {
    for (const r of db.prepare(`SELECT i.qty, SUM(rl.qty * inv.cost_cents) AS unit_cost, COUNT(rl.item_id) AS n FROM order_items i LEFT JOIN recipe_lines rl ON rl.product_id = i.product_id LEFT JOIN inventory_items inv ON inv.id = rl.item_id WHERE i.order_id IN (${marks}) GROUP BY i.id`).all(...ids)) {
      if (r.n > 0) { hasRecipes = true; foodCost += Math.round(r.qty * r.unit_cost); }
    }
  }
  const refunds = ids.length ? db.prepare(`SELECT COALESCE(-SUM(amount_cents), 0) AS n FROM payments WHERE order_id IN (${marks}) AND amount_cents < 0 AND note LIKE 'Refund:%'`).get(...ids).n : 0;
  const rating = ids.length ? db.prepare(`SELECT AVG(rating) AS a, COUNT(*) AS n FROM feedback WHERE order_id IN (${marks})`).get(...ids) : { a: null, n: 0 };
  return {
    from, to,
    business_name: businessOf(db).name,
    previous,
    refunds_cents: refunds,
    food_cost_cents: hasRecipes ? foodCost : null,
    rating: rating.n ? { average: Math.round(rating.a * 10) / 10, count: rating.n } : null,
    by_category: [...byCategory.values()].sort((a, b) => b.revenue_cents - a.revenue_cents),
    by_source: countBy('source'),
    by_kind: countBy('kind'),
    by_hour: [...byHour.values()].sort((a, b) => a.hour.localeCompare(b.hour)),
    customers: { distinct: customerIds.length, new: newCustomers, returning: customerIds.length - newCustomers },
    top_customers: topCustomers,
    delivery: { orders: orders.filter((o) => o.delivery_address).length, fees_cents: orders.reduce((s, o) => s + (o.delivery_fee_cents || 0), 0) },
    deposits_outstanding_cents: orders.reduce((s, o) => s + Math.max(0, (o.deposit_cents || 0) - o.paid_cents), 0),
    rewards: { credit_cents: orders.reduce((s, o) => s + (o.credit_cents || 0), 0), points_used: orders.reduce((s, o) => s + (o.points_used || 0), 0) },
    orders: orders.length,
    revenue_cents: revenue,
    paid_cents: paid,
    owed_cents: revenue - paid,
    discounts_cents: discounts,
    catering_cents: catering,
    average_cents: orders.length ? Math.round(revenue / orders.length) : 0,
    by_weekday: byWeekday.map((w) => ({ weekday: w.weekday, days: w.days, orders: w.orders, revenue_cents: w.revenue_cents, average_cents: w.days ? Math.round(w.revenue_cents / w.days) : 0 })),
    by_week: [...byWeekMap.values()].sort((a, b) => a.week_of.localeCompare(b.week_of)),
    by_day: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    items: [...byItem.values()].sort((a, b) => b.revenue_cents - a.revenue_cents).slice(0, 20),
    methods,
  };
}

const cell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export function reportCsv(report) {
  const dollars = (c) => (c / 100).toFixed(2);
  const lines = [[`${report.business_name || 'Bakery'} sales`, report.from, report.to].map(cell).join(','), '', 'Day,Orders,Revenue'];
  for (const d of report.by_day) lines.push([d.date, d.orders, dollars(d.revenue_cents)].map(cell).join(','));
  lines.push('', 'Item,Quantity,Revenue');
  for (const i of report.items) lines.push([i.name, i.qty, dollars(i.revenue_cents)].map(cell).join(','));
  lines.push('', 'Category,Quantity,Revenue');
  for (const i of report.by_category) lines.push([i.category, i.qty, dollars(i.revenue_cents)].map(cell).join(','));
  lines.push('', 'Payment method,Amount');
  for (const m of report.methods) lines.push([m.method, dollars(m.cents)].map(cell).join(','));
  lines.push('', ['Total orders', report.orders].join(','), ['Revenue', dollars(report.revenue_cents)].join(','), ['Paid', dollars(report.paid_cents)].join(','), ['Still owed', dollars(report.owed_cents)].join(','), ['Discounts', dollars(report.discounts_cents)].join(','));
  return lines.join('\n') + '\n';
}
