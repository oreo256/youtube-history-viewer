import { h, fmt, link, debounce, dateJa, dtJa, extLink } from '../util.js';
import * as api from '../api.js';
import { barChart, mountChart } from '../charts.js';
import { card, emptyState, kpi, pageHead, pager, periodBar, rankList, searchBox, section, errorBox, skeleton } from '../components.js';

export default function channels(root, ctx) {
  if (ctx.segments[0]) return detail(root, ctx, ctx.segments[0]);
  const { meta } = ctx;
  const st = { q: ctx.params.q || '', sort: ctx.params.sort || 'views', from: ctx.params.from || '', to: ctx.params.to || '', page: +ctx.params.page || 1 };
  const period = h('div'), box = h('div');
  const sync = (push = false) => ctx.setUrl('channels', { ...st, sort: st.sort === 'views' ? '' : st.sort, page: st.page > 1 ? st.page : '' }, { push });
  const upd = (patch, push = true) => { Object.assign(st, { page: 1 }, patch); sync(push); drawPeriod(); load(); };
  const drawPeriod = () => period.replaceChildren(periodBar(meta, st, ({ from, to }) => upd({ from, to })));
  const deb = debounce((v) => upd({ q: v }, false), 300);
  const sortSel = h('select', { 'aria-label': '並び順', onchange: (e) => upd({ sort: e.target.value }) },
    [['views', '視聴回数順'], ['videos', 'ユニーク動画数順'], ['first', '初めて見た日が古い順'], ['last', '最近見た順']].map(([v, t]) => h('option', { value: v, selected: v === st.sort }, t)));

  function load() {
    const per = 30;
    section(box, ctx, async () => {
      const d = await api.get('/rankings/channels', { from: st.from, to: st.to, q: st.q, sort: st.sort, limit: per, offset: (st.page - 1) * per });
      if (!d.total) return emptyState('該当するチャンネルがありません', st.q ? `「${st.q}」に一致するチャンネルは見つかりませんでした。` : undefined);
      const max = Math.max(...d.items.map((c) => c.views), 1);
      const rows = d.items.map((c, i) => ({
        rank: (st.page - 1) * per + i + 1, title: h('a', { class: 'link', href: link(`channels/${c.channel_id}`) }, c.name),
        meta: `${fmt(c.videos)}本 ・ 初視聴 ${c.first_date} ・ 最終 ${c.last_date}`, right: `${fmt(c.views)}回`, ratio: c.views / max }));
      return h('div', null, h('div', { class: 'muted', style: { marginBottom: '6px' } }, `${fmt(d.total)} チャンネル`), rankList(rows),
        pager({ page: st.page, pages: Math.max(1, Math.ceil(d.total / per)), total: d.total }, (pg) => { st.page = pg; sync(true); load(); window.scrollTo({ top: 0 }); }));
    });
  }
  root.append(pageHead('チャンネル分析', 'よく見るチャンネルのランキングと、チャンネルごとの視聴の推移。'),
    card(null, null, h('div', { class: 'stack' }, h('div', { class: 'row' }, searchBox(st.q, 'チャンネル名で検索', deb), sortSel), period)),
    h('div', { style: { height: '16px' } }), card(null, null, box));
  drawPeriod(); load();
}

function detail(root, ctx, id) {
  const body = h('div', { class: 'stack' });
  root.append(h('div', { class: 'row', style: { marginBottom: '10px' } }, h('a', { class: 'btn sm', href: link('channels') }, '‹ チャンネル一覧')), body);
  section(body, ctx, async () => {
    const d = await api.get(`/channels/${id}`);
    const chart = h('div');
    mountChart(chart, barChart({ height: 200, labelEvery: 1, data: d.yearly.map((y) => ({ label: y.key, value: y.views, href: link('history', { channel: id, from: `${y.key}-01-01`, to: `${y.key}-12-31` }), tip: `${y.key}年\n${fmt(y.views)}回` })) }));
    return h('div', { class: 'stack' },
      pageHead(d.name, null, h('div', { class: 'row' }, h('a', { class: 'btn primary', href: link('history', { channel: id }) }, 'このチャンネルの視聴履歴'), d.url ? extLink(d.url, 'YouTube で開く', 'btn') : null)),
      h('div', { class: 'grid g-kpi' }, kpi('視聴回数', fmt(d.views)), kpi('ユニーク動画', fmt(d.videos)),
        kpi('初めて見た日', d.first ? dateJa(d.first.slice(0, 10)) : '—', d.first_video?.title || ''), kpi('最後に見た日', d.last ? dateJa(d.last.slice(0, 10)) : '—')),
      card('年ごとの視聴回数', '棒をクリックするとその年の履歴へ', chart),
      card('よく見た動画', null, d.top_videos.length ? rankList(d.top_videos.map((v) => ({
        title: extLink(v.url, v.title || 'タイトル不明(削除済みの動画)'), meta: `${v.first_date} 〜 ${v.last_date}`,
        right: h('a', { class: 'link accent', href: link('history', { video: v.video_ref }) }, `${fmt(v.views)}回`) }))) : emptyState('記録がありません')));
  });
}
