'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  assignees,
  changeStaffPhoneRequest,
  createStaffRequest,
  handedOver,
  reopenStaffRequest,
  STAFF_ROLES,
  staffChanged,
  type StaffMember,
  type StaffRole,
  updateStaffRequest,
} from '@madar/contracts';
import {
  ActionList,
  ActionRow,
  Avatar,
  Button,
  CheckboxGroup,
  type Choice,
  DateText,
  Dialog,
  Drawer,
  DrawerForm,
  KeyValues,
  Ltr,
  PhoneField,
  SelectField,
  SidePanel,
  StatusTag,
  TextField,
  TwoPersonGate,
  useToast,
} from '@madar/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CircleSlash,
  type LucideIcon,
  PencilLine,
  Smartphone,
  SmartphoneNfc,
  UserCheck,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { type FieldErrors, useForm, type UseFormRegisterReturn } from 'react-hook-form';
import { useFieldText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { Failure, SaveButton } from './form-parts';
import {
  type Area,
  localPhone,
  stateOf,
  useNameOfArea,
  usePlaces,
  useRoleNames,
} from './staff-view';

/** Resolves once the list shows the change, so that a window closes over the new state. */
type Done = (message: string) => Promise<unknown>;

export function StateTag({ member }: { member: StaffMember }) {
  const { staff } = useWords();
  switch (stateOf(member)) {
    case 'working':
      return <StatusTag tone="success">{staff.appWorks}</StatusTag>;
    case 'waiting':
      return <StatusTag tone="warning">{staff.appWaiting}</StatusTag>;
    case 'former':
      return <StatusTag tone="neutral">{staff.former}</StatusTag>;
  }
}

/** Keeps the last value while the window that shows it is closing. */
function useLast<T>(value: T | undefined): T | undefined {
  const [last, setLast] = useState(value);
  if (value !== undefined && value !== last) setLast(value);
  return value ?? last;
}

type Task = 'edit' | 'phone' | 'reopen';

interface RecordProps {
  areas: Area[];
  onDone: Done;
  /** Someone else changed this person first: show the new data instead of saving over it. */
  onStale: () => unknown;
}

/** Reading happens beside the list, writing in a drawer, and ending something in a dialog. */
export function StaffRecord({
  member: chosen,
  onClose,
  ...rest
}: RecordProps & { member: StaffMember | undefined; onClose: () => void }) {
  const words = useWords().staff;
  const [task, setTask] = useState<Task | null>(null);
  const member = useLast(chosen);
  if (!member) return null;
  const finish: Done = async (message) => {
    await rest.onDone(message);
    setTask(null);
  };
  const titles = { edit: words.edit, phone: words.move, reopen: words.backTitle(member.name) };
  const Form = { edit: EditForm, phone: PhoneForm, reopen: ReopenForm };
  return (
    <SidePanel
      open={chosen !== undefined}
      id={member.id}
      title={words.file(member.name)}
      subtitle={<Ltr>{member.refNo}</Ltr>}
      mark={<Avatar name={member.name} />}
      onClose={onClose}
      returnTo={() => document.querySelector<HTMLElement>(`[data-row="${member.id}"]`)}
    >
      <Reading member={member} go={setTask} {...rest} />
      {(['edit', 'phone', 'reopen'] as const).map((kind) => {
        const Fields = Form[kind];
        return (
          <Drawer
            key={kind}
            open={task === kind}
            onOpenChange={(open) => !open && setTask(null)}
            title={titles[kind]}
            {...(kind !== 'reopen' && { description: member.name })}
          >
            {/* A newer version starts again, so nobody saves over what they have not seen. */}
            <Fields key={member.version} member={member} {...rest} onDone={finish} />
          </Drawer>
        );
      })}
    </SidePanel>
  );
}

function Reading({
  member,
  areas,
  onDone,
  go,
}: Omit<RecordProps, 'onStale'> & { member: StaffMember; go: (task: Task) => void }) {
  const { staff: words, roles, duties } = useWords();
  const places = usePlaces(areas);
  return (
    <>
      <KeyValues
        items={[
          { label: words.phone, value: <Ltr>{localPhone(member.phone)}</Ltr> },
          { label: words.areas, value: places(member.roles, member.areas) },
          { label: words.app, value: <StateTag member={member} /> },
          ...(member.deactivatedAt
            ? [{ label: words.stopped, value: <DateText value={member.deactivatedAt} /> }]
            : []),
        ]}
      />
      <h3 className="border-t border-line pt-3 text-caption text-muted">
        {member.active ? words.does : words.did}
      </h3>
      <ul className="flex flex-col gap-2 pb-3">
        {member.roles.map((r) => (
          <li key={r}>
            <p className="font-medium">{roles[r]}</p>
            <p className="text-caption text-muted">{duties[r]}</p>
          </li>
        ))}
        {!member.active && <li className="text-caption text-muted">{words.kept}</li>}
      </ul>
      <TwoPersonGate blockedBecause={member.isSelf ? words.ownBlocked : null} whoCan={words.ownWho}>
        <div className="-mx-4.5 -mb-4.5 border-t border-line">
          <ActionList aria-label={words.change}>
            {member.active ? (
              <>
                <li>
                  <ActionRow
                    icon={PencilLine}
                    title={words.edit}
                    text={words.editText}
                    onClick={() => go('edit')}
                  />
                </li>
                <li>
                  <ActionRow
                    icon={Smartphone}
                    title={words.move}
                    text={words.moveText}
                    onClick={() => go('phone')}
                  />
                </li>
                <Consequence
                  icon={SmartphoneNfc}
                  title={words.reset}
                  text={words.resetText}
                  question={words.resetAsk(member.name)}
                  button={words.resetDo}
                  path={`/staff/${member.id}/authenticator/reset`}
                  onDone={() => onDone(words.resetDone(member.name))}
                >
                  {words.resetWarn}
                </Consequence>
                <Consequence
                  danger
                  icon={CircleSlash}
                  title={words.leave}
                  text={words.leaveText}
                  question={words.leaveAsk(member.name)}
                  button={words.leaveDo}
                  path={`/staff/${member.id}/deactivate`}
                  onDone={() => onDone(words.left(member.name))}
                >
                  {words.leaveWarn}
                </Consequence>
              </>
            ) : (
              <li>
                <ActionRow
                  icon={UserCheck}
                  title={words.back}
                  text={words.backText}
                  onClick={() => go('reopen')}
                />
              </li>
            )}
          </ActionList>
        </div>
      </TwoPersonGate>
    </>
  );
}

/** An act that ends something at once. The dialog says what will happen before it does. */
function Consequence(props: {
  icon: LucideIcon;
  title: string;
  text: string;
  button: string;
  question: string;
  path: string;
  danger?: boolean;
  onDone: () => Promise<unknown>;
  children: ReactNode;
}) {
  const words = useWords().staff;
  const [open, setOpen] = useState(false);
  const run = useMutation({
    mutationFn: () => api('POST', props.path, staffChanged),
    onSuccess: async () => {
      await props.onDone();
      setOpen(false);
    },
  });
  return (
    <li>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) run.reset();
        }}
        trigger={
          <ActionRow
            icon={props.icon}
            title={props.title}
            text={props.text}
            {...(props.danger && { danger: true })}
          />
        }
        title={props.question}
        footer={
          <>
            <Button
              variant={props.danger ? 'danger' : 'primary'}
              loading={run.isPending}
              onClick={() => run.mutate()}
            >
              {props.button}
            </Button>
            <Button onClick={() => setOpen(false)}>{words.cancel}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p>{props.children}</p>
          <Failure error={run.error} />
          {run.error instanceof ApiFailure && run.error.code === 'STAFF_HAS_OPEN_WORK' && (
            <HandOver from={props.path.split('/')[2]!} onDone={() => run.reset()} />
          )}
        </div>
      </Dialog>
    </li>
  );
}

