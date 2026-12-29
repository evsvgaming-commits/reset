"use client";

import { useActionState } from "react";
import { saveEveningReview, saveWeeklyReview, type ReviewState } from "@/app/(app)/actions";
import { SESSION_TAGS } from "@/lib/domain/rules";

const input = "w-full border border-line bg-bg px-3 py-3 text-fg placeholder:text-muted focus:border-fg";
const submit = "bg-accent py-4 text-lg font-bold text-on-accent disabled:opacity-60";

export function EveningForm({ day, saved }: { day: string; saved: { line: string; tag: string; time: string } | null }) {
  const [state, action, pending] = useActionState<ReviewState, FormData>(saveEveningReview.bind(null, day), {});
  const v = state.values ?? saved ?? { line: "", tag: "", time: "" };
  return (
    <form action={action} className="flex flex-col gap-6">
      <label className="flex flex-col gap-2">
        <span className="text-lg font-semibold">One line: what went wrong, or right</span>
        <input name="line" maxLength={200} required defaultValue={v.line} className={input} />
      </label>
      <fieldset key={v.tag}>
        <legend className="mb-2 text-lg font-semibold">First focus block tomorrow</legend>
        <div className="mb-2 grid grid-cols-3 gap-2">
          {SESSION_TAGS.map((t) => (
            <label key={t.value} className="relative">
              <input type="radio" name="tag" value={t.value} required defaultChecked={v.tag === t.value} className="peer sr-only" />
              <span className="flex h-12 items-center justify-center border border-line peer-checked:border-fg peer-checked:bg-fg peer-checked:font-bold peer-checked:text-bg peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                {t.label}
              </span>
            </label>
          ))}
        </div>
        <input type="time" name="time" aria-label="Start time" required defaultValue={v.time} className={input} />
      </fieldset>
      <button type="submit" disabled={pending} className={submit}>
        {pending ? "Saving" : "Save review"}
      </button>
      {state.error && <p role="alert" className="text-accent">{state.error}</p>}
    </form>
  );
}

export function WeeklyForm({ week, saved }: { week: string; saved: string | null }) {
  const [state, action, pending] = useActionState<ReviewState, FormData>(saveWeeklyReview.bind(null, week), {});
  return (
    <form action={action} className="flex flex-col gap-6">
      <label className="flex flex-col gap-2">
        <span className="text-lg font-semibold">One change for next week</span>
        <input
          name="change"
          maxLength={200}
          required
          defaultValue={state.values?.change ?? saved ?? ""}
          placeholder="Phone stays in the kitchen until 17:00."
          className={input}
        />
      </label>
      <button type="submit" disabled={pending} className={submit}>
        {pending ? "Saving" : "Save review"}
      </button>
      {state.error && <p role="alert" className="text-accent">{state.error}</p>}
    </form>
  );
}
