import type { Server } from 'node:net';
import {
  type AuditPage,
  DOCUMENT_MAX_BYTES,
  type DocumentView,
  ROLE_PERMISSIONS,
  STAFF_ROLES,
} from '@madar/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clamdScanner } from '../src/gateways/clamd';
import { eicar, startFakeClamd } from './fake-clamd';
import { infectedPdf, jpeg, lockedPdf, officeFile, pdf, png } from './files';
import { addStaff, type Browser, PUBLIC, signInStaff, STAFF, TestApi } from './support';
import { tcp } from './tcp';
import { Buffer } from './buffer';

const PROPERTY = '00000000-0000-4000-8000-00000000000a';

let api: TestApi;
let clamd: { port: number; server: Server; state: { signatures: Date; answer: string | null } };
let sales: Browser;
let boss: Browser;

const scanner = (options = {}) => clamdScanner(() => tcp(clamd.port), options);

/** The login of a person who has already signed in. */
const subOf = async (phone: string) =>
  (
    await api.db.admin<{ sub: string }>(
      `select a.auth_user_id as sub from app.accounts a join app.contacts c on c.id = a.contact_id
       where c.phone_e164 = $1`,
      [phone],
    )
  )[0]!.sub;

beforeAll(async () => {
  clamd = await startFakeClamd();
  api = await TestApi.create();
  await addStaff(api, '+201000000001', 'executive');
  await addStaff(api, '+201000000002', 'sales');
  boss = await signInStaff(api, '+201000000001');
  sales = await signInStaff(api, '+201000000002');
  const sub = await subOf('+201000000002');
  await api.db.areas(sub, '10th-of-ramadan');
  await api.db.property(sub, { id: PROPERTY });
});
afterAll(() => clamd.server.close());
beforeEach(() => {
  api.scanner = scanner();
  api.logs.length = 0;
  clamd.state.answer = null;
  clamd.state.signatures = new Date();
});

const upload = (browser: Browser, file: unknown, query: Record<string, string> = {}) =>
  browser.call<DocumentView>(
    'POST',
    `/documents/uploads?${new URLSearchParams({
      recordType: 'property',
      recordId: PROPERTY,
      kind: 'ownership',
      ...query,
    }).toString()}`,
    file,
  );
const finalize = (id: string, browser = sales) =>
  browser.call<DocumentView>('POST', `/documents/${id}/finalize`);
const openFile = (id: string, browser = sales) =>
  browser.call<{ url: string }>('GET', `/documents/${id}/url`);

describe('from upload to opening', () => {
  it.each([
    ['pdf', pdf(), 'application/pdf'],
    ['jpg', jpeg(), 'image/jpeg'],
    ['png', png(), 'image/png'],
  ])('stores, scans and opens a %s', async (ending, file, mediaType) => {
    const sent = await upload(sales, file);
    expect(sent.data).toMatchObject({ mediaType, size: file.length, state: 'scanning' });
    const { id, refNo } = sent.data;
    expect(api.files.kept.has(id)).toBe(false);
    expect(await openFile(id)).toMatchObject({ status: 409, code: 'DOCUMENT_NOT_READY' });

    expect((await finalize(id)).data.state).toBe('available');
    expect([api.files.waiting.has(id), api.files.kept.get(id)]).toEqual([false, file]);
    const { url } = (await openFile(id)).data;
    expect(url).toContain(`download=${refNo}.${ending}&seconds=60`);

    const { entries } = (
      await boss.call<AuditPage>('GET', `/audit?recordType=document&recordId=${id}`)
    ).data;
    expect(entries.map((e) => `${e.action} ${e.result} ${e.actor?.name ?? 'system'}`)).toEqual([
      'document.open ok DEMO Staff',
      'document.scan ok system',
      'document.open refused DEMO Staff',
      'document.upload ok DEMO Staff',
    ]);
    expect(entries.every((e) => e.recordName === refNo)).toBe(true);
  });

  it('goes by what is in the file, not by what the browser says', async () => {
    const url = `/documents/uploads?recordType=property&recordId=${PROPERTY}&kind=licence`;
    const sent = await sales.call<DocumentView>('POST', url, png(), {
      'content-type': 'application/pdf',
    });
    expect(sent.data.mediaType).toBe('image/png');
  });
});

