import { t, weekdays } from '../i18n.js';
import { h, fmt, link, debounce } from '../util.js';
import * as api from '../api.js';
import { card, emptyState, errorBox, historyList, pageHead, pager, periodBar, searchBox, seg, skeleton } from '../components.js';

export default function history(root, ctx) {
  const { meta } = ctx;
  const p = ctx.params;
  const st = {
    q: p.q || '', scope: p.scope || 'both', order: p.order || 'desc', from: p.from || '', to: p.to || '',
    channel: p.channel || '', video: p.video || '', kind: p.kind || 'counted', source: p.source || '',
    dow: p.dow ?? '', hour: p.hour ?? '', page: +p.page || 1,
  };
  let seq = 0;
  const period = h('div'), chips = h('div', { class: 'chips' }), result = h('div', { 'aria-live': 'polite' });
  const urlParams = () => ({ ...st, page: st.page > 1 ? st.page : '', scope: st.scope === 'both' ? '' : st.scope, order: st.order === 'desc' ? '' : st.order, kind: st.kind === 'counted' ? '' : st.kind });
  const update = (patch, { push = true, reload = true } = {}) => {
    Object.assign(st, { page: 1 }, patch);
    ctx.setUrl('history', urlParams(), { push });
    drawFilters();
    if (reload) load();
  };

  const debouncedSearch = debounce((v) => update({ q: v }, { push: false }), 300);
  const search = searchBox(st.q, t('タイトル・チャンネル名で検索(日本語の部分一致OK)'), (v) => debouncedSearch(v));
  const select = (label, value, opts, key) => h('div', { class: 'field' }, h('label', null, label),
    h('select', { 'aria-label': label, onchange: (e) => update({ [key]: e.target.value }) }, opts.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));

  function drawFilters() {
    period.replaceChildren(periodBar(meta, st, ({ from, to }) => update({ from, to }), { granular: true }));
    chips.replaceChildren();
    const mk = (text, key) => h('button', { class: 'chip on', type: 'button', title: t('絞り込みを解除'), onclick: () => update({ [key]: '' }) }, `${text} ✕`);
    if (st.channel) {
      const c = h('button', { class: 'chip on', type: 'button', onclick: () => update({ channel: '' }) }, t('チャンネルで絞り込み中 ✕'));
      chips.append(c);
      api.get(`/channels/${st.channel}`).then((d) => { c.textContent = t('チャンネル: {0} ✕', [d.name]); }).catch(() => {});
    }
    if (st.video) chips.append(mk(t('特定の動画のみ'), 'video'));
    if (st.dow !== '') chips.append(mk(t('{0}曜日のみ', [weekdays()[+st.dow]]), 'dow'));
    if (st.hour !== '') chips.append(mk(t('{0}時台のみ', [st.hour]), 'hour'));
  }

  const filters = card(null, null, h('div', { class: 'stack' },
    h('div', { class: 'row' }, search, seg([['both', t('横断')], ['title', t('タイトル')], ['channel', t('チャンネル')]], st.scope, (v) => { update({ scope: v }); redrawSeg(); }),
      seg([['desc', t('新しい順')], ['asc', t('古い順')]], st.order, (v) => { update({ order: v }); redrawSeg(); })),
    period, chips,
    h('div', { class: 'row' },
      select(t('表示する記録'), st.kind, [['counted', t('視聴のみ(統計対象)')], ['all', t('すべての記録')], ['ads', t('広告関連')], ['nonvideo', t('動画以外(投稿・アンケート等)')]], 'kind'),
      select(t('サービス'), st.source, [['', t('すべて')], ['youtube', 'YouTube'], ['youtube_music', 'YouTube Music']], 'source'))));
  // seg は再描画が必要(押下状態の更新)
  function redrawSeg() { /* update() 内で drawFilters するため、seg だけ作り直す */
    const row = filters.querySelector('.row');
    row.replaceChildren(search, seg([['both', t('横断')], ['title', t('タイトル')], ['channel', t('チャンネル')]], st.scope, (v) => { update({ scope: v }); redrawSeg(); }),
      seg([['desc', t('新しい順')], ['asc', t('古い順')]], st.order, (v) => { update({ order: v }); redrawSeg(); }));
  }

  async function load() {
    const my = ++seq;
    result.replaceChildren(skeleton(8, 46));
    try {
      const d = await api.get('/history', {
        from: st.from, to: st.to, q: st.q, scope: st.scope, order: st.order, channel_id: st.channel, video_ref: st.video,
        kind: st.kind, source: st.source, dow: st.dow, hour: st.hour, page: st.page, page_size: 50,
      });
      if (my !== seq || !ctx.alive()) return;
      const go = (pg) => { st.page = pg; ctx.setUrl('history', urlParams(), { push: true }); load(); window.scrollTo({ top: 0 }); };
      if (!d.total) {
        result.replaceChildren(card(null, null, emptyState(t('該当する履歴がありません'), st.q ? t('「{0}」に一致する記録は見つかりませんでした。条件を変えてみてください。', [st.q]) : t('条件を変えてみてください。'),
          h('a', { class: 'btn', href: link('history') }, t('条件をすべてクリア')))));
        return;
      }
      result.replaceChildren(
        h('div', { class: 'muted', style: { margin: '4px 4px 0' } }, t('{0} 件{1}', [fmt(d.total), d.pages > 1 ? t(' ・ {0}/{1} ページ', [d.page, fmt(d.pages)]) : ''])),
        historyList(d.items, meta), pager(d, go));
    } catch (err) { if (my === seq) result.replaceChildren(errorBox(err)); }
  }

  root.append(pageHead(t('視聴履歴'), t('検索・絞り込みはすべて、このブラウザの中(SQLite)で処理しています。')), filters, h('div', { style: { height: '12px' } }), result);
  drawFilters();
  load();
}
