import { type Me, ROLE_PERMISSIONS } from '@madar/contracts';
import { DEMO_STAFF } from '../demo';
import type { AreaKey, Pair, PersonKey } from './model';

/** The same invented people as on the demo staff page, with their real roles' permissions. */
const PEOPLE: Record<PersonKey, { place: number; en: string }> = {
  salma: { place: 0, en: 'Salma Demo' },
  hoda: { place: 2, en: 'Hoda Demo' },
  amr: { place: 3, en: 'Amr Demo' },
  mona: { place: 4, en: 'Mona Demo' },
  ramy: { place: 5, en: 'Ramy Demo' },
  youssef: { place: 6, en: 'Youssef Demo' },
  noha: { place: 7, en: 'Noha Demo' },
  tarek: { place: 8, en: 'Tarek Demo' },
  dina: { place: 9, en: 'Dina Demo' },
  sherif: { place: 12, en: 'Sherif Demo' },
  laila: { place: 13, en: 'Laila Demo' },
};
export const nameOf = (key: PersonKey): Pair => {
  const { place, en } = PEOPLE[key];
  return [DEMO_STAFF[place]!.name, en];
};

/** Who follows requests in each area. The sales manager can take any of them. */
export const SALES: Record<AreaKey, PersonKey[]> = {
  ramadan: ['tarek', 'ramy'],
  fifth: ['mona'],
  nasr: ['laila', 'mona'],
};
export const MANAGER: PersonKey = 'noha';

/** The person a demo screen is seen by. Never "me" in the product: that is whoever signed in. */
export function demoMe(key: PersonKey, english: boolean): Me {
  const member = DEMO_STAFF[PEOPLE[key].place]!;
  return {
    accountId: member.id,
    refNo: member.refNo,
    kind: 'staff',
    name: nameOf(key)[english ? 1 : 0],
    phone: member.phone,
    secondFactor: true,
    roles: member.roles,
    areas: [],
    permissions: Object.assign(
      {},
      ...member.roles.map((r) => ROLE_PERMISSIONS[r]),
    ) as Me['permissions'],
  };
}
