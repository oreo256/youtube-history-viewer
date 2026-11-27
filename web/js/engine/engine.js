// エンジン: DB 初期化 + ルーター + インポート。Worker からもテスト(Node)からも同じものを使う。
import { SCHEMA } from './schema.js';
import { Db } from './dbx.js';
import { Ctx, HttpError } from './deps.js';
import { runImport } from './importer.js';
import { routes as coreRoutes } from './routes_core.js';
import { routes as historyRoutes } from './routes_history.js';
import { routes as memoriesRoutes } from './routes_memories.js';
import { routes as statsRoutes } from './routes_stats.js';

const ROUTES = [...coreRoutes, ...statsRoutes, ...historyRoutes, ...memoriesRoutes].map(([method, pattern, handler]) => {
  const names = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`);
  return { method, re, names, handler };
});

export function createEngine(sqlite3, rawDb, { persistent = false, storageNote = null } = {}) {
  rawDb.exec('PRAGMA synchronous=OFF; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-65536;');
  const db = new Db(rawDb, persistent);
  db.script(SCHEMA);
  const state = { importing: false, cancel: false, persistent, storageNote, sqliteVersion: sqlite3.version.libVersion };

  return {
    db, state,
    call(method, path, params = {}, body = undefined) {
      for (const r of ROUTES) {
        if (r.method !== method) continue;
        const m = r.re.exec(path);
        if (!m) continue;
        const args = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
        return r.handler(new Ctx(db, state), params || {}, body, args);
      }
      throw new HttpError(404, `不明なAPI: ${method} ${path}`);
    },
    async importFile(file, name, onProgress) {
      if (state.importing) throw new HttpError(409, 'インポートはすでに実行中です');
      state.importing = true;
      state.cancel = false;
      try {
        return await runImport(db, file, { name, onProgress, isCancelled: () => state.cancel });
      } finally {
        state.importing = false;
      }
    },
    cancelImport() { state.cancel = true; },
  };
}
