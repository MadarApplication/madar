'use client';
import { type Me, me as meSchema, referenceResponse } from '@madar/contracts';
import {
  Avatar,
  BottomSheet,
  Breadcrumbs,
  cn,
  type Crumb,
  ErrorState,
  IconButton,
  Ltr,
  Loading,
  Menu,
  MenuChoice,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  OfflineBanner,
  PageBody,
  Skeleton,
  StatusTag,
  Tooltip,
  useIsWide,
  useLang,
} from '@madar/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronsUpDown, CircleUserRound, LogOut, MenuIcon, PanelLeft } from 'lucide-react';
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
import { chooseLang, LANG_NAMES } from '../i18n/choice';
import { useFailureText, useWords } from '../i18n/words';
import { api, type ApiFailure } from '../lib/api';
import { usePreference } from '../lib/preference';
import { Brand, OrbitMark } from './brand';
import { NotificationBell } from './notifications';
import { type NavGroup, visibleNav } from './staff-nav';
import { localPhone, useRoleNames } from './staff-view';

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
  const words = useWords();
  const failureText = useFailureText();
  // Not the path: the router may report the internal one, where every staff page starts with /staff.
  const segment = useSelectedLayoutSegment();
  const query = useQuery({ queryKey: ['me'], queryFn: () => api('GET', '/me', meSchema) });
  const reference = useQuery({
    queryKey: ['reference'],
    queryFn: () => api('GET', '/reference', referenceResponse),
  });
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
          message={failureText(failure)}
          requestId={failure.requestId}
          onRetry={() => void query.refetch()}
        />
      </main>
    );
  }
  if (!query.data || mustLogIn) return <ShellSkeleton />;
  return (
    <MeContext.Provider value={query.data}>
      <Frame
        me={query.data}
        current={`/${segment ?? ''}`}
        {...(segment === 'notifications' && { crumbs: [{ label: words.nav.notifications }] })}
        tools={<NotificationBell />}
        portals={reference.data?.portals ?? false}
      >
        {!online && <OfflineBanner />}
        {children}
      </Frame>
    </MeContext.Provider>
  );
}

/* On a phone the page itself scrolls, so that the browser's own bars get out of the way. On wider
   screens the frame stays and only the sheet inside it scrolls. */
const FRAME = 'flex min-h-dvh flex-col bg-frame md:h-dvh md:flex-row';
const SHEET =
  'flex min-w-0 flex-1 flex-col rounded-t-phone bg-canvas md:my-2 md:me-2 md:overflow-hidden md:rounded-sheet';
const WIDTH = { open: 'w-62', mini: 'w-16' };

/** The person's own choice on a full screen. On a tablet the icons come first, for the room. */
function useSidebar() {
  const wide = useIsWide();
  const [saved, save] = usePreference('sidebar');
  const [openHere, setOpenHere] = useState(false);
  const mini = wide ? saved === 'mini' : !openHere;
  return {
    mini,
    toggle: () => (wide ? save(mini ? 'open' : 'mini') : setOpenHere(mini)),
  };
}

function ShellSkeleton() {
  const { mini } = useSidebar();
  return (
    <Loading className={FRAME}>
      <div className={cn('shrink-0 max-md:h-13', mini ? 'md:w-16' : 'md:w-62')} />
      <div className={SHEET}>
        <div className="h-13 shrink-0 border-b border-line bg-surface max-md:hidden" />
        <PageBody>
          <Skeleton className="h-8 w-44" />
          <Skeleton className="mt-6 h-64" />
        </PageBody>
      </div>
    </Loading>
  );
}

