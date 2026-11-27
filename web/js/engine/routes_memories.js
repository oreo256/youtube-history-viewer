// 思い出を振り返るための API (backend/app/routes_memories.py の移植)
import { HttpError, SELECT_HISTORY, enumParam, historyItems, intParam, likeEscape, strParam, tsConds, videoSearchConds, where } from './deps.js';
import { normText } from './parser.js';
import { edge } from './routes_stats.js';

const pad = (n) => String(n).padStart(2, '0');
const sum = (a) => a.reduce((x, y) => x + y, 0);

function topVideos(ctx, lo, hi, n) {
  const [tc, tp] = tsConds(lo, hi);
  const rows = ctx.db.all(
    'SELECT h.video_ref, COUNT(*) n, MIN(h.ts) first_ts, v.video_id, v.title, c.name cname FROM history h ' +
    'JOIN videos v ON v.id=h.video_ref LEFT JOIN channels c ON c.id=v.channel_id ' +
    `${where(['h.counted=1', ...tc])} GROUP BY h.video_ref ORDER BY n DESC, MAX(h.ts) DESC LIMIT ?`, [...tp, n]);
  return rows.map((r) => ({ video_ref: r.video_ref, video_id: r.video_id, title: r.title, views: r.n, channel_name: r.cname, url: ctx.videoUrl(r.video_id) }));
}
function topChannels(ctx, lo, hi, n) {
  const [tc, tp] = tsConds(lo, hi);
  const rows = ctx.db.all(
    'SELECT h.channel_id, COUNT(*) n, COUNT(DISTINCT h.video_ref) uv, c.name FROM history h JOIN channels c ON c.id=h.channel_id ' +
    `${where(['h.counted=1', 'h.channel_id IS NOT NULL', ...tc])} GROUP BY h.channel_id ORDER BY n DESC, MAX(h.ts) DESC LIMIT ?`, [...tp, n]);
  return rows.map((r) => ({ channel_id: r.channel_id, name: r.name, views: r.n, videos: r.uv }));
}
function counts(ctx, lo, hi) {
  const [tc, tp] = tsConds(lo, hi);
  const r = ctx.db.one(
    `SELECT COUNT(*) n, COUNT(DISTINCT video_ref) uv, COUNT(DISTINCT channel_id) uc, COUNT(DISTINCT ldate) days FROM history h ${where(['h.counted=1', ...tc])}`, tp);
  return { views: r.n, unique_videos: r.uv, unique_channels: r.uc, active_days: r.days };
}
function dayItems(ctx, day, limit, order = 'ASC') {
  const [lo, hi] = ctx.loc.bounds(day, day);
  const total = ctx.db.val('SELECT COUNT(*) FROM history WHERE counted=1 AND ts>=? AND ts<?', [lo, hi]);
  const rows = ctx.db.all(`${SELECT_HISTORY} WHERE h.counted=1 AND h.ts>=? AND h.ts<? ORDER BY h.ts ${order}, h.id ${order} LIMIT ?`, [lo, hi, limit]);
  return [total, historyItems(ctx, rows)];
}

function first(ctx, params) {
  const limit = intParam(params, 'limit', 20, { min: 1, max: 100 });
  return ctx.cached('first', { limit }, () => {
    const rows = ctx.db.all(`${SELECT_HISTORY} WHERE h.counted=1 ORDER BY h.ts ASC, h.id ASC LIMIT ?`, [limit]);
    const its = historyItems(ctx, rows);
    return { found: its.length > 0, first: its[0] ?? null, following: its.slice(1) };
  });
}

function years(ctx, params) {
  const top = intParam(params, 'top', 5, { min: 1, max: 20 });
  return ctx.cached('years', { top }, () => {
    const ys = ctx.db.all('SELECT DISTINCT substr(ldate,1,4) AS y FROM agg_dh ORDER BY 1').map((r) => +r.y);
    return { years: ys.map((y) => {
      const [lo, hi] = ctx.loc.bounds(`${y}-01-01`, `${y}-12-31`);
      return { year: y, ...counts(ctx, lo, hi), first: edge(ctx, 'ASC', lo, hi), last: edge(ctx, 'DESC', lo, hi),
        top_videos: topVideos(ctx, lo, hi, top), top_channels: topChannels(ctx, lo, hi, top) };
    }) };
  });
}

