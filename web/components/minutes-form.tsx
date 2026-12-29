"use client";

import { useActionState } from "react";
import type { ActionResult } from "@/app/(app)/actions";

/** A number of minutes that changes from tomorrow. */
export function MinutesForm({
  id,
  label,
  current,
  pending,
  min,
  max,
  save,
}: {
  id: string;
  label: string;
  current: number;
  pending: number;
  min: number;
  max: number;
  save: (prev: ActionResult, form: FormData) => Promise<ActionResult>;
}) {
  const [state, action, busy] = useActionState<ActionResult, FormData>(save, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm text-muted">
        {label}, minutes. Today: {current}.{pending !== current && ` From tomorrow: ${pending}.`}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          name="minutes"
          type="number"
          min={min}
          max={max}
          required
          defaultValue={pending}
          className="w-28 border border-line bg-bg px-3 py-3 font-mono"
        />
        <button type="submit" disabled={busy} className="border border-fg px-4 font-semibold disabled:opacity-60">
          Save
        </button>
      </div>
      {state.error && <p role="alert" className="text-sm text-accent">{state.error}</p>}
      {state.ok && <p className="text-sm text-muted">Saved. Applies from tomorrow.</p>}
    </form>
  );
}
