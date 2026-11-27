// ルート共通: 文脈(設定・表示TZ・キャッシュ)・入力検証・検索条件 (backend/app/deps.py の移植)
import * as settingsMod from './settings.js';
import { normText } from './parser.js';
import { Localizer } from './timeutil.js';

export class HttpError extends Error {
  constructor(status, detail) { super(detail); this.status = status; this.detail = detail; }
}

const CACHE = new Map();
const CACHE_MAX = 400;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VID_RE = /^[\w-]{6,}$/;

export class Ctx {
  constructor(db, state) {
    this.db = db;
    this.state = state;
    this.s = settingsMod.load(db);
    this.loc = new Localizer(this.s.display_tz);
    this.version = db.getMeta('data_version', '1');
  }

  cached(name, params, fn) {
    const key = `${name}|${this.version}|${JSON.stringify(params)}`;
    if (CACHE.has(key)) { const v = CACHE.get(key); CACHE.delete(key); CACHE.set(key, v); return v; }
    const val = fn();
    CACHE.set(key, val);
    while (CACHE.size > CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
    return val;
  }

  checkDate(d, name = 'date') {
    if (!d) return null;
    if (!DATE_RE.test(d)) throw new HttpError(400, `${name} は YYYY-MM-DD 形式で指定してください`);
    const dt = new Date(`${d}T00:00:00Z`);
    if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== d || dt.getUTCFullYear() < 1970 || dt.getUTCFullYear() > 2999) {
      throw new HttpError(400, `${name} が不正な日付です(1970〜2999年)`);
    }
    return d;
  }

  period(from, to) {
    from = this.checkDate(from, 'from');
    to = this.checkDate(to, 'to');
    if (from && to && from > to) [from, to] = [to, from];
    const [lo, hi] = this.loc.bounds(from, to);
    return [from, to, lo, hi];
  }

  fmt(ts) { return ts == null ? null : this.loc.fields(ts)[2]; }

  videoUrl(videoId, source = 'youtube') {
    if (!videoId || !VID_RE.test(videoId)) return null;
    return `https://${source === 'youtube_music' ? 'music' : 'www'}.youtube.com/watch?v=${videoId}`;
  }
}

export function clearCache() { CACHE.clear(); }

/** クエリ文字列由来の値の整数化・範囲チェック(FastAPI の Query(ge, le) 相当)。 */
export function intParam(params, key, dflt, { min = -Infinity, max = Infinity } = {}) {
  const raw = params[key];
  if (raw === undefined || raw === null || raw === '') return dflt;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(422, `${key} が不正です`);
  return n;
}
export const strParam = (params, key, dflt = null) => (params[key] === undefined || params[key] === '' ? dflt : String(params[key]));
export function enumParam(params, key, dflt, allowed, msg) {
  const v = strParam(params, key, dflt);
  if (v !== null && !allowed.includes(v)) throw new HttpError(400, msg || `${key} が不正です`);
  return v;
}

export const likeEscape = (s) => s.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
export const ftsQuote = (t) => `"${t.replace(/"/g, '""')}"`;
export const searchTerms = (q) => (q ? normText(q).split(/\s+/).filter(Boolean).slice(0, 8) : []);

/** タイトル/チャンネル名の部分一致条件(語は AND)。3文字以上は FTS5 trigram、2文字以下は LIKE。 */
export function videoSearchConds(q, scope, col = 'video_ref') {
  const conds = [];
  const params = [];
  for (const t of searchTerms(q)) {
    if ([...t].length >= 3) {
      const prefix = { title: 'title : ', channel: 'channel : ' }[scope] || '';
      conds.push(`${col} IN (SELECT rowid FROM search_idx WHERE search_idx MATCH ?)`);
      params.push(prefix + ftsQuote(t));
    } else {
      const like = `%${likeEscape(t)}%`;
      let sub, p;
      if (scope === 'title') { sub = "SELECT id FROM videos WHERE title_norm LIKE ? ESCAPE '\\'"; p = [like]; }
      else if (scope === 'channel') { sub = "SELECT v.id FROM videos v JOIN channels c ON c.id=v.channel_id WHERE c.name_norm LIKE ? ESCAPE '\\'"; p = [like]; }
      else {
        sub = "SELECT id FROM videos WHERE title_norm LIKE ? ESCAPE '\\' UNION SELECT v.id FROM videos v JOIN channels c ON c.id=v.channel_id WHERE c.name_norm LIKE ? ESCAPE '\\'";
        p = [like, like];
      }
      conds.push(`${col} IN (${sub})`);
      params.push(...p);
    }
  }
  return [conds, params];
}

export function tsConds(lo, hi, alias = 'h.') {
  const c = [], p = [];
  if (lo !== null && lo !== undefined) { c.push(`${alias}ts >= ?`); p.push(lo); }
  if (hi !== null && hi !== undefined) { c.push(`${alias}ts < ?`); p.push(hi); }
  return [c, p];
}
export function dateConds(from, to, col = 'ldate') {
  const c = [], p = [];
  if (from) { c.push(`${col} >= ?`); p.push(from); }
  if (to) { c.push(`${col} <= ?`); p.push(to); }
  return [c, p];
}
export const where = (conds) => (conds.length ? `WHERE ${conds.join(' AND ')}` : '');

// ---- 履歴レコード -> API レスポンス ----
export const SELECT_HISTORY =
  'SELECT h.id, h.ts, h.kind, h.source, h.ts_precision, h.is_extra, h.is_ad, h.details, h.url, h.video_ref, ' +
  'v.video_id, v.title, h.channel_id, c.name AS channel_name ' +
  'FROM history h LEFT JOIN videos v ON v.id=h.video_ref LEFT JOIN channels c ON c.id=h.channel_id ';

const KIND_LABELS = {
  watch: '動画視聴', post_view: 'コミュニティ投稿の閲覧', visit: '広告リンク先の訪問', ad_view: '広告の表示',
  shorts_tool: 'Shorts作成ツールの利用', survey: 'アンケート回答', post_unavailable: '削除済み投稿の閲覧', other: 'その他',
};

export function historyItem(ctx, r) {
  const [date, hour, local] = ctx.loc.fields(r.ts);
  let url = null;
  if (r.kind === 'watch') url = ctx.videoUrl(r.video_id, r.source);
  else if (r.kind === 'post_view' && r.url && r.url.startsWith('https://www.youtube.com/post/')) url = r.url;
  return {
    id: r.id, ts: r.ts, local, date, hour, kind: r.kind, kind_label: KIND_LABELS[r.kind] ?? r.kind, source: r.source,
    precision: r.ts_precision, is_extra: !!r.is_extra, is_ad: !!r.is_ad, details: r.details, video_ref: r.video_ref,
    video_id: r.video_id, title: r.title, title_missing: r.kind === 'watch' && !r.title, channel_id: r.channel_id,
    channel_name: r.channel_name, url,
  };
}
export const historyItems = (ctx, rows) => rows.map((r) => historyItem(ctx, r));
