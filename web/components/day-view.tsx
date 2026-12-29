import Link from "next/link";
import type { DayView as DayViewData } from "@/lib/data";
import { addDays, formatDay } from "@/lib/domain/time";
import { RuleRow } from "./rule-row";
import { ScoreBlock } from "./score-block";

export function DayView({
  view,
  startDay,
  today,
  children,
}: {
  view: DayViewData;
  startDay: string;
  today: string;
  children?: React.ReactNode;
}) {
  const prev = addDays(view.day, -1);
  const next = addDays(view.day, 1);
  const prevHref = prev >= startDay ? `/day/${prev}` : null;
  const nextHref = view.isToday ? null : next === today ? "/" : `/day/${next}`;

  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">{view.isToday ? `Today · ${formatDay(view.day)}` : formatDay(view.day)}</h1>
        <div className="flex gap-1 font-mono text-lg">
          <NavArrow href={prevHref} label="Previous day">&lt;</NavArrow>
          <NavArrow href={nextHref} label="Next day">&gt;</NavArrow>
        </div>
      </div>
      {!view.isToday && <p className="-mt-2 mb-4 text-sm text-muted">Read-only.</p>}

      <ScoreBlock score={view.score} label={view.isToday ? "Score so far" : "Score"} />
      <p className="-mt-5 mb-6 text-sm text-muted">
        Focus {view.focusMinutes} of {view.focusTarget} min. Focus Span {view.focusSpan} min.
        {view.slipped && " Slipped. The day doesn't count."}
      </p>
      {children}

      <section aria-labelledby="nn">
        <h2 id="nn" className="mb-1 text-sm uppercase tracking-widest text-muted">
          Non-negotiables
        </h2>
        {view.rows.length === 0 ? (
          <p className="py-4 text-muted">No rules active this day.</p>
        ) : (
          <ul className="border-t border-line">
            {view.rows.map((row) => (
              <RuleRow key={row.ruleId} row={row} day={view.day} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function NavArrow({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  const cls = "flex h-11 w-11 items-center justify-center border border-line";
  if (!href) return <span aria-hidden className={`${cls} text-line`}>{children}</span>;
  return (
    <Link href={href} aria-label={label} className={`${cls} hover:border-fg`}>
      {children}
    </Link>
  );
}
