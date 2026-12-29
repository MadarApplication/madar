'use client';
import { FileImage, FileText, Upload } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { cn } from '../lib/cn';
import { useUiText } from '../lib/lang';
import { buttonStyles } from './button';
import { StatusTag, type Tone } from './status';

/**
 * Takes one file. The browser's own control lies over the whole area, so pressing, dropping, the
 * keyboard and a phone's camera all work without code of ours.
 */
export function FilePicker({
  label,
  hint,
  accept,
  onFile,
  look = 'area',
}: {
  /** Which paper is asked for, such as "Upload the ownership document". */
  label: string;
  /** What is accepted, before anyone finds out by trying. */
  hint?: ReactNode;
  accept: string[];
  onFile: (file: File) => void;
  /** `button` where a file exists already and another one is an exception. */
  look?: 'area' | 'button';
}) {
  const id = useId();
  const text = useUiText();
  const input = (
    <input
      id={id}
      type="file"
      accept={accept.join()}
      aria-describedby={hint ? `${id}-hint` : undefined}
      onChange={(event) => {
        const file = event.target.files?.[0];
        // Otherwise choosing the same file again would do nothing.
        event.target.value = '';
        if (file) onFile(file);
      }}
      className="absolute inset-0 size-full cursor-pointer opacity-0"
    />
  );
  if (look === 'button') {
    return (
      <span className={cn(buttonStyles({ size: 'sm' }), FOCUS)}>
        <Upload aria-hidden />
        <label htmlFor={id}>{label}</label>
        {input}
      </span>
    );
  }
  return (
    <div
      className={cn(
        'relative flex items-center gap-3 rounded-control border border-dashed border-control bg-canvas px-3.5 py-3 transition-colors hover:border-accent hover:bg-accent-tint',
        FOCUS,
      )}
    >
      <Upload aria-hidden className="size-4.5 shrink-0 text-accent-text" />
      <div className="min-w-0">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <p aria-hidden className="font-medium">
          {text.chooseFile}
        </p>
        {hint && (
          <p id={`${id}-hint`} className="text-caption text-muted">
            {hint}
          </p>
        )}
      </div>
      {input}
    </div>
  );
}
const FOCUS =
  'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus';

/** One paper of a record: what it is, where it stands, and what can be done with it. */
export function FileRow({
  title,
  image = false,
  meta,
  status,
  progress,
  actions,
  children,
}: {
  title: string;
  /** A picture rather than a paper. */
  image?: boolean;
  meta?: ReactNode;
  status: { tone: Tone; label: string };
  /** Between 0 and 1, while the file is on its way. */
  progress?: number;
  actions?: ReactNode;
  /** An explanation, or the place for the file. */
  children?: ReactNode;
}) {
  const Icon = image ? FileImage : FileText;
  return (
    <div className="flex gap-3 px-4.5 py-3.5">
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-icon" strokeWidth={1.75} />
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div>
          <div className="flex items-start justify-between gap-4">
            <h3 className="min-w-0 font-medium">{title}</h3>
            <div role="status">
              <StatusTag tone={status.tone}>{status.label}</StatusTag>
            </div>
          </div>
          {meta && <div className="text-caption text-muted">{meta}</div>}
        </div>
        {progress !== undefined && (
          <div
            role="progressbar"
            aria-label={title}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="h-1.5 overflow-hidden rounded-full bg-sunken"
          >
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
        )}
        {children}
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}
