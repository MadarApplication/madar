import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/**
 * Illustrations that stand in for photographs until the photographs are reviewed. A number is
 * written on a drawing only when we collect it: clear height, or shop and land frontage. The
 * gates shown match the recorded number. Everything else, such as a factory's width, roof and
 * windows, is generic and carries no number.
 */

const LABEL = 'fill-muted text-[13px] font-semibold [direction:rtl]';
const LINE = 'animate-measure stroke-muted [stroke-dasharray:1]';

/** A measured distance with end ticks, the way a surveyor marks it. */
function Dimension({
  from,
  to,
  label,
  labelX,
}: {
  from: [number, number];
  to: [number, number];
  label: string;
  /** Where the label of a level line goes. The middle by default. */
  labelX?: number;
}) {
  const upright = from[0] === to[0];
  const [x, y] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const ticks = [from, to].map(([a, b]) => (upright ? `M${a - 5} ${b}h10` : `M${a} ${b - 5}v10`));
  return (
    <g>
      <path
        d={`M${from.join(' ')}L${to.join(' ')}`}
        pathLength={1}
        className={LINE}
        strokeWidth={1.5}
      />
      <path d={ticks.join('')} className="stroke-muted" strokeWidth={1.5} />
      <text
        x={upright ? x - 9 : (labelX ?? x)}
        // Above the middle, clear of anything parked in front.
        y={upright ? Math.min(from[1], to[1]) + 18 : y - 9}
        // In right-to-left text the anchor "start" is the right-hand edge.
        textAnchor={upright ? 'start' : 'middle'}
        className={LABEL}
      >
        {label}
      </text>
    </g>
  );
}

/** 1.75 m tall. Gives every other size its meaning. */
function Person({ x, ground, m }: { x: number; ground: number; m: number }) {
  const h = 1.75 * m;
  return (
    <g className="fill-ink">
      <circle cx={x} cy={ground - h * 0.9} r={h * 0.1} />
      <path
        d={`M${x - h * 0.13} ${ground - h * 0.76}h${h * 0.26}l${-h * 0.03} ${h * 0.4}l${-h * 0.03} ${h * 0.36}h${-h * 0.14}l${-h * 0.03} ${-h * 0.36}z`}
      />
    </g>
  );
}

function Shed({
  x,
  ground,
  m,
  width,
  height,
  gates,
  sawtooth,
}: {
  x: number;
  ground: number;
  m: number;
  width: number;
  height: number;
  gates: number;
  sawtooth: boolean;
}) {
  const [w, h] = [width * m, height * m];
  const top = ground - h;
  const bays = Math.max(2, Math.round(width / 9));
  const rise = 2.4 * m;
  const roof = sawtooth
    ? Array.from({ length: bays }, (_, i) => {
        const left = x + (i * w) / bays;
        return `M${left} ${top}v${-rise}L${left + w / bays} ${top}z`;
      }).join('')
    : `M${x - 0.4 * m} ${top}L${x + w / 2} ${top - rise}L${x + w + 0.4 * m} ${top}z`;
  const [gateW, gateH] = [4 * m, 4.5 * m];
  return (
    <g>
      <path d={roof} className="fill-action-hover" />
      <rect x={x} y={top} width={w} height={h} className="fill-action" />
      {/* Wall panels: one joint every three metres. */}
      <path
        d={Array.from(
          { length: Math.floor(width / 3) },
          (_, i) => `M${x + (i + 1) * 3 * m} ${top}v${h}`,
        ).join('')}
        className="stroke-action-hover"
      />
      <path
        d={Array.from({ length: bays }, (_, i) => {
          const left = x + (i * w) / bays + 1.2 * m;
          return `M${left} ${top + 1.2 * m}h${w / bays - 2.4 * m}v${m}h${-(w / bays - 2.4 * m)}z`;
        }).join('')}
        className="fill-on-frame"
      />
      {Array.from({ length: gates }, (_, i) => {
        const left = x + ((i + 0.5) * w) / gates - gateW / 2;
        return (
          <g key={i}>
            <rect
              x={left}
              y={ground - gateH}
              width={gateW}
              height={gateH}
              className="fill-sunken"
            />
            <path
              d={[1, 2, 3, 4]
                .map((n) => `M${left} ${ground - gateH + (n * gateH) / 5}h${gateW}`)
                .join('')}
              className="stroke-control"
              strokeWidth={0.75}
            />
          </g>
        );
      })}
    </g>
  );
}

function ShopFront({
  x,
  ground,
  m,
  frontage,
}: {
  x: number;
  ground: number;
  m: number;
  frontage: number;
}) {
  const w = frontage * m;
  return (
    <g>
      <rect x={x} y={ground - 3.4 * m} width={w} height={3.4 * m} className="fill-sunken" />
      <path
        d={`M${x + w * 0.36} ${ground}v${-3.4 * m}M${x + w * 0.64} ${ground}v${-3.4 * m}M${x} ${ground - 2.5 * m}h${w}`}
        className="stroke-control"
      />
      <rect
        x={x - 0.2 * m}
        y={ground - 4.2 * m}
        width={w + 0.4 * m}
        height={0.8 * m}
        className="fill-on-frame"
      />
    </g>
  );
}

