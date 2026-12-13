#!/usr/bin/env node
// Usage: node tools/restore-backup.mjs data/backups/2026-11-06-00.sqlite [data/bakery.sqlite]
// Stop the server first. The current database is copied aside, never deleted.
import { restoreBackup } from '../server/backup.js';

const [backup, target = 'data/bakery.sqlite'] = process.argv.slice(2);
if (!backup) { console.error('Say which backup to restore, for example: node tools/restore-backup.mjs data/backups/2026-11-06-00.sqlite'); process.exit(1); }
try {
  const r = restoreBackup(backup, target);
  console.log(`Restored ${r.restored} to ${target}.`);
  if (r.setAside) console.log(`Your previous database was kept as ${r.setAside}.`);
  console.log('Start the server again.');
} catch (e) { console.error(e.message); process.exit(1); }
