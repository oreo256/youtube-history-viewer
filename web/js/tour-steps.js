// 初回ガイドの内容(最初の2画面: 取り込み画面とダッシュボード)
import { t } from './i18n.js';

const q = (sel) => () => document.querySelector(sel);
const shown = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth; };

export const welcomeSteps = () => [
  { target: q('[data-tour="step1"]'), title: t('ファイルを用意する'), body: t('まず Google Takeout で、視聴履歴(HTML形式)をエクスポートします。できあがるまで時間がかかることがあるので、先に始めておくと安心です。「詳しい手順を見る」で手順を確認できます。') },
  { target: q('[data-tour="dropzone"]'), title: t('ファイルを入れる'), body: t('できあがったらダウンロードして解凍し、HTML ファイルをここにドラッグ&ドロップします。クリックして選ぶこともできます(スマホはこちら)。') },
  { target: q('[data-tour="privacy"]'), title: t('データは外に出ません'), body: t('ファイルはこのブラウザの中だけで処理され、サーバーには送信されません。読み込みは、約20万件で10秒ほどです。') },
];

export const dashboardSteps = () => [
  { target: q('[data-tour="period"]'), title: t('期間を絞り込む'), body: t('「全期間」「年」「月」「日」や、開始日〜終了日を選ぶと、ダッシュボードがその期間の集計に変わります。') },
  { target: q('[data-tour="timeseries"]'), title: t('グラフはクリックできる'), body: t('棒をクリックすると、その年・月・日の視聴履歴に移動します。右上で「年別・月別・日別」も切り替えられます。') },
  {
    target: () => { const nav = document.querySelector('[data-tour="nav-memories"]'); return shown(nav) ? nav : document.querySelector('.topbar .btn'); },
    title: t('思い出を振り返る'),
    body: shown(document.querySelector('[data-tour="nav-memories"]'))
      ? t('左のメニューの「思い出」では、最初の視聴・N年前の今日・ランダムな1日などで振り返れます。「視聴履歴」では、日本語で検索もできます。')
      : t('左上のメニューを開くと「思い出」があり、最初の視聴・N年前の今日・ランダムな1日などで振り返れます。「視聴履歴」では検索もできます。'),
  },
];
