import { h, icon, link } from './util.js';
import * as api from './api.js';
import { initTooltips } from './charts.js';
import { emptyState, errorBox, skeleton, toast } from './components.js';
import { importCard } from './import-card.js';

const ROUTES = [
  ['dashboard', 'ダッシュボード', 'dashboard', () => import('./pages/dashboard.js')],
  ['history', '視聴履歴', 'history', () => import('./pages/history.js')],
  ['calendar', 'カレンダー', 'calendar', () => import('./pages/calendar.js')],
  ['channels', 'チャンネル分析', 'channels', () => import('./pages/channels.js')],
  ['videos', '動画ランキング', 'videos', () => import('./pages/videos.js')],
  ['memories', '思い出', 'memories', () => import('./pages/memories.js')],
  ['settings', '設定', 'settings', () => import('./pages/settings.js')],
];

const main = document.getElementById('main');
const sidebar = document.getElementById('sidebar');
let meta = null;
let token = 0;
let engine = null; // 起動済みエンジン(Promise)
let current = location.hash;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const segments = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { segments, params: Object.fromEntries(new URLSearchParams(query)) };
}

/** 画面を再描画せずに URL だけ更新する(検索入力・ページ送りなど)。 */
export function setUrl(path, params, { push = false } = {}) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '' && v !== false) u.set(k, String(v));
  const q = u.toString();
  const hash = `#/${path}${q ? `?${q}` : ''}`;
  current = hash;
  history[push ? 'pushState' : 'replaceState'](null, '', hash);
}

export async function reloadMeta() {
  engine ||= api.start();
  await engine;
  meta = await api.get('/meta', null, { cache: false });
  api.setVersion(meta.version);
  return meta;
}

function theme() { return localStorage.getItem('yt-theme') || 'system'; }
function applyTheme(t) {
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  try { localStorage.setItem('yt-theme', t); } catch { /* ignore */ }
}
export function setTheme(t) { applyTheme(t); renderSidebar(); }

function renderSidebar() {
  const name = parseHash().segments[0] || 'dashboard';
  const t = theme();
  const next = { system: 'light', light: 'dark', dark: 'system' }[t];
  const label = { system: 'システム設定に合わせる', light: 'ライト', dark: 'ダーク' }[t];
  sidebar.replaceChildren(
    h('div', { class: 'brand' }, h('div', { class: 'brand-mark' }, icon('history', 18)), '視聴履歴アーカイブ'),
    h('nav', { class: 'nav' }, ROUTES.map(([key, text, ic]) =>
      h('a', { href: link(key), 'aria-current': key === name ? 'page' : null, onclick: () => document.body.classList.remove('nav-open') }, icon(ic), text))),
    h('div', { class: 'side-foot' },
      h('button', { class: 'btn', type: 'button', title: 'テーマを切り替え', onclick: () => { applyTheme(next); renderSidebar(); } },
        icon(t === 'dark' ? 'moon' : t === 'light' ? 'sun' : 'auto', 16), `テーマ: ${label}`),
      meta && meta.has_data && !meta.persistent ? h('div', { class: 'notice', role: 'alert' }, meta.storage_note || 'このタブを閉じるとデータは消えます。') : null,
      h('div', { class: 'privacy-pill' }, icon('lock', 14), h('span', null, 'データはこのブラウザの中だけで処理・保存され、外部には送信されません。'))));
}

async function render() {
  const my = ++token;
  const { segments, params } = parseHash();
  const name = segments[0] || 'dashboard';
  const route = ROUTES.find((r) => r[0] === name) || ROUTES[0];
  renderSidebar();
  document.title = `${route[1]} - 視聴履歴アーカイブ`;
  main.replaceChildren(h('div', { class: 'topbar' }, h('button', { class: 'btn', 'aria-label': 'メニューを開く', onclick: () => document.body.classList.add('nav-open') }, icon('menu')), h('strong', null, route[1])),
    skeleton(5, 22));
  try {
    if (!meta) await reloadMeta();  // 初回: Worker を起動し、ブラウザ内 DB を開く
    const root = h('div', { class: 'page' });
    const ctx = { meta, segments: segments.slice(1), params, alive: () => my === token, setUrl, reloadMeta, route: name };
    if (!meta.has_data && name !== 'settings') {
      main.replaceChildren(h('div', { class: 'topbar' }, h('button', { class: 'btn', 'aria-label': 'メニューを開く', onclick: () => document.body.classList.add('nav-open') }, icon('menu'))),
        h('div', { class: 'welcome stack' },
          h('div', null, h('h1', null, 'YouTube 視聴履歴を振り返ろう'), h('p', null, 'Google Takeout でエクスポートした視聴履歴を読み込むと、ダッシュボード・カレンダー・「N年前の今日」などで過去の自分の視聴を振り返れます。')),
          h('ul', { class: 'features' }, ['📊 年・月・日別の推移とヒートマップ', '🔎 日本語の部分一致検索', '🗓 N年前の今日・ランダムな1日', '🔁 繰り返し視聴・久々の再会'].map((t) => h('li', null, t))),
          h('div', { class: 'card' }, importCard(ctx, { onDone: () => render() }))));
      return;
    }
    const mod = await route[3]();
    await mod.default(root, ctx);
    if (my !== token) return;
    main.replaceChildren(h('div', { class: 'topbar' }, h('button', { class: 'btn', 'aria-label': 'メニューを開く', onclick: () => document.body.classList.add('nav-open') }, icon('menu')), h('strong', null, route[1])), root);
    if (!params.keep) window.scrollTo(0, 0);
  } catch (err) {
    if (my === token) main.replaceChildren(errorBox(err));
  }
}

function onNav() {
  if (location.hash === current) return;
  current = location.hash;
  render();
}
window.addEventListener('hashchange', onNav);
window.addEventListener('popstate', onNav);
document.getElementById('scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.body.classList.remove('nav-open'); });

initTooltips();
if (!location.hash) { current = '#/dashboard'; history.replaceState(null, '', '#/dashboard'); }
render();
export { toast };
