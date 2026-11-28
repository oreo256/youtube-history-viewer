// シェア画像の描画(Canvas)。外部ライブラリ・外部フォント・外部画像は使わず、すべてこのブラウザの中で描く。
// DOM に依存しない関数だけで作ってあり、persona() などの判定は Node のテストからも呼べる。
import { t, getLang, monthName } from './i18n.js';
import { fmt } from './util.js';

export const SIZES = { wide: { w: 1200, h: 675 }, tall: { w: 1080, h: 1350 } };
// 端末に入っているフォントだけを使う(Mac / Windows / Android / iOS それぞれの日本語フォントへ順に切り替わる)
const FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Yu Gothic","Noto Sans JP","Noto Sans CJK JP","Meiryo",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';

export const THEMES = {
  dark: { bg: ['#0b1020', '#18265a'], glow: '#5aa9ff', text: '#ffffff', sub: 'rgba(255,255,255,.66)', panel: 'rgba(255,255,255,.07)', accent: '#5aa9ff', onAccent: '#08101f',
    heat: ['rgba(255,255,255,.09)', '#1f4c88', '#2f80d8', '#5aa9ff', '#c2e0ff'], dim: 'rgba(255,255,255,.2)' },
  light: { bg: ['#f7f9fd', '#dfe9fb'], glow: '#7db4f5', text: '#14161c', sub: 'rgba(20,22,28,.62)', panel: 'rgba(20,50,110,.07)', accent: '#1f6fd9', onAccent: '#ffffff',
    heat: ['rgba(20,50,110,.08)', '#c8defb', '#86b7f4', '#3b86e6', '#124a9c'], dim: 'rgba(20,50,110,.16)' },
  sunset: { bg: ['#2b1046', '#e0523f'], glow: '#ffb36b', text: '#ffffff', sub: 'rgba(255,255,255,.76)', panel: 'rgba(255,255,255,.13)', accent: '#ffd166', onAccent: '#3a1450',
    heat: ['rgba(255,255,255,.15)', 'rgba(255,209,102,.36)', 'rgba(255,209,102,.62)', '#ffd166', '#fff4c9'], dim: 'rgba(255,255,255,.24)' },
};
export const THEME_LABELS = { dark: 'ダーク', light: 'ライト', sunset: 'サンセット' };

// ---------- 視聴タイプ(いちばん集中している時間帯から決める) ----------
const WINDOWS = [
  { id: 'late', hours: [0, 1, 2, 3, 4], emoji: '🦉', label: '深夜型' },
  { id: 'morning', hours: [5, 6, 7, 8, 9], emoji: '🌅', label: '朝型' },
  { id: 'day', hours: [10, 11, 12, 13, 14, 15, 16], emoji: '☀️', label: '日中型' },
  { id: 'evening', hours: [17, 18, 19, 20], emoji: '🌇', label: '夕方型' },
  { id: 'night', hours: [21, 22, 23], emoji: '🌙', label: '夜型' },
];
/** 24時間の視聴回数 → 視聴タイプとピーク時間帯。1時間あたりの視聴の濃さが最も高い時間帯の枠を選ぶ。視聴が無ければ null。 */
export function persona(hours) {
  const total = hours.reduce((a, b) => a + b, 0);
  if (!total) return null;
  let best = null;
  for (const w of WINDOWS) {
    const density = w.hours.reduce((a, hr) => a + hours[hr], 0) / w.hours.length;
    if (!best || density > best.density) best = { ...w, density };
  }
  const peak = hours.indexOf(Math.max(...hours));
  return { id: best.id, emoji: best.emoji, label: best.label, peak, window: best.hours };
}

/** 'YYYY-MM-DD' → ja '2025年3月14日' / en 'Mar 14, 2025' */
export function plainDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return getLang() === 'en' ? `${monthName(m)} ${d}, ${y}` : `${y}年${m}月${d}日`;
}

