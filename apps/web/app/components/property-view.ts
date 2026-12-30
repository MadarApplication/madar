'use client';
import {
  type Property,
  property as propertySchema,
  propertyChanged,
  type PropertyState,
} from '@madar/contracts';
import { type Tone, useToast } from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAreaName, useTypeName, useWords } from '../i18n/words';
import { api } from '../lib/api';
import { useReference } from './staff-view';

export const STATE_TONES: Record<PropertyState, Tone> = {
  draft: 'neutral',
  first_review: 'warning',
  second_review: 'warning',
  returned: 'danger',
  verified: 'success',
};
export const HOLDS_PROPERTIES = ['property.update', 'property.source_approve'] as const;

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const showNumber = (value: number) => number.format(value);

/** Types and areas come with their codes or ids. Their names are in the reference list. */
export function usePropertyNames() {
  const reference = useReference();
  const typeName = useTypeName();
  const areaName = useAreaName();
  return {
    type: (code: string) =>
      typeName(reference?.propertyTypes.find((t) => t.code === code) ?? { code, nameAr: code }),
    area: (p: { areaId: string; areaName: string }) =>
      areaName(reference?.areas.find((a) => a.id === p.areaId) ?? { nameAr: p.areaName }),
  };
}

export const useProperty = (id: string) =>
  useQuery({
    queryKey: ['property', id],
    queryFn: () => api('GET', `/properties/${id}`, propertySchema),
  });

/** After any change: this record, every list and whatever waits for the person. */
export function useRefresh() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      ['property', 'properties', 'notifications'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
}

export interface Command {
  method?: 'POST' | 'PATCH' | 'PUT';
  path: string;
  body?: unknown;
}
/** Sends one command, shows its result on the page, and only then says that it is done. */
export function useCommand(message: string, onDone?: () => void) {
  const refresh = useRefresh();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ method = 'POST', path, body }: Command) =>
      api(method, path, propertyChanged, body),
    onSuccess: async () => {
      await refresh();
      onDone?.();
      toast(message);
    },
  });
}

export const latestPaper = (p: Property, kind: string) =>
  p.documents.findLast((d) => d.kind === kind) ?? null;
/** What the reviewers answer for. Photos are not part of it. */
export const openPapers = (p: Property) =>
  p.documents.filter(
    (d) => d.kind !== 'photo' && d.kind !== 'owner_agreement' && d.state === 'available',
  );
export const hasOwnership = (p: Property) => openPapers(p).some((d) => d.kind === 'ownership');

export function useScopeName() {
  const { properties: words } = useWords();
  return (s: Property['scopes'][number]) =>
    `${words.operations[s.operation]}: ${s.name ?? words.wholeProperty}`;
}
/** The first component is created in Arabic for everyone. Its kind says the same in any language. */
export function usePartName() {
  const { properties: words } = useWords();
  return (c: Property['components'][number]) => (c.kind === 'whole' ? words.wholeProperty : c.name);
}
