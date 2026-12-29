import { Check, Circle, Clock, LoaderCircle, type LucideIcon, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export type Tone = 'neutral' | 'info' | 'warning' | 'success' | 'danger';

const TONES: Record<Tone, { icon: LucideIcon; classes: string; mark: string }> = {
  neutral: { icon: Circle, classes: 'bg-neutral-tint text-neutral', mark: 'text-neutral' },
  info: { icon: LoaderCircle, classes: 'bg-info-tint text-info', mark: 'text-info-mark' },
  warning: { icon: Clock, classes: 'bg-warning-tint text-warning', mark: 'text-warning-mark' },
  success: { icon: Check, classes: 'bg-success-tint text-success', mark: 'text-success-mark' },
  danger: { icon: TriangleAlert, classes: 'bg-danger-tint text-danger', mark: 'text-danger-mark' },
};

/** Always an icon and a word as well as a colour. */
export function StatusTag({ tone, children }: { tone: Tone; children: ReactNode }) {
  const { icon: Icon, classes } = TONES[tone];
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1.25 rounded-[5px] px-1.75 py-px text-caption font-medium whitespace-nowrap',
        classes,
      )}
    >
      <Icon aria-hidden className="size-3.25" strokeWidth={2.2} />
      {children}
    </span>
  );
}

/** A message that belongs to the content around it, unlike a toast. */
export function Notice({
  tone,
  title,
  children,
}: {
  tone: Tone;
  title: ReactNode;
  children?: ReactNode;
}) {
  const { icon: Icon, classes, mark } = TONES[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('flex animate-enter gap-2.5 rounded-control px-3.5 py-2.5', classes)}
    >
      <Icon aria-hidden className={cn('mt-1 size-4 shrink-0', mark)} />
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        {children && <div className="text-ink">{children}</div>}
      </div>
    </div>
  );
}
