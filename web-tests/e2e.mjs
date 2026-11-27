// E2E(日本語表示): 実ブラウザ(Chrome)で、ファイル選択 → ブラウザ内インポート → 画面表示 → 再読み込み後の永続化 を検証する。
// 併せて「外部への通信が1件もない」ことを全リクエストの監視で確認する。
// 使い方: node web-tests/e2e.mjs [視聴履歴.html] [--shots=出力ディレクトリ]
//   ファイル省略時は、合成した 12,000 件のサンプルで検証する(個人データ不要)。
//   E2E_URL=https://... を指定すると、デプロイ済みの公開サイトを検証できる。
import fs from 'node:fs';
import path from 'node:path';
import { N, checkAnalytics, externalRequests, launch, makeFixture, reporter, startSite } from './lib.mjs';

let file = process.argv.slice(2).find((a) => !a.startsWith('--'));
const synthetic = !file;
if (synthetic) file = makeFixture();
const shots = (process.argv.find((a) => a.startsWith('--shots=')) || '').slice(8);
const site = await startSite();
const { origin, base } = site;
const server = { close: site.close };
const { check, fails, done } = reporter();

const { browser, page, requests, consoleErrors, beaconBodies } = await launch();
// 日本語表示・初回ガイドなし(ガイドは e2e-i18n.mjs で検証)
await page.evaluateOnNewDocument(() => { localStorage.setItem('yt-lang', 'ja'); localStorage.setItem('yt-tour-welcome', '1'); localStorage.setItem('yt-tour-dashboard', '1'); });
const text = () => page.evaluate(() => document.body.innerText);
const waitText = (t, timeout = 120000) => page.waitForFunction((x) => document.body.innerText.includes(x), { timeout }, t);
const shot = async (n) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${n}.png`) }); } };

try {
  await page.goto(`${origin}${base}`, { waitUntil: 'load' });
  await page.waitForSelector('.dropzone', { timeout: 60000 });
  check('初回はインポート画面(ウェルカム)が出る', (await text()).includes('視聴履歴を振り返ろう'));
  await shot('01-welcome');

  const t0 = Date.now();
  const input = await page.$('input[type=file]');
  await input.uploadFile(path.resolve(file));
  await waitText('累計視聴回数');
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const t = await text();
  check('インポート後にダッシュボードが表示される', t.includes('累計視聴回数'), `${secs}s`);
  const nTotal = synthetic ? N.toLocaleString('ja-JP') : null;
  if (synthetic) {
    check(`累計視聴回数が一致 (${nTotal})`, t.includes(nTotal));
    check('ユニーク動画数が一致 (3,000)', t.includes('3,000'));
    check('ユニークチャンネル数が一致 (50)', /ユニークチャンネル\s*50/.test(t));
  }
  check('視聴時間は推測表示しない', t.includes('表示できません'));
  await new Promise((r) => setTimeout(r, 1500));
  await shot('02-dashboard');

  // 再読み込み: ブラウザ内 DB(OPFS)に残っていれば、インポート画面を経ずに直接ダッシュボードが出る
  await page.reload({ waitUntil: 'load' });
  await waitText('累計視聴回数', 60000).catch(() => {});
  check('再読み込み後もデータが残っている(永続化)', synthetic ? (await text()).includes(nTotal) : (await text()).includes('累計視聴回数'));

  // 日本語の部分一致検索 (2文字)
  await page.goto(`${origin}${base}#/history`, { waitUntil: 'load' });
  await page.waitForSelector('.search input');
  const q = synthetic ? 'サンプル動画12' : '料理';
  await page.type('.search input', q);
  await page.waitForFunction((n) => /[\d,]+ 件/.test(document.body.innerText) && !document.body.innerText.includes(`${n} 件`), { timeout: 20000 }, synthetic ? N.toLocaleString('ja-JP') : '0');
  const ht = await text();
  check(`履歴ページで「${q}」を部分一致検索できる`, /([\d,]+) 件/.test(ht) && ht.includes(q.slice(0, 3)), (ht.match(/([\d,]+) 件/) || [])[0]);
  await shot('03-history');

  for (const r of ['calendar', 'channels', 'videos', 'memories', 'memories/years', 'memories/trends', 'memories/comebacks', 'memories/random', 'settings']) {
    await page.goto(`${origin}${base}#/${r}`, { waitUntil: 'load' });
    await new Promise((res) => setTimeout(res, 1800));
    const tx = await text();
    check(`/${r} が描画される`, !tx.includes('読み込みに失敗') && tx.includes('視聴履歴アーカイブ') && !tx.includes('読み込み中'));
    if (r === 'settings') await shot('06-settings');
  }
  // 再インポート: 重複しない
  await page.goto(`${origin}${base}#/settings`, { waitUntil: 'load' });
  await page.waitForSelector('input[type=file]');
  await (await page.$('input[type=file]')).uploadFile(path.resolve(file));
  await waitText('重複スキップ', 120000);
  const rt = await text();
  check('再インポートで新規0件(重複しない)', rt.includes('新規 0') && !rt.includes('重複スキップ 0'));

  // ダークモード
  await page.goto(`${origin}${base}#/dashboard`, { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.setItem('yt-theme', 'dark'); document.documentElement.dataset.theme = 'dark'; });
  await new Promise((r) => setTimeout(r, 1500));
  await shot('05-dark');

  const external = externalRequests(requests, origin);
  checkAnalytics(check, { requests, beaconBodies, origin }, ['サンプル動画', 'テストチャンネル', 'サンプル動画12', 'V0000000']);
  check('外部への通信が1件もない(解析の2ホストを除く)', external.length === 0, `全${requests.length}リクエスト${external.length ? ' / 外部: ' + external.slice(0, 3).join(', ') : ''}`);
  check('コンソールにエラー/警告がない', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (e) {
  console.error('E2E 例外:', e.message);
  fails.push('exception');
  await shot('error').catch(() => {});
} finally {
  await browser.close();
  server.close();
}
done();