/** The workspace frame without any data loading, so that the design pages can show it too. */
export function Frame({
  me,
  current,
  crumbs,
  groups: givenGroups,
  demo = false,
  portals = false,
  tools,
  children,
}: {
  me: Me;
  /** The address of the open page, for the menu and the path above the page. */
  current?: string;
  /** For a page that is not in the menu. */
  crumbs?: Crumb[];
  /** Another menu than the person's own, for the demo screens. */
  groups?: NavGroup[];
  /** Marks everything on the page as invented. */
  demo?: boolean;
  /** Whether the portals are switched on, which some pages of the menu need. */
  portals?: boolean;
  /** At the end of the top strip. */
  tools?: ReactNode;
  children: ReactNode;
}) {
  const words = useWords();
  const { mini, toggle } = useSidebar();
  const groups = givenGroups ?? visibleNav(me.permissions, portals);
  const group = groups.find((g) => g.items.some((i) => i.href === current));
  const page = group?.items.find((i) => i.href === current);
  const path =
    crumbs ??
    (group && page ? [{ label: words.nav[group.title] }, { label: words.nav[page.label] }] : []);
  return (
    <div className={FRAME}>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-(--z-index-toast) focus:rounded-control focus:bg-surface focus:px-3 focus:py-2"
      >
        {words.shell.skip}
      </a>
      <aside
        id="sidebar"
        className={cn(
          'on-frame flex shrink-0 flex-col gap-1 px-2.5 pt-3 pb-2 text-on-frame max-md:hidden',
          mini ? WIDTH.mini : WIDTH.open,
        )}
      >
        <div className="flex h-11 items-center px-2 pb-1">
          {mini ? <OrbitMark /> : <Brand name={words.brand} suffix={words.workspace} />}
        </div>
        <nav
          aria-label={words.shell.main}
          className="flex flex-1 flex-col gap-3.5 overflow-x-hidden overflow-y-auto pt-2 [scrollbar-width:none]"
        >
          <NavList groups={groups} current={current} mini={mini} />
        </nav>
        <AccountMenu me={me} place={mini ? 'mini' : 'sidebar'} />
      </aside>
      <header className="on-frame sticky top-0 z-(--z-index-sticky) flex h-13 shrink-0 items-center justify-between bg-frame ps-4 pe-1.5 text-on-frame md:hidden">
        <Brand name={words.brand} />
        <span className="flex items-center gap-1">
          {tools}
          <AccountMenu me={me} place="phone" />
        </span>
      </header>
      <div className={SHEET}>
        <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line bg-surface ps-2 pe-3.5 max-md:hidden">
          <IconButton
            label={mini ? words.shell.expand : words.shell.collapse}
            aria-expanded={!mini}
            aria-controls="sidebar"
            onClick={toggle}
          >
            <PanelLeft aria-hidden className="flip" />
          </IconButton>
          <Breadcrumbs items={path} as={Link} />
          {demo && <StatusTag tone="warning">{words.shell.demo}</StatusTag>}
          {tools && <div className="ms-auto flex items-center gap-1">{tools}</div>}
        </header>
        <main
          // A new page starts from its top.
          key={current}
          id="content"
          // The keyboard has to be able to scroll it, even on a page with nothing to press.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          // `relative`: hidden checkboxes would otherwise make the frame scroll as well.
          className="relative min-w-0 flex-1 focus-visible:-outline-offset-3 max-md:pb-20 md:overflow-y-auto"
        >
          {demo && (
            <p className="px-4 pt-3 md:hidden">
              <StatusTag tone="warning">{words.shell.demo}</StatusTag>
            </p>
          )}
          {children}
        </main>
      </div>
      <PhoneBar groups={groups} current={current} />
    </div>
  );
}

const NAV_ROW = 'relative flex min-h-11 items-center gap-2.5 rounded-control px-2.5 md:min-h-8.5';

