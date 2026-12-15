'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } },
  del(k) { try { localStorage.removeItem(k); } catch { } },
};

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
// append() ignores empty values, like h() does
const nativeAppend = Element.prototype.append;
Element.prototype.append = function (...nodes) { return nativeAppend.apply(this, nodes.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false)); };
function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

// ───── Colors and themes ─────
const PALETTES = (() => {
  const mk = (id, o) => ({ id, mark: '', flag: [], grey: '#6D6A60', line: '#E6E2D8', ...o });
  return [
    mk('classic', { head: ['#0F0F0E', '#24211A'], glow: ['#E2C27B', '#B98F3E'], accent: '#C9A45C', deep: '#94722D', soft: '#F6EED9', softLine: '#E4D4A8', paper: '#FBFAF6' }),
    mk('blackwhite', { head: ['#000000', '#1C1C1E'], glow: ['#FFFFFF', '#C4C4C8'], accent: '#FFFFFF', deep: '#2B2B2E', soft: '#F0F0F1', softLine: '#D4D4D8', paper: '#FFFFFF', grey: '#66666B', line: '#E6E6E8' }),
    mk('pink', { head: ['#E0408A', '#F27BB2'], glow: ['#FFE6F0', '#FFB5D3'], accent: '#FFFFFF', deep: '#C2185B', soft: '#FFE8F1', softLine: '#FFC2DB', paper: '#FFF7FA', ink: '#3A0F26', grey: '#7F5F6F', line: '#F4DCE7' }),
    mk('navy', { head: ['#0A1F4D', '#1B3C8C'], glow: ['#FFFFFF', '#D3DDF5'], accent: '#FFFFFF', deep: '#1F4AA8', soft: '#E9EEFA', softLine: '#BFCBEA', paper: '#F8FAFF', ink: '#0A1633', grey: '#56638A', line: '#DDE3F2' }),
    mk('metal', { head: ['#30343B', '#7D8592'], glow: ['#F6F8FA', '#A9B0BB'], accent: '#EEF1F4', deep: '#3F4651', soft: '#ECEEF1', softLine: '#CDD2DA', paper: '#F6F7F8', ink: '#15181C', grey: '#666C76', line: '#DEE1E5' }),
    mk('red', { head: ['#B3121F', '#E0303C'], glow: ['#FFFFFF', '#FFD3D6'], accent: '#FFFFFF', deep: '#B3121F', soft: '#FFECEE', softLine: '#F5BCC1', paper: '#FFF8F8', ink: '#3A0A10', grey: '#7A5A5E', line: '#F3DDE0' }),
    mk('usa', { mark: '🇺🇸', flag: ['#0A3161', '#B31942'], head: ['#0A2A5E', '#1F4C9A'], glow: ['#FFFFFF', '#D9E3F7'], accent: '#FFFFFF', deep: '#B22234', soft: '#FDECEE', softLine: '#F1BFC6', paper: '#FAFBFE', ink: '#0A1F44', grey: '#5B6682', line: '#E1E5EF' }),
    mk('mexico', { mark: '🇲🇽', flag: ['#006847', '#CE1126'], head: ['#04503A', '#0C8A5F'], glow: ['#FFFFFF', '#E0F2E8'], accent: '#FFFFFF', deep: '#C8102E', soft: '#FDECEE', softLine: '#F1BFC6', paper: '#FAFDFB', ink: '#06281D', grey: '#56685F', line: '#DDE9E2' }),
    mk('guatemala', { mark: '🇬🇹', flag: ['#4997D0', '#4997D0'], head: ['#2578B5', '#4A9ED8'], glow: ['#FFFFFF', '#F4E6B8'], accent: '#FFFFFF', deep: '#A27B14', soft: '#FBF3DC', softLine: '#E8D597', paper: '#FBFDFF', ink: '#0C2740', grey: '#556B7C', line: '#DDE8F0' }),
    mk('france', { mark: '🇫🇷', flag: ['#002395', '#ED2939'], head: ['#1C3BB0', '#3F68E4'], glow: ['#FFFFFF', '#FFD6DA'], accent: '#FFFFFF', deep: '#D91E32', soft: '#FFECEE', softLine: '#F6BDC4', paper: '#FAFBFF', ink: '#0B1A5C', grey: '#5A6286', line: '#E0E4F2' }),
    mk('iran', { mark: '🇮🇷', flag: ['#239F40', '#DA0000'], head: ['#0F6B2A', '#27A648'], glow: ['#FFFFFF', '#D9F1E0'], accent: '#FFFFFF', deep: '#C40000', soft: '#E8F6EC', softLine: '#BCE0C8', paper: '#FAFDFB', ink: '#07260F', grey: '#56695C', line: '#DCEADF' }),
    mk('israel', { mark: '🇮🇱', flag: ['#0038B8', '#0038B8'], head: ['#0A3AA8', '#2E62D8'], glow: ['#FFFFFF', '#DCE6FA'], accent: '#FFFFFF', deep: '#0A3AA8', soft: '#E8EFFC', softLine: '#BFD0F3', paper: '#F9FBFF', ink: '#0A1E55', grey: '#56638A', line: '#DDE4F4' }),
  ];
})();

