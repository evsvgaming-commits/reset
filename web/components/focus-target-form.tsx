"use client";

import { useActionState } from "react";
import { saveFocusTarget, type ActionResult } from "@/app/(app)/actions";

export function FocusTargetForm({ current, pending }: { current: number; pending: number | null }) {
  const [state, action, busy] = useActionState<ActionResult, FormData>(saveFocusTarget, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor="minutes" className="text-sm text-muted">
        Daily focus target, minutes. Today: {current}.
        {pending !== null && pending !== current && ` From tomorrow: ${pending}.`}
      </label>
      <div className="flex gap-2">
        <input
          id="minutes"
          name="minutes"
          type="number"
          min={10}
          max={600}
          required
          defaultValue={pending ?? current}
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
