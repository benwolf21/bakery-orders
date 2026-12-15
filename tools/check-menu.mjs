// Optional end-to-end check. Serve only the built web-demo directory on loopback.
// The demo has its own service worker. A fresh browser context isolates all data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8765/');
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname) && base.protocol === 'http:');
assert.equal(base.search + base.hash, '');
const photos = JSON.parse(readFileSync(new URL('../server/photos.json', import.meta.url), 'utf8'));
const browser = await chromium.launch({channel: 'chrome'});
try {
  const page = await browser.newPage({viewport: {width: 390, height: 844}, locale: 'en-US'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && response.url().includes('/products/')) errors.push(response.url());
  });
  await page.goto(base.href);
  await page.getByText('Front counter staff', {exact: true}).click();
  await page.waitForSelector('.tile');
  const products = await page.evaluate(() => session.boot.products.map(({name, family, image}) =>
    ({key: family || name, image})));
  const counts = new Map();
  for (const {key, image} of products) {
    assert.ok(Object.hasOwn(photos, key), key);
    assert.equal(image, photos[key], key);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const tiles = page.locator('.tile');
  const names = await tiles.locator('.tt').allTextContents();
  assert.deepEqual(names.toSorted(), Object.keys(photos).sort(), 'One tile per family');
  const decoded = await tiles.evaluateAll(async nodes => {
    // Lazy thumbnails below the fold must be requested, too.
    const images = nodes.map(node => node.querySelector('img'));
    return Promise.all(images.map(async img => {
      if (!img) return null;
      img.loading = 'eager';
      const src = img.getAttribute('src');
      try {
        await img.decode();
        return img.naturalWidth && img.naturalHeight && img.getAttribute('src') === src ? src : null;
      } catch { return null; }
    }));
  });
  for (const [index, name] of names.entries()) {
    assert.equal(decoded[index], photos[name].replace('/products/', '/products/t/'), name);
  }
  let dialogs = 0;
  for (const [index, name] of names.entries()) {
    if (counts.get(name) < 2) continue;
    await tiles.nth(index).click();
    const dialog = page.getByRole('dialog');
    const image = dialog.locator('.sizeph img');
    assert.equal(await image.getAttribute('src'), photos[name], name);
    await image.evaluate(img => img.decode());
    assert.equal(await dialog.locator('.sizeopt').count(), counts.get(name), name);
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
    dialogs++;
  }
  // Single-size items have no dialog. Check their full-size assets as well.
  const failures = await page.evaluate(async paths => {
    const failed = [];
    for (let start = 0; start < paths.length; start += 8) {
      await Promise.all(paths.slice(start, start + 8).map(async path => {
        const img = new Image();
        img.src = path;
        try { await img.decode(); } catch { failed.push(path); }
      }));
    }
    return failed;
  }, names.filter(name => counts.get(name) === 1).map(name => photos[name]));
  assert.deepEqual(failures, []);
  const search = page.getByPlaceholder('Search products…');
  for (const [query, title] of [
    ['honore 8"', 'St. Honoré, 8″'],
    ['royal 1/2 sheet', 'Royal Chocolate, ½ sheet'],
    ['royal 1/4 sheet', 'Royal Chocolate, ¼ sheet'],
    ['royal 8 X 8', 'Royal Chocolate, 8×8'],
    ['royal ۸×۸', 'Royal Chocolate, 8×8'],
    ['royal 8x8', 'Royal Chocolate, 8×8'],
  ]) {
    await search.fill(query);
    assert.equal(await tiles.count(), 1, query);
    assert.ok((await tiles.locator('.tt').innerText()).startsWith(title), query);
  }
  const price = await tiles.locator('.pr').innerText();
  await tiles.click();
  const cart = await page.locator('.sumbar').innerText();
  assert.ok(cart.includes('Royal Chocolate, 8×8') && cart.includes(price), cart);
  assert.deepEqual(errors, []);
  console.log(products.length, 'variants,', names.length, 'thumbnail and full-size pairs,', dialogs, 'size dialogs');
} finally {
  await browser.close();
}
