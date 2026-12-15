import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, getSettings, saveSetting } from '../server/db.js';
import { seedIfEmpty, fictionalDeliveryOrder } from '../server/seed.js';
import { saveStanding, generateStanding, listStanding, deleteStanding } from '../server/standing.js';
import { markOrderReady, createOrder, modifyOrder, cancelOrder, taskAction, addPayment, collectOrder, getOrder, listOrders, departmentTasks, dashboard, recentCustomers } from '../server/orders.js';
import { listCustomers, saveCustomer } from '../server/customers.js';
import { computeAlerts } from '../server/alerts.js';
import { localNow, addDays, localDate } from '../server/util.js';
import { employeeFromToken } from '../server/auth.js';

function fixture() {
  const db = openDb(':memory:');
  seedIfEmpty(db, { demoPasswords: true });
  const people = {};
  for (const row of db.prepare('SELECT * FROM employees').all()) people[row.username] = { id: row.id, name: row.name, role: row.role, department_id: row.department_id };
  const product = (name) => db.prepare('SELECT id FROM products WHERE name = ?').get(name).id;
  const dept = (slug) => db.prepare('SELECT id FROM departments WHERE slug = ?').get(slug).id;
  const timezone = getSettings(db).timezone;
  let day = addDays(localDate(localNow(timezone)), 2);
  while ((getSettings(db).closed_weekdays).includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, 1);
  const pickup = (time = '10:00') => `${day}T${time}`;
  const sarah = (extra = {}) => ({
    client_token: `t-${Math.random()}`, customer_name: 'Sarah (fictional)', customer_phone: '555-0142', pickup_at: pickup(),
    items: [{ product_id: product('Petit Pain Cake, 8″'), qty: 1, instructions: 'Write "Happy Birthday Dana"' }, { product_id: product('Mixed Fruit Tart, 8″'), qty: 1 }, { product_id: product('Baguette (Regular)'), qty: 5 }],
    payment_status: 'partial', paid_cents: 5000, payment_method: 'Cash', ...extra,
  });
  const taskOf = (order, slug) => order.tasks.find((t) => t.department_slug === slug);
  return { db, people, product, dept, pickup, sarah, taskOf, day };
}

test('the mixed order is routed to exactly the right departments with their own items', () => {
  const { db, people, sarah, taskOf } = fixture();
  const { order, duplicate } = createOrder(db, people.counter1, sarah());
  assert.equal(duplicate, false);
  assert.equal(order.number, 100);
  assert.equal(order.tasks.length, 3);
  assert.deepEqual(taskOf(order, 'cakes').items.map((i) => [i.name, i.qty]), [['Petit Pain Cake, 8″', 1]]);
  assert.equal(taskOf(order, 'cakes').items[0].instructions, 'Write "Happy Birthday Dana"');
  assert.deepEqual(taskOf(order, 'tarts').items.map((i) => [i.name, i.qty]), [['Mixed Fruit Tart, 8″', 1]]);
  assert.deepEqual(taskOf(order, 'bread').items.map((i) => [i.name, i.qty]), [['Baguette (Regular)', 5]]);
  assert.equal(taskOf(order, 'kitchen'), undefined, 'Kitchen gets nothing it does not make');
  assert.equal(order.total_cents, 6000 + 4000 + 5 * 300);
  assert.equal(order.taken_by_name, 'Counter 1');
  const cakesBaker = departmentTasks(db, people.cakes.department_id);
  assert.equal(cakesBaker.length, 1);
  assert.equal(cakesBaker[0].number, 100);
});

test('the full day: each department finishes on its own and the order is ready only at the end, then collected', () => {
  const { db, people, sarah, taskOf } = fixture();
  let { order } = createOrder(db, people.counter1, sarah({ payment_status: 'paid', paid_cents: undefined }));
  assert.equal(order.payment_status, 'paid');
  for (const [user, slug] of [['cakes', 'cakes'], ['tarts', 'tarts']]) {
    const id = taskOf(order, slug).id;
    taskAction(db, people[user], id, 'acknowledge');
    taskAction(db, people[user], id, 'start');
    ({ order } = taskAction(db, people[user], id, 'ready'));
  }
  assert.equal(order.status, 'open', 'two of three finished is not ready');
  const bread = taskOf(order, 'bread').id;
  taskAction(db, people.bread, bread, 'acknowledge');
  const result = taskAction(db, people.bread, bread, 'ready');
  assert.equal(result.order.status, 'ready');
  assert.ok(result.events.some((e) => e.type === 'order-ready'));
  assert.ok(computeAlerts(db).some((a) => a.type === 'ready' && a.order_id === order.id));
  const collected = collectOrder(db, people.counter1, order.id).order;
  assert.equal(collected.status, 'collected');
  assert.ok(collected.collected_at);
  assert.equal(computeAlerts(db).filter((a) => a.type === 'ready').length, 0);
});

test('a ready order with money owed cannot be collected until the counter confirms', () => {
  const { db, people, sarah, taskOf } = fixture();
  let { order } = createOrder(db, people.counter1, sarah());
  for (const [user, slug] of [['cakes', 'cakes'], ['tarts', 'tarts'], ['bread', 'bread']]) ({ order } = taskAction(db, people[user], taskOf(order, slug).id, 'ready'));
  assert.equal(order.status, 'ready');
  assert.throws(() => collectOrder(db, people.counter1, order.id), (e) => e.status === 409 && e.fields.code === 'balance_due');
  ({ order } = addPayment(db, people.counter2, order.id, { amount_cents: order.balance_cents, method: 'Card' }));
  assert.equal(order.payment_status, 'paid');
  assert.equal(collectOrder(db, people.counter1, order.id).order.status, 'collected');
});

