import { cn } from '../lib/cn';
import { AreaScene, type Scene } from './property-drawing';

export interface Stretch {
  id: string;
  name: string;
  scene: Scene;
  /** Everyone who covers this area. One person may stand in several. */
  people: string[];
}

const NAMES_SHOWN = 3;
function names(people: string[]) {
  if (people.length === 0) return 'لسه محدش هنا';
  const rest = people.length - NAMES_SHOWN;
  const shown = people.slice(0, NAMES_SHOWN).join('، ');
  if (rest <= 0) return shown;
  return `${shown} ${rest === 1 ? 'وواحد' : `و${rest}`} كمان`;
}

/**
 * Who covers what, as one street with people standing in front of their area. The ground under
 * each area is a switch: it turns white and opens into the list below, like a tab in a register.
 */
export function AreaStreet({
  label,
  stretches,
  selected,
  onSelect,
}: {
  label: string;
  stretches: Stretch[];
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  return (
    <ul
      aria-label={label}
      className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]"
    >
      {stretches.map((s, i) => {
        const on = s.id === selected;
        return (
          <li key={s.id} className="flex min-w-0 flex-col">
            <AreaScene
              scene={s.scene}
              people={s.people.length}
              delay={i * 70}
              className={cn(
                'h-32 w-full **:transition-[fill,stroke] **:duration-[180ms] md:h-48',
                selected !== null && !on && 'mist',
              )}
            />
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(on ? null : s.id)}
              className={cn(
                'relative isolate flex flex-1 flex-col items-stretch overflow-hidden bg-frame px-4 py-3 text-start transition-colors duration-[180ms] focus-visible:-outline-offset-4 md:px-6 md:py-4',
                // The white comes up from the page below.
                'before:absolute before:inset-0 before:-z-1 before:origin-bottom before:bg-surface before:transition-transform before:duration-[240ms] before:ease-out',
                on
                  ? 'text-action'
                  : 'text-on-frame before:scale-y-0 hover:bg-frame-raised focus-visible:outline-frame-accent',
              )}
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-h3 font-bold md:text-h2">{s.name}</span>
                <span className="tabular text-h2 font-bold">{s.people.length}</span>
              </span>
              <span className={cn('text-caption', on && 'text-muted')}>{names(s.people)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
