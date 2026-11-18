import { DayView } from "@/components/day-view";
import { loadBase, loadDay } from "@/lib/data";

export default async function TodayPage() {
  const base = await loadBase();
  const view = await loadDay(base, base.today);
  return (
    <>
      <DayView view={view} startDay={base.startDay} today={base.today} />
      <section className="mt-8 border-t border-line pt-4 text-muted">
        <p>No program running.</p>
      </section>
    </>
  );
}
