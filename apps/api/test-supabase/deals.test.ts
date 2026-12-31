import type { Deal, Disclosure, Property, PropertyListings } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { pdf } from '../test/files';
import { type Browser, PUBLIC, STAFF } from '../test/support';
import {
  addAuthenticator,
  addProperty,
  addStaffMember,
  api,
  browser,
  logs,
  newPhone,
  sql,
} from './real';

/** On a real PostgreSQL: two connections reach for the same parts at once (CC-01, 02, 03, 09). */
async function person(role: string) {
  const phone = newPhone();
  addStaffMember(phone, role);
  const b = browser(STAFF);
  await b.login(api, phone, 'staff_login');
  await addAuthenticator(b);
  return b;
}
let noha: Browser, rima: Browser, dina: Browser;

beforeAll(async () => {
  [noha, rima] = [await person('sales_manager'), await person('sales_manager')];
  dina = await person('system_reviewer');
});

const read = async (id: string) => (await noha.call<Property>('GET', `/properties/${id}`)).data;
const listings = async (id: string) =>
  (await noha.call<PropertyListings>('GET', `/properties/${id}/listings`)).data.listings;
const hall = (id: string | null, name: string) => ({
  id,
  name,
  kind: 'unit' as const,
  areaM2: 200,
  heightM: 8,
  powerKva: 100,
  loadingDoors: 1,
  frontageM: null,
});
async function ok<T>(call: Promise<{ status: number; data: T }>) {
  const answer = await call;
  expect(answer.status, logs.join('\n')).toBe(200);
  return answer.data;
}

/** A published warehouse of two halls: one listing for all of it and one for hall B. */
async function halls() {
  const { id } = (await addProperty(noha)).data;
  const first = (await read(id)).components[0]!;
  await ok(
    noha.call('PUT', `/properties/${id}/components`, {
      version: (await read(id)).version,
      components: [hall(first.id, 'DEMO hall A'), hall(null, 'DEMO hall B')],
      facilities: [],
    }),
  );
  const hallB = (await read(id)).components.find((c) => c.name === 'DEMO hall B')!.id;
  await ok(
    noha.call('POST', `/properties/${id}/scopes`, {
      operation: 'rent',
      part: { name: 'DEMO hall B', componentIds: [hallB] },
      price: '4000000',
    }),
  );
  const query = `recordType=property&recordId=${id}&kind=ownership`;
  const sent = await ok(noha.call<{ id: string }>('POST', `/documents/uploads?${query}`, pdf(id)));
  await ok(noha.call('POST', `/documents/${sent.id}/finalize`));
  await ok(noha.call('POST', `/properties/${id}/submit`, { version: (await read(id)).version }));
  for (const reviewer of [dina, rima]) {
    const p = await read(id);
    await ok(
      reviewer.call('POST', `/properties/${id}/reviews`, {
        decision: 'approve',
        version: p.version,
        checklist: { ownership: true, owner: true, licence: 'not_needed' },
        documentIds: p.documents.map((d) => d.id),
      }),
    );
  }
  await ok(
    noha.call('POST', `/properties/${id}/owner-consent/record`, {
      operation: 'rent',
      answer: 'verbal',
      note: 'DEMO call',
    }),
  );
  const slugs: { whole: string; hall: string } = { whole: '', hall: '' };
  for (const scope of (await read(id)).scopes) {
    const made = await ok(
      noha.call<{ id: string }>('POST', `/properties/${id}/listings`, { scopeId: scope.id }),
    );
    const listing = (await listings(id)).find((l) => l.id === made.id)!;
    await ok(
      noha.call('POST', `/listings/${made.id}/publish`, {
        version: listing.version,
        ownerAgreed: true,
      }),
    );
    slugs[scope.whole ? 'whole' : 'hall'] = listing.slug;
  }
  return { id, slugs };
}

