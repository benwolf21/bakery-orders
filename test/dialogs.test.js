import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = ['ui', 'cards'].map(name =>
  readFileSync(new URL('../public/app/' + name + '.js', import.meta.url), 'utf8')).join('\n');

// Run the production choice and payment handlers with a recording API stub.
function setup() {
  let dialog;
  const requests = [];
  const buttons = [];
  function h(tag, attrs, ...children) {
    const events = {};
    const element = {
      ...attrs, children, events, tag,
      addEventListener(name, handler) { events[name] = handler; },
      showModal() {}, close() {}, remove() {}, focus() {},
    };
    if (tag === 'button') buttons.push(element);
    return element;
  }
  const context = {
    window: {}, document: { addEventListener() {} }, h, t: text => text, money: String,
    $: () => ({ append(node) { dialog = node; } }),
    setInterval() {},
    api: { send: async (...args) => requests.push(args) },
    PAYMENT_METHODS: ['Cash'], toast() {},
  };
  const handlers = runInNewContext(source + '\n;({OrderActions, ask, choose, confirmDanger})', context);
  return {
    ...handlers, requests, buttons,
    pay: () => handlers.OrderActions.pay({id: 7, balance_cents: 425}, () => {}),
    dismiss: () => dialog.events.mousedown({target:dialog, preventDefault() {}}),
  };
}

test('Cancel in the payment picker never submits a payment', async () => {
  const ui = setup();
  const done = ui.pay();
  ui.buttons.find(button => button.children[0] === 'Cancel').onclick();
  await done;
  assert.deepEqual(ui.requests, []);
});

test('explicit payment selection sends the right method once', async () => {
  const ui = setup();
  const done = ui.pay();
  ui.buttons.find(button => button.children[0] === 'Cash').onclick();
  await done;
  assert.equal(ui.requests.length, 1);
  const [verb, path, body] = ui.requests[0];
  assert.equal(verb, 'POST');
  assert.equal(path, '/api/orders/7/payments');
  assert.equal(body.method, 'Cash');
  assert.equal(body.amount_cents, 425);
});

test('Keep the order preserves an explicit false value', async () => {
  const ui = setup();
  const done = ui.confirmDanger('Confirm?', 'Test');
  ui.buttons.find(button => button.children[0] === 'Keep the order').onclick();
  assert.equal(await done, false);
});

test('backdrop dismissal settles a text prompt without saving input', async () => {
  const ui = setup();
  const answer = ui.ask('Test', {value:'Draft'});
  ui.dismiss();
  assert.equal(await Promise.race([answer, new Promise(resolve => setImmediate(() => resolve('still pending')))]), null);
});

test('localized cancel labels never replace an explicit null result', async () => {
  const ui = setup();
  const done = ui.choose('Mode de paiement', [{ label: 'Annuler', value: null, cancel: true }]);
  ui.buttons[0].onclick();
  assert.equal(await done, null);
});

test('dismissing the payment picker never submits the outstanding balance', async () => {
  const ui = setup();
  const done = ui.pay();
  ui.dismiss();
  await done;
  assert.deepEqual(ui.requests, []);
});
