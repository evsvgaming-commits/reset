import { Facts } from "@/components/facts";
import { WeeklyForm } from "@/components/review-forms";
import { loadBase, loadReviews, loadScores, loadSessions, loadUrges } from "@/lib/data";
import { focusSpan } from "@/lib/domain/focus";
import { spanTrend, summarizeWeek } from "@/lib/domain/reviews";
import { addDays, formatDay } from "@/lib/domain/time";
import { summarizeUrges } from "@/lib/domain/urges";

export default async function WeeklyReviewPage() {
  const base = await loadBase();
  const { week, weekChange, previousChange } = await loadReviews(base);
  if (!week) {
    return (
      <>
        <h1 className="text-2xl font-bold">Weekly review</h1>
        <p className="mt-2 text-muted">Opens Sunday at 18:00.</p>
      </>
    );
  }

  const sunday = addDays(week, 6);
  const [scores, sessions, urges] = await Promise.all([
    loadScores(base, week, sunday),
    loadSessions(addDays(week, -7), sunday),
    loadUrges(week),
  ]);
  const w = summarizeWeek(scores);
  const u = summarizeUrges(urges, sunday, base.tz);
  const slips = scores.filter((s) => base.slipDays.has(s.day)).length;

  return (
    <>
      <h1 className="mb-1 text-2xl font-bold">Weekly review</h1>
      <p className="mb-4 text-muted">
        {formatDay(week)} to {formatDay(sunday)}
      </p>
      <Facts
        rows={[
          ["Focus Span", spanTrend(focusSpan(sessions, sunday), focusSpan(sessions, addDays(week, -1)))],
          ["Average score", w.average ?? "No days"],
          ["Best day", w.best ? `${formatDay(w.best.day)}, ${w.best.total}` : "No days"],
          ...(w.worst ? ([["Worst day", `${formatDay(w.worst.day)}, ${w.worst.total}`]] as [string, string][]) : []),
          ["Clean days", `${scores.length - slips} of ${scores.length}`],
          ["Urges", `${u.beat} beaten, ${u.lost} lost`],
          ["Top triggers", u.triggers.length ? u.triggers.slice(0, 3).map((t) => `${t.label} ${t.count}`).join(", ") : "None logged"],
          ...(previousChange ? ([["Last week's change", previousChange]] as [string, string][]) : []),
        ]}
      />
      <WeeklyForm week={week} saved={weekChange} />
    </>
  );
}