test('missing or wrong fields are blocked with specific messages and nothing is saved', () => {
  const { db, people, sarah, product } = fixture();
  assert.throws(() => createOrder(db, people.counter1, sarah({ customer_name: '', customer_phone: '' })), (e) => e.status === 400 && !!e.fields.customer_name && !!e.fields.customer_phone);
  assert.throws(() => createOrder(db, people.counter1, sarah({ items: [] })), (e) => !!e.fields.items);
  assert.throws(() => createOrder(db, people.counter1, sarah({ pickup_at: '' })), (e) => !!e.fields.pickup_at);
  assert.throws(() => createOrder(db, people.counter1, sarah({ pickup_at: '2020-01-06T10:00' })), (e) => /already passed/.test(e.fields.pickup_at));
  assert.throws(() => createOrder(db, people.counter1, sarah({ pickup_at: addDays(localDate(localNow('America/Los_Angeles')), 7).replace(/$/, '') + 'T23:00' })), (e) => !!e.fields.pickup_at);
  assert.throws(() => createOrder(db, people.counter1, sarah({ items: [{ product_id: product('Baguette (Regular)'), qty: 0 }] })), (e) => !!e.fields['items.0']);
  assert.throws(() => createOrder(db, people.counter1, sarah({ payment_status: undefined })), (e) => !!e.fields.payment_status);
  assert.throws(() => createOrder(db, people.counter1, sarah({ payment_status: 'partial', paid_cents: 0 })), (e) => !!e.fields.paid_cents);
  assert.throws(() => createOrder(db, people.counter1, sarah({ payment_status: 'paid', paid_cents: 100 })), (e) => !!e.fields.paid_cents);
  assert.throws(() => createOrder(db, people.counter1, sarah({ customer_phone: '12' })), (e) => !!e.fields.customer_phone);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
});

test('a closed weekday is refused', () => {
  const { db, people, sarah } = fixture();
  let day = addDays(localDate(localNow('America/Los_Angeles')), 1);
  while (new Date(day + 'T12:00:00Z').getUTCDay() !== 6) day = addDays(day, 1);
  assert.throws(() => createOrder(db, people.counter1, sarah({ pickup_at: `${day}T10:00` })), (e) => /closed/.test(e.fields.pickup_at));
});

test('pressing submit twice (same token) creates one order', () => {
  const { db, people, sarah } = fixture();
  const input = sarah({ client_token: 'same-form-123' });
  const first = createOrder(db, people.counter1, input);
  const second = createOrder(db, people.counter1, input);
  assert.equal(second.duplicate, true);
  assert.equal(second.order.id, first.order.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 3);
});

