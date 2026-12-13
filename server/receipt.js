import { getOrder } from './orders.js';
import { businessOf } from './business.js';
import { notFound, money } from './util.js';

const pad = (left, right, width = 38) => `${left}${' '.repeat(Math.max(1, width - left.length - right.length))}${right}`;
const when = (iso) => String(iso || '').replace('T', ' ').slice(0, 16);

// A plain-text receipt the person can save or share as a file. Nothing is sent anywhere from here.
export function receiptText(db, orderId) {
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
