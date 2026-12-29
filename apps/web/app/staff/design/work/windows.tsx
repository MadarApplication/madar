'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { egyptianMobile, toLatinDigits } from '@madar/contracts';
import {
  Button,
  Checkbox,
  CodeField,
  Dialog,
  Drawer,
  DrawerForm,
  EmptyState,
  formatDate,
  KeyValues,
  Notice,
  PhoneField,
  SelectField,
  StatusTag,
  TextAreaField,
  TextField,
  useLang,
  useToast,
} from '@madar/ui';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { useFieldText } from '../../../i18n/words';
import { MANAGER, SALES } from './cast';
import * as commands from './commands';
import {
  ACTIVITY_KINDS,
  type ActivityKind,
  type OpenStage,
  type PersonKey,
  type Viewing,
  type WorkRequest,
} from './model';
import { activityKind, AREA_KEYS, TYPE_KEYS, useNames } from './names';
import { MEETING_POINTS } from './requests';
import { useWork } from './store';
import { addDays, dayKey, daysFromToday, fromDateField, NOW } from './time';

/** What was asked for on a card, in a list or in a record. One window answers each. */
export type Command =
  | { kind: 'new' }
  | { kind: 'move'; request: string; to: OpenStage }
  /** A call or a note, with the next follow-up. The stage stays. */
  | { kind: 'activity'; request: string }
  | { kind: 'assign'; requests: string[] }
  | { kind: 'ack'; request: string }
  | { kind: 'close'; request: string }
  /** Without a request, the form asks for one. */
  | { kind: 'schedule'; request?: string }
  | { kind: 'reschedule'; viewing: string }
  | { kind: 'cancel-viewing'; viewing: string }
  | { kind: 'attend'; viewing: string };

/** The code that the demo accepts. A real one reaches the client's phone and is never shown. */
export const DEMO_CODE = '246810';

interface WindowProps<Kind extends Command['kind']> {
  command: Extract<Command, { kind: Kind }>;
  open: boolean;
  onClose: () => void;
  me: PersonKey;
}

/** The windows of the inbox and of the viewings. They keep their content while they close. */
export function CommandWindows({
  command,
  onClose,
  me,
}: {
  command: Command | null;
  onClose: () => void;
  me: PersonKey;
}) {
  const [last, setLast] = useState({ command, opened: 0 });
  if (command && command !== last.command) setLast({ command, opened: last.opened + 1 });
  const shown = command ?? last.command;
  if (!shown) return null;
  const props = { open: command !== null, onClose, me };
  // A new key for each opening: the last one's text must not come back.
  const key = last.opened;
  switch (shown.kind) {
    case 'new':
      return <NewRequestWindow key={key} command={shown} {...props} />;
    case 'move':
      return <MoveWindow key={key} command={shown} {...props} />;
    case 'activity':
      return <ActivityWindow key={key} command={shown} {...props} />;
    case 'assign':
      return <AssignWindow key={key} command={shown} {...props} />;
    case 'ack':
      return <AckWindow key={key} command={shown} {...props} />;
    case 'close':
      return <CloseWindow key={key} command={shown} {...props} />;
    case 'schedule':
      return <ScheduleWindow key={key} command={shown} {...props} />;
    case 'reschedule':
      return <RescheduleWindow key={key} command={shown} {...props} />;
    case 'cancel-viewing':
      return <CancelViewingWindow key={key} command={shown} {...props} />;
    case 'attend':
      return <AttendWindow key={key} command={shown} {...props} />;
  }
}

/** A question with one or two fields, and the button that answers it. */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  action,
  danger = false,
  onSubmit,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  action: string;
  danger?: boolean;
  onSubmit: () => void;
  children?: ReactNode;
}) {
  const { say } = useNames();
  const id = useId();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={title}
      description={description}
      footer={
        <>
          <Button type="submit" form={id} variant={danger ? 'danger' : 'primary'}>
            {action}
          </Button>
          <Button onClick={onClose}>{say('رجوع', 'Back')}</Button>
        </>
      }
    >
      <form
        id={id}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {children}
      </form>
    </Dialog>
  );
}

const useRequest = (ref: string | undefined) => useWork().work.requests.find((r) => r.ref === ref);

function useVisit(ref: string) {
  const { work } = useWork();
  const viewing = work.viewings.find((v) => v.ref === ref);
  return {
    viewing,
    request: work.requests.find((r) => r.ref === viewing?.request),
    property: work.properties.find((p) => p.ref === viewing?.property),
  };
}

