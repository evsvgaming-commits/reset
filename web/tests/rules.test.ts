import { describe, expect, it } from "vitest";
import {
  canCheck, canUncheck, describeDays, ruleStatus, rulesForDay, versionOn, type RuleVersion,
} from "@/lib/domain/rules";

const base: Omit<RuleVersion, "rule_id" | "name" | "kind"> = {
  effective_from: "2026-11-01",
  active_days: [0, 1, 2, 3, 4, 5, 6],
  window_start: null,
  window_end: null,
  session_tag: null,
  session_min_minutes: null,
  archived: false,
};

const wake: RuleVersion = {
  ...base, rule_id: "wake", name: "5AM wake-up", kind: "time_locked",
  window_start: "04:30:00", window_end: "05:15:00",
};
const sat: RuleVersion = {
  ...base, rule_id: "sat", name: "SAT practice block", kind: "session",
  session_tag: "sat", session_min_minutes: 45,
};
const workout: RuleVersion = { ...base, rule_id: "workout", name: "Workout", kind: "manual" };

const today = "2026-11-17";
const at = (h: number, m: number) => h * 60 + m;

describe("time-locked window (04:30-05:15)", () => {
  const s = (min: number, checked = false) =>
    ruleStatus({ version: wake, checked, day: today, today, nowMinutes: min });

  it("is upcoming before 04:30", () => expect(s(at(4, 29))).toBe("upcoming"));
  it("opens at exactly 04:30", () => expect(s(at(4, 30))).toBe("open"));
  it("is still open at 05:15", () => expect(s(at(5, 15))).toBe("open"));
  it("is missed from 05:16", () => expect(s(at(5, 16))).toBe("missed"));
  it("is done once checked, even after the window", () => expect(s(at(9, 0), true)).toBe("done"));

  it("canCheck refuses outside the window with the reason", () => {
    expect(canCheck({ version: wake, checked: false, day: today, today, nowMinutes: at(4, 0) }))
      .toEqual({ ok: false, reason: "Window opens at 04:30." });
    expect(canCheck({ version: wake, checked: false, day: today, today, nowMinutes: at(5, 16) }))
      .toEqual({ ok: false, reason: "Window closed at 05:15. Missed." });
    expect(canCheck({ version: wake, checked: false, day: today, today, nowMinutes: at(5, 0) }))
      .toEqual({ ok: true });
  });
});

describe("no backfilling", () => {
  it("a past unchecked rule is missed and read-only", () => {
    const input = { version: workout, checked: false, day: "2026-11-16", today, nowMinutes: at(8, 0) };
    expect(ruleStatus(input)).toBe("missed");
    expect(canCheck(input)).toEqual({ ok: false, reason: "Past days are read-only." });
  });
  it("a past checked rule cannot be undone", () => {
    expect(canUncheck({ version: workout, checked: true, day: "2026-11-16", today, nowMinutes: 0, source: "manual" }).ok)
      .toBe(false);
  });
});

describe("session-linked rule", () => {
  it("is pending and cannot be checked by hand", () => {
    const input = { version: sat, checked: false, day: today, today, nowMinutes: at(12, 0) };
    expect(ruleStatus(input)).toBe("pending");
    const r = canCheck(input);
    expect(r.ok).toBe(false);
  });
  it("cannot be undone when set by a session", () => {
    expect(canUncheck({ version: sat, checked: true, day: today, today, nowMinutes: 0, source: "session" }).ok).toBe(false);
  });
});

describe("manual rule", () => {
  it("is open all day and can be undone the same day", () => {
    const input = { version: workout, checked: false, day: today, today, nowMinutes: at(23, 59) };
    expect(ruleStatus(input)).toBe("open");
    expect(canCheck(input).ok).toBe(true);
    expect(canUncheck({ ...input, checked: true, source: "manual" }).ok).toBe(true);
  });
});

describe("versioning: edits apply from the next day", () => {
  const v1: RuleVersion = { ...workout, effective_from: "2026-11-01", name: "Workout" };
  const v2: RuleVersion = { ...workout, effective_from: "2026-11-18", name: "Workout 45 min" };

  it("today still uses the old version", () => {
    expect(versionOn([v1, v2], "2026-11-17")?.name).toBe("Workout");
  });
  it("tomorrow uses the edit", () => {
    expect(versionOn([v1, v2], "2026-11-18")?.name).toBe("Workout 45 min");
  });
  it("a rule created today does not exist until tomorrow", () => {
    expect(versionOn([v2], "2026-11-17")).toBeNull();
  });
  it("rulesForDay filters by active days and archived", () => {
    const weekdays: RuleVersion = { ...sat, active_days: [1, 2, 3, 4, 5] };
    const archivedTomorrow: RuleVersion = { ...wake, effective_from: "2026-11-18", archived: true };
    const all = [wake, archivedTomorrow, weekdays, workout];
    const order = new Map([["wake", 0], ["sat", 1], ["workout", 2]]);
    expect(rulesForDay(all, "2026-11-17", order).map((r) => r.rule_id)).toEqual(["wake", "sat", "workout"]);
    // Wed 18th: wake archived
    expect(rulesForDay(all, "2026-11-18", order).map((r) => r.rule_id)).toEqual(["sat", "workout"]);
    // Sun 22nd: SAT off on weekends
    expect(rulesForDay(all, "2026-11-22", order).map((r) => r.rule_id)).toEqual(["workout"]);
  });
});

describe("describeDays", () => {
  it("names common patterns", () => {
    expect(describeDays([0, 1, 2, 3, 4, 5, 6])).toBe("Every day");
    expect(describeDays([5, 1, 2, 3, 4])).toBe("Weekdays");
    expect(describeDays([1, 3, 5])).toBe("Mon Wed Fri");
  });
});
