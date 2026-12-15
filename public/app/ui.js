'use strict';

// ───── Small building blocks ─────
function btn(label, look, onclick, opts = {}) {
  return h('button', { class: `btn ${look}${opts.big ? ' big' : ''}${opts.inline ? ' inline' : ''}`, type: 'button', disabled: opts.disabled, onclick }, label);
}
function chip(text, look = 'plain', glyph = null) {
  return h('span', { class: `chip ${look}` }, glyph ? h('span', { class: 'ci' }, glyph) : null, text);
}
function statusChip(order) { return chip(statusLabel(order), 'plain'); }
function spinner() { return h('div', { class: 'loading' }, h('div', { class: 'spin' })); }
function errBox(text) { return text ? h('div', { class: 'errbar' }, text) : null; }

// Product pictures: small copies for lists, full size for the size chooser.
function thumbSrc(path) { return path ? path.replace('/products/', '/products/t/') : ''; }
function productPhoto(path, cls = '', fallback = 'birthday.cake', fbSize = 20) {
  const box = h('div', { class: cls });
  if (path) { const im = h('img', { src: thumbSrc(path), loading: 'lazy', alt: '' }); im.onerror = () => { im.onerror = null; im.src = path; }; box.append(im); }
  else box.append(icon(fallback, fbSize));
  return box;
}

// ───── Voice (the browser's own speech recognition) ─────
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
const langTag = () => ({ en: 'en-US', es: 'es-US', fr: 'fr-FR', fa: 'fa-IR' })[lang] || 'en-US';
function listen({ interim, final, ended, continuous = false }) {
  if (!Speech) return null;
  const rec = new Speech();
  rec.lang = langTag(); rec.interimResults = true; rec.continuous = continuous; rec.maxAlternatives = 1;
  let text = '';
  rec.onresult = (e) => {
    let whole = '';
    for (let i = 0; i < e.results.length; i++) whole += e.results[i][0].transcript + ' ';
    text = whole.trim(); interim?.(text);
  };
  rec.onerror = (e) => { rec.failed = e.error; };
  rec.onend = () => { ended?.(text, rec.failed); final?.(text); };
  try { rec.start(); } catch { return null; }
  return rec;
}

function micButton(input, { digits = false, size = 30, onText } = {}) {
  let rec = null;
  const b = h('button', { type: 'button', class: 'micbtn', style: { width: size + 'px', height: size + 'px' }, 'aria-label': 'Speak' }, icon('mic.fill', Math.round(size * 0.5)));
  b.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (rec) { rec.stop(); return; }
    const before = input.value;
    rec = listen({
      interim: (txt) => { input.value = (before ? before + ' ' : '') + txt; },
      final: (txt) => {
        let v = txt;
        if (digits) v = v.replace(/\D/g, '');
        input.value = digits ? v : (before ? before + ' ' : '') + v;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        onText?.(input.value);
      },
      ended: () => { rec = null; b.classList.remove('on'); },
    });
    if (!rec) { toast(t('The microphone is not available. Check Settings → Bakery Orders → Microphone.'), { urgent: true }); return; }
    b.classList.add('on');
  });
  return b;
}

// A text box in the app's look, with an optional mic.
function field(opts = {}) {
  const { value = '', placeholder = '', type = 'text', mic = false, digits = false, inputmode, error = false, autocomplete = 'off', onInput, area = false } = opts;
  const input = h(area ? 'textarea' : 'input', { type: area ? null : type, placeholder, value, autocomplete, inputmode, autocapitalize: type === 'text' && opts.noCap ? 'none' : null, autocorrect: opts.noCap ? 'off' : null, spellcheck: opts.noCap ? 'false' : null, enterkeyhint: opts.enter });
  if (value) input.value = value;
  if (onInput) input.addEventListener('input', () => onInput(input.value));
  const wrap = h('label', { class: 'field' + (error ? ' error' : '') + (mic ? ' hasmic' : '') }, input);
  if (mic) wrap.append(h('span', { class: 'mic' }, micButton(input, { digits })));
  wrap.input = input;
  return wrap;
}
function setFieldError(wrap, on) { wrap.classList.toggle('error', !!on); }