/** What happened and when to come back to it. Every step of a request asks for both. */
function useNote(label: string) {
  const n = useNames();
  const [note, setNote] = useState('');
  const [followUp, setFollowUp] = useState(dayKey(addDays(NOW, 2)));
  const [tried, setTried] = useState(false);
  const noNote = note.trim().length === 0;
  const past = !followUp || daysFromToday(fromDateField(followUp)) < 0;
  return {
    /** The two answers, or null after marking what is missing. */
    read: () => {
      setTried(true);
      return noNote || past ? null : { note: note.trim(), followUp: fromDateField(followUp) };
    },
    fields: (
      <>
        <TextAreaField
          label={label}
          hint={n.say('بتتسجل في سجل الطلب باسمك.', 'Kept in the request’s log, with your name.')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          error={tried && noNote ? n.say('اكتب اللي حصل', 'Write what happened') : undefined}
        />
        <TextField
          type="date"
          label={n.say('المتابعة الجاية', 'Next follow-up')}
          min={dayKey(NOW)}
          value={followUp}
          onChange={(e) => setFollowUp(e.target.value)}
          error={
            tried && past ? n.say('اختار يوم من النهارده', 'Choose today or later') : undefined
          }
        />
      </>
    ),
  };
}

function MoveWindow({ command, open, onClose, me }: WindowProps<'move'>) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const request = useRequest(command.request);
  const { fields, read } = useNote(
    command.to === 'contacted' ? n.say('قال إيه؟', 'What did they say?') : n.say('ملاحظة', 'Note'),
  );
  if (!request) return null;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={n.say(`نقل لـ«${n.stage(command.to)}»`, `Move to “${n.stage(command.to)}”`)}
      description={n.p(request.activity)}
      action={n.say('انقل الطلب', 'Move the request')}
      onSubmit={() => {
        const answers = read();
        if (!answers) return;
        run(commands.moveTo(request.ref, command.to, { ...answers, by: me }));
        onClose();
        toast(
          n.say(
            `${n.p(request.activity)}: ${n.stage(command.to)}`,
            `${n.p(request.activity)}: ${n.stage(command.to)}`,
          ),
        );
      }}
    >
      {fields}
    </FormDialog>
  );
}

function ActivityWindow({ command, open, onClose, me }: WindowProps<'activity'>) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const request = useRequest(command.request);
  const [kind, setKind] = useState<ActivityKind>('call');
  const { fields, read } = useNote(n.say('حصل إيه؟', 'What happened?'));
  if (!request) return null;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={n.say('تسجيل مكالمة أو ملاحظة', 'Log a call or a note')}
      description={n.p(request.activity)}
      action={n.say('سجّل', 'Save')}
      onSubmit={() => {
        const answers = read();
        if (!answers) return;
        const kindName = activityKind(kind);
        run(commands.recordActivity(request.ref, { ...answers, kind, kindName, by: me }));
        onClose();
        const due = n.due(answers.followUp);
        toast(
          n.say(`اتسجلت. المتابعة الجاية: ${due}`, `Saved. Next follow-up: ${due.toLowerCase()}`),
        );
      }}
    >
      <SelectField
        label={n.say('النوع', 'Kind')}
        value={kind}
        onChange={(e) => setKind(e.target.value as ActivityKind)}
        options={ACTIVITY_KINDS.map((k) => ({ value: k, label: n.p(activityKind(k)) }))}
      />
      {fields}
    </FormDialog>
  );
}

