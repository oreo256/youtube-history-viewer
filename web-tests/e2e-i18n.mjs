// E2E(英語表示・言語切り替え・初回ガイド): 実ブラウザで
//  - 英語の環境では英語で表示され、言語ボタンで日本語↔英語を切り替えられる
//  - 英語表示のとき、画面に日本語が残っていない(英数字のデータで検証)
//  - 初回ガイド(1/3, 2/3, 3/3)が出て、完了/スキップ後は出ず、「使い方ガイド」ボタンで再表示できる
//  - スマホ幅でもガイドが画面内に収まる
// 使い方: node web-tests/e2e-i18n.mjs  (E2E_URL=https://... で公開サイトも検証可)
import { checkAnalytics, externalRequests, launch, makeFixture, reporter, sleep, startSite } from './lib.mjs';

const { check, done } = reporter();
const site = await startSite();
const { origin, base } = site;
const url = `${origin}${base}`;
const file = makeFixture({ ascii: true });
const { browser, page, requests, consoleErrors, beaconBodies } = await launch(1400, 1000);
const JP = /[぀-ヿ一-鿿]/;

const text = () => page.evaluate(() => document.body.innerText);
const waitText = (t, timeout = 60000) => page.waitForFunction((x) => document.body.innerText.includes(x), { timeout }, t);
const tourText = () => page.evaluate(() => document.querySelector('.tour-pop')?.innerText ?? '');
const clickBtn = (label) => page.evaluate((l) => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === l); if (!b) return false; b.click(); return true; }, label);

