'use strict';

// ───── Pieces shared by the Front list, My station and the order page ─────
function oldLine(text) { return h('div', { class: 'old' }, text); }
function noteLine(note) { return h('div', { class: 'notel' }, icon('note.text', 13), h('span', null, note)); }
function photoStrip(orderId, files, big = false) {
  if (!files || !files.length) return null;
  return h('div', { class: 'photos' + (big ? ' big' : '') }, ...files.slice(0, 4).map((f) => h('img', { src: `/api/orders/${orderId}/photos/${f}`, alt: '' })));
}
function approvalStrip(canApprove, approve) {
  return h('div', { class: 'approval', onclick: (e) => e.stopPropagation() }, icon('hourglass', 14),
    h('span', null, canApprove ? t('This custom cake needs your approval.') : t('Waiting for the owner or a manager to approve.')),
    canApprove ? h('button', { class: 'btn gold', style: { marginLeft: 'auto' }, onclick: (e) => { e.stopPropagation(); approve(); } }, t('Approve')) : null);
}
function circleIcon(name, size, url, e) { return h('a', { class: 'circ', href: url, style: { width: size + 'px', height: size + 'px' }, onclick: (ev) => ev.stopPropagation() }, icon(name, Math.round(size * 0.42))); }
function contactActions(phone, size = 34, code = null) {
  const wrap = h('div', { class: 'contact' }, circleIcon('phone.fill', size, telURL(phone)));
  if (code === null) { wrap.append(circleIcon('message.fill', size, smsURL(phone))); return wrap; }
  const b = h('button', { class: 'circ', style: { width: size + 'px', height: size + 'px' }, 'aria-label': 'Message' }, icon('message.fill', Math.round(size * 0.42)));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const go = (url) => () => { location.href = url; };
    popMenu(b, [
      { label: t('New message'), icon: 'square.and.pencil', action: go(smsURL(phone)) },
      { label: t('Order is ready'), icon: 'checkmark.circle', action: go(smsURL(phone, session.readyMessage(code))) },
      { label: t('Running late'), icon: 'clock', action: go(smsURL(phone, session.lateMessage(code))) },
      { label: t('Out of an item'), icon: 'arrow.triangle.2.circlepath', action: go(smsURL(phone, session.substituteMessage(code))) },
    ]);
  });
  wrap.append(b);
  return wrap;
}

function itemLine(item, mine, onToggle) {
  const note = splitNote(item.instructions);
  const made = item.made === true;
  const cls = mine === true ? 'mine' : mine === false ? 'other' : '';
  const line = h('div', { class: 'iline' });
  if (onToggle && mine === true) {
    const c = h('button', { class: 'chk' + (made ? ' made' : ''), 'aria-label': 'Made', onclick: (e) => { e.stopPropagation(); onToggle(item); } }, icon(made ? 'checkmark.circle.fill' : 'circle', 22));
    line.append(c);
  }
  line.append(h('span', { class: 'txt' }, `${item.qty} × ${item.name}`));
  if (note.precut) line.append(h('span', { class: 'precut' }, t('Pre-cut')));
  if (item.unit_price_cents !== null && item.unit_price_cents !== undefined) line.append(h('span', { class: 'price' }, money(item.unit_price_cents * item.qty)));
  const box = h('div', { class: 'item ' + cls }, line);
  if (item.was) box.append(h('div', { style: { paddingLeft: onToggle && mine === true ? '30px' : '0' } }, oldLine(item.was)));
  if (note.text) box.append(h('div', { class: 'inst' }, `✎ ${note.text}`));
  return box;
}