function AssignWindow({ command, open, onClose, me }: WindowProps<'assign'>) {
  const n = useNames();
  const { work, run } = useWork();
  const toast = useToast();
  const chosen = work.requests.filter((r) => command.requests.includes(r.ref));
  // Sales people work in their own areas only. The manager works in all of them.
  const people = [
    ...SALES.ramadan,
    ...SALES.fifth,
    ...SALES.nasr.filter((k) => !SALES.fifth.includes(k)),
  ].filter((k) => chosen.every((r) => SALES[r.area].includes(k)));
  const options = [...people, MANAGER];
  const [to, setTo] = useState<PersonKey>(options[0]!);
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={
        chosen.length === 1
          ? n.say('تسليم الطلب', 'Hand over the request')
          : n.say(`تسليم ${chosen.length} طلبات`, `Hand over ${chosen.length} requests`)
      }
      description={chosen.length === 1 ? n.p(chosen[0]!.activity) : undefined}
      action={n.say('سلّم', 'Hand over')}
      onSubmit={() => {
        run(commands.assign(command.requests, to, [n.person(to), n.person(to)], me));
        onClose();
        toast(n.say(`اتسلّم لـ${n.person(to)}`, `Handed to ${n.person(to)}`));
      }}
    >
      <SelectField
        label={n.say('المسؤول الجديد', 'New person in charge')}
        hint={
          people.length === 0
            ? n.say(
                'الطلبات من مناطق مختلفة، ومفيش موظف مبيعات واحد بيغطيها كلها.',
                'These are from different areas, and no one in sales covers them all.',
              )
            : n.say('مبيعات المنطقة، ومدير المبيعات.', 'Sales in this area, and the sales manager.')
        }
        value={to}
        onChange={(e) => setTo(e.target.value as PersonKey)}
        options={options.map((k) => ({ value: k, label: n.person(k) }))}
      />
    </FormDialog>
  );
}

function CloseWindow({ command, open, onClose, me }: WindowProps<'close'>) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const request = useRequest(command.request);
  const [because, setBecause] = useState('');
  const [tried, setTried] = useState(false);
  if (!request) return null;
  const empty = because.trim().length === 0;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={n.say('قفل الطلب من غير صفقة', 'Close without a deal')}
      description={n.p(request.activity)}
      action={n.say('اقفل الطلب', 'Close the request')}
      danger
      onSubmit={() => {
        setTried(true);
        if (empty) return;
        run(commands.closeRequest(request.ref, [because.trim(), because.trim()], me));
        onClose();
        toast(n.say('الطلب اتقفل', 'The request is closed'));
      }}
    >
      <p>
        {n.say(
          'هيخرج من المراحل ويفضل في الجدول بسببه.',
          'It leaves the stages and stays in the table with its reason.',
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

/** BR-16: three ways to complete it, and the client sees the same terms again (BR-50). */
function AckWindow({ command, open, onClose, me }: WindowProps<'ack'>) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const request = useRequest(command.request);
  const ways = [
    { value: 'whatsapp', label: n.say('رد العميل على واتساب', 'The client’s WhatsApp reply') },
    { value: 'code', label: n.say('كود على موبايل المنسق', 'A code on the coordinator’s phone') },
    { value: 'paper', label: n.say('توقيع على ورق', 'A signature on paper') },
  ];
  const [way, setWay] = useState('whatsapp');
  const [shown, setShown] = useState(false);
  const [tried, setTried] = useState(false);
  if (!request) return null;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={n.say('استكمال الإقرار', 'Complete the acknowledgment')}
      description={`${n.p(request.client)}${n.join}${n.p(request.activity)}`}
      action={n.say('سجّل الإقرار', 'Record it')}
      onSubmit={() => {
        setTried(true);
        if (!shown) return;
        const label = ways.find((w) => w.value === way)!.label;
        run(commands.completeAck(request.ref, [label, label], me));
        onClose();
        toast(
          n.say(
            'الإقرار اكتمل، والحماية بقت سارية',
            'Acknowledged. The protection is now in force',
          ),
        );
      }}
    >
      <SelectField
        label={n.say('العميل أكّد إزاي؟', 'How did the client confirm?')}
        hint={n.say('الدليل بيترفع مع التسجيل.', 'The proof is attached to the record.')}
        value={way}
        onChange={(e) => setWay(e.target.value)}
        options={ways}
      />
      <Checkbox
        label={n.say(
          'العميل شاف النسبة وأساسها ومين بيدفع وإمتى، قبل ما يأكّد.',
          'The client saw the rate, what it is based on, who pays and when, before confirming.',
        )}
        checked={shown}
        onChange={(e) => setShown(e.target.checked)}
        error={
          tried && !shown
            ? n.say('الإقرار مايتسجلش من غيرها', 'It cannot be recorded without this')
            : undefined
        }
      />
    </FormDialog>
  );
}

const text = (say: string) => z.string().trim().min(1, say);
const amount = (say: string) =>
  z
    .string()
    .transform((v) => Number(toLatinDigits(v).replace(/[,\s٬]/g, '')))
    .refine((v) => Number.isSafeInteger(v) && v > 0, say);

