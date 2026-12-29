import { type DateStr, addDays, localMinutes } from "./time";

export const TRIGGERS = [
  { value: "bored", label: "Bored" },
  { value: "stuck", label: "Stuck" },
  { value: "tired", label: "Tired" },
  { value: "avoiding", label: "Avoiding something" },
  { value: "notification", label: "Notification" },
  { value: "habit", label: "Habit" },
] as const;

export type Trigger = (typeof TRIGGERS)[number]["value"];

export interface Urge {
  created_at: string;
  day: DateStr;
  source: "button" | "blocked";
  host: string | null;
  trigger: Trigger | null;
  result: "beat" | "gave_in" | null;
}

export interface UrgeSummary {
  total: number;
  beat: number;
  lost: number;
  triggers: { label: string; count: number }[]; // most common first
  peak: string | null; // "21:00-24:00"
  byTime: number[]; // eight 3-hour blocks from midnight
}

/** Urges in the `days` days ending on `today`. */
export function summarizeUrges(urges: Urge[], today: DateStr, tz: string, days = 7): UrgeSummary {
  const from = addDays(today, 1 - days);
  const week = urges.filter((u) => u.day >= from && u.day <= today);
  const triggers = TRIGGERS.map((t) => ({ label: t.label, count: week.filter((u) => u.trigger === t.value).length }))
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count);
  const blocks = new Array<number>(8).fill(0);
  for (const u of week) blocks[Math.floor(localMinutes(new Date(u.created_at), tz) / 180)]++;
  const max = Math.max(...blocks);
  const i = blocks.indexOf(max);
  const hh = (n: number) => `${String(n).padStart(2, "0")}:00`;
  return {
    total: week.length,
    beat: week.filter((u) => u.result === "beat").length,
    lost: week.filter((u) => u.result === "gave_in").length,
    triggers,
    byTime: blocks,
    peak: max > 0 ? `${hh(i * 3)}-${hh(i * 3 + 3)}` : null,
  };
}
