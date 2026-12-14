'use strict';

const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const matchesWords = (query, ...texts) => norm(query).split(' ').filter(Boolean).every((w) => texts.some((x) => norm(x).includes(w)));

// ───── Prices and products ─────
function pricesScreen() {
  let rows = [], search = '', error = null;
  const listBox = h('div', { class: 'list' });
  const errBoxEl = h('div');
  const searchF = field({ placeholder: t('Search products…'), noCap: true, onInput: (v) => { search = v; paint(); } });
  const addBtn = h('button', { class: 'btn gold inline', style: { minHeight: '44px', padding: '0 14px', fontSize: '16px', fontWeight: 700 }, onclick: () => editor(null) }, icon('plus', 16), t('Add'));
  const el = page({ headerOpts: { back: true }, body: h('div', { class: 'body narrow col', style: { gap: '8px' } }, h('div', { class: 'row' }, h('div', { class: 'grow' }, searchF), addBtn), errBoxEl, listBox) });
  const categories = () => { const seen = new Set(); return rows.map((r) => r.category).filter((c) => c && !seen.has(c) && seen.add(c)); };
  function paint() {
    clear(errBoxEl); if (error) errBoxEl.append(h('div', { class: 'note-err' }, error));
    clear(listBox);
    for (const r of rows.filter((x) => matchesWords(search, x.name, x.category))) {
      listBox.append(h('button', { class: 'li', onclick: () => editor(r) },
        h('div', null, h('div', { class: 'nm' + (r.active ? '' : ' off') }, r.name), h('small', null, r.active ? r.category : `${r.category} · ${t('Hidden')}`)),
        h('b', { style: { fontWeight: 600, color: r.active ? 'var(--black)' : 'var(--grey)' } }, money(r.price_cents))));
    }
  }
  async function load() { try { rows = (await api.get('/api/admin/products')).products; error = null; } catch (e) { error = e.message; } paint(); }
  async function refresh() { await load(); await session.loadBoot(); }
  function editor(row) {
    openSheet((box, close) => {
      let name = row?.name || '', price = row ? (row.price_cents / 100).toFixed(2) : '', category = row?.category || categories()[0] || '', visible = row ? row.active : true, err = '';
      const errEl = h('div', { class: 'err', style: { color: '#c62828' } });
      const nameF = field({ placeholder: t('Name'), mic: true, value: name, onInput: (v) => { name = v; } });
      const priceF = field({ placeholder: t('Price in dollars'), inputmode: 'decimal', value: price, onInput: (v) => { price = v; } });
      const cats = h('div', { class: 'scroll-x' });
      const paintCats = () => { clear(cats).append(...categories().map((c) => h('button', { class: 'pickchip' + (category === c ? ' on' : ''), onclick: () => { category = c; paintCats(); } }, c))); };
      paintCats();
      const save = async () => {
        const cents = Math.round((parseFloat(String(price).replace(/[^\d.]/g, '')) || 0) * 100);
        const body = { name: name.trim(), price_cents: cents, category };
        if (row) { body.active = visible; if (!row.size_label) body.family = body.name; }
        else { const sib = rows.find((r) => r.category === category && r.department_ids.length); body.department_ids = sib?.department_ids || rows[0]?.department_ids || []; body.family = body.name; }
        try { await api.send(row ? 'PUT' : 'POST', row ? `/api/admin/products/${row.id}` : '/api/admin/products', body); close(); refresh(); } catch (e) { errEl.textContent = e.message; }
      };
      box.append(h('div', { style: { fontSize: '22px', fontWeight: 700 } }, row ? t('Edit product') : t('New product')), nameF, priceF, cats,
        row ? h('div', { class: 'row between' }, h('span', null, t('Show on the menu')), toggleSwitch(visible, (v) => { visible = v; })) : null, errEl,
        h('div', { class: 'row' }, btn(t('Cancel'), 'outline', close), btn(t('Save'), 'gold', save)));
    });
  }
  load();
  return { el, cleanup() { } };
}

