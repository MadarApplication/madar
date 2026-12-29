'use client';
import { type Me, me as meSchema } from '@madar/contracts';
import { Button, cn, Drawer, ErrorState, OfflineBanner, Skeleton } from '@madar/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { LogOut, Menu } from 'lucide-react';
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
      <Frame me={query.data}>
        {!online && <OfflineBanner />}
        {children}
      </Frame>
    </MeContext.Provider>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-dvh" role="status" aria-label="جاري التحميل">
      <div className="w-64 bg-frame max-lg:hidden" />
      <div className="flex-1 p-8">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="mt-8 h-40" />
      </div>
    </div>
  );
}

/** The workspace frame without any data loading, so that the design page can show it too. */
export function Frame({ me, children }: { me: Me; children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="flex min-h-dvh">
      <aside className="on-frame sticky top-0 flex h-dvh w-64 shrink-0 flex-col bg-frame text-on-frame max-lg:hidden">
        <div className="px-5 pt-5 pb-6">
          <Brand />
        </div>
        <Navigation me={me} />
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-(--z-index-sticky) flex min-h-14 items-center justify-between gap-3 bg-surface px-4 shadow-bar lg:px-8">
          <Drawer
            open={menuOpen}
            onOpenChange={setMenuOpen}
            title="القائمة"
            trigger={
              <Button variant="quiet" size="icon" aria-label="القائمة" className="lg:hidden">
                <Menu aria-hidden />
              </Button>
            }
          >
            <div className="on-frame -mx-5 -my-4 min-h-[calc(100%+2rem)] bg-frame py-4 text-on-frame">
              <Navigation me={me} />
            </div>
          </Drawer>
          <span className="lg:hidden">
            <Brand />
          </span>
          <UserMenu me={me} />
        </header>
        <main id="content" className="mx-auto max-w-6xl px-4 py-8 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}

const noChanges = () => () => {};
/**
 * The router may report the internal path, where every staff page starts with `/staff`, and that
 * is also the address of the staff list. Links reload the page, so the address never changes here.
 */
const usePathInAddressBar = () =>
  useSyncExternalStore(
    noChanges,
    () => window.location.pathname,
    () => null,
  );

function Navigation({ me }: { me: Me }) {
  const pathname = usePathInAddressBar();
  return (
    <nav aria-label="القائمة الرئيسية" className="flex-1 overflow-y-auto pb-6">
      {visibleNav(me.permissions).map((group) => (
        <div key={group.title} className="border-t border-frame-raised py-3">
          <h2 className="px-5 pb-1 text-caption opacity-80">{group.title}</h2>
          <ul>
            {group.items.map(({ label, icon: Icon, href }) => {
              const row = 'flex min-h-11 items-center gap-3 border-s-4 ps-4 pe-5';
              if (!href) {
                return (
                  <li key={label} className={cn(row, 'border-transparent')}>
                    <Icon aria-hidden className="size-4 opacity-70" />
                    <span className="opacity-90">{label}</span>
                    <span className="ms-auto text-caption opacity-80">قريبًا</span>
                  </li>
                );
              }
              const current = pathname === href;
              return (
                <li key={label}>
                  <a
                    href={href}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      row,
                      current
                        ? 'border-frame-accent bg-frame-raised font-bold text-frame-accent'
                        : 'border-transparent hover:bg-frame-raised',
                    )}
                  >
                    <Icon aria-hidden className="size-4" />
                    {label}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function UserMenu({ me }: { me: Me }) {
  const logout = useMutation({
    mutationFn: () => api('POST', '/session/logout', z.object({ done: z.literal(true) })),
    // The browser's cookies are gone even when the login service could not be reached.
    onSettled: () => window.location.assign('/login'),
  });
  return (
    <div className="ms-auto flex items-center gap-3">
      <div className="text-end max-sm:hidden">
        <p className="leading-tight font-semibold">{me.name}</p>
        <p className="text-caption text-muted">
          {me.roles.map((r) => ROLE_LABELS[r] ?? r).join('، ')}
        </p>
      </div>
      <Button
        variant="quiet"
        size="icon"
        aria-label="تسجيل الخروج"
        loading={logout.isPending}
        onClick={() => logout.mutate()}
      >
        <LogOut aria-hidden />
      </Button>
    </div>
  );
}
