"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { finishSession, reportBlockerOff, stopSession } from "@/app/(app)/actions";
import { pingBlocker } from "@/lib/blocker";

const CHECK_MS = 15_000;

export function FocusTimer({
  id,
  baseline,
  tag,
  startedAt,
  endsAt,
  endsAtText,
  serverNow,
  desktop,
  hits,
}: {
  id: string;
  baseline: boolean;
  tag: string;
  startedAt: number;
  endsAt: number | null;
  endsAtText: string | null;
  serverNow: number;
  desktop: boolean;
  hits: number;
}) {
  const router = useRouter();
  const [now, setNow] = useState(serverNow);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const finishing = useRef(false);

  // Count on the server's clock.
  useEffect(() => {
    const offset = serverNow - Date.now();
    const t = setInterval(() => setNow(Date.now() + offset), 250);
    return () => clearInterval(t);
  }, [serverNow]);

  const over = endsAt !== null && now >= endsAt;
  useEffect(() => {
    if (!over || finishing.current) return;
    finishing.current = true;
    start(async () => {
      const r = await finishSession(id);
      if (r.error) {
        finishing.current = false;
        router.refresh();
      }
    });
  }, [over, id, router]);

  // Picks up a fail caused by blocked hits, and checks that the blocker is still there.
  useEffect(() => {
    let misses = 0;
    let live = true;
    if (desktop) pingBlocker({ sync: true });
    const check = async () => {
      if (document.visibilityState !== "visible") {
        misses = 0;
        return;
      }
      if (desktop && !baseline) {
        const answer = await pingBlocker();
        if (!live) return;
        misses = answer?.deviceId ? 0 : misses + 1;
        if (misses >= 2) {
          await reportBlockerOff(id);
          return;
        }
      }
      router.refresh();
    };
    const t = setInterval(check, CHECK_MS);
    const onVisible = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [id, desktop, baseline, router]);

  // Keep the screen on. Not supported everywhere; the timer runs either way.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const get = async () => {
      if (document.visibilityState !== "visible") return;
      lock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
    };
    get();
    document.addEventListener("visibilitychange", get);
    return () => {
      document.removeEventListener("visibilitychange", get);
      lock?.release().catch(() => {});
    };
  }, []);

  function stop() {
    setError(null);
    start(async () => {
      const r = await stopSession(id);
      if (r.error) setError(r.error);
    });
  }

  const shown = baseline ? Math.max(0, now - startedAt) : Math.max(0, endsAt! - now);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-bg px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <p className="text-lg text-muted">{baseline ? `${tag}. Baseline.` : tag}</p>
      <div className="text-center">
        <p role="timer" className="font-mono text-[26vw] font-bold leading-none tabular-nums sm:text-[10rem]">
          {clock(shown, baseline)}
        </p>
        {baseline && <p className="mt-6 text-muted">Work until your attention goes. Then stop.</p>}
        {hits > 0 && !baseline && <p className="mt-6 text-accent">Blocked sites opened: {hits} of 3.</p>}
      </div>
      <div className="flex min-h-32 w-full max-w-md flex-col justify-end gap-2">
        {error && <p role="alert" className="text-center text-accent">{error}</p>}
        {baseline ? (
          <button type="button" onClick={stop} disabled={pending} className="border border-fg py-4 text-lg font-bold disabled:opacity-60">
            Stop
          </button>
        ) : confirming ? (
          <>
            <p className="mb-2 text-center">
              Stopping fails the session.{desktop && ` Sites stay blocked until ${endsAtText}.`}
            </p>
            <button type="button" onClick={() => setConfirming(false)} className="bg-accent py-4 text-lg font-bold text-on-accent">
              Keep going
            </button>
            <button type="button" onClick={stop} disabled={pending} className="border border-line py-4 text-muted disabled:opacity-60">
              Stop and fail
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} disabled={pending || over} className="py-4 text-muted">
            Stop
          </button>
        )}
      </div>
    </div>
  );
}

function clock(ms: number, up: boolean): string {
  const s = up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
