import { cn } from '../lib/cn';

/**
 * The first letter of a name. The name itself is always written beside it. In the open row of a
 * list, which has the same tint, the circle turns to the colour of the surface.
 */
export function Avatar({
  name,
  small = false,
  className,
}: {
  name: string;
  small?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center rounded-full bg-accent-tint font-semibold text-accent-text group-data-current:bg-surface',
        small ? 'size-6 text-[0.6875rem]' : 'size-7.5 text-[0.75rem]',
        className,
      )}
    >
      {Array.from(name.trim())[0] ?? ''}
    </span>
  );
}
