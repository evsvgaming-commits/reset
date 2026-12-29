import Link from "next/link";
import { calendarRows, type DayScore } from "@/lib/domain/reviews";
import { DAY_SHORT, formatDay } from "@/lib/domain/time";

// Low to high. Light text on the dark steps, black on the bright ones.
const STEPS = [
  "bg-heat-0 text-fg",
  "bg-heat-1 text-fg",
  "bg-heat-2 text-fg",
  "bg-heat-3 text-black",
  "bg-heat-4 text-black",
];
const step = (total: number) => STEPS[Math.min(4, Math.floor(total / 20))];

/** One cell per day with its score. A tap opens the day. */
export function ScoreGrid({ scores, today, days }: { scores: DayScore[]; today: string; days: number }) {
  return (
    <figure>
      <table className="w-full table-fixed border-separate border-spacing-[2px] text-center text-sm">
        <thead>
          <tr className="text-muted">
            <th className="w-14 text-left font-normal">Week</th>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <th key={d} className="font-normal">
                {DAY_SHORT[d]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {calendarRows(scores, today, days).map((row) => (
            <tr key={row.week}>
              <th scope="row" className="text-left font-normal text-muted">
                {row.week}
              </th>
              {row.cells.map((c, i) => (
                <td key={i} className="h-10 p-0">
                  {c && (
                    <Link
                      href={c.day === today ? "/" : `/day/${c.day}`}
                      title={`${formatDay(c.day)}: ${c.total}`}
                      aria-label={`${formatDay(c.day)}: ${c.total} of 100`}
                      className={`flex h-full items-center justify-center font-mono tabular-nums hover:outline-2 hover:outline-fg ${step(c.total)}`}
                    >
                      {c.total}
                    </Link>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="mt-2 flex items-center gap-2 text-sm text-muted">
        0
        <span aria-hidden className="flex gap-[2px]">
          {STEPS.map((s) => (
            <span key={s} className={`h-3 w-6 ${s}`} />
          ))}
        </span>
        100
      </figcaption>
    </figure>
  );
}
