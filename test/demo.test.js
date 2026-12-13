import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { seedIfEmpty } from '../server/seed.js';
import { seedDemoExtras } from '../server/demo.js';
import { loginCustomer, resetCustomerFailures } from '../server/customers.js';

test('practice mode has a customer with an account, points, a priced cake request, a standing order and stock', () => {
  const db = openDb(':memory:');
  seedIfEmpty(db, { demoPasswords: true });
  seedDemoExtras(db);
  seedDemoExtras(db); // twice changes nothing
  resetCustomerFailures();
  const login = loginCustomer(db, '310-555-0100', 'demo1234');
  assert.ok(login.token);
  assert.equal(db.prepare('SELECT points FROM customers WHERE id = ?').get(login.id).points, 230);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cake_requests WHERE status = 'quoted'").get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM standing_orders').get().n, 1);
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM orders WHERE source = 'standing'").get().n > 3);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM inventory_items').get().n, 4);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM customers WHERE phone_key = ?').get('3105550100').n, 1);
});
