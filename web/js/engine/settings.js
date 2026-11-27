// アプリ設定 (backend/app/settings.py の移植)。設定はブラウザ内 DB の settings テーブルに JSON で保存。
import { Localizer } from './timeutil.js';

export const DEFAULTS = {
  theme: 'system',
  display_tz: '+01:00',      // '+HH:MM' または IANA 名。既定は元データの CET(UTC+1) 表記
  include_ads: false,        // 広告経由の再生を統計に含める
  include_music: true,
  repeat_min_views: 5,
  comeback_gap_days: 180,
};

// 過去のバージョンが保存・送信していた設定。互換のため受け取っても無視する。
const LEGACY_KEYS = ['show_thumbnails', 'birth_year', 'school_cohort', 'eras'];

/** 部分更新を検証して返す。不正値は Error(message)。 */
export function validate(patch) {
  const out = {};
  for (const [k, v0] of Object.entries(patch)) {
    let v = v0;
    if (!(k in DEFAULTS)) {
      if (LEGACY_KEYS.includes(k)) continue;
      throw new Error(`不明な設定: ${k}`);
    }
    if (k === 'theme') { if (!['system', 'light', 'dark'].includes(v)) throw new Error('theme が不正です'); }
    else if (k === 'display_tz') {
      if (typeof v !== 'string') throw new Error('display_tz が不正です');
      new Localizer(v); // 不正なら例外
    } else if (k === 'include_ads' || k === 'include_music') { if (typeof v !== 'boolean') throw new Error(`${k} は真偽値です`); }
    else if (k === 'repeat_min_views' || k === 'comeback_gap_days') { if (!Number.isInteger(v) || v < 1 || v > 100000) throw new Error(`${k} が不正です`); }
    out[k] = v;
  }
  return out;
}

export function load(db) {
  const s = JSON.parse(JSON.stringify(DEFAULTS));
  for (const r of db.all('SELECT key, value FROM settings')) {
    if (r.key in DEFAULTS) { try { s[r.key] = JSON.parse(r.value); } catch { /* */ } }
  }
  return s;
}

export function save(db, patch) {
  const clean = validate(patch);
  for (const [k, v] of Object.entries(clean)) db.run('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)', [k, JSON.stringify(v)]);
  return clean;
}
