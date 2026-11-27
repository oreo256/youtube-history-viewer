// 日時のパースと表示タイムゾーン処理 (backend/app/timeutil.py の移植)
const MONTHS = Object.fromEntries('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').map((m, i) => [m, i + 1]));

// Takeout が出力するタイムゾーン略称 -> UTC からのオフセット(分)
const TZ_ABBR = {
  UTC: 0, GMT: 0, Z: 0, CET: 60, CEST: 120, EET: 120, EEST: 180, WET: 0, WEST: 60, BST: 60, IST: 330,
  JST: 540, KST: 540, CST: -360, CDT: -300, EST: -300, EDT: -240, MST: -420, MDT: -360, PST: -480, PDT: -420,
  AEST: 600, AEDT: 660, MSK: 180,
};
const EN_DT = /([A-Z][a-z]{2}) (\d{1,2}), (\d{4}), (\d{1,2}):(\d{2}):(\d{2})\s*([AP]M)\s+([A-Za-z0-9+\-:]+)/;
const JA_DT = /(\d{4})[/年.](\d{1,2})[/月.](\d{1,2})日?\s+(\d{1,2}):(\d{2}):(\d{2})\s+([A-Za-z0-9+\-:]+)/;
const ISO_DT = /(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?/;
const OFFSET_RE = /^(?:GMT|UTC)?([+-])(\d{1,2})(?::?(\d{2}))?$/;
const OFFSET_FULL = /^[+-]\d{2}:\d{2}$/;

export function tzOffsetMinutes(label) {
  label = label.trim();
  const up = label.toUpperCase();
  if (up in TZ_ABBR) return TZ_ABBR[up];
  const m = OFFSET_RE.exec(label);
  if (m) {
    const mins = parseInt(m[2], 10) * 60 + parseInt(m[3] || '0', 10);
    return m[1] === '-' ? -mins : mins;
  }
  return null;
}

/** 日時文字列 -> {ts(UTC epoch秒), label, known}。解釈できなければ null。 */
export function parseDatetime(text) {
  text = text.replace(/[ \xa0]/g, ' ');
  let parts, label;
  let m = EN_DT.exec(text);
  if (m) {
    const mon = MONTHS[m[1]];
    if (!mon) return null;
    const hour = (parseInt(m[4], 10) % 12) + (m[7] === 'PM' ? 12 : 0);
    parts = [+m[3], mon, +m[2], hour, +m[5], +m[6]];
    label = m[8];
  } else if ((m = JA_DT.exec(text))) {
    parts = [1, 2, 3, 4, 5, 6].map((i) => +m[i]);
    label = m[7];
  } else if ((m = ISO_DT.exec(text))) {
    parts = [1, 2, 3, 4, 5, 6].map((i) => +m[i]);
    label = m[7] || 'UTC';
  } else return null;
  const off = tzOffsetMinutes(label);
  const [y, mo, d, h, mi, s] = parts;
  const ms = Date.UTC(y, mo - 1, d, h, mi, s);
  const chk = new Date(ms);
  if (chk.getUTCDate() !== d || chk.getUTCMonth() !== mo - 1 || h > 23 || mi > 59 || s > 59) return null; // 2/30 等の不正日付
  return { ts: Math.floor(ms / 1000) - (off ?? 0) * 60, label, known: off !== null };
}

const pad = (n) => String(n).padStart(2, '0');

/** UTC epoch <-> 表示タイムゾーンでの日付・時刻。spec は '+HH:MM' または IANA 名。 */
export class Localizer {
  constructor(spec) {
    spec = spec.trim();
    this.spec = spec;
    this.fixed = null;
    if (OFFSET_FULL.test(spec)) {
      const sign = spec[0] === '-' ? -1 : 1;
      this.fixed = sign * (parseInt(spec.slice(1, 3), 10) * 3600 + parseInt(spec.slice(4, 6), 10) * 60);
    } else {
      try {
        this.fmt = new Intl.DateTimeFormat('en-CA', {
          timeZone: spec, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit',
        });
      } catch {
        throw new Error(`タイムゾーンを解釈できません: ${spec}`);
      }
    }
  }

  /** ts を「表示TZの壁時計」として UTC 扱いにした epoch 秒 */
  _wall(ts) {
    if (this.fixed !== null) return ts + this.fixed;
    const p = {};
    for (const x of this.fmt.formatToParts(new Date(ts * 1000))) p[x.type] = x.value;
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) / 1000;
  }

  /** [YYYY-MM-DD, 時, 'YYYY-MM-DD HH:MM:SS'] */
  fields(ts) {
    const d = new Date(this._wall(ts) * 1000);
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const h = d.getUTCHours();
    return [date, h, `${date} ${pad(h)}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`];
  }

  /** ローカル日付 d の 00:00 に対応する epoch 秒 */
  dayStart(d) {
    const [y, m, dd] = d.split('-').map(Number);
    const guess = Date.UTC(y, m - 1, dd) / 1000;
    if (this.fixed !== null) return guess - this.fixed;
    let t = guess - (this._wall(guess) - guess);
    t = guess - (this._wall(t) - t);
    return t;
  }

  /** [from 00:00, to の翌日 00:00) の epoch 秒 */
  bounds(from, to) {
    const lo = from ? this.dayStart(from) : null;
    let hi = null;
    if (to) {
      const [y, m, d] = to.split('-').map(Number);
      const n = new Date(Date.UTC(y, m - 1, d + 1));
      hi = this.dayStart(`${n.getUTCFullYear()}-${pad(n.getUTCMonth() + 1)}-${pad(n.getUTCDate())}`);
    }
    return [lo, hi];
  }

  today() { return this.fields(Math.floor(Date.now() / 1000))[0]; }
}
