import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/**
 * Illustrations that stand in for photographs until the photographs are reviewed. A number is
 * written on a drawing only when we collect it: clear height, or shop and land frontage. The
 * gates shown match the recorded number. Everything else, such as a factory's width, roof and
 * windows, is generic and carries no number.
 */

const LABEL = 'fill-muted text-[13px] font-semibold [direction:rtl]';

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
      <path d={`M${from.join(' ')}L${to.join(' ')}`} className="stroke-muted" strokeWidth={1.5} />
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
    <g className="fill-draw-person">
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
      <path d={roof} className="fill-draw-roof" />
      <rect x={x} y={top} width={w} height={h} className="fill-draw-wall" />
      {/* Wall panels: one joint every three metres. */}
      <path
        d={Array.from(
          { length: Math.floor(width / 3) },
          (_, i) => `M${x + (i + 1) * 3 * m} ${top}v${h}`,
        ).join('')}
        className="stroke-draw-roof"
      />
      <path
        d={Array.from({ length: bays }, (_, i) => {
          const left = x + (i * w) / bays + 1.2 * m;
          return `M${left} ${top + 1.2 * m}h${w / bays - 2.4 * m}v${m}h${-(w / bays - 2.4 * m)}z`;
        }).join('')}
        className="fill-draw-window"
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
              className="fill-draw-gate"
            />
            <path
              d={[1, 2, 3, 4]
                .map((n) => `M${left} ${ground - gateH + (n * gateH) / 5}h${gateW}`)
                .join('')}
              className="stroke-draw-line"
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
      <rect x={x} y={ground - 3.4 * m} width={w} height={3.4 * m} className="fill-draw-gate" />
      <path
        d={`M${x + w * 0.36} ${ground}v${-3.4 * m}M${x + w * 0.64} ${ground}v${-3.4 * m}M${x} ${ground - 2.5 * m}h${w}`}
        className="stroke-draw-line"
      />
      <rect
        x={x - 0.2 * m}
        y={ground - 4.2 * m}
        width={w + 0.4 * m}
        height={0.8 * m}
        className="fill-draw-window"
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
      <rect x={x} y={ground - h} width={w} height={h} className="fill-draw-wall" />
      <rect
        x={x - 0.2 * m}
        y={ground - h - 0.5 * m}
        width={w + 0.4 * m}
        height={0.5 * m}
        className="fill-draw-roof"
      />
      {Array.from({ length: floors * columns }, (_, i) => (
        <rect
          key={i}
          x={x + (i % columns) * step + step * 0.25}
          y={ground - h + (Math.floor(i / columns) * 3.2 + 0.9) * m}
          width={step * 0.5}
          height={1.5 * m}
          className="fill-draw-line"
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
        className="fill-draw-gate stroke-draw-line"
      />
      <path
        d={`M${x - 0.3 * m} ${ground - 0.8 * m}v${-2.2 * m}h${-1.2 * m}l${-0.8 * m} ${1.1 * m}v${1.1 * m}z`}
        className="fill-draw-line"
      />
      {[-1.3, 5.4, 6.7].map((offset) => (
        <circle
          key={offset}
          cx={x + offset * m}
          cy={ground - 0.5 * m}
          r={0.5 * m}
          className="fill-draw-person"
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
  night = false,
  about,
}: {
  className?: string;
  /** Which of the two buildings the page is about now. The other one steps back. */
  about?: 'factory' | 'shop';
  /** Off where the street is only a view, not an example of what we record. */
  measured?: boolean;
  /** On navy, with the lights on. */
  night?: boolean;
}) {
  const [m, ground] = [16, 300];
  const steps = (which: 'factory' | 'shop') => about !== undefined && about !== which;
  const side = (which: 'factory' | 'shop') =>
    cn('[&_*]:transition-[fill,stroke] [&_*]:duration-200', steps(which) && 'far');
  return (
    <Drawing
      viewBox="0 0 1200 300"
      slice
      className={cn(night && 'night', className)}
      label={
        measured
          ? 'رسم بمقياس واحد: مصنع بارتفاع 9 متر وجنبه محل بواجهة 6 متر'
          : 'رسم لشارع فيه مصنع ومحل'
      }
    >
      {/* The town behind, without detail. */}
      <path
        d="M0 300V214h70v-34h64v52h52v-70h58v96h230v-60l60-26 60 26v60h80v-92h26v92h200v-58l50-22 50 22v28h100v-50h60v122z"
        className="fill-draw-haze"
      />
      <g className={side('shop')}>
        <Block x={250} ground={ground} m={m} width={12} floors={2} frontage={6} />
        <Person x={230} ground={ground} m={m} />
        {measured && !steps('shop') && (
          <Dimension from={[298, 106]} to={[394, 106]} label="واجهة 6 م" />
        )}
      </g>
      <g className={side('factory')}>
        <Shed x={644} ground={ground} m={m} width={33} height={9} gates={3} sawtooth />
        <Truck x={488} ground={ground} m={m} />
        <Person x={748} ground={ground} m={m} />
        {measured && !steps('factory') && (
          <>
            <Dimension from={[626, 156]} to={[626, 300]} label="9 م" />
            <Dimension from={[644, 104]} to={[1172, 104]} label="عرض 33 م" labelX={732} />
          </>
        )}
      </g>
    </Drawing>
  );
}

export type DrawnProperty =
  | { kind: 'factory' | 'warehouse'; heightM: number | null; gates: number }
  | { kind: 'shop'; frontageM: number | null }
  | { kind: 'land'; frontageM: number | null };

export function PropertyDrawing({
  property: p,
  className,
}: {
  property: DrawnProperty;
  className?: string;
}) {
  // The shape needs a size. A label needs a recorded one, and is left out without it.
  const front = p.kind === 'shop' || p.kind === 'land' ? (p.frontageM ?? 6) : 0;
  const clear = p.kind === 'factory' || p.kind === 'warehouse' ? (p.heightM ?? 6) : 0;
  const width =
    p.kind === 'shop'
      ? Math.max(9, front + 3)
      : p.kind === 'land'
        ? front
        : Math.min(30, Math.max(18, p.gates * 7.5));
  const height = p.kind === 'shop' ? 5.1 + 2 * 3.2 : p.kind === 'land' ? 6 : clear + 2.4;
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
            height={clear}
            sawtooth={p.kind === 'factory'}
          />
          {p.heightM !== null && (
            <Dimension
              from={[x - 10, ground - clear * m]}
              to={[x - 10, ground]}
              label={`${p.heightM} م`}
            />
          )}
        </>
      )}
      {p.kind === 'shop' && (
        <>
          <Block {...{ x, ground, m, width }} floors={2} frontage={front} />
          {p.frontageM !== null && (
            <Dimension
              from={[164 - (front * m) / 2, top - 8]}
              to={[164 + (front * m) / 2, top - 8]}
              label={`واجهة ${p.frontageM} م`}
            />
          )}
        </>
      )}
      {p.kind === 'land' && (
        <>
          <path
            d={`M${x} ${ground}v${-2.5 * m}M${x + width * m} ${ground}v${-2.5 * m}`}
            className="stroke-draw-wall"
            strokeWidth={3}
          />
          <path
            d={`M${x} ${ground - 1.8 * m}h${width * m}`}
            className="stroke-draw-line"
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
