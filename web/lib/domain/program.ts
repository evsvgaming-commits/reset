import { siteName } from "./focus";
import { type DateStr, addDays, daysBetween, formatDay, formatLocalTime, localDate } from "./time";

// The program finishes after N clean days. Mirrors private.banked_days and
// private.settle_program in 0003_program_slips.sql.

export const PROGRAM_LENGTHS = [7, 14, 30] as const;

export interface Program {
  id: string;
  length_days: number;
  start_day: DateStr;
  status: "running" | "finished" | "ended";
  ends_after_day: DateStr | null;
  finished_day: DateStr | null;
}

export interface Slip {
  id: string;
  day: DateStr;
  created_at: string;
  kind: "logged" | "gave_in" | "blocker_off" | "blocker_removed" | "private_off" | "program_ended";
  debriefed_at: string | null;
  plan_if: string | null;
  plan_then: string | null;
}

export type DayMark = "clean" | "slipped" | "today" | "today_slipped";

export interface ProgramStatus {
  day: number;
  banked: number;
  toGo: number;
  marks: { day: DateStr; mark: DayMark }[];
}

/** A day is banked once it is over with no slip. Slipped days don't count and don't erase. */
export function programStatus(p: Program, slipDays: ReadonlySet<DateStr>, today: DateStr): ProgramStatus {
  const marks: ProgramStatus["marks"] = [];
  for (let d = p.start_day; d <= today; d = addDays(d, 1)) {
    const slipped = slipDays.has(d);
    marks.push({ day: d, mark: d === today ? (slipped ? "today_slipped" : "today") : slipped ? "slipped" : "clean" });
  }
  const banked = marks.filter((m) => m.mark === "clean").length;
  return { day: daysBetween(p.start_day, today) + 1, banked, toGo: Math.max(0, p.length_days - banked), marks };
}

/** Completed clean days in a row, up to yesterday. A slip today makes it 0. */
export function cleanStreak(slipDays: ReadonlySet<DateStr>, startDay: DateStr, today: DateStr): number {
  if (slipDays.has(today)) return 0;
  let n = 0;
  for (let d = addDays(today, -1); d >= startDay && !slipDays.has(d); d = addDays(d, -1)) n++;
  return n;
}

const days = (n: number) => `${n} clean day${n === 1 ? "" : "s"}`;

/** "Day 6 · 5 clean days banked · 9 to go" */
export function statusLine(s: ProgramStatus): string {
  return `Day ${s.day} · ${days(s.banked)} banked · ${s.toGo} to go`;
}

/** Says what the slip was, as a fact. */
export function slipLine(s: Slip, tz: string, host: string | null = null): string {
  const at = new Date(s.created_at);
  // Days without a blocker can be logged after the fact.
  const when = localDate(at, tz) === s.day ? formatLocalTime(at, tz) : formatDay(s.day);
  switch (s.kind) {
    case "logged":
      return `Slip logged at ${when}.`;
    case "gave_in":
      return host ? `Gave in at ${when}. ${siteName(host)}.` : `Gave in at ${when}.`;
    case "blocker_off":
      return `Blocker was off. ${when}.`;
    case "blocker_removed":
      return `Blocker was removed. ${when}.`;
    case "private_off":
      return `Blocker was turned off in private windows. ${when}.`;
    case "program_ended":
      return `Program ended early. ${when}.`;
  }
}