function toggleSwitch(on, onChange, dark = false) {
  const s = h('button', { type: 'button', class: 'switch' + (on ? ' on' : '') + (dark ? ' dark' : ''), role: 'switch', 'aria-checked': String(!!on) });
  s.addEventListener('click', () => { const v = !s.classList.contains('on'); s.classList.toggle('on', v); s.setAttribute('aria-checked', String(v)); onChange(v); });
  return s;
}
function segmented(options, value, onChange) {
  const wrap = h('div', { class: 'seg' });
  const paint = (v) => { for (const b of wrap.children) b.classList.toggle('on', b.dataset.v === String(v)); };
  for (const [v, label] of options) wrap.append(h('button', { type: 'button', 'data-v': String(v), onclick: () => { paint(v); onChange(v); } }, label));
  paint(value);
  return wrap;
}

// ───── Menus, dialogs and sheets ─────
function closeMenus() { document.querySelectorAll('.menu').forEach((m) => m.remove()); }
document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) closeMenus(); }, true);
function popMenu(anchor, items) {
  closeMenus();
  const menu = h('div', { class: 'menu' });
  for (const it of items) {
    if (it.sep) { menu.append(h('div', { class: 'sep' })); continue; }
    if (it.heading) { menu.append(h('div', { class: 'hd' }, it.heading)); continue; }
    menu.append(h('button', { type: 'button', onclick: (e) => { e.stopPropagation(); closeMenus(); it.action?.(); } }, h('span', { class: 'ck' }, it.checked ? '✓' : ''), it.icon ? icon(it.icon, 16) : null, it.label));
  }
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  let left = r.left, top = r.bottom + 6 + window.scrollY;
  if (left + mw > window.innerWidth - 8) left = window.innerWidth - mw - 8;
  if (left < 8) left = 8;
  if (r.bottom + mh + 6 > window.innerHeight && r.top - mh - 6 > 0) top = r.top - mh - 6 + window.scrollY;
  Object.assign(menu.style, { left: left + 'px', top: top + 'px' });
}

function modal(node, { sheet = false, dismiss = true, title, onClose } = {}) {
  const native = typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype.showModal;
  const scrim = h(native ? 'dialog' : 'div', {
    class: 'scrim' + (sheet ? ' sheet' : ''), role: 'dialog',
    'aria-modal': 'true', 'aria-label': title, tabindex: native ? null : '-1',
  }, node);
  const opener = document.activeElement;
  let closed = false;
  function close(result = null) {
    if (closed) return;
    closed = true;
    if (native) scrim.close();
    scrim.remove();
    if (opener?.isConnected && document.activeElement !== opener) opener.focus({ preventScroll: true });
    onClose?.(result);
  }
  scrim.addEventListener('mousedown', (e) => {
    if (dismiss && e.target === scrim) { e.preventDefault(); close(); }
  });
  scrim.addEventListener('cancel', (e) => { e.preventDefault(); if (dismiss) close(); });
  if (!native) scrim.addEventListener('keydown', (e) => {
    if (dismiss && e.key === 'Escape') { e.preventDefault(); close(); }
  });
  $('#modal-slot').append(scrim);
  if (native) scrim.showModal();
  else scrim.focus();
  return close;
}

function choose(title, options, message) {
  return new Promise((resolve) => {
    const box = h('div', { class: 'dialog plain' },
      title ? h('h3', null, title) : null,
      message ? h('p', null, message) : null,
      ...options.map((o) => h('button', {
        class: 'opt' + (o.danger ? ' danger' : '') + (o.cancel ? ' cancel' : ''),
        type: 'button', autofocus: o.cancel,
        // Both null (cancel payment) and false (keep order) are deliberate results.
        onclick: () => close(o.value === undefined ? o.label : o.value),
      }, o.label)));
    const close = modal(box, { title, onClose: resolve });
  });
}
function ask(title, { message, placeholder = '', value = '', ok = t('Save'), keyboard } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { class: 'sel', style: { width: '100%' }, placeholder, value,
      inputmode: keyboard, autofocus: true, 'aria-label': placeholder || title });
    const box = h('div', { class: 'dialog plain' }, h('h3', null, title), message ? h('p', null, message) : null, input,
      h('div', { class: 'row' }, h('button', { class: 'opt cancel', style: { flex: 1 }, onclick: () => close() }, t('Cancel')), h('button', { class: 'opt', style: { flex: 1 }, onclick: () => close(input.value) }, ok)));
    const close = modal(box, { title, onClose: resolve });
    input.focus();
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); close(input.value); }
    });
  });
}
function openSheet(build) {
  const box = h('div', { class: 'sheetbox' });
  build(box, () => close());
  const close = modal(box, { sheet: true, title: box.firstElementChild?.textContent });
  return close;
}
function confirmDanger(title, message) { return choose(title, [{ label: t('Cancel the order'), value: true, danger: true }, { label: t('Keep the order'), value: false, cancel: true }], message); }

