import { UrgeFlow } from "@/components/urge-flow";
import { loadBase, loadReplacements, loadUrges } from "@/lib/data";
import { addDays } from "@/lib/domain/time";
import { summarizeUrges } from "@/lib/domain/urges";

export default async function UrgePage() {
  const base = await loadBase();
  const [replacements, urges] = await Promise.all([loadReplacements(), loadUrges(addDays(base.today, -6))]);
  const sum = summarizeUrges(urges, base.today, base.tz);

  return (
    <UrgeFlow replacements={replacements.map((r) => r.label)}>
      <section aria-labelledby="week" className="mt-10 border-t border-line pt-4">
        <h2 id="week" className="mb-2 text-sm uppercase tracking-widest text-muted">
          Last 7 days
        </h2>
        {sum.total === 0 ? (
          <p className="text-muted">No urges logged.</p>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
            <Row name="Beaten" value={sum.beat} />
            <Row name="Lost" value={sum.lost} />
            <Row name="Not finished" value={sum.total - sum.beat - sum.lost} />
            {sum.triggers.length > 0 && (
              <Row name="Top triggers" value={sum.triggers.slice(0, 3).map((t) => `${t.label} ${t.count}`).join(", ")} />
            )}
            {sum.peak && <Row name="Most often" value={sum.peak} />}
          </dl>
        )}
      </section>
    </UrgeFlow>
  );
}

function Row({ name, value }: { name: string; value: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{name}</dt>
      <dd className="tabular-nums">{value}</dd>
    </>
  );
}