function NewRequestWindow({ open, onClose, me }: WindowProps<'new'>) {
  const { say } = useNames();
  return (
    <Drawer
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={say('طلب جديد', 'New request')}
      description={say('من تليفون أو واتساب أو مقابلة', 'From a call, WhatsApp or a meeting')}
    >
      <NewRequestForm onClose={onClose} me={me} />
    </Drawer>
  );
}

function NewRequestForm({ onClose, me }: { onClose: () => void; me: PersonKey }) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const fieldText = useFieldText();
  const form = useForm({
    resolver: zodResolver(
      z.object({
        client: text(n.say('اكتب اسم العميل', 'Write the client’s name')),
        phone: egyptianMobile,
        source: z.enum(['phone', 'whatsapp', 'advert', 'referral']),
        activity: text(n.say('اكتب نشاط العميل', 'Write what the client does')),
        op: z.enum(['rent', 'sale']),
        type: z.enum(['factory', 'warehouse', 'industrial-land', 'shop', 'showroom', 'mall-unit']),
        area: z.enum(AREA_KEYS),
        size: amount(n.say('اكتب المساحة بالأرقام', 'Write the size in figures')),
        budget: amount(n.say('اكتب الميزانية بالأرقام', 'Write the budget in figures')),
        // BR-64: no number is kept before its owner agrees.
        consent: z.literal(true, {
          error: n.say(
            'من غير موافقته مانقدرش نحفظ رقمه',
            'Without their consent the number cannot be kept',
          ),
        }),
      }),
    ),
    defaultValues: {
      client: '',
      phone: '',
      source: 'phone' as const,
      activity: '',
      op: 'rent' as const,
      type: 'warehouse' as const,
      area: 'ramadan' as const,
      size: '',
      budget: '',
      consent: false as unknown as true,
    },
  });
  const { errors, isDirty } = form.formState;
  const [area, op] = useWatch({ control: form.control, name: ['area', 'op'] });
  const rent = op === 'rent';
  const person = SALES[area][0]!;
  return (
    <DrawerForm
      dirty={isDirty}
      onSubmit={(e) =>
        void form.handleSubmit(({ consent: _given, budget, ...values }) => {
          run(
            commands.addRequest({ ...values, budget: String(budget * 100), assignee: person }, me),
          );
          onClose();
          toast(
            n.say(
              `الطلب اتسجل واتسلّم لـ${n.person(person)}`,
              `Saved, and handed to ${n.person(person)}`,
            ),
          );
        })(e)
      }
      footer={
        <Button type="submit" variant="primary">
          {n.say('سجّل الطلب', 'Save the request')}
        </Button>
      }
    >
      <TextField
        label={n.say('اسم العميل', 'Client’s name')}
        autoComplete="off"
        error={errors.client?.message}
        {...form.register('client')}
      />
      <PhoneField
        label={n.say('رقم الموبايل', 'Mobile number')}
        autoComplete="off"
        error={fieldText(errors.phone?.message)}
        {...form.register('phone')}
      />
      <TextField
        label={n.say('نشاط العميل', 'What the client does')}
        hint={n.say(
          'المالك بيعرف النشاط بس، من غير اسم العميل.',
          'The owner is told this, and never the client’s name.',
        )}
        autoComplete="off"
        error={errors.activity?.message}
        {...form.register('activity')}
      />
      <SelectField
        label={n.say('وصل منين', 'How it came')}
        options={(['phone', 'whatsapp', 'advert', 'referral'] as const).map((s) => ({
          value: s,
          label: n.source(s),
        }))}
        {...form.register('source')}
      />
      <div className="grid grid-cols-2 gap-4">
        <SelectField
          label={n.say('عايز', 'Wants')}
          options={(['rent', 'sale'] as const).map((op) => ({ value: op, label: n.wants(op) }))}
          {...form.register('op')}
        />
        <SelectField
          label={n.say('النوع', 'Type')}
          options={TYPE_KEYS.map((t) => ({ value: t, label: n.type(t) }))}
          {...form.register('type')}
        />
      </div>
      <SelectField
        label={n.say('المنطقة', 'Area')}
        hint={n.say(
          `هيتسلّم لـ${n.person(person)}، وتقدر تغيّره بعد كده.`,
          `It goes to ${n.person(person)}. You can change that later.`,
        )}
        options={AREA_KEYS.map((a) => ({ value: a, label: n.area(a) }))}
        {...form.register('area')}
      />
      <div className="grid grid-cols-2 items-start gap-4">
        <TextField
          label={n.say('المساحة بالمتر', 'Size in m²')}
          inputMode="numeric"
          autoComplete="off"
          error={errors.size?.message}
          {...form.register('size')}
        />
        <TextField
          label={
            rent
              ? n.say('الميزانية في الشهر، ج.م', 'Budget a month, EGP')
              : n.say('الميزانية، ج.م', 'Budget, EGP')
          }
          inputMode="numeric"
          autoComplete="off"
          error={errors.budget?.message}
          {...form.register('budget')}
        />
      </div>
      <Checkbox
        label={n.say(
          'العميل وافق إننا نحفظ رقمه ونكلّمه بخصوص الطلب ده.',
          'The client agreed that we keep this number and call about this request.',
        )}
        error={errors.consent?.message}
        {...form.register('consent')}
      />
    </DrawerForm>
  );
}