// ───── Header, page frame, tabs ─────
function header({ gear = false, person = false, back = false, leading = null, trailing = null } = {}) {
  const left = h('div', { class: 'side' });
  const right = h('div', { class: 'side' });
  if (leading) left.append(leading);
  else if (back) left.append(h('button', { class: 'hbtn', 'aria-label': 'Back', onclick: () => { if (history.length > 1) history.back(); else location.hash = '#/front'; } }, icon('chevron.left', 14)));
  else if (gear) left.append(person ? personMenu() : gearButton());
  if (trailing) right.append(trailing);
  else if (gear && person) right.append(gearButton());
  if (lang === 'fa') { /* the page direction flips the two sides by itself */ }
  return h('header', { class: 'header' }, h('div', { class: 'inner' }, left, h('div', { class: 'mark', role: 'img', 'aria-label': 'Petit Pain Bakery' }), right));
}
function headerText(text, onclick) { return h('button', { class: 'hbtn text', onclick }, text); }
function gearButton() { return h('button', { class: 'hbtn', 'aria-label': 'Settings', onclick: openSettings }, icon('gearshape', 15)); }
function personMenu() {
  const name = session.person?.name || session.me?.name || t('Who are you?');
  const b = h('button', { class: 'hbtn pchip' }, icon('person.crop.circle.fill', 15), h('span', null, name), icon('chevron.down', 10));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    popMenu(b, session.people.map((p) => ({ label: p.name, checked: p.id === session.personId, action: () => { session.personId = p.id; window.dispatchEvent(new Event('person-changed')); } })));
  });
  return b;
}

function openSettings() {
  const sheet = h('div', { class: 'fullsheet' });
  $('#modal-slot').append(sheet);
  const close = () => sheet.remove();
  const paint = () => {
    clear(sheet);
    sheet.append(header({ leading: headerText(t('Close'), close) }), settingsBody(close, paint));
  };
  paint();
}
function linkButton(label, onclick) { return h('button', { class: 'btn outline', onclick }, label); }
function settingsBody(close, repaint) {
  const b = session.boot?.bakery;
  const goto = (hash) => () => { close(); location.hash = hash; };
  const body = h('div', { class: 'body narrow col', style: { gap: '14px' } },
    h('div', { class: 'card' },
      h('div', { class: 'serif', style: { fontSize: '22px' } }, session.me?.name || ''),
      h('div', { class: 'grey' }, (session.me?.role || '').replace(/^./, (c) => c.toUpperCase())),
      h('div', { class: 'row grey', style: { gap: '8px' } }, h('span', { class: 'livedot' + (session.live ? ' on' : '') }), session.live ? t('Live updates on') : t('Reconnecting…')),
      segmented(LANGS.map((l) => [l.id, l.own]), lang, async (v) => { setLang(v); if (session.me) api.send('PUT', '/api/me/language', { language: v }).catch(() => { }); repaint(); window.dispatchEvent(new Event('lang-changed')); }),
      session.isStaff ? linkButton(t('Prices and products'), goto('#/prices')) : null,
      session.isStaff ? linkButton(t('People'), goto('#/people')) : null,
      session.approverId ? linkButton(t('Sales'), goto('#/sales')) : null,
      h('div', { class: 'row between' }, h('span', null, t('Voice orders save by themselves')), toggleSwitch(store.get('voiceAutoSave', true), (v) => store.set('voiceAutoSave', v))),
      h('div', { class: 'row between' }, h('span', null, t('Sound and buzz for new orders')), toggleSwitch(session.soundOn, (v) => store.set('soundOn', v))),
      h('div', { class: 'small' }, t('Connected to: %@', location.host)),
      session.isStaff ? linkButton(t('Sold out today'), goto('#/soldout')) : null,
      linkButton(t('Sign out'), async () => { close(); await session.signOut(); window.dispatchEvent(new Event('signed-out')); }),
      h('div', { class: 'divider' }),
      themePicker(repaint)),
    b ? h('div', { class: 'card bakerycard', style: { fontSize: '15px' } },
      h('img', { class: 'wm', src: '/app/wordmark-black.png', alt: 'Petit Pain Bakery' }),
      h('p', null, b.tagline), h('p', { style: { fontWeight: 600 } }, b.address), h('p', null, t('Phone %@', b.phone) + '\n' + b.email),
      h('h5', null, t('Hours')), ...b.hours.map((x) => h('p', null, x)),
      h('h5', null, t('Dietary')), h('p', null, b.dietary),
      h('h5', null, t('About')), h('p', null, b.about),
      h('h5', null, t('Good to know')), ...b.notes.map((x) => h('p', null, '• ' + x))) : null);
  return body;
}
function themePicker(repaint) {
  const cur = store.get('theme', 'classic');
  const wrap = h('div', { class: 'theme' });
  for (const p of PALETTES) {
    const dot = h('button', { class: p.id === cur ? 'on' : '', type: 'button', 'aria-label': p.id, onclick: () => { store.set('theme', p.id); applyTheme(p.id); window.dispatchEvent(new Event('theme-changed')); repaint(); } },
      h('i', { style: { background: p.mark ? `linear-gradient(135deg, ${p.head[0]}, ${p.head[p.head.length - 1]})` : `linear-gradient(135deg, ${p.head[0]} 50%, ${p.glow[0]} 50%)` } }),
      p.mark ? h('span', null, p.mark) : null);
    wrap.append(dot);
  }
  return wrap;
}

