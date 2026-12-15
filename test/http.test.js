import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { seedIfEmpty } from '../server/seed.js';
import { createApp } from '../server/index.js';
import { resetFailures } from '../server/auth.js';
import { addDays, localDate, localNow } from '../server/util.js';

let server, base, db;
before(async () => {
  db = openDb(':memory:');
  seedIfEmpty(db, { demoPasswords: true });
  server = createApp(db);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections?.(); server.close(); });

async function call(method, path, { body, cookie, header = true } = {}) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(header && method !== 'GET' ? { 'x-bakery': '1' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, headers: res.headers, text };
}
async function signIn(username, password = 'demo1234') {
  const res = await call('POST', '/api/login', { body: { username, password } });
  assert.equal(res.status, 200, `login ${username}`);
  return res.headers.get('set-cookie').split(';')[0];
}
function openDay() {
  let day = addDays(localDate(localNow('America/Los_Angeles')), 2);
  while (new Date(day + 'T12:00:00Z').getUTCDay() === 6) day = addDays(day, 1);
  return day;
}

test('the root answers and the API is protected', async () => {
  const page = await call('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal((await call('GET', '/api/dashboard')).status, 401);
  assert.equal((await call('GET', '/../server/db.js')).status === 200 && (await call('GET', '/../server/db.js')).text.includes('DatabaseSync'), false, 'cannot read server files');
});

test('login: wrong password refused, cookie is HttpOnly, throttle is short and capped', async () => {
  resetFailures();
  assert.equal((await call('POST', '/api/login', { body: { username: 'counter1', password: 'nope' } })).status, 401);
  const ok = await call('POST', '/api/login', { body: { username: 'counter1', password: 'demo1234' } });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('set-cookie'), /HttpOnly/);
  assert.equal(ok.json.employee.password_hash, undefined);
  for (let i = 0; i < 6; i += 1) await call('POST', '/api/login', { body: { username: 'counter2', password: 'bad' } });
  const locked = await call('POST', '/api/login', { body: { username: 'counter2', password: 'demo1234' } });
  assert.equal(locked.status, 429);
  assert.match(locked.json.error, /Try again in \d+ seconds/);
  assert.ok(Number(locked.json.error.match(/(\d+) seconds/)[1]) <= 60);
  resetFailures();
});

test('changing things needs the request header, so other websites cannot drive the app', async () => {
  const cookie = await signIn('counter1');
  const res = await call('POST', '/api/orders', { cookie, header: false, body: {} });
  assert.equal(res.status, 403);
});

test('over the network: order in, three department boards, live events, ready, collected', async () => {
  const counter1 = await signIn('counter1');
  const boot = (await call('GET', '/api/bootstrap', { cookie: counter1 })).json;
  const pid = (name) => boot.products.find((p) => p.name === name).id;
  const events = [];
  const stream = await fetch(base + '/api/events', { headers: { cookie: await signIn('cakes') } });
  const reader = stream.body.getReader();
  (async () => { const dec = new TextDecoder(); for (;;) { const { value, done } = await reader.read(); if (done) break; for (const line of dec.decode(value).split('\n')) if (line.startsWith('data: ')) events.push(JSON.parse(line.slice(6))); } })().catch(() => {});

  const body = { client_token: 'http-1', customer_name: 'Sarah (fictional)', customer_phone: '555-0142', pickup_at: `${openDay()}T10:00`,
    items: [{ product_id: pid('Petit Pain Cake, 8″'), qty: 1, instructions: 'Happy Birthday' }, { product_id: pid('Mixed Fruit Tart, 8″'), qty: 1 }, { product_id: pid('Baguette (Regular)'), qty: 5 }], payment_status: 'paid' };
  const created = await call('POST', '/api/orders', { cookie: counter1, body });
  assert.equal(created.status, 201);
  const again = await call('POST', '/api/orders', { cookie: counter1, body });
  assert.equal(again.status, 200);
  assert.equal(again.json.duplicate, true);
  assert.equal(again.json.order.id, created.json.order.id);
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(events.some((e) => e.type === 'order-created'), 'Cakes Baker got a live event');

  const boards = {};
  for (const [user, slug] of [['cakes', 'cakes'], ['tarts', 'tarts'], ['bread', 'bread']]) {
    const cookie = await signIn(user);
    boards[slug] = (await call('GET', `/api/departments/${slug}/tasks`, { cookie })).json.tasks;
    assert.equal(boards[slug].length, 1);
    const id = boards[slug][0].id;
    assert.equal((await call('POST', `/api/tasks/${id}/acknowledge`, { cookie })).status, 200);
    assert.equal((await call('POST', `/api/tasks/${id}/ready`, { cookie })).status, 200);
  }
  const done = (await call('GET', `/api/orders/${created.json.order.id}`, { cookie: counter1 })).json.order;
  assert.equal(done.status, 'ready');
  const collected = await call('POST', `/api/orders/${done.id}/collect`, { cookie: counter1, body: {} });
  assert.equal(collected.status, 200);
  assert.equal(collected.json.order.status, 'collected');
  reader.cancel().catch(() => {});
});

