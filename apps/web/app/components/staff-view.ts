'use client';
import {
  AREA_ROLES,
  referenceResponse,
  STAFF_ROLES,
  type StaffMember,
  type StaffRole,
} from '@madar/contracts';
import { useQuery } from '@tanstack/react-query';
import { useAreaName, useWords } from '../i18n/words';
import { api } from '../lib/api';

export type Area = ReturnType<typeof useAreas>[number];

export function useReference() {
  const { data } = useQuery({
    queryKey: ['reference'],
    queryFn: () => api('GET', '/reference', referenceResponse),
  });
  return data;
}
export const useAreas = () => useReference()?.areas ?? [];

export const localPhone = (phone: string) => phone.replace(/^\+20/, '0');
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** `waiting`: added or reset, and has not signed in since. */
export type StaffState = 'working' | 'waiting' | 'former';
export const stateOf = (s: StaffMember): StaffState =>
  !s.active ? 'former' : s.hasLoggedIn ? 'working' : 'waiting';

export function useRoleNames() {
  const { roles, join } = useWords();
  return (list: readonly string[]) => list.map((r) => roles[r as StaffRole] ?? r).join(join);
}

/** A person's areas come without their code, so the names are looked up in the full list. */
export function useNameOfArea(areas: Area[]) {
  const areaName = useAreaName();
  return (area: { id: string; nameAr: string }) =>
    areaName(areas.find((a) => a.id === area.id) ?? area);
}

/** Only sales and collectors are tied to areas. Every other role works across all of them. */
export function usePlaces(areas: Area[]) {
  const { staff, join } = useWords();
  const nameOf = useNameOfArea(areas);
  return (roles: readonly string[], own: { id: string; nameAr: string }[]) => {
    if (own.length > 0) return own.map(nameOf).join(join);
    const everywhere = roles.some((r) => !AREA_ROLES.includes(r as StaffRole));
    return everywhere ? staff.allAreas : staff.noArea;
  };
}

export const emptyRoles = (active: StaffMember[]) =>
  STAFF_ROLES.filter((r) => !active.some((s) => s.roles.includes(r)));