function ScheduleWindow({ command, open, onClose, me }: WindowProps<'schedule'>) {
  const { say } = useNames();
  return (
    <Drawer
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={say('تحديد معاينة', 'Set a viewing')}
    >
      <ScheduleForm request={command.request} onClose={onClose} me={me} />
    </Drawer>
  );
}

function ScheduleForm({
  request: given,
  onClose,
  me,
}: {
  request: string | undefined;
  onClose: () => void;
  me: PersonKey;
}) {
  const n = useNames();
  const { work, run } = useWork();
  const toast = useToast();
  const lang = useLang();
  const ready = work.requests.filter((r) => r.stage === 'qualified' && r.assignee);
  const [chosen, setChosen] = useState(given ?? ready[0]?.ref);
  const request = work.requests.find((r) => r.ref === chosen);
  const form = useForm({
    resolver: zodResolver(
      z.object({
        property: text(n.say('اختار العقار', 'Choose the property')),
        day: text(n.say('اختار اليوم', 'Choose the day')).refine(
          (v) => daysFromToday(fromDateField(v)) >= 0,
          n.say('اليوم ده عدّى', 'That day has passed'),
        ),
        time: text(n.say('اختار الساعة', 'Choose the time')),
        meet: z.string(),
      }),
    ),
    defaultValues: {
      property: request?.property ?? '',
      day: dayKey(addDays(NOW, 1)),
      time: '12:00',
      meet: '0',
    },
  });
  const { errors, isDirty } = form.formState;
  if (!request) {
    return (
      <EmptyState title={n.say('مفيش طلب مستني معاينة', 'No request is waiting for a viewing')}>
        {n.say(
          'الطلب بيتأهل الأول، وبعدها تتحدد المعاينة.',
          'A request is qualified first, and then its viewing is set.',
        )}
      </EmptyState>
    );
  }
  // The acknowledgment and the protection belong to one listing, so its request keeps it.
  const own = request.property;
  const fits = work.properties.filter(
    (p) =>
      p.listing === 'published' &&
      (own ? p.ref === own : p.area === request.area && p.type === request.type),
  );
  const points = MEETING_POINTS[request.area];
  return (
    <DrawerForm
      dirty={isDirty}
      onSubmit={(e) =>
        void form.handleSubmit((values) => {
          const when = fromDateField(values.day, values.time);
          run(
            commands.schedule(request.ref, {
              property: values.property,
              at: when,
              meet: points[Number(values.meet)] ?? points[0]!,
              person: request.assignee ?? me,
              by: me,
            }),
          );
          onClose();
          const whenText = `${formatDate(when, lang, 'day')}${n.join}${formatDate(when, lang, 'clock')}`;
          toast(n.say(`المعاينة اتحددت: ${whenText}`, `The viewing is set: ${whenText}`));
        })(e)
      }
      footer={
        <Button type="submit" variant="primary" disabled={fits.length === 0}>
          {n.say('حدد المعاينة', 'Set the viewing')}
        </Button>
      }
    >
      {given ? (
        <RequestLine request={request} />
      ) : (
        <SelectField
          label={n.say('الطلب', 'Request')}
          hint={n.say('المؤهلين اللي لسه من غير معاينة.', 'Qualified, and without a viewing yet.')}
          value={chosen}
          onChange={(e) => {
            const next = work.requests.find((r) => r.ref === e.target.value);
            setChosen(e.target.value);
            form.setValue('property', next?.property ?? '');
          }}
          options={ready.map((r) => ({
            value: r.ref,
            label: `${n.p(r.activity)}${n.join}${n.area(r.area)}`,
          }))}
        />
      )}
      <SelectField
        label={n.say('العقار', 'Property')}
        hint={
          own
            ? n.say(
                'الطلب والإقرار على العقار ده. عقار تاني يبقى طلب جديد.',
                'The request and its ACK are for this one. Another property is a new request.',
              )
            : n.say(
                'المنشور في نفس المنطقة ونفس النوع.',
                'Published ones of the same type and area.',
              )
        }
        options={[
          ...(own ? [] : [{ value: '', label: n.say('اختار', 'Choose') }]),
          ...fits.map((p) => ({ value: p.ref, label: `${n.p(p.name)}${n.join}${n.size(p.size)}` })),
        ]}
        error={errors.property?.message}
        {...form.register('property')}
      />
      {fits.length === 0 && (
        <Notice
          tone="neutral"
          title={
            own
              ? n.say('العقار مش منشور دلوقتي', 'The property is not published now')
              : n.say('مفيش عقار منشور مناسب', 'Nothing published fits')
          }
        >
          {own
            ? n.say(
                'المعاينة بتتحدد لما العقار يرجع للموقع.',
                'A viewing can be set when it is back on the site.',
              )
            : n.say(
                'سيب الطلب في «مؤهل» لحد ما عقار مناسب يتنشر.',
                'Leave the request in “Qualified” until one is published.',
              )}
        </Notice>
      )}
      <div className="grid grid-cols-2 items-start gap-4">
        <TextField
          type="date"
          label={n.say('اليوم', 'Day')}
          min={dayKey(NOW)}
          error={errors.day?.message}
          {...form.register('day')}
        />
        <TextField
          type="time"
          label={n.say('الساعة', 'Time')}
          error={errors.time?.message}
          {...form.register('time')}
        />
      </div>
      <SelectField
        label={n.say('نقطة المقابلة', 'Meeting point')}
        hint={n.say(
          'مكان عام. عنوان العقار مش بيتبعت للعميل.',
          'A public place. The property’s address is not sent to the client.',
        )}
        options={points.map((point, i) => ({ value: String(i), label: n.p(point) }))}
        {...form.register('meet')}
      />
      <div className="rounded-control bg-sunken px-3.5 py-3">
        <p className="font-medium">{n.say('بعد ما تحدد', 'What happens then')}</p>
        <ul className="list-disc ps-4.5 text-caption text-muted">
          <li>
            {n.say(
              'العميل يوصله الميعاد ونقطة المقابلة.',
              'The client gets the time and the meeting point.',
            )}
          </li>
          <li>
            {n.say(
              'المالك يوصله الميعاد ونشاط العميل بس.',
              'The owner gets the time and what the client does, and nothing more.',
            )}
          </li>
          {request.ack !== 'complete' && (
            <li>
              {n.say(
                'الإقرار لسه مطلوب من العميل. الحضور مايتسجلش من غيره.',
                'The client still has to acknowledge. Attendance stays locked until then.',
              )}
            </li>
          )}
        </ul>
      </div>
    </DrawerForm>
  );
}

