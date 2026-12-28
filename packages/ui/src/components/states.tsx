import { CloudOff, FileSearch, Lock, RotateCw, ServerCrash } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Button } from './button';
import { Ltr } from './text';

/** The shared answers for "nothing to show". Every data screen uses these and no others. */
function StateFrame({
  icon,
  title,
  children,
  action,
  role,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  role?: 'alert' | 'status';
}) {
  return (
    <div role={role} className="flex flex-col items-start gap-3 border-s-2 border-line px-5 py-6">
      <span className="text-muted [&_svg]:size-6">{icon}</span>
      <div>
        <h3 className="text-h3 font-bold">{title}</h3>
        {children && <div className="max-w-prose text-muted">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState(props: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <StateFrame icon={<FileSearch aria-hidden />} {...props} />;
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
      icon={<ServerCrash aria-hidden />}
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
    <StateFrame icon={<Lock aria-hidden />} title="الصفحة دي مش ضمن صلاحياتك">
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
  return <div aria-hidden className={cn('animate-pulse rounded-control bg-line', className)} />;
}
