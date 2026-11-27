// 初回の使い方ガイド: 画面の一部分だけを明るく残し、「1 / 3」のようにステップ表示で案内する。
import { h } from './util.js';
import { t } from './i18n.js';

const KEY = (name) => `yt-tour-${name}`;
export const tourSeen = (name) => { try { return localStorage.getItem(KEY(name)) === '1'; } catch { return false; } };
const markSeen = (name) => { try { localStorage.setItem(KEY(name), '1'); } catch { /* */ } };

let active = null;

/** 条件が満たされるまで(最大 timeout ミリ秒)待つ。 */
export function waitFor(cond, timeout = 8000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => { const v = cond(); if (v) resolve(v); else if (Date.now() - t0 > timeout) resolve(null); else setTimeout(tick, 150); };
    tick();
  });
}

// 画面外に隠れている要素(スマホで折りたたまれた左メニューなど)は「表示中」とみなさない
const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth; };

/**
 * steps: [{ target: () => Element | null, title, body }]  (表示できない対象のステップは飛ばす)
 * name: 完了/スキップしたら「見た」と記録するキー(再表示しない)
 */
export function startTour(name, steps, { force = false } = {}) {
  if (active) active.close(false);
  if (!force && tourSeen(name)) return null;
  const list = steps.map((s) => ({ ...s, el: s.target() })).filter((s) => visible(s.el));
  if (!list.length) return null;

  let i = 0;
  const block = h('div', { class: 'tour-block' });
  const hole = h('div', { class: 'tour-hole' });
  const badge = h('span', { class: 'tour-badge' });
  const title = h('h3');
  const body = h('p');
  const count = h('span', { class: 'tour-count' });
  const skip = h('button', { class: 'btn ghost sm', type: 'button' }, t('スキップ'));
  const back = h('button', { class: 'btn sm', type: 'button' }, t('戻る'));
  const next = h('button', { class: 'btn primary sm', type: 'button' });
  const pop = h('div', { class: 'tour-pop', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('使い方ガイド') },
    h('div', { class: 'tour-head' }, badge, title), body, h('div', { class: 'tour-foot' }, count, h('span', { class: 'spacer' }), skip, back, next));
  const root = h('div', { class: 'tour', id: 'tour' }, block, hole, pop);

  function place() {
    const s = list[i];
    const r = s.el.getBoundingClientRect();
    const pad = 6;
    Object.assign(hole.style, { top: `${r.top - pad}px`, left: `${r.left - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const vw = window.innerWidth, vh = window.innerHeight;
    const pw = Math.min(340, vw - 24);
    pop.style.width = `${pw}px`;
    const ph = pop.getBoundingClientRect().height;
    let top, left;
    if (vw < 600) { top = vh - ph - 12; left = 12; }                       // スマホ: 下部に固定
    else if (r.right + 16 + pw < vw && r.width < 320 && r.left < 320) { left = r.right + 16; top = Math.max(12, Math.min(vh - ph - 12, r.top)); } // 左のメニュー: 右側に
    else if (r.bottom + 16 + ph < vh) { top = r.bottom + 16; left = Math.min(Math.max(12, r.left), vw - pw - 12); }              // 下に
    else if (r.top - 16 - ph > 0) { top = r.top - 16 - ph; left = Math.min(Math.max(12, r.left), vw - pw - 12); }                 // 上に
    else { top = vh - ph - 12; left = Math.max(12, (vw - pw) / 2); }                                                                // 対象が大きい: 画面下部
    Object.assign(pop.style, { top: `${top}px`, left: `${left}px` });
  }
  function show() {
    const s = list[i];
    s.el.scrollIntoView({ block: 'center', behavior: 'instant' });
    badge.textContent = String(i + 1);
    title.textContent = s.title;
    body.textContent = s.body;
    count.textContent = t('{0} / {1}', [i + 1, list.length]);
    back.hidden = i === 0;
    next.textContent = i === list.length - 1 ? t('はじめる') : t('次へ');
    place();
    next.focus({ preventScroll: true });
  }
  function close(record = true) {
    window.removeEventListener('resize', place);
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    active = null;
    if (record) markSeen(name);
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { if (e.target === next || e.key === 'ArrowRight') { e.preventDefault(); go(1); } }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (e.key === 'Tab') { // フォーカスをガイド内に閉じ込める
      const f = [skip, back, next].filter((b) => !b.hidden);
      const k = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(k + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  }
  function go(d) {
    if (i + d >= list.length) return close();
    if (i + d < 0) return;
    i += d; show();
  }
  skip.addEventListener('click', () => close());
  back.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  window.addEventListener('resize', place);
  document.addEventListener('keydown', onKey, true);
  document.body.append(root);
  show();
  active = { close };
  return active;
}
export const closeTour = () => active?.close(false);
