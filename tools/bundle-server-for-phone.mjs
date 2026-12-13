import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shims = join(root, 'ios/DemoEngine/shims');
const alias = { 'node:crypto': 'crypto.js', 'node:fs': 'fs.js', 'node:fs/promises': 'fs-promises.js', 'node:path': 'path.js', 'node:url': 'url.js', 'node:os': 'os.js', 'node:http': 'http.js', 'node:sqlite': 'sqlite.js' };
const modules = new Map();

function load(file) {
  if (modules.has(file)) return;
  if (file.endsWith('.json')) { modules.set(file, `exports.default = ${readFileSync(file, 'utf8')};`); return; }
  let src = readFileSync(file, 'utf8');
  modules.set(file, '');
  const exported = [];
  const target = (spec) => { const path = alias[spec] ? join(shims, alias[spec]) : resolve(dirname(file), spec); load(path); return JSON.stringify(relative(root, path)); };
  src = src.replace(/^import\s+(.+?)\s+from\s+'([^']+)';?$/gm, (_, what, spec) => {
    const id = target(spec);
    const parts = [];
    const star = /^\*\s+as\s+(\w+)$/.exec(what.trim());
    if (star) return `const ${star[1]} = __require(${id});`;
    const m = /^(\w+)?\s*,?\s*(\{[^}]*\})?$/.exec(what.trim());
    if (m[1]) parts.push(`const ${m[1]} = __require(${id}).default;`);
    if (m[2]) parts.push(`const ${m[2].replace(/(\w+)\s+as\s+(\w+)/g, '$1: $2')} = __require(${id});`);
    return parts.join(' ');
  });
  src = src.replace(/^import\s+'([^']+)';?$/gm, (_, spec) => `__require(${target(spec)});`);
  src = src.replace(/^export\s+default\s+/gm, 'exports.default = ');
  src = src.replace(/^export\s+((?:async\s+)?function\*?\s+|const\s+|let\s+|class\s+)(\w+)/gm, (_, kind, name) => { exported.push(name); return `${kind}${name}`; });
  src = src.replaceAll('import.meta.url', JSON.stringify('file:///server/' + file.split('/').pop()));
  for (const name of exported) src += `\nObject.defineProperty(exports, ${JSON.stringify(name)}, { get: () => ${name}, enumerable: true });`;
  modules.set(file, src);
}

const entry = join(root, 'ios/DemoEngine/entry.js');
load(entry);
let out = '(function () {\nconst __defs = {}, __cache = {};\nfunction __require(id) { if (__cache[id]) return __cache[id].exports; const m = { exports: {} }; __cache[id] = m; __defs[id](m.exports); return m.exports; }\n';
for (const [file, src] of modules) out += `__defs[${JSON.stringify(relative(root, file))}] = function (exports) {\n${src}\n};\n`;
out += `__require(${JSON.stringify(relative(root, entry))});\n})();\n`;

const dest = join(root, 'ios/DemoAssets');
mkdirSync(dest, { recursive: true });
writeFileSync(join(dest, 'demo-engine.js'), out);
rmSync(join(dest, 'products'), { recursive: true, force: true });
cpSync(join(root, 'public/products'), join(dest, 'products'), { recursive: true });
console.log(`demo-engine.js: ${out.length} bytes, ${modules.size} modules`);
