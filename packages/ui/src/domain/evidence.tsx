'use client';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useUiText } from '../lib/lang';

export interface EvidenceLink {
  id: string;
  label: string;
  /** `proven`: a record exists. `next`: what to do now. `missing`: not reached yet. */
  state: 'proven' | 'next' | 'missing';
  /** Date and person when proven, otherwise what is needed. */
  detail?: ReactNode;
}

const SIZES = {
  small: { box: 22, r: 7.5, width: 3, gap: 3.4, dot: 3.6, rim: 1.5 },
  large: { box: 76, r: 32, width: 5, gap: 9, dot: 6.5, rim: 3 },
};

/**
 * The orbit: one arc for each proof, in order, and a dot where the record stands now. Proofs can
 * arrive out of order, so it takes the proofs and not a count. It reports and never decides: the
 * server's rules open or block a step.
 */
export function EvidenceRing({
  links,
  size = 'small',
}: {
  links: EvidenceLink[];
  size?: keyof typeof SIZES;
}) {
  const text = useUiText();
  const s = SIZES[size];
  const total = links.length;
  const done = links.filter((l) => l.state === 'proven').length;
  const next = links.findIndex((l) => l.state === 'next');
  const around = 2 * Math.PI * s.r;
  const arc = around / total - s.gap;
  const centre = s.box / 2;
  const angle = ((next + 0.5) / total) * 2 * Math.PI - Math.PI / 2;
  return (
    <span className="relative inline-flex items-baseline gap-2.25">
      <svg
        aria-hidden
        width={s.box}
        height={s.box}
        viewBox={`0 0 ${s.box} ${s.box}`}
        fill="none"
        className="shrink-0 self-center overflow-visible"
      >
        {links.map((link, i) => (
          <circle
            key={link.id}
            cx={centre}
            cy={centre}
            r={s.r}
            strokeWidth={s.width}
            strokeDasharray={`${arc} ${around - arc}`}
            transform={`rotate(${(360 / total) * i - 90 + (s.gap / around) * 180} ${centre} ${centre})`}
            className={
              link.state === 'proven' ? 'animate-ring stroke-accent' : 'stroke-line-strong'
            }
            style={{ '--arc': arc, animationDelay: `${i * 30}ms` } as React.CSSProperties}
          />
        ))}
        {next >= 0 && (
          <circle
            cx={centre + s.r * Math.cos(angle)}
            cy={centre + s.r * Math.sin(angle)}
            r={s.dot}
            strokeWidth={s.rim}
            className="fill-warning-mark stroke-surface"
          />
        )}
      </svg>
      <span
        aria-hidden
        className={
          size === 'large'
            ? 'tabular absolute inset-0 grid place-items-center text-lead font-semibold'
            : 'tabular text-caption whitespace-nowrap text-muted'
        }
      >
        {size === 'large' ? (
          <bdi dir="ltr">
            {done}/{total}
          </bdi>
        ) : (
          text.proofCount(done, total)
        )}
      </span>
      <span className="sr-only">{text.proofSummary(done, total, links[next]?.label)}</span>
    </span>
  );
}

/**
 * The same proofs written out, from acknowledgment to approval. The line is solid only between two
 * proven links, so a gap in the evidence is visible at a glance.
 */
export function EvidenceStrip({ links, label }: { links: EvidenceLink[]; label?: string }) {
  const text = useUiText();
  const words = { proven: text.proven, next: text.nextStep, missing: text.missing };
  return (
    <ol aria-label={label ?? text.proofs} className="flex max-md:flex-col">
      {links.map((link, i) => {
        const following = links[i + 1];
        const joined = link.state === 'proven' && following?.state === 'proven';
        return (
          <li
            key={link.id}
            aria-current={link.state === 'next' ? 'step' : undefined}
            className="relative min-w-0 flex-1 max-md:ps-7 max-md:pb-4 max-md:last:pb-0 md:pe-3 md:pt-6.5"
          >
            {following && (
              <span
                aria-hidden
                className={cn(
                  'absolute max-md:start-1.5 max-md:top-3 max-md:-bottom-1 max-md:border-s-2 md:inset-x-0 md:top-1.5 md:border-t-2',
                  joined ? 'border-accent' : 'border-dashed border-line-strong',
                )}
              />
            )}
            <span
              aria-hidden
              className={cn(
                'absolute start-0 size-3.5 rounded-full border-2 max-md:top-1.25 md:top-0',
                link.state === 'proven' && 'border-accent bg-accent ring-2 ring-surface ring-inset',
                link.state === 'next' && 'border-surface bg-warning-mark ring-2 ring-warning-mark',
                link.state === 'missing' && 'border-line-strong bg-surface',
              )}
            />
            <p className={cn('font-medium', link.state === 'missing' && 'text-muted')}>
              {link.label}
              <span className="sr-only"> ({words[link.state]})</span>
            </p>
            {link.detail && <div className="text-caption text-muted">{link.detail}</div>}
          </li>
        );
      })}
    </ol>
  );
}

/** The proofs one under the other, for a side panel. */
export function EvidenceList({ links }: { links: EvidenceLink[] }) {
  const text = useUiText();
  const words = { proven: text.proven, next: text.nextStep, missing: text.missing };
  return (
    <ol aria-label={text.proofs}>
      {links.map((link) => (
        <li
          key={link.id}
          className="flex items-center gap-2.5 border-t border-line py-2 first:border-t-0"
        >
          <span
            aria-hidden
            className={cn(
              'size-3.5 shrink-0 rounded-full border-2',
              link.state === 'proven' && 'border-accent bg-accent ring-2 ring-surface ring-inset',
              link.state === 'next' && 'border-warning-mark',
              link.state === 'missing' && 'border-dashed border-control',
            )}
          />
          <span className={cn('flex-1', link.state === 'missing' && 'text-muted')}>
            {link.label}
            <span className="sr-only"> ({words[link.state]})</span>
          </span>
          {link.detail && <span className="text-caption text-muted">{link.detail}</span>}
        </li>
      ))}
    </ol>
  );
}
