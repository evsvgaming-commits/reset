"use client";

import { useActionState } from "react";
import { saveDebrief, type DebriefState } from "@/app/(app)/actions";
import { TRIGGERS } from "@/lib/domain/urges";

const input = "w-full border border-line bg-bg px-3 py-3 text-fg placeholder:text-muted focus:border-fg";

export function DebriefForm({ trigger }: { trigger: string | null }) {
  const [state, action, pending] = useActionState<DebriefState, FormData>(saveDebrief, {});
  const v = state.values;
  return (
    <form action={action} className="flex flex-col gap-6">
      <label className="flex flex-col gap-2">
        <span className="text-lg font-semibold">What happened</span>
        <textarea name="what" rows={2} maxLength={500} required defaultValue={v?.what} className={input} />
      </label>

      <fieldset key={v?.trigger ?? "first"}>
        <legend className="mb-2 text-lg font-semibold">Trigger</legend>
        <div className="grid grid-cols-2 gap-2">
          {TRIGGERS.map((t) => (
            <label key={t.value} className="relative">
              <input
                type="radio"
                name="trigger"
                value={t.value}
                required
                defaultChecked={(v?.trigger || trigger) === t.value}
                className="peer sr-only"
              />
              <span className="flex h-full items-center border border-line px-3 py-3 peer-checked:border-fg peer-checked:bg-fg peer-checked:font-bold peer-checked:text-bg peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                {t.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-lg font-semibold">Plan for next time</legend>
        <label className="flex items-center gap-3">
          <span className="w-12 shrink-0 text-muted">If</span>
          <input name="plan_if" maxLength={200} required defaultValue={v?.plan_if} placeholder="I get stuck on a problem" className={input} />
        </label>
        <label className="flex items-center gap-3">
          <span className="w-12 shrink-0 text-muted">then</span>
          <input name="plan_then" maxLength={200} required defaultValue={v?.plan_then} placeholder="I skip it and do the next one" className={input} />
        </label>
      </fieldset>

      <button type="submit" disabled={pending} className="bg-accent py-4 text-lg font-bold text-on-accent disabled:opacity-60">
        {pending ? "Saving" : "Save debrief"}
      </button>
      {state.error && <p role="alert" className="text-accent">{state.error}</p>}
    </form>
  );
}
