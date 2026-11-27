import { t } from '../i18n.js';
import { h, fmt, dateFmt, dtFmt, link, extLink, debounce, pct } from '../util.js';
import * as api from '../api.js';
import { barChart, mountChart } from '../charts.js';
import { card, emptyState, historyList, pageHead, pager, rankList, searchBox, section, seg } from '../components.js';

const tabs = () => [
  ['', t('ハイライト')], ['random', t('ランダムな1日')], ['years', t('年ごとのタイムライン')],
  ['first-seen', t('初めて見た日')], ['repeats', t('繰り返し視聴')], ['comebacks', t('久々の再会')], ['trends', t('傾向の変化')],
];

export default function memories(root, ctx) {
  const tab = ctx.segments[0] || '';
  const body = h('div', { class: 'stack' });
  root.append(
    pageHead(t('思い出'), t('過去の自分は、どんな動画を見ていたんだろう。')),
    h('nav', { class: 'tabs', 'aria-label': t('思い出のメニュー') }, tabs().map(([k, label]) =>
      h('a', { class: 'tab', href: link(k ? `memories/${k}` : 'memories'), 'aria-current': k === tab ? 'page' : null }, label))),
    body);
  const view = { '': highlights, random: randomDay, years, 'first-seen': firstSeen, repeats, comebacks, trends }[tab] || highlights;
  view(body, ctx);
}

const title = (v) => extLink(v.url, v.title || t('タイトル不明(削除済みの動画)'));
const sp = (px = 16) => h('div', { style: { height: `${px}px` } });

// ---------- ハイライト ----------
function highlights(box, ctx) {
  const heroBox = h('div'), otdBox = h('div');
  box.append(heroBox, otdBox);
  section(heroBox, ctx, async () => {
    const d = await api.get('/memories/first', { limit: 11 });
    if (!d.found) return emptyState(t('記録がありません'));
    const f = d.first;
    return h('div', { class: 'stack' },
      h('div', { class: 'hero' },
        h('div', { class: 'eyebrow' }, t('人生で最初に記録された視聴')),
        h('div', { class: 'big' }, dateFmt(f.date)), h('div', { class: 'sub' }, `${f.local.slice(11, 19)}`),
        h('div', { class: 'title', style: { marginTop: '14px' } }, f.title ? extLink(f.url, f.title, 'link') : extLink(f.url, t('タイトル不明(削除済み・非公開の動画の可能性)'), 'link')),
        f.channel_id ? h('div', { class: 'sub' }, h('a', { href: link(`channels/${f.channel_id}`) }, f.channel_name)) : h('div', { class: 'sub' }, t('チャンネル情報なし{0}', [f.video_id ? t(' ・ 動画ID: {0}', [f.video_id]) : ''])),
        h('p', { class: 'sub', style: { fontSize: '12.5px' } }, t('※ 履歴データが残っている最古の記録です。Google の保存期間などにより、実際の初視聴はこれより前かもしれません。')),
        h('div', { class: 'row', style: { marginTop: '10px' } }, h('a', { class: 'btn', href: link('history', { from: f.date, to: f.date, order: 'asc' }) }, t('この日の履歴を見る')),
          h('a', { class: 'btn', href: link('history', { order: 'asc' }) }, t('古い順に眺める')))),
      d.following.length ? card(t('このあとに見ていた動画'), t('最初の記録に続く10件'), rankList(d.following.map((it, i) => ({ rank: i + 2, title: title(it), meta: t('{0} ・ {1}', [dtFmt(it.local), it.channel_name || t('チャンネル情報なし')]), right: '' })))) : null);
  });
  section(otdBox, ctx, async () => {
    const d = await api.get('/memories/on-this-day', { years: '1,3,5,10', limit: 8 });
    return h('div', null, h('h2', { style: { fontSize: '18px', margin: '8px 0 12px' } }, t('{0}の思い出', [dateFmt(d.base)])),
      h('div', { class: 'otd' }, d.results.map((r) => otdCard(r))),
      h('div', { class: 'row', style: { marginTop: '16px' } }, h('a', { class: 'btn primary', href: link('memories/random') }, t('🎲 ランダムな1日を振り返る'))));
  });
}

