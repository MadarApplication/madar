'use client';
import { type PointerEvent, useState } from 'react';
import { cn } from '../lib/cn';

/**
 * Time runs from left to right in both languages, like the numbers beside it. Lines stretch with
 * their box and the words are HTML on top, so that small screens do not shrink the text.
 */
const path = (values: number[], y: (value: number) => number) =>
  `M${values.map((v, i) => `${(i / (values.length - 1)) * 100},${y(v)}`).join('L')}`;

/** The shape of the last few periods beside a figure. The words under the figure say the same. */
export function Sparkline({ values }: { values: number[] }) {
  const top = Math.max(...values, 1);
  const y = (v: number) => 90 - (v / top) * 80;
  return (
    <span aria-hidden dir="ltr" className="relative block h-7 w-19 shrink-0">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full overflow-visible">
        <path
          d={path(values, y)}
          fill="none"
          strokeWidth="1.75"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          className="stroke-line-strong"
        />
      </svg>
      <span
        className="absolute start-full size-1.75 -translate-1/2 rounded-full bg-chart-1"
        style={{ top: `${y(values.at(-1) ?? 0)}%` }}
      />
    </span>
  );
}

/** The two colours that were measured together. A third line would need a third colour first. */
const LINES = [
  { stroke: 'stroke-chart-1', dot: 'bg-chart-1' },
  { stroke: 'stroke-chart-2', dot: 'bg-chart-2' },
] as const;

export interface Series {
  id: string;
  label: string;
  values: number[];
}

/**
 * One or two counts over time, on one axis. It is an image with a sentence for whoever cannot see
 * it, so the page also offers the same numbers as a table.
 */
export function TrendChart({
  summary,
  series,
  points,
}: {
  /** What the lines say, in a sentence. */
  summary: string;
  series: [Series] | [Series, Series];
  /** The name of each point in time, such as "28 December". */
  points: string[];
}) {
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(5, Math.ceil(Math.max(...series.flatMap((s) => s.values)) / 5) * 5);
  const y = (v: number) => (1 - v / top) * 100;
  const x = (i: number) => (i / (points.length - 1)) * 100;
  const last = points.length - 1;
  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    setAt(Math.max(0, Math.min(last, Math.round(share * last))));
  };
  return (
    <figure role="img" aria-label={summary}>
      <div aria-hidden>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 pb-3 text-caption text-muted">
          {series.map((s, i) => (
            <li key={s.id} className="flex items-center gap-2">
              <span className={cn('h-0.5 w-4 rounded-full', LINES[i]!.dot)} />
              {s.label}
            </li>
          ))}
        </ul>
        <div dir="ltr" className="flex h-44 gap-2.5 pe-8">
          <div className="relative w-5 text-caption text-muted">
            {[0, top / 2, top].map((v) => (
              <span
                key={v}
                className="tabular absolute end-0 -translate-y-1/2"
                style={{ top: `${y(v)}%` }}
              >
                {Number.isInteger(v) ? v : ''}
              </span>
            ))}
          </div>
          <div
            className="relative flex-1 touch-pan-y"
            onPointerMove={follow}
            onPointerDown={follow}
            onPointerLeave={() => setAt(null)}
          >
            {[0, top / 2, top].map((v) => (
              <span
                key={v}
                className={cn(
                  'absolute inset-x-0 border-t',
                  v === 0 ? 'border-line-strong' : 'border-line',
                )}
                style={{ top: `${y(v)}%` }}
              />
            ))}
            {at !== null && (
              <span
                className="absolute inset-y-0 border-s border-control"
                style={{ insetInlineStart: `${x(at)}%` }}
              />
            )}
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 size-full overflow-visible"
            >
              {series.map((s, i) => (
                <path
                  key={s.id}
                  d={path(s.values, y)}
                  fill="none"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  className={LINES[i]!.stroke}
                />
              ))}
            </svg>
            {series.map((s, i) => {
              const shown = at ?? last;
              return (
                <span
                  key={s.id}
                  className={cn(
                    'absolute size-2.5 -translate-1/2 rounded-full ring-2 ring-surface',
                    LINES[i]!.dot,
                  )}
                  style={{ insetInlineStart: `${x(shown)}%`, top: `${y(s.values[shown] ?? 0)}%` }}
                />
              );
            })}
            {at === null ? (
              series.map((s) => (
                <span
                  key={s.id}
                  className="tabular absolute start-full ms-2.5 -translate-y-1/2 font-semibold"
                  style={{ top: `${y(s.values[last] ?? 0)}%` }}
                >
                  {s.values[last]}
                </span>
              ))
            ) : (
              <Readout at={x(at)} title={points[at] ?? ''}>
                {series.map((s, i) => (
                  <li key={s.id} className="flex items-center gap-2 whitespace-nowrap">
                    <span className={cn('h-0.5 w-3 rounded-full', LINES[i]!.dot)} />
                    <b className="tabular font-semibold">{s.values[at]}</b>
                    <span className="text-on-frame-muted">{s.label}</span>
                  </li>
                ))}
              </Readout>
            )}
          </div>
        </div>
        <div dir="ltr" className="flex justify-between ps-7.5 pe-8 pt-2 text-caption text-muted">
          <bdi>{points[0]}</bdi>
          <bdi>{points[last]}</bdi>
        </div>
      </div>
    </figure>
  );
}

/** Beside the line it reads, on the side that has room. */
function Readout({
  at,
  title,
  children,
}: {
  at: number;
  title: string;
  children: React.ReactNode;
}) {
  const flipped = at > 55;
  return (
    <div
      className="pointer-events-none absolute top-0 z-1 rounded-control bg-frame px-3 py-2 text-caption text-on-frame shadow-menu"
      style={flipped ? { insetInlineEnd: `${100 - at + 3}%` } : { insetInlineStart: `${at + 3}%` }}
    >
      <p className="whitespace-nowrap text-on-frame-muted">
        <bdi>{title}</bdi>
      </p>
      <ul>{children}</ul>
    </div>
  );
}
