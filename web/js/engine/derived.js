// 集計キャッシュ・検索インデックスの再構築 (backend/app/derived.py の移植)
import * as settingsMod from './settings.js';
import { Localizer } from './timeutil.js';

/** 統計対象(counted=1)の条件式。設定を反映する。 */
export function countedExpr(s) {
  const parts = ["kind = 'watch'"];
  if (!s.include_ads) parts.push('is_ad = 0');
  if (!s.include_music) parts.push("source <> 'youtube_music'");
  return parts.join(' AND ');
}

/** 全レコードの ldate / lhour を表示タイムゾーンで再計算する。 */
export function relocalize(db, spec) {
  const loc = new Localizer(spec);
  const rows = db.all('SELECT id, ts FROM history');
  const stmt = db.prepare('UPDATE history SET ldate=?, lhour=? WHERE id=?');
  try {
    db.tx(() => { for (const r of rows) { const f = loc.fields(r.ts); stmt.bind([f[0], f[1], r.id]).stepReset(); } });
  } finally { stmt.finalize(); }
}

export const refreshCounted = (db, s) => db.run(`UPDATE history SET counted = CASE WHEN ${countedExpr(s)} THEN 1 ELSE 0 END`);

export function rebuildAggregates(db) {
  db.tx(() => {
    db.run('DELETE FROM agg_dh');
    db.run('INSERT INTO agg_dh SELECT ldate, lhour, COUNT(*) FROM history WHERE counted=1 GROUP BY ldate, lhour');
    db.run('DELETE FROM video_stats');
    db.run('INSERT INTO video_stats SELECT video_ref, COUNT(*), MIN(ts), MAX(ts) FROM history WHERE counted=1 AND video_ref IS NOT NULL GROUP BY video_ref');
    db.run('DELETE FROM channel_stats');
    db.run('INSERT INTO channel_stats SELECT channel_id, COUNT(*), COUNT(DISTINCT video_ref), MIN(ts), MAX(ts) FROM history WHERE counted=1 AND channel_id IS NOT NULL GROUP BY channel_id');
  });
}

export function rebuildSearch(db) {
  db.tx(() => {
    db.run('DELETE FROM search_idx');
    db.run("INSERT INTO search_idx(rowid, title, channel) SELECT v.id, COALESCE(v.title_norm,''), COALESCE(c.name_norm,'') FROM videos v LEFT JOIN channels c ON c.id = v.channel_id");
  });
}

export function refreshAll(db, { relocalizeAll = false, search = true } = {}) {
  const s = settingsMod.load(db);
  if (relocalizeAll) relocalize(db, s.display_tz);
  refreshCounted(db, s);
  rebuildAggregates(db);
  if (search) rebuildSearch(db);
  db.bumpVersion();
  db.run('PRAGMA optimize');
}
