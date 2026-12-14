import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../server/db.js';
import { seedIfEmpty } from '../server/seed.js';
import { backupNow, restoreBackup } from '../server/backup.js';
import { writeFileSync } from 'node:fs';

test('a backup is a complete copy that opens, and only the newest ones are kept', () => {
  const db = openDb(':memory:');
  seedIfEmpty(db, { demoPasswords: true });
  const dir = mkdtempSync(join(tmpdir(), 'bakery-backup-'));
  for (let h = 0; h < 5; h++) backupNow(db, dir, 3, new Date(Date.UTC(2026, 10, 3, h)));
  assert.deepEqual(readdirSync(dir).sort(), ['2026-11-03-02.sqlite', '2026-11-03-03.sqlite', '2026-11-03-04.sqlite']);
  const copy = new DatabaseSync(join(dir, '2026-11-03-04.sqlite'));
  const n = (d) => d.prepare('SELECT COUNT(*) AS n FROM products').get().n;
  assert.equal(n(copy), n(db));
});

test('daily copies are kept for 30 days even when the every-few-hours copies are pruned', () => {
  const db = openDb(':memory:');
  seedIfEmpty(db, { demoPasswords: true });
  const dir = mkdtempSync(join(tmpdir(), 'bakery-backup-'));
  for (let d = 1; d <= 6; d++) for (const h of [3, 15]) backupNow(db, dir, 2, new Date(Date.UTC(2026, 10, d, h)), 4);
  const files = readdirSync(dir).sort();
  // newest 2 copies plus the last copy of the newest 4 days
  assert.deepEqual(files, ['2026-11-03-15.sqlite', '2026-11-04-15.sqlite', '2026-11-05-15.sqlite', '2026-11-06-03.sqlite', '2026-11-06-15.sqlite']);
});

test('restore: a backup puts yesterday back, the current database is set aside, and a damaged file is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bakery-restore-'));
  const live = join(dir, 'bakery.sqlite');
  const db = openDb(live);
  seedIfEmpty(db, { demoPasswords: true });
  const before = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
  const file = backupNow(db, join(dir, 'backups'), 30, new Date(Date.UTC(2026, 10, 3, 4)));
  db.prepare("UPDATE products SET name = 'Oops' WHERE name = 'Baguette (Regular)'").run(); // a mistake after the backup
  db.close();
  const r = restoreBackup(file, live, new Date(Date.UTC(2026, 10, 4, 9)));
  assert.match(r.setAside, /before-restore-2026-11-04-09-00-00$/);
  const back = new DatabaseSync(live);
  assert.equal(back.prepare('SELECT COUNT(*) AS n FROM products').get().n, before);
  assert.ok(back.prepare("SELECT 1 FROM products WHERE name = 'Baguette (Regular)'").get(), 'yesterday is back');
  back.close();
  const aside = new DatabaseSync(r.setAside);
  assert.ok(aside.prepare("SELECT 1 FROM products WHERE name = 'Oops'").get(), 'the current copy was kept');
  aside.close();
  const bad = join(dir, 'bad.sqlite'); writeFileSync(bad, 'not a database');
  assert.throws(() => restoreBackup(bad, live));
  assert.throws(() => restoreBackup(join(dir, 'missing.sqlite'), live), /No such backup/);
});

function temporaryLedger(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bakery-recovery-'));
  const db = new DatabaseSync(':memory:');
  t.after(() => { db.close(); rmSync(dir, { recursive:true, force:true }); });
  db.exec('CREATE TABLE orders(id INTEGER PRIMARY KEY); INSERT INTO orders VALUES(1)');
  return {dir, db, now:new Date('2026-11-03T04:00:00Z')};
}

test('a failed repeat backup preserves the previous snapshot for that hour', t => {
  const {dir, db, now} = temporaryLedger(t);
  const file = backupNow(db, dir, 3, now);
  const before = readFileSync(file);
  db.exec('BEGIN');
  assert.throws(() => backupNow(db, dir, 3, now), /transaction/i);
  db.exec('ROLLBACK');
  assert.deepEqual(readFileSync(file), before);
  assert.deepEqual(readdirSync(dir), ['2026-11-03-04.sqlite']);
  db.exec('INSERT INTO orders VALUES(2)');
  assert.equal(backupNow(db, dir, 3, now), file);
  const copy = new DatabaseSync(file);
  try { assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 2); }
  finally { copy.close(); }
});

test('repeating a restore in the same second cannot overwrite a recovery file', t => {
  const {dir, db, now} = temporaryLedger(t);
  const backup = backupNow(db, dir, 3, now);
  const live = join(dir, 'current.sqlite');
  const earlier = new DatabaseSync(live);
  earlier.exec('CREATE TABLE orders(id INTEGER PRIMARY KEY); INSERT INTO orders VALUES(7)');
  earlier.close();
  const saved = restoreBackup(backup, live, now).setAside;
  const before = readFileSync(saved);
  assert.throws(() => restoreBackup(backup, live, now), {code:'EEXIST'});
  assert.deepEqual(readFileSync(saved), before);
  assert.deepEqual(readFileSync(live), readFileSync(backup));
});

test('restore stops before discarding a pending write-ahead log', t => {
  const {dir, db, now} = temporaryLedger(t);
  const backup = backupNow(db, dir, 3, now);
  const live = join(dir, 'current.sqlite');
  writeFileSync(live, 'previous data');
  writeFileSync(live + '-wal', 'pending changes');
  assert.throws(() => restoreBackup(backup, live, now), /write-ahead log/i);
  assert.equal(readFileSync(live, 'utf8'), 'previous data');
  assert.equal(readFileSync(live + '-wal', 'utf8'), 'pending changes');
});
