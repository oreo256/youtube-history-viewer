// ダッシュボード・ランキング・チャンネル分析・カレンダー (backend/app/routes_stats.py の移植)
import { HttpError, dateConds, enumParam, intParam, likeEscape, strParam, tsConds, videoSearchConds, where } from './deps.js';
import { normText } from './parser.js';

const pad = (n) => String(n).padStart(2, '0');
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function edge(ctx, order, lo, hi) {
  const [c, p] = tsConds(lo, hi);
  const r = ctx.db.one(
    'SELECT h.ts, h.source, v.video_id, v.title, h.channel_id, ch.name AS channel_name ' +
    'FROM history h LEFT JOIN videos v ON v.id=h.video_ref LEFT JOIN channels ch ON ch.id=h.channel_id ' +
    `${where(['h.counted=1', ...c])} ORDER BY h.ts ${order} LIMIT 1`, p);
  if (!r) return null;
  return { ts: r.ts, local: ctx.fmt(r.ts), title: r.title, video_id: r.video_id, url: ctx.videoUrl(r.video_id, r.source), channel_id: r.channel_id, channel_name: r.channel_name };
}

function summary(ctx, params) {
  const [from, to, lo, hi] = ctx.period(params.from, params.to);
  return ctx.cached('summary', { from, to }, () => {
    const [dc, dp] = dateConds(from, to);
    const [tc, tp] = tsConds(lo, hi);
    const t = ctx.db.one(`SELECT COALESCE(SUM(n),0) AS total, COUNT(DISTINCT ldate) AS days FROM agg_dh ${where(dc)}`, dp);
    let uv, uc;
    if (lo === null && hi === null) {
      uv = ctx.db.val('SELECT COUNT(*) FROM video_stats');
      uc = ctx.db.val('SELECT COUNT(*) FROM channel_stats');
    } else {
      const w = where(['counted=1', ...tc]);
      uv = ctx.db.val(`SELECT COUNT(DISTINCT video_ref) FROM history h ${w}`, tp);
      uc = ctx.db.val(`SELECT COUNT(DISTINCT channel_id) FROM history h ${w}`, tp);
    }
    const busiest = ctx.db.one(`SELECT ldate, SUM(n) AS s FROM agg_dh ${where(dc)} GROUP BY ldate ORDER BY s DESC, ldate DESC LIMIT 1`, dp);
    // 視聴時間は元データに存在しないため、推測値は一切返さない
    return {
      total_views: t.total, unique_videos: uv, unique_channels: uc, active_days: t.days,
      avg_per_active_day: t.days ? Math.round((t.total / t.days) * 10) / 10 : 0,
      busiest_day: busiest ? { date: busiest.ldate, views: busiest.s } : null,
      oldest: edge(ctx, 'ASC', lo, hi), newest: edge(ctx, 'DESC', lo, hi), watch_time_available: false,
    };
  });
}

function timeseries(ctx, params) {
  const g = enumParam(params, 'granularity', 'month', ['year', 'month', 'day'], 'granularity は year/month/day のいずれかです');
  const [from, to] = ctx.period(params.from, params.to);
  return ctx.cached('ts', { g, from, to }, () => {
    const [dc, dp] = dateConds(from, to);
    const n = { year: 4, month: 7, day: 10 }[g];
    const rows = ctx.db.all(`SELECT substr(ldate,1,${n}) AS k, SUM(n) AS v FROM agg_dh ${where(dc)} GROUP BY k ORDER BY k`, dp);
    const data = Object.fromEntries(rows.map((r) => [r.k, r.v]));
    const keysData = Object.keys(data);
    if (!keysData.length && !(from && to)) return { granularity: g, points: [] };
    const loK = from ? from.slice(0, n) : keysData.reduce((a, b) => (a < b ? a : b));
    const hiK = to ? to.slice(0, n) : keysData.reduce((a, b) => (a > b ? a : b));
    let keys = [];
    if (g === 'year') { for (let y = +loK; y <= +hiK; y++) keys.push(String(y)); }
    else if (g === 'month') {
      let y = +loK.slice(0, 4), m = +loK.slice(5, 7);
      const ey = +hiK.slice(0, 4), em = +hiK.slice(5, 7);
      while (y < ey || (y === ey && m <= em)) { keys.push(`${y}-${pad(m)}`); if (m === 12) { y++; m = 1; } else m++; }
    } else {
      const days = (Date.parse(hiK) - Date.parse(loK)) / 86400000;
      if (days > 3700) throw new HttpError(400, '日別の範囲が広すぎます');
      keys = Array.from({ length: days + 1 }, (_, i) => addDays(loK, i));
    }
    return { granularity: g, points: keys.map((k) => ({ key: k, views: data[k] ?? 0 })) };
  });
}

