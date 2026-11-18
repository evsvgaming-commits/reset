// Pure date/time helpers. A "day" is a local calendar date in the user's
// timezone, represented as "YYYY-MM-DD". Instants are JS Dates (UTC).

export type DateStr = string;

export const DEFAULT_TZ = "America/New_York";

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(tz, f);
  }
  return f;
}

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function zonedParts(instant: Date, tz: string): ZonedParts {
  const out: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(instant)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    hour: out.hour === 24 ? 0 : out.hour,
    minute: out.minute,
    second: out.second,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Local calendar date of an instant. */
export function localDate(instant: Date, tz: string): DateStr {
  const p = zonedParts(instant, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Minutes since local midnight (wall clock). */
export function localMinutes(instant: Date, tz: string): number {
  const p = zonedParts(instant, tz);
  return p.hour * 60 + p.minute;
}

function parseDate(d: DateStr): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) throw new Error(`Bad date: ${d}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function isDateStr(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, mo, da] = parseDate(d);
  const t = new Date(Date.UTC(y, mo - 1, da));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === da;
}

export function addDays(d: DateStr, n: number): DateStr {
  const [y, m, day] = parseDate(d);
  const t = new Date(Date.UTC(y, m - 1, day + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** 0 = Sunday ... 6 = Saturday. */
export function dayOfWeek(d: DateStr): number {
  const [y, m, day] = parseDate(d);
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay();
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: DateStr, b: DateStr): number {
  const [ya, ma, da] = parseDate(a);
  const [yb, mb, db] = parseDate(b);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/** Offset of local wall time from UTC at an instant, in minutes. */
export function tzOffsetMinutes(instant: Date, tz: string): number {
  const p = zonedParts(instant, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const whole = Math.floor(instant.getTime() / 1000) * 1000;
  return Math.round((asUtc - whole) / 60_000);
}

/** The instant at which local wall time on day `d` reads `minutes` past midnight. */
export function zonedToUtc(d: DateStr, minutes: number, tz: string): Date {
  const [y, m, day] = parseDate(d);
  const guess = Date.UTC(y, m - 1, day, 0, minutes);
  const off1 = tzOffsetMinutes(new Date(guess), tz);
  let t = guess - off1 * 60_000;
  const off2 = tzOffsetMinutes(new Date(t), tz);
  if (off2 !== off1) t = guess - off2 * 60_000;
  return new Date(t);
}

/** [start, end) instants of a local day. Handles 23h and 25h DST days. */
export function dayBounds(d: DateStr, tz: string): { start: Date; end: Date } {
  return { start: zonedToUtc(d, 0, tz), end: zonedToUtc(addDays(d, 1), 0, tz) };
}

/** "04:30" or "04:30:00" -> 270 */
export function parseTime(t: string): number {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(t);
  if (!m) throw new Error(`Bad time: ${t}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** 270 -> "04:30" */
export function formatMinutes(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

/** Local "HH:MM" of an instant. */
export function formatLocalTime(instant: Date, tz: string): string {
  return formatMinutes(localMinutes(instant, tz));
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Tue 17 Nov" */
export function formatDay(d: DateStr): string {
  const [, m, day] = parseDate(d);
  return `${DOW[dayOfWeek(d)]} ${day} ${MON[m - 1]}`;
}

export const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
export const DAY_SHORT = DOW;