/** A visitor asks about one listing, and staff write down what was agreed. */
async function agreement(slug: string) {
  const visitor = browser(PUBLIC);
  const shown = await ok(
    visitor.call<{ disclosure: Disclosure }>('GET', `/public/listings/${slug}/disclosure`),
  );
  const privacy = await ok(visitor.call<{ id: string }>('GET', '/content/privacy/current'));
  const phone = newPhone();
  await ok(
    visitor.call('POST', `/public/listings/${slug}/viewing-requests`, {
      key: crypto.randomUUID(),
      name: 'DEMO Client',
      phone,
      privacyVersionId: privacy.id,
      disclosureHash: shown.disclosure.hash,
      priorKnowledge: null,
    }),
  );
  const page = await ok(noha.call<{ leads: { id: string; phone: string }[] }>('GET', '/leads'));
  const leadId = page.leads.find((l) => l.phone === phone)!.id;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(Date.now());
  const made = await ok(
    noha.call<{ id: string }>('POST', `/leads/${leadId}/documented-agreements`, {
      value: '12000000',
      months: 36,
      clientAgreedOn: today,
      ownerAgreedOn: today,
      documentId: null,
      messageChannel: 'whatsapp',
      messageOn: today,
      messageText: 'DEMO both sides agreed by message',
    }),
  );
  return made.id;
}

const open = (who: Browser, agreementId: string, key: string = crypto.randomUUID()) =>
  who.call<{ id: string }>('POST', '/deals', { agreementId }, { 'idempotency-key': key });
/** No part is held twice, none that is gone is held, and no deal holds only some of its offer. */
const sound = (property: string) =>
  sql(`do $$ begin
    if exists (select 1 from app.scope_locks k join app.components c on c.id = k.component_id
        where c.property_id = '${property}' and k.released_at is null and not c.active)
      then raise exception 'a lock on a part that is gone'; end if;
    if exists (select 1 from app.deals d join app.scope_components x on x.scope_id = d.scope_id
        where d.property_id = '${property}' and d.stage = 'preliminary' and not exists (
          select 1 from app.scope_locks k where k.deal_id = d.id
            and k.component_id = x.component_id and k.released_at is null))
      then raise exception 'a deal without all its locks'; end if; end $$;`);

const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(Date.now());
async function paper(deal: string, kind: 'contract' | 'payment_proof') {
  const query = `recordType=deal&recordId=${deal}&kind=${kind}`;
  const sent = await ok(
    noha.call<{ id: string }>('POST', `/documents/uploads?${query}`, pdf(kind)),
  );
  await ok(noha.call('POST', `/documents/${sent.id}/finalize`));
  return sent.id;
}
const view = async (id: string) => ok(noha.call<Deal>('GET', `/deals/${id}`));
const addContract = (who: Browser, deal: string, version: number, documentId: string) =>
  who.call('POST', `/deals/${deal}/contract-versions`, {
    version,
    documentId,
    value: '12000000',
    valueReviewed: true,
    endsOn: `${Number(today().slice(0, 4)) + 3}${today().slice(4, 8)}01`,
    sessionNote: null,
  });
const confirm = (who: Browser, deal: string, version: number, contractVersionId: string) =>
  who.call(
    'POST',
    `/deals/${deal}/confirm-completion`,
    { version, contractVersionId },
    { 'idempotency-key': crypto.randomUUID() },
  );
/** A deal of the hall's offer with its contract and first payment, run by noha. */
async function documented() {
  const made = await halls();
  const { id } = await ok(open(noha, await agreement(made.slugs.hall)));
  await ok(
    noha.call('POST', `/deals/${id}/move-to-documentation`, { version: (await view(id)).version }),
  );
  await ok(addContract(noha, id, (await view(id)).version, await paper(id, 'contract')));
  const proof = await paper(id, 'payment_proof');
  await ok(
    noha.call('POST', `/deals/${id}/payment-proof`, {
      version: (await view(id)).version,
      documentId: proof,
      amount: '1000000',
      paidOn: today(),
    }),
  );
  return { ...made, deal: id };
}

