(function () {
const __defs = {}, __cache = {};
function __require(id) { if (__cache[id]) return __cache[id].exports; const m = { exports: {} }; __cache[id] = m; __defs[id](m.exports); return m.exports; }
__defs["ios/DemoEngine/entry.js"] = function (exports) {
__require("ios/DemoEngine/shims/globals.js");
const httpShim = __require("ios/DemoEngine/shims/http.js");
const { createApp } = __require("server/index.js");
const { createOrder, taskAction, collectOrder } = __require("server/orders.js");
const { getSettings } = __require("server/db.js");
const { localNow, addDays } = __require("server/util.js");
const { openDb } = __require("server/db.js");
const { seedDemoExtras } = __require("server/demo.js");
const { seedIfEmpty, applyPhotos, applyPrecut, applyRenames, applyExtras, applyCafeAddOns, applyMenuAdditions, applySharedLogin, applyPhotoFixes } = __require("server/seed.js");

const native = globalThis.__native;
const live = new Map();

globalThis.__start = (file) => {
  process.env.BAKERY_DB = file;
  const db = openDb(file);
  seedIfEmpty(db, { demoPasswords: true });
  applySharedLogin(db, { demoPasswords: true });
  applyRenames(db);
  applyExtras(db);
  applyCafeAddOns(db);
  applyMenuAdditions(db);
  applyPhotoFixes(db);
  applyPhotos(db);
  applyPrecut(db);
  try { seedSampleOrders(db); } catch (error) { native.log('sample orders: ' + JSON.stringify(error.fields || error.message)); }
  try { seedDemoExtras(db); } catch (error) { native.log('demo extras: ' + JSON.stringify(error.fields || error.message)); }
  try { seedPastOrders(db); } catch (error) { native.log('past orders: ' + JSON.stringify(error.fields || error.message)); }
  createApp(db);
};


function seedSampleOrders(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM orders').get().n) return;
  const settings = getSettings(db);
  const now = localNow(settings.timezone);
  const person = (username) => { const r = db.prepare('SELECT * FROM employees WHERE username = ?').get(username); return { id: r.id, name: r.name, role: r.role, department_id: r.department_id }; };
  const counter = person('counter1');
  const product = (name) => db.prepare('SELECT id FROM products WHERE name = ?').get(name).id;
  const openDay = (offset) => { let day = addDays(now.slice(0, 10), offset); while (settings.closed_weekdays.includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, 1); return day; };
  const later = now.slice(11, 16) < '12:00';
  const make = (name, phone, day, time, items, pay) => createOrder(db, counter, { client_token: `demo-${name}`, customer_name: name, customer_phone: phone, pickup_at: `${day}T${time}`,
    items: items.map(([n, qty, instructions]) => ({ product_id: product(n), qty, instructions: instructions || '' })), ...pay });
  const unpaid = { payment_status: 'unpaid', paid_cents: 0, payment_method: '' };
  const first = make('Dana L.', '310-555-0101', openDay(1), '10:00', [['Royal Chocolate, 8×8', 1, 'Write "Happy Birthday Noa"'], ['Mixed Fruit Tart, 8″', 1], ['Croissant, Regular', 4]], { payment_status: 'partial', paid_cents: 5000, payment_method: 'Cash' }).order;
  make('Office lunch', '310-555-0102', openDay(2), '12:00', [['Croissant, Mini', 40], ['Pain au Chocolat, Mini', 30], ['Almond Croissant, Mini', 20], ['Catering Caesar Salad, Big', 2]], unpaid);
  const paid = { payment_status: 'paid', paid_cents: undefined, payment_method: 'Card' };
  const minutes = Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16));
  const slot = (k) => { const m = Math.ceil((minutes + 30 + k * 30) / 15) * 15; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const todayOrder = (k, ...args) => { try { return make(args[0], args[1], openDay(0), slot(k), args[2], args[3]).order; } catch { return make(args[0], args[1], openDay(1), later ? '13:30' : `${9 + k}:30`, args[2], args[3]).order; } };
  todayOrder(0, 'Avi M.', '310-555-0103', [['Pain au Chocolat, Regular', 2], ['Almond Croissant, Regular', 2], ['Pain au Raisin, Regular', 1]], paid);
  const pickedUp = todayOrder(1, 'Marc D.', '310-555-0106', [['Opera, 6×6', 1, 'Write "Bravo Julie"'], ['Croissant, Regular', 2]], paid);
  for (const task of pickedUp.tasks) taskAction(db, person(task.department_slug), task.id, 'ready');
  try { collectOrder(db, counter, pickedUp.id); } catch {}
  const readyToday = todayOrder(2, 'Léa S.', '310-555-0107', [['Tart Tatin, 8″', 1], ['Pecan Pie, 8″', 1]], paid);
  for (const task of readyToday.tasks) taskAction(db, person(task.department_slug), task.id, 'ready');
  const waiting = todayOrder(3, 'Sophie R.', '310-555-0108', [['Paris-Brest, 9″', 1], ['St. Honoré, 6″', 1, 'Write "Joyeux anniversaire"']], { payment_status: 'partial', paid_cents: 3000, payment_method: 'Cash' });
  for (const task of waiting.tasks) taskAction(db, person(task.department_slug), task.id, 'start');
  const ready = make('Rachel B.', '310-555-0104', openDay(1), '08:00', [['Chocolate Chip Brioche', 3], ['Country Sourdough Loaf', 2]], { payment_status: 'paid', paid_cents: undefined, payment_method: 'Card' }).order;
  for (const task of ready.tasks) taskAction(db, person('bread'), task.id, 'ready');
  const started = make('Tomer K.', '310-555-0105', openDay(1), '11:00', [['Black Forest, ½ sheet (30–50)', 1, 'Write "Congratulations"']], { payment_status: 'partial', paid_cents: 8000, payment_method: 'Zelle' }).order;
  for (const task of started.tasks) taskAction(db, person('cakes'), task.id, 'start');
  for (const task of first.tasks.filter((t) => t.department_slug === 'bread')) taskAction(db, person('bread'), task.id, 'acknowledge');
}


function seedPastOrders(db) {
  if (db.prepare("SELECT 1 FROM orders WHERE client_token = 'past-1'").get()) return;
  const settings = getSettings(db);
  const now = localNow(settings.timezone);
  const person = (username) => { const r = db.prepare('SELECT * FROM employees WHERE username = ?').get(username); return { id: r.id, name: r.name, role: r.role, department_id: r.department_id }; };
  const counter = person('counter1');
  const product = (name) => db.prepare('SELECT id FROM products WHERE name = ?').get(name).id;
  const openDay = (offset) => { let day = addDays(now.slice(0, 10), offset); while (settings.closed_weekdays.includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, 1); return day; };
  const regulars = [['Avi M.', '310-555-0103', 22], ['Dana L.', '310-555-0101', 13], ['Maya T.', '310-555-0100', 10], ['Rachel B.', '310-555-0104', 8], ['Marc D.', '310-555-0106', 7], ['Sophie R.', '310-555-0108', 5], ['Léa S.', '310-555-0107', 4], ['Hannah W.', '310-555-0166', 3], ['Tomer K.', '310-555-0105', 2], ['Office lunch', '310-555-0102', 1]];
  const baskets = [[['Croissant, Regular', 6]], [['Pain au Chocolat, Regular', 4], ['Almond Croissant, Regular', 2]], [['Country Sourdough Loaf', 2]], [['Chocolate Chip Brioche', 2], ['Croissant, Regular', 4]], [['Pain au Raisin, Regular', 3], ['Pain au Chocolat, Regular', 3]], [['Almond Croissant, Regular', 4]]];
  const futureDay = openDay(3);
  let k = 0;
  for (const [name, phone, count] of regulars) for (let i = 0; i < count; i++) {
    k++;
    let day = addDays(now.slice(0, 10), -(3 + Math.round((i + 1) * 330 / (count + 1)) + (k % 5)));
    while (settings.closed_weekdays.includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, -1);
    const time = ['08:30', '09:15', '10:00', '11:30', '13:00', '15:30'][k % 6];
    try {
      const { order } = createOrder(db, counter, { client_token: `past-${k}`, customer_name: name, customer_phone: phone, pickup_at: `${futureDay}T${time}`,
        items: baskets[k % baskets.length].map(([n, qty]) => ({ product_id: product(n), qty, instructions: '' })), payment_status: 'paid', paid_cents: undefined, payment_method: k % 3 ? 'Card' : 'Cash' });
      for (const task of order.tasks) taskAction(db, person(task.department_slug), task.id, 'ready');
      collectOrder(db, counter, order.id);
      const at = `${day}T${time}`;
      db.prepare('UPDATE orders SET pickup_at = ?, created_at = ?, updated_at = ?, collected_at = ? WHERE id = ?').run(at, `${addDays(day, -2)}T10:00:00`, `${at}:00`, `${at}:00`, order.id);
      db.prepare('UPDATE tasks SET created_at = ?, updated_at = ?, ready_at = ? WHERE order_id = ?').run(`${addDays(day, -2)}T10:00:00`, `${at}:00`, `${day}T07:00:00`, order.id);
      db.prepare('UPDATE payments SET recorded_at = ? WHERE order_id = ?').run(`${addDays(day, -2)}T10:00:00`, order.id);
    } catch { }
  }
}

function makeReq(method, url, headers, body) {
  const listeners = {};
  const chunks = body ? [Buffer.from(body)] : [];
  return {
    method, url, headers,
    on(event, fn) { (listeners[event] ||= []).push(fn); },
    emit(event) { (listeners[event] || []).forEach((fn) => fn()); },
    [Symbol.asyncIterator]() { let i = 0; return { next: async () => (i < chunks.length ? { value: chunks[i++], done: false } : { done: true }) }; },
  };
}

function makeRes(id) {
  const listeners = [];
  let status = 200, sent = false, done = false;
  const headers = {};
  const head = () => { if (!sent) { sent = true; res.headersSent = true; native.respond(id, 'head', JSON.stringify({ status, headers })); } };
  const body = (data) => {
    if (typeof data === 'string') native.respond(id, 'text', data);
    else if (data && data.length) native.respond(id, 'base64', Buffer.from(data).toString('base64'));
  };
  const res = {
    headersSent: false,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    writeHead(s, h = {}) { status = s; for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = v; },
    write(data) { head(); body(data); },
    end(data) { if (done) return; done = true; head(); if (data) body(data); native.respond(id, 'end', ''); listeners.splice(0).forEach((fn) => fn()); },
    on(event, fn) { if (event === 'close') listeners.push(fn); },
  };
  return res;
}

globalThis.__handle = (id, method, url, headersJson, body) => {
  const req = makeReq(method, url, JSON.parse(headersJson), body);
  const res = makeRes(id);
  live.set(id, { req, res });
  Promise.resolve(httpShim.lastServer.handler(req, res)).catch((error) => {
    native.log('handler error ' + ((error && error.stack) || error));
    if (!res.headersSent) { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"Something went wrong."}'); } else res.end();
  });
};

globalThis.__close = (id) => { const entry = live.get(id); if (entry) { entry.req.emit('close'); entry.res.end(); live.delete(id); } };

};
__defs["ios/DemoEngine/shims/http.js"] = function (exports) {
let lastServer = null;
const http = {
  createServer(handler) { lastServer = { handler, on() {}, listen() {} }; return lastServer; },
};
exports.default = http;

Object.defineProperty(exports, "lastServer", { get: () => lastServer, enumerable: true });
};
__defs["server/index.js"] = function (exports) {
const http = __require("ios/DemoEngine/shims/http.js").default;
const { readFile, writeFile, mkdir } = __require("ios/DemoEngine/shims/fs-promises.js");
const { dirname, extname, join, normalize, resolve, sep } = __require("ios/DemoEngine/shims/path.js");
const { fileURLToPath, pathToFileURL } = __require("ios/DemoEngine/shims/url.js");
const { networkInterfaces } = __require("ios/DemoEngine/shims/os.js");
const { randomBytes } = __require("ios/DemoEngine/shims/crypto.js");
const { openDb, getSettings, saveSetting, tx } = __require("server/db.js");
const { login, logout, employeeFromToken, hashPassword, require: need, can, publicEmployee, hasCap } = __require("server/auth.js");
const { AppError, bad, conflict, forbidden, notFound, clean, localNow, localDate, addDays } = __require("server/util.js");
const { approveOrder, setOrderNote, setItemMade, addOrderPhoto, recentCustomers, createOrder, modifyOrder, cancelOrder, taskAction, addPayment, collectOrder, markOrderReady, reopenOrder, getOrder, listOrders, dashboard, departmentTasks, writeAudit } = __require("server/orders.js");
const { computeAlerts } = __require("server/alerts.js");
const { salesReport, reportCsv } = __require("server/reports.js");
const { closingCheck, confirmClosing } = __require("server/closing.js");
const { addClient, broadcast, heartbeat } = __require("server/events.js");
const { parseVoiceOrder } = __require("server/voiceOrder.js");
const { seedIfEmpty, fictionalDeliveryOrder, applyPhotos, applyPrecut, applyRenames, applyExtras, applyCafeAddOns, applyMenuAdditions, applySharedLogin, applyPhotoFixes, SHARED_USERNAME } = __require("server/seed.js");
const { DISCOUNTS } = __require("server/menu.js");
const { businessOf, saveBusiness } = __require("server/business.js");
const { keepBacking } = __require("server/backup.js");
const { translate, translateAll, pickLang } = __require("server/i18n.js");
const { customerFromToken } = __require("server/customers.js");
const { seedDemoExtras } = __require("server/demo.js");
const { registerExtraRoutes } = __require("server/routes-extra.js");
const { availability } = __require("server/inventory.js");
const { suggestAllergens } = __require("server/online.js");

const PUBLIC_DIR = resolve(fileURLToPath(new URL('../public', "file:///server/index.js")));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
const ROLES = ['owner', 'manager', 'counter', 'department'];

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((p) => p.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

async function readJson(req, limit = 200_000) {
  const tooLarge = () => new AppError(413, 'That request is too large.');
  if (Number(req.headers['content-length'] || 0) > limit) { req.resume?.(); throw tooLarge(); }
  const chunks = [];
  let size = 0;
  // Past the limit the rest is read and dropped rather than cut off, so the client still receives the 413.
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit * 20) break;
    if (size <= limit) chunks.push(chunk);
  }
  if (size > limit) throw tooLarge();
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw bad('That request was not valid.'); }
}

function send(res, status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(text);
}

const securityHeaders = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'",
};

function createApp(db) {
  const routes = [];
  const route = (method, pattern, handler) => {
    const keys = [];
    const regex = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    routes.push({ method, pattern, regex, keys, handler });
  };

  const publish = (result) => { if (result?.events?.length) broadcast(result.events); return result; };
  const settingsNow = () => getSettings(db);
  const allowDepartment = (actor, slug) => {
    const department = db.prepare('SELECT * FROM departments WHERE slug = ?').get(slug);
    if (!department) throw notFound('No such department.');
    if (actor.role === 'department' && actor.department_id !== department.id) throw forbidden('That is another department.');
    return department;
  };

  const cookieHeader = (name, value, maxAge) => `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
  const extra = registerExtraRoutes(route, { db, send, publish, settingsNow, cookieHeader });

  route('GET', '/api/demo', async ({ res }) => {
    if (process.env.BAKERY_DEMO !== '1') return send(res, 200, { demo: false });
    const rows = db.prepare('SELECT username, name, role FROM employees WHERE active = 1 ORDER BY id').all();
    send(res, 200, { demo: true, password: 'demo1234', accounts: rows });
  }, { open: true });
  route('POST', '/api/login', async ({ body, res }) => {
    const { token, maxAge, employee } = login(db, body.username, body.password);
    send(res, 200, { employee }, { 'set-cookie': `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}` });
  });
  route('POST', '/api/logout', async ({ cookies, res }) => {
    logout(db, cookies.sid);
    send(res, 200, { ok: true }, { 'set-cookie': 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
  }, { open: true });
  route('PUT', '/api/me/language', async ({ actor, res, body }) => {
    if (!['en', 'es', 'fr', 'fa'].includes(body.language)) throw bad('Choose English, Spanish, French or Farsi.');
    db.prepare('UPDATE employees SET language = ? WHERE id = ?').run(body.language, actor.id);
    send(res, 200, { language: body.language });
  });
  route('GET', '/api/me', async ({ actor, res }) => send(res, 200, { employee: actor }), { open: true });

  route('GET', '/api/bootstrap', async ({ actor, res }) => {
    if (!actor) throw new AppError(401, 'Please sign in.');
    const departments = db.prepare('SELECT id, slug, name, sort FROM departments WHERE active = 1 ORDER BY sort, id').all();
    const links = db.prepare('SELECT product_id, department_id FROM product_departments').all();
    const todayLeft = availability(db, localDate(localNow(settingsNow().timezone)));
    const products = db.prepare('SELECT id, name, category, price_cents, asks_inscription, family, size_label, label, image, sold_out_on, open_price, can_precut, allergens, allergens_verified, daily_limit, lead_days, cutoff_time, available_from, available_until, online, description FROM products WHERE active = 1 ORDER BY id').all()
      .map(({ sold_out_on, open_price, can_precut, allergens, allergens_verified, online, ...p }) => ({ ...p, image: p.image || null, open_price: !!open_price, can_precut: !!can_precut, online: !!online, allergens: allergens ? allergens.split(',') : [], allergens_verified: !!allergens_verified, left_today: todayLeft[p.id]?.left ?? null, sold_out: sold_out_on === localDate(localNow(settingsNow().timezone)) || (todayLeft[p.id] ? todayLeft[p.id].left <= 0 : false), asks_inscription: !!p.asks_inscription, department_ids: links.filter((l) => l.product_id === p.id).map((l) => l.department_id) }));
    const s = settingsNow();
    const people = db.prepare("SELECT id, name, role, permissions, department_id AS station_id FROM employees WHERE active = 1 AND username != ? AND username != 'online' ORDER BY name").all(SHARED_USERNAME).map((p) => ({ ...p, permissions: p.permissions ? p.permissions.split(',') : [] }));
    send(res, 200, { departments, people, products, settings: { required_fields: s.required_fields, hours: s.hours, pickup_start: s.pickup_start, pickup_end: s.pickup_end, pickup_step_minutes: s.pickup_step_minutes, closed_weekdays: s.closed_weekdays, timezone: s.timezone }, bakery: businessOf(db), discounts: DISCOUNTS, daily_counts: Object.fromEntries(db.prepare("SELECT substr(pickup_at, 1, 10) AS d, MAX(daily_number) AS n FROM orders WHERE substr(pickup_at, 1, 10) >= ? GROUP BY d").all(localNow(s.timezone).slice(0, 10)).map((r) => [r.d, r.n])), now: localNow(s.timezone) });
  });

  route('POST', '/api/products/sold-out', async ({ actor, res, body }) => {
    if (!actor) throw new AppError(401, 'Please sign in.');
    const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isInteger) : [];
    if (!ids.length) throw bad('Choose what is sold out.');
    const on = body.sold_out === true;
    const today = localDate(localNow(settingsNow().timezone));
    const names = tx(db, () => {
      const out = [];
      for (const id of ids) {
        const product = db.prepare('SELECT id, name, family FROM products WHERE id = ?').get(id);
        if (!product) throw notFound('No such product.');
        if (actor.role === 'department') {
          const mine = db.prepare('SELECT 1 FROM product_departments WHERE product_id = ? AND department_id = ?').get(id, actor.department_id);
          if (!mine) throw forbidden('That item is made by another section.');
        }
        db.prepare('UPDATE products SET sold_out_on = ? WHERE id = ?').run(on ? today : '', id);
        out.push(product.family || product.name);
      }
      const label = [...new Set(out)].join(', ');
      writeAudit(db, actor, null, 'product.sold_out', `${label}: ${on ? 'sold out for today' : 'back in stock'}`);
      return label;
    });
    broadcast([{ type: 'stock-changed', names, sold_out: on }]);
    send(res, 200, { ok: true });
  });
  // Only generated messages belong to the catalog. User text can match a key verbatim.
  function localizedAlerts(req, alerts) {
    const lang = pickLang(req);
    return alerts.map(alert => ({ ...alert, message: translate(lang, alert.message) }));
  }

  route('GET', '/api/dashboard', async ({ actor, res, req }) => {
    need(actor, 'order.view');
    send(res, 200, { ...dashboard(db), alerts: localizedAlerts(req, computeAlerts(db)) });
  });
  route('GET', '/api/orders', async ({ actor, res, query }) => {
    need(actor, 'order.view');
    const statuses = query.get('status') ? query.get('status').split(',') : undefined;
    send(res, 200, { orders: listOrders(db, { from: query.get('from') || undefined, to: query.get('to') || undefined, statuses, q: query.get('q') || '' }) });
  });
  route('GET', '/api/orders/:id', async ({ actor, res, params }) => {
    need(actor, 'order.view');
    const order = getOrder(db, Number(params.id), { withAudit: can(actor, 'audit.view') });
    if (!order) throw notFound('That order does not exist.');
    send(res, 200, { order });
  });
  route('POST', '/api/orders', async ({ actor, res, body }) => {
    need(actor, 'order.create');
    const result = publish(createOrder(db, actor, body));
    send(res, result.duplicate ? 200 : 201, { order: result.order, duplicate: result.duplicate });
  });
  route('PUT', '/api/orders/:id', async ({ actor, res, body, params }) => {
    need(actor, 'order.edit');
    const result = publish(modifyOrder(db, actor, Number(params.id), body));
    send(res, 200, { order: result.order, changed: result.changed });
  });
  route('POST', '/api/orders/:id/approve', async ({ actor, res, body, params }) => {
    need(actor, 'order.edit');
    send(res, 200, { order: publish(approveOrder(db, actor, Number(params.id), body.approver_id)).order });
  });
  route('GET', '/api/reports', async ({ actor, res, query }) => {
    need(actor, 'order.view');
    const boss = hasCap(db, query.get('person_id'), 'sales');
    if (!boss) throw forbidden('Only the owner or a manager can see sales. Pick your name at the top first.');
    const today = localDate(localNow(settingsNow().timezone));
    const report = salesReport(db, query.get('from') || today, query.get('to') || today);
    if (query.get('format') === 'csv') return send(res, 200, reportCsv(report), { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="bakery-sales.csv"' });
    send(res, 200, report);
  });
  route('POST', '/api/orders/:id/note', async ({ actor, res, body, params }) => {
    need(actor, 'order.edit');
    send(res, 200, { order: publish(setOrderNote(db, actor, Number(params.id), body.note)).order });
  });
  route('POST', '/api/order-items/:id/made', async ({ actor, res, body, params }) => {
    need(actor, 'order.view');
    publish(setItemMade(db, actor, Number(params.id), body.made === true));
    send(res, 200, { ok: true });
  });
  route('POST', '/api/orders/:id/photos', async ({ actor, res, body, params }) => {
    need(actor, 'order.edit');
    const id = Number(params.id);
    const data = Buffer.from(String(body.image_base64 || ''), 'base64');
    if (data.length < 100 || data[0] !== 0xff || data[1] !== 0xd8) throw bad('That picture could not be read.');
    const file = `${id}-${Date.now()}.jpg`;
    await mkdir(db.photoDir, { recursive: true });
    await writeFile(join(db.photoDir, file), data);
    publish(addOrderPhoto(db, actor, id, file));
    send(res, 201, { file });
  });
  route('GET', '/api/orders/:id/photos/:file', async ({ actor, res, params }) => {
    need(actor, 'order.view');
    const file = params.file.replace(/[^\w.-]/g, '');
    try {
      const data = await readFile(join(db.photoDir, file));
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=604800' });
      res.end(data);
    } catch { throw notFound('No such picture.'); }
  });
  route('GET', '/api/customers', async ({ actor, res, query }) => {
    need(actor, 'order.view');
    send(res, 200, { customers: recentCustomers(db, query.get('q') || '') });
  });
  route('POST', '/api/voice-order', async ({ actor, res, body }) => {
    need(actor, 'order.create');
    const products = db.prepare('SELECT id, name, family, size_label, category, price_cents, can_precut, asks_inscription FROM products WHERE active = 1 ORDER BY id').all();
    const today = localNow(settingsNow().timezone).slice(0, 10);
    send(res, 200, { draft: parseVoiceOrder(String(body.text || '').slice(0, 2000), products, { today }) });
  });
  route('POST', '/api/orders/:id/cancel', async ({ actor, res, body, params }) => {
    need(actor, 'order.cancel');
    send(res, 200, { order: publish(cancelOrder(db, actor, Number(params.id), body.reason)).order });
  });
  route('POST', '/api/orders/:id/payments', async ({ actor, res, body, params }) => {
    need(actor, 'payment.record');
    send(res, 200, { order: publish(addPayment(db, actor, Number(params.id), body)).order });
  });
  route('POST', '/api/orders/:id/ready', async ({ actor, res, params }) => {
    need(actor, 'order.collect');
    send(res, 200, { order: publish(markOrderReady(db, actor, Number(params.id))).order });
  });
  route('POST', '/api/orders/:id/reopen', async ({ actor, res, params }) => {
    need(actor, 'order.collect');
    send(res, 200, { order: publish(reopenOrder(db, actor, Number(params.id))).order });
  });
  route('POST', '/api/orders/:id/collect', async ({ actor, res, body, params }) => {
    need(actor, 'order.collect');
    send(res, 200, { order: publish(collectOrder(db, actor, Number(params.id), { confirm_balance: body.confirm_balance === true })).order });
  });

  route('GET', '/api/departments/:slug/tasks', async ({ actor, res, params, req }) => {
    if (!can(actor, 'order.view')) need(actor, 'task.work');
    const department = allowDepartment(actor, params.slug);
    send(res, 200, { department, tasks: departmentTasks(db, department.id), alerts: localizedAlerts(req, computeAlerts(db).filter((a) => a.department_id === department.id)), now: localNow(settingsNow().timezone) });
  });
  route('POST', '/api/tasks/:id/:action', async ({ actor, res, params }) => {
    need(actor, 'task.work');
    publish(taskAction(db, actor, Number(params.id), params.action));
    send(res, 200, { ok: true });
  });

  route('GET', '/api/alerts', async ({ actor, res, req }) => {
    need(actor, 'order.view');
    send(res, 200, { alerts: localizedAlerts(req, computeAlerts(db)) });
  });
  route('GET', '/api/closing-check', async ({ actor, res, req }) => {
    need(actor, 'order.view');
    const report = closingCheck(db);
    const lang = pickLang(req);
    const blockers = report.blockers.map(row => ({ ...row, reason: translate(lang, row.reason) }));
    send(res, 200, { ...report, blockers });
  });
  route('POST', '/api/closing-check/confirm', async ({ actor, res, body }) => {
    need(actor, 'order.view');
    send(res, 200, confirmClosing(db, actor, body));
  });
  route('GET', '/api/audit', async ({ actor, res, query }) => {
    need(actor, 'audit.view');
    const orderId = Number(query.get('order_id'));
    const rows = orderId
      ? db.prepare('SELECT * FROM audit WHERE order_id = ? ORDER BY id DESC LIMIT 500').all(orderId)
      : db.prepare('SELECT a.*, o.daily_number AS order_number FROM audit a LEFT JOIN orders o ON o.id = a.order_id ORDER BY a.id DESC LIMIT 300').all();
    send(res, 200, { audit: rows });
  });

  // Administration
  route('GET', '/api/admin/employees', async ({ actor, res }) => {
    need(actor, 'admin.manage');
    send(res, 200, { employees: db.prepare("SELECT * FROM employees WHERE username != 'online' ORDER BY role, name").all().map(publicEmployee) });
  });
  const employeeInput = (actor, body, existing) => {
    const name = clean(body.name ?? existing?.name, 80);
    let role = body.role ?? existing?.role;
    if (body.station_id !== undefined) {
      role = body.station_id ? 'department' : (['owner', 'manager'].includes(existing?.role) ? existing.role : 'counter');
      body = { ...body, department_id: body.station_id };
    }
    if (!role) role = 'counter';
    const fields = {};
    if (!name) fields.name = 'Enter a name.';
    if (!ROLES.includes(role)) fields.role = 'Choose a role.';
    if ((role === 'owner' || existing?.role === 'owner') && !can(actor, 'admin.owner')) throw forbidden('Only an owner can manage owner accounts.');
    let department_id = null;
    if (role === 'department') {
      department_id = Number(body.department_id ?? existing?.department_id);
      if (!db.prepare('SELECT 1 FROM departments WHERE id = ? AND active = 1').get(department_id)) fields.department_id = 'Choose a department.';
    }
    if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
    const language = ['en', 'es', 'fr', 'fa'].includes(body.language) ? body.language : (existing?.language || 'en');
    return { name, role, department_id, language };
  };
  const strongEnough = (password) => {
    if (typeof password !== 'string' || password.length < 8) throw bad('Use a password of at least 8 characters.', { password: 'At least 8 characters.' });
    return password;
  };
  route('POST', '/api/admin/employees', async ({ actor, res, body }) => {
    need(actor, 'admin.manage');
    const { name, role, department_id, language } = employeeInput(actor, body);
    let username = clean(body.username, 40).toLowerCase();
    if (!username) {
      const base = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '') || 'person';
      username = base;
      for (let n = 2; db.prepare('SELECT 1 FROM employees WHERE username = ?').get(username); n++) username = base + n;
    }
    if (!/^[a-z0-9._-]{2,40}$/.test(username)) throw bad('Use 2 to 40 letters, numbers, dots or dashes.', { username: 'Use 2 to 40 letters, numbers, dots or dashes.' });
    if (db.prepare('SELECT 1 FROM employees WHERE username = ?').get(username)) throw conflict('That username is taken.');
    const password = body.password ? strongEnough(body.password) : randomBytes(16).toString('base64url');
    const id = Number(db.prepare('INSERT INTO employees(name, username, password_hash, role, department_id, language, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(name, username, hashPassword(password), role, department_id, language, localNow(settingsNow().timezone)).lastInsertRowid);
    writeAudit(db, actor, null, 'admin.employee_created', `${name} (${username}, ${role})`);
    send(res, 201, { employee: publicEmployee(db.prepare('SELECT * FROM employees WHERE id = ?').get(id)) });
  });
  route('PUT', '/api/admin/employees/:id', async ({ actor, res, body, params }) => {
    need(actor, 'admin.manage');
    const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(Number(params.id));
    if (!existing) throw notFound('No such employee.');
    const { name, role, department_id, language } = employeeInput(actor, body, existing);
    const active = body.active === undefined ? existing.active : (body.active ? 1 : 0);
    if (existing.id === actor.id && (!active || role !== existing.role)) throw conflict('You cannot lock yourself out or change your own role.');
    if (existing.role === 'owner' && (!active || role !== 'owner') && db.prepare(`SELECT COUNT(*) AS n FROM employees WHERE role='owner' AND active=1`).get().n <= 1) throw conflict('There must be at least one active owner.');
    tx(db, () => {
      db.prepare('UPDATE employees SET name=?, role=?, department_id=?, active=?, language=? WHERE id=?').run(name, role, department_id, active, language, existing.id);
      if (body.password) db.prepare('UPDATE employees SET password_hash=? WHERE id=?').run(hashPassword(strongEnough(body.password)), existing.id);
      if (!active || body.password) db.prepare('DELETE FROM sessions WHERE employee_id=?').run(existing.id);
      writeAudit(db, actor, null, 'admin.employee_changed', `${name} (${existing.username}): role ${role}${active ? '' : ', deactivated'}${body.password ? ', password reset' : ''}`);
    });
    send(res, 200, { employee: publicEmployee(db.prepare('SELECT * FROM employees WHERE id = ?').get(existing.id)) });
  });
  route('GET', '/api/admin/departments', async ({ actor, res }) => {
    need(actor, 'admin.manage');
    send(res, 200, { departments: db.prepare('SELECT * FROM departments ORDER BY sort, id').all() });
  });
  route('POST', '/api/admin/departments', async ({ actor, res, body }) => {
    need(actor, 'admin.manage');
    const name = clean(body.name, 60);
    const slug = clean(body.slug || name, 40).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!name || !slug) throw bad('Enter a department name.', { name: 'Enter a department name.' });
    if (db.prepare('SELECT 1 FROM departments WHERE slug = ?').get(slug)) throw conflict('A department with that name already exists.');
    const sort = db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM departments').get().n;
    const id = Number(db.prepare('INSERT INTO departments(slug, name, sort) VALUES (?, ?, ?)').run(slug, name, sort).lastInsertRowid);
    writeAudit(db, actor, null, 'admin.department_created', name);
    send(res, 201, { department: db.prepare('SELECT * FROM departments WHERE id = ?').get(id) });
  });
  route('PUT', '/api/admin/departments/:id', async ({ actor, res, body, params }) => {
    need(actor, 'admin.manage');
    const existing = db.prepare('SELECT * FROM departments WHERE id = ?').get(Number(params.id));
    if (!existing) throw notFound('No such department.');
    const name = clean(body.name ?? existing.name, 60);
    const active = body.active === undefined ? existing.active : (body.active ? 1 : 0);
    if (!name) throw bad('Enter a department name.', { name: 'Enter a department name.' });
    if (!active) {
      const open = db.prepare(`SELECT COUNT(*) AS n FROM tasks t JOIN orders o ON o.id = t.order_id WHERE t.department_id = ? AND t.status IN ('new','acknowledged','preparing') AND o.status = 'open'`).get(existing.id).n;
      if (open) throw conflict(`${existing.name} still has ${open} unfinished task${open === 1 ? '' : 's'}. Finish or move them first.`);
    }
    db.prepare('UPDATE departments SET name = ?, active = ?, sort = ? WHERE id = ?').run(name, active, Number.isInteger(body.sort) ? body.sort : existing.sort, existing.id);
    writeAudit(db, actor, null, 'admin.department_changed', `${name}${active ? '' : ' (deactivated)'}`);
    send(res, 200, { department: db.prepare('SELECT * FROM departments WHERE id = ?').get(existing.id) });
  });
  route('GET', '/api/admin/products', async ({ actor, res }) => {
    need(actor, 'admin.manage');
    const links = db.prepare('SELECT product_id, department_id FROM product_departments').all();
    send(res, 200, { products: db.prepare('SELECT * FROM products ORDER BY active DESC, id').all().map((p) => ({ ...p, allergens: p.allergens ? p.allergens.split(',') : [], suggested_allergens: p.allergens_verified ? [] : suggestAllergens(p), allergens_verified: !!p.allergens_verified, online: !!p.online, active: !!p.active, asks_inscription: !!p.asks_inscription, department_ids: links.filter((l) => l.product_id === p.id).map((l) => l.department_id) })) });
  });
  const productInput = (body, existing) => {
    const name = clean(body.name ?? existing?.name, 100);
    const price = body.price_cents ?? existing?.price_cents;
    const ids = Array.isArray(body.department_ids) ? body.department_ids.map(Number) : null;
    const fields = {};
    if (!name) fields.name = 'Enter a product name.';
    if (!Number.isInteger(price) || price < 0 || price > 1_000_000) fields.price_cents = 'Enter a price.';
    if (ids && ids.some((id) => !db.prepare('SELECT 1 FROM departments WHERE id = ? AND active = 1').get(id))) fields.department_ids = 'Choose valid departments.';
    if (!existing && (!ids || !ids.length)) fields.department_ids = 'Pick at least one department.';
    if (existing && ids && !ids.length) fields.department_ids = 'Pick at least one department.';
    if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
    const intOr = (key, fallback, lo, hi) => { if (body[key] === undefined) return fallback; const n = Number(body[key]); if (!Number.isInteger(n) || n < lo || n > hi) fields[key] = 'Use a whole number.'; return n; };
    const daily_limit = intOr('daily_limit', existing?.daily_limit ?? 0, 0, 100000), lead_days = intOr('lead_days', existing?.lead_days ?? 0, 0, 60);
    const allergenList = body.allergens !== undefined ? (Array.isArray(body.allergens) ? body.allergens : []).map((x) => String(x).toLowerCase()).filter((x) => ['gluten', 'dairy', 'eggs', 'peanuts', 'tree nuts', 'sesame', 'soy', 'fish'].includes(x)).join(',') : (existing?.allergens ?? '');
    const allergens_verified = body.allergens_verified === undefined ? (existing?.allergens_verified ?? 0) : (body.allergens_verified ? 1 : 0);
    const online = body.online === undefined ? (existing?.online ?? 1) : (body.online ? 1 : 0);
    const description = clean(body.description ?? existing?.description ?? '', 300);
    const dateOk = (v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v);
    const available_from = body.available_from === undefined ? (existing?.available_from ?? '') : (dateOk(body.available_from) ? body.available_from : (fields.available_from = 'Use a date like 2026-11-01.', ''));
    const available_until = body.available_until === undefined ? (existing?.available_until ?? '') : (dateOk(body.available_until) ? body.available_until : (fields.available_until = 'Use a date like 2026-11-25.', ''));
    const cutoff_time = body.cutoff_time === undefined ? (existing?.cutoff_time ?? '') : (body.cutoff_time === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(body.cutoff_time) ? body.cutoff_time : (fields.cutoff_time = 'Use a time like 18:00.', ''));
    if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
    return { available_from, available_until, cutoff_time, daily_limit, lead_days, allergens: allergenList, allergens_verified, online, description, name, price, ids, category: clean(body.category ?? existing?.category ?? '', 40), family: clean(body.family ?? existing?.family ?? '', 100), size_label: clean(body.size_label ?? existing?.size_label ?? '', 20), label: ['Dairy', 'Parve', ''].includes(body.label ?? existing?.label ?? '') ? (body.label ?? existing?.label ?? '') : '', asks: body.asks_inscription === undefined ? (existing?.asks_inscription ?? 0) : (body.asks_inscription ? 1 : 0) };
  };
  route('POST', '/api/admin/products', async ({ actor, res, body }) => {
    need(actor, 'admin.manage');
    const p = productInput(body);
    const id = tx(db, () => {
      const newId = Number(db.prepare('INSERT INTO products(name, category, price_cents, asks_inscription, family, size_label, label, daily_limit, lead_days, allergens, allergens_verified, online, description, cutoff_time, available_from, available_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(p.name, p.category, p.price, p.asks, p.family, p.size_label, p.label, p.daily_limit, p.lead_days, p.allergens, p.allergens_verified, p.online, p.description, p.cutoff_time, p.available_from, p.available_until).lastInsertRowid);
      for (const d of p.ids) db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(newId, d);
      writeAudit(db, actor, null, 'admin.product_created', `${p.name} at ${p.price} cents`);
      return newId;
    });
    send(res, 201, { id });
  });
  route('PUT', '/api/admin/products/:id', async ({ actor, res, body, params }) => {
    need(actor, 'admin.manage');
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(params.id));
    if (!existing) throw notFound('No such product.');
    const p = productInput(body, existing);
    const active = body.active === undefined ? existing.active : (body.active ? 1 : 0);
    tx(db, () => {
      db.prepare('UPDATE products SET name=?, category=?, price_cents=?, asks_inscription=?, family=?, size_label=?, label=?, active=?, daily_limit=?, lead_days=?, allergens=?, allergens_verified=?, online=?, description=?, cutoff_time=?, available_from=?, available_until=? WHERE id=?').run(p.name, p.category, p.price, p.asks, p.family, p.size_label, p.label, active, p.daily_limit, p.lead_days, p.allergens, p.allergens_verified, p.online, p.description, p.cutoff_time, p.available_from, p.available_until, existing.id);
      if (p.ids) {
        db.prepare('DELETE FROM product_departments WHERE product_id = ?').run(existing.id);
        for (const d of p.ids) db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(existing.id, d);
      }
      const changes = [];
      if (existing.price_cents !== p.price) changes.push(`price ${existing.price_cents} → ${p.price} cents`);
      if (existing.name !== p.name) changes.push(`renamed from ${existing.name}`);
      if (p.ids) changes.push('departments updated');
      if (!!existing.active !== !!active) changes.push(active ? 'activated' : 'deactivated');
      if (existing.daily_limit !== p.daily_limit) changes.push(`daily limit ${existing.daily_limit} → ${p.daily_limit}`);
      if (existing.allergens !== p.allergens || existing.allergens_verified !== p.allergens_verified) changes.push(`allergens: ${p.allergens || 'none'}${p.allergens_verified ? ' (confirmed)' : ' (not confirmed)'}`);
      writeAudit(db, actor, null, 'admin.product_changed', `${p.name}: ${changes.join(', ') || 'saved'}`);
    });
    send(res, 200, { ok: true });
  });
  route('GET', '/api/admin/settings', async ({ actor, res }) => {
    need(actor, 'admin.manage');
    send(res, 200, { settings: getSettings(db) });
  });
  route('PUT', '/api/admin/settings', async ({ actor, res, body }) => {
    need(actor, 'admin.manage');
    const out = {};
    if (body.required_fields !== undefined) {
      const allowed = ['customer_name', 'customer_phone'];
      if (!Array.isArray(body.required_fields) || body.required_fields.some((f) => !allowed.includes(f))) throw bad('Unknown required field.');
      out.required_fields = body.required_fields;
    }
    for (const key of ['unacknowledged_minutes', 'approaching_minutes', 'pickup_step_minutes']) {
      if (body[key] !== undefined) {
        const n = Number(body[key]);
        if (!Number.isInteger(n) || n < 1 || n > 1440) throw bad(`Enter a whole number of minutes for ${key.replace(/_/g, ' ')}.`);
        out[key] = n;
      }
    }
    for (const key of ['pickup_start', 'pickup_end']) {
      if (body[key] !== undefined && body.hours === undefined) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(body[key])) throw bad('Use a time like 07:00.');
        out[key] = body[key];
      }
    }
    if (body.hours !== undefined) {
      const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const time = /^([01]\d|2[0-3]):[0-5]\d$/;
      const hours = {}, closed = [];
      for (let d = 0; d < 7; d += 1) {
        const v = body.hours?.[d] ?? body.hours?.[String(d)];
        if (v == null) { closed.push(d); continue; }
        if (!Array.isArray(v) || !time.test(v[0]) || !time.test(v[1]) || v[0] >= v[1]) throw bad(`Check the hours for ${names[d]}: the opening time must be before the closing time.`);
        hours[d] = [v[0], v[1]];
      }
      if (closed.length === 7) throw bad('The bakery cannot be closed every day.');
      out.hours = hours; out.closed_weekdays = closed;
      out.pickup_start = Object.values(hours).map((h) => h[0]).sort()[0];
      out.pickup_end = Object.values(hours).map((h) => h[1]).sort().reverse()[0];
    }
    if (body.closed_weekdays !== undefined && body.hours === undefined) {
      if (!Array.isArray(body.closed_weekdays) || body.closed_weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw bad('Choose weekdays from Sunday to Saturday.');
      out.closed_weekdays = body.closed_weekdays;
    }
    tx(db, () => {
      for (const [k, v] of Object.entries(out)) saveSetting(db, k, v);
      writeAudit(db, actor, null, 'admin.settings_changed', Object.keys(out).join(', '));
    });
    send(res, 200, { settings: getSettings(db) });
  });
  route('POST', '/api/admin/demo-delivery', async ({ actor, res, body }) => {
    need(actor, 'admin.manage');
    send(res, 201, { order: publish(fictionalDeliveryOrder(db, actor, Number(body.index) || 0)).order });
  });

  route('GET', '/api/events', async ({ actor, req, res }) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write(`retry: 3000\n\n`);
    addClient(res, actor);
    req.on('close', () => res.end());
  });

  const beat = setInterval(heartbeat, 25000);
  beat.unref();

  const server = http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(securityHeaders)) res.setHeader(k, v);
    const url = new URL(req.url, 'http://local');
    try {
      if (!url.pathname.startsWith('/api/')) return await serveStatic(res, url.pathname);
      const matched = routes.find((r) => r.method === req.method && r.regex.test(url.pathname));
      if (!matched) {
        if (routes.some((r) => r.regex.test(url.pathname))) return send(res, 405, { error: 'Method not allowed.' });
        return send(res, 404, { error: 'Not found.' });
      }
      const cookies = parseCookies(req.headers.cookie);
      const forCustomers = url.pathname.startsWith('/api/c/');
      const webhook = url.pathname === '/api/stripe/webhook';
      let actor = forCustomers || webhook ? null : employeeFromToken(db, cookies.sid);
      // Staff share one sign-in, so the person picked at the top of the app is only used to name who did it in the history.
      // It changes the name only, never the role or what the sign-in may do.
      const namedPerson = actor && req.method !== 'GET' && Number(req.headers['x-bakery-person']) > 0 ? db.prepare("SELECT name FROM employees WHERE id = ? AND active = 1 AND username NOT IN ('online')").get(Number(req.headers['x-bakery-person'])) : null;
      if (namedPerson) actor = { ...actor, name: namedPerson.name };
      const customer = forCustomers ? customerFromToken(db, cookies.csid) : null;
      const open = forCustomers || webhook || ['/api/login', '/api/logout', '/api/me', '/api/demo'].includes(url.pathname);
      if (!open && !actor) return send(res, 401, { error: 'Please sign in.' });
      if (req.method !== 'GET' && url.pathname !== '/api/login' && !webhook && req.headers['x-bakery'] !== '1') return send(res, 403, { error: 'Missing request header.' });
      const values = matched.regex.exec(url.pathname).slice(1).map(decodeURIComponent);
      const params = Object.fromEntries(matched.keys.map((k, i) => [k, values[i]]));
      let raw = '';
      let body = {};
      if (webhook) { const chunks = []; for await (const c of req) chunks.push(c); raw = Buffer.concat(chunks).toString('utf8'); }
      else if (req.method !== 'GET') body = await readJson(req, url.pathname.endsWith('/photos') || url.pathname.endsWith('/cake-requests') ? 16_000_000 : 200_000);
      await matched.handler({ req, res, actor, customer, cookies, params, body, raw, query: url.searchParams });
    } catch (error) {
      if (res.headersSent) return res.end();
      if (error instanceof AppError) return send(res, error.status, translateAll(pickLang(req), { error: error.message, fields: error.fields }));
      console.error(error);
      send(res, 500, { error: 'Something went wrong on the server. Nothing was saved.' });
    }
  });
  server.on('close', () => clearInterval(beat));
  server.extra = extra;
  server.routeList = routes.map(({ method, pattern }) => ({ method, pattern }));
  return server;
}

async function serveStatic(res, pathname) {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = join(PUBLIC_DIR, clean === sep || clean === '/' ? 'app/index.html' : clean);
  if (!resolve(file).startsWith(PUBLIC_DIR)) return send(res, 403, 'Forbidden');
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': clean.includes('products') ? 'public, max-age=604800' : 'no-cache' });
    res.end(data);
  } catch { send(res, 404, 'Not found'); }
}

if ("file:///server/index.js" === pathToFileURL(process.argv[1] || '').href) {
  const db = openDb();
  const created = seedIfEmpty(db, { demoPasswords: process.env.BAKERY_DEMO === '1' });
  const sharedLogin = applySharedLogin(db, { demoPasswords: process.env.BAKERY_DEMO === '1' });
  if (sharedLogin) console.log(`\nShared bakery login created: ${sharedLogin.username} / ${sharedLogin.password}`);
  applyRenames(db);
  applyExtras(db);
  applyCafeAddOns(db);
  applyMenuAdditions(db);
  applyPhotoFixes(db);
  applyPhotos(db);
  applyPrecut(db);
  if (process.env.BAKERY_DEMO === '1') { try { seedDemoExtras(db); } catch (error) { console.error('demo extras', error); } }
  if (created) {
    console.log(process.env.BAKERY_DEMO === '1' ? '\nFirst run: demo accounts created (password demo1234 for all, local use only).' : '\nFirst run: accounts created. These passwords are shown only once, write them down:');
    for (const c of created) console.log(`  ${c.username.padEnd(10)} ${c.role.padEnd(10)} ${c.password}`);
  }
  keepBacking(db, join(dirname(process.env.BAKERY_DB || 'data/bakery.sqlite'), 'backups'));
  const app = createApp(db);
  const tick = () => { try { const made = app.extra.generate().made; if (made.length) broadcast(made.flatMap((m) => m.events)); app.extra.runReminders(); app.extra.runBirthdays(); app.extra.runRestock(); } catch (error) { console.error('hourly jobs', error); } };
  setTimeout(tick, 3000).unref?.();
  setInterval(tick, 3600_000).unref?.();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  app.listen(port, host, () => {
    console.log(`\nPetit Pain Bakery is running.\n  On this computer:  http://localhost:${port}`);
    for (const list of Object.values(networkInterfaces())) for (const n of list || []) if (n.family === 'IPv4' && !n.internal) console.log(`  On the bakery Wi-Fi: http://${n.address}:${port}`);
  });
}

