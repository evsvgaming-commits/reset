// Focus ladder. Mirrors private.end_session in 0002_focus_blocker_urges.sql.

export const RUNGS = [10, 15, 20, 25, 30, 40, 50, 60, 75, 90] as const;
export const CLEAN_TO_MOVE_UP = 3;
export const FAILS_TO_MOVE_DOWN = 2;

export interface LadderState {
  rung: number;
  clean_streak: number;
  fail_streak: number;
}

/** Highest rung at or below the baseline; the lowest rung if none. */
export function rungFor(baselineMinutes: number): number {
  return RUNGS.filter((r) => r <= baselineMinutes).at(-1) ?? RUNGS[0];
}

/** Lengths that can be started: the rung is a floor. */
export function allowedLengths(rung: number): number[] {
  return RUNGS.filter((r) => r >= rung);
}

export function nextLadder(s: LadderState, clean: boolean): LadderState {
  const i = RUNGS.indexOf(s.rung as (typeof RUNGS)[number]);
  if (clean) {
    const streak = s.clean_streak + 1;
    if (streak >= CLEAN_TO_MOVE_UP && i < RUNGS.length - 1) {
      return { rung: RUNGS[i + 1], clean_streak: 0, fail_streak: 0 };
    }
    return { rung: s.rung, clean_streak: streak, fail_streak: 0 };
  }
  const fails = s.fail_streak + 1;
  if (fails >= FAILS_TO_MOVE_DOWN) {
    return { rung: RUNGS[Math.max(i - 1, 0)], clean_streak: 0, fail_streak: 0 };
  }
  return { rung: s.rung, clean_streak: 0, fail_streak: fails };
}

/** "Rung 20 min. 1 of 3 clean to move up." */
export function ladderLine(s: LadderState): string {
  const top = s.rung === RUNGS[RUNGS.length - 1];
  if (s.fail_streak > 0 && s.rung === RUNGS[0]) return `Rung ${s.rung} min. 1 fail. Bottom of the ladder.`;
  if (s.fail_streak > 0) return `Rung ${s.rung} min. 1 fail. One more moves you down.`;
  if (top) return `Rung ${s.rung} min. Top of the ladder.`;
  return `Rung ${s.rung} min. ${s.clean_streak} of ${CLEAN_TO_MOVE_UP} clean to move up.`;
}
