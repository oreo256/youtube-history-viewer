import { t, monthName, yearLabel } from './i18n.js';
import { h, s, extLink, fmt, dateFmt, link, icon, pad, lastDayOfMonth, OPEN_START, OPEN_END } from './util.js';

export function skeleton(rows = 4, height = 18) {
  return h('div', { 'aria-busy': 'true', 'aria-label': t('読み込み中') },
    Array.from({ length: rows }, (_, i) => h('div', { class: 'skeleton', style: { height: `${height}px`, margin: '10px 0', width: `${100 - (i % 3) * 12}%` } })));
}
export function emptyState(title, body, action) {
  return h('div', { class: 'empty' }, h('div', { class: 'big', 'aria-hidden': 'true' }, '🫥'), h('h3', null, title), body ? h('p', null, body) : null, action || null);
}
export function errorBox(err) {
  return h('div', { class: 'card error', role: 'alert' }, t('読み込みに失敗しました: {0}', [err && err.message ? err.message : err]));
}
export function kpi(label, value, note, opts = {}) {
  return h('div', { class: `card kpi${opts.na ? ' na' : ''}${opts.small ? ' small' : ''}` }, h('div', { class: 'label' }, label), h('div', { class: 'value num' }, value), note ? h('div', { class: 'note' }, note) : null);
}
let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}
export function pageHead(title, desc, right) {
  return h('div', { class: 'page-head' }, h('div', null, h('h1', null, title), desc ? h('p', null, desc) : null), right || null);
}
export function card(title, sub, body, right) {
  return h('section', { class: 'card' },
    (title || right) ? h('div', { class: 'card-head' }, h('div', null, title ? h('h2', null, title) : null, sub ? h('div', { class: 'sub' }, sub) : null), right || null) : null, body);
}

/** 期間フィルタ(全期間・年/月/日・任意範囲)。 */
export function periodBar(meta, { from, to }, onChange, { granular = false } = {}) {
  const y0 = meta.range.first_date ? +meta.range.first_date.slice(0, 4) : null;
  const y1 = meta.range.last_date ? +meta.range.last_date.slice(0, 4) : null;
  const years = [];
  if (y0) for (let y = y1; y >= y0; y--) years.push(y);
  const wrap = h('div', { class: 'stack', style: { marginBottom: '0' } });

  // 現在の選択を年/月/日に分解
  let sy = '', sm = '', sd = '';
  if (from && to) {
    const [fy, fm, fd] = from.split('-').map(Number); const [ty, tm, td] = to.split('-').map(Number);
    if (from === to) { sy = fy; sm = fm; sd = fd; }
    else if (fy === ty && fm === 1 && fd === 1 && tm === 12 && td === 31) sy = fy;
    else if (fy === ty && fm === tm && fd === 1 && td === lastDayOfMonth(fy, fm)) { sy = fy; sm = fm; }
  }
  const emit = (f, t) => onChange({ from: f || '', to: t || '' });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': t('期間') },
    h('button', { class: 'chip', type: 'button', 'aria-pressed': String(!from && !to), onclick: () => emit('', '') }, t('全期間')));
  const selY = h('select', { 'aria-label': t('年'), onchange: (ev) => { const y = ev.target.value; y ? emit(`${y}-01-01`, `${y}-12-31`) : emit('', ''); } },
    h('option', { value: '' }, t('年')), years.map((y) => h('option', { value: y, selected: y === sy }, yearLabel(y))));
  const selM = h('select', { 'aria-label': t('月'), disabled: !sy, onchange: (ev) => {
    const m = ev.target.value; if (!m) return emit(`${sy}-01-01`, `${sy}-12-31`);
    emit(`${sy}-${pad(m)}-01`, `${sy}-${pad(m)}-${pad(lastDayOfMonth(sy, +m))}`); } },
  h('option', { value: '' }, t('月')), Array.from({ length: 12 }, (_, i) => h('option', { value: i + 1, selected: i + 1 === sm }, monthName(i + 1))));
  const selD = h('select', { 'aria-label': t('日'), disabled: !sm, onchange: (ev) => {
    const d = ev.target.value; if (!d) return emit(`${sy}-${pad(sm)}-01`, `${sy}-${pad(sm)}-${pad(lastDayOfMonth(sy, sm))}`);
    emit(`${sy}-${pad(sm)}-${pad(d)}`, `${sy}-${pad(sm)}-${pad(d)}`); } },
  h('option', { value: '' }, t('日')), sm ? Array.from({ length: lastDayOfMonth(sy, sm) }, (_, i) => h('option', { value: i + 1, selected: i + 1 === sd }, t('{0}日', [i + 1]))) : null);
  const inFrom = h('input', { type: 'date', value: from && from !== OPEN_START ? from : '', 'aria-label': t('開始日'), onchange: (e) => emit(e.target.value, to || (e.target.value ? OPEN_END : '')) });
  const inTo = h('input', { type: 'date', value: to && to !== OPEN_END ? to : '', 'aria-label': t('終了日'), onchange: (e) => emit(from || OPEN_START, e.target.value) });
  const line = h('div', { class: 'row' }, selY, granular ? [selM, selD] : null, h('span', { class: 'faint' }, t('／ 範囲:')), inFrom, h('span', null, '〜'), inTo);
  wrap.append(chips, line);
  return wrap;
}

