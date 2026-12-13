const native = globalThis.__native;
export function randomBytes(n) { return Buffer.from(native.randomHex(n), 'hex'); }
export function scryptSync(password, salt, length) {
  const seed = native.sha256(`${password}|${Buffer.from(salt).toString('hex')}`);
  let out = '';
  while (out.length < length * 2) out += native.sha256(seed + out.length);
  return Buffer.from(out.slice(0, length * 2), 'hex');
}
export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}
export function createHash(kind) {
  let data = '';
  return { update(text) { data += text; return this; }, digest() { return kind === 'sha1' ? native.sha1(data) : native.sha256(data); } };
}
