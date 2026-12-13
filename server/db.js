import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { OPENING_HOURS } from './menu.js';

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

export function openDb(file = process.env.BAKERY_DB || 'data/bakery.sqlite') {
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

export function tx(db, work) {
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

export const DEFAULT_SETTINGS = {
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

export function getSettings(db) {
  const out = { ...DEFAULT_SETTINGS };
  for (const row of db.prepare('SELECT key, value FROM settings').all()) {
    try { out[row.key] = JSON.parse(row.value); } catch { /* keep default */ }
  }
  return out;
}

export function saveSetting(db, key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}