function applyTheme(id) {
  const p = PALETTES.find((x) => x.id === id) || PALETTES[0];
  const r = document.documentElement.style;
  const head = `linear-gradient(135deg, ${p.head[0]}, ${p.head[p.head.length - 1]})`;
  const glow = `linear-gradient(135deg, ${p.glow[0]}, ${p.glow[p.glow.length - 1]})`;
  const set = { '--black': p.ink || p.head[0], '--charcoal': p.head[p.head.length - 1], '--gold': p.accent, '--gold-deep': p.deep, '--gold-soft': p.soft, '--gold-line': p.softLine, '--paper': p.paper, '--grey': p.grey, '--line': p.line, '--head': head, '--glow': glow, '--head-a': p.head[0], '--head-b': p.head[p.head.length - 1] };
  for (const [k, v] of Object.entries(set)) r.setProperty(k, v);
  const flag = p.flag;
  const a = flag[0], b = flag[flag.length - 1];
  r.setProperty('--head-flag', flag.length ? `radial-gradient(circle at 0% 100%, ${hexA(a, .9)}, transparent 300px), radial-gradient(circle at 100% 100%, ${hexA(b, .95)}, transparent 330px), ${head}` : head);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.setAttribute('content', p.head[0]);
  return p;
}
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

// ───── Languages ─────
const LANGS = [{ id: 'en', own: 'English' }, { id: 'es', own: 'Español' }, { id: 'fr', own: 'Français' }, { id: 'fa', own: 'فارسی', rtl: true }];
let STRINGS = {};
let lang = store.get('language', null) || 'en';
const NAMES = {
  days: { en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], es: ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'], fr: ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'], fa: ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'] },
  months: { en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'], fr: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'], fa: ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'] },
};
async function loadStrings() { try { STRINGS = await (await fetch('/app/strings.json')).json(); } catch { STRINGS = {}; } }
function setLang(l) { lang = l; store.set('language', l); document.documentElement.lang = l; document.documentElement.dir = l === 'fa' ? 'rtl' : 'ltr'; }