/** Gives the open requests to someone else, after which the account can be stopped. */
function HandOver({ from, onDone }: { from: string; onDone: () => void }) {
  const { inbox: words } = useWords();
  const toast = useToast();
  const people = useQuery({
    queryKey: ['assignees'],
    queryFn: () => api('GET', '/lead-assignees', assignees),
  });
  const [to, setTo] = useState('');
  const options = (people.data?.people ?? []).filter((p) => p.id !== from);
  const move = useMutation({
    mutationFn: () => api('POST', `/staff/${from}/hand-over`, handedOver, { to }),
    onSuccess: ({ moved, deals }) => {
      toast(words.moved(moved, deals));
      onDone();
    },
  });
  return (
    <div className="flex flex-col gap-3">
      <SelectField
        label={words.handOverTo}
        value={to}
        onChange={(e) => setTo(e.target.value)}
        options={[
          { value: '', label: words.choose },
          ...options.map((p) => ({ value: p.id, label: p.name })),
        ]}
      />
      <div>
        <Button size="sm" disabled={!to} loading={move.isPending} onClick={() => move.mutate()}>
          {words.handOver}
        </Button>
      </div>
      <Failure error={move.error} />
    </div>
  );
}

/** The two questions every form about a person asks. */
function Access({
  areas,
  kept = [],
  errors,
  register,
}: {
  areas: Area[];
  /** Areas the person already has, which may have been switched off since. */
  kept?: StaffMember['areas'];
  errors: FieldErrors<{ roles: StaffRole[]; areaIds: string[] }>;
  register: (name: 'roles' | 'areaIds') => UseFormRegisterReturn;
}) {
  const { staff: words, roles, duties } = useWords();
  const fieldText = useFieldText();
  const nameOf = useNameOfArea(areas);
  const closed = kept.filter((k) => !areas.some((a) => a.id === k.id));
  return (
    <>
      <CheckboxGroup
        label={words.role}
        options={STAFF_ROLES.map((value): Choice => ({
          value,
          label: roles[value],
          hint: duties[value],
        }))}
        error={fieldText(errors.roles?.message)}
        {...register('roles')}
      />
      <CheckboxGroup
        label={words.areas}
        hint={words.areasHint}
        options={[...areas, ...closed].map((a) => ({ value: a.id, label: nameOf(a) }))}
        error={fieldText(errors.areaIds?.message)}
        {...register('areaIds')}
      />
    </>
  );
}

