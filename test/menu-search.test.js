import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { openDb } from '../server/db.js';
import * as seed from '../server/seed.js';

const source = readFileSync(new URL('../public/app/neworder.js', import.meta.url), 'utf8');
const search = runInNewContext(source + '\n;menuSearch', {});

test('typed sizes find exactly the same product IDs and prices as printed sizes', t => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  seed.seedIfEmpty(db, {demoPasswords: true});
  for (const step of ['applyRenames', 'applyExtras', 'applyCafeAddOns', 'applyMenuAdditions']) seed[step](db);
  const rows = db.prepare('SELECT id, name, family, category, price_cents FROM products WHERE active=1').all();
  const original = JSON.stringify(rows);
  for (const [printed, aliases] of [
    ['8×8', ['8x8', '8 X 8', '۸×۸', '٨ x ٨']],
    ['6×6', ['6x6', '۶ x ۶']],
    ['¼ sheet', ['1/4 sheet', '1⁄4 sheet', '۱/۴ sheet']],
    ['½ sheet', ['1/2 sheet', '1 / 2 sheet', '١/٢ sheet']],
    ['8″', ['8"', '8”', '۸″']],
  ]) {
    const expected = rows.filter(p => p.name.includes(printed));
    assert.ok(expected.length, printed);
    for (const alias of aliases) assert.deepEqual(search(rows, 'All', alias), expected, alias);
  }
  assert.equal(JSON.stringify(rows), original);
});

test('search respects category, punctuation, accents and whitespace', () => {
  const cake = {name:'St. Honoré, 8″', family:'St. Honoré', category:'Cakes'};
  const tart = {...cake, category:'Tarts'};
  const rows = [cake, tart];
  assert.deepEqual(search(rows, 'Cakes', '  8"\tHONORE\u0301  '), [cake]);
  assert.deepEqual(search(rows, 'All', '   '), rows);
  for (const text of ['6x6', '8x8', '1/4', '%', '_', '.*', '8/8']) {
    assert.deepEqual(search(rows, 'All', text), [], text);
  }
});