function weekdayHour(ctx, params) {
  const [from, to] = ctx.period(params.from, params.to);
  return ctx.cached('wh', { from, to }, () => {
    const [dc, dp] = dateConds(from, to);
    const rows = ctx.db.all(`SELECT CAST(strftime('%w', ldate) AS INTEGER) AS dow, lhour, SUM(n) AS n FROM agg_dh ${where(dc)} GROUP BY dow, lhour`, dp);
    const m = Array.from({ length: 7 }, () => new Array(24).fill(0)); // [日,月,...,土][0..23]
    for (const r of rows) m[r.dow][r.lhour] = r.n;
    return { matrix: m, weekday: m.map((r) => r.reduce((a, b) => a + b, 0)), hour: Array.from({ length: 24 }, (_, h) => m.reduce((a, r) => a + r[h], 0)) };
  });
}

function heatmap(ctx, params) {
  const year = intParam(params, 'year', null);
  return ctx.cached('hm', { year }, () => {
    const years = ctx.db.all('SELECT DISTINCT substr(ldate,1,4) AS y FROM agg_dh ORDER BY 1').map((r) => +r.y);
    const y = years.includes(year) ? year : (years.length ? years[years.length - 1] : null);
    let days = {};
    if (y) {
      days = Object.fromEntries(ctx.db.all('SELECT ldate, SUM(n) AS n FROM agg_dh WHERE ldate BETWEEN ? AND ? GROUP BY ldate', [`${y}-01-01`, `${y}-12-31`]).map((r) => [r.ldate, r.n]));
    }
    const vals = Object.values(days);
    return { year: y, years, days, max: vals.length ? Math.max(...vals) : 0, total: vals.reduce((a, b) => a + b, 0) };
  });
}

// ---------- ランキング ----------
function videosSource(lo, hi) {
  if (lo === null && hi === null) return ['video_stats s', []];
  const [tc, tp] = tsConds(lo, hi);
  return [`(SELECT video_ref, COUNT(*) views, MIN(ts) first_ts, MAX(ts) last_ts FROM history h ${where(['h.counted=1', 'h.video_ref IS NOT NULL', ...tc])} GROUP BY video_ref) s`, tp];
}

