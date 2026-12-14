import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { openDb, tx, saveSetting, DEFAULT_SETTINGS, getSettings } from './db.js';
import { hashPassword } from './auth.js';
import { localNow, localDate, addDays } from './util.js';
import { createOrder } from './orders.js';
import { menuProducts, menuAdditions, PRECUT, EXTRAS, CAFE_ADDONS } from './menu.js';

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

export function applyPhotos(db) {
  const photos = JSON.parse(readFileSync(new URL('./photos.json', import.meta.url), 'utf8'));
  // Preserve shop-supplied pictures when upgrading an existing demo database.
  const legacy = JSON.parse(readFileSync(new URL('./legacy-photos.json', import.meta.url), 'utf8'));
  const set = db.prepare("UPDATE products SET image = ? WHERE (image = '' OR image = ?) AND (family = ? OR (family = '' AND name = ?))");
  for (const [key, path] of Object.entries(photos)) set.run(path, legacy[key] || '', key, key);
}

export function applyExtras(db) {
  const cakes = db.prepare("SELECT id FROM departments WHERE slug = 'cakes'").get();
  if (!cakes) return;
  for (const [name, price] of EXTRAS) {
    if (db.prepare('SELECT 1 FROM products WHERE name = ?').get(name)) continue;
    const id = Number(db.prepare("INSERT INTO products(name, category, price_cents, asks_inscription, family, size_label, label, image, active) VALUES (?, 'Extras', ?, 0, '', '', '', '', 1)").run(name, Math.round(price * 100)).lastInsertRowid);
    db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(id, cakes.id);
  }
}

export function applyCafeAddOns(db) {
  const kitchen = db.prepare("SELECT id FROM departments WHERE slug = 'kitchen'").get();
  if (!kitchen) return;
  for (const [name, price] of CAFE_ADDONS) {
    if (db.prepare('SELECT 1 FROM products WHERE name = ?').get(name)) continue;
    const id = Number(db.prepare("INSERT INTO products(name, category, price_cents, asks_inscription, family, size_label, label, image, active) VALUES (?, 'Extra sides', ?, 0, '', '', '', '', 1)").run(name, Math.round(price * 100)).lastInsertRowid);
    db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(id, kitchen.id);
  }
}

export function applyMenuAdditions(db) {
  const dept = new Map(db.prepare('SELECT slug, id FROM departments').all().map((d) => [d.slug, d.id]));
  for (const item of menuAdditions()) {
    if (!dept.has(item.department) || db.prepare('SELECT 1 FROM products WHERE name = ?').get(item.name)) continue;
    const id = Number(db.prepare('INSERT INTO products(name, category, price_cents, asks_inscription, family, size_label, label, open_price, can_precut) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(item.name, item.category, item.price_cents, item.asks_inscription, item.family, item.size_label, item.label, item.open_price, item.can_precut).lastInsertRowid);
    db.prepare('INSERT INTO product_departments(product_id, department_id) VALUES (?, ?)').run(id, dept.get(item.department));
  }
}

export function applyRenames(db) {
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

export function applyPhotoFixes(db) {
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'photo_fix_feuilletes'").get()) return;
  db.prepare("UPDATE products SET image = '' WHERE name IN ('Cheese Danish')").run();
  saveSetting(db, 'photo_fix_feuilletes', true);
}

export const SHARED_USERNAME = 'bakery';

export function applySharedLogin(db, { demoPasswords = false } = {}) {
  if (db.prepare('SELECT 1 FROM employees WHERE username = ?').get(SHARED_USERNAME)) return null;
  const password = demoPasswords ? 'demo1234' : randomBytes(6).toString('base64url');
  db.prepare('INSERT INTO employees(name, username, password_hash, role, department_id, language, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?)')
    .run('Petit Pain Bakery', SHARED_USERNAME, hashPassword(password), 'counter', 'en', localNow(DEFAULT_SETTINGS.timezone));
  return { username: SHARED_USERNAME, password };
}

export function applyPrecut(db) {
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'precut_seeded'").get()) return;
  const set = db.prepare("UPDATE products SET can_precut = 1 WHERE category = 'Cakes' AND (family = ? OR (family = '' AND name = ?))");
  for (const key of PRECUT) set.run(key, key);
  saveSetting(db, 'precut_seeded', true);
}

export function seedIfEmpty(db, { demoPasswords = false } = {}) {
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

export function fictionalDeliveryOrder(db, actor, index = 0) {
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

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const db = openDb();
  const demo = process.argv.includes('--demo');
  const created = seedIfEmpty(db, { demoPasswords: demo });
  if (!created) console.log('The database already has data. Nothing was changed.');
  else {
    console.log(demo ? 'Demo accounts (password demo1234 for all, local use only):' : 'Accounts created. These passwords are shown only once, write them down:');
    for (const c of created) console.log(`  ${c.username.padEnd(10)} ${c.role.padEnd(10)} ${c.password}`);
  }
}
