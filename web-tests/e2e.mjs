// E2E: 実ブラウザ(Chrome)で、ファイル選択 → ブラウザ内インポート → 画面表示 → 再読み込み後の永続化 を検証する。
// 併せて「外部への通信が1件もない」ことを全リクエストの監視で確認する。
// 使い方: node web-tests/e2e.mjs [視聴履歴.html] [--shots=出力ディレクトリ]
//   ファイル省略時は、合成した 12,000 件のサンプルで検証する(個人データ不要)。
//   E2E_URL=https://... を指定すると、デプロイ済みの公開サイトを検証できる。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');  // 配信物(web/)だけを静的配信する
let file = process.argv.slice(2).find((a) => !a.startsWith('--'));
const synthetic = !file;
const N = 12000;
if (synthetic) { // 公開しても問題ない合成データ(2024-01-01 から1分刻みの視聴 N 件。動画は3000本・チャンネルは50)
  const cell = (b) => '<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid"><div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">YouTube<br></p></div>' +
    `<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">${b}</div><div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1 mdl-typography--text-right"></div></div></div>`;
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const parts = ['<html><head><style>body{}</style></head><body><div class="mdl-grid">'];
  for (let i = N - 1; i >= 0; i--) { // 新しい順(Takeout と同じ)
    const d = new Date(Date.UTC(2024, 0, 1) + i * 60000);
    const h = d.getUTCHours();
    const when = `${mon[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${((h + 11) % 12) + 1}:${String(d.getUTCMinutes()).padStart(2, '0')}:00\u202f${h >= 12 ? 'PM' : 'AM'} UTC`;
    parts.push(cell(`Watched\xa0<a href="https://www.youtube.com/watch?v=V${String(i % 3000).padStart(10, '0')}">サンプル動画${i % 3000}</a><br><a href="https://www.youtube.com/channel/UC${i % 50}">テストチャンネル${i % 50}</a><br>${when}<br>`));
  }
  parts.push('</div></body></html>');
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-e2e-')), 'watch-history.html');
  fs.writeFileSync(file, parts.join(''));
}
const shots = (process.argv.find((a) => a.startsWith('--shots=')) || '').slice(8);
let base = process.env.E2E_BASE || '/';
// E2E_BASE=/repo名/ を指定すると、サブパス配信(GitHub Pages 等)の動作を検証できる

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// 配信は静的ファイルのみ(本番の静的ホスティングと同じ条件)
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const pn = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!pn.startsWith(base)) { res.writeHead(404); return res.end('nf'); }
  const p = path.join(root, ('/' + pn.slice(base.length)).replace(/\/$/, '/index.html'));
  if (!p.startsWith(root) || p.includes('node_modules') || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
let origin;
if (process.env.E2E_URL) { const u = new URL(process.env.E2E_URL); origin = u.origin; base = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`; }
else { await new Promise((r) => server.listen(0, '127.0.0.1', r)); origin = `http://127.0.0.1:${server.address().port}`; }

const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); if (!ok) fails.push(name); };

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--window-size=1400,1000'], defaultViewport: { width: 1400, height: 1000 } });
const page = await browser.newPage();
const requests = [];
const consoleErrors = [];
page.on('request', (r) => requests.push(r.url()));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(String(e)));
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

  for (const r of ['calendar', 'channels', 'videos', 'memories', 'memories/years', 'memories/eras', 'memories/trends', 'memories/comebacks', 'memories/random', 'settings']) {
    await page.goto(`${origin}${base}#/${r}`, { waitUntil: 'load' });
    await new Promise((res) => setTimeout(res, 1800));
    const tx = await text();
    check(`/${r} が描画される`, !tx.includes('読み込みに失敗') && tx.includes('視聴履歴アーカイブ') && !tx.includes('読み込み中'));
    if (r === 'settings') await shot('06-settings');
  }
  await page.goto(`${origin}${base}#/memories/eras`, { waitUntil: 'load' });
  await waitText('学校時代'); await new Promise((r) => setTimeout(r, 1500));
  check('記録のない期間が「記録がありません」と明示される', (await text()).includes('この期間には視聴履歴の記録がありません'));
  await shot('04-eras');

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

  const external = requests.filter((u) => !(u.startsWith(origin) || u.startsWith('data:') || u.startsWith('blob:')));
  check('外部への通信が1件もない', external.length === 0, `全${requests.length}リクエスト${external.length ? ' / 外部: ' + external.slice(0, 3).join(', ') : ''}`);
  check('コンソールにエラー/警告がない', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (e) {
  console.error('E2E 例外:', e.message);
  fails.push('exception');
  await shot('error').catch(() => {});
} finally {
  await browser.close();
  server.close();
}
console.log(fails.length ? `\n失敗 ${fails.length} 件: ${fails.join(', ')}` : '\nすべて合格');
process.exit(fails.length ? 1 : 0);
