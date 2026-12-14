'use strict';

// Invalidate by request generation. In A → B → A, the first A is still stale.
function orderSearch(get, update) {
  let generation = 0;
  let timer;
  function cancel() {
    generation++;
    clearTimeout(timer);
  }
  function start(text) {
    cancel();
    const query = text.trim();
    const id = generation;
    if (!query) return update(null, null);
    update('loading', null);
    timer = setTimeout(async () => {
      let response;
      try {
        response = await get('/api/orders?q=' + encodeURIComponent(query));
      } catch {
        if (id === generation) update('failed', null);
        return;
      }
      if (id !== generation) return;
      if (!Array.isArray(response?.orders)) update('failed', null);
      else update(null, response.orders);
    }, 300);
  }
  return { start, cancel };
}

// The Front tab: every order, by pickup day. With fixedStation it is "My orders" for that station.
function ordersScreen({ fixedStation = null, onSwap = null, tabs = 'front' } = {}) {
  const stationsMode = fixedStation !== null;
  let dash = store.get('dash', null);
  let loadedAt = Date.now();
  let tab = '';
  let query = '';
  let results = null;
  let error = null;
  let picked = false;
  let searchState = null;
  const lookup = orderSearch(path => api.get(path), (state, orders) => {
    searchState = state;
    results = orders;
    paintAll();
  });
  let filter = store.get('orderFilter', 'all');
  let compact = store.get('compactCards', false);

  const stationIds = (item) => {
    const p = session.product(item.product_id);
    return !p || p.category === 'Extras' ? [] : p.department_ids;
  };
  const focus = stationsMode ? (item) => stationIds(item).includes(fixedStation) : null;
  const current = () => tab || `day:${session.today}`;

  const pool = (d) => { const seen = new Set(); return [...d.today, ...d.tomorrow, ...d.upcoming].filter((o) => !seen.has(o.id) && seen.add(o.id)); };
  const forStation = (orders) => (stationsMode ? orders.filter((o) => o.items.some((i) => stationIds(i).includes(fixedStation))) : orders);
  const filtered = (orders) => {
    if (stationsMode) orders = orders.filter((o) => o.approval !== 'pending');
    if (filter === 'unpaid') return orders.filter((o) => o.payment_status !== 'paid' && o.status !== 'canceled');
    if (filter === 'ready') return orders.filter((o) => o.status === 'ready');
    if (filter === 'notready') return orders.filter((o) => o.status === 'open');
    return orders;
  };
  const stripDays = (d) => {
    const today = d.now.slice(0, 10), closed = session.boot?.settings.closed_weekdays || [];
    const days = []; let i = 0;
    while (days.length < 7 && i < 21) {
      const date = When.addDays(today, i); i += 1;
      const p = When.parts(date + 'T12:00');
      const isClosed = p ? closed.includes(p.weekday) : false;
      const busy = pool(d).some((o) => o.pickup_at.slice(0, 10) === date);
      if (!isClosed || busy || date === today) days.push(date);
    }
    return days;
  };
  const rawList = (key, d) => {
    const today = d.now.slice(0, 10);
    if (key === 'completed') return d.completed;
    if (key === 'canceled') return d.canceled;
    if (key === 'later') { const edge = stripDays(d).slice(-1)[0] || today; return pool(d).filter((o) => o.pickup_at.slice(0, 10) > edge); }
    const day = key.slice(4);
    return pool(d).filter((o) => { const x = o.pickup_at.slice(0, 10); return day === today ? x <= today : x === day; });
  };
  const list = (key, d) => filtered(forStation(rawList(key, d)));
  const firstBusy = (d) => { for (const date of stripDays(d)) if (list('day:' + date, d).length) return 'day:' + date; return 'day:' + d.now.slice(0, 10); };

  const reload = () => load();
  const cardOpts = () => ({
    now: dash.now, loadedAt, today: dash.now.slice(0, 10), focus, showContact: !stationsMode,
    canApprove: session.approverId !== null,
  });

  // ── Frame ──
  const searchInput = h('input', { type: 'text', placeholder: t('Name, phone, order number or date'), autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
  const clearBtn = h('button', { class: 'hidden', 'aria-label': 'Clear', style: { color: 'var(--grey)' }, onclick: () => { searchInput.value = ''; onSearch(''); } }, icon('xmark.circle.fill', 18));
  const filterBtn = h('button', { class: 'roundbtn', 'aria-label': 'Filter' });
  const stripBox = h('div');
  const listBox = h('div', { class: 'body' });
  const outbox = outboxBanner();
  searchInput.addEventListener('input', () => onSearch(searchInput.value));
  filterBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const set = (k, v, fn) => () => { fn(v); store.set(k, v === true || v === false ? v : v); paintAll(); };
    popMenu(filterBtn, [
      { heading: t('Show') },
      ...[['all', 'All orders'], ['unpaid', 'Not paid'], ['ready', 'Ready'], ['notready', 'Not ready']].map(([k, l]) => ({ label: t(l), checked: filter === k, action: () => { filter = k; store.set('orderFilter', k); paintAll(); } })),
      { sep: true }, { heading: t('View') },
      { label: t('Cards'), checked: !compact, action: () => { compact = false; store.set('compactCards', false); paintAll(); } },
      { label: t('Compact'), checked: compact, action: () => { compact = true; store.set('compactCards', true); paintAll(); } },
    ]);
  });
  const search = h('div', { class: 'searchbar' },
    h('div', { class: 'pillfield' }, icon('magnifyingglass', 14), searchInput, clearBtn, micButton(searchInput, { size: 28, onText: (v) => onSearch(v) })),
    filterBtn);
  const personBar = stationsMode ? h('div', { class: 'pbar' }, h('button', { class: 'toggle', onclick: () => onSwap?.() }, icon('checklist', 15), t('Make list'))) : null;

  const el = page({ headerOpts: { gear: true, person: true }, tabs, body: h('div', null, personBar, search, outbox, stripBox, listBox) });

  function onSearch(text) {
    query = text; clearBtn.classList.toggle('hidden', !text);
    lookup.start(text);
  }

  function paintFilterBtn() {
    const active = filter !== 'all' || compact;
    filterBtn.classList.toggle('on', active);
    clear(filterBtn).append(icon('line.3.horizontal.decrease', 16));
  }

  function stripCard(key, top, mid, count, isCompact = false) {
    const on = current() === key;
    const c = h('button', { class: 'dcard' + (isCompact ? ' compact' : '') + (on ? ' on' : '') + (count === 0 && !on ? ' zero' : ''), 'data-key': key, onclick: () => { tab = key; paintAll(true); } },
      h('div', { class: 'top' }, top), h('div', { class: 'mid' }, mid), h('div', { class: 'cnt' + (count > 0 ? ' some' : '') }, plural(count)));
    return c;
  }
  function paintStrip(scrollSelected) {
    const keep = stripBox.firstChild ? stripBox.firstChild.scrollLeft : 0;
    clear(stripBox);
    if (!dash || results || searchState) return;
    const today = dash.now.slice(0, 10);
    const strip = h('div', { class: 'strip' });
    for (const date of stripDays(dash)) {
      strip.append(stripCard('day:' + date, date === today ? t('Today') : date === When.addDays(today, 1) ? t('Tomorrow') : When.dayLabel(date, { weekday: 'short' }), When.dayLabel(date, { month: 'short', day: 'numeric' }), list('day:' + date, dash).length));
    }
    strip.append(stripCard('later', t('Later'), '›', list('later', dash).length), h('div', { class: 'vsep' }), stripCard('completed', t('Done'), '✓', list('completed', dash).length, true), stripCard('canceled', t('Canceled'), '✕', list('canceled', dash).length, true));
    stripBox.append(strip);
    strip.scrollLeft = keep;
    if (scrollSelected) { const on = strip.querySelector('.on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }
  }

  function paintList() {
    clear(listBox);
    if (searchState === 'loading') { listBox.append(spinner()); return; }
    if (searchState === 'failed') {
      listBox.append(h('div', { role: 'alert' }, errBox(t('Search failed. Check your connection and try again.'))),
        btn(t('Try again'), 'outline', () => { searchInput.focus(); onSearch(searchInput.value); }, { inline: true }));
      return;
    }
    if (error) listBox.append(errBox(error));
    if (!dash) { if (!error) listBox.append(spinner()); return; }
    const cur = current();
    const today = dash.now.slice(0, 10);
    const base = results ? filtered(forStation(results)) : list(cur, dash);
    const desc = cur === 'completed' || cur === 'canceled';
    const shown = [...base].sort((a, b) => (desc ? b.pickup_at.localeCompare(a.pickup_at) : a.pickup_at.localeCompare(b.pickup_at)));
    const col = h('div', { class: 'col', style: { gap: '10px' } });
    if (!results && shown.length && cur !== 'canceled') {
      const owed = shown.reduce((s, o) => s + (o.status === 'canceled' ? 0 : o.balance_cents), 0);
      col.append(h('div', { class: 'summary' }, [plural(shown.length), stationsMode ? '' : money(shown.reduce((s, o) => s + o.total_cents, 0)), !stationsMode && owed > 0 ? t('%@ still to pay', money(owed)) : ''].filter(Boolean).join(' · ')));
    }
    if (results) col.append(h('div', { class: 'grey' }, shown.length === 1 ? t('1 result for “%@”', query) : t('%d results for “%@”', shown.length, query)));
    const grouped = cur === 'later' || results;
    const groups = grouped ? (() => { const m = new Map(); for (const o of shown) { const k = o.pickup_at.slice(0, 10); (m.get(k) || m.set(k, []).get(k)).push(o); } return [...m.entries()].sort((a, b) => (cur === 'completed' ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0]))); })() : [['', shown]];
    const opts = cardOpts();
    for (const [day, orders] of groups) {
      if (grouped) col.append(h('div', { class: 'dayh' }, When.dayName(day, today)));
      const grid = h('div', { class: 'grid' + (compact ? ' compact' : '') });
      for (const o of orders) {
        const common = { ...opts, act: () => OrderActions.act(o, reload) };
        grid.append(compact ? compactRow(o, common) : orderCard(o, { ...common, onToggle: (item) => OrderActions.toggleMade(item, reload), payTap: () => OrderActions.pay(o, reload), approveTap: () => OrderActions.approve(o, reload) }));
      }
      col.append(grid);
    }
    if (!shown.length) col.append(h('div', { class: 'empty' }, results ? t('No order matches.') : t('No orders')));
    listBox.append(col);
  }

  function paintAll(scrollSelected = false) { paintFilterBtn(); paintStrip(scrollSelected); paintList(); }

  async function load() {
    try {
      const d = await api.get('/api/dashboard');
      dash = d; loadedAt = Date.now(); store.set('dash', d); session.alerts = d.alerts; error = null;
      if (!picked) { picked = true; tab = firstBusy(d); }
      if (session.ordersTab && !stationsMode) {
        tab = session.ordersTab; session.ordersTab = null;
        lookup.cancel(); searchState = null; results = null;
        searchInput.value = query = ''; clearBtn.classList.add('hidden');
      }
    } catch (e) { if (!dash) error = e.message; }
    paintAll(true);
  }
  if (dash && !picked) { picked = true; tab = firstBusy(dash); }
  paintAll(true);
  load();
  const off = onTick(() => { if (!document.hidden) load(); });
  return { el, cleanup() { lookup.cancel(); off(); outbox.cleanup?.(); } };
}
