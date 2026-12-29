import { createRoute, z } from '@hono/zod-openapi';
import {
  createListingRequest,
  listingChanged,
  PHOTO_MAX_BYTES,
  PHOTO_MAX_SIDE,
  PUBLIC_PAGE_SIZE,
  propertyListings,
  publicCounts,
  publicListingPage,
  publicListingQuery,
  publicListingView,
  publishListingRequest,
  readFilters,
  scopePriceRequest,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { ScannerUnavailable } from '../../gateways/ports';
import { ApiError } from '../../lib/api-error';
import { type Bytes, measure } from '../../lib/file-check';
import { cleanJpeg } from '../../lib/jpeg';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { expectOk, type Outcome, runAsUser } from '../../lib/outcome';
import { requireSession } from '../../lib/session-cookies';
import { discard } from '../documents/scan';

const params = z.object({ id: z.uuid() });
const photoParams = params.extend({ photoId: z.uuid() });
const changed = responses(listingChanged, 'Done');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, listingChanged, await runAsUser<{ id: string }>(c, fn, args));

const image = {
  200: {
    description: 'The picture',
    content: { 'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) } },
  },
};
async function sendPhoto(c: Context<AppContext>, id: string) {
  const file = await c.var.services.files.read(id);
  if (!file) throw new ApiError('NOT_FOUND');
  return c.body(file, 200, { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff' });
}

/** Cleaned, scanned, stored, and only then made part of the listing. */
async function store(c: Context<AppContext>, id: string, body: Bytes) {
  const { services, db, requestId } = c.var;
  const measured = measure(body, PHOTO_MAX_BYTES);
  let sent: Uint8Array;
  try {
    sent = new Uint8Array(await new Response(measured.stream).arrayBuffer());
  } catch (error) {
    throw measured.exceeded() ? new ApiError('FILE_TOO_LARGE') : error;
  }
  const clean = cleanJpeg(sent);
  if (!clean || Math.max(clean.width, clean.height) > PHOTO_MAX_SIDE) {
    throw new ApiError('FILE_TYPE_REJECTED');
  }
  const copy = () => measure(new Response(clean.bytes).body as Bytes, PHOTO_MAX_BYTES);
  const scanned = copy();
  const report = await services.scanner.scan(scanned.stream).catch((error: unknown) => {
    if (error instanceof ScannerUnavailable) throw new ApiError('UNAVAILABLE');
    throw error;
  });
  if (report.verdict !== 'clean') throw new ApiError('FILE_TYPE_REJECTED');
  const stored = copy();
  try {
    await services.files.quarantine(id, stored.stream, 'image/jpeg');
    await services.files.keep(id);
  } finally {
    await discard(services, requestId, id);
  }
  const { size, sha256 } = stored.result();
  expectOk(
    await db.asService<Outcome<object>>('register_listing_photo', {
      p_media: id,
      p_sha256: sha256,
      p_size: size,
      p_width: clean.width,
      p_height: clean.height,
    }),
  );
}

export const listingRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/properties/{id}/listings',
      summary: 'The listings of a property, each with what the public would see',
      request: { params },
      responses: responses(propertyListings, 'The listings and what the caller may do'),
    }),
    async (c) =>
      reply(
        c,
        propertyListings,
        await runAsUser<z.input<typeof propertyListings>>(c, 'property_listings', {
          p_property: c.req.valid('param').id,
        }),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/listings',
      summary: 'Start a listing for one offer of a verified property',
      request: { params, ...jsonBody(createListingRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'create_listing', {
        p_property: c.req.valid('param').id,
        p_scope: c.req.valid('json').scopeId,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/listings/{id}/price',
      summary: 'The price the public sees',
      request: { params, ...jsonBody(scopePriceRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'set_listing_price', {
        p_listing: c.req.valid('param').id,
        p_price: c.req.valid('json').price,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/listings/{id}/photos',
      summary: 'Add the public copy of a property photo. The body is the reduced JPEG.',
      request: {
        params,
        query: z.object({ documentId: z.uuid() }),
        body: {
          required: true,
          content: { 'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) } },
        },
      },
      responses: changed,
    }),
    async (c) => {
      if (Number(c.req.header('content-length')) > PHOTO_MAX_BYTES) {
        throw new ApiError('FILE_TOO_LARGE');
      }
      const { id } = await runAsUser<{ id: string }>(c, 'begin_listing_photo', {
        p_listing: c.req.valid('param').id,
        p_document: c.req.valid('query').documentId,
      });
      const { body } = c.req.raw;
      if (!body) throw new ApiError('FILE_TYPE_REJECTED');
      await store(c, id, body as Bytes);
      return reply(c, listingChanged, { id });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/listings/{id}/photos/{photoId}/remove',
      summary: 'Take a photo off a listing that is not public',
      request: { params: photoParams },
      responses: changed,
    }),
    (c) => {
      const { id, photoId } = c.req.valid('param');
      return run(c, 'remove_listing_photo', { p_listing: id, p_media: photoId });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/listings/{id}/publish',
      summary: 'Put it on the public site, saying that the owner agrees',
      request: { params, ...jsonBody(publishListingRequest) },
      responses: changed,
    }),
    (c) => {
      const { version, ownerAgreed } = c.req.valid('json');
      return run(c, 'publish_listing', {
        p_listing: c.req.valid('param').id,
        p_version: version,
        p_owner_agreed: ownerAgreed,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/listings/{id}/pause',
      summary: 'Take it off the public site',
      request: { params },
      responses: changed,
    }),
    (c) => run(c, 'pause_listing', { p_listing: c.req.valid('param').id }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/listings/{id}/confirm',
      summary: 'Say that it is still available',
      request: { params },
      responses: changed,
    }),
    (c) => run(c, 'confirm_listing', { p_listing: c.req.valid('param').id }),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/listing-photos/{id}',
      summary: 'A public copy, for the team, also before it is public',
      request: { params },
      responses: image,
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const { accessToken } = requireSession(c);
      const may = await c.var.db.asUser<boolean>(accessToken, 'listing_media_readable', {
        p_media: id,
      });
      if (!may) throw new ApiError('NOT_FOUND');
      return sendPhoto(c, id);
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/public/listings',
      summary: 'What is on offer',
      request: { query: publicListingQuery },
      responses: responses(publicListingPage, 'One page, newest first'),
    }),
    async (c) => {
      const q = readFilters(c.req.valid('query'));
      const found = await c.var.db.asVisitor<z.input<typeof publicListingPage>>('public_listings', {
        p_segment: q.segment ?? null,
        p_operation: q.operation ?? null,
        p_type: q.type ?? null,
        p_area: q.area ?? null,
        p_min_area: q.minArea ?? null,
        p_max_area: q.maxArea ?? null,
        p_min_frontage: q.minFrontage ?? null,
        p_page: q.page,
        p_size: PUBLIC_PAGE_SIZE,
      });
      return reply(c, publicListingPage, found);
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/public/listings/{slug}',
      summary: 'One listing, or what is like it when it was withdrawn',
      request: { params: z.object({ slug: z.string().max(40) }) },
      responses: responses(publicListingView, 'The listing'),
    }),
    async (c) => {
      const found = await c.var.db.asVisitor<z.input<typeof publicListingView> | null>(
        'public_listing',
        { p_slug: c.req.valid('param').slug },
      );
      if (!found) throw new ApiError('NOT_FOUND');
      return reply(c, publicListingView, found);
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/public/counts',
      summary: 'How many listings are on offer, by segment',
      responses: responses(publicCounts, 'The counts'),
    }),
    async (c) =>
      reply(
        c,
        publicCounts,
        await c.var.db.asVisitor<z.input<typeof publicCounts>>('public_counts'),
      ),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/public/photos/{id}',
      summary: 'A photo of a published listing',
      request: { params },
      responses: image,
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      // Asked every time, so that a paused listing hides its photos at once.
      if (!(await c.var.db.asVisitor<boolean>('public_media', { p_media: id }))) {
        throw new ApiError('NOT_FOUND');
      }
      return sendPhoto(c, id);
    },
  );