// opts: now, loadedAt, today, act, focus(item), showContact, onToggle, payTap, approveTap, canApprove, open(orderId)
function orderCard(o, opts) {
  const live = o.status === 'open' || o.status === 'ready';
  const mins = orderMinutes(opts.now, o.pickup_at);
  const late = o.status === 'open' && mins < 0;
  const soon = o.status === 'open' && mins >= 0 && mins <= 90;
  const edge = o.status === 'ready' ? 'var(--gold)' : late ? 'var(--black)' : soon ? 'var(--gold-deep)' : 'var(--line)';
  const whenText = o.status === 'ready' ? '✔ ' + t('Ready') : o.status === 'collected' ? t('Picked up') : o.status === 'canceled' ? t('Canceled') : '';
  const code = o.daily_number ?? o.number;
  const dateText = When.dayName(o.pickup_at.slice(0, 10), opts.today);
  const items = opts.focus ? o.items : o.items.slice(0, 5);

  const card = h('div', { class: 'ocard' + (late ? ' late' : '') + (o.status === 'canceled' ? ' canceled' : ''), onclick: () => { location.hash = `#/order/${o.id}`; } },
    h('span', { class: 'edge', style: { background: edge } }),
    h('div', { class: 'num' }, `#${code}`),
    h('div', { class: 'toprow' },
      h('div', { class: 'custbox' },
        h('div', { class: 'col', style: { gap: '3px', minWidth: 0 } },
          h('div', { class: 'name' }, o.customer_name || t('No name')),
          o.customer_phone ? h('div', { class: 'phone' }, prettyPhone(o.customer_phone)) : null),
        opts.showContact && o.customer_phone ? contactActions(o.customer_phone, 34, code) : null),
      h('div', { class: 'when' },
        h('div', { class: 'date' }, dateText),
        h('div', { class: 'time' }, When.clockOf(o.pickup_at)),
        o.was_pickup && live ? oldLine(o.was_pickup.slice(0, 10) === o.pickup_at.slice(0, 10) ? When.clockOf(o.was_pickup) : When.pickup(o.was_pickup, opts.today)) : null,
        live ? pickupCountdown(o.pickup_at, opts.now, opts.loadedAt) : null)),
    h('div', { class: 'items' },
      ...items.map((item) => { const mine = opts.focus ? opts.focus(item) : null; return itemLine(item, mine, mine === true && opts.onToggle ? opts.onToggle : null); }),
      !opts.focus && o.items.length > 5 ? h('div', { class: 'grey', style: { fontSize: '14px', fontWeight: 600 } }, t('+ %d more', o.items.length - 5)) : null,
      ...(o.removed_items || []).map(oldLine)),
    o.approval === 'pending' && o.status === 'open' ? approvalStrip(opts.canApprove, opts.approveTap || (() => { })) : null,
    o.notes ? noteLine(o.notes) : null,
    photoStrip(o.id, o.photos),
    h('div', { class: 'bottomrow' },
      h('div', { class: 'col', style: { gap: '6px', alignItems: 'flex-start' } },
        h('button', { onclick: (e) => { e.stopPropagation(); if (o.payment_status !== 'paid' && o.status !== 'canceled') opts.payTap?.(); } },
          chip(o.payment_status === 'paid' ? t('Paid') : o.payment_status === 'partial' ? t('%@ due', money(o.balance_cents)) : t('Not paid'), o.payment_status === 'paid' ? 'goldSoft' : 'solidBlack')),
        h('div', { class: 'flow' },
          o.delivery_address ? chip(t('Delivery'), 'goldOutline', '➜') : null,
          (o.discount_percent || 0) > 0 ? chip(`${o.discount_percent}%`, 'goldOutline') : null,
          o.source !== 'counter' ? chip(o.source === 'uber_eats' ? 'Uber Eats' : 'DoorDash', 'goldOutline') : null)),
      h('div', { class: 'col', style: { gap: '5px', alignItems: 'flex-end' } },
        h('div', { class: 'total' }, money(o.total_cents)),
        o.status === 'open' ? h('button', { class: 'pillbtn gold', onclick: (e) => { e.stopPropagation(); opts.act?.(); } }, t('Mark ready')) :
        o.status === 'ready' ? h('button', { class: 'pillbtn dark', onclick: (e) => { e.stopPropagation(); opts.act?.(); } }, t('Pick up')) : null)),
    whenText ? h('div', { class: 'statusbadge' + (o.status === 'ready' ? ' ready' : '') }, whenText) : null);
  return card;
}

