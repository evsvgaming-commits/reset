import { type DateStr, dayOfWeek, formatMinutes, parseTime } from "./time";

export type RuleKind = "time_locked" | "session" | "manual";
export type SessionTag = "homework" | "sat" | "business" | "reading" | "other";

export const SESSION_TAGS: { value: SessionTag; label: string }[] = [
  { value: "homework", label: "Homework" },
  { value: "sat", label: "SAT" },
  { value: "business", label: "Business" },
  { value: "reading", label: "Reading" },
  { value: "other", label: "Other" },
];

export function tagLabel(tag: string | null | undefined): string {
  return SESSION_TAGS.find((t) => t.value === tag)?.label ?? "Other";
}

export interface RuleVersion {
  rule_id: string;
  effective_from: DateStr;
  name: string;
  kind: RuleKind;
  active_days: number[]; // 0 = Sun ... 6 = Sat
  window_start: string | null; // "HH:MM[:SS]"
  window_end: string | null;
  session_tag: SessionTag | null;
  session_min_minutes: number | null;
  archived: boolean;
}

export interface Checkin {
  rule_id: string;
  day: DateStr;
  checked_at: string; // ISO instant
  source: "manual" | "session";
}

/** Latest row with effective_from <= day, or null. Works for any versioned table. */
export function versionOn<T extends { effective_from: DateStr }>(rows: T[], day: DateStr): T | null {
  let best: T | null = null;
  for (const r of rows) {
    if (r.effective_from <= day && (!best || r.effective_from > best.effective_from)) best = r;
  }
  return best;
}

/** The version of each rule in effect on `day`, filtered to rules active that day. */
export function rulesForDay(
  versions: RuleVersion[],
  day: DateStr,
  order: Map<string, number> = new Map(),
): RuleVersion[] {
  const byRule = new Map<string, RuleVersion[]>();
  for (const v of versions) {
    const list = byRule.get(v.rule_id) ?? [];
    list.push(v);
    byRule.set(v.rule_id, list);
  }
  const dow = dayOfWeek(day);
  const out: RuleVersion[] = [];
  for (const list of byRule.values()) {
    const v = versionOn(list, day);
    if (v && !v.archived && v.active_days.includes(dow)) out.push(v);
  }
  return out.sort((a, b) => (order.get(a.rule_id) ?? 0) - (order.get(b.rule_id) ?? 0));
}

export type RuleStatus =
  | "done" // checked
  | "open" // can be checked now
  | "upcoming" // time-locked, window not yet open
  | "pending" // session-linked, waiting for a qualifying session
  | "missed"; // window closed or day over

export interface StatusInput {
  version: RuleVersion;
  checked: boolean;
  day: DateStr;
  today: DateStr;
  nowMinutes: number; // local minutes since midnight, now
}

export function ruleStatus({ version, checked, day, today, nowMinutes }: StatusInput): RuleStatus {
  if (checked) return "done";
  if (day < today) return "missed";
  if (day > today) return "upcoming";
  switch (version.kind) {
    case "time_locked": {
      const { start, end } = windowOf(version);
      if (nowMinutes < start) return "upcoming";
      if (nowMinutes > end) return "missed";
      return "open";
    }
    case "session":
      return "pending";
    case "manual":
      return "open";
  }
}

export function windowOf(v: RuleVersion): { start: number; end: number } {
  if (!v.window_start || !v.window_end) throw new Error("Time-locked rule without a window");
  return { start: parseTime(v.window_start), end: parseTime(v.window_end) };
}

export type CheckResult = { ok: true } | { ok: false; reason: string };

/**
 * Whether a manual check is allowed. The database enforces the same rules
 * (public.check_rule); this mirrors it for the UI and is the tested reference.
 */
export function canCheck(input: StatusInput): CheckResult {
  const { version, checked, day, today, nowMinutes } = input;
  if (checked) return { ok: false, reason: "Already done." };
  if (day !== today) return { ok: false, reason: "Past days are read-only." };
  if (version.kind === "session") {
    return {
      ok: false,
      reason: `Completes on a clean ${tagLabel(version.session_tag)} session of ${version.session_min_minutes}+ minutes. It can't be checked by hand.`,
    };
  }
  if (version.kind === "time_locked") {
    const { start, end } = windowOf(version);
    if (nowMinutes < start) return { ok: false, reason: `Window opens at ${formatMinutes(start)}.` };
    if (nowMinutes > end) return { ok: false, reason: `Window closed at ${formatMinutes(end)}. Missed.` };
  }
  return { ok: true };
}

/** Undo is allowed only for a manual check made today, and only while the rule is still checkable. */
export function canUncheck(input: StatusInput & { source: Checkin["source"] | null }): CheckResult {
  const { version, checked, day, today, nowMinutes, source } = input;
  if (!checked) return { ok: false, reason: "Not checked." };
  if (day !== today) return { ok: false, reason: "Past days are read-only." };
  if (source !== "manual") return { ok: false, reason: "Set by a session. It can't be undone." };
  if (version.kind === "time_locked") {
    const { start, end } = windowOf(version);
    if (nowMinutes < start || nowMinutes > end) return { ok: false, reason: "Window closed." };
  }
  return { ok: true };
}

/** One-line description of how a rule is satisfied. */
export function describeRule(v: RuleVersion): string {
  switch (v.kind) {
    case "time_locked": {
      const { start, end } = windowOf(v);
      return `Check between ${formatMinutes(start)} and ${formatMinutes(end)}.`;
    }
    case "session":
      return `Clean ${tagLabel(v.session_tag)} session, ${v.session_min_minutes}+ min.`;
    case "manual":
      return "Check by hand.";
  }
}

/** "Every day", "Weekdays", "Mon Wed Fri". */
export function describeDays(days: number[]): string {
  const s = [...new Set(days)].sort((a, b) => a - b);
  if (s.length === 7) return "Every day";
  if (s.join() === "1,2,3,4,5") return "Weekdays";
  if (s.join() === "0,6") return "Weekends";
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return s.map((d) => names[d]).join(" ");
}
