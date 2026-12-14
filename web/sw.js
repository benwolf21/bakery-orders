// The bakery server running inside the browser: every /api request is answered here, with SQLite in WebAssembly.
const BASE = new URL('./', self.location).pathname;
const real = { URL, console, setTimeout: setTimeout.bind(self), setInterval: setInterval.bind(self), clearTimeout: clearTimeout.bind(self), clearInterval: clearInterval.bind(self) };
const enc = new TextEncoder();

function utf8(text) { return enc.encode(String(text)); }
function hex(bytes) { return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''); }

function sha256(data) {
  const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const blocks = padded(data, false);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < blocks.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = (blocks[off + 4 * i] << 24) | (blocks[off + 4 * i + 1] << 16) | (blocks[off + 4 * i + 2] << 8) | blocks[off + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return words(H);
}

function sha1(data) {
  const H = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]);
  const blocks = padded(data, false);
  const w = new Uint32Array(80);
  const rotl = (x, n) => (x << n) | (x >>> (32 - n));
  for (let off = 0; off < blocks.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = (blocks[off + 4 * i] << 24) | (blocks[off + 4 * i + 1] << 16) | (blocks[off + 4 * i + 2] << 8) | blocks[off + 4 * i + 3];
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = H;
    for (let i = 0; i < 80; i++) {
      const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6];
      const t = (rotl(a, 5) + f + e + k + w[i]) | 0;
      e = d; d = c; c = rotl(b, 30); b = a; a = t;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e;
  }
  return words(H);
}

function padded(data) {
  const len = data.length, total = Math.ceil((len + 9) / 64) * 64;
  const out = new Uint8Array(total);
  out.set(data); out[len] = 0x80;
  const bits = len * 8;
  const view = new DataView(out.buffer);
  view.setUint32(total - 8, Math.floor(bits / 2 ** 32)); view.setUint32(total - 4, bits >>> 0);
  return out;
}
function words(H) { const out = new Uint8Array(H.length * 4); const v = new DataView(out.buffer); H.forEach((x, i) => v.setUint32(i * 4, x)); return out; }

// Saved between visits in IndexedDB, so the visitor's bakery survives a reload.
function idb() { return new Promise((ok, fail) => { const r = indexedDB.open('bakery-demo', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); }); }
async function idbGet(key) { const d = await idb(); return new Promise((ok) => { const r = d.transaction('kv').objectStore('kv').get(key); r.onsuccess = () => ok(r.result); r.onerror = () => ok(undefined); }); }
async function idbSet(key, value) { const d = await idb(); return new Promise((ok) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(value, key); t.oncomplete = ok; t.onerror = ok; }); }
async function idbClear() { const d = await idb(); return new Promise((ok) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').clear(); t.oncomplete = ok; t.onerror = ok; }); }

let db = null, cookie = '', nextId = 0, saveTimer = null, frozen = false;
const replies = new Map();
const timers = new Map();

function saveSoon() {
  if (frozen) return;
  real.clearTimeout(saveTimer);
  saveTimer = real.setTimeout(async () => {
    if (frozen || !db) return;
    const bytes = db.export();
    db.exec('PRAGMA foreign_keys = ON;');
    await idbSet('db', bytes);
  }, 120);
}

function answer(work) {
  try { return JSON.stringify(work()); } catch (error) { return JSON.stringify({ __error: String((error && error.message) || error) }); }
}
function params(text) { return JSON.parse(text || '[]').map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : (v !== null && typeof v === 'object') ? null : v)); }
const writes = (sql) => !/^\s*(select|pragma\s+table_info|with\s)/i.test(sql);

