// エンジン(パーサ・インポート・検索・設定・API)のユニットテスト。Node 上で SQLite-wasm(メモリDB)を使う。
import test from 'node:test';
import assert from 'node:assert/strict';
import init from '../node_modules/@sqlite.org/sqlite-wasm/dist/node.mjs';
import { createEngine } from '../web/js/engine/engine.js';
import { ParseError, extraTimes, iterCells, normText, parseCell, unescapeHtml } from '../web/js/engine/parser.js';
import { Localizer, parseDatetime } from '../web/js/engine/timeutil.js';

const sqlite3 = await init();
const newEngine = () => createEngine(sqlite3, new sqlite3.oo1.DB(':memory:'));

// ---------- フィクスチャ ----------
const HEAD = '<html><head><style>body{}</style></head><body><div class="mdl-grid">';
const TAIL = '</div></body></html>';
const cell = (body, header = 'YouTube', details = '') =>
  '<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid">' +
  `<div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">${header}<br></p></div>` +
  `<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">${body}</div>` +
  '<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1 mdl-typography--text-right"></div>' +
  `<div class="content-cell mdl-cell mdl-cell--12-col mdl-typography--caption"><b>Products:</b><br>&emsp;YouTube<br>${details ? `<b>Details:</b><br>&emsp;${details}<br>` : ''}<b>Why is this here?</b><br>&emsp;saved.</div></div></div>`;
const watched = (vid, title, ch, chname, when = 'Nov 27, 2026, 5:53:30 PM CET', { extra = '', header = 'YouTube', details = '' } = {}) => {
  const t = title ?? `https://www.youtube.com/watch?v=${vid}`;
  let b = `Watched\xa0<a href="https://www.youtube.com/watch?v=${vid}">${t}</a><br>`;
  if (ch) b += `<a href="https://www.youtube.com/channel/${ch}">${chname}</a><br>`;
  return cell(b + extra + when + '<br>', header, details);
};
const SAMPLE = HEAD + [
  watched('AAAAAAAAAAA', 'サンプル動画 神機能!!', 'UC1', 'テストチャンネル', 'Nov 27, 2026, 5:53:30 PM CET'),
  watched('AAAAAAAAAAA', 'サンプル動画 神機能!!', 'UC1', 'テストチャンネル', 'Nov 20, 2026, 9:00:00 AM CET'),
  watched('BBBBBBBBBBB', 'Cooking &lt;b&gt; &amp; 料理 tips', 'UC2', 'Chef &amp; Co', 'Jan 2, 2020, 12:05:00 AM CET'),
  watched('CCCCCCCCCCC', null, null, null, 'Dec 31, 2019, 11:59:59 PM CET'),
  watched('DDDDDDDDDDD', 'Ad creative 16x9', null, null, 'Mar 3, 2021, 1:00:00 PM CET', { details: 'From Google Ads' }),
  watched('EEEEEEEEEEE', '繰り返し動画', 'UC1', 'テストチャンネル', 'Mar 10, 2022, 3:10:00 PM CET', { extra: 'Watched at 2:10 PM<br>Watched at 5:30 AM<br>Watched at 11:30 PM<br>' }),
  watched('FFFFFFFFFFF', 'Dance Hall', 'UC3', 'Mrs. GREEN APPLE - Topic', 'Feb 7, 2026, 8:21:53 AM CET', { header: 'YouTube Music' }),
  cell('Viewed\xa0<a href="https://www.youtube.com/post/Ugkx123">https://www.youtube.com/post/Ugkx123</a><br>Nov 1, 2026, 1:00:00 PM CET<br>'),
  cell('Answered survey question<br>Answer: テスト回答<br>Nov 28, 2021, 6:53:13 AM CET<br>', 'YouTube', 'From Google Ads'),
].join('') + TAIL;
const blob = (s) => new Blob([s], { type: 'text/html' });

async function loaded(html = SAMPLE) {
  const e = newEngine();
  const st = await e.importFile(blob(html), 'x.html', () => {});
  return [e, st];
}
const get = (e, path, params = {}) => e.call('GET', path, params);

