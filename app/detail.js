'use strict';

function orderDetailScreen(orderId) {
  let order = null, error = null, nowAtLoad = '', loadedAt = Date.now();
  let payOpen = false, histOpen = false, amountText = '', payNote = '', method = 'Cash', payError = null;
  const box = h('div', { class: 'body narrow col', style: { gap: '14px' } });
  const el = page({ headerOpts: { back: true }, body: box });

  async function load() {
    try { order = (await api.get(`/api/orders/${orderId}`)).order; nowAtLoad = bakeryNow(session.tz); loadedAt = Date.now(); error = null; }
    catch (e) { if (!order) error = e.message; }
    paint();
  }
  const code = () => order.daily_number ?? order.number;
  const run = async (fn, okText) => { try { await fn(); if (okText) toast(okText, { quick: true }); } catch (e) { toast(e.message, { urgent: true }); } await load(); };

  function paint() {
    clear(box);
    if (error) box.append(errBox(error));
    if (!order) { if (!error) box.append(spinner()); return; }
    const o = order, today = session.today, live = o.status === 'open' || o.status === 'ready';

    const noteBtn = (!o.notes && !live) ? null : h('button', { class: 'notebtn' + (o.notes ? '' : ' empty'), disabled: !live, onclick: async () => {
      const v = await ask(t('Note for this order'), { placeholder: t('Allergies, details…'), value: o.notes });
      if (v !== null) run(() => api.send('POST', `/api/orders/${orderId}/note`, { note: v }));
    } }, icon('note.text', 16), h('span', { class: 'grow' }, o.notes || t('Add a note')));

    const hasOpenItem = o.items.some((i) => session.product(i.product_id)?.open_price);
    const photoInput = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
    photoInput.addEventListener('change', async () => {
      for (const f of [...photoInput.files].slice(0, 3)) { const j = await shrinkPhoto(f); if (j) { try { await api.send('POST', `/api/orders/${orderId}/photos`, { image_base64: j }); } catch (e) { toast(e.message, { urgent: true }); } } }
      load();
    });

    box.append(h('div', { class: 'panel' },
      h('div', { class: 'row between', style: { alignItems: 'baseline' } },
        h('div', { class: 'col', style: { gap: '2px' } }, h('div', { class: 'd-when' }, When.pickup(o.pickup_at, today)), o.was_pickup && live ? oldLine(When.pickup(o.was_pickup, today)) : null),
        h('div', { class: 'd-num' }, `#${code()}`)),
      h('div', { class: 'flow' },
        chip(o.status === 'ready' ? t('Ready for pickup') : o.status === 'open' ? t('Open') : o.status === 'collected' ? t('Picked up') : t('Canceled'), o.status === 'ready' ? 'solidGold' : o.status === 'canceled' ? 'grey' : o.status === 'open' ? 'goldSoft' : 'plain'),
        chip(o.payment_status === 'paid' ? t('Paid') : o.balance_cents > 0 && o.paid_cents > 0 ? t('%@ due', money(o.balance_cents)) : t('Not paid'), o.payment_status === 'paid' ? 'goldSoft' : 'solidBlack'),
        o.discount_percent > 0 ? chip(o.discount_percent === 50 ? t('Employee 50%') : `${o.discount_percent}%`, 'goldOutline') : null),
      h('div', { class: 'row' },
        h('div', { style: { fontSize: '20px', fontWeight: 700 } }, o.customer_name || t('No name')),
        o.customer_phone ? [h('div', { class: 'grow' }), h('div', { class: 'round grey', style: { fontSize: '16px', fontWeight: 600, whiteSpace: 'nowrap' } }, prettyPhone(o.customer_phone)), contactActions(o.customer_phone, 36, code())] : null),
      o.delivery_address ? h('div', { class: 'delivery' }, t('Delivery to %@', o.delivery_address)) : null,
      noteBtn,
      o.approval === 'pending' && o.status === 'open' ? approvalStrip(session.approverId !== null, () => approve()) : null,
      photoStrip(o.id, o.photos, true),
      live && hasOpenItem ? h('button', { class: 'row', style: { color: 'var(--gold-deep)', fontSize: '15px', fontWeight: 600, gap: '6px' }, onclick: () => photoInput.click() }, icon('camera', 16), t('Add a photo'), photoInput) : null));

    const card = h('div', { class: 'card' });
    for (const i of o.items) {
      card.append(h('div', { class: 'dline' }, h('div', { class: 'q' }, `${i.qty} ×`),
        h('div', { class: 'col', style: { gap: '2px', flex: 1 } }, h('div', { class: 'nm' }, i.name), i.instructions ? h('div', { style: { fontSize: '15px', fontWeight: 700, color: 'var(--gold-deep)' } }, `✎ ${i.instructions}`) : null, i.was ? oldLine(i.was) : null),
        h('div', { class: 'pr' }, money(i.qty * (i.unit_price_cents || 0)))), h('div', { class: 'divider' }));
    }
    for (const line of (o.removed_items || [])) card.append(oldLine(line));
    if (o.discount_percent > 0) card.append(h('div', { class: 'row between grey' }, h('span', null, o.discount_percent === 50 ? t('Employee 50%') : t('Discount')), h('span', null, `−${o.discount_percent}%`)));
    card.append(h('div', { class: 'row between' }, h('span', { style: { fontSize: '18px', fontWeight: 600 } }, t('Total')), h('span', { class: 'serif', style: { fontSize: '28px' } }, money(o.total_cents))));
    if (o.paid_cents > 0 && o.balance_cents > 0) card.append(h('div', { class: 'row between grey' }, h('span', null, t('Paid')), h('span', null, money(o.paid_cents))), h('div', { class: 'row between', style: { fontWeight: 700 } }, h('span', null, t('Balance')), h('span', null, money(o.balance_cents))));
    if (o.status !== 'canceled' && o.balance_cents > 0) card.append(btn(t('Paid in full (%@)', money(o.balance_cents)), 'gold', () => sendPayment(o.balance_cents)));
    box.append(card);

    if (live && nowAtLoad) box.append(h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, pickupCountdown(o.pickup_at, nowAtLoad, loadedAt)));
    if (live) {
      if (o.status === 'open') box.append(h('div', { class: 'row' }, btn(t('Mark ready'), 'gold', () => markReady(), { big: true }), btn(t('Pick up'), 'black', () => collect(false), { big: true })));
      else box.append(btn(t('Pick up'), 'black', () => collect(false), { big: true }), btn(t('Back to open'), 'outline', () => run(() => api.send('POST', `/api/orders/${orderId}/reopen`))));
      box.append(h('div', { class: 'row' }, btn(t('Edit order'), 'outline', () => edit()), btn(t('Cancel order'), 'outline', () => cancel())));
      box.append(h('div', { class: 'row' }, btn([icon('phone.fill', 18), t('Call')], 'outline', () => { location.href = `tel:${(order.customer_phone || '').replace(/[^0-9+]/g, '')}`; }), btn([icon('message', 18), t('Text')], 'outline', () => share('sms')), btn([icon('envelope', 18), t('Email')], 'outline', () => share('mail'))));
      box.append(btn([icon('printer', 18), t('Print ticket')], 'outline', () => MakeList.printTicket(o, code())));
    }
    if (o.status === 'collected' || o.status === 'canceled') box.append(btn(o.status === 'collected' ? t('Undo: not picked up') : t('Restore order'), 'outline', () => run(() => api.send('POST', `/api/orders/${orderId}/reopen`))));

    const amount = h('input', { class: 'sel', placeholder: t('Amount $'), inputmode: 'decimal', value: amountText, style: { flex: 1, minWidth: 0 } }); amount.value = amountText; amount.addEventListener('input', () => { amountText = amount.value; });
    const methodSel = h('select', { class: 'sel' }, ...PAYMENT_METHODS.map((m) => h('option', { value: m }, t(m)))); methodSel.value = method; methodSel.addEventListener('change', () => { method = methodSel.value; });
    const noteIn = h('input', { class: 'sel', placeholder: t('Note (needed to take money off)'), value: payNote, style: { width: '100%' } }); noteIn.value = payNote; noteIn.addEventListener('input', () => { payNote = noteIn.value; });
    const pay = h('details', { class: 'acc', open: payOpen || null, ontoggle: (e) => { payOpen = e.target.open; } }, h('summary', null, t('More payment options')),
      h('div', { class: 'in' },
        ...(o.payments || []).map((p) => h('div', { class: 'foot' }, `${money(p.amount_cents)} ${p.method ? `· ${p.method} ` : ''}· ${p.recorded_by_name}, ${When.stamp(p.recorded_at)}${p.note ? ` · ${p.note}` : ''}`)),
        o.status !== 'canceled' ? [h('div', { class: 'row' }, amount, methodSel), noteIn, payError ? h('div', { class: 'err' }, '⚠ ' + payError) : null,
          btn(t('Record payment'), 'black', () => payManual(1)), o.paid_cents > 0 ? btn(t('Take this off (correction or refund)'), 'outline', () => payManual(-1)) : null] : null));
    box.append(pay);
    box.append(h('div', { class: 'foot' }, t('Taken by %@ on %@', o.taken_by_name, When.stamp(o.created_at))));
    if (o.audit && o.audit.length) box.append(h('details', { class: 'acc', open: histOpen || null, ontoggle: (e) => { histOpen = e.target.open; } }, h('summary', null, t('History')),
      h('div', { class: 'in' }, ...o.audit.map((a) => h('div', { class: 'col', style: { gap: '2px' } }, h('div', { class: 'foot' }, `${When.stamp(a.at)} · ${a.actor_name}`), h('div', null, a.detail || a.action), h('div', { class: 'divider' }))))));
  }

  async function markReady() {
    try {
      await api.send('POST', `/api/orders/${orderId}/ready`); toast(t('Order #%d is ready.', code()), { quick: true });
      if (order.customer_phone) { const pick = await choose(t("Text the customer that it's ready?"), [{ label: t('Text now'), value: 'text' }, { label: t('Not now'), value: null, cancel: true }]); if (pick === 'text') location.href = smsURL(order.customer_phone, session.readyMessage(code())); }
    } catch (e) { toast(e.message, { urgent: true }); }
    load();
  }
  async function collect(confirm) {
    try { await api.send('POST', `/api/orders/${orderId}/collect`, confirm ? { confirm_balance: true } : {}); toast(t('Order picked up.')); }
    catch (e) {
      if (e.code === 'balance_due') {
        const pick = await choose(t('The customer still owes %@', money(order.balance_cents)), [{ label: t('Paid %@, pick up', money(order.balance_cents)), value: 'pay' }, { label: t('Pick up without paying'), value: 'skip', danger: true }, { label: t('Go back'), value: null, cancel: true }], t('Either way it is saved in the history with your name.'));
        if (pick === 'pay') { try { await api.send('POST', `/api/orders/${orderId}/payments`, { amount_cents: order.balance_cents, method: 'Cash', note: 'Paid at pickup' }); return collect(false); } catch (er) { toast(er.message, { urgent: true }); } }
        else if (pick === 'skip') return collect(true);
      } else toast(e.message, { urgent: true });
    }
    load();
  }
  async function cancel() {
    const reason = await ask(t('Cancel this order?'), { message: t('The order will be marked canceled.'), placeholder: t('Reason (optional)'), ok: t('Cancel the order') });
    if (reason === null) return;
    run(() => api.send('POST', `/api/orders/${orderId}/cancel`, { reason }), t('Order canceled.'));
  }
  const approve = () => { const who = session.approverId; if (who) run(() => api.send('POST', `/api/orders/${orderId}/approve`, { approver_id: who })); };
  async function sendPayment(amount) {
    payError = null;
    try { await api.send('POST', `/api/orders/${orderId}/payments`, { amount_cents: amount, method, note: payNote }); amountText = ''; payNote = ''; toast(t('Payment recorded.'), { quick: true }); }
    catch (e) { payError = e.fields?.amount_cents || e.fields?.note || e.message; }
    load();
  }
  function payManual(sign) {
    payError = null; const c = centsOf(amountText);
    if (!c || c <= 0) { payError = 'Enter an amount.'; paint(); return; }
    sendPayment(c * sign);
  }
  function edit() {
    const sheet = h('div', { class: 'fullsheet' });
    $('#modal-slot').append(sheet);
    const screen = newOrderScreen({ editing: order, tabs: null, onDone: () => { screen.cleanup(); sheet.remove(); load(); } });
    sheet.append(screen.el);
  }
  async function share(via) {
    const o = order, p = When.parts(o.pickup_at);
    const when = p ? `${NAMES.days.en[p.weekday]} ${NAMES.months.en[p.m - 1]} ${p.d} · ${When.clock(p.time)}` : o.pickup_at;
    const lines = [`${session.boot?.bakery.name || 'Petit Pain Bakery'} · Pickup number ${code()}`, `Pickup: ${when}`, ''];
    for (const i of o.items) lines.push(`${i.qty} × ${i.name}` + (i.instructions ? ` (${i.instructions})` : ''));
    lines.push('', `Total: ${money(o.total_cents)}` + (o.payment_status === 'paid' ? ' · Paid' : o.balance_cents > 0 ? ` · ${money(o.balance_cents)} due at pickup` : ''));
    const b = session.boot?.bakery; if (b) lines.push('', b.address, b.phone);
    const text = lines.join('\n');
    const subject = `${session.boot?.bakery.name || 'Petit Pain Bakery'} · #${code()}`;
    location.href = via === 'sms' ? `sms:${(o.customer_phone || '').replace(/[^0-9+]/g, '')}?&body=${encodeURIComponent(text)}` : `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
  }
  function shrinkPhoto(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => { const s = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.72).split(',')[1]); };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  paint();
  load();
  const off = onTick(() => { if (!document.hidden) load(); });
  return { el, cleanup() { off(); } };
}