// Translate by the English text; %@ and %d (or %1$@) take the arguments in order.
function t(key, ...args) {
  const template = lang === 'en' ? key : (STRINGS[key]?.[lang] ?? key);
  if (!args.length) return template;
  // Only the template contains placeholders. Search text and names stay literal.
  let i = 0;
  return template.replace(/%(?:(\d+)\$)?[@d]/g, (_, n) => args[n ? Number(n) - 1 : i++] ?? '');
}
const PAYMENT_METHODS = ['Cash', 'Card', 'Zelle', 'Venmo', 'Check', 'Gift card'];
const money = (cents) => `$${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;
function statusLabel(s) { return ({ new: t('New'), acknowledged: t('Acknowledged'), preparing: t('Preparing'), ready: t('Ready'), canceled: t('Canceled') })[s] || s; }
function plural(n) { return n === 1 ? t('1 order') : t('%d orders', n); }

// ───── Dates: the server sends bakery-local time as "YYYY-MM-DDTHH:MM" and the app shows it as written ─────
const When = {
  parts(iso) {
    const [date, time = '00:00'] = String(iso).split('T');
    const n = date.split('-').map(Number);
    if (n.length !== 3 || n.some(Number.isNaN)) return null;
    const weekday = new Date(Date.UTC(n[0], n[1] - 1, n[2], 12)).getUTCDay();
    return { y: n[0], m: n[1], d: n[2], time: time.slice(0, 5), weekday };
  },
  clock(time) {
    const [hh, mm] = String(time).split(':').map(Number);
    if (Number.isNaN(hh) || Number.isNaN(mm)) return time;
    return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
  },
  clockOf(iso) { return When.clock(String(iso).slice(11, 16)); },
  addDays(date, n) {
    const p = When.parts(date + 'T12:00'); if (!p) return date;
    const d = new Date(Date.UTC(p.y, p.m - 1, p.d + n, 12));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  },
  dayShort(date) { const p = When.parts(date + 'T12:00'); return p ? `${NAMES.months[lang][p.m - 1]} ${p.d}` : date; },
  dayName(date, today) {
    if (date === today) return t('Today');
    if (date === When.addDays(today, 1)) return t('Tomorrow');
    const p = When.parts(date + 'T12:00'); if (!p) return date;
    return `${NAMES.days[lang][p.weekday]} ${NAMES.months[lang][p.m - 1]} ${p.d}`;
  },
  pickup(iso, today) { const p = When.parts(iso); return p ? `${When.dayName(String(iso).slice(0, 10), today)} · ${When.clock(p.time)}` : iso; },
  stamp(iso) { const p = When.parts(iso); return p ? `${NAMES.days[lang][p.weekday]} ${NAMES.months[lang][p.m - 1]} ${p.d}, ${When.clock(p.time)}` : iso; },
  dayLabel(date, opts) {
    const p = When.parts(date + 'T12:00'); if (!p) return date;
    const d = new Date(Date.UTC(p.y, p.m - 1, p.d, 12));
    return new Intl.DateTimeFormat(lang, { timeZone: 'UTC', ...opts }).format(d);
  },
};
function orderMinutes(now, iso) {
  const a = When.parts(now), b = When.parts(iso); if (!a || !b) return 0;
  const mins = (p) => Math.floor(Date.UTC(p.y, p.m - 1, p.d) / 86400000) * 1440 + Number(p.time.slice(0, 2)) * 60 + Number(p.time.slice(3, 5));
  return mins(b) - mins(a);
}
function orderSeconds(now, iso) { return orderMinutes(now, iso) * 60 - (Number(String(now).slice(17, 19)) || 0); }
function bakeryNow(zone) {
  const f = new Intl.DateTimeFormat('sv-SE', { timeZone: zone || 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  return f.format(new Date()).replace(' ', 'T');
}
function countdownColor(secs) {
  const x = Math.min(1, Math.max(0, 1 - secs / 900));
  const hue = 0.36 * (1 - x) * 360, br = 0.60 + 0.12 * x, sat = 0.78;
  const l = br * (1 - sat / 2), s = l === 0 || l === 1 ? 0 : (br - l) / Math.min(l, 1 - l);
  return `hsl(${hue.toFixed(0)}, ${(s * 100).toFixed(0)}%, ${(l * 100).toFixed(0)}%)`;
}
function prettyPhone(phone) {
  const d = String(phone).replace(/\D/g, '');
  const n = d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
  return n.length === 10 ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : phone;
}
const phoneDigits = (p) => String(p).replace(/[^\d+]/g, '');
const telURL = (p) => 'tel:' + phoneDigits(p);
const smsURL = (p, body = '') => 'sms:' + phoneDigits(p) + (body ? '&body=' + encodeURIComponent(body) : '');
function splitNote(instructions) {
  const raw = String(instructions || '').trim();
  if (!raw.startsWith('Pre-cut')) return { precut: false, text: raw };
  return { precut: true, text: raw.slice(7).replace(/^[, ]+|[, ]+$/g, '') };
}
const centsOf = (text) => { const c = String(text).replace(/[^\d.]/g, ''); const d = parseFloat(c); return Number.isNaN(d) ? null : Math.round(d * 100); };

// ───── API ─────
class ApiError extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; Object.assign(this, extra); } }
const api = {
  async raw(method, path, body, timeout = 15000) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    let res;
    try {
      res = await fetch(path, { method, signal: ctl.signal, credentials: 'same-origin', headers: { 'x-lang': lang, ...(method !== 'GET' ? { 'x-bakery': '1' } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch { throw new ApiError(0, t("Cannot reach the orders server. Check your phone's internet or Wi-Fi.")); }
    finally { clearTimeout(timer); }
    let json = null;
    try { json = await res.json(); } catch { }
    if (res.status >= 400) {
      const fields = {}; let balance = null, code = null;
      for (const [k, v] of Object.entries(json?.fields || {})) { if (k === 'balance_cents') balance = v; else if (k === 'code') code = v; else fields[k] = String(v); }
      if (res.status === 401 && path !== '/api/login') window.dispatchEvent(new Event('signed-out'));
      throw new ApiError(res.status, json?.error || t('Something went wrong.'), { fields, balance, code });
    }
    return json || {};
  },
  get(path, timeout) { return api.raw('GET', path, null, timeout); },
  send(method, path, body = {}) { return api.raw(method, path, body); },
};

// ───── Session ─────
const session = {
  me: null, boot: null, alerts: [], live: false, eventTick: 0,
  ordersTab: null, confirmText: null,
  get today() { return String(this.boot?.now || '').slice(0, 10); },
  get isStaff() { return !!this.me; },
  get personId() { return store.get('personId', 0); },
  set personId(v) { store.set('personId', v); },
  get people() { return this.boot?.people || []; },
  get person() { return this.people.find((p) => p.id === this.personId); },
  get fixedStationId() { const p = this.person; return p ? p.station_id : (this.me?.department_id ?? null); },
  get approverId() {
    const p = this.person;
    if (p) return ['owner', 'manager'].includes(p.role || '') ? p.id : null;
    if (this.me && ['owner', 'manager'].includes(this.me.role)) return this.me.id;
    return null;
  },
  get stations() { return [...(this.boot?.departments || [])].sort((a, b) => (a.sort || 0) - (b.sort || 0)); },
  product(id) { return (this.boot?.products || []).find((p) => p.id === id); },
  get soundOn() { return store.get('soundOn', true); },
  get tz() { return this.boot?.settings.timezone || 'America/Los_Angeles'; },
  async loadBoot() { try { this.boot = await api.get('/api/bootstrap'); store.set('boot', this.boot); } catch { } },
  async start() {
    this.boot = store.get('boot', null);
    try {
      const me = (await api.get('/api/me', 6000)).employee;
      if (me) { this.me = me; store.set('me', me); adoptAccountLanguage(me); await this.loadBoot(); connectEvents(); return; }
    } catch { if (store.get('me', null) && this.boot) { this.me = store.get('me', null); return; } }
    this.me = null;
  },
  async signIn(username, password) {
    const r = await api.send('POST', '/api/login', { username, password });
    this.me = r.employee; store.set('me', r.employee);
    adoptAccountLanguage(r.employee);
    await this.loadBoot();
    connectEvents();
  },
  async signOut() { try { await api.send('POST', '/api/logout'); } catch { } this.drop(); },
  drop() { if (eventSource) eventSource.close(); this.live = false; this.me = null; this.boot = null; this.alerts = []; store.del('me'); store.del('boot'); store.del('dash'); },
  readyMessage(code) { const b = this.boot?.bakery; return `${b?.name || 'Petit Pain Bakery'}: your order is ready for pickup. Your pickup number is ${code}.` + (b ? ` ${b.address}` : ''); },
  lateMessage(code) { return `${this.boot?.bakery.name || 'Petit Pain Bakery'}: sorry, your order (pickup number ${code}) will be a few minutes late. Thank you for your patience.`; },
  substituteMessage(code) { return `${this.boot?.bakery.name || 'Petit Pain Bakery'}: we are out of an item in your order (pickup number ${code}). May we substitute something similar? Please reply.`; },
  confirmMessage(code, pickupAt, totalCents) { return `${this.boot?.bakery.name || 'Petit Pain Bakery'}: order confirmed for ${When.dayName(pickupAt.slice(0, 10), this.today)} at ${When.clockOf(pickupAt)}. Your pickup number is ${code}. Total ${money(totalCents)}.`; },
};
function adoptAccountLanguage(me) {
  if (store.get('language', null) === null && me.language && LANGS.some((l) => l.id === me.language)) setLang(me.language);
}

// Live updates: a server-sent-events stream. The browser reconnects it by itself.
let eventSource = null;
const listeners = new Set();
function connectEvents() {
  if (eventSource) eventSource.close();
  eventSource = new EventSource('/api/events');
  eventSource.onopen = () => { session.live = true; paintNet(); bump(); flushOutbox(); };
  eventSource.onerror = () => { session.live = false; paintNet(); };
  eventSource.addEventListener('change', (e) => { try { handleEvent(JSON.parse(e.data)); } catch { } });
}
let netBar = null, netTimer = 0;
function paintNet() {
  if (session.live || !session.me) { clearTimeout(netTimer); netTimer = 0; netBar?.remove(); netBar = null; return; }
  if (netTimer) return;
  netTimer = setTimeout(() => {
    netTimer = 0;
    if (session.live || !session.me || netBar) return;
    netBar = h('div', { class: 'netbar', role: 'status' }, t("Can't reach the bakery computer. Orders you take are saved on this phone and sent when it is back."));
    document.body.append(netBar);
  }, 4000);
}
function bump() { session.eventTick += 1; for (const fn of [...listeners]) { try { fn(); } catch { } } }
function onTick(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function handleEvent(ev) {
  if (ev.type === 'stock-changed') {
    session.loadBoot();
    if (session.isStaff) toast(`${ev.names}: ` + (ev.sold_out ? t('sold out today') : t('back in stock')), { urgent: !!ev.sold_out });
    return;
  }
  const number = ev.number || 0;
  if (ev.type === 'order-ready') toast(t('Order #%d is ready for pickup.', number), { orderId: ev.order_id });
  const mine = session.fixedStationId || 0;
  if (mine > 0 && Array.isArray(ev.departments) && ev.departments.includes(mine)) {
    const name = session.stations.find((d) => d.id === mine)?.name;
    if (name && ev.type === 'order-created') toast(t('New order #%d for %@', number, t(name)), { orderId: ev.order_id });
    else if (name && ev.type === 'order-modified') toast(t('Order #%d for %@ was CHANGED.', number, t(name)), { urgent: true, orderId: ev.order_id });
  }
  bump();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && session.me) { if (!session.live) connectEvents(); bump(); flushOutbox(); } });

// ───── Toast banner ─────
let toastTimer = null;
function toast(text, { urgent = false, orderId = null, quick = false } = {}) {
  const slot = clear($('#banner-slot'));
  const el = h('div', { class: 'banner' + (urgent ? ' urgent' : ''), onclick: () => { clear(slot); if (orderId) location.hash = `#/order/${orderId}`; } }, h('span', { class: 'bar' }), text);
  slot.append(el);
  if (!quick && session.soundOn) beep();
  if (navigator.vibrate) navigator.vibrate(quick ? 10 : urgent ? [60, 40, 60] : 30);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => clear(slot), quick ? 2200 : 7000);
}
let audioCtx = null;
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.06;
    o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.12);
  } catch { }
}

