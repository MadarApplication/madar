'use client';
import {
  createPropertyRequest,
  type Measure,
  type Measures,
  type Operation,
  type Property,
  type PropertySource,
  type PropertyType,
  type Prospect,
  propertyChanged,
  readNumber,
  readPounds,
  type Spec,
  SPECS,
  sourcesFor,
  updatePropertyRequest,
} from '@madar/contracts';
import {
  Button,
  Checkbox,
  Columns,
  DrawerForm,
  Notice,
  PageBody,
  PageHeader,
  Panel,
  PermissionState,
  PhoneField,
  SelectField,
  TextField,
  useLeaveWarning,
  useToast,
} from '@madar/ui';
import { useMutation } from '@tanstack/react-query';
import { MapPin, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type ReactNode, useRef, useState } from 'react';
import {
  type Control,
  type FieldErrors,
  type Path,
  useForm,
  type UseFormReturn,
  useWatch,
} from 'react-hook-form';
import { useAreaName, useFieldText, useTypeName, useWords } from '../i18n/words';
import { api } from '../lib/api';
import { Failure, requestResolver, SaveButton } from './form-parts';
import { useCommand, useRefresh } from './property-view';
import { useMe } from './staff-shell';
import { type Area, localPhone, useReference } from './staff-view';

/* Fields hold what the person typed. The contract sees numbers, nulls and piastres. */

const orNull = (text: string) => text.trim() || null;
const numberOrNull = (text: string) => (text.trim() ? readNumber(text) : null);
/** An unreadable price stays unreadable, so that the contract refuses it beside its field. */
export const priceOrNull = (text: string) => (text.trim() ? (readPounds(text) ?? '') : null);

export type MeasuresDraft = Record<keyof Measures, string>;
const FIELD_OF: Record<Measure, Exclude<keyof Measures, 'areaM2'>> = {
  height: 'heightM',
  power: 'powerKva',
  doors: 'loadingDoors',
  frontage: 'frontageM',
};
export const emptyMeasures: MeasuresDraft = {
  areaM2: '',
  heightM: '',
  powerKva: '',
  loadingDoors: '',
  frontageM: '',
};
export const draftMeasures = (m: Measures): MeasuresDraft => {
  const text = (n: number | null) => (n === null ? '' : String(n));
  return {
    areaM2: text(m.areaM2),
    heightM: text(m.heightM),
    powerKva: text(m.powerKva),
    loadingDoors: text(m.loadingDoors),
    frontageM: text(m.frontageM),
  };
};
export const requestMeasures = (m: MeasuresDraft, asked: readonly Measure[]) => ({
  areaM2: readNumber(m.areaM2),
  ...(Object.fromEntries(
    Object.entries(FIELD_OF).map(([measure, field]) => [
      field,
      asked.includes(measure as Measure) ? numberOrNull(m[field]) : null,
    ]),
  ) as Omit<Measures, 'areaM2'>),
});

interface FactsDraft {
  type: string;
  areaId: string;
  name: string;
  landM2: string;
  /** `yes`, `no` or nothing where the question has only two answers. */
  specs: Record<Spec, string>;
  address: string;
  plot: string;
  ownerName: string;
  ownerPhone: string;
  ownerInformed: boolean;
  represented: boolean;
  location: { lat: number; lng: number } | null;
}
const noSpecs = Object.fromEntries(Object.keys(SPECS).map((s) => [s, ''])) as Record<Spec, string>;

function requestFacts(d: FactsDraft, types: PropertyType[]) {
  const asked = types.find((t) => t.code === d.type)?.specs ?? [];
  const specs = asked.flatMap((s) => {
    const answer = d.specs[s].trim();
    return answer ? [[s, SPECS[s] ? answer === 'yes' : answer]] : [];
  });
  return {
    type: d.type,
    areaId: d.areaId,
    name: d.name,
    landM2: numberOrNull(d.landM2),
    specs: Object.fromEntries(specs) as Record<string, string | boolean>,
    address: orNull(d.address),
    plot: orNull(d.plot),
    ownerName: orNull(d.ownerName),
    ownerPhone: orNull(d.ownerPhone),
    ownerInformed: d.ownerInformed,
    represented: d.represented,
    location: d.location,
  };
}

/** Each part of the form knows only the fields that both forms have. */
type Shared = Pick<UseFormReturn<FactsDraft>, 'register' | 'setValue'> & {
  control: Control<FactsDraft>;
  errors: FieldErrors<FactsDraft>;
};
const shared = <Draft extends FactsDraft>(form: UseFormReturn<Draft, unknown, unknown>): Shared =>
  ({
    register: form.register,
    setValue: form.setValue,
    control: form.control,
    errors: form.formState.errors,
  }) as unknown as Shared;

