import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const source = html.match(/<script>([\s\S]*?)<\/script>/)[1];

async function launch(search, saved = null, supported = true) {
  const fields = { title: {}, note: {}, spin: {} };
  const document = { getElementById: key => fields[key], documentElement: {} };
  const navigator = supported ? { serviceWorker: { controller: {}, register: async () => ({}) } } : {};
  let target;
  const location = { search, replace: value => { target = value; } };
  const localStorage = {
    getItem(key) { assert.equal(key, 'language'); return saved; },
    setItem(key, value) { assert.equal(key, 'language'); saved = value; },
  };
  await runInNewContext(source, { location, navigator, document, URLSearchParams, localStorage });
  return { saved, target, fields, document };
}

test('French portfolio opens the demo in French on a first visit', async () => {
  const start = await launch('?lang=fr');
  assert.equal(start.saved, '"fr"');
  assert.equal(start.document.documentElement.lang, 'fr');
  assert.equal(start.target, 'app.html');
  assert.match(start.fields.title.textContent, /Ouverture/);
});

test('existing language choices take precedence and arbitrary parameters are ignored', async () => {
  for (const saved of ['"en"', '"es"', '"fa"', '"fr"']) {
    assert.equal((await launch('?lang=fr', saved)).saved, saved);
  }
  for (const query of ['', '?lang=other', '?lang=france']) {
    assert.equal((await launch(query)).saved, null);
  }
});

test('unsupported browser shows French guidance without saving a setting', async () => {
  const { fields, saved, target } = await launch('?lang=fr', null, false);
  assert.equal(saved, null);
  assert.equal(target, undefined);
  assert.match(fields.note.textContent, /Ouvrez/);
  assert.equal(fields.spin.hidden, true);
});
