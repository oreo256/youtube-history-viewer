import { h, fmt, dateJa, dtJa, link, extLink, debounce, pct } from '../util.js';
import * as api from '../api.js';
import { barChart, mountChart } from '../charts.js';
import { card, emptyState, historyList, pageHead, pager, rankList, searchBox, section, seg } from '../components.js';

const TABS = [
  ['', 'ハイライト'], ['random', 'ランダムな1日'], ['years', '年ごとのタイムライン'], ['eras', '学校時代'],
  ['first-seen', '初めて見た日'], ['repeats', '繰り返し視聴'], ['comebacks', '久々の再会'], ['trends', '傾向の変化'],
];

export default function memories(root, ctx) {
  const tab = ctx.segments[0] || '';
  const body = h('div', { class: 'stack' });
  root.append(
    pageHead('思い出', '過去の自分は、どんな動画を見ていたんだろう。'),
    h('nav', { class: 'tabs', 'aria-label': '思い出のメニュー' }, TABS.map(([k, t]) =>
      h('a', { class: 'tab', href: link(k ? `memories/${k}` : 'memories'), 'aria-current': k === tab ? 'page' : null }, t))),
    body);
  const view = { '': highlights, random: randomDay, years, eras, 'first-seen': firstSeen, repeats, comebacks, trends }[tab] || highlights;
  view(body, ctx);
}

const title = (v) => extLink(v.url, v.title || 'タイトル不明(削除済みの動画)');
const sp = (px = 16) => h('div', { style: { height: `${px}px` } });

// ---------- ハイライト ----------
function highlights(box, ctx) {
  const heroBox = h('div'), otdBox = h('div');
  box.append(heroBox, otdBox);
  section(heroBox, ctx, async () => {
    const d = await api.get('/memories/first', { limit: 11 });
    if (!d.found) return emptyState('記録がありません');
    const f = d.first;
    return h('div', { class: 'stack' },
      h('div', { class: 'hero' },
        h('div', { class: 'eyebrow' }, '人生で最初に記録された視聴'),
        h('div', { class: 'big' }, dateJa(f.date)), h('div', { class: 'sub' }, `${f.local.slice(11, 19)}`),
        h('div', { class: 'title', style: { marginTop: '14px' } }, f.title ? extLink(f.url, f.title, 'link') : extLink(f.url, 'タイトル不明(削除済み・非公開の動画の可能性)', 'link')),
        f.channel_id ? h('div', { class: 'sub' }, h('a', { href: link(`channels/${f.channel_id}`) }, f.channel_name)) : h('div', { class: 'sub' }, `チャンネル情報なし${f.video_id ? ` ・ 動画ID: ${f.video_id}` : ''}`),
        h('p', { class: 'sub', style: { fontSize: '12.5px' } }, '※ 履歴データが残っている最古の記録です。Google の保存期間などにより、実際の初視聴はこれより前かもしれません。'),
        h('div', { class: 'row', style: { marginTop: '10px' } }, h('a', { class: 'btn', href: link('history', { from: f.date, to: f.date, order: 'asc' }) }, 'この日の履歴を見る'),
          h('a', { class: 'btn', href: link('history', { order: 'asc' }) }, '古い順に眺める'))),
      d.following.length ? card('このあとに見ていた動画', '最初の記録に続く10件', rankList(d.following.map((it, i) => ({ rank: i + 2, title: title(it), meta: `${dtJa(it.local)} ・ ${it.channel_name || 'チャンネル情報なし'}`, right: '' })))) : null);
  });
  section(otdBox, ctx, async () => {
    const d = await api.get('/memories/on-this-day', { years: '1,3,5,10', limit: 8 });
    return h('div', null, h('h2', { style: { fontSize: '18px', margin: '8px 0 12px' } }, `${dateJa(d.base)}の思い出`),
      h('div', { class: 'otd' }, d.results.map((r) => otdCard(r))),
      h('div', { class: 'row', style: { marginTop: '16px' } }, h('a', { class: 'btn primary', href: link('memories/random') }, '🎲 ランダムな1日を振り返る')));
  });
}