export function MeasureFields({
  asked,
  field,
  errorOf,
}: {
  asked: readonly Measure[];
  field: (name: keyof Measures) => object;
  errorOf: (name: keyof Measures) => string | undefined;
}) {
  const { properties: words } = useWords();
  const fieldText = useFieldText();
  return (
    <div className="grid grid-cols-2 items-start gap-4">
      <TextField
        label={words.areaM2}
        inputMode="decimal"
        error={fieldText(errorOf('areaM2'))}
        {...field('areaM2')}
      />
      {asked.map((m) => (
        <TextField
          key={m}
          label={words.measures[m]}
          inputMode="decimal"
          error={fieldText(errorOf(FIELD_OF[m]))}
          {...field(FIELD_OF[m])}
        />
      ))}
    </div>
  );
}

function BasicFields({
  register,
  control,
  errors,
  areas,
  types,
}: Shared & { areas: Area[]; types: PropertyType[] }) {
  const { properties: words } = useWords();
  const fieldText = useFieldText();
  const typeName = useTypeName();
  const areaName = useAreaName();
  const [typeCode, areaId] = useWatch({ control, name: ['type', 'areaId'] });
  const type = types.find((t) => t.code === typeCode);
  const area = areas.find((a) => a.id === areaId);
  // An area has industrial properties, commercial ones, or both.
  const fits = types.filter((t) => !area || area[t.segment] || t.code === type?.code);
  const choose = { value: '', label: words.choose };
  return (
    <>
      <SelectField
        label={words.area}
        options={[choose, ...areas.map((a) => ({ value: a.id, label: areaName(a) }))]}
        error={fieldText(errors.areaId?.message)}
        {...register('areaId')}
      />
      <SelectField
        label={words.type}
        options={[choose, ...fits.map((t) => ({ value: t.code, label: typeName(t) }))]}
        error={fieldText(errors.type?.message)}
        {...register('type')}
      />
      <TextField
        label={words.name}
        hint={words.nameHint}
        autoComplete="off"
        error={fieldText(errors.name?.message)}
        {...register('name')}
      />
      <TextField
        label={words.landM2}
        hint={words.landHint}
        inputMode="decimal"
        error={fieldText(errors.landM2?.message)}
        {...register('landM2')}
      />
      {type?.specs.map((s) =>
        SPECS[s] ? (
          <SelectField
            key={s}
            label={words.specs[s]}
            options={[
              { value: '', label: words.unknown },
              { value: 'yes', label: words.yes },
              { value: 'no', label: words.no },
            ]}
            {...register(`specs.${s}`)}
          />
        ) : (
          <TextField
            key={s}
            label={words.specs[s]}
            autoComplete="off"
            error={fieldText(errors.specs?.[s]?.message)}
            {...register(`specs.${s}`)}
          />
        ),
      )}
    </>
  );
}

function PrivateFields({ register, control, setValue, errors }: Shared) {
  const { properties: words } = useWords();
  const fieldText = useFieldText();
  const hasOwner = useWatch({ control, name: 'ownerPhone' }).trim() !== '';
  return (
    <>
      <TextField
        label={words.address}
        autoComplete="off"
        error={fieldText(errors.address?.message)}
        {...register('address')}
      />
      <TextField
        label={words.plot}
        autoComplete="off"
        error={fieldText(errors.plot?.message)}
        {...register('plot')}
      />
      <LocationField control={control} setValue={setValue} />
      <TextField
        label={words.ownerName}
        autoComplete="off"
        error={fieldText(errors.ownerName?.message)}
        {...register('ownerName')}
      />
      <PhoneField
        label={words.ownerPhone}
        autoComplete="off"
        error={fieldText(errors.ownerPhone?.message)}
        {...register('ownerPhone')}
      />
      {hasOwner && (
        <Checkbox
          label={words.ownerInformed}
          error={fieldText(errors.ownerInformed?.message)}
          {...register('ownerInformed')}
        />
      )}
      <Checkbox label={words.represented} {...register('represented')} />
    </>
  );
}

