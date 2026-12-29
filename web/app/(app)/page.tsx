import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { DayView } from "@/components/day-view";
import { SyncBlocker } from "@/components/sync-blocker";
import { isLocked, loadBase, loadDay, loadMessaging } from "@/lib/data";
import { cleanStreak, programStatus, statusLine } from "@/lib/domain/program";
import { formatDay, formatLocalTime } from "@/lib/domain/time";
import { logSlip, startMessagingWindow } from "./actions";

export default async function TodayPage() {
  const base = await loadBase();
  const view = await loadDay(base, base.today);
  const messaging = await loadMessaging(base, view);
  const { program } = base;
  const streak = cleanStreak(base.slipDays, base.startDay, base.today);
  const open = messaging?.state === "open" ? messaging.endsAt : null;

  return (
    <DayView view={view} startDay={base.startDay} today={base.today}>
      <SyncBlocker on={`${program?.id}${program?.status}${open}`} />
      <section aria-label="Program" className="mb-6 border-y border-line py-3">
        <Link href="/program" className="block">
          {isLocked(base) ? (
            <span className="block text-lg font-semibold">{statusLine(programStatus(program!, base.slipDays, base.today))}</span>
          ) : program?.status === "finished" ? (
            <span className="block text-lg font-semibold">
              Program finished {formatDay(program.finished_day!)}. {program.length_days} clean days.
            </span>
          ) : (
            <span className="block text-lg font-semibold underline underline-offset-4">No program running. Start one.</span>
          )}
          <span className="block text-muted">
            Clean streak {streak}.{isLocked(base) && program!.ends_after_day && " Program ends at midnight."}
          </span>
        </Link>
      </section>

      <div className="mb-2 grid grid-cols-2 gap-2 text-center text-lg font-bold">
        <Link href="/focus" className="bg-accent py-4 text-on-accent">
          Start focus
        </Link>
        <Link href="/urge" className="border border-fg py-4">
          Urge
        </Link>
      </div>

      {messaging && (
        <div className="mb-2">
          {messaging.state === "ready" && (
            <ConfirmButton
              label={`Open messaging, ${messaging.minutes} min`}
              warning={`One window a day. ${messaging.minutes} minutes from now, no pause.`}
              confirm="Open it"
              action={startMessagingWindow}
            />
          )}
          {messaging.state !== "ready" && (
            <p className="border border-line px-4 py-3 text-muted">
              {messaging.state === "open" && (
                <span className="text-fg">Messaging open until {formatLocalTime(new Date(messaging.endsAt), base.tz)}.</span>
              )}
              {messaging.state === "used" && "Messaging window used."}
              {messaging.state === "locked" && `Messaging window: ${messaging.rule} first.`}
            </p>
          )}
        </div>
      )}
      <div className="mb-6">
        <ConfirmButton
          quiet
          label="Log a slip"
          warning="Today stops counting. The streak goes to 0. Then a debrief."
          confirm="Log it"
          action={logSlip}
        />
      </div>
    </DayView>
  );
}
