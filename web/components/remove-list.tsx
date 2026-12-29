"use client";

import { useActionState, useState, useTransition } from "react";
import type { ActionResult } from "@/app/(app)/actions";

/** A plain list with a Remove button per row and an add field under it. */
export function RemoveList({
  items,
  remove,
  add,
  field,
  hidden,
  placeholder,
}: {
  items: { id: string; label: string; note?: string }[];
  remove?: (id: string) => Promise<ActionResult>; // left out while locked
  add?: (prev: ActionResult, form: FormData) => Promise<ActionResult>;
  field?: string;
  hidden?: Record<string, string>;
  placeholder?: string;
}) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(id: string) {
    if (!remove) return;
    setError(null);
    start(async () => {
      const r = await remove(id);
      if (r.error) setError(r.error);
    });
  }

  return (
    <>
      <ul className="border-t border-line">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-4 border-b border-line py-3">
            <span className="min-w-0 break-words">
              {i.label}
              {i.note && <span className="block text-sm text-muted">{i.note}</span>}
            </span>
            {remove && (
              <button
                type="button"
                disabled={busy}
                onClick={() => run(i.id)}
                aria-label={`Remove ${i.label}`}
                className="shrink-0 py-1 text-sm text-muted underline underline-offset-4"
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-accent">{error}</p>}
      {add && field && <AddField add={add} field={field} hidden={hidden} placeholder={placeholder} />}
    </>
  );
}

function AddField({
  add,
  field,
  hidden = {},
  placeholder,
}: {
  add: (prev: ActionResult, form: FormData) => Promise<ActionResult>;
  field: string;
  hidden?: Record<string, string>;
  placeholder?: string;
}) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(add, {});
  return (
    <form action={action} className="mt-3">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <div className="flex gap-2">
        <input
          name={field}
          required
          maxLength={80}
          autoComplete="off"
          autoCapitalize="none"
          placeholder={placeholder}
          aria-label={placeholder}
          className="min-w-0 flex-1 border border-line bg-bg px-3 py-3 placeholder:text-muted"
        />
        <button type="submit" disabled={pending} className="border border-fg px-4 font-semibold disabled:opacity-60">
          Add
        </button>
      </div>
      {state.error && <p role="alert" className="mt-2 text-sm text-accent">{state.error}</p>}
    </form>
  );
}