function compactRow(o, opts) {
  const late = o.status === 'open' && orderMinutes(opts.now, o.pickup_at) < 0;
  const code = o.daily_number ?? o.number;
  const live = o.status === 'open' || o.status === 'ready';
  return h('div', { class: 'crow' + (late ? ' late' : ''), style: { opacity: o.status === 'canceled' ? .6 : 1 }, onclick: () => { location.hash = `#/order/${o.id}`; } },
    h('div', { class: 'cn' }, `#${code}`),
    h('div', { class: 'grow col', style: { gap: '1px' } },
      h('div', { class: 'row', style: { gap: '6px' } }, h('div', { class: 'nm' }, o.customer_name || t('No name')), o.payment_status !== 'paid' ? h('span', { class: 'dot' }) : null),
      h('div', { class: 'sub' }, o.items.slice(0, 3).map((i) => `${i.qty}× ${i.name}`).join(' · '))),
    h('div', { class: 'col', style: { alignItems: 'flex-end', gap: '1px' } },
      h('div', { class: 'ct' }, When.clockOf(o.pickup_at)),
      live ? pickupCountdown(o.pickup_at, opts.now, opts.loadedAt) : h('div', { class: 'grey', style: { fontSize: '12px', fontWeight: 700 } }, o.status === 'collected' ? t('Picked up') : t('Canceled'))),
    o.status === 'open' ? h('button', { class: 'act', style: { background: 'var(--glow)', color: 'var(--black)', border: '1.5px solid color-mix(in srgb, var(--gold-deep) 45%, transparent)' }, onclick: (e) => { e.stopPropagation(); opts.act?.(); } }, icon('checkmark', 16)) :
    o.status === 'ready' ? h('button', { class: 'act', style: { background: 'var(--head)', color: '#fff' }, onclick: (e) => { e.stopPropagation(); opts.act?.(); } }, icon('bag.fill', 15)) : null);
}

