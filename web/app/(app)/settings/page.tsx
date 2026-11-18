import { FocusTargetForm } from "@/components/focus-target-form";
import { NewRule } from "@/components/new-rule";
import { RuleSettingsItem } from "@/components/rule-settings-item";
import { loadBase, tomorrowOf } from "@/lib/data";
import { versionOn, type RuleVersion } from "@/lib/domain/rules";
import { signOut } from "../actions";

export default async function SettingsPage() {
  const base = await loadBase();
  const tomorrow = tomorrowOf(base);

  const byRule = new Map<string, RuleVersion[]>();
  for (const v of base.versions) byRule.set(v.rule_id, [...(byRule.get(v.rule_id) ?? []), v]);

  const items = [...byRule.entries()]
    .map(([ruleId, versions]) => {
      const current = versionOn(versions, base.today);
      const next = versions.find((v) => v.effective_from === tomorrow) ?? null;
      return { ruleId, current: current?.archived ? null : current, pending: next };
    })
    // Hide rules that are already removed and have nothing scheduled.
    .filter((i) => i.current || (i.pending && !i.pending.archived))
    .sort((a, b) => (base.order.get(a.ruleId) ?? 0) - (base.order.get(b.ruleId) ?? 0));

  const targetToday = versionOn(base.settingsVersions, base.today)?.focus_target_minutes ?? 90;
  const targetTomorrow = versionOn(base.settingsVersions, tomorrow)?.focus_target_minutes ?? null;

  return (
    <>
      <h1 className="mb-1 text-2xl font-bold">Settings</h1>
      <p className="mb-6 text-sm text-muted">Every change applies from tomorrow. Today stays as it was set.</p>

      <section aria-labelledby="rules" className="mb-10">
        <h2 id="rules" className="text-sm uppercase tracking-widest text-muted">
          Non-negotiables
        </h2>
        <ul className="border-b border-line">
          {items.map((i) => (
            <RuleSettingsItem key={i.ruleId} current={i.current} pending={i.pending} />
          ))}
        </ul>
        <NewRule />
      </section>

      <section aria-labelledby="focus" className="mb-10">
        <h2 id="focus" className="mb-2 text-sm uppercase tracking-widest text-muted">
          Focus
        </h2>
        <FocusTargetForm current={targetToday} pending={targetTomorrow} />
      </section>

      <form action={signOut} className="mt-auto">
        <button type="submit" className="text-sm text-muted underline underline-offset-4">
          Sign out
        </button>
      </form>
    </>
  );
}
