import { getSettings, saveSetting } from './db.js';
import { BAKERY } from './menu.js';
import { bad, clean, cleanBlock } from './util.js';

// Who the bakery is: its name and contact details. The details in menu.js are only the starting values;
// the owner changes them in the app (More → Business details) and nothing else in the server names the bakery.
export function businessOf(db) {
  return { ...BAKERY, ...(getSettings(db).business || {}) };
}

// First line of the address, used in short messages ("ready to pick up at 100 Example Street").
export const streetOf = (business) => String(business.address || '').split(',')[0].trim();

const FIELDS = { name: 80, tagline: 160, address: 200, phone: 40, email: 120, website: 160 };

export function saveBusiness(db, input) {
  const current = businessOf(db);
  const next = { ...current };
  const fields = {};
  for (const [key, max] of Object.entries(FIELDS)) {
    if (input[key] === undefined) continue;
    next[key] = clean(input[key], max);
  }
  if (input.about !== undefined) next.about = cleanBlock(input.about, 1000);
  if (input.dietary !== undefined) next.dietary = cleanBlock(input.dietary, 400);
  if (!next.name) fields.name = 'Enter the bakery name.';
  if (next.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next.email)) fields.email = 'That email address does not look right.';
  if (next.website && !/^https?:\/\/\S+$/.test(next.website)) fields.website = 'Start the website with https://';
  if (Object.keys(fields).length) throw bad('Please fix the highlighted fields.', fields);
  saveSetting(db, 'business', next);
  return businessOf(db);
}

// "ready" and "cancel" style texts carry {bakery}, {phone} and {street}; this fills them in.
export function businessVars(db) {
  const b = businessOf(db);
  return { bakery: b.name, phone: b.phone, street: streetOf(b), address: b.address };
}
