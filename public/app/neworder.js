'use strict';

// Compare keyboard spellings with printed sizes without changing the product
// name, price, order details or any text that the customer wants on the cake.
function menuSearch(products, category, input) {
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/(\d)\s*[×x]\s*(?=\d)/g, '$1x')
    .replace(/¼/g, '1/4').replace(/½/g, '1/2')
    .replace(/(\d)\s*[/⁄]\s*(?=\d)/g, '$1/')
    .replace(/(\d)\s*[″”"]/g, '$1"');
  const words = normalize(input).split(/\s+/).filter(Boolean);
  return products.filter(product => {
    if (category !== 'All' && product.category !== category) return false;
    if (!words.length) return true;
    const name = normalize(product.name), family = normalize(product.family);
    return words.every(word => name.includes(word) || family.includes(word));
  });
}

// New order (and Edit order when `editing` is an order). Step 0 picks the products, step 1 is the review.
function newOrderScreen({ editing = null, onDone = () => { }, tabs = 'new' } = {}) {
  const boot = session.boot;
  const S = {
    lines: [], name: '', phone: '', notes: '', date: session.today, time: '', paid: false, method: 'Cash', discount: 0,
    search: '', category: 'All', errors: {}, topError: null, sending: false, token: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random(),
    step: 0, deliver: false, address: '', suggestions: [], dupConfirmed: false, photos: [], heard: '', warnings: [], countdown: null,
  };
  let autoTimer = null, suggestTimer = null, rec = null, voiceState = 'idle', waveTimer = null, voiceText = '';
  const root = h('div');
  const required = (f) => boot.settings.required_fields.includes(f);
  const weekdayOf = (day) => When.parts(day + 'T12:00')?.weekday ?? 0;
  const subtotal = () => S.lines.reduce((s, l) => s + l.price * l.qty, 0);
  const total = () => Math.round(subtotal() * (100 - S.discount) / 100);
  const itemCount = () => S.lines.reduce((s, l) => s + l.qty, 0);
  const hasCustomCake = () => S.lines.some((l) => l.open);
  const instructionsOf = (l) => [l.precut ? 'Pre-cut' : '', l.message.trim()].filter(Boolean).join(', ');
  const people = () => session.people;
  const takerId = () => (people().some((p) => p.id === session.personId) ? session.personId : (people().some((p) => p.id === session.me?.id) ? session.me.id : 0));
  const mins = (s) => { const p = s.split(':').map(Number); return p.length === 2 ? p[0] * 60 + p[1] : 0; };
  const timeChoices = () => {
    if (!S.date) return [];
    const range = boot.settings.hours[String(weekdayOf(S.date))] || [boot.settings.pickup_start, boot.settings.pickup_end];
    const nowMins = S.date === session.today ? mins(boot.now.slice(11, 16)) : -1;
    const out = [];
    for (let m = mins(range[0]); m <= mins(range[1]); m += Math.max(5, boot.settings.pickup_step_minutes)) {
      const v = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      if (m > nowMins) out.push([v, When.clock(v)]);
    }
    return out;
  };
  const deptName = (p) => p.department_ids.map((id) => boot.departments.find((d) => d.id === id)).filter(Boolean).map((d) => t(d.name)).join(' + ');
  const nextOpenDay = () => {
    let day = session.today;
    const r = boot.settings.hours[String(weekdayOf(day))];
    if (r && mins(boot.now.slice(11, 16)) >= mins(r[1])) day = When.addDays(day, 1);
    for (let i = 0; i < 7; i++) { if (boot.settings.closed_weekdays.includes(weekdayOf(day))) day = When.addDays(day, 1); else break; }
    return day;
  };

  // ── Prepare ──
  if (editing) {
    const o = editing;
    Object.assign(S, { name: o.customer_name, phone: o.customer_phone, notes: o.notes, address: o.delivery_address || '', deliver: !!o.delivery_address, discount: o.discount_percent || 0, date: o.pickup_at.slice(0, 10), time: o.pickup_at.slice(11, 16), step: 1 });
    S.lines = o.items.map((i) => {
      const p = session.product(i.product_id);
      const parts = String(i.instructions || '').split(', ');
      const pre = parts[0] === 'Pre-cut'; if (pre) parts.shift();
      return { id: crypto.randomUUID?.() || Math.random(), productId: i.product_id || 0, name: i.name, price: i.unit_price_cents || 0, qty: i.qty, message: parts.join(', '), precut: pre, asks: !!p?.asks_inscription, canPrecut: !!p?.can_precut, open: !!p?.open_price };
    });
  } else S.date = nextOpenDay();

  const newLine = (p, price, open = false) => ({ id: crypto.randomUUID?.() || Math.random(), productId: p.id, name: p.name, price, qty: 1, message: '', precut: false, asks: !!p.asks_inscription, canPrecut: !!p.can_precut, open });

  // ── Header and frame ──
  const frame = h('div');
  const headerOpts = () => ({
    gear: !editing,
    leading: editing ? headerText(t('Close'), () => onDone(false)) : null,
    trailing: S.step === 1 ? headerText(t('Add items'), () => { S.step = 0; S.topError = null; render(); }) : null,
  });
  const fixedBits = h('div');
  const el = h('div', { class: 'page' + (tabs ? ' withtabs' : '') }, frame, root, fixedBits);
  if (tabs) el.append(tabbar(tabs));

  function render() {
    clear(frame).append(header(headerOpts()));
    clear(root);
    clear(fixedBits);
    if (S.step === 0) productsScreen(); else reviewScreen();
    paintFixed();
  }

  // ── Fixed controls: summary bar, speak button, listening card ──
  function paintFixed() {
    clear(fixedBits);
    if (S.step === 0 && S.lines.length) {
      fixedBits.append(h('div', { class: 'sumbar' },
        h('div', { class: 'chips' }, ...S.lines.map((l) => h('span', null, `${l.qty}× ${l.name}`))),
        h('button', { class: 'btn gold big', onclick: () => { S.step = 1; S.topError = null; render(); } }, h('span', { class: 'sp' }, itemCount() === 1 ? t('Review order · 1 item') : t('Review order · %d items', itemCount())), h('span', { class: 'pr' }, money(subtotal())))));
    }
    if (S.step === 0 && !editing && voiceState === 'idle') {
      fixedBits.append(h('button', { class: 'speak' + (S.lines.length ? ' up' : ''), 'aria-label': 'Speak an order', onclick: toggleSpeak }, icon('mic.fill', 24)));
    }
    if (voiceState !== 'idle') fixedBits.append(listeningCard());
  }

  // ── Step 0: products ──
  function productsScreen() {
    const searchField = field({ placeholder: t('Search products…'), mic: true, noCap: true, value: S.search, onInput: (v) => { S.search = v; paintTiles(); } });
    const catsBox = h('div', { class: 'cats' });
    const tilesBox = h('div', { class: 'tiles' });
    const categories = ['All', ...[...new Set(boot.products.map((p) => p.category))]];
    const paintCats = () => { clear(catsBox).append(...categories.map((c) => h('button', { class: 'cat' + (S.category === c ? ' on' : ''), onclick: () => { S.category = c; paintCats(); paintTiles(); } }, c))); };
    const shown = () => menuSearch(boot.products, S.category, S.search);
    const paintTiles = () => {
      clear(tilesBox);
      const products = shown();
      const families = new Map();
      for (const p of products) if (p.family) (families.get(p.family) || families.set(p.family, []).get(p.family)).push(p);
      const seen = new Set();
      for (const p of products) {
        const group = families.get(p.family);
        if (p.family && group && group.length > 1) {
          if (seen.has(p.family)) continue; seen.add(p.family);
          tilesBox.append(tile({ title: p.family, prices: group.map((x) => `${x.size_label.replace(/\s*\([^)]*\)$/, '')}  ${money(x.price_cents)}`), image: group.map((x) => x.image).find(Boolean), label: p.label, to: deptName(p), action: () => sizeChooser(p.family) }));
        } else tilesBox.append(tile({ title: p.name, prices: [p.open_price ? t('Type the price') : money(p.price_cents)], image: p.image, label: p.sold_out ? t('SOLD OUT TODAY') : p.label, to: deptName(p), action: () => add(p) }));
      }
      if (!tilesBox.children.length) tilesBox.append(h('div', { class: 'empty', style: { gridColumn: '1 / -1' } }, t('Nothing here.')));
    };
    paintCats(); paintTiles();
    root.append(h('div', { class: 'body col', style: { gap: '10px', paddingBottom: S.lines.length ? '170px' : '20px' } }, searchField, catsBox, tilesBox));
  }
  function tile(x) {
    return h('button', { class: 'tile', type: 'button', onclick: x.action },
      x.image ? productPhoto(x.image, 'ph') : null,
      h('div', { class: 'tt' }, x.title),
      ...x.prices.map((p) => h('div', { class: 'pr' }, p)),
      x.label ? chip(x.label, x.label === t('SOLD OUT TODAY') ? 'solidBlack' : x.label === 'Dairy' ? 'goldOutline' : 'goldSoft') : null,
      h('div', { class: 'to' }, x.to));
  }
  function sizeChooser(family) {
    const sizes = boot.products.filter((p) => p.family === family);
    const img = sizes.map((p) => p.image).find(Boolean);
    const close = modal(h('div', { class: 'dialog' },
      img ? h('div', { class: 'sizeph' }, h('img', { src: img, alt: '' })) : null,
      h('div', { class: 'serif', style: { fontSize: '26px', textAlign: 'center' } }, family),
      h('div', { class: 'grey', style: { textAlign: 'center', fontSize: '16px', fontWeight: 600 } }, t('Pick a size to add to the order')),
      ...sizes.map((p) => h('button', { class: 'sizeopt', onclick: () => { close(); add(p); } }, h('span', null, p.size_label.replace(/\s*\([^)]*\)$/, ''), servesPeople(p.size_label) ? h('small', { style: { display: 'block', opacity: 0.8 } }, servesPeople(p.size_label)) : null), h('span', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, money(p.price_cents), icon('plus', 22)))),
      h('button', { class: 'opt cancel', style: { minHeight: '40px', fontSize: '17px', fontWeight: 600, color: 'var(--gold-deep)' }, onclick: () => close() }, t('Cancel'))), { title: family });
  }
  async function add(p) {
    if (p.open_price) {
      const text = await ask(t('Price quoted'), { message: p.name, placeholder: t('Price in dollars'), ok: t('Add'), keyboard: 'decimal' });
      const c = text === null ? null : centsOf(text);
      if (c && c > 0) { S.lines.push(newLine(p, c, true)); afterAdd(p); }
      return;
    }
    if (p.sold_out) toast(t('%@ is sold out today. Check with the section before promising it.', p.family || p.name), { urgent: true });
    const i = S.lines.findIndex((l) => l.productId === p.id && !l.message && !l.precut && !p.asks_inscription);
    if (i >= 0) S.lines[i].qty += 1; else S.lines.push(newLine(p, p.price_cents));
    afterAdd(p);
  }
  function afterAdd(p) { toast(t('Added to the order: %@ · %d in the order', p.name, itemCount()), { quick: true }); delete S.errors.items; paintFixed(); const b = root.querySelector('.body'); if (b) b.style.paddingBottom = '170px'; }

  // ── Voice ──
  async function toggleSpeak() {
    if (voiceState === 'idle') {
      voiceText = '';
      rec = listen({ continuous: true, interim: (txt) => { voiceText = txt; const el = document.querySelector('.listen .heard'); if (el) { el.textContent = txt || ''; } }, ended: (txt, failed) => { if (failed && failed !== 'aborted' && voiceState === 'listening') { voiceState = 'idle'; stopWave(); paintFixed(); toast(t('The microphone is not available. Check Settings → Bakery Orders → Microphone.'), { urgent: true }); } } });
      if (!rec) { toast(t('The microphone is not available. Check Settings → Bakery Orders → Microphone.'), { urgent: true }); return; }
      voiceState = 'listening'; startWave(); paintFixed();
    } else if (voiceState === 'listening') {
      const r = rec; rec = null;
      voiceState = 'writing'; stopWave(); paintFixed();
      await new Promise((res) => { if (!r) return res(); const prev = r.onend; r.onend = (...a) => { prev?.(...a); res(); }; try { r.stop(); } catch { res(); } setTimeout(res, 1500); });
      await applyHeard(voiceText);
    }
  }
  function cancelVoice() { try { rec?.abort(); } catch { } rec = null; voiceState = 'idle'; stopWave(); paintFixed(); }
  function startWave() { stopWave(); waveTimer = setInterval(() => { document.querySelectorAll('.wave i').forEach((b, i) => { b.style.height = (8 + Math.random() * (10 + (i * 7) % 26)) + 'px'; }); }, 110); }
  function stopWave() { clearInterval(waveTimer); waveTimer = null; }
  function listeningCard() {
    if (voiceState === 'listening') return h('div', { class: 'listen' },
      h('div', { class: 'wave' }, ...Array.from({ length: 14 }, () => h('i'))),
      h('div', { style: { fontSize: '20px', fontWeight: 700 } }, t('Listening…')),
      h('div', { class: 'grey', style: { fontSize: '15px', fontWeight: 600, textAlign: 'center' } }, t('Say the name, what they want, the day and time.')),
      h('div', { class: 'heard grey', style: { fontSize: '17px', fontStyle: 'italic', opacity: 0.7, textAlign: 'center' } }, voiceText || ''),
      h('div', { class: 'row' }, btn(t('Cancel'), 'outline', cancelVoice), btn(t('Done'), 'gold', toggleSpeak)));
    return h('div', { class: 'listen' }, spinner(), h('div', null, t('Writing the order…')));
  }
  async function applyHeard(spoken) {
    const heard = String(spoken).replace(/\[[A-Za-z_ ]*\]|\([A-Za-z_ ]*\)/g, '').trim();
    voiceState = 'idle';
    if (!heard) { paintFixed(); toast(t('I did not catch that. Try again.'), { urgent: true }); return; }
    try {
      const { draft } = await api.send('POST', '/api/voice-order', { text: heard });
      S.lines = draft.items.map((i) => {
        const pre = i.instructions.startsWith('Pre-cut');
        const rest = pre ? i.instructions.slice(7).replace(/^[, ]+|[, ]+$/g, '') : i.instructions;
        return { id: crypto.randomUUID?.() || Math.random(), productId: i.product_id, name: i.name, price: i.price_cents, qty: i.qty, message: rest, precut: pre, asks: i.asks_inscription, canPrecut: i.can_precut, open: false };
      });
      S.name = draft.customer_name; S.phone = draft.customer_phone; S.paid = draft.paid;
      if (draft.payment_method) S.method = draft.payment_method;
      S.discount = draft.discount_percent;
      const warnings = [...draft.warnings];
      if (draft.pickup_at.length >= 16) {
        S.date = draft.pickup_at.slice(0, 10);
        const wanted = draft.pickup_at.slice(11, 16);
        if (timeChoices().some((c) => c[0] === wanted)) S.time = wanted; else { S.time = ''; warnings.push(t('The bakery is not open at %@ that day.', When.clock(wanted))); }
      }
      S.heard = heard; S.warnings = warnings; S.topError = null; S.errors = {}; S.step = 1;
      render();
      const ready = !warnings.length && S.lines.length && S.time && (!required('customer_name') || S.name) && (!required('customer_phone') || S.phone);
      if (ready && store.get('voiceAutoSave', true)) startAutoSave();
    } catch { paintFixed(); toast(t('Could not turn that into an order. Try again.'), { urgent: true }); }
  }
  function startAutoSave() {
    cancelAuto(); S.countdown = 6; paintAuto();
    autoTimer = setInterval(() => { S.countdown -= 1; if (S.countdown < 0) { cancelAuto(); send(); } else paintAuto(); }, 1000);
  }
  function cancelAuto() { clearInterval(autoTimer); autoTimer = null; S.countdown = null; paintAuto(); }
  let autoBox = null;
  function paintAuto() { if (!autoBox) return; clear(autoBox); if (S.countdown !== null) autoBox.append(h('div', { class: 'autosave' }, icon('timer', 16), h('span', null, t('Saving in %d… tap anywhere to stop', Math.max(0, S.countdown))), h('button', { onclick: cancelAuto }, t('Stop')))); }

  // ── Step 1: review ──
  let errBoxTop, heardBox, nameF, phoneF, dateInput, timeSel, fieldErr, suggBox, quickBox, linesBox, numberRow, addrBox, payBox, discBox, totalRow, confirmBtn;
  function reviewScreen() {
    const rule = () => h('div', { class: 'divider' });
    errBoxTop = h('div'); heardBox = h('div'); fieldErr = h('div'); suggBox = h('div'); quickBox = h('div'); linesBox = h('div'); numberRow = h('div'); addrBox = h('div'); payBox = h('div'); discBox = h('div'); totalRow = h('div'); autoBox = h('div');

    nameF = field({ placeholder: t('Name') + (required('customer_name') ? '' : ' ' + t('(optional)')), mic: true, value: S.name, error: !!S.errors.customer_name, onInput: (v) => { S.name = v; delete S.errors.customer_name; paintErrors(); if (!S.phone) suggest(v); paintNumberRow(); } });
    phoneF = field({ placeholder: t('Phone') + (required('customer_phone') ? '' : ' ' + t('(optional)')), mic: true, digits: true, type: 'tel', inputmode: 'tel', value: S.phone, error: !!S.errors.customer_phone, onInput: (v) => { S.phone = v; delete S.errors.customer_phone; paintErrors(); lookUp(v); suggest(v); paintNumberRow(); } });
    dateInput = h('input', { type: 'date', class: 'sel', min: session.today, value: S.date, style: { minWidth: '150px' } });
    dateInput.value = S.date;
    dateInput.addEventListener('input', updatePickup);
    dateInput.addEventListener('change', updatePickup);
    timeSel = h('select', { class: 'sel', style: { flex: 1, minWidth: 0 } });
    timeSel.addEventListener('change', () => { S.time = timeSel.value; delete S.errors.pickup_at; paintTime(); paintErrors(); });

    const noteF = field({ placeholder: t('Note for this order'), mic: true, value: S.notes, onInput: (v) => { S.notes = v; } });
    const addrF = field({ placeholder: t('Delivery address'), mic: true, value: S.address, onInput: (v) => { S.address = v; } });
    const deliverToggle = toggleSwitch(S.deliver, (v) => { S.deliver = v; paintAddr(addrF); }, false);
    deliverToggle.classList.add('gold');
    confirmBtn = btn(S.sending ? t('Sending…') : editing ? t('Save changes') : t('Confirm order'), 'black', () => send(), { big: true });

    const rowFields = h('div', { class: 'col', style: { gap: '8px' } },
      h('div', { class: 'row' }, h('div', { class: 'grow' }, nameF), dateInput),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, phoneF), h('div', { class: 'row', style: { flex: 1, minWidth: 0 } }, timeSel)));

    root.append(h('div', { class: 'body narrow col', style: { gap: '8px' }, onclick: () => { if (S.countdown !== null) cancelAuto(); } },
      errBoxTop, heardBox,
      editing ? h('div', { class: 'heard', style: { fontWeight: 600, color: 'var(--black)' } }, t('Editing order #%d', editing.daily_number ?? editing.number)) : null,
      rowFields, fieldErr,
      !editing ? suggBox : null, !editing ? quickBox : null,
      rule(), linesBox, rule(), noteF,
      h('div', { class: 'row' }, numberRow, h('div', { class: 'grow' }), h('span', null, t('Delivery')), deliverToggle),
      addrBox, !editing ? payBox : null, discBox, totalRow, autoBox, confirmBtn));
    paintErrors(); paintHeard(); paintTime(); paintQuick(); paintSuggestions(); paintLines(); paintNumberRow(); paintAddr(addrF); paintPay(); paintDiscount(); paintTotal(); paintAuto();
  }
  function paintErrors() {
    if (!errBoxTop) return;
    clear(errBoxTop); if (S.topError) errBoxTop.append(h('div', { class: 'errbar', role: 'alert', style: { fontSize: '14px', fontWeight: 700, padding: '8px' } }, S.topError));
    setFieldError(nameF, S.errors.customer_name); setFieldError(phoneF, S.errors.customer_phone);
    timeSel.classList.toggle('error', !!S.errors.pickup_at); dateInput.classList.toggle('error', !!S.errors.pickup_at);
    clear(fieldErr); const e = S.errors.customer_name || S.errors.customer_phone || S.errors.pickup_at; if (e) fieldErr.append(h('div', { class: 'note-err' }, e));
    const li = linesBox.querySelector('.items-err'); if (li) li.textContent = S.errors.items || '';
  }
  function paintHeard() {
    clear(heardBox); if (!S.heard) return;
    heardBox.append(h('div', { class: 'heard' }, h('div', { class: 'grow col', style: { gap: '3px' } }, h('div', null, '🎙 ' + S.heard), ...S.warnings.map((w) => h('div', { class: 'w' }, '• ' + w))), h('button', { 'aria-label': t('Cancel this order'), style: { color: 'var(--gold-deep)' }, onclick: startOver }, icon('xmark.circle.fill', 24))));
  }
  function updatePickup() {
    if (S.countdown !== null) cancelAuto();
    S.date = dateInput.value;
    if (!timeChoices().some(([value]) => value === S.time)) S.time = '';
    delete S.errors.pickup_at;
    paintTime(); paintQuick(); paintNumberRow(); paintErrors();
  }
  function paintTime() {
    timeSel.disabled = !S.date;
    clear(timeSel);
    timeSel.append(h('option', { value: '' }, t('Choose time')), ...timeChoices().map(([v, l]) => h('option', { value: v }, l)));
    timeSel.value = S.time;
  }
  function paintQuick() {
    clear(quickBox);
    const closed = boot.settings.closed_weekdays; const days = []; let d = session.today;
    while (days.length < 5) { if (!closed.includes(weekdayOf(d))) days.push(d); d = When.addDays(d, 1); if (d > When.addDays(session.today, 14)) break; }
    const label = (day) => day === session.today ? t('Today') : day === When.addDays(session.today, 1) ? t('Tomorrow') : When.dayLabel(day, { weekday: 'short', day: 'numeric' });
    quickBox.append(h('div', { class: 'scroll-x' }, ...days.map((day) => h('button', { class: 'qchip' + (S.date === day ? ' on' : ''), onclick: () => { dateInput.value = day; updatePickup(); } }, label(day)))));
  }
  function suggest(value) {
    clearTimeout(suggestTimer);
    const digits = String(value).replace(/\D/g, '');
    if (editing || !(digits.length >= 3 || (!digits.length && String(value).trim().length >= 2))) { S.suggestions = []; paintSuggestions(); return; }
    const q = digits.length >= 3 ? digits : String(value).trim();
    suggestTimer = setTimeout(async () => { try { S.suggestions = (await api.get('/api/customers?q=' + encodeURIComponent(q))).customers; paintSuggestions(); } catch { } }, 220);
  }
  function paintSuggestions() {
    if (!suggBox) return; clear(suggBox);
    const digits = S.phone.replace(/\D/g, '');
    const shown = S.suggestions.filter((c) => !(c.phone.replace(/\D/g, '') === digits && c.name === S.name));
    if (!shown.length) return;
    suggBox.append(h('div', { class: 'scroll-x' }, ...shown.map((c) => h('button', { class: 'sugg', onclick: () => { S.phone = c.phone; S.name = c.name; S.suggestions = []; nameF.input.value = c.name; phoneF.input.value = c.phone; paintSuggestions(); paintNumberRow(); } }, icon('person.crop.circle', 14), `${c.name || '—'} · ${prettyPhone(c.phone)}`))));
  }
  async function lookUp(value) {
    const digits = String(value).replace(/\D/g, '');
    if (editing || S.name || digits.length < 10) return;
    try {
      const found = (await api.get('/api/orders?q=' + digits)).orders;
      const m = found.find((o) => o.customer_phone.replace(/\D/g, '') === digits && o.customer_name);
      if (m && !S.name) { S.name = m.customer_name; nameF.input.value = m.customer_name; paintNumberRow(); }
    } catch { }
  }
  function paintLines() {
    clear(linesBox);
    if (!S.lines.length) linesBox.append(h('div', { class: 'grey', style: { textAlign: 'center', paddingTop: '12px' } }, t('Tap a product below to add it.')));
    for (const l of S.lines) {
      const qty = h('b', null, String(l.qty));
      const minus = h('button', { 'aria-label': 'Less', class: l.qty <= 1 ? 'dim' : '' }, icon(l.qty <= 1 ? 'trash' : 'minus', 15));
      const price = h('span', { style: { fontSize: '17px', fontWeight: 600 } }, money(l.price * l.qty));
      minus.addEventListener('click', () => { l.qty -= 1; if (l.qty < 1) S.lines = S.lines.filter((x) => x.id !== l.id); paintLines(); paintTotal(); });
      const plus = h('button', { class: 'plus', 'aria-label': 'More' }, icon('plus', 15));
      plus.addEventListener('click', () => { l.qty = Math.min(999, l.qty + 1); qty.textContent = l.qty; price.textContent = money(l.price * l.qty); paintTotal(); });
      const extras = h('div', { class: 'row' });
      if (l.asks) { const f = h('input', { class: 'smallfield', placeholder: t('Message (optional)'), value: l.message }); f.value = l.message; f.addEventListener('input', () => { l.message = f.value; }); extras.append(h('div', { style: { position: 'relative', flex: 1, display: 'flex' } }, f, h('span', { style: { position: 'absolute', right: '5px', top: '5px' } }, micButton(f, { size: 26 })))); }
      if (l.canPrecut) { const pc = h('button', { class: 'toggle-chip' + (l.precut ? ' on' : ''), onclick: () => { l.precut = !l.precut; pc.classList.toggle('on', l.precut); } }, t('Pre-cut')); extras.append(pc); }
      linesBox.append(h('div', { class: 'line' },
        h('div', { class: 'row', style: { gap: '8px' } }, productPhoto(session.product(l.productId)?.image, 'thumb44', 'birthday.cake', 18), h('div', { class: 'stepper' }, minus, qty, plus), h('div', { class: 'grow', style: { fontSize: '17px', fontWeight: 600 } }, l.name), price),
        l.asks || l.canPrecut ? extras : null));
    }
    linesBox.append(h('div', { class: 'items-err note-err' }, S.errors.items || ''));
    if (editing === null) { /* the photo button follows the lines */ }
    paintTotal();
  }
  function paintNumberRow() {
    if (!numberRow) return; clear(numberRow);
    numberRow.className = 'row';
    numberRow.append(h('span', { class: 'serif', style: { fontSize: '22px' } }, `#${editing ? (editing.daily_number ?? editing.number) : ((boot.daily_counts?.[S.date] ?? 0) + 1)}`));
    if (!editing && (S.lines.length || S.name || S.phone)) numberRow.append(h('button', { class: 'row', style: { gap: '6px', fontSize: '14px', fontWeight: 600, padding: '0 12px', minHeight: '34px', background: 'var(--gold-soft)', color: 'var(--gold-deep)', borderRadius: '999px' }, onclick: startOver }, icon('arrow.counterclockwise', 14), t('Start over')));
  }
  function paintAddr(addrF) { clear(addrBox); if (S.deliver) addrBox.append(addrF); }
  function paintPay() {
    clear(payBox); payBox.className = 'row';
    const methodSel = h('select', { class: 'sel' }, ...PAYMENT_METHODS.map((m) => h('option', { value: m }, t(m))));
    methodSel.value = S.method; methodSel.addEventListener('change', () => { S.method = methodSel.value; });
    payBox.append(h('div', { class: 'grow' }, segmented([[false, t('Not paid')], [true, t('Paid')]], S.paid, (v) => { S.paid = v === true || v === 'true'; paintPay(); })), S.paid ? methodSel : null);
  }
  function paintDiscount() {
    clear(discBox); discBox.className = 'row'; discBox.style.gap = '6px';
    for (const d of (boot.discounts || [0, 10, 15, 20, 50])) discBox.append(h('button', { class: 'dchip' + (S.discount === d ? ' on' : ''), style: d === 50 ? { flex: 1.8, fontSize: '12px' } : null, onclick: () => { S.discount = d; paintDiscount(); paintTotal(); } }, d === 0 ? t('None') : d === 50 ? t('Employee 50%') : `${d}%`));
  }
  function paintTotal() {
    if (!totalRow) return; clear(totalRow); totalRow.className = 'row';
    const photoBtn = (() => {
      if (editing || !hasCustomCake()) return null;
      const input = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
      input.addEventListener('change', async () => { const out = []; for (const f of [...input.files].slice(0, 3)) { const j = await shrinkJpeg(f); if (j) out.push(j); } S.photos = out; paintTotal(); });
      return h('button', { class: 'row', style: { minWidth: '36px', minHeight: '34px', padding: S.photos.length ? '0 6px' : '0', justifyContent: 'center', gap: '3px', borderRadius: '999px', border: '1.5px solid var(--line)', background: S.photos.length ? 'var(--gold-deep)' : 'var(--gold-soft)', color: S.photos.length ? '#fff' : 'var(--gold-deep)', fontWeight: 800, fontSize: '13px' }, 'aria-label': t('Add a photo'), onclick: () => input.click() }, icon(S.photos.length ? 'camera.fill' : 'camera', 15), S.photos.length ? String(S.photos.length) : null, input);
    })();
    const taker = (!editing && people().length) ? (() => {
      const id = takerId();
      const b = h('button', { class: 'taker' + (id === 0 ? ' none' : '') }, icon('person.fill', 12), people().find((p) => p.id === id)?.name || t('Who is taking this?'), icon('chevron.up.chevron.down', 10));
      b.addEventListener('click', (e) => { e.stopPropagation(); popMenu(b, people().map((p) => ({ label: p.name, checked: p.id === id, action: () => { session.personId = p.id; window.dispatchEvent(new Event('person-changed-quiet')); paintTotal(); } }))); });
      return b;
    })() : null;
    totalRow.append(taker, photoBtn, S.discount > 0 ? h('span', { class: 'grey', style: { fontSize: '14px' } }, `${money(subtotal())} − ${S.discount}%`) : null, h('div', { class: 'grow' }), h('span', { class: 'serif', style: { fontSize: '26px' } }, money(total())));
  }

  function shrinkJpeg(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file); const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.72).split(',')[1]);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  function startOver() {
    cancelAuto(); clearTimeout(suggestTimer);
    Object.assign(S, { errors: {}, topError: null, heard: '', warnings: [], step: 0, lines: [], name: '', phone: '', notes: '', time: '', paid: false, discount: 0, deliver: false, address: '', photos: [], suggestions: [], dupConfirmed: false, token: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random() });
    S.date = nextOpenDay();
    render();
  }
  function resetAfterSend() {
    cancelAuto();
    Object.assign(S, { errors: {}, topError: null, heard: '', warnings: [], step: 0, lines: [], name: '', phone: '', notes: '', time: '', paid: false, discount: 0, deliver: false, address: '', photos: [], suggestions: [], dupConfirmed: false, token: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random() });
    S.date = nextOpenDay();
  }

  async function findDuplicate() {
    const digits = S.phone.replace(/\D/g, '');
    if (editing || S.dupConfirmed || digits.length < 7) return null;
    try {
      const found = (await api.get(`/api/orders?q=${digits}&from=${S.date}&to=${S.date}&status=open,ready`)).orders;
      return found.find((o) => o.customer_phone.replace(/\D/g, '') === digits && o.pickup_at.slice(0, 10) === S.date) || null;
    } catch { return null; }
  }
  async function send() {
    if (S.sending) return;
    const missing = {};
    if (required('customer_name') && !S.name.trim()) missing.customer_name = t('Enter the customer name.');
    if (required('customer_phone') && !S.phone.replace(/\D/g, '')) missing.customer_phone = t('Enter the customer phone number.');
    if (!S.date || !S.time || dateInput.value !== S.date) missing.pickup_at = t('Choose the pickup date and time.');
    if (!S.lines.length) missing.items = t('Add at least one product.');
    if (Object.keys(missing).length) {
      S.errors = missing;
      S.topError = Object.keys(missing).length === 1 ? t('Not sent yet. One thing needs fixing.') : t('Not sent yet. %d things need fixing.', Object.keys(missing).length);
      if (S.step === 1) paintErrors();
      return;
    }
    S.sending = true; confirmBtn?.setAttribute('disabled', '');
    try {
      const pickup = S.date + 'T' + S.time;
      const dup = await findDuplicate();
      // The cashier can still revise pickup while the duplicate check is pending.
      if (pickup !== S.date + 'T' + S.time || dateInput.value !== S.date) return;
      if (dup) {
        const pick = await choose(t('%@ already has order #%d for this day.', dup.customer_name || t('This customer'), dup.daily_number ?? dup.number), [{ label: t('Save as a new order'), value: 'new' }, { label: t('Cancel'), value: null, cancel: true }]);
        if (pick === 'new') { S.dupConfirmed = true; S.sending = false; confirmBtn?.removeAttribute('disabled'); return send(); }
        return;
      }
      const body = { customer_name: S.name, customer_phone: S.phone, notes: S.notes, pickup_at: S.time ? `${S.date}T${S.time}` : '', delivery_address: S.deliver ? S.address : '', discount_percent: S.discount,
        items: S.lines.map((l) => ({ product_id: l.productId, qty: l.qty, instructions: instructionsOf(l), ...(l.open ? { price_cents: l.price } : {}) })) };
      const approver = session.approverId; if (approver) body.approver_id = approver;
      if (editing) body.revision = editing.revision;
      else { const tk = takerId(); if (tk > 0) body.taken_by = tk; body.client_token = S.token; body.payment_status = S.paid ? 'paid' : 'unpaid'; body.payment_method = S.paid ? S.method : ''; }
      try {
        const result = editing ? await api.send('PUT', `/api/orders/${editing.id}`, body) : await api.send('POST', '/api/orders', body);
        const order = result.order, code = order.daily_number ?? order.number;
        if (!editing && !result.duplicate) {
          for (const jpeg of S.photos) { try { await api.send('POST', `/api/orders/${order.id}/photos`, { image_base64: jpeg }); } catch { } }
          if (S.phone.replace(/\D/g, '')) {
            const phone = S.phone, name = S.name;
            const pick = await choose(t('Text %@ the confirmation?', name || t('the customer')), [{ label: t('Text now'), value: 'text' }, { label: t('Not now'), value: null, cancel: true }]);
            if (pick === 'text') location.href = smsURL(phone, session.confirmMessage(code, order.pickup_at, order.total_cents));
          }
        }
        toast(result.duplicate ? t('Order #%d was already sent. Nothing was duplicated.', code) : editing ? t('Order #%d updated.', code) : t('Order #%d confirmed.', code), { orderId: order.id });
        session.ordersTab = S.date > When.addDays(session.today, 6) ? 'later' : 'day:' + S.date;
        if (!editing) { resetAfterSend(); await session.loadBoot(); }
        cancelAuto();
        onDone(true);
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        if (e.status === 0 && !editing) {
          if (!addToOutbox(body, S.token, S.name, S.time ? `${S.date}T${S.time}` : S.date, total())) {
            S.topError = t('Offline save failed. Keep this page open. Reconnect and check the order before retrying.');
            paintErrors();
            toast(S.topError, { urgent: true });
            return;
          }
          toast(t('No connection. The order is saved on this phone and will send by itself.'), { urgent: true });
          resetAfterSend(); session.ordersTab = null; onDone(true);
        } else {
          S.errors = e.fields || {};
          S.topError = Object.keys(S.errors).length === 0 ? e.message : (Object.keys(S.errors).length === 1 ? t('Not sent yet. One thing needs fixing.') : t('Not sent yet. %d things need fixing.', Object.keys(S.errors).length));
          if (S.step === 1) paintErrors();
        }
      }
    } finally { S.sending = false; confirmBtn?.removeAttribute('disabled'); }
  }

  render();
  return { el, cleanup() { cancelAuto(); stopWave(); try { rec?.abort(); } catch { } clearTimeout(suggestTimer); } };
}

function servesPeople(size) {
  if (size === 'Individual') return t('1 person');
  const m = size.match(/\((\d+–\d+)\)$/);
  const n = m ? m[1] : /^(6×6|6″)/.test(size) ? '6–8' : /^(8×8|8″)/.test(size) ? '8–10' : /^9″/.test(size) ? '10–12' : '';
  return n ? `${n} ${t('people')}` : '';
}