function otdCard(r) {
  const head = t('{0}年前の今日', [r.years_ago]);
  const body = r.total
    ? h('div', null, rankList(r.items.slice(0, 8).map((it) => ({ title: title(it), meta: t('{0} ・ {1}', [it.local.slice(11, 16), it.channel_name || '']), right: '', rank: '•' }))),
      r.total > 8 ? h('div', { class: 'faint', style: { marginTop: '6px' } }, t('ほか {0} 件', [fmt(r.total - 8)])) : null)
    : emptyState(t('この日の記録はありません'), r.before_data_start ? t('履歴データの記録開始より前の日付です。') : t('この日は視聴の記録がありませんでした。'));
  return card(head, t('{0} ・ {1}件', [dateFmt(r.date), fmt(r.total)]), body, r.total ? h('a', { class: 'btn sm', href: link('history', { from: r.date, to: r.date, order: 'asc' }) }, t('すべて見る')) : null);
}

// ---------- ランダムな1日 ----------
function randomDay(box, ctx) {
  const out = h('div');
  const draw = () => section(out, ctx, async () => {
    const d = await api.get('/memories/random-day', { min_views: 10, limit: 300 }, { cache: false });
    if (!d.found) return emptyState(t('記録がありません'));
    const hr = h('div');
    mountChart(hr, barChart({ height: 120, labelEvery: 3, data: d.hours.map((v, i) => ({ label: `${i}`, value: v, tip: t('{0}時台\n{1}回', [i, fmt(v)]) })) }));
    return h('div', { class: 'stack' },
      h('div', { class: 'hero' }, h('div', { class: 'eyebrow' }, t('ランダムな1日')), h('div', { class: 'big' }, dateFmt(d.date)),
        h('div', { class: 'sub' }, t('この日は {0} 本の動画を見ていました{1}', [fmt(d.total), d.relaxed ? t('(記録の多い日がないため、少ない日も対象にしました)') : ''])),
        h('div', { class: 'row', style: { marginTop: '12px' } }, h('button', { class: 'btn', type: 'button', onclick: draw }, t('🎲 もう一度引く')),
          h('a', { class: 'btn', href: link('history', { from: d.date, to: d.date, order: 'asc' }) }, t('履歴ページで開く')))),
      card(t('時間帯の内訳'), null, hr),
      card(t('この日の視聴履歴'), d.total > 300 ? t('先頭300件を表示') : null, historyList(d.items, ctx.meta)));
  });
  box.append(out); draw();
}

// ---------- 年ごとのタイムライン ----------
function years(box, ctx) {
  const out = h('div');
  box.append(out);
  section(out, ctx, async () => {
    const d = await api.get('/memories/years', { top: 5 });
    if (!d.years.length) return emptyState(t('記録がありません'));
    const max = Math.max(...d.years.map((y) => y.views));
    return h('div', { class: 'timeline' }, [...d.years].reverse().map((y, i) => h('div', { class: 'tl-item' },
      h('div', { class: `wrap g${i % 6}`, style: { minHeight: '0' } },
        h('div', { class: 'row' }, h('div', { class: 'year' }, String(y.year)), h('div', null, h('div', { class: 'count' }, t('{0}回視聴', [fmt(y.views)])), h('div', { class: 'count' }, t('{0}本 / {1}チャンネル ・ {2}日', [fmt(y.unique_videos), fmt(y.unique_channels), fmt(y.active_days)])))),
        h('div', { class: 'progress', style: { background: 'rgba(255,255,255,.25)' } }, h('i', { style: { width: `${(y.views / max) * 100}%`, background: '#fff' } })),
        h('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' } },
          h('div', null, h('h4', null, t('最初の視聴')), y.first ? h('div', null, dtFmt(y.first.local), h('br'), title(y.first)) : '—'),
          h('div', null, h('h4', null, t('最後の視聴')), y.last ? h('div', null, dtFmt(y.last.local), h('br'), title(y.last)) : '—'),
          h('div', null, h('h4', null, t('{0}年の人気チャンネル', [y.year])), h('ol', null, y.top_channels.map((c) => h('li', null, h('a', { href: link(`channels/${c.channel_id}`) }, c.name), ` (${fmt(c.views)})`)))),
          h('div', null, h('h4', null, t('{0}年の人気動画', [y.year])), h('ol', null, y.top_videos.map((v) => h('li', null, title(v), ` (${fmt(v.views)})`))))),
        h('div', { class: 'row' }, h('a', { class: 'btn sm', href: link('history', { from: `${y.year}-01-01`, to: `${y.year}-12-31` }) }, t('{0}年の履歴', [y.year])),
          h('a', { class: 'btn sm', href: link('dashboard', { from: `${y.year}-01-01`, to: `${y.year}-12-31` }) }, t('ダッシュボード')),
          h('a', { class: 'btn sm', href: link('videos', { from: `${y.year}-01-01`, to: `${y.year}-12-31` }) }, t('ランキング')))))));
  });
}

