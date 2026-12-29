'use client';
import { leadChanged, manualLead, normalizeEgyptianMobile, OPERATIONS } from '@madar/contracts';
import { Drawer, DrawerForm, Button, SelectField, TextField, useToast } from '@madar/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { useAreaName, useFieldText, useWords } from '../i18n/words';
import { api } from '../lib/api';
import { Failure, requestResolver } from './form-parts';
import { useReference } from './staff-view';

interface Draft {
  name: string;
  phone: string;
  source: 'phone' | 'whatsapp' | 'walk_in';
  listingRef: string;
  operation: (typeof OPERATIONS)[number];
  segment: 'industrial' | 'commercial';
  area: string;
  activity: string;
  informed: boolean;
}

/** A request that reached the team by phone or in person. */
export function NewLead({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { inbox: words, properties } = useWords();
  return (
    <Drawer open={open} onOpenChange={(next) => !next && onClose()} title={words.add}>
      {open && <Form onClose={onClose} operations={properties.operations} />}
    </Drawer>
  );
}

function Form({
  onClose,
  operations,
}: {
  onClose: () => void;
  operations: Record<(typeof OPERATIONS)[number], string>;
}) {
  const { inbox: words } = useWords();
  const fieldText = useFieldText();
  const areaName = useAreaName();
  const reference = useReference();
  const router = useRouter();
  const toast = useToast();
  const client = useQueryClient();
  const form = useForm<Draft, unknown, unknown>({
    resolver: requestResolver<Draft, typeof manualLead>(manualLead, (d) => {
      return {
        name: d.name,
        phone: d.phone,
        source: d.source,
        informed: d.informed,
        listingRef: d.listingRef.trim() || null,
        operation: d.operation,
        segment: d.segment,
        types: [],
        areas: d.area ? [d.area] : [],
        minArea: null,
        maxArea: null,
        budget: null,
        activity: d.activity.trim() || null,
        start: null,
      };
    }),
    defaultValues: {
      name: '',
      phone: '',
      source: 'phone',
      listingRef: '',
      operation: 'rent',
      segment: 'industrial',
      area: '',
      activity: '',
      informed: false,
    },
  });
  const save = useMutation({
    mutationFn: (body: unknown) => api('POST', '/leads', leadChanged, body),
    onSuccess: async ({ id }) => {
      await client.invalidateQueries({ queryKey: ['leads'] });
      toast(words.added);
      onClose();
      router.push(`/inbox/${id}`);
    },
  });
  const { errors } = form.formState;
  const informed = useWatch({ control: form.control, name: 'informed' });
  return (
    <DrawerForm
      dirty={form.formState.isDirty}
      onSubmit={(e) => void form.handleSubmit((body) => save.mutate(body))(e)}
      footer={
        <Button type="submit" variant="primary" disabled={!informed} loading={save.isPending}>
          {words.save}
        </Button>
      }
    >
      <TextField
        label={words.client}
        error={fieldText(errors.name?.message)}
        {...form.register('name')}
      />
      <TextField
        label={words.phone}
        inputMode="tel"
        dir="ltr"
        error={fieldText(errors.phone?.message)}
        {...form.register('phone', {
          onBlur: (e: { target: { value: string } }) =>
            normalizeEgyptianMobile(e.target.value) && form.clearErrors('phone'),
        })}
      />
      <SelectField
        label={words.source}
        options={(['phone', 'whatsapp', 'walk_in'] as const).map((value) => ({
          value,
          label: words.sources[value],
        }))}
        {...form.register('source')}
      />
      <TextField
        label={words.listingRef}
        hint={words.listingRefHint}
        dir="ltr"
        {...form.register('listingRef')}
      />
      <SelectField
        label={words.operation}
        options={OPERATIONS.map((value) => ({ value, label: operations[value] }))}
        {...form.register('operation')}
      />
      <SelectField
        label={words.segment}
        options={(['industrial', 'commercial'] as const).map((value) => ({
          value,
          label: words.segments[value],
        }))}
        {...form.register('segment')}
      />
      <SelectField
        label={words.area}
        options={[
          { value: '', label: words.anyArea },
          ...(reference?.areas ?? []).map((a) => ({ value: a.code, label: areaName(a) })),
        ]}
        {...form.register('area')}
      />
      <TextField label={words.activity} {...form.register('activity')} />
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1.5 size-4" {...form.register('informed')} />
        {words.informed}
      </label>
      <Failure error={save.error} />
    </DrawerForm>
  );
}
