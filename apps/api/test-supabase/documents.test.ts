import { execFileSync } from 'node:child_process';
import { DOCUMENT_LINK_SECONDS, DOCUMENT_MAX_BYTES, type DocumentView } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Bytes } from '../src/lib/file-check';
import { eicar } from '../test/fake-clamd';
import { infectedPdf, jpeg, lockedPdf, officeFile, pdf, png } from '../test/files';
import { type Browser, STAFF } from '../test/support';
import {
  addAuthenticator,
  api,
  browser,
  direct,
  env,
  files,
  logs,
  newPhone,
  scanner,
} from './real';
import { Buffer } from '../test/buffer';

/** What only a real Storage and a real ClamAV can show (ADR-011, D-22, D-28). */
const PROPERTY = '00000000-0000-4000-8000-00000000000a';
const stream = (content: Uint8Array) => new Response(content).body as Bytes;

/** Runs as the database owner. There is no property yet, so the test opens the gate for one. */
const sql = (text: string) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_madar', 'psql', '-qU', 'postgres'], {
    input: `\\set ON_ERROR_STOP on\n${text}`,
  });

let staff: Browser;
beforeAll(async () => {
  const phone = newPhone();
  sql(`
    create or replace function app.document_gate(p_property uuid, p_deal uuid, p_kind text, p_write boolean)
      returns text language sql stable set search_path = '' as
      $$ select case when p_property is distinct from '${PROPERTY}' then 'NOT_FOUND' end $$;
    with c as (insert into app.contacts (phone_e164, name) values ('${phone}', 'DEMO') returning id),
      a as (insert into app.accounts (contact_id, kind) select id, 'staff' from c returning id),
      s as (insert into app.staff (account_id) select id from a returning id)
    insert into app.staff_roles (staff_id, role) select id, 'sales_manager' from s;`);
  staff = browser(STAFF);
  await staff.login(api, phone, 'staff_login');
  await addAuthenticator(staff);
});

const upload = async (file: Uint8Array | ReadableStream) => {
  const sent = await staff.call<DocumentView>(
    'POST',
    `/documents/uploads?recordType=property&recordId=${PROPERTY}&kind=ownership`,
    file,
  );
  return { ...sent, id: sent.data?.id };
};
const finalize = async (id: string) => {
  const done = await staff.call<DocumentView>('POST', `/documents/${id}/finalize`);
  expect(done.status, logs.join('\n')).toBe(200);
  return done.data.state;
};

describe('a real scan', () => {
  it('names its version and its signatures', async () => {
    const report = await scanner.scan(stream(pdf()));
    process.stdout.write(`${report.engine}, signatures of ${report.signaturesAt}\n`);
    expect(report.verdict).toBe('clean');
  });

  it.each([
    ['a clean PDF', pdf(), 'clean'],
    ['a clean JPG', jpeg(), 'clean'],
    ['a clean PNG', png(), 'clean'],
    ['the test virus', Buffer.from(eicar()), 'infected'],
    ['a PDF with the test virus inside', infectedPdf(), 'infected'],
    ['a PDF that needs a password', lockedPdf(), 'locked'],
  ])('says the right thing about %s', async (_name, file, verdict) => {
    expect(await scanner.scan(stream(file))).toMatchObject({ verdict });
  });
});

describe('from upload to opening', () => {
  it('gives the same bytes back, as a download that no cache keeps longer than the link works', async () => {
    const file = pdf('real');
    const sent = await upload(file);
    expect(sent.status, logs.join('\n')).toBe(200);
    expect((await staff.call('GET', `/documents/${sent.id}/url`)).code).toBe('DOCUMENT_NOT_READY');
    expect(await finalize(sent.id)).toBe('available');
    expect(await files.readQuarantined(sent.id)).toBeNull();

    const { url } = (await staff.call<{ url: string }>('GET', `/documents/${sent.id}/url`)).data;
    const response = await fetch(url);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(file);
    const header = (name: string) => response.headers.get(name) ?? '';
    expect(header('content-type')).toBe('application/pdf');
    expect(header('content-disposition')).toContain('attachment');
    expect(header('content-disposition')).toContain(`${sent.data.refNo}.pdf`);
    // Supabase sends the end of the link as the end of any copy, whatever the file itself says.
    expect(header('cache-control')).toBe('');
    const copyLivesFor = (Date.parse(header('expires')) - Date.now()) / 1000;
    expect(copyLivesFor).toBeGreaterThan(0);
    expect(copyLivesFor).toBeLessThanOrEqual(DOCUMENT_LINK_SECONDS);
  });

  it('takes a file of the largest size, and nothing above it', async () => {
    const largest = Buffer.concat([pdf(), Buffer.alloc(DOCUMENT_MAX_BYTES)]);
    const started = Date.now();
    const sent = await upload(largest.subarray(0, DOCUMENT_MAX_BYTES));
    expect(sent.status, logs.join('\n')).toBe(200);
    expect(await finalize(sent.id)).toBe('available');
    process.stdout.write(`20 MB stored, scanned and kept in ${Date.now() - started} ms\n`);
    expect((await upload(new Blob([largest]).stream())).code).toBe('FILE_TOO_LARGE');
  });

  it('keeps an infected and a locked file closed', async () => {
    for (const [file, state] of [
      [infectedPdf(), 'infected'],
      [lockedPdf(), 'locked'],
    ] as const) {
      const { id } = await upload(file);
      expect(await finalize(id)).toBe(state);
      expect((await staff.call('GET', `/documents/${id}/url`)).code).toBe('DOCUMENT_BLOCKED');
      await expect(files.link(id, 'x.pdf', 60)).rejects.toThrow();
    }
  });
});