/** A building with a shop on the ground floor. */
function Block({
  x,
  ground,
  m,
  width,
  floors,
  frontage,
}: {
  x: number;
  ground: number;
  m: number;
  width: number;
  floors: number;
  frontage: number;
}) {
  const [w, h] = [width * m, (4.6 + floors * 3.2) * m];
  const columns = Math.max(2, Math.round(width / 3));
  const step = w / columns;
  return (
    <g>
      <rect x={x} y={ground - h} width={w} height={h} className="fill-action" />
      <rect
        x={x - 0.2 * m}
        y={ground - h - 0.5 * m}
        width={w + 0.4 * m}
        height={0.5 * m}
        className="fill-action-hover"
      />
      {Array.from({ length: floors * columns }, (_, i) => (
        <rect
          key={i}
          x={x + (i % columns) * step + step * 0.25}
          y={ground - h + (Math.floor(i / columns) * 3.2 + 0.9) * m}
          width={step * 0.5}
          height={1.5 * m}
          className="fill-control"
        />
      ))}
      <ShopFront x={x + (w - frontage * m) / 2} ground={ground} m={m} frontage={frontage} />
    </g>
  );
}

function Truck({ x, ground, m }: { x: number; ground: number; m: number }) {
  return (
    <g>
      <rect
        x={x}
        y={ground - 3.7 * m}
        width={8 * m}
        height={2.8 * m}
        className="fill-surface stroke-control"
      />
      <path
        d={`M${x - 0.3 * m} ${ground - 0.8 * m}v${-2.2 * m}h${-1.2 * m}l${-0.8 * m} ${1.1 * m}v${1.1 * m}z`}
        className="fill-control"
      />
      {[-1.3, 5.4, 6.7].map((offset) => (
        <circle
          key={offset}
          cx={x + offset * m}
          cy={ground - 0.5 * m}
          r={0.5 * m}
          className="fill-ink"
        />
      ))}
    </g>
  );
}

function Drawing({
  viewBox,
  label,
  className,
  slice = false,
  children,
}: {
  viewBox: string;
  label: string;
  className?: string | undefined;
  slice?: boolean;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox={viewBox}
      role="img"
      aria-label={label}
      fill="none"
      preserveAspectRatio={slice ? 'xMidYMax slice' : 'xMidYMax meet'}
      className={cn('block', className)}
    >
      {children}
    </svg>
  );
}

/** "From the factory to the shop": one street, one scale, 16 units to the metre. */
export function StreetDrawing({
  className,
  measured = true,
  shop = true,
  over = 'canvas',
}: {
  className?: string;
  /** Off where the street is only a view, not an example of what we record. */
  measured?: boolean;
  /** Off where something else stands in the shop's place. */
  shop?: boolean;
  /** What is behind the street. At night it stands on navy, with the lights on. */
  over?: 'canvas' | 'sky' | 'night';
}) {
  const [m, ground] = [16, 300];
  return (
    <Drawing
      viewBox="0 0 1200 300"
      slice
      className={cn(over === 'night' && 'night', className)}
      label={
        measured
          ? 'رسم بمقياس واحد: مصنع بارتفاع 9 متر وجنبه محل بواجهة 6 متر'
          : 'رسم لشارع فيه مصنع ومحل'
      }
    >
      {/* The town behind, without detail. */}
      <path
        d="M0 300V214h70v-34h64v52h52v-70h58v96h230v-60l60-26 60 26v60h80v-92h26v92h200v-58l50-22 50 22v28h100v-50h60v122z"
        className={over === 'canvas' ? 'fill-sunken' : 'fill-haze'}
      />
      {shop && (
        <>
          <Block x={250} ground={ground} m={m} width={12} floors={2} frontage={6} />
          <Person x={230} ground={ground} m={m} />
        </>
      )}
      <Shed x={644} ground={ground} m={m} width={33} height={9} gates={3} sawtooth />
      <g className="animate-drive-in">
        <Truck x={488} ground={ground} m={m} />
      </g>
      <Person x={748} ground={ground} m={m} />
      {measured && (
        <>
          <Dimension from={[626, 156]} to={[626, 300]} label="9 م" />
          <Dimension from={[298, 106]} to={[394, 106]} label="واجهة 6 م" />
          <Dimension from={[644, 104]} to={[1172, 104]} label="عرض 33 م" labelX={732} />
        </>
      )}
    </Drawing>
  );
}

/** What stands in an area. Taken from the area's own record, never guessed from its name. */
export type Scene = 'industrial' | 'commercial' | 'mixed' | 'office' | 'empty';

export const sceneOf = (area: { industrial: boolean; commercial: boolean }): Scene =>
  area.industrial && area.commercial
    ? 'mixed'
    : area.industrial
      ? 'industrial'
      : area.commercial
        ? 'commercial'
        : 'empty';

/**
 * One stretch of the street, for one area. Scenes placed side by side join into one street. One
 * figure stands there for each person who covers the area. Nothing is measured, so no numbers.
 */
