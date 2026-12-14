// Builds the browser demo into web-demo/: the server runs in a service worker, SQLite in WebAssembly.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'web-demo');

execFileSync(process.execPath, [join(root, 'tools/bundle-server-for-phone.mjs')], { stdio: 'inherit' });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'web'), out, { recursive: true });
cpSync(join(root, 'ios/DemoAssets/demo-engine.js'), join(out, 'demo-engine.js'));
cpSync(join(root, 'public/app'), join(out, 'app'), { recursive: true });
cpSync(join(root, 'public/products'), join(out, 'products'), { recursive: true });

const guard = `<script>if (!navigator.serviceWorker || !navigator.serviceWorker.controller) location.replace('./');</script>\n`;
const app = readFileSync(join(root, 'public/app/index.html'), 'utf8').replace('<head>\n', '<head>\n' + guard);
writeFileSync(join(out, 'app.html'), app);
writeFileSync(join(out, '.nojekyll'), '');
console.log(`web demo built in ${out}`);
