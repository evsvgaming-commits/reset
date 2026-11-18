// Daily score out of 100:
//   40  non-negotiables, split evenly across the rules active that day
//   30  focus minutes against the daily target, capped
//   20  clean day (no slips)
//   10  evening review done

export const SCORE_WEIGHTS = { rules: 40, focus: 30, clean: 20, review: 10 } as const;

export interface ScoreInput {
  rulesActive: number;
  rulesDone: number;
  focusMinutes: number;
  focusTarget: number;
  clean: boolean;
  reviewDone: boolean;
}

export interface Score {
  total: number;
  rules: number;
  focus: number;
  clean: number;
  review: number;
}

export function dailyScore(i: ScoreInput): Score {
  // A day with no active rules has nothing to miss: full marks for that part.
  const rulesFrac = i.rulesActive <= 0 ? 1 : clamp01(i.rulesDone / i.rulesActive);
  const focusFrac = i.focusTarget <= 0 ? 1 : clamp01(i.focusMinutes / i.focusTarget);
  const rules = Math.round(SCORE_WEIGHTS.rules * rulesFrac);
  const focus = Math.round(SCORE_WEIGHTS.focus * focusFrac);
  const clean = i.clean ? SCORE_WEIGHTS.clean : 0;
  const review = i.reviewDone ? SCORE_WEIGHTS.review : 0;
  return { total: rules + focus + clean + review, rules, focus, clean, review };
}

function clamp01(x: number): number {
  if (!Number.isFinite(x) || x < 0) return 0;
  return x > 1 ? 1 : x;
}
