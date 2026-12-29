'use client';
import {
  ActionList,
  ActionRow,
  Button,
  ClearFilters,
  cn,
  EmptyState,
  FilterChip,
  formatDate,
  IconButton,
  KeyValues,
  Ltr,
  PageBody,
  PageHeader,
  Panel,
  Segmented,
  SidePanel,
  StatusTag,
  type Tone,
  Toolbar,
  useLang,
  WeekStrip,
  WithPanel,
} from '@madar/ui';
import {
  CalendarClock,
  CalendarPlus,
  CalendarX,
  ChevronLeft,
  ChevronRight,
  MapPin,
  ShieldCheck,
  UserRoundCheck,
} from 'lucide-react';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { localPhone } from '../../../../components/staff-view';
import { readList, useAddress } from '../../../../lib/list-address';
import { DesignFrame } from '../../design-frame';
import { demoMe, SALES } from '../../work/cast';
import type { Property, Viewing, WorkRequest } from '../../work/model';
import { AREA_KEYS, inboxCount, type Names, useNames } from '../../work/names';
import { Locked, Section } from '../../work/request-parts';
import { canRecordAttendance, needsAttendance } from '../../work/rules';
import { useWork } from '../../work/store';
import { at, dayKey, daysFromToday, fromDateField, NOW, weekDays } from '../../work/time';
import { type Command, CommandWindows } from '../../work/windows';

const ME = 'hoda';
const PEOPLE = [...new Set([...SALES.ramadan, ...SALES.fifth, ...SALES.nasr])];
const FILTERS = { area: AREA_KEYS, who: PEOPLE };

interface Visit {
  viewing: Viewing;
  request: WorkRequest;
  property: Property;
}

/** One word on where the viewing stands: the thing that stops it, or how it ended. */
function standing(n: Names, { viewing, request }: Visit): { tone: Tone; label: string } {
  if (viewing.state !== 'scheduled') return n.viewingState(viewing.state);
  if (needsAttendance(viewing)) {
    return { tone: 'danger', label: n.say('الحضور ما اتسجلش', 'Attendance missing') };
  }
  return n.ack(request.ack);
}

