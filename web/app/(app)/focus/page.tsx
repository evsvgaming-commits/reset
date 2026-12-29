import Link from "next/link";
import { redirect } from "next/navigation";
import { FocusSetup } from "@/components/focus-setup";
import { FocusTimer } from "@/components/focus-timer";
import { SyncBlocker } from "@/components/sync-blocker";
import { loadBase, loadFocus, loadReviews } from "@/lib/data";
import { resultLines } from "@/lib/domain/focus";
import { allowedLengths, ladderLine } from "@/lib/domain/ladder";
import { tagLabel } from "@/lib/domain/rules";
import { formatLocalTime } from "@/lib/domain/time";
import { requestOrigin } from "@/lib/origin";

const UUID = /^[0-9a-f-]{36}$/;

export default async function FocusPage({ searchParams }: PageProps<"/focus">) {
  const { s } = await searchParams;
  const showId = typeof s === "string" && UUID.test(s) ? s : null;
  // A running timer is not interrupted by a debrief. Everything else is.
  const base = await loadBase({ gate: false });
  const view = await loadFocus(base, showId);
  const time = (iso: string) => formatLocalTime(new Date(iso), base.tz);

  if (view.running) {
    const r = view.running;
    // Keep the id in the URL so the result shows when it ends.
    if (r.id !== showId) redirect(`/focus?s=${r.id}`);
    return (
      <FocusTimer
        key={r.id}
        id={r.id}
        baseline={r.kind === "baseline"}
        tag={tagLabel(r.tag)}
        startedAt={Date.parse(r.started_at)}
        endsAt={r.planned_end ? Date.parse(r.planned_end) : null}
        endsAtText={r.planned_end ? time(r.planned_end) : null}
        serverNow={view.serverNow}
        desktop={r.origin === "desktop"}
        hits={r.blocked_hits}
      />
    );
  }

  if (base.openSlips > 0) redirect("/debrief");

  const holding = view.blockingUntil && (
    <p className="text-muted">Sites stay blocked until {time(view.blockingUntil)}.</p>
  );

  if (view.shown) {
    const [head, ...rest] = resultLines(view.shown.session, base.tz, view.shown.hosts);
    return (
      <div className="flex flex-1 flex-col">
        <SyncBlocker on={view.shown.session.id} />
        <h1 className="text-4xl font-bold leading-tight">{head}</h1>
        <div className="mt-4 flex flex-col gap-1 text-lg">
          {rest.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
        <div className="mt-8 flex flex-col gap-1 border-t border-line pt-4 text-muted">
          {view.ladder && <p>{ladderLine(view.ladder)}</p>}
          <p>Focus Span {view.span} min.</p>
          {holding}
        </div>
        <div className="mt-auto grid grid-cols-2 gap-2 pt-8 text-center text-lg font-bold">
          <Link href="/focus" className="bg-accent py-4 text-on-accent">
            {view.shown.session.status === "failed" ? "Run it back" : "Next session"}
          </Link>
          <Link href="/" className="border border-fg py-4">
            Done
          </Link>
        </div>
      </div>
    );
  }

  const { lastNight } = await loadReviews(base);
  return (
    <>
      <h1 className="text-2xl font-bold">{view.ladder ? "Focus" : "Baseline"}</h1>
      <div className="mt-1 mb-6 flex flex-col gap-1 text-muted">
        {view.ladder ? (
          <>
            <p>{ladderLine(view.ladder)}</p>
            <p>Focus Span {view.span} min.</p>
          </>
        ) : (
          <p>First session. It counts up until you stop. That is where the ladder starts.</p>
        )}
        {holding}
      </div>
      <FocusSetup
        lengths={view.ladder ? allowedLengths(view.ladder.rung) : null}
        origin={await requestOrigin()}
        defaultTag={lastNight?.block_tag ?? "homework"}
      />
    </>
  );
}