// ---------- パーサ ----------
test('通常の視聴(HTMLエンティティの復元・UTC換算)', () => {
  const r = parseCell(watched('AAAAAAAAAAA', 'タイトル &amp; 日本語 &lt;b&gt;', 'UC1', 'チャンネル'));
  assert.deepEqual([r.kind, r.videoId, r.title, r.channelName], ['watch', 'AAAAAAAAAAA', 'タイトル & 日本語 <b>', 'チャンネル']);
  assert.equal(r.ts, 1795798410); // 2026-11-27 17:53:30 CET(UTC+1) = 16:53:30 UTC
  assert.equal(r.tzLabel, 'CET');
});
test('削除済み動画はタイトル null で保存される', () => {
  const r = parseCell(watched('CCCCCCCCCCC', null));
  assert.equal(r.kind, 'watch'); assert.equal(r.title, null); assert.equal(r.channelKey, null);
});
test('広告・Music・投稿・アンケート・広告表示', () => {
  assert.ok(parseCell(watched('DDDDDDDDDDD', 'x', null, null, undefined, { details: 'From Google Ads' })).isAd);
  assert.equal(parseCell(watched('FFFFFFFFFFF', 'x', 'UC', 'c', undefined, { header: 'YouTube Music' })).source, 'youtube_music');
  assert.equal(parseCell(cell('Viewed\xa0<a href="https://www.youtube.com/post/Ugk1">https://www.youtube.com/post/Ugk1</a><br>Nov 1, 2026, 1:00:00 PM CET<br>')).kind, 'post_view');
  const s = parseCell(cell('Answered survey question<br>Answer: テスト回答<br>Nov 28, 2021, 6:53:13 AM CET<br>'));
  assert.equal(s.kind, 'survey'); assert.ok(s.details.includes('テスト回答'));
  assert.equal(parseCell(cell('Viewed Ads On YouTube Homepage<br>Nov 26, 2026, 11:24:26 AM CET<br>')).kind, 'ad_view');
});
test('Watched at の追加視聴を復元する', () => {
  const r = parseCell(watched('EEEEEEEEEEE', 'x', 'UC', 'c', 'Mar 10, 2022, 3:10:00 PM CET', { extra: 'Watched at 2:10 PM<br>Watched at 5:30 AM<br>Watched at 11:30 PM<br>' }));
  const utc = (...a) => Date.UTC(a[0], a[1] - 1, a[2], a[3], a[4]) / 1000;
  assert.equal(r.ts, utc(2022, 3, 10, 14, 10));
  assert.deepEqual(r.extraTs, [utc(2022, 3, 10, 5, 30), utc(2022, 3, 9, 23, 30)]);
  assert.deepEqual(extraTimes(utc(2022, 3, 10, 14, 10), []), []);
});
test('日時を解釈できないブロックは ParseError', () => {
  assert.throws(() => parseCell(cell('Watched\xa0<a href="https://www.youtube.com/watch?v=AAAAAAAAAAA">x</a><br>no date<br>')), ParseError);
  assert.equal(parseDatetime('Feb 30, 2020, 1:00:00 PM CET'), null);
});
test('日本語ロケールの日時', () => {
  const exp = parseDatetime('Nov 22, 2019, 6:22:21 AM UTC').ts;
  assert.equal(parseDatetime('2019/11/22 15:22:21 JST').ts, exp);
  assert.equal(parseDatetime('2019年11月22日 15:22:21 JST').ts, exp);
});
test('ストリームのチャンク境界(マルチバイト・マーカー途中)で分断されても同じ結果', async () => {
  const bytes = new TextEncoder().encode(SAMPLE);
  const mk = (n) => new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += n) c.enqueue(bytes.slice(i, i + n)); c.close(); } });
  const collect = async (s) => { const a = []; for await (const x of iterCells(s)) a.push(x.cell); return a; };
  const whole = await collect(mk(10 ** 7)); const tiny = await collect(mk(37)); const one = await collect(mk(1));
  assert.equal(whole.length, 9);
  assert.deepEqual(tiny, whole); assert.deepEqual(one, whole);
});
test('正規化とエンティティ', () => {
  assert.equal(normText('ＡＢＣ ｶﾀｶﾅ'), 'abc カタカナ');
  assert.equal(unescapeHtml('&amp;&#12354;&#x3042;&unknown;'), '&ああ&unknown;');
});
test('表示タイムゾーン: 固定オフセットと IANA(日付境界)', () => {
  const ts = Date.UTC(2019, 11, 31, 22, 59, 59) / 1000; // 2019-12-31 22:59:59 UTC
  assert.equal(new Localizer('+01:00').fields(ts)[2], '2019-12-31 23:59:59');
  assert.equal(new Localizer('Asia/Tokyo').fields(ts)[2], '2020-01-01 07:59:59');
  const tk = new Localizer('Asia/Tokyo');
  assert.equal(tk.dayStart('2020-01-01'), Date.UTC(2019, 11, 31, 15) / 1000);
  const st = new Localizer('Europe/Stockholm'); // 夏時間を考慮
  assert.equal(st.dayStart('2026-07-01'), Date.UTC(2026, 5, 30, 22) / 1000);
  assert.throws(() => new Localizer('Mars/Base'));
});