function onThisDay(ctx, params) {
  const day = strParam(params, 'date');
  ctx.checkDate(day, 'date');
  const limit = intParam(params, 'limit', 30, { min: 1, max: 100 });
  const ns = (strParam(params, 'years', '1,3,5,10')).split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12).map(Number);
  if (ns.some((n) => !Number.isInteger(n))) throw new HttpError(400, 'years は整数のカンマ区切りです');
  const base = day ?? ctx.loc.today();
  const [by, bm, bd] = base.split('-').map(Number);
  return ctx.cached('otd', { ns, base, limit }, () => {
    const firstDay = ctx.db.val('SELECT MIN(ldate) FROM agg_dh');
    const results = [];
    for (const n of ns) {
      const y = by - n;
      if (y < 1) continue;
      let t = new Date(Date.UTC(y, bm - 1, bd));
      if (t.getUTCMonth() !== bm - 1) t = new Date(Date.UTC(y, 1, 28)); // 2/29 -> 2/28
      const target = `${String(t.getUTCFullYear()).padStart(4, '0')}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
      const [total, its] = dayItems(ctx, target, limit);
      results.push({ years_ago: n, date: target, total, items: its, before_data_start: !!(firstDay && target < firstDay) });
    }
    return { base, results };
  });
}

function randomDay(ctx, params) {
  const minViews = intParam(params, 'min_views', 10, { min: 1, max: 10000 });
  const limit = intParam(params, 'limit', 300, { min: 1, max: 1000 });
  let row = ctx.db.one('SELECT ldate, SUM(n) s FROM agg_dh GROUP BY ldate HAVING s >= ? ORDER BY RANDOM() LIMIT 1', [minViews]);
  let relaxed = false;
  if (!row) { row = ctx.db.one('SELECT ldate, SUM(n) s FROM agg_dh GROUP BY ldate ORDER BY RANDOM() LIMIT 1'); relaxed = true; }
  if (!row) return { found: false };
  const [total, its] = dayItems(ctx, row.ldate, limit);
  const hours = new Array(24).fill(0);
  for (const r of ctx.db.all('SELECT lhour, n FROM agg_dh WHERE ldate=?', [row.ldate])) hours[r.lhour] = r.n;
  return { found: true, date: row.ldate, total, items: its, hours, relaxed };
}

const yearBounds = (ctx, year) => ctx.loc.bounds(`${year}-01-01`, `${year}-12-31`);

function firstSeenChannels(ctx, params) {
  const q = strParam(params, 'q');
  const order = enumParam(params, 'order', 'asc', ['asc', 'desc'], 'order が不正です');
  const year = intParam(params, 'year', null);
  const page = intParam(params, 'page', 1, { min: 1 });
  const pageSize = intParam(params, 'page_size', 30, { min: 1, max: 100 });
  return ctx.cached('fsc', { q, order, year, page, pageSize }, () => {
    const conds = [], binds = [];
    if (year) { const [lo, hi] = yearBounds(ctx, year); conds.push('s.first_ts >= ?', 's.first_ts < ?'); binds.push(lo, hi); }
    for (const t of normText(q || '').split(/\s+/).filter(Boolean).slice(0, 8)) { conds.push("c.name_norm LIKE ? ESCAPE '\\'"); binds.push(`%${likeEscape(t)}%`); }
    const base = `FROM channel_stats s JOIN channels c ON c.id=s.channel_id ${where(conds)}`;
    const total = ctx.db.val(`SELECT COUNT(*) ${base}`, binds);
    const d = order === 'desc' ? 'DESC' : 'ASC';
    const rows = ctx.db.all(
      'SELECT s.channel_id, s.views, s.first_ts, c.name, ' +
      '(SELECT v.title FROM history h JOIN videos v ON v.id=h.video_ref WHERE h.channel_id=s.channel_id AND h.counted=1 ORDER BY h.ts LIMIT 1) first_title ' +
      `${base} ORDER BY s.first_ts ${d}, s.channel_id LIMIT ? OFFSET ?`, [...binds, pageSize, (page - 1) * pageSize]);
    return { total, page, pages: Math.max(1, Math.ceil(total / pageSize)), items: rows.map((r) => ({
      channel_id: r.channel_id, name: r.name, views: r.views, first: ctx.fmt(r.first_ts), first_title: r.first_title })) };
  });
}

function firstSeenVideos(ctx, params) {
  const q = strParam(params, 'q');
  const order = enumParam(params, 'order', 'asc', ['asc', 'desc'], 'order が不正です');
  const year = intParam(params, 'year', null);
  const minViews = intParam(params, 'min_views', 1, { min: 1 });
  const page = intParam(params, 'page', 1, { min: 1 });
  const pageSize = intParam(params, 'page_size', 30, { min: 1, max: 100 });
  return ctx.cached('fsv', { q, order, year, minViews, page, pageSize }, () => {
    const conds = [], binds = [];
    if (year) { const [lo, hi] = yearBounds(ctx, year); conds.push('s.first_ts >= ?', 's.first_ts < ?'); binds.push(lo, hi); }
    if (minViews > 1) { conds.push('s.views >= ?'); binds.push(minViews); }
    const [sc, sp] = videoSearchConds(q, 'both', 's.video_ref');
    conds.push(...sc); binds.push(...sp);
    const base = `FROM video_stats s JOIN videos v ON v.id=s.video_ref LEFT JOIN channels c ON c.id=v.channel_id ${where(conds)}`;
    const total = ctx.db.val(`SELECT COUNT(*) ${base}`, binds);
    const d = order === 'desc' ? 'DESC' : 'ASC';
    const rows = ctx.db.all(
      `SELECT s.video_ref, s.views, s.first_ts, v.video_id, v.title, v.channel_id, c.name cname ${base} ORDER BY s.first_ts ${d}, s.video_ref LIMIT ? OFFSET ?`,
      [...binds, pageSize, (page - 1) * pageSize]);
    return { total, page, pages: Math.max(1, Math.ceil(total / pageSize)), items: rows.map((r) => ({
      video_ref: r.video_ref, video_id: r.video_id, title: r.title, views: r.views, first: ctx.fmt(r.first_ts),
      channel_id: r.channel_id, channel_name: r.cname, url: ctx.videoUrl(r.video_id) })) };
  });
}

/** 同じ動画を短期間に何度も視聴していた時期(スライディングウィンドウで最も密な期間)。 */
function repeats(ctx, params) {
  const mv = intParam(params, 'min_views', null) || ctx.s.repeat_min_views;
  const windowDays = intParam(params, 'window_days', 30, { min: 1, max: 365 });
  const limit = intParam(params, 'limit', 40, { min: 1, max: 100 });
  return ctx.cached('rep', { mv, windowDays, limit }, () => {
    const cands = ctx.db.all(
      'SELECT s.video_ref, s.views, v.video_id, v.title, c.name cname, v.channel_id FROM video_stats s ' +
      'JOIN videos v ON v.id=s.video_ref LEFT JOIN channels c ON c.id=v.channel_id WHERE s.views >= ? ORDER BY s.views DESC LIMIT 400', [mv]);
    const win = windowDays * 86400;
    const out = [];
    for (const r of cands) {
      const tss = ctx.db.all('SELECT ts FROM history WHERE video_ref=? AND counted=1 ORDER BY ts', [r.video_ref]).map((x) => x.ts);
      let best = [0, 0, 0], j = 0;
      for (let i = 0; i < tss.length; i++) {
        while (tss[i] - tss[j] > win) j++;
        if (i - j + 1 > best[0]) best = [i - j + 1, j, i];
      }
      const [cnt, a, b] = best;
      if (cnt >= 3) {
        const days = new Set(tss.slice(a, b + 1).map((t) => ctx.loc.fields(t)[0])).size;
        out.push({ video_ref: r.video_ref, video_id: r.video_id, title: r.title, channel_id: r.channel_id, channel_name: r.cname,
          total_views: r.views, window_views: cnt, window_days_active: days, start: ctx.loc.fields(tss[a])[0], end: ctx.loc.fields(tss[b])[0],
          url: ctx.videoUrl(r.video_id) });
      }
    }
    out.sort((x, y) => y.window_views - x.window_views || y.total_views - x.total_views);
    return { min_views: mv, window_days: windowDays, items: out.slice(0, limit) };
  });
}

/** 長期間見ていなかったチャンネルを再び視聴した記録(チャンネルごとに最長の空白を1件)。 */
function comebacks(ctx, params) {
  const gd = intParam(params, 'gap_days', null) || ctx.s.comeback_gap_days;
  const minPrior = intParam(params, 'min_prior', 3, { min: 1 });
  const limit = intParam(params, 'limit', 50, { min: 1, max: 200 });
  return ctx.cached('cb', { gd, minPrior, limit }, () => {
    const rows = ctx.db.all(
      'WITH s AS (SELECT channel_id, ts, LAG(ts) OVER w AS prev, ROW_NUMBER() OVER w AS rn FROM history ' +
      ' WHERE counted=1 AND channel_id IS NOT NULL WINDOW w AS (PARTITION BY channel_id ORDER BY ts)), ' +
      'g AS (SELECT channel_id, prev, ts, rn - 1 AS prior, ts - prev AS gap, ' +
      ' ROW_NUMBER() OVER (PARTITION BY channel_id ORDER BY ts - prev DESC) AS r FROM s WHERE prev IS NOT NULL AND ts - prev >= ? AND rn - 1 >= ?) ' +
      'SELECT g.channel_id, g.prev, g.ts, g.prior, g.gap, c.name, ' +
      ' (SELECT v.title FROM history h JOIN videos v ON v.id=h.video_ref WHERE h.channel_id=g.channel_id AND h.ts=g.ts AND h.counted=1 LIMIT 1) AS title ' +
      'FROM g JOIN channels c ON c.id=g.channel_id WHERE g.r=1 ORDER BY g.gap DESC LIMIT ?', [gd * 86400, minPrior, limit]);
    return { gap_days: gd, min_prior: minPrior, items: rows.map((r) => ({
      channel_id: r.channel_id, name: r.name, gap_days: Math.floor(r.gap / 86400), prior_views: r.prior,
      last_before: ctx.fmt(r.prev).slice(0, 10), returned: ctx.fmt(r.ts), returned_title: r.title })) };
  });
}

/** 設定した学校年度ごとの要約。記録がなければ empty=true。 */
function eras(ctx) {
  return ctx.cached('eras', { e: ctx.s.eras }, () => {
    const df = ctx.db.one('SELECT MIN(ldate) AS a, MAX(ldate) AS z FROM agg_dh');
    return { eras: ctx.s.eras.map((e) => {
      const [lo, hi] = ctx.loc.bounds(e.start, e.end);
      const cnt = counts(ctx, lo, hi);
      const row = { ...e, ...cnt, empty: cnt.views === 0, data_first: df.a, data_last: df.z };
      if (cnt.views) Object.assign(row, { first: edge(ctx, 'ASC', lo, hi), last: edge(ctx, 'DESC', lo, hi), top_videos: topVideos(ctx, lo, hi, 5), top_channels: topChannels(ctx, lo, hi, 5) });
      return row;
    }) };
  });
}

/** 年ごとの視聴傾向の変化。指標の推移と、各年に人気だったチャンネルの視聴回数の推移。 */
function trends(ctx, params) {
  const perYear = intParam(params, 'per_year', 2, { min: 1, max: 5 });
  const cap = intParam(params, 'cap', 12, { min: 1, max: 24 });
  return ctx.cached('trends', { perYear, cap }, () => {
    const rows = ctx.db.all(
      "SELECT substr(ldate,1,4) y, COUNT(*) views, COUNT(DISTINCT video_ref) uv, COUNT(DISTINCT channel_id) uc, COUNT(DISTINCT ldate) days, " +
      "SUM(CASE WHEN lhour < 6 THEN 1 ELSE 0 END) night, SUM(CASE WHEN strftime('%w', ldate) IN ('0','6') THEN 1 ELSE 0 END) weekend, " +
      "SUM(CASE WHEN source='youtube_music' THEN 1 ELSE 0 END) music FROM history WHERE counted=1 GROUP BY y ORDER BY y");
    const peak = {};
    for (const r of ctx.db.all('SELECT substr(ldate,1,4) y, lhour, SUM(n) n FROM agg_dh GROUP BY y, lhour')) {
      if (!(r.y in peak) || r.n > peak[r.y][1]) peak[r.y] = [r.lhour, r.n];
    }
    const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100, r3 = (x) => Math.round(x * 1000) / 1000;
    const metrics = rows.map((r) => ({
      year: r.y, views: r.views, unique_videos: r.uv, unique_channels: r.uc, active_days: r.days,
      per_active_day: r.days ? r1(r.views / r.days) : 0, repeat_ratio: r.uv ? r2(r.views / r.uv) : 0,
      night_share: r.views ? r3(r.night / r.views) : 0, weekend_share: r.views ? r3(r.weekend / r.views) : 0,
      music_share: r.views ? r3(r.music / r.views) : 0, peak_hour: r.y in peak ? peak[r.y][0] : null }));
    // 年×チャンネルの視聴回数(1回の集計)から、各年の上位チャンネルを選ぶ
    const cnt = new Map();
    const byYear = {};
    for (const r of ctx.db.all("SELECT channel_id, substr(ldate,1,4) y, COUNT(*) n FROM history WHERE counted=1 AND channel_id IS NOT NULL GROUP BY 1,2")) {
      cnt.set(`${r.channel_id}|${r.y}`, r.n);
      (byYear[r.y] ||= []).push([r.n, r.channel_id]);
    }
    let picked = [];
    for (const y of Object.keys(byYear).sort()) {
      for (const [, cid] of byYear[y].sort((a, b) => b[0] - a[0] || b[1] - a[1]).slice(0, perYear)) if (!picked.includes(cid)) picked.push(cid);
    }
    const totals = Object.fromEntries(picked.map((cid) => [cid, sum(metrics.map((m) => cnt.get(`${cid}|${m.year}`) ?? 0))]));
    picked = picked.sort((a, b) => totals[b] - totals[a]).slice(0, cap);
    const names = picked.length ? Object.fromEntries(ctx.db.all(`SELECT id, name FROM channels WHERE id IN (${picked.map(() => '?').join(',')})`, picked).map((r) => [r.id, r.name])) : {};
    const series = picked.map((cid) => ({ channel_id: cid, name: names[cid] ?? '?', total: totals[cid],
      values: Object.fromEntries(metrics.map((m) => [m.year, cnt.get(`${cid}|${m.year}`) ?? 0])) }));
    return { metrics, series };
  });
}

export const routes = [
  ['GET', '/memories/first', first], ['GET', '/memories/years', years], ['GET', '/memories/on-this-day', onThisDay],
  ['GET', '/memories/random-day', randomDay], ['GET', '/memories/first-seen/channels', firstSeenChannels],
  ['GET', '/memories/first-seen/videos', firstSeenVideos], ['GET', '/memories/repeats', repeats],
  ['GET', '/memories/comebacks', comebacks], ['GET', '/memories/eras', eras], ['GET', '/memories/trends', trends],
];
