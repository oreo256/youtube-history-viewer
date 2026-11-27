// E2E(解析の再現): 本番では Cloudflare Pages がページに自動で差し込む Web Analytics のスクリプトを、ここでは手動で差し込み、
//  1) このアプリの CSP で止められずに動くこと
//  2) 取り込み・検索・画面遷移の最中に、視聴データ・検索語・ファイル名が一切送られないこと
// を実ブラウザで確認する。ダミーのトークンで Cloudflare に接続する(集計には影響しない)。ネットワークが必要。
// 使い方: node web-tests/e2e-analytics.mjs
import { ANALYTICS_HOSTS, externalRequests, launch, makeFixture, reporter, sleep, startSite } from './lib.mjs';

const { check, done } = reporter();
const site = await startSite();
const url = `${site.origin}${site.base}`;
const file = makeFixture({ ascii: true });
const { browser, page, requests, consoleErrors, beaconBodies } = await launch(1400, 1000);
await page.evaluateOnNewDocument(() => {
  localStorage.setItem('yt-lang', 'en'); localStorage.setItem('yt-tour-welcome', '1'); localStorage.setItem('yt-tour-dashboard', '1');
  document.addEventListener('DOMContentLoaded', () => { // 本番の自動差し込みと同じ形(外部 script + data-cf-beacon)
    const s = document.createElement('script');
    s.defer = true; s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    s.setAttribute('data-cf-beacon', JSON.stringify({ token: '0'.repeat(32), spa: true }));
    document.body.append(s);
  });
});
const waitText = (t, timeout = 60000) => page.waitForFunction((x) => document.body.innerText.includes(x), { timeout }, t);

try {
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('.dropzone', { timeout: 60000 });
  await (await page.$('input[type=file]')).uploadFile(file);
  await waitText('Total watches');
  const SECRET = 'Sample video 12';
  await page.goto(`${url}#/history?q=${encodeURIComponent(SECRET)}&channel=7`, { waitUntil: 'load' });
  await waitText('records', 30000);
  for (const r of ['videos?q=Test%20channel', 'channels/3', 'memories/random', 'calendar?month=2024-01&day=2024-01-05']) { await page.goto(`${url}#/${r}`, { waitUntil: 'load' }); await sleep(1200); }
  await page.goto('about:blank'); await sleep(2500); // ページを離れる(送信のきっかけ)

  const analytics = requests.filter((u) => ANALYTICS_HOSTS.includes(new URL(u).host));
  check('解析スクリプトが CSP に止められず読み込まれ、通信が行われる', analytics.some((u) => u.includes('beacon.min.js')) && analytics.some((u) => u.includes('/cdn-cgi/rum')), `${analytics.length}件`);
  check('CSP 違反のエラーがコンソールに出ない', !consoleErrors.some((e) => /Content Security Policy|Refused to/i.test(e)), consoleErrors.slice(0, 2).join(' | '));
  const secrets = ['Sample video', 'Test channel', 'V0000000', 'watch-history', 'SECRET', 'q=', 'channel=7', 'history?', 'videos?', 'memories', 'calendar', '2024-01'];
  const leaked = secrets.filter((w) => beaconBodies.some((b) => b.includes(w)));
  check('解析の送信内容に、視聴データ・検索語・ページ内の画面名・ファイル名が含まれない', leaked.length === 0, leaked.length ? `含まれていた: ${leaked.join(', ')}` : `${beaconBodies.length}件の送信を検査`);
  const locs = beaconBodies.flatMap((b) => [...b.matchAll(/"location":"([^"]*)"/g)].map((m) => m[1]));
  check('送られる URL に「#」以降が含まれない', locs.every((l) => !l.includes('#')), [...new Set(locs)].slice(0, 2).join(' '));
  const other = externalRequests(requests, site.origin);
  check('解析の2ホスト以外への通信が1件もない', other.length === 0, other.slice(0, 3).join(', '));
} catch (e) {
  console.error('E2E 例外:', e.message);
  check('例外なく完了', false, e.message);
} finally {
  await browser.close();
  site.close();
}
done();
