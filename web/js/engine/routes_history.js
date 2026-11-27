// 視聴履歴の閲覧 (backend/app/routes_history.py の移植)
import { SELECT_HISTORY, enumParam, historyItems, intParam, strParam, tsConds, videoSearchConds, where } from './deps.js';

function history(ctx, params) {
  const order = enumParam(params, 'order', 'desc', ['asc', 'desc'], 'order は asc/desc です');
  const scope = enumParam(params, 'scope', 'both', ['title', 'channel', 'both'], 'scope は title/channel/both です');
  const kind = enumParam(params, 'kind', 'counted', ['counted', 'all', 'ads', 'nonvideo'], 'kind が不正です');
  const source = enumParam(params, 'source', null, ['youtube', 'youtube_music'], 'source が不正です');
  const q = strParam(params, 'q');
  const channelId = intParam(params, 'channel_id', null);
  const videoRef = intParam(params, 'video_ref', null);
  const dow = intParam(params, 'dow', null, { min: 0, max: 6 });
  const hour = intParam(params, 'hour', null, { min: 0, max: 23 });
  const page = intParam(params, 'page', 1, { min: 1 });
  const pageSize = intParam(params, 'page_size', 50, { min: 1, max: 200 });
  const [from, to, lo, hi] = ctx.period(params.from, params.to);

  const [conds, binds] = tsConds(lo, hi);
  if (kind === 'counted') conds.push('h.counted=1');
  else if (kind === 'ads') conds.push("(h.is_ad=1 OR h.kind IN ('ad_view','visit'))");
  else if (kind === 'nonvideo') conds.push("h.kind <> 'watch'");
  if (channelId !== null) { conds.push('h.channel_id=?'); binds.push(channelId); }
  if (videoRef !== null) { conds.push('h.video_ref=?'); binds.push(videoRef); }
  if (source) { conds.push('h.source=?'); binds.push(source); }
  if (dow !== null) { conds.push("CAST(strftime('%w', h.ldate) AS INTEGER)=?"); binds.push(dow); }
  if (hour !== null) { conds.push('h.lhour=?'); binds.push(hour); }
  const [sc, sp] = videoSearchConds(q, scope, 'h.video_ref');
  conds.push(...sc);
  binds.push(...sp);

  const key = { from, to, q, scope, order, channelId, videoRef, kind, source, dow, hour, page, pageSize };
  return ctx.cached('history', key, () => {
    const w = where(conds);
    const total = ctx.db.val(`SELECT COUNT(*) FROM history h ${w}`, binds);
    const d = order === 'desc' ? 'DESC' : 'ASC';
    const rows = ctx.db.all(`${SELECT_HISTORY} ${w} ORDER BY h.ts ${d}, h.id ${d} LIMIT ? OFFSET ?`, [...binds, pageSize, (page - 1) * pageSize]);
    return { total, page, page_size: pageSize, pages: Math.max(1, Math.ceil(total / pageSize)), items: historyItems(ctx, rows) };
  });
}

export const routes = [['GET', '/history', history]];
