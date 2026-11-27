import { t, tr } from './i18n.js';
// ブラウザ内エンジン(Web Worker + SQLite-wasm)とのやり取り。
// ネットワーク通信は一切行いません: データは Worker 内の SQLite にだけ存在します。
let worker = null;
let nextId = 1;
const pending = new Map();
const progressListeners = new Set();
const cache = new Map();
let version = null;

/** Worker を起動して DB を開く。 */
export function start() {
  if (!worker) {
    worker = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'import-progress') { for (const cb of progressListeners) cb(m.progress); return; }
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.ok) p.resolve(m.result);
      else p.reject(Object.assign(new Error(tr(m.error) || t('エラーが発生しました')), { status: m.status }));
    };
    worker.onerror = (ev) => {
      const err = new Error(t('エンジンの起動に失敗しました: {0}', [ev.message || t('不明なエラー')]));
      for (const p of pending.values()) p.reject(err);
      pending.clear();
    };
  }
  return rpc({ type: 'init' });
}

function rpc(msg) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...msg, id });
  });
}

export function setVersion(v) {
  if (v !== version) { cache.clear(); version = v; }
}

const cleanParams = (params) => Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v != null && v !== '' && v !== false).map(([k, v]) => [k, String(v)]));

export async function get(path, params, { cache: useCache = true } = {}) {
  const p = cleanParams(params);
  const key = `${path}?${JSON.stringify(p)}`;
  if (useCache && cache.has(key)) return cache.get(key);
  const data = await rpc({ type: 'call', method: 'GET', path, params: p });
  if (useCache) {
    cache.set(key, data);
    if (cache.size > 300) cache.delete(cache.keys().next().value);
  }
  return data;
}

export async function send(method, path, body) {
  cache.clear();
  return rpc({ type: 'call', method, path, params: {}, body });
}

/** ファイルをブラウザ内で取り込む(サーバーへは送信しない)。 */
export function importFile(file) {
  cache.clear();
  return rpc({ type: 'import', file });
}
export const cancelImport = () => rpc({ type: 'cancel' });
export function onImportProgress(cb) {
  progressListeners.add(cb);
  return () => progressListeners.delete(cb);
}