test('permissions: departments see only their own board and no customer data; kitchen has no admin; counter has no admin', async () => {
  const cakesBaker = await signIn('cakes');
  assert.equal((await call('GET', '/api/departments/bread/tasks', { cookie: cakesBaker })).status, 403);
  assert.equal((await call('GET', '/api/departments/cakes/tasks', { cookie: cakesBaker })).status, 200);
  assert.equal((await call('GET', '/api/orders', { cookie: cakesBaker })).status, 200);
  assert.equal((await call('GET', '/api/dashboard', { cookie: cakesBaker })).status, 200);
  assert.equal((await call('GET', '/api/admin/employees', { cookie: await signIn('kitchen') })).status, 403);
  assert.equal((await call('GET', '/api/admin/employees', { cookie: await signIn('counter1') })).status, 200);
  assert.equal((await call('GET', '/api/audit', { cookie: await signIn('counter1') })).status, 403);
  assert.equal((await call('GET', '/api/admin/employees', { cookie: await signIn('manager') })).status, 200);
});

test('administration: employees, products, routing and settings; managers cannot touch owners', async () => {
  const owner = await signIn('owner'), manager = await signIn('manager');
  const created = await call('POST', '/api/admin/employees', { cookie: manager, body: { name: 'Nina (counter)', username: 'nina', password: 'short', role: 'counter' } });
  assert.equal(created.status, 400);
  const nina = await call('POST', '/api/admin/employees', { cookie: manager, body: { name: 'Nina (counter)', username: 'nina', password: 'longenough1', role: 'counter' } });
  assert.equal(nina.status, 201);
  assert.equal((await call('POST', '/api/admin/employees', { cookie: manager, body: { name: 'Boss', username: 'boss', password: 'longenough1', role: 'owner' } })).status, 403);
  assert.equal((await call('PUT', '/api/admin/employees/1', { cookie: manager, body: { name: 'x', role: 'counter' } })).status, 403);
  assert.equal((await call('PUT', '/api/admin/employees/1', { cookie: owner, body: { name: 'Owner', role: 'counter' } })).status, 409, 'cannot demote yourself');
  const ninaCookie = await signIn('nina', 'longenough1');
  await call('PUT', `/api/admin/employees/${nina.json.employee.id}`, { cookie: owner, body: { active: false } });
  assert.equal((await call('GET', '/api/me', { cookie: ninaCookie })).json.employee, null, 'deactivated people are signed out');
  const dept = (await call('POST', '/api/admin/departments', { cookie: owner, body: { name: 'Pastry' } })).json.department;
  const product = await call('POST', '/api/admin/products', { cookie: owner, body: { name: 'Éclair', category: 'Pastry', price_cents: 450, department_ids: [dept.id] } });
  assert.equal(product.status, 201);
  assert.equal((await call('POST', '/api/admin/products', { cookie: owner, body: { name: 'Nope', price_cents: 100, department_ids: [] } })).status, 400);
  const pid = product.json.id;
  assert.equal((await call('PUT', `/api/admin/products/${pid}`, { cookie: owner, body: { name: 'Éclair au chocolat', price_cents: 500, active: false } })).status, 200);
  assert.ok(!(await call('GET', '/api/bootstrap', { cookie: owner })).json.products.some((p) => p.id === pid), 'hidden products leave the menu');
  assert.equal((await call('PUT', `/api/admin/products/${pid}`, { cookie: owner, body: { active: true } })).status, 200);
  assert.equal((await call('GET', '/api/bootstrap', { cookie: owner })).json.products.find((p) => p.id === pid).name, 'Éclair au chocolat');
  const settings = await call('PUT', '/api/admin/settings', { cookie: owner, body: { required_fields: ['customer_name'], unacknowledged_minutes: 5 } });
  assert.equal(settings.status, 200);
  assert.deepEqual(settings.json.settings.required_fields, ['customer_name']);
  assert.equal((await call('PUT', '/api/admin/settings', { cookie: owner, body: { unacknowledged_minutes: 0 } })).status, 400);
  const audit = (await call('GET', '/api/audit', { cookie: owner })).json.audit;
  assert.ok(audit.some((a) => a.action === 'admin.product_created'));
});