Object.defineProperty(exports, "createApp", { get: () => createApp, enumerable: true });
};
__defs["ios/DemoEngine/shims/fs-promises.js"] = function (exports) {
const files = new Map();
const mkdir = async () => {};
const writeFile = async (path, data) => { files.set(path, data); };
const readFile = async (path) => { if (!files.has(path)) throw new Error('No such file'); return files.get(path); };

Object.defineProperty(exports, "mkdir", { get: () => mkdir, enumerable: true });
Object.defineProperty(exports, "writeFile", { get: () => writeFile, enumerable: true });
Object.defineProperty(exports, "readFile", { get: () => readFile, enumerable: true });
};
__defs["ios/DemoEngine/shims/path.js"] = function (exports) {
const sep = '/';
function normalize(p) {
  const out = [];
  for (const seg of String(p).split('/')) { if (seg === '..') out.pop(); else if (seg && seg !== '.') out.push(seg); }
  return (String(p).startsWith('/') ? '/' : '') + out.join('/');
}
const join = (...parts) => normalize(parts.join('/'));
const resolve = (...parts) => normalize(parts.join('/'));
const dirname = (p) => String(p).split('/').slice(0, -1).join('/') || '/';
const extname = (p) => { const m = /\.[^./]+$/.exec(String(p)); return m ? m[0] : ''; };

Object.defineProperty(exports, "sep", { get: () => sep, enumerable: true });
Object.defineProperty(exports, "normalize", { get: () => normalize, enumerable: true });
Object.defineProperty(exports, "join", { get: () => join, enumerable: true });
Object.defineProperty(exports, "resolve", { get: () => resolve, enumerable: true });
Object.defineProperty(exports, "dirname", { get: () => dirname, enumerable: true });
Object.defineProperty(exports, "extname", { get: () => extname, enumerable: true });
};
__defs["ios/DemoEngine/shims/url.js"] = function (exports) {
const fileURLToPath = (u) => String(u.href || u).replace(/^file:\/\//, '');
const pathToFileURL = (p) => ({ href: 'file://' + p });

Object.defineProperty(exports, "fileURLToPath", { get: () => fileURLToPath, enumerable: true });
Object.defineProperty(exports, "pathToFileURL", { get: () => pathToFileURL, enumerable: true });
};
__defs["ios/DemoEngine/shims/os.js"] = function (exports) {
const networkInterfaces = () => ({});
const tmpdir = () => '/tmp';

Object.defineProperty(exports, "networkInterfaces", { get: () => networkInterfaces, enumerable: true });
Object.defineProperty(exports, "tmpdir", { get: () => tmpdir, enumerable: true });
};
__defs["ios/DemoEngine/shims/crypto.js"] = function (exports) {
const native = globalThis.__native;
function randomBytes(n) { return Buffer.from(native.randomHex(n), 'hex'); }
function scryptSync(password, salt, length) {
  const seed = native.sha256(`${password}|${Buffer.from(salt).toString('hex')}`);
  let out = '';
  while (out.length < length * 2) out += native.sha256(seed + out.length);
  return Buffer.from(out.slice(0, length * 2), 'hex');
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}
function createHash(kind) {
  let data = '';
  return { update(text) { data += text; return this; }, digest() { return kind === 'sha1' ? native.sha1(data) : native.sha256(data); } };
}

Object.defineProperty(exports, "randomBytes", { get: () => randomBytes, enumerable: true });
Object.defineProperty(exports, "scryptSync", { get: () => scryptSync, enumerable: true });
Object.defineProperty(exports, "timingSafeEqual", { get: () => timingSafeEqual, enumerable: true });
Object.defineProperty(exports, "createHash", { get: () => createHash, enumerable: true });
};
__defs["server/db.js"] = function (exports) {
const { DatabaseSync } = __require("ios/DemoEngine/shims/sqlite.js");
const { mkdirSync } = __require("ios/DemoEngine/shims/fs.js");
const { dirname, join } = __require("ios/DemoEngine/shims/path.js");
const { tmpdir } = __require("ios/DemoEngine/shims/os.js");
const { OPENING_HOURS } = __require("server/menu.js");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','counter','department')),
  department_id INTEGER REFERENCES departments(id),
  active INTEGER NOT NULL DEFAULT 1,
  language TEXT NOT NULL DEFAULT 'en',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  asks_inscription INTEGER NOT NULL DEFAULT 0,
  family TEXT NOT NULL DEFAULT '',
  size_label TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  sold_out_on TEXT NOT NULL DEFAULT '',
  open_price INTEGER NOT NULL DEFAULT 0,
  can_precut INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS product_departments (
  product_id INTEGER NOT NULL REFERENCES products(id),
  department_id INTEGER NOT NULL REFERENCES departments(id),
  PRIMARY KEY (product_id, department_id)
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  client_token TEXT UNIQUE,
  source TEXT NOT NULL DEFAULT 'counter',
  external_ref TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  pickup_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  delivery_address TEXT NOT NULL DEFAULT '',
  discount_percent INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','ready','collected','canceled')),
  total_cents INTEGER NOT NULL DEFAULT 0,
  paid_cents INTEGER NOT NULL DEFAULT 0,
  taken_by INTEGER NOT NULL REFERENCES employees(id),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  collected_at TEXT,
  canceled_at TEXT
);
CREATE INDEX IF NOT EXISTS orders_pickup ON orders(pickup_at);
CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  name TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price_cents INTEGER NOT NULL,
  instructions TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS items_order ON order_items(order_id);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','acknowledged','preparing','ready','canceled')),
  modified INTEGER NOT NULL DEFAULT 0,
  ticket_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  waiting_since TEXT NOT NULL,
  acknowledged_at TEXT,
  acknowledged_by INTEGER REFERENCES employees(id),
  ready_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (order_id, department_id)
);
CREATE INDEX IF NOT EXISTS tasks_dept ON tasks(department_id, status);
CREATE TABLE IF NOT EXISTS task_items (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, item_id)
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  recorded_by INTEGER NOT NULL REFERENCES employees(id),
  recorded_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  order_id INTEGER,
  actor_id INTEGER,
  actor_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_order ON audit(order_id);
CREATE TABLE IF NOT EXISTS order_photos (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  file TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  phone_key TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  verified INTEGER NOT NULL DEFAULT 1,
  language TEXT NOT NULL DEFAULT 'en',
  notes TEXT NOT NULL DEFAULT '',
  allergens TEXT NOT NULL DEFAULT '',
  diet TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  birthday TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_phone ON customers(phone_key) WHERE phone_key != '';
CREATE TABLE IF NOT EXISTS customer_sessions (
  token_hash TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  order_id INTEGER,
  kind TEXT NOT NULL,
  points INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ledger_customer ON loyalty_ledger(customer_id);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  order_id INTEGER,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  read_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS notifications_customer ON notifications(customer_id, id);
CREATE TABLE IF NOT EXISTS standing_orders (
  id INTEGER PRIMARY KEY,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  weekdays TEXT NOT NULL DEFAULT '[]',
  pickup_time TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '[]',
  delivery_address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL DEFAULT '',
  paused_until TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL REFERENCES employees(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS standing_runs (
  standing_id INTEGER NOT NULL REFERENCES standing_orders(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  order_id INTEGER,
  PRIMARY KEY (standing_id, day)
);
CREATE TABLE IF NOT EXISTS cake_requests (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER,
  kind TEXT NOT NULL DEFAULT 'custom',
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  needed_at TEXT NOT NULL,
  occasion TEXT NOT NULL DEFAULT '',
  servings INTEGER NOT NULL DEFAULT 0,
  tiers INTEGER NOT NULL DEFAULT 1,
  flavor TEXT NOT NULL DEFAULT '',
  filling TEXT NOT NULL DEFAULT '',
  frosting TEXT NOT NULL DEFAULT '',
  inscription TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL DEFAULT '',
  allergies TEXT NOT NULL DEFAULT '',
  budget_cents INTEGER NOT NULL DEFAULT 0,
  delivery_address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  photos TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new',
  quote_cents INTEGER NOT NULL DEFAULT 0,
  deposit_cents INTEGER NOT NULL DEFAULT 0,
  staff_note TEXT NOT NULL DEFAULT '',
  order_id INTEGER,
  quoted_by TEXT NOT NULL DEFAULT '',
  quoted_by_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS inventory_items (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'each',
  section TEXT NOT NULL DEFAULT '',
  on_hand REAL NOT NULL DEFAULT 0,
  low_at REAL NOT NULL DEFAULT 0,
  supplier TEXT NOT NULL DEFAULT '',
  cost_cents INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS inventory_log (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES inventory_items(id),
  change REAL NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recipe_lines (
  product_id INTEGER NOT NULL REFERENCES products(id),
  item_id INTEGER NOT NULL REFERENCES inventory_items(id),
  qty REAL NOT NULL,
  PRIMARY KEY (product_id, item_id)
);
CREATE TABLE IF NOT EXISTS stock_usage (
  order_id INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  qty REAL NOT NULL,
  PRIMARY KEY (order_id, item_id)
);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS restock_requests (
  customer_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (customer_id, product_id)
);
CREATE TABLE IF NOT EXISTS checklist_items (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  list TEXT NOT NULL DEFAULT 'Opening',
  weekdays TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS checklist_done (
  item_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  by_name TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL,
  PRIMARY KEY (item_id, day)
);
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  day TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS shifts_day ON shifts(day);
CREATE TABLE IF NOT EXISTS gift_cards (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  initial_cents INTEGER NOT NULL,
  balance_cents INTEGER NOT NULL,
  buyer_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS gift_card_log (
  id INTEGER PRIMARY KEY,
  card_id INTEGER NOT NULL REFERENCES gift_cards(id),
  delta_cents INTEGER NOT NULL,
  order_id INTEGER,
  note TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS time_entries (
  id INTEGER PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  clock_in TEXT NOT NULL,
  clock_out TEXT
);
CREATE INDEX IF NOT EXISTS time_entries_emp ON time_entries(employee_id, clock_in);
CREATE TABLE IF NOT EXISTS online_payments (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

function addColumn(db, table, column, ddl) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  if (!have.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

function openDb(file = process.env.BAKERY_DB || 'data/bakery.sqlite') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  db.exec(SCHEMA);
  const have = new Set(db.prepare('PRAGMA table_info(products)').all().map((c) => c.name));
  for (const column of ['family', 'size_label', 'label', 'image', 'sold_out_on']) if (!have.has(column)) db.exec(`ALTER TABLE products ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
  db.exec("UPDATE products SET label = 'Parve' WHERE label = 'Pareve'");
  const haveEmployee = new Set(db.prepare('PRAGMA table_info(employees)').all().map((c) => c.name));
  if (!have.has('open_price')) db.exec('ALTER TABLE products ADD COLUMN open_price INTEGER NOT NULL DEFAULT 0');
  if (!have.has('can_precut')) db.exec('ALTER TABLE products ADD COLUMN can_precut INTEGER NOT NULL DEFAULT 0');
  const haveOrder = new Set(db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name));
  if (!haveOrder.has('discount_percent')) db.exec('ALTER TABLE orders ADD COLUMN discount_percent INTEGER NOT NULL DEFAULT 0');
  if (!haveOrder.has('daily_number')) {
    db.exec('ALTER TABLE orders ADD COLUMN daily_number INTEGER NOT NULL DEFAULT 0');
    const seen = new Map();
    for (const row of db.prepare('SELECT id, pickup_at FROM orders ORDER BY id').all()) {
      const day = row.pickup_at.slice(0, 10); const n = (seen.get(day) || 0) + 1; seen.set(day, n);
      db.prepare('UPDATE orders SET daily_number = ? WHERE id = ?').run(n, row.id);
    }
  }
  if (!haveOrder.has('approval')) db.exec("ALTER TABLE orders ADD COLUMN approval TEXT NOT NULL DEFAULT ''");
  if (!haveOrder.has('approved_by')) db.exec("ALTER TABLE orders ADD COLUMN approved_by TEXT NOT NULL DEFAULT ''");
  if (!haveOrder.has('removed_items')) db.exec("ALTER TABLE orders ADD COLUMN removed_items TEXT NOT NULL DEFAULT '[]'");
  if (!haveOrder.has('was_pickup')) db.exec("ALTER TABLE orders ADD COLUMN was_pickup TEXT NOT NULL DEFAULT ''");
  if (!haveOrder.has('delivery_address')) db.exec("ALTER TABLE orders ADD COLUMN delivery_address TEXT NOT NULL DEFAULT ''");
  const haveItem = new Set(db.prepare('PRAGMA table_info(order_items)').all().map((c) => c.name));
  if (!haveItem.has('made_at')) db.exec("ALTER TABLE order_items ADD COLUMN made_at TEXT NOT NULL DEFAULT ''");
  if (!haveItem.has('was')) db.exec("ALTER TABLE order_items ADD COLUMN was TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'employees', 'permissions', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'orders', 'customer_id', 'INTEGER');
  addColumn(db, 'orders', 'kind', "TEXT NOT NULL DEFAULT 'regular'");
  addColumn(db, 'orders', 'credit_cents', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'orders', 'points_used', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'orders', 'delivery_fee_cents', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'orders', 'deposit_cents', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'orders', 'driver_id', 'INTEGER');
  addColumn(db, 'orders', 'delivery_status', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'orders', 'standing_id', 'INTEGER');
  addColumn(db, 'products', 'allergens', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'products', 'allergens_verified', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'products', 'daily_limit', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'products', 'lead_days', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'products', 'cutoff_time', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'products', 'available_from', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'products', 'available_until', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'products', 'online', 'INTEGER NOT NULL DEFAULT 1');
  addColumn(db, 'products', 'description', "TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer_id)');
  db.photoDir = file === ':memory:' ? join(tmpdir(), `bakery-photos-${process.pid}`) : join(dirname(file), 'order-photos');
  if (!haveEmployee.has('language')) db.exec("ALTER TABLE employees ADD COLUMN language TEXT NOT NULL DEFAULT 'en'");
  return db;
}

function tx(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const DEFAULT_SETTINGS = {
  timezone: 'America/Los_Angeles',
  required_fields: ['customer_name', 'customer_phone'],
  unacknowledged_minutes: 10,
  approaching_minutes: 120,
  pickup_start: '06:30',
  pickup_end: '17:30',
  kitchen_closes: '14:00',
  hours: OPENING_HOURS,
  pickup_step_minutes: 15,
  closed_weekdays: [6],
  online: { enabled: true, delivery_enabled: true, delivery_fee_cents: 1200, delivery_min_cents: 6000, min_hours_ahead: 3, blackout_dates: [], cancel_hours: 24, pay_now: 'off', slot_capacity: 0, catering_min_cents: 15000, catering_lead_days: 2, pickup_note: 'Pick up at the front counter. Tell us your name or order number.' },
  loyalty: { enabled: true, points_per_dollar: 1, redeem_points: 100, redeem_cents: 500 },
  cake_deposit_percent: 50,
};

function getSettings(db) {
  const out = { ...DEFAULT_SETTINGS };
  for (const row of db.prepare('SELECT key, value FROM settings').all()) {
    try { out[row.key] = JSON.parse(row.value); } catch { /* keep default */ }
  }
  return out;
}

function saveSetting(db, key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

Object.defineProperty(exports, "openDb", { get: () => openDb, enumerable: true });
Object.defineProperty(exports, "tx", { get: () => tx, enumerable: true });
Object.defineProperty(exports, "DEFAULT_SETTINGS", { get: () => DEFAULT_SETTINGS, enumerable: true });
Object.defineProperty(exports, "getSettings", { get: () => getSettings, enumerable: true });
Object.defineProperty(exports, "saveSetting", { get: () => saveSetting, enumerable: true });
};
__defs["ios/DemoEngine/shims/sqlite.js"] = function (exports) {
const native = globalThis.__native;
function check(text) {
  const out = JSON.parse(text);
  if (out && out.__error) throw new Error(out.__error);
  return out;
}
class StatementSync {
  constructor(db, sql) { this.db = db; this.sql = sql; }
  run(...params) { const r = check(native.dbRun(this.sql, JSON.stringify(params))); return { changes: r.changes, lastInsertRowid: r.lastInsertRowid }; }
  get(...params) { return check(native.dbAll(this.sql, JSON.stringify(params)))[0]; }
  all(...params) { return check(native.dbAll(this.sql, JSON.stringify(params))); }
}
class DatabaseSync {
  constructor(file) { check(native.dbOpen(String(file))); }
  exec(sql) { check(native.dbExec(sql)); }
  prepare(sql) { return new StatementSync(this, sql); }
  close() {}
}

Object.defineProperty(exports, "DatabaseSync", { get: () => DatabaseSync, enumerable: true });
};
__defs["ios/DemoEngine/shims/fs.js"] = function (exports) {
const legacyPhotos = __require("server/legacy-photos.json").default;
const photos = __require("server/photos.json").default;
const mkdirSync = () => {};
const readdirSync = () => [];
const rmSync = () => {};
function readFileSync(path) {
  if (String(path.href || path).endsWith('legacy-photos.json')) return JSON.stringify(legacyPhotos);
  if (String(path.href || path).endsWith('photos.json')) return JSON.stringify(photos);
  throw new Error('No such file');
}

Object.defineProperty(exports, "mkdirSync", { get: () => mkdirSync, enumerable: true });
Object.defineProperty(exports, "readdirSync", { get: () => readdirSync, enumerable: true });
Object.defineProperty(exports, "rmSync", { get: () => rmSync, enumerable: true });
Object.defineProperty(exports, "readFileSync", { get: () => readFileSync, enumerable: true });
};
__defs["server/legacy-photos.json"] = function (exports) {
exports.default = {
 "Royal Chocolate": "/products/royal-chocolate.jpg",
 "Triple Chocolate": "/products/triple-chocolate.jpg",
 "Black Forest": "/products/black-forest.jpg",
 "Opera": "/products/opera.jpg",
 "Napoleon": "/products/napoleon.jpg",
 "Tiramisu": "/products/tiramisu.jpg",
 "Mont-Blanc": "/products/mont-blanc.jpg",
 "St. Honoré": "/products/st-honore.jpg",
 "Paris-Brest": "/products/paris-brest.jpg",
 "Lemon Meringue Tart": "/products/lemon-meringue-tart.jpg",
 "Carrot Cake": "/products/carrot-cake.jpg",
 "Croissant": "/products/croissant.jpg",
 "Pain au Chocolat": "/products/pain-au-chocolat.jpg",
 "Almond Croissant": "/products/almond-croissant.jpg",
 "Pain au Raisin": "/products/pain-au-raisin.jpg",
 "Country Sourdough Loaf": "/products/country-sourdough-loaf.jpg",
 "Chocolate Chip Brioche": "/products/chocolate-chip-brioche.jpg",
 "Mixed Fruit Tart": "/products/mixed-fruit-tart.jpg",
 "Tart Tatin": "/products/tart-tatin.jpg",
 "Pecan Pie": "/products/pecan-pie.jpg"
}
;
};
__defs["server/photos.json"] = function (exports) {
exports.default = {
 "Royal Chocolate": "/products/menu-royal-chocolate.jpg",
 "Triple Chocolate": "/products/menu-triple-chocolate.jpg",
 "Black Forest": "/products/menu-black-forest.jpg",
 "Opera": "/products/menu-opera.jpg",
 "Napoleon": "/products/menu-napoleon.jpg",
 "Tiramisu": "/products/menu-tiramisu.jpg",
 "Mont-Blanc": "/products/menu-mont-blanc.jpg",
 "Hazelnut Praline": "/products/menu-hazelnut-praline.jpg",
 "St. Honoré": "/products/menu-st-honore.jpg",
 "Petit Pain Cake": "/products/menu-petit-pain-cake.jpg",
 "Raspberry Charlotte": "/products/menu-raspberry-charlotte.jpg",
 "Mango Passion": "/products/menu-mango-passion.jpg",
 "Fraisier": "/products/menu-fraisier.jpg",
 "Pistachio Cake": "/products/menu-pistachio-cake.jpg",
 "Caramel Biscuit Cake": "/products/menu-caramel-biscuit-cake.jpg",
 "Cookies and Cream Cake": "/products/menu-cookies-and-cream-cake.jpg",
 "Tropézienne": "/products/menu-tropezienne.jpg",
 "Lemon Meringue": "/products/menu-lemon-meringue.jpg",
 "Chocolate Mousse Dome": "/products/menu-chocolate-mousse-dome.jpg",
 "Paris-Brest": "/products/menu-paris-brest.jpg",
 "Candles": "/products/menu-candles.jpg",
 "Big Candles": "/products/menu-big-candles.jpg",
 "Apple Custard Tart": "/products/menu-apple-custard-tart.jpg",
 "Pistachio Tart": "/products/menu-pistachio-tart.jpg",
 "Mixed Fruit Tart": "/products/menu-mixed-fruit-tart.jpg",
 "Apple Crumble Pie": "/products/menu-apple-crumble-pie.jpg",
 "Apricot Tart": "/products/menu-apricot-tart.jpg",
 "Pear and Almond Tart": "/products/menu-pear-and-almond-tart.jpg",
 "Pecan Pie": "/products/menu-pecan-pie.jpg",
 "Pear Tart": "/products/menu-pear-tart.jpg",
 "Croissant": "/products/menu-croissant.jpg",
 "Almond Croissant": "/products/menu-almond-croissant.jpg",
 "Pain au Chocolat": "/products/menu-pain-au-chocolat.jpg",
 "Pain au Raisin": "/products/menu-pain-au-raisin.jpg",
 "Cinnamon Twist": "/products/menu-cinnamon-twist.jpg",
 "Chocolate Twist": "/products/menu-chocolate-twist.jpg",
 "Muffin (mixed flavors)": "/products/menu-muffin-mixed-flavors.jpg",
 "Cheese Danish": "/products/menu-cheese-danish.jpg",
 "Cinnamon Roll": "/products/menu-cinnamon-roll.jpg",
 "Big Brioche": "/products/menu-big-brioche.jpg",
 "Cheese Feuilleté": "/products/menu-cheese-feuillete.jpg",
 "Spinach Feuilleté": "/products/menu-spinach-feuillete.jpg",
 "Potato Feuilleté": "/products/menu-potato-feuillete.jpg",
 "Blueberry Muffin": "/products/menu-blueberry-muffin.jpg",
 "Chocolate Chip Muffin": "/products/menu-chocolate-chip-muffin.jpg",
 "Carrot Muffin": "/products/menu-carrot-muffin.jpg",
 "Red Velvet Muffin": "/products/menu-red-velvet-muffin.jpg",
 "Pecan Muffin": "/products/menu-pecan-muffin.jpg",
 "Vanilla Bean Muffin": "/products/menu-vanilla-bean-muffin.jpg",
 "Banana Muffin": "/products/menu-banana-muffin.jpg",
 "Cinnamon Muffin": "/products/menu-cinnamon-muffin.jpg",
 "Lemon Poppy Seed Muffin": "/products/menu-lemon-poppy-seed-muffin.jpg",
 "Country Sourdough Loaf": "/products/menu-country-sourdough-loaf.jpg",
 "Baguette (Regular)": "/products/menu-baguette-regular.jpg",
 "Multigrain Loaf": "/products/menu-multigrain-loaf.jpg",
 "Brioche Loaf": "/products/menu-brioche-loaf.jpg",
 "Seeded Brioche": "/products/menu-seeded-brioche.jpg",
 "Milk Bread": "/products/menu-milk-bread.jpg",
 "Gluten Free Loaf": "/products/menu-gluten-free-loaf.jpg",
 "Raisin Brioche": "/products/menu-raisin-brioche.jpg",
 "Brioche Crown": "/products/menu-brioche-crown.jpg",
 "Pull-Apart Brioche": "/products/menu-pull-apart-brioche.jpg",
 "Five-Seed Loaf": "/products/menu-five-seed-loaf.jpg",
 "Chocolate Chip Brioche": "/products/menu-chocolate-chip-brioche.jpg",
 "Party Baguette (price per foot, enter the number of feet)": "/products/menu-party-baguette-price-per-foot-enter-the-number-of-feet.jpg",
 "Marble Cake": "/products/menu-marble-cake.jpg",
 "Lemon Pound Cake": "/products/menu-lemon-pound-cake.jpg",
 "Tuiles (almond cookies, sold by weight)": "/products/menu-tuiles-almond-cookies-sold-by-weight.jpg",
 "Mousse Cup, Mango (individual)": "/products/menu-mousse-cup-mango-individual.jpg",
 "Mousse Cup, Strawberry (individual)": "/products/menu-mousse-cup-strawberry-individual.jpg",
 "Mousse Cup, Raspberry (individual)": "/products/menu-mousse-cup-raspberry-individual.jpg",
 "Mousse Cup, Lemon (individual)": "/products/menu-mousse-cup-lemon-individual.jpg",
 "Mousse Cup, Hazelnut (individual)": "/products/menu-mousse-cup-hazelnut-individual.jpg",
 "Lemon Meringue, individual": "/products/menu-lemon-meringue-individual.jpg",
 "Custom cake (type the price that was quoted)": "/products/menu-custom-cake-type-the-price-that-was-quoted.jpg",
 "Thanksgiving Pumpkin Pie": "/products/menu-thanksgiving-pumpkin-pie.jpg",
 "Thanksgiving Apple Pie": "/products/menu-thanksgiving-apple-pie.jpg",
 "Thanksgiving Cranberry Pie": "/products/menu-thanksgiving-cranberry-pie.jpg",
 "Thanksgiving Chocolate Pecan Pie": "/products/menu-thanksgiving-chocolate-pecan-pie.jpg",
 "Thanksgiving Cupcake": "/products/menu-thanksgiving-cupcake.jpg",
 "Thanksgiving Almond Apple Tart": "/products/menu-thanksgiving-almond-apple-tart.jpg",
 "Thanksgiving Apple Custard Tart": "/products/menu-thanksgiving-apple-custard-tart.jpg",
 "Thanksgiving Pecan Tart": "/products/menu-thanksgiving-pecan-tart.jpg",
 "Coffee and Croissant (any croissant, 12oz coffee)": "/products/menu-coffee-and-croissant-any-croissant-12oz-coffee.jpg",
 "Breakfast Special (egg croissant, salad, coffee)": "/products/menu-breakfast-special-egg-croissant-salad-coffee.jpg",
 "Omelette Breakfast (omelette, baguette, potatoes, salad, coffee)": "/products/menu-omelette-breakfast-omelette-baguette-potatoes-salad-coffee.jpg",
 "Lunch Special (any sandwich, salad, drink)": "/products/menu-lunch-special-any-sandwich-salad-drink.jpg",
 "Fruit Breakfast (yogurt fruit bowl, orange juice)": "/products/menu-fruit-breakfast-yogurt-fruit-bowl-orange-juice.jpg",
 "Butter and Sugar Crepe": "/products/menu-butter-and-sugar-crepe.jpg",
 "Hazelnut Spread and Strawberry Crepe": "/products/menu-hazelnut-spread-and-strawberry-crepe.jpg",
 "Hazelnut Spread and Banana Crepe": "/products/menu-hazelnut-spread-and-banana-crepe.jpg",
 "Egg and Cheese Savory Crepe": "/products/menu-egg-and-cheese-savory-crepe.jpg",
 "Mushroom Savory Crepe": "/products/menu-mushroom-savory-crepe.jpg",
 "Omelette Baguette": "/products/menu-omelette-baguette.jpg",
 "Egg and Cheese Croissant": "/products/menu-egg-and-cheese-croissant.jpg",
 "Salmon Avocado Croissant": "/products/menu-salmon-avocado-croissant.jpg",
 "Avocado Panini": "/products/menu-avocado-panini.jpg",
 "Tuna Melt Panini": "/products/menu-tuna-melt-panini.jpg",
 "Caprese Panini": "/products/menu-caprese-panini.jpg",
 "Niçoise Sandwich": "/products/menu-nicoise-sandwich.jpg",
 "Salmon Bagel": "/products/menu-salmon-bagel.jpg",
 "Bagel with Cream Cheese": "/products/menu-bagel-with-cream-cheese.jpg",
 "Avocado Toast": "/products/menu-avocado-toast.jpg",
 "Tomato Basil Toast": "/products/menu-tomato-basil-toast.jpg",
 "Salmon Toast": "/products/menu-salmon-toast.jpg",
 "Tomato and Basil Pasta": "/products/menu-tomato-and-basil-pasta.jpg",
 "Pesto Pasta": "/products/menu-pesto-pasta.jpg",
 "Mushroom Cream Pasta": "/products/menu-mushroom-cream-pasta.jpg",
 "Omelette Plate": "/products/menu-omelette-plate.jpg",
 "Build Your Own Omelette": "/products/menu-build-your-own-omelette.jpg",
 "Breakfast Burrito Plate": "/products/menu-breakfast-burrito-plate.jpg",
 "Avocado Hash and Egg": "/products/menu-avocado-hash-and-egg.jpg",
 "Eggs Benedict": "/products/menu-eggs-benedict.jpg",
 "Baked Eggs Provençal": "/products/menu-baked-eggs-provencal.jpg",
 "Granola Bowl": "/products/menu-granola-bowl.jpg",
 "Yogurt Bowl": "/products/menu-yogurt-bowl.jpg",
 "Belgian Waffle": "/products/menu-belgian-waffle.jpg",
 "French Toast": "/products/menu-french-toast.jpg",
 "Caesar Salad": "/products/menu-caesar-salad.jpg",
 "Avocado Arugula Salad": "/products/menu-avocado-arugula-salad.jpg",
 "Tuna Salad": "/products/menu-tuna-salad.jpg",
 "Garden Salad": "/products/menu-garden-salad.jpg",
 "Spinach and Feta Quiche": "/products/menu-spinach-and-feta-quiche.jpg",
 "Mushroom Flatbread": "/products/menu-mushroom-flatbread.jpg",
 "Side Salad": "/products/menu-side-salad.jpg",
 "Side of Fruit": "/products/menu-side-of-fruit.jpg",
 "Roasted Potatoes (side)": "/products/menu-roasted-potatoes-side.jpg",
 "Scoop of Tuna": "/products/menu-scoop-of-tuna.jpg",
 "Cucumber Tomato Salad (side)": "/products/menu-cucumber-tomato-salad-side.jpg",
 "Hashbrowns (side)": "/products/menu-hashbrowns-side.jpg",
 "Add Avocado": "/products/menu-add-avocado.jpg",
 "Add Egg": "/products/menu-add-egg.jpg",
 "Add Cheese": "/products/menu-add-cheese.jpg",
 "Add Salmon": "/products/menu-add-salmon.jpg",
 "Carrot Cake": "/products/menu-carrot-cake.jpg",
 "Lemon Meringue Tart": "/products/menu-lemon-meringue-tart.jpg",
 "Tart Tatin": "/products/menu-tart-tatin.jpg",
 "Catering Mini Pain au Chocolat": "/products/menu-catering-mini-pain-au-chocolat.jpg",
 "Catering Mini Croissant": "/products/menu-catering-mini-croissant.jpg",
 "Catering Mini Sugar Brioche": "/products/menu-catering-mini-sugar-brioche.jpg",
 "Catering Mini Plain Brioche": "/products/menu-catering-mini-plain-brioche.jpg",
 "Catering Mini Muffin": "/products/menu-catering-mini-muffin.jpg",
 "Catering Mini Almond Croissant": "/products/menu-catering-mini-almond-croissant.jpg",
 "Catering Mini Pain au Raisin": "/products/menu-catering-mini-pain-au-raisin.jpg",
 "Catering Mini Cinnamon Roll": "/products/menu-catering-mini-cinnamon-roll.jpg",
 "Catering Mini Chocolate Twist": "/products/menu-catering-mini-chocolate-twist.jpg",
 "Catering Mini Cinnamon Twist": "/products/menu-catering-mini-cinnamon-twist.jpg",
 "Catering Mini Fruit Danish": "/products/menu-catering-mini-fruit-danish.jpg",
 "Catering Pain au Chocolat": "/products/menu-catering-pain-au-chocolat.jpg",
 "Catering Croissant": "/products/menu-catering-croissant.jpg",
 "Catering Pain au Raisin": "/products/menu-catering-pain-au-raisin.jpg",
 "Catering Brioche": "/products/menu-catering-brioche.jpg",
 "Catering Cinnamon Roll": "/products/menu-catering-cinnamon-roll.jpg",
 "Catering Chocolate and Cinnamon Twist": "/products/menu-catering-chocolate-and-cinnamon-twist.jpg",
 "Catering Muffin": "/products/menu-catering-muffin.jpg",
 "Catering Almond Croissant": "/products/menu-catering-almond-croissant.jpg",
 "Catering Mini Feuilletés": "/products/menu-catering-mini-feuilletes.jpg",
 "Catering Bread Display": "/products/menu-catering-bread-display.jpg",
 "Catering Mini Quiche (2 inch)": "/products/menu-catering-mini-quiche-2-inch.jpg",
 "Catering Individual Quiche (5 inch)": "/products/menu-catering-individual-quiche-5-inch.jpg",
 "Catering Tart Quiche": "/products/menu-catering-tart-quiche.jpg",
 "Catering Mini Pizza": "/products/menu-catering-mini-pizza.jpg",
 "Catering Mini Pizza, Pepper": "/products/menu-catering-mini-pizza-pepper.jpg",
 "Catering Cheese Platter": "/products/menu-catering-cheese-platter.jpg",
 "Catering Bagel Station (per person)": "/products/menu-catering-bagel-station-per-person.jpg",
 "Catering Mini Egg Croissant Sandwich": "/products/menu-catering-mini-egg-croissant-sandwich.jpg",
 "Catering Mini Salmon Croissant Sandwich": "/products/menu-catering-mini-salmon-croissant-sandwich.jpg",
 "Catering Mini Tuna Roll": "/products/menu-catering-mini-tuna-roll.jpg",
 "Catering Niçoise Sandwich, Baguette": "/products/menu-catering-nicoise-sandwich-baguette.jpg",
 "Catering Niçoise Sandwich, Roll": "/products/menu-catering-nicoise-sandwich-roll.jpg",
 "Catering Mini Salmon Roll": "/products/menu-catering-mini-salmon-roll.jpg",
 "Catering Mini Bagel and Cream Cheese": "/products/menu-catering-mini-bagel-and-cream-cheese.jpg",
 "Catering Mini Veggie Roll": "/products/menu-catering-mini-veggie-roll.jpg",
 "Catering Mini Caprese Sandwich": "/products/menu-catering-mini-caprese-sandwich.jpg",
 "Catering Mini Egg Roll": "/products/menu-catering-mini-egg-roll.jpg",
 "Catering Mini Cucumber Roll": "/products/menu-catering-mini-cucumber-roll.jpg",
 "Catering Tomato Basil Toast": "/products/menu-catering-tomato-basil-toast.jpg",
 "Catering Mini Brie Baguette": "/products/menu-catering-mini-brie-baguette.jpg",
 "Catering Crostini Pear and Honey": "/products/menu-catering-crostini-pear-and-honey.jpg",
 "Catering Crostini Fig and Goat Cheese": "/products/menu-catering-crostini-fig-and-goat-cheese.jpg",
 "Catering Crostini Cranberry and Brie": "/products/menu-catering-crostini-cranberry-and-brie.jpg",
 "Catering Caesar Salad": "/products/menu-catering-caesar-salad.jpg",
 "Catering Garden Salad": "/products/menu-catering-garden-salad.jpg",
 "Catering Tuna Salad": "/products/menu-catering-tuna-salad.jpg",
 "Catering Quinoa Salad": "/products/menu-catering-quinoa-salad.jpg",
 "Catering Arugula Salad": "/products/menu-catering-arugula-salad.jpg"
}
;
};
__defs["server/menu.js"] = function (exports) {
// The menu of Petit Pain Bakery, a fictional French bakery used for the demo. Names, prices and hours are invented.
// Prices are in dollars here and stored as cents. The owner changes all of it in the app.

const SQUARE = (a, b) => [['6×6', a], ['8×8', b]];

const CAKES = [
  ['Royal Chocolate', SQUARE(40, 60)], ['Triple Chocolate', SQUARE(40, 60)], ['Black Forest', SQUARE(40, 60)], ['Opera', SQUARE(40, 60)], ['Napoleon', SQUARE(40, 60)], ['Tiramisu', SQUARE(40, 60)],
  ['Mont-Blanc', [['6″', 40], ['8″', 60], ['9″', 70]]], ['Hazelnut Praline', [['6″', 40], ['8″', 60]]], ['St. Honoré', [['6″', 40], ['8″', 60], ['9″', 70]]],
  ['Petit Pain Cake', [['6″', 40], ['8″', 60], ['9″', 70]]], ['Raspberry Charlotte', [['6″', 40], ['8″', 60], ['9″', 70]]], ['Mango Passion', [['8″', 60], ['9″', 70]]],
  ['Fraisier', [['6″', 40], ['8″', 60], ['9″', 70]]], ['Pistachio Cake', [['8″', 80]]], ['Caramel Biscuit Cake', [['8″', 60], ['9″', 70]]], ['Cookies and Cream Cake', [['6″', 40], ['8″', 60], ['9″', 70]]],
  ['Tropézienne', [['9″', 50]]], ['Lemon Meringue', [['8″', 40], ['9″', 45]]],
  ['Chocolate Mousse Dome', [['6″', 40], ['8″', 60], ['9″', 70]]], ['Paris-Brest', [['9″', 50]]],
];
for (const cake of CAKES) if (!['Raspberry Charlotte', 'Mango Passion'].includes(cake[0])) cake[1].unshift(['Individual', 7]);

const TARTS = [
  ['Apple Custard Tart', [['8″', 40], ['9″', 45]]], ['Pistachio Tart', [['8″', 55], ['9″', 65]]], ['Mixed Fruit Tart', [['8″', 40], ['9″', 45]]],
  ['Apple Crumble Pie', [['8″', 40], ['9″', 45]]], ['Apricot Tart', [['8″', 40], ['9″', 45]]], ['Pear and Almond Tart', [['8″', 40], ['9″', 45]]],
  ['Pecan Pie', [['8″', 40], ['9″', 45]]], ['Pear Tart', [['8″', 40], ['9″', 45]]],
];

const REG_MINI = (regular, mini) => [['Regular', regular], ['Mini', mini]];
const LOAF = (regular, small, rolls) => [['Regular', regular], ['Small', small], ['Rolls', rolls]];

// [family, sizes or single price, label]
const PASTRY = [
  ['Croissant', REG_MINI(4, 2), 'Dairy'], ['Almond Croissant', REG_MINI(5, 3), 'Dairy'], ['Pain au Chocolat', REG_MINI(4.5, 2), 'Dairy'], ['Pain au Raisin', REG_MINI(4.5, 2.5), 'Dairy'],
  ['Cinnamon Twist', REG_MINI(3.5, 2.5), 'Parve'], ['Chocolate Twist', REG_MINI(3.5, 2.5), 'Parve'], ['Muffin (mixed flavors)', REG_MINI(3, 2), 'Parve'],
  ['Cheese Danish', 5, 'Dairy'], ['Cinnamon Roll', 4.5, 'Dairy'], ['Big Brioche', 12, 'Parve'], ['Cheese Feuilleté', 3.5, 'Dairy'], ['Spinach Feuilleté', 3.5, 'Dairy'], ['Potato Feuilleté', 3.5, 'Dairy'],
];

const EXTRAS = [['Candles', 3.5], ['Big Candles', 5]];
const CAFE_ADDONS = [['Add Avocado', 2], ['Add Egg', 2], ['Add Cheese', 1.5], ['Add Salmon', 4.5]];
const BREADS = [['Country Sourdough Loaf', 8], ['Baguette (Regular)', 3], ['Multigrain Loaf', 8]];

const BRIOCHES = [
  ['Brioche Loaf', LOAF(8, 4, 2)], ['Seeded Brioche', LOAF(8, 4, 2)], ['Milk Bread', LOAF(8, 4, 2)], ['Gluten Free Loaf', LOAF(13, 6, 3.5)],
  ['Raisin Brioche', [['Regular', 9], ['Small', 4.5]]],
  ['Brioche Crown', 9.5], ['Pull-Apart Brioche', 9.5], ['Five-Seed Loaf', 8.5], ['Chocolate Chip Brioche', 9.5],
  ['Party Baguette (price per foot, enter the number of feet)', 20],
];

const MUFFIN_FLAVORS = ['Blueberry', 'Chocolate Chip', 'Carrot', 'Red Velvet', 'Pecan', 'Vanilla Bean', 'Banana', 'Cinnamon', 'Lemon Poppy Seed'];
const MOUSSE_FLAVORS = ['Mango', 'Strawberry', 'Raspberry', 'Lemon', 'Hazelnut'];
const TUILES = [['¼ lb', 4.5], ['½ lb', 9], ['1 lb', 18]];

const LOAF_CAKES = [['Marble Cake', 15, 'Parve'], ['Lemon Pound Cake', 15, 'Parve']];

const KITCHEN = [
  ['Combos', [['Coffee and Croissant (any croissant, 12oz coffee)', 7], ['Breakfast Special (egg croissant, salad, coffee)', 16], ['Omelette Breakfast (omelette, baguette, potatoes, salad, coffee)', 18],
    ['Lunch Special (any sandwich, salad, drink)', 19], ['Fruit Breakfast (yogurt fruit bowl, orange juice)', 17]]],
  ['Crepes', [['Butter and Sugar Crepe', 9], ['Hazelnut Spread and Strawberry Crepe', 12], ['Hazelnut Spread and Banana Crepe', 12], ['Egg and Cheese Savory Crepe', 14], ['Mushroom Savory Crepe', 15]]],
  ['Sandwiches', [['Omelette Baguette', 16], ['Egg and Cheese Croissant', 13], ['Salmon Avocado Croissant', 17], ['Avocado Panini', 16], ['Tuna Melt Panini', 16], ['Caprese Panini', 15],
    ['Niçoise Sandwich', 17], ['Salmon Bagel', 14], ['Bagel with Cream Cheese', 8.5], ['Avocado Toast', 15], ['Tomato Basil Toast', 14], ['Salmon Toast', 16]]],
  ['Pasta', [['Tomato and Basil Pasta', 15], ['Pesto Pasta', 16], ['Mushroom Cream Pasta', 17]]],
  ['Breakfast', [['Omelette Plate', 16], ['Build Your Own Omelette', 18], ['Breakfast Burrito Plate', 17], ['Avocado Hash and Egg', 17], ['Eggs Benedict', 17], ['Baked Eggs Provençal', 17], ['Granola Bowl', 13],
    ['Yogurt Bowl', 9.5], ['Belgian Waffle', 9.5], ['French Toast', 13.5]]],
  ['Salads', [['Caesar Salad', 15], ['Avocado Arugula Salad', 17], ['Tuna Salad', 17], ['Garden Salad', 16]]],
  ['Quiche and pizza', [['Spinach and Feta Quiche', 12.5], ['Mushroom Flatbread', 6]]],
  ['Extra sides', [['Side Salad', 3], ['Side of Fruit', 5], ['Roasted Potatoes (side)', 4], ['Scoop of Tuna', 4], ['Cucumber Tomato Salad (side)', 3.5], ['Hashbrowns (side)', 4], ...CAFE_ADDONS]],
];

const THANKSGIVING = [
  ['Thanksgiving Pumpkin Pie', 22, 'tarts'], ['Thanksgiving Apple Pie', 25, 'tarts'], ['Thanksgiving Cranberry Pie', 25, 'tarts'],
  ['Thanksgiving Chocolate Pecan Pie', 28, 'tarts'], ['Thanksgiving Cupcake', 5, 'cakes'],
];
const THANKSGIVING_TARTS = ['Almond Apple Tart', 'Apple Custard Tart', 'Pecan Tart'];

// Cakes that can be cut ahead of pickup. Tarts, St. Honoré, Paris-Brest and the loaf cakes are left off.
const PRECUT = new Set(['Royal Chocolate', 'Triple Chocolate', 'Black Forest', 'Opera', 'Napoleon', 'Tiramisu', 'Hazelnut Praline', 'Petit Pain Cake', 'Raspberry Charlotte', 'Mango Passion', 'Fraisier', 'Caramel Biscuit Cake', 'Cookies and Cream Cake', 'Pistachio Cake', 'Mont-Blanc', 'Chocolate Mousse Dome', 'Tropézienne']);
const SHEETS = (q, h, f) => [['¼ sheet (20–25)', q], ['½ sheet (30–50)', h], ['Full sheet (50–90)', f]];
const TART_SHEETS = (q, h, f) => [['¼ sheet (20–30)', q], ['½ sheet (30–45)', h], ['Full sheet (50–60)', f]];
const SHEET_CAKES = [
  ['Triple Chocolate', SHEETS(100, 150, 200)], ['Opera', SHEETS(120, 160, 220)], ['Cookies and Cream Cake', SHEETS(120, 160, 220)], ['Royal Chocolate', SHEETS(120, 160, 220)], ['Caramel Biscuit Cake', SHEETS(120, 160, 220)],
  ['Black Forest', SHEETS(120, 160, 220)], ['Pistachio Cake', SHEETS(220, 260, 320)], ['Napoleon', SHEETS(100, 150, 200)], ['Tiramisu', SHEETS(100, 150, 200)], ['Mont-Blanc', SHEETS(120, 160, 220)],
  ['Fraisier', SHEETS(110, 150, 210)], ['St. Honoré', SHEETS(120, 160, 220)], ['Petit Pain Cake', SHEETS(110, 150, 210)], ['Raspberry Charlotte', SHEETS(120, 160, 220)],
  ['Chocolate Mousse Dome', SHEETS(120, 160, 220)], ['Hazelnut Praline', SHEETS(120, 160, 220)], ['Carrot Cake', SHEETS(120, 160, 220)],
];
const SHEET_TARTS = [
  ['Mixed Fruit Tart', TART_SHEETS(95, 125, 250)], ['Lemon Meringue Tart', TART_SHEETS(95, 125, 225)], ['Pear and Almond Tart', TART_SHEETS(95, 115, 225)],
  ['Apricot Tart', TART_SHEETS(95, 115, 225)], ['Apple Custard Tart', TART_SHEETS(95, 115, 225)], ['Pear Tart', TART_SHEETS(95, 115, 225)],
  ['Tart Tatin', [['8″', 65], ['9″', 75], ['12″', 130]]],
];

// [name or family, price, flavors]; with flavors it is one family and the flavor is the size.
const CATERING_PASTRY = [
  ['Catering Mini Pain au Chocolat', 2.5], ['Catering Mini Croissant', 2.5], ['Catering Mini Sugar Brioche', 2.5], ['Catering Mini Plain Brioche', 2.5], ['Catering Mini Muffin', 2.5],
  ['Catering Mini Almond Croissant', 3], ['Catering Mini Pain au Raisin', 3], ['Catering Mini Cinnamon Roll', 3], ['Catering Mini Chocolate Twist', 3], ['Catering Mini Cinnamon Twist', 3], ['Catering Mini Fruit Danish', 3],
  ['Catering Pain au Chocolat', 4.5], ['Catering Croissant', 4.5], ['Catering Pain au Raisin', 4.5], ['Catering Brioche', 4.5], ['Catering Cinnamon Roll', 4.5],
  ['Catering Chocolate and Cinnamon Twist', 4.5], ['Catering Muffin', 4.5], ['Catering Almond Croissant', 4.5],
  ['Catering Mini Feuilletés', 3, ['Cheese', 'Spinach', 'Potato']], ['Catering Bread Display', 40],
];
const CATERING_TRAYS = [
  ['Catering Mini Quiche (2 inch)', 3.5, ['Spinach/Feta', 'Mushroom/Onion']],
  ['Catering Individual Quiche (5 inch)', 8.5, ['Spinach/Feta', 'Mushroom/Onion', 'Goat Cheese/Pepper']],
  ['Catering Tart Quiche', 32, ['Spinach/Feta', 'Mushroom/Onion', 'Goat Cheese/Pepper']],
  ['Catering Mini Pizza', 3, ['Mozzarella/Tomato', 'Mushroom/Tomato', 'Olive', 'Tuna']], ['Catering Mini Pizza, Pepper', 3.25],
  ['Catering Cheese Platter', 175],
  ['Catering Bagel Station (per person)', 6.5],
];
const CATERING_BITES = [
  ['Catering Mini Egg Croissant Sandwich', 4], ['Catering Mini Salmon Croissant Sandwich', 5], ['Catering Mini Tuna Roll', 3.5], ['Catering Niçoise Sandwich, Baguette', 4],
  ['Catering Niçoise Sandwich, Roll', 3.5], ['Catering Mini Salmon Roll', 3.75], ['Catering Mini Bagel and Cream Cheese', 3], ['Catering Mini Veggie Roll', 3],
  ['Catering Mini Caprese Sandwich', 3], ['Catering Mini Egg Roll', 3], ['Catering Mini Cucumber Roll', 2.75], ['Catering Tomato Basil Toast', 3], ['Catering Mini Brie Baguette', 3.5],
  ['Catering Crostini Pear and Honey', 3.25], ['Catering Crostini Fig and Goat Cheese', 3.25], ['Catering Crostini Cranberry and Brie', 3.25],
];
const CATERING_SALADS = [
  ['Catering Caesar Salad', [['Small', 40], ['Medium', 50], ['Big', 60]]], ['Catering Garden Salad', [['Small', 50], ['Medium', 60], ['Big', 70]]], ['Catering Tuna Salad', [['Small', 50], ['Medium', 60], ['Big', 70]]],
  ['Catering Quinoa Salad', [['Small', 50], ['Medium', 60], ['Big', 70]]], ['Catering Arugula Salad', [['Small', 50], ['Medium', 60], ['Big', 70]]],
];

const DISCOUNTS = [0, 10, 15, 20, 50];

const cents = (dollars) => Math.round(dollars * 100);

/** One flat row per sellable thing: { name, family, size_label, category, price_cents, label, asks_inscription, department } */
function menuProducts() {
  const rows = [];
  const add = (row) => rows.push({ family: '', size_label: '', label: '', asks_inscription: 0, open_price: 0, ...row, price_cents: cents(row.price) });
  const sized = (list, category, department, extra = {}) => {
    for (const [family, options, label = ''] of list) {
      if (Array.isArray(options)) for (const [size, price] of options) add({ name: `${family}, ${size}`, family, size_label: size, category, price, department, label, ...extra });
      else add({ name: family, category, price: options, department, label, ...extra });
    }
  };
  sized(CAKES, 'Cakes', 'cakes', { asks_inscription: 1 });
  for (const [name, price] of EXTRAS) add({ name, category: 'Extras', price, department: 'cakes' });
  sized(TARTS, 'Tarts and pies', 'tarts');
  sized(PASTRY, 'Croissants and pastry', 'bread');
  for (const flavor of MUFFIN_FLAVORS) sized([[`${flavor} Muffin`, REG_MINI(3, 2), 'Parve']], 'Muffins', 'bread');
  sized(BREADS, 'Bread', 'bread');
  sized(BRIOCHES, 'Brioche and loaves', 'bread');
  sized(LOAF_CAKES, 'Loaf cakes', 'cakes');
  sized([['Tuiles (almond cookies, sold by weight)', TUILES]], 'Cookies', 'bread');
  for (const flavor of MOUSSE_FLAVORS) add({ name: `Mousse Cup, ${flavor} (individual)`, category: 'Individual desserts', price: 9.5, department: 'cakes' });
  add({ name: 'Lemon Meringue, individual', category: 'Individual desserts', price: 0, department: 'tarts', open_price: 1 });
  add({ name: 'Custom cake (type the price that was quoted)', category: 'Custom', price: 0, department: 'cakes', open_price: 1, asks_inscription: 1 });
  for (const [name, price, department] of THANKSGIVING) add({ name, category: 'Thanksgiving', price, department });
  for (const name of THANKSGIVING_TARTS) for (const [size, price] of [['8″', 40], ['9″', 45]]) add({ name: `Thanksgiving ${name}, ${size}`, family: `Thanksgiving ${name}`, size_label: size, category: 'Thanksgiving', price, department: 'tarts' });
  for (const [category, items] of KITCHEN) for (const [name, price] of items) add({ name, category, price, department: 'kitchen' });
  const flat = (list, category, department) => {
    for (const [name, price, flavors] of list) {
      if (flavors) for (const flavor of flavors) add({ name: `${name}, ${flavor}`, family: name, size_label: flavor, category, price, department, added: true });
      else add({ name, category, price, department, added: true });
    }
  };
  sized(SHEET_CAKES, 'Cakes', 'cakes', { asks_inscription: 1, added: true });
  sized(SHEET_TARTS, 'Tarts and pies', 'tarts', { added: true });
  flat(CATERING_PASTRY, 'Catering pastry', 'bread');
  flat(CATERING_TRAYS, 'Catering trays', 'kitchen');
  flat(CATERING_BITES, 'Catering bites', 'kitchen');
  sized(CATERING_SALADS, 'Catering trays', 'kitchen', { added: true });
  for (const row of rows) row.can_precut = row.category === 'Cakes' && PRECUT.has(row.family || row.name) ? 1 : 0;
  return rows;
}

const menuAdditions = () => menuProducts().filter((row) => row.added);

// Sunday to Thursday 7:00 to 18:00, Friday 7:00 to 14:00, closed Saturday.
const OPENING_HOURS = {
  0: ['07:00', '18:00'], 1: ['07:00', '18:00'], 2: ['07:00', '18:00'], 3: ['07:00', '18:00'], 4: ['07:00', '18:00'], 5: ['07:00', '14:00'],
};

const BAKERY = {
  name: 'Petit Pain Bakery',
  tagline: 'French bakery and café',
  address: '100 Main Street, Springfield',
  phone: '(555) 010-0100',
  email: 'hello@example.com',
  website: 'https://www.example.com',
  dietary: 'Every pastry is marked dairy or parve on its label.',
  hours: ['Sunday to Thursday 7:00 AM to 6:00 PM', 'Friday 7:00 AM to 2:00 PM', 'Saturday closed', 'Café kitchen 7:00 AM to 2:00 PM'],
  about: 'Croissants, breads, tarts and layer cakes made every morning, plus sandwiches, salads and hot dishes for lunch, catering and celebration cakes.',
  notes: ['Dairy or parve is marked on every pastry.', 'Gluten free loaves are available on request.', 'Catering: pastry platters and food trays. Ask for the catering menu.', 'Custom cakes: birthdays, weddings and parties.'],
};

Object.defineProperty(exports, "EXTRAS", { get: () => EXTRAS, enumerable: true });
Object.defineProperty(exports, "CAFE_ADDONS", { get: () => CAFE_ADDONS, enumerable: true });
Object.defineProperty(exports, "PRECUT", { get: () => PRECUT, enumerable: true });
Object.defineProperty(exports, "DISCOUNTS", { get: () => DISCOUNTS, enumerable: true });
Object.defineProperty(exports, "menuProducts", { get: () => menuProducts, enumerable: true });
Object.defineProperty(exports, "menuAdditions", { get: () => menuAdditions, enumerable: true });
Object.defineProperty(exports, "OPENING_HOURS", { get: () => OPENING_HOURS, enumerable: true });
Object.defineProperty(exports, "BAKERY", { get: () => BAKERY, enumerable: true });
};
__defs["server/auth.js"] = function (exports) {
const { scryptSync, randomBytes, timingSafeEqual, createHash } = __require("ios/DemoEngine/shims/crypto.js");
const { AppError, forbidden } = __require("server/util.js");

const SESSION_SECONDS = 90 * 24 * 60 * 60;
const MAX_LOCKOUT_SECONDS = 60;

function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [kind, saltHex, keyHex] = String(stored).split('$');
  if (kind !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

const sha = (text) => createHash('sha256').update(text).digest('hex');

const failures = new Map();

function lockoutSeconds(username, now) {
  const record = failures.get(username);
  if (!record || record.count < 5) return 0;
  const wait = Math.min(MAX_LOCKOUT_SECONDS, 5 * 2 ** (record.count - 5));
  return Math.max(0, Math.ceil((record.last + wait * 1000 - now) / 1000));
}

function login(db, username, password, now = Date.now()) {
  const name = String(username || '').trim().toLowerCase();
  const wait = lockoutSeconds(name, now);
  if (wait > 0) throw new AppError(429, `Too many wrong attempts. Try again in ${wait} seconds.`);
  const employee = db.prepare('SELECT * FROM employees WHERE username = ? AND active = 1').get(name);
  const ok = employee && verifyPassword(String(password || ''), employee.password_hash);
  if (!ok) {
    const record = failures.get(name) || { count: 0, last: 0 };
    failures.set(name, { count: record.count + 1, last: now });
    throw new AppError(401, 'Wrong username or password.');
  }
  failures.delete(name);
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token_hash, employee_id, expires_at) VALUES (?, ?, ?)').run(sha(token), employee.id, Math.floor(now / 1000) + SESSION_SECONDS);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Math.floor(now / 1000));
  return { token, maxAge: SESSION_SECONDS, employee: publicEmployee(employee) };
}

function logout(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}

function employeeFromToken(db, token, now = Date.now()) {
  if (!token) return null;
  const row = db.prepare(`SELECT e.* FROM sessions s JOIN employees e ON e.id = s.employee_id
                          WHERE s.token_hash = ? AND s.expires_at > ? AND e.active = 1`).get(sha(token), Math.floor(now / 1000));
  return row ? publicEmployee(row) : null;
}

const CAPABILITIES = ['sales', 'points', 'quotes', 'online_settings', 'export', 'refunds', 'schedule'];

// Owners and managers can do all of these. Anyone else can only do what the owner has switched on for them.
function hasCap(db, id, cap) {
  const e = db.prepare('SELECT role, permissions, active FROM employees WHERE id = ?').get(Number(id));
  if (!e || !e.active) return null;
  return (e.role === 'owner' || e.role === 'manager' || String(e.permissions || '').split(',').includes(cap)) ? db.prepare('SELECT id, name, role, department_id FROM employees WHERE id = ?').get(Number(id)) : null;
}

function publicEmployee(row) {
  return { permissions: String(row.permissions || '').split(',').filter(Boolean), id: row.id, name: row.name, username: row.username, role: row.role, department_id: row.department_id ?? null, active: !!row.active, language: row.language || 'en' };
}

function resetFailures() { failures.clear(); }

const RULES = {
  'order.create': ['owner', 'manager', 'counter', 'department'],
  'order.edit': ['owner', 'manager', 'counter', 'department'],
  'order.cancel': ['owner', 'manager', 'counter', 'department'],
  'order.collect': ['owner', 'manager', 'counter', 'department'],
  'order.view': ['owner', 'manager', 'counter', 'department'],
  'payment.record': ['owner', 'manager', 'counter', 'department'],
  'payment.view': ['owner', 'manager', 'counter', 'department'],
  'audit.view': ['owner', 'manager'],
  'task.work': ['owner', 'manager', 'counter', 'department'],
  'admin.manage': ['owner', 'manager', 'counter'],
  'admin.owner': ['owner'],
};

function can(actor, action) {
  return !!actor && (RULES[action] || []).includes(actor.role);
}

function require(actor, action) {
  if (!actor) throw new AppError(401, 'Please sign in.');
  if (!can(actor, action)) throw forbidden();
}

Object.defineProperty(exports, "hashPassword", { get: () => hashPassword, enumerable: true });
Object.defineProperty(exports, "verifyPassword", { get: () => verifyPassword, enumerable: true });
Object.defineProperty(exports, "login", { get: () => login, enumerable: true });
Object.defineProperty(exports, "logout", { get: () => logout, enumerable: true });
Object.defineProperty(exports, "employeeFromToken", { get: () => employeeFromToken, enumerable: true });
Object.defineProperty(exports, "CAPABILITIES", { get: () => CAPABILITIES, enumerable: true });
Object.defineProperty(exports, "hasCap", { get: () => hasCap, enumerable: true });
Object.defineProperty(exports, "publicEmployee", { get: () => publicEmployee, enumerable: true });
Object.defineProperty(exports, "resetFailures", { get: () => resetFailures, enumerable: true });
Object.defineProperty(exports, "can", { get: () => can, enumerable: true });
Object.defineProperty(exports, "require", { get: () => require, enumerable: true });
};
__defs["server/util.js"] = function (exports) {
class AppError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields || null;
  }
}

const bad = (message, fields) => new AppError(400, message, fields);
const forbidden = (message = 'You do not have permission to do that.') => new AppError(403, message);
const notFound = (message = 'Not found.') => new AppError(404, message);
const conflict = (message) => new AppError(409, message);

function localNow(timezone = 'America/Los_Angeles', date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).reduce((acc, p) => (acc[p.type] = p.value, acc), {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

const localDate = (iso) => iso.slice(0, 10);

function addDays(dateString, days) {
  const [y, m, d] = dateString.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d + days));
  return base.toISOString().slice(0, 10);
}

function minutesBetween(fromIso, toIso) {
  const a = Date.parse(fromIso.length === 16 ? fromIso + ':00Z' : fromIso + 'Z');
  const b = Date.parse(toIso.length === 16 ? toIso + ':00Z' : toIso + 'Z');
  return Math.round((b - a) / 60000);
}

// Date.parse rolls February 30 into March. Compare the UTC calendar day
// back to the input without interpreting bakery wall time in the host zone.
function isCalendarDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const stamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value;
}

const isIsoMinute = (value) => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) && isCalendarDay(value.slice(0, 10));

const money = (cents) => `$${(cents / 100).toFixed(2)}`;

function clean(value, max = 500) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function cleanBlock(value, max = 1000) {
  return typeof value === 'string' ? value.replace(/\r/g, '').trim().slice(0, max) : '';
}

Object.defineProperty(exports, "AppError", { get: () => AppError, enumerable: true });
Object.defineProperty(exports, "bad", { get: () => bad, enumerable: true });
Object.defineProperty(exports, "forbidden", { get: () => forbidden, enumerable: true });
Object.defineProperty(exports, "notFound", { get: () => notFound, enumerable: true });
Object.defineProperty(exports, "conflict", { get: () => conflict, enumerable: true });
Object.defineProperty(exports, "localNow", { get: () => localNow, enumerable: true });
Object.defineProperty(exports, "localDate", { get: () => localDate, enumerable: true });
Object.defineProperty(exports, "addDays", { get: () => addDays, enumerable: true });
Object.defineProperty(exports, "minutesBetween", { get: () => minutesBetween, enumerable: true });
Object.defineProperty(exports, "isCalendarDay", { get: () => isCalendarDay, enumerable: true });
Object.defineProperty(exports, "isIsoMinute", { get: () => isIsoMinute, enumerable: true });
Object.defineProperty(exports, "money", { get: () => money, enumerable: true });
Object.defineProperty(exports, "clean", { get: () => clean, enumerable: true });
Object.defineProperty(exports, "cleanBlock", { get: () => cleanBlock, enumerable: true });
};
__defs["server/orders.js"] = function (exports) {
const { createHash } = __require("ios/DemoEngine/shims/crypto.js");
const { tx, getSettings } = __require("server/db.js");
const { AppError, bad, conflict, forbidden, notFound, clean, cleanBlock, isIsoMinute, localNow, localDate, addDays, money } = __require("server/util.js");
const { can } = __require("server/auth.js");
const { DISCOUNTS } = __require("server/menu.js");
const { syncStock } = __require("server/inventory.js");
const { customerForOrder, phoneKey, phoneSearchDigits, loyaltyRules, rewardFor, settleLoyalty, notify, earnedText, customerFlags } = __require("server/customers.js");

const ACTIVE_TASK = ['new', 'acknowledged', 'preparing', 'ready'];

function paymentStatus(order) {
  if (order.paid_cents <= 0) return 'unpaid';
  return order.paid_cents >= order.total_cents ? 'paid' : 'partial';
}

function writeAudit(db, actor, orderId, action, detail = '', at = null) {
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

function orderPhoneError(phone, required) {
  if (!phone) return required ? 'Enter the customer phone number.' : null;
  const digits = phone.replace(/\D/g, '');
  return digits.length < 7 || digits.length > 15 ? 'That phone number does not look right.' : null;
}

function normalizeOrderInput(db, input, { editing = false, existingProductIds = new Set(), orderId = 0 } = {}) {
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

function getOrder(db, id, { withAudit = false } = {}) {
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

function setOrderNote(db, actor, id, note) {
  return tx(db, () => {
    const existing = getOrder(db, id);
    if (!existing) throw notFound('That order does not exist.');
    const text = cleanBlock(note, 500);
    db.prepare('UPDATE orders SET notes = ?, updated_at = ? WHERE id = ?').run(text, localNow(getSettings(db).timezone), id);
    writeAudit(db, actor, id, 'order.noted', text ? `Note: ${text}` : 'Note removed');
    return { order: getOrder(db, id), events: [{ type: 'order-touched', order_id: id, number: existing.daily_number }] };
  });
}

function setItemMade(db, actor, itemId, made) {
  return tx(db, () => {
    const item = db.prepare('SELECT id, order_id, name FROM order_items WHERE id = ?').get(itemId);
    if (!item) throw notFound('That item does not exist.');
    const now = localNow(getSettings(db).timezone);
    db.prepare('UPDATE order_items SET made_at = ? WHERE id = ?').run(made ? now : '', itemId);
    return { item: { id: itemId, made: !!made }, events: [{ type: 'order-touched', order_id: item.order_id }] };
  });
}

function addOrderPhoto(db, actor, orderId, file) {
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

function recentCustomers(db, q) {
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

function approveOrder(db, actor, id, approverId) {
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

function createOrder(db, actor, input) {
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

function modifyOrder(db, actor, id, input) {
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

function cancelOrder(db, actor, id, reason) {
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

function taskAction(db, actor, taskId, action) {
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

function addPayment(db, actor, orderId, input) {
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
function refundOrder(db, actor, orderId, { amount_cents, method, reason }, approver) {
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

function markOrderReady(db, actor, id) {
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

function reopenOrder(db, actor, id) {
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

function collectOrder(db, actor, id, { confirm_balance = false } = {}) {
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

function listOrders(db, { from, to, statuses, q, departmentId } = {}) {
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

function dashboard(db, now = null) {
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

function departmentTasks(db, departmentId) {
  const rows = db.prepare(`SELECT t.*, o.number, o.customer_name, o.pickup_at, o.notes, o.status AS order_status, o.source
                           FROM tasks t JOIN orders o ON o.id = t.order_id WHERE t.department_id = ? ORDER BY o.pickup_at, o.number`).all(departmentId);
  const links = db.prepare(`SELECT ti.task_id, i.name, i.qty, i.instructions FROM task_items ti JOIN order_items i ON i.id = ti.item_id
                            JOIN tasks t ON t.id = ti.task_id WHERE t.department_id = ? ORDER BY i.id`).all(departmentId);
  const lastChange = db.prepare(`SELECT detail FROM audit WHERE order_id = ? AND action IN ('order.modified', 'order.canceled') ORDER BY id DESC LIMIT 1`);
  return rows.map((row) => ({ ...row, modified: !!row.modified, items: links.filter((l) => l.task_id === row.id), last_change: row.modified ? (lastChange.get(row.order_id)?.detail || '') : '' }));
}

Object.defineProperty(exports, "paymentStatus", { get: () => paymentStatus, enumerable: true });
Object.defineProperty(exports, "writeAudit", { get: () => writeAudit, enumerable: true });
Object.defineProperty(exports, "orderPhoneError", { get: () => orderPhoneError, enumerable: true });
Object.defineProperty(exports, "normalizeOrderInput", { get: () => normalizeOrderInput, enumerable: true });
Object.defineProperty(exports, "getOrder", { get: () => getOrder, enumerable: true });
Object.defineProperty(exports, "setOrderNote", { get: () => setOrderNote, enumerable: true });
Object.defineProperty(exports, "setItemMade", { get: () => setItemMade, enumerable: true });
Object.defineProperty(exports, "addOrderPhoto", { get: () => addOrderPhoto, enumerable: true });
Object.defineProperty(exports, "recentCustomers", { get: () => recentCustomers, enumerable: true });
Object.defineProperty(exports, "approveOrder", { get: () => approveOrder, enumerable: true });
Object.defineProperty(exports, "createOrder", { get: () => createOrder, enumerable: true });
Object.defineProperty(exports, "modifyOrder", { get: () => modifyOrder, enumerable: true });
Object.defineProperty(exports, "cancelOrder", { get: () => cancelOrder, enumerable: true });
Object.defineProperty(exports, "taskAction", { get: () => taskAction, enumerable: true });
Object.defineProperty(exports, "addPayment", { get: () => addPayment, enumerable: true });
Object.defineProperty(exports, "refundOrder", { get: () => refundOrder, enumerable: true });
Object.defineProperty(exports, "markOrderReady", { get: () => markOrderReady, enumerable: true });
Object.defineProperty(exports, "reopenOrder", { get: () => reopenOrder, enumerable: true });
Object.defineProperty(exports, "collectOrder", { get: () => collectOrder, enumerable: true });
Object.defineProperty(exports, "listOrders", { get: () => listOrders, enumerable: true });
Object.defineProperty(exports, "dashboard", { get: () => dashboard, enumerable: true });
Object.defineProperty(exports, "departmentTasks", { get: () => departmentTasks, enumerable: true });
};
__defs["server/inventory.js"] = function (exports) {
const { getSettings } = __require("server/db.js");
const { bad, notFound, clean, localNow, localDate } = __require("server/util.js");

const now = (db) => localNow(getSettings(db).timezone);

// ----- ingredient and supply stock -----

function listInventory(db) {
  return db.prepare('SELECT * FROM inventory_items ORDER BY active DESC, section, name').all()
    .map((r) => ({ ...r, active: !!r.active, low: !!r.active && r.low_at > 0 && r.on_hand <= r.low_at }));
}

function saveInventoryItem(db, actor, id, input) {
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
function adjustInventory(db, actor, id, change, reason) {
  const item = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(id);
  if (!item) throw notFound('No such item.');
  const n = Number(change);
  if (!Number.isFinite(n) || n === 0 || Math.abs(n) > 1e7) throw bad('Enter how much came in or went out.', { change: 'Enter an amount.' });
  if (item.on_hand + n < 0) throw bad(`Only ${item.on_hand} ${item.unit} on hand.`, { change: 'More than we have.' });
  db.prepare('UPDATE inventory_items SET on_hand = on_hand + ? WHERE id = ?').run(n, id);
  db.prepare('INSERT INTO inventory_log(item_id, change, reason, by_name, at) VALUES (?, ?, ?, ?, ?)').run(id, n, clean(reason, 120) || (n > 0 ? 'Delivery' : 'Used'), actor?.name || '', now(db));
  return db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(id);
}

function inventoryLog(db, id) {
  return db.prepare('SELECT * FROM inventory_log WHERE item_id = ? ORDER BY id DESC LIMIT 50').all(id);
}

function lowStock(db) {
  return db.prepare('SELECT id, name, unit, on_hand, low_at FROM inventory_items WHERE active = 1 AND low_at > 0 AND on_hand <= low_at ORDER BY name').all();
}

// ----- how many of a product are left on a day (set a limit and the app stops taking orders at zero) -----

function soldOnDay(db, productId, day, exceptOrderId = 0) {
  return db.prepare(`SELECT COALESCE(SUM(i.qty), 0) AS n FROM order_items i JOIN orders o ON o.id = i.order_id
                     WHERE i.product_id = ? AND substr(o.pickup_at, 1, 10) = ? AND o.status != 'canceled' AND o.id != ?`).get(productId, day, exceptOrderId).n;
}

function availability(db, day) {
  const out = {};
  for (const p of db.prepare('SELECT id, daily_limit FROM products WHERE active = 1 AND daily_limit > 0').all()) {
    const sold = soldOnDay(db, p.id, day);
    out[p.id] = { limit: p.daily_limit, sold, left: Math.max(0, p.daily_limit - sold) };
  }
  return out;
}

const today = (db) => localDate(now(db));

// ----- recipes: what one of a product uses, so stock goes down by itself and the cost of a product is known -----

function getRecipe(db, productId) {
  return db.prepare(`SELECT r.item_id, r.qty, i.name, i.unit, i.cost_cents FROM recipe_lines r JOIN inventory_items i ON i.id = r.item_id WHERE r.product_id = ? ORDER BY i.name`).all(productId);
}

function setRecipe(db, productId, lines) {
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

function productCostCents(db, productId) {
  return Math.round(getRecipe(db, productId).reduce((s, r) => s + r.qty * r.cost_cents, 0));
}

// Makes the stock match the order: an order that is not canceled uses its recipes once. Safe to call after every change.
function syncStock(db, orderId) {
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
function reorderList(db) {
  const rows = db.prepare('SELECT id, name, unit, supplier, on_hand, low_at, cost_cents FROM inventory_items WHERE active = 1 AND low_at > 0 AND on_hand <= low_at ORDER BY supplier, name').all()
    .map((r) => ({ ...r, suggest: Math.max(1, Math.ceil(r.low_at * 2 - r.on_hand)), estimate_cents: Math.round(Math.max(1, Math.ceil(r.low_at * 2 - r.on_hand)) * r.cost_cents) }));
  const groups = new Map();
  for (const r of rows) { const key = r.supplier || 'No supplier'; groups.set(key, [...(groups.get(key) || []), r]); }
  return { suppliers: [...groups].map(([supplier, items]) => ({ supplier, items, estimate_cents: items.reduce((s, i) => s + i.estimate_cents, 0) })) };
}

// ----- team checklists and shifts -----

const weekdayOf = (day) => new Date(day + 'T12:00:00Z').getUTCDay();

function checklistFor(db, day) {
  const items = db.prepare('SELECT * FROM checklist_items WHERE active = 1 ORDER BY list, sort, id').all().filter((i) => JSON.parse(i.weekdays).includes(weekdayOf(day)));
  const done = new Map(db.prepare('SELECT item_id, by_name, at FROM checklist_done WHERE day = ?').all(day).map((d) => [d.item_id, d]));
  const lists = new Map();
  for (const i of items) lists.set(i.list, [...(lists.get(i.list) || []), { id: i.id, title: i.title, done: done.has(i.id), by: done.get(i.id)?.by_name || '', at: done.get(i.id)?.at || '' }]);
  return { day, lists: [...lists].map(([name, rows]) => ({ name, items: rows })), left: items.filter((i) => !done.has(i.id)).length };
}

function saveChecklistItem(db, id, input) {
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

function setChecklistDone(db, actor, id, day, done) {
  if (!db.prepare('SELECT 1 FROM checklist_items WHERE id = ?').get(id)) throw notFound('No such task.');
  if (done) db.prepare('INSERT OR REPLACE INTO checklist_done(item_id, day, by_name, at) VALUES (?, ?, ?, ?)').run(id, day, actor?.name || '', now(db));
  else db.prepare('DELETE FROM checklist_done WHERE item_id = ? AND day = ?').run(id, day);
}

function shiftsFor(db, from, days) {
  const to = new Date(Date.parse(from + 'T12:00:00Z') + (days - 1) * 86400000).toISOString().slice(0, 10);
  return db.prepare('SELECT s.id, s.employee_id, e.name AS employee, s.day, s.start_time, s.end_time, s.note FROM shifts s JOIN employees e ON e.id = s.employee_id WHERE s.day BETWEEN ? AND ? ORDER BY s.day, s.start_time, e.name').all(from, to);
}

function saveShift(db, input) {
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

function removeShift(db, id) {
  if (!db.prepare('SELECT 1 FROM shifts WHERE id = ?').get(id)) throw notFound('No such shift.');
  db.prepare('DELETE FROM shifts WHERE id = ?').run(id);
}

Object.defineProperty(exports, "listInventory", { get: () => listInventory, enumerable: true });
Object.defineProperty(exports, "saveInventoryItem", { get: () => saveInventoryItem, enumerable: true });
Object.defineProperty(exports, "adjustInventory", { get: () => adjustInventory, enumerable: true });
Object.defineProperty(exports, "inventoryLog", { get: () => inventoryLog, enumerable: true });
Object.defineProperty(exports, "lowStock", { get: () => lowStock, enumerable: true });
Object.defineProperty(exports, "soldOnDay", { get: () => soldOnDay, enumerable: true });
Object.defineProperty(exports, "availability", { get: () => availability, enumerable: true });
Object.defineProperty(exports, "today", { get: () => today, enumerable: true });
Object.defineProperty(exports, "getRecipe", { get: () => getRecipe, enumerable: true });
Object.defineProperty(exports, "setRecipe", { get: () => setRecipe, enumerable: true });
Object.defineProperty(exports, "productCostCents", { get: () => productCostCents, enumerable: true });
Object.defineProperty(exports, "syncStock", { get: () => syncStock, enumerable: true });
Object.defineProperty(exports, "reorderList", { get: () => reorderList, enumerable: true });
Object.defineProperty(exports, "checklistFor", { get: () => checklistFor, enumerable: true });
Object.defineProperty(exports, "saveChecklistItem", { get: () => saveChecklistItem, enumerable: true });
Object.defineProperty(exports, "setChecklistDone", { get: () => setChecklistDone, enumerable: true });
Object.defineProperty(exports, "shiftsFor", { get: () => shiftsFor, enumerable: true });
Object.defineProperty(exports, "saveShift", { get: () => saveShift, enumerable: true });
Object.defineProperty(exports, "removeShift", { get: () => removeShift, enumerable: true });
};
__defs["server/customers.js"] = function (exports) {
const { createHash, randomBytes } = __require("ios/DemoEngine/shims/crypto.js");
const { getSettings } = __require("server/db.js");
const { AppError, bad, notFound, clean, cleanBlock, localNow } = __require("server/util.js");
const { hashPassword, verifyPassword } = __require("server/auth.js");
const { businessVars } = __require("server/business.js");

const SESSION_SECONDS = 180 * 24 * 60 * 60;
const sha = (text) => createHash('sha256').update(text).digest('hex');
const LANGS = ['en', 'es', 'fr', 'fa'];
const ALLERGENS = ['gluten', 'dairy', 'eggs', 'peanuts', 'tree nuts', 'sesame', 'soy', 'fish'];
const DIETS = ['dairy-free', 'nut-free', 'egg-free', 'vegan', 'low sugar'];

// A phone number as digits only, without a leading US country code, so {phone} and +1 555-010-0100 are the same person.
function phoneKey(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits.length >= 7 ? digits : '';
}

function csvList(value, allowed) {
  const raw = Array.isArray(value) ? value : String(value || '').split(',');
  const out = [];
  for (const item of raw.map((x) => String(x).trim().toLowerCase()).filter(Boolean)) if ((!allowed || allowed.includes(item)) && !out.includes(item)) out.push(item);
  return out.join(',');
}
const listOf = (text) => String(text || '').split(',').map((x) => x.trim()).filter(Boolean);

const now = (db) => localNow(getSettings(db).timezone);

function publicCustomer(row, { secret = false } = {}) {
  if (!row) return null;
  const out = { id: row.id, name: row.name, phone: row.phone, email: row.email, language: row.language, notes: row.notes, allergens: listOf(row.allergens), diet: listOf(row.diet), tags: listOf(row.tags), birthday: row.birthday, address: row.address, points: row.points, verified: !!row.verified, has_account: !!row.password_hash, created_at: row.created_at };
  if (!secret) return out;
  return out;
}

// Finds the customer for a phone number, or creates one. Used by every order so staff always have one record per person.
function customerForOrder(db, name, phone) {
  const key = phoneKey(phone);
  if (!key) return null;
  const found = db.prepare('SELECT * FROM customers WHERE phone_key = ?').get(key);
  const stamp = now(db);
  if (found) {
    if (!found.name && name) db.prepare('UPDATE customers SET name = ?, updated_at = ? WHERE id = ?').run(name, stamp, found.id);
    return found.id;
  }
  return Number(db.prepare('INSERT INTO customers(name, phone, phone_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(name || '', clean(phone, 40), key, stamp, stamp).lastInsertRowid);
}

function customerHistory(db, id, limit = 30) {
  return db.prepare(`SELECT id, daily_number, pickup_at, status, total_cents, paid_cents, kind, source FROM orders WHERE customer_id = ? ORDER BY pickup_at DESC LIMIT ?`).all(id, limit);
}

function customerStats(db, id) {
  return db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total_cents), 0) AS spent_cents, MAX(pickup_at) AS last_pickup FROM orders WHERE customer_id = ? AND status != 'canceled'`).get(id);
}

function getCustomer(db, id) {
  const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!row) return null;
  const favorites = db.prepare(`SELECT i.name, SUM(i.qty) AS qty FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.customer_id = ? AND o.status != 'canceled' GROUP BY i.name ORDER BY qty DESC LIMIT 5`).all(id);
  return { ...publicCustomer(row), ...customerStats(db, id), favorites, history: customerHistory(db, id), ledger: db.prepare('SELECT kind, points, note, at, order_id FROM loyalty_ledger WHERE customer_id = ? ORDER BY id DESC LIMIT 20').all(id) };
}

// A number inside a name or tag (e.g. Room 555) is not a phone search.
function phoneSearchDigits(term) {
  if (!/^\+?[\d ().-]+$/.test(term)) return '';
  const digits = term.replace(/\D/g, '');
  return phoneKey(term) || digits;
}

function listCustomers(db, q = '') {
  const term = clean(q, 80);
  const digits = phoneSearchDigits(term);
  const where = [], params = [];
  if (term) {
    const parts = ['instr(lower(c.name), lower(?))', 'instr(lower(c.tags), lower(?))'];
    params.push(term, term);
    if (digits.length >= 3) {
      parts.push('instr(c.phone_key, ?)');
      params.push(digits);
    }
    where.push('(' + parts.join(' OR ') + ')');
  }
  const sql = `SELECT c.*, (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id AND o.status != 'canceled') AS orders,
                      (SELECT COALESCE(SUM(total_cents), 0) FROM orders o WHERE o.customer_id = c.id AND o.status != 'canceled') AS spent_cents,
                      (SELECT MAX(pickup_at) FROM orders o WHERE o.customer_id = c.id) AS last_pickup
               FROM customers c ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY COALESCE(last_pickup, c.created_at) DESC LIMIT 200`;
  return db.prepare(sql).all(...params).map((r) => ({ ...publicCustomer(r), orders: r.orders, spent_cents: r.spent_cents, last_pickup: r.last_pickup }));
}

function saveCustomer(db, id, input) {
  const existing = id ? db.prepare('SELECT * FROM customers WHERE id = ?').get(id) : null;
  if (id && !existing) throw notFound('No such customer.');
  const name = clean(input.name ?? existing?.name ?? '', 120);
  const phone = clean(input.phone ?? existing?.phone ?? '', 40);
  const key = phoneKey(phone);
  const fields = {};
  if (!name) fields.name = 'Enter the customer name.';
  if (phone && !key) fields.phone = 'That phone number does not look right.';
  if (key) {
    const other = db.prepare('SELECT id FROM customers WHERE phone_key = ? AND id != ?').get(key, id || 0);
    if (other) fields.phone = 'Another customer already has that phone number.';
  }
  if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
  const language = LANGS.includes(input.language) ? input.language : (existing?.language || 'en');
  const row = {
    name, phone, key, language,
    email: clean(input.email ?? existing?.email ?? '', 120),
    notes: cleanBlock(input.notes ?? existing?.notes ?? '', 1000),
    allergens: input.allergens !== undefined ? csvList(input.allergens, ALLERGENS) : (existing?.allergens || ''),
    diet: input.diet !== undefined ? csvList(input.diet, DIETS) : (existing?.diet || ''),
    tags: input.tags !== undefined ? csvList(input.tags) : (existing?.tags || ''),
    birthday: /^\d{2}-\d{2}$/.test(input.birthday ?? '') ? input.birthday : (input.birthday === '' ? '' : (existing?.birthday || '')),
    address: cleanBlock(input.address ?? existing?.address ?? '', 300),
  };
  const stamp = now(db);
  if (existing) {
    db.prepare('UPDATE customers SET name=?, phone=?, phone_key=?, language=?, email=?, notes=?, allergens=?, diet=?, tags=?, birthday=?, address=?, updated_at=? WHERE id=?')
      .run(row.name, row.phone, row.key, row.language, row.email, row.notes, row.allergens, row.diet, row.tags, row.birthday, row.address, stamp, existing.id);
    return existing.id;
  }
  return Number(db.prepare('INSERT INTO customers(name, phone, phone_key, language, email, notes, allergens, diet, tags, birthday, address, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(row.name, row.phone, row.key, row.language, row.email, row.notes, row.allergens, row.diet, row.tags, row.birthday, row.address, stamp, stamp).lastInsertRowid);
}

// What the counter and the sections must see on an order for this customer.
function customerFlags(db, customerId) {
  if (!customerId) return null;
  const c = db.prepare('SELECT name, notes, allergens, diet, tags FROM customers WHERE id = ?').get(customerId);
  if (!c || (!c.notes && !c.allergens && !c.diet && !c.tags)) return null;
  return { notes: c.notes, allergens: listOf(c.allergens), diet: listOf(c.diet), tags: listOf(c.tags) };
}

// ----- loyalty -----

function loyaltyRules(db) {
  const l = getSettings(db).loyalty || {};
  return { enabled: l.enabled !== false, points_per_dollar: Number(l.points_per_dollar) || 1, redeem_points: Number(l.redeem_points) || 100, redeem_cents: Number(l.redeem_cents) || 500, birthday_points: l.birthday_points === undefined ? 50 : Math.max(0, Number(l.birthday_points) || 0) };
}

// Makes the ledger match the order: points earned only while it is picked up, points spent only while it is not canceled.
// Safe to call as often as you like.
function settleLoyalty(db, orderId) {
  const o = db.prepare('SELECT id, customer_id, status, total_cents, paid_cents, points_used, daily_number FROM orders WHERE id = ?').get(orderId);
  if (!o || !o.customer_id) return;
  const rules = loyaltyRules(db);
  if (!rules.enabled) return;
  const stamp = now(db);
  const net = (kind) => db.prepare('SELECT COALESCE(SUM(points), 0) AS n FROM loyalty_ledger WHERE order_id = ? AND kind = ?').get(orderId, kind).n;
  const earnWant = o.status === 'collected' ? Math.floor(Math.max(0, Math.min(o.total_cents, o.paid_cents || o.total_cents)) / 100 * rules.points_per_dollar) : 0;
  const redeemWant = o.status === 'canceled' ? 0 : -o.points_used;
  let delta = 0;
  for (const [kind, want, note] of [['earn', earnWant, `Order #${o.daily_number}`], ['redeem', redeemWant, `Reward on order #${o.daily_number}`]]) {
    const diff = want - net(kind);
    if (diff !== 0) {
      db.prepare('INSERT INTO loyalty_ledger(customer_id, order_id, kind, points, note, at) VALUES (?, ?, ?, ?, ?, ?)').run(o.customer_id, orderId, kind, diff, note, stamp);
      delta += diff;
    }
  }
  if (delta) db.prepare('UPDATE customers SET points = MAX(0, points + ?) WHERE id = ?').run(delta, o.customer_id);
}

function adjustPoints(db, customerId, points, note, actor) {
  const c = db.prepare('SELECT id, points FROM customers WHERE id = ?').get(customerId);
  if (!c) throw notFound('No such customer.');
  const n = Number(points);
  if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 100000) throw bad('Enter a number of points.', { points: 'Enter a number of points.' });
  if (c.points + n < 0) throw bad('That would take the points below zero.', { points: 'Too many points to take off.' });
  db.prepare('INSERT INTO loyalty_ledger(customer_id, order_id, kind, points, note, at) VALUES (?, NULL, ?, ?, ?, ?)').run(c.id, 'adjust', n, clean(note, 120) || `By ${actor?.name || 'staff'}`, now(db));
  db.prepare('UPDATE customers SET points = points + ? WHERE id = ?').run(n, c.id);
  return db.prepare('SELECT points FROM customers WHERE id = ?').get(c.id).points;
}

// How much a given number of points is worth, in whole rewards.
function rewardFor(db, points) {
  const rules = loyaltyRules(db);
  const steps = Math.floor(points / rules.redeem_points);
  return { steps, points: steps * rules.redeem_points, cents: steps * rules.redeem_cents };
}

// ----- customer messages -----

const MESSAGES = {
  received: { en: ['We got your order', 'Order #{n} is in. We will start on it soon.'], es: ['Recibimos tu pedido', 'El pedido #{n} está recibido. Pronto empezamos.'], fr: ['Nous avons votre commande', 'La commande #{n} est reçue. Nous commençons bientôt.'], fa: ['سفارش شما دریافت شد', 'سفارش شمارهٔ {n} ثبت شد. به‌زودی شروع می‌کنیم.'] },
  ready: { en: ['Your order is ready', 'Order #{n} is ready to pick up at {street}.'], es: ['Tu pedido está listo', 'El pedido #{n} está listo para recoger en {street}.'], fr: ['Votre commande est prête', 'La commande #{n} est prête à retirer au {street}.'], fa: ['سفارش شما آماده است', 'سفارش شمارهٔ {n} برای تحویل در {street} آماده است.'] },
  collected: { en: ['Thank you!', 'Order #{n} was picked up. {points}'], es: ['¡Gracias!', 'El pedido #{n} fue recogido. {points}'], fr: ['Merci !', 'La commande #{n} a été retirée. {points}'], fa: ['ممنون!', 'سفارش شمارهٔ {n} تحویل داده شد. {points}'] },
  canceled: { en: ['Order canceled', 'Order #{n} was canceled. Call us at {phone} with any question.'], es: ['Pedido cancelado', 'El pedido #{n} fue cancelado. Llámanos al {phone} si tienes preguntas.'], fr: ['Commande annulée', 'La commande #{n} a été annulée. Appelez-nous au {phone} pour toute question.'], fa: ['سفارش لغو شد', 'سفارش شمارهٔ {n} لغو شد. برای هر سؤالی با {phone} تماس بگیرید.'] },
  quote: { en: ['Your cake quote is ready', 'We priced your cake request: {amount}. Open it to accept.'], es: ['Tu cotización del pastel está lista', 'Cotizamos tu pastel: {amount}. Ábrela para aceptar.'], fr: ['Le devis de votre gâteau est prêt', 'Nous avons chiffré votre gâteau : {amount}. Ouvrez-le pour accepter.'], fa: ['قیمت کیک شما آماده است', 'قیمت کیک شما: {amount}. برای تأیید آن را باز کنید.'] },
  declined: { en: ['About your cake request', 'We cannot make your cake request as asked. {note}'], es: ['Sobre tu solicitud de pastel', 'No podemos hacer tu pastel como lo pediste. {note}'], fr: ['À propos de votre demande de gâteau', 'Nous ne pouvons pas réaliser votre gâteau tel quel. {note}'], fa: ['دربارهٔ درخواست کیک شما', 'نمی‌توانیم کیک شما را به این صورت بپزیم. {note}'] },
  birthday: { en: ['Happy birthday from {bakery}!', 'We added {points} points to your account. Enjoy something sweet.'], es: ['¡Feliz cumpleaños de parte de {bakery}!', 'Agregamos {points} puntos a tu cuenta. Disfruta un postre.'], fr: ['Joyeux anniversaire de la part de {bakery} !', 'Nous avons ajouté {points} points à votre compte. Régalez-vous.'], fa: ['تولدتان مبارک از طرف دلیس!', '{points} امتیاز به حساب شما اضافه شد. چیز شیرینی بخورید.'] },
  out: { en: ['Your order is on its way', 'Order #{n} is out for delivery.'], es: ['Tu pedido va en camino', 'El pedido #{n} salió a entrega.'], fr: ['Votre commande est en route', 'La commande #{n} est partie en livraison.'], fa: ['سفارش شما در راه است', 'سفارش شمارهٔ {n} برای تحویل حرکت کرد.'] },
  delivered: { en: ['Delivered', 'Order #{n} was delivered. Enjoy!'], es: ['Entregado', 'El pedido #{n} fue entregado. ¡Que lo disfrutes!'], fr: ['Livré', 'La commande #{n} a été livrée. Bon appétit !'], fa: ['تحویل داده شد', 'سفارش شمارهٔ {n} تحویل داده شد. نوش جان!'] },
  deposit: { en: ['Deposit reminder', 'Order #{n} needs its deposit of {amount} so we can start on it.'], es: ['Recordatorio del depósito', 'El pedido #{n} necesita su depósito de {amount} para empezar.'], fr: ['Rappel d’acompte', 'La commande #{n} attend son acompte de {amount} pour que nous commencions.'], fa: ['یادآوری بیعانه', 'برای شروع سفارش شمارهٔ {n} بیعانهٔ {amount} لازم است.'] },
  quote_reminder: { en: ['Your cake price is waiting', 'We sent you a price for your cake. Open the Cakes tab to book it.'], es: ['Tu precio del pastel te espera', 'Te enviamos un precio para tu pastel. Abre la pestaña Pasteles para reservarlo.'], fr: ['Le prix de votre gâteau vous attend', 'Nous vous avons envoyé un prix. Ouvrez l’onglet Gâteaux pour réserver.'], fa: ['قیمت کیک شما منتظر است', 'قیمت کیک را فرستادیم. برای رزرو، زبانهٔ کیک را باز کنید.'] },
  restock: { en: ['Back in stock', '{name} is available again. Order it in the app.'], es: ['Ya hay de nuevo', '{name} está disponible otra vez. Pídelo en la app.'], fr: ['De retour en stock', '{name} est de nouveau disponible. Commandez dans l’app.'], fa: ['دوباره موجود شد', '{name} دوباره موجود است. در برنامه سفارش دهید.'] },
  reminder: { en: ['Pick-up tomorrow', 'Order #{n} is ready for you tomorrow at {time}.'], es: ['Recoges mañana', 'Tu pedido #{n} te espera mañana a las {time}.'], fr: ['Retrait demain', 'Votre commande #{n} vous attend demain à {time}.'], fa: ['فردا تحویل می‌گیرید', 'سفارش شمارهٔ {n} فردا ساعت {time} آماده است.'] },
  balance: { en: ['Balance due at pick up', 'Order #{n} has {amount} left to pay when you pick up.'], es: ['Saldo al recoger', 'Al pedido #{n} le faltan {amount} por pagar al recoger.'], fr: ['Solde à régler au retrait', 'Il reste {amount} à régler pour la commande #{n}.'], fa: ['باقی‌مانده هنگام تحویل', 'برای سفارش شمارهٔ {n} مبلغ {amount} هنگام تحویل باقی مانده است.'] },
};

function notify(db, orderId, kind, vars = {}) {
  const o = db.prepare('SELECT id, customer_id, daily_number FROM orders WHERE id = ?').get(orderId);
  if (!o?.customer_id) return;
  const c = db.prepare("SELECT language FROM customers WHERE id = ? AND password_hash != ''").get(o.customer_id);
  if (!c) return;
  const text = MESSAGES[kind]?.[c.language] || MESSAGES[kind]?.en;
  if (!text) return;
  const biz = businessVars(db);
  const fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => (k === 'n' ? o.daily_number : vars[k] ?? biz[k] ?? ''));
  // one message of a kind per order is enough (a reopened and re-finished order should not buzz twice)
  if (db.prepare('SELECT 1 FROM notifications WHERE order_id = ? AND kind = ?').get(orderId, kind) && kind !== 'collected') return;
  db.prepare('INSERT INTO notifications(customer_id, order_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(o.customer_id, orderId, kind, fill(text[0]), fill(text[1]).trim(), now(db));
}

function notifyCustomer(db, customerId, kind, vars = {}) {
  const c = db.prepare("SELECT language FROM customers WHERE id = ? AND password_hash != ''").get(customerId);
  if (!c) return;
  const text = MESSAGES[kind]?.[c.language] || MESSAGES[kind]?.en;
  if (!text) return;
  const biz = businessVars(db);
  const fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? biz[k] ?? '');
  db.prepare('INSERT INTO notifications(customer_id, order_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(customerId, vars.order_id ?? null, kind, fill(text[0]), fill(text[1]).trim(), now(db));
}

// ----- customer sign-in -----

const failures = new Map();
function locked(key, at) {
  const r = failures.get(key);
  if (!r || r.count < 5) return 0;
  return Math.max(0, Math.ceil((r.last + Math.min(60, 5 * 2 ** (r.count - 5)) * 1000 - at) / 1000));
}
function resetCustomerFailures() { failures.clear(); }

function startSession(db, customerId, at = Date.now()) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO customer_sessions(token_hash, customer_id, expires_at) VALUES (?, ?, ?)').run(sha(token), customerId, Math.floor(at / 1000) + SESSION_SECONDS);
  db.prepare('DELETE FROM customer_sessions WHERE expires_at < ?').run(Math.floor(at / 1000));
  return { token, maxAge: SESSION_SECONDS };
}

function registerCustomer(db, input) {
  const name = clean(input.name, 120);
  const phone = clean(input.phone, 40);
  const key = phoneKey(phone);
  const password = String(input.password || '');
  const fields = {};
  if (!name) fields.name = 'Enter your name.';
  if (!key) fields.phone = 'That phone number does not look right.';
  if (password.length < 6) fields.password = 'Use a password of at least 6 characters.';
  if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
  const language = LANGS.includes(input.language) ? input.language : 'en';
  const existing = db.prepare('SELECT * FROM customers WHERE phone_key = ?').get(key);
  const stamp = now(db);
  let id;
  if (existing) {
    if (existing.password_hash) throw new AppError(409, 'There is already an account with that phone number. Sign in instead.', { phone: 'Already has an account.' });
    // The bakery already knows this number from counter orders. Their history and points stay hidden until staff confirm it is the same person.
    const hasHistory = db.prepare('SELECT 1 FROM orders WHERE customer_id = ?').get(existing.id) || existing.points > 0;
    db.prepare('UPDATE customers SET password_hash = ?, verified = ?, language = ?, name = COALESCE(NULLIF(name, \'\'), ?), updated_at = ? WHERE id = ?').run(hashPassword(password), hasHistory ? 0 : 1, language, name, stamp, existing.id);
    id = existing.id;
  } else {
    id = Number(db.prepare('INSERT INTO customers(name, phone, phone_key, email, password_hash, language, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(name, phone, key, clean(input.email, 120), hashPassword(password), language, stamp, stamp).lastInsertRowid);
  }
  return { id, ...startSession(db, id) };
}

function loginCustomer(db, phone, password, at = Date.now()) {
  const key = phoneKey(phone);
  const wait = locked(key, at);
  if (wait > 0) throw new AppError(429, `Too many wrong attempts. Try again in ${wait} seconds.`);
  const c = key ? db.prepare('SELECT * FROM customers WHERE phone_key = ?').get(key) : null;
  if (!c || !c.password_hash || !verifyPassword(String(password || ''), c.password_hash)) {
    const r = failures.get(key) || { count: 0, last: 0 };
    failures.set(key, { count: r.count + 1, last: at });
    throw new AppError(401, 'Wrong phone number or password.');
  }
  failures.delete(key);
  return { id: c.id, ...startSession(db, c.id, at) };
}

function logoutCustomer(db, token) {
  if (token) db.prepare('DELETE FROM customer_sessions WHERE token_hash = ?').run(sha(token));
}

function customerFromToken(db, token, at = Date.now()) {
  if (!token) return null;
  return db.prepare(`SELECT c.* FROM customer_sessions s JOIN customers c ON c.id = s.customer_id WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha(token), Math.floor(at / 1000)) || null;
}

function verifyCustomer(db, id, verified = true) {
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(id)) throw notFound('No such customer.');
  db.prepare('UPDATE customers SET verified = ? WHERE id = ?').run(verified ? 1 : 0, id);
}

function changeCustomerPassword(db, id, oldPassword, newPassword) {
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!c || !verifyPassword(String(oldPassword || ''), c.password_hash)) throw new AppError(401, 'Wrong password.');
  if (String(newPassword || '').length < 6) throw bad('Use a password of at least 6 characters.', { password: 'At least 6 characters.' });
  db.prepare('UPDATE customers SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), id);
  db.prepare('DELETE FROM customer_sessions WHERE customer_id = ?').run(id);
}

function resetCustomerPassword(db, id, password) {
  if (String(password || '').length < 6) throw bad('Use a password of at least 6 characters.', { password: 'At least 6 characters.' });
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(id)) throw notFound('No such customer.');
  db.prepare('UPDATE customers SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
  db.prepare('DELETE FROM customer_sessions WHERE customer_id = ?').run(id);
}

const EARNED = { en: (n) => `You earned ${n} points.`, es: (n) => `Ganaste ${n} puntos.`, fr: (n) => `Vous avez gagné ${n} points.`, fa: (n) => `${n} امتیاز گرفتید.` };
function earnedText(db, orderId) {
  const o = db.prepare('SELECT customer_id FROM orders WHERE id = ?').get(orderId);
  const c = o?.customer_id ? db.prepare('SELECT language FROM customers WHERE id = ?').get(o.customer_id) : null;
  const n = db.prepare("SELECT COALESCE(SUM(points), 0) AS n FROM loyalty_ledger WHERE order_id = ? AND kind = 'earn'").get(orderId).n;
  return n > 0 ? (EARNED[c?.language] || EARNED.en)(n) : '';
}

// Once a year, on the day, give a customer who has an account and told us their birthday a few points and a message.
function runBirthdays(db) {
  const rules = loyaltyRules(db);
  if (!rules.enabled || !rules.birthday_points) return 0;
  const stamp = now(db);
  const today = stamp.slice(5, 10), year = stamp.slice(0, 4);
  let given = 0;
  for (const c of db.prepare("SELECT id FROM customers WHERE birthday = ? AND password_hash != '' AND verified = 1").all(today)) {
    if (db.prepare("SELECT 1 FROM loyalty_ledger WHERE customer_id = ? AND kind = 'birthday' AND substr(at, 1, 4) = ?").get(c.id, year)) continue;
    db.prepare('INSERT INTO loyalty_ledger(customer_id, order_id, kind, points, note, at) VALUES (?, NULL, ?, ?, ?, ?)').run(c.id, 'birthday', rules.birthday_points, 'Happy birthday', stamp);
    db.prepare('UPDATE customers SET points = points + ? WHERE id = ?').run(rules.birthday_points, c.id);
    notifyCustomer(db, c.id, 'birthday', { points: rules.birthday_points });
    given += 1;
  }
  return given;
}

Object.defineProperty(exports, "LANGS", { get: () => LANGS, enumerable: true });
Object.defineProperty(exports, "ALLERGENS", { get: () => ALLERGENS, enumerable: true });
Object.defineProperty(exports, "DIETS", { get: () => DIETS, enumerable: true });
Object.defineProperty(exports, "phoneKey", { get: () => phoneKey, enumerable: true });
Object.defineProperty(exports, "listOf", { get: () => listOf, enumerable: true });
Object.defineProperty(exports, "publicCustomer", { get: () => publicCustomer, enumerable: true });
Object.defineProperty(exports, "customerForOrder", { get: () => customerForOrder, enumerable: true });
Object.defineProperty(exports, "customerHistory", { get: () => customerHistory, enumerable: true });
Object.defineProperty(exports, "customerStats", { get: () => customerStats, enumerable: true });
Object.defineProperty(exports, "getCustomer", { get: () => getCustomer, enumerable: true });
Object.defineProperty(exports, "phoneSearchDigits", { get: () => phoneSearchDigits, enumerable: true });
Object.defineProperty(exports, "listCustomers", { get: () => listCustomers, enumerable: true });
Object.defineProperty(exports, "saveCustomer", { get: () => saveCustomer, enumerable: true });
Object.defineProperty(exports, "customerFlags", { get: () => customerFlags, enumerable: true });
Object.defineProperty(exports, "loyaltyRules", { get: () => loyaltyRules, enumerable: true });
Object.defineProperty(exports, "settleLoyalty", { get: () => settleLoyalty, enumerable: true });
Object.defineProperty(exports, "adjustPoints", { get: () => adjustPoints, enumerable: true });
Object.defineProperty(exports, "rewardFor", { get: () => rewardFor, enumerable: true });
Object.defineProperty(exports, "notify", { get: () => notify, enumerable: true });
Object.defineProperty(exports, "notifyCustomer", { get: () => notifyCustomer, enumerable: true });
Object.defineProperty(exports, "resetCustomerFailures", { get: () => resetCustomerFailures, enumerable: true });
Object.defineProperty(exports, "registerCustomer", { get: () => registerCustomer, enumerable: true });
Object.defineProperty(exports, "loginCustomer", { get: () => loginCustomer, enumerable: true });
Object.defineProperty(exports, "logoutCustomer", { get: () => logoutCustomer, enumerable: true });
Object.defineProperty(exports, "customerFromToken", { get: () => customerFromToken, enumerable: true });
Object.defineProperty(exports, "verifyCustomer", { get: () => verifyCustomer, enumerable: true });
Object.defineProperty(exports, "changeCustomerPassword", { get: () => changeCustomerPassword, enumerable: true });
Object.defineProperty(exports, "resetCustomerPassword", { get: () => resetCustomerPassword, enumerable: true });
Object.defineProperty(exports, "earnedText", { get: () => earnedText, enumerable: true });
Object.defineProperty(exports, "runBirthdays", { get: () => runBirthdays, enumerable: true });
};
__defs["server/business.js"] = function (exports) {
const { getSettings, saveSetting } = __require("server/db.js");
const { BAKERY } = __require("server/menu.js");
const { bad, clean, cleanBlock } = __require("server/util.js");

// Who the bakery is: its name and contact details. The details in menu.js are only the starting values;
// the owner changes them in the app (More → Business details) and nothing else in the server names the bakery.
function businessOf(db) {
  return { ...BAKERY, ...(getSettings(db).business || {}) };
}

// First line of the address, used in short messages ("ready to pick up at 100 Example Street").
const streetOf = (business) => String(business.address || '').split(',')[0].trim();

const FIELDS = { name: 80, tagline: 160, address: 200, phone: 40, email: 120, website: 160 };

function saveBusiness(db, input) {
  const current = businessOf(db);
  const next = { ...current };
  const fields = {};
  for (const [key, max] of Object.entries(FIELDS)) {
    if (input[key] === undefined) continue;
    next[key] = clean(input[key], max);
  }
  if (input.about !== undefined) next.about = cleanBlock(input.about, 1000);
  if (input.dietary !== undefined) next.dietary = cleanBlock(input.dietary, 400);
  if (!next.name) fields.name = 'Enter the bakery name.';
  if (next.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next.email)) fields.email = 'That email address does not look right.';
  if (next.website && !/^https?:\/\/\S+$/.test(next.website)) fields.website = 'Start the website with https://';
  if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
  saveSetting(db, 'business', next);
  return businessOf(db);
}

// "ready" and "cancel" style texts carry {bakery}, {phone} and {street}; this fills them in.
function businessVars(db) {
  const b = businessOf(db);
  return { bakery: b.name, phone: b.phone, street: streetOf(b), address: b.address };
}

Object.defineProperty(exports, "businessOf", { get: () => businessOf, enumerable: true });
Object.defineProperty(exports, "streetOf", { get: () => streetOf, enumerable: true });
Object.defineProperty(exports, "saveBusiness", { get: () => saveBusiness, enumerable: true });
Object.defineProperty(exports, "businessVars", { get: () => businessVars, enumerable: true });
};
__defs["server/alerts.js"] = function (exports) {
const { getSettings } = __require("server/db.js");
const { localNow, minutesBetween, money } = __require("server/util.js");
const { paymentStatus } = __require("server/orders.js");

const SEVERITY_ORDER = { urgent: 0, warn: 1, info: 2 };

function computeAlerts(db, now = null) {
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

Object.defineProperty(exports, "computeAlerts", { get: () => computeAlerts, enumerable: true });
};
__defs["server/reports.js"] = function (exports) {
const { businessOf } = __require("server/business.js");

function salesReport(db, from, to, { compare = true } = {}) {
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
function reportCsv(report) {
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

Object.defineProperty(exports, "salesReport", { get: () => salesReport, enumerable: true });
Object.defineProperty(exports, "reportCsv", { get: () => reportCsv, enumerable: true });
};
__defs["server/closing.js"] = function (exports) {
const { getSettings } = __require("server/db.js");
const { AppError, conflict, clean, localNow, localDate, addDays } = __require("server/util.js");
const { listOrders, writeAudit } = __require("server/orders.js");

function nextOpenDay(settings, today) {
  let day = addDays(today, 1);
  for (let i = 0; i < 7 && (settings.closed_weekdays || []).includes(new Date(day + 'T12:00:00Z').getUTCDay()); i += 1) day = addDays(day, 1);
  return day;
}

function closingCheck(db, now = null) {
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

function confirmClosing(db, actor, { note } = {}) {
  const check = closingCheck(db);
  const why = clean(note, 300);
  if (!check.ok && why.length < 3) throw new AppError(409, `${check.blockers.length} order${check.blockers.length === 1 ? ' is' : 's are'} still not sorted out. Fix them, or say why you are closing anyway.`, { code: 'blockers', blockers: check.blockers });
  const detail = check.ok
    ? `Closed. ${check.target_orders} order${check.target_orders === 1 ? '' : 's'} for ${check.target_date}, all acknowledged.`
    : `Closed with ${check.blockers.length} open problem${check.blockers.length === 1 ? '' : 's'} (${check.blockers.map((b) => `#${b.number}`).join(', ')}): ${why}`;
  writeAudit(db, actor, null, 'closing.confirmed', detail);
  return closingCheck(db);
}

Object.defineProperty(exports, "nextOpenDay", { get: () => nextOpenDay, enumerable: true });
Object.defineProperty(exports, "closingCheck", { get: () => closingCheck, enumerable: true });
Object.defineProperty(exports, "confirmClosing", { get: () => confirmClosing, enumerable: true });
};
__defs["server/events.js"] = function (exports) {
const clients = new Set();
let counter = 0;

function addClient(res, employee) {
  const client = { res, employee };
  clients.add(client);
  res.on('close', () => clients.delete(client));
  return client;
}

function visible(client, event) {
  const who = client.employee;
  if (who.role === 'department') return !event.departments || event.departments.includes(who.department_id);
  return true;
}

function broadcast(events) {
  for (const event of events) {
    counter += 1;
    const payload = JSON.stringify({ ...event, seq: counter });
    for (const client of clients) {
      if (visible(client, event)) client.res.write(`id: ${counter}\nevent: change\ndata: ${payload}\n\n`);
    }
  }
}

function heartbeat() {
  for (const client of clients) client.res.write(': keep-alive\n\n');
}

const clientCount = () => clients.size;

Object.defineProperty(exports, "addClient", { get: () => addClient, enumerable: true });
Object.defineProperty(exports, "broadcast", { get: () => broadcast, enumerable: true });
Object.defineProperty(exports, "heartbeat", { get: () => heartbeat, enumerable: true });
Object.defineProperty(exports, "clientCount", { get: () => clientCount, enumerable: true });
};
__defs["server/voiceOrder.js"] = function (exports) {
const { DISCOUNTS } = __require("server/menu.js");

const ONES = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60 };
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const plain = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function numberWordsToDigits(text) {
  const words = text.split(/\s+/);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/[,.]$/, '');
    if (w in TENS) {
      const next = ONES[(words[i + 1] || '').replace(/[,.]$/, '')];
      if (next !== undefined && next > 0 && next < 10) { out.push(String(TENS[w] + next)); i++; } else out.push(String(TENS[w]));
    } else if (w in ONES && !(w === 'oh' && false)) out.push(String(ONES[w]));
    else out.push(words[i]);
  }
  return out.join(' ');
}

function normalize(text) {
  let s = plain(text).replace(/[“”"]/g, ' ').replace(/’/g, "'");
  s = numberWordsToDigits(s);
  s = s.replace(/\b(\d{1,2})[.:](\d{2})\s*(a\.?m\.?|p\.?m\.?)/g, '$1:$2 $3').replace(/\b(\d{1,2})\s*(a\.?m\.?|p\.?m\.?)\b/g, '$1 $2');
  s = s.replace(/(\d+)\s*(?:by|x|times|×)\s*(\d+)/g, '$1x$2');
  s = s.replace(/(\d+)\s*(?:inch(?:es)?|in\b|")/g, '$1 inch');
  return s.replace(/\s+/g, ' ');
}

function optionKey(label) {
  return plain(label).replace(/[″"]/g, '').replace(/×/g, 'x').replace(/\s+/g, '');
}

function buildIndex(products) {
  const groups = new Map();
  for (const p of products) {
    const base = (p.family || p.name.split(',')[0]).trim();
    const option = (p.size_label || p.name.split(',').slice(1).join(',')).trim();
    const key = plain(base.replace(/\s*\(.*?\)\s*/g, ' ')).trim();
    if (!groups.has(key)) groups.set(key, { base, key, options: [] });
    groups.get(key).options.push({ product: p, option, optionKey: optionKey(option) });
  }
  return [...groups.values()].sort((a, b) => b.key.length - a.key.length);
}

function pickOption(group, windowText, warnings) {
  if (group.options.length === 1) return group.options[0];
  const size = windowText.match(/(\d+)x(\d+)/);
  const inch = windowText.match(/(\d+) inch/);
  const wanted = size ? `${size[1]}x${size[2]}` : inch ? inch[1] : null;
  if (wanted) {
    const hit = group.options.find((o) => o.optionKey === wanted);
    if (hit) return hit;
    if (size) { const alt = group.options.find((o) => o.optionKey === size[1]); if (alt) return alt; }
  }
  for (const word of ['mini', 'regular', 'large', 'small', 'big', 'medium']) {
    if (new RegExp(`\\b${word}\\b`).test(windowText)) { const hit = group.options.find((o) => plain(o.option).includes(word)); if (hit) return hit; }
  }
  const fallback = group.options.find((o) => /regular/.test(plain(o.option))) || group.options[0];
  warnings.push(`Which size of ${group.base}? I picked ${fallback.option || fallback.product.name}.`);
  return fallback;
}

function dateFor(word, today) {
  const base = new Date(today + 'T12:00:00Z');
  const iso = (d) => d.toISOString().slice(0, 10);
  if (word === 'today') return iso(base);
  if (word === 'tomorrow') return iso(new Date(base.getTime() + 86400000));
  const target = DAYS.indexOf(word);
  let delta = (target - base.getUTCDay() + 7) % 7;
  if (delta === 0) delta = 7;
  return iso(new Date(base.getTime() + delta * 86400000));
}

function findTime(s) {
  if (/\bnoon\b/.test(s)) return '12:00';
  const m = s.match(/\b(?:at|around|by|for)\s+(\d{1,2})(?:(?::|\s)(\d{2})\b)?\s*(a\.?m\.?|p\.?m\.?|in the morning|in the afternoon|in the evening|tonight)?/) || s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/);
  if (!m) return null;
  let h = Number(m[1]); const min = m[2] ? Number(m[2]) : 0; const mer = (m[3] || '').replace(/\./g, '');
  if (h > 24 || min > 59) return null;
  if (mer.startsWith('p') || /afternoon|evening|tonight/.test(mer)) { if (h < 12) h += 12; }
  else if (mer.startsWith('a') || /morning/.test(mer)) { if (h === 12) h = 0; }
  else if (h >= 1 && h <= 6) h += 12;
  else if (h === 12) h = 12;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function findPhone(text) {
  const digitsText = plain(text).replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => String(ONES[w]));
  const m = digitsText.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{7}\b|\b\d{3}[\s.-]?\d{4}\b/);
  return m ? m[0].replace(/[^\d+]/g, '') : '';
}

const NAME_AVOID = new Set(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'today', 'tomorrow', 'tonight', 'noon', 'morning', 'afternoon', 'evening', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'phone', 'number', 'pickup', 'pick', 'paid', 'order', 'new', 'and', 'with', 'the', 'for', 'at', 'on', 'please', 'her', 'his', 'their', 'that', 'this', 'okay', 'ok', 'um', 'yes', 'no', 'hi', 'hello', 'hey', 'customer', 'she', 'he', 'they', 'it', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'cash', 'card', 'zelle', 'venmo', 'employee']);

function tidyName(tokens, avoid) {
  const out = [];
  for (const raw of tokens) {
    const w = raw.replace(/[,;:!?]+$/, '').replace(/\.$/, (m) => (out.length ? m : ''));
    const l = plain(w).replace(/\./g, '');
    if (!w || avoid.has(l)) break;
    if (!out.length) { if (!/^[A-Za-zÀ-ÿ'’-]{2,}$/.test(w)) return ''; out.push(w); continue; }
    if (/^[A-Za-z]\.?$/.test(w)) { out.push(w); break; }
    if (/^[A-ZÀ-Ý][A-Za-zÀ-ÿ'’-]+$/.test(w)) { out.push(w); break; }
    break;
  }
  if (!out.length) return '';
  return out.map((w, i) => (i === 1 && w.replace('.', '').length === 1 ? w.replace('.', '').toUpperCase() + '.' : w[0].toUpperCase() + w.slice(1))).join(' ');
}

function findName(text, avoid) {
  const take = (m) => (m ? tidyName(m[1].trim().split(/\s+/).slice(0, 3), avoid) : '');
  const explicit = text.match(/\b(?:name is|under the name|under|customer is|customer name is|it'?s for|its for|new order for|order for|order is for)\s+([A-Za-zÀ-ÿ'’.-]+(?:\s+[A-Za-zÀ-ÿ'’.-]+){0,2})/i);
  const a = take(explicit);
  if (a) return a;
  const lead = text.match(/^\s*(?:(?:ok(?:ay)?|so|um|hi|hello|alright|right|yeah|and)[,\s]+)*(?:this is\s+)?([A-Za-zÀ-ÿ'’-]+(?:\s+[A-Za-z]\.?)?(?:\s+[A-ZÀ-Ý][A-Za-zÀ-ÿ'’-]+)?)\s+(?:just|has|wants?|would|will|is|called|ordered|orders|ordering|needs?|placed|phoned|paid|picking|asked|also)\b/i);
  const b = take(lead);
  if (b) return b;
  return take(text.match(/\bfor\s+([A-Za-zÀ-ÿ'’.-]+(?:\s+[A-Za-zÀ-ÿ'’.-]+){0,2})/));
}

function parseVoiceOrder(text, products, { today } = {}) {
  const warnings = [];
  const heard = String(text || '').trim();
  const norm = normalize(heard);
  const index = buildIndex(products);

  const taken = [];
  const hits = [];
  for (const group of index) {
    const words = group.key.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const re = new RegExp(`\\b${words.map(esc).join('\\s+')}(?:e?s)?\\b`, 'g');
    let m;
    while ((m = re.exec(norm))) {
      const start = m.index, end = m.index + m[0].length;
      if (taken.some(([a, b]) => start < b && end > a)) continue;
      taken.push([start, end]);
      hits.push({ group, start, end });
    }
  }
  hits.sort((a, b) => a.start - b.start);

  const items = [];
  for (const [i, hit] of hits.entries()) {
    const before = norm.slice(Math.max(0, hit.start - 14), hit.start);
    const qtyMatch = before.match(/(\d{1,3})\s*(?:x\s*)?(?:of\s+)?(?:the\s+)?$/);
    const qty = qtyMatch && !/\d+x\d+\s*$/.test(before) ? Math.min(999, Number(qtyMatch[1])) : 1;
    const nextStart = hits[i + 1] ? hits[i + 1].start : norm.length;
    const windowText = norm.slice(hit.end, Math.min(nextStart, hit.end + 28));
    const option = pickOption(hit.group, windowText, warnings);
    const existing = items.find((it) => it.product_id === option.product.id);
    if (existing) existing.qty += qty;
    else items.push({ product_id: option.product.id, name: option.product.name, qty, price_cents: option.product.price_cents, can_precut: !!option.product.can_precut, asks_inscription: !!option.product.asks_inscription, instructions: '' });
  }
  if (!items.length) warnings.push('I did not hear any menu item.');

  const wantsPrecut = /\b(?:pre ?-?cut|sliced|cut (?:it|them) (?:up|in))/.test(norm);
  if (wantsPrecut) {
    const cakes = items.filter((it) => it.can_precut);
    if (cakes.length) for (const it of cakes) it.instructions = 'Pre-cut';
    else warnings.push('Pre-cut was mentioned but none of these items can be pre-cut.');
  }
  const msg = heard.match(/\b(?:write|writes|written|message|inscription|says|saying|reads|right(?=\s+(?:happy|birthday|congrat|mazel|good|welcome)))\s+["“]?(.+?)["”]?(?:[.]|,? (?:and|the|name|phone|pick|paid|not paid|for)\b|$)/i);
  if (msg) {
    const text = msg[1].replace(/\s+/g, ' ').trim();
    const cake = items.find((it) => it.asks_inscription);
    if (text && cake) cake.instructions = [cake.instructions, text.charAt(0).toUpperCase() + text.slice(1)].filter(Boolean).join(', ');
    else if (text) warnings.push('There is no cake to write that message on.');
  }

  let date = null;
  const dayWord = norm.match(/\b(today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (dayWord && today) date = dateFor(dayWord[1], today);
  const time = findTime(norm);
  if (!date && time && today) date = today;
  const pickup_at = date && time ? `${date}T${time}` : '';
  if (!pickup_at) warnings.push(date ? 'What time is the pickup?' : time ? 'Which day is the pickup?' : 'When is the pickup?');

  const notPaid = /\b(?:not paid|unpaid|has not paid|hasn't paid|didn't pay|did not pay|will pay|pays (?:later|at pickup|when))\b/.test(norm);
  const paid = !notPaid && /\b(?:paid|already paid|prepaid|pre paid)\b/.test(norm);
  const methodHit = norm.match(/\b(gift card|cash|card|credit|zelle|venmo|check|cheque)\b/);
  const method = paid ? (methodHit ? ({ 'gift card': 'Gift card', cash: 'Cash', card: 'Card', credit: 'Card', zelle: 'Zelle', venmo: 'Venmo', check: 'Check', cheque: 'Check' })[methodHit[1]] : 'Cash') : '';

  let discount = 0;
  const dm = norm.match(/(\d+)\s*(?:percent|%)\s*(?:off|discount)?/);
  if (dm && DISCOUNTS.includes(Number(dm[1]))) discount = Number(dm[1]);
  if (/\bemployee\b/.test(norm)) discount = 50;

  const customer_phone = findPhone(heard);
  const productWords = new Set(products.flatMap((p) => plain(`${p.family || ''} ${p.name}`).split(/[^a-z0-9]+/).filter((w) => w.length > 2)));
  const customer_name = findName(heard, new Set([...NAME_AVOID, ...productWords]));
  if (!customer_name) warnings.push('What is the name?');

  return { heard, customer_name, customer_phone, pickup_at, items, paid, payment_method: method, discount_percent: discount, warnings };
}

Object.defineProperty(exports, "parseVoiceOrder", { get: () => parseVoiceOrder, enumerable: true });
};
__defs["server/seed.js"] = function (exports) {
const { randomBytes } = __require("ios/DemoEngine/shims/crypto.js");
const { readFileSync } = __require("ios/DemoEngine/shims/fs.js");
const { pathToFileURL } = __require("ios/DemoEngine/shims/url.js");
const { openDb, tx, saveSetting, DEFAULT_SETTINGS, getSettings } = __require("server/db.js");
const { hashPassword } = __require("server/auth.js");
const { localNow, localDate, addDays } = __require("server/util.js");
const { createOrder } = __require("server/orders.js");
const { menuProducts, menuAdditions, PRECUT, EXTRAS, CAFE_ADDONS } = __require("server/menu.js");

const DEPARTMENTS = [
  ['bread', 'Bakery'], ['cakes', 'Cakes'], ['tarts', 'Tarts'], ['kitchen', 'Kitchen'],
];

// name, username, role, section, language. Role-style demo accounts: one per job.
const STAFF = [
  ['Owner', 'owner', 'owner', null, 'fr'],
  ['Manager', 'manager', 'manager', null, 'en'],
  ['Counter 1', 'counter1', 'counter', null, 'en'],
  ['Counter 2', 'counter2', 'counter', null, 'fr'],
  ['Counter 3', 'counter3', 'counter', null, 'fa'],
  ['Cakes Baker', 'cakes', 'department', 'cakes', 'es'],
  ['Tarts Baker', 'tarts', 'department', 'tarts', 'fr'],
  ['Bread Baker', 'bread', 'department', 'bread', 'fr'],
  ['Kitchen Cook', 'kitchen', 'department', 'kitchen', 'es'],
];

function applyPhotos(db) {
  const photos = JSON.parse(readFileSync(new URL('./photos.json', "file:///server/seed.js"), 'utf8'));
  // Preserve shop-supplied pictures when upgrading an existing demo database.
  const legacy = JSON.parse(readFileSync(new URL('./legacy-photos.json', "file:///server/seed.js"), 'utf8'));
  const set = db.prepare("UPDATE products SET image = ? WHERE (image = '' OR image = ?) AND (family = ? OR (family = '' AND name = ?))");
  for (const [key, path] of Object.entries(photos)) set.run(path, legacy[key] || '', key, key);
}

function applyExtras(db) {
  const cakes = db.prepare("SELECT id FROM departments WHERE slug = 'cakes'").get();
  if (!cakes) return;
  for (const [name, price] of EXTRAS) {
    if (db.prepare('SELECT 1 FROM products WHERE name = ?').get(name)) continue;
    const id = Number(db.prepare("INSERT INTO products(name, category, price_cents, asks_inscription, family, size_label, label, image, active) VALUES (?, 'Extras', ?, 0, '', '', '', '', 1)").run(name, Math.round(price * 100)).lastInsertRowid);
    db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(id, cakes.id);
  }
}

function applyCafeAddOns(db) {
  const kitchen = db.prepare("SELECT id FROM departments WHERE slug = 'kitchen'").get();
  if (!kitchen) return;
  for (const [name, price] of CAFE_ADDONS) {
    if (db.prepare('SELECT 1 FROM products WHERE name = ?').get(name)) continue;
    const id = Number(db.prepare("INSERT INTO products(name, category, price_cents, asks_inscription, family, size_label, label, image, active) VALUES (?, 'Extra sides', ?, 0, '', '', '', '', 1)").run(name, Math.round(price * 100)).lastInsertRowid);
    db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(id, kitchen.id);
  }
}

function applyMenuAdditions(db) {
  const dept = new Map(db.prepare('SELECT slug, id FROM departments').all().map((d) => [d.slug, d.id]));
  for (const item of menuAdditions()) {
    if (!dept.has(item.department) || db.prepare('SELECT 1 FROM products WHERE name = ?').get(item.name)) continue;
    const id = Number(db.prepare('INSERT INTO products(name, category, price_cents, asks_inscription, family, size_label, label, open_price, can_precut) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(item.name, item.category, item.price_cents, item.asks_inscription, item.family, item.size_label, item.label, item.open_price, item.can_precut).lastInsertRowid);
    db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(id, dept.get(item.department));
  }
}

function applyRenames(db) {
  const rename = db.prepare('UPDATE products SET name = ? WHERE name = ?');
  for (const [from, to] of [['French Baguette', 'Baguette (Regular)'], ['Bagel and Cream Cheese', 'Bagel with Cream Cheese'], ['Catering Cheese Board', 'Catering Cheese Platter']]) rename.run(to, from);
  for (const [from, to] of [['French Baguette', 'Baguette (Regular)'], ['Bagel and Cream Cheese', 'Bagel with Cream Cheese'], ['Catering Cheese Board', 'Catering Cheese Platter']]) db.prepare('UPDATE order_items SET name = ? WHERE name = ?').run(to, from);
  splitCandleNotes(db);
  db.prepare("UPDATE departments SET name = 'Bakery' WHERE slug = 'bread'").run();
  ['bread', 'cakes', 'tarts', 'kitchen'].forEach((slug, index) => db.prepare('UPDATE departments SET sort = ? WHERE slug = ?').run(index, slug));
}

function splitCandleNotes(db) {
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'candles_split'").get()) return;
  const candles = db.prepare("SELECT id, name, price_cents FROM products WHERE name = 'Candles'").get();
  if (!candles) return;
  const cakes = db.prepare("SELECT department_id FROM product_departments WHERE product_id = ?").get(candles.id);
  tx(db, () => {
    for (const row of db.prepare("SELECT id, order_id FROM order_items WHERE trim(instructions) = 'Candles'").all()) {
      db.prepare("UPDATE order_items SET instructions = '' WHERE id = ?").run(row.id);
      const itemId = Number(db.prepare('INSERT INTO order_items(order_id, product_id, name, qty, unit_price_cents, instructions) VALUES (?, ?, ?, 1, ?, ?)').run(row.order_id, candles.id, candles.name, candles.price_cents, '').lastInsertRowid);
      const task = cakes && db.prepare('SELECT id FROM tasks WHERE order_id = ? AND department_id = ?').get(row.order_id, cakes.department_id);
      if (task) db.prepare('INSERT OR IGNORE INTO task_items(task_id, item_id) VALUES (?, ?)').run(task.id, itemId);
      const order = db.prepare('SELECT discount_percent FROM orders WHERE id = ?').get(row.order_id);
      const subtotal = db.prepare('SELECT COALESCE(SUM(qty * unit_price_cents), 0) AS n FROM order_items WHERE order_id = ?').get(row.order_id).n;
      db.prepare('UPDATE orders SET total_cents = ? WHERE id = ?').run(Math.round(subtotal * (100 - (order.discount_percent || 0)) / 100), row.order_id);
    }
    saveSetting(db, 'candles_split', true);
  });
}

function applyPhotoFixes(db) {
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'photo_fix_feuilletes'").get()) return;
  db.prepare("UPDATE products SET image = '' WHERE name IN ('Cheese Danish')").run();
  saveSetting(db, 'photo_fix_feuilletes', true);
}

const SHARED_USERNAME = 'bakery';

function applySharedLogin(db, { demoPasswords = false } = {}) {
  if (db.prepare('SELECT 1 FROM employees WHERE username = ?').get(SHARED_USERNAME)) return null;
  const password = demoPasswords ? 'demo1234' : randomBytes(6).toString('base64url');
  db.prepare('INSERT INTO employees(name, username, password_hash, role, department_id, language, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?)')
    .run('Petit Pain Bakery', SHARED_USERNAME, hashPassword(password), 'counter', 'en', localNow(DEFAULT_SETTINGS.timezone));
  return { username: SHARED_USERNAME, password };
}

function applyPrecut(db) {
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'precut_seeded'").get()) return;
  const set = db.prepare("UPDATE products SET can_precut = 1 WHERE category = 'Cakes' AND (family = ? OR (family = '' AND name = ?))");
  for (const key of PRECUT) set.run(key, key);
  saveSetting(db, 'precut_seeded', true);
}

function seedIfEmpty(db, { demoPasswords = false } = {}) {
  const exists = db.prepare('SELECT COUNT(*) AS n FROM departments').get().n;
  if (exists) return null;
  const created = [];
  tx(db, () => {
    const now = localNow(DEFAULT_SETTINGS.timezone);
    const dept = new Map();
    DEPARTMENTS.forEach(([slug, name], index) => {
      dept.set(slug, Number(db.prepare('INSERT INTO departments(slug, name, sort) VALUES (?, ?, ?)').run(slug, name, index).lastInsertRowid));
    });
    for (const item of menuProducts()) {
      const id = Number(db.prepare('INSERT INTO products(name, category, price_cents, asks_inscription, family, size_label, label, open_price, can_precut) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(item.name, item.category, item.price_cents, item.asks_inscription, item.family, item.size_label, item.label, item.open_price, item.can_precut).lastInsertRowid);
      db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(id, dept.get(item.department));
    }
    for (const [name, username, role, slug, language] of STAFF) {
      const password = demoPasswords ? 'demo1234' : randomBytes(9).toString('base64url');
      db.prepare('INSERT INTO employees(name, username, password_hash, role, department_id, language, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(name, username, hashPassword(password), role, slug ? dept.get(slug) : null, language, now);
      created.push({ name, username, role, password, language });
    }
    const shared = applySharedLogin(db, { demoPasswords });
    if (shared) created.unshift({ name: 'Petit Pain Bakery', role: 'counter', language: 'en', ...shared });
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) saveSetting(db, key, value);
  });
  return created;
}

const FICTIONAL = [
  { source: 'uber_eats', customer_name: 'Sam K.', items: [['Croissant, Regular', 4], ['Tuna Salad', 1]] },
  { source: 'doordash', customer_name: 'Robin A.', items: [['Mixed Fruit Tart, 8″', 1], ['Baguette (Regular)', 2]] },
];

function fictionalDeliveryOrder(db, actor, index = 0) {
  const pick = FICTIONAL[index % FICTIONAL.length];
  const products = new Map(db.prepare('SELECT id, name FROM products').all().map((p) => [p.name, p.id]));
  const settings = getSettings(db);
  let day = localDate(localNow(settings.timezone));
  const closed = settings.closed_weekdays || [];
  while (closed.includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, 1);
  const stamp = localNow(settings.timezone);
  const pickupTime = day === localDate(stamp) && stamp.slice(11, 16) > '12:30' ? null : '13:30';
  if (!pickupTime) day = addDays(day, 1);
  while (closed.includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, 1);
  const total = pick.items.reduce((sum, [name, qty]) => sum + qty * db.prepare('SELECT price_cents FROM products WHERE name = ?').get(name).price_cents, 0);
  return createOrder(db, actor, {
    client_token: `fictional-${pick.source}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    source: pick.source, external_ref: `FAKE-${Math.floor(Math.random() * 9000 + 1000)}`,
    customer_name: pick.customer_name, customer_phone: '555-0100',
    pickup_at: `${day}T${pickupTime || '13:30'}`, notes: 'Leave at the front counter.',
    items: pick.items.map(([name, qty]) => ({ product_id: products.get(name), qty })),
    payment_status: 'paid', paid_cents: total, payment_method: 'Platform',
  });
}

if ("file:///server/seed.js" === pathToFileURL(process.argv[1] || '').href) {
  const db = openDb();
  const demo = process.argv.includes('--demo');
  const created = seedIfEmpty(db, { demoPasswords: demo });
  if (!created) console.log('The database already has data. Nothing was changed.');
  else {
    console.log(demo ? 'Demo accounts (password demo1234 for all, local use only):' : 'Accounts created. These passwords are shown only once, write them down:');
    for (const c of created) console.log(`  ${c.username.padEnd(10)} ${c.role.padEnd(10)} ${c.password}`);
  }
}

Object.defineProperty(exports, "applyPhotos", { get: () => applyPhotos, enumerable: true });
Object.defineProperty(exports, "applyExtras", { get: () => applyExtras, enumerable: true });
Object.defineProperty(exports, "applyCafeAddOns", { get: () => applyCafeAddOns, enumerable: true });
Object.defineProperty(exports, "applyMenuAdditions", { get: () => applyMenuAdditions, enumerable: true });
Object.defineProperty(exports, "applyRenames", { get: () => applyRenames, enumerable: true });
Object.defineProperty(exports, "applyPhotoFixes", { get: () => applyPhotoFixes, enumerable: true });
Object.defineProperty(exports, "SHARED_USERNAME", { get: () => SHARED_USERNAME, enumerable: true });
Object.defineProperty(exports, "applySharedLogin", { get: () => applySharedLogin, enumerable: true });
Object.defineProperty(exports, "applyPrecut", { get: () => applyPrecut, enumerable: true });
Object.defineProperty(exports, "seedIfEmpty", { get: () => seedIfEmpty, enumerable: true });
Object.defineProperty(exports, "fictionalDeliveryOrder", { get: () => fictionalDeliveryOrder, enumerable: true });
};
__defs["server/backup.js"] = function (exports) {
const { mkdirSync, readdirSync, rmSync, copyFileSync, existsSync } = __require("ios/DemoEngine/shims/fs.js");
const { DatabaseSync } = __require("ios/DemoEngine/shims/sqlite.js");
const { join } = __require("ios/DemoEngine/shims/path.js");

const stamp = (d = new Date()) => d.toISOString().slice(0, 13).replace('T', '-');

// Keeps the newest `keep` copies (taken every few hours) and also the last copy of each of the newest `days` days.
function backupNow(db, dir, keep = 30, now = new Date(), days = 30) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${stamp(now)}.sqlite`);
  rmSync(file, { force: true });
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const old = readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d-\d\d\.sqlite$/.test(f)).sort();
  const keepers = new Set(old.slice(Math.max(0, old.length - keep)));
  const lastOfDay = new Map();
  for (const f of old) lastOfDay.set(f.slice(0, 10), f);
  for (const f of [...lastOfDay.values()].slice(-days)) keepers.add(f);
  for (const f of old) if (!keepers.has(f)) rmSync(join(dir, f), { force: true });
  return file;
}

function keepBacking(db, dir, everyMs = 3 * 3600 * 1000) {
  const run = () => { try { backupNow(db, dir); } catch (e) { console.error('Backup failed:', e.message); } };
  run();
  return setInterval(run, everyMs).unref();
}

// Puts a backup back as the live database. The current database is first set aside (never deleted) so a wrong choice can be undone.
// Stop the server before restoring.
function restoreBackup(backupFile, target, now = new Date()) {
  if (!existsSync(backupFile)) throw new Error(`No such backup: ${backupFile}`);
  const check = new DatabaseSync(backupFile);
  try {
    const ok = check.prepare('PRAGMA integrity_check').get();
    if (Object.values(ok)[0] !== 'ok') throw new Error('That backup is damaged. Pick an older one.');
    check.prepare('SELECT COUNT(*) FROM orders').get();
  } finally { check.close(); }
  let setAside = null;
  if (existsSync(target)) {
    setAside = `${target}.before-restore-${now.toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
    copyFileSync(target, setAside);
  }
  for (const ext of ['-wal', '-shm']) rmSync(target + ext, { force: true });
  copyFileSync(backupFile, target);
  return { restored: backupFile, setAside };
}

Object.defineProperty(exports, "backupNow", { get: () => backupNow, enumerable: true });
Object.defineProperty(exports, "keepBacking", { get: () => keepBacking, enumerable: true });
Object.defineProperty(exports, "restoreBackup", { get: () => restoreBackup, enumerable: true });
};
__defs["server/i18n.js"] = function (exports) {
// Server messages in each person's language. English text with {holes} is the key. Anything without a translation stays in English.
// Written by Claude, not a native speaker: have native speakers read them.
const T = [
  ['Enter the customer name.', 'Escribe el nombre del cliente.', 'Saisissez le nom du client.', 'نام مشتری را وارد کنید.'],
  ['Enter the customer phone number.', 'Escribe el teléfono del cliente.', 'Saisissez le téléphone du client.', 'شمارهٔ تلفن مشتری را وارد کنید.'],
  ['That phone number does not look right.', 'Ese número de teléfono no parece correcto.', "Ce numéro de téléphone n'a pas l'air correct.", 'این شمارهٔ تلفن درست به نظر نمی‌رسد.'],
  ['Choose the pickup date and time.', 'Elige la fecha y la hora de recogida.', "Choisissez la date et l'heure de retrait.", 'تاریخ و ساعت تحویل را انتخاب کنید.'],
  ['The bakery is closed that day.', 'La panadería está cerrada ese día.', 'La boulangerie est fermée ce jour-là.', 'نانوایی آن روز تعطیل است.'],
  ['Pickups that day are between {a} and {b}.', 'Ese día se puede recoger entre {a} y {b}.', 'Ce jour-là, les retraits se font entre {a} et {b}.', 'تحویل در آن روز بین {a} تا {b} است.'],
  ['The café kitchen closes at {a}. Choose an earlier pickup for kitchen food.', 'La cocina del café cierra a las {a}. Elige una hora de recogida más temprana para la comida de la cocina.', 'La cuisine du café ferme à {a}. Choisissez un retrait plus tôt pour les plats de la cuisine.', 'آشپزخانهٔ کافه ساعت {a} بسته می‌شود. برای غذای آشپزخانه ساعت زودتر انتخاب کنید.'],
  ['That pickup time has already passed.', 'Esa hora de recogida ya pasó.', "Cette heure de retrait est déjà passée.", 'آن ساعت تحویل گذشته است.'],
  ['Add at least one product.', 'Agrega al menos un producto.', 'Ajoutez au moins un produit.', 'حداقل یک محصول اضافه کنید.'],
  ['Choose a product from the list.', 'Elige un producto de la lista.', 'Choisissez un produit dans la liste.', 'یک محصول از فهرست انتخاب کنید.'],
  ['{p}: enter a quantity from 1 to 999.', '{p}: escribe una cantidad de 1 a 999.', '{p} : saisissez une quantité de 1 à 999.', '{p}: تعداد را از ۱ تا ۹۹۹ وارد کنید.'],
  ['{p}: type the price that was quoted.', '{p}: escribe el precio que se cotizó.', '{p} : saisissez le prix annoncé.', '{p}: قیمت اعلام‌شده را بنویسید.'],
  ['Choose unpaid, partially paid or paid.', 'Elige sin pagar, pago parcial o pagado.', 'Choisissez non payé, partiellement payé ou payé.', 'پرداخت‌نشده، ناقص یا کامل را انتخاب کنید.'],
  ['Paid in full means {m}.', 'Pagado completo significa {m}.', 'Payé en totalité signifie {m}.', 'پرداخت کامل یعنی {m}.'],
  ['Enter the amount paid so far (more than $0.00 and less than {m}).', 'Escribe lo que se ha pagado hasta ahora (más de $0.00 y menos de {m}).', "Saisissez le montant payé jusqu'ici (plus de 0,00 $ et moins de {m}).", 'مبلغ پرداخت‌شده تا اکنون را وارد کنید (بیشتر از $0.00 و کمتر از {m}).'],
  ['Please fix the highlighted fields.', 'Corrige los campos marcados.', 'Corrigez les champs en évidence.', 'لطفاً بخش‌های مشخص‌شده را اصلاح کنید.'],
  ['Please sign in.', 'Inicia sesión.', 'Veuillez vous connecter.', 'لطفاً وارد شوید.'],
  ['You do not have permission to do that.', 'No tienes permiso para hacer eso.', "Vous n'avez pas la permission de faire cela.", 'شما اجازهٔ این کار را ندارید.'],
  ['Wrong username or password.', 'Usuario o contraseña incorrectos.', 'Identifiant ou mot de passe incorrect.', 'نام کاربری یا رمز عبور اشتباه است.'],
  ['Too many wrong attempts. Try again in {s} seconds.', 'Demasiados intentos fallidos. Intenta de nuevo en {s} segundos.', 'Trop de tentatives échouées. Réessayez dans {s} secondes.', 'تلاش‌های اشتباه زیاد بود. {s} ثانیه دیگر دوباره امتحان کنید.'],
  ['Someone else changed this order while you were editing. Reload it and try again.', 'Alguien más cambió este pedido mientras lo editabas. Vuelve a cargarlo e inténtalo otra vez.', "Quelqu'un d'autre a modifié cette commande pendant votre modification. Rechargez-la et réessayez.", 'در حین ویرایش شما، شخص دیگری این سفارش را تغییر داد. دوباره بارگذاری کنید و تلاش کنید.'],
  ['This order was already picked up, so it cannot be changed.', 'Este pedido ya se entregó, no se puede cambiar.', 'Cette commande a déjà été remise, elle ne peut plus être modifiée.', 'این سفارش قبلاً تحویل داده شده و قابل تغییر نیست.'],
  ['This order is canceled, so it cannot be changed.', 'Este pedido está cancelado, no se puede cambiar.', 'Cette commande est annulée, elle ne peut pas être modifiée.', 'این سفارش لغو شده و قابل تغییر نیست.'],
  ['Acknowledge the change first.', 'Primero confirma el cambio.', "Confirmez d'abord la modification.", 'ابتدا تغییر را تأیید کنید.'],
  ['Already acknowledged.', 'Ya está confirmado.', 'Déjà confirmé.', 'قبلاً تأیید شده است.'],
  ['Say why the order is canceled.', 'Di por qué se cancela el pedido.', 'Dites pourquoi la commande est annulée.', 'بگویید چرا سفارش لغو می‌شود.'],
  ['The customer still owes {m}.', 'El cliente todavía debe {m}.', 'Le client doit encore {m}.', 'مشتری هنوز {m} بدهکار است.'],
  ['{d} has not acknowledged order #{n} (waiting {m} min)', '{d} no ha confirmado el pedido #{n} (esperando {m} min)', "{d} n'a pas confirmé la commande #{n} (en attente depuis {m} min)", '{d} سفارش شمارهٔ {n} را تأیید نکرده ({m} دقیقه منتظر)'],
  ['{d} has not acknowledged the change to order #{n} (waiting {m} min)', '{d} no ha confirmado el cambio del pedido #{n} (esperando {m} min)', "{d} n'a pas confirmé la modification de la commande #{n} (en attente depuis {m} min)", '{d} تغییر سفارش شمارهٔ {n} را تأیید نکرده ({m} دقیقه منتظر)'],
  ['{d}: part of order #{n} was removed. Please acknowledge.', '{d}: se quitó una parte del pedido #{n}. Por favor confirma.', "{d} : une partie de la commande #{n} a été retirée. Merci de confirmer.", '{d}: بخشی از سفارش شمارهٔ {n} حذف شد. لطفاً تأیید کنید.'],
  ['Order #{n} is due in {m} min. Still waiting on {list}', 'El pedido #{n} es para dentro de {m} min. Falta: {list}', 'La commande #{n} est prévue dans {m} min. En attente de : {list}', 'سفارش شمارهٔ {n} تا {m} دقیقه دیگر موعد دارد. منتظر: {list}'],
  ['Order #{n} was due at {t} and is not ready ({list})', 'El pedido #{n} era para las {t} y no está listo ({list})', "La commande #{n} était prévue à {t} et n'est pas prête ({list})", 'سفارش شمارهٔ {n} برای ساعت {t} بود و آماده نیست ({list})'],
  ['Order #{n} is unpaid ({m} due at pickup)', 'El pedido #{n} no está pagado ({m} al recoger)', "La commande #{n} n'est pas payée ({m} à régler au retrait)", 'سفارش شمارهٔ {n} پرداخت نشده ({m} هنگام تحویل)'],
  ['Order #{n} has no phone number', 'El pedido #{n} no tiene teléfono', "La commande #{n} n'a pas de numéro de téléphone", 'سفارش شمارهٔ {n} شمارهٔ تلفن ندارد'],
  ['Order #{n}: deposit of {m} has not been paid', 'Pedido #{n}: no se ha pagado el depósito de {m}', "Commande #{n} : l'acompte de {m} n'a pas été payé", 'سفارش شمارهٔ {n}: بیعانهٔ {m} پرداخت نشده است'],
  ['Closing recorded. Thank you.', 'Cierre registrado. Gracias.', 'Fermeture enregistrée. Merci.', 'بستن ثبت شد. ممنون.'],
];
const compiled = T.map(([en, ...rest]) => {
  const names = [];
  const pattern = '^' + en.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (_, n) => { names.push(n); return '(.+?)'; }) + '$';
  return { re: new RegExp(pattern), names, text: { es: rest[0], fr: rest[1], fa: rest[2] } };
});

function translate(lang, message) {
  if (!lang || lang === 'en' || typeof message !== 'string') return message;
  for (const entry of compiled) {
    const m = entry.re.exec(message);
    if (!m) continue;
    const out = entry.text[lang];
    if (!out) return message;
    return out.replace(/\{(\w+)\}/g, (_, n) => { const i = entry.names.indexOf(n); return i >= 0 ? m[i + 1] : ''; });
  }
  return message;
}

function translateAll(lang, value) {
  if (!lang || lang === 'en') return value;
  if (typeof value === 'string') return translate(lang, value);
  if (Array.isArray(value)) return value.map((v) => translateAll(lang, v));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, translateAll(lang, v)]));
  return value;
}

const pickLang = (req) => ['es', 'fr', 'fa'].includes(req.headers['x-lang']) ? req.headers['x-lang'] : 'en';

Object.defineProperty(exports, "translate", { get: () => translate, enumerable: true });
Object.defineProperty(exports, "translateAll", { get: () => translateAll, enumerable: true });
Object.defineProperty(exports, "pickLang", { get: () => pickLang, enumerable: true });
};
__defs["server/demo.js"] = function (exports) {
const { getSettings } = __require("server/db.js");
const { localNow, addDays } = __require("server/util.js");
const { createOrder } = __require("server/orders.js");
const { registerCustomer, adjustPoints } = __require("server/customers.js");
const { saveStanding, generateStanding } = __require("server/standing.js");
const { createCakeRequest, quoteRequest, addRequestPhoto } = __require("server/cakes.js");
const { saveInventoryItem, saveShift } = __require("server/inventory.js");

const DEMO_CUSTOMER_PHONE = '310-555-0100';

// Practice-mode data for the new features: one customer who already has an account and points, a standing order, a priced cake request and some stock.
// It makes only made-up people and never runs on the real data.
function seedDemoExtras(db) {
  if (db.prepare('SELECT 1 FROM customers WHERE phone_key = ?').get('3105550100')) return;
  const settings = getSettings(db);
  const now = localNow(settings.timezone);
  const person = (username) => { const r = db.prepare('SELECT * FROM employees WHERE username = ?').get(username); return r && { id: r.id, name: r.name, role: r.role, department_id: r.department_id }; };
  const counter = person('counter1'), manager = person('manager');
  if (!counter) return;
  const crew = [['counter1', '07:00', '15:00'], ['counter2', '11:00', '18:00'], ['cakes', '06:00', '14:00'], ['bread', '04:00', '12:00'], ['kitchen', '07:00', '15:00']];
  for (let d = 0; d < 7; d++) for (const [i, [who, start, end]] of crew.entries()) { const p = person(who); if (p && (d + i) % 5 !== 4) try { saveShift(db, { employee_id: p.id, day: addDays(now.slice(0, 10), d), start_time: start, end_time: end }); } catch {} }
  const product = (name) => db.prepare('SELECT id FROM products WHERE name = ?').get(name)?.id;
  const openDay = (offset) => { let day = addDays(now.slice(0, 10), offset); while (settings.closed_weekdays.includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, 1); return day; };

  const me = registerCustomer(db, { name: 'Maya T.', phone: DEMO_CUSTOMER_PHONE, password: 'demo1234', language: 'en' });
  adjustPoints(db, me.id, 230, 'Welcome bonus', counter);
  db.prepare('UPDATE customers SET allergens = ?, address = ? WHERE id = ?').run('sesame', '123 Maple St, Springfield', me.id);

  try {
    createOrder(db, counter, { client_token: 'demo-customer-order', customer_name: 'Maya T.', customer_phone: DEMO_CUSTOMER_PHONE, pickup_at: `${openDay(1)}T09:30`,
      items: [{ product_id: product('Croissant, Regular'), qty: 4 }, { product_id: product('Pain au Chocolat, Regular'), qty: 2 }], payment_status: 'unpaid', source: 'app' });
  } catch { /* the sample day may be closed or the item renamed: the demo still works without it */ }

  try {
    createOrder(db, counter, { client_token: 'demo-delivery-order', customer_name: 'Hannah W.', customer_phone: '310-555-0166', pickup_at: `${openDay(1)}T11:30`, delivery_address: '456 Oak Ave, Springfield', delivery_fee_cents: 1200,
      items: [{ product_id: product('Mixed Fruit Tart, 8″'), qty: 2 }, { product_id: product('Chocolate Chip Brioche'), qty: 2 }], payment_status: 'paid', payment_method: 'Card' });
  } catch { /* optional */ }

  if (manager) {
    try {
      const id = createCakeRequest(db, { kind: 'custom', name: 'Maya T.', phone: DEMO_CUSTOMER_PHONE, needed_at: `${openDay(9)}T15:00`, occasion: 'Birthday', servings: 20, flavor: 'Chocolate', filling: 'Raspberry', theme: 'Green soccer field with little goals', inscription: 'Happy Birthday Eli', allergies: 'No sesame' }, { id: me.id, name: 'Maya T.', phone: DEMO_CUSTOMER_PHONE });
      addRequestPhoto(db, id, 'inspo-birthday-1.jpg');
      quoteRequest(db, manager, id, { quote_cents: 18500, person_id: manager.id, staff_note: 'Soccer field with two little goals.' });
      const wedding = createCakeRequest(db, { kind: 'wedding', name: 'Hila and Dan', phone: '310-555-0188', needed_at: `${openDay(40)}T17:00`, servings: 120, tiers: 3, theme: 'White buttercream, fresh roses on top', notes: 'Tasting before the wedding please.' });
      addRequestPhoto(db, wedding, 'inspo-wedding-1.jpg'); addRequestPhoto(db, wedding, 'inspo-wedding-2.jpg');
    } catch { /* optional */ }
  }

  try {
    saveStanding(db, counter, null, { customer_name: 'Café Lumière', customer_phone: '310-555-0177', weekdays: [0, 1, 2, 3, 4, 5], pickup_time: '07:30', items: [{ product_id: product('Croissant, Regular'), qty: 20 }, { product_id: product('Country Sourdough Loaf'), qty: 6 }], notes: 'Back door' });
    generateStanding(db, { days: 7 });
  } catch { /* optional */ }

  for (const [name, unit, section, onHand, low] of [['Butter', 'lb', 'Bread', 60, 25], ['Flour', 'bag', 'Bread', 14, 6], ['Eggs', 'flat', 'Kitchen', 3, 4], ['Cake boxes 9in', 'each', 'Cakes', 40, 20]]) saveInventoryItem(db, counter, null, { name, unit, section, on_hand: onHand, low_at: low });
}

Object.defineProperty(exports, "DEMO_CUSTOMER_PHONE", { get: () => DEMO_CUSTOMER_PHONE, enumerable: true });
Object.defineProperty(exports, "seedDemoExtras", { get: () => seedDemoExtras, enumerable: true });
};
__defs["server/standing.js"] = function (exports) {
const { getSettings } = __require("server/db.js");
const { AppError, bad, notFound, clean, cleanBlock, localNow, addDays, isCalendarDay } = __require("server/util.js");
const { createOrder, writeAudit, orderPhoneError } = __require("server/orders.js");

const parseJson = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };

function publicStanding(db, row) {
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

function listStanding(db) {
  return db.prepare('SELECT * FROM standing_orders ORDER BY active DESC, customer_name').all().map((r) => publicStanding(db, r));
}

function saveStanding(db, actor, id, input) {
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

function deleteStanding(db, actor, id) {
  const row = db.prepare('SELECT * FROM standing_orders WHERE id = ?').get(id);
  if (!row) throw notFound('No such standing order.');
  // Orders already made stay. Only the repeat stops.
  db.prepare('UPDATE standing_orders SET active = 0 WHERE id = ?').run(id);
  writeAudit(db, actor, null, 'standing.stopped', row.customer_name);
}

// Makes a real order for every coming day a standing order covers. Running it twice makes nothing twice.
function generateStanding(db, { days = 14 } = {}) {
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

Object.defineProperty(exports, "publicStanding", { get: () => publicStanding, enumerable: true });
Object.defineProperty(exports, "listStanding", { get: () => listStanding, enumerable: true });
Object.defineProperty(exports, "saveStanding", { get: () => saveStanding, enumerable: true });
Object.defineProperty(exports, "deleteStanding", { get: () => deleteStanding, enumerable: true });
Object.defineProperty(exports, "generateStanding", { get: () => generateStanding, enumerable: true });
};
__defs["server/cakes.js"] = function (exports) {
const { getSettings } = __require("server/db.js");
const { AppError, bad, conflict, forbidden, notFound, clean, cleanBlock, isIsoMinute, localNow, money } = __require("server/util.js");
const { createOrder, writeAudit } = __require("server/orders.js");
const { hasCap } = __require("server/auth.js");
const { notifyCustomer, customerForOrder, phoneKey } = __require("server/customers.js");
const { businessOf } = __require("server/business.js");

const KINDS = ['custom', 'wedding', 'event', 'catering'];
const parseJson = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const now = (db) => localNow(getSettings(db).timezone);

function publicRequest(row) {
  if (!row) return null;
  return { ...row, photos: parseJson(row.photos, []) };
}

function createCakeRequest(db, input, customer = null) {
  const fields = {};
  const name = clean(input.name ?? customer?.name ?? '', 120);
  const phone = clean(input.phone ?? customer?.phone ?? '', 40);
  if (!name) fields.name = 'Enter your name.';
  if (!phoneKey(phone)) fields.phone = 'Enter a phone number we can reach you on.';
  const needed_at = clean(input.needed_at, 16);
  if (!isIsoMinute(needed_at)) fields.needed_at = 'Choose the day and time you need it.';
  else if (needed_at < now(db).slice(0, 16)) fields.needed_at = 'That time has already passed.';
  else {
    const days = (Date.parse(needed_at.slice(0, 10) + 'T12:00:00Z') - Date.parse(now(db).slice(0, 10) + 'T12:00:00Z')) / 86400000;
    const kind = KINDS.includes(input.kind) ? input.kind : 'custom';
    const minDays = kind === 'wedding' ? 14 : kind === 'event' || kind === 'catering' ? 3 : 2;
    if (days < minDays) fields.needed_at = `Please ask for ${kind === 'wedding' ? 'a wedding cake' : 'this'} at least ${minDays} days ahead, or call us at ${businessOf(db).phone}.`;
  }
  const servings = Number(input.servings || 0);
  if (servings && (!Number.isInteger(servings) || servings < 1 || servings > 2000)) fields.servings = 'Enter how many people it should serve.';
  const tiers = Number(input.tiers || 1);
  if (!Number.isInteger(tiers) || tiers < 1 || tiers > 8) fields.tiers = 'Enter 1 to 8 tiers.';
  const budget = input.budget_cents == null || input.budget_cents === '' ? 0 : Number(input.budget_cents);
  if (!Number.isInteger(budget) || budget < 0 || budget > 10_000_000) fields.budget_cents = 'Enter a budget.';
  if (!servings && !cleanBlock(input.theme, 400) && !cleanBlock(input.notes, 1000)) fields.theme = 'Tell us what you have in mind, or add a picture.';
  if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
  const stamp = now(db);
  const customerId = customer?.id ?? customerForOrder(db, name, phone);
  const id = Number(db.prepare(`INSERT INTO cake_requests(customer_id, kind, name, phone, needed_at, occasion, servings, tiers, flavor, filling, frosting, inscription, theme, allergies, budget_cents, delivery_address, notes, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`).run(customerId, KINDS.includes(input.kind) ? input.kind : 'custom', name, phone, needed_at, clean(input.occasion, 80), servings, tiers, clean(input.flavor, 100), clean(input.filling, 100), clean(input.frosting, 100),
    clean(input.inscription, 200), cleanBlock(input.theme, 400), clean(input.allergies, 200), budget, cleanBlock(input.delivery_address, 300), cleanBlock(input.notes, 1000), stamp, stamp).lastInsertRowid);
  writeAudit(db, null, null, 'cake_request.created', `${name}: ${KINDS.includes(input.kind) ? input.kind : 'custom'} cake for ${needed_at.replace('T', ' ')}`);
  return id;
}

function addRequestPhoto(db, id, file) {
  const row = db.prepare('SELECT photos FROM cake_requests WHERE id = ?').get(id);
  const photos = parseJson(row.photos, []);
  photos.push(file);
  db.prepare('UPDATE cake_requests SET photos = ? WHERE id = ?').run(JSON.stringify(photos), id);
}

function getRequest(db, id) {
  return publicRequest(db.prepare('SELECT * FROM cake_requests WHERE id = ?').get(id));
}

function listRequests(db, { status, customerId } = {}) {
  const where = [], params = [];
  if (status) { where.push(`status IN (${status.split(',').map(() => '?').join(',')})`); params.push(...status.split(',')); }
  if (customerId) { where.push('customer_id = ?'); params.push(customerId); }
  return db.prepare(`SELECT * FROM cake_requests ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'quoted' THEN 1 ELSE 2 END, needed_at LIMIT 300`).all(...params).map(publicRequest);
}

function boss(db, id) {
  const e = hasCap(db, id, 'quotes');
  if (!e) throw forbidden('Only the owner or a manager can price a custom cake. Pick your name at the top first.');
  return e;
}

function quoteRequest(db, actor, id, input) {
  const approver = boss(db, input.person_id);
  const row = db.prepare('SELECT * FROM cake_requests WHERE id = ?').get(id);
  if (!row) throw notFound('No such request.');
  if (!['new', 'quoted'].includes(row.status)) throw conflict('That request is already closed.');
  const quote = Number(input.quote_cents);
  if (!Number.isInteger(quote) || quote < 100 || quote > 10_000_000) throw bad('Type the price you are quoting.', { quote_cents: 'Type the price you are quoting.' });
  const pct = Number(getSettings(db).cake_deposit_percent) || 0;
  const deposit = input.deposit_cents == null || input.deposit_cents === '' ? Math.round(quote * pct / 100) : Number(input.deposit_cents);
  if (!Number.isInteger(deposit) || deposit < 0 || deposit > quote) throw bad('The deposit cannot be more than the price.', { deposit_cents: 'Deposit must be between $0 and the price.' });
  db.prepare("UPDATE cake_requests SET status = 'quoted', quote_cents = ?, deposit_cents = ?, staff_note = ?, quoted_by = ?, quoted_by_id = ?, updated_at = ? WHERE id = ?")
    .run(quote, deposit, cleanBlock(input.staff_note, 500), approver.name, approver.id, now(db), id);
  writeAudit(db, actor, null, 'cake_request.quoted', `${row.name}: ${money(quote)}, deposit ${money(deposit)} (${approver.name})`);
  if (row.customer_id) notifyCustomer(db, row.customer_id, 'quote', { amount: money(quote) });
  return getRequest(db, id);
}

function declineRequest(db, actor, id, note) {
  const row = db.prepare('SELECT * FROM cake_requests WHERE id = ?').get(id);
  if (!row) throw notFound('No such request.');
  if (['converted', 'declined'].includes(row.status)) throw conflict('That request is already closed.');
  db.prepare("UPDATE cake_requests SET status = 'declined', staff_note = ?, updated_at = ? WHERE id = ?").run(cleanBlock(note, 500) || row.staff_note, now(db), id);
  writeAudit(db, actor, null, 'cake_request.declined', row.name);
  if (row.customer_id && actor) notifyCustomer(db, row.customer_id, 'declined', { note: cleanBlock(note, 200) });
  return getRequest(db, id);
}

// Turns an accepted quote into a real order the cake section sees, with the request's pictures attached.
function acceptRequest(db, actor, id, { by = 'customer' } = {}) {
  const row = db.prepare('SELECT * FROM cake_requests WHERE id = ?').get(id);
  if (!row) throw notFound('No such request.');
  if (row.status === 'converted') return { request: getRequest(db, id), order: null, already: true, events: [] };
  if (row.status !== 'quoted') throw conflict('This request has not been priced yet.');
  const product = db.prepare("SELECT id FROM products WHERE open_price = 1 AND category = 'Custom' AND active = 1 ORDER BY id").get();
  if (!product) throw new AppError(500, 'There is no custom cake product to attach this to. Ask the owner to add one.');
  const spec = [row.occasion && `Occasion: ${row.occasion}`, row.servings && `Serves ${row.servings}`, row.tiers > 1 && `${row.tiers} tiers`, row.flavor && `Flavor: ${row.flavor}`, row.filling && `Filling: ${row.filling}`, row.frosting && `Frosting: ${row.frosting}`,
    row.theme && `Design: ${row.theme}`, row.inscription && `Write: ${row.inscription}`, row.allergies && `ALLERGIES: ${row.allergies}`, row.notes].filter(Boolean).join('. ');
  const taker = db.prepare('SELECT id, name, role, department_id FROM employees WHERE id = ?').get(row.quoted_by_id) || actor;
  const settings = getSettings(db);
  const delivery = row.delivery_address ? (settings.online?.delivery_fee_cents || 0) : 0;
  const kind = row.kind === 'custom' ? 'custom_cake' : row.kind;
  const result = createOrder(db, taker, {
    client_token: `cake-request-${row.id}`, customer_name: row.name, customer_phone: row.phone, pickup_at: row.needed_at, source: 'cake_request', kind,
    delivery_address: row.delivery_address, delivery_fee_cents: delivery, notes: `Cake request #${row.id}${row.staff_note ? `. ${row.staff_note}` : ''}`,
    items: [{ product_id: product.id, qty: 1, price_cents: row.quote_cents, instructions: spec.slice(0, 500) }], payment_status: 'unpaid', approver_id: row.quoted_by_id,
  });
  db.prepare('UPDATE orders SET deposit_cents = ?, customer_id = COALESCE(?, customer_id) WHERE id = ?').run(row.deposit_cents + 0, row.customer_id, result.order.id);
  for (const file of parseJson(row.photos, [])) db.prepare('INSERT INTO order_photos(order_id, file, created_at) VALUES (?, ?, ?)').run(result.order.id, file, now(db));
  db.prepare("UPDATE cake_requests SET status = 'converted', order_id = ?, updated_at = ? WHERE id = ?").run(result.order.id, now(db), id);
  writeAudit(db, actor, result.order.id, 'cake_request.accepted', `${by === 'customer' ? 'Customer accepted' : 'Accepted for the customer'} the quote of ${money(row.quote_cents)}; deposit ${money(row.deposit_cents)}`);
  return { request: getRequest(db, id), order: result.order, events: result.events };
}

Object.defineProperty(exports, "publicRequest", { get: () => publicRequest, enumerable: true });
Object.defineProperty(exports, "createCakeRequest", { get: () => createCakeRequest, enumerable: true });
Object.defineProperty(exports, "addRequestPhoto", { get: () => addRequestPhoto, enumerable: true });
Object.defineProperty(exports, "getRequest", { get: () => getRequest, enumerable: true });
Object.defineProperty(exports, "listRequests", { get: () => listRequests, enumerable: true });
Object.defineProperty(exports, "quoteRequest", { get: () => quoteRequest, enumerable: true });
Object.defineProperty(exports, "declineRequest", { get: () => declineRequest, enumerable: true });
Object.defineProperty(exports, "acceptRequest", { get: () => acceptRequest, enumerable: true });
};
__defs["server/routes-extra.js"] = function (exports) {
const { readFile, writeFile, mkdir } = __require("ios/DemoEngine/shims/fs-promises.js");
const { join } = __require("ios/DemoEngine/shims/path.js");
const { getSettings } = __require("server/db.js");
const { require: need, can, hasCap, CAPABILITIES, publicEmployee } = __require("server/auth.js");
const { AppError, bad, forbidden, notFound, localNow, localDate, addDays } = __require("server/util.js");
const { getOrder, addOrderPhoto, refundOrder } = __require("server/orders.js");
const { listCustomers, getCustomer, saveCustomer, adjustPoints, verifyCustomer, resetCustomerPassword, registerCustomer, runBirthdays, loginCustomer, logoutCustomer, changeCustomerPassword, publicCustomer } = __require("server/customers.js");
const { listStanding, saveStanding, deleteStanding, generateStanding } = __require("server/standing.js");
const { listRequests, getRequest, createCakeRequest, addRequestPhoto, quoteRequest, declineRequest, acceptRequest } = __require("server/cakes.js");
const { reorderList, checklistFor, saveChecklistItem, setChecklistDone, shiftsFor, saveShift, removeShift, getRecipe, setRecipe, productCostCents, listInventory, saveInventoryItem, adjustInventory, inventoryLog, availability } = __require("server/inventory.js");
const { productionList, productionWeek, orderLabels, deliveries, assignDelivery } = __require("server/production.js");
const { customerMenu, fullSlots, requestRestock, runRestock, arrived, placeOrder, myOrders, myOrder, cancelMine, reorderDraft, loyaltyView, myNotifications, updateProfile, publicOrder, runReminders, onlineEmployee } = __require("server/online.js");
const { startPayment, verifyStripeSignature, recordStripeEvent, payMode } = __require("server/payments.js");
const { rewardFor } = __require("server/customers.js");
const { SHARED_USERNAME } = __require("server/seed.js");
const { issueGiftCard, findGiftCard, listGiftCards, redeemGiftCard, setGiftCardActive } = __require("server/giftcards.js");
const { receiptText } = __require("server/receipt.js");
const { businessOf, saveBusiness } = __require("server/business.js");
const { clockStatus, clockIn, clockOut, hoursReport, fixEntry } = __require("server/timeclock.js");

function jpeg(base64) {
  const data = Buffer.from(String(base64 || ''), 'base64');
  if (data.length < 100 || data[0] !== 0xff || data[1] !== 0xd8) throw bad('That picture could not be read.');
  return data;
}

const signups = new Map();
function resetSignupLimit() { signups.clear(); }
// At most 10 new accounts an hour from one address, so nobody can fill the customer list with junk.
function signupAllowed(req) {
  const key = req.socket?.remoteAddress || 'unknown';
  const hour = Math.floor(Date.now() / 3600000);
  const row = signups.get(key);
  if (!row || row.hour !== hour) { signups.set(key, { hour, n: 1 }); return true; }
  row.n += 1;
  return row.n <= 10;
}

function registerExtraRoutes(route, { db, send, publish, settingsNow, cookieHeader }) {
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
      const data = await readFile(name.startsWith('inspo-') ? new URL(`../public/products/inspo/${name.slice(6)}`, "file:///server/routes-extra.js") : join(db.photoDir, name));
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

Object.defineProperty(exports, "resetSignupLimit", { get: () => resetSignupLimit, enumerable: true });
Object.defineProperty(exports, "registerExtraRoutes", { get: () => registerExtraRoutes, enumerable: true });
};
__defs["server/production.js"] = function (exports) {
const { getSettings } = __require("server/db.js");
const { bad, notFound, localNow, localDate, addDays } = __require("server/util.js");
const { getOrder } = __require("server/orders.js");
const { listOf, notify } = __require("server/customers.js");
const { businessOf } = __require("server/business.js");


// What each section has to make on a day: one line per product with the total, the earliest pickup and who it is for.
function productionList(db, date, sectionSlug) {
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
function productionWeek(db, from, days = 7, sectionSlug) {
  const out = [];
  for (let n = 0; n < Math.min(Math.max(days, 1), 14); n += 1) {
    const date = addDays(from, n);
    const list = productionList(db, date, sectionSlug);
    out.push({ date, sections: list.sections.map((s) => ({ slug: s.slug, name: s.name, total_qty: s.total_qty, order_count: s.order_count, top: s.lines.slice(0, 5).map((l) => ({ name: l.name, qty: l.qty })) })) });
  }
  return out;
}

// Stickers for an order: one per item line, with Dairy or Parve and the allergens only where the owner has confirmed them.
function orderLabels(db, orderId) {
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

function deliveries(db, date) {
  const rows = db.prepare(`SELECT id FROM orders WHERE substr(pickup_at, 1, 10) = ? AND delivery_address != '' AND status != 'canceled' ORDER BY pickup_at, daily_number`).all(date);
  return rows.map((r) => {
    const o = getOrder(db, r.id);
    return { id: o.id, number: o.daily_number, customer_name: o.customer_name, customer_phone: o.customer_phone, address: o.delivery_address, pickup_at: o.pickup_at, status: o.status, delivery_status: o.delivery_status, driver_id: o.driver_id, driver_name: o.driver_name, balance_cents: o.balance_cents, fee_cents: o.delivery_fee_cents, items: o.items.map((i) => `${i.qty} × ${i.name}`), notes: o.notes };
  });
}

function assignDelivery(db, actor, orderId, { driver_id, status }) {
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

const todayOf = (db) => localDate(localNow(getSettings(db).timezone));

Object.defineProperty(exports, "productionList", { get: () => productionList, enumerable: true });
Object.defineProperty(exports, "productionWeek", { get: () => productionWeek, enumerable: true });
Object.defineProperty(exports, "orderLabels", { get: () => orderLabels, enumerable: true });
Object.defineProperty(exports, "deliveries", { get: () => deliveries, enumerable: true });
Object.defineProperty(exports, "assignDelivery", { get: () => assignDelivery, enumerable: true });
Object.defineProperty(exports, "todayOf", { get: () => todayOf, enumerable: true });
};
__defs["server/online.js"] = function (exports) {
const { getSettings } = __require("server/db.js");
const { bad, conflict, notFound, clean, cleanBlock, localNow, localDate, addDays, money } = __require("server/util.js");
const { createOrder, cancelOrder, getOrder } = __require("server/orders.js");
const { businessOf } = __require("server/business.js");
const { availability } = __require("server/inventory.js");
const { listOf, loyaltyRules, notifyCustomer } = __require("server/customers.js");
const { writeAudit } = __require("server/orders.js");

// The bakery's own "Online orders" account. It cannot sign in; it is only the name on orders that customers placed themselves.
function onlineEmployee(db) {
  let row = db.prepare("SELECT id, name, role, department_id, username FROM employees WHERE username = 'online'").get();
  if (!row) {
    const at = localNow(getSettings(db).timezone);
    const id = Number(db.prepare("INSERT INTO employees(name, username, password_hash, role, department_id, language, created_at, active) VALUES ('Online orders', 'online', 'disabled', 'counter', NULL, 'en', ?, 1)").run(at).lastInsertRowid);
    row = { id, name: 'Online orders', role: 'counter', department_id: null, username: 'online' };
  }
  return row;
}

const ALLERGEN_WORDS = [
  ['tree nuts', /almond|hazelnut|pistachio|pecan|walnut|noccella|nutella|praline|dubai/i],
  ['sesame', /sesame|multi-?seed/i],
  ['gluten', /./],
];

// What the bakery might say contains an allergen, guessed from the product's name. Never shown to customers until the owner confirms it.
function suggestAllergens(product) {
  const out = new Set();
  for (const [allergen, pattern] of ALLERGEN_WORDS) if (pattern.test(product.name) && !/gluten free/i.test(product.name)) out.add(allergen);
  if (product.label === 'Dairy' || /cheese|cream|butter|croissant|danish|crepe|latte/i.test(product.name)) out.add('dairy');
  if (/egg|omelette|quiche|brioche|custard|meringue|waffle|benedict/i.test(product.name)) out.add('eggs');
  return [...out].sort();
}

function customerMenu(db, customer = null, day = null) {
  const settings = getSettings(db);
  const today = localDate(localNow(settings.timezone));
  const date = day || today;
  const left = availability(db, date);
  const products = db.prepare('SELECT id, name, category, price_cents, family, size_label, label, image, sold_out_on, open_price, description, allergens, allergens_verified, lead_days, cutoff_time, available_from, available_until, daily_limit FROM products WHERE active = 1 AND online = 1 ORDER BY id').all()
    .filter((p) => !p.open_price && !(p.available_until && p.available_until < today))
    .map((p) => ({
      id: p.id, name: p.name, category: p.category, price_cents: p.price_cents, family: p.family, size_label: p.size_label, label: p.label, image: p.image || null, description: p.description, lead_days: p.lead_days, cutoff_time: p.cutoff_time, available_from: p.available_from, available_until: p.available_until,
      sold_out: p.sold_out_on === today || (left[p.id] ? left[p.id].left <= 0 : false), left: left[p.id]?.left ?? null,
      allergens: p.allergens_verified ? listOf(p.allergens) : null,
    }));
  const online = settings.online || {};
  return {
    bakery: businessOf(db), products, date, now: localNow(settings.timezone),
    settings: { pickup_note: online.pickup_note || '', timezone: settings.timezone, hours: settings.hours, closed_weekdays: settings.closed_weekdays, pickup_step_minutes: settings.pickup_step_minutes, kitchen_closes: settings.kitchen_closes, enabled: online.enabled !== false, delivery_enabled: online.delivery_enabled !== false, delivery_fee_cents: online.delivery_fee_cents || 0, delivery_min_cents: online.delivery_min_cents || 0, slot_capacity: online.slot_capacity || 0, min_hours_ahead: online.min_hours_ahead || 0, blackout_dates: online.blackout_dates || [], pay_now: online.pay_now || 'off', loyalty: loyaltyRules(db), cake_deposit_percent: settings.cake_deposit_percent },
    customer_allergens: customer && customer.verified ? listOf(customer.allergens) : [],
  };
}

// The words a customer sees. Never the internal states.
// Half-hour slots that already hold as many online orders as the bakery allows on a day.
function fullSlots(db, day) {
  const cap = getSettings(db).online?.slot_capacity || 0;
  if (!cap) return [];
  const counts = new Map();
  for (const r of db.prepare("SELECT pickup_at FROM orders WHERE source = 'app' AND status != 'canceled' AND substr(pickup_at, 1, 10) = ?").all(day)) {
    const mins = Number(r.pickup_at.slice(11, 13)) * 60 + Number(r.pickup_at.slice(14, 16));
    const b = Math.floor(mins / 30);
    counts.set(b, (counts.get(b) || 0) + 1);
  }
  return [...counts].filter(([, n]) => n >= cap).map(([b]) => b * 30);
}

function stateOf(order) {
  if (order.status === 'canceled') return 'canceled';
  if (order.status === 'collected') return order.delivery_address && order.delivery_status === 'delivered' ? 'delivered' : 'picked_up';
  if (order.status === 'ready') return order.delivery_address ? 'out' : 'ready';
  if (order.approval === 'pending') return 'received';
  if (order.tasks.some((t) => ['preparing', 'ready'].includes(t.status))) return 'making';
  return 'received';
}

function publicOrder(db, order) {
  const settings = getSettings(db);
  const cancelHours = settings.online?.cancel_hours ?? 24;
  const hoursAway = (Date.parse(order.pickup_at + ':00Z') - Date.parse(localNow(settings.timezone).slice(0, 16) + ':00Z')) / 3600000;
  const started = order.tasks.some((t) => ['preparing', 'ready'].includes(t.status));
  return {
    id: order.id, number: order.daily_number, state: stateOf(order), pickup_at: order.pickup_at, delivery_address: order.delivery_address, delivery_status: order.delivery_status, kind: order.kind, notes: order.notes,
    items: order.items.map((i) => ({ product_id: i.product_id, name: i.name, qty: i.qty, instructions: i.instructions, unit_price_cents: i.unit_price_cents })),
    subtotal_discount_percent: order.discount_percent, credit_cents: order.credit_cents, delivery_fee_cents: order.delivery_fee_cents, total_cents: order.total_cents, paid_cents: order.paid_cents, balance_cents: order.balance_cents,
    deposit_cents: order.deposit_cents, deposit_due_cents: order.deposit_due_cents, points_used: order.points_used,
    can_cancel: ['open'].includes(order.status) && !started && hoursAway >= cancelHours, created_at: order.created_at, photos: order.photos?.length || 0,
  };
}

function ownsOrder(customer, order) {
  return order && order.customer_id === customer.id;
}

function myOrders(db, customer) {
  const rows = customer.verified
    ? db.prepare('SELECT id FROM orders WHERE customer_id = ? ORDER BY pickup_at DESC LIMIT 60').all(customer.id)
    : db.prepare("SELECT id FROM orders WHERE customer_id = ? AND source IN ('app', 'cake_request') ORDER BY pickup_at DESC LIMIT 60").all(customer.id);
  return rows.map((r) => publicOrder(db, getOrder(db, r.id)));
}

function myOrder(db, customer, id) {
  const order = getOrder(db, id);
  if (!ownsOrder(customer, order) || (!customer.verified && !['app', 'cake_request'].includes(order.source))) throw notFound('That order does not exist.');
  return { order: publicOrder(db, order), payments: order.payments.map((p) => ({ amount_cents: p.amount_cents, method: p.method, at: p.recorded_at })) };
}

function placeOrder(db, customer, body) {
  const online = onlineEmployee(db);
  // A person does not need more than a few orders a day; this stops a runaway or abusive account.
  const recent = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE customer_id = ? AND source = 'app' AND created_at >= ?").get(customer.id, addDays(localNow(getSettings(db).timezone).slice(0, 10), 0) + 'T00:00:00').n;
  if (recent >= 15) throw bad(`You have placed many orders today. Please call the bakery at ${businessOf(db).phone}.`);
  const items = Array.isArray(body.items) ? body.items.map((i) => ({ product_id: Number(i?.product_id), qty: Number(i?.qty), instructions: cleanBlock(i?.instructions, 300) })) : [];
  const delivery = body.delivery === true;
  const address = delivery ? cleanBlock(body.delivery_address, 300) : '';
  if (delivery && !address) throw bad('Please fix the highlighted fields.', { delivery_address: 'Enter the delivery address.' });
  const result = createOrder(db, online, {
    client_token: body.client_token ? `app-${customer.id}-${clean(body.client_token, 60)}` : undefined,
    customer_name: customer.name, customer_phone: customer.phone, pickup_at: clean(body.pickup_at, 16), items, notes: cleanBlock(body.notes, 800),
    delivery_address: address, source: 'app', payment_status: 'unpaid', redeem_points: Number(body.redeem_points) || 0,
  });
  return result;
}

function cancelMine(db, customer, id) {
  const order = getOrder(db, id);
  if (!ownsOrder(customer, order)) throw notFound('That order does not exist.');
  if (!publicOrder(db, order).can_cancel) throw conflict(`This order can no longer be canceled in the app. Please call us at ${businessOf(db).phone}.`);
  return cancelOrder(db, onlineEmployee(db), id, 'Canceled by the customer in the app');
}

// A cart that matches an earlier order, with today's prices. Items that are gone or sold out are listed so the customer knows.
function reorderDraft(db, customer, id) {
  const order = getOrder(db, id);
  if (!ownsOrder(customer, order)) throw notFound('That order does not exist.');
  const menu = customerMenu(db, customer);
  const byId = new Map(menu.products.map((p) => [p.id, p]));
  const items = [], unavailable = [];
  for (const i of order.items) {
    const p = byId.get(i.product_id);
    if (!p || p.sold_out) unavailable.push(i.name);
    else items.push({ product_id: p.id, name: p.name, qty: i.qty, instructions: i.instructions, price_cents: p.price_cents });
  }
  return { items, unavailable, notes: order.notes, delivery_address: order.delivery_address };
}

function loyaltyView(db, customer) {
  const rules = loyaltyRules(db);
  const row = db.prepare('SELECT points, verified FROM customers WHERE id = ?').get(customer.id);
  const toNext = rules.redeem_points - (row.points % rules.redeem_points);
  return { rules, points: row.verified ? row.points : 0, pending: row.verified ? 0 : row.points, verified: !!row.verified, reward_cents: row.verified ? Math.floor(row.points / rules.redeem_points) * rules.redeem_cents : 0, points_to_next: toNext,
    history: row.verified ? db.prepare('SELECT kind, points, note, at FROM loyalty_ledger WHERE customer_id = ? ORDER BY id DESC LIMIT 30').all(customer.id) : [] };
}

function myNotifications(db, customer, { markRead = false } = {}) {
  const rows = db.prepare('SELECT id, order_id, kind, title, body, created_at, read_at FROM notifications WHERE customer_id = ? ORDER BY id DESC LIMIT 50').all(customer.id);
  if (markRead) db.prepare("UPDATE notifications SET read_at = ? WHERE customer_id = ? AND read_at = ''").run(localNow(getSettings(db).timezone), customer.id);
  return rows;
}

function updateProfile(db, customer, input) {
  const sets = [], params = [];
  const put = (col, value) => { sets.push(`${col} = ?`); params.push(value); };
  if (input.name !== undefined) { const name = clean(input.name, 120); if (!name) throw bad('Enter your name.', { name: 'Enter your name.' }); put('name', name); }
  if (input.email !== undefined) put('email', clean(input.email, 120));
  if (input.language !== undefined && ['en', 'es', 'fr', 'fa'].includes(input.language)) put('language', input.language);
  if (input.address !== undefined) put('address', cleanBlock(input.address, 300));
  if (input.allergens !== undefined) put('allergens', (Array.isArray(input.allergens) ? input.allergens : []).map((x) => String(x).toLowerCase()).filter((x) => ['gluten', 'dairy', 'eggs', 'peanuts', 'tree nuts', 'sesame', 'soy', 'fish'].includes(x)).join(','));
  if (input.diet !== undefined) put('diet', (Array.isArray(input.diet) ? input.diet : []).map((x) => String(x).toLowerCase()).filter((x) => ['dairy-free', 'nut-free', 'egg-free', 'vegan', 'low sugar'].includes(x)).join(','));
  if (input.birthday !== undefined) put('birthday', /^\d{2}-\d{2}$/.test(input.birthday) ? input.birthday : '');
  if (sets.length) db.prepare(`UPDATE customers SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...params, localNow(getSettings(db).timezone), customer.id);
}

// ----- reminders sent to customers' phones -----

// "Tell me when it is back": a customer asks once; when the item is available today, they get one message and the request is removed.
function requestRestock(db, customer, productId) {
  const p = db.prepare('SELECT id, name, family FROM products WHERE id = ? AND active = 1 AND online = 1').get(Number(productId));
  if (!p) throw notFound('No such product.');
  db.prepare('INSERT OR IGNORE INTO restock_requests(customer_id, product_id, created_at) VALUES (?, ?, ?)').run(customer.id, p.id, localNow(getSettings(db).timezone));
}

function runRestock(db) {
  const today = localDate(localNow(getSettings(db).timezone));
  const left = availability(db, today);
  let sent = 0;
  for (const r of db.prepare('SELECT r.customer_id, r.product_id, p.name, p.family, p.sold_out_on FROM restock_requests r JOIN products p ON p.id = r.product_id').all()) {
    const soldOut = r.sold_out_on === today || (left[r.product_id] && left[r.product_id].left <= 0);
    if (soldOut) continue;
    notifyCustomer(db, r.customer_id, 'restock', { name: r.family || r.name });
    db.prepare('DELETE FROM restock_requests WHERE customer_id = ? AND product_id = ?').run(r.customer_id, r.product_id);
    sent += 1;
  }
  return sent;
}

// "I'm here": the customer tells the counter they have arrived for a ready order.
function arrived(db, customer, id) {
  const order = getOrder(db, id);
  if (!order || order.customer_id !== customer.id) throw notFound('That order does not exist.');
  if (!['open', 'ready'].includes(order.status)) throw conflict('This order is no longer waiting.');
  writeAudit(db, null, id, 'order.arrived', `${order.customer_name || 'The customer'} says they are here`);
  return { order, events: [{ type: 'customer-arrived', order_id: id, number: order.daily_number, name: order.customer_name, ready: order.status === 'ready' }] };
}

function runReminders(db) {
  const settings = getSettings(db);
  const stamp = localNow(settings.timezone);
  const tomorrow = addDays(stamp.slice(0, 10), 1);
  let sent = 0;
  const orders = db.prepare(`SELECT id, customer_id, daily_number, pickup_at, total_cents, paid_cents FROM orders WHERE substr(pickup_at, 1, 10) = ? AND status IN ('open','ready') AND customer_id IS NOT NULL`).all(tomorrow);
  for (const o of orders) {
    if (db.prepare("SELECT 1 FROM notifications WHERE order_id = ? AND kind = 'reminder'").get(o.id)) continue;
    if (!db.prepare("SELECT 1 FROM customers WHERE id = ? AND password_hash != ''").get(o.customer_id)) continue;
    notifyCustomer(db, o.customer_id, 'reminder', { order_id: o.id, n: o.daily_number, time: o.pickup_at.slice(11, 16) });
    sent += 1;
    if (o.total_cents > o.paid_cents) {
      notifyCustomer(db, o.customer_id, 'balance', { order_id: o.id, n: o.daily_number, amount: money(o.total_cents - o.paid_cents) });
    }
  }
  // deposits that were never paid, and quotes nobody answered
  const open = db.prepare(`SELECT id, customer_id, daily_number, deposit_cents, paid_cents, created_at FROM orders WHERE status = 'open' AND deposit_cents > paid_cents AND customer_id IS NOT NULL`).all();
  for (const o of open) {
    if (stamp < addDays(o.created_at.slice(0, 10), 1) + 'T' + o.created_at.slice(11, 16)) continue;
    if (db.prepare("SELECT 1 FROM notifications WHERE order_id = ? AND kind = 'deposit'").get(o.id)) continue;
    notifyCustomer(db, o.customer_id, 'deposit', { order_id: o.id, n: o.daily_number, amount: money(o.deposit_cents - o.paid_cents) });
    sent += 1;
  }
  for (const r of db.prepare("SELECT id, customer_id, updated_at FROM cake_requests WHERE status = 'quoted' AND customer_id IS NOT NULL").all()) {
    const age = (Date.parse(stamp.slice(0, 10) + 'T12:00:00Z') - Date.parse(r.updated_at.slice(0, 10) + 'T12:00:00Z')) / 86400000;
    if (age >= 14) { db.prepare("UPDATE cake_requests SET status = 'expired', updated_at = ? WHERE id = ?").run(stamp, r.id); continue; }
    if (age >= 3 && !db.prepare("SELECT 1 FROM notifications WHERE customer_id = ? AND kind = 'quote_reminder' AND created_at >= ?").get(r.customer_id, r.updated_at)) {
      notifyCustomer(db, r.customer_id, 'quote_reminder', {}); sent += 1;
    }
  }
  return sent;
}

Object.defineProperty(exports, "onlineEmployee", { get: () => onlineEmployee, enumerable: true });
Object.defineProperty(exports, "suggestAllergens", { get: () => suggestAllergens, enumerable: true });
Object.defineProperty(exports, "customerMenu", { get: () => customerMenu, enumerable: true });
Object.defineProperty(exports, "fullSlots", { get: () => fullSlots, enumerable: true });
Object.defineProperty(exports, "stateOf", { get: () => stateOf, enumerable: true });
Object.defineProperty(exports, "publicOrder", { get: () => publicOrder, enumerable: true });
Object.defineProperty(exports, "myOrders", { get: () => myOrders, enumerable: true });
Object.defineProperty(exports, "myOrder", { get: () => myOrder, enumerable: true });
Object.defineProperty(exports, "placeOrder", { get: () => placeOrder, enumerable: true });
Object.defineProperty(exports, "cancelMine", { get: () => cancelMine, enumerable: true });
Object.defineProperty(exports, "reorderDraft", { get: () => reorderDraft, enumerable: true });
Object.defineProperty(exports, "loyaltyView", { get: () => loyaltyView, enumerable: true });
Object.defineProperty(exports, "myNotifications", { get: () => myNotifications, enumerable: true });
Object.defineProperty(exports, "updateProfile", { get: () => updateProfile, enumerable: true });
Object.defineProperty(exports, "requestRestock", { get: () => requestRestock, enumerable: true });
Object.defineProperty(exports, "runRestock", { get: () => runRestock, enumerable: true });
Object.defineProperty(exports, "arrived", { get: () => arrived, enumerable: true });
Object.defineProperty(exports, "runReminders", { get: () => runReminders, enumerable: true });
};
__defs["server/payments.js"] = function (exports) {
const { createHmac, timingSafeEqual } = __require("ios/DemoEngine/shims/crypto.js");
const { getSettings } = __require("server/db.js");
const { AppError, bad, conflict, localNow } = __require("server/util.js");
const { addPayment, getOrder } = __require("server/orders.js");
const { onlineEmployee } = __require("server/online.js");
const { businessOf } = __require("server/business.js");

// Online card payment. Three modes, set in settings.online.pay_now:
//   off    : the app only offers "pay when you pick up" (default; nothing can be charged)
//   test   : records a payment marked "test" so the whole flow can be tried. It moves no money.
//   stripe : creates a Stripe Checkout page (needs STRIPE_SECRET_KEY) and records the payment when Stripe's webhook confirms it.
// The stripe mode is written to Stripe's documented API but has not been run against a real Stripe account yet.
const payMode = (db) => getSettings(db).online?.pay_now || 'off';

function amountToPay(order, wanted) {
  const owed = order.balance_cents;
  if (owed <= 0) throw conflict('This order is already paid.');
  const n = wanted == null ? owed : Number(wanted);
  if (!Number.isInteger(n) || n < 100 || n > owed) throw bad(`Enter an amount between $1.00 and the balance.`, { amount_cents: 'Enter an amount up to the balance.' });
  return n;
}

async function startPayment(db, order, wanted, { fetchImpl = fetch, env = process.env, returnUrl = '' } = {}) {
  const mode = payMode(db);
  if (mode === 'off') throw bad('Paying in the app is not turned on yet. You can pay when you pick up.');
  const amount = amountToPay(order, wanted);
  const at = localNow(getSettings(db).timezone);
  if (mode === 'test') {
    const result = addPayment(db, onlineEmployee(db), order.id, { amount_cents: amount, method: 'Card (test, no money moved)', note: 'Paid in the app (test mode)' });
    db.prepare('INSERT INTO online_payments(order_id, provider, reference, amount_cents, status, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(order.id, 'test', `test-${Date.now()}`, amount, 'paid', at);
    return { status: 'paid', order: result.order, events: result.events };
  }
  if (mode === 'stripe') {
    const key = env.STRIPE_SECRET_KEY;
    if (!key) throw new AppError(503, 'Card payment is not connected yet. You can pay when you pick up.');
    const form = new URLSearchParams({
      mode: 'payment', 'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': String(amount),
      'line_items[0][price_data][product_data][name]': `${businessOf(db).name} order #${order.daily_number}`, client_reference_id: String(order.id),
      success_url: returnUrl || businessOf(db).website, cancel_url: returnUrl || businessOf(db).website, 'metadata[order_id]': String(order.id), 'metadata[amount_cents]': String(amount),
    });
    const res = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/x-www-form-urlencoded' }, body: form });
    const json = await res.json();
    if (!res.ok) throw new AppError(502, 'The card service did not accept that. You can pay when you pick up.');
    db.prepare('INSERT INTO online_payments(order_id, provider, reference, amount_cents, status, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(order.id, 'stripe', json.id, amount, 'pending', at);
    return { status: 'redirect', url: json.url };
  }
  throw bad('Paying in the app is not turned on yet.');
}

// Stripe signs each webhook; reject anything that does not verify, and never record the same session twice.
function verifyStripeSignature(rawBody, header, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  const parts = Object.fromEntries(String(header || '').split(',').map((p) => p.split('=')));
  if (!parts.t || !parts.v1 || !secret) return false;
  if (Math.abs(nowSeconds - Number(parts.t)) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(parts.v1);
  return a.length === b.length && timingSafeEqual(a, b);
}

function recordStripeEvent(db, event) {
  if (event?.type !== 'checkout.session.completed') return null;
  const session = event.data?.object;
  const row = db.prepare("SELECT * FROM online_payments WHERE provider = 'stripe' AND reference = ?").get(session?.id);
  if (!row || row.status === 'paid' || session.payment_status !== 'paid') return null;
  db.prepare("UPDATE online_payments SET status = 'paid' WHERE id = ?").run(row.id);
  const order = getOrder(db, row.order_id);
  if (!order || order.balance_cents <= 0) return null;
  return addPayment(db, onlineEmployee(db), row.order_id, { amount_cents: Math.min(row.amount_cents, order.balance_cents), method: 'Card (online)', note: 'Paid in the app' });
}

Object.defineProperty(exports, "payMode", { get: () => payMode, enumerable: true });
Object.defineProperty(exports, "startPayment", { get: () => startPayment, enumerable: true });
Object.defineProperty(exports, "verifyStripeSignature", { get: () => verifyStripeSignature, enumerable: true });
Object.defineProperty(exports, "recordStripeEvent", { get: () => recordStripeEvent, enumerable: true });
};
__defs["server/giftcards.js"] = function (exports) {
const { randomBytes } = __require("ios/DemoEngine/shims/crypto.js");
const { getSettings } = __require("server/db.js");
const { bad, conflict, notFound, clean, localNow, money } = __require("server/util.js");
const { addPayment, getOrder, writeAudit } = __require("server/orders.js");

// Gift cards are a record kept by the bakery: a code, a balance and a log. No money moves through the app.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I, so a code read aloud is not mistaken
const MIN = 500, MAX = 50_000;
const now = (db) => localNow(getSettings(db).timezone);

const normalizeCode = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^GC/, '');
const display = (raw) => `GC-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;

const newCode = (db) => {
  for (let tries = 0; tries < 20; tries += 1) {
    const bytes = randomBytes(8);
    let raw = '';
    for (let i = 0; i < 8; i += 1) raw += ALPHABET[bytes[i] % ALPHABET.length];
    if (!db.prepare('SELECT 1 FROM gift_cards WHERE code = ?').get(raw)) return raw;
  }
  throw new Error('Could not make a gift card code.');
};

const view = (db, row, withLog = false) => {
  if (!row) return null;
  const out = { id: row.id, code: display(row.code), initial_cents: row.initial_cents, balance_cents: row.balance_cents, buyer_name: row.buyer_name, note: row.note, created_at: row.created_at, active: !!row.active };
  if (withLog) out.log = db.prepare('SELECT delta_cents, order_id, note, by_name, at FROM gift_card_log WHERE card_id = ? ORDER BY id DESC').all(row.id);
  return out;
};

function issueGiftCard(db, actor, input) {
  const amount = Number(input.amount_cents);
  if (!Number.isInteger(amount) || amount < MIN || amount > MAX) throw bad(`A gift card is between ${money(MIN)} and ${money(MAX)}.`, { amount_cents: `Choose ${money(MIN)} to ${money(MAX)}.` });
  const code = newCode(db);
  const at = now(db);
  const id = Number(db.prepare('INSERT INTO gift_cards(code, initial_cents, balance_cents, buyer_name, note, created_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)').run(code, amount, amount, clean(input.buyer_name, 120), clean(input.note, 200), at).lastInsertRowid);
  db.prepare('INSERT INTO gift_card_log(card_id, delta_cents, order_id, note, by_name, at) VALUES (?, ?, NULL, ?, ?, ?)').run(id, amount, 'Sold', actor.name, at);
  writeAudit(db, actor, null, 'giftcard.issued', `${display(code)} for ${money(amount)}`);
  return view(db, db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(id), true);
}

function findGiftCard(db, code) {
  const raw = normalizeCode(code);
  const row = raw.length === 8 ? db.prepare('SELECT * FROM gift_cards WHERE code = ?').get(raw) : null;
  if (!row) throw notFound('No gift card has that code. Check it and try again.');
  return view(db, row, true);
}

function listGiftCards(db) {
  return db.prepare('SELECT * FROM gift_cards ORDER BY id DESC LIMIT 200').all().map((r) => view(db, r));
}

// Takes money off the card and puts it on the order as a "Gift card" payment. Everything is checked before anything is written.
function redeemGiftCard(db, actor, code, orderId, wanted) {
  const raw = normalizeCode(code);
  const card = raw.length === 8 ? db.prepare('SELECT * FROM gift_cards WHERE code = ?').get(raw) : null;
  if (!card) throw notFound('No gift card has that code. Check it and try again.');
  if (!card.active) throw conflict('That gift card is switched off.');
  if (card.balance_cents <= 0) throw conflict('That gift card has no balance left.');
  const order = getOrder(db, orderId);
  if (!order) throw notFound('That order does not exist.');
  if (order.status === 'canceled') throw conflict('This order is canceled.');
  if (order.balance_cents <= 0) throw conflict('This order is already paid.');
  const amount = wanted === undefined || wanted === null || wanted === '' ? Math.min(card.balance_cents, order.balance_cents) : Number(wanted);
  if (!Number.isInteger(amount) || amount <= 0) throw bad('Enter how much to use.', { amount_cents: 'Enter how much to use.' });
  if (amount > card.balance_cents) throw bad(`The card only has ${money(card.balance_cents)} left.`, { amount_cents: `Most you can use is ${money(card.balance_cents)}.` });
  if (amount > order.balance_cents) throw bad(`The order only needs ${money(order.balance_cents)}.`, { amount_cents: `Most you can use is ${money(order.balance_cents)}.` });
  const result = addPayment(db, actor, orderId, { amount_cents: amount, method: 'Gift card', note: `Gift card ${display(card.code)}` });
  db.prepare('UPDATE gift_cards SET balance_cents = balance_cents - ? WHERE id = ?').run(amount, card.id);
  db.prepare('INSERT INTO gift_card_log(card_id, delta_cents, order_id, note, by_name, at) VALUES (?, ?, ?, ?, ?, ?)').run(card.id, -amount, orderId, `Order #${order.daily_number}`, actor.name, now(db));
  return { card: view(db, db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(card.id), true), order: result.order, events: result.events };
}

function setGiftCardActive(db, actor, code, active) {
  const raw = normalizeCode(code);
  const card = raw.length === 8 ? db.prepare('SELECT * FROM gift_cards WHERE code = ?').get(raw) : null;
  if (!card) throw notFound('No gift card has that code.');
  db.prepare('UPDATE gift_cards SET active = ? WHERE id = ?').run(active ? 1 : 0, card.id);
  writeAudit(db, actor, null, active ? 'giftcard.on' : 'giftcard.off', display(card.code));
  return view(db, db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(card.id), true);
}

Object.defineProperty(exports, "normalizeCode", { get: () => normalizeCode, enumerable: true });
Object.defineProperty(exports, "issueGiftCard", { get: () => issueGiftCard, enumerable: true });
Object.defineProperty(exports, "findGiftCard", { get: () => findGiftCard, enumerable: true });
Object.defineProperty(exports, "listGiftCards", { get: () => listGiftCards, enumerable: true });
Object.defineProperty(exports, "redeemGiftCard", { get: () => redeemGiftCard, enumerable: true });
Object.defineProperty(exports, "setGiftCardActive", { get: () => setGiftCardActive, enumerable: true });
};
__defs["server/receipt.js"] = function (exports) {
const { getOrder } = __require("server/orders.js");
const { businessOf } = __require("server/business.js");
const { notFound, money } = __require("server/util.js");

const pad = (left, right, width = 38) => `${left}${' '.repeat(Math.max(1, width - left.length - right.length))}${right}`;
const when = (iso) => String(iso || '').replace('T', ' ').slice(0, 16);

// A plain-text receipt the person can save or share as a file. Nothing is sent anywhere from here.
function receiptText(db, orderId) {
  const o = getOrder(db, orderId);
  if (!o) throw notFound('That order does not exist.');
  const b = businessOf(db);
  const out = [b.name, b.address, b.phone, b.website, '', `RECEIPT · Order #${o.daily_number}`, `Pick up: ${when(o.pickup_at)}`, `For: ${o.customer_name}`, '-'.repeat(38)].filter((l, i) => l !== '' || i > 0).filter((l) => l !== undefined);
  let gross = 0;
  for (const i of o.items) {
    const line = i.qty * i.unit_price_cents;
    gross += line;
    out.push(pad(`${i.qty} x ${i.name}`, money(line)));
    if (i.instructions) out.push(`    ${i.instructions}`);
  }
  out.push('-'.repeat(38));
  if (o.discount_percent) out.push(pad(`Discount ${o.discount_percent}%`, `-${money(Math.round(gross * o.discount_percent / 100))}`));
  if (o.delivery_fee_cents) out.push(pad('Delivery', money(o.delivery_fee_cents)));
  if (o.credit_cents) out.push(pad('Rewards credit', `-${money(o.credit_cents)}`));
  out.push(pad('TOTAL', money(o.total_cents)));
  for (const p of o.payments) out.push(pad(`${p.amount_cents < 0 ? 'Refunded' : 'Paid'} ${p.method || ''} ${when(p.recorded_at).slice(0, 10)}`.replace(/\s+/g, ' ').trim(), money(Math.abs(p.amount_cents))));
  out.push(pad(o.balance_cents > 0 ? 'STILL TO PAY' : 'BALANCE', money(Math.max(0, o.balance_cents))));
  out.push('', b.dietary || '', 'Thank you!', '');
  return out.join('\n');
}

Object.defineProperty(exports, "receiptText", { get: () => receiptText, enumerable: true });
};
__defs["server/timeclock.js"] = function (exports) {
const { getSettings } = __require("server/db.js");
const { bad, conflict, notFound, localNow, localDate, minutesBetween } = __require("server/util.js");

const now = (db) => localNow(getSettings(db).timezone);

const person = (db, id) => {
  const e = db.prepare("SELECT id, name FROM employees WHERE id = ? AND active = 1 AND username NOT IN ('online')").get(Number(id));
  if (!e) throw bad('Pick your name at the top first.');
  return e;
};

const view = (db, e) => {
  const open = db.prepare('SELECT id, clock_in FROM time_entries WHERE employee_id = ? AND clock_out IS NULL').get(e.id) || null;
  const today = localDate(now(db));
  const done = db.prepare("SELECT clock_in, clock_out FROM time_entries WHERE employee_id = ? AND substr(clock_in, 1, 10) = ? AND clock_out IS NOT NULL").all(e.id, today);
  const minutes = done.reduce((s, r) => s + minutesBetween(r.clock_in, r.clock_out), 0) + (open && open.clock_in.slice(0, 10) === today ? minutesBetween(open.clock_in, now(db)) : 0);
  return { person: e, open, today_minutes: minutes };
};

function clockStatus(db, personId) { return view(db, person(db, personId)); }

function clockIn(db, personId) {
  const e = person(db, personId);
  if (db.prepare('SELECT 1 FROM time_entries WHERE employee_id = ? AND clock_out IS NULL').get(e.id)) throw conflict(`${e.name} is already clocked in.`);
  db.prepare('INSERT INTO time_entries(employee_id, clock_in) VALUES (?, ?)').run(e.id, now(db));
  return view(db, e);
}

function clockOut(db, personId) {
  const e = person(db, personId);
  const open = db.prepare('SELECT id FROM time_entries WHERE employee_id = ? AND clock_out IS NULL').get(e.id);
  if (!open) throw conflict(`${e.name} is not clocked in.`);
  db.prepare('UPDATE time_entries SET clock_out = ? WHERE id = ?').run(now(db), open.id);
  return view(db, e);
}

// Hours per person over a range, for whoever pays the team. Someone still clocked in counts up to now.
function hoursReport(db, from, to) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '') || to < from) throw bad('Choose the days to add up.');
  const rows = db.prepare(`SELECT t.id, t.employee_id, e.name, t.clock_in, t.clock_out FROM time_entries t JOIN employees e ON e.id = t.employee_id
    WHERE substr(t.clock_in, 1, 10) BETWEEN ? AND ? ORDER BY t.clock_in`).all(from, to);
  const people = new Map();
  for (const r of rows) {
    const minutes = minutesBetween(r.clock_in, r.clock_out || now(db));
    const p = people.get(r.employee_id) || { employee_id: r.employee_id, name: r.name, minutes: 0, days: new Set(), still_in: false, entries: [] };
    p.minutes += minutes; p.days.add(r.clock_in.slice(0, 10)); if (!r.clock_out) p.still_in = true;
    p.entries.push({ id: r.id, clock_in: r.clock_in, clock_out: r.clock_out, minutes });
    people.set(r.employee_id, p);
  }
  const list = [...people.values()].map((p) => ({ ...p, days: p.days.size })).sort((a, b) => a.name.localeCompare(b.name));
  return { from, to, total_minutes: list.reduce((s, p) => s + p.minutes, 0), people: list };
}

// A manager fixes a forgotten clock-out.
function fixEntry(db, id, { clock_out }) {
  const row = db.prepare('SELECT id, clock_in FROM time_entries WHERE id = ?').get(id);
  if (!row) throw notFound('No such entry.');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(clock_out || '')) throw bad('Enter the time they left.', { clock_out: 'Enter the time they left.' });
  const out = clock_out.length === 16 ? `${clock_out}:00` : clock_out;
  if (out <= row.clock_in) throw bad('They cannot leave before they arrive.', { clock_out: 'They cannot leave before they arrive.' });
  db.prepare('UPDATE time_entries SET clock_out = ? WHERE id = ?').run(out, id);
}

Object.defineProperty(exports, "clockStatus", { get: () => clockStatus, enumerable: true });
Object.defineProperty(exports, "clockIn", { get: () => clockIn, enumerable: true });
Object.defineProperty(exports, "clockOut", { get: () => clockOut, enumerable: true });
Object.defineProperty(exports, "hoursReport", { get: () => hoursReport, enumerable: true });
Object.defineProperty(exports, "fixEntry", { get: () => fixEntry, enumerable: true });
};
__defs["ios/DemoEngine/shims/globals.js"] = function (exports) {
const native = globalThis.__native;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64decode(text) {
  const clean = String(text).replace(/[^A-Za-z0-9+/]/g, '');
  const out = [];
  let bits = 0, acc = 0;
  for (const ch of clean) {
    acc = (acc << 6) | B64.indexOf(ch); bits += 6;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); }
  }
  return Uint8Array.from(out);
}
function b64encode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}
function utf8Encode(text) {
  const out = [];
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}
function utf8Decode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    let c;
    if (b < 0x80) c = b;
    else if (b < 0xe0) c = ((b & 31) << 6) | (bytes[i++] & 63);
    else if (b < 0xf0) { c = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63); }
    else { c = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63); }
    out += String.fromCodePoint(c);
  }
  return out;
}

class Buffer extends Uint8Array {
  static from(value, encoding) {
    if (typeof value === 'string') {
      const bytes = encoding === 'hex' ? Uint8Array.from(value.match(/../g) || [], (h) => parseInt(h, 16)) : encoding === 'base64' ? b64decode(value) : utf8Encode(value);
      return new Buffer(bytes);
    }
    return new Buffer(Uint8Array.from(value));
  }
  static concat(list) {
    const total = list.reduce((s, b) => s + b.length, 0);
    const out = new Buffer(total);
    let at = 0;
    for (const b of list) { out.set(b, at); at += b.length; }
    return out;
  }
  toString(encoding) {
    if (encoding === 'hex') return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join('');
    if (encoding === 'base64') return b64encode(this);
    return utf8Decode(this);
  }
}

class URLSearchParams {
  constructor(init = '') {
    this.pairs = [];
    for (const part of String(init).replace(/^\?/, '').split('&')) {
      if (!part) continue;
      const [k, ...v] = part.split('=');
      this.pairs.push([decodeURIComponent(k.replace(/\+/g, ' ')), decodeURIComponent(v.join('=').replace(/\+/g, ' '))]);
    }
  }
  get(name) { return this.pairs.find((p) => p[0] === name)?.[1] ?? null; }
  getAll(name) { return this.pairs.filter((p) => p[0] === name).map((p) => p[1]); }
  has(name) { return this.pairs.some((p) => p[0] === name); }
}

class URL {
  constructor(input, base) {
    let text = String(input);
    if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      const b = new URL(base);
      if (text.startsWith('/')) text = `${b.protocol}//${b.host}${text}`;
      else {
        const parts = b.pathname.split('/'); parts.pop();
        for (const seg of text.split('?')[0].split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
        const query = text.includes('?') ? '?' + text.split('?').slice(1).join('?') : '';
        text = `${b.protocol}//${b.host}${parts.join('/')}${query}`;
      }
    }
    const m = /^([a-z][a-z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(text) || [];
    this.protocol = m[1] || ''; this.host = m[2] || ''; this.pathname = m[3] || '/'; this.search = m[4] || ''; this.hash = m[5] || '';
    this.href = `${this.protocol}//${this.host}${this.pathname}${this.search}${this.hash}`;
    this.searchParams = new URLSearchParams(this.search);
  }
  toString() { return this.href; }
}

const timers = new Map();
let timerId = 0;
function addTimer(fn, ms, repeat) {
  const id = ++timerId;
  timers.set(id, { fn, repeat });
  native.setTimer(id, Number(ms) || 0, repeat);
  return { id, unref() { return this; }, ref() { return this; } };
}
globalThis.setTimeout = (fn, ms) => addTimer(fn, ms, false);
globalThis.setInterval = (fn, ms) => addTimer(fn, ms, true);
globalThis.clearTimeout = globalThis.clearInterval = (t) => { if (t) { timers.delete(t.id); native.clearTimer(t.id); } };
globalThis.__fire = (id) => { const t = timers.get(id); if (!t) return; if (!t.repeat) timers.delete(id); t.fn(); };

globalThis.Buffer = Buffer;
globalThis.URL = URL;
globalThis.URLSearchParams = URLSearchParams;
globalThis.process = { env: { BAKERY_DEMO: '1' }, argv: [], pid: 1 };
globalThis.console = { log: (...a) => native.log(a.join(' ')), error: (...a) => native.log('ERROR ' + a.join(' ')), warn: (...a) => native.log(a.join(' ')) };

};
__require("ios/DemoEngine/entry.js");
})();