// ───── People ─────
function peopleScreen() {
  let rows = [], error = null;
  const listBox = h('div', { class: 'list' }), errEl = h('div');
  const el = page({ headerOpts: { back: true }, body: h('div', { class: 'body narrow col', style: { gap: '8px' } },
    h('div', { class: 'row between' }, h('div', { class: 'h1' }, t('People')), h('button', { class: 'btn gold inline', style: { minHeight: '44px', padding: '0 14px', fontSize: '16px', fontWeight: 700 }, onclick: () => editor(null) }, icon('plus', 16), t('Add person'))), errEl, listBox) });
  const stationName = (e) => { const d = session.boot?.departments.find((x) => x.id === e.department_id); return d ? t(d.name) : t('Front counter'); };
  function paint() {
    clear(errEl); if (error) errEl.append(h('div', { class: 'note-err' }, error));
    clear(listBox);
    for (const e of rows.filter((r) => r.username !== 'bakery')) listBox.append(h('button', { class: 'li', onclick: () => editor(e) },
      h('div', null, h('div', { class: 'nm' + (e.active ? '' : ' off') }, e.name), h('small', null, e.active ? stationName(e) : `${stationName(e)} · ${t('Removed')}`)), icon('chevron.right', 12)));
  }
  async function load() { try { rows = (await api.get('/api/admin/employees')).employees; error = null; } catch (e) { error = e.message; } paint(); }
  async function refresh() { await load(); await session.loadBoot(); }
  function editor(p) {
    openSheet((box, close) => {
      let name = p?.name || '', station = p ? p.department_id : null, language = p?.language || 'en';
      const errEl = h('div', { class: 'err', style: { color: '#c62828' } });
      const nameF = field({ placeholder: t('Name'), mic: true, value: name, onInput: (v) => { name = v; } });
      const chips = h('div', { class: 'scroll-x' });
      const paintChips = () => { clear(chips).append(h('button', { class: 'pickchip' + (station === null ? ' on' : ''), onclick: () => { station = null; paintChips(); } }, t('Front counter')), ...session.stations.map((d) => h('button', { class: 'pickchip' + (station === d.id ? ' on' : ''), onclick: () => { station = d.id; paintChips(); } }, t(d.name)))); };
      paintChips();
      const save = async (active) => {
        const body = { name: name.trim(), language, station_id: station };
        if (p) body.active = active;
        try { await api.send(p ? 'PUT' : 'POST', p ? `/api/admin/employees/${p.id}` : '/api/admin/employees', body); close(); refresh(); } catch (e) { errEl.textContent = e.message; }
      };
      box.append(h('div', { style: { fontSize: '22px', fontWeight: 700 } }, p ? t('Edit person') : t('New person')), nameF,
        h('div', { class: 'col', style: { gap: '6px' } }, h('div', { class: 'grey', style: { fontSize: '14px', fontWeight: 600 } }, t('Works at')), chips),
        segmented(LANGS.map((l) => [l.id, l.own]), language, (v) => { language = v; }), errEl,
        p ? btn(p.active ? t('Remove from the app') : t('Add back'), 'outline', () => save(!p.active)) : null,
        h('div', { class: 'row' }, btn(t('Cancel'), 'outline', close), btn(t('Save'), 'gold', () => save(p?.active ?? true))));
    });
  }
  load();
  return { el, cleanup() { } };
}

