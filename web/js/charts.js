import { t, weekdays, getLang } from './i18n.js';
// 依存ライブラリなしの SVG チャート。色はすべて CSS 変数(ライト/ダーク対応)。
import { s, fmt, h } from './util.js';

const tooltip = () => document.getElementById('tooltip');

/** data-tip 属性を持つ要素にホバー/フォーカスでツールチップを表示(テキストのみ)。 */
export function initTooltips() {
  const tip = tooltip();
  const show = (el, x, y) => {
    tip.textContent = el.getAttribute('data-tip');
    tip.style.whiteSpace = 'pre-line';
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - r.width - 8, x + 12))}px`;
    tip.style.top = `${y + 18 + r.height > window.innerHeight ? y - r.height - 10 : y + 18}px`;
  };
  document.addEventListener('mousemove', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) show(el, e.clientX, e.clientY); else tip.hidden = true;
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) { const b = el.getBoundingClientRect(); show(el, b.left, b.top); }
  });
  document.addEventListener('focusout', () => { tip.hidden = true; });
  document.addEventListener('scroll', () => { tip.hidden = true; }, true);
}

/** 幅に応じて再描画するチャートを container に配置する。 */
export function mountChart(container, render) {
  container.classList.add('chart');
  let last = -1;
  const draw = () => {
    const w = Math.floor(container.clientWidth);
    if (w < 40 || w === last) return;
    last = w;
    container.replaceChildren(render(w));
  };
  let raf = 0;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });
  ro.observe(container);
  draw();
  return () => ro.disconnect();
}

function niceMax(v) {  // 4等分した目盛りが整数になる上限値
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const f of [1, 2, 4, 8, 10]) if (f * p >= v) return f * p;
  return 10 * p;
}
const compact = (n) => {
  if (getLang() === 'en') return n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(n % 1000 ? 1 : 0)}k` : String(n);
  return n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万` : n >= 1000 ? `${(n / 1000).toFixed(n % 1000 ? 1 : 0)}k` : String(n);
};

function roundedTop(x, y, w, hgt, r) {
  r = Math.max(0, Math.min(r, w / 2, hgt));
  return `M${x},${y + hgt}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hgt}Z`;
}

/**
 * 棒グラフ。d = {key,label,value,href?,tip}
 * 2px 以上の隙間・上端4px丸め・y軸は0起点。各バーにホバー用の広いヒット領域を持つ。
 */
export function barChart({ data, height = 220, labelEvery, cls = 'bar' }) {
  return (w) => {
    const m = { l: 40, r: 6, t: 10, b: 24 };
    const iw = w - m.l - m.r, ih = height - m.t - m.b;
    const svg = s('svg', { viewBox: `0 0 ${w} ${height}`, width: w, height, role: 'img' });
    if (!data.length) {
      svg.append(s('text', { x: w / 2, y: height / 2, 'text-anchor': 'middle', text: t('データがありません') }));
      return svg;
    }
    const max = niceMax(Math.max(...data.map((d) => d.value)));
    for (let i = 0; i <= 4; i++) {
      const y = m.t + ih - (ih * i) / 4;
      svg.append(s('line', { class: i ? 'grid-line' : 'axis-line', x1: m.l, x2: w - m.r, y1: y, y2: y }));
      svg.append(s('text', { x: m.l - 6, y: y + 4, 'text-anchor': 'end', text: compact((max * i) / 4) }));
    }
    const step = iw / data.length;
    const bw = Math.max(1, Math.min(step - (step > 6 ? 2 : 0.5), 40));
    const every = labelEvery || Math.max(1, Math.ceil(46 / step));
    data.forEach((d, i) => {
      const x = m.l + i * step + (step - bw) / 2;
      const bh = (d.value / max) * ih;
      const g = s('a', { href: d.href, 'data-tip': d.tip || t('{0}: {1}回', [d.label, fmt(d.value)]), 'aria-label': d.tip || `${d.label} ${d.value}`, tabindex: d.href ? 0 : -1 });
      g.append(s('rect', { class: 'hit', x: m.l + i * step, y: m.t, width: step, height: ih }));
      if (d.value > 0) g.append(s('path', { class: cls, d: roundedTop(x, m.t + ih - bh, bw, bh, 4) }));
      svg.append(g);
      if (i % every === 0) svg.append(s('text', { x: x + bw / 2, y: height - 6, 'text-anchor': 'middle', text: d.label }));
    });
    return svg;
  };
}

/** 年間ヒートマップ(GitHub Contributions 風)。 */
export function yearHeatmap({ year, days, max, until, hrefFor }) {
  return (w) => {
    const cell = 13, gap = 3, left = 26, top = 18;
    const start = new Date(Date.UTC(year, 0, 1));
    const offset = start.getUTCDay();
    const total = (Date.UTC(year + 1, 0, 1) - start.getTime()) / 86400000;
    const cols = Math.ceil((offset + total) / 7);
    const width = left + cols * (cell + gap);
    const svg = s('svg', { viewBox: `0 0 ${width} ${top + 7 * (cell + gap)}`, width, height: top + 7 * (cell + gap), role: 'img', 'aria-label': t('{0}年の視聴ヒートマップ', [year]) });
    const vals = Object.values(days).filter((v) => v > 0).sort((a, b) => a - b);
    const q = (p) => vals[Math.min(vals.length - 1, Math.floor(vals.length * p))] || 0;
    const t1 = q(0.25), t2 = q(0.5), t3 = q(0.75);
    const level = (v) => (v <= 0 ? 0 : v <= t1 ? 1 : v <= t2 ? 2 : v <= t3 ? 3 : 4);
    [1, 3, 5].forEach((d) => svg.append(s('text', { x: 0, y: top + d * (cell + gap) + cell - 2, text: weekdays()[d] })));
    let lastMonth = -1;
    for (let i = 0; i < total; i++) {
      const dt = new Date(Date.UTC(year, 0, 1 + i));
      const iso = dt.toISOString().slice(0, 10);
      if (until && iso > until) break;
      const col = Math.floor((offset + i) / 7), row = (offset + i) % 7;
      const x = left + col * (cell + gap), y = top + row * (cell + gap);
      if (dt.getUTCMonth() !== lastMonth && row < 7 && (dt.getUTCDate() <= 7)) {
        lastMonth = dt.getUTCMonth();
        svg.append(s('text', { x, y: 11, text: t('{0}月', [lastMonth + 1]) }));
      }
      const v = days[iso] || 0;
      const a = s('a', { href: hrefFor(iso), 'data-tip': t('{0}({1}): {2}回', [iso, weekdays()[dt.getUTCDay()], fmt(v)]), 'aria-label': t('{0} {1}回', [iso, v]) });
      a.append(s('rect', { class: `cell lv${level(v)}`, x, y, width: cell, height: cell, rx: 3 }));
      svg.append(a);
    }
    return svg;
  };
}

/** 曜日×時間帯のヒートマップ。 */
export function weekdayHourMatrix({ matrix, hrefFor }) {
  return (w) => {
    const left = 24, top = 16;
    const cw = Math.max(10, (w - left) / 24), ch = 20;
    const svg = s('svg', { viewBox: `0 0 ${w} ${top + 7 * ch}`, width: w, height: top + 7 * ch, role: 'img', 'aria-label': t('曜日と時間帯の視聴回数') });
    const max = Math.max(1, ...matrix.flat());
    for (let hr = 0; hr < 24; hr += 3) svg.append(s('text', { x: left + hr * cw + cw / 2, y: 10, 'text-anchor': 'middle', text: `${hr}` }));
    matrix.forEach((row, d) => {
      svg.append(s('text', { x: 0, y: top + d * ch + 14, text: weekdays()[d] }));
      row.forEach((v, hr) => {
        const lv = v <= 0 ? 0 : Math.min(4, 1 + Math.floor((v / max) * 3.999));
        const a = s('a', { href: hrefFor(d, hr), 'data-tip': t('{0}曜 {1}時台: {2}回', [weekdays()[d], hr, fmt(v)]), 'aria-label': t('{0}曜 {1}時 {2}回', [weekdays()[d], hr, v]) });
        a.append(s('rect', { class: `cell lv${lv}`, x: left + hr * cw + 1, y: top + d * ch + 1, width: cw - 2, height: ch - 2, rx: 3 }));
        svg.append(a);
      });
    });
    return svg;
  };
}