// ───── The make list (My station) ─────
const MakeList = {
  lines(orders, station, stationOf, imageFor = () => null) {
    const map = new Map();
    for (const o of orders) for (const i of o.items) {
      if (stationOf(i) !== station) continue;
      const n = splitNote(i.instructions);
      const e = map.get(i.name) || { name: i.name, qty: 0, precut: 0, first: o.pickup_at, image: imageFor(i) };
      e.qty += i.qty; if (n.precut) e.precut += i.qty; if (o.pickup_at < e.first) e.first = o.pickup_at;
      map.set(i.name, e);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  },
  messages(orders, station, stationOf) {
    const out = [];
    for (const o of orders) for (const i of o.items) {
      if (stationOf(i) !== station) continue;
      const n = splitNote(i.instructions); if (!n.text) continue;
      out.push({ id: `${o.id}-${i.id}-${i.name}`, orderId: o.id, time: o.pickup_at.slice(11, 16), code: o.daily_number ?? o.number, item: i.name, text: n.text });
    }
    return out.sort((a, b) => a.time.localeCompare(b.time));
  },
  printTicket(o, code) {
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const stamp = new Date().toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
    const groups = (o.tasks || []).filter((k) => (k.items || []).length).map((k) => ({ name: k.department_name, items: k.items }));
    if (!groups.length) groups.push({ name: '', items: o.items });
    let html = `<html><head><meta charset="utf-8"><title>Ticket #${code}</title><style>@page{size:80mm auto;margin:3mm}body{font-family:-apple-system,Helvetica,Arial;margin:0;width:74mm;color:#000}h1{font-size:34px;margin:0}h2{font-size:18px;margin:12px 0 4px;border-bottom:2px solid #000}.r{display:flex;gap:8px;font-size:18px;margin:5px 0}.q{font-weight:800;min-width:34px}.n{font-weight:800;font-size:15px;margin-left:42px}.s{font-size:13px;color:#444}</style></head><body>`;
    html += `<h1>#${code}</h1><div style="font-size:20px;font-weight:800">${esc(When.pickup(o.pickup_at, session.today))}</div><div style="font-size:18px">${esc(o.customer_name || '')} ${esc(o.customer_phone ? prettyPhone(o.customer_phone) : '')}</div>`;
    if (o.delivery_address) html += `<div style="font-weight:800;font-size:16px">Delivery: ${esc(o.delivery_address)}</div>`;
    if (o.notes) html += `<div style="font-weight:800;font-size:16px;margin-top:4px">Note: ${esc(o.notes)}</div>`;
    for (const g of groups) {
      if (g.name) html += `<h2>${esc(t(g.name))}</h2>`;
      for (const i of g.items) html += `<div class="r"><span class="q">${i.qty} ×</span><span>${esc(i.name)}</span></div>${i.instructions ? `<div class="n">✎ ${esc(i.instructions)}</div>` : ''}`;
    }
    html += `<div class="s" style="margin-top:12px">Petit Pain Bakery · printed ${esc(stamp)}</div></body></html>`;
    document.querySelectorAll('.printframe').forEach((f) => f.remove());
    const frame = h('iframe', { class: 'printframe' });
    document.body.append(frame);
    frame.srcdoc = html;
    frame.onload = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { } };
  },
  printSheet(station, sections) {
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const stamp = new Date().toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
    let html = `<html><head><meta charset="utf-8"><title>Make list</title></head><body style="font-family:-apple-system,Helvetica,Arial;margin:24px"><h1 style="margin:0 0 4px">${esc(station)}</h1><div style="color:#666;margin-bottom:18px">Petit Pain Bakery · printed ${esc(stamp)}</div>`;
    for (const s of sections) {
      html += `<h2 style="border-bottom:2px solid #000;padding-bottom:4px;margin:22px 0 8px">${esc(s.title)}</h2><table style="width:100%;border-collapse:collapse;font-size:16px">`;
      for (const l of s.lines) html += `<tr><td style="width:60px;font-weight:700;font-size:20px;padding:5px 0">${l.qty} ×</td><td>${esc(l.name)}${l.precut > 0 ? ` <b>(${l.precut} pre-cut)</b>` : ''}</td><td style="text-align:right;font-weight:700">${esc(When.clockOf(l.first))}</td></tr>`;
      html += '</table>';
      if (s.messages.length) {
        html += '<div style="margin-top:10px;font-weight:700;color:#555">Messages and notes</div><table style="width:100%;font-size:15px">';
        for (const m of s.messages) html += `<tr><td style="width:120px;color:#555">${esc(When.clock(m.time))} #${m.code}</td><td>${esc(m.item)} — <b>${esc(m.text)}</b></td></tr>`;
        html += '</table>';
      }
    }
    html += '</body></html>';
    document.querySelectorAll('.printframe').forEach((f) => f.remove());
    const frame = h('iframe', { class: 'printframe' });
    document.body.append(frame);
    frame.srcdoc = html;
    frame.onload = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { } };
  },
};

function bakeListCard(orders, { stations, stationOf, imageFor, now, loadedAt, focusStation, showTitle = true }) {
  const live = orders.filter((o) => o.status === 'open' || o.status === 'ready');
  const shown = focusStation ? stations.filter((s) => s.id === focusStation) : stations;
  const wrap = h('div', { class: 'col', style: { gap: '12px' } });
  for (const s of shown) {
    const ls = MakeList.lines(live, s.id, stationOf, imageFor), ms = MakeList.messages(live, s.id, stationOf);
    if (!ls.length) continue;
    const card = h('div', { class: 'makecard' });
    if (showTitle) card.append(h('div', { class: 'serif', style: { fontSize: '22px' } }, t(s.name)));
    for (const l of ls) {
      const tm = h('span', { class: 'tm', 'data-soon-first': l.first, 'data-now': now, 'data-loaded': loadedAt }, When.clockOf(l.first));
      if (now) paintSoon(tm);
      card.append(h('div', { class: 'mline' },
        productPhoto(l.image, 'thumb', 'birthday.cake', 20),
        h('span', { class: 'q' }, `${l.qty} ×`),
        h('div', { class: 'col', style: { gap: '2px', minWidth: 0 } }, h('div', { class: 'n' }, l.name), l.precut > 0 ? h('div', { class: 'pc' }, t('%d pre-cut', l.precut)) : null),
        tm));
    }
    if (ms.length) {
      card.append(h('div', { class: 'msgs' }, t('Messages and notes')));
      for (const m of ms) card.append(h('div', { class: 'msg', onclick: () => { location.hash = `#/order/${m.orderId}`; } },
        h('div', { class: 'mt' }, `${When.clock(m.time)}  #${m.code}`), h('div', null, h('div', { class: 'mi' }, m.item), h('div', { class: 'mx' }, m.text))));
    }
    wrap.append(card);
  }
  if (showTitle && !wrap.children.length) wrap.append(h('div', { class: 'empty' }, t('Nothing to make for this day.')));
  return wrap;
}