describe('contracts and completion on a real PostgreSQL', () => {
  it('keeps one of two contract versions sent at once', async () => {
    const made = await documented();
    const papers = [await paper(made.deal, 'contract'), await paper(made.deal, 'contract')];
    const { version } = await view(made.deal);
    const both = await Promise.all(
      papers.map((p, i) => addContract(i ? rima : noha, made.deal, version, p)),
    );
    expect(both.map((r) => r.status).sort(), logs.join('\n')).toEqual([200, 409]);
    expect((await view(made.deal)).contracts.map((c) => c.no)).toEqual([2, 1]);
  });

  it('works out a line once for an acknowledgment and a contract that arrive together', async () => {
    const hoda = await person('coordinator');
    for (let round = 0; round < 3; round++) {
      const made = await documented();
      const next = await paper(made.deal, 'contract');
      const { version, leadId } = await view(made.deal);
      const both = await Promise.all([
        hoda.call('POST', `/leads/${leadId}/acknowledgment/complete`, {
          method: 'paper',
          note: 'DEMO signed paper',
        }),
        addContract(noha, made.deal, version, next),
      ]);
      expect(
        both.map((r) => r.status),
        logs.join('\n'),
      ).toEqual([200, 200]);
      // A quarter of 120,000 pounds, whichever of the two came first.
      const client = (await view(made.deal)).commission.find((c) => c.capacity === 'client')!;
      expect(client.line?.net).toBe('3000000');
    }
  });

  it('never completes on a contract that a newer version or a cancellation overtook', async () => {
    for (const rival of ['contract', 'cancel'] as const) {
      const made = await documented();
      const next = rival === 'contract' ? await paper(made.deal, 'contract') : '';
      const seen = await view(made.deal);
      const both = await Promise.all([
        confirm(rima, made.deal, seen.version, seen.contracts[0]!.id),
        rival === 'contract'
          ? addContract(noha, made.deal, seen.version, next)
          : noha.call('POST', `/deals/${made.deal}/cancel`, {
              version: seen.version,
              reason: 'DEMO client left',
            }),
      ]);
      expect(both.map((r) => r.status).sort(), logs.join('\n')).toEqual([200, 409]);
      const after = await view(made.deal);
      const states = (await listings(made.id)).map((l) => l.state).sort();
      if (both[0].status === 200) {
        expect(after.stage).toBe('completed');
        expect(states).toEqual(['rented', 'reserved']);
      } else {
        expect(after.stage).toBe(rival === 'cancel' ? 'cancelled' : 'documentation');
      }
      sound(made.id);
    }
  });
});

describe('approval and receipts on a real PostgreSQL', () => {
  type Line = NonNullable<Deal['commission'][number]['line']>;
  const keyed = () => ({ 'idempotency-key': crypto.randomUUID() });
  const line = async (deal: string) =>
    (await view(deal)).commission.find((c) => c.capacity === 'client')!;
  const approve = (who: Browser, l: Line, headers = keyed()) =>
    who.call(
      'POST',
      `/commission-lines/${l.id}/approve`,
      {
        version: l.version,
        contractVersionId: l.contractVersionId,
        sessionConfirmed: true,
        clauseConfirmed: true,
      },
      headers,
    );
  const proof = async (who: Browser, deal: string) => {
    const query = `recordType=deal&recordId=${deal}&kind=receipt_proof`;
    const sent = await ok(
      who.call<{ id: string }>('POST', `/documents/uploads?${query}`, pdf(crypto.randomUUID())),
    );
    await ok(who.call('POST', `/documents/${sent.id}/finalize`));
    return sent.id;
  };
  const receipt = (who: Browser, l: Line, documentId: string, amount: string, headers = keyed()) =>
    who.call(
      'POST',
      `/commission-lines/${l.id}/receipts`,
      {
        contractVersionId: l.contractVersionId,
        amount,
        paidOn: today(),
        method: 'DEMO transfer',
        invoiceNo: 'DEMO-1',
        documentId,
      },
      headers,
    );
  let finance: Browser, coordinator: Browser;
  beforeAll(async () => {
    finance = await person('finance');
    coordinator = await person('coordinator');
  });
  /** A completed lease whose client acknowledged, so that one line waits for approval. */
  async function completed() {
    const made = await documented();
    const { leadId } = await view(made.deal);
    await ok(
      coordinator.call('POST', `/leads/${leadId}/acknowledgment/complete`, {
        method: 'paper',
        note: 'DEMO signed paper',
      }),
    );
    const seen = await view(made.deal);
    await ok(confirm(rima, made.deal, seen.version, seen.contracts[0]!.id));
    return made.deal;
  }

  it('approves once, however many times it is pressed (CC-07, CC-09)', async () => {
    const deal = await completed();
    const l = (await line(deal)).line!;
    const same = keyed();
    const both = await Promise.all([approve(finance, l, same), approve(finance, l, same)]);
    expect(
      both.map((r) => r.status),
      logs.join('\n'),
    ).toEqual([200, 200]);
    expect((await approve(finance, l)).status).toBe(409);
    expect((await line(deal)).state).toBe('due');
  });

  it('never leaves an approval on a replaced contract (CC-05)', async () => {
    for (let round = 0; round < 3; round++) {
      const deal = await completed();
      const next = await paper(deal, 'contract');
      const l = (await line(deal)).line!;
      const { version } = await view(deal);
      const [approval, contract] = await Promise.all([
        approve(finance, l),
        addContract(noha, deal, version, next),
      ]);
      expect(contract.status, logs.join('\n')).toBe(200);
      expect([200, 409], logs.join('\n')).toContain(approval.status);
      // Whichever came first, the newer contract is not approved.
      expect((await line(deal)).state).toBe('awaiting_approval');
    }
  });

  it('never collects more than the gross (CC-04, CC-06)', async () => {
    const deal = await completed();
    await ok(approve(finance, (await line(deal)).line!));
    const l = (await line(deal)).line!;
    const papers = [await proof(finance, deal), await proof(finance, deal)];
    const most = String(Number(l.gross) - 1);
    const both = await Promise.all(papers.map((p) => receipt(finance, l, p, most)));
    expect(both.map((r) => r.status).sort(), logs.join('\n')).toEqual([200, 422]);
    expect((await line(deal)).line!.collected).toBe(most);

    // A newer contract and the last piastre at once: the money is refused, or the line is flagged.
    const next = await paper(deal, 'contract');
    const last = await proof(finance, deal);
    const { version } = await view(deal);
    const [money, contract] = await Promise.all([
      receipt(finance, l, last, '1'),
      addContract(noha, deal, version, next),
    ]);
    expect(contract.status, logs.join('\n')).toBe(200);
    expect([200, 409], logs.join('\n')).toContain(money.status);
    const after = (await line(deal)).line!;
    expect(Number(after.collected)).toBeLessThanOrEqual(Number(after.gross));
    // The same value on a new version still waits for top management, because money is on it.
    expect(after.needsSettlement).toBe(true);
  });
});