function tabbar(active) {
  const tabs = [['new', 'New order', 'plus.circle.fill'], ['front', 'Front', 'list.bullet.rectangle'], ['station', 'My station', 'square.grid.2x2.fill']];
  return h('nav', { class: 'tabbar' }, h('div', { class: 'pill' }, ...tabs.map(([key, label, ic]) =>
    h('a', { class: 'tab' + (active === key ? ' on' : ''), href: '#/' + key }, icon(ic, 22), h('span', { class: 'l' }, t(label))))));
}
function page({ headerOpts = {}, tabs = null, body, narrow = false, extra = [] }) {
  const el = h('div', { class: 'page' + (tabs ? ' withtabs' : '') }, header(headerOpts), ...extra, body);
  if (tabs) el.append(tabbar(tabs));
  return el;
}

// ───── Sign in ─────
function signInScreen(done) {
  const err = h('div', { class: 'err', style: { minHeight: '0' } });
  const user = field({ placeholder: t('Username'), noCap: true, autocomplete: 'username' });
  const pass = field({ placeholder: t('Password'), type: 'password', autocomplete: 'current-password' });
  let busy = false;
  const go = async (u, p) => {
    if (busy) return; busy = true; err.textContent = '';
    try { await session.signIn(u, p); done(); } catch (e) { err.textContent = '⚠ ' + e.message; pass.input.value = ''; }
    busy = false;
  };
  const demoBox = h('div', { class: 'col', style: { gap: '10px' } });
  const langs = h('div', { class: 'langs' }, ...LANGS.map((l) => h('button', { class: l.id === lang ? 'on' : '', onclick: () => { setLang(l.id); window.dispatchEvent(new Event('lang-changed')); } }, l.own)));
  const label = (u) => ({ counter1: 'Front counter staff', cakes: 'Cakes section', bread: 'Bread section', tarts: 'Tarts section', kitchen: 'Kitchen section' })[u];
  api.get('/api/demo').then((d) => {
    if (!d.demo) return;
    demoBox.append(h('div', { class: 'label' }, t('TAP TO TRY THE APP')));
    for (const a of d.accounts.filter((x) => ['counter1', 'cakes', 'tarts', 'bread', 'kitchen'].includes(x.username))) demoBox.append(btn(t(label(a.username)), a.username === 'counter1' ? 'black' : 'outline', () => go(a.username, d.password), { big: a.username === 'counter1' }));
  }).catch(() => { });
  pass.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(user.input.value, pass.input.value); });
  return h('div', { class: 'signin' },
    h('img', { class: 'logo', src: '/app/wordmark-black.png', alt: 'Petit Pain Bakery' }), langs, demoBox, err,
    h('details', { open: true }, h('summary', { style: { fontSize: '17px', fontWeight: 600, padding: '8px 0', cursor: 'pointer', textAlign: 'left' } }, t('Sign in')),
      h('div', { class: 'col', style: { gap: '12px', paddingTop: '10px' } }, user, pass, btn(t('Sign in'), 'black', () => go(user.input.value, pass.input.value)))),
    h('div', { class: 'small', style: { paddingTop: '14px' } },
      h('div', null, '100 Main Street, Springfield · (555) 010-0100'),
      h('div', null, t('Sunday to Thursday 7:00 AM to 6:00 PM · Friday 7:00 AM to 2:00 PM · Saturday closed')),
      h('div', null, t('Every pastry is marked dairy or parve.'))));
}