export function AddStaff({
  open,
  onOpenChange,
  areas,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  areas: Area[];
  onDone: Done;
}) {
  const words = useWords().staff;
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={words.add}>
      <AddForm
        areas={areas}
        onDone={async (message) => {
          await onDone(message);
          onOpenChange(false);
        }}
      />
    </Drawer>
  );
}

function AddForm({ areas, onDone }: { areas: Area[]; onDone: Done }) {
  const words = useWords().staff;
  const fieldText = useFieldText();
  const form = useForm({
    resolver: zodResolver(createStaffRequest),
    defaultValues: { phone: '', name: '', roles: [], areaIds: [] },
  });
  const { errors, isDirty } = form.formState;
  const create = useMutation({
    mutationFn: (body: unknown) => api('POST', '/staff', staffChanged, body),
    onSuccess: () => onDone(words.added(form.getValues('name'))),
  });
  return (
    <DrawerForm
      dirty={isDirty}
      onSubmit={(e) => void form.handleSubmit((v) => create.mutate(v))(e)}
      footer={
        <Button type="submit" variant="primary" loading={create.isPending}>
          {words.addDo}
        </Button>
      }
    >
      <TextField
        label={words.name}
        hint={words.nameHint}
        autoComplete="off"
        error={fieldText(errors.name?.message)}
        {...form.register('name')}
      />
      <PhoneField
        label={words.phone}
        hint={words.phoneHint}
        autoComplete="off"
        error={fieldText(errors.phone?.message)}
        {...form.register('phone')}
      />
      <Access areas={areas} errors={errors} register={form.register} />
      <Failure error={create.error} />
    </DrawerForm>
  );
}

type FormProps = RecordProps & { member: StaffMember };

function EditForm({ member, areas, onDone, onStale }: FormProps) {
  const words = useWords().staff;
  const fieldText = useFieldText();
  const form = useForm({
    resolver: zodResolver(updateStaffRequest),
    defaultValues: {
      version: member.version,
      name: member.name,
      roles: member.roles,
      areaIds: member.areas.map((a) => a.id),
    },
  });
  const { errors, isDirty } = form.formState;
  const save = useMutation({
    mutationFn: (body: unknown) => api('PATCH', `/staff/${member.id}`, staffChanged, body),
    onSuccess: () => onDone(words.saved(form.getValues('name'))),
  });
  return (
    <DrawerForm
      dirty={isDirty}
      onSubmit={(e) => void form.handleSubmit((v) => save.mutate(v))(e)}
      footer={
        <SaveButton error={save.error} pending={save.isPending} onStale={onStale}>
          {words.save}
        </SaveButton>
      }
    >
      <TextField
        label={words.name}
        error={fieldText(errors.name?.message)}
        {...form.register('name')}
      />
      <Access areas={areas} kept={member.areas} errors={errors} register={form.register} />
      <Failure error={save.error} />
    </DrawerForm>
  );
}