self.__native = {
  log: (text) => real.console.log('[bakery]', text),
  randomHex: (n) => hex(crypto.getRandomValues(new Uint8Array(n))),
  sha256: (text) => hex(sha256(utf8(text))),
  sha1: (text) => hex(sha1(utf8(text))),
  dbOpen: () => '{}',
  dbExec: (sql) => answer(() => { db.exec(sql); if (writes(sql)) saveSoon(); return {}; }),
  dbRun: (sql, p) => answer(() => {
    const st = db.prepare(sql);
    try { st.bind(params(p)); st.step(); } finally { st.free(); }
    const changes = db.getRowsModified();
    const lastInsertRowid = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
    if (writes(sql)) saveSoon();
    return { changes, lastInsertRowid };
  }),
  dbAll: (sql, p) => answer(() => {
    const st = db.prepare(sql), rows = [];
    try { st.bind(params(p)); while (st.step()) rows.push(st.getAsObject()); } finally { st.free(); }
    if (writes(sql)) saveSoon();
    return rows;
  }),
  setTimer: (id, ms, repeat) => { timers.set(id, (repeat ? real.setInterval : real.setTimeout)(() => { if (!repeat) timers.delete(id); self.__fire(id); }, Math.max(Number(ms) || 0, repeat ? 1 : 0))); },
  clearTimer: (id) => { const t = timers.get(id); if (t !== undefined) { real.clearTimeout(t); real.clearInterval(t); timers.delete(id); } },
  respond: (id, kind, payload) => {
    const reply = replies.get(id);
    if (!reply) return;
    if (kind === 'head') reply.head(JSON.parse(payload));
    else if (kind === 'text') reply.data(utf8(payload));
    else if (kind === 'base64') reply.data(Uint8Array.from(atob(payload), (c) => c.charCodeAt(0)));
    else { reply.end(); replies.delete(id); }
  },
};

importScripts('vendor/sql-wasm.js', 'demo-engine.js?menu=2');

const ready = (async () => {
  const SQL = await initSqlJs({ locateFile: (file) => BASE + 'vendor/' + file });
  const saved = await idbGet('db');
  db = saved ? new SQL.Database(saved) : new SQL.Database();
  cookie = (await idbGet('cookie')) || '';
  self.__start('demo.sqlite');
  saveSoon();
})();

function storeCookie(header) {
  const first = String(header).split(';')[0];
  const name = first.split('=')[0];
  const jar = cookie.split(';').map((c) => c.trim()).filter((c) => c && !c.startsWith(name + '='));
  if (!/Max-Age=0/i.test(header)) jar.push(first);
  cookie = jar.join('; ');
  idbSet('cookie', cookie);
}

async function handleApi(request, url) {
  await ready;
  const body = request.method === 'GET' || request.method === 'HEAD' ? null : await request.text();
  const headers = {};
  request.headers.forEach((v, k) => { headers[k] = v; });
  if (cookie) headers.cookie = cookie;
  const id = ++nextId;
  return new Promise((resolve) => {
    let controller;
    const stream = new ReadableStream({ start(c) { controller = c; }, cancel() { if (replies.has(id)) { replies.delete(id); self.__close(id); } } });
    replies.set(id, {
      head({ status, headers: h }) {
        const out = new Headers();
        for (const [k, v] of Object.entries(h || {})) {
          if (k === 'set-cookie') [].concat(v).forEach(storeCookie);
          else out.set(k, String(v));
        }
        const empty = [101, 204, 205, 304].includes(status) || request.method === 'HEAD';
        resolve(new Response(empty ? null : stream, { status, headers: out }));
      },
      data(bytes) { try { controller.enqueue(bytes); } catch {} },
      end() { try { controller.close(); } catch {} },
    });
    self.__handle(id, request.method, url.pathname + url.search, JSON.stringify(headers), body);
  });
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('message', (event) => {
  if (event.data !== 'reset') return;
  frozen = true;
  event.waitUntil(idbClear().then(() => event.source && event.source.postMessage('reset-done')));
});

self.addEventListener('fetch', (event) => {
  const url = new real.URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(handleApi(event.request, url).catch((error) => new Response(JSON.stringify({ error: 'The demo could not answer: ' + String((error && error.message) || error) }), { status: 500, headers: { 'content-type': 'application/json' } })));
    return;
  }
  if (BASE !== '/' && (url.pathname.startsWith('/app/') || url.pathname.startsWith('/products/'))) event.respondWith(fetch(BASE + url.pathname.slice(1) + url.search));
});