function LocationField({ control, setValue }: Pick<Shared, 'control' | 'setValue'>) {
  const { properties: words } = useWords();
  const place = useWatch({ control, name: 'location' });
  const [state, setState] = useState<'idle' | 'asking' | 'failed'>('idle');
  const locate = () => {
    setState('asking');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const near = (n: number) => Number(n.toFixed(6));
        setValue(
          'location',
          { lat: near(coords.latitude), lng: near(coords.longitude) },
          { shouldDirty: true },
        );
        setState('idle');
      },
      () => setState('failed'),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };
  return (
    <div className="flex flex-col items-start gap-1.5" role="group" aria-label={words.location}>
      <p className="text-caption font-medium">{words.location}</p>
      <p className="text-caption text-muted">{words.locateHint}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button loading={state === 'asking'} onClick={locate}>
          <MapPin aria-hidden />
          {words.locate}
        </Button>
        {place && (
          <>
            <span role="status" className="font-medium text-success">
              {words.located}
            </span>
            <Button
              variant="quiet"
              onClick={() => setValue('location', null, { shouldDirty: true })}
            >
              <X aria-hidden />
              {words.removeLocation}
            </Button>
          </>
        )}
      </div>
      {state === 'failed' && <Notice tone="warning" title={words.locateFailed} />}
    </div>
  );
}

type AddDraft = FactsDraft & {
  source: PropertySource;
  measures: MeasuresDraft;
  offers: Record<Operation, { on: boolean; price: string }>;
};
const chosenOffers = (d: AddDraft) =>
  (['rent', 'sale'] as const).filter((operation) => d.offers[operation].on);

/** Made for a phone at the property: one column, the system's own pickers, and few questions. */
export function AddProperty({
  from,
  below,
}: {
  /** The referral or advert this property comes from: it decides the source. */
  from?: Prospect | undefined;
  below?: ReactNode;
}) {
  const { roles, properties: words } = useWords();
  const me = useMe();
  const reference = useReference();
  if (!('property.create' in me.permissions)) {
    return (
      <PageBody>
        <Panel>
          <PermissionState who={roles.sales_manager} />
        </Panel>
      </PageBody>
    );
  }
  return (
    <PageBody>
      <PageHeader title={words.addTitle} description={words.addAbout} />
      {reference && (
        <AddForm
          types={reference.propertyTypes}
          areas={
            me.permissions['property.create'] === 'all'
              ? reference.areas
              : reference.areas.filter((a) => me.areas.includes(a.code))
          }
          // The database sets the source of such a property, so none is asked for.
          sources={from ? ['owner'] : sourcesFor(me.roles)}
          from={from}
        />
      )}
      {below}
    </PageBody>
  );
}

function AddForm({
  types,
  areas,
  sources,
  from,
}: {
  types: PropertyType[];
  areas: Area[];
  sources: PropertySource[];
  from: Prospect | undefined;
}) {
  const { properties: words } = useWords();
  const fieldText = useFieldText();
  const toast = useToast();
  const router = useRouter();
  const refresh = useRefresh();
  // One key for this form, however often it is sent: a lost answer never adds it twice.
  const key = useRef<string>(undefined);
  const askedOf = (type: string) => types.find((t) => t.code === type)?.measures ?? [];
  const form = useForm<AddDraft, unknown, unknown>({
    resolver: requestResolver<AddDraft, typeof createPropertyRequest>(
      createPropertyRequest,
      (d) => ({
        ...requestFacts(d, types),
        source: d.source,
        measures: requestMeasures(d.measures, askedOf(d.type)),
        offers: chosenOffers(d).map((operation) => ({
          operation,
          price: priceOrNull(d.offers[operation].price),
        })),
      }),
      (path, d) =>
        path.replace(/^offers\.(\d)/, (_, i: string) => `offers.${chosenOffers(d)[Number(i)]}`),
    ),
    defaultValues: {
      type: from?.typeCode ?? '',
      areaId: from?.areaId ?? (areas.length === 1 ? areas[0]!.id : ''),
      name: '',
      landM2: '',
      specs: noSpecs,
      address: '',
      plot: '',
      ownerName: from?.ownerName ?? '',
      ownerPhone: from?.ownerPhone ? localPhone(from.ownerPhone) : '',
      ownerInformed: false,
      represented: false,
      location: null,
      source: sources[0]!,
      measures: emptyMeasures,
      offers: { rent: { on: false, price: '' }, sale: { on: false, price: '' } },
    },
  });
  const { errors, isDirty } = form.formState;
  const create = useMutation({
    mutationFn: (body: unknown) =>
      api('POST', from ? `/prospects/${from.id}/property` : '/properties', propertyChanged, body, {
        'idempotency-key': (key.current ??= crypto.randomUUID()),
      }),
    onSuccess: async ({ id }) => {
      await refresh();
      toast(words.added(form.getValues('name')));
      router.push(`/properties/${id}`);
    },
  });
  useLeaveWarning(isDirty && !create.isSuccess);
  const type = useWatch({ control: form.control, name: 'type' });
  const offers = useWatch({ control: form.control, name: 'offers' });
  const parts = shared(form);
  return (
    <form noValidate onSubmit={(e) => void form.handleSubmit((v) => create.mutate(v))(e)}>
      <Columns split="even">
        <div className="flex flex-col gap-4">
          <Panel title={words.basics}>
            <div className="flex flex-col gap-5">
              <BasicFields {...parts} types={types} areas={areas} />
            </div>
          </Panel>
          <Panel title={words.measuresTitle}>
            <MeasureFields
              asked={askedOf(type)}
              field={(name) => form.register(`measures.${name}`)}
              errorOf={(name) => errors.measures?.[name]?.message}
            />
          </Panel>
          <Panel title={words.offerTitle}>
            <div className="flex flex-col gap-3">
              {(['rent', 'sale'] as const).map((operation) => (
                <div key={operation}>
                  <Checkbox
                    label={operation === 'rent' ? words.forRent : words.forSale}
                    {...form.register(`offers.${operation}.on`)}
                  />
                  {offers[operation].on && (
                    <TextField
                      label={operation === 'rent' ? words.rentPrice : words.salePrice}
                      hint={words.priceHint}
                      inputMode="decimal"
                      autoComplete="off"
                      error={fieldText(errors.offers?.[operation]?.price?.message)}
                      {...form.register(`offers.${operation}.price`)}
                    />
                  )}
                </div>
              ))}
            </div>
          </Panel>
        </div>
        <div className="flex flex-col gap-4">
          <Panel title={words.privateTitle}>
            <p className="-mt-1 pb-3 text-caption text-muted">{words.privateHint}</p>
            <div className="flex flex-col gap-5">
              <PrivateFields {...parts} />
            </div>
          </Panel>
          {sources.length > 1 && (
            <Panel title={words.sourceTitle}>
              <SelectField
                label={words.source}
                hint={words.sourceHint}
                options={sources.map((value) => ({ value, label: words.sources[value] }))}
                {...form.register('source')}
              />
            </Panel>
          )}
          <Failure error={create.error} />
          <Button
            type="submit"
            variant="primary"
            loading={create.isPending || create.isSuccess}
            className="max-md:w-full md:self-start"
          >
            {words.saveDraft}
          </Button>
        </div>
      </Columns>
    </form>
  );
}