describe('AT-67: dangerous files (BR-67)', () => {
  it('takes only an image as a photo', async () => {
    const sent = await upload(sales, pdf(), { kind: 'photo' });
    expect(sent).toMatchObject({ status: 415, code: 'FILE_TYPE_REJECTED' });
    expect((await upload(sales, jpeg(), { kind: 'photo' })).status).toBe(200);
  });

  it.each([
    ['a Word file', officeFile()],
    ['plain text that is a virus', Buffer.from(eicar())],
    ['an empty file', Buffer.alloc(0)],
    ['a file too short to know', Buffer.from('%PD')],
  ])('refuses %s before storing it', async (_name, file) => {
    const before = api.files.waiting.size;
    expect(await upload(sales, file)).toMatchObject({ status: 415, code: 'FILE_TYPE_REJECTED' });
    expect(api.files.waiting.size).toBe(before);
  });

  it('refuses a file that is too large, whether or not its size was announced', async () => {
    const before = api.files.waiting.size;
    const large = Buffer.concat([pdf(), Buffer.alloc(DOCUMENT_MAX_BYTES)]);
    const announced = await sales.call(
      'POST',
      `/documents/uploads?recordType=property&recordId=${PROPERTY}&kind=ownership`,
      pdf(),
      { 'content-length': String(DOCUMENT_MAX_BYTES + 1) },
    );
    expect(announced).toMatchObject({ status: 413, code: 'FILE_TOO_LARGE' });
    const silent = await upload(sales, new Blob([large]).stream());
    expect(silent).toMatchObject({ status: 413, code: 'FILE_TOO_LARGE' });
    expect(api.files.waiting.size).toBe(before);
  });

  it.each([
    ['infected', infectedPdf()],
    ['locked', lockedPdf()],
  ])('never opens a file that is %s, and keeps it as evidence', async (state, file) => {
    const { id } = (await upload(sales, file)).data;
    expect((await finalize(id)).data.state).toBe(state);
    expect((await finalize(id)).data.state).toBe(state);
    expect(await openFile(id)).toMatchObject({ status: 409, code: 'DOCUMENT_BLOCKED' });
    expect([api.files.waiting.has(id), api.files.kept.has(id)]).toEqual([true, false]);
  });
});

describe('when something fails', () => {
  const waitingFile = async () => (await upload(sales, pdf())).data.id;

  it.each<[string, () => void]>([
    ['is not running', () => (api.scanner = clamdScanner(() => tcp(1)))],
    ['gives an unknown answer', () => (clamd.state.answer = 'stream: Broken ERROR')],
    ['says nothing', () => (clamd.state.answer = '')],
    ['has old signatures', () => (clamd.state.signatures = new Date(Date.now() - 8 * 864e5))],
  ])('keeps the file closed while the scanner %s, then goes on', async (_name, breakIt) => {
    const id = await waitingFile();
    breakIt();
    expect((await finalize(id)).data.state).toBe('scanning');
    expect((await openFile(id)).code).toBe('DOCUMENT_NOT_READY');
    expect(api.logs.some((l) => l.includes('document.scan_unavailable'))).toBe(true);

    api.scanner = scanner();
    clamd.state.answer = null;
    clamd.state.signatures = new Date();
    expect((await finalize(id)).data.state).toBe('available');
  });

  it('gives up on a scanner that never answers', async () => {
    const id = await waitingFile();
    const silent = { readable: new ReadableStream(), writable: new WritableStream() };
    api.scanner = clamdScanner(() => ({ ...silent, close: async () => undefined }), {
      timeoutMs: 50,
    });
    expect((await finalize(id)).data.state).toBe('scanning');
  });

  it('finishes after a crash between two steps', async () => {
    const id = await waitingFile();
    api.files.failNext = 'keep';
    expect((await finalize(id)).status).toBe(500);
    expect((await openFile(id)).code).toBe('DOCUMENT_NOT_READY');
    expect((await finalize(id)).data.state).toBe('available');
  });

  it('gives the same answer to two requests at the same time', async () => {
    const id = await waitingFile();
    const both = await Promise.all([finalize(id), finalize(id)]);
    expect(both.map((r) => r.data.state)).toEqual(['available', 'available']);
  });

  it('never accepts bytes that differ from the ones that were sent', async () => {
    const id = await waitingFile();
    api.files.waiting.set(id, pdf('changed'));
    expect((await finalize(id)).status).toBe(500);
    expect((await openFile(id)).code).toBe('DOCUMENT_NOT_READY');
    expect(api.files.kept.has(id)).toBe(false);
  });

  it('registers nothing when the file could not be stored', async () => {
    const count = async () => (await api.db.admin(`select 1 from app.documents`)).length;
    const [before, waiting] = [await count(), api.files.waiting.size];
    api.files.failNext = 'quarantine';
    expect((await upload(sales, pdf())).status).toBe(500);
    expect([await count(), api.files.waiting.size]).toEqual([before, waiting]);
  });
});

