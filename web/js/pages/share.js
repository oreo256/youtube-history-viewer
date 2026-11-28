import { t, getLang, yearLabel } from '../i18n.js';
import { h, fmt } from '../util.js';
import * as api from '../api.js';
import { card, pageHead, seg, toast, skeleton } from '../components.js';
import { renderCard, persona, THEME_LABELS } from '../share-card.js';

const SITE_URL = 'https://youtube-history-viewer.pages.dev/';
const SITE_HOST = 'youtube-history-viewer.pages.dev';
const KEY = 'yt-share-opts';

function loadOpts() {
  const d = { shape: 'wide', theme: 'dark', showNames: true };
  try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); return { shape: o.shape === 'tall' ? 'tall' : 'wide', theme: ['dark', 'light', 'sunset'].includes(o.theme) ? o.theme : d.theme, showNames: o.showNames !== false }; } catch { return d; }
}
const saveOpts = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* */ } };

/** 画像に載せる集計を、ブラウザ内のデータベースから集める(画像・投稿文に入るのは集計値のみ。動画タイトルは取得しない)。 */
async function collect(meta, year) {
  const q = year === 'all' ? {} : { from: `${year}-01-01`, to: `${year}-12-31` };
  const [sum, wh, ch] = await Promise.all([
    api.get('/dashboard/summary', q), api.get('/dashboard/weekday-hour', q), api.get('/rankings/channels', { ...q, limit: 5 })]);
  const d = {
    periodLabel: year === 'all' ? t('全期間') : yearLabel(year), total: sum.total_views, videos: sum.unique_videos, channels: sum.unique_channels,
    activeDays: sum.active_days, busiest: sum.busiest_day, hours: wh.hour, persona: persona(wh.hour),
    channelsTop: ch.items.map((x) => ({ name: x.name, views: x.views })), site: SITE_HOST, until: meta.today,
  };
  if (year !== 'all') {
    const hm = await api.get('/dashboard/heatmap', { year });
    d.heat = { year: hm.year, days: hm.days };
    d.heatTitle = t('1日ごとの視聴');
  } else {
    const yrs = await api.get('/dashboard/timeseries', { granularity: 'year' });
    if (yrs.points.length > 1) {
      d.bars = yrs.points.map((p) => ({ label: p.key, value: p.views }));
      d.barsTitle = t('年ごとの視聴回数');
    } else {
      const ms = await api.get('/dashboard/timeseries', { granularity: 'month' });
      d.bars = ms.points.map((p) => ({ label: String(+p.key.slice(5)), value: p.views }));
      d.barsTitle = t('月ごとの視聴回数');
    }
  }
  return d;
}

/** 投稿文(集計値と宣伝のみ。チャンネル名・動画名は入れない) */
function postText(d) {
  const p = d.persona ? t(d.persona.label) : '';
  return t('YouTube視聴レポート {0}: {1}回視聴{2}\nあなたの履歴も、ブラウザの中だけで分析できます👇', [d.periodLabel, fmt(d.total), p ? t('・{0}でした', [p]) : '']);
}
function tag() { return getLang() === 'en' ? 'YouTubeWatchReport' : 'YouTube視聴レポート'; }