/** The same questions again, in a drawer beside the record. */
export function FactsForm({ property: p, onDone }: { property: Property; onDone: () => void }) {
  const { properties: words } = useWords();
  const me = useMe();
  const reference = useReference();
  const refresh = useRefresh();
  const types = reference?.propertyTypes ?? [];
  const save = useCommand(words.saved, onDone);
  const spec = (value: string | boolean | undefined) =>
    typeof value === 'boolean' ? (value ? 'yes' : 'no') : (value ?? '');
  const form = useForm<FactsDraft, unknown, unknown>({
    resolver: requestResolver<FactsDraft, typeof updatePropertyRequest>(
      updatePropertyRequest,
      (d) => ({ ...requestFacts(d, types), version: p.version }),
    ),
    defaultValues: {
      type: p.type,
      areaId: p.areaId,
      name: p.name,
      landM2: p.landM2 === null ? '' : String(p.landM2),
      specs: Object.fromEntries(Object.keys(SPECS).map((s) => [s, spec(p.specs[s as Spec])])),
      address: p.address ?? '',
      plot: p.plot ?? '',
      ownerName: p.owner?.name ?? '',
      ownerPhone: p.owner ? localPhone(p.owner.phone) : '',
      ownerInformed: p.owner !== null,
      represented: p.represented,
      location: p.location,
    },
  });
  // Another owner has to be told as well: the old tick was about someone else.
  const phone = form.register('ownerPhone', {
    onChange: () => form.setValue('ownerInformed', false),
  });
  const everywhere = me.permissions['property.update'] === 'all';
  const areas = (reference?.areas ?? []).filter(
    (a) => everywhere || me.areas.includes(a.code) || a.id === p.areaId,
  );
  const parts = shared(form);
  return (
    <DrawerForm
      dirty={form.formState.isDirty}
      onSubmit={(e) =>
        void form.handleSubmit((body) =>
          save.mutate({ method: 'PATCH', path: `/properties/${p.id}`, body }),
        )(e)
      }
      footer={
        <SaveButton error={save.error} pending={save.isPending} onStale={refresh}>
          {words.save}
        </SaveButton>
      }
    >
      <BasicFields {...parts} types={types} areas={areas} />
      <p className="border-t border-line pt-4 text-caption text-muted">{words.privateTitle}</p>
      <PrivateFields
        {...parts}
        register={
          ((name: Path<FactsDraft>) =>
            name === 'ownerPhone' ? phone : form.register(name)) as Shared['register']
        }
      />
      <Failure error={save.error} />
    </DrawerForm>
  );
}