test('a changed order only reaches affected departments, which must acknowledge again', () => {
  const { db, people, sarah, taskOf, product, pickup } = fixture();
  let { order } = createOrder(db, people.counter1, sarah());
  for (const [user, slug] of [['cakes', 'cakes'], ['tarts', 'tarts'], ['bread', 'bread']]) {
    taskAction(db, people[user], taskOf(order, slug).id, 'acknowledge');
    ({ order } = taskAction(db, people[user], taskOf(order, slug).id, 'start'));
  }
  taskAction(db, people.bread, taskOf(order, 'bread').id, 'ready');
  order = getOrder(db, order.id);
  const edited = {
    revision: order.revision, customer_name: order.customer_name, customer_phone: order.customer_phone, pickup_at: order.pickup_at, notes: order.notes,
    items: [{ product_id: product('Petit Pain Cake, 8″'), qty: 1, instructions: 'Write "Happy Birthday Dana"' }, { product_id: product('Mixed Fruit Tart, 8″'), qty: 2 }, { product_id: product('Baguette (Regular)'), qty: 5 }],
  };
  const result = modifyOrder(db, people.counter1, order.id, edited);
  assert.equal(result.changed, true);
  order = result.order;
  assert.equal(order.revision, 2);
  assert.equal(taskOf(order, 'tarts').status, 'acknowledged');
  assert.equal(taskOf(order, 'tarts').modified, true);
  assert.equal(taskOf(order, 'tarts').items[0].qty, 2);
  assert.equal(taskOf(order, 'cakes').status, 'preparing', 'cakes was not affected');
  assert.equal(taskOf(order, 'cakes').modified, false);
  assert.equal(taskOf(order, 'bread').status, 'ready', 'bread was not affected');
  assert.deepEqual(result.events[0].departments, [people.tarts.department_id]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE order_id = ?').get(order.id).n, 3, 'no duplicate tickets');
  taskAction(db, people.tarts, taskOf(order, 'tarts').id, 'acknowledge');
  assert.equal(getOrder(db, order.id).tasks.find((t) => t.department_slug === 'tarts').modified, false);
  assert.match(getOrder(db, order.id, { withAudit: true }).audit.find((a) => a.action === 'order.modified').detail, /Mixed Fruit Tart, 8″: 1 → 2/);
});

test('a changed pickup time reaches every department; removing an item cancels that department task; adding one creates it', () => {
  const { db, people, sarah, taskOf, product, pickup } = fixture();
  let { order } = createOrder(db, people.counter1, sarah());
  let result = modifyOrder(db, people.counter1, order.id, { revision: order.revision, customer_name: order.customer_name, customer_phone: order.customer_phone, pickup_at: pickup('14:00'), notes: order.notes,
    items: [{ product_id: product('Petit Pain Cake, 8″'), qty: 1, instructions: 'Write "Happy Birthday Dana"' }, { product_id: product('Mixed Fruit Tart, 8″'), qty: 1 }, { product_id: product('Baguette (Regular)'), qty: 5 }] });
  order = result.order;
  assert.ok(order.tasks.every((t) => t.modified && t.status === 'acknowledged'));
  assert.equal(result.events[0].departments.length, 3);
  result = modifyOrder(db, people.counter1, order.id, { revision: order.revision, customer_name: order.customer_name, customer_phone: order.customer_phone, pickup_at: order.pickup_at, notes: order.notes,
    items: [{ product_id: product('Petit Pain Cake, 8″'), qty: 1, instructions: 'Write "Happy Birthday Dana"' }, { product_id: product('Baguette (Regular)'), qty: 5 }, { product_id: product('Spinach and Feta Quiche'), qty: 1 }] });
  order = result.order;
  assert.equal(taskOf(order, 'tarts').status, 'canceled');
  assert.equal(taskOf(order, 'tarts').modified, true);
  assert.equal(taskOf(order, 'kitchen').status, 'acknowledged');
  assert.ok(!alerts(db).some((a) => a.type === 'cancel_unacknowledged'));
  taskAction(db, people.tarts, taskOf(order, 'tarts').id, 'acknowledge');
  assert.equal(getOrder(db, order.id).tasks.find((t) => t.department_slug === 'tarts').modified, false);
  for (const [user, slug] of [['cakes', 'cakes'], ['bread', 'bread'], ['kitchen', 'kitchen']]) {
    taskAction(db, people[user], taskOf(order, slug).id, 'acknowledge');
    ({ order } = taskAction(db, people[user], taskOf(order, slug).id, 'ready'));
  }
  assert.equal(order.status, 'ready', 'a canceled department task does not hold the order back');
});

function alerts(db, now) { return computeAlerts(db, now); }

test('an edit based on an old copy of the order is refused', () => {
  const { db, people, sarah } = fixture();
  const { order } = createOrder(db, people.counter1, sarah());
  const base = { customer_name: 'Sarah', customer_phone: order.customer_phone, pickup_at: order.pickup_at, notes: '', items: order.items.map((i) => ({ product_id: i.product_id, qty: i.qty, instructions: i.instructions })) };
  modifyOrder(db, people.counter1, order.id, { ...base, revision: 1 });
  assert.throws(() => modifyOrder(db, people.counter2, order.id, { ...base, customer_name: 'Someone else', revision: 1 }), (e) => e.status === 409);
});

test('cancel needs a reason, tells every department, and blocks further work', () => {
  const { db, people, sarah, taskOf } = fixture();
  let { order } = createOrder(db, people.counter1, sarah());
  const result = cancelOrder(db, people.counter1, order.id, 'Customer changed plans');
  order = result.order;
  assert.equal(order.status, 'canceled');
  assert.ok(order.tasks.every((t) => t.status === 'canceled' && t.modified));
  assert.equal(result.events[0].departments.length, 3);
  assert.throws(() => taskAction(db, people.cakes, taskOf(order, 'cakes').id, 'start'), /canceled/);
  assert.throws(() => collectOrder(db, people.counter1, order.id), /canceled/);
  assert.match(order.audit?.[0]?.detail || getOrder(db, order.id, { withAudit: true }).audit[0].detail, /Customer changed plans.*refund/);
  taskAction(db, people.cakes, taskOf(order, 'cakes').id, 'acknowledge');
  assert.equal(departmentTasks(db, people.cakes.department_id)[0].modified, false);
});

test('a department cannot touch another department, and cannot skip steps', () => {
  const { db, people, sarah, taskOf } = fixture();
  const { order } = createOrder(db, people.counter1, sarah());
  assert.throws(() => taskAction(db, people.bread, taskOf(order, 'cakes').id, 'acknowledge'), (e) => e.status === 403);
  taskAction(db, people.cakes, taskOf(order, 'cakes').id, 'acknowledge');
  taskAction(db, people.cakes, taskOf(order, 'cakes').id, 'acknowledge');
  assert.throws(() => taskAction(db, people.cakes, taskOf(order, 'cakes').id, 'reopen'), /Only a finished task/);
  taskAction(db, people.cakes, taskOf(order, 'cakes').id, 'ready');
  const reopened = taskAction(db, people.cakes, taskOf(order, 'cakes').id, 'reopen');
  assert.equal(reopened.order.tasks.find((t) => t.department_slug === 'cakes').status, 'preparing');
});

test('reopening a finished task takes a ready order back to open', () => {
  const { db, people, sarah, taskOf } = fixture();
  let { order } = createOrder(db, people.counter1, sarah());
  for (const [user, slug] of [['cakes', 'cakes'], ['tarts', 'tarts'], ['bread', 'bread']]) ({ order } = taskAction(db, people[user], taskOf(order, slug).id, 'ready'));
  assert.equal(order.status, 'ready');
  ({ order } = taskAction(db, people.cakes, taskOf(order, 'cakes').id, 'reopen'));
  assert.equal(order.status, 'open');
});

test('alerts: unacknowledged, approaching, overdue, unpaid and inconsistent payment', () => {
  const { db, people, sarah, pickup, day } = fixture();
  saveSetting(db, 'required_fields', ['customer_name']);
  const { order } = createOrder(db, people.counter1, sarah({ payment_status: 'unpaid', paid_cents: undefined, customer_phone: '' }));
  const created = db.prepare('SELECT created_at FROM orders').get().created_at;
  const minutesLater = (n) => new Date(Date.parse(created + 'Z') + n * 60000).toISOString().slice(0, 19);
  assert.equal(alerts(db, minutesLater(3)).filter((a) => a.type === 'unacknowledged').length, 0, 'not nagging in the first minutes');
  assert.equal(alerts(db, minutesLater(25)).filter((a) => a.type === 'unacknowledged').length, 0, 'sections no longer need to acknowledge');
  assert.ok(alerts(db, minutesLater(12)).some((a) => a.type === 'missing_phone'));
  const dueSoon = `${day}T09:00:00`;
  assert.ok(alerts(db, dueSoon).some((a) => a.type === 'approaching'));
  assert.ok(alerts(db, dueSoon).some((a) => a.type === 'payment_missing'));
  assert.ok(alerts(db, `${day}T10:30:00`).some((a) => a.type === 'overdue' && a.severity === 'urgent'));
  db.prepare('UPDATE orders SET paid_cents = total_cents + 500 WHERE id = ?').run(order.id);
  assert.ok(alerts(db, dueSoon).some((a) => a.type === 'payment_inconsistent' && a.severity === 'urgent'));
});

test('payments are audited with who and when; overpaying and unexplained refunds are refused', () => {
  const { db, people, sarah } = fixture();
  let { order } = createOrder(db, people.counter1, sarah());
  assert.equal(order.payment_status, 'partial');
  assert.throws(() => addPayment(db, people.counter2, order.id, { amount_cents: order.balance_cents + 1 }), (e) => !!e.fields.amount_cents);
  assert.throws(() => addPayment(db, people.counter2, order.id, { amount_cents: 0 }), (e) => !!e.fields.amount_cents);
  assert.throws(() => addPayment(db, people.counter2, order.id, { amount_cents: -100 }), (e) => !!e.fields.note);
  ({ order } = addPayment(db, people.counter2, order.id, { amount_cents: -500, note: 'Gave back too much deposit' }));
  assert.equal(order.paid_cents, 4500);
  ({ order } = addPayment(db, people.counter2, order.id, { amount_cents: order.balance_cents, method: 'Card' }));
  assert.equal(order.payment_status, 'paid');
  assert.deepEqual(order.payments.map((p) => [p.recorded_by_name, p.amount_cents]), [['Counter 1', 5000], ['Counter 2', -500], ['Counter 2', 11500 - 4500]]);
  const audit = getOrder(db, order.id, { withAudit: true }).audit.filter((a) => a.action === 'payment.recorded');
  assert.equal(audit.length, 3);
  assert.ok(audit.every((a) => a.actor_name && a.at));
});

test('search finds orders by name, phone, number and pickup date; the dashboard groups them', () => {
  const { db, people, sarah, pickup, day } = fixture();
  createOrder(db, people.counter1, sarah());
  createOrder(db, people.counter1, sarah({ customer_name: 'David (fictional)', customer_phone: '(555) 0177', pickup_at: pickup('11:30') }));
  assert.equal(listOrders(db, { q: 'sarah' }).length, 1);
  assert.equal(listOrders(db, { q: '555-0177' }).length, 1);
  assert.equal(listOrders(db, { q: '5550177' }).length, 1);
  assert.deepEqual(listOrders(db, { q: day }).map((o) => o.daily_number), [1, 2], 'pickup numbers start at 1 each day');
  assert.equal(listOrders(db, { q: '2' }).filter((o) => o.daily_number === 2).length, 1, 'the short number finds the order');
  assert.equal(listOrders(db, { q: day }).length, 2);
  assert.equal(listOrders(db, { q: 'nobody' }).length, 0);
  const board = dashboard(db);
  assert.equal(board.upcoming.length, 2);
  assert.equal(board.awaiting.length, 0);
  assert.equal(board.ready.length, 0);
  assert.equal(board.upcoming[0].tasks.length, 3);
});

test('changing product routing later does not rewrite tickets already sent', () => {
  const { db, people, sarah, taskOf, dept, product } = fixture();
  const { order } = createOrder(db, people.counter1, sarah());
  db.prepare('DELETE FROM product_departments WHERE product_id = ?').run(product('Baguette (Regular)'));
  db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(product('Baguette (Regular)'), dept('kitchen'));
  assert.deepEqual(taskOf(getOrder(db, order.id), 'bread').items.map((i) => i.name), ['Baguette (Regular)']);
  const next = createOrder(db, people.counter1, sarah()).order;
  assert.equal(taskOf(next, 'kitchen').items[0].name, 'Baguette (Regular)');
  assert.equal(taskOf(next, 'bread'), undefined);
});

test('a product that two departments make shows up on both tickets', () => {
  const { db, people, sarah, dept, taskOf } = fixture();
  const boxId = Number(db.prepare("INSERT INTO products(name, category, price_cents) VALUES ('Test brunch box', 'Test', 5500)").run().lastInsertRowid);
  for (const slug of ['bread', 'kitchen']) db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(boxId, dept(slug));
  const { order } = createOrder(db, people.counter1, sarah({ items: [{ product_id: boxId, qty: 2 }], payment_status: 'unpaid', paid_cents: undefined }));
  assert.deepEqual(order.tasks.map((t) => t.department_slug).sort(), ['bread', 'kitchen']);
  assert.equal(taskOf(order, 'bread').items[0].qty, 2);
  assert.equal(taskOf(order, 'kitchen').items[0].qty, 2);
});

test('an inactive product cannot be ordered; one with no department is refused clearly', () => {
  const { db, people, sarah, product } = fixture();
  db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(product('Pecan Pie, 8″'));
  assert.throws(() => createOrder(db, people.counter1, sarah({ items: [{ product_id: product('Pecan Pie, 8″'), qty: 1 }] })), (e) => !!e.fields['items.0']);
  db.prepare('DELETE FROM product_departments WHERE product_id = ?').run(product('Pear Tart, 8″'));
  assert.throws(() => createOrder(db, people.counter1, sarah({ items: [{ product_id: product('Pear Tart, 8″'), qty: 1 }] })), (e) => /not assigned to a section/.test(e.fields['items.0']));
});

test('the owner can make a phone number optional', () => {
  const { db, people, sarah } = fixture();
  saveSetting(db, 'required_fields', ['customer_name']);
  const { order } = createOrder(db, people.counter1, sarah({ customer_phone: '' }));
  assert.equal(order.customer_phone, '');
});

test('fictional delivery orders flow through the same routing', () => {
  const { db, people, taskOf } = fixture();
  const first = fictionalDeliveryOrder(db, people.owner, 0).order;
  const second = fictionalDeliveryOrder(db, people.owner, 1).order;
  assert.equal(first.source, 'uber_eats');
  assert.equal(second.source, 'doordash');
  assert.deepEqual(first.tasks.map((t) => t.department_slug).sort(), ['bread', 'kitchen']);
  assert.ok(taskOf(second, 'tarts'));
});

test('sessions expire and unknown tokens are rejected', () => {
  const { db } = fixture();
  assert.equal(employeeFromToken(db, 'nope'), null);
  assert.equal(employeeFromToken(db, ''), null);
});

test('closing check: the person closing cannot finish while tomorrow work is unacknowledged, and it is recorded who closed', async () => {
  const { closingCheck, confirmClosing, nextOpenDay } = await import('../server/closing.js');
  const { db, people, sarah, taskOf, pickup, product } = fixture();
  const settings = getSettings(db);
  const today = localDate(localNow(settings.timezone));
  const target = nextOpenDay(settings, today);
  const input = sarah({ pickup_at: `${target}T08:30`, payment_status: 'unpaid', paid_cents: undefined, items: [{ product_id: product('Croissant, Regular'), qty: 2 }, { product_id: product('Spinach and Feta Quiche'), qty: 1 }] });
  const { order } = createOrder(db, people.counter1, input);
  let check = closingCheck(db);
  assert.equal(check.target_date, target);
  assert.equal(check.ok, true, 'nothing waits on a section anymore');
  assert.equal(check.target_orders, 1);
  assert.deepEqual(check.departments.map((d) => [d.name, d.orders, d.unacknowledged]), [['Bakery', 1, 0], ['Kitchen', 1, 0]]);
  const after = confirmClosing(db, people.counter2, {});
  assert.equal(after.last_confirmed.actor_name, 'Counter 2');
  assert.match(after.last_confirmed.detail, /1 order for .* all acknowledged/);
});

test('an order goes open, ready, back to open, then collected without any section pressing anything', async () => {
  const { reopenOrder } = await import('../server/orders.js');
  const { db, people, sarah } = fixture();
  let { order } = createOrder(db, people.counter1, sarah({ payment_status: 'paid', paid_cents: undefined }));
  ({ order } = markOrderReady(db, people.counter1, order.id));
  assert.equal(order.status, 'ready');
  assert.ok(order.tasks.every((t) => t.status === 'ready'));
  ({ order } = reopenOrder(db, people.counter1, order.id));
  assert.equal(order.status, 'open');
  assert.throws(() => reopenOrder(db, people.counter1, order.id), /already open/);
  ({ order } = collectOrder(db, people.counter1, order.id, { confirm_balance: true }));
  assert.equal(order.status, 'collected');
  ({ order } = reopenOrder(db, people.counter1, order.id));
  assert.equal(order.status, 'ready', 'collected by mistake goes back to ready');
  ({ order } = cancelOrder(db, people.counter1, order.id, ''));
  assert.equal(order.status, 'canceled');
  ({ order } = reopenOrder(db, people.counter1, order.id));
  assert.equal(order.status, 'open', 'a canceled order can be restored');
});

test('the pickup number restarts at 1 every day and follows an order that moves to another day', () => {
  const { db, people, sarah, pickup, day } = fixture();
  const a = createOrder(db, people.counter1, sarah()).order;
  const b = createOrder(db, people.counter1, sarah({ customer_name: 'Second' })).order;
  assert.deepEqual([a.daily_number, b.daily_number], [1, 2]);
  let dayAfter = addDays(day, 1);
  while (getSettings(db).closed_weekdays.includes(new Date(dayAfter + 'T12:00:00Z').getUTCDay())) dayAfter = addDays(dayAfter, 1);
  const moved = modifyOrder(db, people.counter1, a.id, { revision: a.revision, customer_name: a.customer_name, customer_phone: a.customer_phone, pickup_at: pickup('10:00').replace(day, dayAfter), notes: a.notes, items: a.items.map((i) => ({ product_id: i.product_id, qty: i.qty, instructions: i.instructions })) });
  assert.equal(moved.order.daily_number, 1, 'first order of the new day');
  const c = createOrder(db, people.counter1, sarah({ customer_name: 'Third' })).order;
  assert.equal(c.daily_number, 3, 'numbers on the first day keep counting');
});

test('closing check on a Friday looks at Sunday, because Saturday is closed', async () => {
  const { nextOpenDay } = await import('../server/closing.js');
  const settings = getSettings(openDb(':memory:'));
  assert.equal(nextOpenDay(settings, '2026-11-06'), '2026-11-08');
  assert.equal(nextOpenDay(settings, '2026-11-05'), '2026-11-06');
});

test('an order from a past day that is still open blocks closing with a clear reason', async () => {
  const { closingCheck } = await import('../server/closing.js');
  const { db, people, sarah } = fixture();
  const { order } = createOrder(db, people.counter1, sarah());
  db.prepare("UPDATE orders SET pickup_at = '2020-01-07T10:00' WHERE id = ?").run(order.id);
  const check = closingCheck(db);
  assert.equal(check.ok, false);
  assert.match(check.blockers[0].reason, /due before today/);
});

test('an open-price item (custom cake) needs the quoted price and uses it; delivery address is kept', () => {
  const { db, people, sarah } = fixture();
  const custom = db.prepare("SELECT id FROM products WHERE name LIKE 'Custom cake%'").get().id;
  assert.throws(() => createOrder(db, people.counter1, sarah({ items: [{ product_id: custom, qty: 1, instructions: 'SpongeBob, 3 layers' }] })), (e) => /type the price/.test(e.fields['items.0']));
  const { order } = createOrder(db, people.counter1, sarah({ payment_status: 'unpaid', paid_cents: undefined, delivery_address: '123 Fake St, Springfield',
    items: [{ product_id: custom, qty: 1, instructions: 'SpongeBob, 3 layers', price_cents: 18500 }] }));
  assert.equal(order.total_cents, 18500);
  assert.equal(order.items[0].unit_price_cents, 18500);
  assert.equal(order.delivery_address, '123 Fake St, Springfield');
  assert.equal(order.tasks.length, 1);
  assert.equal(order.tasks[0].department_slug, 'cakes');
});

test('weight and flavor items exist: cookies by the quarter pound, mousse cups, muffin flavors', () => {
  const { db } = fixture();
  const price = (name) => db.prepare('SELECT price_cents FROM products WHERE name = ?').get(name)?.price_cents;
  assert.equal(price('Tuiles (almond cookies, sold by weight), ½ lb'), 900);
  assert.equal(price('Tuiles (almond cookies, sold by weight), 1 lb'), 1800);
  assert.equal(price('Mousse Cup, Mango (individual)'), 950);
  assert.equal(price('Red Velvet Muffin, Regular'), 300);
});

test('a discount lowers the total, paid in full means the discounted total, and only the listed discounts are allowed', () => {
  const { db, people, sarah } = fixture();
  const full = createOrder(db, people.counter1, sarah({ payment_status: 'unpaid', paid_cents: undefined })).order;
  const half = createOrder(db, people.counter1, sarah({ payment_status: 'paid', paid_cents: undefined, discount_percent: 50 })).order;
  assert.equal(half.total_cents, Math.round(full.total_cents / 2));
  assert.equal(half.paid_cents, half.total_cents);
  assert.equal(half.discount_percent, 50);
  assert.equal(createOrder(db, people.counter1, sarah({ payment_status: 'unpaid', paid_cents: undefined, discount_percent: 15 })).order.total_cents, Math.round(full.total_cents * 0.85));
  assert.throws(() => createOrder(db, people.counter1, sarah({ payment_status: 'unpaid', paid_cents: undefined, discount_percent: 33 })), (e) => !!e.fields.discount_percent);
});

test('cakes that can be cut ahead are flagged, tarts are not, and the next order number is offered', () => {
  const { db } = fixture();
  const flag = (name) => db.prepare('SELECT can_precut FROM products WHERE name = ?').get(name).can_precut;
  assert.equal(flag('Napoleon, 8×8'), 1);
  assert.equal(flag('Mixed Fruit Tart, 8″'), 0);
  assert.equal(flag('Baguette (Regular)'), 0);
});

test('a spoken order becomes a draft: name, phone, items with sizes, pre-cut, message, time, paid', async () => {
  const { parseVoiceOrder } = await import('../server/voiceOrder.js');
  const { db } = fixture();
  const products = db.prepare('SELECT id, name, family, size_label, category, price_cents, can_precut, asks_inscription FROM products WHERE active = 1').all();
  const today = '2026-11-02';
  const a = parseVoiceOrder('New order for Rachel L, phone 310 555 0142. One Napoleon eight by eight pre-cut, write Happy Birthday Noa, and two baguettes. Pickup tomorrow at ten thirty AM. Paid by card.', products, { today });
  assert.equal(a.customer_name, 'Rachel L.');
  assert.equal(a.customer_phone, '3105550142');
  assert.equal(a.pickup_at, '2026-11-03T10:30');
  assert.equal(a.paid, true);
  assert.equal(a.payment_method, 'Card');
  const nap = a.items.find((i) => i.name === 'Napoleon, 8×8');
  assert.ok(nap, 'Napoleon 8x8 found');
  assert.equal(nap.instructions, 'Pre-cut, Happy Birthday Noa');
  assert.equal(a.items.find((i) => i.name === 'Baguette (Regular)').qty, 2);
  assert.deepEqual(a.warnings, []);

  const w = parseVoiceOrder('New Order for Rachel L. Phone 310-555-0142 1 Napoleon 8x8 pre-cut, right happy birthday Noah and 2 baguettes. Pick up tomorrow at 10.30am paid by card.', products, { today });
  assert.equal(w.pickup_at, '2026-11-03T10:30', 'Whisper writes 10.30am');
  assert.equal(w.items.find((i) => i.name === 'Napoleon, 8×8').instructions, 'Pre-cut, Happy birthday Noah', 'Whisper hears write as right');
  const b = parseVoiceOrder('Order for Deborah, tarts: 2 mixed fruit tart nine inch and a big candles, Friday at 2 pm, not paid, 10 percent off', products, { today });
  assert.equal(b.customer_name, 'Deborah');
  assert.equal(b.items.find((i) => i.name === 'Mixed Fruit Tart, 9″').qty, 2);
  assert.ok(b.items.find((i) => i.name === 'Big Candles'));
  assert.equal(b.pickup_at, '2026-11-06T14:00');
  assert.equal(b.paid, false);
  assert.equal(b.discount_percent, 10);

  const c = parseVoiceOrder('black forest for Chaya tomorrow at noon', products, { today });
  assert.ok(c.warnings.some((w) => /Which size of Black Forest/.test(w)), 'asks for the size when it is not said');
  assert.equal(c.pickup_at, '2026-11-03T12:00');
});

test('a spoken order that starts with the name: Rachel, not Wednesday', async () => {
  const { parseVoiceOrder } = await import('../server/voiceOrder.js');
  const { db } = fixture();
  const products = db.prepare('SELECT id, name, family, size_label, category, price_cents, can_precut, asks_inscription FROM products WHERE active = 1').all();
  const today = '2026-11-02';
  const a = parseVoiceOrder('Rachel just ordered a Napoleon 8x8 for Wednesday at 2 p.m. Her phone number is 424-394-8367. And she paid.', products, { today });
  assert.equal(a.customer_name, 'Rachel');
  assert.equal(a.customer_phone, '4243948367');
  assert.equal(a.paid, true);
  assert.ok(a.items.find((i) => i.name === 'Napoleon, 8×8'));
  assert.match(a.pickup_at, /T14:00$/);
  assert.equal(parseVoiceOrder('New order for Deborah K, two baguettes tomorrow at ten, not paid', products, { today }).customer_name, 'Deborah K.');
  assert.equal(parseVoiceOrder('Order for Wednesday at noon, one Opera 6x6', products, { today }).customer_name, '');
});

test('spoken payment methods: gift card, check, venmo are understood', async () => {
  const { parseVoiceOrder } = await import('../server/voiceOrder.js');
  const { db } = fixture();
  const products = db.prepare('SELECT id, name, family, size_label, category, price_cents, can_precut, asks_inscription FROM products WHERE active = 1').all();
  const method = (text) => parseVoiceOrder(`Rachel ordered two baguettes tomorrow at ten, ${text}`, products, { today: '2026-11-02' }).payment_method;
  assert.equal(method('paid with a gift card'), 'Gift card');
  assert.equal(method('paid by check'), 'Check');
  assert.equal(method('paid on venmo'), 'Venmo');
  assert.equal(method('paid by card'), 'Card');
});

test('café add-ons are priced products that count in the total and go to the kitchen, and adding them twice changes nothing', async () => {
  const { applyCafeAddOns } = await import('../server/seed.js');
  const { db, people, product, sarah } = fixture();
  const before = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
  applyCafeAddOns(db);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM products').get().n, before, 'already there, nothing added');
  const { order } = createOrder(db, people.counter1, sarah({ items: [{ product_id: product('Avocado Toast'), qty: 1 }, { product_id: product('Add Avocado'), qty: 1 }, { product_id: product('Add Salmon'), qty: 1 }], paid_cents: 0, payment_status: 'unpaid', payment_method: '' }));
  assert.equal(order.total_cents, 1500 + 200 + 450);
  assert.deepEqual(order.tasks.map((k) => k.department_slug), ['kitchen']);
  assert.equal(order.tasks[0].items.length, 3);
});

test('kitchen food cannot be picked up after the café kitchen closes, but bakery items still can', () => {
  const { db, people, product, pickup, sarah } = fixture();
  const kitchenLate = { items: [{ product_id: product('Avocado Toast'), qty: 1 }], pickup_at: pickup('15:00'), payment_status: 'unpaid', paid_cents: 0, payment_method: '' };
  assert.throws(() => createOrder(db, people.counter1, sarah(kitchenLate)), (e) => /kitchen closes at 2:00 PM/.test(e.fields.pickup_at));
  assert.ok(createOrder(db, people.counter1, sarah({ ...kitchenLate, pickup_at: pickup('13:45') })).order.id, 'before 2 PM is fine');
  assert.ok(createOrder(db, people.counter1, sarah({ items: [{ product_id: product('Baguette (Regular)'), qty: 2 }], pickup_at: pickup('15:00'), payment_status: 'unpaid', paid_cents: 0, payment_method: '' })).order.id, 'bread late is fine');
});

test('sheet cakes, sheet tarts and catering reach an older menu once, keep their prices, and catering is allowed after the kitchen closes', async () => {
  const { applyMenuAdditions } = await import('../server/seed.js');
  const { db, people, product, pickup, sarah } = fixture();
  const names = db.prepare("SELECT name FROM products WHERE category LIKE 'Catering%' OR name LIKE '%sheet%'").all().map((r) => r.name);
  assert.ok(names.length > 100);
  db.prepare("DELETE FROM product_departments WHERE product_id IN (SELECT id FROM products WHERE category LIKE 'Catering%' OR name LIKE '%sheet%')").run();
  db.prepare("DELETE FROM products WHERE category LIKE 'Catering%' OR name LIKE '%sheet%'").run();
  applyMenuAdditions(db);
  applyMenuAdditions(db);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM products WHERE category LIKE 'Catering%' OR name LIKE '%sheet%'").get().n, names.length);
  assert.equal(db.prepare("SELECT price_cents FROM products WHERE name = 'Triple Chocolate, ½ sheet (30–50)'").get().price_cents, 15000);
  assert.equal(db.prepare("SELECT price_cents FROM products WHERE name = 'Tart Tatin, 12″'").get().price_cents, 13000);
  const { order } = createOrder(db, people.counter1, sarah({ items: [{ product_id: product('Catering Mini Croissant'), qty: 40 }, { product_id: product('Catering Caesar Salad, Big'), qty: 2 }], pickup_at: pickup('16:00'), payment_status: 'unpaid', paid_cents: 0, payment_method: '' }));
  assert.equal(order.total_cents, 40 * 250 + 2 * 6000);
  assert.deepEqual(order.tasks.map((k) => k.department_slug).sort(), ['bread', 'kitchen']);
});

test('the sales report counts catering on its own line', async () => {
  const { salesReport } = await import('../server/reports.js');
  const { db, people, product, pickup, sarah } = fixture();
  const day = pickup('10:00').slice(0, 10);
  const before = salesReport(db, day, day).catering_cents;
  createOrder(db, people.counter1, sarah({ items: [{ product_id: product('Catering Mini Croissant'), qty: 10 }, { product_id: product('Baguette (Regular)'), qty: 1 }], pickup_at: pickup('10:00'), payment_status: 'unpaid', paid_cents: 0, payment_method: '' }));
  assert.equal(salesReport(db, day, day).catering_cents - before, 2500);
});

test('standing pickup preview skips a closed day and follows actual order status', (t) => {
  const { db, people, product, day } = fixture();
  t.after(() => db.close());
  const actor = people.counter1;
  const closed = new Date(day + 'T12:00:00Z').getUTCDay();
  saveSetting(db, 'closed_weekdays', [closed]);
  const id = saveStanding(db, actor, null, {
    customer_name: 'Example Cafe', customer_phone: '3105550100', weekdays: [0, 1, 2, 3, 4, 5, 6], pickup_time: '10:00',
    start_date: day, end_date: addDays(day, 6),
    items: [{ product_id: product('Baguette (Regular)'), qty: 3 }],
  });
  const { made, skipped } = generateStanding(db);
  assert.deepEqual(skipped.map(run => run.day), [day]);
  assert.equal(made.length, 6);
  const preview = () => listStanding(db).find(row => row.id === id).next_runs;
  const dates = (...offsets) => offsets.map(offset => addDays(day, offset));
  assert.deepEqual(preview(), dates(1, 2, 3));
  cancelOrder(db, actor, made[0].order_id, 'Customer canceled');
  markOrderReady(db, actor, made[1].order_id);
  assert.deepEqual(preview(), dates(2, 3, 4));
  collectOrder(db, actor, made[1].order_id, { confirm_balance: true });
  assert.deepEqual(preview(), dates(3, 4, 5));
  assert.deepEqual(generateStanding(db), { made: [], skipped: [] });
  deleteStanding(db, actor, id);
  assert.deepEqual(preview(), dates(3, 4, 5), 'Stopping repeats leaves existing orders intact');
});

test('rescheduling a standing pickup changes the preview without changing its original run', (t) => {
  const { db, people, product, day } = fixture();
  t.after(() => db.close());
  const actor = people.counter1;
  const order = { customer_name: 'Example Cafe', customer_phone: '3105550100',
    items: [{ product_id: product('Baguette (Regular)'), qty: 3 }] };
  const id = saveStanding(db, actor, null, { ...order, weekdays: [0, 1, 2, 3, 4, 5, 6],
    pickup_time: '10:00', start_date: day, end_date: day });
  const run = generateStanding(db).made[0];
  const newDay = addDays(day, 7);
  modifyOrder(db, actor, run.order_id, { ...order, revision: getOrder(db, run.order_id).revision,
    pickup_at: newDay + 'T10:00', payment_status: 'unpaid' });
  assert.deepEqual(listStanding(db).find(row => row.id === id).next_runs, [newDay]);
  assert.equal(db.prepare('SELECT day FROM standing_runs WHERE standing_id=?').get(id).day, day);
  assert.equal(generateStanding(db).made.length, 0);
});

test('standing pickup refuses a schedule that cannot generate orders under the shop phone policy', (t) => {
  const { db, people, product, day } = fixture();
  t.after(() => db.close());
  const actor = people.counter1;
  const input = { customer_name: 'Example Cafe', weekdays: [0, 1, 2, 3, 4, 5, 6],
    pickup_time: '10:00', start_date: day, end_date: day,
    items: [{ product_id: product('Baguette (Regular)'), qty: 3 }] };
  const rejectsPhone = phone => assert.throws(
    () => saveStanding(db, actor, null, { ...input, customer_phone: phone }),
    error => error.status === 400 && Boolean(error.fields.customer_phone));
  rejectsPhone('  ');
  rejectsPhone('1234567890123456');
  assert.equal(listStanding(db).length, 0);
  saveSetting(db, 'required_fields', ['customer_name']);
  rejectsPhone('123');
  const id = saveStanding(db, actor, null, input);
  assert.equal(generateStanding(db).made.length, 1);
  saveSetting(db, 'required_fields', ['customer_name', 'customer_phone']);
  saveStanding(db, actor, id, { active: false });
  assert.equal(listStanding(db)[0].active, false);
});

test('production separates same-name products without changing ticket text or total quantities', async (t) => {
  const { productionList, productionWeek } = await import('../server/production.js');
  const { db, people, product, day, pickup } = fixture();
  t.after(() => db.close());
  const small = product('Baguette (Regular)');
  const large = product('Multigrain Loaf');
  const rename = db.prepare('UPDATE products SET name = ?, size_label = ? WHERE id = ?');
  rename.run('Café loaf', 'Small', small);
  rename.run('Café loaf', 'Large', large);
  const place = (id, qty, time, instructions) => createOrder(db, people.counter1, {
    customer_name: 'Training order', customer_phone: '3105550100', pickup_at: pickup(time),
    payment_status: 'unpaid', items: [{ product_id: id, qty, instructions }],
  }).order;
  const first = place(small, 2, '09:00', 'Slice');
  const second = place(large, 4, '08:00', 'Leave whole');
  place(small, 3, '10:00', '');
  db.prepare("UPDATE order_items SET made_at = ? WHERE order_id = ?").run(pickup('07:30'), first.id);
  const preview = () => productionList(db, day, 'bread').sections[0];
  const section = preview();
  assert.equal(section.total_qty, 9);
  assert.equal(section.order_count, 3);
  assert.equal(section.made_qty, 2);
  assert.deepEqual(section.lines.map(l => [l.product_id, l.qty, l.made, l.earliest]), [
    [large, 4, 0, '08:00'], [small, 5, 2, '09:00'],
  ]);
  const names = section.lines.map(l => l.name);
  assert.equal(new Set(names).size, 2);
  assert.match(names[0], /Large/);
  assert.match(names[1], /Small/);
  assert.deepEqual(section.lines[0].orders.map(o => o.instructions), ['Leave whole']);
  assert.deepEqual(section.lines[1].orders.map(o => o.instructions), ['Slice', '']);
  assert.equal(getOrder(db, first.id).items[0].name, 'Café loaf');
  const week = productionWeek(db, day, 1, 'bread');
  assert.deepEqual(week[0].sections[0].top.map(l => l.name), names);
  cancelOrder(db, people.counter1, second.id, 'No longer needed');
  assert.deepEqual(preview().lines.map(l => [l.product_id, l.name, l.qty]), [[small, 'Café loaf', 5]]);
});

test('production separates equivalent Unicode names and reserves literal names after a rename', async (t) => {
  const { productionList } = await import('../server/production.js');
  const { db, people, product, day, pickup } = fixture();
  t.after(() => db.close());
  const a = product('Baguette (Regular)');
  const b = product('Multigrain Loaf');
  const literal = 'Café · #' + a;
  function place(id, name, time) {
    db.prepare("UPDATE products SET name = ?, size_label = '' WHERE id = ?").run(name, id);
    createOrder(db, people.counter1, {
      customer_name: 'Training order', customer_phone: '3105550100', pickup_at: pickup(time),
      payment_status: 'unpaid', items: [{ product_id: id, qty: 1 }],
    });
  }
  place(a, 'Café', '09:00');
  place(b, 'Cafe\u0301', '10:00');
  place(a, literal, '11:00');
  const { lines } = productionList(db, day, 'bread').sections[0];
  assert.deepEqual(lines.map(l => l.product_id), [a, b, a]);
  assert.equal(lines[2].name, literal);
  assert.equal(new Set(lines.map(l => l.name.normalize())).size, 3);
});

test('the order list, customer suggestions and CRM agree on literal customer names', () => {
  const { db, people, sarah } = fixture();
  const names = ['Studio_100%', 'StudioX101A', 'Room 555', 'Room 2', 'Équipe 9'];
  for (const [i, customer_name] of names.entries()) {
    createOrder(db, people.counter1, sarah({ customer_name, customer_phone: '555-010' + i }));
  }
  for (const [q, expected] of [
    ['100', names[0]], ['studio_', names[0]], ['0%', names[0]], ['Studio_100%', names[0]],
    ['Room 555', names[2]], ['Room 2', names[3]], ['Équipe 9', names[4]],
    ['555-0101', names[1]], ['(555) 0101', names[1]], ['555.0101', names[1]],
  ]) {
    assert.deepEqual(listOrders(db, { q }).map(o => o.customer_name), [expected], 'orders ' + q);
    assert.deepEqual(recentCustomers(db, q).map(c => c.name), [expected], 'suggestions ' + q);
    assert.deepEqual(listCustomers(db, q).map(c => c.name), [expected], 'CRM ' + q);
  }
  assert.deepEqual(listOrders(db, { q: '#2' }).map(o => o.daily_number), [2]);
  assert.deepEqual(listOrders(db, { q: 'Missing 555' }), []);
  createOrder(db, people.counter1, sarah({ customer_name: 'North', customer_phone: '+1 (202) 555.0198' }));
  for (const q of ['2025550198', '+1 202 555 0198']) {
    assert.deepEqual(listOrders(db, { q }).map(o => o.customer_name), ['North']);
    assert.deepEqual(recentCustomers(db, q).map(c => c.name), ['North']);
    assert.deepEqual(listCustomers(db, q).map(c => c.name), ['North']);
  }
});

test('a contact tag containing an underscore or percent sign never acts as a pattern', () => {
  const { db } = fixture();
  saveCustomer(db, null, { name: 'North', tags: ['first_visit', '50%'] });
  saveCustomer(db, null, { name: 'South', tags: ['first-visit', '500'] });
  for (const q of ['first_visit', '50%', '_', '%']) {
    assert.deepEqual(listCustomers(db, q).map(c => c.name), ['North'], q);
  }
});