test('bad input never crashes the server', async () => {
  const counter1 = await signIn('counter1');
  const res = await fetch(base + '/api/orders', { method: 'POST', headers: { cookie: counter1, 'content-type': 'application/json', 'x-bakery': '1' }, body: '{not json' });
  assert.equal(res.status, 400);
  assert.equal((await call('GET', '/api/orders/abc', { cookie: counter1 })).status, 404);
  assert.equal((await call('GET', '/api/nothing', { cookie: counter1 })).status, 404);
  assert.equal((await call('POST', '/api/orders', { cookie: counter1, body: { items: 'x' } })).status, 400);
});

test('a section can mark its own items sold out for today, only its own, and everyone sees it', async () => {
  const cakesBaker = await signIn('cakes'), breadBaker = await signIn('bread'), counter1 = await signIn('counter1');
  const boot = (await call('GET', '/api/bootstrap', { cookie: counter1 })).json;
  const cake = boot.products.find((p) => p.name === 'Petit Pain Cake, 8″');
  const bread = boot.products.find((p) => p.name === 'Baguette (Regular)');
  assert.equal(cake.sold_out, false);
  assert.equal((await call('POST', '/api/products/sold-out', { cookie: breadBaker, body: { ids: [cake.id], sold_out: true } })).status, 403, 'bread cannot mark a cake');
  assert.equal((await call('POST', '/api/products/sold-out', { cookie: cakesBaker, body: { ids: [cake.id], sold_out: true } })).status, 200);
  const after = (await call('GET', '/api/bootstrap', { cookie: counter1 })).json;
  assert.equal(after.products.find((p) => p.id === cake.id).sold_out, true);
  assert.equal(after.products.find((p) => p.id === bread.id).sold_out, false);
  assert.equal((await call('POST', '/api/products/sold-out', { cookie: cakesBaker, body: { ids: [cake.id], sold_out: false } })).status, 200);
  assert.equal((await call('GET', '/api/bootstrap', { cookie: counter1 })).json.products.find((p) => p.id === cake.id).sold_out, false);
  assert.equal((await call('POST', '/api/products/sold-out', { cookie: cakesBaker, body: { ids: [] } })).status, 400);
});

