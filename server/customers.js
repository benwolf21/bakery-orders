import { createHash, randomBytes } from 'node:crypto';
import { getSettings } from './db.js';
import { AppError, bad, notFound, clean, cleanBlock, localNow } from './util.js';
import { hashPassword, verifyPassword } from './auth.js';
import { businessVars } from './business.js';

const SESSION_SECONDS = 180 * 24 * 60 * 60;
const sha = (text) => createHash('sha256').update(text).digest('hex');
export const LANGS = ['en', 'es', 'fr', 'fa'];
export const ALLERGENS = ['gluten', 'dairy', 'eggs', 'peanuts', 'tree nuts', 'sesame', 'soy', 'fish'];
export const DIETS = ['dairy-free', 'nut-free', 'egg-free', 'vegan', 'low sugar'];

// A phone number as digits only, without a leading US country code, so {phone} and +1 555-010-0100 are the same person.
export function phoneKey(phone) {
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
export const listOf = (text) => String(text || '').split(',').map((x) => x.trim()).filter(Boolean);

const now = (db) => localNow(getSettings(db).timezone);

export function publicCustomer(row, { secret = false } = {}) {
  if (!row) return null;
  const out = { id: row.id, name: row.name, phone: row.phone, email: row.email, language: row.language, notes: row.notes, allergens: listOf(row.allergens), diet: listOf(row.diet), tags: listOf(row.tags), birthday: row.birthday, address: row.address, points: row.points, verified: !!row.verified, has_account: !!row.password_hash, created_at: row.created_at };
  if (!secret) return out;
  return out;
}

// Finds the customer for a phone number, or creates one. Used by every order so staff always have one record per person.
export function customerForOrder(db, name, phone) {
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

export function customerHistory(db, id, limit = 30) {
  return db.prepare(`SELECT id, daily_number, pickup_at, status, total_cents, paid_cents, kind, source FROM orders WHERE customer_id = ? ORDER BY pickup_at DESC LIMIT ?`).all(id, limit);
}

export function customerStats(db, id) {
  return db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total_cents), 0) AS spent_cents, MAX(pickup_at) AS last_pickup FROM orders WHERE customer_id = ? AND status != 'canceled'`).get(id);
}

export function getCustomer(db, id) {
  const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!row) return null;
  const favorites = db.prepare(`SELECT i.name, SUM(i.qty) AS qty FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.customer_id = ? AND o.status != 'canceled' GROUP BY i.name ORDER BY qty DESC LIMIT 5`).all(id);
  return { ...publicCustomer(row), ...customerStats(db, id), favorites, history: customerHistory(db, id), ledger: db.prepare('SELECT kind, points, note, at, order_id FROM loyalty_ledger WHERE customer_id = ? ORDER BY id DESC LIMIT 20').all(id) };
}

// A number inside a name or tag (e.g. Room 555) is not a phone search.
export function phoneSearchDigits(term) {
  if (!/^\+?[\d ().-]+$/.test(term)) return '';
  const digits = term.replace(/\D/g, '');
  return phoneKey(term) || digits;
}

export function listCustomers(db, q = '') {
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

export function saveCustomer(db, id, input) {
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
export function customerFlags(db, customerId) {
  if (!customerId) return null;
  const c = db.prepare('SELECT name, notes, allergens, diet, tags FROM customers WHERE id = ?').get(customerId);
  if (!c || (!c.notes && !c.allergens && !c.diet && !c.tags)) return null;
  return { notes: c.notes, allergens: listOf(c.allergens), diet: listOf(c.diet), tags: listOf(c.tags) };
}

// ----- loyalty -----

export function loyaltyRules(db) {
  const l = getSettings(db).loyalty || {};
  return { enabled: l.enabled !== false, points_per_dollar: Number(l.points_per_dollar) || 1, redeem_points: Number(l.redeem_points) || 100, redeem_cents: Number(l.redeem_cents) || 500, birthday_points: l.birthday_points === undefined ? 50 : Math.max(0, Number(l.birthday_points) || 0) };
}

// Makes the ledger match the order: points earned only while it is picked up, points spent only while it is not canceled.
// Safe to call as often as you like.
export function settleLoyalty(db, orderId) {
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

export function adjustPoints(db, customerId, points, note, actor) {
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
export function rewardFor(db, points) {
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

export function notify(db, orderId, kind, vars = {}) {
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

export function notifyCustomer(db, customerId, kind, vars = {}) {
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
export function resetCustomerFailures() { failures.clear(); }

function startSession(db, customerId, at = Date.now()) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO customer_sessions(token_hash, customer_id, expires_at) VALUES (?, ?, ?)').run(sha(token), customerId, Math.floor(at / 1000) + SESSION_SECONDS);
  db.prepare('DELETE FROM customer_sessions WHERE expires_at < ?').run(Math.floor(at / 1000));
  return { token, maxAge: SESSION_SECONDS };
}

export function registerCustomer(db, input) {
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

export function loginCustomer(db, phone, password, at = Date.now()) {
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

export function logoutCustomer(db, token) {
  if (token) db.prepare('DELETE FROM customer_sessions WHERE token_hash = ?').run(sha(token));
}

export function customerFromToken(db, token, at = Date.now()) {
  if (!token) return null;
  return db.prepare(`SELECT c.* FROM customer_sessions s JOIN customers c ON c.id = s.customer_id WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha(token), Math.floor(at / 1000)) || null;
}

export function verifyCustomer(db, id, verified = true) {
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(id)) throw notFound('No such customer.');
  db.prepare('UPDATE customers SET verified = ? WHERE id = ?').run(verified ? 1 : 0, id);
}

export function changeCustomerPassword(db, id, oldPassword, newPassword) {
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!c || !verifyPassword(String(oldPassword || ''), c.password_hash)) throw new AppError(401, 'Wrong password.');
  if (String(newPassword || '').length < 6) throw bad('Use a password of at least 6 characters.', { password: 'At least 6 characters.' });
  db.prepare('UPDATE customers SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), id);
  db.prepare('DELETE FROM customer_sessions WHERE customer_id = ?').run(id);
}

export function resetCustomerPassword(db, id, password) {
  if (String(password || '').length < 6) throw bad('Use a password of at least 6 characters.', { password: 'At least 6 characters.' });
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(id)) throw notFound('No such customer.');
  db.prepare('UPDATE customers SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
  db.prepare('DELETE FROM customer_sessions WHERE customer_id = ?').run(id);
}

const EARNED = { en: (n) => `You earned ${n} points.`, es: (n) => `Ganaste ${n} puntos.`, fr: (n) => `Vous avez gagné ${n} points.`, fa: (n) => `${n} امتیاز گرفتید.` };
export function earnedText(db, orderId) {
  const o = db.prepare('SELECT customer_id FROM orders WHERE id = ?').get(orderId);
  const c = o?.customer_id ? db.prepare('SELECT language FROM customers WHERE id = ?').get(o.customer_id) : null;
  const n = db.prepare("SELECT COALESCE(SUM(points), 0) AS n FROM loyalty_ledger WHERE order_id = ? AND kind = 'earn'").get(orderId).n;
  return n > 0 ? (EARNED[c?.language] || EARNED.en)(n) : '';
}

// Once a year, on the day, give a customer who has an account and told us their birthday a few points and a message.
export function runBirthdays(db) {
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
