'use strict';

let current = null;

function mount(node) {
  current?.cleanup?.();
  current = null;
  const app = clear($('#app'));
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  if (node?.el) { current = node; app.append(node.el); } else if (node) app.append(node);
  window.scrollTo(0, 0);
}

function splash(text) {
  return h('div', { class: 'splash' }, h('img', { src: '/app/wordmark-black.png', alt: 'Petit Pain Bakery' }), spinner(), text ? h('div', { class: 'grey' }, text) : null);
}

function route() {
  if (!session.me) {
    mount(signInScreen(() => {
      // A shared tablet may still have the previous employee selected.
      session.personId = 0;
      const target = session.fixedStationId ? '#/station' : '#/new';
      if (location.hash === target) route(); else location.hash = target;
    }));
    return;
  }
  if (!session.boot) {
    mount(h('div', { class: 'splash' }, spinner(), h('div', { class: 'grey' }, t('Loading the menu…')), btn(t('Try again'), 'outline', async () => { await session.loadBoot(); route(); }, { inline: true })));
    session.loadBoot().then(() => { if (session.boot) route(); });
    return;
  }
  const hash = location.hash.replace(/^#\/?/, '') || 'new';
  const [name, arg] = hash.split('/');
  try {
    if (name === 'new') mount(newOrderScreen({ onDone: () => { location.hash = '#/front'; } }));
    else if (name === 'front') mount(ordersScreen());
    else if (name === 'station') mount(stationsHome());
    else if (name === 'order' && arg) mount(orderDetailScreen(Number(arg)));
    else if (name === 'prices') mount(pricesScreen());
    else if (name === 'people') mount(peopleScreen());
    else if (name === 'sales') mount(salesScreen());
    else if (name === 'soldout') mount(soldOutScreen());
    else { location.hash = '#/new'; }
  } catch (e) {
    console.error(e);
    mount(h('div', { class: 'splash' }, h('div', { class: 'err' }, '⚠ ' + e.message), btn(t('Try again'), 'outline', route, { inline: true })));
  }
}

window.addEventListener('hashchange', () => { document.querySelectorAll('.fullsheet').forEach((s) => s.remove()); route(); });
window.addEventListener('signed-out', () => { if (session.me) session.drop(); route(); });
window.addEventListener('lang-changed', () => { route(); });
window.addEventListener('theme-changed', () => { route(); });
window.addEventListener('person-changed', () => {
  const target = session.fixedStationId ? '#/station' : '#/front';
  if (location.hash === target) route(); else location.hash = target;
});

(async function boot() {
  applyTheme(store.get('theme', 'classic'));
  setLang(lang);
  await loadStrings();
  mount(splash());
  await session.start();
  if (!location.hash || location.hash === '#') location.hash = session.me && session.fixedStationId ? '#/station' : '#/new';
  route();
  if ('serviceWorker' in navigator) { /* the page needs the server for orders, so there is nothing to cache offline */ }
})();
