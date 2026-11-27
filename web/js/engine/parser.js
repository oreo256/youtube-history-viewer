// Google Takeout「視聴履歴.html」のストリーミングパーサ (backend/app/parser.py の移植)
//
// ファイルは巨大な1行 HTML。全体を DOM 化せず、ストリームを読みながら
// `<div class="outer-cell` の境界でブロックに分割し、ブロック単位で正規表現パースする。
// → メモリ使用量はチャンクサイズ程度。DOM(DOMParser) は Worker で使えず、使う必要もない。
import { parseDatetime } from './timeutil.js';

export const CELL_MARK = '<div class="outer-cell';

const HEADER_RE = /<p class="mdl-typography--title">([\s\S]*?)<\/p>/;
const MAIN_RE = /<div class="content-cell[^"]*mdl-cell--6-col[^"]*body-1">([\s\S]*?)<\/div>/;
const CAPTION_RE = /<div class="content-cell[^"]*caption">([\s\S]*?)<\/div>/;
const LINK_RE = /<a href="([^"]*)">([\s\S]*?)<\/a>/g;
const TAG_RE = /<[^>]+>/g;
const WATCHED_AT_RE = /^Watched at (\d{1,2}):(\d{2})\s*([AP]M)$/;
const DETAILS_RE = /<b>Details:<\/b><br>([\s\S]*?)(?:<br><b>|$)/;
const VIDEO_URL_RE = /^https?:\/\/(?:(?:www|m|music)\.)?youtube\.com\/(?:watch\?(?:[^#]*&(?:amp;)?)?v=|shorts\/|live\/)([\w-]{6,})|^https?:\/\/youtu\.be\/([\w-]{6,})/;
const POST_URL_RE = /^https?:\/\/(?:www\.)?youtube\.com\/post\//;
const CHANNEL_URL_RE = /^https?:\/\/(?:www\.)?youtube\.com\/(?:channel\/|@|user\/|c\/)/;

export class ParseError extends Error {}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', emsp: ' ', ensp: ' ', thinsp: ' ', hellip: '…' };
/** HTML エンティティの復元(DOM を使わない軽量版。Takeout が出力する範囲を網羅)。 */
export function unescapeHtml(s) {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);/g, (all, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return all; }
    }
    return NAMED[e] ?? all;
  });
}

/** 検索用正規化: NFKC(全角/半角の統一)+ 小文字化。 */
export const normText = (s) => (s || '').normalize('NFKC').toLowerCase();

const clean = (s) => unescapeHtml(s.replace(TAG_RE, '')).replace(/ /g, ' ').trim();

/** "Watched at HH:MM"(UTC・時刻のみ)から追加視聴の日時を復元する。
 *  先頭は本体の時刻と同一(重複)なので除外し、以降は新しい順に並ぶ「より前の視聴」。時刻が増えたら前日。 */
export function extraTimes(mainTs, wa) {
  let times = wa;
  if (times.length && Math.floor(mainTs / 60) % 1440 === times[0][0] * 60 + times[0][1]) times = times.slice(1);
  const out = [];
  let prevMin = mainTs - (mainTs % 60);
  for (const [h, m] of times) {
    let cand = prevMin - (prevMin % 86400) + h * 3600 + m * 60;
    if (cand > prevMin) cand -= 86400;
    out.push(cand);
    prevMin = cand;
  }
  return out;
}

