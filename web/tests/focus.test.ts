import { describe, expect, it } from "vitest";
import { allowedLengths, ladderLine, nextLadder, rungFor, type LadderState } from "@/lib/domain/ladder";
import { focusMinutesOn, focusSpan, resultLines, spanSeries, type FocusSession } from "@/lib/domain/focus";
import { summarizeUrges, type Urge } from "@/lib/domain/urges";

const NY = "America/New_York";
const run = (s: LadderState, ...r: boolean[]) => r.reduce(nextLadder, s);
const at = (rung: number): LadderState => ({ rung, clean_streak: 0, fail_streak: 0 });

describe("ladder", () => {
  it("starts at the rung at or below the baseline", () => {
    expect(rungFor(17)).toBe(15);
    expect(rungFor(25)).toBe(25);
    expect(rungFor(4)).toBe(10);
    expect(rungFor(200)).toBe(90);
  });
  it("moves up after 3 clean in a row, not before", () => {
    expect(run(at(20), true, true)).toEqual({ rung: 20, clean_streak: 2, fail_streak: 0 });
    expect(run(at(20), true, true, true)).toEqual(at(25));
  });
  it("a fail resets the clean streak", () => {
    expect(run(at(20), true, true, false, true)).toEqual({ rung: 20, clean_streak: 1, fail_streak: 0 });
  });
  it("moves down after 2 fails in a row, and a clean between them saves it", () => {
    expect(run(at(20), false, false)).toEqual(at(15));
    expect(run(at(20), false, true, false).rung).toBe(20);
  });
  it("stays inside the ladder at both ends", () => {
    expect(run(at(10), false, false).rung).toBe(10);
    expect(run(at(90), true, true, true, true).rung).toBe(90);
  });
  it("the rung is a floor", () => {
    expect(allowedLengths(60)).toEqual([60, 75, 90]);
  });
  it("describes where you stand", () => {
    expect(ladderLine({ rung: 20, clean_streak: 1, fail_streak: 0 })).toBe("Rung 20 min. 1 of 3 clean to move up.");
    expect(ladderLine({ rung: 20, clean_streak: 0, fail_streak: 1 })).toContain("One more moves you down.");
    expect(ladderLine({ rung: 10, clean_streak: 0, fail_streak: 1 })).toBe("Rung 10 min. 1 fail. Bottom of the ladder.");
  });
});

const s = (day: string, minutes: number | null, over: Partial<FocusSession> = {}): FocusSession => ({
  id: day + minutes, kind: "ladder", tag: "sat", origin: "phone", rung_minutes: 15, planned_minutes: minutes ?? 15,
  started_at: `${day}T15:00:00Z`, planned_end: null, block_until: null, ended_at: `${day}T15:30:00Z`,
  status: minutes === null ? "failed" : "clean", fail_reason: minutes === null ? "stopped_early" : null,
  blocked_hits: 0, day, minutes, ...over,
});

describe("focus minutes and Focus Span", () => {
  const all = [s("2026-12-01", 17, { kind: "baseline" }), s("2026-12-03", 30), s("2026-12-03", 15), s("2026-12-03", null), s("2026-12-05", 20)];
  it("sums clean minutes only", () => {
    expect(focusMinutesOn(all, "2026-12-03")).toBe(45);
    expect(focusMinutesOn(all, "2026-12-04")).toBe(0);
  });
  it("is the longest clean session in the last 7 days, inclusive", () => {
    expect(focusSpan(all, "2026-12-09")).toBe(30); // 3rd is day 7
    expect(focusSpan(all, "2026-12-10")).toBe(20);
    expect(focusSpan(all, "2026-12-12")).toBe(0);
  });
  it("charts from the baseline onward", () => {
    expect(spanSeries(all, "2026-12-04").map((p) => p.minutes)).toEqual([17, 17, 30, 30]);
    expect(spanSeries([], "2026-12-04")).toEqual([]);
  });
});

describe("result copy", () => {
  it("names the site when all three tries were the same one", () => {
    const f = s("2026-12-03", null, { fail_reason: "blocked_3", blocked_hits: 3, ended_at: "2026-12-03T16:04:00Z" });
    expect(resultLines(f, NY, ["instagram.com", "www.instagram.com", "instagram.com"]).join(" "))
      .toBe("Session failed at 11:04. Three tries at Instagram. Run it back.");
    expect(resultLines(f, NY, ["instagram.com", "tiktok.com", "discord.com"])[1])
      .toBe("Three tries: Instagram, TikTok, Discord.");
  });
  it("states how far a stopped session got", () => {
    const f = s("2026-12-03", null, { planned_minutes: 25, ended_at: "2026-12-03T15:09:30Z" });
    expect(resultLines(f, NY)[1]).toBe("Stopped after 9 of 25 min.");
  });
});

describe("urge summary", () => {
  const u = (iso: string, day: string, trigger: Urge["trigger"], result: Urge["result"]): Urge =>
    ({ created_at: iso, day, source: "button", host: null, trigger, result });
  it("counts the last 7 days, ranks triggers, finds the peak block", () => {
    const r = summarizeUrges([
      u("2026-12-10T03:10:00Z", "2026-12-09", "bored", "beat"),    // 22:10 local
      u("2026-12-09T02:30:00Z", "2026-12-08", "bored", "gave_in"), // 21:30 local
      u("2026-12-09T17:00:00Z", "2026-12-09", "stuck", "beat"),    // 12:00 local
      u("2026-12-09T18:00:00Z", "2026-12-09", null, null),         // blocked, flow not finished
      u("2026-11-20T17:00:00Z", "2026-11-20", "tired", "gave_in"), // too old
    ], "2026-12-09", NY);
    expect(r).toMatchObject({ total: 4, beat: 2, lost: 1 });
    expect(r.triggers).toEqual([{ label: "Bored", count: 2 }, { label: "Stuck", count: 1 }]);
    expect(r.peak).toBe("12:00-15:00"); // tie goes to the earlier block
  });
  it("has no peak with no urges", () => {
    expect(summarizeUrges([], "2026-12-09", NY).peak).toBeNull();
  });
});
