import { createHmac, timingSafeEqual } from 'node:crypto';
import { getSettings } from './db.js';
import { AppError, bad, conflict, localNow } from './util.js';
import { addPayment, getOrder } from './orders.js';
import { onlineEmployee } from './online.js';
import { businessOf } from './business.js';

// Online card payment. Three modes, set in settings.online.pay_now:
//   off    : the app only offers "pay when you pick up" (default; nothing can be charged)
//   test   : records a payment marked "test" so the whole flow can be tried. It moves no money.
//   stripe : creates a Stripe Checkout page (needs STRIPE_SECRET_KEY) and records the payment when Stripe's webhook confirms it.
// The stripe mode is written to Stripe's documented API but has not been run against a real Stripe account yet.
export const payMode = (db) => getSettings(db).online?.pay_now || 'off';

function amountToPay(order, wanted) {
  const owed = order.balance_cents;
  if (owed <= 0) throw conflict('This order is already paid.');
  const n = wanted == null ? owed : Number(wanted);
  if (!Number.isInteger(n) || n < 100 || n > owed) throw bad(`Enter an amount between $1.00 and the balance.`, { amount_cents: 'Enter an amount up to the balance.' });
  return n;
}

export async function startPayment(db, order, wanted, { fetchImpl = fetch, env = process.env, returnUrl = '' } = {}) {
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
export function verifyStripeSignature(rawBody, header, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  const parts = Object.fromEntries(String(header || '').split(',').map((p) => p.split('=')));
  if (!parts.t || !parts.v1 || !secret) return false;
  if (Math.abs(nowSeconds - Number(parts.t)) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(parts.v1);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function recordStripeEvent(db, event) {
  if (event?.type !== 'checkout.session.completed') return null;
  const session = event.data?.object;
  const row = db.prepare("SELECT * FROM online_payments WHERE provider = 'stripe' AND reference = ?").get(session?.id);
  if (!row || row.status === 'paid' || session.payment_status !== 'paid') return null;
  db.prepare("UPDATE online_payments SET status = 'paid' WHERE id = ?").run(row.id);
  const order = getOrder(db, row.order_id);
  if (!order || order.balance_cents <= 0) return null;
  return addPayment(db, onlineEmployee(db), row.order_id, { amount_cents: Math.min(row.amount_cents, order.balance_cents), method: 'Card (online)', note: 'Paid in the app' });
}