export function ViewingsScreen() {
  const n = useNames();
  const lang = useLang();
  const { work } = useWork();
  const [params, change] = useAddress();
  const [command, setCommand] = useState<Command | null>(null);

  const asked = params.get('day') ?? '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? daysFromToday(fromDateField(asked)) : 0;
  const weeksAhead = Math.floor((day + 3) / 7);
  const days = weekDays(weeksAhead);
  const wholeWeek = params.get('view') === 'week';
  const { filters } = readList(params, { sorts: [], filters: FILTERS });
  const openRef = params.get('viewing');

  const visits: Visit[] = work.viewings
    .map((viewing) => ({
      viewing,
      request: work.requests.find((r) => r.ref === viewing.request)!,
      property: work.properties.find((p) => p.ref === viewing.property)!,
    }))
    .filter(
      ({ viewing, property }) =>
        (!filters.area?.length || filters.area.includes(property.area)) &&
        (!filters.who?.length || filters.who.includes(viewing.by)),
    )
    .sort((a, b) => a.viewing.at.localeCompare(b.viewing.at));
  const on = (d: number) => visits.filter(({ viewing }) => daysFromToday(viewing.at) === d);
  const open = visits.find(({ viewing }) => viewing.ref === openRef);
  const missing = visits.filter(({ viewing }) => needsAttendance(viewing));
  const unacknowledged = on(0).filter(
    ({ viewing, request }) => viewing.state === 'scheduled' && request.ack !== 'complete',
  );
  const goTo = (d: number) => change({ day: d === 0 ? null : dayKey(at(d)), viewing: null });
  const show = (ref: string) => change({ viewing: ref });
  const filtered = Object.values(filters).some((f) => f.length > 0);
  const today = on(0).filter(({ viewing }) => viewing.state !== 'cancelled').length;
  const clock = (iso: string) => formatDate(iso, lang, 'clock');
  const range = `${formatDate(at(days[0]!), lang, 'short')} – ${formatDate(at(days[6]!), lang, 'short')}`;
  const Back = ChevronLeft;
  const Forward = ChevronRight;

  return (
    <DesignFrame
      title={n.say('المعاينات', 'Viewings')}
      current="/design/viewings"
      me={demoMe(ME, lang === 'en')}
      counts={{
        inbox: inboxCount(n, work.requests),
      }}
    >
      <PageBody wide={wholeWeek}>
        <PageHeader
          title={n.say('المعاينات', 'Viewings')}
          description={n.say(
            `${formatDate(NOW, lang, 'day')}. ${today === 0 ? 'مفيش معاينات النهارده.' : `${today} معاينات النهارده.`}`,
            `${formatDate(NOW, lang, 'day')}. ${today === 0 ? 'No viewings today.' : `${today} viewings today.`}`,
          )}
          actions={
            <Button variant="primary" onClick={() => setCommand({ kind: 'schedule' })}>
              <CalendarPlus aria-hidden />
              {n.say('حدد معاينة', 'Set a viewing')}
            </Button>
          }
        />

        {missing.length + unacknowledged.length > 0 && (
          <Panel flush className="mb-4" title={n.say('مستني منك', 'Waiting for you')}>
            <div className="border-t border-line">
              <ActionList>
                {missing.map((v) => (
                  <li key={v.viewing.ref}>
                    <ActionRow
                      icon={UserRoundCheck}
                      title={n.say(
                        `الحضور ما اتسجلش: ${n.p(v.request.activity)}`,
                        `Attendance missing: ${n.p(v.request.activity)}`,
                      )}
                      text={`${formatDate(v.viewing.at, lang, 'day')}${n.join}${clock(v.viewing.at)}${n.join}${n.person(v.viewing.by)}`}
                      onClick={() => change({ day: dayKey(v.viewing.at), viewing: v.viewing.ref })}
                    />
                  </li>
                ))}
                {unacknowledged.map((v) => (
                  <li key={v.viewing.ref}>
                    <ActionRow
                      icon={ShieldCheck}
                      title={n.say(
                        `معاينة النهارده والإقرار لسه معلّق: ${n.p(v.request.activity)}`,
                        `Viewing today, ACK still pending: ${n.p(v.request.activity)}`,
                      )}
                      text={n.say(
                        `الساعة ${clock(v.viewing.at)}. الحضور مش هيتسجل قبل ما يكتمل.`,
                        `At ${clock(v.viewing.at)}. Attendance stays locked until it is complete.`,
                      )}
                      onClick={() => setCommand({ kind: 'ack', request: v.request.ref })}
                    />
                  </li>
                ))}
              </ActionList>
            </div>
          </Panel>
        )}

        <Toolbar
          end={
            <div className="max-md:hidden">
              <Segmented
                label={n.say('طريقة العرض', 'View')}
                value={wholeWeek ? 'week' : 'day'}
                options={[
                  { value: 'day', label: n.say('يوم', 'Day') },
                  { value: 'week', label: n.say('أسبوع', 'Week') },
                ]}
                onChange={(view) => change({ view: view === 'week' ? 'week' : null })}
              />
            </div>
          }
        >
          <div className="flex items-center gap-1 max-md:w-full">
            <IconButton
              label={n.say('الأسبوع اللي قبله', 'Previous week')}
              variant="secondary"
              onClick={() => goTo(day - 7)}
            >
              <Back aria-hidden className="flip" />
            </IconButton>
            <IconButton
              label={n.say('الأسبوع اللي بعده', 'Next week')}
              variant="secondary"
              onClick={() => goTo(day + 7)}
            >
              <Forward aria-hidden className="flip" />
            </IconButton>
            <h2 className="px-2 font-semibold whitespace-nowrap">
              <bdi>{range}</bdi>
            </h2>
            {day !== 0 && (
              <Button variant="quiet" onClick={() => goTo(0)}>
                {n.say('النهارده', 'Today')}
              </Button>
            )}
          </div>
          <FilterChip
            label={n.say('المنطقة', 'Area')}
            options={AREA_KEYS.map((a) => ({ value: a, label: n.area(a) }))}
            value={filters.area ?? []}
            onChange={(area) => change({ area })}
          />
          <FilterChip
            label={n.say('مين هيحضر', 'Who attends')}
            options={PEOPLE.map((k) => ({ value: k, label: n.person(k) }))}
            value={filters.who ?? []}
            onChange={(who) => change({ who })}
          />
          {filtered && <ClearFilters onClear={() => change({ area: null, who: null })} />}
        </Toolbar>

        <WithPanel
          panel={
            <SidePanel
              open={open !== undefined}
              id={open?.viewing.ref ?? ''}
              title={open ? n.p(open.property.name) : ''}
              subtitle={<Ltr>{open?.viewing.ref}</Ltr>}
              onClose={() => change({ viewing: null })}
            >
              {open && <VisitRecord visit={open} onCommand={setCommand} />}
            </SidePanel>
          }
        >
          <div className={cn(wholeWeek && 'md:hidden')}>
            <WeekStrip
              label={n.say('أيام الأسبوع', 'Days of the week')}
              value={days.indexOf(day)}
              onChange={(i) => goTo(days[i]!)}
              days={days.map((d) => {
                const here = on(d);
                const waits =
                  here.some(({ viewing }) => needsAttendance(viewing)) ||
                  (d === 0 && unacknowledged.length > 0);
                return {
                  date: at(d),
                  count: here.length,
                  today: d === 0,
                  countText: n.say(`معاينات: ${here.length}`, `${here.length} viewings`),
                  ...(waits && { alert: n.say('فيه حاجة مستنية منك', 'something waits for you') }),
                };
              })}
            />
            <Panel
              flush
              className="mt-3"
              title={formatDate(at(day), lang, 'day')}
              aside={<span className="tabular">{on(day).length}</span>}
            >
              <DayList visits={on(day)} today={day === 0} current={openRef} onOpen={show} />
            </Panel>
          </div>
          {wholeWeek && (
            <WeekGrid
              days={days.map((d) => ({ d, visits: on(d) }))}
              current={openRef}
              onOpen={show}
              label={range}
            />
          )}
        </WithPanel>
      </PageBody>
      <CommandWindows command={command} onClose={() => setCommand(null)} me={ME} />
    </DesignFrame>
  );
}

