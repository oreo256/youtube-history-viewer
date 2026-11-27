// Web Worker: SQLite-wasm を動かし、画面(メインスレッド)からの要求に答える。
// 視聴履歴は このブラウザの中(OPFS または メモリ)にだけ保存され、外部には送信されません。
import sqlite3InitModule from '../../vendor/sqlite/index.mjs';
import { createEngine } from './engine.js';

let engine = null;

async function init() {
  const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: (...a) => console.warn(...a) });
  let db = null;
  let persistent = false;
  let storageNote = null;
  if (typeof sqlite3.installOpfsSAHPoolVfs === 'function') {
    try {
      // OPFS(ブラウザ内のプライベート領域)に保存。COOP/COEP ヘッダ不要の方式。
      const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'yt-history-pool', directory: '/yt-history', initialCapacity: 6 });
      db = new pool.OpfsSAHPoolDb('/history.sqlite3');
      persistent = true;
    } catch (e) {
      storageNote = `ブラウザ内保存を使えないため、このタブを閉じるとデータは消えます(${e?.name ?? 'Error'}。他のタブで開いている場合は閉じてから再読み込みしてください)`;
    }
  } else {
    storageNote = 'このブラウザはブラウザ内への永続保存に未対応のため、タブを閉じるとデータは消えます。';
  }
  if (!db) db = new sqlite3.oo1.DB(':memory:');
  engine = createEngine(sqlite3, db, { persistent, storageNote });
  return { persistent, storageNote, sqliteVersion: sqlite3.version.libVersion };
}

self.onmessage = async (ev) => {
  const m = ev.data;
  const reply = (payload) => self.postMessage({ id: m.id, ...payload });
  try {
    if (m.type === 'init') return reply({ ok: true, result: await init() });
    if (!engine) throw Object.assign(new Error('エンジンが初期化されていません'), { status: 500 });
    if (m.type === 'call') return reply({ ok: true, result: engine.call(m.method, m.path, m.params, m.body) });
    if (m.type === 'import') {
      const result = await engine.importFile(m.file, m.file.name, (p) => self.postMessage({ type: 'import-progress', progress: p }));
      return reply({ ok: true, result });
    }
    if (m.type === 'cancel') { engine.cancelImport(); return reply({ ok: true, result: null }); }
    throw new Error(`不明なメッセージ: ${m.type}`);
  } catch (e) {
    reply({ ok: false, status: e?.status ?? 500, error: e?.detail ?? e?.message ?? String(e) });
  }
};
