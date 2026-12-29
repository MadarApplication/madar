import { ChevronDown, CircleAlert } from 'lucide-react';
import { type ComponentProps, type ReactNode, useId } from 'react';
import { cn } from '../lib/cn';

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
}

export const controlStyles =
  'w-full rounded-control border border-control bg-surface px-3 text-input text-ink placeholder:text-muted min-h-11 md:min-h-9.5 transition-[border-color] hover:border-icon focus-visible:border-focus focus-visible:-outline-offset-1 aria-invalid:border-danger-mark disabled:border-line-strong disabled:bg-sunken disabled:text-muted';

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

const LABEL = 'text-caption font-medium';

function FieldFrame({
  id,
  label,
  hint,
  error,
  children,
}: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="pb-0.5 text-caption text-muted">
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
    <p id={id} className="flex animate-enter items-start gap-1.5 text-caption text-danger">
      <CircleAlert aria-hidden className="mt-0.75 size-3.5 shrink-0" />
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

export function TextAreaField({
  label,
  hint,
  error,
  ...props
}: Omit<ComponentProps<'textarea'>, 'className'> & FieldProps) {
  const { id, control } = useField({ hint, error }, props.id);
  return (
    <FieldFrame {...{ id, label, hint, error }}>
      <textarea rows={3} {...props} {...control} className={cn(controlStyles, 'py-2')} />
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
          className="pointer-events-none absolute inset-y-0 end-3 my-auto size-4 text-icon"
        />
      </span>
    </FieldFrame>
  );
}

/** Numbers read left to right, and the field still starts where the form's other fields start. */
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
        className={cn(controlStyles, 'tabular rtl:text-end')}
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
          'tabular min-h-14 text-center text-figure font-semibold tracking-[0.3em] md:min-h-14',
        )}
      />
    </FieldFrame>
  );
}

export interface Choice {
  value: string;
  label: string;
  hint?: string;
}

/** Several answers to one question. Give every option the same `name` through `register`. */
export function CheckboxGroup({
  label,
  hint,
  error,
  options,
  ...props
}: Omit<ComponentProps<'input'>, 'type' | 'className' | 'value' | 'id'> &
  FieldProps & { options: Choice[] }) {
  const { id, control } = useField({ hint, error });
  return (
    <fieldset aria-describedby={control['aria-describedby']} className="flex flex-col gap-1">
      <legend className={LABEL}>{label}</legend>
      {hint && (
        <p id={`${id}-hint`} className="pb-0.5 text-caption text-muted">
          {hint}
        </p>
      )}
      <div className="grid gap-1.5 pt-1">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control border border-line-strong bg-surface px-3 py-2 transition-colors hover:border-control has-checked:border-accent has-checked:bg-accent-tint has-aria-invalid:border-danger-mark md:min-h-10"
          >
            <input
              type="checkbox"
              {...props}
              value={o.value}
              aria-invalid={control['aria-invalid']}
              className="check mt-0.75"
            />
            <span>
              <span className="font-medium">{o.label}</span>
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
    <div className="flex flex-col gap-1">
      <div className="flex min-h-11 items-start gap-3 py-2 md:min-h-9">
        <input type="checkbox" {...props} {...control} className="check mt-0.75" />
        <label htmlFor={id}>{label}</label>
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

/** One of two or three views of the same thing. For more, or for navigation, use tabs. */
export function Segmented<Value extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: Value;
  options: { value: Value; label: string; count?: number }[];
  onChange: (value: Value) => void;
}) {
  const name = useId();
  return (
    <fieldset className="flex w-fit max-w-full rounded-[7px] border border-line bg-sunken p-0.5 max-md:w-full">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label
          key={o.value}
          className="relative flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-3 text-caption whitespace-nowrap text-muted transition-colors hover:text-ink has-checked:bg-surface has-checked:font-medium has-checked:text-ink has-checked:shadow-control has-checked:ring-1 has-checked:ring-line has-focus-visible:outline-2 has-focus-visible:outline-focus max-md:flex-1 md:min-h-7.5"
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
            className="sr-only"
          />
          {o.label}
          {o.count !== undefined && <span className="tabular text-muted">{o.count}</span>}
        </label>
      ))}
    </fieldset>
  );
}
