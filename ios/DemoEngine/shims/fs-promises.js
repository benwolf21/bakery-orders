const files = new Map();
export const mkdir = async () => {};
export const writeFile = async (path, data) => { files.set(path, data); };
export const readFile = async (path) => { if (!files.has(path)) throw new Error('No such file'); return files.get(path); };