export function parseCell(cell) {
  const m = MAIN_RE.exec(cell);
  if (!m) throw new ParseError('本文セルが見つかりません');
  const body = m[1];
  const hm = HEADER_RE.exec(cell);
  const header = hm ? clean(hm[1]) : '';
  let source = header.toLowerCase().includes('music') ? 'youtube_music' : 'youtube';

  const segments = body.split('<br>');
  const links = [...body.matchAll(LINK_RE)].map((x) => [x[1], x[2]]);

  let parsed = null;
  for (let i = segments.length - 1; i >= 0 && !parsed; i--) parsed = parseDatetime(clean(segments[i]));
  if (!parsed) throw new ParseError('日時を解釈できません');

  const first = segments[0];
  const lt = first.indexOf('<a ');
  const verb = clean(lt >= 0 ? first.slice(0, lt) : first);

  const wa = [];
  const otherLines = [];
  segments.forEach((seg, i) => {
    const txt = clean(seg);
    const wm = WATCHED_AT_RE.exec(txt);
    if (wm) {
      wa.push([(parseInt(wm[1], 10) % 12) + (wm[3] === 'PM' ? 12 : 0), parseInt(wm[2], 10)]);
      return;
    }
    if (!txt || seg.includes('<a ') || i === 0 || parseDatetime(txt) !== null) return;
    otherLines.push(txt);
  });

  const cm = CAPTION_RE.exec(cell);
  let captionDetails = null;
  if (cm) {
    const dm = DETAILS_RE.exec(cm[1]);
    if (dm) captionDetails = clean(dm[1].replaceAll('&emsp;', ' '));
  }
  const details = [captionDetails, otherLines.join(' / ') || null].filter(Boolean).join(' | ') || null;
  const isAd = !!(captionDetails && captionDetails.toLowerCase().includes('google ads'));

  const rec = {
    kind: 'other', source, ts: parsed.ts, tzLabel: parsed.label, tzKnown: parsed.known, videoId: null, title: null,
    channelKey: null, channelUrl: null, channelName: null, url: null, details, isAd, extraTs: [],
  };

  if (links.length) {
    const href = unescapeHtml(links[0][0]);
    const text = unescapeHtml(links[0][1].replace(TAG_RE, '')).trim();
    const vm = VIDEO_URL_RE.exec(href);
    if (vm) {
      rec.kind = 'watch';
      rec.videoId = vm[1] || vm[2];
      if (href.includes('music.youtube.com')) rec.source = 'youtube_music';
      // 削除済み動画はリンクテキストが URL そのものになる -> タイトル不明(null)で保存
      rec.title = !text || text === href || /^https?:\/\//.test(text) ? null : text;
      for (const [chref0, ctext] of links.slice(1)) {
        const chref = unescapeHtml(chref0);
        if (CHANNEL_URL_RE.test(chref)) {
          rec.channelUrl = rec.channelKey = chref;
          rec.channelName = clean(ctext);
          break;
        }
      }
      rec.extraTs = wa.length ? extraTimes(parsed.ts, wa) : [];
    } else if (POST_URL_RE.test(href)) {
      rec.kind = 'post_view'; rec.url = href;
    } else {
      rec.kind = 'visit'; rec.url = href; rec.isAd = true; // 広告のリンク先など
    }
  } else {
    const v = verb.toLowerCase();
    if (v.includes('ads')) { rec.kind = 'ad_view'; rec.isAd = true; }
    else if (v.includes('shorts creation')) rec.kind = 'shorts_tool';
    else if (v.includes('survey')) rec.kind = 'survey';
    else if (v.includes('no longer available')) rec.kind = 'post_unavailable';
    rec.details = [verb, details].filter(Boolean).join(' | ') || null;
  }
  return rec;
}

// 衝突しにくい 106bit の非暗号ハッシュ(cyrb53 を 2 系統)。再インポート時の同一判定に使う。
function cyrb53(str, seed) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
export function recordKey(rec, extra = false, ts = null) {
  const s = [rec.kind, rec.source, rec.videoId || rec.url || '', rec.channelKey || '', String(ts ?? rec.ts), extra ? 'x' : '', rec.details || ''].join('\x1f');
  return cyrb53(s, 0).toString(36) + cyrb53(s, 1).toString(36) + cyrb53(s, 2).toString(36);
}

/** ストリーム(File/Blob の stream() 等)を逐次読みして { bytesRead, cell } を返す非同期ジェネレータ。 */
export async function* iterCells(stream) {
  const reader = stream.getReader();
  const dec = new TextDecoder('utf-8');
  let buf = '';
  let started = false;
  let read = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (value) { read += value.length; buf += dec.decode(value, { stream: true }); }
      if (done) buf += dec.decode();
      if (!started) {
        const i = buf.indexOf(CELL_MARK);
        if (i < 0) { buf = done ? '' : buf.slice(-CELL_MARK.length); if (done) return; continue; } // ヘッダ(巨大CSS)を保持しない
        buf = buf.slice(i);
        started = true;
      }
      if (done) {
        for (const p of buf.split(CELL_MARK).slice(1)) yield { bytesRead: read, cell: p };
        return;
      }
      const last = buf.lastIndexOf(CELL_MARK); // 最後のブロックは未完の可能性があるため次のチャンクへ持ち越す
      if (last > 0) {
        const parts = buf.slice(0, last).split(CELL_MARK).slice(1);
        buf = buf.slice(last);
        for (const p of parts) yield { bytesRead: read, cell: p };
      }
    }
  } finally {
    reader.releaseLock();
  }
}