function RequestLine({ request }: { request: WorkRequest }) {
  const n = useNames();
  const ack = n.ack(request.ack);
  return (
    <div className="flex items-center justify-between gap-3 rounded-control border border-line px-3.5 py-2.5">
      <div>
        <p className="font-medium">{n.p(request.activity)}</p>
        <p className="text-caption text-muted">
          {[n.type(request.type), n.size(request.size), n.area(request.area)].join(n.join)}
        </p>
      </div>
      <StatusTag tone={ack.tone}>{ack.label}</StatusTag>
    </div>
  );
}

function RescheduleWindow({ command, open, onClose, me }: WindowProps<'reschedule'>) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const { viewing, request } = useVisit(command.viewing);
  const [day, setDay] = useState(() => dayKey(addDays(NOW, 1)));
  const [time, setTime] = useState('12:00');
  const [tried, setTried] = useState(false);
  if (!viewing || !request) return null;
  const past = !day || !time || fromDateField(day, time) < NOW;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={n.say('ميعاد جديد للمعاينة', 'A new time for the viewing')}
      description={n.p(request.activity)}
      action={n.say('غيّر الميعاد', 'Change the time')}
      onSubmit={() => {
        setTried(true);
        if (past) return;
        run(commands.reschedule(viewing.ref, fromDateField(day, time), me));
        onClose();
        toast(n.say('الميعاد اتغيّر', 'The time is changed'));
      }}
    >
      <div className="grid grid-cols-2 items-start gap-4">
        <TextField
          type="date"
          label={n.say('اليوم', 'Day')}
          min={dayKey(NOW)}
          value={day}
          onChange={(e) => setDay(e.target.value)}
          error={tried && past ? n.say('اختار ميعاد جاي', 'Choose a time to come') : undefined}
        />
        <TextField
          type="time"
          label={n.say('الساعة', 'Time')}
          value={time}
          onChange={(e) => setTime(e.target.value)}
        />
      </div>
      <p className="text-caption text-muted">
        {n.say('العميل والمالك هيوصلهم الميعاد الجديد.', 'The client and the owner are both told.')}
      </p>
    </FormDialog>
  );
}

