import { h, fmt, link, dateJa, WEEKDAYS, pad, lastDayOfMonth } from '../util.js';
import * as api from '../api.js';
import { card, emptyState, historyList, pageHead, section } from '../components.js';

export default function calendar(root, ctx) {
  const { meta } = ctx;
  const start = ctx.params.month || (meta.range.last_date || meta.today).slice(0, 7);
  const st = { month: start, day: ctx.params.day || '' };
  const calBox = h('div'), dayBox = h('div');
  const shift = (n) => { const [y, m] = st.month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };
  const go = (month, day = '') => { st.month = month; st.day = day; ctx.setUrl('calendar', { month, day }, { push: true }); drawCal(); drawDay(); };

  function drawCal() {
    section(calBox, ctx, async () => {
      const d = await api.get('/calendar', { month: st.month });
      const [y, m] = st.month.split('-').map(Number);
      const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
      const days = lastDayOfMonth(y, m);
      const lv = (n) => (n <= 0 ? 0 : Math.min(4, 1 + Math.floor(Math.sqrt(n / Math.max(1, d.max)) * 3.999)));
      const grid = h('div', { class: 'cal', role: 'grid', 'aria-label': `${y}年${m}月` }, WEEKDAYS.map((w) => h('div', { class: 'dow' }, w)));
      for (let i = 0; i < first; i++) grid.append(h('div', { class: 'day out' }));
      for (let dd = 1; dd <= days; dd++) {
        const iso = `${st.month}-${pad(dd)}`; const n = d.days[iso] || 0;
        grid.append(h('button', { class: `day l${lv(n)}${st.day === iso ? ' sel' : ''}`, type: 'button', 'aria-label': `${iso} ${n}回`, 'aria-pressed': String(st.day === iso), onclick: () => go(st.month, iso) },
          h('span', { class: 'd' }, String(dd)), h('span', { class: 'n' }, n ? `${fmt(n)}` : '')));
      }
      const years = []; if (d.min_month) for (let yy = +d.max_month.slice(0, 4); yy >= +d.min_month.slice(0, 4); yy--) years.push(yy);
      const selY = h('select', { 'aria-label': '年', onchange: (e) => go(`${e.target.value}-${pad(m)}`) }, years.map((yy) => h('option', { value: yy, selected: yy === y }, `${yy}年`)));
      const selM = h('select', { 'aria-label': '月', onchange: (e) => go(`${y}-${pad(e.target.value)}`) }, Array.from({ length: 12 }, (_, i) => h('option', { value: i + 1, selected: i + 1 === m }, `${i + 1}月`)));
      return h('div', null,
        h('div', { class: 'row', style: { marginBottom: '12px' } },
          h('button', { class: 'btn', disabled: !!d.min_month && st.month <= d.min_month, onclick: () => go(shift(-1)) }, '‹'), selY, selM,
          h('button', { class: 'btn', disabled: !!d.max_month && st.month >= d.max_month, onclick: () => go(shift(1)) }, '›'), h('span', { class: 'spacer' }),
          h('span', { class: 'muted' }, `${fmt(d.total)}回 ・ ${d.active_days}日視聴`),
          h('a', { class: 'btn sm', href: link('history', { from: `${st.month}-01`, to: `${st.month}-${pad(days)}` }) }, 'この月の履歴')),
        d.total ? grid : h('div', null, grid, emptyState('この月の記録はありません')));
    });
  }

  function drawDay() {
    if (!st.day) { dayBox.replaceChildren(); return; }
    section(dayBox, ctx, async () => {
      const d = await api.get('/history', { from: st.day, to: st.day, order: 'asc', page_size: 200 });
      return card(dateJa(st.day), `${fmt(d.total)}件${d.total > 200 ? '(先頭200件を表示)' : ''}`,
        d.total ? historyList(d.items, meta) : emptyState('この日の記録はありません'),
        h('a', { class: 'btn sm', href: link('history', { from: st.day, to: st.day }) }, '履歴ページで開く'));
    });
  }

  root.append(pageHead('カレンダー', '日付をクリックすると、その日に見た動画を確認できます。'), card(null, null, calBox), h('div', { style: { height: '16px' } }), dayBox);
  drawCal(); drawDay();
}