function otdCard(r) {
  const head = `${r.years_ago}年前の今日`;
  const body = r.total
    ? h('div', null, rankList(r.items.slice(0, 8).map((it) => ({ title: title(it), meta: `${it.local.slice(11, 16)} ・ ${it.channel_name || ''}`, right: '', rank: '•' }))),
      r.total > 8 ? h('div', { class: 'faint', style: { marginTop: '6px' } }, `ほか ${fmt(r.total - 8)} 件`) : null)
    : emptyState('この日の記録はありません', r.before_data_start ? '履歴データの記録開始より前の日付です。' : 'この日は視聴の記録がありませんでした。');
  return card(head, `${dateJa(r.date)} ・ ${fmt(r.total)}件`, body, r.total ? h('a', { class: 'btn sm', href: link('history', { from: r.date, to: r.date, order: 'asc' }) }, 'すべて見る') : null);
}

// ---------- ランダムな1日 ----------
function randomDay(box, ctx) {
  const out = h('div');
  const draw = () => section(out, ctx, async () => {
    const d = await api.get('/memories/random-day', { min_views: 10, limit: 300 }, { cache: false });
    if (!d.found) return emptyState('記録がありません');
    const hr = h('div');
    mountChart(hr, barChart({ height: 120, labelEvery: 3, data: d.hours.map((v, i) => ({ label: `${i}`, value: v, tip: `${i}時台\n${fmt(v)}回` })) }));
    return h('div', { class: 'stack' },
      h('div', { class: 'hero' }, h('div', { class: 'eyebrow' }, 'ランダムな1日'), h('div', { class: 'big' }, dateJa(d.date)),
        h('div', { class: 'sub' }, `この日は ${fmt(d.total)} 本の動画を見ていました${d.relaxed ? '(記録の多い日がないため、少ない日も対象にしました)' : ''}`),
        h('div', { class: 'row', style: { marginTop: '12px' } }, h('button', { class: 'btn', type: 'button', onclick: draw }, '🎲 もう一度引く'),
          h('a', { class: 'btn', href: link('history', { from: d.date, to: d.date, order: 'asc' }) }, '履歴ページで開く'))),
      card('時間帯の内訳', null, hr),
      card('この日の視聴履歴', d.total > 300 ? '先頭300件を表示' : null, historyList(d.items, ctx.meta)));
  });
  box.append(out); draw();
}

// ---------- 年ごとのタイムライン ----------
function years(box, ctx) {
  const out = h('div');
  box.append(out);
  section(out, ctx, async () => {
    const d = await api.get('/memories/years', { top: 5 });
    if (!d.years.length) return emptyState('記録がありません');
    const max = Math.max(...d.years.map((y) => y.views));
    return h('div', { class: 'timeline' }, [...d.years].reverse().map((y, i) => h('div', { class: 'tl-item' },
      h('div', { class: `wrap g${i % 6}`, style: { minHeight: '0' } },
        h('div', { class: 'row' }, h('div', { class: 'year' }, String(y.year)), h('div', null, h('div', { class: 'count' }, `${fmt(y.views)}回視聴`), h('div', { class: 'count' }, `${fmt(y.unique_videos)}本 / ${fmt(y.unique_channels)}チャンネル ・ ${fmt(y.active_days)}日`))),
        h('div', { class: 'progress', style: { background: 'rgba(255,255,255,.25)' } }, h('i', { style: { width: `${(y.views / max) * 100}%`, background: '#fff' } })),
        h('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' } },
          h('div', null, h('h4', null, '最初の視聴'), y.first ? h('div', null, dtJa(y.first.local), h('br'), title(y.first)) : '—'),
          h('div', null, h('h4', null, '最後の視聴'), y.last ? h('div', null, dtJa(y.last.local), h('br'), title(y.last)) : '—'),
          h('div', null, h('h4', null, `${y.year}年の人気チャンネル`), h('ol', null, y.top_channels.map((c) => h('li', null, h('a', { href: link(`channels/${c.channel_id}`) }, c.name), ` (${fmt(c.views)})`)))),
          h('div', null, h('h4', null, `${y.year}年の人気動画`), h('ol', null, y.top_videos.map((v) => h('li', null, title(v), ` (${fmt(v.views)})`))))),
        h('div', { class: 'row' }, h('a', { class: 'btn sm', href: link('history', { from: `${y.year}-01-01`, to: `${y.year}-12-31` }) }, `${y.year}年の履歴`),
          h('a', { class: 'btn sm', href: link('dashboard', { from: `${y.year}-01-01`, to: `${y.year}-12-31` }) }, 'ダッシュボード'),
          h('a', { class: 'btn sm', href: link('videos', { from: `${y.year}-01-01`, to: `${y.year}-12-31` }) }, 'ランキング'))))));
  });
}