describe('who may use documents', () => {
  it('follows the property for every role', async () => {
    const { id } = (await upload(sales, pdf())).data;
    await finalize(id);
    const wrong: string[] = [];
    for (const [i, role] of STAFF_ROLES.entries()) {
      const phone = `+20100000005${i}`;
      await addStaff(api, phone, role);
      const person = await signInStaff(api, phone);
      await api.db.areas(await subOf(phone), '10th-of-ramadan');
      const can = ROLE_PERMISSIONS[role];
      const reads = 'property.update' in can || 'property.source_approve' in can;
      // The papers name an owner that this collector did not enter.
      const collects = role === 'data_collector';
      const expected = {
        upload: !reads ? 'NOT_FOUND' : 'property.update' in can && !collects ? 'ok' : 'FORBIDDEN',
        open: !reads ? 'NOT_FOUND' : collects ? 'FORBIDDEN' : 'ok',
        elsewhere: 'NOT_FOUND',
        unknown: 'NOT_FOUND',
      };
      const answers = {
        upload: (await upload(person, pdf())).code ?? 'ok',
        open: (await openFile(id, person)).code ?? 'ok',
        elsewhere: (await upload(person, pdf(), { recordId: crypto.randomUUID() })).code,
        unknown: (await openFile(crypto.randomUUID(), person)).code,
      };
      if (JSON.stringify(answers) !== JSON.stringify(expected))
        wrong.push(`${role}: ${JSON.stringify(answers)}`);
    }
    expect(wrong).toEqual([]);
  });

  it('is closed to visitors, customers and half-finished logins', async () => {
    const { id } = (await upload(sales, pdf())).data;
    const visitor = api.browser(STAFF);
    const customer = api.browser(PUBLIC);
    await customer.login(api, '+201000000090', 'customer_login', await api.db.privacyText());
    await addStaff(api, '+201000000091', 'executive');
    const halfway = api.browser(STAFF);
    await halfway.login(api, '+201000000091', 'staff_login');
    for (const [browser, status] of [
      [visitor, 401],
      [customer, 403],
      [halfway, 403],
    ] as const) {
      const before = api.files.waiting.size;
      expect((await upload(browser, pdf())).status).toBe(status);
      expect((await finalize(id, browser)).status).toBe(status);
      expect((await openFile(id, browser)).status).toBe(status);
      expect((await browser.call('GET', `/documents/${id}`)).status).toBe(status);
      expect((await browser.call('GET', '/audit')).status).toBe(status);
      expect(api.files.waiting.size).toBe(before);
    }
  });

  it('checks what is asked for', async () => {
    const bad = await upload(sales, pdf(), { recordType: 'client', recordId: '1', kind: 'other' });
    expect(Object.keys(bad.error!.fields!).sort()).toEqual(['kind', 'recordId', 'recordType']);
    for (const query of ['limit=101', 'before=x', 'since=today', 'result=maybe'])
      expect((await boss.call('GET', `/audit?${query}`)).status).toBe(422);
  });
});

it('AT-37, AT-38: has no way to change or delete a document or an audit entry', async () => {
  const response = await api.app.request(`${STAFF}/api/v1/openapi.json`);
  const { paths } = await response.json<{ paths: Record<string, object> }>();
  const served = Object.entries(paths)
    .filter(([path]) => /documents|audit/.test(path))
    .flatMap(([path, methods]) => Object.keys(methods).map((m) => `${m} ${path}`));
  expect(served.sort()).toEqual([
    'get /api/v1/audit',
    'get /api/v1/documents/{id}',
    'get /api/v1/documents/{id}/content',
    'get /api/v1/documents/{id}/url',
    'post /api/v1/documents/uploads',
    'post /api/v1/documents/{id}/finalize',
  ]);
  const { id } = (await upload(sales, pdf())).data;
  for (const method of ['PUT', 'PATCH', 'DELETE'])
    for (const path of [`/documents/${id}`, '/audit', '/audit/1'])
      expect((await boss.call(method, path)).status).toBe(404);
});
