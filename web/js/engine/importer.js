// インポート処理: Takeout HTML -> ブラウザ内 SQLite (backend/app/importer.py の移植)
// 元ファイルは File の読み取りのみ。サーバーには一切送信しない。
import * as derived from './derived.js';
import * as settingsMod from './settings.js';
import { ParseError, iterCells, normText, parseCell, recordKey } from './parser.js';
import { Localizer } from './timeutil.js';

const BATCH = 5000;
const MAX_STORED_ERRORS = 1000;

class Cancelled extends Error {}

/**
 * @param db   Db ラッパ
 * @param file File / Blob(stream() と size を持つもの)
 * @param opts { name, onProgress(stats), isCancelled() }
 */
export async function runImport(db, file, { name = 'watch-history.html', onProgress = () => {}, isCancelled = () => false } = {}) {
  const size = file.size;
  const started = Date.now();
  const stats = { phase: 'parsing', bytes_read: 0, total_bytes: size, records: 0, inserted: 0, duplicates: 0, errors: 0, warnings: 0, elapsed: 0, status: 'running' };
  const emit = () => { stats.elapsed = Math.round((Date.now() - started) / 100) / 10; onProgress({ ...stats }); };

  db.run('INSERT INTO import_runs(path, started_at, status, file_size) VALUES(?,?,?,?)', [name, new Date().toISOString(), 'running', size]);
  const runId = db.lastId();

  const s = settingsMod.load(db);
  const loc = new Localizer(s.display_tz);
  const { include_ads: cAds, include_music: cMusic } = s;

  // 既存の動画・チャンネルをメモリへ(再インポート時に重複作成しないため)
  const channels = new Map(db.all('SELECT id,key,name,name_ts FROM channels').map((r) => [r.key, [r.id, r.name, r.name_ts]]));
  const videos = new Map(db.all('SELECT id,video_id,title,title_ts,channel_id FROM videos').map((r) => [r.video_id, [r.id, r.title, r.title_ts, r.channel_id]]));
  const dirtyCh = new Set();
  const dirtyVid = new Set();
  const occurrences = new Map();
  const errRows = [];

  const insHist = db.prepare(
    'INSERT OR IGNORE INTO history(rec_key,kind,source,video_ref,channel_id,url,ts,ts_precision,is_extra,is_ad,details,tz_label,ldate,lhour,counted,import_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const insCh = db.prepare('INSERT INTO channels(key,url,name,name_norm,name_ts) VALUES(?,?,?,?,?)');
  const insVid = db.prepare('INSERT INTO videos(video_id,title,title_norm,title_ts,channel_id) VALUES(?,?,?,?,?)');
  let batch = [];

  const flush = () => {
    if (!batch.length) return;
    let ins = 0;
    for (const row of batch) { insHist.bind(row).stepReset(); ins += db.changes(); }
    stats.inserted += ins;
    stats.duplicates += batch.length - ins;
    batch = [];
  };

  const resolveChannel = (rec) => {
    if (!rec.channelKey) return null;
    const ent = channels.get(rec.channelKey);
    const nm = rec.channelName || '(名称不明)';
    if (!ent) {
      insCh.bind([rec.channelKey, rec.channelUrl, nm, normText(nm), rec.ts]).stepReset();
      const cid = db.lastId();
      channels.set(rec.channelKey, [cid, nm, rec.ts]);
      return cid;
    }
    if (rec.ts > ent[2] && nm !== ent[1]) { ent[1] = nm; ent[2] = rec.ts; dirtyCh.add(rec.channelKey); } // より新しい名前を採用
    return ent[0];
  };
  const resolveVideo = (rec, cid) => {
    const ent = videos.get(rec.videoId);
    if (!ent) {
      insVid.bind([rec.videoId, rec.title, rec.title ? normText(rec.title) : null, rec.title ? rec.ts : 0, cid]).stepReset();
      const vid = db.lastId();
      videos.set(rec.videoId, [vid, rec.title, rec.title ? rec.ts : 0, cid]);
      return vid;
    }
    if (rec.title && rec.ts > ent[2] && rec.title !== ent[1]) { ent[1] = rec.title; ent[2] = rec.ts; dirtyVid.add(rec.videoId); }
    else if (rec.title && ent[1] === null) { ent[1] = rec.title; ent[2] = rec.ts; dirtyVid.add(rec.videoId); }
    if (cid && ent[3] !== cid && rec.ts >= ent[2]) { ent[3] = cid; dirtyVid.add(rec.videoId); }
    return ent[0];
  };
  const addRow = (rec, vid, cid, ts, extra) => {
    const base = recordKey(rec, extra, ts);
    const n = occurrences.get(base) ?? 0;
    occurrences.set(base, n + 1);
    const [d, h] = loc.fields(ts);
    const counted = rec.kind === 'watch' && (cAds || !rec.isAd) && (cMusic || rec.source !== 'youtube_music') ? 1 : 0;
    batch.push([`${base}#${n}`, rec.kind, rec.source, vid, cid, rec.url, ts, extra ? 'm' : 's', extra ? 1 : 0, rec.isAd ? 1 : 0, rec.details, rec.tzLabel, d, h, counted, runId]);
  };

  let status = 'completed', message = null;
  let lastEmit = 0;
  try {
    db.begin();
    for await (const { bytesRead, cell } of iterCells(file.stream())) {
      stats.bytes_read = bytesRead;
      let rec;
      try { rec = parseCell(cell); } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        stats.errors++;
        if (errRows.length < MAX_STORED_ERRORS) errRows.push([runId, bytesRead, e.message, cell.slice(0, 2000)]);
        continue;
      }
      if (!rec.tzKnown) stats.warnings++;
      stats.records++;
      const cid = resolveChannel(rec);
      const vid = rec.kind === 'watch' ? resolveVideo(rec, cid) : null;
      addRow(rec, vid, cid, rec.ts, false);
      for (const x of rec.extraTs) { addRow(rec, vid, cid, x, true); stats.records++; }
      if (batch.length >= BATCH) {
        flush();
        db.commit(); // 区切りごとにコミット(途中で止まっても再インポートで続きから重複なく取り込める)
        db.begin();
        if (isCancelled()) throw new Cancelled();
        const now = Date.now();
        if (now - lastEmit > 150) { lastEmit = now; emit(); }
        await new Promise((r) => setTimeout(r, 0)); // メッセージ(中断要求)を処理させる
      }
    }
    flush();
    stats.bytes_read = size;
    const updVid = db.prepare('UPDATE videos SET title=?, title_norm=?, title_ts=?, channel_id=? WHERE video_id=?');
    const updCh = db.prepare('UPDATE channels SET name=?, name_norm=?, name_ts=? WHERE key=?');
    const insErr = db.prepare('INSERT INTO import_errors(run_id,byte_offset,reason,snippet) VALUES(?,?,?,?)');
    try {
      for (const v of dirtyVid) { const e = videos.get(v); updVid.bind([e[1], normText(e[1]), e[2], e[3], v]).stepReset(); }
      for (const k of dirtyCh) { const e = channels.get(k); updCh.bind([e[1], normText(e[1]), e[2], k]).stepReset(); }
      for (const r of errRows) insErr.bind(r).stepReset();
    } finally { updVid.finalize(); updCh.finalize(); insErr.finalize(); }
    db.commit();
    stats.phase = 'aggregating';
    emit();
    await new Promise((r) => setTimeout(r, 0));
    derived.refreshAll(db);
  } catch (e) {
    try { flush(); db.commit(); } catch { try { db.run('ROLLBACK'); } catch { /* */ } }
    if (e instanceof Cancelled) {
      status = 'cancelled'; message = 'ユーザーにより中断されました(取り込み済み分は保存されています)';
      derived.refreshAll(db);
    } else {
      status = 'failed'; message = `${e?.name ?? 'Error'}: ${e?.message ?? e}`;
    }
  } finally {
    insHist.finalize(); insCh.finalize(); insVid.finalize();
    db.run('UPDATE import_runs SET finished_at=?, status=?, total=?, inserted=?, duplicates=?, errors=?, message=? WHERE id=?',
      [new Date().toISOString(), status, stats.records, stats.inserted, stats.duplicates, stats.errors, message, runId]);
  }
  stats.status = status; stats.phase = 'done'; stats.message = message;
  emit();
  return stats;
}
