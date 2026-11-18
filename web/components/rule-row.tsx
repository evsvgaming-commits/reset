"use client";

import { useState, useTransition } from "react";
import { checkRule, uncheckRule } from "@/app/(app)/actions";
import type { RuleRowData } from "@/lib/data";

export function RuleRow({ row, day }: { row: RuleRowData; day: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const done = row.status === "done";

  function run(fn: typeof checkRule) {
    setError(null);
    start(async () => {
      const r = await fn(row.ruleId, day);
      if (r.error) setError(r.error);
    });
  }

  const box = (
    <span
      aria-hidden
      className={`mt-1 h-6 w-6 shrink-0 border-2 ${done ? "border-fg bg-fg" : "border-muted"}`}
    />
  );
  const body = (
    <span className="min-w-0 flex-1">
      <span className={`block text-lg font-semibold ${row.status === "missed" ? "text-muted line-through" : ""}`}>
        {row.name}
      </span>
      <span className="block text-sm text-muted">{row.description}</span>
    </span>
  );
  const status = (
    <span
      className={`shrink-0 text-right font-mono text-sm tabular-nums ${
        row.canCheck ? "font-bold text-accent" : done ? "text-fg" : "text-muted"
      }`}
    >
      {pending ? "..." : row.statusText}
    </span>
  );

  return (
    <li className="border-b border-line">
      {row.canCheck ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => run(checkRule)}
          className="flex w-full items-start gap-4 py-4 text-left active:bg-raise"
        >
          {box}
          {body}
          {status}
        </button>
      ) : (
        <div className="flex items-start gap-4 py-4">
          {box}
          {body}
          <span className="flex flex-col items-end gap-1">
            {status}
            {row.canUndo && (
              <button
                type="button"
                disabled={pending}
                onClick={() => run(uncheckRule)}
                className="text-sm text-muted underline underline-offset-4"
              >
                Undo
              </button>
            )}
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="pb-3 pl-10 text-sm text-accent">
          {error}
        </p>
      )}
    </li>
  );
}
