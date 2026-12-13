const native = globalThis.__native;
function check(text) {
  const out = JSON.parse(text);
  if (out && out.__error) throw new Error(out.__error);
  return out;
}
class StatementSync {
  constructor(db, sql) { this.db = db; this.sql = sql; }
  run(...params) { const r = check(native.dbRun(this.sql, JSON.stringify(params))); return { changes: r.changes, lastInsertRowid: r.lastInsertRowid }; }
  get(...params) { return check(native.dbAll(this.sql, JSON.stringify(params)))[0]; }
  all(...params) { return check(native.dbAll(this.sql, JSON.stringify(params))); }
}
export class DatabaseSync {
  constructor(file) { check(native.dbOpen(String(file))); }
  exec(sql) { check(native.dbExec(sql)); }
  prepare(sql) { return new StatementSync(this, sql); }
  close() {}
}
