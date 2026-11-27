// 視聴履歴ファイルの取り込みUI(ファイル選択 / ドラッグ&ドロップ)。ファイルはブラウザ内でのみ処理される。
import { h, fmt } from './util.js';
import * as api from './api.js';
import { toast } from './components.js';

export function importCard(ctx, { onDone, hasData = false } = {}) {
  const prog = h('div', { 'aria-live': 'polite' });
  const cancel = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => api.cancelImport() }, '中断');
  const input = h('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true, 'aria-label': '視聴履歴のHTMLファイルを選択' });
  const drop = h('div', { class: 'dropzone', tabindex: 0, role: 'button', 'aria-label': 'ファイルを選択またはドロップ' },
    h('div', { class: 'big', 'aria-hidden': 'true' }, '📂'),
    h('strong', null, hasData ? '追加で取り込む HTML ファイルを選択' : '視聴履歴の HTML ファイルをここにドロップ'),
    h('span', { class: 'muted' }, 'またはクリックして選択(約200MBでもOK)'));
  let running = false;
  let off = null;

  const drawProg = (st) => {
    const pctv = st.total_bytes ? Math.min(100, (100 * (st.bytes_read || 0)) / st.total_bytes) : 0;
    const label = st.phase === 'aggregating' ? '集計・検索インデックスを作成中…' : st.phase === 'done' ? { completed: '完了', failed: '失敗', cancelled: '中断' }[st.status] : '解析中…';
    prog.replaceChildren(
      h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': Math.round(pctv), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: { width: `${pctv}%` } })),
      h('div', { class: 'row muted', style: { marginTop: '8px' } }, h('strong', null, `${label} ${pctv.toFixed(0)}%`),
        h('span', null, `読み取り ${fmt(st.records)} 件`), h('span', null, `新規 ${fmt(st.inserted)}`), h('span', null, `重複スキップ ${fmt(st.duplicates)}`),
        h('span', { class: st.errors ? 'error' : '' }, `エラー ${fmt(st.errors)}`), h('span', null, `${st.elapsed}秒`)),
      st.message ? h('div', { class: 'error', role: 'alert' }, st.message) : null);
  };

  async function run(file) {
    if (running || !file) return;
    if (!/\.html?$/i.test(file.name) && file.type !== 'text/html') { prog.replaceChildren(h('div', { class: 'error', role: 'alert' }, 'HTML ファイル(.html)を選んでください。Takeout では形式を「HTML」にしてエクスポートします。')); return; }
    if (!file.size) { prog.replaceChildren(h('div', { class: 'error', role: 'alert' }, 'ファイルが空です。')); return; }
    running = true; cancel.hidden = false; drop.classList.add('busy');
    off = api.onImportProgress(drawProg);
    try {
      const st = await api.importFile(file);
      drawProg(st);
      if (st.status === 'completed') {
        if (!st.inserted && !st.duplicates && !st.errors) {
          prog.append(h('div', { class: 'notice', role: 'alert' }, '視聴履歴のレコードが見つかりませんでした。「YouTube の視聴履歴(HTML形式)」のファイルか確認してください。'));
        } else {
          await ctx.reloadMeta();
          toast('インポートが完了しました');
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

  return h('div', { class: 'stack' }, drop, input, h('div', { class: 'row' }, cancel), prog,
    h('div', { class: 'notice info' }, '🔒 ファイルはこのブラウザの中だけで処理され、サーバーには送信されません(アップロードは行いません)。'),
    hasData ? null : h('div', { class: 'specs' }, h('h3', null, '推奨環境'),
      h('ul', null,
        h('li', null, h('strong', null, '💻 パソコンがおすすめです'), h('br'), '最新の Chrome / Edge / Safari / Firefox が使えれば大丈夫です。長年分の履歴(約200MB)でも、約10秒で読み込めます。'),
        h('li', null, h('strong', null, '📱 スマホ・タブレットでも動きますが、機種によっては難しいことがあります'), ' ', h('em', null, '実機では未検証の目安です'),
          h('ul', null,
            h('li', null, h('strong', null, 'ファイルが小さめ(約50MBまで)'), ': 多くのスマホで動く見込みです。'),
            h('li', null, h('strong', null, '中くらい(約50〜150MB)'), ': ここ数年のうちに買った機種なら動く見込みです。'),
            h('li', null, h('strong', null, '大きい(約150MB以上)'), ': 高性能な機種(例: iPhone 14 以降、メモリ8GB以上の Android)でないと難しいです。不安ならパソコンで試してください。')),
          h('div', { class: 'faint' }, 'ファイルの大きさは、ダウンロードしたファイルの詳細(「情報を見る」など)で確認できます。')),
        h('li', null, h('strong', null, '途中で画面が真っ白になったり、勝手に読み込み直されたら'), h('br'), 'スマホの力が足りていません。同じファイルをもう一度読み込めば続きから取り込めますが、うまくいかなければパソコンで試してください。'),
        h('li', null, '読み込み中は、他のアプリやタブを閉じ、画面を開いたまま(スリープさせない)にしてください。'))),
    hasData ? null : h('details', { class: 'howto' }, h('summary', null, 'ファイルの入手方法(Google Takeout)'),
      h('ol', null,
        h('li', null, 'Google Takeout(takeout.google.com)を開き、「選択をすべて解除」します。'),
        h('li', null, '「YouTube と YouTube Music」だけにチェックし、「すべての YouTube データが含まれます」から「履歴」のみを選びます。'),
        h('li', null, '「複数の形式」で、履歴の形式を「HTML」にします(JSON は非対応です)。'),
        h('li', null, 'エクスポートを作成し、ダウンロードした ZIP を解凍します。'),
        h('li', null, '「Takeout / YouTube と YouTube Music / 履歴 / 視聴履歴.html」(英語設定なら watch-history.html)を、上の枠に入れます。'))));
}
