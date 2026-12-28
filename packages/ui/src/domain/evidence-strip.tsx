import { Check, Minus } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface EvidenceLink {
  id: string;
  label: string;
  /** `proven`: a record exists. `next`: what to do now. `missing`: not reached yet. */
  state: 'proven' | 'next' | 'missing';
  /** Date and person when proven, otherwise what is needed. */
  detail: ReactNode;
}

const STATE_TEXT = { proven: 'مثبت', next: 'الخطوة الجاية', missing: 'لسه' };

/**
 * The chain that makes a commission enforceable, from acknowledgment to approval. The line is
 * solid only between two proven links, so a gap in the evidence is visible at a glance.
 */
export function EvidenceStrip({
  links,
  label = 'سلسلة الإثبات',
}: {
  links: EvidenceLink[];
  label?: string;
}) {
  return (
    <ol aria-label={label} className="flex max-lg:flex-col">
      {links.map((link, i) => {
        const following = links[i + 1];
        const joined = link.state === 'proven' && following?.state === 'proven';
        return (
          <li
            key={link.id}
            aria-current={link.state === 'next' ? 'step' : undefined}
            className="relative flex min-w-0 flex-1 gap-3 pb-5 last:pb-0 lg:flex-col lg:pb-0 lg:pe-4"
          >
            {following && (
              <span
                aria-hidden
                className={cn(
                  'absolute max-lg:inset-y-0 max-lg:start-[13px] max-lg:top-7 max-lg:border-s-2 lg:inset-x-0 lg:start-7 lg:top-[13px] lg:border-t-2',
                  joined ? 'border-seal' : 'border-dashed border-control',
                )}
              />
            )}
            <span
              aria-hidden
              className={cn(
                'relative grid size-7 shrink-0 place-items-center rounded-full border-2 bg-surface',
                link.state === 'proven' && 'border-seal text-warning',
                link.state === 'next' && 'border-next bg-next text-on-next',
                link.state === 'missing' && 'border-dashed border-control text-muted',
              )}
            >
              {link.state === 'missing' ? (
                <Minus className="size-3.5" />
              ) : link.state === 'proven' ? (
                <Check className="size-4" strokeWidth={3} />
              ) : (
                <span className="tabular text-caption font-bold">{i + 1}</span>
              )}
            </span>
            <div className="min-w-0">
              <p className={cn('font-bold', link.state === 'missing' && 'text-muted')}>
                {link.label}
                <span className="sr-only"> ({STATE_TEXT[link.state]})</span>
              </p>
              <div className="text-caption text-muted">{link.detail}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
