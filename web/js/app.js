import { t, getLang, guessedLang, hasStoredLang, setLang as setLangRaw } from './i18n.js';
import { h, icon, link } from './util.js';
import * as api from './api.js';
import { initTooltips } from './charts.js';
import { emptyState, errorBox, skeleton, storageNoteText, toast } from './components.js';
import { importCard } from './import-card.js';
import { startTour, waitFor, closeTour } from './tour.js';
import { dashboardSteps, welcomeSteps } from './tour-steps.js';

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
function applyTheme(v) {
  if (v === 'light' || v === 'dark') document.documentElement.dataset.theme = v; else delete document.documentElement.dataset.theme;
  try { localStorage.setItem('yt-theme', v); } catch { /* ignore */ }
}
export function setTheme(v) { applyTheme(v); renderSidebar(); }
/** 表示言語を切り替えて、画面全体を描き直す。 */
export function setLanguage(l) { setLangRaw(l); renderSidebar(); render(); }

function renderSidebar() {
  const name = parseHash().segments[0] || 'dashboard';
  const th = theme();
  const next = { system: 'light', light: 'dark', dark: 'system' }[th];
  const label = { system: t('システム設定に合わせる'), light: t('ライト'), dark: t('ダーク') }[th];
  sidebar.replaceChildren(
    h('div', { class: 'brand' }, h('div', { class: 'brand-mark' }, icon('history', 18)), t('視聴履歴アーカイブ')),
    h('nav', { class: 'nav' }, ROUTES.map(([key, text, ic]) =>
      h('a', { href: link(key), dataset: key === 'memories' ? { tour: 'nav-memories' } : null, 'aria-current': key === name ? 'page' : null, onclick: () => document.body.classList.remove('nav-open') }, icon(ic), t(text)))),
    h('div', { class: 'side-foot' },
      h('button', { class: 'btn guide-btn', type: 'button', onclick: replayGuide }, t('❓ 使い方ガイド')),
      h('button', { class: 'btn', type: 'button', title: 'Language / 言語', 'aria-label': 'Language / 言語', onclick: () => setLanguage(getLang() === 'ja' ? 'en' : 'ja') }, '🌐 ', getLang() === 'ja' ? 'English' : '日本語'),
      h('button', { class: 'btn', type: 'button', title: t('テーマを切り替え'), onclick: () => { applyTheme(next); renderSidebar(); } },
        icon(th === 'dark' ? 'moon' : th === 'light' ? 'sun' : 'auto', 16), t('テーマ: {0}', [label])),
      meta && meta.has_data && !meta.persistent ? h('div', { class: 'notice', role: 'alert' }, storageNoteText(meta.storage_note)) : null,
      h('div', { class: 'privacy-pill' }, icon('lock', 14), h('span', null, t('視聴履歴のデータは、このブラウザの中だけで処理・保存され、外部には送信されません。')))));
}

/** 最初の訪問だけ出す言語選択画面。文言は両言語を併記する(まだどちらも選ばれていないため)。 */
function langGate(onPick) {
  const pick = (l) => { setLangRaw(l); onPick(); };
  const guess = guessedLang();
  const choice = (l, big, small) => {
    const b = h('button', { class: 'lang-choice', type: 'button', lang: l, onclick: () => pick(l) }, h('span', { class: 'lang-big' }, big), h('span', { class: 'lang-small' }, small));
    if (l === guess) setTimeout(() => b.focus(), 0);
    return b;
  };
  return h('div', { class: 'lang-gate-card' },
    h('div', { class: 'brand-mark big', 'aria-hidden': 'true' }, icon('history', 30)),
    h('h1', null, 'Choose your language', h('br'), h('span', { class: 'lang-ja' }, '言語を選んでください')),
    h('div', { class: 'lang-choices' }, choice('ja', '日本語', '日本語で使う'), choice('en', 'English', 'Use in English')),
    h('p', { class: 'muted' }, 'You can change this later with the 🌐 button in the menu.', h('br'), 'あとから、メニューの 🌐 ボタンで変更できます。'));
}

/** 「使い方ガイド」ボタン: 取り込み前なら取り込みの案内、取り込み後ならダッシュボードの案内を、もう一度見せる。 */
function replayGuide() {
  document.body.classList.remove('nav-open');
  if (!meta || !meta.has_data) { startTour('welcome', welcomeSteps(), { force: true }); return; }
  if ((parseHash().segments[0] || 'dashboard') === 'dashboard') { startTour('dashboard', dashboardSteps(), { force: true }); return; }
  try { sessionStorage.setItem('yt-force-tour', 'dashboard'); } catch { /* */ }
  location.hash = '#/dashboard';
}

async function render() {
  closeTour();
  const my = ++token;
  const { segments, params } = parseHash();
  const name = segments[0] || 'dashboard';
  const route = ROUTES.find((r) => r[0] === name) || ROUTES[0];
  renderSidebar();
  document.querySelector('.skip').textContent = t('本文へ移動');
  sidebar.setAttribute('aria-label', t('メインナビゲーション'));
  document.title = t('{0} - 視聴履歴アーカイブ', [t(route[1])]);
  main.replaceChildren(h('div', { class: 'topbar' }, h('button', { class: 'btn', 'aria-label': t('メニューを開く'), onclick: () => document.body.classList.add('nav-open') }, icon('menu')), h('strong', null, t(route[1]))),
    skeleton(5, 22));
  try {
    if (!meta) await reloadMeta();  // 初回: Worker を起動し、ブラウザ内 DB を開く
    if (!hasStoredLang() && !meta.has_data) { // 最初の訪問: まず言語を選んでもらう(選ぶと保存され、以後は出ない)
      document.body.classList.add('lang-gate');
      main.replaceChildren(langGate(() => { document.body.classList.remove('lang-gate'); render(); }));
      return;
    }
    document.body.classList.remove('lang-gate');
    const root = h('div', { class: 'page' });
    const ctx = { meta, segments: segments.slice(1), params, alive: () => my === token, setUrl, reloadMeta, route: name };
    if (!meta.has_data && name !== 'settings') {
      main.replaceChildren(h('div', { class: 'topbar' }, h('button', { class: 'btn', 'aria-label': t('メニューを開く'), onclick: () => document.body.classList.add('nav-open') }, icon('menu'))),
        h('div', { class: 'welcome stack' },
          h('div', null, h('h1', null, t('YouTube 視聴履歴を振り返ろう')), h('p', null, t('Google Takeout でエクスポートした視聴履歴を読み込むと、ダッシュボード・カレンダー・「N年前の今日」などで過去の自分の視聴を振り返れます。'))),
          h('ul', { class: 'features' }, [t('📊 年・月・日別の推移とヒートマップ'), t('🔎 日本語の部分一致検索'), t('🗓 N年前の今日・ランダムな1日'), t('🔁 繰り返し視聴・久々の再会')].map((t) => h('li', null, t))),
          h('div', { class: 'card' }, importCard(ctx, { onDone: () => render() }))));
      waitFor(() => document.querySelector('[data-tour="dropzone"]'), 4000).then((ok) => { if (ok && my === token) startTour('welcome', welcomeSteps()); });
      return;
    }
    const mod = await route[3]();
    await mod.default(root, ctx);
    if (my !== token) return;
    main.replaceChildren(h('div', { class: 'topbar' }, h('button', { class: 'btn', 'aria-label': t('メニューを開く'), onclick: () => document.body.classList.add('nav-open') }, icon('menu')), h('strong', null, t(route[1]))), root);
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
