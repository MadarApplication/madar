'use client';
import { type PointerEvent, useMemo, useState } from 'react';
import { useLang } from '../lib/lang';

export type RequestMark = 'onTime' | 'late' | 'free';
export interface MapRing {
  id: string;
  label: string;
  /** For each area, in the order of `areas`. */
  requests: { id: string; name: string; area: string; mark: RequestMark }[];
}

const BOX = { width: 480, height: 330 };
const CENTRE = { x: 240, y: 164 };
/** From the first stage, outside, to the deal in the middle. */
const RADII = [148, 117, 86, 55, 24];
/** Pixels between two requests on every ring, so that a longer run always means more of them. */
const STEP = 10.9;
const FIRST = 9;
const ORDER: RequestMark[] = ['late', 'free', 'onTime'];

const share = (n: number, of: number) => `${(n / of) * 100}%`;

/**
 * Where the open requests stand: a ring for each stage, a quarter for each area, a dot for each
 * request. The empty quarter holds the names and the counts. When an area has more requests than
 * its quarter has places, the last place says how many more; late and unassigned ones come first,
 * so they are never among those left out. For three areas and five stages.
 */
export function RequestMap({
  summary,
  rings,
  areas,
  marks,
}: {
  /** The same facts in a sentence, for whoever cannot see the map. */
  summary: string;
  rings: MapRing[];
  areas: { id: string; label: string }[];
  /** The three words of the legend. */
  marks: Record<RequestMark, string>;
}) {
  // The quarters follow the direction of reading, so the names always start at the reading edge.
  const side = useLang() === 'en' ? 1 : -1;
  const [over, setOver] = useState<string | null>(null);

  const { dots, more } = useMemo(() => {
    const point = (radius: number, degrees: number) => {
      const angle = ((degrees - 90) * Math.PI) / 180;
      return {
        x: CENTRE.x + side * radius * Math.cos(angle),
        y: CENTRE.y + radius * Math.sin(angle),
      };
    };
    const more: { key: string; count: number; x: number; y: number }[] = [];
    const dots = rings.flatMap((ring, r) => {
      const radius = RADII[r]!;
      const toDegrees = 180 / Math.PI / radius;
      const places = Math.floor(((Math.PI / 2) * radius - FIRST - STEP / 2) / STEP) + 1;
      return areas.flatMap((area, quarter) => {
        const here = ORDER.flatMap((mark) =>
          ring.requests.filter((q) => q.area === area.id && q.mark === mark),
        );
        const angle = (i: number) => quarter * 90 + (FIRST + i * STEP) * toDegrees;
        const shown = here.length > places ? places - 2 : here.length;
        if (shown < here.length) {
          const spot = point(radius, angle(shown + 0.6));
          more.push({ key: ring.id + area.id, count: here.length - shown, ...spot });
        }
        return here.slice(0, shown).map((q, i) => ({
          ...q,
          ring: ring.label,
          place: area.label,
          ...point(radius, angle(i)),
        }));
      });
    });
    return { dots, more };
  }, [rings, areas, side]);

  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const scale = BOX.width / box.width;
    const x = (event.clientX - box.left) * scale;
    const y = (event.clientY - box.top) * scale;
    let nearest: { id: string; distance: number } | null = null;
    for (const d of dots) {
      const distance = Math.hypot(d.x - x, d.y - y);
      if (distance < 14 && distance < (nearest?.distance ?? Infinity)) {
        nearest = { id: d.id, distance };
      }
    }
    setOver(nearest?.id ?? null);
  };
  const read = dots.find((d) => d.id === over);

  return (
    <figure role="img" aria-label={summary}>
      <div aria-hidden>
        <div
          className="relative mx-auto aspect-[480/330] max-w-lg touch-pan-y text-caption"
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => setOver(null)}
        >
          <svg viewBox={`0 0 ${BOX.width} ${BOX.height}`} fill="none" className="size-full">
            {rings.map((ring, i) => {
              const r = RADII[i]!;
              const end = CENTRE.x - side * r;
              return (
                <path
                  key={ring.id}
                  d={`M${CENTRE.x},${CENTRE.y - r}A${r},${r} 0 1 ${side > 0 ? 1 : 0} ${end},${CENTRE.y}`}
                  className="stroke-frame-line"
                />
              );
            })}
            <circle cx={CENTRE.x} cy={CENTRE.y} r="5" className="fill-on-frame" />
            {dots.map((d, i) => (
              <Dot key={d.id} {...d} delay={Math.min(i * 4, 200)} lifted={d.id === over} />
            ))}
          </svg>
          {rings.map((ring, i) => (
            <p
              key={ring.id}
              className="absolute flex w-[44%] -translate-y-1/2 items-baseline gap-2 max-sm:text-[0.6875rem]"
              style={{
                insetInlineEnd: share(CENTRE.x + 12, BOX.width),
                top: share(CENTRE.y - RADII[i]!, BOX.height),
              }}
            >
              <span className="flex-1 truncate text-end">{ring.label}</span>
              <b className="tabular min-w-5 text-end font-semibold">{ring.requests.length}</b>
            </p>
          ))}
          {areas.map((area, i) => (
            <p
              key={area.id}
              className="absolute text-on-frame-muted max-sm:text-[0.6875rem]"
              style={{
                [i < 2 ? 'insetInlineEnd' : 'insetInlineStart']: 0,
                [i === 0 ? 'top' : 'bottom']: 0,
              }}
            >
              {area.label}
            </p>
          ))}
          {more.map((m) => (
            <span
              key={m.key}
              className="tabular absolute -translate-1/2 bg-frame px-0.5 font-medium rtl:translate-x-1/2"
              style={{
                insetInlineStart: share(side > 0 ? m.x : BOX.width - m.x, BOX.width),
                top: share(m.y, BOX.height),
              }}
            >
              <bdi dir="ltr">+{m.count}</bdi>
            </span>
          ))}
          {read && (
            <div
              className="pointer-events-none absolute z-1 w-max max-w-44 -translate-x-1/2 -translate-y-full rounded-control bg-surface px-3 py-2 text-ink shadow-menu rtl:translate-x-1/2"
              style={{
                insetInlineStart: share(
                  Math.max(90, Math.min(BOX.width - 90, side > 0 ? read.x : BOX.width - read.x)),
                  BOX.width,
                ),
                top: share(read.y - 12, BOX.height),
              }}
            >
              <p className="font-medium">{read.name}</p>
              <p className="text-muted">{`${read.ring} · ${read.place}`}</p>
              <p className="text-muted">{marks[read.mark]}</p>
            </div>
          )}
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-3 text-caption text-on-frame-muted">
          {(['onTime', 'late', 'free'] as const).map((mark) => (
            <li key={mark} className="flex items-center gap-1.75">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <Dot x={6} y={6} mark={mark} />
              </svg>
              {marks[mark]}
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

/** Each mark has its own shape as well as its colour. */
function Dot({
  x,
  y,
  mark,
  delay,
  lifted = false,
}: {
  x: number;
  y: number;
  mark: RequestMark;
  delay?: number;
  lifted?: boolean;
}) {
  const r = lifted ? 6 : 4.4;
  const style = delay === undefined ? undefined : { animationDelay: `${delay}ms` };
  const motion = delay === undefined ? '' : 'animate-fade-in [animation-fill-mode:backwards] ';
  if (mark === 'late') {
    const d = r + 0.9;
    return (
      <path
        d={`M${x},${y - d}L${x + d},${y}L${x},${y + d}L${x - d},${y}Z`}
        className={`${motion}fill-frame-late`}
        style={style}
      />
    );
  }
  return (
    <circle
      cx={x}
      cy={y}
      r={mark === 'free' ? r - 0.8 : r}
      strokeWidth={mark === 'free' ? 1.6 : 0}
      className={
        motion +
        (mark === 'free' ? 'fill-frame stroke-frame-accent' : 'fill-frame-accent stroke-none')
      }
      style={style}
    />
  );
}
