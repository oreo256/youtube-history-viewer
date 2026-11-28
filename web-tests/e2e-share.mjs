// E2E(シェア画像): 実ブラウザで
//  - 画像が作られ、サイズ・形・デザイン・チャンネル名の入れ替えが反映される(横 1200×675 / 縦 1080×1350)
//  - 「画像を保存」で、本当に PNG がダウンロードされる(CSP の下でも動く)
//  - X の投稿リンク・投稿文に、チャンネル名や動画名が入らない
//  - 英語表示で日本語が残らない / スマホ幅で画面からはみ出さない
//  - 画像を作る間も、外部への通信が1件もない
// 使い方: node web-tests/e2e-share.mjs [--shots=出力ディレクトリ]   (E2E_URL=https://... で公開サイトも検証可)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { externalRequests, launch, makeFixture, reporter, sleep, startSite } from './lib.mjs';

const shots = (process.argv.find((a) => a.startsWith('--shots=')) || '').slice(8);
const { check, done } = reporter();
const site = await startSite();
const { origin, base } = site;
const url = `${origin}${base}`;
const file = makeFixture({ ascii: true });
const { browser, page, requests, consoleErrors } = await launch(1400, 1000);
const JP = /[぀-ヿ一-鿿]/;
const text = () => page.evaluate(() => document.body.innerText);
const imgInfo = () => page.evaluate(() => { const i = document.querySelector('img.share-img'); return i ? { w: i.naturalWidth, h: i.naturalHeight, src: i.src, shape: i.dataset.shape } : null; });
const waitImg = async (prevSrc) => { await page.waitForFunction((p) => { const i = document.querySelector('img.share-img'); return i && i.complete && i.naturalWidth > 0 && i.src !== p; }, { timeout: 30000 }, prevSrc || ''); return imgInfo(); };
const clickSeg = (label) => page.evaluate((l) => { const b = [...document.querySelectorAll('.seg button')].find((x) => x.innerText.trim() === l); b?.click(); return !!b; }, label);
const save = (name, src) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, name), Buffer.from(src.split(',')[1], 'base64')); } };

