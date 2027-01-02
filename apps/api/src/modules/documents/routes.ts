import { createRoute, z } from '@hono/zod-openapi';
import {
  DOCUMENT_LINK_SECONDS,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_TYPES,
  documentLink,
  type DocumentKind,
  type DocumentType,
  documentView,
  uploadQuery,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { ApiError } from '../../lib/api-error';
import { type Bytes, detectType, measure } from '../../lib/file-check';
import { createRouter, reply, responses } from '../../lib/openapi';
import { expectOk, type Outcome, runAsUser } from '../../lib/outcome';
import { discard, scanWaiting } from './scan';

const params = z.object({ id: z.uuid() });
type View = z.input<typeof documentView>;

const read = (c: Context<AppContext>, id: string) =>
  runAsUser<View>(c, 'get_document', { p_document: id });

/** Refuses before it stores, and stores before it registers, so a document always has its file. */
export async function receive(c: Context<AppContext>, id: string, body: Bytes, kind: DocumentKind) {
  const { files } = c.var.services;
  const { type, file } = await detectType(body);
  if (!type || (kind === 'photo' && type === 'application/pdf')) {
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
    await discard(c.var.services, c.var.requestId, id);
    throw measured.exceeded() ? new ApiError('FILE_TOO_LARGE') : error;
  }
}

/** Scans now if it is still needed, and says how the document stands afterwards. */
async function check(c: Context<AppContext>, document: View): Promise<View> {
  const { requestId, services, db } = c.var;
  const outcome = await scanWaiting(services, db, requestId, document);
  if (outcome === 'unavailable') return document;
  const now = await read(c, document.id);
  if (outcome === 'missing' && now.state === 'scanning') {
    throw new Error('The file is missing from quarantine');
  }
  return now;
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
      await receive(c, id, body as Bytes, kind);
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
      path: '/documents/{id}/content',
      summary: 'The bytes of a photo, so that the browser can make its public copy. Recorded.',
      request: { params },
      responses: {
        200: {
          description: 'The picture',
          content: { 'image/*': { schema: anyFile } },
        },
      },
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const seen = await read(c, id);
      // Papers are downloaded and never read into a page. Only a photo may be.
      if (seen.kind !== 'photo') throw new ApiError('FORBIDDEN');
      const { mediaType } = await runAsUser<{ mediaType: DocumentType }>(c, 'open_document', {
        p_document: id,
      });
      const file = await c.var.services.files.read(id);
      if (!file) throw new ApiError('NOT_FOUND');
      return c.body(file, 200, { 'content-type': mediaType, 'x-content-type-options': 'nosniff' });
    },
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
