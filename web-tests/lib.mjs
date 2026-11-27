// E2E 共通部品: 合成データ・静的サーバー・ブラウザ起動・結果表示
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

export const N = 12000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web'); // 配信物(web/)だけを配信する
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/** 公開しても問題ない合成データ(2024-01-01 から1分刻みの視聴 N 件。動画3000本・チャンネル50)。ascii=true で英数字のみ。 */
export function makeFixture({ ascii = false } = {}) {
  const cell = (b) => '<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid"><div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">YouTube<br></p></div>' +
    `<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">${b}</div><div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1 mdl-typography--text-right"></div></div></div>`;
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [vt, ct] = ascii ? ['Sample video ', 'Test channel '] : ['サンプル動画', 'テストチャンネル'];
  const parts = ['<html><head><style>body{}</style></head><body><div class="mdl-grid">'];
  for (let i = N - 1; i >= 0; i--) { // 新しい順(Takeout と同じ)
    const d = new Date(Date.UTC(2024, 0, 1) + i * 60000);
    const h = d.getUTCHours();
    const when = `${mon[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${((h + 11) % 12) + 1}:${String(d.getUTCMinutes()).padStart(2, '0')}:00 ${h >= 12 ? 'PM' : 'AM'} UTC`;
    parts.push(cell(`Watched\xa0<a href="https://www.youtube.com/watch?v=V${String(i % 3000).padStart(10, '0')}">${vt}${i % 3000}</a><br><a href="https://www.youtube.com/channel/UC${i % 50}">${ct}${i % 50}</a><br>${when}<br>`));
  }
  parts.push('</div></body></html>');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-e2e-')), 'watch-history.html');
  fs.writeFileSync(file, parts.join(''));
  return file;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' };
/** 静的サイトを起動(本番の静的ホスティングと同じ条件)。E2E_URL / E2E_BASE で公開サイト・サブパス配信も検証できる。 */
export async function startSite() {
  let base = process.env.E2E_BASE || '/';
  if (process.env.E2E_URL) {
    const u = new URL(process.env.E2E_URL);
    return { origin: u.origin, base: u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`, close() {} };
  }
  const server = http.createServer((req, res) => {
    const pn = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!pn.startsWith(base)) { res.writeHead(404); return res.end('nf'); }
    const p = path.join(root, ('/' + pn.slice(base.length)).replace(/\/$/, '/index.html'));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { origin: `http://127.0.0.1:${server.address().port}`, base, close: () => server.close() };
}

export async function launch(width = 1400, height = 1000) {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', `--window-size=${width},${height}`], defaultViewport: { width, height } });
  const page = await browser.newPage();
  const requests = [];
  const consoleErrors = [];
  const beaconBodies = []; // 訪問数集計(Cloudflare Web Analytics)への送信内容。視聴データが含まれないことを検査する
  page.on('request', (r) => { requests.push(r.url()); if (ANALYTICS_HOSTS.includes(new URL(r.url()).host)) beaconBodies.push(`${r.url()} ${r.postData() ?? ''}`); });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  return { browser, page, requests, consoleErrors, beaconBodies };
}

export function reporter() {
  const fails = [];
  const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); if (!ok) fails.push(name); };
  const done = () => { console.log(fails.length ? `\n失敗 ${fails.length} 件: ${fails.join(', ')}` : '\nすべて合格'); process.exit(fails.length ? 1 : 0); };
  return { check, fails, done };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** 訪問数の集計用(Cloudflare Web Analytics)だけが、外部通信として許可されている。 */
export const ANALYTICS_HOSTS = ['static.cloudflareinsights.com', 'cloudflareinsights.com'];
const isLocal = (url) => ['127.0.0.1', 'localhost'].includes(new URL(url).hostname);
/** 同一オリジン・data:・blob: 以外の通信(解析ホストは含めない)。0件でなければならない。 */
export const externalRequests = (requests, origin) => requests.filter((u) => !(u.startsWith(origin) || u.startsWith('data:') || u.startsWith('blob:')) && !ANALYTICS_HOSTS.includes(new URL(u).host));
export const analyticsRequests = (requests) => requests.filter((u) => ANALYTICS_HOSTS.includes(new URL(u).host));
/** 解析の通信と、その内容の検査。ローカル実行では解析自体が0件、公開サイトでは送信内容に視聴データ・検索語が無いこと。 */
export function checkAnalytics(check, { requests, beaconBodies, origin }, secrets) {
  const a = analyticsRequests(requests);
  if (isLocal(origin)) check('ローカル実行では解析の通信も0件(解析はデプロイ先でだけ動く)', a.length === 0, `${a.length}件`);
  else {
    const leaked = secrets.filter((w) => beaconBodies.some((b) => b.includes(w)));
    check('解析の送信内容に、視聴データ・検索語が含まれない', leaked.length === 0, leaked.length ? `含まれていた: ${leaked.join(', ')}` : `解析への通信 ${a.length}件を検査`);
  }
}
