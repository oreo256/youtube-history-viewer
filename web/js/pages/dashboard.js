import { h, fmt, dateJa, link, WEEKDAYS, pad, lastDayOfMonth, extLink, OPEN_END } from '../util.js';
import * as api from '../api.js';
import { barChart, mountChart, yearHeatmap, weekdayHourMatrix } from '../charts.js';
import { card, kpi, pageHead, periodBar, section, seg, rankList, emptyState } from '../components.js';

const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export default function dashboard(root, ctx) {
  const { meta } = ctx;
  const st = { from: ctx.params.from || '', to: ctx.params.to || '', gran: ctx.params.g || 'month', dayEnd: null, hmYear: null };
  const period = h('div');
  const kpis = h('div');
  const tsBox = h('div'), whBox = h('div'), hmBox = h('div'), rankV = h('div'), rankC = h('div');
  const q = () => ({ from: st.from, to: st.to });
  const histLink = (p) => link('history', { ...p });

  const sync = () => ctx.setUrl('dashboard', { ...q(), g: st.gran });
  const drawPeriod = () => period.replaceChildren(periodBar(meta, st, ({ from, to }) => {
    st.from = from; st.to = to; st.dayEnd = null; sync(); drawPeriod(); loadAll();
  }));

  root.append(
    pageHead('ダッシュボード', '視聴履歴の全体像。グラフをクリックすると該当期間の視聴履歴に移動します。'),
    card(null, null, period), h('div', { style: { height: '16px' } }),
    kpis, h('div', { style: { height: '16px' } }),
    h('div', { class: 'stack' }, tsBox, whBox, hmBox, h('div', { class: 'grid g2' }, rankV, rankC)));

  function loadKpis() {
    return section(kpis, ctx, async () => {
      const d = await api.get('/dashboard/summary', q());
      return h('div', { class: 'grid g-kpi' },
        kpi('累計視聴回数', fmt(d.total_views), `視聴した日: ${fmt(d.active_days)}日 / 1日平均 ${d.avg_per_active_day}回`),
        kpi('視聴したユニーク動画', fmt(d.unique_videos)),
        kpi('視聴したユニークチャンネル', fmt(d.unique_channels)),
        kpi('最も古い視聴記録', d.oldest ? dateJa(d.oldest.local.slice(0, 10)) : '—', d.oldest ? `${d.oldest.local.slice(11, 16)} ${d.oldest.title || '(タイトル不明)'}` : '記録なし', { small: true }),
        kpi('最も新しい視聴記録', d.newest ? dateJa(d.newest.local.slice(0, 10)) : '—', d.newest ? `${d.newest.local.slice(11, 16)} ${d.newest.title || '(タイトル不明)'}` : '記録なし', { small: true }),
        kpi('最も多く見た日', d.busiest_day ? `${fmt(d.busiest_day.views)}回` : '—', d.busiest_day ? dateJa(d.busiest_day.date) : ''),
        kpi('総視聴時間', '表示できません', '元データ(Takeout)に視聴時間が含まれていないため、推測値は表示しません。', { na: true }));
    });
  }

  function loadTimeseries() {
    const g = st.gran;
    const body = h('div');
    const holder = h('div');
    const right = h('div', { class: 'row' },
      g === 'day' ? [
        h('button', { class: 'btn sm', onclick: () => { st.dayEnd = addDays(st.dayEnd, -90); loadTimeseries(); } }, '‹ 前の90日'),
        h('button', { class: 'btn sm', onclick: () => { st.dayEnd = addDays(st.dayEnd, 90); loadTimeseries(); } }, '次の90日 ›')] : null,
      seg([['year', '年別'], ['month', '月別'], ['day', '日別']], g, (v) => { st.gran = v; sync(); loadTimeseries(); }));
    tsBox.replaceChildren(card('視聴回数の推移', g === 'day' ? '90日間の日別' : g === 'month' ? '月別' : '年別', body, right));
    body.append(holder);
    return section(holder, ctx, async () => {
      let params = q();
      if (g === 'day') {
        const last = st.to && st.to !== OPEN_END ? st.to : meta.range.last_date;
        if (!st.dayEnd) st.dayEnd = last;
        params = { from: addDays(st.dayEnd, -89), to: st.dayEnd };
      }
      const d = await api.get('/dashboard/timeseries', { granularity: g, ...params });
      const data = d.points.map((p) => {
        let from, to, label;
        if (g === 'year') { from = `${p.key}-01-01`; to = `${p.key}-12-31`; label = p.key; }
        else if (g === 'month') { const [y, m] = p.key.split('-').map(Number); from = `${p.key}-01`; to = `${p.key}-${pad(lastDayOfMonth(y, m))}`; label = `${String(y).slice(2)}/${pad(m)}`; }
        else { from = to = p.key; label = p.key.slice(5).replace('-', '/'); }
        return { label, value: p.views, href: histLink({ from, to }), tip: `${g === 'day' ? dateJa(p.key) : g === 'month' ? `${p.key.slice(0, 4)}年${+p.key.slice(5)}月` : `${p.key}年`}\n${fmt(p.views)}回` };
      });
      const el = h('div');
      mountChart(el, barChart({ data, height: 240 }));
      return el;
    });
  }

  function loadWeekdayHour() {
    return section(whBox, ctx, async () => {
      const d = await api.get('/dashboard/weekday-hour', q());
      const total = d.weekday.reduce((a, b) => a + b, 0);
      const wk = h('div'), hr = h('div'), mx = h('div');
      mountChart(wk, barChart({ height: 150, labelEvery: 1, data: d.weekday.map((v, i) => ({ label: WEEKDAYS[i], value: v, href: histLink({ ...q(), dow: i }), tip: `${WEEKDAYS[i]}曜日\n${fmt(v)}回 (${total ? ((v / total) * 100).toFixed(1) : 0}%)` })) }));
      mountChart(hr, barChart({ height: 150, labelEvery: 3, data: d.hour.map((v, i) => ({ label: `${i}`, value: v, href: histLink({ ...q(), hour: i }), tip: `${i}時台\n${fmt(v)}回 (${total ? ((v / total) * 100).toFixed(1) : 0}%)` })) }));
      mountChart(mx, weekdayHourMatrix({ matrix: d.matrix, hrefFor: (dow, hour) => histLink({ ...q(), dow, hour }) }));
      return h('div', { class: 'stack' },
        h('div', { class: 'grid g2' }, card('曜日別', '曜日ごとの視聴回数', wk), card('時間帯別', '0〜23時台(表示タイムゾーン基準)', hr)),
        card('曜日 × 時間帯', '濃いほど視聴が多い時間帯', mx));
    });
  }

  function loadHeatmap() {
    const holder = h('div');
    hmBox.replaceChildren(card('視聴ヒートマップ', '1日あたりの視聴回数(期間フィルタとは独立して年単位で表示)', holder));
    return section(holder, ctx, async () => {
      const d = await api.get('/dashboard/heatmap', { year: st.hmYear });
      st.hmYear = d.year;
      if (!d.year) return emptyState('データがありません');
      const body = h('div');
      const tabs = seg(d.years.map((y) => [y, `${y}`]), d.year, (y) => { st.hmYear = y; loadHeatmap(); });
      const hm = h('div', { class: 'scroll-x' });
      mountChart(hm, yearHeatmap({ year: d.year, days: d.days, max: d.max, until: meta.today, hrefFor: (iso) => histLink({ from: iso, to: iso }) }));
      body.append(h('div', { class: 'row', style: { marginBottom: '10px' } }, tabs, h('span', { class: 'muted' }, `${d.year}年: ${fmt(d.total)}回`)), hm,
        h('div', { class: 'legend' }, '少ない', ...[0, 1, 2, 3, 4].map((i) => h('i', { style: { background: `var(--heat-${i})` } })), '多い'));
      return body;
    });
  }

  function loadRankings() {
    section(rankV, ctx, async () => {
      const d = await api.get('/rankings/videos', { ...q(), limit: 10 });
      const max = d.items[0]?.views || 1;
      return card('視聴回数が多い動画', '同じ動画を何度も見た回数', d.items.length ? rankList(d.items.map((v) => ({
        title: extLink(v.url, v.title || 'タイトル不明(削除済みの動画)', 'link'), meta: v.channel_name || '', right: `${fmt(v.views)}回`, ratio: v.views / max }))) : emptyState('この期間の記録はありません'),
      h('a', { class: 'link accent', href: link('videos', q()) }, 'すべて見る →'));
    });
    section(rankC, ctx, async () => {
      const d = await api.get('/rankings/channels', { ...q(), limit: 10 });
      const max = d.items[0]?.views || 1;
      return card('視聴回数が多いチャンネル', null, d.items.length ? rankList(d.items.map((c) => ({
        title: h('a', { class: 'link', href: link(`channels/${c.channel_id}`) }, c.name), meta: `${fmt(c.videos)}本の動画`, right: `${fmt(c.views)}回`, ratio: c.views / max }))) : emptyState('この期間の記録はありません'),
      h('a', { class: 'link accent', href: link('channels', q()) }, 'すべて見る →'));
    });
  }

  function loadAll() { loadKpis(); loadTimeseries(); loadWeekdayHour(); loadHeatmap(); loadRankings(); }
  drawPeriod();
  loadAll();
}
