import { describe, expect, it } from "vitest";
import {
  addDays, dayBounds, dayOfWeek, daysBetween, formatDay, isDateStr, localDate,
  localMinutes, parseTime, formatMinutes, zonedToUtc,
} from "@/lib/domain/time";

const NY = "America/New_York";

describe("day boundaries in America/New_York", () => {
  it("23:59 local is still the same day even though UTC has rolled over", () => {
    // 2026-11-17 23:59 EST = 2026-11-18 04:59 UTC
    const t = new Date("2026-11-18T04:59:00Z");
    expect(localDate(t, NY)).toBe("2026-11-17");
    expect(localMinutes(t, NY)).toBe(23 * 60 + 59);
  });

  it("00:00 local starts the next day", () => {
    const t = new Date("2026-11-18T05:00:00Z");
    expect(localDate(t, NY)).toBe("2026-11-18");
    expect(localMinutes(t, NY)).toBe(0);
  });

  it("uses EDT (UTC-4) in summer", () => {
    const t = new Date("2026-07-01T03:59:00Z"); // 23:59 EDT on Jun 30
    expect(localDate(t, NY)).toBe("2026-06-30");
    expect(localDate(new Date("2026-07-01T04:00:00Z"), NY)).toBe("2026-07-01");
  });

  it("dayBounds spans 24h on a normal day", () => {
    const { start, end } = dayBounds("2026-11-17", NY);
    expect(start.toISOString()).toBe("2026-11-17T05:00:00.000Z");
    expect(end.toISOString()).toBe("2026-11-18T05:00:00.000Z");
  });

  it("dayBounds spans 23h on spring-forward day", () => {
    const { start, end } = dayBounds("2026-03-08", NY);
    expect(start.toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(end.toISOString()).toBe("2026-03-09T04:00:00.000Z");
    expect((end.getTime() - start.getTime()) / 3_600_000).toBe(23);
  });

  it("dayBounds spans 25h on fall-back day", () => {
    const { start, end } = dayBounds("2026-11-01", NY);
    expect(start.toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(end.toISOString()).toBe("2026-11-02T05:00:00.000Z");
    expect((end.getTime() - start.getTime()) / 3_600_000).toBe(25);
  });

  it("zonedToUtc maps 04:30 local to the right instant in winter and summer", () => {
    expect(zonedToUtc("2026-11-17", 270, NY).toISOString()).toBe("2026-11-17T09:30:00.000Z");
    expect(zonedToUtc("2026-07-01", 270, NY).toISOString()).toBe("2026-07-01T08:30:00.000Z");
  });

  it("the 5AM window on a DST-change morning is in local time", () => {
    // Spring forward happens at 02:00; 04:30 EDT = 08:30 UTC.
    expect(zonedToUtc("2026-03-08", 270, NY).toISOString()).toBe("2026-03-08T08:30:00.000Z");
    expect(localMinutes(new Date("2026-03-08T08:30:00Z"), NY)).toBe(270);
  });
});

describe("date arithmetic", () => {
  it("addDays crosses months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
  it("dayOfWeek", () => {
    expect(dayOfWeek("2026-11-17")).toBe(2); // Tuesday
    expect(dayOfWeek("2026-11-22")).toBe(0); // Sunday
  });
  it("daysBetween", () => {
    expect(daysBetween("2026-11-17", "2026-11-17")).toBe(0);
    expect(daysBetween("2026-11-17", "2026-12-01")).toBe(14);
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2); // across DST
  });
  it("isDateStr rejects junk and impossible dates", () => {
    expect(isDateStr("2026-11-17")).toBe(true);
    expect(isDateStr("2026-02-30")).toBe(false);
    expect(isDateStr("17-11-2026")).toBe(false);
  });
  it("parse and format times", () => {
    expect(parseTime("04:30")).toBe(270);
    expect(parseTime("05:15:00")).toBe(315);
    expect(formatMinutes(315)).toBe("05:15");
  });
  it("formatDay", () => {
    expect(formatDay("2026-11-17")).toBe("Tue 17 Nov");
  });
});
