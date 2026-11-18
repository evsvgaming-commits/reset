"use client";

import { useActionState, useState } from "react";
import { saveRule, type ActionResult } from "@/app/(app)/actions";
import { SESSION_TAGS, type RuleKind, type RuleVersion } from "@/lib/domain/rules";
import { DAY_SHORT } from "@/lib/domain/time";

const KINDS: { value: RuleKind; label: string; help: string }[] = [
  { value: "manual", label: "Manual", help: "Checked by hand, any time that day." },
  { value: "time_locked", label: "Time-locked", help: "Can only be checked inside the window. Missed after it." },
  { value: "session", label: "Session-linked", help: "Completes on a clean focus session. Not checkable by hand." },
];

const input = "w-full border border-line bg-bg px-3 py-3 text-fg focus:border-fg";

export function RuleForm({ rule, onDone }: { rule?: RuleVersion; onDone?: () => void }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(async (prev, form) => {
    const r = await saveRule(prev, form);
    if (r.ok) onDone?.();
    return r;
  }, {});
  const [kind, setKind] = useState<RuleKind>(rule?.kind ?? "manual");
  const days = new Set(rule?.active_days ?? [0, 1, 2, 3, 4, 5, 6]);

  return (
    <form action={action} className="flex flex-col gap-4 py-4">
      {rule && <input type="hidden" name="rule_id" value={rule.rule_id} />}
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted">Name</span>
        <input name="name" required maxLength={60} defaultValue={rule?.name} className={input} />
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm text-muted">Type</legend>
        {KINDS.map((k) => (
          <label key={k.value} className="flex items-start gap-3">
            <input
              type="radio"
              name="kind"
              value={k.value}
              checked={kind === k.value}
              onChange={() => setKind(k.value)}
              className="mt-1.5 h-5 w-5 accent-[var(--color-accent)]"
            />
            <span>
              <span className="block">{k.label}</span>
              <span className="block text-sm text-muted">{k.help}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {kind === "time_locked" && (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted">Window opens</span>
            <input type="time" name="window_start" required defaultValue={rule?.window_start?.slice(0, 5) ?? "04:30"} className={input} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted">Window closes</span>
            <input type="time" name="window_end" required defaultValue={rule?.window_end?.slice(0, 5) ?? "05:15"} className={input} />
          </label>
        </div>
      )}

      {kind === "session" && (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted">Session tag</span>
            <select name="session_tag" defaultValue={rule?.session_tag ?? "sat"} className={input}>
              {SESSION_TAGS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted">Minimum minutes</span>
            <input
              type="number"
              name="session_min_minutes"
              min={10}
              max={180}
              required
              defaultValue={rule?.session_min_minutes ?? 45}
              className={input}
            />
          </label>
        </div>
      )}

      <fieldset>
        <legend className="mb-2 text-sm text-muted">Active days</legend>
        <div className="grid grid-cols-7 gap-1">
          {DAY_SHORT.map((d, i) => (
            <label key={d} className="relative">
              <input type="checkbox" name="days" value={i} defaultChecked={days.has(i)} className="peer sr-only" />
              <span className="flex h-11 items-center justify-center border border-line text-sm text-muted peer-checked:border-fg peer-checked:bg-fg peer-checked:text-bg peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                {d}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <button type="submit" disabled={pending} className="bg-accent py-3 font-bold text-on-accent disabled:opacity-60">
        {pending ? "Saving" : "Save. Applies from tomorrow."}
      </button>
      {state.error && (
        <p role="alert" className="text-sm text-accent">
          {state.error}
        </p>
      )}
    </form>
  );
}
