import { getSettings } from './db.js';
import { localNow, addDays } from './util.js';
import { createOrder } from './orders.js';
import { registerCustomer, adjustPoints } from './customers.js';
import { saveStanding, generateStanding } from './standing.js';
import { createCakeRequest, quoteRequest } from './cakes.js';
import { saveInventoryItem } from './inventory.js';

export const DEMO_CUSTOMER_PHONE = '310-555-0100';

// Practice-mode data for the new features: one customer who already has an account and points, a standing order, a priced cake request and some stock.
// It makes only made-up people and never runs on the real data.
export function seedDemoExtras(db) {
  if (db.prepare('SELECT 1 FROM customers WHERE phone_key = ?').get('3105550100')) return;
  const settings = getSettings(db);
  const now = localNow(settings.timezone);
  const person = (username) => { const r = db.prepare('SELECT * FROM employees WHERE username = ?').get(username); return r && { id: r.id, name: r.name, role: r.role, department_id: r.department_id }; };
  const counter = person('counter1'), manager = person('manager');
  if (!counter) return;
  const product = (name) => db.prepare('SELECT id FROM products WHERE name = ?').get(name)?.id;
  const openDay = (offset) => { let day = addDays(now.slice(0, 10), offset); while (settings.closed_weekdays.includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, 1); return day; };

  const me = registerCustomer(db, { name: 'Demo Customer', phone: DEMO_CUSTOMER_PHONE, password: 'demo1234', language: 'en' });
  adjustPoints(db, me.id, 230, 'Welcome to the demo', counter);
  db.prepare('UPDATE customers SET allergens = ?, address = ? WHERE id = ?').run('sesame', '123 Sample St, Springfield', me.id);

  try {
    createOrder(db, counter, { client_token: 'demo-customer-order', customer_name: 'Demo Customer', customer_phone: DEMO_CUSTOMER_PHONE, pickup_at: `${openDay(1)}T09:30`,
      items: [{ product_id: product('Croissant, Regular'), qty: 4 }, { product_id: product('Baguette (Regular)'), qty: 2 }], payment_status: 'unpaid', source: 'app' });
  } catch { /* the sample day may be closed or the item renamed: the demo still works without it */ }

  try {
    createOrder(db, counter, { client_token: 'demo-delivery-order', customer_name: 'Hannah W. (sample delivery)', customer_phone: '310-555-0166', pickup_at: `${openDay(1)}T11:30`, delivery_address: '456 Sample Ave, Springfield', delivery_fee_cents: 1200,
      items: [{ product_id: product('Mixed Fruit Tart, 8″'), qty: 2 }, { product_id: product('Brioche Loaf, Regular'), qty: 2 }], payment_status: 'paid', payment_method: 'Card' });
  } catch { /* optional */ }

  if (manager) {
    try {
      const id = createCakeRequest(db, { kind: 'custom', name: 'Demo Customer', phone: DEMO_CUSTOMER_PHONE, needed_at: `${openDay(9)}T15:00`, occasion: 'Birthday', servings: 20, flavor: 'Chocolate', filling: 'Raspberry', theme: 'Blue and gold, a soccer ball', inscription: 'Happy Birthday Eli', allergies: 'No sesame' }, { id: me.id, name: 'Demo Customer', phone: DEMO_CUSTOMER_PHONE });
      quoteRequest(db, manager, id, { quote_cents: 18500, person_id: manager.id, staff_note: 'Fondant soccer ball on top.' });
      createCakeRequest(db, { kind: 'wedding', name: 'Hila and Dan (sample)', phone: '310-555-0188', needed_at: `${openDay(40)}T17:00`, servings: 120, tiers: 3, theme: 'Naked cake with fresh flowers', notes: 'Tasting before the wedding please.' });
    } catch { /* optional */ }
  }

  try {
    saveStanding(db, counter, null, { customer_name: 'Café Lumière (sample)', customer_phone: '310-555-0177', weekdays: [0, 1, 2, 3, 4, 5], pickup_time: '07:30', items: [{ product_id: product('Baguette (Regular)'), qty: 20 }, { product_id: product('Country Sourdough Loaf'), qty: 6 }], notes: 'Back door' });
    generateStanding(db, { days: 7 });
  } catch { /* optional */ }

  for (const [name, unit, section, onHand, low] of [['Butter', 'lb', 'Bread', 60, 25], ['Flour', 'bag', 'Bread', 14, 6], ['Eggs', 'flat', 'Kitchen', 3, 4], ['Cake boxes 9in', 'each', 'Cakes', 40, 20]]) saveInventoryItem(db, counter, null, { name, unit, section, on_hand: onHand, low_at: low });
}
