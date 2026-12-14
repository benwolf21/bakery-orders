import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getSettings, openDb } from '../server/db.js';
import { seedIfEmpty } from '../server/seed.js';
import { createOrder } from '../server/orders.js';
import { productionList } from '../server/production.js';
import { addDays, localDate, localNow } from '../server/util.js';

test('the Swift production screen decodes a mixed batch with and without customer flags', t => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  seedIfEmpty(db, { demoPasswords: true });
  const settings = getSettings(db);
  let day = addDays(localDate(localNow(settings.timezone)), 3);
  while (settings.closed_weekdays.includes(new Date(day + 'T12:00Z').getUTCDay())) day = addDays(day, 1);
  const actor = db.prepare("SELECT * FROM employees WHERE username = 'counter1'").get();
  const product = db.prepare("SELECT id FROM products WHERE name = 'Baguette (Regular)'").get();
  const examples = [
    ['Example A', '', 'sesame'],
    ['Example B', 'Collecte à la porte', ''],
    ['Example C', '', ''],
  ];
  for (const [i, [name, notes, allergens]] of examples.entries()) {
    const { order } = createOrder(db, actor, {
      customer_name: name, customer_phone: '310555010' + i, pickup_at: day + 'T10:' + ['00', '15', '30'][i],
      client_token: 'production-fixture-' + i, payment_status: 'unpaid',
      items: [{ product_id: product.id, qty: 1 }],
    });
    db.prepare('UPDATE customers SET notes=?, allergens=? WHERE id=?').run(notes, allergens, order.customer_id);
  }
  const response = productionList(db, day, 'bread');
  const orders = response.sections[0].lines[0].orders;
  assert.deepEqual(orders.map(o => o.customer_flags), [
    { notes: '', allergens: ['sesame'] }, { notes: 'Collecte à la porte', allergens: [] }, null,
  ]);

  const dir = mkdtempSync(join(tmpdir(), 'production-model-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const executable = join(dir, 'decode');
  try {
    execFileSync('swiftc', ['ios/Sources/Staff/StaffModels.swift', 'test/production/main.swift', '-o', executable],
      { cwd: fileURLToPath(new URL('../', import.meta.url)) });
  } catch (error) {
    if (error.code === 'ENOENT' && process.platform !== 'darwin') return t.skip('Swift compiler unavailable');
    throw error;
  }
  const decoded = execFileSync(executable, { input: JSON.stringify(response), encoding: 'utf8' });
  assert.deepEqual(JSON.parse(decoded), examples);

  // A malformed flag must not silently become an empty array.
  delete orders[0].customer_flags.allergens;
  assert.throws(() => execFileSync(executable, {
    input: JSON.stringify(response), encoding: 'utf8', stdio: 'pipe',
  }), error => error.status === 1 && error.stderr.includes('allergens'));
});
