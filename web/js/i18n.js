// 日本語 / English の切り替え。キーは日本語の原文(ja はそのまま表示、en は辞書 i18n-en.js で置き換える)。
// 引数は {0} {1} のプレースホルダに差し込む: t('{0}件', [n])
import { EN } from './i18n-en.js';

const KEY = 'yt-lang';
function detect() {
  try { const v = localStorage.getItem(KEY); if (v === 'ja' || v === 'en') return v; } catch { /* */ }
  const nav = (typeof navigator !== 'undefined' && (navigator.languages?.[0] || navigator.language)) || 'en';
  return nav.toLowerCase().startsWith('ja') ? 'ja' : 'en';
}
let lang = detect();
if (typeof document !== 'undefined') document.documentElement.lang = lang;

/** 言語を一度でも選んだか(最初の訪問で言語選択画面を出すかどうかの判定) */
export function hasStoredLang() { try { const v = localStorage.getItem(KEY); return v === 'ja' || v === 'en'; } catch { return false; } }
/** ブラウザの言語から推測した既定の言語(選択画面で最初にフォーカスする側) */
export const guessedLang = () => ((typeof navigator !== 'undefined' && (navigator.languages?.[0] || navigator.language)) || 'en').toLowerCase().startsWith('ja') ? 'ja' : 'en';
export const getLang = () => lang;
export function setLang(l) {
  lang = l === 'ja' ? 'ja' : 'en';
  try { localStorage.setItem(KEY, lang); } catch { /* */ }
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

export function t(key, args) {
  let s = lang === 'en' ? (EN[key] ?? key) : key;
  if (args) s = s.replace(/\{(\d+)\}/g, (_, i) => String(args[i] ?? ''));
  return s;
}

export const locale = () => (lang === 'en' ? 'en-US' : 'ja-JP');
const WD_JA = ['日', '月', '火', '水', '木', '金', '土'];
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const weekdays = () => (lang === 'en' ? WD_EN : WD_JA);
/** 月の表示名: ja '7月' / en 'Jul' */
export const monthName = (m) => (lang === 'en' ? MON_EN[m - 1] : `${m}月`);
/** 年月の表示: ja '2025年7月' / en 'Jul 2025' */
export const yearMonth = (y, m) => (lang === 'en' ? `${MON_EN[m - 1]} ${y}` : `${y}年${m}月`);
/** 年の表示: ja '2025年' / en '2025' */
export const yearLabel = (y) => (lang === 'en' ? String(y) : `${y}年`);

// エンジン(Worker)が返す日本語のエラー文を、英語表示のときだけ置き換える。
const ERR_PATTERNS = [
  [/^(.+) は YYYY-MM-DD 形式で指定してください$/, '{0} must be in YYYY-MM-DD format'],
  [/^(.+) が不正な日付です\(1970〜2999年\)$/, '{0} is not a valid date (1970-2999)'],
  [/^タイムゾーンを解釈できません: (.+)$/, 'Unknown time zone: {0}'],
  [/^不明な設定: (.+)$/, 'Unknown setting: {0}'],
  [/^(.+) が不正です$/, '{0} is invalid'],
  [/^(.+) は真偽値です$/, '{0} must be true or false'],
];
export function tr(msg) {
  if (lang !== 'en' || typeof msg !== 'string') return msg;
  if (msg in EN) return EN[msg];
  for (const [re, en] of ERR_PATTERNS) {
    const m = re.exec(msg);
    if (m) return en.replace(/\{(\d+)\}/g, (_, i) => m[+i + 1]);
  }
  return msg;
}
