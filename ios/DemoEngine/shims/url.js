export const fileURLToPath = (u) => String(u.href || u).replace(/^file:\/\//, '');
export const pathToFileURL = (p) => ({ href: 'file://' + p });
