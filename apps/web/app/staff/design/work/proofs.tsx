'use client';
import { type EvidenceLink, formatDate, useLang } from '@madar/ui';
import type { Deal, Property, Viewing, WorkRequest } from './model';
import { useNames } from './names';
import {
  DEAL_PROOFS,
  type DealProof,
  PROPERTY_PROOFS,
  type PropertyProof,
  protectionEnds,
  provenInDeal,
  provenInProperty,
} from './rules';

/** The first one that is not proven is what to do now, unless the record has ended. */
function toLinks<Id extends string>(
  ids: readonly Id[],
  proven: Id[],
  running: boolean,
  labelOf: (id: Id) => string,
  detailOf: (id: Id) => string | undefined,
): EvidenceLink[] {
  const next = running ? ids.find((id) => !proven.includes(id)) : undefined;
  return ids.map((id) => {
    const detail = proven.includes(id) ? detailOf(id) : undefined;
    return {
      id,
      label: labelOf(id),
      state: proven.includes(id) ? 'proven' : id === next ? 'next' : 'missing',
      ...(detail && { detail }),
    };
  });
}

export function usePropertyLinks() {
  const n = useNames();
  const lang = useLang();
  return (p: Property) => {
    const day = (iso: string) => formatDate(iso, lang, 'short');
    const details: Record<PropertyProof, string | undefined> = {
      data: day(p.added.at),
      title: p.titleAt ? day(p.titleAt) : undefined,
      first: p.first ? `${n.first(p.first.by)}${n.join}${day(p.first.at)}` : undefined,
      second: p.second ? `${n.first(p.second.by)}${n.join}${day(p.second.at)}` : undefined,
      consent: n.consent(p.consent),
    };
    return toLinks(
      PROPERTY_PROOFS,
      provenInProperty(p),
      true,
      n.propertyProof,
      (id) => details[id],
    );
  };
}

export function useDealLinks() {
  const n = useNames();
  const lang = useLang();
  return (d: Deal, r: WorkRequest, viewings: Viewing[]) => {
    const day = (iso: string) => formatDate(iso, lang, 'short');
    const visit = viewings.find((v) => v.request === r.ref && v.state === 'attended');
    const version = d.versions.at(-1);
    const ends = protectionEnds(r);
    const details: Record<DealProof, string | undefined> = {
      ack: n.say(`${day(r.createdAt)}، بكود الموبايل`, `${day(r.createdAt)}, by mobile code`),
      protection: ends
        ? n.say(`سارية لحد ${formatDate(ends, lang)}`, `Until ${formatDate(ends, lang)}`)
        : undefined,
      viewing: visit ? `${day(visit.at)}${n.join}${n.first(visit.by)}` : undefined,
      contract: version
        ? n.say(
            `نسخة ${version.no}، ${day(version.at)}`,
            `Version ${version.no}, ${day(version.at)}`,
          )
        : undefined,
      payment: d.payment ? `${day(d.payment.at)}${n.join}${n.p(d.payment.how)}` : undefined,
      approval: d.approved ? `${day(d.approved.at)}${n.join}${n.first(d.approved.by)}` : undefined,
    };
    const running = d.stage !== 'cancelled' && d.stage !== 'not_completed';
    return toLinks(
      DEAL_PROOFS,
      provenInDeal(d, r, viewings),
      running,
      n.dealProof,
      (id) => details[id],
    );
  };
}