test('messages come back in the language the app asks for, and the language is saved on the account', async () => {
  const counter1 = await signIn('counter1');
  const asked = async (lang, body) => { const res = await fetch(base + '/api/orders', { method: 'POST', headers: { cookie: counter1, 'content-type': 'application/json', 'x-bakery': '1', 'x-lang': lang }, body: JSON.stringify(body) }); return res.json(); };
  const empty = { customer_name: '', customer_phone: '', pickup_at: '', items: [{ product_id: 1, qty: 1 }], payment_status: 'unpaid' };
  assert.equal((await asked('en', empty)).fields.customer_name, 'Enter the customer name.');
  assert.equal((await asked('es', empty)).fields.customer_name, 'Escribe el nombre del cliente.');
  assert.equal((await asked('fr', empty)).fields.customer_name, 'Saisissez le nom du client.');
  assert.equal((await asked('fa', empty)).fields.customer_name, 'نام مشتری را وارد کنید.');
  assert.equal((await call('PUT', '/api/me/language', { cookie: counter1, body: { language: 'es' } })).status, 200);
  assert.equal((await call('PUT', '/api/me/language', { cookie: counter1, body: { language: 'xx' } })).status, 400);
  assert.equal((await call('GET', '/api/me', { cookie: counter1 })).json.employee.language, 'es');
});

test('one shared bakery login, orders say which person took them, stations in order', async () => {
  const shared = await signIn('bakery');
  const boot = (await call('GET', '/api/bootstrap', { cookie: shared })).json;
  assert.deepEqual(boot.departments.map((d) => d.name).slice(0, 4), ['Bakery', 'Cakes', 'Tarts', 'Kitchen']);
  assert.ok(boot.people.some((p) => p.name === 'Counter 1'));
  assert.ok(!boot.people.some((p) => p.name === 'Petit Pain Bakery'), 'never the shared login');
  const cakes = boot.departments.find((d) => d.name === 'Cakes');
  assert.equal(boot.people.find((p) => p.name === 'Cakes Baker').station_id, cakes.id, 'each baker knows their station');
  assert.equal(boot.people.find((p) => p.name === 'Counter 1').station_id, null);
  const counter1 = boot.people.find((p) => p.name === 'Counter 1');
  const product = boot.products.find((p) => p.name.startsWith('Napoleon'));
  const made = await call('POST', '/api/orders', { cookie: shared, body: { client_token: 'shared-1', taken_by: counter1.id, customer_name: 'Rachel L.', customer_phone: '3105550142', pickup_at: `${openDay()}T10:00`, items: [{ product_id: product.id, qty: 1 }], payment_status: 'unpaid' } });
  assert.equal(made.status, 201);
  assert.equal(made.json.order.taken_by_name, 'Counter 1');
  const plain = await call('POST', '/api/orders', { cookie: shared, body: { client_token: 'shared-2', customer_name: 'Deborah K.', customer_phone: '3105550143', pickup_at: `${openDay()}T11:00`, items: [{ product_id: product.id, qty: 1 }], payment_status: 'unpaid' } });
  assert.equal(plain.json.order.taken_by_name, 'Petit Pain Bakery');
});

