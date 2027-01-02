import { createRoute, z } from '@hono/zod-openapi';
import {
  DOCUMENT_MAX_BYTES,
  DOCUMENT_TYPES,
  ownerAddPropertyRequest,
  ownerSplitRequest,
  ownerSubmissions,
  ownerUpload,
  ownerUploadQuery,
  propertyChanged,
} from '@madar/contracts';
import { portals } from '../../middleware/portals';
import { ApiError } from '../../lib/api-error';
import type { Bytes } from '../../lib/file-check';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';
import { receive } from '../documents/routes';
import { scanWaiting } from '../documents/scan';
import { retryKey } from './routes';

const params = z.object({ id: z.uuid() });
const changed = responses(propertyChanged, 'Done');
const anyFile = z.string().openapi({ format: 'binary' });
type Upload = z.input<typeof ownerUpload>;

type Division = NonNullable<z.output<typeof ownerAddPropertyRequest>['division']>;
/** The database reads its own names for the columns. */
const parts = (d: Division) => ({
  components: d.components.map((c) => ({
    name: c.name,
    kind: c.kind,
    area_m2: c.areaM2,
    height_m: c.heightM,
    power_kva: c.powerKva,
  })),
  facilities: d.facilities.map((f) => ({
    name: f.name,
    capacity: f.capacity,
    usage_right: f.usageRight,
  })),
  parts: d.parts,
});

/** The add form of an owner or a broker, as the database reads it. */
export const submissionData = ({
  division,
  measures: m,
  ...facts
}: z.output<typeof ownerAddPropertyRequest>) => ({
  ...facts,
  measures: {
    area_m2: m.areaM2,
    height_m: m.heightM,
    power_kva: m.powerKva,
    loading_doors: m.loadingDoors,
    frontage_m: m.frontageM,
  },
  ...(division && parts(division)),
});

/** An owner adds a property of their own (R2). Staff complete it and send it to the reviews. */
export const ownerPropertyRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/owner/submissions',
      middleware: [portals('public')] as const,
      summary: 'What the person sent and is not yet verified',
      responses: responses(ownerSubmissions, 'Theirs'),
    }),
    async (c) =>
      reply(
        c,
        ownerSubmissions,
        await runAsUser<z.input<typeof ownerSubmissions>>(c, 'owner_submissions'),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/owner/properties',
      middleware: [portals('public')] as const,
      summary: 'Add a property of your own. The number is the one you are signed in with.',
      request: { headers: retryKey, ...jsonBody(ownerAddPropertyRequest) },
      responses: changed,
    }),
    async (c) => {
      const data = submissionData(c.req.valid('json'));
      return reply(
        c,
        propertyChanged,
        await runAsUser<{ id: string }>(c, 'owner_add_property', {
          p_key: c.req.valid('header')['idempotency-key'],
          p_data: data,
        }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/owner/properties/{id}/parts',
      middleware: [portals('public')] as const,
      summary: 'Divide a property that was sent as a whole (BR-26)',
      request: { params, ...jsonBody(ownerSplitRequest) },
      responses: changed,
    }),
    async (c) => {
      const { version, ...division } = c.req.valid('json');
      const d = parts(division);
      return reply(
        c,
        propertyChanged,
        await runAsUser<{ id: string }>(c, 'owner_split_property', {
          p_property: c.req.valid('param').id,
          p_version: version,
          p_components: d.components,
          p_facilities: d.facilities,
          p_parts: d.parts,
        }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/owner/properties/{id}/uploads',
      middleware: [portals('public')] as const,
      summary: 'Send one photo or paper. The body is the file itself.',
      request: {
        params,
        query: ownerUploadQuery,
        body: {
          required: true,
          content: Object.fromEntries(
            Object.keys(DOCUMENT_TYPES).map((type) => [type, { schema: anyFile }]),
          ),
        },
      },
      responses: responses(ownerUpload, 'Stored, and scanned if the scanner answered'),
    }),
    async (c) => {
      const { kind } = c.req.valid('query');
      if (Number(c.req.header('content-length')) > DOCUMENT_MAX_BYTES) {
        throw new ApiError('FILE_TOO_LARGE');
      }
      // Permission comes before the first byte is read.
      const { id } = await runAsUser<{ id: string }>(c, 'owner_begin_upload', {
        p_property: c.req.valid('param').id,
        p_kind: kind,
      });
      const { body } = c.req.raw;
      if (!body) throw new ApiError('FILE_TYPE_REJECTED');
      await receive(c, id, body as Bytes, kind);
      const facts = () =>
        runAsUser<Upload & { sha256: string }>(c, 'owner_upload_facts', { p_document: id });
      const { requestId, services, db } = c.var;
      // Where nothing can scan it now, staff scan it when they open the property.
      await scanWaiting(services, db, requestId, await facts());
      return reply(c, ownerUpload, await facts());
    },
  );
