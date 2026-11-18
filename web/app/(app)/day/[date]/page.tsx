import { notFound, redirect } from "next/navigation";
import { DayView } from "@/components/day-view";
import { loadBase, loadDay } from "@/lib/data";
import { isDateStr } from "@/lib/domain/time";

export default async function DayPage({ params }: PageProps<"/day/[date]">) {
  const { date } = await params;
  if (!isDateStr(date)) notFound();
  const base = await loadBase();
  if (date >= base.today) redirect("/");
  if (date < base.startDay) notFound();
  const view = await loadDay(base, date);
  return <DayView view={view} startDay={base.startDay} today={base.today} />;
}