// ---------- インポート・API ----------
test('インポート件数と再インポートの冪等性', async () => {
  const [e, st] = await loaded();
  assert.equal(st.status, 'completed');
  assert.equal(st.inserted, 11); // 9 ブロック + 追加視聴 2
  assert.equal(get(e, '/meta').records_total, 11);
  const again = await e.importFile(blob(SAMPLE), 'x.html', () => {});
  assert.deepEqual([again.inserted, again.duplicates, again.errors], [0, 11, 0]);
});
test('同じ動画の複数回視聴は保持される / 削除済み動画も保存される', async () => {
  const [e] = await loaded();
  assert.equal(get(e, '/history', { q: 'サンプル動画' }).total, 2);
  const d = get(e, '/history', { to: '2019-12-31' });
  assert.equal(d.total, 1); assert.ok(d.items[0].title_missing); assert.equal(d.items[0].channel_id, null);
});
test('統計は広告を除外し、視聴時間を返さない', async () => {
  const [e] = await loaded();
  const d = get(e, '/dashboard/summary');
  assert.equal(d.watch_time_available, false);
  assert.equal(d.total_views, 8); // 広告(D)は除外
  assert.ok(d.oldest.local.startsWith('2019-12-31')); assert.ok(d.newest.local.startsWith('2026-11-27'));
});
const SEARCHES = [
  ['神機能', 'title', 2], ['機能', 'title', 2], ['能', 'title', 2], ['テストチ', 'channel', 5], ['テストチャンネル', 'both', 5],
  ['cooking 料理', 'title', 1], ['ＣＯＯＫＩＮＧ', 'title', 1], ['co', 'channel', 1], ['存在しない語句', 'both', 0],
];
for (const [q, scope, n] of SEARCHES) {
  test(`日本語の部分一致検索: 「${q}」(${scope}) → ${n}件`, async () => {
    const [e] = await loaded();
    assert.equal(get(e, '/history', { q, scope }).total, n);
  });
}
test('検索語の特殊文字で壊れない(FTS 構文・LIKE ワイルドカード・SQL インジェクション)', async () => {
  const [e] = await loaded();
  for (const q of ['"', "'", '%', '_', '\\', 'a OR b', 'NEAR(', '*', 'title:x', "';DROP TABLE history;--"]) {
    assert.doesNotThrow(() => get(e, '/history', { q }), q);
  }
  assert.equal(get(e, '/meta').records_total, 11);
});
test('ページング・並び順・日付/種別フィルタ', async () => {
  const [e] = await loaded();
  const a = get(e, '/history', { order: 'asc', page_size: 3 });
  assert.ok(a.items[0].ts <= a.items[1].ts); assert.equal(a.pages, 3); assert.equal(get(e, '/history', { order: 'asc', page_size: 3, page: 3 }).items.length, 2);
  assert.equal(get(e, '/history', { from: '2026-11-27', to: '2026-11-27' }).total, 1);
  assert.equal(get(e, '/history', { kind: 'all' }).total, 11);
  assert.equal(get(e, '/history', { kind: 'ads' }).total, 2);
  assert.equal(get(e, '/history', { kind: 'nonvideo' }).total, 2);
  assert.throws(() => get(e, '/history', { from: '2026-13-01' }), /不正/);
  assert.throws(() => get(e, '/history', { from: '0000-01-01' }), /不正/);
});
test('追加視聴は分精度として区別される', async () => {
  const [e] = await loaded();
  const items = get(e, '/history', { q: '繰り返し', kind: 'all' }).items;
  assert.deepEqual(items.map((i) => i.precision).sort(), ['m', 'm', 's']);
});
test('時系列は欠損年をゼロ埋めし、ヒートマップは日別件数を返す', async () => {
  const [e] = await loaded();
  const y = get(e, '/dashboard/timeseries', { granularity: 'year' }).points;
  assert.equal(y[0].key, '2019'); assert.equal(y.reduce((a, p) => a + p.views, 0), 8); assert.equal(y.find((p) => p.key === '2023').views, 0);
  assert.equal(get(e, '/dashboard/heatmap', { year: '2026' }).days['2026-11-27'], 1);
});
test('思い出API: 最初の記録・N年前の今日・各種一覧', async () => {
  const [e] = await loaded();
  assert.equal(get(e, '/memories/first').first.date, '2019-12-31');
  const otd = get(e, '/memories/on-this-day', { date: '2026-11-27', years: '1,5' });
  assert.deepEqual(otd.results.map((r) => r.total), [0, 0]);
  assert.ok(get(e, '/memories/random-day').found);
  assert.equal(get(e, '/memories/years').years[0].year, 2019);
  assert.equal(get(e, '/memories/first-seen/channels').total, 3);
  for (const p of ['/memories/repeats', '/memories/comebacks', '/memories/trends']) assert.doesNotThrow(() => get(e, p, { min_views: '2', gap_days: '30', min_prior: '1' }), p);
});
test('設定変更: 広告を含める・タイムゾーン変更で再集計される', async () => {
  const [e] = await loaded();
  e.call('PUT', '/settings', {}, { include_ads: true });
  assert.equal(get(e, '/dashboard/summary').total_views, 9);
  e.call('PUT', '/settings', {}, { display_tz: 'Asia/Tokyo' });
  assert.ok(get(e, '/dashboard/summary').oldest.local.startsWith('2020-01-01 07:59:59'));
  assert.throws(() => e.call('PUT', '/settings', {}, { display_tz: 'Mars/Base' }), /タイムゾーン/);
  assert.doesNotThrow(() => e.call('PUT', '/settings', {}, { eras: [], birth_year: 2000 })); // 旧バージョンの設定キーは無視される
  assert.throws(() => e.call('PUT', '/settings', {}, { unknown: 1 }), /不明な設定/);
});
test('データ削除(reset)で空になり、設定は残る', async () => {
  const [e] = await loaded();
  e.call('PUT', '/settings', {}, { include_ads: true });
  e.call('POST', '/reset');
  assert.equal(get(e, '/meta').has_data, false);
  assert.equal(get(e, '/settings').include_ads, true);
  const st = await e.importFile(blob(SAMPLE), 'x.html', () => {});
  assert.equal(st.inserted, 11);
});
test('不正な HTML は取り込めない旨(0件)が分かる / 壊れたブロックはエラーとして数える', async () => {
  const [, st0] = await loaded('<html><body>no history here</body></html>');
  assert.deepEqual([st0.records, st0.errors], [0, 0]);
  const broken = HEAD + cell('Watched\xa0<a href="https://www.youtube.com/watch?v=AAAAAAAAAAA">x</a><br>no date<br>') + watched('BBBBBBBBBBB', 'ok', 'UC', 'c') + TAIL;
  const [e, st] = await loaded(broken);
  assert.deepEqual([st.records, st.errors], [1, 1]);
  assert.equal(get(e, '/import/errors').errors.length, 1);
});

