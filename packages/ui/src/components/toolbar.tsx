'use client';
import { ArrowUpDown, Columns3, ListFilter, Search, X } from 'lucide-react';
import { type ComponentProps, type ReactNode, useId } from 'react';
import { cn } from '../lib/cn';
import { useUiText } from '../lib/lang';
import { Button } from './button';
import type { Column, Sort } from './data-table';
import { controlStyles } from './field';
import { Menu, MenuCheck, MenuChoice, MenuLabel, MenuSeparator } from './menu';

/** Search and filters above a list. What is chosen lives in the address, so a view can be shared. */
export function Toolbar({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 pb-3">
      {children}
      {end && <div className="ms-auto flex gap-2">{end}</div>}
    </div>
  );
}

export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const text = useUiText();
  return (
    <div className="relative w-full md:w-65">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search
        aria-hidden
        className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-icon"
      />
      <input
        id={id}
        type="search"
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          controlStyles,
          'ps-9 pe-10 md:min-h-9 [&::-webkit-search-cancel-button]:hidden',
        )}
      />
      {value && (
        <button
          type="button"
          aria-label={text.clearSearch}
          onClick={() => {
            onChange('');
            document.getElementById(id)?.focus();
          }}
          className="absolute inset-y-0 end-0 grid w-10 place-items-center rounded-control text-icon hover:text-ink"
        >
          <X aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}

/** Dashed until something is chosen. */
function ChipButton({
  label,
  chosen,
  active = chosen !== undefined,
  ...props
}: { label: string; chosen: string | undefined; active?: boolean } & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex min-h-11 items-center gap-1.5 rounded-control border px-3 transition-colors md:min-h-9',
        active
          ? 'border-accent bg-accent-tint font-medium text-accent-text'
          : 'border-dashed border-control text-muted hover:text-ink',
      )}
    >
      <ListFilter aria-hidden className="size-4" />
      {chosen === undefined ? label : `${label}: ${chosen}`}
    </button>
  );
}

/** One question about the list, with any number of answers. */
export function FilterChip({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const text = useUiText();
  const chosen = options.filter((o) => value.includes(o.value));
  return (
    <Menu
      trigger={
        <ChipButton
          label={chosen.length > 1 ? text.filterCount(label, chosen.length) : label}
          chosen={chosen.length === 1 ? chosen[0]!.label : undefined}
          active={chosen.length > 0}
        />
      }
    >
      {options.map((o) => (
        <MenuCheck
          key={o.value}
          checked={value.includes(o.value)}
          onCheckedChange={(on) =>
            onChange(on ? [...value, o.value] : value.filter((v) => v !== o.value))
          }
        >
          {o.label}
        </MenuCheck>
      ))}
    </Menu>
  );
}

const ANY = '';

/** One question about the list, with one answer or none. */
export function ChoiceChip({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const text = useUiText();
  const chosen = options.find((o) => o.value === value);
  return (
    <Menu trigger={<ChipButton label={label} chosen={chosen?.label} />}>
      <MenuChoice
        value={chosen?.value ?? ANY}
        options={[{ value: ANY, label: text.all }, ...options]}
        onChange={(next) => onChange(next === ANY ? null : next)}
      />
    </Menu>
  );
}

export const ClearFilters = ({ onClear }: { onClear: () => void }) => (
  <Button variant="quiet" onClick={onClear}>
    {useUiText().clearFilters}
  </Button>
);

/** Phones have no column headers to press, so sorting moves here. */
export function SortMenu<Row>({
  columns,
  sort,
  onSort,
}: {
  columns: Column<Row>[];
  sort: Sort | null;
  onSort: (sort: Sort) => void;
}) {
  const text = useUiText();
  const sortable = columns.filter((c) => c.sortable);
  return (
    <div className="md:hidden">
      <Menu
        align="end"
        trigger={
          <Button>
            <ArrowUpDown aria-hidden />
            {text.sort}
          </Button>
        }
      >
        <MenuChoice
          value={sort?.key ?? ''}
          options={sortable.map((c) => ({ value: c.key, label: c.header }))}
          onChange={(key) => onSort({ key, descending: sort?.descending ?? false })}
        />
        <MenuSeparator />
        <MenuChoice
          value={sort?.descending ? 'down' : 'up'}
          options={[
            { value: 'up', label: text.sortedUp },
            { value: 'down', label: text.sortedDown },
          ]}
          onChange={(way) =>
            onSort({ key: sort?.key ?? sortable[0]?.key ?? '', descending: way === 'down' })
          }
        />
      </Menu>
    </div>
  );
}

/** The first column names the record, so it cannot be hidden. Phones show no columns to choose. */
export function ColumnsMenu<Row>({
  columns,
  hidden,
  onChange,
}: {
  columns: Column<Row>[];
  hidden: string[];
  onChange: (hidden: string[]) => void;
}) {
  const text = useUiText();
  return (
    <div className="max-md:hidden">
      <Menu
        align="end"
        trigger={
          <Button>
            <Columns3 aria-hidden />
            {text.columns}
          </Button>
        }
      >
        <MenuLabel>{text.columns}</MenuLabel>
        {columns.map((c, i) => (
          <MenuCheck
            key={c.key}
            disabled={i === 0}
            checked={!hidden.includes(c.key)}
            onCheckedChange={(on) =>
              onChange(on ? hidden.filter((h) => h !== c.key) : [...hidden, c.key])
            }
          >
            {c.header}
          </MenuCheck>
        ))}
      </Menu>
    </div>
  );
}
