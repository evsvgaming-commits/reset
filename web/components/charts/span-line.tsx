"use client";

import { type KeyboardEvent, type PointerEvent, useState } from "react";
import { formatDay } from "@/lib/domain/time";

const W = 420;
const H = 200;
const PAD = { top: 16, right: 12, bottom: 24, left: 30 };
const TOPS = [15, 30, 60, 90, 120, 180];

/** Focus Span from the baseline onward, with the baseline as a reference line. */
export function SpanLine({ points, baseline }: { points: { day: string; minutes: number }[]; baseline: number }) {
  const [at, setAt] = useState<number | null>(null);
  const last = points.length - 1;
  const max = Math.max(baseline, ...points.map((p) => p.minutes));
  const top = TOPS.find((t) => t >= max) ?? max;
  const x = (i: number) => PAD.left + (last === 0 ? 0.5 : i / last) * (W - PAD.left - PAD.right);
  const y = (m: number) => H - PAD.bottom - (m / top) * (H - PAD.top - PAD.bottom);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.minutes).toFixed(1)}`).join("");
  const shown = at ?? last;

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((px - PAD.left) / (W - PAD.left - PAD.right)) * last);
    setAt(Math.min(last, Math.max(0, i)));
  }

  function onKey(e: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setAt(Math.min(last, Math.max(0, shown + step)));
  }

  return (
    <figure>
      <p className="mb-1 h-6 text-sm text-muted" aria-live="polite">
        <span className="font-semibold text-fg">{points[shown].minutes} min</span> {formatDay(points[shown].day)}
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-pan-y"
        role="img"
        aria-label={`Focus Span by day. Baseline ${baseline} minutes, now ${points[last].minutes}.`}
        tabIndex={0}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setAt(null)}
        onKeyDown={onKey}
        onBlur={() => setAt(null)}
      >
        {[0, top / 2, top].map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="stroke-line" />
            <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="fill-muted text-[12px] tabular-nums">
              {t}
            </text>
          </g>
        ))}
        <line
          x1={PAD.left}
          x2={W - PAD.right}
          y1={y(baseline)}
          y2={y(baseline)}
          strokeWidth={1.5}
          strokeDasharray="6 4"
          className="stroke-muted"
        />
        <path d={line} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-chart" />
        {at !== null && <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={H - PAD.bottom} className="stroke-muted" />}
        <circle cx={x(shown)} cy={y(points[shown].minutes)} r={5} strokeWidth={2} className="fill-chart stroke-bg" />
        <text x={PAD.left} y={H - 6} className="fill-muted text-[12px]">
          {formatDay(points[0].day).slice(4)}
        </text>
        {last > 0 && (
          <text x={W - PAD.right} y={H - 6} textAnchor="end" className="fill-muted text-[12px]">
            Today
          </text>
        )}
      </svg>
      <figcaption className="flex items-center gap-2 text-sm text-muted">
        <svg width="20" height="2" aria-hidden>
          <line x1="0" x2="20" y1="1" y2="1" strokeWidth={1.5} strokeDasharray="6 4" className="stroke-muted" />
        </svg>
        Baseline {baseline} min
      </figcaption>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-muted underline underline-offset-4">As a table</summary>
        <table className="mt-2 w-full">
          <thead className="text-left text-muted">
            <tr>
              <th className="font-normal">Day</th>
              <th className="text-right font-normal">Focus Span, min</th>
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((p) => (
              <tr key={p.day} className="border-t border-line">
                <td className="py-1">{formatDay(p.day)}</td>
                <td className="py-1 text-right tabular-nums">{p.minutes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
