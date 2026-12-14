// Rebuild in a disposable directory so a failed test cannot overwrite either catalog.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('the translation generator reproduces both platform catalogs', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'bakery-catalog-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const paths = ['public/app/strings.json', 'ios/Sources/Strings.swift'];
  for (const path of paths) mkdirSync(dirname(join(cwd, path)), { recursive: true });
  try {
    execFileSync('python3', [join(root, 'tools/make-strings.py')], { cwd });
  } catch (error) {
    if (error.code === 'ENOENT' && !process.env.CI) return t.skip('Catalog generation needs python3');
    throw error;
  }
  for (const path of paths) {
    await t.test(path, () => {
      const saved = readFileSync(join(root, path), 'utf8');
      const built = readFileSync(join(cwd, path), 'utf8');
      // Compare entries first to identify the failing phrase in CI.
      if (path.endsWith('.json')) {
        const a = JSON.parse(saved), b = JSON.parse(built);
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
          assert.deepEqual(b[key], a[key], key);
        }
      } else {
        const actual = built.split('\n');
        saved.split('\n').forEach((line, i) => assert.equal(actual[i], line, 'Swift line ' + (i + 1)));
      }
      assert.ok(saved === built, 'Formatting or key order changed in ' + path);
    });
  }
});
