import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../public/app/' + file, import.meta.url), 'utf8');
const strings = JSON.parse(read('strings.json'));
const core = read('core.js');
const languages = core.slice(core.indexOf('const LANGS ='), core.indexOf('const PAYMENT_METHODS ='));

function translator(language, catalog = strings) {
  return runInNewContext(languages + '\nSTRINGS = catalog; t', {
    store: { get: () => language }, catalog,
  });
}

test('search results preserve literal percent sequences in the query in every language', () => {
  const query = 'Crème %d / %@ / %2$@ / 50%';
  for (const lang of ['en', 'fr', 'es', 'fa']) {
    const t = translator(lang);
    for (const count of [0, 2]) {
      const label = t('%d results for “%@”', count, query);
      const expected = t('%d results for “%@”', count, 'QUERY').replace('QUERY', () => query);
      assert.equal(label, expected, lang);
      assert.ok(label.includes(String(count)));
    }
  }
});

test('numbered placeholders can reorder values without interpreting inserted text', () => {
  const t = translator('fr', { '%@ %d': { fr: '%2$d — %1$@' } });
  assert.equal(t('%@ %d', 'A%@B', 0), '0 — A%@B');
  assert.equal(t('Fallback %@ %d', '50%', 3), 'Fallback 50% 3');
});

function signature(text) {
  let position = 0;
  return Array.from(text.matchAll(/%(?:(\d+)\$)?([@d])/g),
    ([, number, type]) => (number ?? ++position) + type).sort();
}

test('every translated message keeps its argument numbers, types and multiplicities', () => {
  const locales = runInNewContext(languages + '\nLANGS', { store: { get: () => 'en' } });
  for (const [key, translations] of Object.entries(strings)) {
    for (const { id } of locales) {
      if (id === 'en') continue;
      const value = translations[id];
      assert.ok(value?.trim(), id + ' missing ' + key);
      assert.deepEqual(signature(value), signature(key), id + ' ' + key);
    }
  }
});
