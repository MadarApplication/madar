'use client';
import {
  ActionList,
  ActionRow,
  DateText,
  KeyValues,
  Ltr,
  Money,
  StatusTag,
  Timeline,
  useLang,
  formatDate,
} from '@madar/ui';
import {
  ArrowRightLeft,
  CalendarPlus,
  CircleSlash,
  Lock,
  PhoneCall,
  ShieldCheck,
  UserRoundCheck,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { localPhone } from '../../../components/staff-view';
import type { WorkRequest } from './model';
import { type Names, useNames } from './names';
import { isLate, isOpen, nextStage, protectionEnds, whyNotMove } from './rules';
import { useWork } from './store';
import { type Command, plannedFor } from './windows';

/** Money, and by the month when it is a rent. */
export function Price({ piastres, monthly }: { piastres: string; monthly: boolean }) {
  const { perMonth } = useNames();
  return (
    <span className="whitespace-nowrap">
      <Money piastres={piastres} />
      {monthly && <span className="text-caption text-muted"> {perMonth}</span>}
    </span>
  );
}

export function Due({ request, words }: { request: WorkRequest; words: Names }) {
  if (!request.followUpAt) return <span className="text-muted">—</span>;
  return (
    <span className={isLate(request) ? 'font-medium text-danger' : 'text-muted'}>
      {words.due(request.followUpAt)}
    </span>
  );
}

export const needText = (n: Names, r: WorkRequest) =>
  [n.type(r.type), n.size(r.size), n.area(r.area)].join(n.join);

/** Why something is closed to this person now, in the place where its button would be. */
export const Locked = ({ children }: { children: ReactNode }) => (
  <p className="flex gap-2.5 rounded-control bg-sunken px-3.5 py-2.5 text-caption">
    <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-icon" />
    <span>{children}</span>
  </p>
);

/** What a move to the next stage opens: a viewing has its own forms. */
export function moveCommand(request: WorkRequest, viewing: string | undefined): Command | null {
  const to = nextStage(request.stage);
  if (!to || whyNotMove(request, to)) return null;
  if (to === 'scheduled') return { kind: 'schedule', request: request.ref };
  if (to === 'viewed') return viewing ? { kind: 'attend', viewing } : null;
  return { kind: 'move', request: request.ref, to };
}

/** One request, in the panel beside the board or the table. For the team only (BR-21). */
export function RequestRecord({
  request: r,
  onCommand,
}: {
  request: WorkRequest;
  onCommand: (command: Command) => void;
}) {
  const n = useNames();
  const lang = useLang();
  const { work } = useWork();
  const property = work.properties.find((p) => p.ref === r.property);
  const viewing = plannedFor(work.viewings, r.ref);
  const deal = work.deals.find((d) => d.request === r.ref);
  const ack = n.ack(r.ack);
  const next = nextStage(r.stage);
  const blocked = next && whyNotMove(r, next);
  const move = moveCommand(r, viewing?.ref);
  const ends = protectionEnds(r);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <StatusTag tone={r.stage === 'won' ? 'success' : isOpen(r) ? 'info' : 'neutral'}>
          {n.stage(r.stage)}
        </StatusTag>
        <StatusTag tone={ack.tone}>{ack.label}</StatusTag>
      </div>
      {r.lostBecause && (
        <p>
          <span className="text-muted">{n.say('اتقفل عشان:', 'Closed because:')}</span>{' '}
          {n.p(r.lostBecause)}
        </p>
      )}

      {isOpen(r) && (
        <div className="flex flex-col gap-2">
          {blocked && <Locked>{n.whyBlocked(blocked)}</Locked>}
          <div className="-mx-4.5 border-y border-line">
            <ActionList>
              {move && next && (
                <li>
                  <ActionRow
                    icon={
                      next === 'scheduled'
                        ? CalendarPlus
                        : next === 'viewed'
                          ? UserRoundCheck
                          : ArrowRightLeft
                    }
                    title={
                      next === 'scheduled'
                        ? n.say('حدد معاينة', 'Set a viewing')
                        : next === 'viewed'
                          ? n.say('سجّل الحضور', 'Record attendance')
                          : n.say(`انقله لـ«${n.stage(next)}»`, `Move to “${n.stage(next)}”`)
                    }
                    text={
                      next === 'viewed' && viewing
                        ? `${formatDate(viewing.at, lang, 'day')}${n.join}${formatDate(viewing.at, lang, 'clock')}`
                        : n.say('بيتسجل في سجل الطلب', 'It goes into the log')
                    }
                    onClick={() => onCommand(move)}
                  />
                </li>
              )}
              <li>
                <ActionRow
                  icon={PhoneCall}
                  title={n.say('سجّل مكالمة أو ملاحظة', 'Log a call or a note')}
                  text={n.say(
                    'وحدد المتابعة الجاية، والمرحلة زي ما هي',
                    'With the next follow-up. The stage stays',
                  )}
                  onClick={() => onCommand({ kind: 'activity', request: r.ref })}
                />
              </li>
              {r.ack === 'pending' && (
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
                  icon={UserRoundCheck}
                  title={
                    r.assignee
                      ? n.say('سلّمه لحد تاني', 'Hand it to someone else')
                      : n.say('سلّمه لمسؤول', 'Give it a person in charge')
                  }
                  onClick={() => onCommand({ kind: 'assign', requests: [r.ref] })}
                />
              </li>
              {r.stage !== 'deal' && (
                <li>
                  <ActionRow
                    icon={CircleSlash}
                    danger
                    title={n.say('اقفله من غير صفقة', 'Close it without a deal')}
                    onClick={() => onCommand({ kind: 'close', request: r.ref })}
                  />
                </li>
              )}
            </ActionList>
          </div>
        </div>
      )}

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
          ]}
        />
      </Section>
      <Section title={n.say('الطلب', 'Request')}>
        <KeyValues
          items={[
            { label: n.say('عايز', 'Wants'), value: `${n.wants(r.op)}${n.join}${n.type(r.type)}` },
            { label: n.say('المساحة', 'Size'), value: n.size(r.size) },
            { label: n.say('المنطقة', 'Area'), value: n.area(r.area) },
            {
              label: n.say('الميزانية', 'Budget'),
              value: <Price piastres={r.budget} monthly={r.op === 'rent'} />,
            },
            ...(property
              ? [
                  {
                    label: n.say('على عقار', 'About'),
                    value: (
                      <Link
                        href={`/design/properties?property=${property.ref}`}
                        className="text-accent-text hover:underline"
                      >
                        {n.p(property.name)}
                      </Link>
                    ),
                  },
                ]
              : []),
            ...(deal
              ? [
                  {
                    label: n.say('الصفقة', 'Deal'),
                    value: (
                      <Link
                        href={`/design/deals/${deal.ref}`}
                        className="text-accent-text hover:underline"
                      >
                        <Ltr>{deal.ref}</Ltr>
                      </Link>
                    ),
                  },
                ]
              : []),
            { label: n.say('المصدر', 'Source'), value: n.source(r.source) },
            {
              label: n.say('المسؤول', 'In charge'),
              value: r.assignee ? n.person(r.assignee) : n.say('لسه مفيش', 'Nobody yet'),
            },
            ...(r.followUpAt
              ? [
                  {
                    label: n.say('المتابعة الجاية', 'Next follow-up'),
                    value: <Due request={r} words={n} />,
                  },
                ]
              : []),
            ...(ends
              ? [
                  {
                    label:
                      r.ack === 'pending'
                        ? n.say('حماية مؤقتة لحد', 'Provisional protection until')
                        : n.say('الحماية لحد', 'Protected until'),
                    value: <DateText value={ends} as={r.ack === 'pending' ? 'short' : 'date'} />,
                  },
                ]
              : []),
          ]}
        />
      </Section>
      <Section title={n.say('السجل', 'Log')}>
        <Timeline
          label={n.say('سجل الطلب', 'The request’s log')}
          items={r.log.map((l, i) => ({
            id: `${l.at}-${i}`,
            title: n.p(l.text),
            detail: l.by ? n.person(l.by) : n.say('السيستم', 'System'),
            when: n.ago(l.at),
          }))}
        />
      </Section>
    </div>
  );
}

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="pb-1 text-caption font-medium text-muted">{title}</h3>
    {children}
  </section>
);