export function pager({ page, pages, total }, onPage) {
  if (pages <= 1) return h('div', { class: 'pager faint' }, t('{0} 件', [fmt(total)]));
  const jump = h('input', { type: 'number', min: 1, max: pages, value: page, style: { width: '84px' }, 'aria-label': t('ページ番号'),
    onchange: (e) => onPage(Math.min(pages, Math.max(1, +e.target.value || 1))) });
  return h('nav', { class: 'pager', 'aria-label': t('ページ送り') },
    h('button', { class: 'btn sm', disabled: page <= 1, onclick: () => onPage(1) }, t('« 最初')),
    h('button', { class: 'btn sm', disabled: page <= 1, onclick: () => onPage(page - 1) }, t('‹ 前へ')),
    h('span', { class: 'muted num' }, jump, t(' / {0} ページ', [fmt(pages)])),
    h('button', { class: 'btn sm', disabled: page >= pages, onclick: () => onPage(page + 1) }, t('次へ ›')),
    h('button', { class: 'btn sm', disabled: page >= pages, onclick: () => onPage(pages) }, t('最後 »')));
}

const KIND_LABELS = {
  watch: '動画視聴', post_view: 'コミュニティ投稿の閲覧', visit: '広告リンク先の訪問', ad_view: '広告の表示',
  shorts_tool: 'Shorts作成ツールの利用', survey: 'アンケート回答', post_unavailable: '削除済み投稿の閲覧', other: 'その他',
};
export const kindLabel = (kind) => t(KIND_LABELS[kind] ?? kind);

/** エンジンが返す保存状況のコードを、表示用の文章にする。 */
export function storageNoteText(note) {
  if (typeof note === 'string' && note.startsWith('OPFS_FAILED:')) {
    return t('ブラウザ内保存を使えないため、このタブを閉じるとデータは消えます({0}。他のタブで開いている場合は閉じてから再読み込みしてください)', [note.slice(12)]);
  }
  if (note === 'NO_OPFS') return t('このブラウザはブラウザ内への永続保存に未対応のため、タブを閉じるとデータは消えます。');
  return t('このタブを閉じるとデータは消えます。');
}

export function historyRow(it, meta) {
  const timeText = it.precision === 'm' ? it.local.slice(11, 16) : it.local.slice(11, 19);
  let title;
  if (it.kind === 'watch') {
    title = it.title ? extLink(it.url, it.title, 'ttl link') : extLink(it.url, t('タイトル不明(削除済み・非公開の動画の可能性)'), 'ttl link missing');
  } else {
    title = h('span', { class: 'ttl' }, kindLabel(it.kind));
  }
  const badges = [
    it.is_ad ? h('span', { class: 'badge warn', title: t('広告経由の再生') }, t('広告')) : null,
    it.source === 'youtube_music' ? h('span', { class: 'badge' }, 'YouTube Music') : null,
    it.precision === 'm' ? h('span', { class: 'badge', title: t('同じ動画の追加視聴。時刻は分単位まで(秒は元データに無い)') }, t('追加視聴')) : null,
    it.kind !== 'watch' ? h('span', { class: 'badge' }, kindLabel(it.kind)) : null,
  ];
  const metaLine = h('div', { class: 'meta' }, badges,
    it.channel_id ? h('a', { class: 'link', href: link(`channels/${it.channel_id}`) }, it.channel_name) : (it.kind === 'watch' ? h('span', { class: 'faint' }, t('チャンネル情報なし')) : null),
    it.details && it.kind !== 'watch' ? h('span', { class: 'faint' }, ` ${it.details}`) : null,
    it.kind === 'watch' && !it.title && it.video_id ? h('span', { class: 'faint' }, ` ID: ${it.video_id}`) : null);
  return h('div', { class: 'hrow' },
    h('time', { datetime: it.local.replace(' ', 'T') }, timeText),
    h('div', null, title, metaLine));
}

/** 日付ごとの見出し付きで履歴を並べる。 */
export function historyList(items, meta) {
  const box = h('div');
  let cur = null;
  for (const it of items) {
    if (it.date !== cur) { cur = it.date; box.append(h('div', { class: 'hist-date' }, dateFmt(it.date))); }
    box.append(historyRow(it, meta));
  }
  return box;
}

/** ランキング行(動画/チャンネル共通)。 */
export function rankList(rows) {
  return h('ol', { class: 'list' }, rows.map((r, i) => h('li', { class: 'li' },
    h('div', { class: 'rank' }, String(r.rank ?? i + 1)),
    h('div', null, h('div', { class: 'ttl' }, r.title), r.meta ? h('div', { class: 'meta' }, r.meta) : null,
      r.ratio != null ? h('div', { class: 'bar', style: { width: `${Math.max(2, r.ratio * 100)}%` } }) : null),
    h('div', { class: 'cnt' }, r.right))));
}

export function searchBox(value, placeholder, onInput) {
  const input = h('input', { type: 'search', value, placeholder, 'aria-label': placeholder, autocomplete: 'off', spellcheck: 'false', oninput: (e) => onInput(e.target.value) });
  return h('div', { class: 'search' }, icon('search', 16), input);
}
export function seg(options, value, onChange) {
  return h('div', { class: 'seg', role: 'group' }, options.map(([v, label]) =>
    h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => onChange(v) }, label)));
}

/** 非同期セクション: スケルトン表示 -> 結果描画 / エラー表示。画面遷移済みなら何もしない。 */
export function section(box, ctx, fn) {
  box.replaceChildren(skeleton(3, 18));
  return Promise.resolve().then(fn).then((node) => { if (ctx.alive()) box.replaceChildren(node); })
    .catch((err) => { if (ctx.alive()) box.replaceChildren(errorBox(err)); });
}
