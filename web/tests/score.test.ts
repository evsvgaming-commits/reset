import { describe, expect, it } from "vitest";
import { dailyScore } from "@/lib/domain/score";

const perfect = { rulesActive: 4, rulesDone: 4, focusMinutes: 90, focusTarget: 90, clean: true, reviewDone: true };

describe("dailyScore", () => {
  it("is 100 for a perfect day", () => {
    expect(dailyScore(perfect)).toEqual({ total: 100, rules: 40, focus: 30, clean: 20, review: 10 });
  });
  it("is 0 for nothing and a slip", () => {
    expect(dailyScore({ rulesActive: 4, rulesDone: 0, focusMinutes: 0, focusTarget: 90, clean: false, reviewDone: false }).total)
      .toBe(0);
  });
  it("splits 40 evenly across active rules", () => {
    expect(dailyScore({ ...perfect, rulesDone: 1 }).rules).toBe(10);
    expect(dailyScore({ ...perfect, rulesActive: 3, rulesDone: 1 }).rules).toBe(13);
    expect(dailyScore({ ...perfect, rulesActive: 3, rulesDone: 2 }).rules).toBe(27);
  });
  it("gives the full 40 when no rules are active that day", () => {
    expect(dailyScore({ ...perfect, rulesActive: 0, rulesDone: 0 }).rules).toBe(40);
  });
  it("caps focus at 30", () => {
    expect(dailyScore({ ...perfect, focusMinutes: 300 }).focus).toBe(30);
    expect(dailyScore({ ...perfect, focusMinutes: 45 }).focus).toBe(15);
    expect(dailyScore({ ...perfect, focusMinutes: 30, focusTarget: 120 }).focus).toBe(8);
  });
  it("clean and review are all or nothing", () => {
    const s = dailyScore({ ...perfect, clean: false, reviewDone: false });
    expect(s.clean).toBe(0);
    expect(s.review).toBe(0);
    expect(s.total).toBe(70);
  });
  it("total always equals the sum of the parts", () => {
    for (let done = 0; done <= 3; done++) {
      for (const min of [0, 7, 33, 61, 89]) {
        const s = dailyScore({ rulesActive: 3, rulesDone: done, focusMinutes: min, focusTarget: 90, clean: true, reviewDone: false });
        expect(s.total).toBe(s.rules + s.focus + s.clean + s.review);
        expect(s.total).toBeLessThanOrEqual(100);
      }
    }
  });
});
