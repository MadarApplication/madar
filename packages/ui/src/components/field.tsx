import { ChevronDown, CircleAlert } from 'lucide-react';
import { type ComponentProps, type ReactNode, useId } from 'react';
import { cn } from '../lib/cn';

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
}

const controlStyles =
  'w-full rounded-control border border-control bg-surface px-3 text-input text-ink placeholder:text-muted min-h-11 aria-invalid:border-danger aria-invalid:bg-danger-tint/40 disabled:bg-canvas disabled:text-muted';

/** Label above, hint below it, error last and linked to the control. */
function useField({ hint, error }: Pick<FieldProps, 'hint' | 'error'>, givenId?: string) {
  const generated = useId();
  const id = givenId ?? generated;
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return {
    id,
    control: {
      id,
      'aria-describedby': describedBy || undefined,
      'aria-invalid': error ? (true as const) : undefined,
    },
  };
}

function FieldFrame({
  id,
  label,
  hint,
  error,
  children,
}: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-body font-semibold">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-caption text-muted">
          {hint}
        </p>
      )}
      {children}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-caption font-semibold text-danger">
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

type InputProps = Omit<ComponentProps<'input'>, 'className'> & FieldProps;

export function TextField({ label, hint, error, ...props }: InputProps) {
  const { id, control } = useField({ hint, error }, props.id);
  return (
    <FieldFrame {...{ id, label, hint, error }}>
      <input type="text" {...props} {...control} className={controlStyles} />
    </FieldFrame>
  );
}

/** The browser's own list: on phones it opens the system picker, which people already know. */
export function SelectField({
  label,
  hint,
  error,
  options,
  ...props
}: Omit<ComponentProps<'select'>, 'className' | 'children'> &
  FieldProps & { options: { value: string; label: string }[] }) {
  const { id, control } = useField({ hint, error }, props.id);
  return (
    <FieldFrame {...{ id, label, hint, error }}>
      <span className="relative block">
        <select {...props} {...control} className={cn(controlStyles, 'appearance-none pe-9')}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute inset-y-0 end-3 my-auto size-4 text-muted"
        />
      </span>
    </FieldFrame>
  );
}

/** Numbers read left to right, but the field stays aligned with the Arabic form. */
export function PhoneField(props: Omit<InputProps, 'type'>) {
  const { label, hint, error, ...rest } = props;
  const { id, control } = useField({ hint, error }, rest.id);
  return (
    <FieldFrame {...{ id, label, hint, error }}>
      <input
        inputMode="tel"
        autoComplete="tel"
        placeholder="01012345678"
        {...rest}
        {...control}
        type="tel"
        dir="ltr"
        className={cn(controlStyles, 'tabular text-end')}
      />
    </FieldFrame>
  );
}

/**
 * One field, not six boxes: pasting, SMS autofill and screen readers all work without extra code.
 * It takes Arabic digits too; the server converts them.
 */
export function CodeField(props: Omit<InputProps, 'type' | 'maxLength'>) {
  const { label, hint, error, ...rest } = props;
  const { id, control } = useField({ hint, error }, rest.id);
  return (
    <FieldFrame {...{ id, label, hint, error }}>
      <input
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="––––––"
        {...rest}
        {...control}
        type="text"
        dir="ltr"
        maxLength={12}
        className={cn(
          controlStyles,
          'tabular min-h-14 text-center text-figure font-bold tracking-[0.3em]',
        )}
      />
    </FieldFrame>
  );
}

/** Several answers to one question. Give every option the same `name` through `register`. */
export function CheckboxGroup({
  label,
  hint,
  error,
  options,
  ...props
}: Omit<ComponentProps<'input'>, 'type' | 'className' | 'value' | 'id'> &
  FieldProps & { options: { value: string; label: string; hint?: string }[] }) {
  const { id, control } = useField({ hint, error });
  return (
    <fieldset aria-describedby={control['aria-describedby']} className="flex flex-col gap-1.5">
      <legend className="pb-1.5 text-body font-semibold">{label}</legend>
      {hint && (
        <p id={`${id}-hint`} className="text-caption text-muted">
          {hint}
        </p>
      )}
      <div className="divide-y divide-line rounded-control border border-control bg-surface">
        {options.map((o) => (
          <label key={o.value} className="flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2">
            <input
              type="checkbox"
              {...props}
              value={o.value}
              aria-invalid={control['aria-invalid']}
              className="mt-0.5 size-5 shrink-0 accent-action"
            />
            <span>
              {o.label}
              {o.hint && <span className="block text-caption text-muted">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </fieldset>
  );
}

export function Checkbox({
  label,
  error,
  ...props
}: Omit<ComponentProps<'input'>, 'type' | 'className'> & Omit<FieldProps, 'hint'>) {
  const { id, control } = useField({ error }, props.id);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-11 items-start gap-3 py-2">
        <input
          type="checkbox"
          {...props}
          {...control}
          className="mt-0.5 size-5 shrink-0 accent-action"
        />
        <label htmlFor={id}>{label}</label>
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}
