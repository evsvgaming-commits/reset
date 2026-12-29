import Link from "next/link";
import { DayView } from "@/components/day-view";
import { loadBase, loadDay } from "@/lib/data";

export default async function TodayPage() {
  const base = await loadBase();
  const view = await loadDay(base, base.today);
  return (
    <>
      <DayView view={view} startDay={base.startDay} today={base.today}>
        <div className="mb-8 grid grid-cols-2 gap-2 text-center text-lg font-bold">
          <Link href="/focus" className="bg-accent py-4 text-on-accent">
            Start focus
          </Link>
          <Link href="/urge" className="border border-fg py-4">
            Urge
          </Link>
        </div>
      </DayView>
      <section className="mt-8 border-t border-line pt-4 text-muted">
        <p>No program running.</p>
      </section>
    </>
  );
}
