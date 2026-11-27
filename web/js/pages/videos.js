import { t } from '../i18n.js';
import { h, fmt, link, debounce, extLink } from '../util.js';
import * as api from '../api.js';
import { card, emptyState, pageHead, pager, periodBar, rankList, searchBox, section } from '../components.js';

export default function videos(root, ctx) {
  const { meta } = ctx;
  const st = { q: ctx.params.q || '', scope: ctx.params.scope || 'both', sort: ctx.params.sort || 'views', from: ctx.params.from || '', to: ctx.params.to || '', page: +ctx.params.page || 1 };
  const period = h('div'), box = h('div');
  const sync = (push = false) => ctx.setUrl('videos', { ...st, scope: st.scope === 'both' ? '' : st.scope, sort: st.sort === 'views' ? '' : st.sort, page: st.page > 1 ? st.page : '' }, { push });
  const upd = (patch, push = true) => { Object.assign(st, { page: 1 }, patch); sync(push); drawPeriod(); load(); };
  const drawPeriod = () => period.replaceChildren(periodBar(meta, st, ({ from, to }) => upd({ from, to })));
  const deb = debounce((v) => upd({ q: v }, false), 300);
  const opt = (cur, list) => list.map(([v, t]) => h('option', { value: v, selected: v === cur }, t));
  const selects = h('div', { class: 'row' },
    h('select', { 'aria-label': t('検索対象'), onchange: (e) => upd({ scope: e.target.value }) }, opt(st.scope, [['both', t('タイトル+チャンネル')], ['title', t('タイトルのみ')], ['channel', t('チャンネルのみ')]])),
    h('select', { 'aria-label': t('並び順'), onchange: (e) => upd({ sort: e.target.value }) }, opt(st.sort, [['views', t('視聴回数順')], ['first', t('初めて見た日が古い順')], ['last', t('最近見た順')]])));

  function load() {
    const per = 30;
    section(box, ctx, async () => {
      const d = await api.get('/rankings/videos', { from: st.from, to: st.to, q: st.q, scope: st.scope, sort: st.sort, limit: per, offset: (st.page - 1) * per });
      if (!d.total) return emptyState(t('該当する動画がありません'), st.q ? t('「{0}」に一致する動画は見つかりませんでした。', [st.q]) : undefined);
      const max = Math.max(...d.items.map((v) => v.views), 1);
      const rows = d.items.map((v, i) => ({
        rank: (st.page - 1) * per + i + 1,
        title: extLink(v.url, v.title || t('タイトル不明(削除済み・非公開の動画の可能性)')),
        meta: [v.channel_id ? h('a', { class: 'link', href: link(`channels/${v.channel_id}`) }, v.channel_name) : t('チャンネル情報なし'), t(' ・ 初視聴 {0}', [v.first_date]), v.views > 1 ? t(' ・ 最終 {0}', [v.last.slice(0, 10)]) : ''],
        right: h('a', { class: 'link accent', href: link('history', { video: v.video_ref }), title: t('この動画の視聴履歴を表示') }, t('{0}回', [fmt(v.views)])), ratio: v.views / max }));
      return h('div', null, h('div', { class: 'muted', style: { marginBottom: '6px' } }, t('{0} 本', [fmt(d.total)])), rankList(rows),
        pager({ page: st.page, pages: Math.max(1, Math.ceil(d.total / per)), total: d.total }, (pg) => { st.page = pg; sync(true); load(); window.scrollTo({ top: 0 }); }));
    });
  }
  root.append(pageHead(t('動画ランキング'), t('視聴回数の多い動画。回数をクリックすると、その動画を見た日時の一覧を表示します。')),
    card(null, null, h('div', { class: 'stack' }, h('div', { class: 'row' }, searchBox(st.q, t('動画タイトル・チャンネル名で検索'), deb), selects), period)),
    h('div', { style: { height: '16px' } }), card(null, null, box));
  drawPeriod(); load();
}
