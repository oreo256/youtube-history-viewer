// メタ情報・設定・データ削除 (backend/app/routes_core.py の移植)
import * as derived from './derived.js';
import * as settingsMod from './settings.js';
import { HttpError, clearCache } from './deps.js';

function meta(ctx) {
  const c = ctx.db;
  const nAll = c.val('SELECT COUNT(*) FROM history');
  const last = c.one('SELECT * FROM import_runs ORDER BY id DESC LIMIT 1');
  const rng = c.one('SELECT MIN(ts) AS a, MAX(ts) AS z FROM history WHERE counted=1');
  const first = ctx.fmt(rng.a), lastTs = ctx.fmt(rng.z);
  return {
    has_data: nAll > 0, records_total: nAll, version: ctx.version, settings: ctx.s,
    range: { first, last: lastTs, first_date: first ? first.slice(0, 10) : null, last_date: lastTs ? lastTs.slice(0, 10) : null },
    today: ctx.loc.today(), last_import: last, import_running: ctx.state.importing,
    persistent: ctx.state.persistent, storage_note: ctx.state.storageNote, sqlite_version: ctx.state.sqliteVersion,
  };
}

function putSettings(ctx, _params, patch) {
  let clean;
  try { clean = settingsMod.validate(patch || {}); } catch (e) { throw new HttpError(400, e.message); }
  if (ctx.state.importing) throw new HttpError(409, 'インポート中は設定を変更できません');
  const db = ctx.db;
  const before = settingsMod.load(db);
  const basisChanged = ('school_cohort' in clean && clean.school_cohort !== before.school_cohort) || ('birth_year' in clean && clean.birth_year !== before.birth_year);
  if (basisChanged && !('eras' in clean)) {
    // 生まれ年・学年の基準を変えたら、学校時代の期間を計算し直す
    clean.eras = settingsMod.erasFor(clean.birth_year ?? before.birth_year, clean.school_cohort ?? before.school_cohort);
  }
  settingsMod.save(db, clean);
  const tzChanged = 'display_tz' in clean && clean.display_tz !== before.display_tz;
  const dataChanged = tzChanged || ['include_ads', 'include_music'].some((k) => k in clean && clean[k] !== before[k]);
  if (dataChanged) derived.refreshAll(db, { relocalizeAll: tzChanged, search: false });
  else db.bumpVersion(); // 期間など表示設定のみ: キャッシュだけ無効化
  clearCache();
  return settingsMod.load(db);
}

/** 取り込んだデータをすべて削除(設定は残す)。 */
function reset(ctx) {
  if (ctx.state.importing) throw new HttpError(409, 'インポート中は削除できません');
  const db = ctx.db;
  db.tx(() => {
    for (const t of ['history', 'videos', 'channels', 'agg_dh', 'video_stats', 'channel_stats', 'search_idx', 'import_runs', 'import_errors']) db.run(`DELETE FROM ${t}`);
    db.bumpVersion();
  });
  try { db.run('VACUUM'); } catch { /* 領域の解放に失敗しても削除自体は完了している */ }
  clearCache();
  return { ok: true };
}

function importRuns(ctx) {
  return { runs: ctx.db.all('SELECT * FROM import_runs ORDER BY id DESC LIMIT 10') };
}
function importErrors(ctx, params) {
  const runId = params.run_id ? Number(params.run_id) : ctx.db.val('SELECT MAX(id) FROM import_runs');
  return { run_id: runId, errors: ctx.db.all('SELECT byte_offset, reason, substr(snippet,1,300) AS snippet FROM import_errors WHERE run_id=? LIMIT 50', [runId]) };
}

export const routes = [
  ['GET', '/meta', meta], ['GET', '/settings', (ctx) => ctx.s], ['PUT', '/settings', putSettings],
  ['POST', '/reset', reset], ['GET', '/import/runs', importRuns], ['GET', '/import/errors', importErrors],
];