// ───── Sales (owner and managers) ─────
function salesScreen() {
  let range = 'week', report = null, error = null;
  const bounds = () => {
    const today = session.today;
    if (range === 'today') return [today, today];
    if (range === 'month') return [today.slice(0, 8) + '01', today];
    if (range === '30') return [When.addDays(today, -29), today];
    return [When.addDays(today, -6), today];
  };
  const out = h('div', { class: 'col', style: { gap: '14px' } });
  const seg = segmented([['today', t('Today')], ['week', t('7 days')], ['30', t('30 days')], ['month', t('This month')]], range, (v) => { range = v; load(); });
  const el = page({ headerOpts: { back: true }, body: h('div', { class: 'body narrow col', style: { gap: '14px' } }, seg, out, h('div', { class: 'foot' }, t('Sales are counted by pickup day. Canceled orders are left out.'))) });
  const stat = (title, value, warn = false) => h('div', { class: 'stat' }, h('small', null, title), h('b', { class: warn ? 'warn' : '' }, value));
  const card = (title, ...kids) => h('div', { class: 'scard2' }, h('h4', null, title), ...kids);
  function paint() {
    clear(out);
    if (error) out.append(h('div', { class: 'note-err', style: { fontSize: '15px' } }, error));
    if (!report) { if (!error) out.append(spinner()); return; }
    const r = report;
    out.append(h('div', { class: 'bigstat' }, h('small', null, t('Sales')), h('b', null, money(r.revenue_cents))),
      h('div', { class: 'sgrid' }, stat(t('Orders'), String(r.orders)), stat(t('Average order'), money(r.average_cents)), stat(t('Paid'), money(r.paid_cents)), stat(t('Still to pay'), money(r.owed_cents), r.owed_cents > 0), stat(t('Discounts given'), money(r.discounts_cents)), stat(t('Catering sales'), money(r.catering_cents))));
    if (r.by_day.length > 1) {
      const max = Math.max(...r.by_day.map((d) => d.revenue_cents), 1);
      out.append(card(t('By day'), h('div', { class: 'barchart' }, ...r.by_day.map((d) => h('div', { class: 'b' }, h('i', { style: { height: Math.max(2, (d.revenue_cents / max) * 140) + 'px' }, title: money(d.revenue_cents) }), h('span', null, d.date.slice(-5)))))));
    }
    if (r.items.length) out.append(card(t('Top items'), ...r.items.slice(0, 10).map((i) => h('div', { class: 'srow' }, h('span', { class: 'q' }, `${i.qty} ×`), h('span', { class: 'n' }, i.name), h('span', { class: 'v' }, money(i.revenue_cents))))));
    if (r.methods.length) out.append(card(t('How people paid'), ...r.methods.map((m) => h('div', { class: 'srow' }, h('span', { class: 'n' }, t(m.method)), h('span', { class: 'v' }, money(m.cents))))));
  }
  async function load() {
    const who = session.approverId;
    if (!who) { error = t('Only the owner or a manager can see sales. Pick your name at the top first.'); report = null; paint(); return; }
    const [from, to] = bounds();
    report = null; paint();
    try { report = await api.get(`/api/reports?from=${from}&to=${to}&person_id=${who}`); error = null; } catch (e) { error = e.message; }
    paint();
  }
  load();
  return { el, cleanup() { } };
}

// ───── Sold out today ─────
function soldOutScreen() {
  let search = '', busy = false;
  const listBox = h('div', { class: 'col', style: { gap: '10px' } });
  const el = page({ headerOpts: { back: true }, body: h('div', { class: 'body narrow col', style: { gap: '10px' } },
    h('div', { class: 'grey', style: { fontSize: '15px' } }, t('Switch an item on when it runs out. Everyone at the counter sees it right away. It switches itself off tomorrow.')),
    field({ placeholder: t('Search…'), noCap: true, onInput: (v) => { search = v; paint(); } }), listBox) });
  const rows = () => {
    const boot = session.boot; if (!boot) return [];
    const mine = session.me?.role === 'department' ? session.me.department_id : null;
    const groups = new Map();
    for (const p of boot.products) { if (mine !== null && !p.department_ids.includes(mine)) continue; const k = p.family || p.name; (groups.get(k) || groups.set(k, []).get(k)).push(p); }
    return [...groups.entries()].filter(([k]) => matchesWords(search, k)).map(([k, ps]) => ({ title: k, ids: ps.map((p) => p.id), soldOut: ps.every((p) => p.sold_out), image: ps.map((p) => p.image).find(Boolean) }));
  };
  function paint() {
    clear(listBox);
    for (const r of rows()) {
      listBox.append(h('div', { class: 'soldrow' + (r.soldOut ? ' on' : '') }, r.image ? h('img', { src: thumbSrc(r.image), alt: '' }) : null, h('div', { class: 'nm' }, r.title),
        toggleSwitch(r.soldOut, async (v) => { if (busy) return; busy = true; try { await api.send('POST', '/api/products/sold-out', { ids: r.ids, sold_out: v }); await session.loadBoot(); } catch (e) { toast(e.message, { urgent: true }); } busy = false; paint(); }, true)));
    }
  }
  session.loadBoot().then(paint);
  paint();
  return { el, cleanup() { } };
}