// ---------- 初めて見た日 ----------
function firstSeen(box, ctx) {
  const st = { mode: ctx.params.mode || 'channels', q: ctx.params.q || '', order: ctx.params.order || 'asc', year: ctx.params.year || '', page: 1 };
  const list = h('div'), controls = h('div');
  const yrs = []; if (ctx.meta.range.first_date) for (let y = +ctx.meta.range.last_date.slice(0, 4); y >= +ctx.meta.range.first_date.slice(0, 4); y--) yrs.push(y);
  const upd = (p) => { Object.assign(st, { page: 1 }, p); ctx.setUrl('memories/first-seen', { mode: st.mode === 'channels' ? '' : st.mode, q: st.q, order: st.order === 'asc' ? '' : st.order, year: st.year }); drawControls(); load(); };
  const deb = debounce((v) => upd({ q: v }), 300);
  function drawControls() {
    controls.replaceChildren(h('div', { class: 'row' },
      seg([['channels', t('チャンネル')], ['videos', t('動画')]], st.mode, (v) => upd({ mode: v })),
      searchBox(st.q, st.mode === 'channels' ? t('チャンネル名で検索') : t('動画タイトル・チャンネル名で検索'), deb),
      h('select', { 'aria-label': t('年'), onchange: (e) => upd({ year: e.target.value }) }, h('option', { value: '' }, t('すべての年')), yrs.map((y) => h('option', { value: y, selected: String(y) === String(st.year) }, t('{0}年', [y])))),
      seg([['asc', t('古い順')], ['desc', t('新しい順')]], st.order, (v) => upd({ order: v }))));
  }
  function load() {
    section(list, ctx, async () => {
      const d = await api.get(`/memories/first-seen/${st.mode}`, { q: st.q, order: st.order, year: st.year, page: st.page, page_size: 30 });
      if (!d.total) return emptyState(t('該当する記録がありません'));
      const rows = d.items.map((it, i) => st.mode === 'channels'
        ? { rank: (st.page - 1) * 30 + i + 1, title: h('a', { class: 'link', href: link(`channels/${it.channel_id}`) }, it.name), meta: t('最初に見た動画: {0}', [it.first_title || t('タイトル不明')]), right: dateFmt(it.first.slice(0, 10)).replace(/\(.\)/, '') }
        : { rank: (st.page - 1) * 30 + i + 1, title: title(it), meta: t('{0} ・ 通算{1}回', [it.channel_name || t('チャンネル情報なし'), fmt(it.views)]), right: dateFmt(it.first.slice(0, 10)).replace(/\(.\)/, '') });
      return h('div', null, h('div', { class: 'muted', style: { marginBottom: '6px' } }, t('{0} 件(各{1}を初めて視聴した日)', [fmt(d.total), st.mode === 'channels' ? t('チャンネル') : t('動画')])), rankList(rows),
        pager({ page: d.page, pages: d.pages, total: d.total }, (pg) => { st.page = pg; load(); window.scrollTo({ top: 0 }); }));
    });
  }
  box.append(card(null, null, controls), card(null, null, list));
  drawControls(); load();
}

// ---------- 繰り返し視聴 ----------
function repeats(box, ctx) {
  const out = h('div'); box.append(out);
  section(out, ctx, async () => {
    const d = await api.get('/memories/repeats', { window_days: 30, limit: 40 });
    if (!d.items.length) return card(t('繰り返し視聴'), null, emptyState(t('該当する記録がありません'), t('通算{0}回以上見た動画の中に、30日以内に3回以上見たものがありませんでした。', [d.min_views])));
    return card(t('同じ動画を何度も見ていた時期'), t('通算{0}回以上視聴した動画のうち、{1}日間で最も集中して見ていた期間(基準は設定で変更可能)', [d.min_views, d.window_days]),
      rankList(d.items.map((v, i) => ({ rank: i + 1, title: title(v),
        meta: [t('{0} 〜 {1} の間に {2}回({3}日)・通算{4}回 ・ ', [v.start, v.end, v.window_views, v.window_days_active, fmt(v.total_views)]), v.channel_id ? h('a', { class: 'link', href: link(`channels/${v.channel_id}`) }, v.channel_name) : t('チャンネル情報なし')],
        right: h('a', { class: 'link accent', href: link('history', { video: v.video_ref }) }, t('{0}回', [v.window_views])) }))));
  });
}

