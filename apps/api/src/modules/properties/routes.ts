import { createRoute, z } from '@hono/zod-openapi';
import {
  addScopeRequest,
  createPropertyRequest,
  decideSourceRequest,
  type Measures,
  property,
  propertyChanged,
  propertyPage,
  propertyQuery,
  reopenPropertyRequest,
  reviewPropertyRequest,
  scopePriceRequest,
  setPartsRequest,
  sourceChangeRequest,
  submitPropertyRequest,
  updatePropertyRequest,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';

const params = z.object({ id: z.uuid() });
const scopeParams = params.extend({ scopeId: z.uuid() });
/** Made by the form when it opens, so that sending it twice adds one property. */
export const retryKey = z.object({ 'idempotency-key': z.uuid() });

/** Every command answers with the id. The screen then reads the property again. */
const changed = responses(propertyChanged, 'Done');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, propertyChanged, await runAsUser<{ id: string }>(c, fn, args));

/** The names of the table's columns. */
export const columns = (m: Measures) => ({
  area_m2: m.areaM2,
  height_m: m.heightM,
  power_kva: m.powerKva,
  loading_doors: m.loadingDoors,
  frontage_m: m.frontageM,
});

export const propertyRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/properties',
      summary: 'Properties in the caller’s areas, without address, plot or owner',
      request: { query: propertyQuery },
      responses: responses(propertyPage, 'One page and the number of all matches'),
    }),
    async (c) => {
      const { q, type, area, state, waiting, sort, order, page, size } = c.req.valid('query');
      const result = await runAsUser<z.input<typeof propertyPage>>(c, 'list_properties', {
        p_search: q ?? null,
        p_types: type ?? null,
        p_areas: area ?? null,
        p_states: state ?? null,
        p_waiting: waiting !== undefined,
        p_sort: sort,
        p_descending: order === 'desc',
        p_page: page,
        p_size: size,
      });
      return reply(c, propertyPage, result);
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties',
      summary: 'Add a draft with its default component (BR-26)',
      request: { headers: retryKey, ...jsonBody(createPropertyRequest) },
      responses: changed,
    }),
    (c) => {
      const { measures, ...data } = c.req.valid('json');
      return run(c, 'create_property', {
        p_key: c.req.valid('header')['idempotency-key'],
        p_data: { ...data, measures: columns(measures) },
      });
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/properties/{id}',
      summary: 'One property with its parts, papers, reviews and what the caller may do',
      request: { params },
      responses: responses(property, 'The property'),
    }),
    async (c) => {
      const args = { p_property: c.req.valid('param').id };
      return reply(c, property, await runAsUser<z.input<typeof property>>(c, 'get_property', args));
    },
  )
  .openapi(
    createRoute({
      method: 'patch',
      path: '/properties/{id}',
      summary: 'Replace the facts. Only before the reviews, or after they were reopened.',
      request: { params, ...jsonBody(updatePropertyRequest) },
      responses: changed,
    }),
    (c) => {
      const { version, ...data } = c.req.valid('json');
      return run(c, 'update_property', {
        p_property: c.req.valid('param').id,
        p_version: version,
        p_data: data,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'put',
      path: '/properties/{id}/components',
      summary: 'Replace the list of components and shared facilities',
      request: { params, ...jsonBody(setPartsRequest) },
      responses: changed,
    }),
    (c) => {
      const { version, components, facilities } = c.req.valid('json');
      return run(c, 'set_property_parts', {
        p_property: c.req.valid('param').id,
        p_version: version,
        p_components: components.map(({ id, name, kind, ...m }) => ({
          id,
          name,
          kind,
          ...columns(m),
        })),
        p_facilities: facilities.map(({ usageRight, ...f }) => ({ ...f, usage_right: usageRight })),
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/scopes',
      summary: 'Offer the whole property, or some of its components for rent (BR-27)',
      request: { params, ...jsonBody(addScopeRequest) },
      responses: changed,
    }),
    (c) => {
      const { operation, part, price } = c.req.valid('json');
      return run(c, 'add_scope', {
        p_property: c.req.valid('param').id,
        p_operation: operation,
        p_name: part?.name ?? null,
        p_components: part?.componentIds ?? null,
        p_price: price,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/scopes/{scopeId}/price',
      summary: 'Record what the owner asks today. The reviews stay as they are.',
      request: { params: scopeParams, ...jsonBody(scopePriceRequest) },
      responses: changed,
    }),
    (c) => {
      const { id, scopeId } = c.req.valid('param');
      const { price } = c.req.valid('json');
      return run(c, 'set_scope_price', { p_property: id, p_scope: scopeId, p_price: price });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/scopes/{scopeId}/remove',
      summary: 'Stop offering this. The record stays.',
      request: { params: scopeParams },
      responses: changed,
    }),
    (c) => {
      const { id, scopeId } = c.req.valid('param');
      return run(c, 'remove_scope', { p_property: id, p_scope: scopeId });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/submit',
      summary: 'Send to the first review. The facts are closed from here on.',
      request: { params, ...jsonBody(submitPropertyRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'submit_property', {
        p_property: c.req.valid('param').id,
        p_version: c.req.valid('json').version,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/reopen',
      summary: 'Open the facts again. Both reviews start over.',
      request: { params, ...jsonBody(reopenPropertyRequest) },
      responses: changed,
    }),
    (c) => {
      const { version, reason } = c.req.valid('json');
      return run(c, 'reopen_property', {
        p_property: c.req.valid('param').id,
        p_version: version,
        p_reason: reason,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/reviews',
      summary: 'Approve the review that is due, or send the property back (BR-29, BR-73)',
      request: { params, ...jsonBody(reviewPropertyRequest) },
      responses: changed,
    }),
    (c) => {
      const review = c.req.valid('json');
      const approves = review.decision === 'approve';
      return run(c, 'review_property', {
        p_property: c.req.valid('param').id,
        p_version: review.version,
        p_decision: review.decision,
        p_checklist: approves ? review.checklist : {},
        p_documents: approves ? review.documentIds : [],
        p_notes: approves ? null : review.notes,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/source-changes',
      summary: 'Ask for another source. Someone else decides (BR-74).',
      request: { params, ...jsonBody(sourceChangeRequest) },
      responses: changed,
    }),
    (c) => {
      const { source, staffId, reason } = c.req.valid('json');
      return run(c, 'request_source_change', {
        p_property: c.req.valid('param').id,
        p_source: source,
        p_staff: staffId,
        p_reason: reason,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/source-changes/{id}/decide',
      summary: 'Approve or refuse a change of source',
      request: { params, ...jsonBody(decideSourceRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'decide_source_change', {
        p_request: c.req.valid('param').id,
        p_approve: c.req.valid('json').approve,
      }),
  );
