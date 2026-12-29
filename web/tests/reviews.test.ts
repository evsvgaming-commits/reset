import { describe, expect, it } from "vitest";
import { calendarRows, reviewableWeek, spanTrend, summarizeWeek, weekStart } from "@/lib/domain/reviews";

describe("weeks run Monday to Sunday", () => {
  it("finds the Monday", () => {
    expect(weekStart("2026-12-29")).toBe("2026-12-28"); // Tue
    expect(weekStart("2026-12-28")).toBe("2026-12-28"); // Mon
    expect(weekStart("2027-01-03")).toBe("2026-12-28"); // Sun
  });
  it("a week's review opens Sunday 18:00 and stays open until the next one", () => {
    expect(reviewableWeek("2027-01-03", 17 * 60 + 59)).toBe("2026-12-21");
    expect(reviewableWeek("2027-01-03", 18 * 60)).toBe("2026-12-28");
    expect(reviewableWeek("2027-01-04", 0)).toBe("2026-12-28");
    expect(reviewableWeek("2027-01-10", 17 * 60 + 59)).toBe("2026-12-28");
  });
});

describe("week summary", () => {
  it("averages, and names the best and worst day", () => {
    const r = summarizeWeek([{ day: "2026-12-28", total: 60 }, { day: "2026-12-29", total: 85 }, { day: "2026-12-30", total: 20 }, { day: "2026-12-31", total: 85 }]);
    expect(r).toEqual({ days: 4, average: 63, best: { day: "2026-12-29", total: 85 }, worst: { day: "2026-12-30", total: 20 } });
  });
  it("has no worst day when there is nothing to compare", () => {
    expect(summarizeWeek([{ day: "2026-12-28", total: 60 }]).worst).toBeNull();
    expect(summarizeWeek([]).average).toBeNull();
  });
  it("states the span trend", () => {
    expect(spanTrend(25, 20)).toBe("25 min. Up 5 from last week.");
    expect(spanTrend(15, 20)).toBe("15 min. Down 5 from last week.");
    expect(spanTrend(0, 0)).toBe("0 min. Same as last week.");
  });
});

describe("30-day grid", () => {
  it("covers exactly the last 30 days in whole weeks", () => {
    const scores = Array.from({ length: 40 }, (_, i) => ({ day: new Date(Date.UTC(2026, 10, 20 + i)).toISOString().slice(0, 10), total: i }));
    const rows = calendarRows(scores, "2026-12-29", 30);
    expect(rows.flatMap((r) => r.cells).filter(Boolean)).toHaveLength(30);
    expect(rows[0].week).toBe("30 Nov");
    expect(rows.at(-1)!.cells.map((c) => c?.day ?? null)).toEqual(["2026-12-28", "2026-12-29", null, null, null, null, null]);
  });
  it("leaves days before the account empty", () => {
    const rows = calendarRows([{ day: "2026-12-29", total: 40 }], "2026-12-29", 30);
    expect(rows.flatMap((r) => r.cells).filter(Boolean)).toHaveLength(1);
  });
});
