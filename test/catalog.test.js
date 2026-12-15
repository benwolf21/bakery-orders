import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { openDb } from '../server/db.js';
import { seedIfEmpty, applyRenames, applyExtras, applyCafeAddOns, applyMenuAdditions, applyPhotoFixes, applyPhotos } from '../server/seed.js';

function catalog(t) {
  const db = openDb(':memory:');
  t.after(() => db.close());
  seedIfEmpty(db, { demoPasswords: true });
  for (const update of [applyRenames, applyExtras, applyCafeAddOns, applyMenuAdditions, applyPhotoFixes]) update(db);
  return db;
}

test('every active menu variant has a JPEG and a thumbnail, one pair per family', t => {
  const db = catalog(t);
  applyPhotos(db);
  const rows = db.prepare('SELECT family, name, image FROM products WHERE active = 1').all();
  const files = new Map();
  const map = JSON.parse(readFileSync(new URL('../server/photos.json', import.meta.url), 'utf8'));
  const hashes = new Map();
  assert.ok(rows.length > 0);
  for (const {family, name, image} of rows) {
    assert.match(image, /^\/products\/menu-[a-z0-9-]+\.jpg$/, name);
    assert.equal(image, map[family || name], name);
    assert.equal(files.get(image) ?? (family || name), family || name);
    if (files.has(image)) continue;
    files.set(image, family || name);
    for (const path of [image, image.replace('/products/', '/products/t/')]) {
      const data = readFileSync(new URL('../public' + path, import.meta.url));
      const digest = createHash('sha256').update(data).digest('hex');
      assert.ok(!hashes.has(digest), path + ' duplicates ' + hashes.get(digest));
      hashes.set(digest, path);
      assert.equal(data.readUInt16BE(0), 0xffd8, path);
      assert.equal(data.readUInt16BE(data.length - 2), 0xffd9, path);
    }
  }
  assert.equal(files.size, new Set(rows.map(p => p.family || p.name)).size);
  assert.deepEqual([...files.values()].sort(), Object.keys(map).sort());
  const expected = [...files.keys()].map(path => path.split('/').at(-1)).sort();
  for (const dir of ['products/', 'products/t/']) {
    const entries = readdirSync(new URL('../public/' + dir, import.meta.url));
    assert.deepEqual(entries.filter(file => file.startsWith('menu-')).sort(), expected, dir);
  }
  const credits = readFileSync(new URL('../CREDITS.md', import.meta.url), 'utf8');
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(credits.includes('All ' + files.size + ' images in [the current product map]'));
  assert.ok(readme.includes(files.size + ' AI-generated illustrations for ' + rows.length + ' menu variants'));
});

test('refresh legacy defaults without replacing custom artwork', t => {
  const db = catalog(t);
  db.exec("UPDATE products SET image = '/products/croissant.jpg' WHERE family = 'Croissant'");
  const first = db.prepare('SELECT id FROM products WHERE family = ? LIMIT 1').get('Croissant');
  db.prepare('UPDATE products SET image = ? WHERE id = ?').run('/custom/photo.jpg', first.id);
  applyPhotos(db);
  applyPhotos(db);
  assert.equal(db.prepare('SELECT image FROM products WHERE id = ?').get(first.id).image, '/custom/photo.jpg');
  assert.ok(db.prepare("SELECT id FROM products WHERE family = 'Croissant' AND image = '/products/menu-croissant.jpg'").get());
});
