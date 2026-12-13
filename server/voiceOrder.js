import { DISCOUNTS } from './menu.js';

const ONES = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60 };
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const plain = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function numberWordsToDigits(text) {
  const words = text.split(/\s+/);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/[,.]$/, '');
    if (w in TENS) {
      const next = ONES[(words[i + 1] || '').replace(/[,.]$/, '')];
      if (next !== undefined && next > 0 && next < 10) { out.push(String(TENS[w] + next)); i++; } else out.push(String(TENS[w]));
    } else if (w in ONES && !(w === 'oh' && false)) out.push(String(ONES[w]));
    else out.push(words[i]);
  }
  return out.join(' ');
}

function normalize(text) {
  let s = plain(text).replace(/[“”"]/g, ' ').replace(/’/g, "'");
  s = numberWordsToDigits(s);
  s = s.replace(/\b(\d{1,2})[.:](\d{2})\s*(a\.?m\.?|p\.?m\.?)/g, '$1:$2 $3').replace(/\b(\d{1,2})\s*(a\.?m\.?|p\.?m\.?)\b/g, '$1 $2');
  s = s.replace(/(\d+)\s*(?:by|x|times|×)\s*(\d+)/g, '$1x$2');
  s = s.replace(/(\d+)\s*(?:inch(?:es)?|in\b|")/g, '$1 inch');
  return s.replace(/\s+/g, ' ');
}

function optionKey(label) {
  return plain(label).replace(/[″"]/g, '').replace(/×/g, 'x').replace(/\s+/g, '');
}

function buildIndex(products) {
  const groups = new Map();
  for (const p of products) {
    const base = (p.family || p.name.split(',')[0]).trim();
    const option = (p.size_label || p.name.split(',').slice(1).join(',')).trim();
    const key = plain(base.replace(/\s*\(.*?\)\s*/g, ' ')).trim();
    if (!groups.has(key)) groups.set(key, { base, key, options: [] });
    groups.get(key).options.push({ product: p, option, optionKey: optionKey(option) });
  }
  return [...groups.values()].sort((a, b) => b.key.length - a.key.length);
}

function pickOption(group, windowText, warnings) {
  if (group.options.length === 1) return group.options[0];
  const size = windowText.match(/(\d+)x(\d+)/);
  const inch = windowText.match(/(\d+) inch/);
  const wanted = size ? `${size[1]}x${size[2]}` : inch ? inch[1] : null;
  if (wanted) {
    const hit = group.options.find((o) => o.optionKey === wanted);
    if (hit) return hit;
    if (size) { const alt = group.options.find((o) => o.optionKey === size[1]); if (alt) return alt; }
  }
  for (const word of ['mini', 'regular', 'large', 'small', 'big', 'medium']) {
    if (new RegExp(`\\b${word}\\b`).test(windowText)) { const hit = group.options.find((o) => plain(o.option).includes(word)); if (hit) return hit; }
  }
  const fallback = group.options.find((o) => /regular/.test(plain(o.option))) || group.options[0];
  warnings.push(`Which size of ${group.base}? I picked ${fallback.option || fallback.product.name}.`);
  return fallback;
}

function dateFor(word, today) {
  const base = new Date(today + 'T12:00:00Z');
  const iso = (d) => d.toISOString().slice(0, 10);
  if (word === 'today') return iso(base);
  if (word === 'tomorrow') return iso(new Date(base.getTime() + 86400000));
  const target = DAYS.indexOf(word);
  let delta = (target - base.getUTCDay() + 7) % 7;
  if (delta === 0) delta = 7;
  return iso(new Date(base.getTime() + delta * 86400000));
}

function findTime(s) {
  if (/\bnoon\b/.test(s)) return '12:00';
  const m = s.match(/\b(?:at|around|by|for)\s+(\d{1,2})(?:(?::|\s)(\d{2})\b)?\s*(a\.?m\.?|p\.?m\.?|in the morning|in the afternoon|in the evening|tonight)?/) || s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/);
  if (!m) return null;
  let h = Number(m[1]); const min = m[2] ? Number(m[2]) : 0; const mer = (m[3] || '').replace(/\./g, '');
  if (h > 24 || min > 59) return null;
  if (mer.startsWith('p') || /afternoon|evening|tonight/.test(mer)) { if (h < 12) h += 12; }
  else if (mer.startsWith('a') || /morning/.test(mer)) { if (h === 12) h = 0; }
  else if (h >= 1 && h <= 6) h += 12;
  else if (h === 12) h = 12;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function findPhone(text) {
  const digitsText = plain(text).replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => String(ONES[w]));
  const m = digitsText.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{7}\b|\b\d{3}[\s.-]?\d{4}\b/);
  return m ? m[0].replace(/[^\d+]/g, '') : '';
}

const NAME_AVOID = new Set(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'today', 'tomorrow', 'tonight', 'noon', 'morning', 'afternoon', 'evening', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'phone', 'number', 'pickup', 'pick', 'paid', 'order', 'new', 'and', 'with', 'the', 'for', 'at', 'on', 'please', 'her', 'his', 'their', 'that', 'this', 'okay', 'ok', 'um', 'yes', 'no', 'hi', 'hello', 'hey', 'customer', 'she', 'he', 'they', 'it', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'cash', 'card', 'zelle', 'venmo', 'employee']);

function tidyName(tokens, avoid) {
  const out = [];
  for (const raw of tokens) {
    const w = raw.replace(/[,;:!?]+$/, '').replace(/\.$/, (m) => (out.length ? m : ''));
    const l = plain(w).replace(/\./g, '');
    if (!w || avoid.has(l)) break;
    if (!out.length) { if (!/^[A-Za-zÀ-ÿ'’-]{2,}$/.test(w)) return ''; out.push(w); continue; }
    if (/^[A-Za-z]\.?$/.test(w)) { out.push(w); break; }
    if (/^[A-ZÀ-Ý][A-Za-zÀ-ÿ'’-]+$/.test(w)) { out.push(w); break; }
    break;
  }
  if (!out.length) return '';
  return out.map((w, i) => (i === 1 && w.replace('.', '').length === 1 ? w.replace('.', '').toUpperCase() + '.' : w[0].toUpperCase() + w.slice(1))).join(' ');
}

function findName(text, avoid) {
  const take = (m) => (m ? tidyName(m[1].trim().split(/\s+/).slice(0, 3), avoid) : '');
  const explicit = text.match(/\b(?:name is|under the name|under|customer is|customer name is|it'?s for|its for|new order for|order for|order is for)\s+([A-Za-zÀ-ÿ'’.-]+(?:\s+[A-Za-zÀ-ÿ'’.-]+){0,2})/i);
  const a = take(explicit);
  if (a) return a;
  const lead = text.match(/^\s*(?:(?:ok(?:ay)?|so|um|hi|hello|alright|right|yeah|and)[,\s]+)*(?:this is\s+)?([A-Za-zÀ-ÿ'’-]+(?:\s+[A-Za-z]\.?)?(?:\s+[A-ZÀ-Ý][A-Za-zÀ-ÿ'’-]+)?)\s+(?:just|has|wants?|would|will|is|called|ordered|orders|ordering|needs?|placed|phoned|paid|picking|asked|also)\b/i);
  const b = take(lead);
  if (b) return b;
  return take(text.match(/\bfor\s+([A-Za-zÀ-ÿ'’.-]+(?:\s+[A-Za-zÀ-ÿ'’.-]+){0,2})/));
}

export function parseVoiceOrder(text, products, { today } = {}) {
  const warnings = [];
  const heard = String(text || '').trim();
  const norm = normalize(heard);
  const index = buildIndex(products);

  const taken = [];
  const hits = [];
  for (const group of index) {
    const words = group.key.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const re = new RegExp(`\\b${words.map(esc).join('\\s+')}(?:e?s)?\\b`, 'g');
    let m;
    while ((m = re.exec(norm))) {
      const start = m.index, end = m.index + m[0].length;
      if (taken.some(([a, b]) => start < b && end > a)) continue;
      taken.push([start, end]);
      hits.push({ group, start, end });
    }
  }
  hits.sort((a, b) => a.start - b.start);

  const items = [];
  for (const [i, hit] of hits.entries()) {
    const before = norm.slice(Math.max(0, hit.start - 14), hit.start);
    const qtyMatch = before.match(/(\d{1,3})\s*(?:x\s*)?(?:of\s+)?(?:the\s+)?$/);
    const qty = qtyMatch && !/\d+x\d+\s*$/.test(before) ? Math.min(999, Number(qtyMatch[1])) : 1;
    const nextStart = hits[i + 1] ? hits[i + 1].start : norm.length;
    const windowText = norm.slice(hit.end, Math.min(nextStart, hit.end + 28));
    const option = pickOption(hit.group, windowText, warnings);
    const existing = items.find((it) => it.product_id === option.product.id);
    if (existing) existing.qty += qty;
    else items.push({ product_id: option.product.id, name: option.product.name, qty, price_cents: option.product.price_cents, can_precut: !!option.product.can_precut, asks_inscription: !!option.product.asks_inscription, instructions: '' });
  }
  if (!items.length) warnings.push('I did not hear any menu item.');

  const wantsPrecut = /\b(?:pre ?-?cut|sliced|cut (?:it|them) (?:up|in))/.test(norm);
  if (wantsPrecut) {
    const cakes = items.filter((it) => it.can_precut);
    if (cakes.length) for (const it of cakes) it.instructions = 'Pre-cut';
    else warnings.push('Pre-cut was mentioned but none of these items can be pre-cut.');
  }
  const msg = heard.match(/\b(?:write|writes|written|message|inscription|says|saying|reads|right(?=\s+(?:happy|birthday|congrat|mazel|good|welcome)))\s+["“]?(.+?)["”]?(?:[.]|,? (?:and|the|name|phone|pick|paid|not paid|for)\b|$)/i);
  if (msg) {
    const text = msg[1].replace(/\s+/g, ' ').trim();
    const cake = items.find((it) => it.asks_inscription);
    if (text && cake) cake.instructions = [cake.instructions, text.charAt(0).toUpperCase() + text.slice(1)].filter(Boolean).join(', ');
    else if (text) warnings.push('There is no cake to write that message on.');
  }

  let date = null;
  const dayWord = norm.match(/\b(today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (dayWord && today) date = dateFor(dayWord[1], today);
  const time = findTime(norm);
  if (!date && time && today) date = today;
  const pickup_at = date && time ? `${date}T${time}` : '';
  if (!pickup_at) warnings.push(date ? 'What time is the pickup?' : time ? 'Which day is the pickup?' : 'When is the pickup?');

  const notPaid = /\b(?:not paid|unpaid|has not paid|hasn't paid|didn't pay|did not pay|will pay|pays (?:later|at pickup|when))\b/.test(norm);
  const paid = !notPaid && /\b(?:paid|already paid|prepaid|pre paid)\b/.test(norm);
  const methodHit = norm.match(/\b(gift card|cash|card|credit|zelle|venmo|check|cheque)\b/);
  const method = paid ? (methodHit ? ({ 'gift card': 'Gift card', cash: 'Cash', card: 'Card', credit: 'Card', zelle: 'Zelle', venmo: 'Venmo', check: 'Check', cheque: 'Check' })[methodHit[1]] : 'Cash') : '';

  let discount = 0;
  const dm = norm.match(/(\d+)\s*(?:percent|%)\s*(?:off|discount)?/);
  if (dm && DISCOUNTS.includes(Number(dm[1]))) discount = Number(dm[1]);
  if (/\bemployee\b/.test(norm)) discount = 50;

  const customer_phone = findPhone(heard);
  const productWords = new Set(products.flatMap((p) => plain(`${p.family || ''} ${p.name}`).split(/[^a-z0-9]+/).filter((w) => w.length > 2)));
  const customer_name = findName(heard, new Set([...NAME_AVOID, ...productWords]));
  if (!customer_name) warnings.push('What is the name?');

  return { heard, customer_name, customer_phone, pickup_at, items, paid, payment_method: method, discount_percent: discount, warnings };
}
