import { constants, mkdtempSync, renameSync, statSync, mkdirSync, readdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join, resolve } from 'node:path';

const stamp = (d = new Date()) => d.toISOString().slice(0, 13).replace('T', '-');

// Keeps the newest `keep` copies (taken every few hours) and also the last copy of each of the newest `days` days.
export function backupNow(db, dir, keep = 30, now = new Date(), days = 30) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${stamp(now)}.sqlite`);
  // A restart can trigger a second backup in the same hour. Keep the
  // previous copy available until SQLite has completed the replacement.
  const stage = mkdtempSync(join(dir, '.backup-'));
  try {
    const snapshot = join(stage, 'snapshot.sqlite');
    db.exec(`VACUUM INTO '${snapshot.replace(/'/g, "''")}'`);
    renameSync(snapshot, file);
  } finally { rmSync(stage, {recursive:true, force:true}); }
  const old = readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d-\d\d\.sqlite$/.test(f)).sort();
  const keepers = new Set(old.slice(Math.max(0, old.length - keep)));
  const lastOfDay = new Map();
  for (const f of old) lastOfDay.set(f.slice(0, 10), f);
  for (const f of [...lastOfDay.values()].slice(-days)) keepers.add(f);
  for (const f of old) if (!keepers.has(f)) rmSync(join(dir, f), { force: true });
  return file;
}

export function keepBacking(db, dir, everyMs = 3 * 3600 * 1000) {
  const run = () => { try { backupNow(db, dir); } catch (e) { console.error('Backup failed:', e.message); } };
  run();
  return setInterval(run, everyMs).unref();
}

// Puts a backup back as the live database. The current database is first set aside (never deleted) so a wrong choice can be undone.
// Stop the server before restoring.
export function restoreBackup(backupFile, target, now = new Date()) {
  if (!existsSync(backupFile)) throw new Error(`No such backup: ${backupFile}`);
  if (resolve(backupFile) === resolve(target)) throw new Error('Choose a different restore destination.');
  for (const path of [backupFile, target]) {
    if (existsSync(path + '-wal') && statSync(path + '-wal').size > 0) {
      throw new Error('A write-ahead log is present. Stop the server and verify a clean SQLite checkpoint before restoring.');
    }
  }
  const check = new DatabaseSync(backupFile, {readOnly:true});
  try {
    const ok = check.prepare('PRAGMA integrity_check').get();
    if (Object.values(ok)[0] !== 'ok') throw new Error('That backup is damaged. Pick an older one.');
    check.prepare('SELECT COUNT(*) FROM orders').get();
  } finally { check.close(); }
  let setAside = null;
  const stage = mkdtempSync(join(dirname(target), '.restore-'));
  try {
    const replacement = join(stage, 'replacement.sqlite');
    copyFileSync(backupFile, replacement);
    if (existsSync(target)) {
      setAside = `${target}.before-restore-${now.toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
      copyFileSync(target, setAside, constants.COPYFILE_EXCL);
    }
    for (const ext of ['-wal', '-shm']) rmSync(target + ext, { force: true });
    renameSync(replacement, target);
  } finally { rmSync(stage, {recursive:true, force:true}); }
  return { restored: backupFile, setAside };
}