try {
  await page.evaluateOnNewDocument(() => { if (!localStorage.getItem('yt-lang')) localStorage.setItem('yt-lang', 'ja'); localStorage.setItem('yt-tour-welcome', '1'); localStorage.setItem('yt-tour-dashboard', '1'); });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('input[type=file]', { timeout: 60000 });
  await (await page.$('input[type=file]')).uploadFile(path.resolve(file));
  await page.waitForFunction(() => document.body.innerText.includes('累計視聴回数'), { timeout: 120000 });

  // ---- メニューから開く ----
  const navOk = await page.evaluate(() => { const a = [...document.querySelectorAll('.nav a')].find((x) => x.innerText.trim() === 'シェア画像'); a?.click(); return !!a; });
  check('メニューに「シェア画像」がある', navOk);
  await page.waitForSelector('img.share-img', { timeout: 30000 });
  let a = await waitImg();
  check('画像が作られる(横長 1200×675・PNG)', a.w === 1200 && a.h === 675 && a.src.startsWith('data:image/png;base64,'), `${a.w}x${a.h}`);
  check('既定は最新の年(2024年)が選ばれている', (await page.evaluate(() => document.querySelector('#share-year').selectedOptions[0].textContent)).includes('2024'));
  save('wide-dark-names.png', a.src);

  // 画像の中身: 真っ白/真っ黒ではなく、見出しのアクセント色や複数の色が使われている
  const colors = await page.evaluate(async () => {
    const i = document.querySelector('img.share-img'); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; const set = new Set();
    for (let k = 0; k < d.length; k += 4 * 97) set.add(`${d[k] >> 4},${d[k + 1] >> 4},${d[k + 2] >> 4}`);
    return set.size;
  });
  check('画像に十分な色の変化がある(空白ではない)', colors > 25, `${colors}色`);

  // ---- 設定の反映 ----
  await clickSeg('縦長(スマホ・ストーリーズ向け)');
  let b = await waitImg(a.src);
  check('縦長にすると 1080×1350 になる', b.w === 1080 && b.h === 1350, `${b.w}x${b.h}`);
  save('tall-dark-names.png', b.src);
  await clickSeg('サンセット');
  let c2 = await waitImg(b.src);
  check('デザインを変えると画像が変わる', c2.src !== b.src);
  save('tall-sunset-names.png', c2.src);
  await page.click('#share-names');
  let c3 = await waitImg(c2.src);
  check('チャンネル名をオフにすると画像が変わる', c3.src !== c2.src);
  save('tall-sunset-anon.png', c3.src);
  await clickSeg('横長(Xの投稿向け)'); await clickSeg('ライト');
  const wl = await waitImg(c3.src);
  save('wide-light-anon.png', wl.src);
  await page.click('#share-names'); // 名前を戻す
  await waitImg(wl.src);
  await clickSeg('ダーク');
  await waitImg('');
  // 全期間(年ごとの棒グラフ側)
  await page.select('#share-year', 'all');
  const all = await waitImg('');
  save('wide-dark-all.png', all.src);
  check('全期間でも画像が作られる', all.w === 1200 && all.h === 675);
  check('期間を変えると URL にも反映される', (await page.evaluate(() => location.hash)).includes('year=all'));
  await page.select('#share-year', '2024');
  await waitImg('');

  // ---- 設定が次回も残る ----
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('img.share-img', { timeout: 60000 });
  const kept = await waitImg('');
  check('画像の設定(形・デザイン)は再読み込み後も残る', kept.shape === 'wide' && (await page.evaluate(() => JSON.parse(localStorage.getItem('yt-share-opts')).theme)) === 'dark');

  // ---- 保存(ダウンロード) ----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-dl-'));
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
  await page.click('#share-save');
  let got = null;
  for (let i = 0; i < 50 && !got; i++) { await sleep(200); got = fs.readdirSync(dir).find((f) => f.endsWith('.png')); }
  const buf = got ? fs.readFileSync(path.join(dir, got)) : Buffer.alloc(0);
  check('「画像を保存」で PNG がダウンロードされる', !!got && buf.subarray(1, 4).toString() === 'PNG' && buf.length > 20000, got ? `${got} ${buf.length}B` : '保存されなかった');
  check('保存した画像は 1200×675 の PNG', buf.length > 24 && buf.readUInt32BE(16) === 1200 && buf.readUInt32BE(20) === 675);

  // ---- X の投稿リンク・投稿文 ----
  const x = await page.evaluate(() => { const a = document.querySelector('#share-x'); return { href: a.href, rel: a.rel, target: a.target }; });
  const xu = new URL(x.href);
  check('X の投稿リンク(https://x.com/intent/post)で、新しいタブ・リファラなし', xu.origin + xu.pathname === 'https://x.com/intent/post' && x.target === '_blank' && /noopener/.test(x.rel) && /noreferrer/.test(x.rel));
  const post = xu.searchParams.get('text');
  check('投稿文に回数が入る', post.includes('12,000') && post.includes('2024'), post.replace(/\n/g, ' / '));
  check('投稿文にチャンネル名・動画名は入らない', !/Test channel|Sample video|V00000/.test(x.href));
  check('投稿に宣伝URLとハッシュタグが付く', xu.searchParams.get('url') === 'https://youtube-history-viewer.pages.dev/' && !!xu.searchParams.get('hashtags'));

  // ---- 日本語表示に、英語の言い訳が残っていない / 英語表示に日本語が残らない ----
  await page.evaluate(() => localStorage.setItem('yt-lang', 'en'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('img.share-img', { timeout: 60000 });
  const en = await waitImg('');
  save('wide-dark-en.png', en.src);
  const enText = await text();
  const mainText = await page.evaluate(() => document.getElementById('main').innerText);
  check('英語表示で、シェア画像のページに日本語が残らない', !JP.test(mainText), (mainText.match(JP) || [''])[0]);
  check('英語表示の投稿文は英語', (await page.evaluate(() => new URL(document.querySelector('#share-x').href).searchParams.get('text'))).startsWith('My YouTube Watch Report'));
  await page.click('.seg button[aria-pressed="false"]'); // 縦長
  save('tall-en.png', (await waitImg(en.src)).src);
  await page.evaluate(() => localStorage.setItem('yt-lang', 'ja'));

  // ---- スマホ幅 ----
  await page.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('img.share-img', { timeout: 60000 });
  await waitImg('');
  const mob = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, iw: document.querySelector('img.share-img').getBoundingClientRect().width }));
  check('スマホ幅でも横にはみ出さず、画像が画面に収まる', mob.sw <= mob.cw + 1 && mob.iw <= mob.cw, `scroll ${mob.sw} / 画面 ${mob.cw} / 画像 ${Math.round(mob.iw)}`);
  if (shots) await page.screenshot({ path: path.join(shots, 'mobile-page.png'), fullPage: true });

  const external = externalRequests(requests, origin);
  check('画像を作っても、外部への通信が1件もない', external.length === 0, `全${requests.length}リクエスト${external.length ? ' / ' + external.slice(0, 3).join(', ') : ''}`);
  check('コンソールにエラー/警告がない', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (e) {
  console.error('E2E 例外:', e.message);
  console.error('console:', consoleErrors.slice(0, 5).join(' | '));
  console.error('画面:', (await page.evaluate(() => document.getElementById('main').innerText).catch(() => '')).slice(0, 300));
  check('例外なし', false, e.message);
} finally {
  await browser.close();
  site.close();
}
done();