// ---------- 中断と再開(複数バッチ) ----------
function big(n) {
  const out = [HEAD];
  for (let i = 0; i < n; i++) {
    const t = Date.UTC(2024, 0, 1) / 1000 + i * 60;
    const d = new Date(t * 1000);
    const when = `${d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${((d.getUTCHours() + 11) % 12) + 1}:${String(d.getUTCMinutes()).padStart(2, '0')}:00 ${d.getUTCHours() >= 12 ? 'PM' : 'AM'} UTC`;
    out.push(watched(`V${String(i % 3000).padStart(10, '0')}`, `動画${i % 3000}`, `UC${i % 50}`, `ch${i % 50}`, when));
  }
  return out.join('') + TAIL;
}
test('中断しても取り込み済み分は保存され、再インポートで続きから重複なく完了する', async () => {
  const html = big(13000); // BATCH(5000) を超える
  const e = newEngine();
  let cancelled = false;
  const st = await e.importFile(blob(html), 'big.html', (p) => { if (!cancelled && p.records >= 5000) { cancelled = true; e.cancelImport(); } });
  assert.equal(st.status, 'cancelled');
  const partial = get(e, '/meta').records_total;
  assert.ok(partial >= 5000 && partial < 13000, `partial=${partial}`);
  const st2 = await e.importFile(blob(html), 'big.html', () => {});
  assert.equal(st2.status, 'completed');
  assert.equal(get(e, '/meta').records_total, 13000);
  assert.equal(st2.duplicates, partial);
});

// ---------- CSP(外部通信の許可範囲) ----------
import fs from 'node:fs';
test('CSP: 外部ホストは Cloudflare Web Analytics の2つだけ(index.html の meta と _headers で一致)', () => {
  const dir = new URL('../web/', import.meta.url);
  const meta = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(fs.readFileSync(new URL('index.html', dir), 'utf8'))[1];
  const header = /Content-Security-Policy: (.+)/.exec(fs.readFileSync(new URL('_headers', dir), 'utf8'))[1];
  const hosts = (csp) => [...csp.matchAll(/https?:\/\/[^\s;]+/g)].map((m) => m[0]).sort();
  const expected = ['https://cloudflareinsights.com', 'https://static.cloudflareinsights.com'];
  assert.deepEqual(hosts(meta), expected);
  assert.deepEqual(hosts(header), expected);
  for (const csp of [meta, header]) {
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /script-src 'self' 'wasm-unsafe-eval' https:\/\/static\.cloudflareinsights\.com/);
    assert.match(csp, /connect-src 'self' https:\/\/cloudflareinsights\.com/);
    assert.doesNotMatch(csp, /img-src[^;]*https:/); // 画像は外部から読み込まない(サムネイル等)
    assert.doesNotMatch(csp, /'unsafe-inline'|'unsafe-eval'/);
  }
});