// ---------- 久々の再会 ----------
function comebacks(box, ctx) {
  const out = h('div'); box.append(out);
  section(out, ctx, async () => {
    const d = await api.get('/memories/comebacks', { limit: 50 });
    if (!d.items.length) return card(t('久々の再会'), null, emptyState(t('該当する記録がありません'), t('{0}日以上あいて再び視聴したチャンネルはありませんでした。', [d.gap_days])));
    return card(t('久しぶりに見たチャンネル'), t('{0}日以上あいたあとに再び視聴したチャンネル(空白が長い順・チャンネルごとに最長の1件)', [d.gap_days]),
      rankList(d.items.map((c, i) => ({ rank: i + 1, title: h('a', { class: 'link', href: link(`channels/${c.channel_id}`) }, c.name),
        meta: t('{0} を最後に {1}日間見ていなかったが、{2} に再視聴{3} ・ それまで{4}回視聴', [c.last_before, fmt(c.gap_days), dtFmt(c.returned), c.returned_title ? `「${c.returned_title}」` : '', fmt(c.prior_views)]),
        right: t('{0}日', [fmt(c.gap_days)]) }))));
  });
}

// ---------- 傾向の変化 ----------
function trends(box, ctx) {
  const out = h('div'); box.append(out);
  section(out, ctx, async () => {
    const d = await api.get('/memories/trends', { per_year: 2, cap: 12 });
    const hour = (m) => (m.peak_hour == null ? '—' : t('{0}時台', [m.peak_hour]));
    const small = d.series.map((se) => {
      const el = h('div');
      mountChart(el, barChart({ height: 110, labelEvery: 1, data: d.metrics.map((m) => ({
        label: `'${m.year.slice(2)}`, value: se.values[m.year] || 0,
        href: link('history', { channel: se.channel_id, from: `${m.year}-01-01`, to: `${m.year}-12-31` }), tip: t('{0}年\n{1}回', [m.year, fmt(se.values[m.year] || 0)]) })) }));
      return h('div', { class: 'card' }, h('div', { class: 'ttl' }, h('a', { class: 'link', href: link(`channels/${se.channel_id}`) }, se.name)),
        h('div', { class: 'faint', style: { marginBottom: '6px' } }, t('通算 {0}回', [fmt(se.total)])), el);
    });
    return h('div', { class: 'stack' },
      card(t('年ごとの視聴スタイル'), t('年ごとの指標。年をクリックするとその年の履歴へ。'), h('div', { class: 'scroll-x' }, h('table', { class: 't' },
        h('thead', null, h('tr', null, [t('年'), t('視聴回数'), t('視聴した日'), t('1日あたり'), t('ユニーク動画'), t('ユニークチャンネル'), t('同じ動画を見る率'), t('深夜(0〜5時)'), t('週末'), 'Music', t('最多の時間帯')].map((t) => h('th', null, t)))),
        h('tbody', null, d.metrics.map((m) => h('tr', null, h('td', null, h('a', { class: 'link accent', href: link('history', { from: `${m.year}-01-01`, to: `${m.year}-12-31` }) }, m.year)),
          h('td', null, fmt(m.views)), h('td', null, fmt(m.active_days)), h('td', null, m.per_active_day), h('td', null, fmt(m.unique_videos)), h('td', null, fmt(m.unique_channels)),
          h('td', null, t('{0}回/本', [m.repeat_ratio])), h('td', null, pct(m.night_share)), h('td', null, pct(m.weekend_share)), h('td', null, pct(m.music_share)), h('td', null, hour(m)))))))),
      h('div', null, h('h2', { style: { fontSize: '17px', margin: '4px 0 4px' } }, t('各年に人気だったチャンネルの推移')),
        h('p', { class: 'muted', style: { margin: '0 0 12px' } }, t('各年の上位2チャンネルについて、年ごとの視聴回数を並べました(グラフごとに縦軸の最大値は異なります)。好みが移り変わる様子が見えます。')),
        h('div', { class: 'wrap-grid', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))' } }, small)));
  });
}
