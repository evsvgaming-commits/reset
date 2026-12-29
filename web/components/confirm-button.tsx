"use client";

import { useState, useTransition } from "react";
import type { ActionResult } from "@/app/(app)/actions";

/** A button that says what will happen before it does it. */
export function ConfirmButton({
  label,
  warning,
  confirm,
  action,
  quiet = false,
}: {
  label: string;
  warning: string;
  confirm: string;
  action: () => Promise<ActionResult>;
  quiet?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function go() {
    setError(null);
    start(async () => {
      const r = await action();
      if (r?.error) setError(r.error);
      else setAsking(false);
    });
  }

  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className={quiet ? "py-2 text-sm text-muted underline underline-offset-4" : "w-full border border-fg py-4 text-lg font-bold"}
      >
        {label}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-3 border border-line p-4">
      <p>{warning}</p>
      <div className="grid grid-cols-2 gap-2 font-bold">
        <button type="button" onClick={go} disabled={pending} className="border border-fg py-3 disabled:opacity-60">
          {pending ? "..." : confirm}
        </button>
        <button type="button" onClick={() => setAsking(false)} disabled={pending} className="border border-line py-3 text-muted">
          Cancel
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-accent">{error}</p>}
    </div>
  );
}
