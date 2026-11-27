// アプリ設定 (backend/app/settings.py の移植)。設定はブラウザ内 DB の settings テーブルに JSON で保存。
import { Localizer } from './timeutil.js';

/**
 * 生まれ年と学年の基準から、日本の学校年度(4月始まり)の期間を計算する。
 * cohort='april'(4〜12月生まれ)は満6歳になる翌年4月に小学校入学 = 生まれ年+7年の4月。
 * cohort='early'(1〜3月生まれ・早生まれ)は学年が1つ上なので 生まれ年+6年の4月。
 */
export function erasFor(birthYear, cohort) {
  const y = birthYear + (cohort === 'early' ? 6 : 7);
  const era = (key, label, from, years) => ({ key, label, start: `${from}-04-01`, end: `${from + years}-03-31` });
  return [
    era('elementary', '小学生時代', y, 6),
    era('junior', '中学生時代', y + 6, 3),
    era('high', '高校生時代', y + 9, 3),
    era('university', '大学生時代', y + 12, 4), // 4年制の想定
  ];
}

export const DEFAULTS = {
  theme: 'system',
  display_tz: '+01:00',      // '+HH:MM' または IANA 名。既定は元データの CET(UTC+1) 表記
  include_ads: false,        // 広告経由の再生を統計に含める
  include_music: true,
  birth_year: 2000,          // 設定画面で変更する(学校時代の期間の計算に使用)
  school_cohort: 'april',
  eras: erasFor(2000, 'april'),
  repeat_min_views: 5,
  comeback_gap_days: 180,
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };

/** 部分更新を検証して返す。不正値は Error(message)。 */
export function validate(patch) {
  const out = {};
  for (const [k, v0] of Object.entries(patch)) {
    let v = v0;
    if (!(k in DEFAULTS)) {
      if (k === 'show_thumbnails') continue; // ローカル版の設定。ブラウザ版では外部通信を行わないため無視
      throw new Error(`不明な設定: ${k}`);
    }
    if (k === 'theme') { if (!['system', 'light', 'dark'].includes(v)) throw new Error('theme が不正です'); }
    else if (k === 'display_tz') {
      if (typeof v !== 'string') throw new Error('display_tz が不正です');
      new Localizer(v); // 不正なら例外
    } else if (k === 'include_ads' || k === 'include_music') { if (typeof v !== 'boolean') throw new Error(`${k} は真偽値です`); }
    else if (k === 'birth_year') { if (!Number.isInteger(v) || v < 1900 || v > 2100) throw new Error('birth_year が不正です'); }
    else if (k === 'school_cohort') { if (!['april', 'early'].includes(v)) throw new Error('school_cohort が不正です'); }
    else if (k === 'repeat_min_views' || k === 'comeback_gap_days') { if (!Number.isInteger(v) || v < 1 || v > 100000) throw new Error(`${k} が不正です`); }
    else if (k === 'eras') {
      if (!Array.isArray(v) || v.length < 1 || v.length > 12) throw new Error('eras が不正です');
      v = v.map((e) => {
        if (!e || typeof e !== 'object') throw new Error('eras の要素が不正です');
        const label = String(e.label ?? '').trim().slice(0, 30);
        const key = String(e.key ?? '').trim().slice(0, 30) || label;
        if (!label || !DATE_RE.test(e.start ?? '') || !DATE_RE.test(e.end ?? '')) throw new Error('期間の名前と日付(YYYY-MM-DD)を入力してください');
        if (!validDate(e.start) || !validDate(e.end)) throw new Error('日付が不正です');
        if (e.start > e.end) throw new Error(`「${label}」の開始日が終了日より後です`);
        return { key, label, start: e.start, end: e.end };
      });
    }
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