// ---------- 描画の部品 ----------
function rr(c, x, y, w, h, r) {
  c.beginPath();
  if (c.roundRect) c.roundRect(x, y, w, h, r);
  else { const k = Math.min(r, w / 2, h / 2); c.moveTo(x + k, y); c.arcTo(x + w, y, x + w, y + h, k); c.arcTo(x + w, y + h, x, y + h, k); c.arcTo(x, y + h, x, y, k); c.arcTo(x, y, x + w, y, k); c.closePath(); }
}
function fit(c, str, max) { // 幅に収まらない文字列は末尾を … で省略する
  if (c.measureText(str).width <= max) return str;
  let lo = 0, hi = str.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (c.measureText(`${str.slice(0, mid)}…`).width <= max) lo = mid; else hi = mid - 1; }
  return `${str.slice(0, lo)}…`;
}
function txt(c, str, x, y, { size, weight = 500, color, align = 'left', max } = {}) {
  c.font = `${weight} ${size}px ${FONT}`;
  c.fillStyle = color; c.textAlign = align; c.textBaseline = 'alphabetic';
  c.fillText(max ? fit(c, str, max) : str, x, y);
}
function widthOf(c, str, size, weight = 500) { c.font = `${weight} ${size}px ${FONT}`; return c.measureText(str).width; }
function panel(c, th, r, radius = 22) { rr(c, r.x, r.y, r.w, r.h, radius); c.fillStyle = th.panel; c.fill(); }

// ---------- レイアウト ----------
const LAYOUT = {
  wide: {
    pad: 56, head: { y: 78, title: 26, pill: 24 },
    hero: { labelY: 156, numY: 280, numSize: 132, labelSize: 24, w: 500 },
    stats: { y: 338, colW: 170, val: 40, lab: 18, labY: 32 }, busiest: { y: 452, size: 20 },
    heat: { x: 620, y: 112, w: 524, h: 172 }, hours: { x: 620, y: 300, w: 524, h: 172 },
    chan: { x: 56, y: 492, w: 1088, h: 130, mode: 'cols', count: 3 }, foot: { y: 652, size: 17 }, small: 18, persona: 20,
  },
  tall: {
    pad: 64, head: { y: 96, title: 32, pill: 28 },
    hero: { labelY: 214, numY: 380, numSize: 176, labelSize: 28, w: 952 },
    stats: { y: 440, colW: 320, val: 54, lab: 22, labY: 40 }, busiest: { y: 576, size: 24 },
    heat: { x: 64, y: 598, w: 952, h: 190 }, hours: { x: 64, y: 806, w: 952, h: 210 },
    chan: { x: 64, y: 1034, w: 952, h: 252, mode: 'rows', count: 5 }, foot: { y: 1324, size: 18 }, small: 20, persona: 24,
  },
};

function drawHeat(c, th, L, r, d) {
  panel(c, th, r);
  const px = r.x + 26, pw = r.w - 52;
  if (d.heat) { // 年を選んだとき: 1日ごとの視聴カレンダー
    txt(c, d.heatTitle, px, r.y + 36, { size: L.small, color: th.sub, max: pw });
    const year = d.heat.year, start = new Date(Date.UTC(year, 0, 1)), offset = start.getUTCDay();
    const days = (Date.UTC(year + 1, 0, 1) - start.getTime()) / 86400000, cols = Math.ceil((offset + days) / 7);
    const gy = r.y + 56, gh = r.h - 56 - 22;
    const pitch = Math.min(pw / cols, gh / 7), size = pitch * 0.8;
    const vals = Object.values(d.heat.days).filter((v) => v > 0).sort((a, b) => a - b);
    const q = (p) => vals[Math.min(vals.length - 1, Math.floor(vals.length * p))] || 0;
    const [t1, t2, t3] = [q(0.25), q(0.5), q(0.75)];
    const lv = (v) => (v <= 0 ? 0 : v <= t1 ? 1 : v <= t2 ? 2 : v <= t3 ? 3 : 4);
    const gx = px + (pw - cols * pitch) / 2;
    for (let i = 0; i < days; i++) {
      const iso = new Date(Date.UTC(year, 0, 1 + i)).toISOString().slice(0, 10);
      if (d.until && iso > d.until) break;
      const col = Math.floor((offset + i) / 7), row = (offset + i) % 7;
      rr(c, gx + col * pitch, gy + row * pitch, size, size, size * 0.24);
      c.fillStyle = th.heat[lv(d.heat.days[iso] || 0)]; c.fill();
    }
    return;
  }
  // 全期間: 年ごとの棒グラフ(1年分しかなければ月ごと)
  txt(c, d.barsTitle, px, r.y + 36, { size: L.small, color: th.sub, max: pw });
  const bars = d.bars, max = Math.max(1, ...bars.map((b) => b.value));
  const gy = r.y + 56, gh = r.h - 56 - 30, slot = pw / Math.max(1, bars.length), bw = Math.min(slot * 0.7, 56);
  bars.forEach((b, i) => {
    const bh = Math.max(3, (b.value / max) * gh), x = px + slot * i + (slot - bw) / 2;
    c.fillStyle = th.accent; rr(c, x, gy + gh - bh, bw, bh, [6, 6, 0, 0]); c.fill();
    if (bars.length <= 16 || i % 2 === 0) txt(c, b.label, x + bw / 2, r.y + r.h - 10, { size: Math.min(L.small - 3, 15), color: th.sub, align: 'center' });
  });
}

