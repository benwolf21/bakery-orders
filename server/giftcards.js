import { randomBytes } from 'node:crypto';
import { getSettings } from './db.js';
import { bad, conflict, notFound, clean, localNow, money } from './util.js';
import { addPayment, getOrder, writeAudit } from './orders.js';

// Gift cards are a record kept by the bakery: a code, a balance and a log. No money moves through the app.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I, so a code read aloud is not mistaken
const MIN = 500, MAX = 50_000;
const now = (db) => localNow(getSettings(db).timezone);

export const normalizeCode = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^GC/, '');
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

export function issueGiftCard(db, actor, input) {
  const amount = Number(input.amount_cents);
  if (!Number.isInteger(amount) || amount < MIN || amount > MAX) throw bad(`A gift card is between ${money(MIN)} and ${money(MAX)}.`, { amount_cents: `Choose ${money(MIN)} to ${money(MAX)}.` });
  const code = newCode(db);
  const at = now(db);
  const id = Number(db.prepare('INSERT INTO gift_cards(code, initial_cents, balance_cents, buyer_name, note, created_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)').run(code, amount, amount, clean(input.buyer_name, 120), clean(input.note, 200), at).lastInsertRowid);
  db.prepare('INSERT INTO gift_card_log(card_id, delta_cents, order_id, note, by_name, at) VALUES (?, ?, NULL, ?, ?, ?)').run(id, amount, 'Sold', actor.name, at);
  writeAudit(db, actor, null, 'giftcard.issued', `${display(code)} for ${money(amount)}`);
  return view(db, db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(id), true);
}

export function findGiftCard(db, code) {
  const raw = normalizeCode(code);
  const row = raw.length === 8 ? db.prepare('SELECT * FROM gift_cards WHERE code = ?').get(raw) : null;
  if (!row) throw notFound('No gift card has that code. Check it and try again.');
  return view(db, row, true);
}

export function listGiftCards(db) {
  return db.prepare('SELECT * FROM gift_cards ORDER BY id DESC LIMIT 200').all().map((r) => view(db, r));
}

// Takes money off the card and puts it on the order as a "Gift card" payment. Everything is checked before anything is written.
export function redeemGiftCard(db, actor, code, orderId, wanted) {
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

export function setGiftCardActive(db, actor, code, active) {
  const raw = normalizeCode(code);
  const card = raw.length === 8 ? db.prepare('SELECT * FROM gift_cards WHERE code = ?').get(raw) : null;
  if (!card) throw notFound('No gift card has that code.');
  db.prepare('UPDATE gift_cards SET active = ? WHERE id = ?').run(active ? 1 : 0, card.id);
  writeAudit(db, actor, null, active ? 'giftcard.on' : 'giftcard.off', display(card.code));
  return view(db, db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(card.id), true);
}
