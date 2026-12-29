'use client';
import { CloudOff, type LucideIcon, RotateCw, ShieldX, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useUiText } from '../lib/lang';
import { Button } from './button';
import { Ltr } from './text';

/** The shared answers for "nothing to show". Every data screen uses these and no others. */
function StateFrame({
  icon: Icon,
  title,
  children,
  action,
  role,
}: {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  role?: 'alert' | 'status';
}) {
  return (
    <div role={role} className="flex flex-col items-center gap-3 px-5 py-9 text-center">
      {Icon ? (
        <span className="grid size-11 place-items-center rounded-full bg-sunken text-icon">
          <Icon aria-hidden className="size-5" />
        </span>
      ) : (
        <EmptyOrbit />
      )}
      <div className="max-w-md">
        <h3 className="text-section font-semibold text-balance">{title}</h3>
        {children && <div className="text-muted">{children}</div>}
      </div>
      {action}
    </div>
  );
}

/** An orbit with nothing on it yet. */
const EmptyOrbit = () => (
  <svg aria-hidden width="44" height="44" viewBox="0 0 44 44" fill="none">
    <circle
      cx="22"
      cy="22"
      r="17"
      strokeWidth="4"
      strokeDasharray="15.4 5.96"
      className="stroke-line-strong"
    />
    <circle cx="22" cy="22" r="3.5" className="fill-line-strong" />
  </svg>
);

export const EmptyState = (props: { title: string; children?: ReactNode; action?: ReactNode }) => (
  <StateFrame {...props} />
);

export function ErrorState({
  message,
  requestId,
  onRetry,
}: {
  message: string;
  requestId?: string | undefined;
  onRetry?: () => void;
}) {
  const text = useUiText();
  return (
    <StateFrame
      role="alert"
      icon={TriangleAlert}
      title={message}
      action={
        onRetry && (
          <Button onClick={onRetry}>
            <RotateCw aria-hidden />
            {text.retry}
          </Button>
        )
      }
    >
      {requestId && (
        <p className="text-caption">
          {text.requestId} <Ltr className="break-all">{requestId}</Ltr>
        </p>
      )}
    </StateFrame>
  );
}

export function PermissionState({ who }: { who: string }) {
  const text = useUiText();
  return (
    <StateFrame icon={ShieldX} title={text.noPermission}>
      {text.askFor(who)}
    </StateFrame>
  );
}

export function OfflineBanner() {
  return (
    <div
      role="status"
      className="flex items-center gap-2 bg-warning-tint px-4 py-2 text-caption font-medium text-warning"
    >
      <CloudOff aria-hidden className="size-4 shrink-0" />
      {useUiText().offline}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'relative overflow-hidden rounded-control bg-line after:absolute after:inset-0 after:animate-shimmer after:bg-linear-to-r after:from-transparent after:via-surface/70 after:to-transparent',
        className,
      )}
    />
  );
}

/** Announces the wait once, whatever shapes are inside. */
export const Loading = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div role="status" aria-label={useUiText().loading} className={className}>
    {children}
  </div>
);
