import { t, tr } from './i18n.js';
// 視聴履歴ファイルの取り込みUI(ファイル選択 / ドラッグ&ドロップ)。ファイルはブラウザ内でのみ処理される。
import { h, fmt } from './util.js';
import * as api from './api.js';
import { toast } from './components.js';

export function importCard(ctx, { onDone, hasData = false } = {}) {
  const prog = h('div', { 'aria-live': 'polite' });
  const cancel = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => api.cancelImport() }, t('中断'));
  const input = h('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true, 'aria-label': t('視聴履歴のHTMLファイルを選択') });
  const drop = h('div', { class: 'dropzone', dataset: { tour: 'dropzone' }, tabindex: 0, role: 'button', 'aria-label': t('ファイルを選択またはドロップ') },
    h('div', { class: 'big', 'aria-hidden': 'true' }, '📂'),
    h('strong', null, hasData ? t('追加で取り込む HTML ファイルを選択') : t('視聴履歴の HTML ファイルをここにドロップ')),
    h('span', { class: 'muted' }, t('またはクリックして選択(約200MBでもOK)')));
  let running = false;
  let off = null;

  const drawProg = (st) => {
    const pctv = st.total_bytes ? Math.min(100, (100 * (st.bytes_read || 0)) / st.total_bytes) : 0;
    const label = st.phase === 'aggregating' ? t('集計・検索インデックスを作成中…') : st.phase === 'done' ? { completed: t('完了'), failed: t('失敗'), cancelled: t('中断') }[st.status] : t('解析中…');
    prog.replaceChildren(
      h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': Math.round(pctv), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: { width: `${pctv}%` } })),
      h('div', { class: 'row muted', style: { marginTop: '8px' } }, h('strong', null, `${label} ${pctv.toFixed(0)}%`),
        h('span', null, t('読み取り {0} 件', [fmt(st.records)])), h('span', null, t('新規 {0}', [fmt(st.inserted)])), h('span', null, t('重複スキップ {0}', [fmt(st.duplicates)])),
        h('span', { class: st.errors ? 'error' : '' }, t('エラー {0}', [fmt(st.errors)])), h('span', null, t('{0}秒', [st.elapsed]))),
      st.message ? h('div', { class: 'error', role: 'alert' }, tr(st.message)) : null);
  };

  async function run(file) {
    if (running || !file) return;
    if (!/\.html?$/i.test(file.name) && file.type !== 'text/html') { prog.replaceChildren(h('div', { class: 'error', role: 'alert' }, t('HTML ファイル(.html)を選んでください。Takeout では形式を「HTML」にしてエクスポートします。'))); return; }
    if (!file.size) { prog.replaceChildren(h('div', { class: 'error', role: 'alert' }, t('ファイルが空です。'))); return; }
    running = true; cancel.hidden = false; drop.classList.add('busy');
    off = api.onImportProgress(drawProg);
    try {
      const st = await api.importFile(file);
      drawProg(st);
      if (st.status === 'completed') {
        if (!st.inserted && !st.duplicates && !st.errors) {
          prog.append(h('div', { class: 'notice', role: 'alert' }, t('視聴履歴のレコードが見つかりませんでした。「YouTube の視聴履歴(HTML形式)」のファイルか確認してください。')));
        } else {
          await ctx.reloadMeta();
          toast(t('インポートが完了しました'));
          onDone?.(st);
        }
      }
    } catch (e) {
      prog.replaceChildren(h('div', { class: 'error', role: 'alert' }, e.message));
    } finally {
      off?.(); running = false; cancel.hidden = true; drop.classList.remove('busy');
    }
  }

  input.addEventListener('change', () => { run(input.files[0]); input.value = ''; });
  drop.addEventListener('click', () => !running && input.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); !running && input.click(); } });
  for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); });
  drop.addEventListener('drop', (e) => run(e.dataTransfer?.files?.[0]));

  // 取り込み後(設定画面)は、枠と進捗・注意書きだけの簡素な表示
  const privacy = h('div', { class: 'notice info', dataset: { tour: 'privacy' } }, t('🔒 ファイルはこのブラウザの中だけで処理され、サーバーには送信されません(アップロードは行いません)。'));
  if (hasData) return h('div', { class: 'stack' }, drop, input, h('div', { class: 'row' }, cancel), prog, privacy);

  // 最初の画面: ① ファイルを用意する → ② ファイルを入れる、の順に並べる。長い説明は折りたたむ。
  const step = (n, title, ...body) => h('section', { class: 'card step', dataset: n === 1 ? { tour: 'step1' } : null }, h('div', { class: 'step-head' }, h('span', { class: 'step-num', 'aria-hidden': 'true' }, String(n)), h('h2', null, title)), ...body);
  return h('div', { class: 'stack' },
    step(1, t('ファイルを用意する'),
      h('p', { class: 'step-lead' }, t('Google Takeout で、YouTube の「履歴」を「HTML」形式でエクスポートします。')),
      h('div', { class: 'notice', role: 'note' }, t('⏳ できあがるまで、数分〜数日かかることがあります。完成するとメールが届くので、先に始めておくと安心です。')),
      h('div', { class: 'row' },
        h('a', { class: 'btn primary', href: 'https://takeout.google.com/', target: '_blank', rel: 'noopener noreferrer' }, t('Google Takeout を開く ↗'))),
      h('details', { class: 'howto' }, h('summary', null, t('詳しい手順を見る')),
        h('ol', null,
          h('li', null, t('Google Takeout(takeout.google.com)を開き、「選択をすべて解除」します。')),
          h('li', null, t('「YouTube と YouTube Music」だけにチェックし、「すべての YouTube データが含まれます」から「履歴」のみを選びます。')),
          h('li', null, t('「複数の形式」で、履歴の形式を「HTML」にします(JSON は非対応です)。')),
          h('li', null, t('配信方法は、メールでダウンロードリンクが届く設定(初期設定)のままにして、「エクスポートを作成」を押します。')),
          h('li', null, t('⏳ 作成には時間がかかることがあります。多くは数分〜数時間ですが、データが多いと数日かかることもあります。完成すると、Google アカウントのメールアドレスにメールが届きます(届かないときは迷惑メールフォルダも確認してください)。画面を開いたままにする必要はありません。')),
          h('li', null, t('メールのリンクから ZIP をダウンロードして解凍します。リンクの期限は約7日です。期限が切れたら、もう一度エクスポートを作成してください。')),
          h('li', null, t('「Takeout / YouTube と YouTube Music / 履歴 / 視聴履歴.html」(英語設定なら watch-history.html)を、下の「ファイルを入れる」の枠に入れます。'))))),
    step(2, t('ファイルを入れる'), drop, input, h('div', { class: 'row' }, cancel), prog, privacy),
    h('details', { class: 'specs-fold' }, h('summary', null, t('💻 推奨環境: パソコンがおすすめです(スマホは、ファイルが大きいと難しいことがあります)')),
      h('div', { class: 'specs' },
        h('ul', null,
          h('li', null, h('strong', null, t('💻 パソコンがおすすめです')), h('br'), t('最新の Chrome / Edge / Safari / Firefox が使えれば大丈夫です。長年分の履歴(約200MB)でも、約10秒で読み込めます。')),
          h('li', null, h('strong', null, t('📱 スマホ・タブレットでも動きますが、機種によっては難しいことがあります')), ' ', h('em', null, t('実機では未検証の目安です')),
            h('ul', null,
              h('li', null, h('strong', null, t('ファイルが小さめ(約50MBまで)')), t(': 多くのスマホで動く見込みです。')),
              h('li', null, h('strong', null, t('中くらい(約50〜150MB)')), t(': ここ数年のうちに買った機種なら動く見込みです。')),
              h('li', null, h('strong', null, t('大きい(約150MB以上)')), t(': 高性能な機種(例: iPhone 14 以降、メモリ8GB以上の Android)でないと難しいです。不安ならパソコンで試してください。'))),
            h('div', { class: 'faint' }, t('ファイルの大きさは、ダウンロードしたファイルの詳細(「情報を見る」など)で確認できます。'))),
          h('li', null, h('strong', null, t('途中で画面が真っ白になったり、勝手に読み込み直されたら')), h('br'), t('スマホの力が足りていません。同じファイルをもう一度読み込めば続きから取り込めますが、うまくいかなければパソコンで試してください。')),
          h('li', null, t('読み込み中は、他のアプリやタブを閉じ、画面を開いたまま(スリープさせない)にしてください。'))))),
    h('div', { class: 'faint' }, t('訪問数の集計のため、Cloudflare の匿名アクセス解析を使っています(視聴履歴は送られません)。')));
}
