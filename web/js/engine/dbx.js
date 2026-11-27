// sqlite-wasm (oo1) の薄いラッパ。結果は {列名: 値} のオブジェクト配列。
export class Db {
  constructor(db, persistent) { this.db = db; this.persistent = persistent; }
  all(sql, params = []) { return this.db.exec({ sql, bind: params, returnValue: 'resultRows', rowMode: 'object' }); }
  one(sql, params = []) { return this.all(sql, params)[0] ?? null; }
  val(sql, params = []) { return params.length ? this.db.selectValue(sql, params) : this.db.selectValue(sql); }
  run(sql, params = []) { this.db.exec({ sql, bind: params }); }
  script(sql) { this.db.exec(sql); }
  prepare(sql) { return this.db.prepare(sql); }
  changes() { return this.db.changes(); }
  lastId() { return this.db.selectValue('SELECT last_insert_rowid()'); }
  begin() { this.db.exec('BEGIN'); }
  commit() { this.db.exec('COMMIT'); }
  /** 同期トランザクション */
  tx(fn) {
    this.begin();
    try { const r = fn(); this.commit(); return r; } catch (e) { try { this.db.exec('ROLLBACK'); } catch { /* */ } throw e; }
  }
  getMeta(key, dflt = null) { const v = this.val('SELECT value FROM meta WHERE key=?', [key]); return v === undefined ? dflt : v; }
  setMeta(key, value) { this.run('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)', [key, String(value)]); }
  bumpVersion() { const v = parseInt(this.getMeta('data_version', '1'), 10) + 1; this.setMeta('data_version', v); return v; }
}
