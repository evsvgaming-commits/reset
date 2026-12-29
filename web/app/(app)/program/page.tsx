import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { ProgramStart } from "@/components/program-start";
import { SyncBlocker } from "@/components/sync-blocker";
import { isLocked, loadBase, loadBlocker, loadSlips, tomorrowOf } from "@/lib/data";
import { cleanStreak, type DayMark, programStatus, slipLine } from "@/lib/domain/program";
import { describeDays, describeRule, rulesForDay, versionOn, type RuleVersion } from "@/lib/domain/rules";
import { addDays, formatDay } from "@/lib/domain/time";
import { endProgram, keepProgram } from "../actions";

const MARK: Record<DayMark, { cls: string; word: string }> = {
  clean: { cls: "border-fg bg-fg", word: "clean" },
  slipped: { cls: "border-muted", word: "slipped" },
  today: { cls: "border-accent", word: "today" },
  today_slipped: { cls: "border-accent", word: "today, slipped" },
};

export default async function ProgramPage() {
  const base = await loadBase();
  return isLocked(base) ? <Running base={base} /> : <Setup base={base} />;
}

type Base = Awaited<ReturnType<typeof loadBase>>;

async function Running({ base }: { base: Base }) {
  const p = base.program!;
  const s = programStatus(p, base.slipDays, base.today);
  const slips = (await loadSlips(20)).filter((x) => x.day >= p.start_day);
  const plans = slips.filter((x) => x.plan_if && x.plan_then);

  return (
    <>
      <SyncBlocker on={p.id} />
      <h1 className="text-4xl font-bold">Day {s.day}</h1>
      <p className="mt-2 text-lg">
        {s.banked} of {p.length_days} clean days banked. {s.toGo} to go.
      </p>
      <p className="text-lg text-muted">Clean streak {cleanStreak(base.slipDays, base.startDay, base.today)}.</p>

      <ol aria-label="Days" className="mt-6 grid grid-cols-10 gap-1.5">
        {s.marks.map((m) => (
          <li key={m.day} title={`${formatDay(m.day)}: ${MARK[m.mark].word}`} className={`aspect-square border-2 ${MARK[m.mark].cls}`}>
            <span className="sr-only">
              {formatDay(m.day)}: {MARK[m.mark].word}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm text-muted">Filled: clean. Empty: slipped. Outlined: today, banked at midnight.</p>

      {plans.length > 0 && (
        <section aria-labelledby="plans" className="mt-8">
          <h2 id="plans" className="mb-1 text-sm uppercase tracking-widest text-muted">
            Your plans
          </h2>
          <ul className="border-t border-line">
            {[...new Map(plans.map((x) => [`${x.plan_if}|${x.plan_then}`, x])).values()].slice(0, 5).map((x) => (
              <li key={x.id} className="border-b border-line py-3">
                <p>
                  If {x.plan_if}, then {x.plan_then}.
                </p>
                <p className="text-sm text-muted">
                  {formatDay(x.day)}. {slipLine(x, base.tz, x.host)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-auto pt-10">
        {p.ends_after_day ? (
          <>
            <p className="mb-3">Program ends at midnight. Blocking holds until then.</p>
            <ConfirmButton label="Keep the program" warning="The slip stays logged. The banked days stay banked." confirm="Keep it" action={keepProgram} />
          </>
        ) : (
          <ConfirmButton
            quiet
            label="End the program"
            warning={`Logs a slip. Drops ${s.banked} banked days. Blocking holds until midnight.`}
            confirm="End it"
            action={endProgram}
          />
        )}
      </div>
    </>
  );
}

async function Setup({ base }: { base: Base }) {
  const { entries, devices } = await loadBlocker();
  const tomorrow = tomorrowOf(base);
  const settings = versionOn(base.settingsVersions, tomorrow)!;
  // Every rule in effect from tomorrow, whatever its days.
  const rules = new Map<string, RuleVersion>();
  for (let i = 0; i < 7; i++) {
    for (const v of rulesForDay(base.versions, addDays(tomorrow, i), base.order)) rules.set(v.rule_id, v);
  }
  const sites = (list: string) => entries.filter((e) => e.list === list).map((e) => e.host + e.path).join(", ") || "Nothing";

  return (
    <>
      <SyncBlocker on={base.program?.id ?? "none"} />
      <h1 className="text-2xl font-bold">Start a program</h1>
      <p className="mt-1 mb-6 text-muted">
        It ends after that many clean days. A slipped day doesn&apos;t count. It doesn&apos;t erase the ones before it. Today is day 1.
      </p>

      <h2 className="text-sm uppercase tracking-widest text-muted">What locks</h2>
      <dl className="mb-3 border-t border-line">
        <Item name="Blocked all day">{sites("scroll")}</Item>
        <Item name={`Blocked except one ${settings.messaging_window_minutes}-minute window a day`}>{sites("messaging")}</Item>
        <Item name="Non-negotiables">
          {[...rules.values()]
            .sort((a, b) => (base.order.get(a.rule_id) ?? 0) - (base.order.get(b.rule_id) ?? 0))
            .map((v) => (
              <span key={v.rule_id} className="block">
                {v.name}. <span className="text-muted">{describeRule(v)} {describeDays(v.active_days)}.</span>
              </span>
            ))}
        </Item>
        <Item name="Daily focus target">{settings.focus_target_minutes} min</Item>
        <Item name="Blocker on in">
          {devices.length === 0 ? "No browser paired." : devices.map((d) => d.name + (d.incognito ? "" : " (private windows not allowed yet)")).join(", ")}
        </Item>
      </dl>
      <Link href="/settings" className="mb-8 text-sm underline underline-offset-4">
        Change it in Settings first
      </Link>
      <ProgramStart />
    </>
  );
}

function Item({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-line py-3">
      <dt className="text-sm text-muted">{name}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}
