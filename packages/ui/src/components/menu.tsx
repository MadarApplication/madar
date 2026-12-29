'use client';
import { Check, type LucideIcon } from 'lucide-react';
import { DropdownMenu as Radix } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

const ITEM =
  'relative flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-[5px] px-2.5 py-1.5 text-body text-ink outline-none select-none data-disabled:cursor-not-allowed data-disabled:text-muted data-highlighted:bg-sunken md:min-h-8.5 [&_svg]:size-4 [&_svg]:shrink-0';

export function Menu({
  trigger,
  side = 'bottom',
  align = 'start',
  children,
}: {
  /** Its name is also the name of the menu. */
  trigger: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  children: ReactNode;
}) {
  return (
    <Radix.Root modal={false}>
      <Radix.Trigger asChild>{trigger}</Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className="z-(--z-index-dialog) max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] max-w-[min(22rem,94vw)] min-w-52 animate-pop overflow-y-auto rounded-panel border border-line-strong bg-surface p-1.25 shadow-menu"
        >
          {children}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

export function MenuItem({
  icon: Icon,
  danger = false,
  disabledBecause,
  onSelect,
  children,
  ...props
}: {
  icon?: LucideIcon;
  danger?: boolean;
  /** Turns the item off and says which rule does it. */
  disabledBecause?: string;
  onSelect: () => void;
  children: ReactNode;
  lang?: string;
}) {
  return (
    <Radix.Item
      {...props}
      onSelect={onSelect}
      disabled={disabledBecause !== undefined}
      className={cn(ITEM, danger && 'text-danger data-highlighted:bg-danger-tint')}
    >
      {Icon && <Icon aria-hidden className={danger ? 'text-current' : 'text-icon'} />}
      <span className="min-w-0">
        {children}
        {disabledBecause && <span className="block text-caption">{disabledBecause}</span>}
      </span>
    </Radix.Item>
  );
}

/** Stays open, so that several can be ticked. */
export function MenuCheck({
  checked,
  onCheckedChange,
  disabled = false,
  children,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Radix.CheckboxItem
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
      onSelect={(event) => event.preventDefault()}
      className={ITEM}
    >
      <span
        aria-hidden
        className={cn(
          'grid size-4.5 shrink-0 place-items-center rounded-[4px] border',
          checked ? 'border-action bg-action text-on-action' : 'border-control bg-surface',
        )}
      >
        {checked && <Check className="size-3!" strokeWidth={3} />}
      </span>
      {children}
    </Radix.CheckboxItem>
  );
}

export function MenuChoice<Value extends string>({
  value,
  options,
  onChange,
}: {
  value: Value;
  options: { value: Value; label: string; lang?: string }[];
  onChange: (value: Value) => void;
}) {
  return (
    <Radix.RadioGroup value={value} onValueChange={(next) => onChange(next as Value)}>
      {options.map((o) => (
        <Radix.RadioItem key={o.value} value={o.value} lang={o.lang} className={ITEM}>
          <span className="flex-1">{o.label}</span>
          {o.value === value && <Check aria-hidden className="text-accent" />}
        </Radix.RadioItem>
      ))}
    </Radix.RadioGroup>
  );
}

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <Radix.Label className="px-2.5 py-1.5 text-caption text-muted">{children}</Radix.Label>
);
export const MenuSeparator = () => <Radix.Separator className="-mx-1.25 my-1.25 h-px bg-line" />;