// Shared order actions (used by the Front list and the station's order list)
const OrderActions = {
  async markReady(o, reload) {
    const code = o.daily_number ?? o.number;
    try {
      await api.send('POST', `/api/orders/${o.id}/ready`);
      toast(t('Order #%d is ready.', code), { quick: true });
      if (o.customer_phone) {
        const pick = await choose(t("Text %@ that it's ready?", o.customer_name || t('the customer')), [{ label: t('Text now'), value: 'text' }, { label: t('Not now'), value: null, cancel: true }]);
        if (pick === 'text') location.href = smsURL(o.customer_phone, session.readyMessage(code));
      }
    } catch (e) { toast(e.message, { urgent: true }); }
    reload();
  },
  async collect(o, reload, confirm = false) {
    const code = o.daily_number ?? o.number;
    try { await api.send('POST', `/api/orders/${o.id}/collect`, confirm ? { confirm_balance: true } : {}); toast(t('Order picked up.'), { quick: true }); }
    catch (e) {
      if (e.code === 'balance_due') {
        const pick = await choose(t('The customer still owes %@', money(o.balance_cents)), [{ label: t('Paid %@, pick up', money(o.balance_cents)), value: 'pay' }, { label: t('Pick up without paying'), value: 'skip', danger: true }, { label: t('Cancel'), value: null, cancel: true }]);
        if (pick === 'pay') { try { await api.send('POST', `/api/orders/${o.id}/payments`, { amount_cents: o.balance_cents, method: 'Cash', note: 'Paid at pickup' }); return OrderActions.collect(o, reload, false); } catch (er) { toast(er.message, { urgent: true }); } }
        else if (pick === 'skip') return OrderActions.collect(o, reload, true);
      } else toast(e.message, { urgent: true });
    }
    reload();
  },
  act(o, reload) { return o.status === 'ready' ? OrderActions.collect(o, reload) : OrderActions.markReady(o, reload); },
  async pay(o, reload) {
    const m = await choose(t('How was %@ paid?', money(o.balance_cents)), [...PAYMENT_METHODS.map((x) => ({ label: t(x), value: x })), { label: t('Cancel'), value: null, cancel: true }]);
    if (!PAYMENT_METHODS.includes(m)) return;
    try { await api.send('POST', `/api/orders/${o.id}/payments`, { amount_cents: o.balance_cents, method: m, note: 'Paid at the counter' }); toast(t('Payment recorded.'), { quick: true }); } catch (e) { toast(e.message, { urgent: true }); }
    reload();
  },
  async approve(o, reload) {
    const who = session.approverId; if (!who) return;
    try { await api.send('POST', `/api/orders/${o.id}/approve`, { approver_id: who }); toast(t('Order #%d approved.', o.daily_number ?? o.number), { quick: true }); } catch (e) { toast(e.message, { urgent: true }); }
    reload();
  },
  async toggleMade(item, reload) {
    if (!item.id) return;
    try { await api.send('POST', `/api/order-items/${item.id}/made`, { made: !(item.made === true) }); } catch { }
    reload();
  },
};
