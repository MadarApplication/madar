'use client';
import {
  addScopeRequest,
  COMPONENT_KINDS,
  type ComponentKind,
  FIELD_MESSAGES,
  type Operation,
  PERSON_SOURCES,
  type Property,
  HAND_SOURCES,
  type PropertySource,
  reopenPropertyRequest,
  reviewPropertyRequest,
  scopePriceRequest,
  setPartsRequest,
  sourceChangeRequest,
} from '@madar/contracts';
import {
  Button,
  Checkbox,
  CheckboxGroup,
  Dialog,
  Drawer,
  DrawerForm,
  KeyValues,
  SelectField,
  TextAreaField,
  TextField,
} from '@madar/ui';
import { Plus, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import {
  type FieldValues,
  useFieldArray,
  useForm,
  type UseFormReturn,
  useWatch,
} from 'react-hook-form';
import { useFieldText, useWords } from '../i18n/words';
import { Failure, requestResolver, SaveButton } from './form-parts';
import {
  draftMeasures,
  emptyMeasures,
  FactsForm,
  MeasureFields,
  type MeasuresDraft,
  priceOrNull,
  requestMeasures,
} from './property-form';
import {
  type Command,
  latestPaper,
  openPapers,
  useCommand,
  usePartName,
  useRefresh,
  useScopeName,
} from './property-view';
import { useReference } from './staff-view';

type Scope = Property['scopes'][number];
export type Task =
  | { kind: 'facts' | 'parts' | 'offer' | 'approve' | 'return' | 'reopen' | 'source' }
  | { kind: 'price' | 'remove'; scope: Scope };

interface FormProps {
  property: Property;
  onDone: () => void;
}

/** Everything that changes a property happens in one window over its record. */
export function PropertyWindow({
  property: p,
  task,
  onClose,
}: {
  property: Property;
  task: Task | null;
  onClose: () => void;
}) {
  const { properties: words } = useWords();
  const scopeName = useScopeName();
  // Kept while the window that shows it is closing.
  const [last, setLast] = useState(task);
  if (task && task !== last) setLast(task);
  const shown = task ?? last;
  if (!shown) return null;
  if (shown.kind === 'remove') {
    return <RemoveOffer property={p} scope={shown.scope} open={task !== null} onClose={onClose} />;
  }
  const props = { property: p, onDone: onClose };
  const windows: Record<
    Exclude<Task['kind'], 'remove'>,
    () => [string, ReactNode, (string | undefined)?]
  > = {
    facts: () => [words.editFacts, <FactsForm {...props} />],
    parts: () => [words.editParts, <PartsForm {...props} />],
    offer: () => [words.addOffer, <OfferForm {...props} />],
    approve: () => [words.approveTitle[p.state] ?? words.approve, <ApproveForm {...props} />],
    return: () => [words.sendBack, <ReasonForm {...props} kind="return" />, words.sendBackText],
    reopen: () => [words.reopen, <ReasonForm {...props} kind="reopen" />, words.reopenText],
    source: () => [words.changeSource, <SourceForm {...props} />, words.changeSourceText],
    price: () => [
      words.changePrice,
      shown.kind === 'price' && <PriceForm {...props} scope={shown.scope} />,
      shown.kind === 'price' ? scopeName(shown.scope) : undefined,
    ],
  };
  const [title, form, description] = windows[shown.kind]();
  return (
    <Drawer
      open={task !== null}
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={description ?? p.name}
    >
      {/* A newer version or another paper starts again, so that nobody saves over, or approves, what
          they have not seen. A new paper does not change the version. */}
      <div
        key={[shown.kind, p.version, ...openPapers(p).map((d) => d.id)].join('-')}
        className="contents"
      >
        {form}
      </div>
    </Drawer>
  );
}

/** The frame of every form here: it sends one command and closes over the new record. */
function CommandForm<Draft extends FieldValues>({
  form,
  save,
  command,
  action,
  children,
}: {
  form: UseFormReturn<Draft, unknown, unknown>;
  save: ReturnType<typeof useCommand>;
  command: Omit<Command, 'body'>;
  action: string;
  children: ReactNode;
}) {
  const refresh = useRefresh();
  return (
    <DrawerForm
      dirty={form.formState.isDirty}
      onSubmit={(e) => void form.handleSubmit((body) => save.mutate({ ...command, body }))(e)}
      footer={
        <SaveButton error={save.error} pending={save.isPending} onStale={refresh}>
          {action}
        </SaveButton>
      }
    >
      {children}
      <Failure error={save.error} />
    </DrawerForm>
  );
}

function PriceForm({ property: p, scope, onDone }: FormProps & { scope: Scope }) {
  const { properties: words } = useWords();
  const fieldText = useFieldText();
  const save = useCommand(words.priceSaved, onDone);
  const form = useForm<{ price: string }, unknown, unknown>({
    resolver: requestResolver<{ price: string }, typeof scopePriceRequest>(
      scopePriceRequest,
      ({ price }) => ({ price: priceOrNull(price) ?? '' }),
    ),
    defaultValues: { price: '' },
  });
  return (
    <CommandForm
      form={form}
      save={save}
      command={{ path: `/properties/${p.id}/scopes/${scope.id}/price` }}
      action={words.save}
    >
      <TextField
        label={scope.operation === 'rent' ? words.rentPrice : words.salePrice}
        hint={words.changePriceText}
        inputMode="decimal"
        autoComplete="off"
        error={fieldText(form.formState.errors.price?.message)}
        {...form.register('price')}
      />
    </CommandForm>
  );
}

function RemoveOffer({
  property: p,
  scope,
  open,
  onClose,
}: {
  property: Property;
  scope: Scope;
  open: boolean;
  onClose: () => void;
}) {
  const { properties: words } = useWords();
  const scopeName = useScopeName();
  const run = useCommand(words.offerRemoved, onClose);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={words.removeOfferAsk}
      description={scopeName(scope)}
      footer={
        <>
          <Button
            variant="danger"
            loading={run.isPending}
            onClick={() => run.mutate({ path: `/properties/${p.id}/scopes/${scope.id}/remove` })}
          >
            {words.removeOfferDo}
          </Button>
          <Button onClick={onClose}>{words.keep}</Button>
        </>
      }
    >
      <p>{words.removeOfferText}</p>
      <Failure error={run.error} />
    </Dialog>
  );
}

