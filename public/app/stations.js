'use strict';

// The My station tab: the station is chosen by who you are; "My orders" shows that station's order cards.
function stationsHome() {
  const wrap = h('div');
  let showOrders = false, peek = null, child = null;
  const selected = () => {
    if (peek) return peek;
    const fixed = session.fixedStationId;
    if (fixed) return fixed;
    const saved = store.get('station', 0);
    if (session.stations.some((s) => s.id === saved)) return saved;
    return session.stations[0]?.id || 0;
  };
  const pick = (id) => {
    const fixed = session.fixedStationId;
    if (fixed) peek = id === fixed ? null : id;
    else { store.set('station', id); peek = null; }
    mount();
  };
  const mount = () => {
    child?.cleanup?.();
    child = showOrders
      ? ordersScreen({ fixedStation: selected(), tabs: 'station', onSwap: () => { showOrders = false; mount(); } })
      : stationsView({ station: selected(), pick, onSwap: () => { showOrders = true; mount(); } });
    clear(wrap).append(child.el);
  };
  mount();
  return { el: wrap, cleanup() { child?.cleanup?.(); } };
}

function stationsView({ station, pick, onSwap }) {
  let dash = store.get('dash', null);
  let loadedAt = Date.now();
  let error = null;

  const stationOf = (item) => {
    const p = session.product(item.product_id);
    return !p || p.category === 'Extras' ? null : (p.department_ids[0] ?? null);
  };
  const live = (d) => { const seen = new Set(); return [...d.today, ...d.tomorrow, ...d.upcoming].filter((o) => (o.status === 'open' || o.status === 'ready') && o.approval !== 'pending' && !seen.has(o.id) && seen.add(o.id)); };
  const byDayOf = (d) => {
    const today = d.now.slice(0, 10), m = new Map();
    for (const o of live(d)) { let k = o.pickup_at.slice(0, 10); if (k < today) k = today; (m.get(k) || m.set(k, []).get(k)).push(o); }
    return m;
  };
  const imageFor = (item) => session.product(item.product_id)?.image;

  const cardsBox = h('div', { class: 'stations' });
  const listBox = h('div', { class: 'col', style: { gap: '12px' } });
  const outbox = outboxBanner();
  const printBtn = h('button', { class: 'printbtn', 'aria-label': t('Print'), onclick: () => printList() }, icon('printer', 16));
  const personBar = h('div', { class: 'pbar' }, printBtn, h('button', { class: 'toggle', onclick: () => onSwap() }, icon('list.bullet.rectangle', 15), t('My orders')));
  const body = h('div', { class: 'body' }, h('div', { class: 'col', style: { gap: '12px' } }, cardsBox, listBox));
  const el = page({ headerOpts: { gear: true, person: true }, tabs: 'station', body: h('div', null, personBar, outbox, body) });

  function paint() {
    clear(cardsBox);
    for (const d of session.stations) {
      const n = dash ? live(dash).filter((o) => o.items.some((i) => stationOf(i) === d.id)).length : 0;
      cardsBox.append(h('button', { class: 'scard' + (station === d.id ? ' on' : ''), onclick: () => pick(d.id) }, h('b', null, t(d.name)), h('small', null, plural(n))));
    }
    clear(listBox);
    if (error) listBox.append(errBox(error));
    if (!dash) { if (!error) listBox.append(spinner()); return; }
    const today = dash.now.slice(0, 10), byDay = byDayOf(dash);
    const days = [...byDay.keys()].sort().filter((day) => byDay.get(day).some((o) => o.items.some((i) => stationOf(i) === station)));
    for (const day of days) {
      const name = When.dayName(day, today), short = When.dayShort(day);
      listBox.append(h('div', { class: 'col', style: { gap: '8px' } },
        h('div', { class: 'dayh' }, name, !name.includes(short) ? h('small', null, short) : null),
        bakeListCard(byDay.get(day), { stations: session.stations, stationOf, imageFor, now: dash.now, loadedAt, focusStation: station, showTitle: false })));
    }
    if (!days.length) listBox.append(h('div', { class: 'empty' }, t('Nothing to make for this day.')));
  }

  function printList() {
    if (!dash) return;
    const today = dash.now.slice(0, 10), byDay = byDayOf(dash);
    const sections = [];
    for (const day of [...byDay.keys()].sort()) {
      const orders = byDay.get(day), lines = MakeList.lines(orders, station, stationOf);
      if (!lines.length) continue;
      const name = When.dayName(day, today);
      sections.push({ title: name + (name.includes(When.dayShort(day)) ? '' : ' · ' + When.dayShort(day)), lines, messages: MakeList.messages(orders, station, stationOf) });
    }
    MakeList.printSheet(t(session.stations.find((s) => s.id === station)?.name || ''), sections);
  }

  async function load() {
    try { dash = await api.get('/api/dashboard'); loadedAt = Date.now(); store.set('dash', dash); error = null; }
    catch (e) { if (!dash) error = e.message; }
    paint();
  }
  paint();
  load();
  const off = onTick(() => { if (!document.hidden) load(); });
  return { el, cleanup() { off(); outbox.cleanup?.(); } };
}
