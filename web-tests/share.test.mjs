// シェア画像の判定ロジック(視聴タイプ・日付表記)のテスト。描画そのものは e2e-share.mjs で実ブラウザで確認する。
import test from 'node:test';
import assert from 'node:assert/strict';
import { persona, plainDate } from '../web/js/share-card.js';
import { setLang } from '../web/js/i18n.js';

const hours = (map) => Array.from({ length: 24 }, (_, i) => map[i] ?? 0);

test('視聴タイプ: 時間帯ごとの視聴の濃さで決まる', () => {
  assert.equal(persona(hours({ 1: 50, 2: 40, 14: 10 })).id, 'late');
  assert.equal(persona(hours({ 6: 30, 7: 30, 22: 5 })).id, 'morning');
  assert.equal(persona(hours({ 12: 10, 13: 10, 14: 10, 15: 10 })).id, 'day');
  assert.equal(persona(hours({ 18: 20, 19: 20, 23: 1 })).id, 'evening');
  assert.equal(persona(hours({ 22: 100, 23: 80, 9: 5 })).id, 'night');
});
test('視聴タイプ: ピークの時間帯を返す / 視聴ゼロなら null', () => {
  assert.equal(persona(hours({ 21: 5, 22: 9, 23: 3 })).peak, 22);
  assert.equal(persona(hours({})), null);
});
test('視聴タイプ: 1時間だけに集中していても、枠の広さに左右されない(3時間の夜型 vs 7時間の日中型)', () => {
  const p = persona(hours({ 22: 30, 23: 30, 21: 30, 10: 40, 11: 40, 12: 40, 13: 40, 14: 40, 15: 40, 16: 40 }));
  assert.equal(p.id, 'day'); // 1時間あたり: 夜 30、日中 40
});
test('日付表記: 日本語と英語', () => {
  setLang('ja'); assert.equal(plainDate('2025-03-14'), '2025年3月14日');
  setLang('en'); assert.equal(plainDate('2025-03-14'), 'Mar 14, 2025');
});
