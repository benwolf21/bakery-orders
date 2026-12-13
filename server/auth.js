import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { AppError, forbidden } from './util.js';

const SESSION_SECONDS = 90 * 24 * 60 * 60;
const MAX_LOCKOUT_SECONDS = 60;

export function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [kind, saltHex, keyHex] = String(stored).split('$');
  if (kind !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

const sha = (text) => createHash('sha256').update(text).digest('hex');

const failures = new Map();

function lockoutSeconds(username, now) {
  const record = failures.get(username);
  if (!record || record.count < 5) return 0;
  const wait = Math.min(MAX_LOCKOUT_SECONDS, 5 * 2 ** (record.count - 5));
  return Math.max(0, Math.ceil((record.last + wait * 1000 - now) / 1000));
}

export function login(db, username, password, now = Date.now()) {
  const name = String(username || '').trim().toLowerCase();
  const wait = lockoutSeconds(name, now);
  if (wait > 0) throw new AppError(429, `Too many wrong attempts. Try again in ${wait} seconds.`);
  const employee = db.prepare('SELECT * FROM employees WHERE username = ? AND active = 1').get(name);
  const ok = employee && verifyPassword(String(password || ''), employee.password_hash);
  if (!ok) {
    const record = failures.get(name) || { count: 0, last: 0 };
    failures.set(name, { count: record.count + 1, last: now });
    throw new AppError(401, 'Wrong username or password.');
  }
  failures.delete(name);
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token_hash, employee_id, expires_at) VALUES (?, ?, ?)').run(sha(token), employee.id, Math.floor(now / 1000) + SESSION_SECONDS);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Math.floor(now / 1000));
  return { token, maxAge: SESSION_SECONDS, employee: publicEmployee(employee) };
}

export function logout(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}

export function employeeFromToken(db, token, now = Date.now()) {
  if (!token) return null;
  const row = db.prepare(`SELECT e.* FROM sessions s JOIN employees e ON e.id = s.employee_id
                          WHERE s.token_hash = ? AND s.expires_at > ? AND e.active = 1`).get(sha(token), Math.floor(now / 1000));
  return row ? publicEmployee(row) : null;
}

export const CAPABILITIES = ['sales', 'points', 'quotes', 'online_settings', 'export', 'refunds', 'schedule'];

// Owners and managers can do all of these. Anyone else can only do what the owner has switched on for them.
export function hasCap(db, id, cap) {
  const e = db.prepare('SELECT role, permissions, active FROM employees WHERE id = ?').get(Number(id));
  if (!e || !e.active) return null;
  return (e.role === 'owner' || e.role === 'manager' || String(e.permissions || '').split(',').includes(cap)) ? db.prepare('SELECT id, name, role, department_id FROM employees WHERE id = ?').get(Number(id)) : null;
}

export function publicEmployee(row) {
  return { permissions: String(row.permissions || '').split(',').filter(Boolean), id: row.id, name: row.name, username: row.username, role: row.role, department_id: row.department_id ?? null, active: !!row.active, language: row.language || 'en' };
}

export function resetFailures() { failures.clear(); }

const RULES = {
  'order.create': ['owner', 'manager', 'counter', 'department'],
  'order.edit': ['owner', 'manager', 'counter', 'department'],
  'order.cancel': ['owner', 'manager', 'counter', 'department'],
  'order.collect': ['owner', 'manager', 'counter', 'department'],
  'order.view': ['owner', 'manager', 'counter', 'department'],
  'payment.record': ['owner', 'manager', 'counter', 'department'],
  'payment.view': ['owner', 'manager', 'counter', 'department'],
  'audit.view': ['owner', 'manager'],
  'task.work': ['owner', 'manager', 'counter', 'department'],
  'admin.manage': ['owner', 'manager', 'counter'],
  'admin.owner': ['owner'],
};

export function can(actor, action) {
  return !!actor && (RULES[action] || []).includes(actor.role);
}

export function require(actor, action) {
  if (!actor) throw new AppError(401, 'Please sign in.');
  if (!can(actor, action)) throw forbidden();
}
