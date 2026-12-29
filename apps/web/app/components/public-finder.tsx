'use client';
import { Button, cn, SelectField, TextField } from '@madar/ui';
import { Search } from 'lucide-react';
import { useState } from 'react';

export type Sector = 'industrial' | 'commercial';
export interface Choices {
  value: string;
  label: string;
}
export interface Door {
  types: Choices[];
  areas: Choices[];
}
const DOORS: Record<Sector, { name: string; text: string }> = {
  industrial: { name: 'صناعي ولوجستي', text: 'مصانع، مخازن، أراضي صناعية' },
  commercial: { name: 'تجاري', text: 'محلات، معارض، وحدات في مول' },
};
const SECTORS = ['industrial', 'commercial'] as const;

export interface Wanted {
  operation?: string | undefined;
  type?: string | undefined;
  area?: string | undefined;
  minArea?: number | undefined;
  minFrontage?: number | undefined;
}

/**
 * Two doors, and each one changes the types, the areas and the last question (specification §1.1).
 * A plain form that goes to the results page, so the search also works before the script arrives.
 */
export function Finder({
  doors,
  sector: start,
  wanted = {},
}: {
  doors: Record<Sector, Door>;
  sector?: Sector | undefined;
  wanted?: Wanted;
}) {
  const [sector, setSector] = useState(start);
  // Before a door is chosen: everything of both, and no question that belongs to one of them.
  const door = sector
    ? doors[sector]
    : {
        types: SECTORS.flatMap((s) => doors[s].types),
        areas: [
          ...new Map(SECTORS.flatMap((s) => doors[s].areas).map((a) => [a.value, a])).values(),
        ],
      };
  const size = sector === 'industrial';
  return (
    <form aria-label="بحث عن عقار" action="/listings" method="get">
      <fieldset className="grid min-w-0 grid-cols-2">
        <legend className="sr-only">بتدور على إيه؟</legend>
        {SECTORS.map((value, i) => (
          <label
            key={value}
            className={cn(
              'relative cursor-pointer border-t-3 border-transparent py-4 text-on-frame-muted transition-colors hover:text-on-frame has-checked:border-frame-accent has-checked:text-on-frame has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-frame-accent',
              i === 0 ? 'pe-4' : 'ps-4',
            )}
          >
            <input
              type="radio"
              name="segment"
              value={value}
              checked={sector === value}
              onChange={() => setSector(value)}
              className="sr-only"
            />
            <span className="block text-lead font-semibold md:text-title">{DOORS[value].name}</span>
            <span className="block text-caption text-on-frame-muted md:text-body">
              {DOORS[value].text}
            </span>
          </label>
        ))}
      </fieldset>
      {/* A new door starts its own questions again. */}
      <div
        key={sector}
        className="grid grid-cols-2 items-end gap-x-4 gap-y-3 border-t border-frame-line pt-4 md:grid-cols-[1fr_1fr_1fr_1fr_auto] [&_input]:border-transparent [&_select]:border-transparent"
      >
        <SelectField
          label="بيع ولا إيجار"
          name="operation"
          defaultValue={wanted.operation ?? ''}
          options={[
            { value: '', label: 'الاتنين' },
            { value: 'sale', label: 'بيع' },
            { value: 'rent', label: 'إيجار' },
          ]}
        />
        <SelectField
          label="النوع"
          name="type"
          defaultValue={wanted.type ?? ''}
          options={[{ value: '', label: 'كل الأنواع' }, ...door.types]}
        />
        <SelectField
          label="المنطقة"
          name="area"
          defaultValue={wanted.area ?? ''}
          options={[{ value: '', label: 'كل المناطق' }, ...door.areas]}
        />
        {sector && (
          <TextField
            label={size ? 'أقل مساحة (م²)' : 'أقل عرض واجهة (م)'}
            name={size ? 'minArea' : 'minFrontage'}
            inputMode="decimal"
            autoComplete="off"
            defaultValue={(size ? wanted.minArea : wanted.minFrontage) ?? ''}
          />
        )}
        <Button
          type="submit"
          variant="primary"
          className="min-h-11 px-8 max-md:col-span-2 md:min-h-11"
        >
          <Search aria-hidden />
          دوّر
        </Button>
      </div>
    </form>
  );
}
