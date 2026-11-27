import { h, s, extLink, fmt, dateJa, link, icon, pad, lastDayOfMonth, OPEN_START, OPEN_END } from './util.js';

export function skeleton(rows = 4, height = 18) {
  return h('div', { 'aria-busy': 'true', 'aria-label': '読み込み中' },
    Array.from({ length: rows }, (_, i) => h('div', { class: 'skeleton', style: { height: `${height}px`, margin: '10px 0', width: `${100 - (i % 3) * 12}%` } })));
}
export function emptyState(title, body, action) {
  return h('div', { class: 'empty' }, h('div', { class: 'big', 'aria-hidden': 'true' }, '🫥'), h('h3', null, title), body ? h('p', null, body) : null, action || null);
}
export function errorBox(err) {
  return h('div', { class: 'card error', role: 'alert' }, `読み込みに失敗しました: ${err && err.message ? err.message : err}`);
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

/** 期間フィルタ(全期間・学校時代・年/月/日・任意範囲)。 */
export function periodBar(meta, { from, to }, onChange, { granular = false } = {}) {
  const eras = meta.settings.eras || [];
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
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': '期間' },
    h('button', { class: 'chip', type: 'button', 'aria-pressed': String(!from && !to), onclick: () => emit('', '') }, '全期間'),
    eras.map((e) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(from === e.start && to === e.end), title: `${e.start} 〜 ${e.end}`, onclick: () => emit(e.start, e.end) }, e.label)));
  const selY = h('select', { 'aria-label': '年', onchange: (ev) => { const y = ev.target.value; y ? emit(`${y}-01-01`, `${y}-12-31`) : emit('', ''); } },
    h('option', { value: '' }, '年'), years.map((y) => h('option', { value: y, selected: y === sy }, `${y}年`)));
  const selM = h('select', { 'aria-label': '月', disabled: !sy, onchange: (ev) => {
    const m = ev.target.value; if (!m) return emit(`${sy}-01-01`, `${sy}-12-31`);
    emit(`${sy}-${pad(m)}-01`, `${sy}-${pad(m)}-${pad(lastDayOfMonth(sy, +m))}`); } },
  h('option', { value: '' }, '月'), Array.from({ length: 12 }, (_, i) => h('option', { value: i + 1, selected: i + 1 === sm }, `${i + 1}月`)));
  const selD = h('select', { 'aria-label': '日', disabled: !sm, onchange: (ev) => {
    const d = ev.target.value; if (!d) return emit(`${sy}-${pad(sm)}-01`, `${sy}-${pad(sm)}-${pad(lastDayOfMonth(sy, sm))}`);
    emit(`${sy}-${pad(sm)}-${pad(d)}`, `${sy}-${pad(sm)}-${pad(d)}`); } },
  h('option', { value: '' }, '日'), sm ? Array.from({ length: lastDayOfMonth(sy, sm) }, (_, i) => h('option', { value: i + 1, selected: i + 1 === sd }, `${i + 1}日`)) : null);
  const inFrom = h('input', { type: 'date', value: from && from !== OPEN_START ? from : '', 'aria-label': '開始日', onchange: (e) => emit(e.target.value, to || (e.target.value ? OPEN_END : '')) });
  const inTo = h('input', { type: 'date', value: to && to !== OPEN_END ? to : '', 'aria-label': '終了日', onchange: (e) => emit(from || OPEN_START, e.target.value) });
  const line = h('div', { class: 'row' }, selY, granular ? [selM, selD] : null, h('span', { class: 'faint' }, '／ 範囲:'), inFrom, h('span', null, '〜'), inTo);
  wrap.append(chips, line);
  return wrap;
}

export function pager({ page, pages, total }, onPage) {
  if (pages <= 1) return h('div', { class: 'pager faint' }, `${fmt(total)} 件`);
  const jump = h('input', { type: 'number', min: 1, max: pages, value: page, style: { width: '84px' }, 'aria-label': 'ページ番号',
    onchange: (e) => onPage(Math.min(pages, Math.max(1, +e.target.value || 1))) });
  return h('nav', { class: 'pager', 'aria-label': 'ページ送り' },
    h('button', { class: 'btn sm', disabled: page <= 1, onclick: () => onPage(1) }, '« 最初'),
    h('button', { class: 'btn sm', disabled: page <= 1, onclick: () => onPage(page - 1) }, '‹ 前へ'),
    h('span', { class: 'muted num' }, jump, ` / ${fmt(pages)} ページ`),
    h('button', { class: 'btn sm', disabled: page >= pages, onclick: () => onPage(page + 1) }, '次へ ›'),
    h('button', { class: 'btn sm', disabled: page >= pages, onclick: () => onPage(pages) }, '最後 »'));
}

export function historyRow(it, meta) {
  const timeText = it.precision === 'm' ? it.local.slice(11, 16) : it.local.slice(11, 19);
  let title;
  if (it.kind === 'watch') {
    title = it.title ? extLink(it.url, it.title, 'ttl link') : extLink(it.url, 'タイトル不明(削除済み・非公開の動画の可能性)', 'ttl link missing');
  } else {
    title = h('span', { class: 'ttl' }, it.kind_label);
  }
  const badges = [
    it.is_ad ? h('span', { class: 'badge warn', title: '広告経由の再生' }, '広告') : null,
    it.source === 'youtube_music' ? h('span', { class: 'badge' }, 'YouTube Music') : null,
    it.precision === 'm' ? h('span', { class: 'badge', title: '同じ動画の追加視聴。時刻は分単位まで(秒は元データに無い)' }, '追加視聴') : null,
    it.kind !== 'watch' ? h('span', { class: 'badge' }, it.kind_label) : null,
  ];
  const metaLine = h('div', { class: 'meta' }, badges,
    it.channel_id ? h('a', { class: 'link', href: link(`channels/${it.channel_id}`) }, it.channel_name) : (it.kind === 'watch' ? h('span', { class: 'faint' }, 'チャンネル情報なし') : null),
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
    if (it.date !== cur) { cur = it.date; box.append(h('div', { class: 'hist-date' }, dateJa(it.date))); }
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
