// Serve the built web-demo directory on loopback, then run node tools/check-pickup.mjs.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8765/');
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname) && base.protocol === 'http:');
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const width of [375, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 812 }, locale: 'en-US' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.goto(base.href);
    await page.getByText('Front counter staff', { exact: true }).click();
    await page.locator('.tile').filter({ hasText: 'Baguette (Regular)' }).first().click();
    await page.locator('.sumbar button').click();
    await page.locator('input[placeholder^=Name]').fill('Sample Guest');
    await page.locator('input[type=tel]').first().fill('5550109988');
    const date = page.locator('input[type=date]');
    const time = page.locator('select.sel').first();
    const confirm = page.getByRole('button', { name: 'Confirm order' });
    const day = i => page.locator('.qchip').nth(i).click();
    await day(2);
    await time.selectOption({ index: 2 });

    // Capture the request before it reaches even the fictional order database.
    await page.evaluate(() => {
      window.sent = [];
      api.send = async (method, path, body) => {
        window.sent.push({ method, path, body });
        throw new ApiError(400, 'Test intercepted order');
      };
    });
    const requests = () => page.evaluate(() => window.sent);
    await date.fill('');
    await date.press('Tab');
    await confirm.click();
    await page.waitForFunction(() => window.sent.length || document.querySelector('.note-err:not(.items-err)'));
    assert.deepEqual(await requests(), []);
    assert.equal(await time.inputValue(), '');
    assert.ok(await time.isDisabled());
    assert.equal(await page.locator('.qchip.on').count(), 0);
    assert.match(await page.locator('.note-err:not(.items-err)').innerText(), /pickup date and time/);

    // Hold the duplicate lookup open while the cashier changes the date.
    await day(3);
    const restore = await date.inputValue();
    assert.equal(await time.inputValue(), '');
    await time.selectOption({ index: 1 });
    await page.evaluate(() => {
      const get = api.get.bind(api);
      api.get = path => path.includes('&status=open,ready')
        ? new Promise(resolve => { window.release = () => { api.get = get; resolve({ orders: [] }); }; })
        : get(path);
    });
    await confirm.click();
    await page.waitForFunction(() => !!window.release);
    await date.fill('');
    await page.evaluate(() => window.release());
    await page.waitForFunction(() => window.sent.length || !document.querySelector('button.black.big:disabled'));
    assert.deepEqual(await requests(), []);

    await date.fill(restore);
    await confirm.click();
    assert.equal(await time.inputValue(), '');
    assert.deepEqual(await requests(), []);
    await time.selectOption({ index: 3 });
    const expected = restore + 'T' + await time.inputValue();
    await confirm.click();
    await page.waitForFunction(() => window.sent.length);
    const sent = await requests();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].method, 'POST');
    assert.equal(sent[0].path, '/api/orders');
    assert.equal(sent[0].body.pickup_at, expected);
    assert.equal(sent[0].body.customer_name, 'Sample Guest');
    assert.equal(sent[0].body.items.length, 1);
    assert.equal(sent[0].body.items[0].qty, 1);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(width, 'passed clear, pending lookup, date-only and corrected pickup');
  }
} finally { await browser.close(); }