describe('deals on a real PostgreSQL', () => {
  it('gives overlapping offers to one deal only, in either order (CC-01, CC-02)', async () => {
    for (const reversed of [false, true]) {
      const { id, slugs } = await halls();
      const whole = await agreement(slugs.whole);
      const part = await agreement(slugs.hall);
      const [first, second] = reversed ? [part, whole] : [whole, part];
      const both = await Promise.all([open(noha, first), open(rima, second)]);
      expect(both.map((r) => r.status).sort(), logs.join('\n')).toEqual([200, 409]);
      expect(both.find((r) => r.status === 409)!.code).toBe('COMPONENT_LOCKED');
      expect((await listings(id)).map((l) => l.state)).toEqual(['reserved', 'reserved']);
      sound(id);
    }
  });

  it('opens one deal when the same button is sent twice at once (CC-09)', async () => {
    const { id, slugs } = await halls();
    const made = await agreement(slugs.hall);
    const key = crypto.randomUUID();
    const both = await Promise.all([open(noha, made, key), open(noha, made, key)]);
    expect(
      both.map((r) => r.status),
      logs.join('\n'),
    ).toEqual([200, 200]);
    const [one, two] = both;
    expect(one.data.id).toBe(two.data.id);
    sound(id);
  });

  it('never holds a part that a change of the parts removed (CC-03)', async () => {
    for (let round = 0; round < 3; round++) {
      const { id, slugs } = await halls();
      const made = await agreement(slugs.whole);
      // Only hall B's own offer keeps hall B. Hall A can go from the whole property.
      await ok(
        noha.call('POST', `/properties/${id}/reopen`, {
          version: (await read(id)).version,
          reason: 'DEMO split again',
        }),
      );
      const before = await read(id);
      const hallB = before.components.find((c) => c.name === 'DEMO hall B')!;
      const [deal, parts] = await Promise.all([
        open(noha, made),
        rima.call('PUT', `/properties/${id}/components`, {
          version: before.version,
          components: [hall(hallB.id, hallB.name)],
          facilities: [],
        }),
      ]);
      // Whichever came first, the other sees it: the deal takes what is left, or the parts stay.
      expect(deal.status, logs.join('\n')).toBe(200);
      expect([200, 409], logs.join('\n')).toContain(parts.status);
      if (parts.status === 409) expect(parts.code).toBe('COMPONENT_LOCKED');
      sound(id);
    }
  });
});