function drawHours(c, th, L, r, d) {
  panel(c, th, r);
  const px = r.x + 26, pw = r.w - 52, p = d.persona;
  txt(c, t('時間帯別の視聴'), px, r.y + 36, { size: L.small, color: th.sub });
  if (p) {
    const label = `${p.emoji} ${t(p.label)}  ·  ${t('ピーク {0}時台', [p.peak])}`;
    txt(c, label, r.x + r.w - 26, r.y + 38, { size: L.persona, weight: 700, color: th.accent, align: 'right', max: pw - widthOf(c, t('時間帯別の視聴'), L.small) - 16 });
  }
  const gy = r.y + 62, gh = r.h - 62 - 34, slot = pw / 24, bw = slot * 0.66;
  const max = Math.max(1, ...d.hours);
  d.hours.forEach((v, i) => {
    const bh = Math.max(3, (v / max) * gh), x = px + slot * i + (slot - bw) / 2;
    c.fillStyle = p && p.window.includes(i) ? th.accent : th.dim; rr(c, x, gy + gh - bh, bw, bh, [5, 5, 0, 0]); c.fill();
  });
  [0, 6, 12, 18].forEach((hr) => txt(c, String(hr), px + slot * hr + slot / 2, r.y + r.h - 12, { size: L.small - 3, color: th.sub, align: 'center' }));
}

function drawChannels(c, th, L, r, d) {
  panel(c, th, r);
  const cfg = L.chan, px = r.x + 28, pw = r.w - 56, list = d.channels.slice(0, cfg.count);
  txt(c, t('よく見たチャンネル'), px, r.y + 36, { size: L.small, color: th.sub });
  const top = list[0]?.views || 1;
  const label = (ch, i) => (d.showNames && ch.name ? ch.name : t('チャンネル {0}', [i + 1]));
  const share = (ch) => (d.total ? Math.round((ch.views / d.total) * 100) : 0);
  if (cfg.mode === 'cols') {
    const colW = pw / 3;
    list.forEach((ch, i) => {
      const x = px + colW * i, w = colW - 24;
      txt(c, String(i + 1), x, r.y + 96, { size: 46, weight: 800, color: th.accent });
      txt(c, label(ch, i), x + 44, r.y + 82, { size: 24, weight: 700, color: th.text, max: w - 44 });
      txt(c, `${t('{0}回視聴', [fmt(ch.views)])}  ·  ${share(ch)}%`, x + 44, r.y + 108, { size: L.small, color: th.sub, max: w - 44 });
    });
    return;
  }
  const rowH = 36, y0 = r.y + 60;
  list.forEach((ch, i) => {
    const y = y0 + i * rowH, right = r.x + r.w - 28;
    txt(c, String(i + 1), px, y + 24, { size: 28, weight: 800, color: th.accent });
    const vtxt = `${t('{0}回視聴', [fmt(ch.views)])}  ·  ${share(ch)}%`;
    const vw = widthOf(c, vtxt, L.small);
    txt(c, label(ch, i), px + 44, y + 22, { size: 24, weight: 700, color: th.text, max: pw - 44 - vw - 24 });
    txt(c, vtxt, right, y + 22, { size: L.small, color: th.sub, align: 'right' });
    c.fillStyle = th.dim; rr(c, px + 44, y + 30, pw - 44, 4, 2); c.fill();
    c.fillStyle = th.accent; rr(c, px + 44, y + 30, Math.max(6, (pw - 44) * (ch.views / top)), 4, 2); c.fill();
  });
}