export default async function share(root, ctx) {
  const { meta } = ctx;
  const y0 = +meta.range.first_date.slice(0, 4), y1 = +meta.range.last_date.slice(0, 4);
  const years = []; for (let y = y1; y >= y0; y--) years.push(y);
  const wanted = ctx.params.year;
  const st = { year: wanted === 'all' ? 'all' : (years.includes(+wanted) ? +wanted : y1), ...loadOpts(), data: null, token: 0 };

  const canvas = document.createElement('canvas');
  const previewBox = h('div', { class: 'share-preview' });
  const controls = h('div', { class: 'stack' });
  const actions = h('div', { class: 'share-actions' });
  const canShareFiles = typeof navigator !== 'undefined' && typeof File !== 'undefined' && !!navigator.canShare && (() => { try { return navigator.canShare({ files: [new File([''], 'a.png', { type: 'image/png' })] }); } catch { return false; } })();

  const blob = () => new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/png'));
  const fileName = () => `youtube-watch-report-${st.year}.png`;

  async function redraw() {
    const my = ++st.token;
    if (!st.data) {
      previewBox.replaceChildren(skeleton(4, 40));
      try { st.data = await collect(meta, st.year); } catch (err) { previewBox.replaceChildren(h('div', { class: 'card error', role: 'alert' }, t('読み込みに失敗しました: {0}', [err.message]))); return; }
      if (my !== st.token || !ctx.alive()) return;
    }
    renderCard(canvas, st.data, st);
    // 画像として表示する(スマホでは長押しで保存もできる)。data: 形式なので、外部への通信は発生しない
    const img = h('img', { alt: t('シェア画像のプレビュー'), src: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height, class: 'share-img', dataset: { shape: st.shape } });
    previewBox.replaceChildren(img);
    drawActions();
  }

  const setOpt = (k, v) => { st[k] = v; saveOpts({ shape: st.shape, theme: st.theme, showNames: st.showNames }); drawControls(); redraw(); };
  function setYear(v) {
    st.year = v === 'all' ? 'all' : +v; st.data = null;
    ctx.setUrl('share', { year: st.year });
    drawControls(); redraw();
  }

  function drawControls() {
    controls.replaceChildren(
      h('div', { class: 'field' }, h('label', { for: 'share-year' }, t('期間')),
        h('select', { id: 'share-year', onchange: (e) => setYear(e.target.value) },
          h('option', { value: 'all', selected: st.year === 'all' }, t('全期間')), years.map((y) => h('option', { value: y, selected: y === st.year }, yearLabel(y))))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, t('サイズ')),
        seg([['wide', t('横長(Xの投稿向け)')], ['tall', t('縦長(スマホ・ストーリーズ向け)')]], st.shape, (v) => setOpt('shape', v))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, t('デザイン')),
        seg(Object.keys(THEME_LABELS).map((k) => [k, t(THEME_LABELS[k])]), st.theme, (v) => setOpt('theme', v))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, t('画像に入れるもの')),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'share-names', checked: st.showNames, onchange: (e) => setOpt('showNames', e.target.checked) }),
          h('span', null, t('よく見たチャンネルの名前'), h('span', { class: 'faint block' }, t('オフにすると「チャンネル1」のように伏せて表示します。動画のタイトルは、どちらの場合も画像に入りません。'))))));
  }

  function drawActions() {
    const d = st.data;
    const text = postText(d);
    const xUrl = `https://x.com/intent/post?${new URLSearchParams({ text, url: SITE_URL, hashtags: tag() }).toString()}`;
    actions.replaceChildren(
      h('button', { class: 'btn primary', type: 'button', id: 'share-save', onclick: async () => {
        try {
          const u = URL.createObjectURL(await blob());
          const a = document.createElement('a'); a.setAttribute('href', u); a.setAttribute('download', fileName());
          document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000);
          toast(t('画像を保存しました。'));
        } catch { toast(t('保存できませんでした。プレビューの画像を長押し(右クリック)して保存してください。')); }
      } }, t('画像を保存')),
      typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write ? h('button', { class: 'btn', type: 'button', id: 'share-copy', onclick: async () => {
        try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]); toast(t('画像をコピーしました。投稿画面に貼り付けられます。')); }
        catch { toast(t('コピーできませんでした。「画像を保存」を使ってください。')); }
      } }, t('画像をコピー')) : null,
      canShareFiles ? h('button', { class: 'btn', type: 'button', id: 'share-native', onclick: async () => {
        try { await navigator.share({ files: [new File([await blob()], fileName(), { type: 'image/png' })], text: `${text}\n${SITE_URL}` }); } catch { /* キャンセル */ }
      } }, t('アプリで共有…')) : null,
      h('a', { class: 'btn', id: 'share-x', href: xUrl, target: '_blank', rel: 'noopener noreferrer' }, t('X に投稿する ↗')));
  }

  root.append(
    pageHead(t('シェア画像'), t('視聴履歴のまとめを1枚の画像にして、SNS で共有できます。画像はこのブラウザの中で作られ、外部には送信されません。')),
    h('div', { class: 'share-grid' },
      card(null, null, previewBox),
      h('div', { class: 'stack' },
        card(t('画像の設定'), null, controls),
        card(t('保存・共有'), null, h('div', { class: 'stack' }, actions,
          h('p', { class: 'faint', style: { margin: '0' } }, t('X の投稿画面には画像を自動で付けられないので、保存した(またはコピーした)画像を、投稿画面で添付してください。')),
          h('p', { class: 'faint', style: { margin: '0' } }, t('投稿する前に、画像に写っている内容を確認してください。投稿した画像は、公開されます。')))))));
  drawControls();
  redraw();
}
