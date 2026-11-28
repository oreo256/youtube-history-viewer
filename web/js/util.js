import { getLang, locale, monthName, weekdays } from './i18n.js';
// DOM 構築ヘルパー。外部由来の文字列は必ず textContent / setAttribute 経由で扱い、innerHTML は使わない(XSS 対策)。
const SVG_NS = 'http://www.w3.org/2000/svg';

function applyAttrs(el, attrs) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'href') {
      // 許可するのはアプリ内ハッシュと https のみ(javascript: 等を排除)
      if (typeof v === 'string' && (v.startsWith('#') || v.startsWith('https://'))) el.setAttribute('href', v);
    } else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') {
      if (k === 'value') el.value = v; else el[k] = !!v;
    } else el.setAttribute(k, v === true ? '' : String(v));
  }
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  applyAttrs(el, attrs);
  append(el, children);
  return el;
}
export function s(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'href') { if (typeof v === 'string' && v.startsWith('#')) el.setAttribute('href', v); }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}

/** 外部の YouTube へのリンク(新しいタブ・リファラなし)。url が無ければ通常テキスト。 */
export function extLink(url, text, cls = 'link') {
  if (typeof url === 'string' && url.startsWith('https://')) {
    return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: cls, title: 'YouTube で開く' }, text);
  }
  return h('span', { class: cls }, text);
}

/** 開始日/終了日のどちらか片方だけ指定されたときの補完値 */
export const OPEN_START = '1970-01-01';
export const OPEN_END = '2999-12-31';
export const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString(locale()));
export const pct = (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);

/** 日付の表示: ja '2025年7月19日(土)' / en 'Sat, Jul 19, 2025' */
export function dateFmt(d) {
  if (!d) return '—';
  const [y, m, dd] = d.split('-').map(Number);
  const wd = weekdays()[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()];
  return getLang() === 'en' ? `${wd}, ${monthName(m)} ${dd}, ${y}` : `${y}年${m}月${dd}日(${wd})`;
}
export const dtFmt = (local) => (local ? `${dateFmt(local.slice(0, 10))} ${local.slice(11, 16)}` : '—');

export function lastDayOfMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
export const pad = (n) => String(n).padStart(2, '0');

export function debounce(fn, ms = 300) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function toQuery(params) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v == null || v === '' || v === false) continue;
    u.set(k, String(v));
  }
  const q = u.toString();
  return q ? `?${q}` : '';
}
/** アプリ内リンク用ハッシュ: link('history', {from:'2025-01-01'}) -> '#/history?from=2025-01-01' */
export const link = (path, params) => `#/${path}${toQuery(params)}`;

const ICONS = {
  dashboard: 'M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z',
  history: 'M13 3a9 9 0 1 0 9 9h-2a7 7 0 1 1-7-7V3zm-1 5v5l4 2 .8-1.4-3.3-1.7V8z',
  calendar: 'M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V9h14zM7 11h4v4H7z',
  channels: 'M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zm5 3v8l7-4zM7 2l3 3H7zm7 0h3l-3 3h-3z',
  videos: 'M3 17h4V7H3zm7 0h4V3h-4zm7 0h4v-7h-4zM3 21h18v-2H3z',
  memories: 'M12 21s-7.5-4.6-9.5-9.3C1.2 8.4 3.3 5 6.6 5c2 0 3.5 1.1 5.4 3 1.9-1.9 3.4-3 5.4-3 3.3 0 5.4 3.4 4.1 6.7C19.5 16.4 12 21 12 21z',
  share: 'M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z',
  settings: 'M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1L11 21h4l.4-2.9c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
  search: 'M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 14 15.5l.3.3v.8l5 5 1.5-1.5zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z',
  lock: 'M18 8h-1V6a5 5 0 0 0-10 0v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zM9 6a3 3 0 0 1 6 0v2H9z',
  menu: 'M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z',
  moon: 'M12.3 3a9 9 0 1 0 8.7 11.6A7 7 0 0 1 12.3 3z',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11 1h2v3h-2zm0 19h2v3h-2zM1 11h3v2H1zm19 0h3v2h-3zM4.2 5.6l1.4-1.4 2.1 2.1-1.4 1.4zm12.1 12.1 1.4-1.4 2.1 2.1-1.4 1.4zM5.6 19.8l-1.4-1.4 2.1-2.1 1.4 1.4zM17.7 7.7l-1.4-1.4 2.1-2.1 1.4 1.4z',
  auto: 'M12 2a10 10 0 1 0 0 20zm0 2v16a8 8 0 0 1 0-16z',
  open: 'M14 3v2h3.6l-9.8 9.8 1.4 1.4L19 6.4V10h2V3zM5 5h6v2H5v12h12v-6h2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
};
export function icon(name, size = 20) {
  return s('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'currentColor', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] || '' }));
}
