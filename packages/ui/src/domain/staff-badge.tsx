import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { SKY } from '../components/layout';
import { Ltr } from '../components/text';
import { AreaScene, type Scene } from './property-drawing';

/** `waiting`: no login yet, or not since the last authenticator reset. */
export type BadgeState = 'working' | 'waiting' | 'former';

/**
 * A work badge in the proportions of a real one, hanging from its strap. It shows what a person
 * may do and where, and their own areas are drawn along its foot.
 */
export function StaffBadge({
  name,
  roles,
  places,
  scenes,
  refNo,
  state = 'working',
}: {
  name: string;
  roles: string[];
  /** Area names, or that they work everywhere. */
  places: string;
  scenes: Scene[];
  refNo?: string;
  state?: BadgeState;
}) {
  return (
    <div className="flex w-full max-w-[22rem] origin-top animate-hang flex-col items-center">
      <span aria-hidden className="h-8 w-5 bg-action-hover" />
      <div
        className={cn(
          'on-frame relative -mt-3 flex aspect-[1.586] w-full flex-col overflow-hidden rounded-panel px-5 pt-7 shadow-dialog',
          state === 'former'
            ? 'bg-muted text-on-action'
            : 'bg-linear-to-b from-frame-raised to-frame text-on-frame',
        )}
      >
        <span
          aria-hidden
          className="absolute inset-x-0 top-2.5 mx-auto h-1.5 w-12 rounded-full bg-sunken"
        />
        <div className="flex items-baseline justify-between gap-3 text-caption">
          <span className="text-h3 font-bold text-on-action">مدار</span>
          {refNo && <Ltr>{refNo}</Ltr>}
        </div>
        <p
          className={cn(
            'truncate pt-1 text-figure font-bold text-on-action',
            !name && 'text-on-frame opacity-60',
          )}
        >
          {name || 'الاسم'}
        </p>
        <p className="truncate font-semibold">{roles.join('، ') || 'لسه من غير دور'}</p>
        <p className="truncate text-caption">{places}</p>
        <div
          aria-hidden
          className={cn('mt-auto -me-5 flex justify-end ps-24', state === 'former' && 'opacity-40')}
        >
          {scenes.slice(0, 3).map((scene, i) => (
            <AreaScene
              key={i}
              scene={scene}
              delay={300}
              className="night h-[5.25rem] max-w-36 min-w-0 flex-1"
            />
          ))}
        </div>
        {state !== 'working' && (
          <span className="absolute start-5 bottom-3 rounded-control border-2 border-current px-2 text-caption font-bold">
            {state === 'former' ? 'موقوف' : 'مستني يدخل'}
          </span>
        )}
      </div>
    </div>
  );
}

/** The same badge, small enough for a list. A dashed one belongs to someone who has not come in. */
export function BadgeMark({ name, state = 'working' }: { name: string; state?: BadgeState }) {
  return (
    <span
      aria-hidden
      className={cn(
        'relative grid h-12 w-10 shrink-0 origin-top transition-transform duration-[180ms] group-hover:-rotate-6 place-items-center rounded-control pt-1.5 text-h2 font-bold',
        state === 'working' && 'bg-frame text-on-action',
        state === 'waiting' && 'border-2 border-dashed border-control bg-surface text-action',
        state === 'former' && 'bg-line text-muted',
      )}
    >
      <span
        className={cn(
          'absolute top-1.5 h-1 w-4 rounded-full',
          state === 'working' ? 'bg-on-frame' : 'bg-control',
        )}
      />
      {name.trim()[0]}
    </span>
  );
}

/** The wall a badge hangs on. */
export function BadgeWall({ children }: { children: ReactNode }) {
  return <div className={cn(SKY, 'flex justify-center overflow-hidden px-5 pb-8')}>{children}</div>;
}
