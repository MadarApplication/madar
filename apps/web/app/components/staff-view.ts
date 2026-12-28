import {
  AREA_ROLES,
  referenceResponse,
  STAFF_ROLES,
  type StaffMember,
  type StaffRole,
} from '@madar/contracts';
import { type BadgeState, type Scene, sceneOf } from '@madar/ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { ROLE_LABELS } from './staff-nav';

export type Area = ReturnType<typeof useAreas>[number];

export function useAreas() {
  const { data } = useQuery({
    queryKey: ['reference'],
    queryFn: () => api('GET', '/reference', referenceResponse),
  });
  return data?.areas ?? [];
}

export const localPhone = (phone: string) => phone.replace(/^\+20/, '0');
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';
export const roleNames = (roles: readonly string[]) => roles.map((r) => ROLE_LABELS[r] ?? r);
export const stateOf = (s: StaffMember): BadgeState =>
  !s.active ? 'former' : s.hasLoggedIn ? 'working' : 'waiting';

/** Only sales and collectors are tied to areas. Every other role works across all of them. */
export function placesOf(roles: readonly string[], areaNames: string[]) {
  if (areaNames.length > 0) return areaNames.join('، ');
  const everywhere = roles.some((r) => !AREA_ROLES.includes(r as StaffRole));
  return everywhere ? 'كل المناطق' : 'لسه من غير منطقة';
}

export function scenesOf(areaIds: string[], areas: Area[]): Scene[] {
  const own = areas.filter((a) => areaIds.includes(a.id));
  return own.length > 0 ? own.map(sceneOf) : ['office'];
}

export const emptyRoles = (active: StaffMember[]) =>
  STAFF_ROLES.filter((r) => !active.some((s) => s.roles.includes(r)));
