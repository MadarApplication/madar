import { CloudOff, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { AreaScene } from '../domain/property-drawing';
import { cn } from '../lib/cn';
import { Button } from './button';
import { Ltr } from './text';

/**
 * The shared answers for "nothing to show". Every data screen uses these and no others. The
 * pictures come from the street: an empty plot, the street at night, and closed gates.
 */
function StateFrame({
  picture,
  title,
  children,
  action,
  role,
}: {
  picture: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  role?: 'alert' | 'status';
}) {
  return (
    <div role={role} className="flex flex-wrap items-center gap-x-6 gap-y-4 py-4">
      {picture}
      <div className="flex min-w-0 flex-1 basis-64 flex-col items-start gap-3">
        <div>
          <h3 className="text-h2 font-bold">{title}</h3>
          {children && <div className="max-w-prose text-muted">{children}</div>}
        </div>
        {action}
      </div>
    </div>
  );
}

const PICTURE = 'aspect-[1.5625] w-44 shrink-0 rounded-panel';

export function EmptyState(props: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <StateFrame
      picture={<AreaScene scene="empty" className={cn(PICTURE, 'bg-sunken')} />}
      {...props}
    />
  );
}

export function ErrorState({
  message,
  requestId,
  onRetry,
}: {
  message: string;
  requestId?: string | undefined;
  onRetry?: () => void;
}) {
  return (
    <StateFrame
      role="alert"
      picture={<AreaScene scene="mixed" className={cn(PICTURE, 'night bg-frame')} />}
      title={message}
      action={
        onRetry && (
          <Button onClick={onRetry}>
            <RotateCw aria-hidden />
            جرّب تاني
          </Button>
        )
      }
    >
      {requestId && (
        <p className="text-caption">
          رقم الطلب للدعم: <Ltr>{requestId}</Ltr>
        </p>
      )}
    </StateFrame>
  );
}

export function PermissionState({ who }: { who: string }) {
  return (
    <StateFrame
      picture={<AreaScene scene="industrial" className={cn(PICTURE, 'bg-sunken')} />}
      title="الصفحة دي مش ضمن صلاحياتك"
    >
      لو محتاجها في شغلك، اطلبها من {who}.
    </StateFrame>
  );
}

export function OfflineBanner() {
  return (
    <div
      role="status"
      className="flex items-center gap-2 bg-warning-tint px-4 py-2 text-table font-semibold text-warning"
    >
      <CloudOff aria-hidden className="size-4 shrink-0" />
      مفيش إنترنت. اللي كتبته محفوظ على الصفحة، وهنكمّل أول ما الاتصال يرجع.
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'relative overflow-hidden rounded-control bg-line after:absolute after:inset-0 after:animate-shimmer after:bg-linear-to-l after:from-transparent after:via-surface/70 after:to-transparent',
        className,
      )}
    />
  );
}
