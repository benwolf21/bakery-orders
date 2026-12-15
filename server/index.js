import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { networkInterfaces } from 'node:os';
import { randomBytes } from 'node:crypto';
import { openDb, getSettings, saveSetting, tx } from './db.js';
import { login, logout, employeeFromToken, hashPassword, require as need, can, publicEmployee, hasCap } from './auth.js';
import { AppError, bad, conflict, forbidden, notFound, clean, localNow, localDate, addDays } from './util.js';
import { approveOrder, setOrderNote, setItemMade, addOrderPhoto, recentCustomers, createOrder, modifyOrder, cancelOrder, taskAction, addPayment, collectOrder, markOrderReady, reopenOrder, getOrder, listOrders, dashboard, departmentTasks, writeAudit } from './orders.js';
import { computeAlerts } from './alerts.js';
import { salesReport, reportCsv } from './reports.js';
import { closingCheck, confirmClosing } from './closing.js';
import { addClient, broadcast, heartbeat } from './events.js';
import { parseVoiceOrder } from './voiceOrder.js';
import { seedIfEmpty, fictionalDeliveryOrder, applyPhotos, applyPrecut, applyRenames, applyExtras, applyCafeAddOns, applyMenuAdditions, applySharedLogin, applyPhotoFixes, SHARED_USERNAME } from './seed.js';
import { DISCOUNTS } from './menu.js';
import { businessOf, saveBusiness } from './business.js';
import { keepBacking } from './backup.js';
import { translate, translateAll, pickLang } from './i18n.js';
import { customerFromToken } from './customers.js';
import { seedDemoExtras } from './demo.js';
import { registerExtraRoutes } from './routes-extra.js';
import { availability } from './inventory.js';
import { suggestAllergens } from './online.js';

const PUBLIC_DIR = resolve(fileURLToPath(new URL('../public', import.meta.url)));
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

export function createApp(db) {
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

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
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
