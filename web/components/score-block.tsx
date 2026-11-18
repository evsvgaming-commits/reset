import type { Score } from "@/lib/domain/score";

export function ScoreBlock({ score, label }: { score: Score; label: string }) {
  const parts: [string, number, number][] = [
    ["Rules", score.rules, 40],
    ["Focus", score.focus, 30],
    ["Clean", score.clean, 20],
    ["Review", score.review, 10],
  ];
  return (
    <section aria-label={label} className="mb-8">
      <p className="text-sm uppercase tracking-widest text-muted">{label}</p>
      <p className="font-mono text-7xl font-bold leading-none tabular-nums">
        {score.total}
        <span className="text-2xl font-normal text-muted">/100</span>
      </p>
      <dl className="mt-3 grid grid-cols-4 gap-2 text-sm">
        {parts.map(([name, got, max]) => (
          <div key={name}>
            <dt className="text-muted">{name}</dt>
            <dd className="font-mono tabular-nums">
              {got}/{max}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
