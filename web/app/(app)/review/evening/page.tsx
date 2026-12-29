import { Facts } from "@/components/facts";
import { EveningForm } from "@/components/review-forms";
import { loadBase, loadDay, loadReviews, loadSessions, loadUrges } from "@/lib/data";
import { formatDay } from "@/lib/domain/time";

export default async function EveningReviewPage() {
  const base = await loadBase();
  const { today } = base;
  const [reviews, day, sessions, allUrges] = await Promise.all([
    loadReviews(base),
    loadDay(base, today),
    loadSessions(today, today),
    loadUrges(today),
  ]);

  if (!reviews.eveningOpen) {
    return (
      <>
        <h1 className="text-2xl font-bold">Evening review</h1>
        <p className="mt-2 text-muted">Opens at 18:00.</p>
      </>
    );
  }

  const count = (status: string) => sessions.filter((s) => s.status === status).length;
  const urges = (result: string) => allUrges.filter((u) => u.result === result).length;
  const left = day.rows.filter((r) => r.status !== "done").map((r) => r.name);
  const t = reviews.tonight;

  return (
    <>
      <h1 className="mb-4 text-2xl font-bold">Evening review · {formatDay(today)}</h1>
      <Facts
        rows={[
          ["Score so far", `${day.score.total} of 100`],
          ["Non-negotiables", `${day.rows.length - left.length} of ${day.rows.length}`],
          ...(left.length ? ([["Not done", left.join(", ")]] as [string, string][]) : []),
          ["Focus", `${day.focusMinutes} of ${day.focusTarget} min`],
          ["Sessions", `${count("clean")} clean, ${count("failed")} failed`],
          ["Urges", `${urges("beat")} beaten, ${urges("gave_in")} lost`],
          ["Day", day.slipped ? "Slipped" : "Clean"],
        ]}
      />
      <EveningForm day={today} saved={t && { line: t.line, tag: t.block_tag, time: t.block_time.slice(0, 5) }} />
    </>
  );
}
