'use client';
import {
  Button,
  Columns,
  CommissionLines,
  type CommissionRow,
  EvidenceRing,
  EvidenceStrip,
  formatDate,
  IconButton,
  KeyValues,
  Ltr,
  Menu,
  MenuItem,
  Money,
  NextStep,
  PageBody,
  PageHeader,
  Panel,
  RecordHeader,
  StatusTag,
  TextField,
  Timeline,
  useLang,
  useToast,
} from '@madar/ui';
import {
  CircleCheckBig,
  CircleSlash,
  Ellipsis,
  FileCheck2,
  FileText,
  FileX2,
  Lock,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { DesignFrame } from '../../../design-frame';
import { demoMe } from '../../../work/cast';
import * as commands from '../../../work/commands';
import { useDealNames } from '../../../work/deal-parts';
import { EXAMPLE_VAT_PERCENT } from '../../../work/deals';
import type { Deal } from '../../../work/model';
import { inboxCount, useNames } from '../../../work/names';
import { useDealLinks } from '../../../work/proofs';
import { Price } from '../../../work/request-parts';
import { canCancel, dealValue, whyNotConfirm } from '../../../work/rules';
import { useWork } from '../../../work/store';
import { FormDialog } from '../../../work/windows';

const ME = 'noha';
type Asked = 'confirm' | 'cancelled' | 'not_completed' | null;

export function DealScreen({ dealRef }: { dealRef: string }) {
  const n = useNames();
  const lang = useLang();
  const { work } = useWork();
  const deal = work.deals.find((d) => d.ref === dealRef);
  return (
    <DesignFrame
      title={dealRef}
      parent={{ label: n.say('الصفقات', 'Deals'), href: '/design/deals' }}
      current="/design/deals"
      me={demoMe(ME, lang === 'en')}
      counts={{ inbox: inboxCount(n, work.requests) }}
    >
      <PageBody>
        {deal ? (
          <DealRecord deal={deal} />
        ) : (
          <>
            <PageHeader title={n.say('مفيش صفقة بالرقم ده', 'There is no deal with this number')} />
            <Button asChild>
              <Link href="/design/deals">{n.say('كل الصفقات', 'All deals')}</Link>
            </Button>
          </>
        )}
      </PageBody>
    </DesignFrame>
  );
}

function DealRecord({ deal: d }: { deal: Deal }) {
  const n = useNames();
  const lang = useLang();
  const names = useDealNames();
  const { work, run } = useWork();
  const toast = useToast();
  const [asked, setAsked] = useState<Asked>(null);
  const request = work.requests.find((r) => r.ref === d.request)!;
  const property = work.properties.find((p) => p.ref === d.property)!;
  const links = useDealLinks()(d, request, work.viewings);
  const stage = n.dealStage(d.stage);
  const version = d.versions.at(-1);
  const time = (iso: string) => formatDate(iso, lang, 'short');

  const rows: CommissionRow[] = d.lines.map((l) => {
    const state = n.lineState(l.state);
    return {
      party: names.party(d, l.party),
      evidence:
        l.party === 'client'
          ? n.say('إقرار مكتمل', 'Acknowledgment complete')
          : n.say('اتفاق مكتوب ساري', 'Active written agreement'),
      status: state,
      net: l.net,
      vat: l.vat,
      gross: l.gross,
      collected: l.collected,
      remaining: String(BigInt(l.gross) - BigInt(l.collected)),
    };
  });
  if (d.ownerHasNoLine) {
    rows.push({
      party: names.party(d, 'owner'),
      noLineBecause: n.say(
        `مفيش سطر: ${n.p(d.ownerHasNoLine)}`,
        `No line: ${n.p(d.ownerHasNoLine)}`,
      ),
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <RecordHeader
        mark={<EvidenceRing links={links} size="large" />}
        title={names.title(d)}
        subtitle={
          <>
            <Ltr>{d.ref}</Ltr>
            <span>
              {n.say(`مسؤول الصفقة ${n.person(d.runBy)}`, `Deal owner: ${n.person(d.runBy)}`)}
            </span>
          </>
        }
        status={<StatusTag tone={stage.tone}>{stage.label}</StatusTag>}
        figure={{
          label: version
            ? n.say('قيمة العقد', 'Contract value')
            : n.say('القيمة المتفق عليها', 'Agreed value'),
          value: <Money piastres={dealValue(d)} />,
          note:
            d.op === 'rent'
              ? n.say('في الشهر', 'a month')
              : version && n.say(`نسخة ${version.no}`, `Version ${version.no}`),
        }}
        next={
          <>
            <div className="border-t border-line px-4.5 py-4 md:px-5">
              <EvidenceStrip links={links} />
            </div>
            <Next deal={d} onAsk={setAsked} />
          </>
        }
      />

      <Panel flush title={n.say('سطور العمولة', 'Commission lines')}>
        <CommissionLines rows={rows} />
        <p className="border-t border-line px-4.5 py-3 text-caption text-muted">
          {n.say(
            `الضريبة هنا ${EXAMPLE_VAT_PERCENT}% كمثال بس، لسه مستنية قرار المحاسب.`,
            `VAT is shown at ${EXAMPLE_VAT_PERCENT}% as an example only. The accountant has not decided it.`,
          )}
        </p>
      </Panel>

      <Columns split="even">
        <div className="flex flex-col gap-4">
          <Panel flush title={n.say('نسخ العقد', 'Contract versions')}>
            {d.versions.length === 0 ? (
              <p className="px-4.5 pb-4.5 text-muted">
                {n.say('لسه مفيش عقد مرفوع.', 'No contract has been uploaded yet.')}
              </p>
            ) : (
              <ul className="divide-y divide-line border-t border-line">
                {[...d.versions].reverse().map((v, i) => {
                  const Icon = i === 0 ? FileCheck2 : FileText;
                  return (
                    <li key={v.no} className="flex items-center gap-3 px-4.5 py-2.75">
                      <Icon
                        aria-hidden
                        className={
                          i === 0 ? 'size-4 shrink-0 text-accent' : 'size-4 shrink-0 text-icon'
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <p className={i === 0 ? 'font-medium' : ''}>
                          {i === 0
                            ? n.say(`نسخة ${v.no}، السارية`, `Version ${v.no}, current`)
                            : n.say(`نسخة ${v.no}`, `Version ${v.no}`)}
                        </p>
                        <p className="text-caption text-muted">
                          {[
                            n.person(v.by),
                            time(v.at),
                            i === 0
                              ? n.say('القيمة اتراجعت', 'value checked')
                              : n.say(
                                  `حلّت محلها نسخة ${v.no + 1}`,
                                  `replaced by version ${v.no + 1}`,
                                ),
                          ].join(n.join)}
                        </p>
                      </div>
                      <Money piastres={v.value} />
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
          <Panel title={n.say('الأطراف والعقار', 'Parties and property')}>
            <KeyValues
              items={[
                { label: names.party(d, 'client'), value: n.p(request.client) },
                { label: names.party(d, 'owner'), value: n.p(property.owner) },
                {
                  label: n.say('العقار', 'Property'),
                  value: (
                    <Link
                      href={`/design/properties?property=${property.ref}`}
                      className="text-accent-text hover:underline"
                    >
                      {n.p(property.name)}
                    </Link>
                  ),
                },
                { label: n.say('المنطقة', 'Area'), value: n.area(property.area) },
                {
                  label: n.say('الطلب', 'Request'),
                  value: (
                    <Link
                      href={`/design/inbox?request=${request.ref}`}
                      className="text-accent-text hover:underline"
                    >
                      <Ltr>{request.ref}</Ltr>
                    </Link>
                  ),
                },
              ]}
            />
          </Panel>
        </div>
        <div className="flex flex-col gap-4">
          <Panel title={n.say('السجل', 'History')}>
            <Timeline
              label={n.say('سجل الصفقة', 'The deal’s history')}
              items={history(d, n, names).map((h, i) => ({
                id: String(i),
                title: h.title,
                ...(h.by && { detail: h.by }),
                when: time(h.at),
              }))}
            />
          </Panel>
          <Panel title={n.say('التحصيل', 'Receipts')}>
            {d.receipts.length === 0 ? (
              <p className="text-muted">
                {d.approved
                  ? n.say('لسه ما اتحصلش حاجة.', 'Nothing has been collected yet.')
                  : n.say(
                      'التحصيل بيبدأ بعد اعتماد العمولة.',
                      'Collection starts after the commission is approved.',
                    )}
              </p>
            ) : (
              <KeyValues
                items={d.receipts.map((r) => ({
                  label: `${time(r.at)}${n.join}${n.person(r.by)}`,
                  value: <Money piastres={r.amount} />,
                }))}
              />
            )}
          </Panel>
        </div>
      </Columns>

      <ConfirmWindow
        key={`confirm-${asked === 'confirm'}`}
        deal={d}
        open={asked === 'confirm'}
        onClose={() => setAsked(null)}
        onConfirm={() => {
          run(commands.confirmDeal(d.ref, ME));
          setAsked(null);
          toast(n.say('الصفقة اكتملت، والدور على المالية', 'Completed. Finance is next'));
        }}
      />
      <EndWindow
        key={`end-${asked === 'cancelled' || asked === 'not_completed'}`}
        deal={d}
        stage={asked === 'not_completed' ? 'not_completed' : 'cancelled'}
        open={asked === 'cancelled' || asked === 'not_completed'}
        onClose={() => setAsked(null)}
      />
    </div>
  );
}

/** One next step. When this person may not take it, the same place says why and who can. */
function Next({ deal: d, onAsk }: { deal: Deal; onAsk: (asked: Asked) => void }) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const more = canCancel(d) && (
    <Menu
      align="end"
      trigger={
        <IconButton
          label={n.say('إجراءات تانية', 'Other actions')}
          variant="secondary"
          className="max-md:max-w-11"
        >
          <Ellipsis aria-hidden />
        </IconButton>
      }
    >
      {d.stage === 'documentation' && (
        <MenuItem icon={FileX2} onSelect={() => onAsk('not_completed')}>
          {n.say('الصفقة لم تكتمل', 'It did not complete')}
        </MenuItem>
      )}
      <MenuItem icon={CircleSlash} danger onSelect={() => onAsk('cancelled')}>
        {n.say('الغِ الصفقة', 'Cancel the deal')}
      </MenuItem>
    </Menu>
  );
  const step = (ready: boolean, title: string, text: string, action?: React.ReactNode) => (
    <NextStep
      ready={ready}
      icon={ready ? <CircleCheckBig aria-hidden /> : <Lock aria-hidden />}
      {...((action || more) && {
        action: (
          <>
            {action}
            {more}
          </>
        ),
      })}
    >
      <p className="font-medium">{title}</p>
      <p className="text-caption text-muted">{text}</p>
    </NextStep>
  );

  if (d.stage === 'preliminary') {
    return step(
      true,
      n.say('الخطوة الجاية: بداية التوثيق', 'Next: start the documentation'),
      n.say(
        `بعدها ${n.person(d.runBy)} بيرفع العقد وإثبات أول دفعة.`,
        `${n.person(d.runBy)} then uploads the contract and the proof of the first payment.`,
      ),
      <Button
        variant="primary"
        onClick={() => {
          run(commands.startDocumentation(d.ref));
          toast(n.say('الصفقة دخلت التوثيق', 'The deal is in documentation'));
        }}
      >
        {n.say('ابدأ التوثيق', 'Start')}
      </Button>,
    );
  }
  if (d.stage === 'documentation') {
    switch (whyNotConfirm(d, ME)) {
      case null:
        return step(
          true,
          n.say('الخطوة الجاية: تأكيد الاكتمال', 'Next: confirm completion'),
          n.say(
            'العقد وأول دفعة موجودين، وإنت مش مسؤول الصفقة.',
            'The contract and the first payment are in, and you do not run this deal.',
          ),
          <Button variant="primary" onClick={() => onAsk('confirm')}>
            {n.say('أكّد الاكتمال', 'Confirm completion')}
          </Button>,
        );
      case 'own-deal':
        return step(
          false,
          n.say(
            'إنت مسؤول الصفقة، فالتأكيد من شخص تاني',
            'You run this deal, so someone else confirms it',
          ),
          n.say(
            'المنسق أو الإدارة العليا يقدروا يأكّدوا الاكتمال.',
            'A coordinator or top management can confirm it.',
          ),
        );
      case 'contract':
        return step(
          false,
          n.say('ناقص العقد', 'The contract is missing'),
          n.say(`${n.person(d.runBy)} بيرفعه.`, `${n.person(d.runBy)} uploads it.`),
        );
      default:
        return step(
          false,
          n.say('ناقص إثبات أول دفعة', 'Proof of the first payment is missing'),
          n.say(`${n.person(d.runBy)} بيرفعه.`, `${n.person(d.runBy)} uploads it.`),
        );
    }
  }
  if (d.stage === 'completed') {
    const state = d.lines[0]?.state;
    if (state === 'pending') {
      return step(
        false,
        n.say('مستنية اعتماد العمولة من المالية', 'Waiting for finance to approve the commission'),
        d.confirmed?.by === ME
          ? n.say(
              'إنت اللي أكّدت الاكتمال، فالاعتماد لازم من شخص تاني.',
              'You confirmed completion, so someone else must approve.',
            )
          : n.say('المالية هي اللي بتعتمد.', 'Finance approves it.'),
      );
    }
    if (state === 'due' || state === 'partly_collected') {
      return step(
        false,
        n.say('العمولة معتمدة ولسه ما اتحصلتش كلها', 'Approved, and not all collected yet'),
        n.say(
          'المالية بتسجّل كل تحصيل برقم الفاتورة.',
          'Finance records each receipt with its invoice number.',
        ),
      );
    }
    return (
      <NextStep icon={<CircleCheckBig aria-hidden />}>
        <p className="font-medium">
          {n.say('خلصت، والعمولة اتحصلت كلها', 'Finished, with all its commission collected')}
        </p>
      </NextStep>
    );
  }
  return (
    <NextStep ready={false} icon={<CircleSlash aria-hidden />}>
      <p className="font-medium">
        {d.stage === 'cancelled'
          ? n.say('الصفقة اتلغت', 'The deal was cancelled')
          : n.say('الصفقة لم تكتمل', 'The deal did not complete')}
      </p>
      {d.endedBecause && <p className="text-caption text-muted">{n.p(d.endedBecause)}</p>}
    </NextStep>
  );
}

function history(
  d: Deal,
  n: ReturnType<typeof useNames>,
  names: ReturnType<typeof useDealNames>,
): { at: string; title: string; by?: string }[] {
  const list: { at: string; title: string; by?: string }[] = [
    {
      at: d.startedAt,
      title: n.say('الصفقة اتسجلت من اتفاق موثق', 'Recorded from a documented agreement'),
      by: n.person(d.runBy),
    },
    ...d.versions.map((v) => ({
      at: v.at,
      title: n.say(`اترفعت نسخة ${v.no} من العقد`, `Contract version ${v.no} uploaded`),
      by: n.person(v.by),
    })),
    ...d.receipts.map((r) => ({
      at: r.at,
      title: n.say(
        `تحصيل من ${names.party(d, 'client')}`,
        `Received from the ${names.party(d, 'client').toLowerCase()}`,
      ),
      by: n.person(r.by),
    })),
  ];
  if (d.payment) {
    list.push({
      at: d.payment.at,
      title: n.say('اترفع إثبات أول دفعة', 'Proof of the first payment uploaded'),
      by: n.person(d.payment.by),
    });
  }
  if (d.confirmed) {
    list.push({
      at: d.confirmed.at,
      title: n.say('تأكيد الاكتمال', 'Completion confirmed'),
      by: n.person(d.confirmed.by),
    });
  }
  if (d.approved) {
    list.push({
      at: d.approved.at,
      title: n.say('اعتماد العمولة', 'Commission approved'),
      by: n.person(d.approved.by),
    });
  }
  if (d.endedBecause && d.endedAt) list.push({ at: d.endedAt, title: n.p(d.endedBecause) });
  return list.sort((a, b) => b.at.localeCompare(a.at));
}

function ConfirmWindow({
  deal: d,
  open,
  onClose,
  onConfirm,
}: {
  deal: Deal;
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const n = useNames();
  const lang = useLang();
  const version = d.versions.at(-1);
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={n.say('تأكيد اكتمال الصفقة', 'Confirm that the deal is complete')}
      description={<Ltr>{d.ref}</Ltr>}
      action={n.say('أكّد الاكتمال', 'Confirm completion')}
      onSubmit={onConfirm}
    >
      <KeyValues
        items={[
          {
            label: n.say('العقد الساري', 'Current contract'),
            value: version ? n.say(`نسخة ${version.no}`, `Version ${version.no}`) : '—',
          },
          {
            label: n.say('القيمة', 'Value'),
            value: <Price piastres={dealValue(d)} monthly={d.op === 'rent'} />,
          },
          {
            label: n.say('أول دفعة', 'First payment'),
            value: d.payment
              ? `${formatDate(d.payment.at, lang, 'short')}${n.join}${n.p(d.payment.how)}`
              : '—',
          },
        ]}
      />
      <p>
        {n.say(
          'بعد التأكيد العمولة بتروح للمالية. اللي بيأكّد مايقدرش يعتمدها.',
          'The commission then goes to finance. Whoever confirms cannot approve it.',
        )}
      </p>
    </FormDialog>
  );
}

function EndWindow({
  deal: d,
  stage,
  open,
  onClose,
}: {
  deal: Deal;
  stage: 'cancelled' | 'not_completed';
  open: boolean;
  onClose: () => void;
}) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const [because, setBecause] = useState('');
  const [tried, setTried] = useState(false);
  const empty = because.trim().length === 0;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={
        stage === 'cancelled'
          ? n.say('إلغاء الصفقة', 'Cancel the deal')
          : n.say('الصفقة لم تكتمل', 'The deal did not complete')
      }
      description={<Ltr>{d.ref}</Ltr>}
      action={
        stage === 'cancelled'
          ? n.say('الغِ الصفقة', 'Cancel the deal')
          : n.say('اقفل الصفقة', 'Close the deal')
      }
      danger
      onSubmit={() => {
        setTried(true);
        if (empty) return;
        run(commands.endDeal(d.ref, stage, [because.trim(), because.trim()], ME));
        onClose();
        toast(
          stage === 'cancelled'
            ? n.say('الصفقة اتلغت', 'The deal is cancelled')
            : n.say('الصفقة اتقفلت', 'The deal is closed'),
        );
      }}
    >
      <p>
        {n.say(
          'الحجز على العقار بيتفك، وسطور العمولة بتتلغي.',
          'The property is released, and the commission lines are cancelled.',
        )}
      </p>
      <TextField
        label={n.say('السبب', 'Reason')}
        value={because}
        onChange={(e) => setBecause(e.target.value)}
        error={tried && empty ? n.say('السبب مطلوب', 'A reason is needed') : undefined}
      />
    </FormDialog>
  );
}
