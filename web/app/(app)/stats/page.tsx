import { Bars, TimeColumns } from "@/components/charts/bars";
import { ScoreGrid } from "@/components/charts/score-grid";
import { SpanLine } from "@/components/charts/span-line";
import { loadBase, loadCleanSessions, loadScores, loadUrges } from "@/lib/data";
import { spanSeries } from "@/lib/domain/focus";
import { summarizeWeek } from "@/lib/domain/reviews";
import { addDays } from "@/lib/domain/time";
import { summarizeUrges } from "@/lib/domain/urges";

const DAYS = 30;

export default async function StatsPage() {
  const base = await loadBase();
  const from = addDays(base.today, 1 - DAYS);
  const [sessions, scores, urges] = await Promise.all([
    loadCleanSessions(),
    loadScores(base, from, base.today),
    loadUrges(from),
  ]);
  const span = spanSeries(sessions, base.today);
  const u = summarizeUrges(urges, base.today, base.tz, DAYS);

  return (
    <div className="flex flex-col gap-10">
      <h1 className="-mb-4 text-2xl font-bold">Stats</h1>

      <section aria-labelledby="span">
        <h2 id="span" className="text-sm uppercase tracking-widest text-muted">
          Focus Span
        </h2>
        {span.length === 0 ? (
          <p className="mt-2 text-muted">No baseline yet. The first session sets it.</p>
        ) : (
          <>
            <p className="text-5xl font-bold">
              {span.at(-1)!.minutes}
              <span className="text-xl font-normal text-muted"> min</span>
            </p>
            <p className="mb-4 text-sm text-muted">Longest clean session in the last 7 days.</p>
            {/* The first clean session is always the baseline. */}
            <SpanLine points={span} baseline={sessions[0].minutes ?? 0} />
          </>
        )}
      </section>

      <section aria-labelledby="score">
        <h2 id="score" className="text-sm uppercase tracking-widest text-muted">
          Score, last {DAYS} days
        </h2>
        <p className="mb-3 text-sm text-muted">Average {summarizeWeek(scores).average ?? 0}. Tap a day to open it.</p>
        <ScoreGrid scores={scores} today={base.today} days={DAYS} />
      </section>

      <section aria-labelledby="urges">
        <h2 id="urges" className="mb-2 text-sm uppercase tracking-widest text-muted">
          Urges, last {DAYS} days
        </h2>
        {u.total === 0 ? (
          <p className="text-muted">No urges logged.</p>
        ) : (
          <>
            <dl className="mb-6 grid grid-cols-3 gap-2">
              {[
                ["Beaten", u.beat],
                ["Lost", u.lost],
                ["Not finished", u.total - u.beat - u.lost],
              ].map(([name, n]) => (
                <div key={name}>
                  <dt className="text-sm text-muted">{name}</dt>
                  <dd className="text-3xl font-bold">{n}</dd>
                </div>
              ))}
            </dl>
            {u.triggers.length > 0 && (
              <>
                <h3 className="mb-3 font-semibold">Triggers</h3>
                <Bars rows={u.triggers} />
              </>
            )}
            <h3 className="mt-6 mb-2 font-semibold">Time of day</h3>
            <TimeColumns blocks={u.byTime} />
          </>
        )}
      </section>
    </div>
  );
}
