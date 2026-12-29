"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { finishUrge, startUrge } from "@/app/(app)/actions";
import { TRIGGERS } from "@/lib/domain/urges";

const DELAY_S = 90;

// Trigger, 90-second delay, replacement, result. Same flow as extension/block/block.js.
type Step =
  | { at: "trigger" }
  | { at: "delay"; id: string }
  | { at: "replace"; id: string }
  | { at: "result"; id: string; replacement: string }
  | { at: "done"; result: string };

const choice = "border border-line px-4 py-4 text-left text-lg active:bg-raise disabled:opacity-60";

export function UrgeFlow({ replacements, children }: { replacements: string[]; children: React.ReactNode }) {
  const [step, setStep] = useState<Step>({ at: "trigger" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function pickTrigger(value: string) {
    setError(null);
    start(async () => {
      const r = await startUrge(value);
      if (r.id) setStep({ at: "delay", id: r.id });
      else setError(r.error ?? "Could not save. Try again.");
    });
  }

  function pickResult(id: string, replacement: string, result: string) {
    setError(null);
    start(async () => {
      const r = await finishUrge(id, replacement, result);
      if (r.error) setError(r.error);
      else setStep({ at: "done", result });
    });
  }

  return (
    <div className="flex flex-1 flex-col" aria-live="polite">
      {step.at === "trigger" && (
        <>
          <h1 className="mb-6 text-3xl font-bold">What set it off?</h1>
          <div className="grid grid-cols-2 gap-2">
            {TRIGGERS.map((t) => (
              <button key={t.value} type="button" disabled={pending} onClick={() => pickTrigger(t.value)} className={choice}>
                {t.label}
              </button>
            ))}
          </div>
          {children}
        </>
      )}

      {step.at === "delay" && <Pacer onDone={() => setStep({ at: "replace", id: step.id })} />}

      {step.at === "replace" && (
        <>
          <h1 className="mb-6 text-3xl font-bold">Do this instead.</h1>
          <div className="grid gap-2">
            {replacements.map((r) => (
              <button key={r} type="button" onClick={() => setStep({ at: "result", id: step.id, replacement: r })} className={choice}>
                {r}
              </button>
            ))}
          </div>
        </>
      )}

      {step.at === "result" && (
        <>
          <h1 className="text-3xl font-bold">{step.replacement}.</h1>
          <p className="mt-2 mb-6 text-lg text-muted">Do it. Then log it.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={pending} onClick={() => pickResult(step.id, step.replacement, "beat")} className={choice}>
              Beat it
            </button>
            <button type="button" disabled={pending} onClick={() => pickResult(step.id, step.replacement, "gave_in")} className={choice}>
              Gave in
            </button>
          </div>
        </>
      )}

      {step.at === "done" && (
        <>
          <h1 className="text-3xl font-bold">{step.result === "beat" ? "Logged. Beat it." : "Slip logged. Streak: 0."}</h1>
          <Link href="/" className="mt-8 bg-accent py-4 text-center text-lg font-bold text-on-accent">
            Done
          </Link>
        </>
      )}

      {error && <p role="alert" className="mt-4 text-accent">{error}</p>}
    </div>
  );
}

function Pacer({ onDone }: { onDone: () => void }) {
  const [left, setLeft] = useState(DELAY_S);
  useEffect(() => {
    const until = Date.now() + DELAY_S * 1000;
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000))), 250);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (left === 0) onDone();
  }, [left, onDone]);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-10">
      <div className="grid h-64 w-64 place-items-center">
        <div className="pacer col-start-1 row-start-1 h-64 w-64 rounded-full border-2 border-accent" />
        <p role="timer" className="col-start-1 row-start-1 font-mono text-4xl tabular-nums">
          {left}
        </p>
      </div>
      <p className="text-lg">Wait 90 seconds. Breathe with the circle.</p>
    </div>
  );
}