// ───── Outbox banner (orders saved on this device while offline) ─────
function outboxBanner() {
  const box = h('div');
  const paint = () => {
    clear(box);
    if (outboxBlocked) {
      box.append(h('div', { class: 'outbox', role: 'alert' },
        t('Could not update the waiting list. Check the order before retrying.')));
      return;
    }
    if (!outbox.length) return;
    box.append(h('div', { class: 'outbox' },
      h('div', { class: 'row' }, icon('wifi.exclamationmark', 16), h('span', { class: 'grow', style: { fontSize: '15px', fontWeight: 600 } }, outbox.length === 1 ? t('1 order is saved on this phone and waiting to send.') : t('%d orders are saved on this phone and waiting to send.', outbox.length)),
        h('button', { class: 'pillbtn gold', style: { minHeight: '34px', padding: '0 12px' }, onclick: () => flushOutbox() }, outboxSending ? '…' : t('Send now'))),
      ...outbox.map((e) => h('div', { class: 'row between small' }, h('span', null, `${e.name || t('No name')} · ${String(e.pickupAt).replace('T', ' ')} · ${money(e.total)}`),
        e.problem ? h('span', { class: 'row', style: { color: 'var(--gold)', fontWeight: 600 } }, e.problem, h('button', { style: { fontWeight: 700, color: '#fff' }, onclick: () => discardOutbox(e) }, t('Remove'))) : null))));
  };
  outboxListeners.add(paint);
  box.cleanup = () => outboxListeners.delete(paint);
  paint();
  return box;
}

// ───── Timers: every .cd counts down by itself ─────
function countdownText(secs) {
  if (secs <= 0) { const m = Math.max(1, Math.floor(-secs / 60)); return m >= 60 ? t('late') : t('%d min late', m); }
  if (secs >= 3600) { const hh = Math.floor(secs / 3600), mm = Math.floor((secs % 3600) / 60); return mm === 0 ? t('in %d h', hh) : t('in %d h %d min', hh, mm); }
  if (secs >= 900) return t('in %d min', Math.floor(secs / 60));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}
function pickupCountdown(pickupAt, now, loadedAt) {
  const el = h('span', { class: 'cd', 'data-pickup': pickupAt, 'data-now': now, 'data-loaded': loadedAt });
  paintCountdown(el);
  return el;
}
function paintCountdown(el) {
  const secs = orderSeconds(el.dataset.now, el.dataset.pickup) - Math.floor((Date.now() - Number(el.dataset.loaded)) / 1000);
  el.style.color = countdownColor(secs);
  clear(el).append(icon(secs <= 0 ? 'exclamationmark.circle.fill' : 'clock.fill', 11), countdownText(secs));
}
setInterval(() => document.querySelectorAll('.cd').forEach(paintCountdown), 1000);
setInterval(() => document.querySelectorAll('[data-soon-first]').forEach(paintSoon), 30000);
function paintSoon(el) {
  const mins = orderMinutes(el.dataset.now, el.dataset.soonFirst) - Math.floor((Date.now() - Number(el.dataset.loaded)) / 60000);
  el.classList.toggle('soon', mins <= 60);
}