describe('the store', () => {
  it('makes links that end', async () => {
    const { id } = await upload(pdf());
    await finalize(id);
    const url = await files.link(id, 'x.pdf', 1);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect((await fetch(url)).ok).toBe(false);
  });

  it('never replaces a file, and repeats a copy without harm', async () => {
    const id = crypto.randomUUID();
    await files.quarantine(id, stream(pdf('first')), 'application/pdf');
    await expect(files.quarantine(id, stream(pdf('second')), 'application/pdf')).rejects.toThrow();
    await files.keep(id);
    await files.keep(id);
    const kept = await fetch(await files.link(id, 'x.pdf', 60));
    expect(Buffer.from(await kept.arrayBuffer())).toEqual(pdf('first'));
  });

  it('refuses other types and larger files by itself', async () => {
    for (const [type, size] of [
      ['application/msword', 100],
      ['application/pdf', DOCUMENT_MAX_BYTES + 1],
    ] as const) {
      const stored = await direct(
        `/storage/v1/object/quarantine/${crypto.randomUUID()}`,
        env.SUPABASE_SECRET_KEY,
        {
          method: 'POST',
          headers: { 'content-type': type, authorization: `Bearer ${env.SUPABASE_SECRET_KEY}` },
          body: Buffer.concat([officeFile(), Buffer.alloc(size)]),
        },
      );
      expect(stored.ok).toBe(false);
    }
  });

  it('T-04: is closed to a staff member who goes around our API', async () => {
    const { id } = await upload(pdf());
    await finalize(id);
    const waiting = (await upload(pdf())).id;
    const token = staff.jar.get('__Host-access')!;
    for (const authorization of [undefined, `Bearer ${token}`]) {
      const attempt = (method: string, path: string, body?: BodyInit, type = 'application/json') =>
        direct(`/storage/v1${path}`, env.SUPABASE_PUBLISHABLE_KEY, {
          method,
          headers: { 'content-type': type, ...(authorization && { authorization }) },
          ...(body !== undefined && { body }),
        });
      for (const [bucket, name] of [
        ['documents', id],
        ['quarantine', waiting],
      ] as const) {
        const list = await attempt('POST', `/object/list/${bucket}`, '{"prefix":"","limit":10}');
        expect(list.ok ? await list.json() : []).toEqual([]);
        const refused = {
          public: await attempt('GET', `/object/public/${bucket}/${name}`),
          read: await attempt('GET', `/object/authenticated/${bucket}/${name}`),
          link: await attempt('POST', `/object/sign/${bucket}/${name}`, '{"expiresIn":60}'),
          write: await attempt('POST', `/object/${bucket}/new`, pdf(), 'application/pdf'),
          replace: await attempt('PUT', `/object/${bucket}/${name}`, pdf('x'), 'application/pdf'),
        };
        const allowed = Object.entries(refused).filter(([, r]) => r.ok);
        expect(allowed.map(([what]) => `${what} ${bucket}`)).toEqual([]);
        // Supabase answers a refused deletion with success and an empty list.
        await attempt('DELETE', `/object/${bucket}`, JSON.stringify({ prefixes: [name] }));
      }
    }
    expect((await fetch(await files.link(id, 'x.pdf', 60))).ok).toBe(true);
    expect(await finalize(waiting)).toBe('available');
  });
});
