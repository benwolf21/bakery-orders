import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync(new URL('../public/app/core.js', import.meta.url), 'utf8');
function fixture() {
  const disk = { value: null, full: false };
  const localStorage = {
    getItem() { return disk.value; },
    setItem(key, value) { if (disk.full) throw Error('quota'); disk.value = value; },
  };
  const sent = [];
  const api = { send: async (_, path, body) => sent.push(body.client_token) };
  const code = core.slice(core.indexOf('const store ='), core.indexOf('function h('))
    + core.slice(core.indexOf('function validOutboxToken('))
    + '\n;({addToOutbox, discardOutbox, flushOutbox, ids: () => outbox.map(x => x.id).join()})';
  const queue = runInNewContext(code, {
    localStorage, window: { addEventListener() {} }, api,
    session: { me: {}, loadBoot() {} }, toast() {}, bump() {}, t: key => key,
  });
  return { disk, sent, api, ...queue, add: (id, qty = 1) => queue.addToOutbox({client_token: id, qty}, id, 'Demo', '', 100) };
}

test('storage failure leaves the draft unqueued and never sends a phantom order', async () => {
  const q = fixture();
  q.disk.full = true;
  assert.equal(q.add('a'), false);
  assert.equal(q.ids(), '');
  await q.flushOutbox();
  assert.deepEqual(q.sent, []);
  q.disk.full = false;
  assert.equal(q.add('a'), true);
  assert.equal(q.add('a'), true);
  assert.equal(q.add('a', 2), false);
  await q.flushOutbox();
  assert.deepEqual(q.sent, ['a']);
  assert.equal(q.disk.value, '[]');
});

test('an unreadable queue is never replaced with an empty one', () => {
  for (const original of ['{', '{}', '[null]']) {
    const q = fixture();
    q.disk.value = original;
    assert.equal(q.add('a'), false);
    assert.equal(q.disk.value, original);
  }
});

test('removing a sent entry preserves an order queued by another tab during the request', async () => {
  const q = fixture();
  q.add('a');
  q.api.send = async () => {
    q.disk.value = JSON.stringify([...JSON.parse(q.disk.value), {id:'b', body:{client_token:'b'}}]);
  };
  await q.flushOutbox();
  assert.equal(q.ids(), 'b');
  assert.equal(JSON.parse(q.disk.value)[0].id, 'b');
});

test('failed removal keeps the stored entry visible until a retry succeeds', () => {
  const q = fixture();
  q.add('a');
  q.disk.full = true;
  assert.equal(q.discardOutbox({id:'a', body:{client_token:'a', qty:1}}), false);
  assert.equal(q.ids(), 'a');
  q.disk.full = false;
  assert.equal(q.discardOutbox({id:'a', body:{client_token:'a', qty:1}}), true);
  assert.equal(q.ids(), '');
});

test('duplicate or noncanonical tokens block the queue without dropping a draft', async () => {
  const entry = (id, qty) => ({id, body:{client_token:id, qty}});
  for (const entries of [
    [entry('a', 1), entry('a', 2)], [entry(' a', 1)], [entry('a  b', 1)],
    [entry('a'.repeat(81), 1)], [entry(7, 1)]
  ]) {
    const q = fixture();
    const original = JSON.stringify(entries);
    q.disk.value = original;
    await q.flushOutbox();
    assert.deepEqual(q.sent, []);
    assert.equal(q.add('new'), false);
    assert.equal(q.disk.value, original);
  }
});

test('a replacement awaiting its turn cannot be sent from an obsolete snapshot', async () => {
  const q = fixture();
  q.add('a');
  q.add('b');
  const attempted = [];
  q.api.send = async (_, path, body) => {
    attempted.push(body.client_token);
    if (body.client_token === 'a') {
      const current = JSON.parse(q.disk.value);
      current[1].body.qty = 3;
      q.disk.value = JSON.stringify(current);
    }
  };
  await q.flushOutbox();
  assert.deepEqual(attempted, ['a']);
  assert.equal(JSON.parse(q.disk.value)[0].body.qty, 3);
});

test('a late response cannot delete or annotate the replacement order', async () => {
  for (const failed of [false, true]) {
    const q = fixture();
    q.add('a');
    const replacement = JSON.stringify([{id:'a', body:{client_token:'a', qty:5}}]);
    q.api.send = async () => {
      q.disk.value = replacement;
      if (failed) throw Object.assign(Error('Previous draft rejected'), {status:400});
    };
    await q.flushOutbox();
    assert.equal(q.disk.value, replacement);
    assert.equal(q.ids(), 'a');
  }
});

test('stale Remove and mismatched insert preserve the current waiting list', () => {
  const q = fixture();
  assert.ok(q.add('a', 3));
  const original = q.disk.value;
  assert.equal(q.discardOutbox({id:'a', body:{client_token:'a', qty:1}}), false);
  assert.equal(q.addToOutbox({client_token:'c'}, 'b'), false);
  assert.equal(q.add(' b'), false);
  assert.equal(q.disk.value, original);
});
