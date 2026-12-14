import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const router = readFileSync(new URL('../public/app/main.js', import.meta.url), 'utf8');

for (const [role, department, expected] of [
  ['cakes', 1, '#/station'], ['tarts', 2, '#/station'],
  ['bread', 3, '#/station'], ['kitchen', 4, '#/station'],
  ['counter', null, '#/new'],
]) {
  test('sign-in opens the correct view on a shared tablet for ' + role, async () => {
    let complete;
    const location = { hash: '#/new' };
    const session = {
      start() {}, me: null, boot: {}, personId: 42,
      get fixedStationId() { return this.personId ? 99 : this.me.department_id; },
    };
    const noop = () => {};
    await runInNewContext(router, {
      location, session, window: { addEventListener: noop, scrollTo: noop },
      document: { querySelectorAll: () => [] }, navigator: {},
      applyTheme: noop, store: { get: noop }, setLang: noop, lang: 'en',
      loadStrings: noop, $: noop, clear: () => ({ append: noop }),
      h: noop, spinner: noop, newOrderScreen: noop, stationsHome: noop,
      signInScreen(done) { complete = done; },
    });
    session.me = { department_id: department };
    complete();
    assert.equal(location.hash, expected);
    assert.equal(session.fixedStationId, department, 'clear the previous person');
  });
}