// ───── Icons (simple stand-ins for the iPhone's symbols) ─────
const ICONS = {
  message: '<path d="M4 5h16v11H9l-5 4z"/>',
  envelope: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  'plus.circle.fill': '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M12 7v10M7 12h10" stroke="var(--tabbg, #fff)" stroke-width="2.4"/>',
  'list.bullet.rectangle': '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 9h.01M7 12h.01M7 15h.01M11 9h6M11 12h6M11 15h6"/>',
  'square.grid.2x2.fill': '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2" fill="currentColor"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="2" fill="currentColor"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="2" fill="currentColor"/><rect x="13" y="13" width="7.5" height="7.5" rx="2" fill="currentColor"/>',
  gearshape: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v2.6M12 18.9v2.6M4.2 4.2l1.9 1.9M17.9 17.9l1.9 1.9M2.5 12h2.6M18.9 12h2.6M4.2 19.8l1.9-1.9M17.9 6.1l1.9-1.9"/><circle cx="12" cy="12" r="6.6"/>',
  'chevron.left': '<path d="M15 5l-7 7 7 7"/>',
  'chevron.right': '<path d="M9 5l7 7-7 7"/>',
  'chevron.down': '<path d="M6 9l6 6 6-6"/>',
  'chevron.up.chevron.down': '<path d="M8 9l4-4 4 4M8 15l4 4 4-4"/>',
  'person.crop.circle.fill': '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><circle cx="12" cy="9.5" r="3.2" fill="var(--chipbg, #222)" stroke="none"/><path d="M5.8 18.2c1.4-3 4-4 6.2-4s4.8 1 6.2 4" fill="var(--chipbg, #222)" stroke="none"/>',
  'person.fill': '<circle cx="12" cy="8" r="4" fill="currentColor" stroke="none"/><path d="M4 21c1-4.5 4.2-6.5 8-6.5s7 2 8 6.5z" fill="currentColor" stroke="none"/>',
  'person.crop.circle': '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="9.8" r="3"/><path d="M6.2 18c1.5-2.6 3.6-3.6 5.8-3.6s4.3 1 5.8 3.6"/>',
  printer: '<path d="M7 9V3.5h10V9M7 17H4.5v-7.5h15V17H17"/><rect x="7" y="14" width="10" height="6.5" rx="1"/>',
  checklist: '<path d="M4 7l1.8 1.8L9 5.5M4 15l1.8 1.8L9 13.5M12 7.5h8M12 15.5h8"/>',
  magnifyingglass: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  'xmark.circle.fill': '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="#fff"/>',
  xmark: '<path d="M6 6l12 12M18 6L6 18"/>',
  'mic.fill': '<rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" stroke="none"/><path d="M5.5 11.5a6.5 6.5 0 0013 0M12 18v3.5"/>',
  'phone.fill': '<path d="M6.6 3.2l2.6-.6 1.8 4.4-2.2 1.5a11 11 0 005.7 5.7l1.5-2.2 4.4 1.8-.6 2.6c-.3 1.3-1.4 2.2-2.7 2.1C10.6 18 6 13.4 4.5 5.9c-.1-1.300.8-2.400 2.100-2.700z" fill="currentColor" stroke="none"/>',
  'message.fill': '<path d="M12 3.5c-5 0-9 3.3-9 7.4 0 2.300 1.300 4.400 3.300 5.700-.2 1.200-.8 2.400-1.800 3.400 2.200-.1 4-.8 5.300-1.800.7.1 1.500.2 2.200.2 5 0 9-3.300 9-7.500S17 3.500 12 3.500z" fill="currentColor" stroke="none"/>',
  camera: '<path d="M4 8h3l1.5-2.500h7L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.5"/>',
  'camera.fill': '<path d="M4 8h3l1.5-2.500h7L17 8h3v11H4z" fill="currentColor"/><circle cx="12" cy="13.2" r="3.5" stroke="#fff"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.500h5V7M6.500 7l1 13h9l1-13M10 11v6M14 11v6"/>',
  'clock.fill': '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M12 6.500V12l3.500 2" stroke="#fff"/>',
  'exclamationmark.circle.fill': '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M12 7v6.500M12 16.700h.01" stroke="#fff" stroke-width="2.4"/>',
  'note.text': '<path d="M5 3.500h10l4 4v13H5z"/><path d="M8.500 11h7M8.500 14.500h7M8.500 18h4"/>',
  hourglass: '<path d="M7 3.500h10M7 20.500h10M8 3.500c0 5 8 5 8 8.500s-8 3.500-8 8.500M16 3.500c0 5-8 5-8 8.500"/>',
  'checkmark.circle.fill': '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M7.500 12.500l3 3 6-6.500" stroke="#fff" stroke-width="2.4"/>',
  circle: '<circle cx="12" cy="12" r="9.500"/>',
  checkmark: '<path d="M5 12.500l4.500 4.500L19 7"/>',
  'bag.fill': '<path d="M5 8h14l-1 12.500H6z" fill="currentColor" stroke="none"/><path d="M9 10V7a3 3 0 016 0v3"/>',
  'birthday.cake': '<path d="M4 20.500h16v-7H4zM6 13.500v-3h12v3M12 10.500V7M12 5.500v.01"/>',
  timer: '<circle cx="12" cy="13.500" r="7.500"/><path d="M12 9.500v4l2.500 1.500M10 2.500h4"/>',
  'arrow.counterclockwise': '<path d="M5 11a7.500 7.500 0 112.200 6M5 5v6h6"/>',
  'line.3.horizontal.decrease': '<path d="M4 7h16M7 12h10M10 17h4"/>',
  'wifi.exclamationmark': '<path d="M3 9.500a13 13 0 0118 0M6 13a8.500 8.500 0 0112 0M9.300 16.500a4 4 0 015.400 0M12 20h.01"/>',
  'square.and.arrow.up': '<path d="M12 15V3.500M8 7l4-4 4 4M5 11v9.500h14V11"/>',
  'square.and.pencil': '<path d="M5 6h8M5 6v13h13v-8M17 3.500l3.500 3.500-8 8-4 .8.8-4z"/>',
  'checkmark.circle': '<circle cx="12" cy="12" r="9.500"/><path d="M7.500 12.500l3 3 6-6.500"/>',
  clock: '<circle cx="12" cy="12" r="9.500"/><path d="M12 6.500V12l3.500 2"/>',
  'arrow.triangle.2.circlepath': '<path d="M5 12a7 7 0 0112-4.500M19 12a7 7 0 01-12 4.500M17 3v5h-5M7 21v-5h5"/>',
  'arrow.right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
};
function icon(name, size = 16, extra = '') {
  const span = document.createElement('span');
  span.className = 'ico ' + extra;
  span.style.width = span.style.height = size + 'px';
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  return span;
}

