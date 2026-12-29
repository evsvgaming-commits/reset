import { describe, expect, it } from "vitest";
import { cleanStreak, programStatus, slipLine, statusLine, type Program, type Slip } from "@/lib/domain/program";

const p: Program = {
  id: "p", length_days: 14, start_day: "2027-01-01", status: "running", ends_after_day: null, finished_day: null,
};
const slips = (...d: string[]) => new Set(d);

describe("clean-day counting", () => {
  it("today is not banked until it is over", () => {
    expect(programStatus(p, slips(), "2027-01-01")).toMatchObject({ day: 1, banked: 0, toGo: 14 });
    expect(programStatus(p, slips(), "2027-01-02")).toMatchObject({ day: 2, banked: 1, toGo: 13 });
  });
  it("matches the example in the spec", () => {
    expect(statusLine(programStatus(p, slips(), "2027-01-06"))).toBe("Day 6 · 5 clean days banked · 9 to go");
    expect(statusLine(programStatus(p, slips(), "2027-01-02"))).toBe("Day 2 · 1 clean day banked · 13 to go");
  });
  it("a slipped day does not count and does not erase banked days", () => {
    const s = programStatus(p, slips("2027-01-04"), "2027-01-06");
    expect(s).toMatchObject({ day: 6, banked: 4, toGo: 10 });
    expect(s.marks.map((m) => m.mark)).toEqual(["clean", "clean", "clean", "slipped", "clean", "today"]);
  });
  it("two slips on one day cost one day, and slips before the program don't matter", () => {
    expect(programStatus(p, slips("2027-01-04", "2026-12-30"), "2027-01-06").banked).toBe(4);
  });
  it("a slip today shows today but keeps what is banked", () => {
    const s = programStatus(p, slips("2027-01-06"), "2027-01-06");
    expect(s.banked).toBe(5);
    expect(s.marks.at(-1)!.mark).toBe("today_slipped");
  });
});

describe("clean streak", () => {
  it("counts back from yesterday to the last slip", () => {
    expect(cleanStreak(slips("2027-01-03"), "2026-12-20", "2027-01-08")).toBe(4);
  });
  it("is 0 on the day of a slip, and the day after", () => {
    expect(cleanStreak(slips("2027-01-08"), "2026-12-20", "2027-01-08")).toBe(0);
    expect(cleanStreak(slips("2027-01-07"), "2026-12-20", "2027-01-08")).toBe(0);
  });
  it("does not go past the first day", () => {
    expect(cleanStreak(slips(), "2027-01-06", "2027-01-08")).toBe(2);
  });
});

describe("slip copy", () => {
  const s = (over: Partial<Slip>): Slip => ({
    id: "s", day: "2027-01-06", created_at: "2027-01-07T02:14:00Z", kind: "gave_in",
    debriefed_at: null, plan_if: null, plan_then: null, ...over,
  });
  it("states the time and the site", () => {
    expect(slipLine(s({}), "America/New_York", "instagram.com")).toBe("Gave in at 21:14. Instagram.");
  });
  it("names the day when it was logged after the fact", () => {
    expect(slipLine(s({ kind: "blocker_removed", day: "2027-01-05" }), "America/New_York")).toBe("Blocker was removed. Tue 5 Jan.");
  });
});