interface OfferDraft {
  operation: Operation;
  what: 'whole' | 'parts';
  name: string;
  componentIds: string[];
  price: string;
}

function OfferForm({ property: p, onDone }: FormProps) {
  const { properties: words } = useWords();
  const fieldText = useFieldText();
  const partName = usePartName();
  const save = useCommand(words.offerAdded, onDone);
  const form = useForm<OfferDraft, unknown, unknown>({
    resolver: requestResolver<OfferDraft, typeof addScopeRequest>(
      addScopeRequest,
      (d) => ({
        operation: d.operation,
        part:
          d.what === 'parts' && d.operation === 'rent'
            ? { name: d.name, componentIds: d.componentIds }
            : null,
        price: priceOrNull(d.price),
      }),
      (path) => path.replace('part.', ''),
    ),
    defaultValues: { operation: 'rent', what: 'whole', name: '', componentIds: [], price: '' },
  });
  const { errors } = form.formState;
  const [operation, what] = useWatch({ control: form.control, name: ['operation', 'what'] });
  const divided = p.components.length > 1;
  return (
    <CommandForm
      form={form}
      save={save}
      command={{ path: `/properties/${p.id}/scopes` }}
      action={words.addOfferDo}
    >
      <SelectField
        label={words.operation}
        {...(operation === 'sale' && divided && { hint: words.saleWhole })}
        options={(['rent', 'sale'] as const).map((value) => ({
          value,
          label: words.operations[value],
        }))}
        {...form.register('operation')}
      />
      {/* BR-27: a part can be rented and never sold. */}
      {divided && operation === 'rent' && (
        <SelectField
          label={words.what}
          options={[
            { value: 'whole', label: words.wholeProperty },
            { value: 'parts', label: words.onlyParts },
          ]}
          {...form.register('what')}
        />
      )}
      {operation === 'rent' && what === 'parts' && (
        <>
          <CheckboxGroup
            label={words.chooseParts}
            options={p.components.map((c) => ({ value: c.id, label: partName(c) }))}
            error={fieldText(errors.componentIds?.message)}
            {...form.register('componentIds')}
          />
          <TextField
            label={words.offerName}
            hint={words.offerNameHint}
            autoComplete="off"
            error={fieldText(errors.name?.message)}
            {...form.register('name')}
          />
        </>
      )}
      <TextField
        label={operation === 'rent' ? words.rentPrice : words.salePrice}
        hint={words.priceHint}
        inputMode="decimal"
        autoComplete="off"
        error={fieldText(errors.price?.message)}
        {...form.register('price')}
      />
    </CommandForm>
  );
}

interface PartsDraft {
  components: (MeasuresDraft & { partId: string | null; name: string; kind: ComponentKind })[];
  facilities: { name: string; capacity: string; usageRight: string }[];
}