/** The viewings of a day by their time. No length is drawn, because none is recorded. */
function DayList({
  visits,
  today,
  current,
  onOpen,
}: {
  visits: Visit[];
  today: boolean;
  current: string | null;
  onOpen: (ref: string) => void;
}) {
  const n = useNames();
  const lang = useLang();
  if (visits.length === 0) {
    return (
      <EmptyState title={n.say('مفيش معاينات في اليوم ده', 'No viewings on this day')}>
        {n.say(
          'المعاينة بتتحدد من طلب مؤهل.',
          'A viewing is set from a request that is qualified.',
        )}
      </EmptyState>
    );
  }
  const firstToCome = today ? visits.findIndex(({ viewing }) => viewing.at > NOW) : -1;
  return (
    <ol className="border-t border-line">
      {visits.map((visit, i) => {
        const { viewing, request, property } = visit;
        const { tone, label } = standing(n, visit);
        const open = viewing.ref === current;
        return (
          <Fragment key={viewing.ref}>
            {i === firstToCome && (
              <li className="flex items-center gap-3 px-4.5 text-caption text-accent-text">
                <span className="tabular w-16 shrink-0 whitespace-nowrap">
                  {formatDate(NOW, lang, 'clock')}
                </span>
                <span aria-hidden className="h-px flex-1 bg-accent" />
                {n.say('دلوقتي', 'Now')}
              </li>
            )}
            <li
              data-current={open || undefined}
              className={cn(
                'relative flex gap-3 border-line px-4.5 py-3 transition-colors not-first:border-t hover:bg-canvas data-current:bg-selected',
                i === firstToCome && 'border-t-0!',
              )}
            >
              <span
                className={cn(
                  'tabular w-16 shrink-0 font-semibold whitespace-nowrap',
                  viewing.state === 'cancelled' && 'text-muted line-through',
                )}
              >
                {formatDate(viewing.at, lang, 'clock')}
              </span>
              <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
                <div className="min-w-0 flex-1 basis-52">
                  <h3 className="font-medium">
                    <button
                      type="button"
                      onClick={() => onOpen(viewing.ref)}
                      className="text-start outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus"
                    >
                      {n.p(property.name)}
                    </button>
                  </h3>
                  <p className="text-caption text-muted">
                    {n.say(
                      `${n.p(request.activity)}، مع ${n.person(viewing.by)}`,
                      `${n.p(request.activity)}, with ${n.person(viewing.by)}`,
                    )}
                  </p>
                  <p className="flex items-center gap-1 text-caption text-muted">
                    <MapPin aria-hidden className="size-3.5 shrink-0" />
                    {`${n.p(viewing.meet)}${n.join}${n.area(property.area)}`}
                  </p>
                </div>
                <StatusTag tone={tone}>{label}</StatusTag>
              </div>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function WeekGrid({
  days,
  current,
  onOpen,
  label,
}: {
  days: { d: number; visits: Visit[] }[];
  current: string | null;
  onOpen: (ref: string) => void;
  label: string;
}) {
  const n = useNames();
  const lang = useLang();
  return (
    <div
      role="region"
      aria-label={label}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it may scroll sideways
      tabIndex={0}
      className="overflow-x-auto rounded-panel border border-line bg-surface max-md:hidden"
    >
      <div className="grid min-w-4xl grid-cols-7 divide-x divide-line">
        {days.map(({ d, visits }) => (
          <section key={d} className="min-h-96 min-w-0">
            <h3
              className={cn(
                'flex items-baseline justify-between border-b border-line px-3 py-2.5 text-caption font-medium',
                d === 0 ? 'bg-selected text-accent-text' : 'text-muted',
              )}
            >
              <span>
                {formatDate(at(d), lang, 'weekday')}{' '}
                <span className="tabular text-body font-semibold text-ink">
                  {formatDate(at(d), lang, 'number')}
                </span>
              </span>
              {d === 0 && <span>{n.say('النهارده', 'Today')}</span>}
            </h3>
            {visits.length === 0 ? (
              <p className="px-3 py-3 text-caption text-muted">
                {n.say('مفيش معاينات', 'No viewings')}
              </p>
            ) : (
              <ul className="flex flex-col gap-1.5 p-1.5">
                {visits.map((visit) => {
                  const { viewing, property } = visit;
                  const { tone, label: state } = standing(n, visit);
                  return (
                    <li
                      key={viewing.ref}
                      data-current={viewing.ref === current || undefined}
                      className="relative rounded-control border border-line bg-canvas p-2 transition-colors hover:border-control data-current:border-accent data-current:bg-selected"
                    >
                      <p className="tabular text-caption font-semibold">
                        {formatDate(viewing.at, lang, 'clock')}
                      </p>
                      <h4>
                        <button
                          type="button"
                          onClick={() => onOpen(viewing.ref)}
                          className="text-start text-caption font-medium outline-none after:absolute after:inset-0 after:rounded-control focus-visible:after:outline-2 focus-visible:after:outline-focus"
                        >
                          {n.p(property.name)}
                        </button>
                      </h4>
                      <p className="pb-1.5 text-caption text-muted">{n.first(viewing.by)}</p>
                      <StatusTag tone={tone}>{state}</StatusTag>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function VisitRecord({
  visit,
  onCommand,
}: {
  visit: Visit;
  onCommand: (command: Command) => void;
}) {
  const n = useNames();
  const lang = useLang();
  const { viewing: v, request: r, property: p } = visit;
  const { tone, label } = standing(n, visit);
  const planned = v.state === 'scheduled';
  const acknowledged = r.ack === 'complete';
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusTag tone={tone}>{label}</StatusTag>
      </div>
      <p className="text-lead font-semibold">
        {formatDate(v.at, lang, 'day')}
        {n.join}
        {formatDate(v.at, lang, 'clock')}
      </p>
      {v.cancelledBecause && (
        <p>
          <span className="text-muted">{n.say('اتلغت عشان:', 'Cancelled because:')}</span>{' '}
          {n.p(v.cancelledBecause)}
        </p>
      )}
      {planned && (
        <div className="flex flex-col gap-2">
          {!acknowledged ? (
            <Locked>
              {n.say(
                'تسجيل الحضور مقفول لحد ما إقرار العميل يكتمل.',
                'Attendance stays locked until the client’s acknowledgment is complete.',
              )}
            </Locked>
          ) : (
            !canRecordAttendance(v) && (
              <Locked>
                {n.say('تسجيل الحضور بيفتح يوم المعاينة.', 'Attendance opens on the day itself.')}
              </Locked>
            )
          )}
          <div className="-mx-4.5 border-y border-line">
            <ActionList>
              {acknowledged && canRecordAttendance(v) && (
                <li>
                  <ActionRow
                    icon={UserRoundCheck}
                    title={n.say('سجّل الحضور', 'Record attendance')}
                    text={n.say('بالكود اللي مع العميل', 'With the code the client has')}
                    onClick={() => onCommand({ kind: 'attend', viewing: v.ref })}
                  />
                </li>
              )}
              {!acknowledged && (
                <li>
                  <ActionRow
                    icon={ShieldCheck}
                    title={n.say('استكمل الإقرار', 'Complete the acknowledgment')}
                    text={n.say(
                      'رد واتساب، أو كود على موبايلك، أو ورقة موقّعة',
                      'A WhatsApp reply, a code on your phone, or a signed paper',
                    )}
                    onClick={() => onCommand({ kind: 'ack', request: r.ref })}
                  />
                </li>
              )}
              <li>
                <ActionRow
                  icon={CalendarClock}
                  title={n.say('غيّر الميعاد', 'Change the time')}
                  onClick={() => onCommand({ kind: 'reschedule', viewing: v.ref })}
                />
              </li>
              <li>
                <ActionRow
                  icon={CalendarX}
                  danger
                  title={n.say('الغِ المعاينة', 'Cancel the viewing')}
                  onClick={() => onCommand({ kind: 'cancel-viewing', viewing: v.ref })}
                />
              </li>
            </ActionList>
          </div>
        </div>
      )}
      <Section title={n.say('المقابلة', 'Meeting')}>
        <KeyValues
          items={[
            { label: n.say('نقطة المقابلة', 'Meeting point'), value: n.p(v.meet) },
            { label: n.say('المنطقة', 'Area'), value: n.area(p.area) },
            { label: n.say('هيحضر', 'Attended by'), value: n.person(v.by) },
          ]}
        />
      </Section>
      <Section title={n.say('العميل', 'Client')}>
        <KeyValues
          items={[
            { label: n.say('الاسم', 'Name'), value: n.p(r.client) },
            {
              label: n.say('الموبايل', 'Mobile'),
              value: (
                <a href={`tel:${r.phone}`} className="text-accent-text hover:underline">
                  <Ltr>{localPhone(r.phone)}</Ltr>
                </a>
              ),
            },
            { label: n.say('النشاط', 'Activity'), value: n.p(r.activity) },
            {
              label: n.say('الطلب', 'Request'),
              value: (
                <Link
                  href={`/design/inbox?request=${r.ref}`}
                  className="text-accent-text hover:underline"
                >
                  <Ltr>{r.ref}</Ltr>
                </Link>
              ),
            },
          ]}
        />
      </Section>
      <p className="text-caption text-muted">
        {n.say(
          'المالك بيوصله الميعاد ونشاط العميل بس. اسم العميل ورقمه وميزانيته للفريق.',
          'The owner is told the time and the activity only. The client’s name, number and budget stay with the team.',
        )}
      </p>
    </div>
  );
}
