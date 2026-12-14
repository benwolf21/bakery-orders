import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function fixture() {
  const source = readFileSync(new URL('../public/app/orders.js', import.meta.url), 'utf8');
  const updates = [], requests = [];
  let scheduled;
  const create = runInNewContext(source + '\norderSearch', {
    setTimeout(fn) { scheduled = fn; },
    clearTimeout() { scheduled = undefined; },
  });
  const lookup = create(path => new Promise((resolve, reject) => {
    requests.push({ path, resolve, reject });
  }), (state, orders) => updates.push([state, orders]));
  return { ...lookup, requests, updates, send: () => scheduled?.() };
}

test('a failed lookup clears prior results and retry can return an empty list', async () => {
  const f = fixture();
  f.start('First');
  const first = f.send();
  f.requests[0].resolve({ orders: [1] });
  await first;
  f.start(' Crème & 25% ');
  assert.deepEqual(f.updates.at(-1), ['loading', null]);
  const second = f.send();
  assert.equal(f.requests[1].path, '/api/orders?q=Cr%C3%A8me%20%26%2025%25');
  f.requests[1].reject(new Error('offline'));
  await second;
  assert.deepEqual(f.updates.at(-1), ['failed', null]);
  f.start(' Crème & 25% ');
  const retry = f.send();
  f.requests[2].resolve({ orders: [] });
  await retry;
  assert.deepEqual(f.updates.at(-1), [null, []]);
});

test('only the newest response survives even when the same query returns', async () => {
  const f = fixture();
  const pending = ['A', 'B', 'A'].map(q => { f.start(q); return f.send(); });
  f.requests[2].resolve({ orders: [3] });
  await pending[2];
  f.requests[0].resolve({ orders: [1] });
  f.requests[1].reject(new Error('late failure'));
  await Promise.all(pending);
  assert.deepEqual(f.updates.at(-1), [null, [3]]);
  assert.equal(f.updates.length, 4);
});

test('clearing the field and leaving the screen invalidate scheduled and pending work', async () => {
  for (const stop of [f => f.start('  '), f => f.cancel()]) {
    const f = fixture();
    f.start('A');
    const first = f.send();
    f.start('B');
    stop(f);
    const before = f.updates.length;
    assert.equal(f.send(), undefined);
    f.requests[0].resolve({ orders: [1] });
    await first;
    assert.equal(f.updates.length, before);
    assert.equal(f.requests.length, 1);
  }
});

test('a missing order list cannot masquerade as zero matches', async () => {
  const f = fixture();
  f.start('A');
  const response = f.send();
  f.requests[0].resolve({});
  await response;
  assert.deepEqual(f.updates.at(-1), ['failed', null]);
});