// ---------- 学校時代 ----------
function eras(box, ctx) {
  const out = h('div');
  box.append(out);
  section(out, ctx, async () => {
    const d = await api.get('/memories/eras');
    return h('div', { class: 'stack' },
      h('p', { class: 'muted' }, '生まれ年と学年の基準から計算した期間です。', h('a', { class: 'link accent', href: link('settings') }, '設定で生まれ年や期間を変更できます'), '。'),
      h('div', { class: 'wrap-grid' }, d.eras.map((e, i) => {
        if (e.empty) {
          return h('div', { class: 'wrap empty-era' }, h('h3', null, e.label), h('div', null, `${e.start} 〜 ${e.end}`),
            h('p', null, `この期間には視聴履歴の記録がありません。${e.data_first ? `(記録は ${e.data_first} 〜 ${e.data_last} の範囲にあります)` : ''}`));
        }
        return h('div', { class: `wrap g${i % 6}` }, h('h3', { style: { fontSize: '22px' } }, e.label), h('div', { class: 'count' }, `${e.start} 〜 ${e.end}`),
          h('div', { class: 'year', style: { fontSize: '40px' } }, `${fmt(e.views)}回`),
          h('div', { class: 'count' }, `${fmt(e.unique_videos)}本 / ${fmt(e.unique_channels)}チャンネル ・ ${fmt(e.active_days)}日`),
          h('h4', null, '最初の視聴'), h('div', null, dtJa(e.first.local), ' ', title(e.first)),
          h('h4', null, '人気チャンネル'), h('ol', null, e.top_channels.map((c) => h('li', null, h('a', { href: link(`channels/${c.channel_id}`) }, c.name), ` (${fmt(c.views)})`))),
          h('h4', null, '人気動画'), h('ol', null, e.top_videos.slice(0, 3).map((v) => h('li', null, title(v), ` (${fmt(v.views)})`))),
          h('div', { class: 'row' }, h('a', { class: 'btn sm', href: link('history', { from: e.start, to: e.end }) }, '履歴を見る'), h('a', { class: 'btn sm', href: link('dashboard', { from: e.start, to: e.end }) }, 'ダッシュボード')));
      })));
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
      seg([['channels', 'チャンネル'], ['videos', '動画']], st.mode, (v) => upd({ mode: v })),
      searchBox(st.q, st.mode === 'channels' ? 'チャンネル名で検索' : '動画タイトル・チャンネル名で検索', deb),
      h('select', { 'aria-label': '年', onchange: (e) => upd({ year: e.target.value }) }, h('option', { value: '' }, 'すべての年'), yrs.map((y) => h('option', { value: y, selected: String(y) === String(st.year) }, `${y}年`))),
      seg([['asc', '古い順'], ['desc', '新しい順']], st.order, (v) => upd({ order: v }))));
  }
  function load() {
    section(list, ctx, async () => {
      const d = await api.get(`/memories/first-seen/${st.mode}`, { q: st.q, order: st.order, year: st.year, page: st.page, page_size: 30 });
      if (!d.total) return emptyState('該当する記録がありません');
      const rows = d.items.map((it, i) => st.mode === 'channels'
        ? { rank: (st.page - 1) * 30 + i + 1, title: h('a', { class: 'link', href: link(`channels/${it.channel_id}`) }, it.name), meta: `最初に見た動画: ${it.first_title || 'タイトル不明'}`, right: dateJa(it.first.slice(0, 10)).replace(/\(.\)/, '') }
        : { rank: (st.page - 1) * 30 + i + 1, title: title(it), meta: `${it.channel_name || 'チャンネル情報なし'} ・ 通算${fmt(it.views)}回`, right: dateJa(it.first.slice(0, 10)).replace(/\(.\)/, '') });
      return h('div', null, h('div', { class: 'muted', style: { marginBottom: '6px' } }, `${fmt(d.total)} 件(各${st.mode === 'channels' ? 'チャンネル' : '動画'}を初めて視聴した日)`), rankList(rows),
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
    if (!d.items.length) return card('繰り返し視聴', null, emptyState('該当する記録がありません', `通算${d.min_views}回以上見た動画の中に、30日以内に3回以上見たものがありませんでした。`));
    return card('同じ動画を何度も見ていた時期', `通算${d.min_views}回以上視聴した動画のうち、${d.window_days}日間で最も集中して見ていた期間(基準は設定で変更可能)`,
      rankList(d.items.map((v, i) => ({ rank: i + 1, title: title(v),
        meta: [`${v.start} 〜 ${v.end} の間に ${v.window_views}回(${v.window_days_active}日)・通算${fmt(v.total_views)}回 ・ `, v.channel_id ? h('a', { class: 'link', href: link(`channels/${v.channel_id}`) }, v.channel_name) : 'チャンネル情報なし'],
        right: h('a', { class: 'link accent', href: link('history', { video: v.video_ref }) }, `${v.window_views}回`) }))));
  });
}

// ---------- 久々の再会 ----------
function comebacks(box, ctx) {
  const out = h('div'); box.append(out);
  section(out, ctx, async () => {
    const d = await api.get('/memories/comebacks', { limit: 50 });
    if (!d.items.length) return card('久々の再会', null, emptyState('該当する記録がありません', `${d.gap_days}日以上あいて再び視聴したチャンネルはありませんでした。`));
    return card('久しぶりに見たチャンネル', `${d.gap_days}日以上あいたあとに再び視聴したチャンネル(空白が長い順・チャンネルごとに最長の1件)`,
      rankList(d.items.map((c, i) => ({ rank: i + 1, title: h('a', { class: 'link', href: link(`channels/${c.channel_id}`) }, c.name),
        meta: `${c.last_before} を最後に ${fmt(c.gap_days)}日間見ていなかったが、${dtJa(c.returned)} に再視聴${c.returned_title ? `「${c.returned_title}」` : ''} ・ それまで${fmt(c.prior_views)}回視聴`,
        right: `${fmt(c.gap_days)}日` }))));
  });
}

// ---------- 傾向の変化 ----------
function trends(box, ctx) {
  const out = h('div'); box.append(out);
  section(out, ctx, async () => {
    const d = await api.get('/memories/trends', { per_year: 2, cap: 12 });
    const hour = (m) => (m.peak_hour == null ? '—' : `${m.peak_hour}時台`);
    const small = d.series.map((se) => {
      const el = h('div');
      mountChart(el, barChart({ height: 110, labelEvery: 1, data: d.metrics.map((m) => ({
        label: `'${m.year.slice(2)}`, value: se.values[m.year] || 0,
        href: link('history', { channel: se.channel_id, from: `${m.year}-01-01`, to: `${m.year}-12-31` }), tip: `${m.year}年\n${fmt(se.values[m.year] || 0)}回` })) }));
      return h('div', { class: 'card' }, h('div', { class: 'ttl' }, h('a', { class: 'link', href: link(`channels/${se.channel_id}`) }, se.name)),
        h('div', { class: 'faint', style: { marginBottom: '6px' } }, `通算 ${fmt(se.total)}回`), el);
    });
    return h('div', { class: 'stack' },
      card('年ごとの視聴スタイル', '年ごとの指標。年をクリックするとその年の履歴へ。', h('div', { class: 'scroll-x' }, h('table', { class: 't' },
        h('thead', null, h('tr', null, ['年', '視聴回数', '視聴した日', '1日あたり', 'ユニーク動画', 'ユニークチャンネル', '同じ動画を見る率', '深夜(0〜5時)', '週末', 'Music', '最多の時間帯'].map((t) => h('th', null, t)))),
        h('tbody', null, d.metrics.map((m) => h('tr', null, h('td', null, h('a', { class: 'link accent', href: link('history', { from: `${m.year}-01-01`, to: `${m.year}-12-31` }) }, m.year)),
          h('td', null, fmt(m.views)), h('td', null, fmt(m.active_days)), h('td', null, m.per_active_day), h('td', null, fmt(m.unique_videos)), h('td', null, fmt(m.unique_channels)),
          h('td', null, `${m.repeat_ratio}回/本`), h('td', null, pct(m.night_share)), h('td', null, pct(m.weekend_share)), h('td', null, pct(m.music_share)), h('td', null, hour(m)))))))),
      h('div', null, h('h2', { style: { fontSize: '17px', margin: '4px 0 4px' } }, '各年に人気だったチャンネルの推移'),
        h('p', { class: 'muted', style: { margin: '0 0 12px' } }, '各年の上位2チャンネルについて、年ごとの視聴回数を並べました(グラフごとに縦軸の最大値は異なります)。好みが移り変わる様子が見えます。'),
        h('div', { class: 'wrap-grid', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))' } }, small)));
  });
}
