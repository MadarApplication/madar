'use client';
import { type Me, me as meSchema } from '@madar/contracts';
import {
  Button,
  cn,
  Drawer,
  ErrorState,
  IconButton,
  OfflineBanner,
  PageBody,
  SKY,
  Skeleton,
} from '@madar/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { LogOut, Menu } from 'lucide-react';
import Link from 'next/link';
import { useSelectedLayoutSegment } from 'next/navigation';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { z } from 'zod';
import { api, type ApiFailure } from '../lib/api';
import { Brand } from './brand';
import { ROLE_LABELS, visibleNav } from './staff-nav';

const MeContext = createContext<Me | null>(null);
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error('useMe needs StaffShell above it');
  return me;
}

function subscribeToConnection(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}
const useOnline = () =>
  useSyncExternalStore(
    subscribeToConnection,
    () => navigator.onLine,
    () => true,
  );

export function StaffShell({ children }: { children: ReactNode }) {
  const online = useOnline();
  // Not the path: the router may report the internal one, where every staff page starts with /staff.
  const segment = useSelectedLayoutSegment();
  const query = useQuery({ queryKey: ['me'], queryFn: () => api('GET', '/me', meSchema) });
  const failure = query.error as ApiFailure | null;
  const mustLogIn =
    failure?.code === 'UNAUTHENTICATED' ||
    failure?.code === 'SESSION_EXPIRED' ||
    query.data?.secondFactor === false;
  useEffect(() => {
    if (mustLogIn) window.location.assign('/login');
  }, [mustLogIn]);

  if (failure && !mustLogIn) {
    return (
      <main className="mx-auto max-w-xl px-5 py-24">
        <ErrorState
          message={failure.message}
          requestId={failure.requestId}
          onRetry={() => void query.refetch()}
        />
      </main>
    );
  }
  if (!query.data || mustLogIn) return <ShellSkeleton />;
  return (
    <MeContext.Provider value={query.data}>
      <Frame me={query.data} current={`/${segment ?? ''}`}>
        {!online && <OfflineBanner />}
        {children}
      </Frame>
    </MeContext.Provider>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-dvh bg-surface" role="status" aria-label="جاري التحميل">
      <div className="w-64 bg-frame max-lg:hidden" />
      <div className="flex-1">
        <div className="h-14 bg-frame lg:hidden" />
        <div className={cn(SKY, 'h-72')} />
        <PageBody>
          <Skeleton className="h-9 w-56" />
          <Skeleton className="mt-6 h-40" />
        </PageBody>
      </div>
    </div>
  );
}

/** The workspace frame without any data loading, so that the design page can show it too. */
export function Frame({
  me,
  current,
  children,
}: {
  me: Me;
  /** The address of the open page, for the menu. */
  current?: string;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="flex min-h-dvh bg-surface max-lg:flex-col">
      <aside className="on-frame sticky top-0 flex h-dvh w-64 shrink-0 flex-col bg-frame text-on-frame max-lg:hidden">
        <div className="px-6 pt-8 pb-6">
          <Brand />
        </div>
        <Navigation me={me} current={current} />
        <UserFoot me={me} />
      </aside>
      <header className="on-frame sticky top-0 z-(--z-index-sticky) flex min-h-14 items-center justify-between gap-3 bg-frame ps-4 pe-2 text-on-frame lg:hidden">
        <Brand />
        <Drawer
          open={menuOpen}
          onOpenChange={setMenuOpen}
          title="القائمة"
          trigger={
            <Button
              variant="quiet"
              size="icon"
              aria-label="القائمة"
              className="text-on-frame hover:bg-frame-raised"
            >
              <Menu aria-hidden />
            </Button>
          }
        >
          <div className="on-frame -mx-5 -my-5 flex min-h-[calc(100dvh-4.5rem)] flex-col bg-frame pt-5 text-on-frame sm:-mx-8">
            <Navigation me={me} current={current} />
            <UserFoot me={me} />
          </div>
        </Drawer>
      </header>
      <main id="content" className="min-w-0 flex-1">
        {children}
      </main>
    </div>
  );
}

function Navigation({ me, current }: { me: Me; current: string | undefined }) {
  const groups = visibleNav(me.permissions);
  const ready = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.href) }))
    .filter((g) => g.items.length > 0);
  const coming = groups.flatMap((g) => g.items.filter((i) => !i.href));
  return (
    <nav aria-label="القائمة الرئيسية" className="flex flex-1 flex-col overflow-y-auto px-3 pb-6">
      {ready.map((group) => (
        <div key={group.title} className="pb-5">
          <h2 className="px-3 pb-1.5 text-caption">{group.title}</h2>
          <ul className="flex flex-col gap-1">
            {group.items.map(({ label, icon: Icon, href }) => {
              const open = current === href;
              return (
                <li key={label}>
                  <Link
                    href={href!}
                    aria-current={open ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center gap-3 rounded-control px-3 text-h3 transition-colors duration-[180ms]',
                      open
                        ? 'bg-surface font-bold text-action'
                        : 'text-on-action hover:bg-frame-raised',
                    )}
                  >
                    <Icon aria-hidden className="size-5" />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {coming.length > 0 && (
        // Once for all of them: a tag on every row would shout about what is missing.
        <div className="mt-auto rounded-control bg-frame-raised px-3 py-3">
          <h2 className="pb-1 text-caption font-bold">لسه بيتبني</h2>
          <ul className="flex flex-wrap gap-x-1.5 text-caption">
            {coming.map(({ label }, i) => (
              <li key={label}>
                <span>{label}</span>
                {i < coming.length - 1 && '،'}
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  );
}

function UserFoot({ me }: { me: Me }) {
  const logout = useMutation({
    mutationFn: () => api('POST', '/session/logout', z.object({ done: z.literal(true) })),
    // The browser's cookies are gone even when the login service could not be reached.
    onSettled: () => window.location.assign('/login'),
  });
  return (
    <div className="flex items-center justify-between gap-2 border-t border-frame-raised py-4 ps-6 pe-3">
      <div className="min-w-0">
        <p className="truncate font-bold text-on-action">{me.name}</p>
        <p className="truncate text-caption">
          {me.roles.map((r) => ROLE_LABELS[r] ?? r).join('، ')}
        </p>
      </div>
      <IconButton
        variant="quiet"
        label="تسجيل الخروج"
        tip="above"
        className="text-on-frame hover:bg-frame-raised"
        loading={logout.isPending}
        onClick={() => logout.mutate()}
      >
        <LogOut aria-hidden />
      </IconButton>
    </div>
  );
}