try {
  // ---- 0. 最初の訪問: 言語選択画面 ----
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('.lang-choice', { timeout: 60000 });
  const gate = await text();
  check('最初の訪問では、言語選択画面が出る(日英併記)', gate.includes('Choose your language') && gate.includes('言語を選んでください') && gate.includes('日本語') && gate.includes('English'));
  check('言語選択中は、サイドバーやガイドは出ない', (await page.$('.tour-pop')) === null && !(await page.evaluate(() => { const s = document.querySelector('.sidebar'); return s && s.getBoundingClientRect().width > 0; })));
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('lang'));
  check('ブラウザの言語(英語)に合う側にフォーカスが当たる', focused === 'en', String(focused));
  check('この時点では言語は保存されていない', (await page.evaluate(() => localStorage.getItem('yt-lang'))) === null);
  // 日本語を選ぶ → 日本語のウェルカム → 言語ボタンで英語に戻す
  await page.click('.lang-choice[lang="ja"]');
  await page.waitForSelector('.dropzone', { timeout: 30000 });
  check('「日本語」を選ぶと日本語で始まり、言語が保存される', (await text()).includes('YouTube 視聴履歴を振り返ろう') && (await page.evaluate(() => localStorage.getItem('yt-lang'))) === 'ja');
  await page.evaluate(() => localStorage.removeItem('yt-tour-welcome')); // ガイドの検証のため、見ていない状態に戻す
  await page.evaluate(() => localStorage.removeItem('yt-lang'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.lang-choice', { timeout: 60000 });
  await page.click('.lang-choice[lang="en"]');
  await page.waitForSelector('.dropzone', { timeout: 30000 });
  check('「English」を選ぶと英語で始まる', (await text()).includes('Look back on your YouTube history') && (await page.evaluate(() => localStorage.getItem('yt-lang'))) === 'en');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.dropzone', { timeout: 30000 });
  check('選んだ後は、再読み込みしても言語選択画面は出ない', (await page.$('.lang-choice')) === null);
  await page.evaluate(() => localStorage.removeItem('yt-tour-welcome'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.dropzone', { timeout: 30000 });
  // ---- 1. 取り込み画面のガイド ----
  const lay = await page.evaluate(() => {
    const y = (sel) => document.querySelector(sel)?.getBoundingClientRect().top ?? null;
    return { step1: y('[data-tour="step1"]'), drop: y('.dropzone'), specs: y('.specs-fold summary'), specsOpen: document.querySelector('.specs-fold').open, howtoOpen: document.querySelector('.howto').open,
      link: document.querySelector('[data-tour="step1"] a.btn')?.href, rel: document.querySelector('[data-tour="step1"] a.btn')?.rel };
  });
  check('最初の画面の順序: ① ファイルを用意する → ② ファイルを入れる → 推奨環境', lay.step1 < lay.drop && lay.drop < lay.specs, JSON.stringify({ step1: Math.round(lay.step1), drop: Math.round(lay.drop), specs: Math.round(lay.specs) }));
  check('推奨環境と詳しい手順は、最初は折りたたまれている', !lay.specsOpen && !lay.howtoOpen);
  check('「Google Takeout を開く」ボタンがある(外部へは noopener noreferrer で遷移)', lay.link === 'https://takeout.google.com/' && /noopener/.test(lay.rel) && /noreferrer/.test(lay.rel));
  check('折りたたみの中の長い説明は、最初は表示されない', !(await text()).includes('Rough guide, not tested on real devices'));
  check('ファイルの用意に時間がかかる旨が、手順を開かなくても見える', (await text()).includes('can take anywhere from a few minutes to a few days'));
  await page.waitForSelector('.tour-pop', { timeout: 10000 });
  let tt = await tourText();
  check('取り込み画面のガイドが 1 / 3 で始まる', tt.includes('1 / 3') && tt.includes('Get your file'), tt.split('\n')[0]);
  const hole1 = await page.evaluate(() => { const r = document.querySelector('.tour-hole').getBoundingClientRect(); return { w: r.width, h: r.height }; });
  check('対象だけがハイライトされる(枠のサイズが対象に一致)', hole1.w > 100 && hole1.h > 20 && hole1.w < 1400);
  await clickBtn('Next'); await sleep(300);
  tt = await tourText();
  check('2 / 3: ファイルを入れる場所', tt.includes('2 / 3') && tt.includes('Add your file'));
  const hole2 = await page.evaluate(() => { const r = document.querySelector('.tour-hole').getBoundingClientRect(); const d = document.querySelector('.dropzone').getBoundingClientRect(); return Math.abs(r.top - (d.top - 6)) < 2; });
  check('2 / 3 のハイライトがドロップ領域に重なる', hole2);
  await clickBtn('Next'); await sleep(300);
  tt = await tourText();
  check('3 / 3 で「Get started」ボタンになる', tt.includes('3 / 3') && tt.includes('Get started'));
  await clickBtn('Get started'); await sleep(300);
  check('ガイドを終えると閉じる', (await page.$('.tour-pop')) === null);
  await page.reload({ waitUntil: 'load' }); await page.waitForSelector('.dropzone'); await sleep(1500);
  check('再読み込みしても、見たガイドは再表示されない', (await page.$('.tour-pop')) === null);

  // ---- 2. 言語切り替え ----
  check('言語ボタンに「日本語」と表示される', (await text()).includes('日本語'));
  await clickBtn('🌐 日本語'); await sleep(500);
  check('日本語に切り替わる', (await text()).includes('YouTube 視聴履歴を振り返ろう'));
  check('選んだ言語が保存される', await page.evaluate(() => localStorage.getItem('yt-lang')) === 'ja');
  await clickBtn('🌐 English'); await sleep(500);
  check('英語に戻せる', (await text()).includes('Look back on your YouTube history'));

  // ---- 3. 取り込み → ダッシュボードのガイド ----
  await (await page.$('input[type=file]')).uploadFile(file);
  await page.waitForSelector('.tour-pop', { timeout: 120000 });
  await waitText('Total watches');
  tt = await tourText();
  check('ダッシュボードのガイドが 1 / 3 で始まる', tt.includes('1 / 3') && tt.includes('Narrow down the period'));
  const onPeriod = await page.evaluate(() => { const h = document.querySelector('.tour-hole').getBoundingClientRect(); const p = document.querySelector('[data-tour="period"]').getBoundingClientRect(); return Math.abs(h.left - (p.left - 6)) < 2 && Math.abs(h.width - (p.width + 12)) < 2; });
  check('1 / 3 のハイライトが期間フィルタに一致', onPeriod);
  await clickBtn('Next'); await sleep(300);
  tt = await tourText();
  check('2 / 3: グラフはクリックできる', tt.includes('2 / 3') && tt.includes('Charts are clickable'));
  await page.keyboard.press('ArrowRight'); await sleep(300);
  tt = await tourText();
  check('3 / 3: 思い出(左メニューの「Memories」をハイライト)', tt.includes('3 / 3') && tt.includes('Look back on your memories'));
  const onNav = await page.evaluate(() => { const h = document.querySelector('.tour-hole').getBoundingClientRect(); const n = document.querySelector('[data-tour="nav-memories"]').getBoundingClientRect(); return Math.abs(h.left - (n.left - 6)) < 2 && Math.abs(h.top - (n.top - 6)) < 2; });
  check('3 / 3 のハイライトがメニューの「Memories」に一致', onNav);
  await page.keyboard.press('Escape'); await sleep(300);
  check('Esc でスキップできる', (await page.$('.tour-pop')) === null);
  await page.reload({ waitUntil: 'load' }); await waitText('Total watches'); await sleep(1500);
  check('スキップしたガイドは再表示されない', (await page.$('.tour-pop')) === null);
  await clickBtn('❓ Quick tour'); await sleep(500);
  check('「使い方ガイド」ボタンで、もう一度見られる', (await tourText()).includes('1 / 3'));
  await page.keyboard.press('Escape');

  // ---- 4. 英語表示で日本語が残っていない ----
  const routes = ['dashboard', 'history', 'history?kind=all', 'calendar?month=2024-01&day=2024-01-05', 'channels', 'channels/1', 'videos', 'memories', 'memories/random', 'memories/years', 'memories/first-seen', 'memories/repeats', 'memories/comebacks', 'memories/trends', 'settings'];
  const leaks = [];
  for (const r of routes) {
    await page.goto(`${url}#/${r}`, { waitUntil: 'load' }); await sleep(1700);
    const tx = (await text()).replace('日本語', '');  // 言語ボタンの表示だけは日本語で正しい
    if (JP.test(tx)) leaks.push(`${r}: ${tx.match(/.{0,20}[぀-ヿ一-鿿]+.{0,20}/)[0].replace(/\n/g, ' ')}`);
  }
  check('英語表示の全ページに日本語が残っていない', leaks.length === 0, leaks.slice(0, 3).join(' | '));
  await page.goto(`${url}#/dashboard`, { waitUntil: 'load' }); await sleep(1500);
  const dt = await text();
  check('日付が英語の形式で表示される', /Mon, Jan 1, 2024/.test(dt));
  await page.screenshot({ path: process.env.SHOT ? `${process.env.SHOT}/en-dashboard.png` : '/dev/null' }).catch(() => {});

  // ---- 5. スマホ幅でガイドが画面内に収まる ----
  // 保存領域(OPFS)は同時に1タブしか使えない仕様のため、先に今のタブを閉じる
  await page.close(); await sleep(1500);
  const mobile = await browser.newPage();
  await mobile.setViewport({ width: 500, height: 900 });
  await mobile.evaluateOnNewDocument(() => { try { localStorage.removeItem('yt-tour-dashboard'); } catch { /* */ } });
  await mobile.goto(url, { waitUntil: 'load' });
  await mobile.waitForSelector('.tour-pop', { timeout: 60000 });
  await sleep(500);
  const inView = await mobile.evaluate(() => { const r = document.querySelector('.tour-pop').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
  check('スマホ幅でガイドのカードが画面内に収まる', inView);
  for (let k = 0; k < 2; k++) { await mobile.evaluate(() => [...document.querySelectorAll('.tour-pop button')].find((b) => b.innerText.trim() === 'Next')?.click()); await sleep(300); }
  const m3 = await mobile.evaluate(() => document.querySelector('.tour-pop')?.innerText ?? '');
  const onBtn = await mobile.evaluate(() => { const h = document.querySelector('.tour-hole').getBoundingClientRect(); const b = document.querySelector('.topbar .btn').getBoundingClientRect(); return Math.abs(h.left - (b.left - 6)) < 2; });
  check('スマホ幅の 3 / 3 は「左上のメニュー」ボタンをハイライトして案内する', m3.includes('3 / 3') && m3.includes('top left') && onBtn);
  await mobile.screenshot({ path: process.env.SHOT ? `${process.env.SHOT}/en-mobile-tour.png` : '/dev/null' }).catch(() => {});
  await mobile.close();

  const external = externalRequests(requests, origin);
  checkAnalytics(check, { requests, beaconBodies, origin }, ['Sample video', 'Test channel', 'V0000000']);
  check('外部への通信が1件もない(解析の2ホストを除く)', external.length === 0, `全${requests.length}リクエスト${external.length ? ' / ' + external.slice(0, 3).join(', ') : ''}`);
  check('コンソールにエラー/警告がない', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (e) {
  console.error('E2E 例外:', e.message);
  check('例外なく完了', false, e.message);
} finally {
  await browser.close();
  site.close();
}
done();
