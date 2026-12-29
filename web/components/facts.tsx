/** Name and value rows. */
export function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="mb-8 border-t border-line">
      {rows.map(([name, value]) => (
        <div key={name} className="flex justify-between gap-6 border-b border-line py-2">
          <dt className="shrink-0 text-muted">{name}</dt>
          <dd className="text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