// ───── Disk-backed outbox for orders taken with no connection ─────
// A server token is trimmed, whitespace-collapsed and limited to 80 characters.
// Never send two stored drafts that would resolve to the same order.
function validOutboxToken(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 80 && id === id.replace(/\s+/g, ' ').trim();
}
function sameDraft(a, b) {
  return a.id === b.id && JSON.stringify(a.body) === JSON.stringify(b.body);
}
function readOutbox() {
  try {
    const raw = localStorage.getItem('outbox');
    const entries = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(entries)) return null;
    const seen = new Set();
    for (const entry of entries) {
      if (!validOutboxToken(entry?.id) || entry.body?.client_token !== entry.id || seen.has(entry.id)) return null;
      seen.add(entry.id);
    }
    return entries;
  } catch { return null; }
}
let outbox = readOutbox();
let outboxBlocked = outbox === null;
outbox ??= [];
let outboxSending = false;
const outboxListeners = new Set();
function showOutbox(entries) {
  outboxBlocked = entries === null;
  outbox = entries ?? [];
  for (const fn of outboxListeners) fn();
}
// Re-read before each mutation. Another tab may have queued an order while
// this one was awaiting a response. Never acknowledge a failed disk write.
function changeOutbox(change) {
  const current = readOutbox();
  if (!current) { showOutbox(null); return false; }
  const next = change(current);
  if (!next) { showOutbox(current); return false; }
  if (next !== current) {
    try { localStorage.setItem('outbox', JSON.stringify(next)); }
    catch { return false; }
  }
  showOutbox(next);
  return true;
}
function addToOutbox(body, token, name, pickupAt, total) {
  if (!validOutboxToken(token) || body?.client_token !== token) return false;
  return changeOutbox(entries => {
    const existing = entries.find(e => e.id === token);
    if (existing) return JSON.stringify(existing.body) === JSON.stringify(body) ? entries : null;
    return [...entries, { id: token, body, name, pickupAt, total }];
  });
}
function discardOutbox(entry) {
  const removed = changeOutbox(entries => {
    if (!entries.some(e => sameDraft(e, entry))) return null;
    return entries.filter(e => e.id !== entry.id);
  });
  if (!removed) toast(t('Could not update the waiting list. Check the order before retrying.'), { urgent: true });
  return removed;
}
async function flushOutbox() {
  if (outboxSending || !session.me) return;
  const pending = readOutbox();
  if (!pending?.length) { showOutbox(pending); return; }
  outboxSending = true;
  let sent = 0;
  try {
    showOutbox(pending);
    for (const entry of pending) {
      if (!readOutbox()?.some(e => sameDraft(e, entry))) continue;
      try {
        await api.send('POST', '/api/orders', entry.body);
      } catch (e) {
        if (e.status === 0) break;
        const problem = Object.keys(e.fields || {}).length ? Object.values(e.fields).sort().join(', ') : e.message;
        changeOutbox(entries => entries.map(x => sameDraft(x, entry) ? { ...x, problem } : x));
        continue;
      }
      if (!discardOutbox(entry)) break;
      sent += 1;
    }
  } finally {
    outboxSending = false;
    showOutbox(readOutbox());
  }
  if (sent) { toast(sent === 1 ? t('1 waiting order was sent.') : t('%d waiting orders were sent.', sent), { quick: true }); await session.loadBoot(); bump(); }
}
window.addEventListener('online', flushOutbox);
