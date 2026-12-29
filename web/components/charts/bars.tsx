/** Horizontal bars, value at the tip. */
export function Bars({ rows }: { rows: { label: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <dt className="text-sm">{r.label}</dt>
          <dd className="flex items-center gap-2 text-sm tabular-nums">
            <span aria-hidden className="h-5 rounded-r-[4px] bg-chart" style={{ width: `calc((100% - 2.5rem) * ${r.count / max})` }} />
            {r.count}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Counts per 3-hour block, value on the cap. */
export function TimeColumns({ blocks }: { blocks: number[] }) {
  const max = Math.max(1, ...blocks);
  const hh = (i: number) => String(i * 3).padStart(2, "0");
  return (
    <ol className="grid grid-cols-8 gap-[2px]">
      {blocks.map((n, i) => (
        <li key={i} aria-label={`${hh(i)}:00 to ${hh(i + 1)}:00: ${n}`} className="flex flex-col items-center text-sm tabular-nums">
          <span className="flex h-28 w-full flex-col items-center justify-end border-b border-line">
            {n > 0 && <span>{n}</span>}
            <span className="w-6 rounded-t-[4px] bg-chart" style={{ height: `${(n / max) * 80}%` }} />
          </span>
          <span className="mt-1 text-muted">{hh(i)}</span>
        </li>
      ))}
    </ol>
  );
}
