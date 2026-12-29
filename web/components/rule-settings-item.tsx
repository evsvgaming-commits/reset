"use client";

import { useState, useTransition } from "react";
import { archiveRule, discardRuleChange } from "@/app/(app)/actions";
import { describeDays, describeRule, type RuleVersion } from "@/lib/domain/rules";
import { RuleForm } from "./rule-form";

export function RuleSettingsItem({
  current,
  pending,
  locked,
}: {
  current: RuleVersion | null;
  pending: RuleVersion | null;
  locked: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const shown = current ?? pending!;
  const ruleId = shown.rule_id;

  function run(fn: (id: string) => Promise<{ error?: string }>) {
    setError(null);
    start(async () => {
      const r = await fn(ruleId);
      if (r.error) setError(r.error);
    });
  }

  return (
    <li className="border-b border-line py-4">
      {current ? (
        <>
          <p className="text-lg font-semibold">{current.name}</p>
          <p className="text-sm text-muted">
            {describeRule(current)} {describeDays(current.active_days)}.
          </p>
        </>
      ) : (
        <p className="text-sm uppercase tracking-widest text-muted">New rule</p>
      )}

      {pending && (
        <p className="mt-2 border-l-2 border-accent pl-3 text-sm">
          {pending.archived ? (
            "Removed from tomorrow."
          ) : (
            <>
              From tomorrow: <span className="font-semibold">{pending.name}</span>. {describeRule(pending)}{" "}
              {describeDays(pending.active_days)}.
            </>
          )}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <button type="button" onClick={() => setEditing((e) => !e)} className="underline underline-offset-4">
          {editing ? "Close" : "Edit"}
        </button>
        {pending && (
          <button type="button" disabled={busy} onClick={() => run(discardRuleChange)} className="text-muted underline underline-offset-4">
            Discard change
          </button>
        )}
        {!locked && !pending?.archived && current && (
          <button type="button" disabled={busy} onClick={() => run(archiveRule)} className="text-muted underline underline-offset-4">
            Remove from tomorrow
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-accent">{error}</p>}
      {editing && <RuleForm rule={pending && !pending.archived ? pending : shown} onDone={() => setEditing(false)} />}
    </li>
  );
}