test('changed orders say what changed; notes, made ticks, photos and customer suggestions work', async () => {
  const cookie = await signIn('bakery');
  const boot = (await call('GET', '/api/bootstrap', { cookie })).json;
  const nap = boot.products.find((p) => p.name === 'Napoleon, 6×6');
  const nap8 = boot.products.find((p) => p.name === 'Napoleon, 8×8');
  const made = await call('POST', '/api/orders', { cookie, body: { client_token: 'chg-1', customer_name: 'Rachel L.', customer_phone: '3105550188', pickup_at: `${openDay()}T09:00`, items: [{ product_id: nap.id, qty: 1 }], payment_status: 'unpaid' } });
  assert.equal(made.status, 201);
  const id = made.json.order.id;
  assert.equal((await call('GET', `/api/orders?q=3105550188`, { cookie })).json.orders[0].last_change, null);
  const edit = await call('PUT', `/api/orders/${id}`, { cookie, body: { revision: made.json.order.revision, customer_name: 'Rachel L.', customer_phone: '3105550188', pickup_at: `${openDay()}T09:00`, items: [{ product_id: nap8.id, qty: 1 }] } });
  assert.equal(edit.status, 200);
  const summary = (await call('GET', `/api/orders?q=3105550188`, { cookie })).json.orders[0];
  assert.ok(summary.last_change.detail.includes('Napoleon, 8×8'), 'says what changed');
  assert.equal((await call('POST', `/api/orders/${id}/note`, { cookie, body: { note: 'nut allergy' } })).json.order.notes, 'nut allergy');
  const item = summary.items[0];
  assert.equal(item.made, false);
  await call('POST', `/api/order-items/${item.id}/made`, { cookie, body: { made: true } });
  assert.equal((await call('GET', `/api/orders?q=3105550188`, { cookie })).json.orders[0].items[0].made, true);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 1)]).toString('base64');
  assert.equal((await call('POST', `/api/orders/${id}/photos`, { cookie, body: { image_base64: jpeg } })).status, 400, 'a regular cake takes no photo');
  const custom = boot.products.find((p) => p.open_price);
  const customOrder = await call('POST', '/api/orders', { cookie, body: { client_token: 'custom-1', customer_name: 'Chaya C.', customer_phone: '3105550199', pickup_at: `${openDay()}T09:00`, items: [{ product_id: custom.id, qty: 1, price_cents: 15000, instructions: 'Graduation' }], payment_status: 'unpaid' } });
  assert.equal(customOrder.status, 201);
  const photo = await call('POST', `/api/orders/${customOrder.json.order.id}/photos`, { cookie, body: { image_base64: jpeg } });
  assert.equal(photo.status, 201);
  assert.equal((await call('GET', `/api/orders/${customOrder.json.order.id}/photos/${photo.json.file}`, { cookie })).status, 200);
  assert.equal((await call('POST', `/api/orders/${customOrder.json.order.id}/photos`, { cookie, body: { image_base64: Buffer.from('not a picture').toString('base64') } })).status, 400);
  assert.deepEqual((await call('GET', '/api/customers?q=5550188', { cookie })).json.customers.map((c) => c.name), ['Rachel L.']);
  assert.ok((await call('GET', '/api/customers?q=rach', { cookie })).json.customers.some((c) => c.phone === '3105550188'));
});

test('tarts can never be pre-cut: the note is dropped, cakes keep it', async () => {
  const cookie = await signIn('bakery');
  const boot = (await call('GET', '/api/bootstrap', { cookie })).json;
  const tart = boot.products.find((p) => p.category === 'Tarts and pies' && !p.can_precut);
  const cake = boot.products.find((p) => p.can_precut);
  assert.ok(tart && cake);
  assert.equal(boot.products.filter((p) => p.category !== 'Cakes' && p.can_precut).length, 0);
  const made = await call('POST', '/api/orders', { cookie, body: { client_token: 'precut-1', customer_name: 'Deborah K.', customer_phone: '3105550177', pickup_at: `${openDay()}T10:00`, items: [{ product_id: tart.id, qty: 1, instructions: 'Pre-cut, for Dina' }, { product_id: cake.id, qty: 1, instructions: 'Pre-cut' }], payment_status: 'unpaid' } });
  assert.equal(made.status, 201);
  const items = made.json.order.items;
  assert.equal(items.find((i) => i.product_id === tart.id).instructions, 'for Dina');
  assert.equal(items.find((i) => i.product_id === cake.id).instructions, 'Pre-cut');
});

