import { type DateStr, addDays, dayOfWeek, formatDay } from "./time";

export const REVIEW_OPENS = 18 * 60; // local minutes

/** Monday of the week a day is in. */
export function weekStart(day: DateStr): DateStr {
  return addDays(day, -((dayOfWeek(day) + 6) % 7));
}

/** Monday of the latest week whose review has opened (Sunday 18:00). Mirrors private.reviewable_week. */
export function reviewableWeek(today: DateStr, nowMinutes: number): DateStr {
  const monday = weekStart(today);
  const open = dayOfWeek(today) === 0 && nowMinutes >= REVIEW_OPENS;
  return open ? monday : addDays(monday, -7);
}

export interface DayScore {
  day: DateStr;
  total: number;
}

export interface WeekSummary {
  days: number;
  average: number | null;
  best: DayScore | null;
  worst: DayScore | null; // null when there is only one day, or all scored the same
}

/** Ties go to the earlier day. */
export function summarizeWeek(scores: DayScore[]): WeekSummary {
  if (scores.length === 0) return { days: 0, average: null, best: null, worst: null };
  const best = scores.reduce((a, b) => (b.total > a.total ? b : a));
  const worst = scores.reduce((a, b) => (b.total < a.total ? b : a));
  return {
    days: scores.length,
    average: Math.round(scores.reduce((n, s) => n + s.total, 0) / scores.length),
    best,
    worst: worst.total === best.total ? null : worst,
  };
}

/** "Focus Span 25 min. Up 5 from last week." */
export function spanTrend(now: number, before: number): string {
  if (now === before) return `${now} min. Same as last week.`;
  return `${now} min. ${now > before ? "Up" : "Down"} ${Math.abs(now - before)} from last week.`;
}

/** Whole Monday-to-Sunday rows that cover the last `n` days. Days outside are null. */
export function calendarRows(scores: DayScore[], today: DateStr, n: number): { week: string; cells: (DayScore | null)[] }[] {
  const byDay = new Map(scores.map((s) => [s.day, s]));
  const from = addDays(today, -(n - 1));
  const rows = [];
  for (let monday = weekStart(from); monday <= today; monday = addDays(monday, 7)) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    rows.push({ week: formatDay(monday).slice(4), cells: days.map((d) => (d >= from && d <= today ? (byDay.get(d) ?? null) : null)) });
  }
  return rows;
}