export function AreaScene({
  scene,
  people = 0,
  delay,
  className,
}: {
  scene: Scene;
  people?: number;
  /** Given: the buildings come up out of the ground, this many milliseconds from now. */
  delay?: number;
  className?: string;
}) {
  const [m, ground] = [13.5, 192];
  return (
    <svg
      viewBox="0 0 300 192"
      aria-hidden
      fill="none"
      preserveAspectRatio="xMidYMax meet"
      className={cn('block', className)}
    >
      {/* Runs far past both sides, so that a wide stretch still joins its neighbours. */}
      <path
        d="M-900 192V126h938v-26h44v44h60v-28h36v-16h30v34h52v-8h940v66z"
        className="fill-haze"
      />
      <g
        className={cn(delay !== undefined && 'animate-rise [transform-box:fill-box]')}
        style={{ animationDelay: `${delay ?? 0}ms` }}
      >
        {scene === 'industrial' && (
          <Shed x={86} width={15} height={7.5} gates={2} sawtooth {...{ ground, m }} />
        )}
        {scene === 'commercial' && (
          <Block x={104} width={12} floors={2} frontage={8} {...{ ground, m }} />
        )}
        {scene === 'mixed' && (
          <>
            <Shed x={84} width={8} height={7} gates={1} sawtooth {...{ ground, m }} />
            <Block x={200} width={7} floors={2} frontage={5} {...{ ground, m }} />
          </>
        )}
        {scene === 'office' && (
          <>
            <Block x={96} width={14} floors={2} frontage={6} {...{ ground, m }} />
            <text x={190} y={32} textAnchor="middle" className="fill-action text-[22px] font-bold">
              مدار
            </text>
          </>
        )}
        {scene === 'empty' && (
          <path
            d="M96 192v-34M286 192v-34M96 170h190"
            className="stroke-control"
            strokeWidth={2}
            strokeDasharray="7 5"
          />
        )}
      </g>
      {Array.from({ length: Math.min(people, 6) }, (_, i) => (
        <g key={i} className="animate-walk-in">
          <Person x={74 - i * 13} {...{ ground, m }} />
        </g>
      ))}
    </svg>
  );
}

export type DrawnProperty =
  | { kind: 'factory' | 'warehouse'; heightM: number; gates: number }
  | { kind: 'shop'; frontageM: number }
  | { kind: 'land'; frontageM: number };

export function PropertyDrawing({
  property: p,
  className,
}: {
  property: DrawnProperty;
  className?: string;
}) {
  const width =
    p.kind === 'shop'
      ? Math.max(9, p.frontageM + 3)
      : p.kind === 'land'
        ? p.frontageM
        : Math.min(30, Math.max(18, p.gates * 7.5));
  const height = p.kind === 'shop' ? 5.1 + 2 * 3.2 : p.kind === 'land' ? 6 : p.heightM + 2.4;
  const m = Math.min(232 / width, 128 / height);
  // The building and its measurements sit in the middle of the picture.
  const ground = Math.min(178, 110 + (height * m) / 2);
  const x = 164 - (width * m) / 2;
  const top = ground - height * m;
  const label = {
    factory: 'رسم توضيحي لمصنع',
    warehouse: 'رسم توضيحي لمخزن',
    shop: 'رسم توضيحي لمحل',
    land: 'رسم توضيحي لأرض',
  }[p.kind];
  return (
    <Drawing viewBox="0 0 320 200" className={cn('bg-sunken', className)} label={label}>
      <rect y={ground} width={320} height={200 - ground} className="fill-line" />
      {(p.kind === 'factory' || p.kind === 'warehouse') && (
        <>
          <Shed
            {...{ x, ground, m, width, gates: p.gates }}
            height={p.heightM}
            sawtooth={p.kind === 'factory'}
          />
          <Dimension
            from={[x - 10, ground - p.heightM * m]}
            to={[x - 10, ground]}
            label={`${p.heightM} م`}
          />
        </>
      )}
      {p.kind === 'shop' && (
        <>
          <Block {...{ x, ground, m, width }} floors={2} frontage={p.frontageM} />
          <Dimension
            from={[164 - (p.frontageM * m) / 2, top - 8]}
            to={[164 + (p.frontageM * m) / 2, top - 8]}
            label={`واجهة ${p.frontageM} م`}
          />
        </>
      )}
      {p.kind === 'land' && (
        <>
          <path
            d={`M${x} ${ground}v${-2.5 * m}M${x + width * m} ${ground}v${-2.5 * m}`}
            className="stroke-action"
            strokeWidth={3}
          />
          <path
            d={`M${x} ${ground - 1.8 * m}h${width * m}`}
            className="stroke-control"
            strokeDasharray="6 5"
          />
          <Dimension
            from={[x, ground - 4 * m]}
            to={[x + width * m, ground - 4 * m]}
            label={`واجهة ${p.frontageM} م`}
          />
        </>
      )}
      <Person x={x + width * m + 14} ground={ground} m={m} />
      <text x={310} y={192} className={cn(LABEL, 'text-[11px]')}>
        رسم توضيحي
      </text>
    </Drawing>
  );
}
