import { t, weekdays, yearMonth } from '../i18n.js';
import { startTour, waitFor } from '../tour.js';
import { dashboardSteps } from '../tour-steps.js';
import { h, fmt, dateFmt, link, pad, lastDayOfMonth, extLink, icon, OPEN_END } from '../util.js';
import * as api from '../api.js';
import { barChart, mountChart, yearHeatmap, weekdayHourMatrix } from '../charts.js';
import { card, kpi, pageHead, periodBar, section, seg, rankList, emptyState } from '../components.js';

const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export default function dashboard(root, ctx) {
  const { meta } = ctx;
  const st = { from: ctx.params.from || '', to: ctx.params.to || '', gran: ctx.params.g || 'month', dayEnd: null, hmYear: null };
  const period = h('div');
  const kpis = h('div');
  const tsBox = h('div', { dataset: { tour: 'timeseries' } }), whBox = h('div'), hmBox = h('div'), rankV = h('div'), rankC = h('div');
  const q = () => ({ from: st.from, to: st.to });
  const histLink = (p) => link('history', { ...p });

  const sync = () => ctx.setUrl('dashboard', { ...q(), g: st.gran });
  const drawPeriod = () => period.replaceChildren(periodBar(meta, st, ({ from, to }) => {
    st.from = from; st.to = to; st.dayEnd = null; sync(); drawPeriod(); loadAll();
  }));

  root.append(
    pageHead(t('ダッシュボード'), t('視聴履歴の全体像。グラフをクリックすると該当期間の視聴履歴に移動します。'),
      h('a', { class: 'btn', href: link('share'), dataset: { tour: 'share' } }, icon('share', 16), t('シェア画像を作る'))),
    h('div', { dataset: { tour: 'period' } }, card(null, null, period)), h('div', { style: { height: '16px' } }),
    kpis, h('div', { style: { height: '16px' } }),
    h('div', { class: 'stack' }, tsBox, whBox, hmBox, h('div', { class: 'grid g2' }, rankV, rankC)));

  function loadKpis() {
    return section(kpis, ctx, async () => {
      const d = await api.get('/dashboard/summary', q());
      return h('div', { class: 'grid g-kpi' },
        kpi(t('累計視聴回数'), fmt(d.total_views), t('視聴した日: {0}日 / 1日平均 {1}回', [fmt(d.active_days), d.avg_per_active_day])),
        kpi(t('視聴したユニーク動画'), fmt(d.unique_videos)),
        kpi(t('視聴したユニークチャンネル'), fmt(d.unique_channels)),
        kpi(t('最も古い視聴記録'), d.oldest ? dateFmt(d.oldest.local.slice(0, 10)) : '—', d.oldest ? `${d.oldest.local.slice(11, 16)} ${d.oldest.title || t('(タイトル不明)')}` : t('記録なし'), { small: true }),
        kpi(t('最も新しい視聴記録'), d.newest ? dateFmt(d.newest.local.slice(0, 10)) : '—', d.newest ? `${d.newest.local.slice(11, 16)} ${d.newest.title || t('(タイトル不明)')}` : t('記録なし'), { small: true }),
        kpi(t('最も多く見た日'), d.busiest_day ? t('{0}回視聴', [fmt(d.busiest_day.views)]) : '—', d.busiest_day ? dateFmt(d.busiest_day.date) : ''),
        kpi(t('総視聴時間'), t('表示できません'), t('元データ(Takeout)に視聴時間が含まれていないため、推測値は表示しません。'), { na: true }));
    });
  }

  function loadTimeseries() {
    const g = st.gran;
    const body = h('div');
    const holder = h('div');
    const right = h('div', { class: 'row' },
      g === 'day' ? [
        h('button', { class: 'btn sm', onclick: () => { st.dayEnd = addDays(st.dayEnd, -90); loadTimeseries(); } }, t('‹ 前の90日')),
        h('button', { class: 'btn sm', onclick: () => { st.dayEnd = addDays(st.dayEnd, 90); loadTimeseries(); } }, t('次の90日 ›'))] : null,
      seg([['year', t('年別')], ['month', t('月別')], ['day', t('日別')]], g, (v) => { st.gran = v; sync(); loadTimeseries(); }));
    tsBox.replaceChildren(card(t('視聴回数の推移'), g === 'day' ? t('90日間の日別') : g === 'month' ? t('月別') : t('年別'), body, right));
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
        return { label, value: p.views, href: histLink({ from, to }), tip: t('{0}\n{1}回', [g === 'day' ? dateFmt(p.key) : g === 'month' ? yearMonth(+p.key.slice(0, 4), +p.key.slice(5)) : t('{0}年', [p.key]), fmt(p.views)]) };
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
      mountChart(wk, barChart({ height: 150, labelEvery: 1, data: d.weekday.map((v, i) => ({ label: weekdays()[i], value: v, href: histLink({ ...q(), dow: i }), tip: t('{0}曜日\n{1}回 ({2}%)', [weekdays()[i], fmt(v), total ? ((v / total) * 100).toFixed(1) : 0]) })) }));
      mountChart(hr, barChart({ height: 150, labelEvery: 3, data: d.hour.map((v, i) => ({ label: `${i}`, value: v, href: histLink({ ...q(), hour: i }), tip: t('{0}時台\n{1}回 ({2}%)', [i, fmt(v), total ? ((v / total) * 100).toFixed(1) : 0]) })) }));
      mountChart(mx, weekdayHourMatrix({ matrix: d.matrix, hrefFor: (dow, hour) => histLink({ ...q(), dow, hour }) }));
      return h('div', { class: 'stack' },
        h('div', { class: 'grid g2' }, card(t('曜日別'), t('曜日ごとの視聴回数'), wk), card(t('時間帯別'), t('0〜23時台(表示タイムゾーン基準)'), hr)),
        card(t('曜日 × 時間帯'), t('濃いほど視聴が多い時間帯'), mx));
    });
  }

  function loadHeatmap() {
    const holder = h('div');
    hmBox.replaceChildren(card(t('視聴ヒートマップ'), t('1日あたりの視聴回数(期間フィルタとは独立して年単位で表示)'), holder));
    return section(holder, ctx, async () => {
      const d = await api.get('/dashboard/heatmap', { year: st.hmYear });
      st.hmYear = d.year;
      if (!d.year) return emptyState(t('データがありません'));
      const body = h('div');
      const tabs = seg(d.years.map((y) => [y, `${y}`]), d.year, (y) => { st.hmYear = y; loadHeatmap(); });
      const hm = h('div', { class: 'scroll-x' });
      mountChart(hm, yearHeatmap({ year: d.year, days: d.days, max: d.max, until: meta.today, hrefFor: (iso) => histLink({ from: iso, to: iso }) }));
      body.append(h('div', { class: 'row', style: { marginBottom: '10px' } }, tabs, h('span', { class: 'muted' }, t('{0}年: {1}回', [d.year, fmt(d.total)]))), hm,
        h('div', { class: 'legend' }, t('少ない'), ...[0, 1, 2, 3, 4].map((i) => h('i', { style: { background: `var(--heat-${i})` } })), t('多い')));
      return body;
    });
  }

  function loadRankings() {
    section(rankV, ctx, async () => {
      const d = await api.get('/rankings/videos', { ...q(), limit: 10 });
      const max = d.items[0]?.views || 1;
      return card(t('視聴回数が多い動画'), t('同じ動画を何度も見た回数'), d.items.length ? rankList(d.items.map((v) => ({
        title: extLink(v.url, v.title || t('タイトル不明(削除済みの動画)'), 'link'), meta: v.channel_name || '', right: t('{0}回', [fmt(v.views)]), ratio: v.views / max }))) : emptyState(t('この期間の記録はありません')),
      h('a', { class: 'link accent', href: link('videos', q()) }, t('すべて見る →')));
    });
    section(rankC, ctx, async () => {
      const d = await api.get('/rankings/channels', { ...q(), limit: 10 });
      const max = d.items[0]?.views || 1;
      return card(t('視聴回数が多いチャンネル'), null, d.items.length ? rankList(d.items.map((c) => ({
        title: h('a', { class: 'link', href: link(`channels/${c.channel_id}`) }, c.name), meta: t('{0}本の動画', [fmt(c.videos)]), right: t('{0}回', [fmt(c.views)]), ratio: c.views / max }))) : emptyState(t('この期間の記録はありません')),
      h('a', { class: 'link accent', href: link('channels', q()) }, t('すべて見る →')));
    });
  }

  function loadAll() { loadKpis(); loadTimeseries(); loadWeekdayHour(); loadHeatmap(); loadRankings(); }
  drawPeriod();
  loadAll();
  // 初回(または「使い方ガイド」ボタン)のみ、グラフの描画が終わってから案内を始める
  let force = false;
  try { force = sessionStorage.getItem('yt-force-tour') === 'dashboard'; sessionStorage.removeItem('yt-force-tour'); } catch { /* */ }
  waitFor(() => root.isConnected && root.querySelector('[data-tour="timeseries"] svg')).then((ok) => { if (ok && ctx.alive()) startTour('dashboard', dashboardSteps(), { force }); });
}