function NavList({
  groups,
  current,
  mini = false,
}: {
  groups: NavGroup[];
  current: string | undefined;
  mini?: boolean;
}) {
  const words = useWords();
  const inward = useLang() === 'en' ? 'right' : 'left';
  return groups.map((group) => (
    <div key={group.title}>
      <h2
        className={cn(
          'px-2.5 pb-1 text-caption whitespace-nowrap text-on-frame-muted',
          mini && 'sr-only',
        )}
      >
        {words.nav[group.title]}
      </h2>
      <ul className="flex flex-col gap-px">
        {group.items.map(({ label, icon: Icon, href, count }) => {
          const name = words.nav[label];
          const text = <span className={cn('truncate', mini && 'sr-only')}>{name}</span>;
          const open = href !== undefined && current === href;
          return (
            <li key={label}>
              {href ? (
                <Tooltip label={name} side={inward} hidden={!mini}>
                  <Link
                    href={href}
                    aria-current={open ? 'page' : undefined}
                    className={cn(
                      NAV_ROW,
                      'transition-colors',
                      mini && 'justify-center px-0',
                      open
                        ? 'bg-frame-active font-medium before:absolute before:inset-y-2 before:start-0 before:w-0.5 before:rounded-full before:bg-frame-accent'
                        : 'hover:bg-frame-hover',
                    )}
                  >
                    <Icon
                      aria-hidden
                      className={cn('size-4 shrink-0', open && 'text-frame-accent')}
                    />
                    {text}
                    {count && !mini && (
                      <span className="ms-auto rounded-full bg-frame-active px-1.5 text-caption">
                        <span className="tabular" aria-hidden>
                          {count.value}
                        </span>
                        <span className="sr-only">{count.text}</span>
                      </span>
                    )}
                  </Link>
                </Tooltip>
              ) : (
                <Tooltip label={name + words.join + words.shell.notBuilt} side={inward}>
                  <span
                    className={cn(
                      NAV_ROW,
                      'cursor-default text-on-frame-muted',
                      mini && 'justify-center px-0',
                    )}
                  >
                    <Icon aria-hidden className="size-4 shrink-0" />
                    {text}
                    <span className="sr-only">({words.shell.notBuilt})</span>
                  </span>
                </Tooltip>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  ));
}

/** The pages that work, and everything else behind "menu". */
function PhoneBar({ groups, current }: { groups: NavGroup[]; current: string | undefined }) {
  const words = useWords();
  const [open, setOpen] = useState(false);
  const built = groups.flatMap((g) => g.items.filter((i) => i.href)).slice(0, 4);
  const slot =
    'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-caption transition-colors focus-visible:-outline-offset-2 [&_svg]:size-5';
  return (
    <nav
      aria-label={words.shell.menu}
      className="fixed inset-x-0 bottom-0 z-(--z-index-sticky) flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {built.map(({ label, icon: Icon, href }) => (
        <Link
          key={label}
          href={href!}
          aria-current={current === href ? 'page' : undefined}
          className={cn(slot, current === href ? 'font-medium text-accent-text' : 'text-muted')}
        >
          <Icon aria-hidden />
          {words.nav[label]}
        </Link>
      ))}
      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title={words.shell.menu}
        trigger={
          <button type="button" className={cn(slot, 'text-muted')}>
            <MenuIcon aria-hidden />
            {words.shell.menu}
          </button>
        }
      >
        {/* A tap on a page closes the sheet, whichever page it is. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- the links inside take the keyboard */}
        <nav
          aria-label={words.shell.main}
          onClick={(e) => (e.target as Element).closest('a') && setOpen(false)}
          className="on-frame -mx-1 flex flex-col gap-4 rounded-panel bg-frame p-2.5 text-on-frame"
        >
          <NavList groups={groups} current={current} />
        </nav>
      </BottomSheet>
    </nav>
  );
}

function AccountMenu({ me, place }: { me: Me; place: 'sidebar' | 'mini' | 'phone' }) {
  const words = useWords();
  const lang = useLang();
  const roles = useRoleNames()(me.roles);
  const logout = useMutation({
    mutationFn: () => api('POST', '/session/logout', z.object({ done: z.literal(true) })),
    // The browser's cookies are gone even when the login service could not be reached.
    onSettled: () => window.location.assign('/login'),
  });
  const name = me.name ?? '';
  const trigger =
    place === 'phone' ? (
      <button
        type="button"
        aria-label={words.shell.account}
        className="grid size-11 place-items-center rounded-control hover:bg-frame-hover"
      >
        <CircleUserRound aria-hidden className="size-5" />
      </button>
    ) : (
      <button
        type="button"
        {...(place === 'mini' && { 'aria-label': `${words.shell.account}: ${name}` })}
        className={cn(
          'flex w-full min-w-0 items-center gap-2.5 rounded-control border-t border-frame-line px-2 py-2 text-start transition-colors hover:bg-frame-hover',
          place === 'mini' && 'justify-center px-0',
        )}
      >
        <Avatar name={name} className="bg-frame-active text-frame-accent" />
        {place === 'sidebar' && (
          <>
            <span className="min-w-0 flex-1">
              <span className="sr-only">{words.shell.account}: </span>
              <span className="block truncate font-medium">{name}</span>
              <span className="block truncate text-caption text-on-frame-muted">{roles}</span>
            </span>
            <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-on-frame-muted" />
          </>
        )}
      </button>
    );
  return (
    <Menu trigger={trigger} side={place === 'phone' ? 'bottom' : 'top'} align="end">
      <MenuLabel>
        <span className="block font-medium text-ink">{name}</span>
        <span className="block">{roles}</span>
        <Ltr>{localPhone(me.phone)}</Ltr>
      </MenuLabel>
      <MenuSeparator />
      <MenuLabel>{words.shell.language}</MenuLabel>
      <MenuChoice
        value={lang}
        options={[
          { value: 'ar', label: LANG_NAMES.ar, lang: 'ar' },
          { value: 'en', label: LANG_NAMES.en, lang: 'en' },
        ]}
        onChange={chooseLang}
      />
      <MenuSeparator />
      <MenuItem icon={LogOut} onSelect={() => logout.mutate()}>
        {words.shell.logout}
      </MenuItem>
    </Menu>
  );
}
