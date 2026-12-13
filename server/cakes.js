import { getSettings } from './db.js';
import { AppError, bad, conflict, forbidden, notFound, clean, cleanBlock, isIsoMinute, localNow, money } from './util.js';
import { createOrder, writeAudit } from './orders.js';
import { hasCap } from './auth.js';
import { notifyCustomer, customerForOrder, phoneKey } from './customers.js';
import { businessOf } from './business.js';

const KINDS = ['custom', 'wedding', 'event', 'catering'];
const parseJson = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const now = (db) => localNow(getSettings(db).timezone);

export function publicRequest(row) {
  if (!row) return null;
  return { ...row, photos: parseJson(row.photos, []) };
}

export function createCakeRequest(db, input, customer = null) {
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

export function addRequestPhoto(db, id, file) {
  const row = db.prepare('SELECT photos FROM cake_requests WHERE id = ?').get(id);
  const photos = parseJson(row.photos, []);
  photos.push(file);
  db.prepare('UPDATE cake_requests SET photos = ? WHERE id = ?').run(JSON.stringify(photos), id);
}

export function getRequest(db, id) {
  return publicRequest(db.prepare('SELECT * FROM cake_requests WHERE id = ?').get(id));
}

export function listRequests(db, { status, customerId } = {}) {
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

export function quoteRequest(db, actor, id, input) {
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

export function declineRequest(db, actor, id, note) {
  const row = db.prepare('SELECT * FROM cake_requests WHERE id = ?').get(id);
  if (!row) throw notFound('No such request.');
  if (['converted', 'declined'].includes(row.status)) throw conflict('That request is already closed.');
  db.prepare("UPDATE cake_requests SET status = 'declined', staff_note = ?, updated_at = ? WHERE id = ?").run(cleanBlock(note, 500) || row.staff_note, now(db), id);
  writeAudit(db, actor, null, 'cake_request.declined', row.name);
  if (row.customer_id && actor) notifyCustomer(db, row.customer_id, 'declined', { note: cleanBlock(note, 200) });
  return getRequest(db, id);
}

// Turns an accepted quote into a real order the cake section sees, with the request's pictures attached.
export function acceptRequest(db, actor, id, { by = 'customer' } = {}) {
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