function rankVideos(ctx, params) {
  const [from, to, lo, hi] = ctx.period(params.from, params.to);
  const q = strParam(params, 'q');
  const scope = enumParam(params, 'scope', 'both', ['title', 'channel', 'both']);
  const sort = enumParam(params, 'sort', 'views', ['views', 'first', 'last'], 'sort が不正です');
  const limit = intParam(params, 'limit', 50, { min: 1, max: 200 });
  const offset = intParam(params, 'offset', 0, { min: 0 });
  return ctx.cached('rv', { from, to, q, scope, sort, limit, offset }, () => {
    const [src, sp] = videosSource(lo, hi);
    const [sc, spar] = videoSearchConds(q, scope, 's.video_ref');
    const order = { views: 's.views DESC, s.last_ts DESC', first: 's.first_ts ASC', last: 's.last_ts DESC' }[sort];
    const base = `FROM ${src} JOIN videos v ON v.id=s.video_ref LEFT JOIN channels c ON c.id=v.channel_id ${where(sc)}`;
    const total = ctx.db.val(`SELECT COUNT(*) ${base}`, [...sp, ...spar]);
    const rows = ctx.db.all(
      `SELECT s.video_ref, s.views, s.first_ts, s.last_ts, v.video_id, v.title, v.channel_id, c.name AS cname ${base} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [...sp, ...spar, limit, offset]);
    return { total, items: rows.map((r) => ({
      video_ref: r.video_ref, video_id: r.video_id, title: r.title, views: r.views, first: ctx.fmt(r.first_ts), last: ctx.fmt(r.last_ts),
      first_date: ctx.fmt(r.first_ts).slice(0, 10), channel_id: r.channel_id, channel_name: r.cname, url: ctx.videoUrl(r.video_id) })) };
  });
}

function channelsSource(lo, hi) {
  if (lo === null && hi === null) return ['channel_stats s', []];
  const [tc, tp] = tsConds(lo, hi);
  return [`(SELECT channel_id, COUNT(*) views, COUNT(DISTINCT video_ref) videos, MIN(ts) first_ts, MAX(ts) last_ts FROM history h ${where(['h.counted=1', 'h.channel_id IS NOT NULL', ...tc])} GROUP BY channel_id) s`, tp];
}
const ytUrl = (u) => ((u || '').startsWith('https://www.youtube.com/') ? u : null);

function rankChannels(ctx, params) {
  const [from, to, lo, hi] = ctx.period(params.from, params.to);
  const q = strParam(params, 'q');
  const sort = enumParam(params, 'sort', 'views', ['views', 'videos', 'first', 'last'], 'sort が不正です');
  const limit = intParam(params, 'limit', 50, { min: 1, max: 200 });
  const offset = intParam(params, 'offset', 0, { min: 0 });
  return ctx.cached('rc', { from, to, q, sort, limit, offset }, () => {
    const [src, sp] = channelsSource(lo, hi);
    const conds = [], cp = [];
    for (const t of normText(q || '').split(/\s+/).filter(Boolean).slice(0, 8)) { conds.push("c.name_norm LIKE ? ESCAPE '\\'"); cp.push(`%${likeEscape(t)}%`); }
    const order = { views: 's.views DESC, s.last_ts DESC', videos: 's.videos DESC, s.views DESC', first: 's.first_ts ASC', last: 's.last_ts DESC' }[sort];
    const base = `FROM ${src} JOIN channels c ON c.id=s.channel_id ${where(conds)}`;
    const total = ctx.db.val(`SELECT COUNT(*) ${base}`, [...sp, ...cp]);
    const rows = ctx.db.all(`SELECT s.channel_id, s.views, s.videos, s.first_ts, s.last_ts, c.name, c.url ${base} ORDER BY ${order} LIMIT ? OFFSET ?`, [...sp, ...cp, limit, offset]);
    return { total, items: rows.map((r) => ({
      channel_id: r.channel_id, name: r.name, views: r.views, videos: r.videos, first: ctx.fmt(r.first_ts), last: ctx.fmt(r.last_ts),
      first_date: ctx.fmt(r.first_ts).slice(0, 10), last_date: ctx.fmt(r.last_ts).slice(0, 10), url: ytUrl(r.url) })) };
  });
}

function channelDetail(ctx, params, _body, args) {
  const id = Number(args.id);
  if (!Number.isInteger(id)) throw new HttpError(422, 'id が不正です');
  return ctx.cached('cd', { id }, () => {
    const ch = ctx.db.one('SELECT id, name, url FROM channels WHERE id=?', [id]);
    if (!ch) throw new HttpError(404, 'チャンネルが見つかりません');
    const st = ctx.db.one('SELECT * FROM channel_stats WHERE channel_id=?', [id]);
    const years = ctx.db.all("SELECT substr(ldate,1,4) AS y, COUNT(*) AS n FROM history WHERE channel_id=? AND counted=1 GROUP BY y ORDER BY y", [id]);
    const top = ctx.db.all(
      'SELECT s.video_ref, s.views, s.first_ts, s.last_ts, v.video_id, v.title FROM ' +
      '(SELECT video_ref, COUNT(*) views, MIN(ts) first_ts, MAX(ts) last_ts FROM history ' +
      ' WHERE channel_id=? AND counted=1 AND video_ref IS NOT NULL GROUP BY video_ref ORDER BY views DESC, MAX(ts) DESC LIMIT 20) s ' +
      'JOIN videos v ON v.id=s.video_ref ORDER BY s.views DESC, s.last_ts DESC', [id]);
    const first = ctx.db.one(
      'SELECT h.ts, v.title, v.video_id FROM history h LEFT JOIN videos v ON v.id=h.video_ref WHERE h.channel_id=? AND h.counted=1 ORDER BY h.ts LIMIT 1', [id]);
    return {
      id: ch.id, name: ch.name, url: ytUrl(ch.url), views: st ? st.views : 0, videos: st ? st.videos : 0,
      first: st ? ctx.fmt(st.first_ts) : null, last: st ? ctx.fmt(st.last_ts) : null,
      first_video: first ? { title: first.title, local: ctx.fmt(first.ts), url: ctx.videoUrl(first.video_id) } : null,
      yearly: years.map((r) => ({ key: r.y, views: r.n })),
      top_videos: top.map((r) => ({ video_ref: r.video_ref, video_id: r.video_id, title: r.title, views: r.views,
        first_date: ctx.fmt(r.first_ts).slice(0, 10), last_date: ctx.fmt(r.last_ts).slice(0, 10), url: ctx.videoUrl(r.video_id) })),
    };
  });
}

function calendar(ctx, params) {
  const month = strParam(params, 'month', '');
  if (month.length !== 7) throw new HttpError(400, 'month は YYYY-MM 形式です');
  ctx.checkDate(`${month}-01`, 'month');
  return ctx.cached('cal', { month }, () => {
    const rows = ctx.db.all('SELECT ldate, SUM(n) AS n FROM agg_dh WHERE ldate >= ? AND ldate <= ? GROUP BY ldate', [`${month}-01`, `${month}-31`]);
    const days = Object.fromEntries(rows.map((r) => [r.ldate, r.n]));
    const b = ctx.db.one('SELECT MIN(ldate) AS a, MAX(ldate) AS z FROM agg_dh');
    const vals = Object.values(days);
    return { month, days, total: vals.reduce((a, c) => a + c, 0), active_days: vals.length, max: vals.length ? Math.max(...vals) : 0,
      min_month: b.a ? b.a.slice(0, 7) : null, max_month: b.z ? b.z.slice(0, 7) : null };
  });
}

export const routes = [
  ['GET', '/dashboard/summary', summary], ['GET', '/dashboard/timeseries', timeseries], ['GET', '/dashboard/weekday-hour', weekdayHour],
  ['GET', '/dashboard/heatmap', heatmap], ['GET', '/rankings/videos', rankVideos], ['GET', '/rankings/channels', rankChannels],
  ['GET', '/channels/:id', channelDetail], ['GET', '/calendar', calendar],
];
