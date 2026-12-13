import { getSettings } from './db.js';
import { bad, conflict, notFound, localNow, localDate, minutesBetween } from './util.js';

const now = (db) => localNow(getSettings(db).timezone);

const person = (db, id) => {
  const e = db.prepare("SELECT id, name FROM employees WHERE id = ? AND active = 1 AND username NOT IN ('online')").get(Number(id));
  if (!e) throw bad('Pick your name at the top first.');
  return e;
};

const view = (db, e) => {
  const open = db.prepare('SELECT id, clock_in FROM time_entries WHERE employee_id = ? AND clock_out IS NULL').get(e.id) || null;
  const today = localDate(now(db));
  const done = db.prepare("SELECT clock_in, clock_out FROM time_entries WHERE employee_id = ? AND substr(clock_in, 1, 10) = ? AND clock_out IS NOT NULL").all(e.id, today);
  const minutes = done.reduce((s, r) => s + minutesBetween(r.clock_in, r.clock_out), 0) + (open && open.clock_in.slice(0, 10) === today ? minutesBetween(open.clock_in, now(db)) : 0);
  return { person: e, open, today_minutes: minutes };
};

export function clockStatus(db, personId) { return view(db, person(db, personId)); }

export function clockIn(db, personId) {
  const e = person(db, personId);
  if (db.prepare('SELECT 1 FROM time_entries WHERE employee_id = ? AND clock_out IS NULL').get(e.id)) throw conflict(`${e.name} is already clocked in.`);
  db.prepare('INSERT INTO time_entries(employee_id, clock_in) VALUES (?, ?)').run(e.id, now(db));
  return view(db, e);
}

export function clockOut(db, personId) {
  const e = person(db, personId);
  const open = db.prepare('SELECT id FROM time_entries WHERE employee_id = ? AND clock_out IS NULL').get(e.id);
  if (!open) throw conflict(`${e.name} is not clocked in.`);
  db.prepare('UPDATE time_entries SET clock_out = ? WHERE id = ?').run(now(db), open.id);
  return view(db, e);
}

// Hours per person over a range, for whoever pays the team. Someone still clocked in counts up to now.
export function hoursReport(db, from, to) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '') || to < from) throw bad('Choose the days to add up.');
  const rows = db.prepare(`SELECT t.id, t.employee_id, e.name, t.clock_in, t.clock_out FROM time_entries t JOIN employees e ON e.id = t.employee_id
    WHERE substr(t.clock_in, 1, 10) BETWEEN ? AND ? ORDER BY t.clock_in`).all(from, to);
  const people = new Map();
  for (const r of rows) {
    const minutes = minutesBetween(r.clock_in, r.clock_out || now(db));
    const p = people.get(r.employee_id) || { employee_id: r.employee_id, name: r.name, minutes: 0, days: new Set(), still_in: false, entries: [] };
    p.minutes += minutes; p.days.add(r.clock_in.slice(0, 10)); if (!r.clock_out) p.still_in = true;
    p.entries.push({ id: r.id, clock_in: r.clock_in, clock_out: r.clock_out, minutes });
    people.set(r.employee_id, p);
  }
  const list = [...people.values()].map((p) => ({ ...p, days: p.days.size })).sort((a, b) => a.name.localeCompare(b.name));
  return { from, to, total_minutes: list.reduce((s, p) => s + p.minutes, 0), people: list };
}

// A manager fixes a forgotten clock-out.
export function fixEntry(db, id, { clock_out }) {
  const row = db.prepare('SELECT id, clock_in FROM time_entries WHERE id = ?').get(id);
  if (!row) throw notFound('No such entry.');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(clock_out || '')) throw bad('Enter the time they left.', { clock_out: 'Enter the time they left.' });
  const out = clock_out.length === 16 ? `${clock_out}:00` : clock_out;
  if (out <= row.clock_in) throw bad('They cannot leave before they arrive.', { clock_out: 'They cannot leave before they arrive.' });
  db.prepare('UPDATE time_entries SET clock_out = ? WHERE id = ?').run(out, id);
}