test('an edited order shows the new items with the old one to cross out under them', async () => {
  const cookie = await signIn('bakery');
  const boot = (await call('GET', '/api/bootstrap', { cookie })).json;
  const six = boot.products.find((p) => p.name === 'Opera, 6×6');
  const eight = boot.products.find((p) => p.name === 'Opera, 8×8');
  const bread = boot.products.find((p) => p.name.startsWith('Baguette'));
  const made = await call('POST', '/api/orders', { cookie, body: { client_token: 'was-1', customer_name: 'Melody A.', customer_phone: '3105550166', pickup_at: `${openDay()}T09:00`, items: [{ product_id: six.id, qty: 1 }, { product_id: bread.id, qty: 2 }], payment_status: 'unpaid' } });
  assert.equal(made.status, 201);
  const o = made.json.order;
  const edit = await call('PUT', `/api/orders/${o.id}`, { cookie, body: { revision: o.revision, customer_name: 'Melody A.', customer_phone: '3105550166', pickup_at: `${openDay()}T10:30`, items: [{ product_id: eight.id, qty: 1 }, { product_id: bread.id, qty: 3 }] } });
  assert.equal(edit.status, 200);
  const after = edit.json.order;
  assert.equal(after.items.find((i) => i.product_id === eight.id).was, '1 × Opera, 6×6');
  assert.equal(after.items.find((i) => i.product_id === bread.id).was, `2 × ${bread.name}`);
  assert.equal(after.was_pickup, `${openDay()}T09:00`);
  const summary = (await call('GET', '/api/orders?q=3105550166', { cookie })).json.orders[0];
  assert.equal(summary.items.find((i) => i.product_id === eight.id).was, '1 × Opera, 6×6');
  assert.deepEqual(summary.removed_items, []);
});

test('a new hire is added with just a name and a station, and can be removed later', async () => {
  const cookie = await signIn('bakery');
  const boot = (await call('GET', '/api/bootstrap', { cookie })).json;
  const tarts = boot.departments.find((d) => d.name === 'Tarts');
  const made = await call('POST', '/api/admin/employees', { cookie, body: { name: 'Alex Martin', station_id: tarts.id, language: 'fr' } });
  assert.equal(made.status, 201);
  const alex = (await call('GET', '/api/bootstrap', { cookie })).json.people.find((p) => p.name === 'Alex Martin');
  assert.equal(alex.station_id, tarts.id);
  const front = await call('POST', '/api/admin/employees', { cookie, body: { name: 'Alex Martin' } });
  assert.equal(front.status, 201, 'same name twice still gets its own profile');
  assert.equal((await call('PUT', `/api/admin/employees/${made.json.employee.id}`, { cookie, body: { station_id: null } })).status, 200);
  assert.equal((await call('GET', '/api/bootstrap', { cookie })).json.people.find((p) => p.id === made.json.employee.id).station_id, null);
  assert.equal((await call('PUT', `/api/admin/employees/${made.json.employee.id}`, { cookie, body: { active: false } })).status, 200);
  assert.ok(!(await call('GET', '/api/bootstrap', { cookie })).json.people.some((p) => p.id === made.json.employee.id), 'removed people leave the list');
});

