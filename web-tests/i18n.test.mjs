// 翻訳の抜け漏れ検出: コード中の t('日本語') がすべて英語辞書にあり、{0} などの差し込みが一致していること。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EN } from '../web/js/i18n-en.js';

const root = path.resolve(import.meta.dirname, '../web/js');
const JP = /[぀-ヿ一-鿿＀-￯]/;
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (p.endsWith('.js') && !p.endsWith('i18n-en.js') && !p.endsWith('i18n.js')) files.push(p); } })(root);

const unescape = (raw) => new Function(`return '${raw}'`)();
const used = new Map(); // key -> ファイル
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) used.set(unescape(m[1]), path.relative(root, f));
}
// ROUTES(app.js)は t() の外で定義されているが、表示時に t() へ通す
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
for (const m of app.matchAll(/\['(\w+)', '([^']+)', '\w+', \(\) => import/g)) used.set(m[2], 'app.js(ROUTES)');
// t() を通さず「辞書だけ」で管理する文言(エンジンが返すエラー文・種別ラベル等)は、ソース中に引用符付きの文字列として現れれば「使用中」とみなす
const allSrc = [];
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (f.name !== 'vendor') walk(p); } else if (p.endsWith('.js') && !p.endsWith('i18n-en.js')) allSrc.push(fs.readFileSync(p, 'utf8')); } })(root);
const appears = (k) => allSrc.some((s) => s.includes(`'${k}'`) || s.includes(`\`${k}`) || s.includes(`'${k.replace(/\n/g, '\\n')}'`));

const ph = (s) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join(',');

test('コード中の日本語キーすべてに英訳がある', () => {
  const missing = [...used].filter(([k]) => JP.test(k) && !(k in EN)).map(([k, f]) => `${f}: ${k}`);
  assert.deepEqual(missing, []);
});
test('英訳の差し込み位置({0},{1}…)が原文と一致する', () => {
  const bad = Object.entries(EN).filter(([k, v]) => ph(k) !== ph(v)).map(([k, v]) => `${k}  =>  ${v}`);
  assert.deepEqual(bad, []);
});
test('辞書に使われていないキーが残っていない', () => {
  const unused = Object.keys(EN).filter((k) => !used.has(k) && !appears(k));
  assert.deepEqual(unused, []);
});
test('英訳に日本語が混ざっていない(固有名を除く)', () => {
  const allowed = new Set(['視聴履歴.html']);
  const bad = Object.entries(EN).filter(([, v]) => JP.test(v.replace(/視聴履歴\.html/g, ''))).map(([k, v]) => v);
  assert.deepEqual(bad, []);
});
