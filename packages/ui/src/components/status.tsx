import { Ban, Check, Circle, Clock, type LucideIcon, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export type Tone = 'neutral' | 'info' | 'warning' | 'success' | 'danger';

const TONES: Record<Tone, { icon: LucideIcon; classes: string }> = {
  neutral: { icon: Circle, classes: 'bg-canvas text-muted ring-1 ring-inset ring-line' },
  info: { icon: Clock, classes: 'bg-info-tint text-info' },
  warning: { icon: TriangleAlert, classes: 'bg-warning-tint text-warning' },
  success: { icon: Check, classes: 'bg-success-tint text-success' },
  danger: { icon: Ban, classes: 'bg-danger-tint text-danger' },
};

/** Always an icon and a word as well as a colour. */
export function StatusTag({ tone, children }: { tone: Tone; children: ReactNode }) {
  const { icon: Icon, classes } = TONES[tone];
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1.5 rounded-control px-2 py-0.5 text-caption font-semibold whitespace-nowrap',
        classes,
      )}
    >
      <Icon aria-hidden className="size-3.5" />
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
  const { icon: Icon, classes } = TONES[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-control px-4 py-3', classes)}
    >
      <Icon aria-hidden className="mt-1 size-4 shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        {children && <div className="text-ink">{children}</div>}
      </div>
    </div>
  );
}
