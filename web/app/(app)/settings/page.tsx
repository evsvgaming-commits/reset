import { FocusTargetForm } from "@/components/focus-target-form";
import { NewRule } from "@/components/new-rule";
import { PairBrowser } from "@/components/pair-browser";
import { RemoveList } from "@/components/remove-list";
import { RuleSettingsItem } from "@/components/rule-settings-item";
import { SyncBlocker } from "@/components/sync-blocker";
import { type BlockEntry, type Device, loadBase, loadBlocker, loadReplacements, tomorrowOf } from "@/lib/data";
import { versionOn, type RuleVersion } from "@/lib/domain/rules";
import { addBlockEntry, addReplacement, removeBlockEntry, removeDevice, removeReplacement, signOut } from "../actions";

const LISTS: { list: BlockEntry["list"]; title: string; note: string }[] = [
  { list: "scroll", title: "Scroll list", note: "Blocked in every session." },
  { list: "messaging", title: "Messaging list", note: "Blocked in every session." },
  { list: "focus", title: "Sessions only", note: "Blocked in sessions, never outside them." },
];

function lastSeen(d: Device): string {
  const n = d.minutesAgo;
  const ago = n < 2 ? "just now" : n < 120 ? `${n} min ago` : n < 2880 ? `${Math.floor(n / 60)} h ago` : `${Math.floor(n / 1440)} days ago`;
  return `Last check-in ${ago}.${d.incognito === false ? " Private windows not covered." : ""}`;
}

export default async function SettingsPage() {
  const base = await loadBase();
  const [{ entries, devices }, replacements] = await Promise.all([loadBlocker(), loadReplacements()]);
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
      <p className="mb-6 text-sm text-muted">
        Rules and targets change from tomorrow. Today stays as it was set. Lists and browsers change now.
      </p>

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

      <section id="browsers" aria-labelledby="browsers-h" className="mb-10 scroll-mt-4">
        <h2 id="browsers-h" className="mb-2 text-sm uppercase tracking-widest text-muted">
          Paired browsers
        </h2>
        {devices.length === 0 ? (
          <p className="text-muted">None. Sessions on a computer need one.</p>
        ) : (
          <RemoveList items={devices.map((d) => ({ id: d.id, label: d.name, note: lastSeen(d) }))} remove={removeDevice} />
        )}
        <PairBrowser />
      </section>

      {LISTS.map(({ list, title, note }) => (
        <section key={list} aria-labelledby={`list-${list}`} className="mb-10">
          <h2 id={`list-${list}`} className="text-sm uppercase tracking-widest text-muted">
            {title}
          </h2>
          <p className="mb-2 text-sm text-muted">{note}</p>
          <RemoveList
            items={entries.filter((e) => e.list === list).map((e) => ({ id: e.id, label: e.host + e.path }))}
            remove={removeBlockEntry}
            add={addBlockEntry}
            field="site"
            hidden={{ list }}
            placeholder="reddit.com"
          />
        </section>
      ))}
      <SyncBlocker on={entries.map((e) => e.id + e.list).join()} />

      <section aria-labelledby="repl" className="mb-10">
        <h2 id="repl" className="mb-2 text-sm uppercase tracking-widest text-muted">
          Urge replacements
        </h2>
        <RemoveList
          items={replacements}
          remove={removeReplacement}
          add={addReplacement}
          field="label"
          placeholder="What to do instead"
        />
      </section>

      <form action={signOut} className="mt-auto">
        <button type="submit" className="text-sm text-muted underline underline-offset-4">
          Sign out
        </button>
      </form>
    </>
  );
}