/** Two steps: a wrong digit here would send the next login code to a stranger. */
function PhoneForm({ member, onDone, onStale }: FormProps) {
  const words = useWords().staff;
  const fieldText = useFieldText();
  const [chosen, setChosen] = useState<{ version: number; phone: string } | null>(null);
  const form = useForm({
    resolver: zodResolver(changeStaffPhoneRequest),
    defaultValues: { version: member.version, phone: '' },
  });
  const move = useMutation({
    mutationFn: (body: unknown) => api('POST', `/staff/${member.id}/phone`, staffChanged, body),
    onSuccess: () => onDone(words.moved(member.name, localPhone(chosen!.phone))),
  });
  if (!chosen) {
    return (
      <DrawerForm
        dirty={form.formState.isDirty}
        onSubmit={(e) => void form.handleSubmit(setChosen)(e)}
        footer={
          <Button type="submit" variant="primary">
            {words.checkPhone}
          </Button>
        }
      >
        <PhoneField
          label={words.newPhone}
          hint={words.newPhoneHint(localPhone(member.phone))}
          autoComplete="off"
          error={fieldText(form.formState.errors.phone?.message)}
          {...form.register('phone')}
        />
      </DrawerForm>
    );
  }
  return (
    <DrawerForm
      dirty
      onSubmit={(e) => {
        e.preventDefault();
        move.mutate(chosen);
      }}
      footer={
        <>
          <SaveButton error={move.error} pending={move.isPending} onStale={onStale}>
            {words.moveDo}
          </SaveButton>
          <Button
            onClick={() => {
              move.reset();
              setChosen(null);
            }}
          >
            {words.fixPhone}
          </Button>
        </>
      }
    >
      <div className="rounded-panel bg-sunken px-4.5 py-5 text-center" role="status">
        <p className="text-muted">{words.codeGoesTo}</p>
        <Ltr className="text-figure font-semibold">{localPhone(chosen.phone)}</Ltr>
      </div>
      <p>{words.moveWarn(member.name)}</p>
      <Failure error={move.error} />
    </DrawerForm>
  );
}

/** Number, roles and areas start empty: old powers and an old SIM must not come back unseen. */
function ReopenForm({ member, areas, onDone, onStale }: FormProps) {
  const words = useWords().staff;
  const fieldText = useFieldText();
  const roleNames = useRoleNames();
  const form = useForm({
    resolver: zodResolver(reopenStaffRequest),
    defaultValues: {
      version: member.version,
      name: member.name,
      phone: '',
      roles: [],
      areaIds: [],
    },
  });
  const { errors, isDirty } = form.formState;
  const reopen = useMutation({
    mutationFn: (body: unknown) => api('POST', `/staff/${member.id}/reopen`, staffChanged, body),
    onSuccess: () => onDone(words.returned(form.getValues('name'))),
  });
  return (
    <DrawerForm
      dirty={isDirty}
      onSubmit={(e) => void form.handleSubmit((v) => reopen.mutate(v))(e)}
      footer={
        <SaveButton error={reopen.error} pending={reopen.isPending} onStale={onStale}>
          {words.back}
        </SaveButton>
      }
    >
      <p>
        {words.backWas(roleNames(member.roles))} <Ltr>{localPhone(member.phone)}</Ltr>.{' '}
        {words.backChoose}
      </p>
      <TextField
        label={words.name}
        error={fieldText(errors.name?.message)}
        {...form.register('name')}
      />
      <PhoneField
        label={words.phone}
        autoComplete="off"
        error={fieldText(errors.phone?.message)}
        {...form.register('phone')}
      />
      <Access areas={areas} errors={errors} register={form.register} />
      <Failure error={reopen.error} />
    </DrawerForm>
  );
}