/**
 * シェア画像を canvas に描く。
 * d: { periodLabel, total, videos, channels(数), activeDays, busiest:{date,views}|null, hours[24], persona, channelsTop:[{name,views}], heat|bars, until, site }
 * o: { shape: 'wide'|'tall', theme: 'dark'|'light'|'sunset', showNames: boolean }
 * 動画のタイトルは画像に一切含めない。チャンネル名は o.showNames のときだけ入れる。
 */
export function renderCard(canvas, d, o) {
  const { w, h } = SIZES[o.shape], L = LAYOUT[o.shape], th = THEMES[o.theme] || THEMES.dark;
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d');
  const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, th.bg[0]); g.addColorStop(1, th.bg[1]);
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  const glow = c.createRadialGradient(w * 0.88, h * 0.08, 0, w * 0.88, h * 0.08, Math.max(w, h) * 0.6);
  glow.addColorStop(0, `${th.glow}55`); glow.addColorStop(1, `${th.glow}00`);
  c.fillStyle = glow; c.fillRect(0, 0, w, h);

  const P = L.pad, W = w - P * 2;
  // 見出し
  txt(c, t('YouTube 視聴レポート'), P, L.head.y, { size: L.head.title, weight: 800, color: th.text, max: W - 200 });
  const pillTxt = d.periodLabel, pillSize = L.head.pill, pw = widthOf(c, pillTxt, pillSize, 800) + 44, ph = pillSize + 22;
  rr(c, w - P - pw, L.head.y - pillSize - 8, pw, ph, ph / 2); c.fillStyle = th.accent; c.fill();
  txt(c, pillTxt, w - P - pw / 2, L.head.y, { size: pillSize, weight: 800, color: th.onAccent, align: 'center' });

  // 総視聴回数(桁が多いときは文字を小さくして枠に収める)
  txt(c, t('総視聴回数'), P, L.hero.labelY, { size: L.hero.labelSize, color: th.sub });
  const num = fmt(d.total);
  let size = L.hero.numSize;
  while (size > 40 && widthOf(c, num, size, 800) > L.hero.w) size -= 4;
  txt(c, num, P, L.hero.numY, { size, weight: 800, color: th.text });

  // 動画数・チャンネル数・視聴した日
  [[d.videos, '動画'], [d.channels, 'チャンネル数'], [d.activeDays, '視聴した日']].forEach(([v, lab], i) => {
    const x = P + i * L.stats.colW;
    txt(c, fmt(v), x, L.stats.y + L.stats.val, { size: L.stats.val, weight: 800, color: th.accent });
    txt(c, t(lab), x, L.stats.y + L.stats.val + L.stats.labY - 8, { size: L.stats.lab, color: th.sub });
  });
  if (d.busiest) txt(c, `${t('いちばん見た日')}  ${plainDate(d.busiest.date)}  ·  ${t('{0}回視聴', [fmt(d.busiest.views)])}`, P, L.busiest.y, { size: L.busiest.size, weight: 600, color: th.text, max: o.shape === 'wide' ? 520 : W });

  drawHeat(c, th, L, L.heat, d);
  drawHours(c, th, L, L.hours, d);
  drawChannels(c, th, L, L.chan, { ...d, showNames: o.showNames, channels: d.channelsTop });

  // フッター(サイトの宣伝は控えめに)
  const site = d.site;
  const sw = widthOf(c, site, L.foot.size, 700);
  txt(c, site, w - P, L.foot.y, { size: L.foot.size, weight: 700, color: th.text, align: 'right' });
  txt(c, t('あなたの履歴も分析できます(無料・端末内だけで処理)'), P, L.foot.y, { size: L.foot.size, color: th.sub, max: W - sw - 24 });
  return canvas;
}
