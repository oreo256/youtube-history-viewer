import { h, fmt } from '../util.js';
import * as api from '../api.js';
import { setTheme } from '../app.js';
import { erasFor } from '../engine/settings.js';
import { card, pageHead, toast } from '../components.js';
import { importCard } from '../import-card.js';

const TZ_PRESETS = [['+01:00', '元データのまま(CET / UTC+1 固定)'], ['Asia/Tokyo', '日本時間 (Asia/Tokyo)'], ['Europe/Stockholm', 'ストックホルム (夏時間あり)'], ['UTC', 'UTC']];

export default function settings(root, ctx) {
  const { meta } = ctx;
  const s = JSON.parse(JSON.stringify(meta.settings));
  const msg = h('div', { role: 'status', class: 'muted' });
  const li = meta.last_import;

  // ---------- 設定フォーム ----------
  const toggle = (key, label, desc) => h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: s[key], onchange: (e) => { s[key] = e.target.checked; } }), h('div', null, h('b', null, label), h('span', null, desc)));
  const tzInput = h('input', { type: 'text', value: s.display_tz, list: 'tzlist', 'aria-label': '表示タイムゾーン', oninput: (e) => { s.display_tz = e.target.value.trim(); }, style: { width: '260px' } });
  const eraBox = h('div', { class: 'stack' });
  const drawEras = () => eraBox.replaceChildren(...s.eras.map((e, i) => h('div', { class: 'era-row' },
    h('div', { class: 'field' }, h('label', null, '名称'), h('input', { type: 'text', value: e.label, oninput: (ev) => { e.label = ev.target.value; } })),
    h('div', { class: 'field' }, h('label', null, '開始日'), h('input', { type: 'date', value: e.start, onchange: (ev) => { e.start = ev.target.value; } })),
    h('div', { class: 'field' }, h('label', null, '終了日'), h('input', { type: 'date', value: e.end, onchange: (ev) => { e.end = ev.target.value; } })),
    h('button', { class: 'btn sm danger', type: 'button', 'aria-label': `${e.label}を削除`, onclick: () => { s.eras.splice(i, 1); drawEras(); } }, '✕'))));
  drawEras();
  const cohort = h('select', { 'aria-label': '学年の基準', onchange: (e) => { s.school_cohort = e.target.value; } },
    [['april', '4月〜12月生まれ(満6歳の翌年4月に小学校入学)'], ['early', '1月〜3月生まれ(早生まれ・1年早く入学)']].map(([v, t]) => h('option', { value: v, selected: v === s.school_cohort }, t)));
  const birth = h('input', { type: 'number', min: 1900, max: 2100, value: s.birth_year, style: { width: '110px' }, 'aria-label': '生まれ年', oninput: (e) => { s.birth_year = parseInt(e.target.value, 10) || s.birth_year; } });
  const applyCohort = h('button', { class: 'btn sm', type: 'button', onclick: () => {
    s.school_cohort = cohort.value;
    s.eras = erasFor(s.birth_year, s.school_cohort);
    drawEras();
  } }, '生まれ年と基準から期間を再計算');
  const numInput = (key, label, min = 1) => h('div', { class: 'field' }, h('label', null, label), h('input', { type: 'number', min, value: s[key], style: { width: '120px' }, oninput: (e) => { s[key] = parseInt(e.target.value, 10) || min; } }));
  const themeSel = h('select', { 'aria-label': 'テーマ', onchange: (e) => { s.theme = e.target.value; setTheme(e.target.value); } },
    [['system', 'システム設定に合わせる'], ['light', 'ライト'], ['dark', 'ダーク']].map(([v, t]) => h('option', { value: v, selected: v === (localStorage.getItem('yt-theme') || s.theme) }, t)));

  const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    save.disabled = true; msg.textContent = '保存中…(集計を再計算しています)'; msg.classList.remove('error');
    try {
      await api.send('PUT', '/settings', s); await ctx.reloadMeta(); msg.textContent = ''; toast('設定を保存しました');
    } catch (e) { msg.textContent = e.message; msg.classList.add('error'); } finally { save.disabled = false; }
  } }, '設定を保存');

  const wipe = h('button', { class: 'btn danger', type: 'button', onclick: async () => {
    if (!window.confirm('このブラウザに保存された視聴履歴データをすべて削除します。よろしいですか?\n(元のHTMLファイルには影響しません)')) return;
    await api.send('POST', '/reset'); await ctx.reloadMeta(); toast('データを削除しました'); location.hash = '#/dashboard'; location.reload();
  } }, 'このブラウザのデータを削除');

  const storage = meta.persistent
    ? h('div', { class: 'muted' }, '💾 データはこのブラウザ内(OPFS)に保存されています。次回以降はファイルを読み直さずにすぐ開けます。')
    : h('div', { class: 'notice', role: 'alert' }, meta.storage_note || 'このタブを閉じるとデータは消えます。');

  root.append(pageHead('設定', 'インポート・表示・集計・学校時代の期間などを管理します。'), h('div', { class: 'stack' },
    card('視聴履歴のインポート', 'Google Takeout の視聴履歴(HTML)を取り込みます。ファイルはこのブラウザの外には出ません。',
      h('div', { class: 'stack' },
        li ? h('div', { class: 'muted' }, `前回: ${li.started_at.replace('T', ' ').slice(0, 19)} ・ ${li.status} ・ 新規${fmt(li.inserted)}件 / 重複${fmt(li.duplicates)}件 / エラー${fmt(li.errors)}件 ・ 保存中の記録 ${fmt(meta.records_total)}件`) : null,
        storage,
        importCard(ctx, { hasData: true, onDone: () => { location.hash = '#/dashboard'; } }),
        h('div', { class: 'faint' }, '再インポートしても同じ記録は重複しません(同じ動画を複数回見た履歴は保持されます)。'))),
    card('表示', null, h('div', { class: 'stack' },
      h('div', { class: 'field' }, h('label', null, 'テーマ'), themeSel),
      h('div', { class: 'field' }, h('label', null, '表示タイムゾーン(日付・時間帯の集計に使用)'), tzInput,
        h('datalist', { id: 'tzlist' }, TZ_PRESETS.map(([v, t]) => h('option', { value: v }, t)))),
      h('div', { class: 'faint' }, '元データの時刻は「CET」と表記された固定オフセット(UTC+1)です。日本時間で見たい場合は Asia/Tokyo を指定してください。'))),
    card('集計の対象', null, h('div', null,
      toggle('include_ads', '広告経由の再生を統計に含める', 'Google 広告経由で再生された動画(元データに「From Google Ads」とあるもの)。既定では除外します。'),
      toggle('include_music', 'YouTube Music の視聴を含める', 'YouTube Music の再生履歴も統計に含めます。'))),
    card('学校時代の期間', '生まれ年を入れて「再計算」を押すと、小学〜大学の期間を自動で計算します(日付は手動でも編集できます)。期間ボタンと「思い出 > 学校時代」で使われます。', h('div', { class: 'stack' },
      h('div', { class: 'row' }, h('div', { class: 'field' }, h('label', null, '生まれ年'), birth), h('div', { class: 'field' }, h('label', null, '学年の基準'), cohort), h('div', { class: 'field' }, h('label', null, '\u00a0'), applyCohort)),
      eraBox, h('button', { class: 'btn sm', type: 'button', onclick: () => { s.eras.push({ key: `era${Date.now()}`, label: '新しい期間', start: meta.today, end: meta.today }); drawEras(); } }, '＋ 期間を追加'))),
    card('思い出の条件', null, h('div', { class: 'row' }, numInput('repeat_min_views', '繰り返し視聴: 通算の最小回数'), numInput('comeback_gap_days', '久々の再会: 空白の最小日数'))),
    card('プライバシー', null, h('ul', { class: 'muted' },
      h('li', null, 'このサイトは静的ファイルだけで動いており、視聴履歴のアップロード先となるサーバーはありません。'),
      h('li', null, '解析・保存・検索・集計はすべてあなたのブラウザ内(Web Worker + SQLite)で行います。'),
      h('li', null, 'テレメトリー・アクセス解析・外部API・外部フォント/CDN は使用していません(CSP で外部への通信を禁止しています)。'),
      h('li', null, 'YouTube へのリンクは、クリックしたときだけ新しいタブで開きます。サムネイルなど外部画像は読み込みません。'))),
    card('データの削除', 'このブラウザに保存された視聴履歴・集計をすべて消去します。', wipe),
    h('div', { class: 'row' }, save, msg)));
}