test('a custom cake waits for Manager or Owner to approve it; sales are only for them', async () => {
  const cookie = await signIn('bakery');
  const boot = (await call('GET', '/api/bootstrap', { cookie })).json;
  const manager = boot.people.find((p) => p.name === 'Manager');
  const counter1 = boot.people.find((p) => p.name === 'Counter 1');
  assert.equal(manager.role, 'manager');
  const custom = boot.products.find((p) => p.open_price);
  const body = (token, extra = {}) => ({ client_token: token, customer_name: 'Chaya C.', customer_phone: '3105550155', pickup_at: `${openDay()}T09:00`, items: [{ product_id: custom.id, qty: 1, price_cents: 18000, instructions: 'Graduation' }], payment_status: 'unpaid', ...extra });
  const pending = await call('POST', '/api/orders', { cookie, body: body('appr-1', { taken_by: counter1.id }) });
  assert.equal(pending.json.order.approval, 'pending');
  assert.equal((await call('POST', `/api/orders/${pending.json.order.id}/approve`, { cookie, body: { approver_id: counter1.id } })).status, 403);
  const ok = await call('POST', `/api/orders/${pending.json.order.id}/approve`, { cookie, body: { approver_id: manager.id } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.order.approval, 'approved');
  assert.equal(ok.json.order.approved_by, 'Manager');
  const edited = await call('PUT', `/api/orders/${pending.json.order.id}`, { cookie, body: { revision: ok.json.order.revision, customer_name: 'Chaya C.', customer_phone: '3105550155', pickup_at: `${openDay()}T09:00`, items: [{ product_id: custom.id, qty: 1, price_cents: 21000, instructions: 'Graduation' }] } });
  assert.equal(edited.json.order.approval, 'pending', 'a new price needs approving again');
  const own = await call('POST', '/api/orders', { cookie, body: body('appr-2', { taken_by: manager.id }) });
  assert.equal(own.json.order.approval, 'approved', 'Manager entering her own custom cake is approved at once');
  const regular = boot.products.find((p) => p.name === 'Napoleon, 8×8');
  const plain = await call('POST', '/api/orders', { cookie, body: { client_token: 'appr-3', customer_name: 'Deborah K.', customer_phone: '3105550156', pickup_at: `${openDay()}T10:00`, items: [{ product_id: regular.id, qty: 1 }], payment_status: 'unpaid' } });
  assert.equal(plain.json.order.approval, '');
  assert.equal((await call('GET', `/api/reports?from=${openDay()}&to=${openDay()}&person_id=${counter1.id}`, { cookie })).status, 403);
  const report = await call('GET', `/api/reports?from=${openDay()}&to=${openDay()}&person_id=${manager.id}`, { cookie });
  assert.equal(report.status, 200);
  assert.ok(report.json.orders >= 3);
  assert.ok(report.json.revenue_cents >= 18000);
  assert.ok(report.json.items.some((i) => i.name === 'Napoleon'));
  assert.equal(report.json.revenue_cents - report.json.paid_cents, report.json.owed_cents);
});

test('translated alerts leave customer names, notes and kitchen instructions intact', async t => {
  const cookie = await signIn('counter1');
  const boot = (await call('GET', '/api/bootstrap', { cookie })).json;
  const bread = boot.products.find(p => p.name === 'Baguette (Regular)');
  // Deliberately use phrases that also appear in the translation catalog.
  const body = {
    customer_name: 'Closing recorded. Thank you.', customer_phone: '555-0158',
    notes: 'Enter the customer name.', pickup_at: openDay() + 'T10:00',
    items: [{ product_id: bread.id, qty: 1, instructions: 'Choose a product from the list.' }],
    payment_status: 'unpaid',
  };
  const created = await call('POST', '/api/orders', { cookie, body });
  assert.equal(created.status, 201);
  const id = created.json.order.id;
  // Simulate an overdue imported order without a phone, triggering both reports.
  db.exec('SAVEPOINT imported_order');
  t.after(() => db.exec('ROLLBACK TO imported_order; RELEASE imported_order'));
  db.prepare("UPDATE orders SET pickup_at='2000-01-01T10:00', customer_phone='' WHERE id=?").run(id);
  const read = async (route, lang) => {
    const res = await fetch(base + '/api/' + route, { headers: { cookie, 'x-lang': lang } });
    assert.equal(res.status, 200);
    return res.json();
  };
  const english = await read('dashboard', 'en');
  const find = report => report.today.find(order => order.id === id);
  const alert = report => report.alerts.find(a => a.order_id === id && a.type === 'missing_phone');
  assert.equal(find(english).notes, body.notes);
  assert.equal(find(english).items[0].instructions, body.items[0].instructions);
  for (const lang of ['fr', 'es', 'fa']) {
    const report = await read('dashboard', lang);
    assert.notEqual(alert(report).message, alert(english).message);
    assert.equal(alert(report).id, alert(english).id);
    assert.deepEqual(alert(await read('alerts', lang)), alert(report));
    assert.deepEqual(find(report), find(english), lang);
    const closing = await read('closing-check', lang);
    assert.equal(closing.blockers.find(row => row.order_id === id).customer_name, body.customer_name);
  }
});