function PartsForm({ property: p, onDone }: FormProps) {
  const { properties: words } = useWords();
  const fieldText = useFieldText();
  const partName = usePartName();
  const save = useCommand(words.saved, onDone);
  const asked = useReference()?.propertyTypes.find((t) => t.code === p.type)?.measures ?? [];
  const form = useForm<PartsDraft, unknown, unknown>({
    resolver: requestResolver<PartsDraft, typeof setPartsRequest>(setPartsRequest, (d) => ({
      version: p.version,
      components: d.components.map(({ partId, name, kind, ...m }) => ({
        id: partId,
        name,
        kind,
        ...requestMeasures(m, asked),
      })),
      facilities: d.facilities.map((f) => ({
        name: f.name,
        capacity: f.capacity.trim() || null,
        usageRight: f.usageRight.trim() || null,
      })),
    })),
    defaultValues: {
      components: p.components.map((c) => ({
        partId: c.id,
        name: partName(c),
        kind: c.kind,
        ...draftMeasures(c),
      })),
      facilities: p.facilities.map((f) => ({
        name: f.name,
        capacity: f.capacity ?? '',
        usageRight: f.usageRight ?? '',
      })),
    },
  });
  const { control, register, formState } = form;
  const { errors } = formState;
  const parts = useFieldArray({ control, name: 'components' });
  const facilities = useFieldArray({ control, name: 'facilities' });
  const group = 'flex flex-col gap-4 rounded-panel border border-line p-3.5';
  const top = 'flex items-center justify-between gap-2 font-medium';
  return (
    <CommandForm
      form={form}
      save={save}
      command={{ method: 'PUT', path: `/properties/${p.id}/components` }}
      action={words.save}
    >
      {parts.fields.map((field, i) => (
        <fieldset key={field.id} className={group}>
          <legend className="sr-only">{words.partNumber(i + 1)}</legend>
          <div className={top}>
            <span aria-hidden>{words.partNumber(i + 1)}</span>
            {parts.fields.length > 1 && (
              <Button
                size="sm"
                variant="quiet"
                aria-label={words.removePart(words.partNumber(i + 1))}
                onClick={() => parts.remove(i)}
              >
                <X aria-hidden />
              </Button>
            )}
          </div>
          <TextField
            label={words.partName}
            autoComplete="off"
            error={fieldText(errors.components?.[i]?.name?.message)}
            {...register(`components.${i}.name`)}
          />
          <SelectField
            label={words.kind}
            options={COMPONENT_KINDS.map((value) => ({ value, label: words.kinds[value] }))}
            {...register(`components.${i}.kind`)}
          />
          <MeasureFields
            asked={asked}
            field={(name) => register(`components.${i}.${name}`)}
            errorOf={(name) => errors.components?.[i]?.[name]?.message}
          />
        </fieldset>
      ))}
      <Button
        className="self-start"
        onClick={() => parts.append({ partId: null, name: '', kind: 'building', ...emptyMeasures })}
      >
        <Plus aria-hidden />
        {words.addPart}
      </Button>

      <div className="border-t border-line pt-4">
        <h3 className="font-medium">{words.facilities}</h3>
        <p className="text-caption text-muted">{words.facilitiesHint}</p>
      </div>
      {facilities.fields.map((field, i) => (
        <fieldset key={field.id} className={group}>
          <legend className="sr-only">{words.facilityNumber(i + 1)}</legend>
          <div className={top}>
            <span aria-hidden>{words.facilityNumber(i + 1)}</span>
            <Button
              size="sm"
              variant="quiet"
              aria-label={words.removePart(words.facilityNumber(i + 1))}
              onClick={() => facilities.remove(i)}
            >
              <X aria-hidden />
            </Button>
          </div>
          <TextField
            label={words.facility}
            autoComplete="off"
            error={fieldText(errors.facilities?.[i]?.name?.message)}
            {...register(`facilities.${i}.name`)}
          />
          <TextField
            label={words.capacity}
            autoComplete="off"
            error={fieldText(errors.facilities?.[i]?.capacity?.message)}
            {...register(`facilities.${i}.capacity`)}
          />
          <TextField
            label={words.usageRight}
            autoComplete="off"
            error={fieldText(errors.facilities?.[i]?.usageRight?.message)}
            {...register(`facilities.${i}.usageRight`)}
          />
        </fieldset>
      ))}
      <Button
        className="self-start"
        onClick={() => facilities.append({ name: '', capacity: '', usageRight: '' })}
      >
        <Plus aria-hidden />
        {words.addFacility}
      </Button>
    </CommandForm>
  );
}

interface Checklist {
  ownership: boolean;
  owner: boolean;
  licence: '' | 'checked' | 'not_needed';
  authority: boolean;
}

