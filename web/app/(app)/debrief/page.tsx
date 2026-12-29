import { redirect } from "next/navigation";
import { DebriefForm } from "@/components/debrief-form";
import { isLocked, loadBase, loadSlips } from "@/lib/data";
import { programStatus, slipLine } from "@/lib/domain/program";

/** Every other screen sends you here until the slip is debriefed. */
export default async function DebriefPage() {
  const base = await loadBase({ gate: false });
  if (base.openSlips === 0) redirect("/");
  const open = (await loadSlips(50)).filter((s) => !s.debriefed_at);
  const today = base.slipDays.has(base.today) && isLocked(base) ? programStatus(base.program!, base.slipDays, base.today) : null;

  return (
    <>
      <h1 className="text-3xl font-bold leading-tight">
        {open.length > 1 ? `${open.length} slips logged.` : "Slip logged."} Streak: 0.
        {today && ` Day ${today.day} doesn't count.`}
      </h1>
      <ul className="mt-3 mb-8 text-muted">
        {open.slice(0, 5).map((s) => (
          <li key={s.id}>{slipLine(s, base.tz, s.host)}</li>
        ))}
      </ul>
      <DebriefForm trigger={open.find((s) => s.trigger)?.trigger ?? null} />
    </>
  );
}
