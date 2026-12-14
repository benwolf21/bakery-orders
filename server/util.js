export class AppError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields || null;
  }
}

export const bad = (message, fields) => new AppError(400, message, fields);
export const forbidden = (message = 'You do not have permission to do that.') => new AppError(403, message);
export const notFound = (message = 'Not found.') => new AppError(404, message);
export const conflict = (message) => new AppError(409, message);

export function localNow(timezone = 'America/Los_Angeles', date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).reduce((acc, p) => (acc[p.type] = p.value, acc), {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

export const localDate = (iso) => iso.slice(0, 10);

export function addDays(dateString, days) {
  const [y, m, d] = dateString.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d + days));
  return base.toISOString().slice(0, 10);
}

export function minutesBetween(fromIso, toIso) {
  const a = Date.parse(fromIso.length === 16 ? fromIso + ':00Z' : fromIso + 'Z');
  const b = Date.parse(toIso.length === 16 ? toIso + ':00Z' : toIso + 'Z');
  return Math.round((b - a) / 60000);
}

// Date.parse rolls February 30 into March. Compare the UTC calendar day
// back to the input without interpreting bakery wall time in the host zone.
export function isCalendarDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const stamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value;
}

export const isIsoMinute = (value) => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) && isCalendarDay(value.slice(0, 10));

export const money = (cents) => `$${(cents / 100).toFixed(2)}`;

export function clean(value, max = 500) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export function cleanBlock(value, max = 1000) {
  return typeof value === 'string' ? value.replace(/\r/g, '').trim().slice(0, max) : '';
}
