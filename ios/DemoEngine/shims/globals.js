const native = globalThis.__native;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64decode(text) {
  const clean = String(text).replace(/[^A-Za-z0-9+/]/g, '');
  const out = [];
  let bits = 0, acc = 0;
  for (const ch of clean) {
    acc = (acc << 6) | B64.indexOf(ch); bits += 6;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); }
  }
  return Uint8Array.from(out);
}
function b64encode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}
function utf8Encode(text) {
  const out = [];
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}
function utf8Decode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    let c;
    if (b < 0x80) c = b;
    else if (b < 0xe0) c = ((b & 31) << 6) | (bytes[i++] & 63);
    else if (b < 0xf0) { c = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63); }
    else { c = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63); }
    out += String.fromCodePoint(c);
  }
  return out;
}

class Buffer extends Uint8Array {
  static from(value, encoding) {
    if (typeof value === 'string') {
      const bytes = encoding === 'hex' ? Uint8Array.from(value.match(/../g) || [], (h) => parseInt(h, 16)) : encoding === 'base64' ? b64decode(value) : utf8Encode(value);
      return new Buffer(bytes);
    }
    return new Buffer(Uint8Array.from(value));
  }
  static concat(list) {
    const total = list.reduce((s, b) => s + b.length, 0);
    const out = new Buffer(total);
    let at = 0;
    for (const b of list) { out.set(b, at); at += b.length; }
    return out;
  }
  toString(encoding) {
    if (encoding === 'hex') return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join('');
    if (encoding === 'base64') return b64encode(this);
    return utf8Decode(this);
  }
}

class URLSearchParams {
  constructor(init = '') {
    this.pairs = [];
    for (const part of String(init).replace(/^\?/, '').split('&')) {
      if (!part) continue;
      const [k, ...v] = part.split('=');
      this.pairs.push([decodeURIComponent(k.replace(/\+/g, ' ')), decodeURIComponent(v.join('=').replace(/\+/g, ' '))]);
    }
  }
  get(name) { return this.pairs.find((p) => p[0] === name)?.[1] ?? null; }
  getAll(name) { return this.pairs.filter((p) => p[0] === name).map((p) => p[1]); }
  has(name) { return this.pairs.some((p) => p[0] === name); }
}

class URL {
  constructor(input, base) {
    let text = String(input);
    if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      const b = new URL(base);
      if (text.startsWith('/')) text = `${b.protocol}//${b.host}${text}`;
      else {
        const parts = b.pathname.split('/'); parts.pop();
        for (const seg of text.split('?')[0].split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
        const query = text.includes('?') ? '?' + text.split('?').slice(1).join('?') : '';
        text = `${b.protocol}//${b.host}${parts.join('/')}${query}`;
      }
    }
    const m = /^([a-z][a-z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(text) || [];
    this.protocol = m[1] || ''; this.host = m[2] || ''; this.pathname = m[3] || '/'; this.search = m[4] || ''; this.hash = m[5] || '';
    this.href = `${this.protocol}//${this.host}${this.pathname}${this.search}${this.hash}`;
    this.searchParams = new URLSearchParams(this.search);
  }
  toString() { return this.href; }
}

const timers = new Map();
let timerId = 0;
function addTimer(fn, ms, repeat) {
  const id = ++timerId;
  timers.set(id, { fn, repeat });
  native.setTimer(id, Number(ms) || 0, repeat);
  return { id, unref() { return this; }, ref() { return this; } };
}
globalThis.setTimeout = (fn, ms) => addTimer(fn, ms, false);
globalThis.setInterval = (fn, ms) => addTimer(fn, ms, true);
globalThis.clearTimeout = globalThis.clearInterval = (t) => { if (t) { timers.delete(t.id); native.clearTimer(t.id); } };
globalThis.__fire = (id) => { const t = timers.get(id); if (!t) return; if (!t.repeat) timers.delete(id); t.fn(); };

globalThis.Buffer = Buffer;
globalThis.URL = URL;
globalThis.URLSearchParams = URLSearchParams;
globalThis.process = { env: { BAKERY_DEMO: '1' }, argv: [], pid: 1 };
globalThis.console = { log: (...a) => native.log(a.join(' ')), error: (...a) => native.log('ERROR ' + a.join(' ')), warn: (...a) => native.log(a.join(' ')) };