function CancelViewingWindow({ command, open, onClose, me }: WindowProps<'cancel-viewing'>) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const { viewing, request } = useVisit(command.viewing);
  const [because, setBecause] = useState('');
  const [tried, setTried] = useState(false);
  if (!viewing || !request) return null;
  const empty = because.trim().length === 0;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={n.say('إلغاء المعاينة', 'Cancel the viewing')}
      description={n.p(request.activity)}
      action={n.say('الغِ المعاينة', 'Cancel the viewing')}
      danger
      onSubmit={() => {
        setTried(true);
        if (empty) return;
        run(commands.cancelViewing(viewing.ref, [because.trim(), because.trim()], me));
        onClose();
        toast(n.say('المعاينة اتلغت', 'The viewing is cancelled'));
      }}
    >
      <p>
        {n.say(
          'الطلب هيرجع «مؤهل»، وتقدر تحدد معاينة تانية بعدين.',
          'The request goes back to “Qualified”. Another viewing can be set later.',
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

/** Made for one hand, on site: who, where, and one large field (BR-17, BR-18). */
function AttendWindow({ command, open, onClose, me }: WindowProps<'attend'>) {
  const n = useNames();
  const lang = useLang();
  const { run } = useWork();
  const toast = useToast();
  const { viewing, request, property } = useVisit(command.viewing);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState<string>();
  if (!viewing || !request || !property) return null;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={n.say('تسجيل الحضور', 'Record attendance')}
      description={n.p(property.name)}
      action={n.say('سجّل الحضور', 'Record attendance')}
      onSubmit={() => {
        const digits = toLatinDigits(code).replace(/\s/g, '');
        if (digits.length !== 6) {
          setWrong(n.say('الكود 6 أرقام', 'The code has 6 digits'));
        } else if (digits !== DEMO_CODE) {
          setWrong(
            n.say(
              'الكود مش مظبوط. اطلبه من العميل تاني.',
              'That code is not right. Ask the client again.',
            ),
          );
        } else {
          run(commands.recordAttendance(viewing.ref, me));
          onClose();
          toast(
            n.say(
              'الحضور اتسجل، والطلب بقى «تمت المعاينة»',
              'Attendance recorded. The request is now “Viewed”',
            ),
          );
        }
      }}
    >
      <KeyValues
        items={[
          { label: n.say('العميل', 'Client'), value: n.p(request.client) },
          { label: n.say('الميعاد', 'Time'), value: formatDate(viewing.at, lang, 'clock') },
        ]}
      />
      <CodeField
        label={n.say('كود الحضور', 'Attendance code')}
        hint={n.say(
          'العميل بيقوله لك في الموقع. الكود على موبايله هو بس.',
          'The client tells you on site. Only their phone has it.',
        )}
        value={code}
        onChange={(e) => {
          setCode(e.target.value);
          setWrong(undefined);
        }}
        error={wrong}
      />
      <p className="text-caption text-muted">
        {n.say(`التجربة دي بتقبل الكود ${DEMO_CODE}.`, `This demo accepts the code ${DEMO_CODE}.`)}
      </p>
    </FormDialog>
  );
}

/** The viewing that a request is waiting for. */
export const plannedFor = (viewings: Viewing[], request: string) =>
  viewings.find((v) => v.request === request && v.state === 'scheduled');
