"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { startSession } from "@/app/(app)/actions";
import { pingBlocker } from "@/lib/blocker";
import { SESSION_TAGS } from "@/lib/domain/rules";

type Blocker = "checking" | "off" | "unpaired" | { deviceId: string };

export function FocusSetup({
  lengths,
  origin,
  defaultTag,
}: {
  lengths: number[] | null; // null: baseline
  origin: "phone" | "desktop";
  defaultTag: string;
}) {
  const [tag, setTag] = useState(defaultTag);
  const [minutes, setMinutes] = useState(lengths?.[0] ?? null);
  const [blocker, setBlocker] = useState<Blocker>("checking");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const needsBlocker = origin === "desktop";
  const ready = !needsBlocker || typeof blocker === "object";

  useEffect(() => {
    if (!needsBlocker) return;
    let live = true;
    const check = async () => {
      const a = await pingBlocker();
      if (live) setBlocker(!a ? "off" : a.deviceId ? { deviceId: a.deviceId } : "unpaired");
    };
    check();
    const t = setInterval(check, 5000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [needsBlocker]);

  function go() {
    setError(null);
    start(async () => {
      const r = await startSession(tag, minutes, typeof blocker === "object" ? blocker.deviceId : null);
      if (r?.error) setError(r.error);
    });
  }

  const option = (on: boolean) =>
    `flex h-12 items-center justify-center border px-2 ${on ? "border-fg bg-fg font-bold text-bg" : "border-line text-fg"}`;

  return (
    <div className="flex flex-col gap-6">
      <fieldset>
        <legend className="mb-2 text-sm uppercase tracking-widest text-muted">What</legend>
        <div className="grid grid-cols-3 gap-2">
          {SESSION_TAGS.map((t) => (
            <button key={t.value} type="button" aria-pressed={tag === t.value} onClick={() => setTag(t.value)} className={option(tag === t.value)}>
              {t.label}
            </button>
          ))}
        </div>
      </fieldset>

      {lengths && (
        <fieldset>
          <legend className="mb-2 text-sm uppercase tracking-widest text-muted">Minutes</legend>
          <div className="grid grid-cols-5 gap-2 font-mono">
            {lengths.map((m) => (
              <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)} className={option(minutes === m)}>
                {m}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {needsBlocker && (blocker === "off" || blocker === "unpaired") && (
        <p role="status" className="border-l-2 border-accent pl-3">
          {blocker === "off" ? "Blocker is off." : "Blocker is not paired."} Sessions on this computer need it.{" "}
          <Link href="/settings#browsers" className="underline underline-offset-4">
            Set it up
          </Link>
        </p>
      )}

      <button
        type="button"
        onClick={go}
        disabled={pending || !ready}
        className="bg-accent py-4 text-lg font-bold text-on-accent disabled:opacity-40"
      >
        {pending ? "Starting" : lengths ? `Start ${minutes} min` : "Start baseline"}
      </button>
      {error && <p role="alert" className="text-accent">{error}</p>}
    </div>
  );
}
