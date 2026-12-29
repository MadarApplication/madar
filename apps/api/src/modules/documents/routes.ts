import { createRoute, z } from '@hono/zod-openapi';
import {
  DOCUMENT_LINK_SECONDS,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_TYPES,
  documentLink,
  type DocumentType,
  documentView,
  uploadQuery,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { ScannerUnavailable } from '../../gateways/ports';
import { ApiError } from '../../lib/api-error';
import { type Bytes, detectType, measure } from '../../lib/file-check';
import { createRouter, reply, responses } from '../../lib/openapi';
import { expectOk, type Outcome, runAsUser } from '../../lib/outcome';

const params = z.object({ id: z.uuid() });
type View = z.input<typeof documentView>;

const read = (c: Context<AppContext>, id: string) =>
  runAsUser<View>(c, 'get_document', { p_document: id });

/** Tidying up may fail without harm: nobody can open what is in quarantine. */
async function discard(c: Context<AppContext>, id: string) {
  const { files, log } = c.var.services;
  await files
    .discardQuarantined(id)
    .catch((error: unknown) =>
      log('error', 'document.quarantine_not_cleared', { requestId: c.var.requestId, id, error }),
    );
}

/** Refuses before it stores, and stores before it registers, so a document always has its file. */
async function receive(c: Context<AppContext>, id: string, body: Bytes) {
  const { files } = c.var.services;
  const { type, file } = await detectType(body);
  if (!type) {
    await file.cancel();
    throw new ApiError('FILE_TYPE_REJECTED');
  }
  const measured = measure(file, DOCUMENT_MAX_BYTES);
  try {
    await files.quarantine(id, measured.stream, type);
    const { size, sha256 } = measured.result();
    const args = { p_upload: id, p_media_type: type, p_size: size, p_sha256: sha256 };
    expectOk(await c.var.db.asService<Outcome<object>>('register_document', args));
  } catch (error) {
    await discard(c, id);
    throw measured.exceeded() ? new ApiError('FILE_TOO_LARGE') : error;
  }
}

/** Scans what waits in quarantine. Safe to repeat from any point where it stopped. */
async function check(c: Context<AppContext>, document: View): Promise<View> {
  const { files, log, scanner } = c.var.services;
  const { id } = document;
  const waiting = await files.readQuarantined(id);
  if (!waiting) {
    // Another request finished the scan a moment ago and cleared it.
    const now = await read(c, id);
    if (now.state === 'scanning') throw new Error('The file is missing from quarantine');
    return now;
  }
  const measured = measure(waiting, DOCUMENT_MAX_BYTES);
  let report;
  try {
    report = await scanner.scan(measured.stream);
  } catch (error) {
    if (!(error instanceof ScannerUnavailable)) throw error;
    // The file stays closed, and the next call tries again.
    const { cause } = error;
    log('error', 'document.scan_unavailable', { requestId: c.var.requestId, id, error, cause });
    return document;
  }
  const { sha256 } = measured.result();
  if (report.verdict === 'clean' && sha256 === document.sha256) await files.keep(id);
  // The database compares the fingerprint again, and refuses a verdict about other bytes.
  expectOk(
    await c.var.db.asService<Outcome<object>>('record_document_scan', {
      p_document: id,
      p_sha256: sha256,
      p_verdict: report.verdict,
      p_finding: report.finding,
      p_engine: report.engine,
      p_signatures_at: report.signaturesAt,
    }),
  );
  if (report.verdict === 'clean') await discard(c, id);
  return read(c, id);
}

const anyFile = z.string().openapi({ format: 'binary' });

export const documentRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'post',
      path: '/documents/uploads',
      summary: 'Send one file for a property or a deal. The body is the file itself.',
      request: {
        query: uploadQuery,
        body: {
          required: true,
          content: Object.fromEntries(
            Object.keys(DOCUMENT_TYPES).map((type) => [type, { schema: anyFile }]),
          ),
        },
      },
      responses: responses(documentView, 'Stored and closed until its scan. Call finalize next.'),
    }),
    async (c) => {
      const { recordType, recordId, kind, replaces } = c.req.valid('query');
      if (Number(c.req.header('content-length')) > DOCUMENT_MAX_BYTES) {
        throw new ApiError('FILE_TOO_LARGE');
      }
      // Permission comes before the first byte is read.
      const { id } = await runAsUser<{ id: string }>(c, 'begin_document_upload', {
        p_record_type: recordType,
        p_record_id: recordId,
        p_kind: kind,
        p_replaces: replaces ?? null,
      });
      const { body } = c.req.raw;
      if (!body) throw new ApiError('FILE_TYPE_REJECTED');
      await receive(c, id, body as Bytes);
      return reply(c, documentView, await read(c, id));
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/documents/{id}/finalize',
      summary: 'Scan a waiting file. Still `scanning` in the answer means: try again later.',
      request: { params },
      responses: responses(documentView, 'The document with its state now'),
    }),
    async (c) => {
      const document = await read(c, c.req.valid('param').id);
      return reply(
        c,
        documentView,
        document.state === 'scanning' ? await check(c, document) : document,
      );
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/documents/{id}',
      summary: 'One document, without its content',
      request: { params },
      responses: responses(documentView, 'The document'),
    }),
    async (c) => reply(c, documentView, await read(c, c.req.valid('param').id)),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/documents/{id}/url',
      summary: 'A link that downloads the file, for one minute. Every call is recorded.',
      request: { params },
      responses: responses(documentLink, 'The link'),
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const { refNo, mediaType } = await runAsUser<{ refNo: string; mediaType: DocumentType }>(
        c,
        'open_document',
        { p_document: id },
      );
      const name = `${refNo}.${DOCUMENT_TYPES[mediaType]}`;
      const url = await c.var.services.files.link(id, name, DOCUMENT_LINK_SECONDS);
      return reply(c, documentLink, { url, expiresInSeconds: DOCUMENT_LINK_SECONDS });
    },
  );
