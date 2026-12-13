import './shims/globals.js';
import * as httpShim from './shims/http.js';
import { createApp } from '../../server/index.js';
import { createOrder, taskAction, collectOrder } from '../../server/orders.js';
import { getSettings } from '../../server/db.js';
import { localNow, addDays } from '../../server/util.js';
import { openDb } from '../../server/db.js';
import { seedDemoExtras } from '../../server/demo.js';
import { seedIfEmpty, applyPhotos, applyPrecut, applyRenames, applyExtras, applyCafeAddOns, applyMenuAdditions, applySharedLogin, applyPhotoFixes } from '../../server/seed.js';

const native = globalThis.__native;
const live = new Map();

globalThis.__start = (file) => {
  process.env.BAKERY_DB = file;
  const db = openDb(file);
  seedIfEmpty(db, { demoPasswords: true });
  applySharedLogin(db, { demoPasswords: true });
  applyRenames(db);
  applyExtras(db);
  applyCafeAddOns(db);
  applyMenuAdditions(db);
  applyPhotoFixes(db);
  applyPhotos(db);
  applyPrecut(db);
  try { seedSampleOrders(db); } catch (error) { native.log('sample orders: ' + JSON.stringify(error.fields || error.message)); }
  try { seedDemoExtras(db); } catch (error) { native.log('demo extras: ' + JSON.stringify(error.fields || error.message)); }
  createApp(db);
};


function seedSampleOrders(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM orders').get().n) return;
  const settings = getSettings(db);
  const now = localNow(settings.timezone);
  const person = (username) => { const r = db.prepare('SELECT * FROM employees WHERE username = ?').get(username); return { id: r.id, name: r.name, role: r.role, department_id: r.department_id }; };
  const counter = person('counter1');
  const product = (name) => db.prepare('SELECT id FROM products WHERE name = ?').get(name).id;
  const openDay = (offset) => { let day = addDays(now.slice(0, 10), offset); while (settings.closed_weekdays.includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, 1); return day; };
  const later = now.slice(11, 16) < '12:00';
  const make = (name, phone, day, time, items, pay) => createOrder(db, counter, { client_token: `demo-${name}`, customer_name: name, customer_phone: phone, pickup_at: `${day}T${time}`,
    items: items.map(([n, qty, instructions]) => ({ product_id: product(n), qty, instructions: instructions || '' })), ...pay });
  const unpaid = { payment_status: 'unpaid', paid_cents: 0, payment_method: '' };
  const first = make('Dana L.', '310-555-0101', openDay(1), '10:00', [['Royal Chocolate, 8×8', 1, 'Write "Happy Birthday Noa"'], ['Mixed Fruit Tart, 8″', 1], ['Croissant, Regular', 4]], { payment_status: 'partial', paid_cents: 5000, payment_method: 'Cash' }).order;
  make('Office lunch', '310-555-0102', openDay(2), '12:00', [['Croissant, Mini', 40], ['Pain au Chocolat, Mini', 30], ['Almond Croissant, Mini', 20], ['Catering Caesar Salad, Big', 2]], unpaid);
  const paid = { payment_status: 'paid', paid_cents: undefined, payment_method: 'Card' };
  const minutes = Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16));
  const slot = (k) => { const m = Math.ceil((minutes + 30 + k * 30) / 15) * 15; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const todayOrder = (k, ...args) => { try { return make(args[0], args[1], openDay(0), slot(k), args[2], args[3]).order; } catch { return make(args[0], args[1], openDay(1), later ? '13:30' : `${9 + k}:30`, args[2], args[3]).order; } };
  todayOrder(0, 'Avi M.', '310-555-0103', [['Pain au Chocolat, Regular', 2], ['Almond Croissant, Regular', 2], ['Pain au Raisin, Regular', 1]], paid);
  const pickedUp = todayOrder(1, 'Marc D.', '310-555-0106', [['Opera, 6×6', 1, 'Write "Bravo Julie"'], ['Croissant, Regular', 2]], paid);
  for (const task of pickedUp.tasks) taskAction(db, person(task.department_slug), task.id, 'ready');
  try { collectOrder(db, counter, pickedUp.id); } catch {}
  const readyToday = todayOrder(2, 'Léa S.', '310-555-0107', [['Tart Tatin, 8″', 1], ['Pecan Pie, 8″', 1]], paid);
  for (const task of readyToday.tasks) taskAction(db, person(task.department_slug), task.id, 'ready');
  const waiting = todayOrder(3, 'Sophie R.', '310-555-0108', [['Paris-Brest, 9″', 1], ['St. Honoré, 6″', 1, 'Write "Joyeux anniversaire"']], { payment_status: 'partial', paid_cents: 3000, payment_method: 'Cash' });
  for (const task of waiting.tasks) taskAction(db, person(task.department_slug), task.id, 'start');
  const ready = make('Rachel B.', '310-555-0104', openDay(1), '08:00', [['Chocolate Chip Brioche', 3], ['Country Sourdough Loaf', 2]], { payment_status: 'paid', paid_cents: undefined, payment_method: 'Card' }).order;
  for (const task of ready.tasks) taskAction(db, person('bread'), task.id, 'ready');
  const started = make('Tomer K.', '310-555-0105', openDay(1), '11:00', [['Black Forest, ½ sheet (30–50)', 1, 'Write "Congratulations"']], { payment_status: 'partial', paid_cents: 8000, payment_method: 'Zelle' }).order;
  for (const task of started.tasks) taskAction(db, person('cakes'), task.id, 'start');
  for (const task of first.tasks.filter((t) => t.department_slug === 'bread')) taskAction(db, person('bread'), task.id, 'acknowledge');
}

function makeReq(method, url, headers, body) {
  const listeners = {};
  const chunks = body ? [Buffer.from(body)] : [];
  return {
    method, url, headers,
    on(event, fn) { (listeners[event] ||= []).push(fn); },
    emit(event) { (listeners[event] || []).forEach((fn) => fn()); },
    [Symbol.asyncIterator]() { let i = 0; return { next: async () => (i < chunks.length ? { value: chunks[i++], done: false } : { done: true }) }; },
  };
}

function makeRes(id) {
  const listeners = [];
  let status = 200, sent = false, done = false;
  const headers = {};
  const head = () => { if (!sent) { sent = true; res.headersSent = true; native.respond(id, 'head', JSON.stringify({ status, headers })); } };
  const body = (data) => {
    if (typeof data === 'string') native.respond(id, 'text', data);
    else if (data && data.length) native.respond(id, 'base64', Buffer.from(data).toString('base64'));
  };
  const res = {
    headersSent: false,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    writeHead(s, h = {}) { status = s; for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = v; },
    write(data) { head(); body(data); },
    end(data) { if (done) return; done = true; head(); if (data) body(data); native.respond(id, 'end', ''); listeners.splice(0).forEach((fn) => fn()); },
    on(event, fn) { if (event === 'close') listeners.push(fn); },
  };
  return res;
}

globalThis.__handle = (id, method, url, headersJson, body) => {
  const req = makeReq(method, url, JSON.parse(headersJson), body);
  const res = makeRes(id);
  live.set(id, { req, res });
  Promise.resolve(httpShim.lastServer.handler(req, res)).catch((error) => {
    native.log('handler error ' + ((error && error.stack) || error));
    if (!res.headersSent) { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"Something went wrong."}'); } else res.end();
  });
};

globalThis.__close = (id) => { const entry = live.get(id); if (entry) { entry.req.emit('close'); entry.res.end(); live.delete(id); } };