function ApproveForm({ property: p, onDone }: FormProps) {
  const { properties: words } = useWords();
  const fieldText = useFieldText();
  const save = useCommand(words.approved[p.state] ?? words.saved, onDone);
  const hasLicence = openPapers(p).some((d) => d.kind === 'licence');
  const form = useForm<Checklist, unknown, unknown>({
    resolver: requestResolver<Checklist, typeof reviewPropertyRequest>(
      reviewPropertyRequest,
      ({ authority, ...checklist }) => ({
        decision: 'approve',
        version: p.version,
        checklist: { ...checklist, ...(p.represented && { authority }) },
        documentIds: openPapers(p).map((d) => d.id),
      }),
      (path) => path.replace('checklist.', ''),
    ),
    defaultValues: { ownership: false, owner: false, licence: '', authority: false },
  });
  const { errors } = form.formState;
  const tick = (name: 'ownership' | 'owner' | 'authority', label: string) => (
    <Checkbox label={label} error={errors[name] && words.confirmEach} {...form.register(name)} />
  );
  return (
    <CommandForm
      form={form}
      save={save}
      command={{ path: `/properties/${p.id}/reviews` }}
      action={words.approveDo}
    >
      <KeyValues
        items={[
          { label: words.owner, value: p.owner?.name },
          { label: words.stepPaper, value: latestPaper(p, 'ownership')?.refNo },
        ]}
      />
      <div>
        {tick('ownership', words.checkOwnership)}
        {tick('owner', words.checkOwner)}
        {p.represented && tick('authority', words.checkAuthority)}
      </div>
      <SelectField
        label={words.checkLicence}
        options={[
          { value: '', label: words.choose },
          // Without the paper there is nothing that could have been checked.
          ...(hasLicence ? [{ value: 'checked', label: words.licenceOptions.checked }] : []),
          { value: 'not_needed', label: words.licenceOptions.not_needed },
        ]}
        error={errors.licence && fieldText(FIELD_MESSAGES.CHOICE_REQUIRED)}
        {...form.register('licence')}
      />
    </CommandForm>
  );
}

function ReasonForm({ property: p, onDone, kind }: FormProps & { kind: 'return' | 'reopen' }) {
  const { properties: words } = useWords();
  const fieldText = useFieldText();
  const returns = kind === 'return';
  const save = useCommand(returns ? words.sentBack : words.reopened, onDone);
  const version = p.version;
  const form = useForm<{ text: string }, unknown, unknown>({
    resolver: requestResolver<
      { text: string },
      typeof reviewPropertyRequest | typeof reopenPropertyRequest
    >(
      returns ? reviewPropertyRequest : reopenPropertyRequest,
      ({ text }) =>
        returns ? { decision: 'return', version, notes: text } : { version, reason: text },
      () => 'text',
    ),
    defaultValues: { text: '' },
  });
  return (
    <CommandForm
      form={form}
      save={save}
      command={{ path: `/properties/${p.id}/${returns ? 'reviews' : 'reopen'}` }}
      action={returns ? words.sendBackDo : words.reopenDo}
    >
      <TextAreaField
        label={returns ? words.notes : words.reason}
        error={fieldText(form.formState.errors.text?.message)}
        {...form.register('text')}
      />
    </CommandForm>
  );
}

interface SourceDraft {
  source: PropertySource;
  staffId: string;
  reason: string;
}

function SourceForm({ property: p, onDone }: FormProps) {
  const { properties: words } = useWords();
  const fieldText = useFieldText();
  const save = useCommand(words.sourceAsked, onDone);
  const form = useForm<SourceDraft, unknown, unknown>({
    resolver: requestResolver<SourceDraft, typeof sourceChangeRequest>(
      sourceChangeRequest,
      (d) => ({
        source: d.source,
        staffId: PERSON_SOURCES.includes(d.source) ? d.staffId || null : null,
        reason: d.reason,
      }),
    ),
    defaultValues: {
      source: HAND_SOURCES.includes(p.source.kind) ? p.source.kind : ('' as PropertySource),
      staffId: '',
      reason: '',
    },
  });
  const { errors } = form.formState;
  const source = useWatch({ control: form.control, name: 'source' });
  const people = p.sourcePeople.filter((s) => (source === 'collector' ? s.collects : s.sells));
  return (
    <CommandForm
      form={form}
      save={save}
      command={{ path: `/properties/${p.id}/source-changes` }}
      action={words.changeSourceDo}
    >
      <SelectField
        label={words.newSource}
        error={fieldText(errors.source?.message)}
        options={[
          // A source that only a referral or an advert gives is shown, never offered again (D-61).
          ...(HAND_SOURCES.includes(p.source.kind) ? [] : [{ value: '', label: words.choose }]),
          ...HAND_SOURCES.map((value) => ({ value, label: words.sources[value] })),
        ]}
        {...form.register('source')}
      />
      {PERSON_SOURCES.includes(source) && (
        <SelectField
          label={words.sourcePerson}
          options={[
            { value: '', label: words.choose },
            ...people.map((s) => ({ value: s.id, label: s.name })),
          ]}
          error={fieldText(errors.staffId?.message)}
          {...form.register('staffId')}
        />
      )}
      <TextAreaField
        label={words.reason}
        error={fieldText(errors.reason?.message)}
        {...form.register('reason')}
      />
    </CommandForm>
  );
}
