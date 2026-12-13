export const sep = '/';
export function normalize(p) {
  const out = [];
  for (const seg of String(p).split('/')) { if (seg === '..') out.pop(); else if (seg && seg !== '.') out.push(seg); }
  return (String(p).startsWith('/') ? '/' : '') + out.join('/');
}
export const join = (...parts) => normalize(parts.join('/'));
export const resolve = (...parts) => normalize(parts.join('/'));
export const dirname = (p) => String(p).split('/').slice(0, -1).join('/') || '/';
export const extname = (p) => { const m = /\.[^./]+$/.exec(String(p)); return m ? m[0] : ''; };
